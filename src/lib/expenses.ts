export type ExpenseCategory = {
  id: string;
  name: string;
};

export type Expense = {
  id: string;
  category_id: string | null;
  category_name: string | null;
  description: string;
  amount: number;
  expense_date: string;
  payment_method: string;
  receipt_url: string | null;
  notes: string | null;
  created_at: string;
};

export const PAYMENT_METHODS = [
  { value: "cash",          label: "Cash" },
  { value: "gcash",         label: "GCash" },
  { value: "maya",          label: "Maya" },
  { value: "card",          label: "Card" },
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "other",         label: "Other" },
] as const;

export function paymentLabel(method: string): string {
  return PAYMENT_METHODS.find((m) => m.value === method)?.label ?? method;
}

export function formatAmount(amount: number): string {
  return `Rp ${new Intl.NumberFormat("id-ID").format(amount)}`;
}
