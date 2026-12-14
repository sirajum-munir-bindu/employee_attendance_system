"use client";

import React, { Suspense, useState } from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { Building2, ChevronRight, Lock, Mail, ShieldCheck } from "lucide-react";

interface SelectableOrganization {
  id: string;
  code: string;
  name: string;
  role: string;
  orgRole: string;
  status: string;
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const reason = searchParams.get("reason");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(
    reason === "admin_required"
      ? "Administrator or HR Manager access is required for the web console."
      : null,
  );
  const [loading, setLoading] = useState(false);
  const [selectionState, setSelectionState] = useState<{
    selectionToken: string;
    platformRole: string;
    organizations: SelectableOrganization[];
  } | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, deviceInfo: "Web Admin Console" }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error?.message || "Invalid credentials");
        setLoading(false);
        return;
      }

      if (json.data.requiresOrgSelection) {
        const adminOrgs = (json.data.organizations as SelectableOrganization[]).filter(
          (o) => o.role === "ADMIN" || o.role === "HR_MANAGER",
        );
        if (adminOrgs.length === 0 && json.data.platformRole !== "SUPER_ADMIN") {
          setError("Employee accounts must sign in using the OfficeSync Mobile App.");
          setLoading(false);
          return;
        }
        setSelectionState({
          selectionToken: json.data.selectionToken,
          platformRole: json.data.platformRole,
          organizations: adminOrgs,
        });
        setLoading(false);
        return;
      }

      const user = json.data.user;
      if (user.platformRole === "SUPER_ADMIN" && !json.data.organization) {
        router.replace("/super-admin");
        return;
      }

      if (user.role !== "ADMIN" && user.role !== "HR_MANAGER") {
        if (user.platformRole === "SUPER_ADMIN") {
          router.replace("/super-admin");
          return;
        }
        await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
        setError("Employee accounts must sign in using the OfficeSync Mobile App.");
        setLoading(false);
        return;
      }

      router.replace(user.platformRole === "SUPER_ADMIN" ? "/super-admin" : "/admin");
    } catch {
      setError("Network error while signing in");
      setLoading(false);
    }
  }

  async function selectOrganization(orgId: string) {
    if (!selectionState) return;
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/select-organization", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          selectionToken: selectionState.selectionToken,
          organizationId: orgId,
          deviceInfo: "Web Admin Console",
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error?.message || "Failed to select organization");
        setLoading(false);
        return;
      }
      router.replace("/admin");
    } catch {
      setError("Network error selecting organization");
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-sm p-8">
        <div className="flex items-center gap-3 mb-6">
          <Image
            src="/logo.png"
            alt="OfficeSync logo"
            width={48}
            height={48}
            className="w-12 h-12 rounded-xl border border-slate-200 bg-white object-contain p-0.5 shadow-sm shrink-0"
          />
          <div>
            <h1 className="text-xl font-bold">
              <span className="text-[#0A2458]">Office</span>
              <span className="text-blue-600">Sync</span>{" "}
              <span className="text-slate-800">SaaS</span>
            </h1>
            <p className="text-xs text-slate-500">Multi-Tenant Admin & Platform Console</p>
          </div>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
            {error}
          </div>
        )}

        {selectionState ? (
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Select Organization Workspace
            </h2>
            <p className="text-xs text-slate-500">
              Your account belongs to multiple organizations. Choose which workspace to manage:
            </p>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {selectionState.organizations.map((org) => (
                <button
                  key={org.id}
                  disabled={loading}
                  onClick={() => selectOrganization(org.id)}
                  className="w-full flex items-center justify-between p-3.5 rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50/50 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                      <Building2 className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {org.name}
                      </div>
                      <div className="text-xs text-slate-500">
                        {org.code} • {org.orgRole}
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              ))}
            </div>

            {selectionState.platformRole === "SUPER_ADMIN" && selectionState.organizations[0] && (
              <button
                disabled={loading}
                onClick={async () => {
                  await selectOrganization(selectionState.organizations[0].id);
                  router.replace("/super-admin");
                }}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                Open Super Admin Console
              </button>
            )}

            <button
              type="button"
              onClick={() => setSelectionState(null)}
              className="w-full py-2 text-xs text-slate-500 hover:text-slate-700 cursor-pointer"
            >
              Back to Sign In
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                Work Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@company.local"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold text-sm transition-colors cursor-pointer"
            >
              {loading ? "Signing in..." : "Sign In to Console"}
            </button>
          </form>
        )}

        <div className="mt-6 pt-5 border-t border-slate-100 text-xs text-slate-500">
          Authorized Super Admins, Organization Admins & HR Managers only. All actions are audit logged.
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-50" />}>
      <LoginForm />
    </Suspense>
  );
}
