import React, { useState } from "react";
import {
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/lib/api";
import { Colors, Radius, Spacing, formatMinutes } from "@/constants/design";
import { formatSecondsHms, useLiveAttendanceSeconds } from "@/lib/attendance-timer";
import {
  getDhakaTodayIso,
  getSatToThuWeekRange,
  summarizeSingleEmployeeRosterHours,
} from "@/lib/roster-hours";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { LoadingView } from "@/components/ui/StateViews";

interface AttendanceMeResponse {
  timezone: string;
  today: {
    date: string;
    status: string;
    isLate: boolean;
    lateMinutes: number;
    scheduledStartTime: string;
    scheduledEndTime: string;
    shiftName: string;
    checkInAt: string | null;
    checkOutAt: string | null;
    checkInLocalTime: string | null;
    checkOutLocalTime: string | null;
    isOnHold?: boolean;
    heldAtLocalTime?: string | null;
    sessionStartedAt?: string | null;
    accumulatedSeconds?: number;
    currentDurationSeconds?: number;
    workDurationMinutes: number;
    holidayTitle: string | null;
    workUpdateStatus: {
      status: string;
      activitiesCount: number;
      totalMinutesSpent: number;
      completionPercentage: number;
    };
  };
}

interface RosterMeResponse {
  items: Array<{
    id: string;
    rosterDate: string;
    status: string;
    displayStatus?: string;
    holidayTitle: string | null;
    scheduledStartTime: string;
    scheduledEndTime: string;
    shift: { name: string; code: string };
  }>;
}

interface CheckInConfirm {
  checkInTime: string | null;
  scheduledArrivalTime: string;
  status: string;
  isLate: boolean;
  lateMinutes: number;
}

export default function HomeDashboardScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [confirmModal, setConfirmModal] = useState<CheckInConfirm | null>(null);

  const attendanceQuery = useQuery({
    queryKey: ["attendance-me"],
    queryFn: () => apiRequest<AttendanceMeResponse>("/api/attendance/me").then((r) => r.data),
  });

  const weeklyRange = getSatToThuWeekRange(getDhakaTodayIso());

  const rosterQuery = useQuery({
    queryKey: ["roster-me"],
    queryFn: () => apiRequest<RosterMeResponse>("/api/roster/me").then((r) => r.data),
  });

  const weeklyRosterQuery = useQuery({
    queryKey: ["roster-me-weekly", weeklyRange.from, weeklyRange.to],
    enabled: Boolean(user?.employee),
    staleTime: 0,
    queryFn: () =>
      apiRequest<RosterMeResponse>(
        `/api/roster/me?from=${weeklyRange.from}&to=${weeklyRange.to}`,
      ).then((r) => r.data),
  });

  const checkInMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ confirmation: CheckInConfirm }>("/api/attendance/check-in", {
        method: "POST",
        body: JSON.stringify({}),
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["attendance-me"] });
      queryClient.invalidateQueries({ queryKey: ["roster"] });
      setConfirmModal(res.data.confirmation);
    },
    onError: (err: Error) => {
      Alert.alert("Check-In Unavailable", err.message);
    },
  });

  const checkOutMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ summary: { formattedDuration: string; checkOutTime: string | null } }>(
        "/api/attendance/check-out",
        { method: "POST", body: JSON.stringify({}) },
      ),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["attendance-me"] });
      queryClient.invalidateQueries({ queryKey: ["roster"] });
      Alert.alert(
        "Checked Out",
        `Checked out at ${res.data.summary.checkOutTime}. Total working time: ${res.data.summary.formattedDuration}.`,
      );
    },
    onError: (err: Error) => {
      Alert.alert("Check-Out Unavailable", err.message);
    },
  });

  const holdMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ holdSummary: { formattedDuration: string; heldAtTime: string | null } }>(
        "/api/attendance/hold",
        { method: "POST", body: JSON.stringify({}) },
      ),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["attendance-me"] });
      queryClient.invalidateQueries({ queryKey: ["roster"] });
      Alert.alert(
        "Time On Hold",
        `Timer paused at ${res.data.holdSummary.heldAtTime}. Saved time: ${res.data.holdSummary.formattedDuration}.`,
      );
    },
    onError: (err: Error) => {
      Alert.alert("Hold Unavailable", err.message);
    },
  });

  const resumeMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ resumeSummary: { formattedDuration: string; resumedAtTime: string | null } }>(
        "/api/attendance/resume",
        { method: "POST", body: JSON.stringify({}) },
      ),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["attendance-me"] });
      queryClient.invalidateQueries({ queryKey: ["roster"] });
      Alert.alert(
        "Timer Started",
        `Resumed at ${res.data.resumeSummary.resumedAtTime} from ${res.data.resumeSummary.formattedDuration}.`,
      );
    },
    onError: (err: Error) => {
      Alert.alert("Start Unavailable", err.message);
    },
  });

  const liveSeconds = useLiveAttendanceSeconds(attendanceQuery.data?.today);

  if (attendanceQuery.isLoading) {
    return <LoadingView label="Loading dashboard..." />;
  }

  const emp = user?.employee;
  const isAdmin = user?.role === "ADMIN" || user?.role === "HR_MANAGER";
  const today = attendanceQuery.data?.today;
  const hasCheckedIn = Boolean(today?.checkInAt);
  const hasCheckedOut = Boolean(today?.checkOutAt);
  const isBlockedDay = today?.status === "ON_LEAVE";
  const weeklyHours = summarizeSingleEmployeeRosterHours(
    weeklyRosterQuery.data?.items ?? [],
  );

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={
            attendanceQuery.isRefetching ||
            rosterQuery.isRefetching ||
            weeklyRosterQuery.isRefetching
          }
          onRefresh={() => {
            attendanceQuery.refetch();
            rosterQuery.refetch();
            weeklyRosterQuery.refetch();
          }}
        />
      }
    >
      {/* Profile Header Card */}
      <Card style={styles.heroCard}>
        <View style={styles.heroTop}>
          <Avatar name={emp?.fullName || user?.email || "User"} uri={emp?.avatarUrl} size={54} />
          <View style={styles.heroInfo}>
            <Text style={styles.empName}>{emp?.fullName || user?.email}</Text>
            <Text style={styles.empMeta}>
              {emp?.designation?.title || user?.role} • {emp?.department?.name || "Corporate"}
            </Text>
            <Text style={styles.empCode}>ID: {emp?.employeeCode || "ADMIN"}</Text>
          </View>
        </View>
        <View style={styles.dateRow}>
          <View style={styles.datePill}>
            <Ionicons name="calendar-outline" size={14} color={Colors.primary} />
            <Text style={styles.dateText}>
              {today?.date || "--"} ({attendanceQuery.data?.timezone || "Asia/Dhaka"})
            </Text>
          </View>
          <StatusBadge status={today?.status || "NOT_CHECKED_IN"} />
        </View>
        {emp && (
          <View style={styles.weeklyHoursBar}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={styles.weeklyHoursLabel}>Weekly Roster Hours</Text>
              <Text style={styles.weeklyHoursSub}>
                Sat – Thu • {weeklyHours.slotCount}{" "}
                {weeklyHours.slotCount === 1 ? "slot" : "slots"} • {weeklyHours.dayCount}{" "}
                {weeklyHours.dayCount === 1 ? "day" : "days"}
              </Text>
            </View>
            <View style={styles.weeklyHoursBadge}>
              <Ionicons name="time-outline" size={14} color={Colors.primary} />
              <Text style={styles.weeklyHoursValue}>{weeklyHours.formattedHours}</Text>
            </View>
          </View>
        )}
      </Card>

      {/* Today's Attendance Metrics */}
      <Card style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Today&apos;s Attendance</Text>
          <Text style={styles.shiftTag}>{today?.shiftName}</Text>
        </View>

        {today?.holidayTitle && (
          <View style={styles.holidayBanner}>
            <Ionicons name="sunny-outline" size={16} color={Colors.info} />
            <Text style={styles.holidayText}>Holiday: {today.holidayTitle}</Text>
          </View>
        )}

        <View style={styles.grid}>
          <View style={styles.metricRow}>
            <View style={styles.metricBox}>
              <Text style={styles.metricLabel}>Scheduled</Text>
              <Text style={styles.metricValue}>
                {today?.scheduledStartTime} – {today?.scheduledEndTime}
              </Text>
            </View>
            <View style={styles.metricBox}>
              <Text style={styles.metricLabel}>Check-In</Text>
              <Text style={styles.metricValue}>{today?.checkInLocalTime || "--:--"}</Text>
            </View>
          </View>
          <View style={styles.metricRow}>
            <View style={styles.metricBox}>
              <Text style={styles.metricLabel}>Check-Out</Text>
              <Text style={styles.metricValue}>{today?.checkOutLocalTime || "--:--"}</Text>
            </View>
            <View style={styles.metricBox}>
              <Text style={styles.metricLabel}>
                {today?.isOnHold && !hasCheckedOut ? "Working Hours (On Hold)" : "Working Hours"}
              </Text>
              <Text style={styles.metricValue}>
                {hasCheckedIn ? formatSecondsHms(liveSeconds) : formatMinutes(today?.workDurationMinutes ?? 0)}
              </Text>
            </View>
          </View>
        </View>

        {/* Primary Action Buttons */}
        <View style={styles.actionRow}>
          <Button
            title={hasCheckedIn ? "Checked In" : "Check In"}
            variant="primary"
            disabled={hasCheckedIn || isBlockedDay || !emp}
            loading={checkInMutation.isPending}
            onPress={() => checkInMutation.mutate()}
            style={{ flex: 1 }}
          />
          <Button
            title={hasCheckedOut ? "Checked Out" : "Check Out"}
            variant="success"
            disabled={!hasCheckedIn || hasCheckedOut || !emp}
            loading={checkOutMutation.isPending}
            onPress={() => checkOutMutation.mutate()}
            style={{ flex: 1 }}
          />
        </View>
        <View style={[styles.actionRow, { marginTop: 10 }]}>
          {today?.isOnHold && !hasCheckedOut ? (
            <Button
              title="Start (Resume Existing Time)"
              variant="primary"
              disabled={!emp}
              loading={resumeMutation.isPending}
              onPress={() => resumeMutation.mutate()}
              style={{ flex: 1 }}
            />
          ) : (
            <Button
              title="Hold Time"
              variant="warning"
              disabled={!hasCheckedIn || hasCheckedOut || !emp}
              loading={holdMutation.isPending}
              onPress={() => holdMutation.mutate()}
              style={{ flex: 1 }}
            />
          )}
        </View>
      </Card>

      {/* Quick Actions */}
      <View style={styles.quickGrid}>
        <Pressable style={styles.quickBtn} onPress={() => router.push("/(tabs)/roster")}>
          <View style={styles.quickIcon}>
            <Ionicons name="people" size={20} color={Colors.primary} />
          </View>
          <Text style={styles.quickTitle}>View Roster</Text>
          <Text style={styles.quickSub}>See team shifts</Text>
        </Pressable>

        <Pressable style={styles.quickBtn} onPress={() => router.push("/(tabs)/work")}>
          <View style={styles.quickIcon}>
            <Ionicons name="create" size={20} color={Colors.primary} />
          </View>
          <Text style={styles.quickTitle}>Submit Work Update</Text>
          <Text style={styles.quickSub}>Log daily tasks</Text>
        </Pressable>
      </View>

      {isAdmin && (
        <View style={styles.quickGrid}>
          <Pressable style={styles.quickBtn} onPress={() => router.push("/(tabs)/meetings")}>
            <View style={styles.quickIcon}>
              <Ionicons name="calendar" size={20} color={Colors.primary} />
            </View>
            <Text style={styles.quickTitle}>Meeting Attendance</Text>
            <Text style={styles.quickSub}>Record meeting attendees</Text>
          </Pressable>

          <Pressable style={styles.quickBtn} onPress={() => router.push("/(tabs)/log")}>
            <View style={styles.quickIcon}>
              <Ionicons name="list" size={20} color={Colors.primary} />
            </View>
            <Text style={styles.quickTitle}>Daily Log</Text>
            <Text style={styles.quickSub}>Check-in & out times</Text>
          </Pressable>
        </View>
      )}

      {/* Today's Work Update Status */}
      <Card style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Daily Work Update</Text>
          <StatusBadge status={today?.workUpdateStatus.status || "NOT_STARTED"} />
        </View>
        <View style={styles.workSummaryRow}>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <Text style={styles.workBig}>
              {today?.workUpdateStatus.activitiesCount ?? 0} Activities
            </Text>
            <Text style={styles.workSub}>
              Time logged: {formatMinutes(today?.workUpdateStatus.totalMinutesSpent ?? 0)} •{" "}
              {today?.workUpdateStatus.completionPercentage ?? 0}% complete
            </Text>
          </View>
          <Button
            title="Open"
            variant="secondary"
            onPress={() => router.push("/(tabs)/work")}
            style={{ minHeight: 38, paddingHorizontal: 14 }}
          />
        </View>
      </Card>

      {/* Upcoming Office Schedule */}
      <Card style={styles.sectionCard}>
        <Text style={[styles.sectionTitle, { marginBottom: 10 }]}>Upcoming Schedule</Text>
        {!rosterQuery.data?.items?.length ? (
          <Text style={styles.emptySchedule}>No upcoming shifts assigned yet.</Text>
        ) : (
          rosterQuery.data.items.slice(0, 5).map((item) => (
            <View key={item.id} style={styles.scheduleRow}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.scheduleDate}>{item.rosterDate}</Text>
                <Text style={styles.scheduleShift} numberOfLines={2}>
                  {item.shift.name} ({item.scheduledStartTime} – {item.scheduledEndTime})
                </Text>
              </View>
              <StatusBadge status={item.status} />
            </View>
          ))
        )}
      </Card>

      {/* Check-In Confirmation Modal */}
      <Modal
        visible={Boolean(confirmModal)}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmModal(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalIcon}>
              <Ionicons name="checkmark-circle" size={44} color={Colors.success} />
            </View>
            <Text style={styles.modalTitle}>Check-In Confirmed</Text>
            <Text style={styles.modalSubtitle}>
              Your attendance has been recorded by the server.
            </Text>
            <View style={styles.modalDetails}>
              <View style={styles.modalRow}>
                <Text style={styles.modalKey}>Check-in Time</Text>
                <Text style={styles.modalVal}>{confirmModal?.checkInTime}</Text>
              </View>
              <View style={styles.modalRow}>
                <Text style={styles.modalKey}>Scheduled Arrival</Text>
                <Text style={styles.modalVal}>{confirmModal?.scheduledArrivalTime}</Text>
              </View>
              <View style={styles.modalRow}>
                <Text style={styles.modalKey}>Status</Text>
                <StatusBadge status={confirmModal?.status || "CHECKED_IN"} />
              </View>
              {confirmModal?.isLate && (
                <Text style={styles.lateNote}>
                  Recorded {confirmModal.lateMinutes} minute(s) after shift start.
                </Text>
              )}
            </View>
            <Button title="Done" onPress={() => setConfirmModal(null)} />
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.lg, gap: Spacing.md, paddingBottom: 32 },
  heroCard: { backgroundColor: Colors.surface },
  heroTop: { flexDirection: "row", alignItems: "center", gap: 14 },
  heroInfo: { flex: 1 },
  empName: { fontSize: 18, fontWeight: "700", color: Colors.text },
  empMeta: { fontSize: 13, color: Colors.textSecondary, marginTop: 2 },
  empCode: { fontSize: 12, color: Colors.primary, fontWeight: "600", marginTop: 3 },
  dateRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  datePill: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
  dateText: { fontSize: 12, fontWeight: "600", color: Colors.textSecondary },
  weeklyHoursBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  weeklyHoursLabel: { fontSize: 13, fontWeight: "700", color: Colors.text },
  weeklyHoursSub: { fontSize: 11, color: Colors.textSecondary, marginTop: 2 },
  weeklyHoursBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: Colors.primarySoft,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    borderRadius: Radius.full,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  weeklyHoursValue: { fontSize: 13, fontWeight: "800", color: Colors.primary },
  sectionCard: {},
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 12,
  },
  sectionTitle: { fontSize: 16, fontWeight: "700", color: Colors.text },
  shiftTag: { fontSize: 12, color: Colors.primary, fontWeight: "600", flexShrink: 1, textAlign: "right" },
  holidayBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.infoSoft,
    padding: 10,
    borderRadius: Radius.sm,
    marginBottom: 12,
  },
  holidayText: { fontSize: 12, fontWeight: "600", color: Colors.info },
  grid: {
    gap: 10,
    marginBottom: 14,
  },
  metricRow: {
    flexDirection: "row",
    gap: 10,
  },
  metricBox: {
    flex: 1,
    backgroundColor: Colors.surfaceMuted,
    borderRadius: Radius.md,
    padding: 12,
  },
  metricLabel: { fontSize: 11, color: Colors.textSecondary, fontWeight: "500" },
  metricValue: { fontSize: 15, color: Colors.text, fontWeight: "700", marginTop: 4 },
  actionRow: { flexDirection: "row", gap: 10 },
  quickGrid: { flexDirection: "row", gap: 10 },
  quickBtn: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 14,
  },
  quickIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: Colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  quickTitle: { fontSize: 14, fontWeight: "700", color: Colors.text },
  quickSub: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  workSummaryRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  workBig: { fontSize: 16, fontWeight: "700", color: Colors.text },
  workSub: { fontSize: 12, color: Colors.textSecondary, marginTop: 3 },
  emptySchedule: { fontSize: 13, color: Colors.textSecondary },
  scheduleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  scheduleDate: { fontSize: 13, fontWeight: "700", color: Colors.text },
  scheduleShift: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "center",
    padding: Spacing.xl,
  },
  modalCard: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.xl,
    padding: Spacing.xl,
  },
  modalIcon: { alignItems: "center", marginBottom: 8 },
  modalTitle: { fontSize: 20, fontWeight: "700", color: Colors.text, textAlign: "center" },
  modalSubtitle: {
    fontSize: 13,
    color: Colors.textSecondary,
    textAlign: "center",
    marginTop: 4,
    marginBottom: 16,
  },
  modalDetails: {
    backgroundColor: Colors.surfaceMuted,
    borderRadius: Radius.md,
    padding: 14,
    gap: 10,
    marginBottom: 16,
  },
  modalRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  modalKey: { fontSize: 13, color: Colors.textSecondary },
  modalVal: { fontSize: 14, fontWeight: "700", color: Colors.text },
  lateNote: { fontSize: 12, color: Colors.warning, fontWeight: "600", marginTop: 4 },
});
