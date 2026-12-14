"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Download, Search, Trash2, X } from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch } from "@/lib/admin-client";

interface PolicyData {
  name: string;
  timezone: string;
  officeStartTime: string;
  officeEndTime: string;
  gracePeriodMinutes: number;
  lateThresholdMinutes: number;
  minimumWorkingMinutes: number;
  workReportDeadlineTime: string;
  correctionMaxDaysBack: number;
  annualLeaveQuota: number;
  casualLeaveQuota: number;
  sickLeaveQuota: number;
}

interface HolidayRow {
  id: string;
  title: string;
  holidayDate: string;
  description: string | null;
}

interface LeaveRow {
  id: string;
  leaveType: string;
  startDate: string;
  endDate: string;
  reason: string;
  status: string;
  employee: { employeeCode: string; fullName: string; department: { name: string } };
}

interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  createdAt: string;
  actor: { email: string; role: string } | null;
}

interface OrgProfileData {
  id: string;
  code: string;
  name: string;
  logoUrl: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  industry: string | null;
}

interface DesignationRow {
  id: string;
  title: string;
  level: number;
  _count?: { employees: number };
}

export default function AdminSettingsPage() {
  const [policy, setPolicy] = useState<PolicyData | null>(null);
  const [orgProfile, setOrgProfile] = useState<OrgProfileData | null>(null);
  const [designations, setDesignations] = useState<DesignationRow[]>([]);
  const [newDesignation, setNewDesignation] = useState({ title: "", level: "1" });
  const [holidays, setHolidays] = useState<HolidayRow[]>([]);
  const [leaves, setLeaves] = useState<LeaveRow[]>([]);
  const [audits, setAudits] = useState<AuditRow[]>([]);
  const [auditEmail, setAuditEmail] = useState("");
  const [auditAction, setAuditAction] = useState("");
  const [auditDay, setAuditDay] = useState("");
  const [newHoliday, setNewHoliday] = useState({ title: "", holidayDate: "", description: "" });
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAudits = useCallback(async (email: string, action: string, day: string) => {
    const params = new URLSearchParams({ limit: "50" });
    if (email.trim()) params.set("email", email.trim());
    if (action.trim()) params.set("action", action.trim());
    if (day.trim()) params.set("day", day.trim());
    const audRes = await apiFetch<AuditRow[]>(`/api/admin/audit-logs?${params.toString()}`);
    setAudits(audRes.data);
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const [polRes, holRes, lvRes, orgRes, desigRes] = await Promise.all([
        apiFetch<PolicyData>("/api/policy"),
        apiFetch<HolidayRow[]>("/api/holidays"),
        apiFetch<LeaveRow[]>("/api/leaves?limit=30"),
        apiFetch<{ organization: OrgProfileData }>("/api/organization/profile"),
        apiFetch<DesignationRow[]>("/api/designations"),
      ]);
      setPolicy(polRes.data);
      setHolidays(holRes.data);
      setLeaves(lvRes.data);
      setOrgProfile(orgRes.data.organization);
      setDesignations(desigRes.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load settings");
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadAudits(auditEmail, auditAction, auditDay).catch((e) =>
        setError(e instanceof Error ? e.message : "Failed to load audit logs"),
      );
    }, 200);
    return () => clearTimeout(timer);
  }, [auditEmail, auditAction, auditDay, loadAudits]);

  async function savePolicy(e: React.FormEvent) {
    e.preventDefault();
    if (!policy) return;
    setError(null);
    setMessage(null);
    try {
      await apiFetch("/api/policy", {
        method: "PATCH",
        body: JSON.stringify(policy),
      });
      setMessage("Attendance policy saved successfully.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save policy");
    }
  }

  async function sendReminderPushNow(type: "checkin" | "work_report") {
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch<{
        kind: string;
        targeted: number;
        pushed: number;
        skippedReason?: string;
      }>(`/api/cron/attendance-reminders?type=${type}&force=true`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setMessage(
        res.data.skippedReason
          ? `Skipped: ${res.data.skippedReason}`
          : `Sent ${type === "checkin" ? "Check-In" : "Work Update"} reminder (${res.data.targeted} targeted, ${res.data.pushed} mobile pushes).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send reminders");
    }
  }

  async function addHoliday(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/api/holidays", {
        method: "POST",
        body: JSON.stringify(newHoliday),
      });
      setNewHoliday({ title: "", holidayDate: "", description: "" });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create holiday");
    }
  }

  async function removeHoliday(id: string) {
    try {
      await apiFetch(`/api/holidays/${id}`, { method: "DELETE" });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete holiday");
    }
  }

  async function decideLeave(id: string, status: "APPROVED" | "REJECTED") {
    try {
      await apiFetch(`/api/leaves/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update leave");
    }
  }

  async function saveOrgProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!orgProfile) return;
    setError(null);
    setMessage(null);
    try {
      await apiFetch("/api/organization/profile", {
        method: "PATCH",
        body: JSON.stringify({
          name: orgProfile.name,
          logoUrl: orgProfile.logoUrl || null,
          email: orgProfile.email || null,
          phone: orgProfile.phone || null,
          address: orgProfile.address || null,
          industry: orgProfile.industry || null,
        }),
      });
      setMessage("Organization profile saved.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save organization profile");
    }
  }

  async function addDesignation(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/api/designations", {
        method: "POST",
        body: JSON.stringify({
          title: newDesignation.title,
          level: Number(newDesignation.level) || 1,
        }),
      });
      setNewDesignation({ title: "", level: "1" });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create designation");
    }
  }

  async function removeDesignation(id: string) {
    try {
      await apiFetch(`/api/designations/${id}`, { method: "DELETE" });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete designation");
    }
  }

  return (
    <AdminShell
      title="Policies, Holidays, Leaves & Audit Logs"
      subtitle="Configure office hours, lateness rules, holidays, and compliance logs"
    >
      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}
      {message && (
        <div className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">
          {message}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        {/* Organization Profile */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <h2 className="font-semibold text-slate-900 mb-4">
            Organization Profile{" "}
            {orgProfile?.code && (
              <span className="ml-1.5 text-xs font-mono text-blue-600">({orgProfile.code})</span>
            )}
          </h2>
          {orgProfile && (
            <form onSubmit={saveOrgProfile} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Organization Name</label>
                  <input
                    required
                    value={orgProfile.name}
                    onChange={(e) => setOrgProfile({ ...orgProfile, name: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Industry</label>
                  <input
                    value={orgProfile.industry ?? ""}
                    onChange={(e) => setOrgProfile({ ...orgProfile, industry: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Email</label>
                  <input
                    type="email"
                    value={orgProfile.email ?? ""}
                    onChange={(e) => setOrgProfile({ ...orgProfile, email: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Phone</label>
                  <input
                    value={orgProfile.phone ?? ""}
                    onChange={(e) => setOrgProfile({ ...orgProfile, phone: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Logo URL</label>
                <input
                  type="url"
                  value={orgProfile.logoUrl ?? ""}
                  onChange={(e) => setOrgProfile({ ...orgProfile, logoUrl: e.target.value })}
                  placeholder="https://..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Address</label>
                <input
                  value={orgProfile.address ?? ""}
                  onChange={(e) => setOrgProfile({ ...orgProfile, address: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                Save Organization Profile
              </button>
            </form>
          )}
        </div>

        {/* Designations */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <h2 className="font-semibold text-slate-900 mb-4">Designations / Roles</h2>
          <form onSubmit={addDesignation} className="flex flex-wrap gap-2 mb-4">
            <input
              required
              placeholder="Designation title"
              value={newDesignation.title}
              onChange={(e) => setNewDesignation({ ...newDesignation, title: e.target.value })}
              className="flex-1 min-w-[160px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <input
              type="number"
              min={1}
              max={20}
              value={newDesignation.level}
              onChange={(e) => setNewDesignation({ ...newDesignation, level: e.target.value })}
              aria-label="Level"
              className="w-20 px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <button
              type="submit"
              className="px-3.5 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold cursor-pointer"
            >
              Add
            </button>
          </form>
          <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
            {designations.map((d) => (
              <div key={d.id} className="py-2 flex items-center justify-between text-sm">
                <div>
                  <span className="font-medium text-slate-900">{d.title}</span>
                  <span className="ml-2 text-xs text-slate-400">
                    Level {d.level} • {d._count?.employees ?? 0} emp
                  </span>
                </div>
                <button
                  onClick={() => removeDesignation(d.id)}
                  className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        {/* Attendance Policy */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <h2 className="font-semibold text-slate-900 mb-4">Attendance & Work Policy</h2>
          {policy && (
            <form onSubmit={savePolicy} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Timezone</label>
                  <input
                    value={policy.timezone}
                    onChange={(e) => setPolicy({ ...policy, timezone: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Work Report Deadline</label>
                  <input
                    type="time"
                    value={policy.workReportDeadlineTime}
                    onChange={(e) =>
                      setPolicy({ ...policy, workReportDeadlineTime: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Office Start Time</label>
                  <input
                    type="time"
                    value={policy.officeStartTime}
                    onChange={(e) => setPolicy({ ...policy, officeStartTime: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Office End Time</label>
                  <input
                    type="time"
                    value={policy.officeEndTime}
                    onChange={(e) => setPolicy({ ...policy, officeEndTime: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Grace (min)</label>
                  <input
                    type="number"
                    value={policy.gracePeriodMinutes}
                    onChange={(e) =>
                      setPolicy({ ...policy, gracePeriodMinutes: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Late Threshold (m)</label>
                  <input
                    type="number"
                    value={policy.lateThresholdMinutes}
                    onChange={(e) =>
                      setPolicy({ ...policy, lateThresholdMinutes: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Min Work (min)</label>
                  <input
                    type="number"
                    value={policy.minimumWorkingMinutes}
                    onChange={(e) =>
                      setPolicy({ ...policy, minimumWorkingMinutes: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Annual Quota</label>
                  <input
                    type="number"
                    value={policy.annualLeaveQuota}
                    onChange={(e) =>
                      setPolicy({ ...policy, annualLeaveQuota: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Casual Quota</label>
                  <input
                    type="number"
                    value={policy.casualLeaveQuota}
                    onChange={(e) =>
                      setPolicy({ ...policy, casualLeaveQuota: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Sick Quota</label>
                  <input
                    type="number"
                    value={policy.sickLeaveQuota}
                    onChange={(e) =>
                      setPolicy({ ...policy, sickLeaveQuota: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
                >
                  Save Policy
                </button>
                <button
                  type="button"
                  onClick={() => sendReminderPushNow("checkin")}
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Send Check-In Push
                </button>
                <button
                  type="button"
                  onClick={() => sendReminderPushNow("work_report")}
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Send Work Update Push
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Holidays */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <h2 className="font-semibold text-slate-900 mb-4">Office Holidays</h2>
          <form onSubmit={addHoliday} className="flex flex-wrap gap-2 mb-4">
            <input
              required
              placeholder="Holiday title"
              value={newHoliday.title}
              onChange={(e) => setNewHoliday({ ...newHoliday, title: e.target.value })}
              className="flex-1 min-w-[140px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <input
              type="date"
              required
              value={newHoliday.holidayDate}
              onChange={(e) => setNewHoliday({ ...newHoliday, holidayDate: e.target.value })}
              className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <button
              type="submit"
              className="px-3.5 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold cursor-pointer"
            >
              Add
            </button>
          </form>
          <div className="divide-y divide-slate-100">
            {holidays.map((h) => (
              <div key={h.id} className="py-2.5 flex items-center justify-between text-sm">
                <div>
                  <div className="font-medium text-slate-900">{h.title}</div>
                  <div className="text-xs text-slate-500 font-mono">{h.holidayDate}</div>
                </div>
                <button
                  onClick={() => removeHoliday(h.id)}
                  className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Leave Requests */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs mb-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-semibold text-slate-900">Leave Requests</h2>
          <button
            onClick={() => window.open("/api/leaves?format=xlsx", "_blank")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Excel
          </button>
        </div>
        {leaves.length === 0 ? (
          <p className="text-sm text-slate-500">No leave requests submitted.</p>
        ) : (
          <div className="space-y-3">
            {leaves.map((l) => (
              <div key={l.id} className="p-3.5 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-sm text-slate-900">
                    {l.employee.fullName} ({l.employee.employeeCode}) • {l.leaveType}
                  </div>
                  <div className="text-xs text-slate-500">
                    {l.startDate} → {l.endDate} • {l.reason}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">
                    {l.status}
                  </span>
                  {l.status === "PENDING" && (
                    <>
                      <button
                        onClick={() => decideLeave(l.id, "APPROVED")}
                        className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                      >
                        Approve
                      </button>
                      <button
                        onClick={() => decideLeave(l.id, "REJECTED")}
                        className="px-3 py-1 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer"
                      >
                        Reject
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Audit Logs */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="font-semibold text-slate-900">Recent Audit Logs</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Logs older than 7 days are automatically deleted.
            </p>
          </div>
          <button
            onClick={() => {
              const params = new URLSearchParams({ format: "xlsx" });
              if (auditEmail.trim()) params.set("email", auditEmail.trim());
              if (auditAction.trim()) params.set("action", auditAction.trim());
              if (auditDay.trim()) params.set("day", auditDay.trim());
              window.open(`/api/admin/audit-logs?${params.toString()}`, "_blank");
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {auditEmail.trim() || auditAction.trim() || auditDay.trim()
              ? "Export Filtered Excel"
              : "Export Excel"}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mb-4">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={auditEmail}
              onChange={(e) => setAuditEmail(e.target.value)}
              placeholder="Search by email..."
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              list="audit-action-options"
              value={auditAction}
              onChange={(e) => setAuditAction(e.target.value)}
              placeholder="Search by action..."
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <datalist id="audit-action-options">
              {Array.from(new Set(audits.map((a) => a.action))).map((act) => (
                <option key={act} value={act} />
              ))}
            </datalist>
          </div>
          <div>
            <input
              type="date"
              value={auditDay}
              onChange={(e) => setAuditDay(e.target.value)}
              aria-label="Filter by day"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div className="flex items-center">
            {(auditEmail || auditAction || auditDay) && (
              <button
                type="button"
                onClick={() => {
                  setAuditEmail("");
                  setAuditAction("");
                  setAuditDay("");
                }}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                Clear Filters
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-left text-slate-500 border-b border-slate-200">
              <tr>
                <th className="pb-2 font-medium">Timestamp</th>
                <th className="pb-2 font-medium">Actor</th>
                <th className="pb-2 font-medium">Action</th>
                <th className="pb-2 font-medium">Entity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {audits.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-slate-400">
                    No audit logs found matching your search.
                  </td>
                </tr>
              ) : (
                audits.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2 font-mono text-slate-500">
                      {new Date(a.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2 text-slate-700">{a.actor?.email ?? "System"}</td>
                    <td className="py-2 font-semibold text-blue-700">{a.action}</td>
                    <td className="py-2 text-slate-600">
                      {a.entityType} {a.entityId ? `(${a.entityId.slice(0, 8)}...)` : ""}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AdminShell>
  );
}
