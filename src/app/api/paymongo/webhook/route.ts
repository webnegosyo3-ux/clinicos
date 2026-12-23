import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * PayMongo webhook receiver.
 * Verifies the signature and marks the payment record as paid or failed.
 * Uses the admin client so it can write without an auth session.
 *
 * To register:
 *   POST https://api.paymongo.com/v1/webhooks
 *   url: https://your-domain.com/api/paymongo/webhook
 *   events: ["payment.paid", "payment.failed"]
 */
export async function POST(request: Request) {
  const webhookSecret = process.env.PAYMONGO_WEBHOOK_SECRET;
  const rawBody = await request.text();

  // Verify PayMongo signature
  if (webhookSecret) {
    const signatureHeader = request.headers.get("paymongo-signature") ?? "";
    const parts = Object.fromEntries(
      signatureHeader.split(",").map((part) => part.split("=") as [string, string])
    );
    const timestamp = parts["t"];
    const receivedHmac = parts["te"] ?? parts["li"];

    if (timestamp && receivedHmac) {
      const { createHmac } = await import("crypto");
      const payload = `${timestamp}.${rawBody}`;
      const expected = createHmac("sha256", webhookSecret)
        .update(payload)
        .digest("hex");
      if (expected !== receivedHmac) {
        return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
      }
    }
  }

  let event: { type?: string; data?: { attributes?: { payment_intent_id?: string; id?: string; status?: string } } };
  try { event = JSON.parse(rawBody); }
  catch { return NextResponse.json({ error: "invalid_body" }, { status: 400 }); }

  const eventType = event?.type ?? "";
  const pmId = event?.data?.attributes?.payment_intent_id ?? event?.data?.attributes?.id ?? "";
  const status = event?.type === "payment.paid" ? "paid" : "failed";

  if (!pmId || !["payment.paid", "payment.failed"].includes(eventType)) {
    return NextResponse.json({ received: true });
  }

  const admin = createAdminClient();
  await admin
    .from("payments")
    .update({
      paymongo_status: status,
      paid_at: status === "paid" ? new Date().toISOString() : null,
    })
    .eq("paymongo_id", pmId);

  return NextResponse.json({ received: true });
}
