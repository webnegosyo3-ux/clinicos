export type InventoryCategory = {
  id: string;
  name: string;
  description: string | null;
};

export type InventoryItem = {
  id: string;
  category_id: string | null;
  category_name: string | null;
  name: string;
  sku: string | null;
  description: string | null;
  unit: string;
  current_stock: number;
  minimum_stock: number;
  cost_per_unit: number;
  is_active: boolean;
};

export type StockTransaction = {
  id: string;
  transaction_type: "stock_in" | "stock_out" | "adjustment" | "restock";
  quantity: number;
  previous_stock: number;
  new_stock: number;
  notes: string | null;
  created_at: string;
};

export const TRANSACTION_TYPES = [
  { value: "stock_in",    label: "Stock In",    color: "bg-emerald-50 text-emerald-600" },
  { value: "stock_out",   label: "Stock Out",   color: "bg-red-50 text-red-600" },
  { value: "restock",     label: "Restock",     color: "bg-sky-50 text-sky-600" },
  { value: "adjustment",  label: "Adjustment",  color: "bg-amber-50 text-amber-600" },
] as const;

export function transactionLabel(type: string): string {
  return TRANSACTION_TYPES.find((t) => t.value === type)?.label ?? type;
}
export function transactionColor(type: string): string {
  return TRANSACTION_TYPES.find((t) => t.value === type)?.color ?? "bg-neutral-100 text-neutral-500";
}

export function formatCost(amount: number): string {
  return `Rp ${new Intl.NumberFormat("id-ID").format(amount)}`;
}
