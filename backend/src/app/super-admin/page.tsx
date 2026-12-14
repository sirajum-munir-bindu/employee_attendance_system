"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  CreditCard,
  PauseCircle,
  PlusCircle,
  TrendingUp,
  Users,
} from "lucide-react";
import { SuperAdminShell } from "@/components/SuperAdminShell";
import { apiFetch } from "@/lib/admin-client";

interface DashboardData {
  kpis: {
    totalOrganizations: number;
    activeOrganizations: number;
    suspendedOrganizations: number;
    expiredOrganizations: number;
    inactiveOrganizations: number;
    totalEmployees: number;
    activeSubscriptions: number;
    expiringSubscriptions: number;
  };
  organizationGrowth: Array<{ month: string; count: number }>;
  employeeDistribution: Array<{
    id: string;
    code: string;
    name: string;
    status: string;
    employeeCount: number;
    employeeLimit: number;
    planName: string;
    expiryDate: string | null;
  }>;
  recentAuditLogs: Array<{
    id: string;
    action: string;
    entityType: string;
    createdAt: string;
    actor: { email: string } | null;
  }>;
}

export default function SuperAdminDashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<DashboardData>("/api/super-admin/dashboard")
      .then((res) => setData(res.data))
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load platform analytics"));
  }, []);

  const rawMaxGrowth = Math.max(1, ...(data?.organizationGrowth.map((g) => g.count) ?? [1]));
  const chartMax = rawMaxGrowth <= 4 ? 4 : Math.ceil(rawMaxGrowth / 4) * 4;
  const chartTicks = [chartMax, (chartMax * 3) / 4, chartMax / 2, chartMax / 4, 0];

  const formatMonthShort = (ym: string) => {
    const [y, m] = ym.split("-");
    const date = new Date(Date.UTC(Number(y), Number(m) - 1, 1));
    return date.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  };

  return (
    <SuperAdminShell
      title="Platform SaaS Overview"
      subtitle="Monitor registered organizations, subscriptions, and platform capacity"
      actions={
        <Link
          href="/super-admin/organizations/create"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold transition-colors"
        >
          <PlusCircle className="w-4 h-4" />
          Create Organization
        </Link>
      }
    >
      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      {data && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <KpiCard
              label="Total Organizations"
              value={data.kpis.totalOrganizations}
              icon={<Building2 className="w-5 h-5 text-blue-600" />}
            />
            <KpiCard
              label="Active Organizations"
              value={data.kpis.activeOrganizations}
              icon={<CheckCircle2 className="w-5 h-5 text-emerald-600" />}
            />
            <KpiCard
              label="Suspended Organizations"
              value={data.kpis.suspendedOrganizations}
              icon={<PauseCircle className="w-5 h-5 text-rose-600" />}
            />
            <KpiCard
              label="Total Registered Employees"
              value={data.kpis.totalEmployees}
              icon={<Users className="w-5 h-5 text-indigo-600" />}
            />
            <KpiCard
              label="Active Subscriptions"
              value={data.kpis.activeSubscriptions}
              icon={<CreditCard className="w-5 h-5 text-blue-600" />}
            />
            <KpiCard
              label="Expiring Subscriptions (7d)"
              value={data.kpis.expiringSubscriptions}
              icon={<AlertTriangle className="w-5 h-5 text-amber-600" />}
            />
          </div>

          {/* Organization Growth Vertical Bar Chart (Full Width) */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-blue-600" />
                <h2 className="font-semibold text-slate-900">Monthly Organization Growth</h2>
              </div>
              <span className="text-xs font-medium text-slate-400">Last 6 months</span>
            </div>

            {data.organizationGrowth.length === 0 ? (
              <p className="text-sm text-slate-500 py-10 text-center">
                No registration history yet.
              </p>
            ) : (
              <div className="flex flex-col justify-end pt-2">
                <div className="flex gap-3 items-stretch">
                  {/* Y-Axis Scale */}
                  <div className="w-7 h-52 flex flex-col justify-between text-[11px] font-mono text-slate-400 text-right pr-1 select-none shrink-0">
                    {chartTicks.map((tick) => (
                      <span key={tick} className="leading-none -translate-y-1">
                        {tick}
                      </span>
                    ))}
                  </div>

                  {/* Chart Plot Area */}
                  <div className="flex-1 relative h-52 border-l border-b border-slate-200 flex items-end justify-around px-2">
                    {/* Horizontal Dashed Gridlines */}
                    <div className="absolute inset-0 flex flex-col justify-between pointer-events-none">
                      {chartTicks.slice(0, -1).map((tick) => (
                        <div
                          key={tick}
                          className="w-full border-t border-dashed border-slate-100"
                        />
                      ))}
                      <div />
                    </div>

                    {/* Vertical Bars */}
                    {data.organizationGrowth.map((g) => {
                      const heightPct = Math.round((g.count / chartMax) * 100);
                      return (
                        <div
                          key={g.month}
                          className="relative z-10 flex-1 h-full flex flex-col items-center justify-end group px-2"
                          title={`${g.month}: ${g.count} organization(s)`}
                        >
                          <span
                            className={`text-xs font-bold mb-1.5 transition-colors ${
                              g.count > 0
                                ? "text-blue-700 group-hover:text-blue-900"
                                : "text-slate-300"
                            }`}
                          >
                            {g.count}
                          </span>
                          <div
                            className={`w-full max-w-[52px] rounded-t-lg transition-all duration-300 ${
                              g.count > 0
                                ? "bg-gradient-to-t from-blue-600 to-blue-400 group-hover:from-blue-700 group-hover:to-blue-500 shadow-xs"
                                : "bg-slate-200/80"
                            }`}
                            style={{
                              height: g.count > 0 ? `${Math.max(8, heightPct)}%` : "4px",
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* X-Axis Month Labels */}
                <div className="flex gap-3 mt-2.5">
                  <div className="w-7 pr-1 shrink-0" />
                  <div className="flex-1 flex justify-around px-2">
                    {data.organizationGrowth.map((g) => (
                      <div key={g.month} className="flex-1 text-center">
                        <div className="text-xs font-semibold text-slate-600">
                          {formatMonthShort(g.month)}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">
                          {g.month.slice(0, 4)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Employee Distribution (Full Width below Monthly Organization Growth) */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-semibold text-slate-900">Employee Distribution by Organization</h2>
              <Link
                href="/super-admin/organizations"
                className="text-xs font-semibold text-blue-600 hover:underline"
              >
                View All →
              </Link>
            </div>
            {data.employeeDistribution.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">No organizations registered yet.</p>
            ) : (
              <div className="space-y-4">
                {data.employeeDistribution.map((org) => {
                  const pct = Math.min(
                    100,
                    Math.round((org.employeeCount / Math.max(1, org.employeeLimit)) * 100),
                  );
                  return (
                    <div key={org.id} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <Link
                          href={`/super-admin/organizations/${org.id}`}
                          className="font-semibold text-slate-900 hover:text-blue-600 truncate"
                        >
                          {org.name}{" "}
                          <span className="text-xs font-mono text-slate-400">({org.code})</span>
                        </Link>
                        <div className="text-xs text-slate-600 shrink-0">
                          <span className="font-semibold text-slate-900">{org.employeeCount}</span>{" "}
                          / {org.employeeLimit} • {org.planName}
                        </div>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            pct >= 90 ? "bg-rose-500" : "bg-blue-600"
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Platform Activity */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-semibold text-slate-900">Recent Platform Events</h2>
              <Link
                href="/super-admin/settings"
                className="text-xs font-semibold text-blue-600 hover:underline"
              >
                Platform Settings →
              </Link>
            </div>
            {data.recentAuditLogs.length === 0 ? (
              <p className="text-sm text-slate-500">No platform events recorded yet.</p>
            ) : (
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
                    {data.recentAuditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-2 font-mono text-slate-500">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                        <td className="py-2 text-slate-700">{log.actor?.email ?? "System"}</td>
                        <td className="py-2 font-semibold text-blue-700">{log.action}</td>
                        <td className="py-2 text-slate-600">{log.entityType}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </SuperAdminShell>
  );
}

function KpiCard({
  label,
  value,
  icon,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
}) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex items-center justify-between">
      <div>
        <div className="text-xs font-medium text-slate-500">{label}</div>
        <div className="text-2xl font-bold text-slate-900 mt-1">{value}</div>
      </div>
      <div className="w-10 h-10 rounded-xl bg-blue-50 flex items-center justify-center shrink-0">
        {icon}
      </div>
    </div>
  );
}
