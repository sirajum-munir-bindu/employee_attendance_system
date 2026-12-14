"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Download, Trash2 } from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch, formatMinutesToHours } from "@/lib/admin-client";

interface AttendanceRow {
  id: string;
  attendanceDate: string;
  scheduledStartTime: string | null;
  scheduledEndTime: string | null;
  checkInLocalTime: string | null;
  checkOutLocalTime: string | null;
  workDurationMinutes: number;
  lateMinutes: number;
  isLate: boolean;
  isOnHold?: boolean;
  status: string;
  hasCorrection: boolean;
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
    department: { id: string; name: string };
    designation: { title: string };
  };
}

interface CorrectionRow {
  id: string;
  requestedDate: string;
  correctionType: string;
  requestedCheckInLocalTime: string | null;
  requestedCheckOutLocalTime: string | null;
  originalCheckInLocalTime: string | null;
  originalCheckOutLocalTime: string | null;
  reason: string;
  supportingNote: string | null;
  status: string;
  reviewNote: string | null;
  employee: {
    employeeCode: string;
    fullName: string;
    department: { name: string };
  };
}

export default function AdminAttendancePage() {
  const [tab, setTab] = useState<"records" | "corrections">("records");
  const [records, setRecords] = useState<AttendanceRow[]>([]);
  const [corrections, setCorrections] = useState<CorrectionRow[]>([]);
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [deptId, setDeptId] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      setError(null);
      const params = new URLSearchParams({ page: String(page), limit: "20" });
      if (fromDate) params.set("from", fromDate);
      if (toDate) params.set("to", toDate);
      if (deptId) params.set("departmentId", deptId);
      if (statusFilter) params.set("status", statusFilter);
      if (search.trim()) params.set("search", search.trim());

      const [attRes, corrRes, metaRes] = await Promise.all([
        apiFetch<AttendanceRow[]>(`/api/attendance?${params.toString()}`),
        apiFetch<CorrectionRow[]>("/api/attendance/correction?limit=50"),
        apiFetch<{ departments: Array<{ id: string; name: string }> }>("/api/meta"),
      ]);
      setRecords(attRes.data);
      setTotalPages(attRes.meta?.totalPages ?? 1);
      setCorrections(corrRes.data);
      setDepartments(metaRes.data.departments);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load attendance data");
    }
  }, [page, fromDate, toDate, deptId, statusFilter, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function reviewCorrection(id: string, status: "APPROVED" | "REJECTED") {
    const reviewNote = window.prompt(
      `Optional review note for ${status.toLowerCase()} decision:`,
      status === "APPROVED" ? "Verified and approved" : "",
    );
    if (reviewNote === null) return;
    setBusyId(id);
    try {
      await apiFetch(`/api/attendance/correction/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status, reviewNote: reviewNote || null }),
      });
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Review failed");
    } finally {
      setBusyId(null);
    }
  }

  async function deleteRecord(r: AttendanceRow) {
    if (
      !window.confirm(
        `Delete attendance record for ${r.employee.fullName} (${r.employee.employeeCode}) on ${r.attendanceDate}?`,
      )
    ) {
      return;
    }
    setError(null);
    setBusyId(r.id);
    try {
      await apiFetch(`/api/attendance/${r.id}`, { method: "DELETE" });
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete attendance record");
    } finally {
      setBusyId(null);
    }
  }

  function exportExcel() {
    if (tab === "corrections") {
      window.open("/api/attendance/correction?format=xlsx", "_blank");
      return;
    }
    const params = new URLSearchParams({ format: "xlsx" });
    if (fromDate) params.set("from", fromDate);
    if (toDate) params.set("to", toDate);
    if (deptId) params.set("departmentId", deptId);
    if (statusFilter) params.set("status", statusFilter);
    if (search.trim()) params.set("search", search.trim());
    window.open(`/api/attendance?${params.toString()}`, "_blank");
  }

  return (
    <AdminShell
      title="Attendance Logs & Corrections"
      subtitle="Audit daily check-ins, check-outs, lateness, and correction requests"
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

      <div className="flex flex-wrap gap-2 mb-5">
        <button
          onClick={() => setTab("records")}
          className={`px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer ${
            tab === "records"
              ? "bg-blue-600 text-white"
              : "bg-white border border-slate-200 text-slate-700"
          }`}
        >
          Attendance Records
        </button>
        <button
          onClick={() => setTab("corrections")}
          className={`px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer ${
            tab === "corrections"
              ? "bg-blue-600 text-white"
              : "bg-white border border-slate-200 text-slate-700"
          }`}
        >
          Correction Requests ({corrections.filter((c) => c.status === "PENDING").length} pending)
        </button>
      </div>

      {tab === "records" ? (
        <>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 mb-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Search Employee</label>
              <input
                value={search}
                onChange={(e) => {
                  setPage(1);
                  setSearch(e.target.value);
                }}
                placeholder="Name or ID..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">From</label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setPage(1);
                  setFromDate(e.target.value);
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">To</label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => {
                  setPage(1);
                  setToDate(e.target.value);
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Department</label>
              <select
                value={deptId}
                onChange={(e) => {
                  setPage(1);
                  setDeptId(e.target.value);
                }}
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
              <label className="block text-xs text-slate-500 mb-1">Status</label>
              <select
                value={statusFilter}
                onChange={(e) => {
                  setPage(1);
                  setStatusFilter(e.target.value);
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="">All</option>
                <option value="CHECKED_IN">CHECKED_IN</option>
                <option value="ON_HOLD">ON_HOLD</option>
                <option value="CHECKED_OUT">CHECKED_OUT</option>
                <option value="LATE">LATE</option>
                <option value="ON_LEAVE">ON_LEAVE</option>
                <option value="ABSENT">ABSENT</option>
              </select>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="text-left px-4 py-3 font-medium">Date</th>
                    <th className="text-left px-4 py-3 font-medium">Employee</th>
                    <th className="text-left px-4 py-3 font-medium">Department</th>
                    <th className="text-left px-4 py-3 font-medium">Check In</th>
                    <th className="text-left px-4 py-3 font-medium">Check Out</th>
                    <th className="text-left px-4 py-3 font-medium">Duration</th>
                    <th className="text-left px-4 py-3 font-medium">Late</th>
                    <th className="text-left px-4 py-3 font-medium">Status</th>
                    <th className="text-right px-4 py-3 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {records.map((r) => {
                    const isOnHold =
                      Boolean(r.checkInLocalTime) &&
                      !r.checkOutLocalTime &&
                      (Boolean(r.isOnHold) || r.status === "ON_HOLD");
                    const isActiveCheckedIn =
                      Boolean(r.checkInLocalTime) &&
                      !r.checkOutLocalTime &&
                      !isOnHold &&
                      (r.status === "CHECKED_IN" || r.status === "LATE");
                    return (
                      <tr key={r.id}>
                        <td className="px-4 py-3 font-mono text-xs">{r.attendanceDate}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            {(isActiveCheckedIn || isOnHold) && (
                              <span
                                title={isOnHold ? "On Hold" : "Checked In"}
                                className={`inline-block w-2.5 h-2.5 rounded-full border shrink-0 ${
                                  isOnHold
                                    ? "bg-yellow-400 border-yellow-600"
                                    : "bg-emerald-500 border-emerald-600"
                                }`}
                              />
                            )}
                            <div>
                              <div className="font-semibold text-slate-900">{r.employee.fullName}</div>
                              <div className="text-xs text-slate-500">{r.employee.employeeCode}</div>
                            </div>
                          </div>
                        </td>
                      <td className="px-4 py-3 text-slate-700">{r.employee.department.name}</td>
                      <td className="px-4 py-3 text-slate-700">{r.checkInLocalTime || "—"}</td>
                      <td className="px-4 py-3 text-slate-700">{r.checkOutLocalTime || "—"}</td>
                      <td className="px-4 py-3 text-slate-700">
                        {r.workDurationMinutes > 0
                          ? formatMinutesToHours(r.workDurationMinutes)
                          : "—"}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {r.isLate ? (
                          <span className="text-amber-700 font-medium">{r.lateMinutes}m late</span>
                        ) : (
                          <span className="text-slate-400">On time</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${
                            r.status === "ON_HOLD"
                              ? "bg-amber-50 text-amber-700"
                              : "bg-blue-50 text-blue-700"
                          }`}
                        >
                          {r.status}
                        </span>
                        {r.hasCorrection && (
                          <span className="ml-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700">
                            Corrected
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          disabled={busyId === r.id}
                          onClick={() => deleteRecord(r)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-700 cursor-pointer disabled:opacity-50"
                          title="Delete attendance record"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete
                        </button>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-4 py-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                Page {page} of {totalPages}
              </span>
              <div className="flex gap-2">
                <button
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className="space-y-3">
          {corrections.map((c) => (
            <div key={c.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="font-semibold text-slate-900">
                    {c.employee.fullName}{" "}
                    <span className="text-xs font-normal text-slate-500">
                      ({c.employee.employeeCode} • {c.employee.department.name})
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Date: {c.requestedDate} • Type: {c.correctionType}
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                    c.status === "APPROVED"
                      ? "bg-emerald-50 text-emerald-700"
                      : c.status === "REJECTED"
                        ? "bg-rose-50 text-rose-700"
                        : "bg-amber-50 text-amber-700"
                  }`}
                >
                  {c.status}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3 p-3 rounded-xl bg-slate-50 text-xs">
                <div>
                  <span className="font-semibold text-slate-600">Original Snapshot:</span>{" "}
                  In: {c.originalCheckInLocalTime || "None"} | Out:{" "}
                  {c.originalCheckOutLocalTime || "None"}
                </div>
                <div>
                  <span className="font-semibold text-blue-700">Requested Correction:</span>{" "}
                  In: {c.requestedCheckInLocalTime || "Unchanged"} | Out:{" "}
                  {c.requestedCheckOutLocalTime || "Unchanged"}
                </div>
              </div>

              <p className="text-sm text-slate-700 mt-3">
                <span className="font-medium">Reason:</span> {c.reason}
              </p>
              {c.supportingNote && (
                <p className="text-xs text-slate-500 mt-1">Note: {c.supportingNote}</p>
              )}
              {c.reviewNote && (
                <p className="text-xs text-slate-600 mt-2 italic">Review note: {c.reviewNote}</p>
              )}

              {c.status === "PENDING" && (
                <div className="flex flex-wrap gap-2 mt-4">
                  <button
                    disabled={busyId === c.id}
                    onClick={() => reviewCorrection(c.id, "APPROVED")}
                    className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Approve & Update Attendance
                  </button>
                  <button
                    disabled={busyId === c.id}
                    onClick={() => reviewCorrection(c.id, "REJECTED")}
                    className="px-3.5 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))}
          {corrections.length === 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
              No attendance correction requests found.
            </div>
          )}
        </div>
      )}
    </AdminShell>
  );
}
