import { Platform } from "react-native";
import { isRunningInExpoGo, requireOptionalNativeModule } from "expo";
import Constants, { ExecutionEnvironment } from "expo-constants";
import * as Device from "expo-device";
import type * as NotificationsNamespace from "expo-notifications";
import { apiRequest } from "./api";
import { setRemindersEnabled } from "./storage";

type NotificationsModule = typeof NotificationsNamespace;

let notificationsPromise: Promise<NotificationsModule | null> | null = null;
let handlerConfigured = false;

function canUseNotificationsModule(): boolean {
  if (Platform.OS === "web") return false;
  if (
    isRunningInExpoGo() ||
    Constants.appOwnership === "expo" ||
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient
  ) {
    return false;
  }
  try {
    return requireOptionalNativeModule("ExpoApplication") != null;
  } catch {
    return false;
  }
}

/**
 * Lazy-load expo-notifications only when running in a native build that
 * includes required native modules (like ExpoApplication).
 */
async function loadNotifications(): Promise<NotificationsModule | null> {
  if (!canUseNotificationsModule()) return null;

  if (!notificationsPromise) {
    notificationsPromise = import("expo-notifications")
      .then((mod) => {
        if (
          !mod ||
          typeof mod.addNotificationReceivedListener !== "function" ||
          typeof mod.scheduleNotificationAsync !== "function"
        ) {
          return null;
        }
        if (!handlerConfigured) {
          handlerConfigured = true;
          try {
            mod.setNotificationHandler({
              handleNotification: async () => ({
                shouldShowAlert: true,
                shouldPlaySound: true,
                shouldSetBadge: false,
                shouldShowBanner: true,
                shouldShowList: true,
              }),
            });
          } catch {
            // Ignore in environments where notification handler setup is restricted
          }
        }
        return mod;
      })
      .catch(() => null);
  }

  return notificationsPromise;
}

async function ensureAttendanceNotificationChannel(
  Notifications: NotificationsModule
): Promise<void> {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("attendance-alerts", {
      name: "Attendance Alerts",
      // AndroidImportance.MAX === 7; numeric literal avoids import/namespace false positive on export * barrel
      importance: 7 as NotificationsNamespace.AndroidImportance,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: "#1D4ED8",
      sound: "default",
    });
  }
}

export async function registerUserPushToken(): Promise<void> {
  if (!Device.isDevice || !canUseNotificationsModule()) return;

  try {
    const Notifications = await loadNotifications();
    if (!Notifications) return;

    await ensureAttendanceNotificationChannel(Notifications);

    const { status: existing } = await Notifications.getPermissionsAsync();
    let finalStatus = existing;
    if (existing !== "granted") {
      const req = await Notifications.requestPermissionsAsync();
      finalStatus = req.status;
    }
    if (finalStatus !== "granted") return;

    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) return;

    const tokenRes = await Notifications.getExpoPushTokenAsync({ projectId });
    if (!tokenRes.data) return;

    await apiRequest("/api/notifications/push-token", {
      method: "POST",
      body: JSON.stringify({ token: tokenRes.data }),
    });
  } catch (err) {
    console.warn("Push notification registration skipped:", err);
  }
}

export async function unregisterPushToken(): Promise<void> {
  if (Platform.OS === "web") return;
  try {
    await apiRequest("/api/notifications/push-token", { method: "DELETE" });
  } catch {
    // Ignore errors during logout cleanup.
  }
}

export function subscribeToIncomingNotifications(onReceive: () => void): () => void {
  if (!canUseNotificationsModule()) return () => {};
  let cancelled = false;
  let sub: ReturnType<NotificationsModule["addNotificationReceivedListener"]> | null = null;

  void loadNotifications()
    .then((Notifications) => {
      if (cancelled || !Notifications) return;
      sub = Notifications.addNotificationReceivedListener(() => {
        onReceive();
      });
    })
    .catch(() => {});

  return () => {
    cancelled = true;
    sub?.remove();
  };
}

export async function enableDailyReminders(): Promise<{ ok: boolean; message: string }> {
  if (Platform.OS === "web") {
    await setRemindersEnabled(true);
    await apiRequest("/api/notifications/push-token", {
      method: "PATCH",
      body: JSON.stringify({ remindersEnabled: true }),
    }).catch(() => {});
    return { ok: true, message: "Background reminder preference enabled (push alerts deliver on Android/iOS)." };
  }

  const Notifications = await loadNotifications();
  if (!Notifications) {
    return {
      ok: false,
      message: "Push notifications are unavailable in this Expo Go client. Build/install the EAS APK for full reminders.",
    };
  }

  await ensureAttendanceNotificationChannel(Notifications);

  const { status: existing } = await Notifications.getPermissionsAsync();
  let finalStatus = existing;
  if (existing !== "granted") {
    const req = await Notifications.requestPermissionsAsync();
    finalStatus = req.status;
  }

  if (finalStatus !== "granted") {
    return { ok: false, message: "Notification permission was not granted." };
  }

  await registerUserPushToken();
  await Notifications.cancelAllScheduledNotificationsAsync();

  await Notifications.scheduleNotificationAsync({
    content: {
      title: "Morning Check-In Reminder",
      body: "Good morning! Don't forget to check in for your shift on OfficeSync.",
      sound: "default",
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour: 8,
      minute: 55,
    },
  });

  await Notifications.scheduleNotificationAsync({
    content: {
      title: "Daily Work Update Reminder",
      body: "Wrap up your day by submitting your daily work activities before the deadline.",
      sound: "default",
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour: 17,
      minute: 30,
    },
  });

  await setRemindersEnabled(true);
  await apiRequest("/api/notifications/push-token", {
    method: "PATCH",
    body: JSON.stringify({ remindersEnabled: true }),
  }).catch(() => {});

  return {
    ok: true,
    message: "Full background push & daily reminders (8:55 AM & 5:30 PM) enabled.",
  };
}

export async function disableDailyReminders(): Promise<void> {
  if (Platform.OS !== "web") {
    const Notifications = await loadNotifications();
    if (Notifications) {
      await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
    }
  }
  await setRemindersEnabled(false);
  await apiRequest("/api/notifications/push-token", {
    method: "PATCH",
    body: JSON.stringify({ remindersEnabled: false }),
  }).catch(() => {});
}
