"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileCheck2,
  PlusCircle,
  UserCheck,
  UserMinus,
  Users,
  UserX,
} from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch, formatMinutesToHours } from "@/lib/admin-client";

interface DashboardData {
  date: string;
  timezone: string;
  holiday: { title: string } | null;
  kpis: {
    totalActiveEmployees: number;
    scheduledToday: number;
    checkedIn: number;
    checkedOut: number;
    currentlyPresent: number;
    lateEmployees: number;
    absentEmployees: number;
    onLeaveEmployees: number;
    dailyWorkReportsSubmitted: number;
    totalWorkReportsStarted: number;
    pendingCorrectionRequests: number;
    pendingLeaveRequests: number;
  };
  departmentBreakdown: Array<{
    departmentId: string;
    name: string;
    code: string;
    totalEmployees: number;
    present: number;
    late: number;
    onLeave: number;
  }>;
  dailyWorkSummary: {
    reportsCount: number;
    submittedCount: number;
    totalActivities: number;
    completedActivities: number;
    pendingActivities: number;
  };
  recentActivity: Array<{
    id: string;
    status: string;
    isLate: boolean;
    checkInLocalTime: string | null;
    checkOutLocalTime: string | null;
    workDurationMinutes: number;
    employee: {
      employeeCode: string;
      fullName: string;
      department: { name: string };
      designation: { title: string };
    };
  }>;
  pendingCorrections: Array<{
    id: string;
    requestedDate: string;
    correctionType: string;
    requestedCheckInLocalTime: string | null;
    requestedCheckOutLocalTime: string | null;
    reason: string;
    employee: {
      employeeCode: string;
      fullName: string;
      department: { name: string };
    };
  }>;
}

export default function AdminOverviewPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [selectedDate, setSelectedDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadDashboard = useCallback(async (dateOverride?: string) => {
    try {
      setError(null);
      const q = dateOverride ? `?date=${encodeURIComponent(dateOverride)}` : "";
      const res = await apiFetch<DashboardData>(`/api/admin/dashboard${q}`);
      setData(res.data);
      if (!dateOverride) setSelectedDate(res.data.date);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load dashboard");
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  async function handleCorrectionDecision(id: string, status: "APPROVED" | "REJECTED") {
    setBusyId(id);
    try {
      await apiFetch(`/api/attendance/correction/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await loadDashboard(selectedDate || undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusyId(null);
    }
  }

  const kpis = data?.kpis;
  const statCards = kpis
    ? [
        { label: "Active Employees", value: kpis.totalActiveEmployees, icon: Users, tone: "blue" },
        { label: "Scheduled Today", value: kpis.scheduledToday, icon: Clock, tone: "slate" },
        { label: "Checked In", value: kpis.checkedIn, icon: UserCheck, tone: "emerald" },
        { label: "Checked Out", value: kpis.checkedOut, icon: CheckCircle2, tone: "indigo" },
        { label: "Currently Present", value: kpis.currentlyPresent, icon: UserCheck, tone: "cyan" },
        { label: "Late Arrivals", value: kpis.lateEmployees, icon: AlertCircle, tone: "amber" },
        { label: "Absent", value: kpis.absentEmployees, icon: UserX, tone: "rose" },
        { label: "On Leave", value: kpis.onLeaveEmployees, icon: UserMinus, tone: "violet" },
        {
          label: "Work Reports Submitted",
          value: `${kpis.dailyWorkReportsSubmitted}/${kpis.totalActiveEmployees}`,
          icon: FileCheck2,
          tone: "blue",
        },
      ]
    : [];

  return (
    <AdminShell
      title="Executive Attendance & Work Overview"
      subtitle={data ? `Timezone: ${data.timezone} • Date: ${data.date}` : "Loading metrics..."}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/ui-actions?new=1"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold shadow-xs"
          >
            <PlusCircle className="w-4 h-4" />
            Add UI Action Button
          </Link>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => {
              setSelectedDate(e.target.value);
              loadDashboard(e.target.value);
            }}
            className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm bg-white"
          />
        </div>
      }
    >
      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      {data?.holiday && (
        <div className="mb-5 p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 text-sm font-medium">
          Office Holiday Today: {data.holiday.title}
        </div>
      )}

      {/* KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5 mb-6">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-slate-500">{card.label}</span>
                <Icon className="w-4 h-4 text-blue-600" />
              </div>
              <div className="text-2xl font-bold text-slate-900">{card.value}</div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
        {/* Department-wise attendance */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-slate-900">Department-Wise Attendance</h2>
            <Link href="/admin/attendance" className="text-xs font-medium text-blue-600 hover:underline">
              View All Records →
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                  <th className="pb-2.5 font-medium">Department</th>
                  <th className="pb-2.5 font-medium">Active</th>
                  <th className="pb-2.5 font-medium">Present</th>
                  <th className="pb-2.5 font-medium">Late</th>
                  <th className="pb-2.5 font-medium">On Leave</th>
                  <th className="pb-2.5 font-medium">Attendance %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data?.departmentBreakdown.map((dept) => {
                  const pct =
                    dept.totalEmployees > 0
                      ? Math.round((dept.present / dept.totalEmployees) * 100)
                      : 0;
                  return (
                    <tr key={dept.departmentId}>
                      <td className="py-3 font-medium text-slate-900">{dept.name}</td>
                      <td className="py-3 text-slate-600">{dept.totalEmployees}</td>
                      <td className="py-3 text-emerald-700 font-medium">{dept.present}</td>
                      <td className="py-3 text-amber-600">{dept.late}</td>
                      <td className="py-3 text-violet-600">{dept.onLeave}</td>
                      <td className="py-3">
                        <div className="flex items-center gap-2">
                          <div className="w-20 h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-blue-600 rounded-full"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-xs text-slate-600 font-medium">{pct}%</span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Daily Work Summary */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-semibold text-slate-900">Daily Work Summary</h2>
              <Link href="/admin/work-reports" className="text-xs font-medium text-blue-600 hover:underline">
                Reports →
              </Link>
            </div>
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-slate-50 flex justify-between items-center">
                <span className="text-sm text-slate-600">Reports Started</span>
                <span className="font-bold text-slate-900">
                  {data?.dailyWorkSummary.reportsCount ?? 0}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-blue-50 flex justify-between items-center">
                <span className="text-sm text-blue-800">Reports Submitted</span>
                <span className="font-bold text-blue-700">
                  {data?.dailyWorkSummary.submittedCount ?? 0}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 flex justify-between items-center">
                <span className="text-sm text-emerald-800">Completed Activities</span>
                <span className="font-bold text-emerald-700">
                  {data?.dailyWorkSummary.completedActivities ?? 0}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 flex justify-between items-center">
                <span className="text-sm text-amber-800">Pending Activities</span>
                <span className="font-bold text-amber-700">
                  {data?.dailyWorkSummary.pendingActivities ?? 0}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>Pending Leave Requests: {kpis?.pendingLeaveRequests ?? 0}</span>
            <Link href="/admin/settings" className="text-blue-600 font-medium hover:underline">
              Manage
            </Link>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Pending Correction Requests */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-slate-900">Pending Correction Requests</h2>
            <Link href="/admin/attendance?tab=corrections" className="text-xs font-medium text-blue-600 hover:underline">
              View All →
            </Link>
          </div>
          {!data?.pendingCorrections.length ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              No pending attendance correction requests.
            </p>
          ) : (
            <div className="space-y-3">
              {data.pendingCorrections.map((c) => (
                <div key={c.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50">
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <div>
                      <div className="font-semibold text-sm text-slate-900">
                        {c.employee.fullName}{" "}
                        <span className="text-xs font-normal text-slate-500">
                          ({c.employee.employeeCode})
                        </span>
                      </div>
                      <div className="text-xs text-slate-500">
                        {c.requestedDate} • {c.correctionType}{" "}
                        {c.requestedCheckInLocalTime && `• In: ${c.requestedCheckInLocalTime}`}{" "}
                        {c.requestedCheckOutLocalTime && `• Out: ${c.requestedCheckOutLocalTime}`}
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-slate-700 mb-3">{c.reason}</p>
                  <div className="flex gap-2">
                    <button
                      disabled={busyId === c.id}
                      onClick={() => handleCorrectionDecision(c.id, "APPROVED")}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Approve
                    </button>
                    <button
                      disabled={busyId === c.id}
                      onClick={() => handleCorrectionDecision(c.id, "REJECTED")}
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Attendance Activity */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <h2 className="font-semibold text-slate-900 mb-4">Recent Attendance Activity</h2>
          {!data?.recentActivity.length ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              No attendance check-ins recorded for this date yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.recentActivity.map((item) => (
                <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium text-sm text-slate-900 truncate">
                      {item.employee.fullName}
                    </div>
                    <div className="text-xs text-slate-500 truncate">
                      {item.employee.employeeCode} • {item.employee.department.name}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-semibold text-slate-800">
                      {item.checkInLocalTime || "--"} → {item.checkOutLocalTime || "Active"}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {item.status}
                      {item.workDurationMinutes > 0 && ` • ${formatMinutesToHours(item.workDurationMinutes)}`}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </AdminShell>
  );
}
