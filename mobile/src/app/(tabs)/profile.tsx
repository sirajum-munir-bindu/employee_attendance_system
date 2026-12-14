import React, { useEffect, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/lib/api";
import { Colors, Radius, Spacing } from "@/constants/design";
import { disableDailyReminders, enableDailyReminders } from "@/lib/notifications";
import { getRemindersEnabled } from "@/lib/storage";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { LoadingView } from "@/components/ui/StateViews";

interface EmployeeMeResponse {
  employeeCode: string;
  fullName: string;
  phone: string | null;
  joinDate: string;
  department: { name: string };
  designation: { title: string };
  defaultShift: { name: string; startTime: string; endTime: string } | null;
  user: { email: string; role: string };
  leaveSummary: {
    annual: { quota: number; used: number };
    casual: { quota: number; used: number };
    sick: { quota: number; used: number };
  };
}

interface LeaveItem {
  id: string;
  leaveType: "CASUAL" | "SICK" | "ANNUAL" | "UNPAID";
  startDate: string;
  endDate: string;
  reason: string;
  status: string;
}

interface NotificationItem {
  id: string;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

export default function ProfileScreen() {
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const { user, organization, memberships, selectOrganization, signOut } = useAuth();
  const [orgModal, setOrgModal] = useState(false);
  const [localReminders, setLocalReminders] = useState(false);
  const [remindersOverride, setRemindersOverride] = useState<boolean | null>(null);
  const [leaveModal, setLeaveModal] = useState(false);
  const [leaveForm, setLeaveForm] = useState(() => {
    const today = new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
    return {
      leaveType: "CASUAL" as "CASUAL" | "SICK" | "ANNUAL" | "UNPAID",
      startDate: today,
      endDate: today,
      reason: "",
    };
  });
  const [pwModal, setPwModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");

  useEffect(() => {
    getRemindersEnabled().then(setLocalReminders);
  }, []);

  const profileQuery = useQuery({
    queryKey: ["employee-me"],
    enabled: Boolean(user?.employee),
    queryFn: () => apiRequest<EmployeeMeResponse>("/api/employees/me").then((r) => r.data),
  });

  const leavesQuery = useQuery({
    queryKey: ["leaves-me"],
    enabled: Boolean(user?.employee),
    queryFn: () => apiRequest<LeaveItem[]>("/api/leaves?mine=true").then((r) => r.data),
  });

  const notificationsQuery = useQuery({
    queryKey: ["notifications"],
    queryFn: () =>
      apiRequest<{
        items: NotificationItem[];
        unreadCount: number;
        remindersEnabled?: boolean;
      }>("/api/notifications").then((r) => r.data),
  });

  const reminders =
    remindersOverride ?? notificationsQuery.data?.remindersEnabled ?? localReminders;

  const leaveMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/leaves", {
        method: "POST",
        body: JSON.stringify(leaveForm),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["leaves-me"] });
      setLeaveModal(false);
      setLeaveForm((f) => ({ ...f, reason: "" }));
      Alert.alert("Leave Requested", "Your leave request was submitted to HR.");
    },
    onError: (err: Error) => Alert.alert("Error", err.message),
  });

  const pwMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      }),
    onSuccess: () => {
      setPwModal(false);
      setCurrentPassword("");
      setNewPassword("");
      Alert.alert("Password Updated", "Your password has been changed.");
    },
    onError: (err: Error) => Alert.alert("Failed", err.message),
  });

  async function toggleReminders(val: boolean) {
    if (val) {
      const res = await enableDailyReminders();
      setLocalReminders(res.ok);
      setRemindersOverride(res.ok);
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      Alert.alert("Reminders", res.message);
    } else {
      await disableDailyReminders();
      setLocalReminders(false);
      setRemindersOverride(false);
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    }
  }

  if (profileQuery.isLoading && user?.employee) {
    return <LoadingView label="Loading profile..." />;
  }

  const profile = profileQuery.data;

  return (
    <View style={styles.page}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={profileQuery.isRefetching}
            onRefresh={() => {
              profileQuery.refetch();
              leavesQuery.refetch();
              notificationsQuery.refetch();
            }}
          />
        }
      >
        <Card>
          <View style={styles.headerRow}>
            <Avatar name={profile?.fullName || user?.email || "User"} size={58} />
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{profile?.fullName || user?.email}</Text>
              <Text style={styles.role}>
                {profile?.designation.title || user?.role} •{" "}
                {profile?.department.name || "Administration"}
              </Text>
              <Text style={styles.code}>
                ID: {profile?.employeeCode || "ADMIN"} • {user?.email}
              </Text>
              {organization && (
                <Text style={[styles.code, { marginTop: 2, color: Colors.primary }]}>
                  {organization.name} ({organization.code})
                </Text>
              )}
            </View>
          </View>

          {profile && (
            <View style={styles.detailBox}>
              <View style={styles.detailRow}>
                <Text style={styles.detailKey}>Default Shift</Text>
                <Text style={styles.detailVal}>
                  {profile.defaultShift
                    ? `${profile.defaultShift.name} (${profile.defaultShift.startTime}-${profile.defaultShift.endTime})`
                    : "Standard"}
                </Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailKey}>Phone</Text>
                <Text style={styles.detailVal}>{profile.phone || "—"}</Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailKey}>Joined</Text>
                <Text style={styles.detailVal}>{String(profile.joinDate).slice(0, 10)}</Text>
              </View>
            </View>
          )}
        </Card>

        {profile && (
          <Card>
            <View style={styles.rowBetween}>
              <Text style={styles.sectionTitle}>Leave Balance & Requests</Text>
              <Button
                title="Request Leave"
                variant="secondary"
                onPress={() => setLeaveModal(true)}
                style={{ minHeight: 36, paddingHorizontal: 12 }}
              />
            </View>
            <View style={styles.leaveRow}>
              <View style={styles.leaveBox}>
                <Text style={styles.leaveNum}>
                  {profile.leaveSummary.annual.quota - profile.leaveSummary.annual.used}
                </Text>
                <Text style={styles.leaveLbl}>Annual Left</Text>
              </View>
              <View style={styles.leaveBox}>
                <Text style={styles.leaveNum}>
                  {profile.leaveSummary.casual.quota - profile.leaveSummary.casual.used}
                </Text>
                <Text style={styles.leaveLbl}>Casual Left</Text>
              </View>
              <View style={styles.leaveBox}>
                <Text style={styles.leaveNum}>
                  {profile.leaveSummary.sick.quota - profile.leaveSummary.sick.used}
                </Text>
                <Text style={styles.leaveLbl}>Sick Left</Text>
              </View>
            </View>

            {leavesQuery.data?.slice(0, 4).map((l) => (
              <View key={l.id} style={styles.leaveItem}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={styles.leaveType}>
                    {l.leaveType} ({l.startDate} → {l.endDate})
                  </Text>
                  <Text style={styles.leaveReason}>{l.reason}</Text>
                </View>
                <StatusBadge status={l.status} />
              </View>
            ))}
          </Card>
        )}

        <Card>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={styles.sectionTitle}>Daily Attendance Reminders</Text>
              <Text style={styles.sub}>
                Background push alerts for check-in & daily work report deadlines
              </Text>
            </View>
            <Switch
              value={reminders}
              onValueChange={toggleReminders}
              trackColor={{ false: Colors.border, true: Colors.primaryBorder }}
              thumbColor={reminders ? Colors.primary : Colors.textMuted}
            />
          </View>
        </Card>

        <Card>
          <Text style={[styles.sectionTitle, { marginBottom: 8 }]}>Notifications</Text>
          {!notificationsQuery.data?.items?.length ? (
            <Text style={styles.sub}>No notifications yet.</Text>
          ) : (
            notificationsQuery.data.items.slice(0, 5).map((n) => (
              <View key={n.id} style={styles.notifRow}>
                <Text style={styles.notifTitle}>{n.title}</Text>
                <Text style={styles.notifBody}>{n.body}</Text>
              </View>
            ))
          )}
        </Card>

        <View style={{ gap: 10 }}>
          {memberships.length > 1 && (
            <Button
              title={`Switch Organization (${memberships.length})`}
              variant="outline"
              onPress={() => setOrgModal(true)}
            />
          )}
          <Button
            title="Change Password"
            variant="outline"
            onPress={() => setPwModal(true)}
          />
          <Button title="Sign Out" variant="danger" onPress={() => signOut()} />
        </View>
      </ScrollView>

      {/* Switch Organization Modal */}
      <Modal
        visible={orgModal}
        transparent
        animationType="slide"
        onRequestClose={() => setOrgModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Switch Organization</Text>
            <View style={{ gap: 8, marginBottom: 14 }}>
              {memberships.map((m) => (
                <Pressable
                  key={m.organizationId}
                  onPress={async () => {
                    try {
                      await selectOrganization(m.organizationId);
                      setOrgModal(false);
                    } catch (err) {
                      Alert.alert(
                        "Error",
                        err instanceof Error ? err.message : "Failed to switch organization",
                      );
                    }
                  }}
                  style={[
                    styles.leaveItem,
                    {
                      borderWidth: 1,
                      borderColor:
                        m.organizationId === organization?.id ? Colors.primary : Colors.border,
                      borderRadius: Radius.md,
                      paddingHorizontal: 12,
                    },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.leaveType}>{m.name}</Text>
                    <Text style={styles.leaveReason}>
                      {m.code} • {m.orgRole}
                    </Text>
                  </View>
                  {m.organizationId === organization?.id && <StatusBadge status="ACTIVE" />}
                </Pressable>
              ))}
            </View>
            <Button title="Close" variant="outline" onPress={() => setOrgModal(false)} />
          </View>
        </View>
      </Modal>

      {/* Request Leave Modal */}
      <Modal
        visible={leaveModal}
        transparent
        animationType="slide"
        onRequestClose={() => setLeaveModal(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalBackdrop}
        >
          <ScrollView
            contentContainerStyle={[
              styles.modalScroll,
              { paddingBottom: Math.max(insets.bottom + 12, Spacing.lg) },
            ]}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>Request Leave</Text>
              <View style={styles.chipRow}>
                {(["CASUAL", "SICK", "ANNUAL", "UNPAID"] as const).map((t) => (
                  <Pressable
                    key={t}
                    onPress={() => setLeaveForm({ ...leaveForm, leaveType: t })}
                    style={[
                      styles.chip,
                      leaveForm.leaveType === t && styles.chipActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        leaveForm.leaveType === t && styles.chipTextActive,
                      ]}
                    >
                      {t}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <Text style={styles.fieldLabel}>Start Date (YYYY-MM-DD)</Text>
              <TextInput
                style={styles.input}
                value={leaveForm.startDate}
                onChangeText={(v) => setLeaveForm({ ...leaveForm, startDate: v })}
              />
              <Text style={styles.fieldLabel}>End Date (YYYY-MM-DD)</Text>
              <TextInput
                style={styles.input}
                value={leaveForm.endDate}
                onChangeText={(v) => setLeaveForm({ ...leaveForm, endDate: v })}
              />
              <Text style={styles.fieldLabel}>Reason</Text>
              <TextInput
                style={[styles.input, { height: 70, textAlignVertical: "top", paddingTop: 10 }]}
                multiline
                value={leaveForm.reason}
                onChangeText={(v) => setLeaveForm({ ...leaveForm, reason: v })}
                placeholder="Reason for leave..."
              />
              <View style={styles.btnRow}>
                <Button
                  title="Cancel"
                  variant="outline"
                  onPress={() => setLeaveModal(false)}
                  style={{ flex: 1 }}
                />
                <Button
                  title="Submit"
                  loading={leaveMutation.isPending}
                  onPress={() => leaveMutation.mutate()}
                  style={{ flex: 1 }}
                />
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* Change Password Modal */}
      <Modal
        visible={pwModal}
        transparent
        animationType="fade"
        onRequestClose={() => setPwModal(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalBackdrop}
        >
          <ScrollView
            contentContainerStyle={[
              styles.modalScroll,
              { paddingBottom: Math.max(insets.bottom + 12, Spacing.lg) },
            ]}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>Change Password</Text>
              <Text style={styles.fieldLabel}>Current Password</Text>
              <TextInput
                style={styles.input}
                secureTextEntry
                value={currentPassword}
                onChangeText={setCurrentPassword}
              />
              <Text style={styles.fieldLabel}>New Password (min 8 chars)</Text>
              <TextInput
                style={styles.input}
                secureTextEntry
                value={newPassword}
                onChangeText={setNewPassword}
              />
              <View style={styles.btnRow}>
                <Button
                  title="Cancel"
                  variant="outline"
                  onPress={() => setPwModal(false)}
                  style={{ flex: 1 }}
                />
                <Button
                  title="Update"
                  loading={pwMutation.isPending}
                  onPress={() => pwMutation.mutate()}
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
  content: { padding: Spacing.lg, gap: Spacing.md, paddingBottom: 36 },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  name: { fontSize: 18, fontWeight: "700", color: Colors.text },
  role: { fontSize: 13, color: Colors.textSecondary, marginTop: 2 },
  code: { fontSize: 12, color: Colors.primary, fontWeight: "600", marginTop: 2 },
  detailBox: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    gap: 8,
  },
  detailRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
  detailKey: { fontSize: 13, color: Colors.textSecondary },
  detailVal: { fontSize: 13, fontWeight: "600", color: Colors.text, flex: 1, textAlign: "right" },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  sectionTitle: { fontSize: 15, fontWeight: "700", color: Colors.text },
  sub: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  leaveRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 12,
    marginBottom: 8,
  },
  leaveBox: {
    flex: 1,
    backgroundColor: Colors.surfaceMuted,
    borderRadius: Radius.md,
    padding: 10,
    alignItems: "center",
  },
  leaveNum: { fontSize: 18, fontWeight: "700", color: Colors.primary },
  leaveLbl: { fontSize: 11, color: Colors.textSecondary, marginTop: 2 },
  leaveItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 10,
    marginTop: 10,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  leaveType: { fontSize: 13, fontWeight: "600", color: Colors.text },
  leaveReason: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  notifRow: {
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  notifTitle: { fontSize: 13, fontWeight: "700", color: Colors.text },
  notifBody: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "center",
  },
  modalScroll: { flexGrow: 1, justifyContent: "center", padding: Spacing.lg },
  modalCard: { backgroundColor: Colors.surface, borderRadius: Radius.xl, padding: Spacing.xl },
  modalTitle: { fontSize: 18, fontWeight: "700", color: Colors.text, marginBottom: 10 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 6 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  chipActive: { backgroundColor: Colors.primarySoft, borderColor: Colors.primary },
  chipText: { fontSize: 11, fontWeight: "600", color: Colors.textSecondary },
  chipTextActive: { color: Colors.primary },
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
  btnRow: { flexDirection: "row", gap: 10, marginTop: 14 },
});
