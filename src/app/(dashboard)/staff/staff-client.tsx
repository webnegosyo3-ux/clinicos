"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  Power,
  Search,
  Trash2,
  UserCog,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Staff } from "@/lib/staff";

type ModalState =
  | { mode: "closed" }
  | { mode: "create" }
  | { mode: "edit"; staff: Staff }
  | { mode: "delete"; staff: Staff };

type FormValues = {
  fullName: string;
  role: string;
  isActive: boolean;
};

const emptyForm: FormValues = {
  fullName: "",
  role: "",
  isActive: true,
};

function toForm(staff: Staff): FormValues {
  return {
    fullName: staff.full_name,
    role: staff.role ?? "",
    isActive: staff.is_active,
  };
}

export function StaffClient({
  clinicId,
  clinicName,
  initialStaff,
  loadError,
}: {
  clinicId: string | null;
  clinicName: string | null;
  initialStaff: Staff[];
  loadError: string | null;
}) {
  const [staff, setStaff] = useState<Staff[]>(initialStaff);
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState<ModalState>({ mode: "closed" });
  const [form, setForm] = useState<FormValues>(emptyForm);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return staff;
    return staff.filter(
      (member) =>
        member.full_name.toLowerCase().includes(query) ||
        (member.role ?? "").toLowerCase().includes(query)
    );
  }, [staff, search]);

  function openCreate() {
    setForm(emptyForm);
    setFormError("");
    setModal({ mode: "create" });
  }

  function openEdit(member: Staff) {
    setForm(toForm(member));
    setFormError("");
    setModal({ mode: "edit", staff: member });
  }

  async function refresh() {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("staff")
      .select("id, full_name, role, is_active")
      .order("created_at", { ascending: false });
    if (!error && data) {
      setStaff(
        data.map((row) => ({
          id: row.id,
          full_name: row.full_name,
          role: row.role ?? null,
          is_active: row.is_active,
        }))
      );
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");

    const fullName = form.fullName.trim();
    if (!fullName) {
      setFormError("Staff name is required.");
      return;
    }

    setSaving(true);
    const supabase = createClient();
    const payload = {
      full_name: fullName,
      role: form.role.trim() || null,
      is_active: form.isActive,
      ...(modal.mode === "create" && clinicId ? { clinic_id: clinicId } : {}),
    };

    const { error } =
      modal.mode === "edit"
        ? await supabase
            .from("staff")
            .update(payload)
            .eq("id", (modal as { staff: Staff }).staff.id)
        : await supabase.from("staff").insert(payload);

    setSaving(false);

    if (error) {
      setFormError(`Saving failed: ${error.message}`);
      return;
    }

    setModal({ mode: "closed" });
    setNotice({
      type: "ok",
      text: modal.mode === "edit" ? "Staff updated." : "Staff added.",
    });
    await refresh();
  }

  async function handleToggleActive(member: Staff) {
    const nextValue = !member.is_active;
    const supabase = createClient();
    const { error } = await supabase
      .from("staff")
      .update({ is_active: nextValue })
      .eq("id", member.id);
    if (error) {
      setNotice({ type: "err", text: `Could not change status: ${error.message}` });
      return;
    }
    setStaff((current) =>
      current.map((item) =>
        item.id === member.id ? { ...item, is_active: nextValue } : item
      )
    );
    setNotice({
      type: "ok",
      text: nextValue ? "Staff activated." : "Staff deactivated.",
    });
  }

  async function handleDelete() {
    if (modal.mode !== "delete") return;
    setSaving(true);
    const supabase = createClient();
    const { error } = await supabase
      .from("staff")
      .delete()
      .eq("id", modal.staff.id);
    setSaving(false);
    if (error) {
      setNotice({
        type: "err",
        text: `Delete failed: ${error.message}`,
      });
      setModal({ mode: "closed" });
      return;
    }
    setModal({ mode: "closed" });
    setNotice({ type: "ok", text: "Staff removed." });
    await refresh();
  }

  const inputClass =
    "w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-400 focus:outline-none";
  const labelClass = "text-sm font-medium text-neutral-700";

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">
            Staff
          </h1>
          <p className="mt-1 text-sm text-neutral-500">
            {clinicName
              ? `Team members who take appointments at ${clinicName}.`
              : "Manage the staff who take appointments."}
          </p>
        </div>
        {clinicId && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-700"
          >
            <Plus className="h-4 w-4" />
            Add staff
          </button>
        )}
      </div>

      {notice && (
        <div
          className={`flex items-center gap-2 rounded-lg border px-4 py-3 text-sm ${
            notice.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-red-200 bg-red-50 text-red-700"
          }`}
        >
          {notice.type === "ok" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          {notice.text}
        </div>
      )}

      {loadError && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Could not load staff: {loadError}. If the message mentions
            &quot;staff&quot;, run migration{" "}
            <code>supabase/migrations/0009_staff.sql</code> in the Supabase SQL
            editor.
          </span>
        </div>
      )}

      {!clinicId ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-neutral-200 bg-neutral-50 px-6 py-16 text-center">
          <UserCog className="h-8 w-8 text-neutral-300" />
          <p className="text-sm font-medium text-neutral-600">
            Set up your clinic profile first
          </p>
          <p className="max-w-sm text-xs text-neutral-400">
            Staff belong to a clinic, so create your clinic profile before
            adding team members.
          </p>
          <Link
            href="/clinic-profile"
            className="text-xs font-medium text-neutral-700 underline"
          >
            Go to Clinic Profile
          </Link>
        </div>
      ) : (
        <>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
            <input
              className={`${inputClass} pl-9`}
              placeholder="Search staff by name or role"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>

          {filtered.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-neutral-200 bg-neutral-50 px-6 py-16 text-center">
              <UserCog className="h-8 w-8 text-neutral-300" />
              <p className="text-sm font-medium text-neutral-600">
                {search.trim() ? "No staff match your search" : "No staff yet"}
              </p>
              <p className="max-w-sm text-xs text-neutral-400">
                {search.trim()
                  ? "Try a different keyword."
                  : "Add your first team member so appointments can be assigned."}
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-neutral-200 bg-white">
              {/* Table on desktop */}
              <table className="hidden w-full text-left text-sm md:table">
                <thead>
                  <tr className="border-b border-neutral-100 text-xs uppercase tracking-wide text-neutral-400">
                    <th className="px-5 py-3 font-medium">Staff</th>
                    <th className="px-5 py-3 font-medium">Role</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((member) => (
                    <tr
                      key={member.id}
                      className="border-b border-neutral-50 last:border-0"
                    >
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-neutral-900">
                          {member.full_name}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-neutral-600">
                        {member.role || "—"}
                      </td>
                      <td className="px-5 py-3.5">
                        <StatusBadge active={member.is_active} />
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => handleToggleActive(member)}
                            aria-label={
                              member.is_active
                                ? `Deactivate ${member.full_name}`
                                : `Activate ${member.full_name}`
                            }
                            className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
                          >
                            <Power className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(member)}
                            aria-label={`Edit ${member.full_name}`}
                            className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setModal({ mode: "delete", staff: member })}
                            aria-label={`Delete ${member.full_name}`}
                            className="rounded-md p-1.5 text-neutral-500 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Cards on mobile */}
              <ul className="divide-y divide-neutral-100 md:hidden">
                {filtered.map((member) => (
                  <li key={member.id} className="space-y-2 px-5 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium text-neutral-900">
                          {member.full_name}
                        </p>
                        {member.role && (
                          <p className="mt-0.5 text-xs text-neutral-400">
                            {member.role}
                          </p>
                        )}
                      </div>
                      <StatusBadge active={member.is_active} />
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setModal({ mode: "delete", staff: member })}
                        className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(member)}
                        className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleActive(member)}
                        className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
                      >
                        {member.is_active ? "Deactivate" : "Activate"}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {/* Create / edit modal */}
      {(modal.mode === "create" || modal.mode === "edit") && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <div
            className="absolute inset-0 bg-neutral-900/30"
            onClick={() => setModal({ mode: "closed" })}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-md rounded-xl border border-neutral-200 bg-white p-5 shadow-lg sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-neutral-900">
                {modal.mode === "create" ? "Add staff" : "Edit staff"}
              </h2>
              <button
                type="button"
                onClick={() => setModal({ mode: "closed" })}
                aria-label="Close"
                className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              {formError && (
                <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}
              <div className="space-y-1.5">
                <label className={labelClass} htmlFor="staffName">
                  Full name <span className="text-red-500">*</span>
                </label>
                <input
                  id="staffName"
                  className={inputClass}
                  value={form.fullName}
                  onChange={(event) =>
                    setForm({ ...form, fullName: event.target.value })
                  }
                  placeholder="e.g. Maria Santos"
                />
              </div>
              <div className="space-y-1.5">
                <label className={labelClass} htmlFor="staffRole">
                  Role
                </label>
                <input
                  id="staffRole"
                  className={inputClass}
                  value={form.role}
                  onChange={(event) =>
                    setForm({ ...form, role: event.target.value })
                  }
                  placeholder="e.g. Stylist, Therapist"
                />
              </div>
              <label className="flex items-center gap-2 text-sm text-neutral-600">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-neutral-300"
                  checked={form.isActive}
                  onChange={(event) =>
                    setForm({ ...form, isActive: event.target.checked })
                  }
                />
                Active (available for booking)
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModal({ mode: "closed" })}
                  className="rounded-lg border border-neutral-200 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  {modal.mode === "create" ? "Add staff" : "Save changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete confirmation modal */}
      {modal.mode === "delete" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <div
            className="absolute inset-0 bg-neutral-900/30"
            onClick={() => setModal({ mode: "closed" })}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-sm rounded-xl border border-neutral-200 bg-white p-5 shadow-lg sm:p-6">
            <h2 className="text-sm font-semibold text-neutral-900">
              Remove staff?
            </h2>
            <p className="mt-1 text-sm text-neutral-500">
              &quot;{modal.staff.full_name}&quot; will be removed permanently.
              Bookings already assigned to them must be reassigned first.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModal({ mode: "closed" })}
                className="rounded-lg border border-neutral-200 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StatusBadge({ active }: { active: boolean }) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
        active
          ? "bg-emerald-50 text-emerald-600"
          : "bg-neutral-100 text-neutral-500"
      }`}
    >
      {active ? "Active" : "Inactive"}
    </span>
  );
}
