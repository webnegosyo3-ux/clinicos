import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { clientKey, tooManyRequests } from "@/lib/rate-limit";

// Reads clinic availability through the anon-scoped RPC; no session needed.
export const instant = false;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request) {
  if (tooManyRequests(`availability:${clientKey(request)}`)) {
    return NextResponse.json(
      { error: "too_many_requests" },
      { status: 429 }
    );
  }

  const url = new URL(request.url);
  const slug = url.searchParams.get("slug") ?? "";
  const serviceId = url.searchParams.get("serviceId") ?? "";
  const date = url.searchParams.get("date") ?? "";

  if (!slug || !UUID_PATTERN.test(serviceId) || !DATE_PATTERN.test(date)) {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("clinic_booking_slots", {
    p_slug: slug,
    p_service_id: serviceId,
    p_date: date,
  });

  if (error) {
    return NextResponse.json({ error: "availability_failed" }, { status: 500 });
  }

  return NextResponse.json(data);
}
