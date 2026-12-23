export type PaymentMethod =
  | "cash" | "gcash" | "maya" | "card"
  | "bank_transfer" | "paymongo" | "other";

export const PAYMENT_METHODS: { value: PaymentMethod; label: string; icon: string }[] = [
  { value: "cash",          label: "Cash",          icon: "💵" },
  { value: "gcash",         label: "GCash",         icon: "📱" },
  { value: "maya",          label: "Maya",          icon: "📲" },
  { value: "card",          label: "Card",          icon: "💳" },
  { value: "bank_transfer", label: "Bank Transfer", icon: "🏦" },
  { value: "paymongo",      label: "PayMongo",      icon: "🔗" },
  { value: "other",         label: "Other",         icon: "🔖" },
];

export function paymentLabel(method: string): string {
  return PAYMENT_METHODS.find((m) => m.value === method)?.label ?? method;
}

export type InvoiceStatus = "draft" | "sent" | "paid" | "void";

export const INVOICE_STATUS_STYLES: Record<InvoiceStatus, string> = {
  draft: "bg-neutral-100 text-neutral-500",
  sent:  "bg-amber-50 text-amber-600",
  paid:  "bg-emerald-50 text-emerald-600",
  void:  "bg-red-50 text-red-500",
};

export type InvoiceItem = {
  id?: string;
  description: string;
  quantity: number;
  unit_price: number;
  amount: number;
};

export type Invoice = {
  id: string;
  booking_id: string | null;
  customer_id: string | null;
  customer_name: string | null;
  invoice_number: string;
  status: InvoiceStatus;
  subtotal: number;
  discount_amount: number;
  total_amount: number;
  notes: string | null;
  due_date: string | null;
  created_at: string;
  items: InvoiceItem[];
  payments: PaymentRecord[];
  amount_paid: number;
  amount_due: number;
};

export type PaymentRecord = {
  id: string;
  amount: number;
  payment_method: PaymentMethod;
  reference_number: string | null;
  paymongo_id: string | null;
  paymongo_status: string | null;
  notes: string | null;
  paid_at: string | null;
  created_at: string;
};

export type PaymentConfig = {
  gcash_qr_url: string | null;
  gcash_number: string | null;
  maya_qr_url: string | null;
  maya_number: string | null;
  bank_name: string | null;
  bank_account_name: string | null;
  bank_account_number: string | null;
  paymongo_enabled: boolean;
  currency: string;
};

export function formatPHP(amount: number): string {
  return `₱ ${new Intl.NumberFormat("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)}`;
}
