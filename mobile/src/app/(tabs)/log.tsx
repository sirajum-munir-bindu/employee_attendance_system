import React, { useCallback, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useFocusEffect } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/lib/api";
import { Colors, Radius, Spacing } from "@/constants/design";
import { addIsoDays, getDhakaTodayIso } from "@/lib/roster-hours";
import { Card } from "@/components/ui/Card";
import { EmptyState, LoadingView } from "@/components/ui/StateViews";

interface AdminAttendanceLogRow {
  id: string;
  attendanceDate: string;
  status: string;
  isOnHold?: boolean;
  checkInAt: string | null;
  checkOutAt: string | null;
  checkInLocalTime: string | null;
  checkOutLocalTime: string | null;
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
  };
}

export default function AdminLogScreen() {
  const { user } = useAuth();
  const isAdmin = user?.role === "ADMIN" || user?.role === "HR_MANAGER";
  const [selectedDate, setSelectedDate] = useState(getDhakaTodayIso);
  const todayIso = getDhakaTodayIso();

  const logQuery = useQuery({
    queryKey: ["admin-day-log", selectedDate],
    enabled: isAdmin,
    staleTime: 0,
    refetchInterval: isAdmin && selectedDate === todayIso ? 15_000 : false,
    queryFn: () =>
      apiRequest<AdminAttendanceLogRow[]>(
        `/api/attendance?date=${selectedDate}&limit=100`,
      ).then((r) => r.data),
  });

  const { refetch } = logQuery;

  useFocusEffect(
    useCallback(() => {
      if (isAdmin) {
        void refetch();
      }
    }, [isAdmin, refetch]),
  );

  if (!isAdmin) {
    return (
      <View style={styles.page}>
        <EmptyState
          icon="lock-closed-outline"
          title="Admin Access Required"
          subtitle="Only administrators and HR managers can view the daily employee log."
        />
      </View>
    );
  }

  const records = (logQuery.data ?? []).filter(
    (r) => Boolean(r.checkInAt) || Boolean(r.checkOutAt),
  );

  return (
    <View style={styles.page}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={logQuery.isRefetching}
            onRefresh={() => {
              void refetch();
            }}
          />
        }
      >
        {/* Day-to-Day Selector */}
        <Card style={styles.dateCard}>
          <View style={styles.dateNavRow}>
            <Pressable
              onPress={() => setSelectedDate((d) => addIsoDays(d, -1))}
              style={styles.arrowBtn}
            >
              <Ionicons name="chevron-back" size={18} color={Colors.primary} />
            </Pressable>

            <View style={styles.dateCenter}>
              <Text style={styles.dateLabel}>{selectedDate}</Text>
              <Text style={styles.dateSub}>
                {selectedDate === todayIso ? "Today's Log" : "Daily Log"} • {records.length}{" "}
                {records.length === 1 ? "entry" : "entries"}
              </Text>
            </View>

            <Pressable
              onPress={() => setSelectedDate((d) => addIsoDays(d, 1))}
              style={styles.arrowBtn}
            >
              <Ionicons name="chevron-forward" size={18} color={Colors.primary} />
            </Pressable>
          </View>

          {selectedDate !== todayIso && (
            <Pressable
              onPress={() => setSelectedDate(todayIso)}
              style={styles.todayBtn}
            >
              <Text style={styles.todayBtnText}>Jump to Today</Text>
            </Pressable>
          )}

          <View style={styles.legendRow}>
            <View style={styles.legendItem}>
              <View style={[styles.statusDot, styles.dotCheckedIn]} />
              <Text style={styles.legendText}>Checked In</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.statusDot, styles.dotOnHold]} />
              <Text style={styles.legendText}>On Hold</Text>
            </View>
          </View>
        </Card>

        {/* Check-In / Check-Out Table */}
        <Card style={styles.tableCard}>
          <View style={styles.tableHeader}>
            <Text style={[styles.th, styles.colName]}>Employee Name</Text>
            <Text style={[styles.th, styles.colTime]}>Check In</Text>
            <Text style={[styles.th, styles.colTime, { textAlign: "right" }]}>
              Check Out
            </Text>
          </View>

          {logQuery.isLoading ? (
            <LoadingView label="Loading daily log..." />
          ) : records.length === 0 ? (
            <EmptyState
              icon="document-text-outline"
              title="No Logs for This Day"
              subtitle={`No employee check-in or check-out logs recorded on ${selectedDate}.`}
            />
          ) : (
            records.map((row, idx) => {
              const isOnHold =
                Boolean(row.checkInAt) &&
                !row.checkOutAt &&
                (Boolean(row.isOnHold) || row.status === "ON_HOLD");
              const isActiveCheckedIn =
                Boolean(row.checkInAt) && !row.checkOutAt && !isOnHold;
              return (
                <View
                  key={row.id}
                  style={[styles.tableRow, idx === 0 && styles.tableRowFirst]}
                >
                  <View style={[styles.colName, styles.nameWithDot]}>
                    {(isActiveCheckedIn || isOnHold) && (
                      <View
                        style={[
                          styles.statusDot,
                          isOnHold ? styles.dotOnHold : styles.dotCheckedIn,
                        ]}
                      />
                    )}
                    <Text style={[styles.empName, { flexShrink: 1 }]} numberOfLines={1}>
                      {row.employee.fullName}
                    </Text>
                  </View>
                  <Text style={[styles.timeVal, styles.colTime]}>
                    {row.checkInLocalTime || "--:--"}
                  </Text>
                  <Text
                    style={[
                      styles.timeVal,
                      styles.colTime,
                      { textAlign: "right" },
                      !row.checkOutLocalTime && styles.timePending,
                    ]}
                  >
                    {row.checkOutLocalTime || "--:--"}
                  </Text>
                </View>
              );
            })
          )}
        </Card>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.lg, gap: Spacing.md, paddingBottom: 32 },
  dateCard: { padding: 14, gap: 10 },
  dateNavRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  arrowBtn: {
    width: 36,
    height: 36,
    borderRadius: Radius.full,
    backgroundColor: Colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  dateCenter: {
    flex: 1,
    alignItems: "center",
  },
  dateLabel: {
    fontSize: 16,
    fontWeight: "800",
    color: Colors.text,
  },
  dateSub: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  todayBtn: {
    alignSelf: "center",
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: Radius.full,
    backgroundColor: Colors.primarySoft,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
  },
  todayBtnText: {
    fontSize: 12,
    fontWeight: "600",
    color: Colors.primary,
  },
  tableCard: {
    padding: 0,
    overflow: "hidden",
  },
  tableHeader: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.surfaceMuted,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  th: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.textSecondary,
  },
  tableRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  tableRowFirst: {
    borderTopWidth: 0,
  },
  colName: {
    flex: 1.5,
    paddingRight: 8,
  },
  nameWithDot: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: Radius.full,
  },
  dotCheckedIn: {
    backgroundColor: "#22C55E",
    borderWidth: 1,
    borderColor: "#16A34A",
  },
  dotOnHold: {
    backgroundColor: "#FACC15",
    borderWidth: 1,
    borderColor: "#CA8A04",
  },
  legendRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
    paddingTop: 2,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  legendText: {
    fontSize: 11,
    fontWeight: "600",
    color: Colors.textSecondary,
  },
  colTime: {
    flex: 1,
  },
  empName: {
    fontSize: 14,
    fontWeight: "700",
    color: Colors.text,
  },
  timeVal: {
    fontSize: 13,
    fontWeight: "600",
    color: Colors.text,
    fontVariant: ["tabular-nums"],
  },
  timePending: {
    color: Colors.textMuted,
  },
});
