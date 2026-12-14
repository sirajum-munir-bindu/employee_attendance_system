"use client";

import React, { useEffect, useState } from "react";
import { SuperAdminShell } from "@/components/SuperAdminShell";
import { apiFetch } from "@/lib/admin-client";

interface PlatformSettings {
  platformName: string;
  supportEmail: string | null;
  defaultTrialDays: number;
  defaultMaxEmployees: number;
  expiryWarningDays: number;
  allowSelfRegistration: boolean;
}

interface AuditLogRow {
  id: string;
  action: string;
  entityType: string;
  createdAt: string;
  actor: { email: string } | null;
}

export default function SuperAdminSettingsPage() {
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ settings: PlatformSettings; auditLogs: AuditLogRow[] }>("/api/super-admin/settings")
      .then((res) => {
        setSettings(res.data.settings);
        setLogs(res.data.auditLogs);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load platform settings"));
  }, []);

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!settings) return;
    setError(null);
    setMessage(null);
    try {
      await apiFetch("/api/super-admin/settings", {
        method: "PATCH",
        body: JSON.stringify(settings),
      });
      setMessage("Platform settings updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save platform settings");
    }
  }

  return (
    <SuperAdminShell
      title="Platform Settings & Audit"
      subtitle="Configure SaaS defaults, expiry alert thresholds, and inspect platform audit events"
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <h2 className="font-semibold text-slate-900 mb-4">Platform Configuration</h2>
          {settings && (
            <form onSubmit={saveSettings} className="space-y-3">
              <div>
                <label className="block text-xs text-slate-600 mb-1">Platform Name</label>
                <input
                  required
                  value={settings.platformName}
                  onChange={(e) => setSettings({ ...settings, platformName: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Support Email</label>
                <input
                  type="email"
                  value={settings.supportEmail ?? ""}
                  onChange={(e) => setSettings({ ...settings, supportEmail: e.target.value })}
                  placeholder="support@officesync.com"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Trial Days</label>
                  <input
                    type="number"
                    min={1}
                    value={settings.defaultTrialDays}
                    onChange={(e) =>
                      setSettings({ ...settings, defaultTrialDays: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Default Emp Limit</label>
                  <input
                    type="number"
                    min={1}
                    value={settings.defaultMaxEmployees}
                    onChange={(e) =>
                      setSettings({ ...settings, defaultMaxEmployees: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Expiry Warn (days)</label>
                  <input
                    type="number"
                    min={1}
                    value={settings.expiryWarningDays}
                    onChange={(e) =>
                      setSettings({ ...settings, expiryWarningDays: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 pt-1">
                <input
                  type="checkbox"
                  checked={settings.allowSelfRegistration}
                  onChange={(e) =>
                    setSettings({ ...settings, allowSelfRegistration: e.target.checked })
                  }
                />
                Allow self-service organization signup (when enabled publicly)
              </label>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                Save Platform Settings
              </button>
            </form>
          )}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <h2 className="font-semibold text-slate-900 mb-4">Platform Audit Trail</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-left text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="pb-2 font-medium">Time</th>
                  <th className="pb-2 font-medium">Actor</th>
                  <th className="pb-2 font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2 font-mono text-slate-500">
                      {new Date(l.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2 text-slate-700">{l.actor?.email ?? "System"}</td>
                    <td className="py-2 font-semibold text-blue-700">{l.action}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </SuperAdminShell>
  );
}
