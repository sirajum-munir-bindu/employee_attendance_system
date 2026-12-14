"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Pencil,
  PlusCircle,
  Trash2,
  X,
} from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch } from "@/lib/admin-client";

interface UiActionButtonRow {
  id: string;
  label: string;
  url: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

function normalizeWebsiteUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

export default function AdminUiActionsPage() {
  const [buttons, setButtons] = useState<UiActionButtonRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<UiActionButtonRow | null>(null);
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const loadButtons = useCallback(async () => {
    try {
      setError(null);
      setLoading(true);
      const res = await apiFetch<UiActionButtonRow[]>("/api/ui-actions?includeInactive=true");
      setButtons(res.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load UI action buttons");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadButtons();
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("new") === "1") {
        setModalError(null);
        setModalOpen(true);
        window.history.replaceState({}, "", "/admin/ui-actions");
      }
    }
  }, [loadButtons]);

  function openCreateModal() {
    setEditing(null);
    setLabel("");
    setUrl("");
    setSortOrder(String(buttons.length));
    setIsActive(true);
    setModalError(null);
    setModalOpen(true);
  }

  function openEditModal(row: UiActionButtonRow) {
    setEditing(row);
    setLabel(row.label);
    setUrl(row.url);
    setSortOrder(String(row.sortOrder));
    setIsActive(row.isActive);
    setModalError(null);
    setModalOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setModalError(null);
    setMessage(null);
    const normalizedUrl = normalizeWebsiteUrl(url);

    try {
      const payload = {
        label: label.trim(),
        url: normalizedUrl,
        sortOrder: Number(sortOrder) || 0,
        isActive,
      };
      if (editing) {
        await apiFetch(`/api/ui-actions/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        setMessage(`Updated button "${payload.label}".`);
      } else {
        await apiFetch("/api/ui-actions", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        setMessage(`Added "${payload.label}" to the mobile app UI.`);
      }
      setModalOpen(false);
      await loadButtons();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Failed to save UI action button");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(row: UiActionButtonRow) {
    setBusyId(row.id);
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/api/ui-actions/${row.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !row.isActive }),
      });
      await loadButtons();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update status");
    } finally {
      setBusyId(null);
    }
  }

  async function deleteButton(row: UiActionButtonRow) {
    if (!window.confirm(`Delete "${row.label}" from the mobile app UI?`)) return;
    setBusyId(row.id);
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/api/ui-actions/${row.id}`, { method: "DELETE" });
      setMessage(`Deleted "${row.label}".`);
      await loadButtons();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete button");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <AdminShell
      title="Mobile App UI Action Buttons"
      subtitle="Add custom buttons with website links that appear inside your organization's mobile app"
      actions={
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold cursor-pointer"
        >
          <PlusCircle className="w-4 h-4" />
          Add UI Action Button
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

      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading action buttons...</div>
        ) : buttons.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <div className="w-11 h-11 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
              <Globe className="w-5 h-5" />
            </div>
            <div className="font-semibold text-slate-900 text-sm">
              No custom UI action buttons yet
            </div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Add quick-launch buttons (like Company Portal, Payroll, HR Handbook, or Support Desk)
              so your employees can open them directly from the mobile app Home screen.
            </p>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              Add UI Action Button
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3 font-semibold">Button Name</th>
                  <th className="px-4 py-3 font-semibold">Website Link</th>
                  <th className="px-4 py-3 font-semibold">Order</th>
                  <th className="px-4 py-3 font-semibold">App Visibility</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {buttons.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 font-semibold text-xs">
                        <ExternalLink className="w-3.5 h-3.5" />
                        {row.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <a
                        href={row.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-600 hover:underline break-all"
                      >
                        {row.url}
                      </a>
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-slate-600">{row.sortOrder}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                          row.isActive
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-slate-100 text-slate-500 border-slate-200"
                        }`}
                      >
                        {row.isActive ? "VISIBLE" : "HIDDEN"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busyId === row.id}
                          onClick={() => toggleActive(row)}
                          title={row.isActive ? "Hide from app" : "Show in app"}
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer disabled:opacity-40"
                        >
                          {row.isActive ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === row.id}
                          onClick={() => openEditModal(row)}
                          title="Edit button"
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer disabled:opacity-40"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={busyId === row.id}
                          onClick={() => deleteButton(row)}
                          title="Delete button"
                          className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-40"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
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
            onSubmit={handleSubmit}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="font-semibold text-slate-900 text-sm">
                {editing ? "Edit UI Action Button" : "Add UI Action Button"}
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
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                  {modalError}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Button Name
                </label>
                <input
                  required
                  maxLength={40}
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. Company Portal, Payroll, HR Desk"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Website Link
                </label>
                <input
                  required
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://portal.company.com"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  Supports http:// or https:// website links.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 items-center">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Display Order
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={999}
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 pt-5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  Show in Mobile App
                </label>
              </div>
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
                {saving ? "Saving..." : editing ? "Save Changes" : "Add Button"}
              </button>
            </div>
          </form>
        </div>
      )}
    </AdminShell>
  );
}
