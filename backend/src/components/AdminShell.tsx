"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  ClipboardCheck,
  ExternalLink,
  FileText,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Settings,
  ShieldCheck,
  Users,
  UsersRound,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/admin-client";

interface CurrentUser {
  id: string;
  email: string;
  platformRole?: "SUPER_ADMIN" | "USER";
  role: string;
  orgRole?: string;
  employee?: {
    fullName: string;
    employeeCode: string;
    designation?: { title: string };
  } | null;
}

interface OrganizationInfo {
  id: string;
  code: string;
  name: string;
  logoUrl: string | null;
  status: string;
}

interface SubscriptionInfo {
  planName: string;
  status: string;
  expiryDate: string | null;
  maxEmployees: number;
  usedEmployees: number;
  isUnlimited: boolean;
  isExpired: boolean;
  isExpiringSoon: boolean;
  daysUntilExpiry: number | null;
}

interface MembershipOption {
  organizationId: string;
  code: string;
  name: string;
  role: string;
  orgRole: string;
}

const navItems = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/employees", label: "Employees", icon: Users },
  { href: "/admin/roster", label: "Roster & Shifts", icon: CalendarClock },
  { href: "/admin/attendance", label: "Attendance", icon: ClipboardCheck },
  { href: "/admin/meetings", label: "Meeting Attendance", icon: UsersRound },
  { href: "/admin/notices", label: "Notices", icon: Megaphone },
  { href: "/admin/ui-actions", label: "UI Action Buttons", icon: ExternalLink },
  { href: "/admin/work-reports", label: "Work Reports", icon: FileText },
  { href: "/admin/settings", label: "Policies & Leave", icon: Settings },
];

export function AdminShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [organization, setOrganization] = useState<OrganizationInfo | null>(null);
  const [subscription, setSubscription] = useState<SubscriptionInfo | null>(null);
  const [memberships, setMemberships] = useState<MembershipOption[]>([]);
  const [switchingOrg, setSwitchingOrg] = useState(false);
  const [loading, setLoading] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    let active = true;
    apiFetch<{
      user: CurrentUser;
      organization: OrganizationInfo | null;
      subscription: SubscriptionInfo | null;
      memberships?: MembershipOption[];
    }>("/api/auth/me")
      .then((res) => {
        if (!active) return;
        const u = res.data.user;
        if (u.platformRole === "SUPER_ADMIN" && !res.data.organization) {
          router.replace("/super-admin");
          return;
        }
        if (u.role !== "ADMIN" && u.role !== "HR_MANAGER") {
          router.replace("/login?reason=admin_required");
          return;
        }
        setUser(u);
        setOrganization(res.data.organization);
        setSubscription(res.data.subscription);
        setMemberships(res.data.memberships ?? []);
        setLoading(false);
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [router]);

  async function handleLogout() {
    await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    }).catch(() => null);
    router.replace("/login");
  }

  async function handleSwitchOrganization(organizationId: string) {
    if (!organizationId || organizationId === organization?.id) return;
    setSwitchingOrg(true);
    try {
      await apiFetch("/api/auth/select-organization", {
        method: "POST",
        body: JSON.stringify({
          organizationId,
          deviceInfo: "Web Admin Console",
        }),
      });
      window.location.reload();
    } catch {
      setSwitchingOrg(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="flex items-center gap-3 text-slate-600 text-sm font-medium">
          <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
          Loading OfficeSync Admin...
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-slate-900/40 z-30 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 h-screen bg-white border-r border-slate-200 flex flex-col transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:shrink-0 lg:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between shrink-0">
          <Link href="/admin" className="flex items-center gap-2.5 min-w-0">
            {organization?.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={organization.logoUrl}
                alt={organization.name}
                className="w-10 h-10 rounded-xl border border-slate-200 bg-white object-contain p-0.5 shadow-sm shrink-0"
              />
            ) : (
              <Image
                src="/logo.png"
                alt="OfficeSync logo"
                width={40}
                height={40}
                className="w-10 h-10 rounded-xl border border-slate-200 bg-white object-contain p-0.5 shadow-sm shrink-0"
              />
            )}
            <div className="min-w-0">
              <div className="font-bold leading-tight text-sm text-slate-900 truncate">
                {organization?.name || "OfficeSync"}
              </div>
              <div className="text-[11px] font-medium text-blue-600 tracking-wide uppercase truncate">
                {organization?.code ? `${organization.code} • Admin` : "HR & Admin Console"}
              </div>
            </div>
          </Link>
          <button
            className="lg:hidden p-1.5 text-slate-500 hover:text-slate-700"
            onClick={() => setMobileOpen(false)}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/admin"
                ? pathname === "/admin"
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  active
                    ? "bg-blue-50 text-blue-700"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? "text-blue-600" : "text-slate-400"}`} />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 bg-slate-50/70 shrink-0 space-y-2.5">
          {memberships.length > 1 && (
            <div>
              <label className="flex items-center gap-1 text-[11px] font-semibold text-slate-500 uppercase mb-1">
                <Building2 className="w-3 h-3" />
                Workspace
              </label>
              <select
                disabled={switchingOrg}
                value={organization?.id || ""}
                onChange={(e) => handleSwitchOrganization(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800"
              >
                {memberships.map((m) => (
                  <option key={m.organizationId} value={m.organizationId}>
                    {m.name} ({m.code})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <div className="text-sm font-semibold text-slate-900 truncate">
              {user?.employee?.fullName || user?.email}
            </div>
            <div className="text-xs text-slate-500 truncate">
              {user?.employee?.designation?.title || user?.orgRole || user?.role}
            </div>
          </div>

          {user?.platformRole === "SUPER_ADMIN" && (
            <Link
              href="/super-admin"
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 hover:bg-blue-100 text-xs font-semibold transition-colors"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Super Admin Portal
            </Link>
          )}

          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 text-xs font-medium transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="min-h-16 py-2.5 bg-white border-b border-slate-200 px-4 sm:px-6 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 sm:gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-600 shrink-0"
              onClick={() => setMobileOpen(true)}
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-slate-900 truncate">{title}</h1>
              {subtitle && <p className="text-xs text-slate-500 truncate">{subtitle}</p>}
            </div>
          </div>
          {actions && (
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:shrink-0 sm:justify-end">
              {actions}
            </div>
          )}
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {subscription && (subscription.isExpired || subscription.isExpiringSoon) && (
            <div
              className={`mb-5 px-4 py-3 rounded-xl border flex items-center gap-3 text-xs sm:text-sm ${
                subscription.isExpired
                  ? "bg-rose-50 border-rose-200 text-rose-800"
                  : "bg-amber-50 border-amber-200 text-amber-800"
              }`}
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <div>
                {subscription.isExpired ? (
                  <>
                    <strong>Subscription expired</strong> ({subscription.planName}
                    {subscription.expiryDate ? ` on ${subscription.expiryDate}` : ""}). Existing records remain safe, but adding new employees is paused until renewed by platform support.
                  </>
                ) : (
                  <>
                    <strong>Subscription expiring soon</strong>: {subscription.planName} plan expires in{" "}
                    {subscription.daysUntilExpiry} day(s) ({subscription.expiryDate}).
                  </>
                )}
              </div>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
