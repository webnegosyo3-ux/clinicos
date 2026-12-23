"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  Loader2,
  Mail,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  customerSelect,
  formatCreatedDate,
  mapCustomer,
  PAGE_SIZE,
  type Customer,
  type CustomerRow,
} from "@/lib/customers";

type ModalState =
  | { mode: "closed" }
  | { mode: "create" }
  | { mode: "edit"; customer: Customer }
  | { mode: "view"; customer: Customer }
  | { mode: "delete"; customer: Customer };

type FormValues = {
  fullName: string;
  phone: string;
  email: string;
  smsConsent: boolean;
  emailConsent: boolean;
};

const emptyForm: FormValues = {
  fullName: "",
  phone: "",
  email: "",
  smsConsent: false,
  emailConsent: false,
};

function toForm(customer: Customer): FormValues {
  return {
    fullName: customer.full_name,
    phone: customer.phone ?? "",
    email: customer.email ?? "",
    smsConsent: customer.sms_consent,
    emailConsent: customer.email_consent,
  };
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^[+\d][\d\s()\-+]*$/;

export function CustomersClient({
  clinicId,
  clinicName,
  initialCustomers,
  loadError,
}: {
  clinicId: string | null;
  clinicName: string | null;
  initialCustomers: Customer[];
  loadError: string | null;
}) {
  const [customers, setCustomers] = useState<Customer[]>(initialCustomers);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState<ModalState>({ mode: "closed" });
  const [form, setForm] = useState<FormValues>(emptyForm);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return customers;
    return customers.filter(
      (customer) =>
        customer.full_name.toLowerCase().includes(query) ||
        (customer.phone ?? "").toLowerCase().includes(query) ||
        (customer.email ?? "").toLowerCase().includes(query)
    );
  }, [customers, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageItems = filtered.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  function openCreate() {
    setForm(emptyForm);
    setFormError("");
    setModal({ mode: "create" });
  }

  function openEdit(customer: Customer) {
    setForm(toForm(customer));
    setFormError("");
    setModal({ mode: "edit", customer });
  }

  async function refresh() {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("customers")
      .select(customerSelect())
      .order("created_at", { ascending: false });
    if (!error && data) {
      setCustomers(
        (data as unknown as CustomerRow[]).map(mapCustomer)
      );
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");

    const fullName = form.fullName.trim();
    const phone = form.phone.trim();
    const email = form.email.trim().toLowerCase();

    if (!fullName) {
      setFormError("Full name is required.");
      return;
    }
    if (email && !EMAIL_PATTERN.test(email)) {
      setFormError("Email address does not look valid.");
      return;
    }
    if (phone && !PHONE_PATTERN.test(phone)) {
      setFormError(
        "Phone number may only contain digits, spaces, and + ( ) -"
      );
      return;
    }

    setSaving(true);
    const supabase = createClient();
    const payload = {
      full_name: fullName,
      phone: phone || null,
      email: email || null,
      sms_consent: form.smsConsent,
      email_consent: form.emailConsent,
      ...(modal.mode === "create" && clinicId ? { clinic_id: clinicId } : {}),
    };

    const { error } =
      modal.mode === "edit"
        ? await supabase
            .from("customers")
            .update(payload)
            .eq("id", (modal as { customer: Customer }).customer.id)
        : await supabase.from("customers").insert(payload);

    setSaving(false);

    if (error) {
      setFormError(`Saving failed: ${error.message}`);
      return;
    }

    setModal({ mode: "closed" });
    setNotice({
      type: "ok",
      text: modal.mode === "edit" ? "Customer updated." : "Customer added.",
    });
    await refresh();
  }

  async function handleDelete() {
    if (modal.mode !== "delete") return;
    setSaving(true);
    const supabase = createClient();
    const { error } = await supabase
      .from("customers")
      .delete()
      .eq("id", modal.customer.id);
    setSaving(false);
    if (error) {
      setNotice({ type: "err", text: `Delete failed: ${error.message}` });
      setModal({ mode: "closed" });
      return;
    }
    setModal({ mode: "closed" });
    setNotice({ type: "ok", text: "Customer deleted." });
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
            Customers
          </h1>
          <p className="mt-1 text-sm text-neutral-500">
            {clinicName
              ? `People served by ${clinicName}.`
              : "View and manage patient records."}
          </p>
        </div>
        {clinicId && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-700"
          >
            <Plus className="h-4 w-4" />
            Add customer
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
            Could not load customers: {loadError}. If the message mentions
            &quot;sms_consent&quot;, run migration{" "}
            <code>supabase/migrations/0004_customers_consent_uniqueness.sql</code>{" "}
            in the Supabase SQL editor.
          </span>
        </div>
      )}

      {!clinicId ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-neutral-200 bg-neutral-50 px-6 py-16 text-center">
          <Users className="h-8 w-8 text-neutral-300" />
          <p className="text-sm font-medium text-neutral-600">
            Set up your clinic profile first
          </p>
          <p className="max-w-sm text-xs text-neutral-400">
            Customers belong to a clinic, so create your clinic profile before
            adding people.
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
              placeholder="Search by name, phone, or email"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
          </div>

          {filtered.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-neutral-200 bg-neutral-50 px-6 py-16 text-center">
              <Users className="h-8 w-8 text-neutral-300" />
              <p className="text-sm font-medium text-neutral-600">
                {search.trim()
                  ? "No customers match your search"
                  : "No customers yet"}
              </p>
              <p className="max-w-sm text-xs text-neutral-400">
                {search.trim()
                  ? "Try a different name, phone number, or email."
                  : "Add your first customer to keep their contact details in one place."}
              </p>
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-neutral-200 bg-white">
                {/* Table on desktop */}
                <table className="hidden w-full text-left text-sm md:table">
                  <thead>
                    <tr className="border-b border-neutral-100 text-xs uppercase tracking-wide text-neutral-400">
                      <th className="px-5 py-3 font-medium">Customer</th>
                      <th className="px-5 py-3 font-medium">Contact</th>
                      <th className="px-5 py-3 font-medium">Consent</th>
                      <th className="px-5 py-3 font-medium">Created</th>
                      <th className="px-5 py-3 font-medium text-right">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageItems.map((customer) => (
                      <tr
                        key={customer.id}
                        className="border-b border-neutral-50 last:border-0"
                      >
                        <td className="px-5 py-3.5 font-medium text-neutral-900">
                          {customer.full_name}
                        </td>
                        <td className="px-5 py-3.5 text-neutral-600">
                          {customer.phone ?? customer.email ?? (
                            <span className="text-neutral-400">No contact</span>
                          )}
                          {customer.phone && customer.email && (
                            <p className="mt-0.5 text-xs text-neutral-400">
                              {customer.email}
                            </p>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-xs text-neutral-500">
                          <ConsentBadge
                            label="Email"
                            enabled={customer.email_consent}
                          />
                          <span className="mx-1" />
                          <ConsentBadge
                            label="SMS"
                            enabled={customer.sms_consent}
                          />
                        </td>
                        <td className="px-5 py-3.5 text-neutral-600">
                          {formatCreatedDate(customer.created_at)}
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setModal({ mode: "view", customer })
                              }
                              aria-label={`View ${customer.full_name}`}
                              className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
                            >
                              <Eye className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEdit(customer)}
                              aria-label={`Edit ${customer.full_name}`}
                              className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setModal({ mode: "delete", customer })
                              }
                              aria-label={`Delete ${customer.full_name}`}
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
                  {pageItems.map((customer) => (
                    <li key={customer.id} className="space-y-2 px-5 py-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-medium text-neutral-900">
                            {customer.full_name}
                          </p>
                          {customer.phone && (
                            <p className="mt-0.5 flex items-center gap-1 text-xs text-neutral-500">
                              <Phone className="h-3 w-3" /> {customer.phone}
                            </p>
                          )}
                          {customer.email && (
                            <p className="mt-0.5 flex items-center gap-1 text-xs text-neutral-500">
                              <Mail className="h-3 w-3" /> {customer.email}
                            </p>
                          )}
                        </div>
                        <ConsentBadge
                          label="SMS"
                          enabled={customer.sms_consent}
                        />
                      </div>
                      <p className="text-xs text-neutral-400">
                        Added {formatCreatedDate(customer.created_at)} · Email
                        marketing:{" "}
                        {customer.email_consent ? "opted in" : "no"}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setModal({ mode: "view", customer })}
                          className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
                        >
                          View
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(customer)}
                          className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setModal({ mode: "delete", customer })
                          }
                          className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                        >
                          Delete
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-between text-sm text-neutral-500">
                  <span>
                    Page {currentPage} of {totalPages} · {filtered.length}{" "}
                    customer{filtered.length === 1 ? "" : "s"}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={currentPage <= 1}
                      onClick={() => setPage(currentPage - 1)}
                      className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 px-3 py-1.5 text-neutral-700 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ChevronLeft className="h-4 w-4" /> Previous
                    </button>
                    <button
                      type="button"
                      disabled={currentPage >= totalPages}
                      onClick={() => setPage(currentPage + 1)}
                      className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 px-3 py-1.5 text-neutral-700 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Next <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}

      {/* View modal */}
      {modal.mode === "view" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <div
            className="absolute inset-0 bg-neutral-900/30"
            onClick={() => setModal({ mode: "closed" })}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-md rounded-xl border border-neutral-200 bg-white p-5 shadow-lg sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-neutral-900">
                Customer profile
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
            <dl className="space-y-3 text-sm">
              <Detail label="Full name" value={modal.customer.full_name} />
              <Detail
                label="Phone number"
                value={modal.customer.phone ?? "Not provided"}
              />
              <Detail
                label="Email address"
                value={modal.customer.email ?? "Not provided"}
              />
              <Detail
                label="SMS marketing consent"
                value={modal.customer.sms_consent ? "Opted in" : "Not opted in"}
              />
              <Detail
                label="Email marketing consent"
                value={
                  modal.customer.email_consent ? "Opted in" : "Not opted in"
                }
              />
              <Detail
                label="Date created"
                value={formatCreatedDate(modal.customer.created_at)}
              />
            </dl>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModal({ mode: "closed" })}
                className="rounded-lg border border-neutral-200 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => openEdit(modal.customer)}
                className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-700"
              >
                Edit customer
              </button>
            </div>
          </div>
        </div>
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
                {modal.mode === "create" ? "Add customer" : "Edit customer"}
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
                <label className={labelClass} htmlFor="customerName">
                  Full name <span className="text-red-500">*</span>
                </label>
                <input
                  id="customerName"
                  className={inputClass}
                  value={form.fullName}
                  onChange={(event) =>
                    setForm({ ...form, fullName: event.target.value })
                  }
                  placeholder="e.g. Amelia Hartono"
                />
              </div>
              <div className="space-y-1.5">
                <label className={labelClass} htmlFor="customerPhone">
                  Phone number
                </label>
                <input
                  id="customerPhone"
                  className={inputClass}
                  value={form.phone}
                  onChange={(event) =>
                    setForm({ ...form, phone: event.target.value })
                  }
                  placeholder="+62 812 3456 7890"
                />
              </div>
              <div className="space-y-1.5">
                <label className={labelClass} htmlFor="customerEmail">
                  Email address (optional)
                </label>
                <input
                  id="customerEmail"
                  type="email"
                  className={inputClass}
                  value={form.email}
                  onChange={(event) =>
                    setForm({ ...form, email: event.target.value })
                  }
                  placeholder="customer@example.com"
                />
              </div>
              <div className="space-y-2 rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-3">
                <p className="text-xs font-medium uppercase tracking-wide text-neutral-400">
                  Marketing consent
                </p>
                <label className="flex items-center gap-2 text-sm text-neutral-600">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-neutral-300"
                    checked={form.smsConsent}
                    onChange={(event) =>
                      setForm({ ...form, smsConsent: event.target.checked })
                    }
                  />
                  Agrees to receive SMS marketing
                </label>
                <label className="flex items-center gap-2 text-sm text-neutral-600">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-neutral-300"
                    checked={form.emailConsent}
                    onChange={(event) =>
                      setForm({ ...form, emailConsent: event.target.checked })
                    }
                  />
                  Agrees to receive email marketing
                </label>
              </div>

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
                  {modal.mode === "create" ? "Add customer" : "Save changes"}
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
              Delete customer?
            </h2>
            <p className="mt-1 text-sm text-neutral-500">
              &quot;{modal.customer.full_name}&quot; will be removed permanently,
              along with any bookings that reference them.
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

function ConsentBadge({
  label,
  enabled,
}: {
  label: string;
  enabled: boolean;
}) {
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
        enabled
          ? "bg-emerald-50 text-emerald-600"
          : "bg-neutral-100 text-neutral-400"
      }`}
    >
      {label}: {enabled ? "yes" : "no"}
    </span>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="text-neutral-400">{label}</dt>
      <dd className="text-right font-medium text-neutral-800">{value}</dd>
    </div>
  );
}
