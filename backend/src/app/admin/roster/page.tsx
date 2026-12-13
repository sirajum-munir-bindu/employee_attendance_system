"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarPlus, Clock3, Download, Plus, Trash2 } from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch } from "@/lib/admin-client";
import {
  OFFICE_TIME_SLOTS,
  SHIFT_FILTER_WINDOWS,
  ShiftWindowKey,
  matchesShiftWindow,
  summarizeWeeklyRosterHours,
} from "@/lib/office-slots";

interface RosterItem {
  id: string;
  rosterDate: string;
  status: string;
  displayStatus: string;
  holidayTitle?: string | null;
  scheduledStartTime: string;
  scheduledEndTime: string;
  displayTimeRange?: string;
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

const BADGE_COLORS = [
  "bg-orange-100 text-orange-800 border-orange-200",
  "bg-emerald-100 text-emerald-800 border-emerald-200",
  "bg-sky-100 text-sky-800 border-sky-200",
  "bg-purple-100 text-purple-800 border-purple-200",
  "bg-lime-100 text-lime-800 border-lime-200",
  "bg-amber-100 text-amber-800 border-amber-200",
  "bg-slate-100 text-slate-800 border-slate-200",
  "bg-rose-100 text-rose-800 border-rose-200",
];

function badgeTone(name: string): string {
  let sum = 0;
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i);
  return BADGE_COLORS[sum % BADGE_COLORS.length];
}

function getDhakaSaturdayAnchor(): string {
  const now = new Date(Date.now() + 6 * 3600 * 1000);
  const dow = now.getUTCDay(); // 0=Sun..6=Sat
  // On Friday (off day, dow=5), anchor to tomorrow Saturday (+1) so the upcoming Sat-Thu week is active
  const diffToSat = dow === 6 ? 0 : dow === 5 ? 1 : -(dow + 1);
  now.setUTCDate(now.getUTCDate() + diffToSat);
  return now.toISOString().slice(0, 10);
}

function addDaysIso(iso: string, delta: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// Office working week order: Saturday -> Thursday
const WORKING_WEEK_DAYS = [
  { label: "Saturday", offsetFromSat: 0, dayOfWeek: 6 },
  { label: "Sunday", offsetFromSat: 1, dayOfWeek: 0 },
  { label: "Monday", offsetFromSat: 2, dayOfWeek: 1 },
  { label: "Tuesday", offsetFromSat: 3, dayOfWeek: 2 },
  { label: "Wednesday", offsetFromSat: 4, dayOfWeek: 3 },
  { label: "Thursday", offsetFromSat: 5, dayOfWeek: 4 },
];

export default function AdminRosterPage() {
  const [viewType, setViewType] = useState<"grid" | "list">("grid");
  const [satAnchor] = useState(getDhakaSaturdayAnchor);
  const [items, setItems] = useState<RosterItem[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [shifts, setShifts] = useState<ShiftOption[]>([]);
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);
  const [deptFilter, setDeptFilter] = useState("");
  const [dayFilter, setDayFilter] = useState("");
  const [shiftFilter, setShiftFilter] = useState<ShiftWindowKey>("");
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const fromDate = satAnchor;
  const toDate = addDaysIso(satAnchor, 5); // Saturday through Thursday

  const [form, setForm] = useState({
    employeeId: "",
    shiftId: "",
    selectedDays: ["Saturday"] as string[],
    selectedSlotKeys: ["09:00-09:30"] as string[],
    status: "SCHEDULED",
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
    if (form.selectedDays.length === 0) {
      setError("Select at least one day");
      return;
    }
    if (form.selectedSlotKeys.length === 0) {
      setError("Select at least one time slot");
      return;
    }

    const daysOfWeek = form.selectedDays
      .map((dayLabel) => WORKING_WEEK_DAYS.find((d) => d.label === dayLabel)?.dayOfWeek)
      .filter((d): d is number => d !== undefined);

    const slots = form.selectedSlotKeys.map((k) => {
      const [startTime, endTime] = k.split("-");
      return { startTime, endTime };
    });

    try {
      await apiFetch("/api/roster", {
        method: "POST",
        body: JSON.stringify({
          employeeId: form.employeeId,
          shiftId: form.shiftId,
          daysOfWeek,
          slots,
          status: form.status,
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
      await apiFetch(`/api/roster/${id}?scope=weekly`, { method: "DELETE" });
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

  function toggleDay(dayLabel: string) {
    setForm((prev) => {
      const exists = prev.selectedDays.includes(dayLabel);
      return {
        ...prev,
        selectedDays: exists
          ? prev.selectedDays.filter((d) => d !== dayLabel)
          : [...prev.selectedDays, dayLabel],
      };
    });
  }

  function toggleSlotKey(key: string) {
    setForm((prev) => {
      const exists = prev.selectedSlotKeys.includes(key);
      return {
        ...prev,
        selectedSlotKeys: exists
          ? prev.selectedSlotKeys.filter((k) => k !== key)
          : [...prev.selectedSlotKeys, key],
      };
    });
  }

  function openAssignForCell(dayLabel?: string, slotKey?: string) {
    setForm((f) => ({
      ...f,
      employeeId: f.employeeId || employees[0]?.id || "",
      shiftId: f.shiftId || shifts[0]?.id || "",
      selectedDays: dayLabel ? [dayLabel] : f.selectedDays,
      selectedSlotKeys: slotKey ? [slotKey] : f.selectedSlotKeys,
    }));
    setShowCreate(true);
  }

  const visibleDays = dayFilter
    ? WORKING_WEEK_DAYS.filter((d) => d.label === dayFilter)
    : WORKING_WEEK_DAYS;

  const filteredItems = useMemo(
    () =>
      items.filter((it) =>
        matchesShiftWindow(it.scheduledStartTime, it.scheduledEndTime, shiftFilter),
      ),
    [items, shiftFilter],
  );

  const visibleSlots = useMemo(
    () =>
      OFFICE_TIME_SLOTS.filter((s) =>
        matchesShiftWindow(s.startTime, s.endTime, shiftFilter),
      ),
    [shiftFilter],
  );

  const listItems = dayFilter
    ? filteredItems.filter((item) => {
        const dow = new Date(`${item.rosterDate}T12:00:00Z`).getUTCDay();
        return DAY_NAMES[dow] === dayFilter;
      })
    : filteredItems;

  const weeklyHours = useMemo(
    () => summarizeWeeklyRosterHours(listItems, shiftFilter),
    [listItems, shiftFilter],
  );

  function exportRosterExcel() {
    const params = new URLSearchParams({
      from: fromDate,
      to: toDate,
      format: "xlsx",
    });
    if (deptFilter) params.set("departmentId", deptFilter);
    if (shiftFilter) params.set("shiftWindow", shiftFilter);
    window.open(`/api/roster?${params.toString()}`, "_blank");
  }

  return (
    <AdminShell
      title="Employee Roster & Slot Timetable"
      subtitle="Weekly day-by-day office slot schedule (dates are tracked in Attendance)"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={exportRosterExcel}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Excel
          </button>
          <button
            onClick={() => setViewType(viewType === "grid" ? "list" : "grid")}
            className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold cursor-pointer"
          >
            {viewType === "grid" ? "List View" : "Timetable Grid"}
          </button>
          <button
            onClick={() => openAssignForCell()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
          >
            <CalendarPlus className="w-4 h-4" />
            Assign Slots
          </button>
        </div>
      }
    >
      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      {/* Day & Department Filter Bar (no dates) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 mb-5 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
        <div>
          <label className="block text-xs text-slate-500 mb-1">Day</label>
          <select
            value={dayFilter}
            onChange={(e) => setDayFilter(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
          >
            <option value="">All Days (Saturday – Thursday)</option>
            {WORKING_WEEK_DAYS.map((d) => (
              <option key={d.label} value={d.label}>
                {d.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Department</label>
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
          >
            <option value="">All Departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Shift</label>
          <select
            value={shiftFilter}
            onChange={(e) => setShiftFilter(e.target.value as ShiftWindowKey)}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
          >
            <option value="">All Shifts (9 AM – 6 PM)</option>
            {SHIFT_FILTER_WINDOWS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {viewType === "grid" ? (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-slate-100 border-b border-slate-300 text-slate-700">
                <tr>
                  <th className="text-left px-3 py-2.5 font-bold border-r border-slate-200 sticky left-0 bg-slate-100 z-10 min-w-[110px]">
                    Day
                  </th>
                  {visibleSlots.map((slot) => (
                    <th
                      key={`${slot.startTime}-${slot.endTime}`}
                      className="text-center px-2 py-2.5 font-bold border-r border-slate-200 whitespace-nowrap min-w-[96px]"
                    >
                      {slot.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {visibleDays.map((dayObj) => {
                  const dateIso = addDaysIso(satAnchor, dayObj.offsetFromSat);
                  return (
                    <tr key={dayObj.label} className="hover:bg-slate-50/40">
                      <td className="px-3 py-3 border-r border-slate-200 sticky left-0 bg-white z-10 font-bold text-slate-900">
                        {dayObj.label}
                      </td>
                      {visibleSlots.map((slot) => {
                        const slotKey = `${slot.startTime}-${slot.endTime}`;
                        const cellEntries = filteredItems.filter(
                          (it) =>
                            it.rosterDate === dateIso &&
                            it.scheduledStartTime === slot.startTime &&
                            it.scheduledEndTime === slot.endTime,
                        );
                        return (
                          <td
                            key={`${dayObj.label}-${slot.startTime}`}
                            className="px-1.5 py-2 border-r border-slate-200 align-top group"
                          >
                            <div className="flex flex-col gap-1 items-center">
                              {cellEntries.map((entry) => {
                                const isExcludedStatus =
                                  entry.status !== "SCHEDULED" ||
                                  Boolean(entry.holidayTitle) ||
                                  entry.displayStatus === "OFF_DAY" ||
                                  entry.displayStatus === "HOLIDAY" ||
                                  entry.displayStatus === "ON_LEAVE";
                                const statusTag =
                                  entry.displayStatus === "ON_LEAVE"
                                    ? "Leave"
                                    : entry.displayStatus === "HOLIDAY" || entry.holidayTitle
                                      ? "Holiday"
                                      : entry.displayStatus === "OFF_DAY"
                                        ? "Off"
                                        : null;
                                return (
                                  <button
                                    key={entry.id}
                                    title={
                                      isExcludedStatus
                                        ? `${entry.employee.fullName} (${entry.displayStatus} — excluded from working hours). Click to remove.`
                                        : `Click to remove ${entry.employee.fullName} from ${dayObj.label} (${slot.label})`
                                    }
                                    onClick={() => {
                                      if (
                                        window.confirm(
                                          `Remove ${entry.employee.fullName} from ${dayObj.label} (${slot.label})?`,
                                        )
                                      ) {
                                        handleDelete(entry.id);
                                      }
                                    }}
                                    className={`w-full px-2 py-0.5 rounded-full text-[11px] font-semibold border truncate cursor-pointer hover:opacity-80 ${
                                      isExcludedStatus
                                        ? "bg-slate-100 text-slate-400 border-slate-200 line-through"
                                        : badgeTone(entry.employee.fullName)
                                    }`}
                                  >
                                    {entry.employee.fullName}
                                    {statusTag ? ` (${statusTag})` : ""}
                                  </button>
                                );
                              })}
                              <button
                                type="button"
                                onClick={() => openAssignForCell(dayObj.label, slotKey)}
                                title={`Assign employee to ${dayObj.label} (${slot.label})`}
                                className="opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity text-[10px] text-blue-600 hover:text-blue-700 inline-flex items-center gap-0.5 cursor-pointer mt-0.5"
                              >
                                <Plus className="w-3 h-3" /> Add
                              </button>
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">Day</th>
                  <th className="text-left px-4 py-3 font-medium">Employee</th>
                  <th className="text-left px-4 py-3 font-medium">Department</th>
                  <th className="text-left px-4 py-3 font-medium">Office Slot</th>
                  <th className="text-left px-4 py-3 font-medium">Roster Status</th>
                  <th className="text-left px-4 py-3 font-medium">Live Status</th>
                  <th className="text-right px-4 py-3 font-medium">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {listItems.map((item) => {
                  const dow = new Date(`${item.rosterDate}T12:00:00Z`).getUTCDay();
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3 font-semibold text-slate-900">{DAY_NAMES[dow]}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{item.employee.fullName}</div>
                        <div className="text-xs text-slate-500">{item.employee.employeeCode}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{item.employee.department.name}</td>
                      <td className="px-4 py-3 font-mono text-xs text-blue-700 font-semibold">
                        {item.displayTimeRange || `${item.scheduledStartTime} – ${item.scheduledEndTime}`}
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
                  );
                })}
                {listItems.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500 text-sm">
                      No roster assignments found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Weekly Total Hours Summary (based on roster) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden mt-5">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Clock3 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {dayFilter
                  ? `Roster Hours (${dayFilter})`
                  : "Weekly Total Hours (Based on Roster)"}
              </h2>
              <p className="text-xs text-slate-500">
                {dayFilter
                  ? `Scheduled hours for ${dayFilter}`
                  : "Scheduled weekly hours across Saturday – Thursday"}
                {shiftFilter
                  ? ` • ${SHIFT_FILTER_WINDOWS.find((s) => s.key === shiftFilter)?.label ?? ""}`
                  : ""}
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-semibold">
            {weeklyHours.length} {weeklyHours.length === 1 ? "employee" : "employees"}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="text-left px-5 py-2.5 font-medium">Employee Name</th>
                <th className="text-left px-5 py-2.5 font-medium">Employee ID</th>
                <th className="text-left px-5 py-2.5 font-medium">Department</th>
                <th className="text-left px-5 py-2.5 font-medium">Working Days</th>
                <th className="text-left px-5 py-2.5 font-medium">Assigned Slots</th>
                <th className="text-right px-5 py-2.5 font-medium">Weekly Total Hours</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {weeklyHours.map((row) => (
                <tr key={row.employeeId} className="hover:bg-slate-50/60">
                  <td className="px-5 py-3">
                    <span
                      className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold border ${badgeTone(
                        row.fullName,
                      )}`}
                    >
                      {row.fullName}
                    </span>
                  </td>
                  <td className="px-5 py-3 font-mono text-xs text-slate-600">
                    {row.employeeCode}
                  </td>
                  <td className="px-5 py-3 text-slate-700 text-xs">{row.departmentName}</td>
                  <td className="px-5 py-3 text-slate-600 text-xs">
                    {row.dayCount} {row.dayCount === 1 ? "day" : "days"}
                  </td>
                  <td className="px-5 py-3 text-slate-600 text-xs">
                    {row.slotCount} {row.slotCount === 1 ? "slot" : "slots"}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 font-bold text-xs font-mono">
                      {row.formattedHours}
                    </span>
                  </td>
                </tr>
              ))}
              {weeklyHours.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-6 text-center text-slate-500 text-xs">
                    No scheduled roster slots found for this week.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showCreate && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <h2 className="text-lg font-bold text-slate-900 mb-4">Assign Office Time Slots</h2>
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
                <label className="block text-xs font-medium text-slate-700 mb-1">Shift Profile</label>
                <select
                  required
                  value={form.shiftId}
                  onChange={(e) => setForm({ ...form, shiftId: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  {shifts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Day(s) of Week
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {WORKING_WEEK_DAYS.map((dayObj) => {
                    const checked = form.selectedDays.includes(dayObj.label);
                    return (
                      <button
                        type="button"
                        key={dayObj.label}
                        onClick={() => toggleDay(dayObj.label)}
                        className={`px-2 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                          checked
                            ? "bg-blue-600 text-white border-blue-600"
                            : "bg-slate-50 text-slate-700 border-slate-200"
                        }`}
                      >
                        {dayObj.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Office Time Slots (Select one or more)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {OFFICE_TIME_SLOTS.map((slot) => {
                    const key = `${slot.startTime}-${slot.endTime}`;
                    const checked = form.selectedSlotKeys.includes(key);
                    return (
                      <button
                        type="button"
                        key={key}
                        onClick={() => toggleSlotKey(key)}
                        className={`px-2 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                          checked
                            ? "bg-blue-600 text-white border-blue-600"
                            : "bg-slate-50 text-slate-700 border-slate-200"
                        }`}
                      >
                        {slot.label}
                      </button>
                    );
                  })}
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
