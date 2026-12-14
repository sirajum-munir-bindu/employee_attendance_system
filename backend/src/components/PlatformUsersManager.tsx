"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Pencil,
  PlusCircle,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  X,
} from "lucide-react";
import { SuperAdminShell } from "@/components/SuperAdminShell";
import { apiFetch } from "@/lib/admin-client";

export interface PlatformUserRow {
  id: string;
  email: string;
  platformRole: "SUPER_ADMIN" | "USER";
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  memberships: Array<{
    id: string;
    role: string;
    isActive: boolean;
    organization: { id: string; code: string; name: string; status: string };
    employeeProfile: { employeeCode: string; fullName: string } | null;
  }>;
}

export function PlatformUsersManager({ mode }: { mode: "admins" | "all" }) {
  const isAdminsOnly = mode === "admins";

  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [users, setUsers] = useState<PlatformUserRow[]>([]);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"" | "SUPER_ADMIN" | "USER">(
    isAdminsOnly ? "SUPER_ADMIN" : "",
  );
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PlatformUserRow | null>(null);
  const [formEmail, setFormEmail] = useState("");
  const [formPassword, setFormPassword] = useState("");
  const [formRole, setFormRole] = useState<"SUPER_ADMIN" | "USER">("SUPER_ADMIN");
  const [formActive, setFormActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    try {
      setError(null);
      setLoading(true);
      const params = new URLSearchParams({ page: String(page), limit: "25" });
      if (search.trim()) params.set("search", search.trim());
      const effectiveRole = isAdminsOnly ? "SUPER_ADMIN" : roleFilter;
      if (effectiveRole) params.set("platformRole", effectiveRole);
      const res = await apiFetch<PlatformUserRow[]>(`/api/super-admin/users?${params.toString()}`);
      setUsers(res.data);
      setTotalPages(res.meta?.totalPages ?? 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load accounts");
    } finally {
      setLoading(false);
    }
  }, [isAdminsOnly, page, roleFilter, search]);

  useEffect(() => {
    apiFetch<{ user: { id: string } }>("/api/auth/me")
      .then((res) => setCurrentUserId(res.data.user.id))
      .catch(() => null);
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  function openCreateModal() {
    setEditing(null);
    setFormEmail("");
    setFormPassword("");
    setFormRole("SUPER_ADMIN");
    setFormActive(true);
    setModalError(null);
    setModalOpen(true);
  }

  function openEditModal(u: PlatformUserRow) {
    setEditing(u);
    setFormEmail(u.email);
    setFormPassword("");
    setFormRole(u.platformRole);
    setFormActive(u.isActive);
    setModalError(null);
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setModalError(null);
    setMessage(null);
    try {
      if (editing) {
        const payload: Record<string, unknown> = {
          email: formEmail.trim(),
          platformRole: formRole,
          isActive: formActive,
        };
        if (formPassword.trim()) {
          payload.password = formPassword.trim();
        }
        await apiFetch(`/api/super-admin/users/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        setMessage(`Updated account ${formEmail.trim()}.`);
      } else {
        await apiFetch("/api/super-admin/users", {
          method: "POST",
          body: JSON.stringify({
            email: formEmail.trim(),
            password: formPassword,
            isActive: formActive,
          }),
        });
        setMessage(`Created Super Admin ${formEmail.trim()}.`);
      }
      setModalOpen(false);
      await loadUsers();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Failed to save account");
    } finally {
      setSaving(false);
    }
  }

  async function toggleUserActive(u: PlatformUserRow) {
    if (!window.confirm(`${u.isActive ? "Disable" : "Enable"} account ${u.email}?`)) {
      return;
    }
    setBusyId(u.id);
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/api/super-admin/users/${u.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !u.isActive }),
      });
      setMessage(`${u.isActive ? "Disabled" : "Enabled"} ${u.email}.`);
      await loadUsers();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to update user status");
    } finally {
      setBusyId(null);
    }
  }

  async function deleteUser(u: PlatformUserRow) {
    if (
      !window.confirm(
        `Permanently delete ${u.platformRole === "SUPER_ADMIN" ? "Super Admin" : "user"} "${u.email}"? This cannot be undone.`,
      )
    ) {
      return;
    }
    setBusyId(u.id);
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/api/super-admin/users/${u.id}`, {
        method: "DELETE",
      });
      setMessage(`Deleted ${u.email}.`);
      await loadUsers();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete account");
    } finally {
      setBusyId(null);
    }
  }

  const isSelf = editing?.id === currentUserId;

  return (
    <SuperAdminShell
      title={isAdminsOnly ? "Super Admin Accounts" : "Platform User Directory"}
      subtitle={
        isAdminsOnly
          ? "Add, update, and manage platform-level Super Administrators"
          : "Manage Super Admins, global user accounts, and organization memberships"
      }
      actions={
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold cursor-pointer"
        >
          <PlusCircle className="w-4 h-4" />
          Add Super Admin
        </button>
      }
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

      <div className="bg-white rounded-2xl border border-slate-200 p-4 mb-5 flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder={
              isAdminsOnly
                ? "Search Super Admin by email..."
                : "Search by user email or employee name..."
            }
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm"
          />
        </div>
        {!isAdminsOnly && (
          <select
            value={roleFilter}
            onChange={(e) => {
              setPage(1);
              setRoleFilter(e.target.value as "" | "SUPER_ADMIN" | "USER");
            }}
            className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
          >
            <option value="">All Platform Roles</option>
            <option value="SUPER_ADMIN">Super Admins Only</option>
            <option value="USER">Standard Users Only</option>
          </select>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-left text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3 font-semibold">User</th>
                <th className="px-4 py-3 font-semibold">Platform Role</th>
                {!isAdminsOnly && (
                  <th className="px-4 py-3 font-semibold">Organization Memberships</th>
                )}
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td
                    colSpan={isAdminsOnly ? 4 : 5}
                    className="px-4 py-8 text-center text-slate-400 text-sm"
                  >
                    Loading accounts...
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td
                    colSpan={isAdminsOnly ? 4 : 5}
                    className="px-4 py-10 text-center text-slate-400 text-sm"
                  >
                    No matching accounts found.
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const rowIsSelf = u.id === currentUserId;
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900">{u.email}</span>
                          {rowIsSelf && (
                            <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[10px] font-semibold">
                              You
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Last login:{" "}
                          {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : "Never"}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {u.platformRole === "SUPER_ADMIN" ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-semibold">
                            <ShieldCheck className="w-3 h-3" />
                            SUPER_ADMIN
                          </span>
                        ) : (
                          <span className="text-slate-600">USER</span>
                        )}
                      </td>
                      {!isAdminsOnly && (
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1.5">
                            {u.memberships.map((m) => (
                              <span
                                key={m.id}
                                className="inline-flex px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700"
                              >
                                {m.organization.code}: {m.role}
                              </span>
                            ))}
                            {u.memberships.length === 0 && (
                              <span className="text-slate-400">Platform Only</span>
                            )}
                          </div>
                        </td>
                      )}
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full font-semibold ${
                            u.isActive
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-rose-50 text-rose-700"
                          }`}
                        >
                          {u.isActive ? "ACTIVE" : "DISABLED"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyId === u.id}
                            onClick={() => openEditModal(u)}
                            title="Update account"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer disabled:opacity-40"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={busyId === u.id || rowIsSelf}
                            onClick={() => toggleUserActive(u)}
                            title={
                              rowIsSelf
                                ? "Cannot disable your own active account"
                                : u.isActive
                                  ? "Disable account"
                                  : "Enable account"
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer disabled:opacity-40"
                          >
                            {u.isActive ? (
                              <>
                                <UserX className="w-3.5 h-3.5 text-rose-600" />
                                Disable
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                                Enable
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === u.id || rowIsSelf}
                            onClick={() => deleteUser(u)}
                            title={
                              rowIsSelf
                                ? "Cannot delete your own active account"
                                : "Delete account"
                            }
                            className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
            <span>
              Page {page} of {totalPages}
            </span>
            <div className="flex gap-2">
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"
              >
                Previous
              </button>
              <button
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSave}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="font-semibold text-slate-900 text-sm">
                {editing ? "Update Account" : "Add New Super Admin"}
              </h2>
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {modalError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                  {modalError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Email Address *
                </label>
                <input
                  type="email"
                  required
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  placeholder="superadmin@company.com"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {editing ? "New Password (leave blank to keep current)" : "Password *"}
                </label>
                <input
                  type="password"
                  required={!editing}
                  minLength={editing ? undefined : 8}
                  value={formPassword}
                  onChange={(e) => setFormPassword(e.target.value)}
                  placeholder={editing ? "Min 8 characters if changing" : "Min 8 characters"}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              {editing && (
                <div className="grid grid-cols-2 gap-3 items-center">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Platform Role
                    </label>
                    <select
                      disabled={isSelf}
                      value={formRole}
                      onChange={(e) => setFormRole(e.target.value as "SUPER_ADMIN" | "USER")}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white disabled:opacity-50"
                    >
                      <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                      <option value="USER">USER</option>
                    </select>
                  </div>

                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 pt-5 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={isSelf}
                      checked={formActive}
                      onChange={(e) => setFormActive(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 disabled:opacity-50"
                    />
                    Account Active
                  </label>
                </div>
              )}

              {!editing && (
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formActive}
                    onChange={(e) => setFormActive(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  Account Active immediately
                </label>
              )}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-45"
              >
                {saving ? "Saving..." : editing ? "Save Changes" : "Create Super Admin"}
              </button>
            </div>
          </form>
        </div>
      )}
    </SuperAdminShell>
  );
}
