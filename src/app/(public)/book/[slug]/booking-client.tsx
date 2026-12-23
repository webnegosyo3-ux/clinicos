"use client";

import Image from "next/image";
import { useState } from "react";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Loader2,
  Mail,
  Phone,
  User,
} from "lucide-react";
import { minutesFromMidnight, minutesToTime } from "@/lib/bookings";
import { formatPrice } from "@/lib/services";

type PublicService = {
  id: string;
  name: string;
  description: string;
  durationMinutes: number;
  price: number;
};

type Slot = {
  starts_at: string;
  ends_at: string;
  label: string;
};

function todayInput(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// The slot label is already rendered by the database in the clinic's timezone,
// so the end time is derived from it instead of re-parsing the ISO timestamp in
// the visitor's browser timezone.
function endLabel(label: string, durationMinutes: number): string {
  return minutesToTime(minutesFromMidnight(label) + durationMinutes);
}

function bookingDateLabel(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function BookingClient({
  slug,
  clinic,
  services,
}: {
  slug: string;
  clinic: { name: string; description: string; logoUrl: string | null };
  services: PublicService[];
}) {
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [slotsMessage, setSlotsMessage] = useState("");
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [appointmentConsent, setAppointmentConsent] = useState(false);
  const [smsConsent, setSmsConsent] = useState(false);
  const [emailConsent, setEmailConsent] = useState(false);
  const [website, setWebsite] = useState(""); // honeypot
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [reference, setReference] = useState("");
  const [staffName, setStaffName] = useState<string | null>(null);

  const selectedService = services.find(
    (service) => service.id === serviceId
  );

  async function loadSlots(nextDate: string, serviceOverrideId?: string) {
    const activeServiceId = serviceOverrideId ?? serviceId;
    setSlot(null);
    setSlots(null);
    setSlotsMessage("");
    setError("");
    if (!nextDate || !activeServiceId) return;
    setLoadingSlots(true);
    try {
      const response = await fetch(
        `/api/booking/availability?slug=${encodeURIComponent(
          slug
        )}&serviceId=${activeServiceId}&date=${nextDate}`,
        { cache: "no-store" }
      );
      const data = await response.json();
      if (!response.ok) {
        setSlotsMessage(
          "Could not load available times right now. Please try again."
        );
        return;
      }
      if (data.error) {
        setSlotsMessage(
          data.error === "date_in_past"
            ? "Please pick today or a future date."
            : "This service is not available for booking."
        );
        return;
      }
      if (data.closed) {
        setSlots([]);
        setSlotsMessage("The clinic is closed on this day.");
        return;
      }
      setSlots(Array.isArray(data.slots) ? data.slots : []);
      setSlotsMessage(
        Array.isArray(data.slots) && data.slots.length === 0
          ? "No free times left on this day."
          : ""
      );
    } catch {
      setSlotsMessage(
        "Could not load available times right now. Please try again."
      );
    } finally {
      setLoadingSlots(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!selectedService || !slot) {
      setError("Choose a service, date, and time first.");
      return;
    }
    if (!fullName.trim() || !phone.trim()) {
      setError("Please provide your full name and phone number.");
      return;
    }
    if (!appointmentConsent) {
      setError("Please confirm the appointment consent to continue.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/booking/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug,
          serviceId: selectedService.id,
          startsAt: slot.starts_at,
          endsAt: slot.ends_at,
          fullName,
          phone,
          email,
          appointmentConsent,
          smsConsent,
          emailConsent,
          website,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) {
        const code = data.error ?? "";
        setError(
          code === "slot_taken"
            ? "That time was just taken. Please pick another slot."
            : code === "appointment_consent_required"
              ? "Please confirm the appointment consent to continue."
              : code === "too_many_requests"
                ? "Too many attempts. Please wait a few minutes and try again."
                : "Booking could not be completed. Please try again."
        );
        return;
      }
      setReference(data.reference ?? "");
      setStaffName(typeof data.staffName === "string" ? data.staffName : null);
    } catch {
      setError("Booking could not be completed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const inputClass =
    "w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-400 focus:outline-none";

  return (
    <div className="min-h-screen bg-neutral-50">
      <header className="border-b border-neutral-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center gap-4 px-4 py-6 sm:px-6">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-neutral-200 bg-white">
            {clinic.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={clinic.logoUrl}
                alt={`${clinic.name} logo`}
                className="h-full w-full object-contain"
              />
            ) : (
              <span className="text-lg font-bold text-neutral-400">
                {clinic.name.slice(0, 1)}
              </span>
            )}
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-neutral-900">
              {clinic.name}
            </h1>
            {clinic.description && (
              <p className="mt-0.5 text-sm text-neutral-500">
                {clinic.description}
              </p>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
        {reference ? (
          <section className="space-y-4 rounded-xl border border-neutral-200 bg-white p-6 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" />
            <h2 className="text-lg font-semibold text-neutral-900">
              Booking received
            </h2>
            <p className="text-sm text-neutral-500">
              {selectedService?.name} · {bookingDateLabel(slot?.starts_at ?? "")}{" "}
              at {slot?.label}
            </p>
            {staffName && (
              <p className="text-sm text-neutral-500">
                You will be seen by {staffName}.
              </p>
            )}
            <p className="text-sm text-neutral-500">
              Your reference number is
            </p>
            <p className="rounded-lg bg-neutral-100 px-4 py-2 font-mono text-base font-semibold tracking-widest text-neutral-900">
              {reference}
            </p>
            <p className="text-xs text-neutral-400">
              Keep this reference for any changes. The clinic will confirm your
              appointment.
            </p>
          </section>
        ) : (
          <>
            <section className="space-y-4 rounded-xl border border-neutral-200 bg-white p-5 sm:p-6">
              <h2 className="text-sm font-semibold text-neutral-900">
                1. Choose a service
              </h2>
              {services.length === 0 ? (
                <p className="text-sm text-neutral-500">
                  No services are available for booking right now.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {services.map((service) => {
                    const isSelected = service.id === serviceId;
                    return (
                      <button
                        key={service.id}
                        type="button"
                        onClick={() => {
                          setServiceId(service.id);
                          setSlot(null);
                          setSlots(null);
                          setSlotsMessage("");
                          if (date) loadSlots(date, service.id);
                        }}
                        className={`rounded-xl border p-4 text-left transition-colors ${
                          isSelected
                            ? "border-neutral-900 bg-neutral-50"
                            : "border-neutral-200 bg-white hover:border-neutral-400"
                        }`}
                      >
                        <p className="text-sm font-semibold text-neutral-900">
                          {service.name}
                        </p>
                        {service.description && (
                          <p className="mt-1 text-xs leading-relaxed text-neutral-500">
                            {service.description}
                          </p>
                        )}
                        <p className="mt-2 flex items-center gap-1 text-xs text-neutral-500">
                          <Clock className="h-3 w-3" />
                          {service.durationMinutes} min ·{" "}
                          {formatPrice(service.price)}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {serviceId && (
              <section className="space-y-4 rounded-xl border border-neutral-200 bg-white p-5 sm:p-6">
                <h2 className="text-sm font-semibold text-neutral-900">
                  2. Pick a date and time
                </h2>
                <label className="flex items-center gap-2 text-sm text-neutral-600">
                  <CalendarDays className="h-4 w-4 text-neutral-400" />
                  <input
                    type="date"
                    className={inputClass}
                    min={todayInput()}
                    value={date}
                    onChange={(event) => {
                      setDate(event.target.value);
                      setSlot(null);
                      setSlots(null);
                      setSlotsMessage("");
                      if (event.target.value) loadSlots(event.target.value);
                    }}
                  />
                </label>

                {loadingSlots && (
                  <p className="flex items-center gap-2 text-sm text-neutral-500">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Checking available times…
                  </p>
                )}

                {slotsMessage && !loadingSlots && (
                  <p className="text-sm text-neutral-500">{slotsMessage}</p>
                )}

                {slots && slots.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {slots.map((item) => (
                      <button
                        key={item.starts_at}
                        type="button"
                        onClick={() => setSlot(item)}
                        className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${
                          slot?.starts_at === item.starts_at
                            ? "border-neutral-900 bg-neutral-900 text-white"
                            : "border-neutral-200 bg-white text-neutral-700 hover:border-neutral-400"
                        }`}
                      >
                        {item.label}–{endLabel(item.label, selectedService?.durationMinutes ?? 0)}
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}

            {slot && selectedService && (
              <section className="space-y-4 rounded-xl border border-neutral-200 bg-white p-5 sm:p-6">
                <h2 className="text-sm font-semibold text-neutral-900">
                  3. Your details
                </h2>
                <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                  {error && (
                    <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{error}</span>
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <label
                      className="flex items-center gap-1.5 text-sm font-medium text-neutral-700"
                      htmlFor="publicName"
                    >
                      <User className="h-3.5 w-3.5 text-neutral-400" /> Full
                      name <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="publicName"
                      className={inputClass}
                      value={fullName}
                      onChange={(event) => setFullName(event.target.value)}
                      placeholder="Your full name"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      className="flex items-center gap-1.5 text-sm font-medium text-neutral-700"
                      htmlFor="publicPhone"
                    >
                      <Phone className="h-3.5 w-3.5 text-neutral-400" /> Phone
                      number <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="publicPhone"
                      className={inputClass}
                      value={phone}
                      onChange={(event) => setPhone(event.target.value)}
                      placeholder="+63 917 123 4567"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      className="flex items-center gap-1.5 text-sm font-medium text-neutral-700"
                      htmlFor="publicEmail"
                    >
                      <Mail className="h-3.5 w-3.5 text-neutral-400" /> Email
                      (optional)
                    </label>
                    <input
                      id="publicEmail"
                      type="email"
                      className={inputClass}
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="you@example.com"
                    />
                  </div>

                  <div className="space-y-2 rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-3">
                    <label className="flex items-start gap-2 text-sm text-neutral-600">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 rounded border-neutral-300"
                        checked={appointmentConsent}
                        onChange={(event) =>
                          setAppointmentConsent(event.target.checked)
                        }
                      />
                      <span>
                        I agree that my name, phone number, and optional email
                        may be used to arrange and manage this appointment.
                      </span>
                    </label>
                    <label className="flex items-start gap-2 text-sm text-neutral-600">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 rounded border-neutral-300"
                        checked={smsConsent}
                        onChange={(event) =>
                          setSmsConsent(event.target.checked)
                        }
                      />
                      <span>
                        Optional: also send me marketing messages by SMS.
                      </span>
                    </label>
                    <label className="flex items-start gap-2 text-sm text-neutral-600">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 rounded border-neutral-300"
                        checked={emailConsent}
                        onChange={(event) =>
                          setEmailConsent(event.target.checked)
                        }
                      />
                      <span>
                        Optional: also send me marketing messages by email.
                      </span>
                    </label>
                  </div>

                  {/* Honeypot: hidden from humans, catches bots. */}
                  <input
                    type="text"
                    name="website"
                    value={website}
                    onChange={(event) => setWebsite(event.target.value)}
                    tabIndex={-1}
                    autoComplete="off"
                    aria-hidden="true"
                    className="hidden"
                  />

                  <p className="text-xs leading-relaxed text-neutral-400">
                    We only collect the details needed to arrange your
                    appointment: your name, phone number, and optionally your
                    email address. No medical history is recorded, and no other
                    visitor can see your information. Marketing consent is
                    optional and separate from booking your appointment.
                  </p>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-neutral-900 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {submitting && (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    )}
                    Book {selectedService.name}
                  </button>
                </form>
              </section>
            )}
          </>
        )}
      </main>

      <footer className="flex flex-col items-center gap-2 border-t border-neutral-200 bg-white py-6 text-center text-xs text-neutral-400">
        <p>Booked online with {clinic.name}.</p>
        <div className="flex items-center gap-2.5">
          <Image
            src="/operayt-logo.jpg"
            alt="Operayt PH"
            width={48}
            height={48}
            className="h-12 w-12 rounded-lg object-contain"
          />
          <p className="text-left text-xs leading-tight text-neutral-400">
            Powered by
            <span className="block text-sm font-semibold text-neutral-800">
              Operayt PH
            </span>
          </p>
        </div>
      </footer>
    </div>
  );
}
