import React, { useCallback, useMemo, useState } from "react";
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
import { useFocusEffect } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/lib/api";
import { Colors, Radius, Spacing } from "@/constants/design";
import {
  SHIFT_FILTER_WINDOWS,
  ShiftWindowKey,
  addIsoDays as addDays,
  getDhakaTodayIso,
  getSatToThuWeekRange,
  matchesShiftWindow,
  summarizeSingleEmployeeRosterHours,
  summarizeWeeklyRosterHoursByEmployee,
} from "@/lib/roster-hours";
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
  displayTimeRange?: string;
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
  departments: { id: string; name: string }[];
  shifts: { id: string; name: string; startTime: string; endTime: string }[];
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function getDayMeta(iso: string) {
  const d = new Date(`${iso}T12:00:00Z`);
  return {
    dayNum: String(d.getUTCDate()),
    weekday: WEEKDAYS[d.getUTCDay()],
    monthLabel: `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`,
    dayOfWeek: d.getUTCDay(),
  };
}

function formatReadableDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  return `${WEEKDAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

function formatTime12(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  if (Number.isNaN(h)) return hhmm;
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${String(h12).padStart(2, "0")}:${mStr}`;
}

function formatDurationMinutes(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

const NAME_PILL_TONES = [
  { bg: "#FFEDD5", border: "#FED7AA", fg: "#9A3412" },
  { bg: "#D1FAE5", border: "#A7F3D0", fg: "#065F46" },
  { bg: "#E0F2FE", border: "#BAE6FD", fg: "#075985" },
  { bg: "#F3E8FF", border: "#E9D5FF", fg: "#6B21A8" },
  { bg: "#ECFCCB", border: "#D9F99D", fg: "#3F6212" },
  { bg: "#FEF3C7", border: "#FDE68A", fg: "#92400E" },
  { bg: "#FFE4E6", border: "#FECDD3", fg: "#9F1239" },
];

function getNamePillTone(name: string) {
  let sum = 0;
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i);
  return NAME_PILL_TONES[sum % NAME_PILL_TONES.length];
}

interface AdminTimeSlotGroup {
  key: string;
  rosterDate: string;
  startTime: string;
  endTime: string;
  timeLabel: string;
  entries: RosterCardItem[];
}

function groupAdminSlotsByTimeFrame(items: RosterCardItem[]): AdminTimeSlotGroup[] {
  const map = new Map<string, AdminTimeSlotGroup>();

  for (const item of items) {
    const key = `${item.rosterDate}|${item.scheduledStartTime}|${item.scheduledEndTime}`;
    let group = map.get(key);
    if (!group) {
      group = {
        key,
        rosterDate: item.rosterDate,
        startTime: item.scheduledStartTime,
        endTime: item.scheduledEndTime,
        timeLabel:
          item.displayTimeRange ||
          `${formatTime12(item.scheduledStartTime)} - ${formatTime12(item.scheduledEndTime)}`,
        entries: [],
      };
      map.set(key, group);
    }
    if (!group.entries.some((e) => e.employee.id === item.employee.id)) {
      group.entries.push(item);
    }
  }

  return Array.from(map.values())
    .map((g) => ({
      ...g,
      entries: [...g.entries].sort((a, b) =>
        a.employee.fullName.localeCompare(b.employee.fullName),
      ),
    }))
    .sort((a, b) => a.startTime.localeCompare(b.startTime) || a.endTime.localeCompare(b.endTime));
}

function AdminSlotBox({
  group,
  onSelectEmployee,
}: {
  group: AdminTimeSlotGroup;
  onSelectEmployee: (item: RosterCardItem) => void;
}) {
  return (
    <View style={styles.adminSlotCard}>
      <View style={styles.adminSlotHeader}>
        <View style={styles.adminSlotTimeWrap}>
          <Ionicons name="time-outline" size={16} color={Colors.primary} />
          <Text style={styles.adminSlotTime}>{group.timeLabel}</Text>
        </View>
        <View style={styles.adminSlotCountPill}>
          <Text style={styles.adminSlotCountText}>
            {group.entries.length} {group.entries.length === 1 ? "employee" : "employees"}
          </Text>
        </View>
      </View>

      <View style={styles.adminNameWrap}>
        {group.entries.map((entry) => {
          const tone = getNamePillTone(entry.employee.fullName);
          return (
            <Pressable
              key={entry.id}
              onPress={() => onSelectEmployee(entry)}
              style={({ pressed }) => [
                styles.adminNamePill,
                { backgroundColor: tone.bg, borderColor: tone.border },
                pressed && { opacity: 0.8 },
              ]}
            >
              <Text style={[styles.adminNameText, { color: tone.fg }]} numberOfLines={1}>
                {entry.employee.fullName}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

interface EmployeeSessionBlock {
  key: string;
  rosterDate: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  displayStatus: string;
  slotLabels: string[];
  representative: RosterCardItem;
}

function buildEmployeeDaySessions(dayItems: RosterCardItem[]): EmployeeSessionBlock[] {
  if (dayItems.length === 0) return [];
  const sorted = [...dayItems].sort((a, b) =>
    a.scheduledStartTime.localeCompare(b.scheduledStartTime),
  );
  const blocks: EmployeeSessionBlock[] = [];

  for (const item of sorted) {
    const label =
      item.displayTimeRange ||
      `${formatTime12(item.scheduledStartTime)} - ${formatTime12(item.scheduledEndTime)}`;
    const prev = blocks[blocks.length - 1];
    if (
      prev &&
      prev.rosterDate === item.rosterDate &&
      prev.endTime === item.scheduledStartTime &&
      prev.displayStatus === item.displayStatus
    ) {
      prev.endTime = item.scheduledEndTime;
      prev.durationMinutes = Math.max(
        0,
        toMinutes(prev.endTime) - toMinutes(prev.startTime),
      );
      prev.slotLabels.push(label);
    } else {
      blocks.push({
        key: `${item.rosterDate}-${item.scheduledStartTime}-${item.id}`,
        rosterDate: item.rosterDate,
        startTime: item.scheduledStartTime,
        endTime: item.scheduledEndTime,
        durationMinutes: Math.max(
          0,
          toMinutes(item.scheduledEndTime) - toMinutes(item.scheduledStartTime),
        ),
        displayStatus: item.displayStatus,
        slotLabels: [label],
        representative: item,
      });
    }
  }
  return blocks;
}

function EmployeeSessionCard({
  session,
  onPress,
}: {
  session: EmployeeSessionBlock;
  onPress: () => void;
}) {
  const isOffOrLeave =
    session.displayStatus === "OFF_DAY" ||
    session.displayStatus === "ON_LEAVE" ||
    session.displayStatus === "HOLIDAY";

  const accentColor = isOffOrLeave ? Colors.textMuted : Colors.primary;

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.empSessionCard,
        isOffOrLeave && styles.timelineCardMuted,
        pressed && { opacity: 0.9 },
      ]}
    >
      <View style={[styles.empAccentBar, { backgroundColor: accentColor }]} />
      <View style={styles.empSessionBody}>
        <View style={styles.empSessionTop}>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <Text style={styles.empSessionRange}>
              {formatTime12(session.startTime)} – {formatTime12(session.endTime)}
            </Text>
            <Text style={styles.empSessionMeta}>
              {formatDurationMinutes(session.durationMinutes)} • {session.slotLabels.length}{" "}
              {session.slotLabels.length === 1 ? "slot" : "slots"}
            </Text>
          </View>
          <StatusBadge status={session.displayStatus} />
        </View>

        {session.slotLabels.length > 1 && (
          <View style={styles.empSlotPillRow}>
            {session.slotLabels.map((lbl, idx) => (
              <View key={`${session.key}-slot-${idx}`} style={styles.empSlotPill}>
                <Text style={styles.empSlotPillText}>{lbl}</Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </Pressable>
  );
}

function BreakGapCard({
  fromTime,
  toTime,
  minutes,
}: {
  fromTime: string;
  toTime: string;
  minutes: number;
}) {
  return (
    <View style={styles.bannerCard}>
      <View>
        <Text style={styles.bannerTitle}>Break Time</Text>
        <Text style={styles.bannerSub}>
          {formatTime12(fromTime)} - {formatTime12(toTime)} ({formatDurationMinutes(minutes)})
        </Text>
      </View>
      <Ionicons name="cafe-outline" size={26} color={Colors.textSecondary} />
    </View>
  );
}

export default function RosterScreen() {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const isAdmin = user?.role === "ADMIN" || user?.role === "HR_MANAGER";
  const [viewMode, setViewMode] = useState<"daily" | "weekly" | "calendar">("daily");
  const [selectedDate, setSelectedDate] = useState(getDhakaTodayIso);
  const [stripStart, setStripStart] = useState(() => addDays(getDhakaTodayIso(), -1));
  const [deptId, setDeptId] = useState("");
  const [shiftWindow, setShiftWindow] = useState<ShiftWindowKey>("");
  const [search, setSearch] = useState("");
  const [selectedEmployee, setSelectedEmployee] = useState<RosterCardItem | null>(null);

  const metaQuery = useQuery({
    queryKey: ["meta"],
    queryFn: () => apiRequest<MetaData>("/api/meta").then((r) => r.data),
  });

  const stripDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(stripStart, i)),
    [stripStart],
  );

  const dateRange = useMemo(() => {
    if (viewMode === "daily") {
      return { from: selectedDate, to: selectedDate };
    }
    if (viewMode === "weekly") {
      return { from: stripDays[0], to: stripDays[6] };
    }
    const ym = selectedDate.slice(0, 7);
    const [y, m] = ym.split("-").map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { from: `${ym}-01`, to: `${ym}-${String(lastDay).padStart(2, "0")}` };
  }, [viewMode, selectedDate, stripDays]);

  const activeWeekRange = useMemo(
    () => getSatToThuWeekRange(viewMode === "weekly" ? stripDays[3] || selectedDate : selectedDate),
    [viewMode, stripDays, selectedDate],
  );

  const rosterQuery = useQuery({
    queryKey: ["roster", viewMode, dateRange.from, dateRange.to, deptId, search],
    staleTime: 0,
    queryFn: () => {
      const params = new URLSearchParams({
        from: dateRange.from,
        to: dateRange.to,
      });
      if (isAdmin && deptId) params.set("departmentId", deptId);
      if (isAdmin && search.trim()) params.set("search", search.trim());
      return apiRequest<{ items: RosterCardItem[] }>(`/api/roster?${params.toString()}`).then(
        (r) => r.data.items,
      );
    },
  });

  const weeklySummaryQuery = useQuery({
    queryKey: ["roster-weekly-summary", activeWeekRange.from, activeWeekRange.to, deptId, search],
    staleTime: 0,
    queryFn: () => {
      const params = new URLSearchParams({
        from: activeWeekRange.from,
        to: activeWeekRange.to,
      });
      if (isAdmin && deptId) params.set("departmentId", deptId);
      if (isAdmin && search.trim()) params.set("search", search.trim());
      return apiRequest<{ items: RosterCardItem[] }>(`/api/roster?${params.toString()}`).then(
        (r) => r.data.items,
      );
    },
  });

  const { refetch: refetchRoster } = rosterQuery;
  const { refetch: refetchWeeklySummary } = weeklySummaryQuery;

  useFocusEffect(
    useCallback(() => {
      void refetchRoster();
      void refetchWeeklySummary();
    }, [refetchRoster, refetchWeeklySummary]),
  );

  const filteredWeeklyItems = useMemo(
    () =>
      (weeklySummaryQuery.data ?? []).filter((it) =>
        matchesShiftWindow(it.scheduledStartTime, it.scheduledEndTime, shiftWindow),
      ),
    [weeklySummaryQuery.data, shiftWindow],
  );

  const myWeeklySummary = useMemo(
    () => summarizeSingleEmployeeRosterHours(filteredWeeklyItems, shiftWindow),
    [filteredWeeklyItems, shiftWindow],
  );

  const adminWeeklyHours = useMemo(
    () => (isAdmin ? summarizeWeeklyRosterHoursByEmployee(filteredWeeklyItems, shiftWindow) : []),
    [isAdmin, filteredWeeklyItems, shiftWindow],
  );

  const sortedItems = useMemo(() => {
    const raw = (rosterQuery.data ?? []).filter((it) =>
      matchesShiftWindow(it.scheduledStartTime, it.scheduledEndTime, shiftWindow),
    );
    return [...raw].sort((a, b) => {
      if (a.rosterDate !== b.rosterDate) return a.rosterDate.localeCompare(b.rosterDate);
      if (a.scheduledStartTime !== b.scheduledStartTime) {
        return a.scheduledStartTime.localeCompare(b.scheduledStartTime);
      }
      return a.employee.fullName.localeCompare(b.employee.fullName);
    });
  }, [rosterQuery.data, shiftWindow]);

  const visibleItems =
    viewMode === "calendar"
      ? sortedItems.filter((i) => i.rosterDate === selectedDate)
      : sortedItems;

  const adminDaySlotGroups = useMemo(
    () => (isAdmin && viewMode !== "weekly" ? groupAdminSlotsByTimeFrame(visibleItems) : []),
    [isAdmin, viewMode, visibleItems],
  );

  const employeeDayTimeline = useMemo(() => {
    if (isAdmin || viewMode === "weekly") return [];
    const sessions = buildEmployeeDaySessions(visibleItems);
    const out: (
      | { kind: "session"; session: EmployeeSessionBlock }
      | { kind: "break"; key: string; fromTime: string; toTime: string; minutes: number }
    )[] = [];
    for (let idx = 0; idx < sessions.length; idx++) {
      const cur = sessions[idx];
      if (idx > 0) {
        const prev = sessions[idx - 1];
        const gap = toMinutes(cur.startTime) - toMinutes(prev.endTime);
        if (gap > 0) {
          out.push({
            kind: "break",
            key: `emp-break-${prev.key}-${cur.key}`,
            fromTime: prev.endTime,
            toTime: cur.startTime,
            minutes: gap,
          });
        }
      }
      out.push({ kind: "session", session: cur });
    }
    return out;
  }, [isAdmin, viewMode, visibleItems]);

  const groupedWeekly = useMemo(() => {
    if (viewMode !== "weekly") return [];
    const map = new Map<string, RosterCardItem[]>();
    for (const item of visibleItems) {
      const list = map.get(item.rosterDate) ?? [];
      list.push(item);
      map.set(item.rosterDate, list);
    }
    return Array.from(map.entries());
  }, [viewMode, visibleItems]);

  const calendarDays = useMemo(() => {
    if (viewMode !== "calendar") return [];
    const ym = selectedDate.slice(0, 7);
    const [y, m] = ym.split("-").map(Number);
    const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return Array.from({ length: count }, (_, idx) => {
      const iso = `${ym}-${String(idx + 1).padStart(2, "0")}`;
      const dayItems = sortedItems.filter((i) => i.rosterDate === iso);
      return { iso, day: idx + 1, count: dayItems.length };
    });
  }, [viewMode, selectedDate, sortedItems]);

  const holidayTitle = visibleItems.find((i) => i.holidayTitle)?.holidayTitle ?? null;
  const activeMeta = getDayMeta(selectedDate);
  const isFriday = activeMeta.dayOfWeek === 5;

  return (
    <View style={styles.page}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={rosterQuery.isRefetching || weeklySummaryQuery.isRefetching}
            onRefresh={() => {
              void refetchRoster();
              void refetchWeeklySummary();
            }}
          />
        }
      >
        {/* Top Pill View Switcher */}
        <View style={styles.switcherOuter}>
          {(
            [
              { key: "daily", label: "Day View", icon: "calendar-outline" },
              { key: "weekly", label: "Week View", icon: "calendar-clear-outline" },
              { key: "calendar", label: "Calendar", icon: "grid-outline" },
            ] as const
          ).map((tab) => {
            const active = viewMode === tab.key;
            return (
              <Pressable
                key={tab.key}
                onPress={() => setViewMode(tab.key)}
                style={[styles.switchPill, active && styles.switchPillActive]}
              >
                <Ionicons
                  name={tab.icon}
                  size={15}
                  color={active ? "#FFFFFF" : Colors.textSecondary}
                />
                <Text style={[styles.switchText, active && styles.switchTextActive]}>
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Horizontal Day Strip for Day View & Week View */}
        {viewMode !== "calendar" ? (
          <View>
            <View style={styles.stripTopRow}>
              <Text style={styles.monthHeaderText}>{activeMeta.monthLabel}</Text>
              <View style={styles.stripArrows}>
                <Pressable
                  onPress={() => setStripStart((s) => addDays(s, -7))}
                  style={styles.miniArrow}
                >
                  <Ionicons name="chevron-back" size={16} color={Colors.primary} />
                </Pressable>
                <Pressable
                  onPress={() => {
                    const today = getDhakaTodayIso();
                    setSelectedDate(today);
                    setStripStart(addDays(today, -1));
                  }}
                  style={styles.todayPill}
                >
                  <Text style={styles.todayPillText}>Today</Text>
                </Pressable>
                <Pressable
                  onPress={() => setStripStart((s) => addDays(s, 7))}
                  style={styles.miniArrow}
                >
                  <Ionicons name="chevron-forward" size={16} color={Colors.primary} />
                </Pressable>
              </View>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.dayStrip}
            >
              {stripDays.map((iso) => {
                const { dayNum, weekday } = getDayMeta(iso);
                const isSelected = iso === selectedDate && viewMode === "daily";
                const isToday = iso === getDhakaTodayIso();
                return (
                  <Pressable
                    key={iso}
                    onPress={() => {
                      setSelectedDate(iso);
                      if (viewMode === "weekly") setViewMode("daily");
                    }}
                    style={[
                      styles.dayTile,
                      isSelected && styles.dayTileSelected,
                      !isSelected && isToday && styles.dayTileToday,
                    ]}
                  >
                    <Text
                      style={[
                        styles.dayTileNum,
                        isSelected && styles.dayTileTextSelected,
                      ]}
                    >
                      {dayNum}
                    </Text>
                    <Text
                      style={[
                        styles.dayTileWeek,
                        isSelected && styles.dayTileWeekSelected,
                      ]}
                    >
                      {weekday}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : (
          <Card>
            <View style={styles.calHeader}>
              <Pressable
                onPress={() => setSelectedDate((d) => addDays(`${d.slice(0, 7)}-15`, -30))}
                style={styles.miniArrow}
              >
                <Ionicons name="chevron-back" size={18} color={Colors.primary} />
              </Pressable>
              <Text style={styles.calTitle}>{selectedDate.slice(0, 7)}</Text>
              <Pressable
                onPress={() => setSelectedDate((d) => addDays(`${d.slice(0, 7)}-15`, 30))}
                style={styles.miniArrow}
              >
                <Ionicons name="chevron-forward" size={18} color={Colors.primary} />
              </Pressable>
            </View>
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

        {/* Role-aware filter / header */}
        {isAdmin ? (
          <>
            <View style={styles.searchBox}>
              <Ionicons name="search-outline" size={16} color={Colors.textMuted} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search employee name or ID..."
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

            {adminWeeklyHours.length > 0 && (
              <Card style={styles.weeklyCard}>
                <View style={styles.weeklyCardHead}>
                  <Text style={styles.weeklyCardTitle}>Weekly Total Hours (Sat – Thu)</Text>
                  <Text style={styles.weeklyCardCount}>
                    {adminWeeklyHours.length}{" "}
                    {adminWeeklyHours.length === 1 ? "employee" : "employees"}
                  </Text>
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.weeklyChipRow}
                >
                  {adminWeeklyHours.map((emp) => (
                    <View key={emp.employeeId} style={styles.weeklyEmpPill}>
                      <Text style={styles.weeklyEmpName} numberOfLines={1}>
                        {emp.fullName}
                      </Text>
                      <Text style={styles.weeklyEmpHrs}>{emp.formattedHours}</Text>
                    </View>
                  ))}
                </ScrollView>
              </Card>
            )}
          </>
        ) : (
          <View style={styles.myScheduleBanner}>
            <View style={styles.myScheduleIcon}>
              <Ionicons name="time-outline" size={18} color={Colors.primary} />
            </View>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={styles.myScheduleText} numberOfLines={1}>
                {user?.employee?.fullName || "My Weekly Roster"}
              </Text>
              <Text style={styles.myScheduleSub} numberOfLines={1}>
                {[user?.employee?.designation?.title, user?.employee?.department?.name]
                  .filter(Boolean)
                  .join(" • ") || "Office Schedule"}
              </Text>
              <Text style={styles.myScheduleSub}>
                Weekly: {myWeeklySummary.slotCount}{" "}
                {myWeeklySummary.slotCount === 1 ? "slot" : "slots"} • {myWeeklySummary.dayCount}{" "}
                {myWeeklySummary.dayCount === 1 ? "day" : "days"} (Sat – Thu)
              </Text>
            </View>
            <View style={styles.weeklyTotalBadge}>
              <Text style={styles.weeklyTotalText}>{myWeeklySummary.formattedHours}</Text>
            </View>
          </View>
        )}

        {/* Time-Window Shift Filter (1st: 9AM-12PM, 2nd: 12PM-3PM, 3rd: 3PM-6PM) */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
          <Pressable
            onPress={() => setShiftWindow("")}
            style={[styles.chip, shiftWindow === "" && styles.chipActive]}
          >
            <Text style={[styles.chipText, shiftWindow === "" && styles.chipTextActive]}>
              All Shifts
            </Text>
          </Pressable>
          {SHIFT_FILTER_WINDOWS.map((s) => (
            <Pressable
              key={s.key}
              onPress={() => setShiftWindow(s.key === shiftWindow ? "" : s.key)}
              style={[styles.chip, shiftWindow === s.key && styles.chipActive]}
            >
              <Text style={[styles.chipText, shiftWindow === s.key && styles.chipTextActive]}>
                {s.shortLabel}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        {/* Holiday Banner */}
        {holidayTitle && viewMode === "daily" && (
          <View style={styles.bannerCard}>
            <View>
              <Text style={styles.bannerTitle}>Office Holiday</Text>
              <Text style={styles.bannerSub}>{holidayTitle}</Text>
            </View>
            <Ionicons name="sunny-outline" size={24} color={Colors.info} />
          </View>
        )}

        {/* Roster Timeline Cards */}
        {rosterQuery.isLoading ? (
          <LoadingView label="Loading office schedule..." />
        ) : visibleItems.length === 0 ? (
          <Card>
            <EmptyState
              icon={isFriday ? "cafe-outline" : "calendar-outline"}
              title={isFriday ? "Friday — Office Off Day" : "No Office Slots Scheduled"}
              subtitle={
                isFriday
                  ? "Weekly off day. No office time slots scheduled."
                  : "You have no scheduled office time slots on this date."
              }
            />
          </Card>
        ) : viewMode === "weekly" ? (
          groupedWeekly.map(([dateIso, dayList]) => {
            if (!isAdmin) {
              const daySessions = buildEmployeeDaySessions(dayList);
              const dayHoursLabel = summarizeSingleEmployeeRosterHours(dayList).formattedHours;
              return (
                <Card key={dateIso} style={styles.empWeekCard}>
                  <View style={styles.empWeekHead}>
                    <Text style={styles.empWeekDate}>{formatReadableDate(dateIso)}</Text>
                    <View style={styles.empDayHoursPill}>
                      <Text style={styles.empDayHoursText}>{dayHoursLabel}</Text>
                    </View>
                  </View>
                  <View style={{ gap: 8 }}>
                    {daySessions.map((session) => (
                      <Pressable
                        key={session.key}
                        onPress={() => setSelectedEmployee(session.representative)}
                        style={styles.empWeekRow}
                      >
                        <View style={{ flex: 1, paddingRight: 8 }}>
                          <Text style={styles.empWeekTime}>
                            {formatTime12(session.startTime)} – {formatTime12(session.endTime)}
                          </Text>
                          <Text style={styles.empWeekSlots}>
                            {formatDurationMinutes(session.durationMinutes)} •{" "}
                            {session.slotLabels.length}{" "}
                            {session.slotLabels.length === 1 ? "slot" : "slots"}
                          </Text>
                        </View>
                        <StatusBadge status={session.displayStatus} />
                      </Pressable>
                    ))}
                  </View>
                </Card>
              );
            }
            const slotGroups = groupAdminSlotsByTimeFrame(dayList);
            return (
              <View key={dateIso} style={styles.weekGroup}>
                <Text style={styles.weekGroupTitle}>
                  {formatReadableDate(dateIso)} ({slotGroups.length}{" "}
                  {slotGroups.length === 1 ? "time slot" : "time slots"})
                </Text>
                <View style={styles.timelineList}>
                  {slotGroups.map((group) => (
                    <AdminSlotBox
                      key={group.key}
                      group={group}
                      onSelectEmployee={setSelectedEmployee}
                    />
                  ))}
                </View>
              </View>
            );
          })
        ) : !isAdmin ? (
          <View style={styles.timelineList}>
            {employeeDayTimeline.map((entry) =>
              entry.kind === "break" ? (
                <BreakGapCard
                  key={entry.key}
                  fromTime={entry.fromTime}
                  toTime={entry.toTime}
                  minutes={entry.minutes}
                />
              ) : (
                <EmployeeSessionCard
                  key={entry.session.key}
                  session={entry.session}
                  onPress={() => setSelectedEmployee(entry.session.representative)}
                />
              ),
            )}
          </View>
        ) : (
          <View style={styles.timelineList}>
            {adminDaySlotGroups.map((group) => (
              <AdminSlotBox
                key={group.key}
                group={group}
                onSelectEmployee={setSelectedEmployee}
              />
            ))}
          </View>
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
          <View
            style={[
              styles.modalCard,
              { paddingBottom: Math.max(insets.bottom + 14, Spacing.xl) },
            ]}
          >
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
                    <Text style={styles.infoKey}>Office Slot</Text>
                    <Text style={styles.infoVal}>
                      {selectedEmployee.displayTimeRange ||
                        `${formatTime12(selectedEmployee.scheduledStartTime)} - ${formatTime12(selectedEmployee.scheduledEndTime)}`}
                    </Text>
                  </View>
                  <View style={styles.modalInfoRow}>
                    <Text style={styles.infoKey}>Shift</Text>
                    <Text style={styles.infoVal}>{selectedEmployee.shift.name}</Text>
                  </View>
                  <View style={styles.modalInfoRow}>
                    <Text style={styles.infoKey}>Weekly Total Hours</Text>
                    <Text style={[styles.infoVal, { color: Colors.primary }]}>
                      {isAdmin
                        ? (adminWeeklyHours.find(
                            (e) => e.employeeId === selectedEmployee.employee.id,
                          )?.formattedHours ?? myWeeklySummary.formattedHours)
                        : myWeeklySummary.formattedHours}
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

  /* Top Pill View Switcher */
  switcherOuter: {
    flexDirection: "row",
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    padding: 5,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 4,
  },
  switchPill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: Radius.md,
  },
  switchPillActive: {
    backgroundColor: Colors.primary,
  },
  switchText: {
    fontSize: 13,
    fontWeight: "600",
    color: Colors.textSecondary,
  },
  switchTextActive: {
    color: "#FFFFFF",
  },

  /* Horizontal 7-day Date Strip */
  stripTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  monthHeaderText: {
    fontSize: 14,
    fontWeight: "700",
    color: Colors.text,
  },
  stripArrows: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  miniArrow: {
    width: 30,
    height: 30,
    borderRadius: Radius.full,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  todayPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.full,
    backgroundColor: Colors.primarySoft,
  },
  todayPillText: {
    fontSize: 12,
    fontWeight: "600",
    color: Colors.primary,
  },
  dayStrip: {
    gap: 10,
    paddingVertical: 2,
  },
  dayTile: {
    width: 62,
    height: 76,
    borderRadius: Radius.lg,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  dayTileToday: {
    borderColor: Colors.primaryBorder,
  },
  dayTileSelected: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  dayTileNum: {
    fontSize: 18,
    fontWeight: "700",
    color: Colors.text,
  },
  dayTileWeek: {
    fontSize: 12,
    fontWeight: "500",
    color: Colors.textSecondary,
  },
  dayTileTextSelected: {
    color: "#FFFFFF",
  },
  dayTileWeekSelected: {
    color: "#DBEAFE",
  },

  /* Calendar View */
  calHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  calTitle: { fontSize: 15, fontWeight: "700", color: Colors.text },
  calGrid: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
  calCell: {
    width: "12.6%",
    aspectRatio: 1,
    borderRadius: Radius.sm,
    backgroundColor: Colors.surfaceMuted,
    alignItems: "center",
    justifyContent: "center",
  },
  calCellSel: { backgroundColor: Colors.primary },
  calDayNum: { fontSize: 12, fontWeight: "700", color: Colors.text },
  calCount: { fontSize: 10, color: Colors.primary, fontWeight: "600" },

  /* Search & Filter Chips */
  searchBox: {
    height: 42,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 12,
  },
  searchInput: {
    flex: 1,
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
  myScheduleBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: Colors.primarySoft,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  myScheduleIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  myScheduleText: {
    fontSize: 13,
    fontWeight: "700",
    color: Colors.text,
  },
  myScheduleSub: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  weeklyTotalBadge: {
    backgroundColor: Colors.primary,
    borderRadius: Radius.full,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  weeklyTotalText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  weeklyCard: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 10,
  },
  weeklyCardHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  weeklyCardTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: Colors.text,
  },
  weeklyCardCount: {
    fontSize: 11,
    fontWeight: "600",
    color: Colors.textSecondary,
  },
  weeklyChipRow: {
    gap: 8,
  },
  weeklyEmpPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.primarySoft,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    borderRadius: Radius.full,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  weeklyEmpName: {
    fontSize: 12,
    fontWeight: "600",
    color: Colors.text,
    maxWidth: 130,
  },
  weeklyEmpHrs: {
    fontSize: 12,
    fontWeight: "800",
    color: Colors.primary,
  },

  /* Break / Holiday Banner */
  bannerCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: Colors.surfaceMuted,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  bannerTitle: { fontSize: 14, fontWeight: "700", color: Colors.text },
  bannerSub: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },

  /* Timeline Roster Card */
  weekGroup: { gap: 8 },
  weekGroupTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: Colors.textSecondary,
    marginTop: 4,
  },
  timelineList: { gap: 12 },
  timelineCard: {
    flexDirection: "row",
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: "hidden",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  timelineCardMuted: {
    backgroundColor: "#FAFBFD",
  },
  timeRail: {
    width: 62,
    paddingVertical: 14,
    paddingHorizontal: 8,
    alignItems: "center",
    justifyContent: "space-between",
  },
  railTime: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.textSecondary,
  },
  rulerTicks: {
    gap: 7,
    marginVertical: 8,
    alignItems: "flex-start",
    width: 28,
  },
  tick: {
    height: 1.5,
    backgroundColor: Colors.border,
    borderRadius: 1,
  },
  tickShort: { width: 12 },
  tickLong: { width: 24 },
  railDivider: {
    width: 1,
    backgroundColor: Colors.border,
  },
  cardContent: {
    flex: 1,
    padding: 14,
    gap: 10,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  cardTitleWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
  },
  cardEmpName: {
    fontSize: 15,
    fontWeight: "700",
    color: Colors.text,
    flexShrink: 1,
  },
  kvTable: {
    gap: 6,
  },
  kvRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  kvKey: {
    fontSize: 12,
    color: Colors.textMuted,
    fontWeight: "500",
  },
  kvVal: {
    fontSize: 12,
    color: Colors.text,
    fontWeight: "600",
    textAlign: "right",
    flexShrink: 1,
  },
  kvValAccent: {
    color: Colors.primary,
    fontWeight: "700",
  },

  /* Employee Summary Modal */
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

  /* Optimized Employee Roster Cards */
  empSessionCard: {
    flexDirection: "row",
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: "hidden",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  empAccentBar: {
    width: 4,
  },
  empSessionBody: {
    flex: 1,
    padding: 14,
    gap: 10,
  },
  empSessionTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  empSessionRange: {
    fontSize: 16,
    fontWeight: "800",
    color: Colors.text,
  },
  empSessionMeta: {
    fontSize: 12,
    fontWeight: "600",
    color: Colors.primary,
    marginTop: 2,
  },
  empSlotPillRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  empSlotPill: {
    backgroundColor: Colors.surfaceMuted,
    borderRadius: Radius.full,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  empSlotPillText: {
    fontSize: 11,
    fontWeight: "600",
    color: Colors.textSecondary,
  },
  empWeekCard: {
    padding: 14,
    gap: 10,
  },
  empWeekHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  empWeekDate: {
    fontSize: 14,
    fontWeight: "700",
    color: Colors.text,
  },
  empDayHoursPill: {
    backgroundColor: Colors.primarySoft,
    borderRadius: Radius.full,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  empDayHoursText: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.primary,
  },
  empWeekRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: Colors.surfaceMuted,
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  empWeekTime: {
    fontSize: 14,
    fontWeight: "700",
    color: Colors.text,
  },
  empWeekSlots: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 2,
  },

  /* Grouped Admin Time-Frame Slot Cards */
  adminSlotCard: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 14,
    gap: 10,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  adminSlotHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  adminSlotTimeWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  adminSlotTime: {
    fontSize: 15,
    fontWeight: "800",
    color: Colors.text,
  },
  adminSlotCountPill: {
    backgroundColor: Colors.surfaceMuted,
    borderRadius: Radius.full,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  adminSlotCountText: {
    fontSize: 11,
    fontWeight: "600",
    color: Colors.textSecondary,
  },
  adminNameWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  adminNamePill: {
    borderRadius: Radius.full,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  adminNameText: {
    fontSize: 13,
    fontWeight: "700",
  },
});
