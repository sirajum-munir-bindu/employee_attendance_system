import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { apiRequest } from "./api";
import { setRemindersEnabled } from "./storage";

if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

async function ensureAttendanceNotificationChannel(): Promise<void> {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("attendance-alerts", {
      name: "Attendance Alerts",
      // AndroidImportance.MAX === 7; numeric literal avoids import/namespace false positive on export * barrel
      importance: 7 as Notifications.AndroidImportance,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: "#1D4ED8",
      sound: "default",
    });
  }
}

export async function registerUserPushToken(): Promise<void> {
  if (Platform.OS === "web" || !Device.isDevice) return;

  try {
    await ensureAttendanceNotificationChannel();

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
  if (Platform.OS === "web") return () => {};
  const sub = Notifications.addNotificationReceivedListener(() => {
    onReceive();
  });
  return () => sub.remove();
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

  await ensureAttendanceNotificationChannel();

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
    await Notifications.cancelAllScheduledNotificationsAsync();
  }
  await setRemindersEnabled(false);
  await apiRequest("/api/notifications/push-token", {
    method: "PATCH",
    body: JSON.stringify({ remindersEnabled: false }),
  }).catch(() => {});
}
