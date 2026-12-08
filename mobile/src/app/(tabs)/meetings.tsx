import React, { useCallback, useMemo, useState } from "react";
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
import { useFocusEffect } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/lib/api";
import { Colors, Radius, Spacing } from "@/constants/design";
import { addIsoDays, getDhakaTodayIso } from "@/lib/roster-hours";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState, LoadingView } from "@/components/ui/StateViews";

interface EmployeeOption {
  id: string;
  employeeCode: string;
  fullName: string;
  department: { name: string };
}

interface MeetingRecord {
  id: string;
  title: string;
  meetingDate: string;
  notes: string | null;
  attendees: Array<{
    id: string;
    employee: {
      id: string;
      employeeCode: string;
      fullName: string;
      department: { name: string };
      designation: { title: string };
    };
  }>;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export default function AdminMeetingsScreen() {
  const { user } = useAuth();
  const isAdmin = user?.role === "ADMIN" || user?.role === "HR_MANAGER";
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [dateFilter, setDateFilter] = useState<"ALL" | "TODAY">("ALL");
  const [modalVisible, setModalVisible] = useState(false);
  const [editingMeeting, setEditingMeeting] = useState<MeetingRecord | null>(null);
  const [empSearch, setEmpSearch] = useState("");

  const [meetingDate, setMeetingDate] = useState(getDhakaTodayIso);
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);

  const todayIso = getDhakaTodayIso();

  const meetingsQuery = useQuery({
    queryKey: ["admin-meetings", dateFilter],
    enabled: isAdmin,
    staleTime: 0,
    queryFn: () => {
      const qs = dateFilter === "TODAY" ? `?from=${todayIso}&to=${todayIso}` : "";
      return apiRequest<MeetingRecord[]>(`/api/meetings${qs}`).then((r) => r.data);
    },
  });

  const employeesQuery = useQuery({
    queryKey: ["admin-meeting-employees"],
    enabled: isAdmin,
    queryFn: () =>
      apiRequest<EmployeeOption[]>(
        "/api/employees?limit=100&isActive=true&sortBy=fullName",
      ).then((r) => r.data),
  });

  const { refetch } = meetingsQuery;

  useFocusEffect(
    useCallback(() => {
      if (isAdmin) {
        void refetch();
      }
    }, [isAdmin, refetch]),
  );

  const saveMutation = useMutation({
    mutationFn: (payload: {
      id?: string;
      meetingDate: string;
      title?: string;
      notes?: string | null;
      employeeIds: string[];
    }) => {
      const body = JSON.stringify({
        meetingDate: payload.meetingDate,
        title: payload.title || undefined,
        notes: payload.notes || null,
        employeeIds: payload.employeeIds,
      });
      if (payload.id) {
        return apiRequest<MeetingRecord>(`/api/meetings/${payload.id}`, {
          method: "PATCH",
          body,
        });
      }
      return apiRequest<MeetingRecord>("/api/meetings", {
        method: "POST",
        body,
      });
    },
    onSuccess: (_res, variables) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-meetings"] });
      setModalVisible(false);
      setEditingMeeting(null);
      Alert.alert(
        "Saved",
        variables.id
          ? "Meeting attendance updated."
          : "Meeting attendance recorded.",
      );
    },
    onError: (err: Error) => {
      Alert.alert("Save Failed", err.message);
    },
  });

  const filteredMeetings = useMemo(() => {
    const rows = meetingsQuery.data ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.meetingDate.includes(q) ||
        (m.notes ?? "").toLowerCase().includes(q) ||
        m.attendees.some(
          (a) =>
            a.employee.fullName.toLowerCase().includes(q) ||
            a.employee.employeeCode.toLowerCase().includes(q),
        ),
    );
  }, [meetingsQuery.data, search]);

  const filteredEmployees = useMemo(() => {
    const list = employeesQuery.data ?? [];
    const q = empSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (e) =>
        e.fullName.toLowerCase().includes(q) ||
        e.employeeCode.toLowerCase().includes(q) ||
        e.department.name.toLowerCase().includes(q),
    );
  }, [employeesQuery.data, empSearch]);

  if (!isAdmin) {
    return (
      <View style={styles.page}>
        <EmptyState
          icon="lock-closed-outline"
          title="Admin Access Required"
          subtitle="Only administrators and HR managers can record and manage meeting attendance."
        />
      </View>
    );
  }

  function openCreateModal() {
    setEditingMeeting(null);
    setMeetingDate(getDhakaTodayIso());
    setTitle("");
    setNotes("");
    setSelectedEmployeeIds([]);
    setEmpSearch("");
    setModalVisible(true);
  }

  function openEditModal(meeting: MeetingRecord) {
    setEditingMeeting(meeting);
    setMeetingDate(meeting.meetingDate);
    setTitle(meeting.title === "Team Meeting" ? "" : meeting.title);
    setNotes(meeting.notes ?? "");
    setSelectedEmployeeIds(meeting.attendees.map((a) => a.employee.id));
    setEmpSearch("");
    setModalVisible(true);
  }

  function toggleEmployee(employeeId: string) {
    setSelectedEmployeeIds((prev) =>
      prev.includes(employeeId)
        ? prev.filter((id) => id !== employeeId)
        : [...prev, employeeId],
    );
  }

  function selectAllFiltered() {
    const merged = new Set(selectedEmployeeIds);
    for (const emp of filteredEmployees) {
      merged.add(emp.id);
    }
    setSelectedEmployeeIds(Array.from(merged));
  }

  function handleSave() {
    const trimmedDate = meetingDate.trim();
    if (!ISO_DATE_RE.test(trimmedDate)) {
      Alert.alert("Invalid Date", "Please enter the meeting date in YYYY-MM-DD format.");
      return;
    }
    if (selectedEmployeeIds.length === 0) {
      Alert.alert(
        "Select Employees",
        "Please select at least one employee who attended the meeting.",
      );
      return;
    }

    saveMutation.mutate({
      id: editingMeeting?.id,
      meetingDate: trimmedDate,
      title: title.trim() || undefined,
      notes: notes.trim() || null,
      employeeIds: selectedEmployeeIds,
    });
  }

  return (
    <View style={styles.page}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={meetingsQuery.isRefetching}
            onRefresh={() => {
              void meetingsQuery.refetch();
              void employeesQuery.refetch();
            }}
          />
        }
      >
        {/* Top Action & Filter Card */}
        <Card style={styles.headerCard}>
          <View style={styles.topRow}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={styles.pageTitle}>Meeting Attendance</Text>
              <Text style={styles.pageSub}>
                Create a meeting date and record attending employees
              </Text>
            </View>
            <Button
              title="+ Add Meeting"
              onPress={openCreateModal}
              style={{ minHeight: 40, paddingHorizontal: 14 }}
            />
          </View>

          <View style={styles.searchBox}>
            <Ionicons name="search-outline" size={16} color={Colors.textMuted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search employee name, title, or date..."
              placeholderTextColor={Colors.textMuted}
              value={search}
              onChangeText={setSearch}
            />
            {search.length > 0 && (
              <Pressable onPress={() => setSearch("")}>
                <Ionicons name="close-circle" size={16} color={Colors.textMuted} />
              </Pressable>
            )}
          </View>

          <View style={styles.filterRow}>
            <Pressable
              onPress={() => setDateFilter("ALL")}
              style={[styles.filterPill, dateFilter === "ALL" && styles.filterPillActive]}
            >
              <Text
                style={[
                  styles.filterText,
                  dateFilter === "ALL" && styles.filterTextActive,
                ]}
              >
                All Meetings
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setDateFilter("TODAY")}
              style={[styles.filterPill, dateFilter === "TODAY" && styles.filterPillActive]}
            >
              <Text
                style={[
                  styles.filterText,
                  dateFilter === "TODAY" && styles.filterTextActive,
                ]}
              >
                Today ({todayIso})
              </Text>
            </Pressable>
            <Text style={styles.totalCount}>
              {filteredMeetings.length} {filteredMeetings.length === 1 ? "meeting" : "meetings"}
            </Text>
          </View>
        </Card>

        {/* Meetings List */}
        {meetingsQuery.isLoading ? (
          <LoadingView label="Loading meeting attendance..." />
        ) : filteredMeetings.length === 0 ? (
          <Card>
            <EmptyState
              icon="calendar-outline"
              title="No Meeting Attendance Yet"
              subtitle='Tap "+ Add Meeting" to choose a date and add the employees who attended.'
            />
          </Card>
        ) : (
          filteredMeetings.map((meeting) => (
            <Card key={meeting.id} style={styles.meetingCard}>
              <View style={styles.meetingTop}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <View style={styles.meetingMetaRow}>
                    <View style={styles.dateBadge}>
                      <Ionicons name="calendar-outline" size={13} color={Colors.primary} />
                      <Text style={styles.dateBadgeText}>{meeting.meetingDate}</Text>
                    </View>
                    <View style={styles.countBadge}>
                      <Ionicons name="people-outline" size={13} color={Colors.success} />
                      <Text style={styles.countBadgeText}>
                        {meeting.attendees.length} Attended
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.meetingTitle}>{meeting.title}</Text>
                  {meeting.notes ? (
                    <Text style={styles.meetingNotes}>{meeting.notes}</Text>
                  ) : null}
                </View>

                <View style={styles.iconActions}>
                  <Pressable
                    onPress={() => openEditModal(meeting)}
                    style={styles.iconBtn}
                    hitSlop={6}
                  >
                    <Ionicons name="create-outline" size={18} color={Colors.primary} />
                  </Pressable>
                </View>
              </View>

              <View style={styles.attendeeWrap}>
                {meeting.attendees.map((att) => (
                  <View key={att.id} style={styles.attendeePill}>
                    <Text style={styles.attendeeName}>{att.employee.fullName}</Text>
                    <Text style={styles.attendeeCode}>({att.employee.employeeCode})</Text>
                  </View>
                ))}
              </View>
            </Card>
          ))
        )}
      </ScrollView>

      {/* Add / Edit Meeting Modal */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={[
            styles.modalBackdrop,
            { paddingBottom: Math.max(insets.bottom + 10, Spacing.lg) },
          ]}
        >
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editingMeeting ? "Edit Meeting Attendance" : "Add Meeting Attendance"}
              </Text>
              <Pressable onPress={() => setModalVisible(false)} hitSlop={8}>
                <Ionicons name="close" size={22} color={Colors.textSecondary} />
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.modalScrollContent}
            >
              {/* Date */}
              <Text style={styles.fieldLabel}>Meeting Date (YYYY-MM-DD) *</Text>
              <TextInput
                style={styles.input}
                value={meetingDate}
                onChangeText={setMeetingDate}
                placeholder="2026-12-09"
                placeholderTextColor={Colors.textMuted}
              />
              <View style={styles.quickDateRow}>
                <Pressable
                  onPress={() =>
                    setMeetingDate((d) =>
                      ISO_DATE_RE.test(d.trim())
                        ? addIsoDays(d.trim(), -1)
                        : addIsoDays(todayIso, -1),
                    )
                  }
                  style={styles.quickDateBtn}
                >
                  <Text style={styles.quickDateText}>-1 Day</Text>
                </Pressable>
                <Pressable
                  onPress={() => setMeetingDate(todayIso)}
                  style={styles.quickDateBtn}
                >
                  <Text style={styles.quickDateText}>Today</Text>
                </Pressable>
                <Pressable
                  onPress={() =>
                    setMeetingDate((d) =>
                      ISO_DATE_RE.test(d.trim())
                        ? addIsoDays(d.trim(), 1)
                        : addIsoDays(todayIso, 1),
                    )
                  }
                  style={styles.quickDateBtn}
                >
                  <Text style={styles.quickDateText}>+1 Day</Text>
                </Pressable>
              </View>

              {/* Title */}
              <Text style={styles.fieldLabel}>Meeting Title (Optional)</Text>
              <TextInput
                style={styles.input}
                value={title}
                onChangeText={setTitle}
                placeholder="e.g. Weekly Sync (defaults to Team Meeting)"
                placeholderTextColor={Colors.textMuted}
              />

              {/* Notes */}
              <Text style={styles.fieldLabel}>Notes (Optional)</Text>
              <TextInput
                style={styles.input}
                value={notes}
                onChangeText={setNotes}
                placeholder="Agenda or short notes..."
                placeholderTextColor={Colors.textMuted}
              />

              {/* Employees Multi-Select */}
              <View style={styles.empHeaderRow}>
                <Text style={styles.fieldLabel}>
                  Select Employees ({selectedEmployeeIds.length} selected) *
                </Text>
                <View style={styles.empBulkRow}>
                  <Pressable onPress={selectAllFiltered}>
                    <Text style={styles.bulkLink}>Select All</Text>
                  </Pressable>
                  <Text style={styles.bulkDivider}>•</Text>
                  <Pressable onPress={() => setSelectedEmployeeIds([])}>
                    <Text style={[styles.bulkLink, { color: Colors.textSecondary }]}>
                      Clear
                    </Text>
                  </Pressable>
                </View>
              </View>

              <View style={styles.searchBox}>
                <Ionicons name="search-outline" size={15} color={Colors.textMuted} />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Filter employee name or code..."
                  placeholderTextColor={Colors.textMuted}
                  value={empSearch}
                  onChangeText={setEmpSearch}
                />
              </View>

              <View style={styles.empListBox}>
                {employeesQuery.isLoading ? (
                  <Text style={styles.empEmptyText}>Loading employees...</Text>
                ) : filteredEmployees.length === 0 ? (
                  <Text style={styles.empEmptyText}>No matching active employees.</Text>
                ) : (
                  <ScrollView nestedScrollEnabled style={{ maxHeight: 220 }}>
                    {filteredEmployees.map((emp) => {
                      const checked = selectedEmployeeIds.includes(emp.id);
                      return (
                        <Pressable
                          key={emp.id}
                          onPress={() => toggleEmployee(emp.id)}
                          style={[styles.empRow, checked && styles.empRowChecked]}
                        >
                          <Ionicons
                            name={checked ? "checkbox" : "square-outline"}
                            size={20}
                            color={checked ? Colors.primary : Colors.textMuted}
                          />
                          <View style={{ flex: 1 }}>
                            <Text style={styles.empRowName}>{emp.fullName}</Text>
                            <Text style={styles.empRowMeta}>
                              {emp.employeeCode} • {emp.department.name}
                            </Text>
                          </View>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                )}
              </View>
            </ScrollView>

            <View style={styles.modalActions}>
              <Button
                title="Cancel"
                variant="outline"
                onPress={() => setModalVisible(false)}
                style={{ flex: 1 }}
              />
              <Button
                title={editingMeeting ? "Update" : "Save Attendance"}
                loading={saveMutation.isPending}
                onPress={handleSave}
                style={{ flex: 1.3 }}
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
  headerCard: { padding: 14, gap: 10 },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  pageTitle: { fontSize: 17, fontWeight: "800", color: Colors.text },
  pageSub: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.surfaceMuted,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: 10,
    minHeight: 40,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: Colors.text,
    paddingVertical: 6,
  },
  filterRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.full,
    backgroundColor: Colors.surfaceMuted,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  filterPillActive: {
    backgroundColor: Colors.primarySoft,
    borderColor: Colors.primaryBorder,
  },
  filterText: {
    fontSize: 12,
    fontWeight: "600",
    color: Colors.textSecondary,
  },
  filterTextActive: {
    color: Colors.primary,
  },
  totalCount: {
    marginLeft: "auto",
    fontSize: 12,
    fontWeight: "600",
    color: Colors.textMuted,
  },
  meetingCard: {
    padding: 14,
    gap: 10,
  },
  meetingTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
  },
  meetingMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 6,
  },
  dateBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: Colors.primarySoft,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    borderRadius: Radius.full,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  dateBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.primary,
  },
  countBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: Colors.successSoft,
    borderRadius: Radius.full,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  countBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.success,
  },
  meetingTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: Colors.text,
  },
  meetingNotes: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  iconActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: Radius.md,
    backgroundColor: Colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  attendeeWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  attendeePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: Colors.surfaceMuted,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.full,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  attendeeName: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.text,
  },
  attendeeCode: {
    fontSize: 11,
    color: Colors.textSecondary,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "flex-end",
    padding: Spacing.md,
  },
  modalCard: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    maxHeight: "90%",
    gap: 10,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: "800",
    color: Colors.text,
  },
  modalScrollContent: {
    gap: 8,
    paddingBottom: 6,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.textSecondary,
    marginTop: 4,
  },
  input: {
    backgroundColor: Colors.surfaceMuted,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: Colors.text,
  },
  quickDateRow: {
    flexDirection: "row",
    gap: 8,
  },
  quickDateBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.full,
    backgroundColor: Colors.primarySoft,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
  },
  quickDateText: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.primary,
  },
  empHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 4,
  },
  empBulkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  bulkLink: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.primary,
  },
  bulkDivider: {
    fontSize: 12,
    color: Colors.textMuted,
  },
  empListBox: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    backgroundColor: Colors.surface,
    overflow: "hidden",
  },
  empEmptyText: {
    fontSize: 12,
    color: Colors.textMuted,
    textAlign: "center",
    padding: 16,
  },
  empRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  empRowChecked: {
    backgroundColor: Colors.primarySoft,
  },
  empRowName: {
    fontSize: 14,
    fontWeight: "600",
    color: Colors.text,
  },
  empRowMeta: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 1,
  },
  modalActions: {
    flexDirection: "row",
    gap: 10,
    paddingTop: 6,
  },
});
