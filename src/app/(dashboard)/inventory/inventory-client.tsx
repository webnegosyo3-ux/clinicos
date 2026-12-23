"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle, AlertTriangle, CheckCircle2, Loader2,
  Minus, Package, Pencil, Plus, Search, Trash2, X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  formatCost, TRANSACTION_TYPES, transactionColor, transactionLabel,
  type InventoryCategory, type InventoryItem, type StockTransaction,
} from "@/lib/inventory";

type Modal =
  | { mode: "closed" }
  | { mode: "create" }
  | { mode: "edit"; item: InventoryItem }
  | { mode: "delete"; item: InventoryItem }
  | { mode: "adjust"; item: InventoryItem };

type ItemForm = {
  name: string; sku: string; description: string; unit: string;
  categoryId: string; minimumStock: string; costPerUnit: string; isActive: boolean;
};
type AdjustForm = {
  type: string; quantity: string; notes: string;
};

function emptyItemForm(): ItemForm {
  return { name: "", sku: "", description: "", unit: "pcs", categoryId: "", minimumStock: "0", costPerUnit: "0", isActive: true };
}
function toItemForm(item: InventoryItem): ItemForm {
  return { name: item.name, sku: item.sku ?? "", description: item.description ?? "", unit: item.unit, categoryId: item.category_id ?? "", minimumStock: String(item.minimum_stock), costPerUnit: String(item.cost_per_unit), isActive: item.is_active };
}

export function InventoryClient({
  clinicId, clinicName, initialItems, initialCategories, loadError,
}: {
  clinicId: string | null; clinicName: string | null;
  initialItems: InventoryItem[]; initialCategories: InventoryCategory[];
  loadError: string | null;
}) {
  const [items, setItems] = useState(initialItems);
  const [categories] = useState(initialCategories);
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState("");
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [modal, setModal] = useState<Modal>({ mode: "closed" });
  const [itemForm, setItemForm] = useState<ItemForm>(emptyItemForm());
  const [adjustForm, setAdjustForm] = useState<AdjustForm>({ type: "stock_in", quantity: "", notes: "" });
  const [transactions, setTransactions] = useState<StockTransaction[]>([]);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (catFilter && item.category_id !== catFilter) return false;
      if (lowStockOnly && item.current_stock > item.minimum_stock) return false;
      if (!q) return true;
      return item.name.toLowerCase().includes(q) || (item.sku ?? "").toLowerCase().includes(q);
    });
  }, [items, search, catFilter, lowStockOnly]);

  const lowStockCount = useMemo(() => items.filter((i) => i.current_stock <= i.minimum_stock && i.is_active).length, [items]);

  async function refresh() {
    if (!clinicId) return;
    const supabase = createClient();
    const { data } = await supabase
      .from("inventory_items")
      .select("id, category_id, name, sku, description, unit, current_stock, minimum_stock, cost_per_unit, is_active, inventory_categories(name)")
      .eq("tenant_id", clinicId)
      .order("name");
    if (data) {
      setItems((data as unknown as { id: string; category_id: string | null; name: string; sku: string | null; description: string | null; unit: string; current_stock: number; minimum_stock: number; cost_per_unit: number; is_active: boolean; inventory_categories: { name: string } | null; }[])
        .map((r) => ({
          id: r.id, category_id: r.category_id, category_name: r.inventory_categories?.name ?? null,
          name: r.name, sku: r.sku, description: r.description, unit: r.unit,
          current_stock: Number(r.current_stock), minimum_stock: Number(r.minimum_stock), cost_per_unit: Number(r.cost_per_unit), is_active: r.is_active,
        })));
    }
  }

  async function loadTransactions(itemId: string) {
    const supabase = createClient();
    const { data } = await supabase
      .from("inventory_transactions")
      .select("id, transaction_type, quantity, previous_stock, new_stock, notes, created_at")
      .eq("inventory_item_id", itemId)
      .order("created_at", { ascending: false })
      .limit(20);
    setTransactions((data ?? []) as StockTransaction[]);
  }

  async function handleItemSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError("");
    if (!itemForm.name.trim()) { setFormError("Item name is required."); return; }
    if (!itemForm.unit.trim()) { setFormError("Unit is required (e.g. pcs, ml, g)."); return; }
    const minStock = Number(itemForm.minimumStock);
    const cost = Number(itemForm.costPerUnit);
    if (isNaN(minStock) || minStock < 0) { setFormError("Minimum stock must be 0 or more."); return; }
    if (isNaN(cost) || cost < 0) { setFormError("Cost per unit must be 0 or more."); return; }

    setSaving(true);
    const supabase = createClient();
    const payload = {
      name: itemForm.name.trim(),
      sku: itemForm.sku.trim() || null,
      description: itemForm.description.trim() || null,
      unit: itemForm.unit.trim(),
      category_id: itemForm.categoryId || null,
      minimum_stock: minStock,
      cost_per_unit: cost,
      is_active: itemForm.isActive,
      ...(modal.mode === "create" && clinicId ? { tenant_id: clinicId } : {}),
    };
    const { error } = modal.mode === "edit"
      ? await supabase.from("inventory_items").update(payload).eq("id", (modal as { item: InventoryItem }).item.id)
      : await supabase.from("inventory_items").insert(payload);
    setSaving(false);
    if (error) { setFormError(`Saving failed: ${error.message}`); return; }
    setModal({ mode: "closed" });
    setNotice({ type: "ok", text: modal.mode === "edit" ? "Item updated." : "Item added." });
    await refresh();
  }

  async function handleAdjust(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (modal.mode !== "adjust") return;
    setFormError("");
    const qty = Number(adjustForm.quantity);
    if (!qty || qty <= 0) { setFormError("Enter a quantity greater than zero."); return; }

    const item = modal.item;
    let newStock: number;
    if (adjustForm.type === "stock_in" || adjustForm.type === "restock") {
      newStock = item.current_stock + qty;
    } else if (adjustForm.type === "stock_out") {
      newStock = item.current_stock - qty;
      if (newStock < 0) { setFormError("Stock cannot go below zero."); return; }
    } else {
      newStock = qty;
    }

    setSaving(true);
    const supabase = createClient();
    const { error: txError } = await supabase.from("inventory_transactions").insert({
      tenant_id: clinicId,
      inventory_item_id: item.id,
      transaction_type: adjustForm.type,
      quantity: qty,
      previous_stock: item.current_stock,
      new_stock: newStock,
      notes: adjustForm.notes.trim() || null,
    });
    if (!txError) {
      await supabase.from("inventory_items").update({ current_stock: newStock }).eq("id", item.id);
    }
    setSaving(false);
    if (txError) { setFormError(`Adjustment failed: ${txError.message}`); return; }
    setModal({ mode: "closed" });
    setNotice({ type: "ok", text: `Stock updated. New level: ${newStock} ${item.unit}` });
    await refresh();
  }

  async function handleDelete() {
    if (modal.mode !== "delete") return;
    setSaving(true);
    const supabase = createClient();
    const { error } = await supabase.from("inventory_items").delete().eq("id", modal.item.id);
    setSaving(false);
    if (error) { setNotice({ type: "err", text: `Delete failed: ${error.message}` }); setModal({ mode: "closed" }); return; }
    setModal({ mode: "closed" });
    setNotice({ type: "ok", text: "Item deleted." });
    await refresh();
  }

  const ic = "w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-400 focus:outline-none";
  const lc = "text-sm font-medium text-neutral-700";

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">Inventory</h1>
          <p className="mt-1 text-sm text-neutral-500">{clinicName ? `Stock for ${clinicName}.` : "Track product and supply stock levels."}</p>
        </div>
        {clinicId && (
          <button type="button" onClick={() => { setItemForm(emptyItemForm()); setFormError(""); setModal({ mode: "create" }); }}
            className="inline-flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700">
            <Plus className="h-4 w-4" /> Add item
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
          <span>Could not load inventory: {loadError}. Run migrations <code>0011</code> and <code>0012</code>.</span>
        </div>
      )}

      {lowStockCount > 0 && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{lowStockCount} item{lowStockCount !== 1 ? "s" : ""} at or below minimum stock level.</span>
          <button type="button" onClick={() => setLowStockOnly(true)} className="ml-auto text-xs font-medium underline">View</button>
        </div>
      )}

      {!clinicId ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-neutral-200 bg-neutral-50 px-6 py-16 text-center">
          <Package className="h-8 w-8 text-neutral-300" />
          <p className="text-sm font-medium text-neutral-600">Set up your clinic profile first</p>
          <Link href="/clinic-profile" className="text-xs font-medium text-neutral-700 underline">Go to Clinic Profile</Link>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
              <input className={`${ic} pl-9`} placeholder="Search items or SKU…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <select className={`${ic} sm:w-48`} value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
              <option value="">All categories</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <label className="flex items-center gap-2 text-sm text-neutral-600 whitespace-nowrap">
              <input type="checkbox" className="h-4 w-4 rounded border-neutral-300" checked={lowStockOnly} onChange={(e) => setLowStockOnly(e.target.checked)} />
              Low stock only
            </label>
          </div>

          {filtered.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-neutral-200 bg-neutral-50 px-6 py-16 text-center">
              <Package className="h-8 w-8 text-neutral-300" />
              <p className="text-sm font-medium text-neutral-600">{search || catFilter || lowStockOnly ? "No items match your filters" : "No inventory items yet"}</p>
            </div>
          ) : (
            <div className="rounded-xl border border-neutral-200 bg-white">
              <table className="hidden w-full text-left text-sm md:table">
                <thead>
                  <tr className="border-b border-neutral-100 text-xs uppercase tracking-wide text-neutral-400">
                    <th className="px-5 py-3 font-medium">Item</th>
                    <th className="px-5 py-3 font-medium">Category</th>
                    <th className="px-5 py-3 font-medium text-right">Stock</th>
                    <th className="px-5 py-3 font-medium text-right">Min</th>
                    <th className="px-5 py-3 font-medium text-right">Cost/unit</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((item) => {
                    const isLow = item.current_stock <= item.minimum_stock;
                    return (
                      <tr key={item.id} className="border-b border-neutral-50 last:border-0">
                        <td className="px-5 py-3.5">
                          <p className="font-medium text-neutral-900">{item.name}</p>
                          {item.sku && <p className="text-xs text-neutral-400">SKU: {item.sku}</p>}
                        </td>
                        <td className="px-5 py-3.5 text-neutral-500">{item.category_name ?? <span className="text-neutral-300">—</span>}</td>
                        <td className={`px-5 py-3.5 text-right font-semibold ${isLow ? "text-red-600" : "text-neutral-900"}`}>{item.current_stock} {item.unit}</td>
                        <td className="px-5 py-3.5 text-right text-neutral-500">{item.minimum_stock} {item.unit}</td>
                        <td className="px-5 py-3.5 text-right text-neutral-600">{formatCost(item.cost_per_unit)}</td>
                        <td className="px-5 py-3.5">
                          {isLow
                            ? <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-600"><AlertTriangle className="h-3 w-3" />Low stock</span>
                            : <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-600">OK</span>}
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center justify-end gap-1">
                            <button type="button" onClick={() => { setAdjustForm({ type: "stock_in", quantity: "", notes: "" }); setFormError(""); loadTransactions(item.id); setModal({ mode: "adjust", item }); }} className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100" title="Adjust stock"><Minus className="h-4 w-4" /></button>
                            <button type="button" onClick={() => { setItemForm(toItemForm(item)); setFormError(""); setModal({ mode: "edit", item }); }} className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100"><Pencil className="h-4 w-4" /></button>
                            <button type="button" onClick={() => setModal({ mode: "delete", item })} className="rounded-md p-1.5 text-neutral-500 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <ul className="divide-y divide-neutral-100 md:hidden">
                {filtered.map((item) => {
                  const isLow = item.current_stock <= item.minimum_stock;
                  return (
                    <li key={item.id} className="space-y-2 px-5 py-4">
                      <div className="flex items-start justify-between">
                        <div>
                          <p className="text-sm font-medium text-neutral-900">{item.name}</p>
                          {item.sku && <p className="text-xs text-neutral-400">SKU: {item.sku}</p>}
                        </div>
                        {isLow
                          ? <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-600"><AlertTriangle className="h-3 w-3" />Low</span>
                          : <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-600">OK</span>}
                      </div>
                      <p className="text-xs text-neutral-500">{item.current_stock} {item.unit} · min {item.minimum_stock} · {formatCost(item.cost_per_unit)}/unit</p>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => { setAdjustForm({ type: "stock_in", quantity: "", notes: "" }); setFormError(""); loadTransactions(item.id); setModal({ mode: "adjust", item }); }} className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs text-neutral-700 hover:bg-neutral-50">Adjust</button>
                        <button type="button" onClick={() => { setItemForm(toItemForm(item)); setFormError(""); setModal({ mode: "edit", item }); }} className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs text-neutral-700 hover:bg-neutral-50">Edit</button>
                        <button type="button" onClick={() => setModal({ mode: "delete", item })} className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs text-red-600 hover:bg-red-50">Delete</button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </>
      )}

      {/* Add / Edit item */}
      {(modal.mode === "create" || modal.mode === "edit") && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <div className="absolute inset-0 bg-neutral-900/30" onClick={() => setModal({ mode: "closed" })} aria-hidden="true" />
          <div className="relative z-10 w-full max-w-md rounded-xl border border-neutral-200 bg-white p-5 shadow-lg max-h-[90vh] overflow-y-auto">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-neutral-900">{modal.mode === "create" ? "Add item" : "Edit item"}</h2>
              <button type="button" onClick={() => setModal({ mode: "closed" })} className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100"><X className="h-4 w-4" /></button>
            </div>
            <form onSubmit={handleItemSubmit} className="space-y-4" noValidate>
              {formError && <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{formError}</span></div>}
              <div className="space-y-1.5">
                <label className={lc} htmlFor="invName">Item name <span className="text-red-500">*</span></label>
                <input id="invName" className={ic} value={itemForm.name} onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })} placeholder="e.g. Hyaluronic Acid Serum" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className={lc} htmlFor="invSku">SKU</label>
                  <input id="invSku" className={ic} value={itemForm.sku} onChange={(e) => setItemForm({ ...itemForm, sku: e.target.value })} placeholder="e.g. HA-001" />
                </div>
                <div className="space-y-1.5">
                  <label className={lc} htmlFor="invUnit">Unit <span className="text-red-500">*</span></label>
                  <input id="invUnit" className={ic} value={itemForm.unit} onChange={(e) => setItemForm({ ...itemForm, unit: e.target.value })} placeholder="pcs, ml, g…" />
                </div>
              </div>
              <div className="space-y-1.5">
                <label className={lc} htmlFor="invCat">Category</label>
                <select id="invCat" className={ic} value={itemForm.categoryId} onChange={(e) => setItemForm({ ...itemForm, categoryId: e.target.value })}>
                  <option value="">None</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className={lc} htmlFor="invMinStock">Min stock level</label>
                  <input id="invMinStock" type="number" min="0" className={ic} value={itemForm.minimumStock} onChange={(e) => setItemForm({ ...itemForm, minimumStock: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <label className={lc} htmlFor="invCost">Cost per unit (Rp)</label>
                  <input id="invCost" type="number" min="0" className={ic} value={itemForm.costPerUnit} onChange={(e) => setItemForm({ ...itemForm, costPerUnit: e.target.value })} />
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm text-neutral-600">
                <input type="checkbox" className="h-4 w-4 rounded border-neutral-300" checked={itemForm.isActive} onChange={(e) => setItemForm({ ...itemForm, isActive: e.target.checked })} />
                Active (visible in reports)
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModal({ mode: "closed" })} className="rounded-lg border border-neutral-200 px-4 py-2 text-sm text-neutral-700 hover:bg-neutral-50">Cancel</button>
                <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-60">
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}{modal.mode === "create" ? "Add item" : "Save changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Adjust stock */}
      {modal.mode === "adjust" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <div className="absolute inset-0 bg-neutral-900/30" onClick={() => setModal({ mode: "closed" })} aria-hidden="true" />
          <div className="relative z-10 w-full max-w-md rounded-xl border border-neutral-200 bg-white p-5 shadow-lg max-h-[90vh] overflow-y-auto">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-neutral-900">Adjust stock — {modal.item.name}</h2>
                <p className="text-xs text-neutral-400 mt-0.5">Current: {modal.item.current_stock} {modal.item.unit}</p>
              </div>
              <button type="button" onClick={() => setModal({ mode: "closed" })} className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100"><X className="h-4 w-4" /></button>
            </div>
            <form onSubmit={handleAdjust} className="space-y-4" noValidate>
              {formError && <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{formError}</span></div>}
              <div className="space-y-1.5">
                <label className={lc}>Transaction type</label>
                <div className="flex flex-wrap gap-2">
                  {TRANSACTION_TYPES.map((t) => (
                    <button key={t.value} type="button" onClick={() => setAdjustForm({ ...adjustForm, type: t.value })}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${adjustForm.type === t.value ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-200 text-neutral-600 hover:border-neutral-400"}`}>
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <label className={lc} htmlFor="adjQty">
                  {adjustForm.type === "adjustment" ? "New stock level" : "Quantity"} ({modal.item.unit}) <span className="text-red-500">*</span>
                </label>
                <input id="adjQty" type="number" min="0.01" step="0.01" className={ic} value={adjustForm.quantity} onChange={(e) => setAdjustForm({ ...adjustForm, quantity: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <label className={lc} htmlFor="adjNotes">Notes</label>
                <textarea id="adjNotes" className={`${ic} min-h-16 resize-y`} value={adjustForm.notes} onChange={(e) => setAdjustForm({ ...adjustForm, notes: e.target.value })} placeholder="Reason for adjustment…" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModal({ mode: "closed" })} className="rounded-lg border border-neutral-200 px-4 py-2 text-sm text-neutral-700 hover:bg-neutral-50">Cancel</button>
                <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-60">
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}Apply adjustment
                </button>
              </div>
            </form>
            {transactions.length > 0 && (
              <div className="mt-5 border-t border-neutral-100 pt-4">
                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-neutral-400">Recent transactions</p>
                <ul className="space-y-1.5">
                  {transactions.map((tx) => (
                    <li key={tx.id} className="flex items-center justify-between text-xs text-neutral-600">
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${transactionColor(tx.transaction_type)}`}>{transactionLabel(tx.transaction_type)}</span>
                      <span>{tx.previous_stock} → {tx.new_stock} {modal.item.unit}</span>
                      <span className="text-neutral-400">{tx.created_at.slice(0, 10)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      {modal.mode === "delete" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <div className="absolute inset-0 bg-neutral-900/30" onClick={() => setModal({ mode: "closed" })} aria-hidden="true" />
          <div className="relative z-10 w-full max-w-sm rounded-xl border border-neutral-200 bg-white p-5 shadow-lg">
            <h2 className="text-sm font-semibold text-neutral-900">Delete item?</h2>
            <p className="mt-1 text-sm text-neutral-500">&quot;{modal.item.name}&quot; and all its stock history will be removed permanently.</p>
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
