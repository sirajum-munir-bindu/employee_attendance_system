"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, Trash2, X } from "lucide-react";
import { apiFetch } from "@/lib/admin-client";

interface DeleteOrganizationModalProps {
  organization: { id: string; code: string; name: string } | null;
  onClose: () => void;
  onDeleted: () => void | Promise<void>;
}

/**
 * Confirmation modal requiring the Super Admin to type the organization's code
 * before permanently deleting the tenant organization and all its scoped data.
 */
export function DeleteOrganizationModal({
  organization,
  onClose,
  onDeleted,
}: DeleteOrganizationModalProps) {
  const [confirmCode, setConfirmCode] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setConfirmCode("");
    setDeleting(false);
    setError(null);
  }, [organization?.id]);

  if (!organization) return null;

  const isConfirmed =
    confirmCode.trim().toUpperCase() === organization.code.trim().toUpperCase();

  async function handleDelete(e: React.FormEvent) {
    e.preventDefault();
    if (!organization || !isConfirmed || deleting) return;
    setDeleting(true);
    setError(null);
    try {
      await apiFetch(`/api/super-admin/organizations/${organization.id}`, {
        method: "DELETE",
      });
      await onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete organization");
      setDeleting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-org-title"
    >
      <form
        onSubmit={handleDelete}
        className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5 text-rose-600">
            <div className="w-8 h-8 rounded-xl bg-rose-50 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <h2 id="delete-org-title" className="font-semibold text-slate-900 text-sm">
              Delete Organization
            </h2>
          </div>
          <button
            type="button"
            disabled={deleting}
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer disabled:opacity-40"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
              {error}
            </div>
          )}

          <p className="text-sm text-slate-700 leading-relaxed">
            You are about to permanently delete{" "}
            <span className="font-semibold text-slate-900">{organization.name}</span>{" "}
            <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
              {organization.code}
            </span>
            .
          </p>

          <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-100 text-xs text-rose-800 leading-relaxed">
            This cannot be undone. All employees, departments, shifts, rosters, attendance records,
            work reports, meetings, notices, and subscriptions belonging to this organization will
            be permanently removed.
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1.5">
              Type <span className="font-mono font-semibold text-slate-900">{organization.code}</span>{" "}
              to confirm
            </label>
            <input
              autoFocus
              required
              disabled={deleting}
              value={confirmCode}
              onChange={(e) => setConfirmCode(e.target.value)}
              placeholder={organization.code}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-rose-500/30 focus:border-rose-500"
            />
          </div>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={deleting}
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!isConfirmed || deleting}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-45"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {deleting ? "Deleting..." : "Delete Permanently"}
          </button>
        </div>
      </form>
    </div>
  );
}
