"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { SuperAdminShell } from "@/components/SuperAdminShell";
import { apiFetch } from "@/lib/admin-client";

interface PlanOption {
  id: string;
  code: string;
  name: string;
  maxEmployees: number;
  isCustomLimit: boolean;
}

export default function CreateOrganizationPage() {
  const router = useRouter();
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const todayIso = new Date().toISOString().slice(0, 10);
  const nextYearIso = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const [form, setForm] = useState({
    name: "",
    logoUrl: "",
    email: "",
    phone: "",
    address: "",
    industry: "Technology",
    status: "ACTIVE",
    planId: "",
    customEmployeeLimit: "",
    subscriptionStatus: "ACTIVE",
    startDate: todayIso,
    expiryDate: nextYearIso,
    adminName: "",
    adminEmail: "",
    adminPassword: "",
    adminEmployeeCode: "EMP-1001",
  });

  useEffect(() => {
    apiFetch<PlanOption[]>("/api/super-admin/plans")
      .then((res) => {
        const activePlans = res.data;
        setPlans(activePlans);
        if (activePlans.length > 0) {
          setForm((prev) => ({ ...prev, planId: activePlans[0].id }));
        }
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load plans"));
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ organization: { id: string } }>("/api/super-admin/organizations", {
        method: "POST",
        body: JSON.stringify({
          name: form.name.trim(),
          logoUrl: form.logoUrl.trim() || null,
          email: (form.email.trim() || form.adminEmail.trim()),
          phone: form.phone.trim() || null,
          address: form.address.trim() || null,
          industry: form.industry.trim() || null,
          status: form.status,
          planId: form.planId,
          customEmployeeLimit: form.customEmployeeLimit
            ? Number(form.customEmployeeLimit)
            : null,
          subscriptionStatus: form.subscriptionStatus,
          startDate: form.startDate,
          expiryDate: form.expiryDate || null,
          adminName: form.adminName.trim(),
          adminEmail: form.adminEmail.trim(),
          adminPassword: form.adminPassword.trim() || undefined,
          adminEmployeeCode: form.adminEmployeeCode.trim() || "EMP-1001",
        }),
      });
      router.replace(`/super-admin/organizations/${res.data.organization.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create organization");
      setSubmitting(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  return (
    <SuperAdminShell
      title="Create New Organization"
      subtitle="Provision a new tenant workspace, initial subscription plan, and Organization Admin account"
      actions={
        <Link
          href="/super-admin/organizations"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to List
        </Link>
      }
    >
      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6 max-w-4xl">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
          <h2 className="font-semibold text-slate-900">1. Organization Profile</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Organization Name *
              </label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Acme Logistics Ltd."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Industry / Business Category
              </label>
              <input
                value={form.industry}
                onChange={(e) => setForm({ ...form, industry: e.target.value })}
                placeholder="Software, Healthcare, Logistics..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Organization Email
              </label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="info@acme.com"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Contact Number
              </label>
              <input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+8801..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Organization Logo URL (optional)
              </label>
              <input
                type="url"
                value={form.logoUrl}
                onChange={(e) => setForm({ ...form, logoUrl: e.target.value })}
                placeholder="https://..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Account Status
              </label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
                <option value="SUSPENDED">Suspended</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Address</label>
            <input
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="Street address, City, Country"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
          <h2 className="font-semibold text-slate-900">2. Subscription Plan & Employee Limit</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Subscription Plan *
              </label>
              <select
                required
                value={form.planId}
                onChange={(e) => setForm({ ...form, planId: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.isCustomLimit ? "Custom limit" : `Max ${p.maxEmployees} employees`})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Custom Employee Limit Override (optional)
              </label>
              <input
                type="number"
                min={1}
                value={form.customEmployeeLimit}
                onChange={(e) => setForm({ ...form, customEmployeeLimit: e.target.value })}
                placeholder="Leave blank to use plan default"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Start Date *
              </label>
              <input
                type="date"
                required
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Expiry Date
              </label>
              <input
                type="date"
                value={form.expiryDate}
                onChange={(e) => setForm({ ...form, expiryDate: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
          <h2 className="font-semibold text-slate-900">3. Initial Organization Admin Account</h2>
          <p className="text-xs text-slate-500">
            If this email already exists on the platform, it will be linked to this organization without overwriting the user&apos;s password.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Admin Full Name *
              </label>
              <input
                required
                value={form.adminName}
                onChange={(e) => setForm({ ...form, adminName: e.target.value })}
                placeholder="Sarah Ahmed"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Admin Work Email *
              </label>
              <input
                type="email"
                required
                value={form.adminEmail}
                onChange={(e) => setForm({ ...form, adminEmail: e.target.value })}
                placeholder="admin@acme.com"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Initial Password (min 8 chars for new users)
              </label>
              <input
                type="password"
                minLength={8}
                value={form.adminPassword}
                onChange={(e) => setForm({ ...form, adminPassword: e.target.value })}
                placeholder="Required for new users"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Admin Employee Code
              </label>
              <input
                value={form.adminEmployeeCode}
                onChange={(e) => setForm({ ...form, adminEmployeeCode: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-3">
          <Link
            href="/super-admin/organizations"
            className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={submitting || !form.planId}
            className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
          >
            {submitting ? "Provisioning Organization..." : "Create Organization"}
          </button>
        </div>
      </form>
    </SuperAdminShell>
  );
}
