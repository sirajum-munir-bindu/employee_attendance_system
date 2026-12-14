import React from "react";
import {
  Alert,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/lib/api";
import { Colors, Radius, Spacing, formatMinutes } from "@/constants/design";
import {
  getDhakaTodayIso,
  getSatToThuWeekRange,
  summarizeSingleEmployeeRosterHours,
} from "@/lib/roster-hours";
import { Avatar } from "@/components/ui/Avatar";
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
  items: {
    id: string;
    rosterDate: string;
    status: string;
    displayStatus?: string;
    holidayTitle: string | null;
    scheduledStartTime: string;
    scheduledEndTime: string;
    shift: { name: string; code: string };
  }[];
}

interface NoticePreview {
  id: string;
  title: string;
  content: string;
  priority: "NORMAL" | "IMPORTANT" | "URGENT";
  isPinned: boolean;
  createdAt: string;
  authorName: string;
}

interface UiActionButtonItem {
  id: string;
  label: string;
  url: string;
  sortOrder: number;
}

async function openUiActionUrl(url: string): Promise<void> {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      Alert.alert("Invalid link", "Only http:// and https:// website links are supported.");
      return;
    }
    await Linking.openURL(url);
  } catch {
    Alert.alert("Unable to open link", "Please verify this website link in the Admin Console.");
  }
}

const MONTH_ABBR = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
];
const WEEKDAY_ABBR = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function parseDateParts(iso: string | undefined): {
  month: string;
  day: string;
  weekday: string;
  pretty: string;
} {
  if (!iso || iso.length < 10) {
    return { month: "--", day: "--", weekday: "", pretty: "--" };
  }
  const [yStr, mStr, dStr] = iso.slice(0, 10).split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (!y || !m || !d) {
    return { month: "--", day: "--", weekday: "", pretty: iso };
  }
  const utc = new Date(Date.UTC(y, m - 1, d, 12));
  const month = MONTH_ABBR[m - 1] ?? "--";
  const weekday = WEEKDAY_ABBR[utc.getUTCDay()] ?? "";
  return {
    month,
    day: String(d).padStart(2, "0"),
    weekday,
    pretty: `${weekday}, ${month} ${d}`,
  };
}

function getNoticeAccent(priority: NoticePreview["priority"]): string {
  if (priority === "URGENT") return Colors.danger;
  if (priority === "IMPORTANT") return Colors.warning;
  return Colors.primary;
}

export default function HomeDashboardScreen() {
  const router = useRouter();
  const { user, organization } = useAuth();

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

  const noticesQuery = useQuery({
    queryKey: ["notices"],
    enabled: Boolean(user),
    staleTime: 30_000,
    queryFn: () => apiRequest<NoticePreview[]>("/api/notices?limit=3").then((r) => r.data),
  });

  const uiActionsQuery = useQuery({
    queryKey: ["ui-actions", organization?.id],
    enabled: Boolean(user && organization?.id),
    staleTime: 30_000,
    queryFn: () => apiRequest<UiActionButtonItem[]>("/api/ui-actions").then((r) => r.data),
  });

  if (attendanceQuery.isLoading) {
    return <LoadingView label="Loading dashboard..." />;
  }

  const emp = user?.employee;
  const isAdmin = user?.role === "ADMIN" || user?.role === "HR_MANAGER";
  const today = attendanceQuery.data?.today;
  const weeklyHours = summarizeSingleEmployeeRosterHours(
    weeklyRosterQuery.data?.items ?? [],
  );
  const todayDateInfo = parseDateParts(today?.date);
  const completionPct = Math.min(
    100,
    Math.max(0, today?.workUpdateStatus.completionPercentage ?? 0),
  );
  const activitiesCount = today?.workUpdateStatus.activitiesCount ?? 0;
  const uiActions = uiActionsQuery.data ?? [];

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={
            attendanceQuery.isRefetching ||
            rosterQuery.isRefetching ||
            weeklyRosterQuery.isRefetching ||
            noticesQuery.isRefetching ||
            uiActionsQuery.isRefetching
          }
          onRefresh={() => {
            attendanceQuery.refetch();
            rosterQuery.refetch();
            weeklyRosterQuery.refetch();
            noticesQuery.refetch();
            uiActionsQuery.refetch();
          }}
        />
      }
    >
      {/* Hero Banner Card */}
      <View style={styles.heroCard}>
        <View style={styles.heroOrbTopRight} />
        <View style={styles.heroOrbBottomLeft} />

        <View style={styles.heroTopBar}>
          <View style={styles.heroDatePill}>
            <Ionicons name="calendar-outline" size={13} color="#DBEAFE" />
            <Text style={styles.heroDateText}>
              {todayDateInfo.pretty} • {attendanceQuery.data?.timezone || "Asia/Dhaka"}
            </Text>
          </View>
          <StatusBadge status={today?.status || "NOT_CHECKED_IN"} />
        </View>

        <View style={styles.heroIdentityRow}>
          <View style={styles.avatarRing}>
            <Avatar
              name={emp?.fullName || user?.email || "User"}
              uri={emp?.avatarUrl}
              size={58}
            />
          </View>
          <View style={styles.heroIdentityText}>
            <Text style={styles.heroName} numberOfLines={1}>
              {emp?.fullName || user?.email}
            </Text>
            <Text style={styles.heroMeta} numberOfLines={1}>
              {emp?.designation?.title || user?.role} • {emp?.department?.name || "Corporate"}
            </Text>
            <View style={styles.heroTagRow}>
              <View style={styles.heroTag}>
                <Ionicons name="id-card-outline" size={11} color="#DBEAFE" />
                <Text style={styles.heroTagText}>{emp?.employeeCode || "ADMIN"}</Text>
              </View>
              {organization && (
                <View style={styles.heroTag}>
                  <Ionicons name="business-outline" size={11} color="#DBEAFE" />
                  <Text style={styles.heroTagText} numberOfLines={1}>
                    {organization.name} ({organization.code})
                  </Text>
                </View>
              )}
            </View>
          </View>
        </View>

        {/* Hero KPI Strip */}
        <View style={styles.kpiStrip}>
          <View style={styles.kpiCell}>
            <Text style={styles.kpiLabel}>Check-In</Text>
            <Text style={styles.kpiValue}>{today?.checkInLocalTime || "--:--"}</Text>
            <Text style={styles.kpiSub} numberOfLines={1}>
              {today?.shiftName || "Today"}
            </Text>
          </View>

          <View style={styles.kpiDivider} />

          <View style={styles.kpiCell}>
            <Text style={styles.kpiLabel}>Weekly Roster</Text>
            <Text style={styles.kpiValue}>{emp ? weeklyHours.formattedHours : "--"}</Text>
            <Text style={styles.kpiSub} numberOfLines={1}>
              {emp
                ? `${weeklyHours.slotCount} ${weeklyHours.slotCount === 1 ? "slot" : "slots"} • ${weeklyHours.dayCount}d`
                : "Sat – Thu"}
            </Text>
          </View>

          <View style={styles.kpiDivider} />

          <View style={styles.kpiCell}>
            <Text style={styles.kpiLabel}>Work Logged</Text>
            <Text style={styles.kpiValue}>{completionPct}%</Text>
            <Text style={styles.kpiSub} numberOfLines={1}>
              {activitiesCount} {activitiesCount === 1 ? "task" : "tasks"}
            </Text>
          </View>
        </View>
      </View>

      {/* Admin Quick Actions */}
      {isAdmin && (
        <View style={styles.quickGrid}>
          <Pressable
            style={({ pressed }) => [styles.quickBtn, pressed && styles.cardPressed]}
            onPress={() => router.push("/(tabs)/meetings")}
          >
            <View style={styles.quickHeader}>
              <View style={[styles.quickIcon, { backgroundColor: Colors.primarySoft }]}>
                <Ionicons name="calendar" size={19} color={Colors.primary} />
              </View>
              <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />
            </View>
            <Text style={styles.quickTitle}>Meeting Attendance</Text>
            <Text style={styles.quickSub}>Record attendees</Text>
          </Pressable>

          <Pressable
            style={({ pressed }) => [styles.quickBtn, pressed && styles.cardPressed]}
            onPress={() => router.push("/(tabs)/log")}
          >
            <View style={styles.quickHeader}>
              <View style={[styles.quickIcon, { backgroundColor: Colors.infoSoft }]}>
                <Ionicons name="list" size={19} color={Colors.info} />
              </View>
              <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />
            </View>
            <Text style={styles.quickTitle}>Daily Log</Text>
            <Text style={styles.quickSub}>Live check-in & out</Text>
          </Pressable>
        </View>
      )}

      {/* Company Custom UI Action Buttons */}
      {uiActions.length > 0 && (
        <View style={styles.customActionsRow}>
          {uiActions.map((btn) => (
            <Pressable
              key={btn.id}
              onPress={() => openUiActionUrl(btn.url)}
              style={({ pressed }) => [styles.customActionBtn, pressed && styles.cardPressed]}
            >
              <Ionicons name="open-outline" size={16} color="#FFFFFF" />
              <Text style={styles.customActionBtnText} numberOfLines={1}>
                {btn.label}
              </Text>
            </Pressable>
          ))}
        </View>
      )}

      {/* Daily Work Update Spotlight Card */}
      <Card style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <View style={styles.sectionTitleGroup}>
            <View style={[styles.sectionIconBadge, { backgroundColor: Colors.primarySoft }]}>
              <Ionicons name="briefcase-outline" size={17} color={Colors.primary} />
            </View>
            <View>
              <Text style={styles.sectionTitle}>Daily Work Update</Text>
              <Text style={styles.sectionSub}>Today&apos;s activity progress</Text>
            </View>
          </View>
          <StatusBadge status={today?.workUpdateStatus.status || "NOT_STARTED"} />
        </View>

        <View style={styles.workStatsBox}>
          <View style={styles.workStatsRow}>
            <View>
              <Text style={styles.workBig}>
                {activitiesCount} {activitiesCount === 1 ? "Activity" : "Activities"}
              </Text>
              <Text style={styles.workSub}>
                Time logged:{" "}
                <Text style={styles.workHighlight}>
                  {formatMinutes(today?.workUpdateStatus.totalMinutesSpent ?? 0)}
                </Text>
              </Text>
            </View>
            <Pressable
              onPress={() => router.push("/(tabs)/work")}
              style={({ pressed }) => [styles.openPillBtn, pressed && styles.cardPressed]}
            >
              <Text style={styles.openPillText}>Open</Text>
              <Ionicons name="arrow-forward" size={14} color="#FFFFFF" />
            </Pressable>
          </View>

          <View style={styles.progressWrap}>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${completionPct}%` }]} />
            </View>
            <Text style={styles.progressLabel}>{completionPct}%</Text>
          </View>
        </View>
      </Card>

      {/* Company Notices Card */}
      <Card style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <View style={styles.sectionTitleGroup}>
            <View style={[styles.sectionIconBadge, { backgroundColor: Colors.warningSoft }]}>
              <Ionicons name="megaphone-outline" size={17} color={Colors.warning} />
            </View>
            <View>
              <Text style={styles.sectionTitle}>Company Notices</Text>
              <Text style={styles.sectionSub}>Announcements & alerts</Text>
            </View>
          </View>
          <Pressable
            onPress={() => router.push("/notices")}
            style={({ pressed }) => [styles.linkChip, pressed && styles.cardPressed]}
          >
            <Text style={styles.linkChipText}>{isAdmin ? "Manage / Post" : "View All"}</Text>
          </Pressable>
        </View>

        {!noticesQuery.data?.length ? (
          <View style={styles.emptyBox}>
            <Ionicons name="notifications-off-outline" size={20} color={Colors.textMuted} />
            <Text style={styles.emptyText}>
              {isAdmin
                ? 'No notices yet. Tap "Manage / Post" to broadcast to your team.'
                : "No company notices at this time."}
            </Text>
          </View>
        ) : (
          <View style={styles.listStack}>
            {noticesQuery.data.slice(0, 2).map((n) => {
              const accent = getNoticeAccent(n.priority);
              return (
                <Pressable
                  key={n.id}
                  onPress={() => router.push("/notices")}
                  style={({ pressed }) => [styles.noticeTile, pressed && styles.cardPressed]}
                >
                  <View style={[styles.noticeAccentBar, { backgroundColor: accent }]} />
                  <View style={styles.noticeBody}>
                    <View style={styles.noticeTopRow}>
                      <View style={styles.noticeTitleWrap}>
                        {n.isPinned && (
                          <Ionicons name="pin" size={13} color={Colors.primary} />
                        )}
                        <Text style={styles.noticeTitle} numberOfLines={1}>
                          {n.title}
                        </Text>
                      </View>
                      <StatusBadge
                        status={
                          n.priority === "URGENT"
                            ? "ABSENT"
                            : n.priority === "IMPORTANT"
                              ? "LATE"
                              : "SCHEDULED"
                        }
                        customLabel={n.priority}
                      />
                    </View>
                    <Text style={styles.noticeContent} numberOfLines={2}>
                      {n.content}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
      </Card>

      {/* Upcoming Office Schedule */}
      <Card style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <View style={styles.sectionTitleGroup}>
            <View style={[styles.sectionIconBadge, { backgroundColor: Colors.infoSoft }]}>
              <Ionicons name="time-outline" size={17} color={Colors.info} />
            </View>
            <View>
              <Text style={styles.sectionTitle}>Upcoming Schedule</Text>
              <Text style={styles.sectionSub}>Your next assigned shifts</Text>
            </View>
          </View>
          <Pressable
            onPress={() => router.push("/(tabs)/roster")}
            style={({ pressed }) => [styles.linkChip, pressed && styles.cardPressed]}
          >
            <Text style={styles.linkChipText}>Full Roster</Text>
          </Pressable>
        </View>

        {!rosterQuery.data?.items?.length ? (
          <View style={styles.emptyBox}>
            <Ionicons name="calendar-clear-outline" size={20} color={Colors.textMuted} />
            <Text style={styles.emptyText}>No upcoming shifts assigned yet.</Text>
          </View>
        ) : (
          <View style={styles.listStack}>
            {rosterQuery.data.items.slice(0, 5).map((item) => {
              const dInfo = parseDateParts(item.rosterDate);
              return (
                <View key={item.id} style={styles.scheduleItem}>
                  <View style={styles.dateTile}>
                    <Text style={styles.dateTileMonth}>{dInfo.month}</Text>
                    <Text style={styles.dateTileDay}>{dInfo.day}</Text>
                  </View>
                  <View style={styles.scheduleMiddle}>
                    <Text style={styles.scheduleTitle} numberOfLines={1}>
                      {dInfo.weekday ? `${dInfo.weekday} • ` : ""}
                      {item.shift.name}
                    </Text>
                    <View style={styles.scheduleTimeRow}>
                      <Ionicons name="time-outline" size={12} color={Colors.textSecondary} />
                      <Text style={styles.scheduleTimeText}>
                        {item.scheduledStartTime} – {item.scheduledEndTime}
                      </Text>
                    </View>
                    {item.holidayTitle ? (
                      <Text style={styles.holidayHint} numberOfLines={1}>
                        {item.holidayTitle}
                      </Text>
                    ) : null}
                  </View>
                  <StatusBadge status={item.status} />
                </View>
              );
            })}
          </View>
        )}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    padding: Spacing.lg,
    gap: Spacing.md,
    paddingBottom: 34,
  },
  cardPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.985 }],
  },
  heroCard: {
    position: "relative",
    overflow: "hidden",
    backgroundColor: Colors.primaryDark,
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    shadowColor: "#1E3A8A",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.24,
    shadowRadius: 14,
    elevation: 6,
  },
  heroOrbTopRight: {
    position: "absolute",
    top: -46,
    right: -36,
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: "rgba(96, 165, 250, 0.24)",
  },
  heroOrbBottomLeft: {
    position: "absolute",
    bottom: -55,
    left: -30,
    width: 130,
    height: 130,
    borderRadius: 65,
    backgroundColor: "rgba(59, 130, 246, 0.2)",
  },
  heroTopBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 14,
  },
  heroDatePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(255, 255, 255, 0.14)",
    borderRadius: Radius.full,
    paddingHorizontal: 10,
    paddingVertical: 5,
    flexShrink: 1,
  },
  heroDateText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#EFF6FF",
  },
  heroIdentityRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  avatarRing: {
    padding: 2.5,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: "rgba(255, 255, 255, 0.55)",
    backgroundColor: "rgba(255, 255, 255, 0.15)",
  },
  heroIdentityText: {
    flex: 1,
  },
  heroName: {
    fontSize: 19,
    fontWeight: "800",
    color: "#FFFFFF",
    letterSpacing: -0.2,
  },
  heroMeta: {
    fontSize: 12.5,
    color: "#DBEAFE",
    fontWeight: "500",
    marginTop: 2,
  },
  heroTagRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 7,
  },
  heroTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(15, 23, 42, 0.24)",
    borderRadius: Radius.full,
    paddingHorizontal: 8,
    paddingVertical: 3,
    maxWidth: "100%",
  },
  heroTagText: {
    fontSize: 10.5,
    fontWeight: "600",
    color: "#EFF6FF",
    flexShrink: 1,
  },
  kpiStrip: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 16,
    paddingVertical: 11,
    paddingHorizontal: 8,
    borderRadius: Radius.md,
    backgroundColor: "rgba(255, 255, 255, 0.13)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.16)",
  },
  kpiCell: {
    flex: 1,
    alignItems: "center",
    paddingHorizontal: 4,
  },
  kpiDivider: {
    width: 1,
    height: 32,
    backgroundColor: "rgba(255, 255, 255, 0.2)",
  },
  kpiLabel: {
    fontSize: 10,
    fontWeight: "600",
    color: "#BFDBFE",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  kpiValue: {
    fontSize: 15,
    fontWeight: "800",
    color: "#FFFFFF",
    marginTop: 2,
  },
  kpiSub: {
    fontSize: 10.5,
    color: "#DBEAFE",
    marginTop: 1,
  },
  quickGrid: {
    flexDirection: "row",
    gap: 10,
  },
  quickBtn: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 14,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  quickHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  quickIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  quickTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: Colors.text,
  },
  quickSub: {
    fontSize: 11.5,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  sectionCard: {
    padding: Spacing.lg,
    borderRadius: Radius.lg,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 12,
  },
  sectionTitleGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
  },
  sectionIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionTitle: {
    fontSize: 15.5,
    fontWeight: "700",
    color: Colors.text,
  },
  sectionSub: {
    fontSize: 11,
    color: Colors.textMuted,
    marginTop: 1,
  },
  workStatsBox: {
    backgroundColor: Colors.background,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 12,
    gap: 10,
  },
  workStatsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  workBig: {
    fontSize: 16,
    fontWeight: "800",
    color: Colors.text,
  },
  workSub: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  workHighlight: {
    fontWeight: "700",
    color: Colors.primary,
  },
  openPillBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: Colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radius.full,
  },
  openPillText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  progressWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  progressTrack: {
    flex: 1,
    height: 7,
    borderRadius: Radius.full,
    backgroundColor: Colors.border,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: Radius.full,
    backgroundColor: Colors.primary,
  },
  progressLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.textSecondary,
    minWidth: 34,
    textAlign: "right",
  },
  linkChip: {
    backgroundColor: Colors.primarySoft,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    borderRadius: Radius.full,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  linkChipText: {
    fontSize: 11.5,
    fontWeight: "700",
    color: Colors.primary,
  },
  emptyBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: Colors.background,
    borderRadius: Radius.md,
    padding: 12,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  emptyText: {
    flex: 1,
    fontSize: 12.5,
    color: Colors.textSecondary,
    lineHeight: 18,
  },
  listStack: {
    gap: 8,
  },
  noticeTile: {
    flexDirection: "row",
    backgroundColor: Colors.background,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: "hidden",
  },
  noticeAccentBar: {
    width: 4,
  },
  noticeBody: {
    flex: 1,
    padding: 11,
    gap: 5,
  },
  noticeTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  noticeTitleWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    flex: 1,
  },
  noticeTitle: {
    fontSize: 13.5,
    fontWeight: "700",
    color: Colors.text,
    flexShrink: 1,
  },
  noticeContent: {
    fontSize: 12,
    color: Colors.textSecondary,
    lineHeight: 17,
  },
  scheduleItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: Colors.background,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 10,
  },
  dateTile: {
    width: 44,
    height: 46,
    borderRadius: Radius.sm,
    backgroundColor: Colors.primarySoft,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    alignItems: "center",
    justifyContent: "center",
  },
  dateTileMonth: {
    fontSize: 9.5,
    fontWeight: "800",
    color: Colors.primary,
    letterSpacing: 0.5,
  },
  dateTileDay: {
    fontSize: 16,
    fontWeight: "800",
    color: Colors.primaryDark,
    marginTop: -1,
  },
  scheduleMiddle: {
    flex: 1,
    gap: 2,
  },
  scheduleTitle: {
    fontSize: 13.5,
    fontWeight: "700",
    color: Colors.text,
  },
  scheduleTimeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  scheduleTimeText: {
    fontSize: 12,
    color: Colors.textSecondary,
    fontWeight: "500",
  },
  holidayHint: {
    fontSize: 11,
    color: Colors.info,
    fontWeight: "600",
  },
  customActionsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  customActionBtn: {
    flexGrow: 1,
    flexBasis: "47%",
    minWidth: "47%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.primary,
    borderRadius: Radius.lg,
    paddingVertical: 14,
    paddingHorizontal: 16,
    shadowColor: "#1E3A8A",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.18,
    shadowRadius: 6,
    elevation: 3,
  },
  customActionBtnText: {
    fontSize: 14.5,
    fontWeight: "700",
    color: "#FFFFFF",
    letterSpacing: 0.2,
    flexShrink: 1,
  },
});
