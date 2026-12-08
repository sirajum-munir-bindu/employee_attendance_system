"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Download, Lock, Trash2, Unlock } from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch, formatMinutesToHours } from "@/lib/admin-client";

interface WorkActivityItem {
  id: string;
  title: string;
  description: string;
  departmentOrProject: string;
  taskCategory: string;
  status: string;
  priority: string;
  timeSpentMinutes: number;
  completionPercentage: number;
}

interface WorkReportItem {
  id: string;
  reportDate: string;
  summary: string | null;
  totalMinutesSpent: number;
  completionPercentage: number;
  status: string;
  completedCount: number;
  pendingCount: number;
  isUnlockedByAdmin: boolean;
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
    department: { id: string; name: string };
    designation: { title: string };
  };
  activities: WorkActivityItem[];
}

export default function AdminWorkReportsPage() {
  const [reports, setReports] = useState<WorkReportItem[]>([]);
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);
  const [employees, setEmployees] = useState<Array<{ id: string; fullName: string }>>([]);
  const [dateFilter, setDateFilter] = useState("");
  const [deptId, setDeptId] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [project, setProject] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    try {
      setError(null);
      const params = new URLSearchParams({ limit: "30" });
      if (dateFilter) params.set("date", dateFilter);
      if (deptId) params.set("departmentId", deptId);
      if (employeeId) params.set("employeeId", employeeId);
      if (project.trim()) params.set("project", project.trim());
      if (status) params.set("status", status);

      const [repRes, metaRes, empRes] = await Promise.all([
        apiFetch<WorkReportItem[]>(`/api/work-reports?${params.toString()}`),
        apiFetch<{ departments: Array<{ id: string; name: string }> }>("/api/meta"),
        apiFetch<Array<{ id: string; fullName: string }>>("/api/employees?limit=100"),
      ]);
      setReports(repRes.data);
      setDepartments(metaRes.data.departments);
      setEmployees(empRes.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load work reports");
    }
  }, [dateFilter, deptId, employeeId, project, status]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  async function unlockReport(id: string) {
    try {
      await apiFetch(`/api/work-reports/${id}/unlock`, { method: "PATCH" });
      await loadReports();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to unlock report");
    }
  }

  async function lockReport(id: string) {
    try {
      await apiFetch(`/api/work-reports/${id}/lock`, { method: "PATCH" });
      await loadReports();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to lock report");
    }
  }

  async function deleteReport(rep: WorkReportItem) {
    if (
      !window.confirm(
        `Delete work report for ${rep.employee.fullName} (${rep.employee.employeeCode}) on ${rep.reportDate} and all its activities?`,
      )
    ) {
      return;
    }
    setError(null);
    try {
      await apiFetch(`/api/work-reports/${rep.id}`, { method: "DELETE" });
      await loadReports();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete work report");
    }
  }

  function exportExcel() {
    const params = new URLSearchParams({ format: "xlsx" });
    if (dateFilter) params.set("date", dateFilter);
    if (deptId) params.set("departmentId", deptId);
    if (employeeId) params.set("employeeId", employeeId);
    if (project.trim()) params.set("project", project.trim());
    if (status) params.set("status", status);
    window.open(`/api/work-reports?${params.toString()}`, "_blank");
  }

  return (
    <AdminShell
      title="Daily Work Reports & Productivity"
      subtitle="Review employee tasks, project progress, completion rates, and export Excel reports"
      actions={
        <button
          onClick={exportExcel}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
        >
          <Download className="w-4 h-4" />
          Export Excel
        </button>
      }
    >
      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 p-4 mb-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
        <div>
          <label className="block text-xs text-slate-500 mb-1">Date</label>
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Department</label>
          <select
            value={deptId}
            onChange={(e) => setDeptId(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
          >
            <option value="">All</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Employee</label>
          <select
            value={employeeId}
            onChange={(e) => setEmployeeId(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
          >
            <option value="">All</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.fullName}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Project / Tag</label>
          <input
            value={project}
            onChange={(e) => setProject(e.target.value)}
            placeholder="Filter by project..."
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Report Status</label>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
          >
            <option value="">All</option>
            <option value="DRAFT">DRAFT</option>
            <option value="SUBMITTED">SUBMITTED</option>
            <option value="UNLOCKED">UNLOCKED</option>
            <option value="LOCKED">LOCKED</option>
          </select>
        </div>
      </div>

      <div className="space-y-4">
        {reports.map((rep) => (
          <div key={rep.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <div className="font-bold text-slate-900">
                  {rep.employee.fullName}{" "}
                  <span className="text-xs font-normal text-slate-500">
                    ({rep.employee.employeeCode} • {rep.employee.department.name})
                  </span>
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Report Date: <span className="font-mono">{rep.reportDate}</span> • Completed:{" "}
                  <span className="text-emerald-700 font-semibold">{rep.completedCount}</span> •
                  Pending: <span className="text-amber-700 font-semibold">{rep.pendingCount}</span>{" "}
                  • Time: {formatMinutesToHours(rep.totalMinutesSpent)} • Completion:{" "}
                  {rep.completionPercentage}%
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                    rep.status === "LOCKED"
                      ? "bg-rose-50 text-rose-700"
                      : rep.status === "UNLOCKED"
                        ? "bg-amber-50 text-amber-700"
                        : rep.status === "SUBMITTED"
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-blue-50 text-blue-700"
                  }`}
                >
                  {rep.status}
                </span>
                {rep.status !== "UNLOCKED" && (
                  <button
                    onClick={() => unlockReport(rep.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    Unlock Edit
                  </button>
                )}
                {rep.status !== "LOCKED" && (
                  <button
                    onClick={() => lockReport(rep.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 text-xs font-medium text-rose-700 hover:bg-rose-50 cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Lock
                  </button>
                )}
                <button
                  onClick={() => deleteReport(rep)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 text-xs font-medium text-rose-600 hover:bg-rose-50 cursor-pointer"
                  title="Delete work report"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              </div>
            </div>

            {rep.summary && (
              <p className="text-sm text-slate-700 mt-3 bg-slate-50 p-3 rounded-xl">
                {rep.summary}
              </p>
            )}

            <div className="mt-3 space-y-2">
              {rep.activities.map((act) => (
                <div
                  key={act.id}
                  className="p-3 rounded-xl border border-slate-200 flex flex-wrap items-start justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-sm text-slate-900">{act.title}</div>
                    <p className="text-xs text-slate-600 mt-0.5">{act.description}</p>
                    {(act.departmentOrProject !== "General" || act.taskCategory !== "General") && (
                      <div className="text-[11px] text-slate-500 mt-1">
                        Project: {act.departmentOrProject} • Category: {act.taskCategory} • Priority:{" "}
                        {act.priority}
                      </div>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-800">
                      {act.status}
                    </span>
                    <div className="text-xs text-slate-500 mt-1">
                      {formatMinutesToHours(act.timeSpentMinutes)} • {act.completionPercentage}%
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
        {reports.length === 0 && (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
            No work reports match the selected filters.
          </div>
        )}
      </div>
    </AdminShell>
  );
}
