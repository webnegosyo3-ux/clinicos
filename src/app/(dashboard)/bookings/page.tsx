import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { normalizeHours, type OperatingHours } from "@/lib/clinic-profile";
import {
  BOOKING_STATUSES,
  type Booking,
  type BookingStatus,
  type ServiceOption,
} from "@/lib/bookings";
import type { BookingOption } from "@/lib/bookings";
import type { Staff } from "@/lib/staff";
import { BookingsClient } from "./bookings-client";

// Reads the auth session and the merchant's data on every request.
export const instant = false;

type BookingRow = {
  id: string;
  customer_id: string;
  service_id: string;
  staff_id: string | null;
  starts_at: string;
  ends_at: string;
  status: BookingStatus;
  notes: string | null;
  created_at: string;
  customers: { full_name: string } | null;
  services: { name: string; duration_minutes: number } | null;
};

export default async function BookingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // RLS scopes every query below to clinics owned by the signed-in merchant.
  const { data: clinic } = await supabase
    .from("clinics")
    .select("id, name, operating_hours, timezone")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  const clinicId = clinic?.id ?? null;
  let bookings: Booking[] = [];
  let customers: BookingOption[] = [];
  let services: ServiceOption[] = [];
  let staff: Staff[] = [];
  let loadError: string | null = null;

  if (clinicId) {
    const [bookingsResult, customersResult, servicesResult, staffResult] =
      await Promise.all([
        supabase
          .from("bookings")
          .select(
            "id, customer_id, service_id, staff_id, starts_at, ends_at, status, notes, created_at, customers(full_name), services(name, duration_minutes)"
          )
          .order("starts_at", { ascending: true }),
        supabase
          .from("customers")
          .select("id, full_name")
          .order("full_name", { ascending: true }),
        supabase
          .from("services")
          .select("id, name, duration_minutes")
          .eq("is_active", true)
          .order("name", { ascending: true }),
        supabase
          .from("staff")
          .select("id, full_name, role, is_active")
          .order("full_name", { ascending: true }),
      ]);

    if (
      bookingsResult.error ||
      customersResult.error ||
      servicesResult.error ||
      staffResult.error
    ) {
      loadError =
        bookingsResult.error?.message ??
        customersResult.error?.message ??
        servicesResult.error?.message ??
        staffResult.error?.message ??
        null;
    } else {
      staff = (
        staffResult.data as unknown as {
          id: string;
          full_name: string;
          role: string | null;
          is_active: boolean;
        }[]
      ).map((row) => ({
        id: row.id,
        full_name: row.full_name,
        role: row.role ?? null,
        is_active: row.is_active,
      }));
      const staffNameById = new Map(staff.map((member) => [member.id, member.full_name]));

      bookings = (bookingsResult.data as unknown as BookingRow[]).map(
        (row) => ({
          id: row.id,
          customer_id: row.customer_id,
          customer_name: row.customers?.full_name ?? "Unknown customer",
          service_id: row.service_id,
          service_name: row.services?.name ?? "Unknown service",
          duration_minutes: row.services?.duration_minutes ?? 0,
          staff_id: row.staff_id,
          staff_name: row.staff_id
            ? staffNameById.get(row.staff_id) ?? "Unknown staff"
            : null,
          starts_at: row.starts_at,
          ends_at: row.ends_at,
          status: BOOKING_STATUSES.some((status) => status.value === row.status)
            ? row.status
            : "pending",
          notes: row.notes ?? null,
          created_at: row.created_at,
        })
      );
      customers = (
        customersResult.data as unknown as { id: string; full_name: string }[]
      ).map((row) => ({ id: row.id, label: row.full_name }));
      services = (
        servicesResult.data as unknown as {
          id: string;
          name: string;
          duration_minutes: number;
        }[]
      ).map((row) => ({
        id: row.id,
        label: row.name,
        duration_minutes: row.duration_minutes,
      }));
    }
  }

  const hours: OperatingHours | null = clinic
    ? normalizeHours(clinic.operating_hours)
    : null;

  return (
    <BookingsClient
      clinicId={clinicId}
      clinicName={clinic?.name ?? null}
      timezone={clinic?.timezone ?? "Asia/Manila"}
      hours={hours}
      initialBookings={bookings}
      customers={customers}
      services={services}
      staff={staff}
      loadError={loadError}
    />
  );
}
