"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, ExternalLink, PauseCircle, PlayCircle, PlusCircle, Search, Trash2 } from "lucide-react";
import { SuperAdminShell } from "@/components/SuperAdminShell";
import { DeleteOrganizationModal } from "@/components/DeleteOrganizationModal";
import { apiFetch } from "@/lib/admin-client";

interface OrgRow {
  id: string;
  code: string;
  name: string;
  email: string | null;
  industry: string | null;
  status: string;
  createdAt: string;
  employeeCount: number;
  employeeLimit: number;
  adminEmail: string | null;
  subscription: {
    planName: string;
    status: string;
    expiryDate: string | null;
  } | null;
}

export default function SuperAdminOrganizationsPage() {
  const router = useRouter();
  const [orgs, setOrgs] = useState<OrgRow[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [enteringOrgId, setEnteringOrgId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<OrgRow | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadOrgs = useCallback(async () => {
    try {
      setError(null);
      setLoading(true);
      const params = new URLSearchParams({ page: String(page), limit: "15" });
      if (search.trim()) params.set("search", search.trim());
      if (statusFilter) params.set("status", statusFilter);
      const res = await apiFetch<OrgRow[]>(`/api/super-admin/organizations?${params.toString()}`);
      setOrgs(res.data);
      setTotalPages(res.meta?.totalPages ?? 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load organizations");
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter]);

  useEffect(() => {
    loadOrgs();
  }, [loadOrgs]);

  async function openAdminConsole(org: OrgRow) {
    setError(null);
    setEnteringOrgId(org.id);
    try {
      await apiFetch(`/api/super-admin/organizations/${org.id}/enter`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      router.push("/admin");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to open Admin Console");
      setEnteringOrgId(null);
    }
  }

  async function toggleStatus(org: OrgRow, nextStatus: "ACTIVE" | "SUSPENDED") {
    const confirmed = window.confirm(
      `${nextStatus === "SUSPENDED" ? "Suspend" : "Activate"} organization "${org.name}" (${org.code})?`,
    );
    if (!confirmed) return;

    try {
      await apiFetch(`/api/super-admin/organizations/${org.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadOrgs();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to update organization status");
    }
  }

  return (
    <SuperAdminShell
      title="Registered Organizations"
      subtitle="Create, activate, suspend, and inspect tenant organizations"
      actions={
        <Link
          href="/super-admin/organizations/create"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold"
        >
          <PlusCircle className="w-4 h-4" />
          New Organization
        </Link>
      }
    >
      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 p-4 mb-5 flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search by name, ORG code, email, industry..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => {
            setPage(1);
            setStatusFilter(e.target.value);
          }}
          className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
        >
          <option value="">All Statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="SUSPENDED">Suspended</option>
          <option value="EXPIRED">Expired</option>
          <option value="INACTIVE">Inactive</option>
        </select>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3 font-semibold">Organization</th>
                <th className="px-4 py-3 font-semibold">Admin</th>
                <th className="px-4 py-3 font-semibold">Employees</th>
                <th className="px-4 py-3 font-semibold">Subscription</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400 text-sm">
                    Loading organizations...
                  </td>
                </tr>
              ) : orgs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400 text-sm">
                    No organizations match your filters.
                  </td>
                </tr>
              ) : (
                orgs.map((org) => (
                  <tr key={org.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                          <Building2 className="w-4 h-4" />
                        </div>
                        <div>
                          <Link
                            href={`/super-admin/organizations/${org.id}`}
                            className="font-semibold text-slate-900 hover:text-blue-600"
                          >
                            {org.name}
                          </Link>
                          <div className="text-xs text-slate-500 font-mono">
                            {org.code} • {org.industry || "General"}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {org.adminEmail || org.email || "—"}
                      <div className="text-[11px] text-slate-400">
                        Joined {new Date(org.createdAt).toLocaleDateString()}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold text-slate-900">
                      {org.employeeCount} / {org.employeeLimit}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-semibold text-slate-900">
                        {org.subscription?.planName ?? "Unassigned"}
                      </div>
                      <div className="text-slate-500">
                        {org.subscription?.expiryDate
                          ? `Expires ${org.subscription.expiryDate}`
                          : "No expiry set"}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill status={org.status} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={
                            enteringOrgId === org.id ||
                            org.status === "SUSPENDED" ||
                            org.status === "INACTIVE"
                          }
                          onClick={() => openAdminConsole(org)}
                          title={
                            org.status === "SUSPENDED" || org.status === "INACTIVE"
                              ? "Activate organization to open its Admin Console"
                              : `Open ${org.name} Admin Console`
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-45 cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          {enteringOrgId === org.id ? "Opening..." : "Admin Console"}
                        </button>
                        <Link
                          href={`/super-admin/organizations/${org.id}`}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          Manage
                        </Link>
                        {org.status === "ACTIVE" ? (
                          <button
                            onClick={() => toggleStatus(org, "SUSPENDED")}
                            title="Suspend organization"
                            className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                          >
                            <PauseCircle className="w-4 h-4" />
                          </button>
                        ) : (
                          <button
                            onClick={() => toggleStatus(org, "ACTIVE")}
                            title="Activate organization"
                            className="p-1.5 rounded-lg border border-emerald-200 text-emerald-600 hover:bg-emerald-50 cursor-pointer"
                          >
                            <PlayCircle className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(org)}
                          title="Delete organization"
                          className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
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

      <DeleteOrganizationModal
        organization={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={async () => {
          setDeleteTarget(null);
          await loadOrgs();
        }}
      />
    </SuperAdminShell>
  );
}

function StatusPill({ status }: { status: string }) {
  const styles: Record<string, string> = {
    ACTIVE: "bg-emerald-50 text-emerald-700 border-emerald-200",
    SUSPENDED: "bg-rose-50 text-rose-700 border-rose-200",
    EXPIRED: "bg-amber-50 text-amber-700 border-amber-200",
    INACTIVE: "bg-slate-100 text-slate-600 border-slate-200",
  };
  return (
    <span
      className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
        styles[status] ?? styles.INACTIVE
      }`}
    >
      {status}
    </span>
  );
}
