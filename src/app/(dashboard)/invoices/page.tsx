import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Invoice, PaymentConfig } from "@/lib/payments";
import { InvoicesClient } from "./invoices-client";

export const instant = false;

export default async function InvoicesPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: clinic } = await supabase
    .from("clinics")
    .select("id, name, gcash_qr_url, gcash_number, maya_qr_url, maya_number, bank_name, bank_account_name, bank_account_number, paymongo_enabled, currency")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  const config: PaymentConfig = {
    gcash_qr_url:        clinic?.gcash_qr_url        ?? null,
    gcash_number:        clinic?.gcash_number        ?? null,
    maya_qr_url:         clinic?.maya_qr_url         ?? null,
    maya_number:         clinic?.maya_number         ?? null,
    bank_name:           clinic?.bank_name           ?? null,
    bank_account_name:   clinic?.bank_account_name   ?? null,
    bank_account_number: clinic?.bank_account_number ?? null,
    paymongo_enabled:    clinic?.paymongo_enabled     ?? false,
    currency:            clinic?.currency             ?? "PHP",
  };

  let invoices: Invoice[] = [];
  let loadError: string | null = null;

  if (clinic) {
    const { data: invData, error: invErr } = await supabase
      .from("invoices")
      .select(`
        id, booking_id, customer_id, invoice_number, status,
        subtotal, discount_amount, total_amount, notes, due_date, created_at,
        customers(full_name),
        invoice_items(id, description, quantity, unit_price, amount),
        payments(id, amount, payment_method, reference_number, paymongo_id, paymongo_status, notes, paid_at, created_at)
      `)
      .order("created_at", { ascending: false });

    if (invErr) {
      loadError = invErr.message;
    } else {
      invoices = (invData as unknown as {
        id: string; booking_id: string | null; customer_id: string | null;
        invoice_number: string; status: Invoice["status"];
        subtotal: number; discount_amount: number; total_amount: number;
        notes: string | null; due_date: string | null; created_at: string;
        customers: { full_name: string } | null;
        invoice_items: Invoice["items"];
        payments: Invoice["payments"];
      }[]).map((r) => {
        const paid = (r.payments ?? []).filter((p) => !p.paymongo_status || p.paymongo_status === "paid").reduce((s, p) => s + Number(p.amount), 0);
        return {
          id: r.id,
          booking_id: r.booking_id,
          customer_id: r.customer_id,
          customer_name: r.customers?.full_name ?? null,
          invoice_number: r.invoice_number,
          status: r.status,
          subtotal: Number(r.subtotal),
          discount_amount: Number(r.discount_amount),
          total_amount: Number(r.total_amount),
          notes: r.notes,
          due_date: r.due_date,
          created_at: r.created_at,
          items: (r.invoice_items ?? []).map((i) => ({
            id: i.id, description: i.description,
            quantity: Number(i.quantity), unit_price: Number(i.unit_price), amount: Number(i.amount),
          })),
          payments: (r.payments ?? []).map((p) => ({
            id: p.id, amount: Number(p.amount), payment_method: p.payment_method,
            reference_number: p.reference_number, paymongo_id: p.paymongo_id,
            paymongo_status: p.paymongo_status, notes: p.notes, paid_at: p.paid_at, created_at: p.created_at,
          })),
          amount_paid: paid,
          amount_due: Math.max(0, Number(r.total_amount) - paid),
        };
      });
    }
  }

  // Customers and bookings for the create invoice dropdown
  const [custRes, bkRes] = await Promise.all([
    clinic ? supabase.from("customers").select("id, full_name").order("full_name") : Promise.resolve({ data: [], error: null }),
    clinic ? supabase.from("bookings").select("id, starts_at, customers(full_name), services(name, price)").eq("status", "confirmed").order("starts_at", { ascending: false }).limit(50) : Promise.resolve({ data: [], error: null }),
  ]);

  return (
    <InvoicesClient
      clinicId={clinic?.id ?? null}
      clinicName={clinic?.name ?? null}
      config={config}
      initialInvoices={invoices}
      customers={(custRes.data as unknown as { id: string; full_name: string }[]) ?? []}
      loadError={loadError}
    />
  );
}
