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
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Ionicons } from "@expo/vector-icons";
import { apiRequest } from "@/lib/api";
import { Colors, Radius, Spacing, formatMinutes } from "@/constants/design";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState, LoadingView } from "@/components/ui/StateViews";

interface WorkActivity {
  id: string;
  activityDate: string;
  title: string;
  description: string;
  departmentOrProject: string;
  taskCategory: string;
  status: "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED" | "ON_HOLD";
  priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  timeSpentMinutes: number;
  completionPercentage: number;
  attachmentName: string | null;
}

interface WorkReport {
  id: string;
  reportDate: string;
  summary: string | null;
  totalMinutesSpent: number;
  completionPercentage: number;
  status: string;
  canEdit: boolean;
  lockReason: string | null;
  completedCount: number;
  pendingCount: number;
  activities: WorkActivity[];
}

interface WorkReportsMeResponse {
  timezone: string;
  deadlineTime: string;
  selectedDate: string;
  currentReport: WorkReport | null;
  recentReports: WorkReport[];
}

const activitySchema = z.object({
  title: z.string().trim().min(2, "Title is required"),
  description: z.string().trim().min(3, "Description is required"),
  departmentOrProject: z.string().trim().min(1, "Project/department is required"),
  taskCategory: z.string().trim().min(1, "Category is required"),
  status: z.enum(["NOT_STARTED", "IN_PROGRESS", "COMPLETED", "ON_HOLD"]),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]),
  timeSpentMinutes: z.coerce.number().int().min(0).max(1440),
  completionPercentage: z.coerce.number().int().min(0).max(100),
  attachmentName: z.string().optional(),
});

type ActivityFormValues = z.infer<typeof activitySchema>;

export default function WorkUpdateScreen() {
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const [selectedDate, setSelectedDate] = useState(() =>
    new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10),
  );
  const [modalVisible, setModalVisible] = useState(false);
  const [editingActivity, setEditingActivity] = useState<WorkActivity | null>(null);
  const [submitModal, setSubmitModal] = useState(false);
  const [reportSummary, setReportSummary] = useState("");

  const workQuery = useQuery({
    queryKey: ["work-reports-me", selectedDate],
    queryFn: () =>
      apiRequest<WorkReportsMeResponse>(`/api/work-reports/me?date=${selectedDate}`).then(
        (r) => r.data,
      ),
  });

  const {
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ActivityFormValues>({
    resolver: zodResolver(activitySchema),
    defaultValues: {
      title: "",
      description: "",
      departmentOrProject: "Core Platform",
      taskCategory: "Development",
      status: "IN_PROGRESS",
      priority: "MEDIUM",
      timeSpentMinutes: 60,
      completionPercentage: 50,
      attachmentName: "",
    },
  });

  const saveActivityMutation = useMutation({
    mutationFn: (values: ActivityFormValues) => {
      if (editingActivity) {
        return apiRequest(`/api/work-activities/${editingActivity.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            ...values,
            attachmentName: values.attachmentName || null,
          }),
        });
      }
      return apiRequest("/api/work-activities", {
        method: "POST",
        body: JSON.stringify({
          ...values,
          activityDate: selectedDate,
          attachmentName: values.attachmentName || null,
        }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["work-reports-me"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-me"] });
      setModalVisible(false);
      setEditingActivity(null);
    },
    onError: (err: Error) => Alert.alert("Could Not Save", err.message),
  });

  const deleteActivityMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/work-activities/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["work-reports-me"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-me"] });
    },
    onError: (err: Error) => Alert.alert("Delete Failed", err.message),
  });

  const submitReportMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/work-reports/submit", {
        method: "POST",
        body: JSON.stringify({
          reportDate: selectedDate,
          summary: reportSummary || null,
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["work-reports-me"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-me"] });
      setSubmitModal(false);
      Alert.alert("Report Submitted", "Your daily work report has been submitted.");
    },
    onError: (err: Error) => Alert.alert("Submission Failed", err.message),
  });

  function openNewActivity() {
    setEditingActivity(null);
    reset({
      title: "",
      description: "",
      departmentOrProject: "Core Platform",
      taskCategory: "Development",
      status: "IN_PROGRESS",
      priority: "MEDIUM",
      timeSpentMinutes: 60,
      completionPercentage: 50,
      attachmentName: "",
    });
    setModalVisible(true);
  }

  function openEditActivity(act: WorkActivity) {
    setEditingActivity(act);
    reset({
      title: act.title,
      description: act.description,
      departmentOrProject: act.departmentOrProject,
      taskCategory: act.taskCategory,
      status: act.status,
      priority: act.priority,
      timeSpentMinutes: act.timeSpentMinutes,
      completionPercentage: act.completionPercentage,
      attachmentName: act.attachmentName ?? "",
    });
    setModalVisible(true);
  }

  if (workQuery.isLoading) {
    return <LoadingView label="Loading work updates..." />;
  }

  const report = workQuery.data?.currentReport;
  const canEdit = report ? report.canEdit : true;
  const activities = report?.activities ?? [];

  return (
    <View style={styles.page}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={workQuery.isRefetching}
            onRefresh={() => {
              void workQuery.refetch();
            }}
          />
        }
      >
        {/* Daily Summary Card */}
        <Card>
          <View style={styles.rowBetween}>
            <View>
              <Text style={styles.title}>Daily Work Report</Text>
              <Text style={styles.sub}>
                Date: {selectedDate} • Deadline: {workQuery.data?.deadlineTime}
              </Text>
            </View>
            <StatusBadge status={report?.status || "DRAFT"} />
          </View>

          <View style={styles.metricsRow}>
            <View style={styles.metricBox}>
              <Text style={styles.metricVal}>{report?.completedCount ?? 0}</Text>
              <Text style={styles.metricKey}>Completed</Text>
            </View>
            <View style={styles.metricBox}>
              <Text style={styles.metricVal}>{report?.pendingCount ?? 0}</Text>
              <Text style={styles.metricKey}>Pending</Text>
            </View>
            <View style={styles.metricBox}>
              <Text style={styles.metricVal}>
                {formatMinutes(report?.totalMinutesSpent ?? 0)}
              </Text>
              <Text style={styles.metricKey}>Time Logged</Text>
            </View>
            <View style={styles.metricBox}>
              <Text style={styles.metricVal}>{report?.completionPercentage ?? 0}%</Text>
              <Text style={styles.metricKey}>Progress</Text>
            </View>
          </View>

          {report?.lockReason && (
            <View style={styles.lockBanner}>
              <Ionicons name="lock-closed" size={14} color={Colors.warning} />
              <Text style={styles.lockText}>{report.lockReason}</Text>
            </View>
          )}

          <View style={styles.btnRow}>
            <Button
              title="+ Add Activity"
              disabled={!canEdit}
              onPress={openNewActivity}
              style={{ flex: 1 }}
            />
            <Button
              title={report?.status === "SUBMITTED" ? "Re-submit" : "Submit Report"}
              variant="success"
              disabled={!canEdit || activities.length === 0}
              onPress={() => {
                setReportSummary(report?.summary ?? "");
                setSubmitModal(true);
              }}
              style={{ flex: 1 }}
            />
          </View>
        </Card>

        {/* Activities List */}
        <Card>
          <Text style={[styles.title, { marginBottom: 10 }]}>
            Work Activities ({activities.length})
          </Text>
          {activities.length === 0 ? (
            <EmptyState
              icon="briefcase-outline"
              title="No Activities Logged"
              subtitle="Add tasks you worked on today to build your daily work report."
              actionTitle={canEdit ? "Add First Activity" : undefined}
              onAction={canEdit ? openNewActivity : undefined}
            />
          ) : (
            <View style={{ gap: 10 }}>
              {activities.map((act) => (
                <View key={act.id} style={styles.actCard}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.actTitle}>{act.title}</Text>
                    <StatusBadge status={act.status} />
                  </View>
                  <Text style={styles.actDesc}>{act.description}</Text>
                  <Text style={styles.actMeta}>
                    {act.departmentOrProject} • {act.taskCategory} • Priority: {act.priority}
                  </Text>
                  <View style={[styles.rowBetween, { marginTop: 8 }]}>
                    <Text style={styles.actTime}>
                      {formatMinutes(act.timeSpentMinutes)} • {act.completionPercentage}%
                    </Text>
                    {canEdit && (
                      <View style={{ flexDirection: "row", gap: 14 }}>
                        <Pressable onPress={() => openEditActivity(act)}>
                          <Text style={styles.editLink}>Edit</Text>
                        </Pressable>
                        <Pressable
                          onPress={() =>
                            Alert.alert("Delete Activity", "Remove this work activity?", [
                              { text: "Cancel", style: "cancel" },
                              {
                                text: "Delete",
                                style: "destructive",
                                onPress: () => deleteActivityMutation.mutate(act.id),
                              },
                            ])
                          }
                        >
                          <Text style={styles.deleteLink}>Delete</Text>
                        </Pressable>
                      </View>
                    )}
                  </View>
                </View>
              ))}
            </View>
          )}
        </Card>

        {/* Recent Reports */}
        <Card>
          <Text style={[styles.title, { marginBottom: 8 }]}>Recent Reports</Text>
          {workQuery.data?.recentReports.map((rep) => (
            <Pressable
              key={rep.id}
              onPress={() => setSelectedDate(rep.reportDate)}
              style={styles.recentRow}
            >
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.recentDate}>{rep.reportDate}</Text>
                <Text style={styles.recentSub}>
                  {rep.activities.length} activities • {formatMinutes(rep.totalMinutesSpent)} •{" "}
                  {rep.completionPercentage}%
                </Text>
              </View>
              <StatusBadge status={rep.status} />
            </Pressable>
          ))}
        </Card>
      </ScrollView>

      {/* Add/Edit Activity Modal */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setModalVisible(false)}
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
              <Text style={styles.modalTitle}>
                {editingActivity ? "Edit Work Activity" : "Log Work Activity"}
              </Text>

              <Text style={styles.fieldLabel}>Work Title</Text>
              <Controller
                control={control}
                name="title"
                render={({ field: { onChange, value } }) => (
                  <TextInput
                    style={styles.input}
                    value={value}
                    onChangeText={onChange}
                    placeholder="e.g., Implement roster filter API"
                  />
                )}
              />
              {errors.title && <Text style={styles.errText}>{errors.title.message}</Text>}

              <Text style={styles.fieldLabel}>Description</Text>
              <Controller
                control={control}
                name="description"
                render={({ field: { onChange, value } }) => (
                  <TextInput
                    style={[styles.input, { height: 72, textAlignVertical: "top", paddingTop: 10 }]}
                    multiline
                    value={value}
                    onChangeText={onChange}
                    placeholder="Details of work completed or in progress..."
                  />
                )}
              />
              {errors.description && (
                <Text style={styles.errText}>{errors.description.message}</Text>
              )}

              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Department / Project</Text>
                  <Controller
                    control={control}
                    name="departmentOrProject"
                    render={({ field: { onChange, value } }) => (
                      <TextInput style={styles.input} value={value} onChangeText={onChange} />
                    )}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Task Category</Text>
                  <Controller
                    control={control}
                    name="taskCategory"
                    render={({ field: { onChange, value } }) => (
                      <TextInput style={styles.input} value={value} onChangeText={onChange} />
                    )}
                  />
                </View>
              </View>

              <Text style={styles.fieldLabel}>Task Status</Text>
              <Controller
                control={control}
                name="status"
                render={({ field: { onChange, value } }) => (
                  <View style={styles.chipWrap}>
                    {(["NOT_STARTED", "IN_PROGRESS", "COMPLETED", "ON_HOLD"] as const).map(
                      (s) => (
                        <Pressable
                          key={s}
                          onPress={() => onChange(s)}
                          style={[styles.miniChip, value === s && styles.miniChipActive]}
                        >
                          <Text
                            style={[
                              styles.miniChipText,
                              value === s && styles.miniChipTextActive,
                            ]}
                          >
                            {s.replace("_", " ")}
                          </Text>
                        </Pressable>
                      ),
                    )}
                  </View>
                )}
              />

              <Text style={styles.fieldLabel}>Priority</Text>
              <Controller
                control={control}
                name="priority"
                render={({ field: { onChange, value } }) => (
                  <View style={styles.chipWrap}>
                    {(["LOW", "MEDIUM", "HIGH", "URGENT"] as const).map((p) => (
                      <Pressable
                        key={p}
                        onPress={() => onChange(p)}
                        style={[styles.miniChip, value === p && styles.miniChipActive]}
                      >
                        <Text
                          style={[
                            styles.miniChipText,
                            value === p && styles.miniChipTextActive,
                          ]}
                        >
                          {p}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                )}
              />

              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Time Spent (Minutes)</Text>
                  <Controller
                    control={control}
                    name="timeSpentMinutes"
                    render={({ field: { onChange, value } }) => (
                      <TextInput
                        style={styles.input}
                        keyboardType="numeric"
                        value={String(value)}
                        onChangeText={onChange}
                      />
                    )}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Completion (%)</Text>
                  <Controller
                    control={control}
                    name="completionPercentage"
                    render={({ field: { onChange, value } }) => (
                      <TextInput
                        style={styles.input}
                        keyboardType="numeric"
                        value={String(value)}
                        onChangeText={onChange}
                      />
                    )}
                  />
                </View>
              </View>

              <Text style={styles.fieldLabel}>Attachment Reference (Optional)</Text>
              <Controller
                control={control}
                name="attachmentName"
                render={({ field: { onChange, value } }) => (
                  <TextInput
                    style={styles.input}
                    value={value}
                    onChangeText={onChange}
                    placeholder="PR #142, design-spec.pdf, etc."
                  />
                )}
              />

              <View style={[styles.btnRow, { marginTop: 14 }]}>
                <Button
                  title="Cancel"
                  variant="outline"
                  onPress={() => setModalVisible(false)}
                  style={{ flex: 1 }}
                />
                <Button
                  title="Save"
                  loading={saveActivityMutation.isPending}
                  onPress={handleSubmit((vals) => saveActivityMutation.mutate(vals))}
                  style={{ flex: 1 }}
                />
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* Submit Report Modal */}
      <Modal
        visible={submitModal}
        transparent
        animationType="fade"
        onRequestClose={() => setSubmitModal(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalBackdrop}
        >
          <View style={[styles.modalCard, { margin: Spacing.lg }]}>
            <Text style={styles.modalTitle}>Submit Daily Work Report</Text>
            <Text style={styles.sub}>
              Add an executive summary for your {activities.length} logged activities.
            </Text>
            <TextInput
              style={[styles.input, { height: 84, textAlignVertical: "top", paddingTop: 10, marginTop: 12 }]}
              multiline
              placeholder="Summary of today's progress and blockers..."
              value={reportSummary}
              onChangeText={setReportSummary}
            />
            <View style={[styles.btnRow, { marginTop: 14 }]}>
              <Button
                title="Cancel"
                variant="outline"
                onPress={() => setSubmitModal(false)}
                style={{ flex: 1 }}
              />
              <Button
                title="Submit"
                variant="success"
                loading={submitReportMutation.isPending}
                onPress={() => submitReportMutation.mutate()}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.lg, gap: Spacing.md, paddingBottom: 32 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  title: { fontSize: 16, fontWeight: "700", color: Colors.text },
  sub: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  metricsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    backgroundColor: Colors.surfaceMuted,
    borderRadius: Radius.md,
    padding: 12,
    marginVertical: 12,
  },
  metricBox: { alignItems: "center", flex: 1 },
  metricVal: { fontSize: 16, fontWeight: "700", color: Colors.text },
  metricKey: { fontSize: 11, color: Colors.textSecondary, marginTop: 2 },
  lockBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.warningSoft,
    padding: 10,
    borderRadius: Radius.sm,
    marginBottom: 10,
  },
  lockText: { flex: 1, fontSize: 12, color: Colors.warning, fontWeight: "600" },
  btnRow: { flexDirection: "row", gap: 10 },
  actCard: {
    padding: 12,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  actTitle: { fontSize: 14, fontWeight: "700", color: Colors.text, flex: 1, paddingRight: 8 },
  actDesc: { fontSize: 12, color: Colors.textSecondary, marginTop: 4 },
  actMeta: { fontSize: 11, color: Colors.textMuted, marginTop: 6 },
  actTime: { fontSize: 12, fontWeight: "600", color: Colors.primary },
  editLink: { fontSize: 12, fontWeight: "700", color: Colors.primary },
  deleteLink: { fontSize: 12, fontWeight: "700", color: Colors.danger },
  recentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  recentDate: { fontSize: 13, fontWeight: "700", color: Colors.text },
  recentSub: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(15, 23, 42, 0.55)", justifyContent: "center" },
  modalScroll: { flexGrow: 1, justifyContent: "center", padding: Spacing.lg },
  modalCard: { backgroundColor: Colors.surface, borderRadius: Radius.xl, padding: Spacing.xl },
  modalTitle: { fontSize: 18, fontWeight: "700", color: Colors.text },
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
  twoCol: { flexDirection: "row", gap: 10 },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 2 },
  miniChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  miniChipActive: { backgroundColor: Colors.primarySoft, borderColor: Colors.primary },
  miniChipText: { fontSize: 11, fontWeight: "600", color: Colors.textSecondary },
  miniChipTextActive: { color: Colors.primary },
});
