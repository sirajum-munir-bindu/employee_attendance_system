"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CalendarDays, Download, Pencil, Plus, Search, Trash2, UsersRound } from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch } from "@/lib/admin-client";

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

function getTodayIso(): string {
  return new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
}

export default function AdminMeetingsPage() {
  const [meetings, setMeetings] = useState<MeetingRecord[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [empFilter, setEmpFilter] = useState("");
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    meetingDate: getTodayIso(),
    title: "",
    notes: "",
    employeeIds: [] as string[],
  });

  const loadData = useCallback(async () => {
    try {
      setError(null);
      const params = new URLSearchParams();
      if (fromDate) params.set("from", fromDate);
      if (toDate) params.set("to", toDate);
      if (search.trim()) params.set("search", search.trim());

      const [meetRes, empRes] = await Promise.all([
        apiFetch<MeetingRecord[]>(`/api/meetings?${params.toString()}`),
        apiFetch<EmployeeOption[]>("/api/employees?limit=100"),
      ]);
      setMeetings(meetRes.data);
      setEmployees(empRes.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load meeting attendance");
    }
  }, [fromDate, toDate, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function openCreate() {
    setEditingId(null);
    setEmpFilter("");
    setForm({
      meetingDate: getTodayIso(),
      title: "",
      notes: "",
      employeeIds: [],
    });
    setModalOpen(true);
  }

  function openEdit(m: MeetingRecord) {
    setEditingId(m.id);
    setEmpFilter("");
    setForm({
      meetingDate: m.meetingDate,
      title: m.title === "Team Meeting" ? "" : m.title,
      notes: m.notes ?? "",
      employeeIds: m.attendees.map((a) => a.employee.id),
    });
    setModalOpen(true);
  }

  function toggleEmployee(empId: string) {
    setForm((prev) => ({
      ...prev,
      employeeIds: prev.employeeIds.includes(empId)
        ? prev.employeeIds.filter((id) => id !== empId)
        : [...prev.employeeIds, empId],
    }));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (form.employeeIds.length === 0) {
      setError("Please select at least one employee for the meeting.");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      if (editingId) {
        await apiFetch(`/api/meetings/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify({
            meetingDate: form.meetingDate,
            title: form.title.trim() || "Team Meeting",
            notes: form.notes.trim() || null,
            employeeIds: form.employeeIds,
          }),
        });
      } else {
        await apiFetch("/api/meetings", {
          method: "POST",
          body: JSON.stringify({
            meetingDate: form.meetingDate,
            title: form.title.trim() || "Team Meeting",
            notes: form.notes.trim() || null,
            employeeIds: form.employeeIds,
          }),
        });
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save meeting attendance");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(m: MeetingRecord) {
    if (
      !window.confirm(
        `Delete meeting "${m.title}" on ${m.meetingDate} (${m.attendees.length} employees)?`,
      )
    ) {
      return;
    }
    try {
      await apiFetch(`/api/meetings/${m.id}`, { method: "DELETE" });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete meeting");
    }
  }

  function exportExcel() {
    const params = new URLSearchParams({ format: "xlsx" });
    if (fromDate) params.set("from", fromDate);
    if (toDate) params.set("to", toDate);
    if (search.trim()) params.set("search", search.trim());
    window.open(`/api/meetings?${params.toString()}`, "_blank");
  }

  const modalEmployees = employees.filter((emp) => {
    if (!empFilter.trim()) return true;
    const q = empFilter.toLowerCase();
    return (
      emp.fullName.toLowerCase().includes(q) ||
      emp.employeeCode.toLowerCase().includes(q) ||
      emp.department.name.toLowerCase().includes(q)
    );
  });

  return (
    <AdminShell
      title="Meeting Attendance"
      subtitle="Create meeting dates and record attending employees (Admin only)"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={exportExcel}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Excel
          </button>
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Meeting Attendance
          </button>
        </div>
      }
    >
      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 mb-5 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
        <div className="sm:col-span-2">
          <label className="block text-xs text-slate-500 mb-1">Search Meeting or Employee</label>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Employee name, ID, or meeting title..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">From Date</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">To Date</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
          />
        </div>
      </div>

      {/* Meetings List */}
      <div className="space-y-3">
        {meetings.map((m) => (
          <div
            key={m.id}
            className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <CalendarDays className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-900 text-base">{m.meetingDate}</span>
                    <span className="text-slate-400">•</span>
                    <span className="font-semibold text-slate-800 text-sm">{m.title}</span>
                  </div>
                  {m.notes && <p className="text-xs text-slate-500 mt-1">{m.notes}</p>}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-semibold">
                  <UsersRound className="w-3.5 h-3.5" />
                  {m.attendees.length}{" "}
                  {m.attendees.length === 1 ? "employee" : "employees"}
                </span>
                <button
                  onClick={() => openEdit(m)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Edit
                </button>
                <button
                  onClick={() => handleDelete(m)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 text-xs font-medium text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              </div>
            </div>

            <div className="pt-3 flex flex-wrap gap-2">
              {m.attendees.map((a) => (
                <span
                  key={a.id}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 text-slate-800 text-xs font-medium border border-slate-200"
                >
                  <span className="font-semibold">{a.employee.fullName}</span>
                  <span className="text-slate-400">({a.employee.employeeCode})</span>
                </span>
              ))}
            </div>
          </div>
        ))}

        {meetings.length === 0 && (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
            No meeting attendance records yet. Click{" "}
            <span className="font-semibold text-blue-600">+ Add Meeting Attendance</span> to record a
            meeting.
          </div>
        )}
      </div>

      {/* Add / Edit Meeting Attendance Modal */}
      {modalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <h2 className="text-lg font-bold text-slate-900 mb-4">
              {editingId ? "Edit Meeting Attendance" : "Add Meeting Attendance"}
            </h2>
            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Meeting Date
                  </label>
                  <input
                    type="date"
                    required
                    value={form.meetingDate}
                    onChange={(e) => setForm({ ...form, meetingDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Meeting Title (Optional)
                  </label>
                  <input
                    type="text"
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    placeholder="Team Meeting"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-medium text-slate-700">
                    Attending Employees ({form.employeeIds.length} selected)
                  </label>
                  <div className="flex gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          employeeIds: employees.map((e) => e.id),
                        }))
                      }
                      className="text-blue-600 font-semibold hover:underline cursor-pointer"
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, employeeIds: [] }))}
                      className="text-slate-500 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <input
                  type="text"
                  value={empFilter}
                  onChange={(e) => setEmpFilter(e.target.value)}
                  placeholder="Filter employee list..."
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-200 text-xs mb-2"
                />

                <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                  {modalEmployees.map((emp) => {
                    const checked = form.employeeIds.includes(emp.id);
                    return (
                      <label
                        key={emp.id}
                        className={`flex items-center justify-between px-3 py-2 cursor-pointer text-sm ${
                          checked ? "bg-blue-50/70" : "hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleEmployee(emp.id)}
                            className="rounded border-slate-300 text-blue-600"
                          />
                          <div className="truncate">
                            <span className="font-semibold text-slate-900">{emp.fullName}</span>
                            <span className="text-xs text-slate-500 ml-1.5">
                              ({emp.employeeCode})
                            </span>
                          </div>
                        </div>
                        <span className="text-[11px] text-slate-500 shrink-0 ml-2">
                          {emp.department.name}
                        </span>
                      </label>
                    );
                  })}
                  {modalEmployees.length === 0 && (
                    <div className="p-4 text-center text-xs text-slate-400">
                      No matching employees found.
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Agenda or key meeting notes..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {saving ? "Saving..." : "Save Meeting Attendance"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
