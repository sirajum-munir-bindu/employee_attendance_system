"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CreditCard, Plus } from "lucide-react";
import { SuperAdminShell } from "@/components/SuperAdminShell";
import { apiFetch } from "@/lib/admin-client";

interface PlanRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  maxEmployees: number;
  isCustomLimit: boolean;
  priceMonthly: number;
  currency: string;
  isActive: boolean;
  _count?: { subscriptions: number };
}

interface OrgSubRow {
  id: string;
  organizationId: string;
  organizationCode: string;
  organizationName: string;
  organizationStatus: string;
  usedEmployees: number;
  planId: string;
  planCode: string;
  planName: string;
  maxEmployees: number;
  status: string;
  startDate: string;
  expiryDate: string | null;
}

export default function SuperAdminSubscriptionsPage() {
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [subs, setSubs] = useState<OrgSubRow[]>([]);
  const [planForm, setPlanForm] = useState({
    code: "",
    name: "",
    description: "",
    maxEmployees: "150",
    isCustomLimit: false,
    priceMonthly: "0",
  });
  const [assignForm, setAssignForm] = useState({
    organizationId: "",
    planId: "",
    customEmployeeLimit: "",
    status: "ACTIVE",
    startDate: new Date().toISOString().slice(0, 10),
    expiryDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    notes: "",
  });
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [subRes, plansRes] = await Promise.all([
        apiFetch<{ subscriptions: OrgSubRow[]; plans: PlanRow[] }>("/api/super-admin/subscriptions"),
        apiFetch<PlanRow[]>("/api/super-admin/plans"),
      ]);
      setSubs(subRes.data.subscriptions);
      setPlans(plansRes.data);
      if (subRes.data.subscriptions.length > 0 && !assignForm.organizationId) {
        setAssignForm((p) => ({
          ...p,
          organizationId: subRes.data.subscriptions[0].organizationId,
          planId: plansRes.data[0]?.id || "",
        }));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load subscriptions");
    }
  }, [assignForm.organizationId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function createPlan(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await apiFetch("/api/super-admin/plans", {
        method: "POST",
        body: JSON.stringify({
          code: planForm.code,
          name: planForm.name,
          description: planForm.description || null,
          maxEmployees: Number(planForm.maxEmployees),
          isCustomLimit: planForm.isCustomLimit,
          priceMonthly: Number(planForm.priceMonthly),
        }),
      });
      setPlanForm({
        code: "",
        name: "",
        description: "",
        maxEmployees: "150",
        isCustomLimit: false,
        priceMonthly: "0",
      });
      setMessage("Subscription plan created.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create plan");
    }
  }

  async function assignSubscription(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await apiFetch("/api/super-admin/subscriptions", {
        method: "POST",
        body: JSON.stringify({
          organizationId: assignForm.organizationId,
          planId: assignForm.planId,
          customEmployeeLimit: assignForm.customEmployeeLimit
            ? Number(assignForm.customEmployeeLimit)
            : null,
          status: assignForm.status,
          startDate: assignForm.startDate,
          expiryDate: assignForm.expiryDate || null,
          notes: assignForm.notes || null,
        }),
      });
      setMessage("Organization subscription updated.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to assign subscription");
    }
  }

  return (
    <SuperAdminShell
      title="Subscription Plans & Assignments"
      subtitle="Manage SaaS tiers, employee capacity limits, and organization renewal dates"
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
        {/* Plans */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-blue-600" />
            <h2 className="font-semibold text-slate-900">Available Plans</h2>
          </div>

          <div className="space-y-2.5">
            {plans.map((plan) => (
              <div
                key={plan.id}
                className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between"
              >
                <div>
                  <div className="font-semibold text-sm text-slate-900">
                    {plan.name}{" "}
                    <span className="text-xs font-mono text-slate-400">({plan.code})</span>
                  </div>
                  <div className="text-xs text-slate-500">
                    {plan.description || "Configurable SaaS plan"}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-bold text-blue-700">
                    {plan.isCustomLimit ? `Custom (${plan.maxEmployees})` : `Max ${plan.maxEmployees}`}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {plan._count?.subscriptions ?? 0} org(s)
                  </div>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={createPlan} className="pt-3 border-t border-slate-100 space-y-3">
            <div className="text-xs font-semibold text-slate-700 uppercase">Create New Plan</div>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                required
                placeholder="Code (e.g. GROWTH)"
                value={planForm.code}
                onChange={(e) => setPlanForm({ ...planForm, code: e.target.value.toUpperCase() })}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
              <input
                required
                placeholder="Plan Name"
                value={planForm.name}
                onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
              <input
                type="number"
                required
                min={1}
                placeholder="Max Employees"
                value={planForm.maxEmployees}
                onChange={(e) => setPlanForm({ ...planForm, maxEmployees: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
              <label className="flex items-center gap-2 text-xs text-slate-700 px-2">
                <input
                  type="checkbox"
                  checked={planForm.isCustomLimit}
                  onChange={(e) => setPlanForm({ ...planForm, isCustomLimit: e.target.checked })}
                />
                Custom Limit Tier
              </label>
            </div>
            <input
              placeholder="Description"
              value={planForm.description}
              onChange={(e) => setPlanForm({ ...planForm, description: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Plan
            </button>
          </form>
        </div>

        {/* Assign / Extend */}
        <form
          onSubmit={assignSubscription}
          className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3 h-fit"
        >
          <h2 className="font-semibold text-slate-900">Assign or Extend Organization Subscription</h2>
          <div>
            <label className="block text-xs text-slate-600 mb-1">Organization</label>
            <select
              required
              value={assignForm.organizationId}
              onChange={(e) => setAssignForm({ ...assignForm, organizationId: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
            >
              {subs.map((s) => (
                <option key={s.organizationId} value={s.organizationId}>
                  {s.organizationName} ({s.organizationCode})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-600 mb-1">Subscription Plan</label>
              <select
                required
                value={assignForm.planId}
                onChange={(e) => setAssignForm({ ...assignForm, planId: e.target.value })}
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
              <label className="block text-xs text-slate-600 mb-1">Custom Limit Override</label>
              <input
                type="number"
                min={1}
                value={assignForm.customEmployeeLimit}
                onChange={(e) =>
                  setAssignForm({ ...assignForm, customEmployeeLimit: e.target.value })
                }
                placeholder="Optional"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Status</label>
              <select
                value={assignForm.status}
                onChange={(e) => setAssignForm({ ...assignForm, status: e.target.value })}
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
                value={assignForm.startDate}
                onChange={(e) => setAssignForm({ ...assignForm, startDate: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Expiry Date</label>
              <input
                type="date"
                value={assignForm.expiryDate}
                onChange={(e) => setAssignForm({ ...assignForm, expiryDate: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Notes</label>
              <input
                value={assignForm.notes}
                onChange={(e) => setAssignForm({ ...assignForm, notes: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
          >
            Save Subscription Assignment
          </button>
        </form>
      </div>

      {/* Subscriptions Table */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
        <h2 className="font-semibold text-slate-900 mb-4">Active Organization Subscriptions</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-left text-slate-500 border-b border-slate-200">
              <tr>
                <th className="pb-2 font-medium">Organization</th>
                <th className="pb-2 font-medium">Plan</th>
                <th className="pb-2 font-medium">Usage</th>
                <th className="pb-2 font-medium">Start</th>
                <th className="pb-2 font-medium">Expiry</th>
                <th className="pb-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {subs.map((s) => (
                <tr key={s.id}>
                  <td className="py-2.5 font-semibold text-slate-900">
                    <Link
                      href={`/super-admin/organizations/${s.organizationId}`}
                      className="hover:text-blue-600"
                    >
                      {s.organizationName} ({s.organizationCode})
                    </Link>
                  </td>
                  <td className="py-2.5 text-slate-700">{s.planName}</td>
                  <td className="py-2.5 font-semibold text-slate-900">
                    {s.usedEmployees} / {s.maxEmployees}
                  </td>
                  <td className="py-2.5 font-mono text-slate-500">{s.startDate}</td>
                  <td className="py-2.5 font-mono text-slate-500">{s.expiryDate || "—"}</td>
                  <td className="py-2.5 font-semibold text-blue-700">{s.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </SuperAdminShell>
  );
}
