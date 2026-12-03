import React, { useMemo, useState } from "react";
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useQuery } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { apiRequest } from "@/lib/api";
import { Colors, Radius, Spacing } from "@/constants/design";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState, LoadingView } from "@/components/ui/StateViews";

interface RosterCardItem {
  id: string;
  rosterDate: string;
  status: string;
  displayStatus: string;
  holidayTitle: string | null;
  scheduledStartTime: string;
  scheduledEndTime: string;
  shift: { id: string; name: string; code: string };
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
    avatarUrl: string | null;
    department: { id: string; name: string; code: string };
    designation: { id: string; title: string };
  };
}

interface MetaData {
  departments: Array<{ id: string; name: string }>;
  shifts: Array<{ id: string; name: string; startTime: string; endTime: string }>;
}

function addDays(iso: string, delta: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function getDhakaTodayIso(): string {
  const now = new Date(Date.now() + 6 * 3600 * 1000);
  return now.toISOString().slice(0, 10);
}

export default function RosterScreen() {
  const [viewMode, setViewMode] = useState<"daily" | "weekly" | "calendar">("daily");
  const [selectedDate, setSelectedDate] = useState(getDhakaTodayIso);
  const [deptId, setDeptId] = useState("");
  const [shiftId, setShiftId] = useState("");
  const [search, setSearch] = useState("");
  const [selectedEmployee, setSelectedEmployee] = useState<RosterCardItem | null>(null);

  const metaQuery = useQuery({
    queryKey: ["meta"],
    queryFn: () => apiRequest<MetaData>("/api/meta").then((r) => r.data),
  });

  const dateRange = useMemo(() => {
    if (viewMode === "daily") {
      return { from: selectedDate, to: selectedDate };
    }
    if (viewMode === "weekly") {
      return { from: selectedDate, to: addDays(selectedDate, 6) };
    }
    const ym = selectedDate.slice(0, 7);
    const [y, m] = ym.split("-").map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { from: `${ym}-01`, to: `${ym}-${String(lastDay).padStart(2, "0")}` };
  }, [viewMode, selectedDate]);

  const rosterQuery = useQuery({
    queryKey: ["roster", viewMode, dateRange.from, dateRange.to, deptId, shiftId, search],
    queryFn: () => {
      const params = new URLSearchParams({
        from: dateRange.from,
        to: dateRange.to,
      });
      if (deptId) params.set("departmentId", deptId);
      if (shiftId) params.set("shiftId", shiftId);
      if (search.trim()) params.set("search", search.trim());
      return apiRequest<{ items: RosterCardItem[] }>(`/api/roster?${params.toString()}`).then(
        (r) => r.data.items,
      );
    },
  });

  const items = rosterQuery.data ?? [];
  const filteredCalendarItems =
    viewMode === "calendar"
      ? items.filter((i) => i.rosterDate === selectedDate)
      : items;

  const calendarDays = useMemo(() => {
    if (viewMode !== "calendar") return [];
    const ym = selectedDate.slice(0, 7);
    const [y, m] = ym.split("-").map(Number);
    const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return Array.from({ length: count }, (_, idx) => {
      const iso = `${ym}-${String(idx + 1).padStart(2, "0")}`;
      const dayItems = items.filter((i) => i.rosterDate === iso);
      return { iso, day: idx + 1, count: dayItems.length };
    });
  }, [viewMode, selectedDate, items]);

  return (
    <View style={styles.page}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={rosterQuery.isRefetching}
            onRefresh={() => {
              void rosterQuery.refetch();
            }}
          />
        }
      >
        {/* View Switcher */}
        <View style={styles.segmented}>
          {(["daily", "weekly", "calendar"] as const).map((mode) => (
            <Pressable
              key={mode}
              onPress={() => setViewMode(mode)}
              style={[styles.segBtn, viewMode === mode && styles.segBtnActive]}
            >
              <Text style={[styles.segText, viewMode === mode && styles.segTextActive]}>
                {mode.charAt(0).toUpperCase() + mode.slice(1)}
              </Text>
            </Pressable>
          ))}
        </View>

        {/* Date Navigator */}
        <Card style={styles.dateNavCard}>
          <Pressable
            onPress={() =>
              setSelectedDate((d) => addDays(d, viewMode === "weekly" ? -7 : -1))
            }
            style={styles.navArrow}
          >
            <Ionicons name="chevron-back" size={20} color={Colors.primary} />
          </Pressable>
          <View style={styles.dateCenter}>
            <Text style={styles.dateLabel}>
              {viewMode === "weekly"
                ? `${dateRange.from} → ${dateRange.to}`
                : selectedDate}
            </Text>
            <Pressable onPress={() => setSelectedDate(getDhakaTodayIso())}>
              <Text style={styles.todayLink}>Jump to Today</Text>
            </Pressable>
          </View>
          <Pressable
            onPress={() =>
              setSelectedDate((d) => addDays(d, viewMode === "weekly" ? 7 : 1))
            }
            style={styles.navArrow}
          >
            <Ionicons name="chevron-forward" size={20} color={Colors.primary} />
          </Pressable>
        </Card>

        {/* Calendar Grid */}
        {viewMode === "calendar" && (
          <Card>
            <Text style={styles.calTitle}>{selectedDate.slice(0, 7)}</Text>
            <View style={styles.calGrid}>
              {calendarDays.map((d) => {
                const isSel = d.iso === selectedDate;
                return (
                  <Pressable
                    key={d.iso}
                    onPress={() => setSelectedDate(d.iso)}
                    style={[styles.calCell, isSel && styles.calCellSel]}
                  >
                    <Text style={[styles.calDayNum, isSel && { color: "#FFFFFF" }]}>
                      {d.day}
                    </Text>
                    {d.count > 0 && (
                      <Text style={[styles.calCount, isSel && { color: "#DBEAFE" }]}>
                        {d.count}
                      </Text>
                    )}
                  </Pressable>
                );
              })}
            </View>
          </Card>
        )}

        {/* Search & Filters */}
        <TextInput
          style={styles.searchInput}
          placeholder="Search employee name or ID..."
          placeholderTextColor={Colors.textMuted}
          value={search}
          onChangeText={setSearch}
        />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
          <Pressable
            onPress={() => setDeptId("")}
            style={[styles.chip, deptId === "" && styles.chipActive]}
          >
            <Text style={[styles.chipText, deptId === "" && styles.chipTextActive]}>
              All Depts
            </Text>
          </Pressable>
          {metaQuery.data?.departments.map((d) => (
            <Pressable
              key={d.id}
              onPress={() => setDeptId(d.id === deptId ? "" : d.id)}
              style={[styles.chip, deptId === d.id && styles.chipActive]}
            >
              <Text style={[styles.chipText, deptId === d.id && styles.chipTextActive]}>
                {d.name}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
          <Pressable
            onPress={() => setShiftId("")}
            style={[styles.chip, shiftId === "" && styles.chipActive]}
          >
            <Text style={[styles.chipText, shiftId === "" && styles.chipTextActive]}>
              All Shifts
            </Text>
          </Pressable>
          {metaQuery.data?.shifts.map((s) => (
            <Pressable
              key={s.id}
              onPress={() => setShiftId(s.id === shiftId ? "" : s.id)}
              style={[styles.chip, shiftId === s.id && styles.chipActive]}
            >
              <Text style={[styles.chipText, shiftId === s.id && styles.chipTextActive]}>
                {s.name}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        {/* Roster List */}
        {rosterQuery.isLoading ? (
          <LoadingView label="Loading office roster..." />
        ) : filteredCalendarItems.length === 0 ? (
          <Card>
            <EmptyState
              icon="people-outline"
              title="No Roster Entries"
              subtitle="Try selecting another date or clearing your department/shift filter."
            />
          </Card>
        ) : (
          filteredCalendarItems.map((item) => (
            <Pressable key={item.id} onPress={() => setSelectedEmployee(item)}>
              <Card style={styles.rosterCard}>
                <View style={styles.cardRow}>
                  <Avatar
                    name={item.employee.fullName}
                    uri={item.employee.avatarUrl}
                    size={46}
                  />
                  <View style={styles.cardBody}>
                    <View style={styles.nameRow}>
                      <Text style={styles.empName}>{item.employee.fullName}</Text>
                      <StatusBadge status={item.displayStatus} />
                    </View>
                    <Text style={styles.empSub}>
                      {item.employee.designation.title} • {item.employee.department.name}
                    </Text>
                    <View style={styles.timeRow}>
                      <Ionicons name="time-outline" size={14} color={Colors.primary} />
                      <Text style={styles.timeText}>
                        {item.rosterDate} • {item.scheduledStartTime} – {item.scheduledEndTime} (
                        {item.shift.name})
                      </Text>
                    </View>
                  </View>
                </View>
              </Card>
            </Pressable>
          ))
        )}
      </ScrollView>

      {/* Employee Summary Modal */}
      <Modal
        visible={Boolean(selectedEmployee)}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedEmployee(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            {selectedEmployee && (
              <>
                <View style={styles.modalHeader}>
                  <Avatar
                    name={selectedEmployee.employee.fullName}
                    uri={selectedEmployee.employee.avatarUrl}
                    size={56}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.modalName}>
                      {selectedEmployee.employee.fullName}
                    </Text>
                    <Text style={styles.modalMeta}>
                      {selectedEmployee.employee.designation.title}
                    </Text>
                    <Text style={styles.modalId}>
                      {selectedEmployee.employee.employeeCode} •{" "}
                      {selectedEmployee.employee.department.name}
                    </Text>
                  </View>
                </View>

                <View style={styles.modalInfoBox}>
                  <View style={styles.modalInfoRow}>
                    <Text style={styles.infoKey}>Date</Text>
                    <Text style={styles.infoVal}>{selectedEmployee.rosterDate}</Text>
                  </View>
                  <View style={styles.modalInfoRow}>
                    <Text style={styles.infoKey}>Shift</Text>
                    <Text style={styles.infoVal}>{selectedEmployee.shift.name}</Text>
                  </View>
                  <View style={styles.modalInfoRow}>
                    <Text style={styles.infoKey}>Scheduled Hours</Text>
                    <Text style={styles.infoVal}>
                      {selectedEmployee.scheduledStartTime} – {selectedEmployee.scheduledEndTime}
                    </Text>
                  </View>
                  <View style={styles.modalInfoRow}>
                    <Text style={styles.infoKey}>Current Status</Text>
                    <StatusBadge status={selectedEmployee.displayStatus} />
                  </View>
                </View>

                <Button title="Close" onPress={() => setSelectedEmployee(null)} />
              </>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.lg, gap: Spacing.md, paddingBottom: 32 },
  segmented: {
    flexDirection: "row",
    backgroundColor: Colors.surfaceMuted,
    borderRadius: Radius.md,
    padding: 4,
  },
  segBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: Radius.sm,
    alignItems: "center",
  },
  segBtnActive: { backgroundColor: Colors.surface },
  segText: { fontSize: 13, fontWeight: "600", color: Colors.textSecondary },
  segTextActive: { color: Colors.primary },
  dateNavCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
  },
  navArrow: { padding: 8 },
  dateCenter: { alignItems: "center" },
  dateLabel: { fontSize: 15, fontWeight: "700", color: Colors.text },
  todayLink: { fontSize: 12, fontWeight: "600", color: Colors.primary, marginTop: 2 },
  calTitle: { fontSize: 14, fontWeight: "700", color: Colors.text, marginBottom: 10 },
  calGrid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  calCell: {
    width: "13%",
    aspectRatio: 1,
    borderRadius: Radius.sm,
    backgroundColor: Colors.surfaceMuted,
    alignItems: "center",
    justifyContent: "center",
  },
  calCellSel: { backgroundColor: Colors.primary },
  calDayNum: { fontSize: 12, fontWeight: "700", color: Colors.text },
  calCount: { fontSize: 10, color: Colors.primary, fontWeight: "600" },
  searchInput: {
    height: 44,
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 14,
    fontSize: 14,
    color: Colors.text,
  },
  chipRow: { flexGrow: 0 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.full,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    marginRight: 8,
  },
  chipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  chipText: { fontSize: 12, fontWeight: "600", color: Colors.textSecondary },
  chipTextActive: { color: "#FFFFFF" },
  rosterCard: { padding: 14 },
  cardRow: { flexDirection: "row", gap: 12, alignItems: "center" },
  cardBody: { flex: 1 },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  empName: { fontSize: 15, fontWeight: "700", color: Colors.text, flexShrink: 1 },
  empSub: { fontSize: 12, color: Colors.textSecondary, marginTop: 3 },
  timeRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 6 },
  timeText: { fontSize: 12, color: Colors.primary, fontWeight: "600" },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "flex-end",
  },
  modalCard: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    padding: Spacing.xl,
    gap: 16,
  },
  modalHeader: { flexDirection: "row", alignItems: "center", gap: 14 },
  modalName: { fontSize: 18, fontWeight: "700", color: Colors.text },
  modalMeta: { fontSize: 13, color: Colors.textSecondary, marginTop: 2 },
  modalId: { fontSize: 12, color: Colors.primary, fontWeight: "600", marginTop: 2 },
  modalInfoBox: {
    backgroundColor: Colors.surfaceMuted,
    borderRadius: Radius.md,
    padding: 14,
    gap: 10,
  },
  modalInfoRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  infoKey: { fontSize: 13, color: Colors.textSecondary },
  infoVal: { fontSize: 13, fontWeight: "700", color: Colors.text },
});
