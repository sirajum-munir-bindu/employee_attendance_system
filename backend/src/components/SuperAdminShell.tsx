"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Building2,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Menu,
  PlusCircle,
  Settings,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/admin-client";

interface CurrentUser {
  id: string;
  email: string;
  platformRole: "SUPER_ADMIN" | "USER";
}

const navItems = [
  { href: "/super-admin", label: "Overview", icon: LayoutDashboard },
  { href: "/super-admin/organizations", label: "Organizations", icon: Building2 },
  { href: "/super-admin/organizations/create", label: "New Organization", icon: PlusCircle },
  { href: "/super-admin/subscriptions", label: "Subscriptions & Plans", icon: CreditCard },
  { href: "/super-admin/admins", label: "Super Admins", icon: ShieldCheck },
  { href: "/super-admin/users", label: "Platform Users", icon: Users },
  { href: "/super-admin/settings", label: "Platform Settings", icon: Settings },
];

export function SuperAdminShell({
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
  const [loading, setLoading] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    let active = true;
    apiFetch<{ user: CurrentUser }>("/api/auth/me")
      .then((res) => {
        if (!active) return;
        if (res.data.user.platformRole !== "SUPER_ADMIN") {
          router.replace("/login?reason=admin_required");
          return;
        }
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

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="flex items-center gap-3 text-slate-600 text-sm font-medium">
          <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
          Loading Super Admin Console...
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
          <Link href="/super-admin" className="flex items-center gap-2.5">
            <Image
              src="/logo.png"
              alt="OfficeSync logo"
              width={40}
              height={40}
              className="w-10 h-10 rounded-xl border border-slate-200 bg-white object-contain p-0.5 shadow-sm shrink-0"
            />
            <div>
              <div className="font-bold leading-tight text-base">
                <span className="text-[#0A2458]">Office</span>
                <span className="text-blue-600">Sync</span>
              </div>
              <div className="text-[11px] font-semibold text-blue-600 tracking-wide uppercase flex items-center gap-1">
                <ShieldCheck className="w-3 h-3" />
                Super Admin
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
              item.href === "/super-admin"
                ? pathname === "/super-admin"
                : item.href === "/super-admin/organizations"
                  ? pathname === "/super-admin/organizations" ||
                    (pathname.startsWith("/super-admin/organizations/") &&
                      pathname !== "/super-admin/organizations/create")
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

        <div className="p-4 border-t border-slate-200 bg-slate-50/70 shrink-0">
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

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
