"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle, CheckCircle2, ExternalLink,
  FileText, Loader2, Plus, Search, Trash2, X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  formatPHP, INVOICE_STATUS_STYLES, PAYMENT_METHODS, paymentLabel,
  type Invoice, type InvoiceItem, type PaymentConfig, type PaymentMethod,
} from "@/lib/payments";

type Modal =
  | { mode: "closed" }
  | { mode: "create" }
  | { mode: "view"; invoice: Invoice }
  | { mode: "pay"; invoice: Invoice };

export function InvoicesClient({
  clinicId, clinicName, config, initialInvoices, customers, loadError,
}: {
  clinicId: string | null; clinicName: string | null;
  config: PaymentConfig; initialInvoices: Invoice[];
  customers: { id: string; full_name: string }[];
  loadError: string | null;
}) {
  const [invoices, setInvoices] = useState(initialInvoices);
  const [search, setSearch]     = useState("");
  const [statusF, setStatusF]   = useState("");
  const [modal, setModal]       = useState<Modal>({ mode: "closed" });

  // Create invoice form
  const [custId, setCustId]   = useState("");
  const [items, setItems]     = useState<Omit<InvoiceItem, "amount">[]>([
    { description: "", quantity: 1, unit_price: 0 },
  ]);
  const [discount, setDiscount]     = useState("0");
  const [invNotes, setInvNotes]     = useState("");
  const [dueDate, setDueDate]       = useState("");
  const [createErr, setCreateErr]   = useState("");
  const [creating, setCreating]     = useState(false);

  // Payment form
  const [payMethod, setPayMethod]   = useState<PaymentMethod>("cash");
  const [payAmount, setPayAmount]   = useState("");
  const [payRef, setPayRef]         = useState("");
  const [payNotes, setPayNotes]     = useState("");
  const [payErr, setPayErr]         = useState("");
  const [paying, setPaying]         = useState(false);
  const [pmLink, setPmLink]         = useState("");

  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (statusF && inv.status !== statusF) return false;
      if (!q) return true;
      return inv.invoice_number.toLowerCase().includes(q) ||
        (inv.customer_name ?? "").toLowerCase().includes(q);
    });
  }, [invoices, search, statusF]);

  async function refresh() {
    const supabase = createClient();
    const { data } = await supabase
      .from("invoices")
      .select(`id, booking_id, customer_id, invoice_number, status, subtotal, discount_amount, total_amount, notes, due_date, created_at, customers(full_name), invoice_items(id, description, quantity, unit_price, amount), payments(id, amount, payment_method, reference_number, paymongo_id, paymongo_status, notes, paid_at, created_at)`)
      .order("created_at", { ascending: false });
    if (data) {
      setInvoices((data as unknown as Parameters<typeof buildInvoice>[0][]).map(buildInvoice));
    }
  }

  function buildInvoice(r: {
    id: string; booking_id: string | null; customer_id: string | null; invoice_number: string;
    status: Invoice["status"]; subtotal: number; discount_amount: number; total_amount: number;
    notes: string | null; due_date: string | null; created_at: string;
    customers: { full_name: string } | null;
    invoice_items: Invoice["items"];
    payments: Invoice["payments"];
  }): Invoice {
    const paid = (r.payments ?? []).filter((p) => !p.paymongo_status || p.paymongo_status === "paid").reduce((s, p) => s + Number(p.amount), 0);
    return {
      id: r.id, booking_id: r.booking_id, customer_id: r.customer_id,
      customer_name: r.customers?.full_name ?? null, invoice_number: r.invoice_number,
      status: r.status, subtotal: Number(r.subtotal), discount_amount: Number(r.discount_amount),
      total_amount: Number(r.total_amount), notes: r.notes, due_date: r.due_date, created_at: r.created_at,
      items: (r.invoice_items ?? []).map((i) => ({ id: i.id, description: i.description, quantity: Number(i.quantity), unit_price: Number(i.unit_price), amount: Number(i.amount) })),
      payments: (r.payments ?? []).map((p) => ({ ...p, amount: Number(p.amount) })),
      amount_paid: paid, amount_due: Math.max(0, Number(r.total_amount) - paid),
    };
  }

  function itemsSubtotal(): number {
    return items.reduce((s, i) => s + i.quantity * i.unit_price, 0);
  }
  function itemsTotal(): number {
    return Math.max(0, itemsSubtotal() - Number(discount || 0));
  }

  async function handleCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setCreateErr("");
    if (!custId) { setCreateErr("Select a customer."); return; }
    if (items.some((i) => !i.description.trim() || i.unit_price < 0)) { setCreateErr("Each item needs a description and a valid price."); return; }
    setCreating(true);
    const supabase = createClient();
    const subtotal   = itemsSubtotal();
    const disc       = Number(discount || 0);
    const total      = Math.max(0, subtotal - disc);

    const { data: { session } } = await supabase.auth.getSession();
    const { data: numData } = await supabase.rpc("generate_invoice_number", { p_clinic_id: clinicId });
    const invNumber = numData ?? `INV-${Date.now()}`;

    const { data: inv, error: invErr } = await supabase
      .from("invoices")
      .insert({ clinic_id: clinicId, customer_id: custId, invoice_number: invNumber, status: "draft", subtotal, discount_amount: disc, total_amount: total, notes: invNotes.trim() || null, due_date: dueDate || null, created_by: session?.user?.id })
      .select("id").single();
    if (invErr || !inv) { setCreateErr(`Failed: ${invErr?.message}`); setCreating(false); return; }

    const lineItems = items.map((i) => ({ invoice_id: inv.id, description: i.description.trim(), quantity: i.quantity, unit_price: i.unit_price }));
    const { error: itemErr } = await supabase.from("invoice_items").insert(lineItems);
    if (itemErr) { setCreateErr(`Items failed: ${itemErr.message}`); setCreating(false); return; }

    setCreating(false);
    setModal({ mode: "closed" });
    setNotice({ type: "ok", text: `Invoice ${invNumber} created.` });
    await refresh();
  }

  async function handlePay(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (modal.mode !== "pay") return;
    setPayErr("");
    const amount = Number(payAmount);
    if (!amount || amount <= 0) { setPayErr("Enter a valid amount."); return; }
    setPaying(true);
    setPmLink("");

    if (payMethod === "paymongo" && config.paymongo_enabled) {
      const res = await fetch("/api/paymongo/create-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invoiceId: modal.invoice.id, amount, description: `Invoice ${modal.invoice.invoice_number}` }),
      });
      const json = await res.json();
      setPaying(false);
      if (!json.ok) { setPayErr(json.error === "paymongo_not_configured" ? "PayMongo API key not configured in .env.local." : `PayMongo error: ${json.error}`); return; }
      setPmLink(json.checkoutUrl);
      setNotice({ type: "ok", text: "PayMongo payment link created. Share it with the customer." });
      await refresh();
      return;
    }

    const supabase = createClient();
    const { error } = await supabase.from("payments").insert({
      clinic_id: clinicId,
      invoice_id: modal.invoice.id,
      amount,
      payment_method: payMethod,
      reference_number: payRef.trim() || null,
      notes: payNotes.trim() || null,
      paid_at: new Date().toISOString(),
      paymongo_status: null,
    });
    setPaying(false);
    if (error) { setPayErr(`Payment failed: ${error.message}`); return; }
    setModal({ mode: "closed" });
    setNotice({ type: "ok", text: `Payment of ${formatPHP(amount)} recorded.` });
    await refresh();
  }

  const ic = "w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-400 focus:outline-none";
  const lc = "text-sm font-medium text-neutral-700";

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">Invoices</h1>
          <p className="mt-1 text-sm text-neutral-500">{clinicName ? `Billing for ${clinicName}.` : "Create and manage invoices."}</p>
        </div>
        {clinicId && (
          <button type="button" onClick={() => { setItems([{ description: "", quantity: 1, unit_price: 0 }]); setCustId(""); setDiscount("0"); setInvNotes(""); setDueDate(""); setCreateErr(""); setModal({ mode: "create" }); }}
            className="inline-flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700">
            <Plus className="h-4 w-4" /> New invoice
          </button>
        )}
      </div>

      {notice && (
        <div className={`flex items-center gap-2 rounded-lg border px-4 py-3 text-sm ${notice.type === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-700"}`}>
          {notice.type === "ok" ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
          {notice.text}
        </div>
      )}

      {loadError && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Could not load invoices: {loadError}. Run migration <code>0013</code>.</span>
        </div>
      )}

      {!clinicId ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-neutral-200 bg-neutral-50 px-6 py-16 text-center">
          <FileText className="h-8 w-8 text-neutral-300" />
          <p className="text-sm font-medium text-neutral-600">Set up your clinic profile first</p>
          <Link href="/clinic-profile" className="text-xs font-medium text-neutral-700 underline">Go to Clinic Profile</Link>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
              <input className={`${ic} pl-9`} placeholder="Search invoice # or customer…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <select className={`${ic} sm:w-40`} value={statusF} onChange={(e) => setStatusF(e.target.value)}>
              <option value="">All statuses</option>
              {["draft","sent","paid","void"].map((s) => <option key={s} value={s}>{s.charAt(0).toUpperCase()+s.slice(1)}</option>)}
            </select>
          </div>

          {filtered.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-neutral-200 bg-neutral-50 px-6 py-16 text-center">
              <FileText className="h-8 w-8 text-neutral-300" />
              <p className="text-sm font-medium text-neutral-600">{search || statusF ? "No invoices match your filters" : "No invoices yet"}</p>
            </div>
          ) : (
            <div className="rounded-xl border border-neutral-200 bg-white">
              <table className="hidden w-full text-left text-sm md:table">
                <thead>
                  <tr className="border-b border-neutral-100 text-xs uppercase tracking-wide text-neutral-400">
                    <th className="px-5 py-3 font-medium">Invoice #</th>
                    <th className="px-5 py-3 font-medium">Customer</th>
                    <th className="px-5 py-3 font-medium">Date</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 font-medium text-right">Total</th>
                    <th className="px-5 py-3 font-medium text-right">Balance</th>
                    <th className="px-5 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((inv) => (
                    <tr key={inv.id} className="border-b border-neutral-50 last:border-0">
                      <td className="px-5 py-3.5 font-medium text-neutral-900">{inv.invoice_number}</td>
                      <td className="px-5 py-3.5 text-neutral-600">{inv.customer_name ?? <span className="text-neutral-300">—</span>}</td>
                      <td className="px-5 py-3.5 text-neutral-500">{inv.created_at.slice(0,10)}</td>
                      <td className="px-5 py-3.5">
                        <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${INVOICE_STATUS_STYLES[inv.status]}`}>
                          {inv.status.charAt(0).toUpperCase()+inv.status.slice(1)}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right font-medium text-neutral-900">{formatPHP(inv.total_amount)}</td>
                      <td className={`px-5 py-3.5 text-right font-medium ${inv.amount_due > 0 ? "text-red-600" : "text-emerald-600"}`}>{formatPHP(inv.amount_due)}</td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-2">
                          <button type="button" onClick={() => setModal({ mode: "view", invoice: inv })} className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs text-neutral-700 hover:bg-neutral-50">View</button>
                          {inv.status !== "paid" && inv.status !== "void" && (
                            <button type="button" onClick={() => { setPayMethod("cash"); setPayAmount(String(inv.amount_due)); setPayRef(""); setPayNotes(""); setPayErr(""); setPmLink(""); setModal({ mode: "pay", invoice: inv }); }}
                              className="rounded-md border border-neutral-900 bg-neutral-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-neutral-700">
                              Collect payment
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <ul className="divide-y divide-neutral-100 md:hidden">
                {filtered.map((inv) => (
                  <li key={inv.id} className="space-y-2 px-5 py-4">
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="text-sm font-medium text-neutral-900">{inv.invoice_number}</p>
                        <p className="text-xs text-neutral-500">{inv.customer_name ?? "No customer"}</p>
                      </div>
                      <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${INVOICE_STATUS_STYLES[inv.status]}`}>{inv.status}</span>
                    </div>
                    <p className="text-xs text-neutral-500">{formatPHP(inv.total_amount)} · Balance: {formatPHP(inv.amount_due)}</p>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setModal({ mode: "view", invoice: inv })} className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs text-neutral-700 hover:bg-neutral-50">View</button>
                      {inv.status !== "paid" && inv.status !== "void" && (
                        <button type="button" onClick={() => { setPayMethod("cash"); setPayAmount(String(inv.amount_due)); setPayRef(""); setPayNotes(""); setPayErr(""); setPmLink(""); setModal({ mode: "pay", invoice: inv }); }}
                          className="rounded-md border border-neutral-900 bg-neutral-900 px-2.5 py-1 text-xs font-medium text-white">
                          Collect
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {/* Create invoice */}
      {modal.mode === "create" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <div className="absolute inset-0 bg-neutral-900/30" onClick={() => setModal({ mode: "closed" })} aria-hidden="true" />
          <div className="relative z-10 w-full max-w-2xl rounded-xl border border-neutral-200 bg-white p-5 shadow-lg max-h-[90vh] overflow-y-auto">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-neutral-900">New invoice</h2>
              <button type="button" onClick={() => setModal({ mode: "closed" })} className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100"><X className="h-4 w-4" /></button>
            </div>
            <form onSubmit={handleCreate} className="space-y-4" noValidate>
              {createErr && <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{createErr}</span></div>}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className={lc} htmlFor="invCust">Customer <span className="text-red-500">*</span></label>
                  <select id="invCust" className={ic} value={custId} onChange={(e) => setCustId(e.target.value)}>
                    <option value="">Select customer</option>
                    {customers.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className={lc} htmlFor="invDue">Due date</label>
                  <input id="invDue" type="date" className={ic} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                </div>
              </div>

              <div className="space-y-2">
                <label className={lc}>Line items</label>
                {items.map((item, idx) => (
                  <div key={idx} className="flex gap-2 items-start">
                    <input className={`${ic} flex-1`} value={item.description} onChange={(e) => setItems(items.map((i, j) => j === idx ? { ...i, description: e.target.value } : i))} placeholder="Description" />
                    <input type="number" min="0.01" step="0.01" className={`${ic} w-20`} value={item.quantity} onChange={(e) => setItems(items.map((i, j) => j === idx ? { ...i, quantity: Number(e.target.value) } : i))} />
                    <input type="number" min="0" step="1" className={`${ic} w-28`} value={item.unit_price} onChange={(e) => setItems(items.map((i, j) => j === idx ? { ...i, unit_price: Number(e.target.value) } : i))} placeholder="Unit price" />
                    <span className="pt-2 text-xs text-neutral-500 whitespace-nowrap">{formatPHP(item.quantity * item.unit_price)}</span>
                    {items.length > 1 && (
                      <button type="button" onClick={() => setItems(items.filter((_, j) => j !== idx))} className="rounded-md p-1.5 text-neutral-400 hover:text-red-500"><Trash2 className="h-4 w-4" /></button>
                    )}
                  </div>
                ))}
                <button type="button" onClick={() => setItems([...items, { description: "", quantity: 1, unit_price: 0 }])} className="text-xs text-neutral-500 hover:text-neutral-900">+ Add line item</button>
              </div>

              <div className="flex items-center justify-between border-t border-neutral-100 pt-4">
                <div className="flex items-center gap-2">
                  <label className={lc} htmlFor="invDisc">Discount</label>
                  <input id="invDisc" type="number" min="0" className={`${ic} w-32`} value={discount} onChange={(e) => setDiscount(e.target.value)} />
                </div>
                <div className="text-right">
                  <p className="text-xs text-neutral-400">Subtotal: {formatPHP(itemsSubtotal())}</p>
                  <p className="text-sm font-semibold text-neutral-900">Total: {formatPHP(itemsTotal())}</p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className={lc} htmlFor="invNotes">Notes</label>
                <textarea id="invNotes" className={`${ic} min-h-16 resize-y`} value={invNotes} onChange={(e) => setInvNotes(e.target.value)} />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModal({ mode: "closed" })} className="rounded-lg border border-neutral-200 px-4 py-2 text-sm text-neutral-700 hover:bg-neutral-50">Cancel</button>
                <button type="submit" disabled={creating} className="inline-flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-60">
                  {creating && <Loader2 className="h-4 w-4 animate-spin" />}Create invoice
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View invoice */}
      {modal.mode === "view" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <div className="absolute inset-0 bg-neutral-900/30" onClick={() => setModal({ mode: "closed" })} aria-hidden="true" />
          <div className="relative z-10 w-full max-w-lg rounded-xl border border-neutral-200 bg-white p-5 shadow-lg max-h-[90vh] overflow-y-auto">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-neutral-900">{modal.invoice.invoice_number}</h2>
              <button type="button" onClick={() => setModal({ mode: "closed" })} className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100"><X className="h-4 w-4" /></button>
            </div>
            <dl className="space-y-2 text-sm mb-4">
              <div className="flex justify-between"><dt className="text-neutral-400">Customer</dt><dd className="font-medium">{modal.invoice.customer_name ?? "—"}</dd></div>
              <div className="flex justify-between"><dt className="text-neutral-400">Status</dt>
                <dd><span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${INVOICE_STATUS_STYLES[modal.invoice.status]}`}>{modal.invoice.status}</span></dd>
              </div>
              <div className="flex justify-between"><dt className="text-neutral-400">Date</dt><dd>{modal.invoice.created_at.slice(0,10)}</dd></div>
            </dl>
            <table className="w-full text-sm mb-4">
              <thead><tr className="border-b border-neutral-100 text-xs text-neutral-400"><th className="pb-1 text-left font-medium">Item</th><th className="pb-1 text-right font-medium">Qty</th><th className="pb-1 text-right font-medium">Price</th><th className="pb-1 text-right font-medium">Amount</th></tr></thead>
              <tbody>
                {modal.invoice.items.map((item, idx) => (
                  <tr key={idx} className="border-b border-neutral-50"><td className="py-1.5">{item.description}</td><td className="py-1.5 text-right text-neutral-500">{item.quantity}</td><td className="py-1.5 text-right text-neutral-500">{formatPHP(item.unit_price)}</td><td className="py-1.5 text-right font-medium">{formatPHP(item.amount)}</td></tr>
                ))}
              </tbody>
            </table>
            <div className="text-sm space-y-1 text-right mb-4">
              {modal.invoice.discount_amount > 0 && <p className="text-neutral-500">Discount: -{formatPHP(modal.invoice.discount_amount)}</p>}
              <p className="font-semibold text-neutral-900">Total: {formatPHP(modal.invoice.total_amount)}</p>
              <p className="text-emerald-600">Paid: {formatPHP(modal.invoice.amount_paid)}</p>
              <p className={modal.invoice.amount_due > 0 ? "text-red-600 font-semibold" : "text-neutral-400"}>Balance: {formatPHP(modal.invoice.amount_due)}</p>
            </div>
            {modal.invoice.payments.length > 0 && (
              <div className="mb-4">
                <p className="text-xs font-medium uppercase tracking-wide text-neutral-400 mb-2">Payment history</p>
                {modal.invoice.payments.map((p) => (
                  <div key={p.id} className="flex justify-between text-xs text-neutral-600 py-1 border-b border-neutral-50 last:border-0">
                    <span>{paymentLabel(p.payment_method)}{p.reference_number ? ` · ${p.reference_number}` : ""}</span>
                    <span className="font-medium">{formatPHP(p.amount)}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setModal({ mode: "closed" })} className="rounded-lg border border-neutral-200 px-4 py-2 text-sm text-neutral-700 hover:bg-neutral-50">Close</button>
              {modal.invoice.status !== "paid" && modal.invoice.status !== "void" && (
                <button type="button" onClick={() => { setPayMethod("cash"); setPayAmount(String(modal.invoice.amount_due)); setPayRef(""); setPayNotes(""); setPayErr(""); setPmLink(""); setModal({ mode: "pay", invoice: modal.invoice }); }}
                  className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700">
                  Collect payment
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Collect payment */}
      {modal.mode === "pay" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <div className="absolute inset-0 bg-neutral-900/30" onClick={() => setModal({ mode: "closed" })} aria-hidden="true" />
          <div className="relative z-10 w-full max-w-md rounded-xl border border-neutral-200 bg-white p-5 shadow-lg max-h-[90vh] overflow-y-auto">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-neutral-900">Collect payment</h2>
                <p className="text-xs text-neutral-400 mt-0.5">{modal.invoice.invoice_number} · Balance: {formatPHP(modal.invoice.amount_due)}</p>
              </div>
              <button type="button" onClick={() => setModal({ mode: "closed" })} className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100"><X className="h-4 w-4" /></button>
            </div>

            <form onSubmit={handlePay} className="space-y-4" noValidate>
              {payErr && <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{payErr}</span></div>}
              {pmLink && (
                <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-700 space-y-2">
                  <p className="font-medium">PayMongo link created. Share with customer:</p>
                  <a href={pmLink} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 underline break-all">{pmLink} <ExternalLink className="h-3 w-3 shrink-0" /></a>
                </div>
              )}

              <div className="space-y-2">
                <label className={lc}>Payment method</label>
                <div className="flex flex-wrap gap-2">
                  {PAYMENT_METHODS.map((m) => (
                    <button key={m.value} type="button" onClick={() => setPayMethod(m.value as PaymentMethod)}
                      className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm transition-colors ${payMethod === m.value ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-200 text-neutral-700 hover:border-neutral-400"}`}>
                      {m.icon} {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* GCash QR */}
              {payMethod === "gcash" && (config.gcash_qr_url || config.gcash_number) && (
                <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-4 text-center space-y-2">
                  {config.gcash_qr_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={config.gcash_qr_url} alt="GCash QR" className="mx-auto h-40 w-40 object-contain" />
                  )}
                  {config.gcash_number && <p className="text-sm font-medium text-neutral-700">📱 {config.gcash_number}</p>}
                  <p className="text-xs text-neutral-400">Ask customer to scan or send to this number, then enter the reference below.</p>
                </div>
              )}

              {/* Maya QR */}
              {payMethod === "maya" && (config.maya_qr_url || config.maya_number) && (
                <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-4 text-center space-y-2">
                  {config.maya_qr_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={config.maya_qr_url} alt="Maya QR" className="mx-auto h-40 w-40 object-contain" />
                  )}
                  {config.maya_number && <p className="text-sm font-medium text-neutral-700">📲 {config.maya_number}</p>}
                  <p className="text-xs text-neutral-400">Ask customer to scan or send to this number, then enter the reference below.</p>
                </div>
              )}

              {/* Bank transfer */}
              {payMethod === "bank_transfer" && config.bank_account_number && (
                <div className="rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm text-neutral-700 space-y-1">
                  <p>🏦 {config.bank_name ?? "Bank"}</p>
                  <p>Account: <span className="font-medium">{config.bank_account_name}</span></p>
                  <p>Number: <span className="font-medium">{config.bank_account_number}</span></p>
                </div>
              )}

              {/* PayMongo note */}
              {payMethod === "paymongo" && !config.paymongo_enabled && (
                <p className="text-xs text-amber-600">PayMongo is not enabled. Enable it under <strong>Settings</strong> and configure your API keys in <code>.env.local</code>.</p>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className={lc} htmlFor="payAmt">Amount (₱)</label>
                  <input id="payAmt" type="number" min="0.01" step="0.01" className={ic} value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <label className={lc} htmlFor="payRef">Reference #</label>
                  <input id="payRef" className={ic} value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="e.g. GCash ref code" />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModal({ mode: "closed" })} className="rounded-lg border border-neutral-200 px-4 py-2 text-sm text-neutral-700 hover:bg-neutral-50">Cancel</button>
                <button type="submit" disabled={paying} className="inline-flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-60">
                  {paying && <Loader2 className="h-4 w-4 animate-spin" />}
                  {payMethod === "paymongo" && config.paymongo_enabled ? "Create PayMongo link" : "Record payment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
