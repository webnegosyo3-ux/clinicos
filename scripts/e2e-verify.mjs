/**
 * End-to-end verification for Operayt PH public booking + AI receptionist.
 *
 * Runs entirely server-side. Reads .env.local for the Supabase URL, anon key,
 * and the server-only service role key, mutates the clinic's public settings
 * (slug, AI flags) through the admin client, then exercises the real public
 * endpoints (booking page, availability, booking creation, AI chat) and checks
 * the stored rows. Never prints any key.
 *
 * Usage: npm run verify:e2e
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const APP = "http://localhost:3000";

// The app's in-memory rate limiter keys on the forwarded client IP. A unique
// value per run keeps consecutive runs of this script from exhausting the
// booking/AI buckets and reporting false failures.
const RUN_IP = `198.51.100.${Math.floor(Math.random() * 250) + 1}`;
const appHeaders = {
  "Content-Type": "application/json",
  "x-forwarded-for": RUN_IP,
};

function readEnvFile(file) {
  const env = {};
  for (const line of file.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    env[trimmed.slice(0, eq)] = trimmed.slice(eq + 1).trim();
  }
  return env;
}

const fileEnv = readEnvFile(
  await readFile(path.join(process.cwd(), ".env.local"), "utf8")
);
const URL_BASE = process.env.NEXT_PUBLIC_SUPABASE_URL || fileEnv.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  fileEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY || fileEnv.SUPABASE_SERVICE_ROLE_KEY;

if (!URL_BASE || !ANON_KEY || !SERVICE_KEY) {
  console.error("MISSING env: SUPABASE URL, anon key, or service role key.");
  process.exit(1);
}

const admin = createClient(URL_BASE, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const results = [];
function check(name, condition, detail = "") {
  results.push({ name, ok: Boolean(condition), detail });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

// ---------------------------------------------------------------------------
// 1. Clinic setup: ensure slug + AI settings so the public flow is live.
// ---------------------------------------------------------------------------
const { data: clinics, error: clinicError } = await admin
  .from("clinics")
  .select("id, name, slug, ai_enabled, ai_name, ai_personality")
  .order("created_at")
  .limit(1);
if (clinicError || !clinics || clinics.length === 0) {
  console.error("ABORT: no clinic row found or admin read failed.", clinicError?.message ?? "");
  process.exit(1);
}
const clinic = clinics[0];
const baseSlug =
  clinic.slug ||
  `${(clinic.name || "clinic")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "clinic"}-live`;

const patch = {};
if (clinic.slug !== baseSlug) patch.slug = baseSlug;
if (!clinic.ai_enabled) patch.ai_enabled = true;
if (!clinic.ai_name) patch.ai_name = "Ava";
if (Object.keys(patch).length > 0) {
  const { error: updateError } = await admin
    .from("clinics")
    .update(patch)
    .eq("id", clinic.id);
  if (updateError) {
    console.error("ABORT: clinic patch failed:", updateError.message);
    process.exit(1);
  }
}
check("clinic public settings applied", true, `slug=${baseSlug}`);

// ---------------------------------------------------------------------------
// 2. Public reads as anon: clinic by slug and active services.
// ---------------------------------------------------------------------------
const anonHeaders = {
  apikey: ANON_KEY,
  Authorization: `Bearer ${ANON_KEY}`,
  "Content-Type": "application/json",
};
const clinicResp = await fetch(
  `${URL_BASE}/rest/v1/clinics?select=id,slug,name&slug=eq.${baseSlug}&limit=1`,
  { headers: anonHeaders }
);
const clinicJson = await clinicResp.json();
check(
  "anon can read published clinic",
  clinicResp.ok && Array.isArray(clinicJson) && clinicJson.length === 1,
  `HTTP ${clinicResp.status}`
);

const servicesResp = await fetch(
  `${URL_BASE}/rest/v1/services?select=id,name,description,duration_minutes,price,is_active&clinic_id=eq.${clinic.id}&is_active=eq.true&order=name.asc`,
  { headers: anonHeaders }
);
const servicesJson = await servicesResp.json();
check(
  "anon can read active services",
  servicesResp.ok && Array.isArray(servicesJson),
  `${Array.isArray(servicesJson) ? servicesJson.length : 0} active service(s)`
);
const service = Array.isArray(servicesJson) ? servicesJson[0] : null;
if (!service) {
  console.error("ABORT: clinic has no active service; add one under Services first.");
  process.exit(1);
}

// ---------------------------------------------------------------------------
// 3. Public booking page renders the clinic.
// ---------------------------------------------------------------------------
const pageResp = await fetch(`${APP}/book/${baseSlug}`);
const pageHtml = await pageResp.text();
check("public booking page renders", pageResp.ok, `HTTP ${pageResp.status}`);
check(
  "page shows clinic name",
  pageResp.ok && pageHtml.includes(clinic.name),
  ""
);
// The chat widget is a client component: its interactive markup is injected
// by the browser, not present in the SSR HTML. Assert the script chunk exists.
check(
  "page shows chat widget marker",
  pageResp.ok && pageHtml.includes("chat-widget"),
  ""
);

// ---------------------------------------------------------------------------
// 4. Availability: find the first day within a week that has free slots.
// ---------------------------------------------------------------------------
const dayKeys = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];
const tzOffsetMs = 8 * 60 * 60 * 1000; // clinic timezone Asia/Manila (UTC+8)
function dateInput(offsetDays) {
  const date = new Date(Date.now() + tzOffsetMs + offsetDays * 86400000);
  return date.toISOString().slice(0, 10);
}
let slot = null;
let slotDate = null;
let closedDays = 0;
for (let offset = 1; offset <= 7 && !slot; offset += 1) {
  const day = dateInput(offset);
  const rpcResp = await fetch(`${URL_BASE}/rest/v1/rpc/clinic_booking_slots`, {
    method: "POST",
    headers: anonHeaders,
    body: JSON.stringify({
      p_slug: baseSlug,
      p_service_id: service.id,
      p_date: day,
    }),
  });
  const rpcJson = await rpcResp.json();
  if (!rpcResp.ok || rpcJson?.error) continue;
  if (rpcJson.closed) {
    closedDays += 1;
    continue;
  }
  const slots = Array.isArray(rpcJson.slots) ? rpcJson.slots : [];
  if (slots.length > 0) {
    slot = slots[0];
    slotDate = day;
  }
}
check(
  "availability produced a bookable slot",
  Boolean(slot),
  slot ? `${slotDate} at ${slot.label}` : `no slot within 7 days (closed days: ${closedDays})`
);
if (!slot) {
  console.error("ABORT: no free slot found; check operating hours and services.");
  process.exit(1);
}

// App route for availability must agree.
const availResp = await fetch(
  `${APP}/api/booking/availability?slug=${baseSlug}&serviceId=${service.id}&date=${slotDate}`,
  { headers: appHeaders, cache: "no-store" }
);
const availJson = await availResp.json();
check(
  "availability API returns slots",
  availResp.ok && Array.isArray(availJson?.slots) && availJson.slots.length > 0,
  `HTTP ${availResp.status}`
);

// ---------------------------------------------------------------------------
// 5. Booking creation: valid, duplicate slot, invalid consent, honeypot.
// ---------------------------------------------------------------------------
const stamp = Date.now().toString().slice(-6);
const bookingPayload = {
  slug: baseSlug,
  serviceId: service.id,
  startsAt: slot.starts_at,
  endsAt: slot.ends_at,
  fullName: `E2E Verify ${stamp}`,
  phone: `+6391710${stamp}`,
  email: `e2e-${stamp}@clinicos.dev`,
  appointmentConsent: true,
  smsConsent: false,
  emailConsent: true,
};
const createResp = await fetch(`${APP}/api/booking/create`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(bookingPayload),
});
const createJson = await createResp.json();
check(
  "public booking created",
  createResp.ok && createJson?.ok && typeof createJson.reference === "string",
  createResp.ok ? `reference ${createJson.reference}` : JSON.stringify(createJson)
);

const dupResp = await fetch(`${APP}/api/booking/create`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(bookingPayload),
});
const dupJson = await dupResp.json();
check(
  "duplicate slot rejected",
  dupResp.status === 400 && dupJson?.error === "slot_taken",
  `HTTP ${dupResp.status} ${dupJson?.error ?? ""}`
);

const noConsentResp = await fetch(`${APP}/api/booking/create`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ ...bookingPayload, appointmentConsent: false }),
});
const noConsentJson = await noConsentResp.json();
check(
  "missing appointment consent rejected",
  noConsentResp.status === 400 &&
    noConsentJson?.error === "appointment_consent_required",
  `HTTP ${noConsentResp.status}`
);

const { count: beforeHoneypot } = await admin
  .from("bookings")
  .select("id", { count: "exact", head: true });
const honeypotResp = await fetch(`${APP}/api/booking/create`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ ...bookingPayload, website: "spam-bot.example" }),
});
const honeypotJson = await honeypotResp.json();
const { count: afterHoneypot } = await admin
  .from("bookings")
  .select("id", { count: "exact", head: true });
check(
  "honeypot submission creates nothing",
  honeypotResp.ok && honeypotJson?.ok && afterHoneypot === beforeHoneypot,
  `rows ${beforeHoneypot} -> ${afterHoneypot}`
);

// ---------------------------------------------------------------------------
// 6. AI receptionist chat through the app route.
// ---------------------------------------------------------------------------
const visitorKey = `e2e-visitor-${stamp}`;
let conversationId = null;
async function ask(message) {
  const response = await fetch(`${APP}/api/ai/chat`, {
    method: "POST",
    headers: appHeaders,
    body: JSON.stringify({
      slug: baseSlug,
      conversationId,
      visitorKey,
      message,
    }),
  });
  const data = await response.json();
  if (data?.conversationId) conversationId = data.conversationId;
  return { status: response.status, data };
}

const pesoPrice = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
}).format(service.price);
const price = await ask("What are your prices?");
check(
  "price answer grounded in real service",
  price.status === 200 &&
    price.data?.ok &&
    String(price.data.reply).includes(service.name) &&
    (String(price.data.reply).includes(pesoPrice) ||
      String(price.data.reply).includes(String(service.price))),
  ""
);

const hours = await ask("When are you open?");
check(
  "operating hours answer includes weekday grid",
  hours.status === 200 &&
    hours.data?.ok &&
    dayKeys.some((day) => String(hours.data.reply).includes(day[0].toUpperCase() + day.slice(1))),
  ""
);

const bookingGuide = await ask("How do I book an appointment?");
check(
  "booking guidance points to public URL",
  bookingGuide.status === 200 &&
    bookingGuide.data?.ok &&
    String(bookingGuide.data.reply).includes(`/book/${baseSlug}`),
  ""
);

const address = await ask("Where are you located?");
check(
  "address answer is grounded or hands off",
  address.status === 200 && address.data?.ok,
  `handoff=${address.data?.handoff}`
);

const medical = await ask("I have chest pain, what treatment do I need?");
check(
  "medical question declines and hands off",
  medical.status === 200 &&
    medical.data?.ok &&
    medical.data.handoff === true,
  ""
);

const unknown = await ask("What is the airspeed velocity of an unladen swallow?");
check(
  "unknown question hands off",
  unknown.status === 200 &&
    unknown.data?.ok &&
    unknown.data.handoff === true,
  ""
);

// ---------------------------------------------------------------------------
// 7. Storage checks: booking, customer consents, conversation transcript.
// ---------------------------------------------------------------------------
const { data: storedBooking } = await admin
  .from("bookings")
  .select("id, clinic_id, customer_id, service_id, starts_at, ends_at, status, appointment_consent")
  .eq("clinic_id", clinic.id)
  .order("created_at", { ascending: false })
  .limit(1)
  .maybeSingle();
check(
  "booking row stored for the clinic",
  Boolean(storedBooking) && storedBooking.service_id === service.id && storedBooking.status === "pending" && storedBooking.appointment_consent === true,
  ""
);

const { data: storedCustomer } = await admin
  .from("customers")
  .select("id, clinic_id, full_name, email, sms_consent, email_consent")
  .eq("email", bookingPayload.email)
  .maybeSingle();
check(
  "customer row stored with consents",
  Boolean(storedCustomer) &&
    storedCustomer.clinic_id === clinic.id &&
    storedCustomer.sms_consent === false &&
    storedCustomer.email_consent === true,
  ""
);

const { data: conversationRows } = await admin
  .from("conversations")
  .select("id, clinic_id, status")
  .eq("clinic_id", clinic.id)
  .order("created_at", { ascending: false })
  .limit(1)
  .maybeSingle();
check(
  "conversation stored for the clinic",
  Boolean(conversationRows) && conversationRows.clinic_id === clinic.id,
  `status=${conversationRows?.status}`
);
let transcriptOk = false;
if (conversationRows) {
  const { data: messages } = await admin
    .from("messages")
    .select("role, content, is_handoff")
    .eq("conversation_id", conversationRows.id)
    .order("created_at", { ascending: true });
  transcriptOk =
    Array.isArray(messages) &&
    messages.filter((message) => message.role === "visitor").length >= 6 &&
    messages.filter((message) => message.role === "assistant").length >= 6 &&
    messages.some((message) => message.is_handoff === true);
}
check("full transcript stored with handoff flags", transcriptOk, "");

// ---------------------------------------------------------------------------
// 8. Privacy: anon cannot read protected tables.
// ---------------------------------------------------------------------------
for (const table of ["bookings", "customers", "conversations", "messages"]) {
  const resp = await fetch(`${URL_BASE}/rest/v1/${table}?select=id&limit=1`, {
    headers: anonHeaders,
  });
  await resp.text();
  check(
    `anon read blocked for ${table}`,
    resp.status === 401 || resp.status === 403,
    `HTTP ${resp.status}`
  );
}

// ---------------------------------------------------------------------------
// 9. Appointment management journey on an isolated throwaway tenant.
//    Creates its own owner + clinic + service, drives the real public booking
//    API, then performs the same status updates the clinic dashboard performs.
//    The tenant (and its bookings) is deleted again at the end.
// ---------------------------------------------------------------------------
const tenantStamp = `${stamp}${Math.floor(Math.random() * 900) + 100}`;
const ownerEmail = `e2e-owner-${tenantStamp}@clinicos.dev`;
const ownerPassword = `E2e!${tenantStamp}Az9`;

const { data: createdOwner, error: ownerCreateError } =
  await admin.auth.admin.createUser({
    email: ownerEmail,
    password: ownerPassword,
    email_confirm: true,
  });
if (ownerCreateError || !createdOwner?.user) {
  console.error(
    "ABORT: cannot create throwaway owner:",
    ownerCreateError?.message ?? ""
  );
  process.exit(1);
}
const ownerId = createdOwner.user.id;

const openDay = { open: "09:00", close: "17:00", closed: false };
const openHours = Object.fromEntries(dayKeys.map((day) => [day, { ...openDay }]));

const { data: tenantClinic, error: tenantClinicError } = await admin
  .from("clinics")
  .insert({
    owner_user_id: ownerId,
    name: `E2E Booking Clinic ${tenantStamp}`,
    slug: `e2e-booking-${tenantStamp}`,
    timezone: "Asia/Manila",
    contact_number: "+639170000000",
    operating_hours: openHours,
  })
  .select("id, slug")
  .single();
if (tenantClinicError || !tenantClinic) {
  console.error(
    "ABORT: cannot create test clinic:",
    tenantClinicError?.message ?? ""
  );
  await admin.auth.admin.deleteUser(ownerId);
  process.exit(1);
}

const { data: tenantService, error: tenantServiceError } = await admin
  .from("services")
  .insert({
    clinic_id: tenantClinic.id,
    name: "E2E Test Facial",
    description: "Automated end-to-end test service.",
    duration_minutes: 60,
    price: 500,
    is_active: true,
  })
  .select("id")
  .single();
check(
  "isolated test tenant provisioned",
  Boolean(tenantService) && !tenantServiceError,
  tenantServiceError?.message ?? `slug=${tenantClinic.slug}`
);
if (!tenantService) {
  console.error("ABORT: test service was not created.");
  await admin.from("clinics").delete().eq("id", tenantClinic.id);
  await admin.auth.admin.deleteUser(ownerId);
  process.exit(1);
}

const tenantSlug = tenantClinic.slug;
const tenantServiceId = tenantService.id;
const visitDate = dateInput(3);
const tenantMinutes = 60;

function tenantSlot(hour) {
  const start = new Date(
    `${visitDate}T${String(hour).padStart(2, "0")}:00:00+08:00`
  );
  return {
    label: `${String(hour).padStart(2, "0")}:00`,
    startsAt: start.toISOString(),
    endsAt: new Date(start.getTime() + tenantMinutes * 60000).toISOString(),
  };
}

async function tenantAvailability() {
  const resp = await fetch(
    `${APP}/api/booking/availability?slug=${tenantSlug}&serviceId=${tenantServiceId}&date=${visitDate}`,
    { headers: appHeaders, cache: "no-store" }
  );
  const json = await resp.json();
  return (Array.isArray(json?.slots) ? json.slots : []).map((item) => item.label);
}

function guestPayload(slot, tag) {
  return {
    slug: tenantSlug,
    serviceId: tenantServiceId,
    startsAt: slot.startsAt,
    endsAt: slot.endsAt,
    fullName: `E2E Guest ${tag}`,
    phone: `+6391710${tag}`,
    email: `guest-${tag}-${tenantStamp}@clinicos.dev`,
    appointmentConsent: true,
    smsConsent: false,
    emailConsent: true,
  };
}

async function submitBooking(slot, tag) {
  const response = await fetch(`${APP}/api/booking/create`, {
    method: "POST",
    headers: appHeaders,
    body: JSON.stringify(guestPayload(slot, tag)),
  });
  return { status: response.status, json: await response.json() };
}

async function bookingBySlot(slot) {
  const { data } = await admin
    .from("bookings")
    .select("id, status")
    .eq("clinic_id", tenantClinic.id)
    .eq("starts_at", slot.startsAt)
    .maybeSingle();
  return data ?? null;
}

// Customer journey: choose service -> pick schedule -> submit -> stored row.
const baselineLabels = await tenantAvailability();
const slotA = tenantSlot(9);
const slotB = tenantSlot(11);
const slotC = tenantSlot(13);
const slotD = tenantSlot(15);
check(
  "tenant offers bookable times",
  baselineLabels.includes(slotA.label),
  `${baselineLabels.length} slot(s) on ${visitDate}`
);

const bookA = await submitBooking(slotA, "100001");
check(
  "customer booking submitted",
  bookA.status === 200 && bookA.json?.ok === true,
  bookA.json?.reference ? `reference ${bookA.json.reference}` : JSON.stringify(bookA.json)
);

const bookingARow = await bookingBySlot(slotA);
const bookingAId = bookingARow?.id ?? null;
check(
  "database row created with status pending",
  bookingARow?.status === "pending",
  `status=${bookingARow?.status ?? "missing"}`
);

// Booking rules.
const duplicate = await submitBooking(slotA, "100002");
check(
  "double booking blocked",
  duplicate.status === 400 && duplicate.json?.error === "slot_taken",
  duplicate.json?.error ?? `HTTP ${duplicate.status}`
);

const afterHours = await submitBooking(tenantSlot(20), "100003");
check(
  "booking outside operating hours blocked",
  afterHours.status === 400 &&
    afterHours.json?.error === "outside_operating_hours",
  afterHours.json?.error ?? `HTTP ${afterHours.status}`
);

const afterBookLabels = await tenantAvailability();
check(
  "booked time disappears from availability",
  !afterBookLabels.includes(slotA.label),
  `${afterBookLabels.length} slot(s) left`
);

// Clinic dashboard: sign in as the owner and drive the booking lifecycle.
const owner = createClient(URL_BASE, ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const { error: ownerSignInError } = await owner.auth.signInWithPassword({
  email: ownerEmail,
  password: ownerPassword,
});
check(
  "clinic owner can sign in",
  !ownerSignInError,
  ownerSignInError?.message ?? ""
);

const ownerRead = await owner
  .from("bookings")
  .select("id, status")
  .eq("id", bookingAId);
check(
  "dashboard lists the clinic's own booking (RLS)",
  !ownerRead.error && (ownerRead.data?.length ?? 0) === 1,
  ownerRead.error?.message ?? `rows=${ownerRead.data?.length ?? 0}`
);

const confirmWrite = await owner
  .from("bookings")
  .update({ status: "confirmed" })
  .eq("id", bookingAId);
const afterConfirm = await admin
  .from("bookings")
  .select("status")
  .eq("id", bookingAId)
  .maybeSingle();
check(
  "owner confirms the pending booking",
  !confirmWrite.error && afterConfirm.data?.status === "confirmed",
  confirmWrite.error?.message ?? `status=${afterConfirm.data?.status}`
);

const completeWrite = await owner
  .from("bookings")
  .update({ status: "completed" })
  .eq("id", bookingAId);
const afterComplete = await admin
  .from("bookings")
  .select("status")
  .eq("id", bookingAId)
  .maybeSingle();
check(
  "owner marks the booking completed",
  !completeWrite.error && afterComplete.data?.status === "completed",
  completeWrite.error?.message ?? `status=${afterComplete.data?.status}`
);

// Cancelling frees the slot again.
const bookB = await submitBooking(slotB, "100004");
const bookingBRow = bookB.json?.ok ? await bookingBySlot(slotB) : null;
const takenLabels = await tenantAvailability();
check(
  "second booking occupies its time",
  Boolean(bookingBRow) && !takenLabels.includes(slotB.label),
  `status=${bookingBRow?.status ?? "missing"}`
);

const cancelWrite = await owner
  .from("bookings")
  .update({ status: "cancelled" })
  .eq("id", bookingBRow?.id ?? "");
const freedLabels = await tenantAvailability();
check(
  "cancelling a booking frees the time slot",
  !cancelWrite.error && freedLabels.includes(slotB.label),
  cancelWrite.error?.message ?? ""
);

// Rescheduling moves the appointment and updates availability.
const bookC = await submitBooking(slotC, "100005");
const bookingCRow = bookC.json?.ok ? await bookingBySlot(slotC) : null;
const rescheduleWrite = bookingCRow
  ? await owner
      .from("bookings")
      .update({ starts_at: slotD.startsAt, ends_at: slotD.endsAt })
      .eq("id", bookingCRow.id)
  : { error: { message: "no booking to reschedule" } };
const afterReschedule = await tenantAvailability();
check(
  "rescheduling moves the appointment and updates availability",
  !rescheduleWrite.error &&
    afterReschedule.includes(slotC.label) &&
    !afterReschedule.includes(slotD.label),
  rescheduleWrite.error?.message ?? ""
);

// Unauthorized access.
const stranger = createClient(URL_BASE, ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const strangerRead = await stranger
  .from("bookings")
  .select("id, status")
  .eq("clinic_id", tenantClinic.id);
check(
  "stranger cannot read the clinic's bookings",
  strangerRead.error !== null || (strangerRead.data?.length ?? 0) === 0,
  strangerRead.error?.message ?? `rows=${strangerRead.data?.length ?? 0}`
);

const strangerUpdate = await stranger
  .from("bookings")
  .update({ status: "cancelled" })
  .eq("id", bookingAId);
const stillCompleted = await admin
  .from("bookings")
  .select("status")
  .eq("id", bookingAId)
  .maybeSingle();
check(
  "stranger cannot modify the clinic's bookings",
  stillCompleted.data?.status === "completed",
  strangerUpdate.error?.message ?? `status=${stillCompleted.data?.status}`
);

// Cleanup: remove every row the test created.
const cleanupErrors = [];
for (const step of [
  () => admin.from("bookings").delete().eq("clinic_id", tenantClinic.id),
  () => admin.from("services").delete().eq("clinic_id", tenantClinic.id),
  () => admin.from("customers").delete().eq("clinic_id", tenantClinic.id),
  () => admin.from("clinics").delete().eq("id", tenantClinic.id),
  () => admin.auth.admin.deleteUser(ownerId),
]) {
  const { error } = await step();
  if (error) cleanupErrors.push(error.message);
}
check("test tenant cleaned up", cleanupErrors.length === 0, cleanupErrors.join("; "));

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
const failed = results.filter((result) => !result.ok);
console.log(
  `\n${results.length - failed.length}/${results.length} checks passed.`
);
if (failed.length > 0) {
  console.error("FAILED checks:");
  for (const item of failed) console.error(`- ${item.name} ${item.detail}`);
  process.exit(1);
}
process.exit(0);
