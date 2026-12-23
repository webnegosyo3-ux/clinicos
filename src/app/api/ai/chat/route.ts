import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { clientKey, tooManyRequests } from "@/lib/rate-limit";
import { formatPrice } from "@/lib/services";

// AI receptionist chat endpoint, clinic-data-only edition.
//
// The assistant answers strictly from the clinic context built inside
// Postgres: services, prices, durations, operating hours, address, contact
// details, and the public booking URL. Anything it cannot answer from that
// context triggers a human handoff reply. No external model is called and no
// API key is required.
//
// Extension point: when a server-side AI provider is wanted, call it here,
// between "log" and "ai_save_reply", using `log.context` as the grounded
// prompt payload. Keep any provider key in a server-only environment variable.
export const instant = false;

const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ChatContext = {
  clinic: {
    name: string;
    description: string | null;
    address: string | null;
    contact_number: string | null;
    email: string | null;
    operating_hours: Record<string, unknown> | null;
    timezone: string | null;
  };
  services: {
    name: string;
    description: string | null;
    duration_minutes: number;
    price: number;
  }[];
  booking_url: string;
  ai_name: string;
  ai_personality: string | null;
};

type DayHours = { open?: string; close?: string; closed?: boolean };

const DAY_ORDER = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

function normalizeText(value: string): string {
  return value.toLowerCase();
}

function hoursSummary(context: ChatContext): string | null {
  const hours = (context.clinic.operating_hours ?? {}) as Record<
    string,
    DayHours | undefined
  >;
  const lines = DAY_ORDER.map((day) => {
    const entry = hours[day];
    const label = day[0].toUpperCase() + day.slice(1);
    if (!entry || entry.closed === true) return `${label}: closed`;
    return `${label}: ${entry.open ?? "?"} to ${entry.close ?? "?"}`;
  });
  return lines.join("\n");
}

function findService(context: ChatContext, message: string) {
  return context.services.find((service) =>
    normalizeText(service.name)
      .split(/\s+/)
      .some((word) => word.length > 3 && message.includes(word))
  );
}

function serviceList(context: ChatContext): string {
  if (context.services.length === 0) {
    return "There are no bookable services listed right now.";
  }
  return context.services
    .map(
      (service) =>
        `- ${service.name} (${service.duration_minutes} minutes, ${formatPrice(service.price)})`
    )
    .join("\n");
}

function contactSentence(context: ChatContext): string {
  const parts = [
    context.clinic.contact_number
      ? `at ${context.clinic.contact_number}`
      : "",
    context.clinic.email ? `or ${context.clinic.email}` : "",
  ].filter(Boolean);
  return parts.length
    ? `Our team can help directly ${parts.join(" ")}.`
    : "Our team will follow up with you.";
}

function handoffReply(context: ChatContext): string {
  return [
    "I'm not sure about that one, so I'd rather not guess.",
    contactSentence(context),
    `You can also view services and book online at ${context.booking_url}.`,
  ].join(" ");
}

/** Deterministic, grounded reply. Returns the text and whether to hand off. */
function buildReply(
  context: ChatContext,
  message: string
): { reply: string; handoff: boolean } {
  const text = normalizeText(message);
  const aiName = context.ai_name || "Assistant";
  const bookingLine = `You can choose a service, date, and time at ${context.booking_url}.`;

  const greet = /^(hi|hello|hey|good (morning|afternoon|evening))\b/.test(text);
  if (greet) {
    return {
      reply: `Hello! I'm ${aiName}, the assistant for ${context.clinic.name}. Ask me about our services, prices, opening hours, or how to book.`,
      handoff: false,
    };
  }

  const medical = /(symptom|diagnos|sakit|medical advice|treatment for|what should i take|ilang araw na|chest pain|headache|masakit|fever|lagnat|hirap huminga|pain in my|masakit ang|anong gamot|what medicine)/.test(
    text
  );
  if (medical) {
    return {
      reply: [
        "I can't give medical advice or diagnose anything, and I wouldn't want to guess.",
        contactSentence(context),
        "If it helps, you can also browse our services and book a consultation online.",
      ].join(" "),
      handoff: true,
    };
  }

  if (/(book|booking|appointment|reserve|schedule|slot)/.test(text)) {
    return {
      reply: [
        "Booking online is easy:",
        "1. Open the booking page below.",
        "2. Pick a service, then a date and a free time.",
        "3. Fill in your name and phone number, confirm, and you'll get a reference number.",
        bookingLine,
      ].join("\n"),
      handoff: false,
    };
  }

  if (/(price|prices|cost|how much|magkano|harga|fee|rate)/.test(text)) {
    const service = findService(context, text);
    if (service) {
      return {
        reply: `${service.name} is ${formatPrice(service.price)} and takes about ${service.duration_minutes} minutes. ${bookingLine}`,
        handoff: false,
      };
    }
    return {
      reply: [
        "Here are our current services with prices:",
        serviceList(context),
        bookingLine,
      ].join("\n"),
      handoff: false,
    };
  }

  if (/(service|services|treatment|offer|layanan|menu|what do you (do|offer))/.test(text)) {
    const service = findService(context, text);
    if (service) {
      const description = service.description
        ? ` ${service.description}`
        : "";
      return {
        reply: `${service.name} (${service.duration_minutes} minutes, ${formatPrice(service.price)}).${description} ${bookingLine}`,
        handoff: false,
      };
    }
    return {
      reply: [
        "We offer the following services:",
        serviceList(context),
        bookingLine,
      ].join("\n"),
      handoff: false,
    };
  }

  if (/(hour|hours|open|opening|close|closing|buka|jam|available when)/.test(text)) {
    const summary = hoursSummary(context);
    const zone = context.clinic.timezone ? ` (${context.clinic.timezone})` : "";
    return {
      reply: summary
        ? `Our operating hours are:\n${summary}${zone}`
        : handoffReply(context),
      handoff: !summary,
    };
  }

  if (/(address|location|where|alamat|map|directions)/.test(text)) {
    if (context.clinic.address) {
      return {
        reply: `You'll find us at ${context.clinic.address}. ${bookingLine}`,
        handoff: false,
      };
    }
    return { reply: handoffReply(context), handoff: true };
  }

  if (/(contact|phone|email|call|whatsapp|number)/.test(text)) {
    const details = [
      context.clinic.contact_number
        ? `Phone: ${context.clinic.contact_number}`
        : "",
      context.clinic.email ? `Email: ${context.clinic.email}` : "",
    ].filter(Boolean);
    return details.length
      ? { reply: details.join("\n"), handoff: false }
      : { reply: handoffReply(context), handoff: true };
  }

  return { reply: handoffReply(context), handoff: true };
}

export async function POST(request: Request) {
  if (tooManyRequests(`ai:${clientKey(request)}`, 10)) {
    return NextResponse.json(
      { ok: false, error: "too_many_requests" },
      { status: 429 }
    );
  }

  let body: {
    slug?: string;
    conversationId?: string | null;
    visitorKey?: string;
    message?: string;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "invalid_request" },
      { status: 400 }
    );
  }

  const slug = body.slug ?? "";
  const message = (body.message ?? "").trim();
  const visitorKey = body.visitorKey ?? "";
  const conversationId = body.conversationId ?? null;

  if (!SLUG_PATTERN.test(slug) || !visitorKey || visitorKey.length > 64) {
    return NextResponse.json(
      { ok: false, error: "invalid_request" },
      { status: 400 }
    );
  }
  if (!message || message.length > 1000) {
    return NextResponse.json(
      { ok: false, error: "invalid_message" },
      { status: 400 }
    );
  }
  if (conversationId && !UUID_PATTERN.test(conversationId)) {
    return NextResponse.json(
      { ok: false, error: "invalid_request" },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const { data: logged, error: logError } = await supabase.rpc(
    "ai_log_visitor_message",
    {
      p_slug: slug,
      p_conversation_id: conversationId,
      p_visitor_key: visitorKey,
      p_message: message,
      p_site_url: new URL(request.url).origin,
    }
  );

  if (logError) {
    return NextResponse.json(
      { ok: false, error: "chat_unavailable" },
      { status: 500 }
    );
  }

  const log = logged as {
    ok?: boolean;
    error?: string;
    conversation_id?: string;
    context?: ChatContext;
  };

  if (!log?.ok || !log.context || !log.conversation_id) {
    return NextResponse.json(
      { ok: false, error: log?.error ?? "chat_unavailable" },
      { status: log?.error === "ai_disabled" ? 200 : 400 }
    );
  }

  const { reply, handoff } = buildReply(log.context, message);

  await supabase.rpc("ai_save_reply", {
    p_conversation_id: log.conversation_id,
    p_reply: reply,
    p_handoff: handoff,
  });

  return NextResponse.json({
    ok: true,
    conversationId: log.conversation_id,
    reply,
    handoff,
  });
}
