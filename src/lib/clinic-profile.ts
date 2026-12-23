export const DAYS = [
  { key: "monday", label: "Monday" },
  { key: "tuesday", label: "Tuesday" },
  { key: "wednesday", label: "Wednesday" },
  { key: "thursday", label: "Thursday" },
  { key: "friday", label: "Friday" },
  { key: "saturday", label: "Saturday" },
  { key: "sunday", label: "Sunday" },
] as const;

export type DayKey = (typeof DAYS)[number]["key"];

export type DayHours = {
  open: string; // "HH:MM"
  close: string; // "HH:MM"
  closed: boolean;
};

export type OperatingHours = Record<DayKey, DayHours>;

export type ClinicProfile = {
  id: string;
  name: string;
  contact_number: string | null;
  email: string | null;
  address: string | null;
  description: string | null;
  logo_url: string | null;
  slug: string | null;
  timezone: string | null;
  operating_hours: OperatingHours | null;
};

export function defaultHours(): OperatingHours {
  const hours = {} as OperatingHours;
  for (const { key } of DAYS) {
    hours[key] =
      key === "sunday"
        ? { open: "09:00", close: "17:00", closed: true }
        : { open: "09:00", close: "17:00", closed: false };
  }
  return hours;
}

/** Merges stored jsonb hours (any shape) into a complete, safe structure. */
export function normalizeHours(raw: unknown): OperatingHours {
  const result = defaultHours();
  if (raw && typeof raw === "object") {
    for (const { key } of DAYS) {
      const value = (raw as Record<string, unknown>)[key];
      if (value && typeof value === "object") {
        const day = value as Record<string, unknown>;
        result[key] = {
          open: typeof day.open === "string" ? day.open : result[key].open,
          close: typeof day.close === "string" ? day.close : result[key].close,
          closed: day.closed === true,
        };
      }
    }
  }
  return result;
}
