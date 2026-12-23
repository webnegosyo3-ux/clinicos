import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { clientKey, tooManyRequests } from "@/lib/rate-limit";

// Creates a booking through the anon-scoped RPC, which validates everything
// again inside Postgres. No session and no service role key are involved.
export const instant = false;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE_PATTERN = /^[+\d][\d\s()\-+]{5,}$/;
const TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T[\d:.+Z-]+$/;

type CreateBody = {
  slug?: string;
  serviceId?: string;
  startsAt?: string;
  endsAt?: string;
  fullName?: string;
  phone?: string;
  email?: string;
  appointmentConsent?: boolean;
  smsConsent?: boolean;
  emailConsent?: boolean;
  website?: string; // honeypot: must stay empty
};

export async function POST(request: Request) {
  if (tooManyRequests(`create:${clientKey(request)}`)) {
    return NextResponse.json(
      { ok: false, error: "too_many_requests" },
      { status: 429 }
    );
  }

  let body: CreateBody;
  try {
    body = (await request.json()) as CreateBody;
  } catch {
    return NextResponse.json(
      { ok: false, error: "invalid_request" },
      { status: 400 }
    );
  }

  if (body.website) {
    // Silently reject honeypot submissions.
    return NextResponse.json({ ok: true, reference: "PENDING" });
  }

  const slug = body.slug?.trim() ?? "";
  const serviceId = body.serviceId ?? "";
  const startsAt = body.startsAt ?? "";
  const endsAt = body.endsAt ?? "";
  const fullName = body.fullName?.trim() ?? "";
  const phone = body.phone?.trim() ?? "";
  const email = body.email?.trim().toLowerCase() ?? "";

  if (
    !slug ||
    !UUID_PATTERN.test(serviceId) ||
    !TIMESTAMP_PATTERN.test(startsAt) ||
    !TIMESTAMP_PATTERN.test(endsAt)
  ) {
    return NextResponse.json(
      { ok: false, error: "invalid_request" },
      { status: 400 }
    );
  }
  if (!fullName || fullName.length > 120) {
    return NextResponse.json(
      { ok: false, error: "invalid_customer_info" },
      { status: 400 }
    );
  }
  if (!phone || !PHONE_PATTERN.test(phone) || phone.length > 32) {
    return NextResponse.json(
      { ok: false, error: "invalid_customer_info" },
      { status: 400 }
    );
  }
  if (email && (!EMAIL_PATTERN.test(email) || email.length > 160)) {
    return NextResponse.json(
      { ok: false, error: "invalid_email" },
      { status: 400 }
    );
  }
  if (body.appointmentConsent !== true) {
    return NextResponse.json(
      { ok: false, error: "appointment_consent_required" },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("clinic_create_booking", {
    p_slug: slug,
    p_service_id: serviceId,
    p_starts_at: startsAt,
    p_ends_at: endsAt,
    p_full_name: fullName,
    p_phone: phone,
    p_email: email || null,
    p_appointment_consent: true,
    p_sms_consent: body.smsConsent === true,
    p_email_consent: body.emailConsent === true,
  });

  if (error) {
    return NextResponse.json(
      { ok: false, error: "booking_failed" },
      { status: 500 }
    );
  }

  const result = data as {
    ok?: boolean;
    reference?: string;
    error?: string;
    staff_name?: string | null;
  };
  if (!result?.ok) {
    return NextResponse.json(
      { ok: false, error: result?.error ?? "booking_failed" },
      { status: 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    reference: result.reference,
    staffName: result.staff_name ?? null,
  });
}
