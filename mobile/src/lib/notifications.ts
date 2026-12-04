import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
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

export async function enableDailyReminders(): Promise<{ ok: boolean; message: string }> {
  if (Platform.OS === "web") {
    await setRemindersEnabled(true);
    return { ok: true, message: "Reminder preference saved (mobile push works on Android/iOS)." };
  }

  const { status: existing } = await Notifications.getPermissionsAsync();
  let finalStatus = existing;
  if (existing !== "granted") {
    const req = await Notifications.requestPermissionsAsync();
    finalStatus = req.status;
  }

  if (finalStatus !== "granted") {
    return { ok: false, message: "Notification permission was not granted." };
  }

  await Notifications.cancelAllScheduledNotificationsAsync();

  await Notifications.scheduleNotificationAsync({
    content: {
      title: "Morning Check-In Reminder",
      body: "Good morning! Don't forget to check in for your shift on OfficeSync.",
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
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour: 17,
      minute: 30,
    },
  });

  await setRemindersEnabled(true);
  return { ok: true, message: "Daily check-in (8:55 AM) and work update (5:30 PM) reminders enabled." };
}

export async function disableDailyReminders(): Promise<void> {
  if (Platform.OS !== "web") {
    await Notifications.cancelAllScheduledNotificationsAsync();
  }
  await setRemindersEnabled(false);
}
