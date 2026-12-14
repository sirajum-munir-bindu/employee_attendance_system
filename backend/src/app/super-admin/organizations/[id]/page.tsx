"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, CreditCard, Shield, Trash2, Users } from "lucide-react";
import { SuperAdminShell } from "@/components/SuperAdminShell";
import { DeleteOrganizationModal } from "@/components/DeleteOrganizationModal";
import { apiFetch } from "@/lib/admin-client";

interface OrgDetail {
  id: string;
  code: string;
  name: string;
  logoUrl: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  industry: string | null;
  status: string;
  createdAt: string;
  memberships: Array<{
    id: string;
    role: string;
    isActive: boolean;
    user: { id: string; email: string; isActive: boolean; lastLoginAt: string | null };
    employeeProfile: {
      employeeCode: string;
      fullName: string;
      department: { name: string };
      designation: { title: string };
    } | null;
  }>;
  _count: {
    employees: number;
    departments: number;
    attendances: number;
    workReports: number;
  };
}

interface SubSummary {
  planId: string | null;
  planName: string;
  status: string;
  startDate: string | null;
  expiryDate: string | null;
  maxEmployees: number;
  usedEmployees: number;
}

interface PlanOption {
  id: string;
  code: string;
  name: string;
  maxEmployees: number;
}

export default function OrganizationDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;

  const [org, setOrg] = useState<OrgDetail | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [sub, setSub] = useState<SubSummary | null>(null);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [profileForm, setProfileForm] = useState({
    name: "",
    email: "",
    phone: "",
    address: "",
    industry: "",
    logoUrl: "",
  });
  const [subForm, setSubForm] = useState({
    planId: "",
    customEmployeeLimit: "",
    status: "ACTIVE",
    startDate: new Date().toISOString().slice(0, 10),
    expiryDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    notes: "",
  });
  const [adminForm, setAdminForm] = useState({
    email: "",
    fullName: "",
    password: "",
  });
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [detailRes, plansRes] = await Promise.all([
        apiFetch<{ organization: OrgDetail; subscriptionSummary: SubSummary }>(
          `/api/super-admin/organizations/${id}`,
        ),
        apiFetch<PlanOption[]>("/api/super-admin/plans"),
      ]);
      const o = detailRes.data.organization;
      const s = detailRes.data.subscriptionSummary;
      setOrg(o);
      setSub(s);
      setPlans(plansRes.data);
      setProfileForm({
        name: o.name,
        email: o.email ?? "",
        phone: o.phone ?? "",
        address: o.address ?? "",
        industry: o.industry ?? "",
        logoUrl: o.logoUrl ?? "",
      });
      setSubForm((prev) => ({
        ...prev,
        planId: s.planId || plansRes.data[0]?.id || "",
        customEmployeeLimit: String(s.maxEmployees || ""),
        status: s.status === "NONE" ? "ACTIVE" : s.status,
        startDate: s.startDate || prev.startDate,
        expiryDate: s.expiryDate || prev.expiryDate,
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load organization details");
    }
  }, [id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/api/super-admin/organizations/${id}`, {
        method: "PATCH",
        body: JSON.stringify(profileForm),
      });
      setMessage("Organization profile updated.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update organization");
    }
  }

  async function updateStatus(status: string) {
    if (!org) return;
    if (!window.confirm(`Change status of "${org.name}" to ${status}?`)) return;
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/api/super-admin/organizations/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      setMessage(`Organization status changed to ${status}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update status");
    }
  }

  async function saveSubscription(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await apiFetch("/api/super-admin/subscriptions", {
        method: "POST",
        body: JSON.stringify({
          organizationId: id,
          planId: subForm.planId,
          customEmployeeLimit: subForm.customEmployeeLimit
            ? Number(subForm.customEmployeeLimit)
            : null,
          status: subForm.status,
          startDate: subForm.startDate,
          expiryDate: subForm.expiryDate || null,
          notes: subForm.notes || null,
        }),
      });
      setMessage("Subscription updated successfully.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to assign subscription");
    }
  }

  async function assignOrgAdmin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/api/super-admin/organizations/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          assignAdmin: {
            email: adminForm.email,
            fullName: adminForm.fullName || undefined,
            password: adminForm.password || undefined,
            role: "ORG_ADMIN",
          },
        }),
      });
      setAdminForm({ email: "", fullName: "", password: "" });
      setMessage("Organization Admin assigned successfully.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to assign Organization Admin");
    }
  }

  return (
    <SuperAdminShell
      title={org ? `${org.name} (${org.code})` : "Organization Details"}
      subtitle={org ? `Status: ${org.status} • Registered ${new Date(org.createdAt).toLocaleDateString()}` : undefined}
      actions={
        <Link
          href="/super-admin/organizations"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back
        </Link>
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

      {org && sub && (
        <div className="space-y-6">
          {/* Quick Stats & Status Controls */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap gap-6 text-sm">
              <div>
                <div className="text-xs text-slate-500">Employees Used / Limit</div>
                <div className="text-lg font-bold text-slate-900">
                  {sub.usedEmployees} / {sub.maxEmployees}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Departments</div>
                <div className="text-lg font-bold text-slate-900">{org._count.departments}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Attendance Logs</div>
                <div className="text-lg font-bold text-slate-900">{org._count.attendances}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Work Reports</div>
                <div className="text-lg font-bold text-slate-900">{org._count.workReports}</div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {(["ACTIVE", "SUSPENDED", "EXPIRED", "INACTIVE"] as const).map((st) => (
                <button
                  key={st}
                  disabled={org.status === st}
                  onClick={() => updateStatus(st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer disabled:opacity-40 ${
                    org.status === st
                      ? "bg-blue-600 text-white border-blue-600"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Edit Organization */}
            <form onSubmit={saveProfile} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
              <h2 className="font-semibold text-slate-900">Organization Profile</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Organization Name</label>
                  <input
                    required
                    value={profileForm.name}
                    onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Industry</label>
                  <input
                    value={profileForm.industry}
                    onChange={(e) => setProfileForm({ ...profileForm, industry: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Email</label>
                  <input
                    type="email"
                    value={profileForm.email}
                    onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Phone</label>
                  <input
                    value={profileForm.phone}
                    onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Logo URL</label>
                <input
                  type="url"
                  value={profileForm.logoUrl}
                  onChange={(e) => setProfileForm({ ...profileForm, logoUrl: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Address</label>
                <input
                  value={profileForm.address}
                  onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                Save Organization Info
              </button>
            </form>

            {/* Subscription Assignment */}
            <form onSubmit={saveSubscription} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-blue-600" />
                <h2 className="font-semibold text-slate-900">Subscription & Employee Limit</h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Plan</label>
                  <select
                    value={subForm.planId}
                    onChange={(e) => setSubForm({ ...subForm, planId: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    {plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.maxEmployees} max)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Employee Limit Override</label>
                  <input
                    type="number"
                    min={1}
                    value={subForm.customEmployeeLimit}
                    onChange={(e) =>
                      setSubForm({ ...subForm, customEmployeeLimit: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Subscription Status</label>
                  <select
                    value={subForm.status}
                    onChange={(e) => setSubForm({ ...subForm, status: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="TRIAL">TRIAL</option>
                    <option value="EXPIRED">EXPIRED</option>
                    <option value="SUSPENDED">SUSPENDED</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Start Date</label>
                  <input
                    type="date"
                    required
                    value={subForm.startDate}
                    onChange={(e) => setSubForm({ ...subForm, startDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Expiry Date</label>
                  <input
                    type="date"
                    value={subForm.expiryDate}
                    onChange={(e) => setSubForm({ ...subForm, expiryDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Notes</label>
                  <input
                    value={subForm.notes}
                    onChange={(e) => setSubForm({ ...subForm, notes: e.target.value })}
                    placeholder="Renewal / invoice note"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                Update Subscription
              </button>
            </form>
          </div>

          {/* Assign Org Admin + Members Directory */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <form onSubmit={assignOrgAdmin} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-blue-600" />
                <h2 className="font-semibold text-slate-900">Assign Organization Admin</h2>
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Admin Email *</label>
                <input
                  type="email"
                  required
                  value={adminForm.email}
                  onChange={(e) => setAdminForm({ ...adminForm, email: e.target.value })}
                  placeholder="newadmin@company.com"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Full Name</label>
                <input
                  value={adminForm.fullName}
                  onChange={(e) => setAdminForm({ ...adminForm, fullName: e.target.value })}
                  placeholder="Optional for existing user"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Password (new users)</label>
                <input
                  type="password"
                  minLength={8}
                  value={adminForm.password}
                  onChange={(e) => setAdminForm({ ...adminForm, password: e.target.value })}
                  placeholder="Min 8 chars"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <button
                type="submit"
                className="w-full px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                Assign Org Admin
              </button>
            </form>

            <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
              <div className="flex items-center gap-2 mb-4">
                <Users className="w-4 h-4 text-blue-600" />
                <h2 className="font-semibold text-slate-900">
                  Organization Members ({org.memberships.length})
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="text-left text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="pb-2 font-medium">Employee</th>
                      <th className="pb-2 font-medium">Email</th>
                      <th className="pb-2 font-medium">Role</th>
                      <th className="pb-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {org.memberships.map((m) => (
                      <tr key={m.id}>
                        <td className="py-2 font-semibold text-slate-900">
                          {m.employeeProfile?.fullName || "—"}
                          {m.employeeProfile && (
                            <span className="ml-1.5 text-[11px] font-mono text-slate-400">
                              ({m.employeeProfile.employeeCode})
                            </span>
                          )}
                        </td>
                        <td className="py-2 text-slate-600">{m.user.email}</td>
                        <td className="py-2 font-semibold text-blue-700">{m.role}</td>
                        <td className="py-2">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              m.isActive && m.user.isActive
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-slate-100 text-slate-500"
                            }`}
                          >
                            {m.isActive && m.user.isActive ? "ACTIVE" : "INACTIVE"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-rose-200 p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-semibold text-rose-700 text-sm">Danger Zone</h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Permanently delete this organization and all its employees, attendance, rosters, and work reports.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowDeleteModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Organization
            </button>
          </div>
        </div>
      )}

      <DeleteOrganizationModal
        organization={showDeleteModal && org ? { id: org.id, code: org.code, name: org.name } : null}
        onClose={() => setShowDeleteModal(false)}
        onDeleted={() => {
          setShowDeleteModal(false);
          router.push("/super-admin/organizations");
        }}
      />
    </SuperAdminShell>
  );
}
