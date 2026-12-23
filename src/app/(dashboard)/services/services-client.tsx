"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Power,
  Trash2,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  formatDuration,
  formatPrice,
  type Service,
} from "@/lib/services";

type ModalState =
  | { mode: "closed" }
  | { mode: "create" }
  | { mode: "edit"; service: Service }
  | { mode: "delete"; service: Service };

type FormValues = {
  name: string;
  description: string;
  price: string;
  durationMinutes: string;
  isActive: boolean;
};

const emptyForm: FormValues = {
  name: "",
  description: "",
  price: "",
  durationMinutes: "30",
  isActive: true,
};

function toForm(service: Service): FormValues {
  return {
    name: service.name,
    description: service.description ?? "",
    price: service.price === 0 ? "0" : String(service.price),
    durationMinutes: String(service.duration_minutes),
    isActive: service.is_active ?? true,
  };
}

export function ServicesClient({
  clinicId,
  clinicName,
  initialServices,
  loadError,
}: {
  clinicId: string | null;
  clinicName: string | null;
  initialServices: Service[];
  loadError: string | null;
}) {
  const [services, setServices] = useState<Service[]>(initialServices);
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
    if (!query) return services;
    return services.filter(
      (service) =>
        service.name.toLowerCase().includes(query) ||
        (service.description ?? "").toLowerCase().includes(query)
    );
  }, [services, search]);

  function openCreate() {
    setForm(emptyForm);
    setFormError("");
    setModal({ mode: "create" });
  }

  function openEdit(service: Service) {
    setForm(toForm(service));
    setFormError("");
    setModal({ mode: "edit", service });
  }

  async function refresh() {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("services")
      .select("id, name, description, duration_minutes, price, is_active")
      .order("created_at", { ascending: false });
    if (!error && data) {
      setServices(
        data.map((row) => ({
          id: row.id,
          name: row.name,
          description: row.description ?? null,
          duration_minutes: row.duration_minutes,
          price: Number(row.price),
          is_active: row.is_active ?? true,
        }))
      );
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");

    const name = form.name.trim();
    const price = Number(form.price);
    const duration = Number(form.durationMinutes);

    if (!name) {
      setFormError("Service name is required.");
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      setFormError("Price must be zero or more.");
      return;
    }
    if (!Number.isInteger(duration) || duration <= 0) {
      setFormError("Duration must be a whole number of minutes above zero.");
      return;
    }

    setSaving(true);
    const supabase = createClient();
    const payload = {
      name,
      description: form.description.trim() || null,
      price,
      duration_minutes: duration,
      is_active: form.isActive,
      ...(modal.mode === "create" && clinicId ? { clinic_id: clinicId } : {}),
    };

    const { error } =
      modal.mode === "edit"
        ? await supabase
            .from("services")
            .update(payload)
            .eq("id", (modal as { service: Service }).service.id)
        : await supabase.from("services").insert(payload);

    setSaving(false);

    if (error) {
      setFormError(`Saving failed: ${error.message}`);
      return;
    }

    setModal({ mode: "closed" });
    setNotice({
      type: "ok",
      text: modal.mode === "edit" ? "Service updated." : "Service created.",
    });
    await refresh();
  }

  async function handleToggleActive(service: Service) {
    const nextValue = !(service.is_active ?? true);
    const supabase = createClient();
    const { error } = await supabase
      .from("services")
      .update({ is_active: nextValue })
      .eq("id", service.id);
    if (error) {
      setNotice({ type: "err", text: `Could not change status: ${error.message}` });
      return;
    }
    setServices((current) =>
      current.map((item) =>
        item.id === service.id ? { ...item, is_active: nextValue } : item
      )
    );
    setNotice({
      type: "ok",
      text: nextValue ? "Service activated." : "Service deactivated.",
    });
  }

  async function handleDelete() {
    if (modal.mode !== "delete") return;
    setSaving(true);
    const supabase = createClient();
    const { error } = await supabase
      .from("services")
      .delete()
      .eq("id", modal.service.id);
    setSaving(false);
    if (error) {
      setNotice({ type: "err", text: `Delete failed: ${error.message}` });
      setModal({ mode: "closed" });
      return;
    }
    setModal({ mode: "closed" });
    setNotice({ type: "ok", text: "Service deleted." });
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
            Services
          </h1>
          <p className="mt-1 text-sm text-neutral-500">
            {clinicName
              ? `Treatments offered by ${clinicName}.`
              : "Manage the treatments your clinic offers."}
          </p>
        </div>
        {clinicId && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-700"
          >
            <Plus className="h-4 w-4" />
            Add service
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
            Could not load services: {loadError}. If the message mentions
            &quot;is_active&quot;, run migration{" "}
            <code>supabase/migrations/0003_services_is_active.sql</code> in the
            Supabase SQL editor.
          </span>
        </div>
      )}

      {!clinicId ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-neutral-200 bg-neutral-50 px-6 py-16 text-center">
          <Sparkles className="h-8 w-8 text-neutral-300" />
          <p className="text-sm font-medium text-neutral-600">
            Set up your clinic profile first
          </p>
          <p className="max-w-sm text-xs text-neutral-400">
            Services belong to a clinic, so create your clinic profile before
            adding treatments.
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
              placeholder="Search services by name or description"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>

          {filtered.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-neutral-200 bg-neutral-50 px-6 py-16 text-center">
              <Sparkles className="h-8 w-8 text-neutral-300" />
              <p className="text-sm font-medium text-neutral-600">
                {search.trim()
                  ? "No services match your search"
                  : "No services yet"}
              </p>
              <p className="max-w-sm text-xs text-neutral-400">
                {search.trim()
                  ? "Try a different keyword."
                  : "Add your first treatment so it can be booked later."}
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-neutral-200 bg-white">
              {/* Table on desktop */}
              <table className="hidden w-full text-left text-sm md:table">
                <thead>
                  <tr className="border-b border-neutral-100 text-xs uppercase tracking-wide text-neutral-400">
                    <th className="px-5 py-3 font-medium">Service</th>
                    <th className="px-5 py-3 font-medium">Price</th>
                    <th className="px-5 py-3 font-medium">Duration</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((service) => (
                    <tr
                      key={service.id}
                      className="border-b border-neutral-50 last:border-0"
                    >
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-neutral-900">
                          {service.name}
                        </p>
                        {service.description && (
                          <p className="mt-0.5 max-w-md truncate text-xs text-neutral-400">
                            {service.description}
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-neutral-600">
                        {formatPrice(service.price)}
                      </td>
                      <td className="px-5 py-3.5 text-neutral-600">
                        {formatDuration(service.duration_minutes)}
                      </td>
                      <td className="px-5 py-3.5">
                        <StatusBadge active={service.is_active ?? true} />
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => handleToggleActive(service)}
                            aria-label={
                              service.is_active
                                ? `Deactivate ${service.name}`
                                : `Activate ${service.name}`
                            }
                            className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
                          >
                            <Power className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(service)}
                            aria-label={`Edit ${service.name}`}
                            className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setModal({ mode: "delete", service })}
                            aria-label={`Delete ${service.name}`}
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
                {filtered.map((service) => (
                  <li key={service.id} className="space-y-2 px-5 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium text-neutral-900">
                          {service.name}
                        </p>
                        {service.description && (
                          <p className="mt-0.5 text-xs text-neutral-400">
                            {service.description}
                          </p>
                        )}
                      </div>
                      <StatusBadge active={service.is_active ?? true} />
                    </div>
                    <p className="text-xs text-neutral-500">
                      {formatPrice(service.price)} ·{" "}
                      {formatDuration(service.duration_minutes)}
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setModal({ mode: "delete", service })
                        }
                        className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(service)}
                        className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleActive(service)}
                        className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
                      >
                        {service.is_active ? "Deactivate" : "Activate"}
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
                {modal.mode === "create" ? "Add service" : "Edit service"}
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
                <label className={labelClass} htmlFor="serviceName">
                  Service name <span className="text-red-500">*</span>
                </label>
                <input
                  id="serviceName"
                  className={inputClass}
                  value={form.name}
                  onChange={(event) =>
                    setForm({ ...form, name: event.target.value })
                  }
                  placeholder="e.g. Dental Checkup"
                />
              </div>
              <div className="space-y-1.5">
                <label className={labelClass} htmlFor="serviceDescription">
                  Description
                </label>
                <textarea
                  id="serviceDescription"
                  className={`${inputClass} min-h-20 resize-y`}
                  value={form.description}
                  onChange={(event) =>
                    setForm({ ...form, description: event.target.value })
                  }
                  placeholder="What the treatment includes."
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className={labelClass} htmlFor="servicePrice">
                    Price (₱)
                  </label>
                  <input
                    id="servicePrice"
                    type="number"
                    min="0"
                    step="0.01"
                    className={inputClass}
                    value={form.price}
                    onChange={(event) =>
                      setForm({ ...form, price: event.target.value })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <label className={labelClass} htmlFor="serviceDuration">
                    Duration (minutes)
                  </label>
                  <input
                    id="serviceDuration"
                    type="number"
                    min="1"
                    step="1"
                    className={inputClass}
                    value={form.durationMinutes}
                    onChange={(event) =>
                      setForm({ ...form, durationMinutes: event.target.value })
                    }
                  />
                </div>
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
                  {modal.mode === "create" ? "Create service" : "Save changes"}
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
              Delete service?
            </h2>
            <p className="mt-1 text-sm text-neutral-500">
              &quot;{modal.service.name}&quot; will be removed permanently.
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
