"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CalendarPlus, Trash2 } from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch } from "@/lib/admin-client";

interface RosterItem {
  id: string;
  rosterDate: string;
  status: string;
  displayStatus: string;
  scheduledStartTime: string;
  scheduledEndTime: string;
  notes: string | null;
  shift: { id: string; name: string; code: string };
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
    department: { id: string; name: string };
    designation: { title: string };
  };
}

interface EmployeeOption {
  id: string;
  employeeCode: string;
  fullName: string;
}

interface ShiftOption {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
}

export default function AdminRosterPage() {
  const [fromDate, setFromDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [toDate, setToDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 6);
    return d.toISOString().slice(0, 10);
  });
  const [items, setItems] = useState<RosterItem[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [shifts, setShifts] = useState<ShiftOption[]>([]);
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);
  const [deptFilter, setDeptFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const [form, setForm] = useState({
    employeeId: "",
    shiftId: "",
    startDate: new Date().toISOString().slice(0, 10),
    daysCount: 5,
    status: "SCHEDULED",
    customStartTime: "",
    customEndTime: "",
    notes: "",
  });

  const loadRoster = useCallback(async () => {
    try {
      setError(null);
      const params = new URLSearchParams({ from: fromDate, to: toDate });
      if (deptFilter) params.set("departmentId", deptFilter);

      const [rosterRes, empRes, metaRes] = await Promise.all([
        apiFetch<{ items: RosterItem[] }>(`/api/roster?${params.toString()}`),
        apiFetch<EmployeeOption[]>("/api/employees?limit=100"),
        apiFetch<{ shifts: ShiftOption[]; departments: Array<{ id: string; name: string }> }>("/api/meta"),
      ]);
      setItems(rosterRes.data.items);
      setEmployees(empRes.data);
      setShifts(metaRes.data.shifts);
      setDepartments(metaRes.data.departments);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load roster");
    }
  }, [fromDate, toDate, deptFilter]);

  useEffect(() => {
    loadRoster();
  }, [loadRoster]);

  async function handleAssign(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const dates: string[] = [];
    const base = new Date(`${form.startDate}T12:00:00Z`);
    for (let i = 0; i < form.daysCount; i++) {
      const d = new Date(base);
      d.setUTCDate(base.getUTCDate() + i);
      dates.push(d.toISOString().slice(0, 10));
    }

    try {
      await apiFetch("/api/roster", {
        method: "POST",
        body: JSON.stringify({
          employeeId: form.employeeId,
          shiftId: form.shiftId,
          rosterDates: dates,
          status: form.status,
          customStartTime: form.customStartTime || null,
          customEndTime: form.customEndTime || null,
          notes: form.notes || null,
        }),
      });
      setShowCreate(false);
      await loadRoster();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to assign roster");
    }
  }

  async function handleDelete(id: string) {
    try {
      await apiFetch(`/api/roster/${id}`, { method: "DELETE" });
      await loadRoster();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete roster entry");
    }
  }

  async function handleStatusChange(id: string, status: string) {
    try {
      await apiFetch(`/api/roster/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await loadRoster();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update roster");
    }
  }

  return (
    <AdminShell
      title="Employee Roster & Shift Schedules"
      subtitle="Assign shifts, manage weekly schedules, and detect conflicts automatically"
      actions={
        <button
          onClick={() => {
            setForm((f) => ({
              ...f,
              employeeId: f.employeeId || employees[0]?.id || "",
              shiftId: f.shiftId || shifts[0]?.id || "",
            }));
            setShowCreate(true);
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
        >
          <CalendarPlus className="w-4 h-4" />
          Assign Roster
        </button>
      }
    >
      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 p-4 mb-5 flex flex-wrap gap-3 items-end">
        <div>
          <label className="block text-xs text-slate-500 mb-1">From</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">To</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Department</label>
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
          >
            <option value="">All Departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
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
                <th className="text-left px-4 py-3 font-medium">Shift</th>
                <th className="text-left px-4 py-3 font-medium">Hours</th>
                <th className="text-left px-4 py-3 font-medium">Roster Status</th>
                <th className="text-left px-4 py-3 font-medium">Live Status</th>
                <th className="text-right px-4 py-3 font-medium">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3 font-mono text-xs">{item.rosterDate}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{item.employee.fullName}</div>
                    <div className="text-xs text-slate-500">{item.employee.employeeCode}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-700">{item.employee.department.name}</td>
                  <td className="px-4 py-3 text-slate-700">{item.shift.name}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-700">
                    {item.scheduledStartTime} – {item.scheduledEndTime}
                  </td>
                  <td className="px-4 py-3">
                    <select
                      value={item.status}
                      onChange={(e) => handleStatusChange(item.id, e.target.value)}
                      className="px-2 py-1 rounded-lg border border-slate-300 text-xs bg-white"
                    >
                      <option value="SCHEDULED">SCHEDULED</option>
                      <option value="OFF_DAY">OFF_DAY</option>
                      <option value="HOLIDAY">HOLIDAY</option>
                      <option value="ON_LEAVE">ON_LEAVE</option>
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-700">
                      {item.displayStatus}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => handleDelete(item.id)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                      title="Delete roster assignment"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500 text-sm">
                    No roster assignments found for this date range.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showCreate && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900 mb-4">Assign Employee Roster</h2>
            <form onSubmit={handleAssign} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Employee</label>
                <select
                  required
                  value={form.employeeId}
                  onChange={(e) => setForm({ ...form, employeeId: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.fullName} ({emp.employeeCode})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Shift</label>
                <select
                  required
                  value={form.shiftId}
                  onChange={(e) => setForm({ ...form, shiftId: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  {shifts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.startTime}–{s.endTime})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Start Date</label>
                  <input
                    type="date"
                    required
                    value={form.startDate}
                    onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Consecutive Days
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={14}
                    required
                    value={form.daysCount}
                    onChange={(e) => setForm({ ...form, daysCount: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Override Start (Optional)
                  </label>
                  <input
                    type="time"
                    value={form.customStartTime}
                    onChange={(e) => setForm({ ...form, customStartTime: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Override End (Optional)
                  </label>
                  <input
                    type="time"
                    value={form.customEndTime}
                    onChange={(e) => setForm({ ...form, customEndTime: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="SCHEDULED">SCHEDULED</option>
                  <option value="OFF_DAY">OFF_DAY</option>
                  <option value="HOLIDAY">HOLIDAY</option>
                  <option value="ON_LEAVE">ON_LEAVE</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold cursor-pointer"
                >
                  Save Schedule
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
