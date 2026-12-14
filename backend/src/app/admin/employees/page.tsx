"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Building2, Download, Pencil, Plus, Search, Trash2, UserCheck, UserX } from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch } from "@/lib/admin-client";

interface EmployeeRow {
  id: string;
  employeeCode: string;
  fullName: string;
  phone: string | null;
  isActive: boolean;
  employmentStatus: string;
  department: { id: string; name: string; code: string };
  designation: { id: string; title: string };
  defaultShift: { id: string; name: string; startTime: string; endTime: string } | null;
  user: { id: string; email: string; role: string; isActive: boolean };
}

interface DepartmentRow {
  id: string;
  name: string;
  code: string;
  description: string | null;
  isActive: boolean;
  _count?: { employees: number };
}

interface MetaData {
  departments: Array<{ id: string; name: string; code: string }>;
  designations: Array<{ id: string; title: string }>;
  shifts: Array<{ id: string; name: string; startTime: string; endTime: string }>;
  subscription?: {
    planName: string;
    usedEmployees: number;
    maxEmployees: number;
    isUnlimited: boolean;
    canAddEmployees: boolean;
  };
}

export default function AdminEmployeesPage() {
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [departmentsList, setDepartmentsList] = useState<DepartmentRow[]>([]);
  const [meta, setMeta] = useState<MetaData>({ departments: [], designations: [], shifts: [] });
  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<EmployeeRow | null>(null);
  const [showDeptModal, setShowDeptModal] = useState(false);
  const [editingDept, setEditingDept] = useState<DepartmentRow | null>(null);
  const [deptError, setDeptError] = useState<string | null>(null);
  const [deptForm, setDeptForm] = useState({ name: "", code: "", description: "" });

  const [form, setForm] = useState({
    email: "",
    password: "",
    role: "EMPLOYEE",
    employeeCode: "",
    fullName: "",
    phone: "",
    departmentId: "",
    designationId: "",
    defaultShiftId: "",
    joinDate: new Date().toISOString().slice(0, 10),
  });

  const loadData = useCallback(async () => {
    try {
      setError(null);
      const params = new URLSearchParams({ page: String(page), limit: "15" });
      if (search.trim()) params.set("search", search.trim());
      if (deptFilter) params.set("departmentId", deptFilter);

      const [empRes, metaRes, deptRes] = await Promise.all([
        apiFetch<EmployeeRow[]>(`/api/employees?${params.toString()}`),
        apiFetch<MetaData>("/api/meta"),
        apiFetch<DepartmentRow[]>("/api/departments"),
      ]);
      setEmployees(empRes.data);
      setTotalPages(empRes.meta?.totalPages ?? 1);
      setMeta(metaRes.data);
      setDepartmentsList(deptRes.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load employees");
    }
  }, [page, search, deptFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function openCreate() {
    setEditing(null);
    setForm({
      email: "",
      password: "",
      role: "EMPLOYEE",
      employeeCode: `EMP-${Math.floor(1000 + Math.random() * 8999)}`,
      fullName: "",
      phone: "",
      departmentId: meta.departments[0]?.id ?? "",
      designationId: meta.designations[0]?.id ?? "",
      defaultShiftId: meta.shifts[0]?.id ?? "",
      joinDate: new Date().toISOString().slice(0, 10),
    });
    setShowModal(true);
  }

  function openEdit(emp: EmployeeRow) {
    setEditing(emp);
    setForm({
      email: emp.user.email,
      password: "",
      role: emp.user.role,
      employeeCode: emp.employeeCode,
      fullName: emp.fullName,
      phone: emp.phone ?? "",
      departmentId: emp.department.id,
      designationId: emp.designation.id,
      defaultShiftId: emp.defaultShift?.id ?? "",
      joinDate: new Date().toISOString().slice(0, 10),
    });
    setShowModal(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      if (editing) {
        await apiFetch(`/api/employees/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            role: form.role,
            fullName: form.fullName,
            phone: form.phone || null,
            departmentId: form.departmentId,
            designationId: form.designationId,
            defaultShiftId: form.defaultShiftId || null,
          }),
        });
      } else {
        await apiFetch("/api/employees", {
          method: "POST",
          body: JSON.stringify({
            ...form,
            phone: form.phone || null,
            defaultShiftId: form.defaultShiftId || null,
          }),
        });
      }
      setShowModal(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save employee");
    }
  }

  async function toggleStatus(emp: EmployeeRow) {
    try {
      await apiFetch(`/api/employees/${emp.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !emp.isActive }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update status");
    }
  }

  async function deleteEmployee(emp: EmployeeRow) {
    const confirmed = window.confirm(
      `Delete ${emp.fullName} (${emp.employeeCode})? They will be removed from the directory and unable to sign in. Historical attendance and work reports (if any) are preserved.`,
    );
    if (!confirmed) return;

    setError(null);
    try {
      await apiFetch(`/api/employees/${emp.id}`, {
        method: "DELETE",
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete employee");
    }
  }

  function openDeptManager() {
    setDeptError(null);
    setEditingDept(null);
    setDeptForm({ name: "", code: "", description: "" });
    setShowDeptModal(true);
  }

  function startEditDept(d: DepartmentRow) {
    setDeptError(null);
    setEditingDept(d);
    setDeptForm({
      name: d.name,
      code: d.code,
      description: d.description ?? "",
    });
  }

  async function handleSaveDept(e: React.FormEvent) {
    e.preventDefault();
    setDeptError(null);
    try {
      if (editingDept) {
        await apiFetch(`/api/departments/${editingDept.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            name: deptForm.name,
            code: deptForm.code.toUpperCase(),
            description: deptForm.description || null,
          }),
        });
      } else {
        await apiFetch("/api/departments", {
          method: "POST",
          body: JSON.stringify({
            name: deptForm.name,
            code: deptForm.code.toUpperCase(),
            description: deptForm.description || null,
          }),
        });
      }
      setEditingDept(null);
      setDeptForm({ name: "", code: "", description: "" });
      await loadData();
    } catch (err) {
      setDeptError(err instanceof Error ? err.message : "Failed to save department");
    }
  }

  async function handleDeleteDept(d: DepartmentRow) {
    if (!window.confirm(`Delete department "${d.name}" (${d.code})?`)) return;
    setDeptError(null);
    try {
      await apiFetch(`/api/departments/${d.id}`, { method: "DELETE" });
      if (deptFilter === d.id) setDeptFilter("");
      if (editingDept?.id === d.id) {
        setEditingDept(null);
        setDeptForm({ name: "", code: "", description: "" });
      }
      await loadData();
    } catch (err) {
      setDeptError(err instanceof Error ? err.message : "Failed to delete department");
    }
  }

  function exportEmployeesExcel() {
    const params = new URLSearchParams({ format: "xlsx" });
    if (search.trim()) params.set("search", search.trim());
    if (deptFilter) params.set("departmentId", deptFilter);
    window.open(`/api/employees?${params.toString()}`, "_blank");
  }

  return (
    <AdminShell
      title="Employee Directory & Accounts"
      subtitle="Manage employee profiles, departments, designations, and access status"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={exportEmployeesExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Export Excel
          </button>
          <button
            onClick={openDeptManager}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold cursor-pointer"
          >
            <Building2 className="w-4 h-4" />
            Departments
          </button>
          <button
            onClick={openCreate}
            disabled={meta.subscription ? !meta.subscription.canAddEmployees : false}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Employee
          </button>
        </div>
      }
    >
      {meta.subscription && (
        <div
          className={`mb-4 p-3 rounded-xl border text-xs sm:text-sm flex flex-wrap items-center justify-between gap-2 ${
            meta.subscription.canAddEmployees
              ? "bg-blue-50/70 border-blue-200 text-blue-900"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <div>
            <strong>{meta.subscription.planName} Plan</strong> • Employee Seats:{" "}
            <strong>
              {meta.subscription.usedEmployees} /{" "}
              {meta.subscription.isUnlimited ? "Unlimited" : meta.subscription.maxEmployees}
            </strong>
          </div>
          {!meta.subscription.canAddEmployees && (
            <span className="font-semibold">
              Employee capacity reached or subscription inactive — contact platform support to upgrade.
            </span>
          )}
        </div>
      )}

      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 mb-5 flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search by name, employee ID, or email..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm"
          />
        </div>
        <select
          value={deptFilter}
          onChange={(e) => {
            setPage(1);
            setDeptFilter(e.target.value);
          }}
          className="w-full sm:w-auto px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
        >
          <option value="">All Departments</option>
          {meta.departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="text-left px-4 py-3 font-medium">Employee</th>
                <th className="text-left px-4 py-3 font-medium">ID</th>
                <th className="text-left px-4 py-3 font-medium">Department</th>
                <th className="text-left px-4 py-3 font-medium">Designation</th>
                <th className="text-left px-4 py-3 font-medium">Role</th>
                <th className="text-left px-4 py-3 font-medium">Default Shift</th>
                <th className="text-left px-4 py-3 font-medium">Status</th>
                <th className="text-right px-4 py-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {employees.map((emp) => (
                <tr key={emp.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{emp.fullName}</div>
                    <div className="text-xs text-slate-500">{emp.user.email}</div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-700">{emp.employeeCode}</td>
                  <td className="px-4 py-3 text-slate-700">{emp.department.name}</td>
                  <td className="px-4 py-3 text-slate-700">{emp.designation.title}</td>
                  <td className="px-4 py-3">
                    <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-700">
                      {emp.user.role}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {emp.defaultShift
                      ? `${emp.defaultShift.name} (${emp.defaultShift.startTime}-${emp.defaultShift.endTime})`
                      : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                        emp.isActive
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-rose-50 text-rose-700"
                      }`}
                    >
                      {emp.isActive ? "Active" : "Deactivated"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right space-x-3 whitespace-nowrap">
                    <button
                      onClick={() => openEdit(emp)}
                      className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => toggleStatus(emp)}
                      className={`inline-flex items-center gap-1 text-xs font-semibold cursor-pointer ${
                        emp.isActive ? "text-amber-600" : "text-emerald-600"
                      }`}
                    >
                      {emp.isActive ? (
                        <>
                          <UserX className="w-3.5 h-3.5" /> Deactivate
                        </>
                      ) : (
                        <>
                          <UserCheck className="w-3.5 h-3.5" /> Activate
                        </>
                      )}
                    </button>
                    <button
                      onClick={() => deleteEmployee(emp)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-700 cursor-pointer"
                      title={`Delete ${emp.fullName}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete
                    </button>
                  </td>
                </tr>
              ))}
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

      {/* Create / Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <h2 className="text-lg font-bold text-slate-900 mb-4">
              {editing ? `Edit Employee (${editing.employeeCode})` : "Create New Employee"}
            </h2>
            <form onSubmit={handleSave} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                  <input
                    required
                    value={form.fullName}
                    onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Employee ID</label>
                  <input
                    required
                    disabled={Boolean(editing)}
                    value={form.employeeCode}
                    onChange={(e) => setForm({ ...form, employeeCode: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm disabled:bg-slate-100"
                  />
                </div>
              </div>

              {!editing && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Work Email</label>
                    <input
                      type="email"
                      required
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Initial Password
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={form.password}
                      onChange={(e) => setForm({ ...form, password: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
                  <select
                    required
                    value={form.departmentId}
                    onChange={(e) => setForm({ ...form, departmentId: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    {meta.departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Designation</label>
                  <select
                    required
                    value={form.designationId}
                    onChange={(e) => setForm({ ...form, designationId: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    {meta.designations.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
                  <select
                    value={form.role}
                    onChange={(e) => setForm({ ...form, role: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="EMPLOYEE">EMPLOYEE</option>
                    <option value="HR_MANAGER">HR_MANAGER</option>
                    <option value="ADMIN">ADMIN</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Default Shift</label>
                  <select
                    value={form.defaultShiftId}
                    onChange={(e) => setForm({ ...form, defaultShiftId: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="">None</option>
                    {meta.shifts.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.startTime}-{s.endTime})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                  <input
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                {!editing && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Join Date</label>
                    <input
                      type="date"
                      required
                      value={form.joinDate}
                      onChange={(e) => setForm({ ...form, joinDate: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
                >
                  {editing ? "Save Changes" : "Create Employee"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manage Departments Modal */}
      {showDeptModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Manage Departments</h2>
                <p className="text-xs text-slate-500">
                  Create, edit, update, or delete office departments
                </p>
              </div>
              <button
                onClick={() => setShowDeptModal(false)}
                className="px-3 py-1 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 cursor-pointer"
              >
                Close
              </button>
            </div>

            {deptError && (
              <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                {deptError}
              </div>
            )}

            <form
              onSubmit={handleSaveDept}
              className="p-4 rounded-xl bg-slate-50 border border-slate-200 mb-5 space-y-3"
            >
              <div className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                {editingDept ? `Edit Department (${editingDept.code})` : "Add New Department"}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Department Name
                  </label>
                  <input
                    required
                    value={deptForm.name}
                    onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
                    placeholder="e.g., Finance & Accounts"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Code</label>
                  <input
                    required
                    value={deptForm.code}
                    onChange={(e) =>
                      setDeptForm({ ...deptForm, code: e.target.value.toUpperCase() })
                    }
                    placeholder="FIN"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white uppercase"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Description (Optional)
                </label>
                <input
                  value={deptForm.description}
                  onChange={(e) => setDeptForm({ ...deptForm, description: e.target.value })}
                  placeholder="Short description of department responsibilities"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                />
              </div>
              <div className="flex justify-end gap-2">
                {editingDept && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingDept(null);
                      setDeptForm({ name: "", code: "", description: "" });
                    }}
                    className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Cancel Edit
                  </button>
                )}
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                >
                  {editingDept ? "Update Department" : "Create Department"}
                </button>
              </div>
            </form>

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {departmentsList
                .filter((d) => d.isActive)
                .map((d) => (
                  <div
                    key={d.id}
                    className="px-4 py-3 bg-white flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-slate-900">{d.name}</span>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-blue-50 text-blue-700">
                          {d.code}
                        </span>
                        <span className="text-xs text-slate-400">
                          • {d._count?.employees ?? 0} employee(s)
                        </span>
                      </div>
                      {d.description && (
                        <div className="text-xs text-slate-500 truncate mt-0.5">
                          {d.description}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEditDept(d)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteDept(d)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-700 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
