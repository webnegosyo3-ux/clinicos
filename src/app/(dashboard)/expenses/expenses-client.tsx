"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle, CheckCircle2, Loader2,
  Pencil, Plus, Receipt, Search, Trash2, X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  formatAmount, PAYMENT_METHODS, paymentLabel,
  type Expense, type ExpenseCategory,
} from "@/lib/expenses";

type Modal =
  | { mode: "closed" }
  | { mode: "create" }
  | { mode: "edit"; expense: Expense }
  | { mode: "delete"; expense: Expense };

type Form = {
  description: string; amount: string; expenseDate: string;
  categoryId: string; paymentMethod: string; notes: string;
};

function today(): string {
  return new Date().toISOString().slice(0, 10);
}
function emptyForm(): Form {
  return { description: "", amount: "", expenseDate: today(), categoryId: "", paymentMethod: "cash", notes: "" };
}
function toForm(e: Expense): Form {
  return { description: e.description, amount: String(e.amount), expenseDate: e.expense_date, categoryId: e.category_id ?? "", paymentMethod: e.payment_method, notes: e.notes ?? "" };
}

export function ExpensesClient({
  clinicId, clinicName, initialExpenses, initialCategories, loadError,
}: {
  clinicId: string | null; clinicName: string | null;
  initialExpenses: Expense[]; initialCategories: ExpenseCategory[];
  loadError: string | null;
}) {
  const [expenses, setExpenses] = useState(initialExpenses);
  const [categories, setCategories] = useState(initialCategories);
  const [search, setSearch] = useState("");
  const [monthFilter, setMonthFilter] = useState("");
  const [modal, setModal] = useState<Modal>({ mode: "closed" });
  const [form, setForm] = useState<Form>(emptyForm());
  const [newCat, setNewCat] = useState("");
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return expenses.filter((e) => {
      if (monthFilter && !e.expense_date.startsWith(monthFilter)) return false;
      if (!q) return true;
      return e.description.toLowerCase().includes(q) ||
        (e.category_name ?? "").toLowerCase().includes(q) ||
        paymentLabel(e.payment_method).toLowerCase().includes(q);
    });
  }, [expenses, search, monthFilter]);

  const totalFiltered = useMemo(
    () => filtered.reduce((sum, e) => sum + e.amount, 0),
    [filtered]
  );

  async function refresh() {
    const supabase = createClient();
    const { data } = await supabase
      .from("expenses")
      .select("id, category_id, description, amount, expense_date, payment_method, receipt_url, notes, created_at, expense_categories(name)")
      .order("expense_date", { ascending: false })
      .order("created_at", { ascending: false });
    if (data) {
      setExpenses((data as unknown as { id: string; category_id: string | null; description: string; amount: number; expense_date: string; payment_method: string; receipt_url: string | null; notes: string | null; created_at: string; expense_categories: { name: string } | null; }[]).map((r) => ({
        id: r.id, category_id: r.category_id, category_name: r.expense_categories?.name ?? null,
        description: r.description, amount: Number(r.amount), expense_date: r.expense_date,
        payment_method: r.payment_method, receipt_url: r.receipt_url, notes: r.notes, created_at: r.created_at,
      })));
    }
  }

  async function handleAddCategory() {
    const name = newCat.trim();
    if (!name || !clinicId) return;
    const supabase = createClient();
    const { data, error } = await supabase.from("expense_categories")
      .insert({ clinic_id: clinicId, name }).select("id, name").single();
    if (!error && data) {
      setCategories((prev) => [...prev, data as ExpenseCategory].sort((a, b) => a.name.localeCompare(b.name)));
      setNewCat("");
      setForm((prev) => ({ ...prev, categoryId: (data as ExpenseCategory).id }));
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError("");
    const desc = form.description.trim();
    const amount = Number(form.amount);
    if (!desc) { setFormError("Description is required."); return; }
    if (!amount || amount <= 0) { setFormError("Enter a valid amount greater than zero."); return; }
    if (!form.expenseDate) { setFormError("Select an expense date."); return; }

    setSaving(true);
    const supabase = createClient();
    const payload = {
      description: desc, amount,
      expense_date: form.expenseDate,
      category_id: form.categoryId || null,
      payment_method: form.paymentMethod,
      notes: form.notes.trim() || null,
      ...(modal.mode === "create" && clinicId ? { clinic_id: clinicId } : {}),
    };
    const { error } = modal.mode === "edit"
      ? await supabase.from("expenses").update(payload).eq("id", (modal as { expense: Expense }).expense.id)
      : await supabase.from("expenses").insert(payload);
    setSaving(false);
    if (error) { setFormError(`Saving failed: ${error.message}`); return; }
    setModal({ mode: "closed" });
    setNotice({ type: "ok", text: modal.mode === "edit" ? "Expense updated." : "Expense recorded." });
    await refresh();
  }

  async function handleDelete() {
    if (modal.mode !== "delete") return;
    setSaving(true);
    const supabase = createClient();
    const { error } = await supabase.from("expenses").delete().eq("id", modal.expense.id);
    setSaving(false);
    if (error) { setNotice({ type: "err", text: `Delete failed: ${error.message}` }); setModal({ mode: "closed" }); return; }
    setModal({ mode: "closed" });
    setNotice({ type: "ok", text: "Expense deleted." });
    await refresh();
  }

  const ic = "w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-400 focus:outline-none";
  const lc = "text-sm font-medium text-neutral-700";

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">Expenses</h1>
          <p className="mt-1 text-sm text-neutral-500">{clinicName ? `Expense log for ${clinicName}.` : "Track clinic expenses."}</p>
        </div>
        {clinicId && (
          <button type="button" onClick={() => { setForm(emptyForm()); setFormError(""); setModal({ mode: "create" }); }}
            className="inline-flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700">
            <Plus className="h-4 w-4" /> Add expense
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
          <span>Could not load expenses: {loadError}. Run migration <code>0012_phase1_rbac_expenses_customers.sql</code>.</span>
        </div>
      )}

      {!clinicId ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-neutral-200 bg-neutral-50 px-6 py-16 text-center">
          <Receipt className="h-8 w-8 text-neutral-300" />
          <p className="text-sm font-medium text-neutral-600">Set up your clinic profile first</p>
          <Link href="/clinic-profile" className="text-xs font-medium text-neutral-700 underline">Go to Clinic Profile</Link>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
              <input className={`${ic} pl-9`} placeholder="Search description, category…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <input type="month" className={`${ic} sm:w-44`} value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)} aria-label="Filter by month" />
          </div>

          {filtered.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-neutral-200 bg-neutral-50 px-6 py-16 text-center">
              <Receipt className="h-8 w-8 text-neutral-300" />
              <p className="text-sm font-medium text-neutral-600">{search || monthFilter ? "No expenses match your filters" : "No expenses yet"}</p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm">
                <span className="text-neutral-500">{filtered.length} expense{filtered.length !== 1 ? "s" : ""}{monthFilter ? ` in ${monthFilter}` : ""}</span>
                <span className="font-semibold text-neutral-900">Total: {formatAmount(totalFiltered)}</span>
              </div>
              <div className="rounded-xl border border-neutral-200 bg-white">
                <table className="hidden w-full text-left text-sm md:table">
                  <thead>
                    <tr className="border-b border-neutral-100 text-xs uppercase tracking-wide text-neutral-400">
                      <th className="px-5 py-3 font-medium">Date</th>
                      <th className="px-5 py-3 font-medium">Description</th>
                      <th className="px-5 py-3 font-medium">Category</th>
                      <th className="px-5 py-3 font-medium">Method</th>
                      <th className="px-5 py-3 font-medium text-right">Amount</th>
                      <th className="px-5 py-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((exp) => (
                      <tr key={exp.id} className="border-b border-neutral-50 last:border-0">
                        <td className="px-5 py-3.5 text-neutral-600">{exp.expense_date}</td>
                        <td className="px-5 py-3.5 font-medium text-neutral-900">{exp.description}</td>
                        <td className="px-5 py-3.5 text-neutral-500">{exp.category_name ?? <span className="text-neutral-300">—</span>}</td>
                        <td className="px-5 py-3.5 text-neutral-500">{paymentLabel(exp.payment_method)}</td>
                        <td className="px-5 py-3.5 text-right font-medium text-neutral-900">{formatAmount(exp.amount)}</td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center justify-end gap-2">
                            <button type="button" onClick={() => { setForm(toForm(exp)); setFormError(""); setModal({ mode: "edit", expense: exp }); }} className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100"><Pencil className="h-4 w-4" /></button>
                            <button type="button" onClick={() => setModal({ mode: "delete", expense: exp })} className="rounded-md p-1.5 text-neutral-500 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <ul className="divide-y divide-neutral-100 md:hidden">
                  {filtered.map((exp) => (
                    <li key={exp.id} className="space-y-1 px-5 py-4">
                      <div className="flex items-start justify-between">
                        <p className="text-sm font-medium text-neutral-900">{exp.description}</p>
                        <p className="text-sm font-semibold text-neutral-900">{formatAmount(exp.amount)}</p>
                      </div>
                      <p className="text-xs text-neutral-500">{exp.expense_date} · {exp.category_name ?? "Uncategorized"} · {paymentLabel(exp.payment_method)}</p>
                      <div className="flex gap-2 pt-1">
                        <button type="button" onClick={() => { setForm(toForm(exp)); setFormError(""); setModal({ mode: "edit", expense: exp }); }} className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs text-neutral-700 hover:bg-neutral-50">Edit</button>
                        <button type="button" onClick={() => setModal({ mode: "delete", expense: exp })} className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs text-red-600 hover:bg-red-50">Delete</button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </>
      )}

      {(modal.mode === "create" || modal.mode === "edit") && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <div className="absolute inset-0 bg-neutral-900/30" onClick={() => setModal({ mode: "closed" })} aria-hidden="true" />
          <div className="relative z-10 w-full max-w-md rounded-xl border border-neutral-200 bg-white p-5 shadow-lg sm:p-6 max-h-[90vh] overflow-y-auto">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-neutral-900">{modal.mode === "create" ? "Add expense" : "Edit expense"}</h2>
              <button type="button" onClick={() => setModal({ mode: "closed" })} className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100"><X className="h-4 w-4" /></button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              {formError && <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{formError}</span></div>}
              <div className="space-y-1.5">
                <label className={lc} htmlFor="expDesc">Description <span className="text-red-500">*</span></label>
                <input id="expDesc" className={ic} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="e.g. Electricity bill" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className={lc} htmlFor="expAmount">Amount (Rp) <span className="text-red-500">*</span></label>
                  <input id="expAmount" type="number" min="0" step="1" className={ic} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <label className={lc} htmlFor="expDate">Date <span className="text-red-500">*</span></label>
                  <input id="expDate" type="date" className={ic} value={form.expenseDate} onChange={(e) => setForm({ ...form, expenseDate: e.target.value })} />
                </div>
              </div>
              <div className="space-y-1.5">
                <label className={lc} htmlFor="expCat">Category</label>
                <select id="expCat" className={ic} value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
                  <option value="">Uncategorized</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <div className="flex gap-2">
                  <input className={`${ic} flex-1`} value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="New category…" />
                  <button type="button" onClick={handleAddCategory} className="rounded-lg border border-neutral-200 px-3 py-1.5 text-xs text-neutral-700 hover:bg-neutral-50">Add</button>
                </div>
              </div>
              <div className="space-y-1.5">
                <label className={lc} htmlFor="expMethod">Payment method</label>
                <select id="expMethod" className={ic} value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}>
                  {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className={lc} htmlFor="expNotes">Notes</label>
                <textarea id="expNotes" className={`${ic} min-h-16 resize-y`} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModal({ mode: "closed" })} className="rounded-lg border border-neutral-200 px-4 py-2 text-sm text-neutral-700 hover:bg-neutral-50">Cancel</button>
                <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-60">
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}{modal.mode === "create" ? "Record expense" : "Save changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {modal.mode === "delete" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <div className="absolute inset-0 bg-neutral-900/30" onClick={() => setModal({ mode: "closed" })} aria-hidden="true" />
          <div className="relative z-10 w-full max-w-sm rounded-xl border border-neutral-200 bg-white p-5 shadow-lg">
            <h2 className="text-sm font-semibold text-neutral-900">Delete expense?</h2>
            <p className="mt-1 text-sm text-neutral-500">&quot;{modal.expense.description}&quot; ({formatAmount(modal.expense.amount)}) will be removed permanently.</p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setModal({ mode: "closed" })} className="rounded-lg border border-neutral-200 px-4 py-2 text-sm text-neutral-700 hover:bg-neutral-50">Cancel</button>
              <button type="button" onClick={handleDelete} disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-500 disabled:opacity-60">
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
