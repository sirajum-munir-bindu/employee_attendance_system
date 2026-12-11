import React, { useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Ionicons } from "@expo/vector-icons";
import { apiRequest } from "@/lib/api";
import { Colors, Radius, Spacing, formatMinutes, getStatusStyle } from "@/constants/design";
import { formatSecondsHms, useLiveAttendanceSeconds } from "@/lib/attendance-timer";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState, LoadingView } from "@/components/ui/StateViews";

interface AttendanceMeResponse {
  timezone: string;
  today: {
    date: string;
    status: string;
    scheduledStartTime: string;
    scheduledEndTime: string;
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
  };
  month: string;
  summary: {
    presentDays: number;
    lateDays: number;
    absentDays: number;
    leaveDays: number;
    totalWorkingHours: number;
  };
  records: {
    id: string;
    attendanceDate: string;
    status: string;
    isLate: boolean;
    lateMinutes: number;
    checkInLocalTime: string | null;
    checkOutLocalTime: string | null;
    workDurationMinutes: number;
    hasCorrection: boolean;
  }[];
  calendar: Record<
    string,
    {
      date: string;
      status: string;
      isLate: boolean;
      checkInLocalTime: string | null;
      checkOutLocalTime: string | null;
      workDurationMinutes: number;
      holidayTitle?: string;
    }
  >;
}

interface CorrectionItem {
  id: string;
  requestedDate: string;
  correctionType: string;
  requestedCheckInLocalTime: string | null;
  requestedCheckOutLocalTime: string | null;
  reason: string;
  status: string;
  reviewNote: string | null;
}

const correctionSchema = z.object({
  requestedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD"),
  correctionType: z.enum(["CHECK_IN", "CHECK_OUT", "BOTH"]),
  requestedCheckInTime: z.string().optional(),
  requestedCheckOutTime: z.string().optional(),
  reason: z.string().trim().min(5, "Enter at least 5 characters"),
  supportingNote: z.string().optional(),
});

type CorrectionFormValues = z.infer<typeof correctionSchema>;

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export default function AttendanceScreen() {
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const [month, setMonth] = useState(() => {
    const now = new Date(Date.now() + 6 * 3600 * 1000);
    return now.toISOString().slice(0, 7);
  });
  const [selectedCalDay, setSelectedCalDay] = useState<string | null>(null);
  const [showCorrectionModal, setShowCorrectionModal] = useState(false);

  const attendanceQuery = useQuery({
    queryKey: ["attendance-me", month],
    queryFn: () =>
      apiRequest<AttendanceMeResponse>(`/api/attendance/me?month=${month}`).then(
        (r) => r.data,
      ),
  });

  const correctionsQuery = useQuery({
    queryKey: ["attendance-corrections"],
    queryFn: () =>
      apiRequest<CorrectionItem[]>("/api/attendance/correction?limit=20").then((r) => r.data),
  });

  const checkInMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/attendance/check-in", { method: "POST", body: JSON.stringify({}) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["attendance-me"] });
      Alert.alert("Checked In", "Your arrival timestamp was recorded.");
    },
    onError: (err: Error) => Alert.alert("Check-In Failed", err.message),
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
    onError: (err: Error) => Alert.alert("Check-Out Failed", err.message),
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
        `Timer paused at ${res.data.holdSummary.heldAtTime}. Saved office time: ${res.data.holdSummary.formattedDuration}. Press Start when you return.`,
      );
    },
    onError: (err: Error) => Alert.alert("Hold Failed", err.message),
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
        `Resumed at ${res.data.resumeSummary.resumedAtTime} from your existing time (${res.data.resumeSummary.formattedDuration}).`,
      );
    },
    onError: (err: Error) => Alert.alert("Start Failed", err.message),
  });

  const liveSeconds = useLiveAttendanceSeconds(attendanceQuery.data?.today);

  const [defaultCorrectionDate] = useState(() =>
    new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10),
  );

  const {
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CorrectionFormValues>({
    resolver: zodResolver(correctionSchema),
    defaultValues: {
      requestedDate: defaultCorrectionDate,
      correctionType: "CHECK_IN",
      requestedCheckInTime: "09:00",
      requestedCheckOutTime: "18:00",
      reason: "",
      supportingNote: "",
    },
  });

  const corrType = useWatch({ control, name: "correctionType" });

  const correctionMutation = useMutation({
    mutationFn: (values: CorrectionFormValues) =>
      apiRequest("/api/attendance/correction", {
        method: "POST",
        body: JSON.stringify({
          requestedDate: values.requestedDate,
          correctionType: values.correctionType,
          requestedCheckInTime:
            values.correctionType === "CHECK_OUT" ? null : values.requestedCheckInTime || null,
          requestedCheckOutTime:
            values.correctionType === "CHECK_IN" ? null : values.requestedCheckOutTime || null,
          reason: values.reason,
          supportingNote: values.supportingNote || null,
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["attendance-corrections"] });
      setShowCorrectionModal(false);
      reset();
      Alert.alert("Submitted", "Correction request sent for administrator approval.");
    },
    onError: (err: Error) => Alert.alert("Request Failed", err.message),
  });

  if (attendanceQuery.isLoading) {
    return <LoadingView label="Loading attendance history..." />;
  }

  const data = attendanceQuery.data;
  const today = data?.today;
  const calEntries = Object.values(data?.calendar ?? {}).sort((a, b) =>
    a.date.localeCompare(b.date),
  );
  const selectedDayInfo = selectedCalDay ? data?.calendar[selectedCalDay] : null;

  return (
    <View style={styles.page}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={attendanceQuery.isRefetching}
            onRefresh={() => {
              attendanceQuery.refetch();
              correctionsQuery.refetch();
            }}
          />
        }
      >
        {/* Today Action Card */}
        <Card>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={styles.title}>Today ({today?.date})</Text>
              <Text style={styles.sub}>
                Shift: {today?.scheduledStartTime} – {today?.scheduledEndTime}
              </Text>
            </View>
            <StatusBadge status={today?.status || "NOT_CHECKED_IN"} />
          </View>
          <View style={styles.timesRow}>
            <Text style={styles.timeItem}>In: {today?.checkInLocalTime || "--:--"}</Text>
            <Text style={styles.timeItem}>Out: {today?.checkOutLocalTime || "--:--"}</Text>
            <Text style={styles.timeItem}>
              Total: {formatMinutes(Math.floor(liveSeconds / 60))}
            </Text>
          </View>
          {Boolean(today?.checkInAt) && (
            <View
              style={[
                styles.timerBanner,
                today?.isOnHold && !today?.checkOutAt && styles.timerBannerHold,
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text
                  style={[
                    styles.timerStatusText,
                    today?.isOnHold && !today?.checkOutAt && { color: Colors.warning },
                  ]}
                >
                  {today?.checkOutAt
                    ? "Completed Office Time"
                    : today?.isOnHold
                      ? `Time On Hold${today.heldAtLocalTime ? ` since ${today.heldAtLocalTime}` : ""}`
                      : "Active Office Timer"}
                </Text>
                {today?.isOnHold && !today?.checkOutAt && (
                  <Text style={styles.timerHintText}>
                    Press Start when back in office to resume from existing time
                  </Text>
                )}
              </View>
              <Text
                style={[
                  styles.timerClock,
                  today?.isOnHold && !today?.checkOutAt && { color: Colors.warning },
                ]}
              >
                {formatSecondsHms(liveSeconds)}
              </Text>
            </View>
          )}
          <View style={styles.btnRow}>
            <Button
              title={today?.checkInAt ? "Checked In" : "Check In"}
              disabled={Boolean(today?.checkInAt) || today?.status === "ON_LEAVE"}
              loading={checkInMutation.isPending}
              onPress={() => checkInMutation.mutate()}
              style={{ flex: 1 }}
            />
            <Button
              title={today?.checkOutAt ? "Checked Out" : "Check Out"}
              variant="success"
              disabled={!today?.checkInAt || Boolean(today?.checkOutAt)}
              loading={checkOutMutation.isPending}
              onPress={() => checkOutMutation.mutate()}
              style={{ flex: 1 }}
            />
          </View>
          <View style={styles.btnRow}>
            {today?.isOnHold && !today?.checkOutAt ? (
              <Button
                title="Start (Resume Existing Time)"
                variant="primary"
                loading={resumeMutation.isPending}
                onPress={() => resumeMutation.mutate()}
                style={{ flex: 1 }}
              />
            ) : (
              <Button
                title="Hold Time"
                variant="warning"
                disabled={!today?.checkInAt || Boolean(today?.checkOutAt)}
                loading={holdMutation.isPending}
                onPress={() => holdMutation.mutate()}
                style={{ flex: 1 }}
              />
            )}
          </View>
        </Card>

        {/* Monthly Summary & Calendar */}
        <Card>
          <View style={styles.monthHeader}>
            <Pressable onPress={() => setMonth((m) => shiftMonth(m, -1))} style={styles.arrowBtn}>
              <Ionicons name="chevron-back" size={20} color={Colors.primary} />
            </Pressable>
            <Text style={styles.monthLabel}>{month}</Text>
            <Pressable onPress={() => setMonth((m) => shiftMonth(m, 1))} style={styles.arrowBtn}>
              <Ionicons name="chevron-forward" size={20} color={Colors.primary} />
            </Pressable>
          </View>

          <View style={styles.summaryGrid}>
            <View style={styles.sumBox}>
              <Text style={[styles.sumVal, { color: Colors.success }]}>
                {data?.summary.presentDays ?? 0}
              </Text>
              <Text style={styles.sumKey}>Present</Text>
            </View>
            <View style={styles.sumBox}>
              <Text style={[styles.sumVal, { color: Colors.warning }]}>
                {data?.summary.lateDays ?? 0}
              </Text>
              <Text style={styles.sumKey}>Late</Text>
            </View>
            <View style={styles.sumBox}>
              <Text style={[styles.sumVal, { color: Colors.danger }]}>
                {data?.summary.absentDays ?? 0}
              </Text>
              <Text style={styles.sumKey}>Absent</Text>
            </View>
            <View style={styles.sumBox}>
              <Text style={[styles.sumVal, { color: Colors.purple }]}>
                {data?.summary.leaveDays ?? 0}
              </Text>
              <Text style={styles.sumKey}>Leave</Text>
            </View>
            <View style={styles.sumBox}>
              <Text style={[styles.sumVal, { color: Colors.primary }]}>
                {data?.summary.totalWorkingHours ?? 0}h
              </Text>
              <Text style={styles.sumKey}>Hours</Text>
            </View>
          </View>

          {/* Monthly Calendar Indicators */}
          <View style={styles.calGrid}>
            {calEntries.map((entry) => {
              const st = getStatusStyle(entry.status);
              const dayNum = Number(entry.date.slice(8, 10));
              const isSel = selectedCalDay === entry.date;
              return (
                <Pressable
                  key={entry.date}
                  onPress={() => setSelectedCalDay(entry.date)}
                  style={[
                    styles.calDay,
                    { backgroundColor: st.bg },
                    isSel && { borderColor: Colors.primary, borderWidth: 2 },
                  ]}
                >
                  <Text style={[styles.calDayText, { color: st.fg }]}>{dayNum}</Text>
                </Pressable>
              );
            })}
          </View>

          {selectedDayInfo && (
            <View style={styles.selectedInfo}>
              <View style={styles.rowBetween}>
                <Text style={styles.selectedDate}>{selectedDayInfo.date}</Text>
                <StatusBadge status={selectedDayInfo.status} />
              </View>
              <Text style={styles.selectedMeta}>
                In: {selectedDayInfo.checkInLocalTime || "--"} • Out:{" "}
                {selectedDayInfo.checkOutLocalTime || "--"} • Duration:{" "}
                {formatMinutes(selectedDayInfo.workDurationMinutes)}
                {selectedDayInfo.holidayTitle ? ` • ${selectedDayInfo.holidayTitle}` : ""}
              </Text>
            </View>
          )}
        </Card>

        {/* Attendance Correction Action */}
        <Card>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Attendance Corrections</Text>
              <Text style={styles.sub}>Forgot to check in or out? Request an adjustment.</Text>
            </View>
            <Button
              title="Request"
              variant="secondary"
              onPress={() => setShowCorrectionModal(true)}
              style={{ minHeight: 38, paddingHorizontal: 14 }}
            />
          </View>

          <View style={{ marginTop: 12, gap: 10 }}>
            {!correctionsQuery.data?.length ? (
              <Text style={styles.sub}>No correction requests submitted yet.</Text>
            ) : (
              correctionsQuery.data.map((c) => (
                <View key={c.id} style={styles.corrItem}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.corrDate}>
                      {c.requestedDate} • {c.correctionType}
                    </Text>
                    <StatusBadge status={c.status} />
                  </View>
                  <Text style={styles.corrReason}>{c.reason}</Text>
                  {c.reviewNote && (
                    <Text style={styles.corrNote}>HR Note: {c.reviewNote}</Text>
                  )}
                </View>
              ))
            )}
          </View>
        </Card>

        {/* Daily Attendance History */}
        <Card>
          <Text style={[styles.title, { marginBottom: 10 }]}>Monthly Attendance Log</Text>
          {!data?.records?.length ? (
            <EmptyState
              icon="calendar-outline"
              title="No Attendance Records"
              subtitle="Check-ins for this month will appear here."
            />
          ) : (
            data.records.map((rec) => (
              <View key={rec.id} style={styles.histRow}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={styles.histDate}>
                    {rec.attendanceDate} {rec.hasCorrection ? "(Corrected)" : ""}
                  </Text>
                  <Text style={styles.histMeta}>
                    In: {rec.checkInLocalTime || "--"} → Out: {rec.checkOutLocalTime || "--"} •{" "}
                    {formatMinutes(rec.workDurationMinutes)}
                  </Text>
                </View>
                <StatusBadge status={rec.status} />
              </View>
            ))
          )}
        </Card>
      </ScrollView>

      {/* Correction Request Modal */}
      <Modal
        visible={showCorrectionModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowCorrectionModal(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalBackdrop}
        >
          <ScrollView
            contentContainerStyle={[
              styles.modalScroll,
              { paddingBottom: Math.max(insets.bottom + 16, Spacing.xl) },
            ]}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>Request Attendance Correction</Text>

              <Text style={styles.fieldLabel}>Attendance Date (YYYY-MM-DD)</Text>
              <Controller
                control={control}
                name="requestedDate"
                render={({ field: { onChange, value } }) => (
                  <TextInput
                    style={styles.input}
                    value={value}
                    onChangeText={onChange}
                    placeholder="2026-12-04"
                  />
                )}
              />
              {errors.requestedDate && (
                <Text style={styles.errText}>{errors.requestedDate.message}</Text>
              )}

              <Text style={styles.fieldLabel}>Correction Type</Text>
              <Controller
                control={control}
                name="correctionType"
                render={({ field: { onChange, value } }) => (
                  <View style={styles.typeRow}>
                    {(["CHECK_IN", "CHECK_OUT", "BOTH"] as const).map((t) => (
                      <Pressable
                        key={t}
                        onPress={() => onChange(t)}
                        style={[styles.typeChip, value === t && styles.typeChipActive]}
                      >
                        <Text
                          style={[styles.typeText, value === t && styles.typeTextActive]}
                        >
                          {t.replace("_", " ")}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                )}
              />

              {(corrType === "CHECK_IN" || corrType === "BOTH") && (
                <>
                  <Text style={styles.fieldLabel}>Requested Check-In Time (HH:mm 24h)</Text>
                  <Controller
                    control={control}
                    name="requestedCheckInTime"
                    render={({ field: { onChange, value } }) => (
                      <TextInput
                        style={styles.input}
                        value={value}
                        onChangeText={onChange}
                        placeholder="09:00"
                      />
                    )}
                  />
                </>
              )}

              {(corrType === "CHECK_OUT" || corrType === "BOTH") && (
                <>
                  <Text style={styles.fieldLabel}>Requested Check-Out Time (HH:mm 24h)</Text>
                  <Controller
                    control={control}
                    name="requestedCheckOutTime"
                    render={({ field: { onChange, value } }) => (
                      <TextInput
                        style={styles.input}
                        value={value}
                        onChangeText={onChange}
                        placeholder="18:00"
                      />
                    )}
                  />
                </>
              )}

              <Text style={styles.fieldLabel}>Reason</Text>
              <Controller
                control={control}
                name="reason"
                render={({ field: { onChange, value } }) => (
                  <TextInput
                    style={[styles.input, { height: 74, textAlignVertical: "top", paddingTop: 10 }]}
                    multiline
                    value={value}
                    onChangeText={onChange}
                    placeholder="Explain why correction is needed..."
                  />
                )}
              />
              {errors.reason && <Text style={styles.errText}>{errors.reason.message}</Text>}

              <Text style={styles.fieldLabel}>Supporting Note (Optional)</Text>
              <Controller
                control={control}
                name="supportingNote"
                render={({ field: { onChange, value } }) => (
                  <TextInput
                    style={styles.input}
                    value={value}
                    onChangeText={onChange}
                    placeholder="Supervisor confirmation, badge issue, etc."
                  />
                )}
              />

              <View style={styles.btnRow}>
                <Button
                  title="Cancel"
                  variant="outline"
                  onPress={() => setShowCorrectionModal(false)}
                  style={{ flex: 1 }}
                />
                <Button
                  title="Submit"
                  loading={correctionMutation.isPending}
                  onPress={handleSubmit((vals) => correctionMutation.mutate(vals))}
                  style={{ flex: 1 }}
                />
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.lg, gap: Spacing.md, paddingBottom: 32 },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  title: { fontSize: 16, fontWeight: "700", color: Colors.text },
  sub: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  timesRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
    backgroundColor: Colors.surfaceMuted,
    padding: 10,
    borderRadius: Radius.md,
    marginVertical: 12,
  },
  timeItem: { fontSize: 12, fontWeight: "600", color: Colors.text },
  timerBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    backgroundColor: Colors.primarySoft,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
  },
  timerBannerHold: {
    backgroundColor: Colors.warningSoft,
    borderColor: "#FDE68A",
  },
  timerStatusText: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.primary,
  },
  timerHintText: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  timerClock: {
    fontSize: 16,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
    color: Colors.primary,
  },
  btnRow: { flexDirection: "row", gap: 10, marginTop: 6 },
  monthHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  arrowBtn: { padding: 6 },
  monthLabel: { fontSize: 16, fontWeight: "700", color: Colors.text },
  summaryGrid: { flexDirection: "row", justifyContent: "space-between", marginBottom: 14 },
  sumBox: { alignItems: "center", flex: 1 },
  sumVal: { fontSize: 18, fontWeight: "700" },
  sumKey: { fontSize: 11, color: Colors.textSecondary, marginTop: 2 },
  calGrid: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
  calDay: {
    width: "12.6%",
    aspectRatio: 1,
    borderRadius: Radius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  calDayText: { fontSize: 12, fontWeight: "700" },
  selectedInfo: {
    marginTop: 12,
    padding: 10,
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceMuted,
  },
  selectedDate: { fontSize: 13, fontWeight: "700", color: Colors.text },
  selectedMeta: { fontSize: 12, color: Colors.textSecondary, marginTop: 4 },
  corrItem: {
    padding: 12,
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceMuted,
  },
  corrDate: { fontSize: 13, fontWeight: "700", color: Colors.text },
  corrReason: { fontSize: 12, color: Colors.textSecondary, marginTop: 4 },
  corrNote: { fontSize: 11, color: Colors.primary, marginTop: 4 },
  histRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  histDate: { fontSize: 13, fontWeight: "700", color: Colors.text },
  histMeta: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(15, 23, 42, 0.55)", justifyContent: "center" },
  modalScroll: { flexGrow: 1, justifyContent: "center", padding: Spacing.lg },
  modalCard: { backgroundColor: Colors.surface, borderRadius: Radius.xl, padding: Spacing.xl },
  modalTitle: { fontSize: 18, fontWeight: "700", color: Colors.text, marginBottom: 10 },
  fieldLabel: { fontSize: 12, fontWeight: "600", color: Colors.text, marginTop: 10, marginBottom: 4 },
  input: {
    height: 42,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    fontSize: 14,
    color: Colors.text,
  },
  errText: { fontSize: 11, color: Colors.danger, marginTop: 3 },
  typeRow: { flexDirection: "row", gap: 8, marginTop: 4 },
  typeChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
  },
  typeChipActive: { backgroundColor: Colors.primarySoft, borderColor: Colors.primary },
  typeText: { fontSize: 11, fontWeight: "600", color: Colors.textSecondary },
  typeTextActive: { color: Colors.primary },
});
