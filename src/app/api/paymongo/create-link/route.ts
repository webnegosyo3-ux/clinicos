import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { clientKey, tooManyRequests } from "@/lib/rate-limit";

/**
 * Creates a PayMongo Payment Link for a given invoice.
 * Server-side only — the secret key never leaves this file.
 * Returns the checkout_url for the merchant to share with the customer.
 */
export const instant = false;

export async function POST(request: Request) {
  if (tooManyRequests(`paymongo:${clientKey(request)}`, 20)) {
    return NextResponse.json({ ok: false, error: "too_many_requests" }, { status: 429 });
  }

  const secretKey = process.env.PAYMONGO_SECRET_KEY;
  if (!secretKey) {
    return NextResponse.json({ ok: false, error: "paymongo_not_configured" }, { status: 503 });
  }

  let body: { invoiceId?: string; amount?: number; description?: string };
  try { body = await request.json(); }
  catch { return NextResponse.json({ ok: false, error: "invalid_request" }, { status: 400 }); }

  const { invoiceId, amount, description } = body;
  if (!invoiceId || !amount || amount <= 0) {
    return NextResponse.json({ ok: false, error: "invalid_request" }, { status: 400 });
  }

  // Verify this invoice belongs to the authenticated merchant's clinic.
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, error: "unauthenticated" }, { status: 401 });

  const { data: invoice } = await supabase
    .from("invoices")
    .select("id, clinic_id, invoice_number, total_amount")
    .eq("id", invoiceId)
    .maybeSingle();
  if (!invoice) return NextResponse.json({ ok: false, error: "invoice_not_found" }, { status: 404 });

  // PayMongo amount is in centavos (PHP × 100).
  const amountCentavos = Math.round(amount * 100);

  const pmRes = await fetch("https://api.paymongo.com/v1/links", {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${secretKey}:`).toString("base64")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      data: {
        attributes: {
          amount: amountCentavos,
          description: description ?? `Invoice ${invoice.invoice_number}`,
          remarks: invoice.invoice_number,
        },
      },
    }),
  });

  if (!pmRes.ok) {
    const err = await pmRes.json().catch(() => ({}));
    return NextResponse.json(
      { ok: false, error: "paymongo_error", detail: err },
      { status: 502 }
    );
  }

  const pmData = await pmRes.json();
  const checkoutUrl: string = pmData?.data?.attributes?.checkout_url ?? "";
  const pmId: string = pmData?.data?.id ?? "";

  // Record a pending payment row so we can match it when the webhook fires.
  await supabase.from("payments").insert({
    clinic_id: invoice.clinic_id,
    invoice_id: invoiceId,
    amount,
    payment_method: "paymongo",
    paymongo_id: pmId,
    paymongo_status: "pending",
    notes: `PayMongo link created`,
  });

  return NextResponse.json({ ok: true, checkoutUrl, pmId });
}
