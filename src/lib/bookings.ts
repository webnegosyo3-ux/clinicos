import type { OperatingHours } from "@/lib/clinic-profile";

export type BookingStatus =
  | "pending"
  | "confirmed"
  | "completed"
  | "cancelled"
  | "no_show";

export const BOOKING_STATUSES: {
  value: BookingStatus;
  label: string;
  badgeClass: string;
}[] = [
  {
    value: "pending",
    label: "Pending",
    badgeClass: "bg-amber-50 text-amber-600",
  },
  {
    value: "confirmed",
    label: "Confirmed",
    badgeClass: "bg-emerald-50 text-emerald-600",
  },
  {
    value: "completed",
    label: "Completed",
    badgeClass: "bg-sky-50 text-sky-600",
  },
  {
    value: "cancelled",
    label: "Cancelled",
    badgeClass: "bg-neutral-100 text-neutral-500",
  },
  {
    value: "no_show",
    label: "No-show",
    badgeClass: "bg-red-50 text-red-600",
  },
];

export function statusBadgeClass(status: string): string {
  return (
    BOOKING_STATUSES.find((item) => item.value === status)?.badgeClass ??
    "bg-neutral-100 text-neutral-500"
  );
}

export function statusLabel(status: string): string {
  return (
    BOOKING_STATUSES.find((item) => item.value === status)?.label ?? status
  );
}

export type Booking = {
  id: string;
  customer_id: string;
  customer_name: string;
  service_id: string;
  service_name: string;
  duration_minutes: number;
  staff_id: string | null;
  staff_name: string | null;
  starts_at: string;
  ends_at: string;
  status: BookingStatus;
  notes: string | null;
  created_at: string;
};

export type BookingOption = {
  id: string;
  label: string;
};

export type ServiceOption = BookingOption & { duration_minutes: number };

/**
 * Wall-clock parts of an ISO timestamp as seen in a specific IANA timezone. The
 * dashboard renders clinic time rather than the browser's timezone, so a 09:00
 * appointment in a Philippine clinic reads as 09:00 wherever staff sign in.
 */
function zonedParts(
  iso: string,
  timeZone: string
): { year: string; month: string; day: string; hour: string; minute: string } {
  const parts = zoneFormatter(timeZone).formatToParts(new Date(iso));
  const value = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "00";
  return {
    year: value("year"),
    month: value("month"),
    day: value("day"),
    hour: value("hour"),
    minute: value("minute"),
  };
}

const zoneFormatters = new Map<string, Intl.DateTimeFormat>();

function zoneFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = zoneFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    zoneFormatters.set(timeZone, formatter);
  }
  return formatter;
}

/** "2026-12-16" from an ISO timestamp in the clinic's timezone. */
export function toDateInput(iso: string, timeZone: string): string {
  const parts = zonedParts(iso, timeZone);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** "09:30" from an ISO timestamp in the clinic's timezone. */
export function toTimeInput(iso: string, timeZone: string): string {
  const parts = zonedParts(iso, timeZone);
  return `${parts.hour}:${parts.minute}`;
}

/**
 * UTC instant for a wall-clock date ("2026-12-16") and time ("09:30") read in
 * the clinic's timezone. The second pass settles zone-offset and DST edges.
 */
export function combineDateAndTime(
  date: string,
  time: string,
  timeZone: string
): Date {
  const target = new Date(`${date}T${time}:00Z`).getTime();
  let guess = target;
  for (let pass = 0; pass < 2; pass += 1) {
    const parts = zonedParts(new Date(guess).toISOString(), timeZone);
    const asUtc = new Date(
      `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`
    ).getTime();
    guess += target - asUtc;
  }
  return new Date(guess);
}

export function minutesFromMidnight(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

export function minutesToTime(total: number): string {
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return `${pad(hours)}:${pad(minutes)}`;
}

/** Weekday key (monday..sunday) matching the clinic profile's operating hours. */
export function weekdayKey(date: string): string {
  const localDate = new Date(`${date}T00:00`);
  const keys = [
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
  ];
  return keys[localDate.getDay()];
}

/** Validates start/end against the clinic's operating hours for that date. */
export function checkOperatingHours(
  hours: OperatingHours,
  date: string,
  startMinutes: number,
  endMinutes: number
): string | null {
  const day = hours[weekdayKey(date) as keyof OperatingHours];
  if (!day) return null;
  if (day.closed) {
    return "The clinic is closed on that day according to your operating hours.";
  }
  const open = minutesFromMidnight(day.open);
  const close = minutesFromMidnight(day.close);
  if (startMinutes < open) {
    return `Bookings can only start at or after ${day.open}.`;
  }
  if (endMinutes > close) {
    return `The appointment would end after closing time (${day.close}).`;
  }
  return null;
}

export function formatBookingDate(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}
