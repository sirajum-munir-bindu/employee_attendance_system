"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Megaphone, Pencil, Pin, Plus, Search, Trash2 } from "lucide-react";
import { AdminShell } from "@/components/AdminShell";
import { apiFetch } from "@/lib/admin-client";

interface NoticeRecord {
  id: string;
  title: string;
  content: string;
  priority: "NORMAL" | "IMPORTANT" | "URGENT";
  isPinned: boolean;
  createdAt: string;
  updatedAt: string;
  authorName: string;
}

function getPriorityStyle(priority: string): string {
  if (priority === "URGENT") return "bg-rose-50 text-rose-700 border-rose-200";
  if (priority === "IMPORTANT") return "bg-amber-50 text-amber-700 border-amber-200";
  return "bg-blue-50 text-blue-700 border-blue-200";
}

export default function AdminNoticesPage() {
  const [notices, setNotices] = useState<NoticeRecord[]>([]);
  const [search, setSearch] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    title: "",
    content: "",
    priority: "NORMAL" as "NORMAL" | "IMPORTANT" | "URGENT",
    isPinned: false,
  });

  const loadNotices = useCallback(async () => {
    try {
      setError(null);
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (priorityFilter) params.set("priority", priorityFilter);
      const res = await apiFetch<NoticeRecord[]>(`/api/notices?${params.toString()}`);
      setNotices(res.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load notices");
    }
  }, [search, priorityFilter]);

  useEffect(() => {
    loadNotices();
  }, [loadNotices]);

  function openCreate() {
    setEditingId(null);
    setForm({ title: "", content: "", priority: "NORMAL", isPinned: false });
    setModalOpen(true);
  }

  function openEdit(n: NoticeRecord) {
    setEditingId(n.id);
    setForm({
      title: n.title,
      content: n.content,
      priority: n.priority,
      isPinned: n.isPinned,
    });
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setSaving(true);
    try {
      if (editingId) {
        await apiFetch(`/api/notices/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify(form),
        });
        setMessage("Notice updated successfully.");
      } else {
        await apiFetch("/api/notices", {
          method: "POST",
          body: JSON.stringify(form),
        });
        setMessage("Notice published and sent to all employees.");
      }
      setModalOpen(false);
      await loadNotices();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save notice");
    } finally {
      setSaving(false);
    }
  }

  async function togglePin(n: NoticeRecord) {
    try {
      await apiFetch(`/api/notices/${n.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isPinned: !n.isPinned }),
      });
      await loadNotices();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update pin status");
    }
  }

  async function handleDelete(n: NoticeRecord) {
    if (!window.confirm(`Delete notice "${n.title}"?`)) return;
    try {
      await apiFetch(`/api/notices/${n.id}`, { method: "DELETE" });
      await loadNotices();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete notice");
    }
  }

  return (
    <AdminShell
      title="Company Notices"
      subtitle="Publish announcements and alerts visible to all employees"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Post Notice
          </button>
        </div>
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

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 mb-5 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
        <div className="sm:col-span-2">
          <label className="block text-xs text-slate-500 mb-1">Search Notices</label>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by title or notice text..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Priority</label>
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
          >
            <option value="">All Priorities</option>
            <option value="NORMAL">NORMAL</option>
            <option value="IMPORTANT">IMPORTANT</option>
            <option value="URGENT">URGENT</option>
          </select>
        </div>
      </div>

      {/* Notices Feed */}
      <div className="space-y-3">
        {notices.map((n) => (
          <div
            key={n.id}
            className={`bg-white rounded-2xl border p-5 shadow-xs ${
              n.isPinned ? "border-blue-300 ring-1 ring-blue-100" : "border-slate-200"
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <Megaphone className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-bold text-slate-900 text-base">{n.title}</h3>
                    {n.isPinned && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-semibold">
                        <Pin className="w-3 h-3" />
                        Pinned
                      </span>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold ${getPriorityStyle(
                        n.priority,
                      )}`}
                    >
                      {n.priority}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    Posted by {n.authorName} • {new Date(n.createdAt).toLocaleString()}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => togglePin(n)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Pin className="w-3.5 h-3.5" />
                  {n.isPinned ? "Unpin" : "Pin"}
                </button>
                <button
                  onClick={() => openEdit(n)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Edit
                </button>
                <button
                  onClick={() => handleDelete(n)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 text-xs font-medium text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              </div>
            </div>

            <p className="pt-3 text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
              {n.content}
            </p>
          </div>
        ))}

        {notices.length === 0 && (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
            No notices posted yet. Click{" "}
            <span className="font-semibold text-blue-600">+ Post Notice</span> to send an
            announcement to all employees.
          </div>
        )}
      </div>

      {/* Create / Edit Notice Modal */}
      {modalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <h2 className="text-lg font-bold text-slate-900 mb-4">
              {editingId ? "Edit Notice" : "Post Notice for All Employees"}
            </h2>
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Notice Title
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={160}
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="e.g. Office Schedule Update"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Priority</label>
                  <select
                    value={form.priority}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        priority: e.target.value as "NORMAL" | "IMPORTANT" | "URGENT",
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="NORMAL">Normal</option>
                    <option value="IMPORTANT">Important</option>
                    <option value="URGENT">Urgent</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 pt-4 sm:pt-5 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isPinned}
                    onChange={(e) => setForm({ ...form, isPinned: e.target.checked })}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  Pin notice to top
                </label>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Notice Message
                </label>
                <textarea
                  required
                  minLength={3}
                  maxLength={4000}
                  rows={5}
                  value={form.content}
                  onChange={(e) => setForm({ ...form, content: e.target.value })}
                  placeholder="Write the full announcement for employees..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {saving ? "Publishing..." : editingId ? "Save Changes" : "Publish Notice"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
