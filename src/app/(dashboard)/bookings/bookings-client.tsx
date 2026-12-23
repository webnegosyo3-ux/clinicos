"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  LayoutList,
  Loader2,
  Pencil,
  Plus,
  Search,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { OperatingHours } from "@/lib/clinic-profile";
import {
  BOOKING_STATUSES,
  checkOperatingHours,
  combineDateAndTime,
  formatBookingDate,
  minutesFromMidnight,
  minutesToTime,
  statusBadgeClass,
  statusLabel,
  toDateInput,
  toTimeInput,
  type Booking,
  type BookingStatus,
  type BookingOption,
  type ServiceOption,
} from "@/lib/bookings";
import type { Staff } from "@/lib/staff";

type ModalState =
  | { mode: "closed" }
  | { mode: "create"; date?: string }
  | { mode: "edit"; booking: Booking }
  | { mode: "view"; booking: Booking };

type FormValues = {
  customerId: string;
  serviceId: string;
  staffId: string;
  date: string;
  time: string;
  status: BookingStatus;
  notes: string;
};

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function todayInput(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(
    now.getDate()
  )}`;
}

function cellIso(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}`;
}

export function BookingsClient({
  clinicId,
  clinicName,
  timezone,
  hours,
  initialBookings,
  customers,
  services,
  staff,
  loadError,
}: {
  clinicId: string | null;
  clinicName: string | null;
  timezone: string;
  hours: OperatingHours | null;
  initialBookings: Booking[];
  customers: BookingOption[];
  services: ServiceOption[];
  staff: Staff[];
  loadError: string | null;
}) {
  const [bookings, setBookings] = useState<Booking[]>(initialBookings);
  const [view, setView] = useState<"list" | "calendar">("list");
  // The current date is only read after mount: reading it while rendering
  // would make the output unstable for prerendering.
  const [month, setMonth] = useState<{
    year: number;
    month: number;
  } | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [modal, setModal] = useState<ModalState>({ mode: "closed" });
  const [form, setForm] = useState<FormValues>({
    customerId: "",
    serviceId: "",
    staffId: "",
    date: "",
    time: "09:00",
    status: "pending",
    notes: "",
  });
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return bookings.filter((booking) => {
      if (statusFilter && booking.status !== statusFilter) return false;
      if (dateFilter && toDateInput(booking.starts_at, timezone) !== dateFilter)
        return false;
      if (!query) return true;
      return (
        booking.customer_name.toLowerCase().includes(query) ||
        booking.service_name.toLowerCase().includes(query) ||
        (booking.notes ?? "").toLowerCase().includes(query)
      );
    });
  }, [bookings, search, statusFilter, dateFilter, timezone]);

  const calendarCells = useMemo(() => {
    if (!month) return [];
    const first = new Date(month.year, month.month, 1);
    const offset = (first.getDay() + 6) % 7; // Monday-first grid
    const daysInMonth = new Date(month.year, month.month + 1, 0).getDate();
    const cells: { iso: string | null; day: number | null }[] = [];
    for (let i = 0; i < offset; i += 1) cells.push({ iso: null, day: null });
    for (let day = 1; day <= daysInMonth; day += 1) {
      cells.push({
        iso: cellIso(new Date(month.year, month.month, day)),
        day,
      });
    }
    while (cells.length % 7 !== 0) cells.push({ iso: null, day: null });
    return cells;
  }, [month]);

  const bookingsByDate = useMemo(() => {
    const map = new Map<string, Booking[]>();
    for (const booking of filtered) {
      const key = toDateInput(booking.starts_at, timezone);
      map.set(key, [...(map.get(key) ?? []), booking]);
    }
    return map;
  }, [filtered, timezone]);

  const selectedService = services.find(
    (service) => service.id === form.serviceId
  );

  const activeStaff = useMemo(
    () => staff.filter((member) => member.is_active),
    [staff]
  );
  const staffNameById = useMemo(
    () => new Map(staff.map((member) => [member.id, member.full_name])),
    [staff]
  );

  function emptyForm(date?: string): FormValues {
    return {
      customerId: "",
      serviceId: "",
      staffId: "",
      date: date ?? todayInput(),
      time: "09:00",
      status: "pending",
      notes: "",
    };
  }

  function openCalendar() {
    setView("calendar");
    if (!month) {
      const now = new Date();
      setMonth({ year: now.getFullYear(), month: now.getMonth() });
    }
  }

  function shiftMonth(direction: -1 | 1) {
    if (!month) return;
    if (direction === -1) {
      setMonth(
        month.month === 0
          ? { year: month.year - 1, month: 11 }
          : { year: month.year, month: month.month - 1 }
      );
    } else {
      setMonth(
        month.month === 11
          ? { year: month.year + 1, month: 0 }
          : { year: month.year, month: month.month + 1 }
      );
    }
  }

  function openCreate(date?: string) {
    setForm(emptyForm(date));
    setFormError("");
    setModal({ mode: "create", date });
  }

  function openEdit(booking: Booking) {
    setForm({
      customerId: booking.customer_id,
      serviceId: booking.service_id,
      staffId: booking.staff_id ?? "",
      date: toDateInput(booking.starts_at, timezone),
      time: toTimeInput(booking.starts_at, timezone),
      status: booking.status,
      notes: booking.notes ?? "",
    });
    setFormError("");
    setModal({ mode: "edit", booking });
  }

  async function refresh() {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("bookings")
      .select(
        "id, customer_id, service_id, staff_id, starts_at, ends_at, status, notes, created_at, customers(full_name), services(name, duration_minutes)"
      )
      .order("starts_at", { ascending: true });
    if (!error && data) {
      setBookings(
        (data as unknown as BookingRowRaw[]).map((row) => ({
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
          status: (BOOKING_STATUSES.some((status) => status.value === row.status)
            ? row.status
            : "pending") as BookingStatus,
          notes: row.notes ?? null,
          created_at: row.created_at,
        }))
      );
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");

    if (!form.customerId) {
      setFormError("Select a customer.");
      return;
    }
    if (!form.serviceId) {
      setFormError("Select an active service.");
      return;
    }
    if (!form.date || !form.time) {
      setFormError("Choose an appointment date and start time.");
      return;
    }
    if (form.date < todayInput()) {
      setFormError("The appointment date cannot be in the past.");
      return;
    }

    const service = services.find((item) => item.id === form.serviceId);
    const durationMinutes = service?.duration_minutes ?? 0;
    if (durationMinutes <= 0) {
      setFormError("The selected service has no duration configured.");
      return;
    }

    const start = combineDateAndTime(form.date, form.time, timezone);
    const end = new Date(start.getTime() + durationMinutes * 60000);
    if (Number.isNaN(start.getTime())) {
      setFormError("The date or time is not valid.");
      return;
    }

    const startMinutes = minutesFromMidnight(form.time);
    const endMinutes = startMinutes + durationMinutes;
    if (hours) {
      const hoursError = checkOperatingHours(
        hours,
        form.date,
        startMinutes,
        endMinutes
      );
      if (hoursError) {
        setFormError(hoursError);
        return;
      }
    }

    const editingId =
      modal.mode === "edit" ? modal.booking.id : null;
    const targetStaffId = form.staffId || "";
    const overlapping = bookings.some((booking) => {
      if (booking.status === "cancelled" || booking.id === editingId)
        return false;
      if ((booking.staff_id ?? "") !== targetStaffId) return false;
      const otherStart = new Date(booking.starts_at).getTime();
      const otherEnd = new Date(booking.ends_at).getTime();
      return (
        start.getTime() < otherEnd && end.getTime() > otherStart
      );
    });
    if (overlapping) {
      setFormError(
        targetStaffId
          ? "This staff member already has a booking at that time. Pick a different time or staff."
          : "This time is already booked. Pick a different time or assign a staff member."
      );
      return;
    }

    setSaving(true);
    const supabase = createClient();
    const payload = {
      customer_id: form.customerId,
      service_id: form.serviceId,
      staff_id: form.staffId || null,
      starts_at: start.toISOString(),
      ends_at: end.toISOString(),
      status: form.status,
      notes: form.notes.trim() || null,
      ...(modal.mode === "create" && clinicId
        ? { clinic_id: clinicId }
        : {}),
    };

    const { error } =
      modal.mode === "edit"
        ? await supabase
            .from("bookings")
            .update(payload)
            .eq("id", (modal as { booking: Booking }).booking.id)
        : await supabase.from("bookings").insert(payload);

    setSaving(false);

    if (error) {
      setFormError(`Saving failed: ${error.message}`);
      return;
    }

    setModal({ mode: "closed" });
    setNotice({
      type: "ok",
      text: modal.mode === "edit" ? "Booking updated." : "Booking created.",
    });
    await refresh();
  }

  async function updateStatus(booking: Booking, status: BookingStatus) {
    const supabase = createClient();
    const { error } = await supabase
      .from("bookings")
      .update({ status })
      .eq("id", booking.id);
    if (error) {
      setNotice({ type: "err", text: `Could not update status: ${error.message}` });
      return;
    }
    setModal({ mode: "closed" });
    setNotice({ type: "ok", text: `Booking marked as ${statusLabel(status)}.` });
    await refresh();
  }

  const inputClass =
    "w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-400 focus:outline-none";
  const labelClass = "text-sm font-medium text-neutral-700";
  const chipClass =
    "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium";

  const missingInputs = !customers.length || !services.length;

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">
            Bookings
          </h1>
          <p className="mt-1 text-sm text-neutral-500">
            {clinicName
              ? `Appointments for ${clinicName}.`
              : "Manage appointments."}
          </p>
        </div>
        {clinicId && (
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border border-neutral-200 p-0.5">
              <button
                type="button"
                onClick={() => setView("list")}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium ${
                  view === "list"
                    ? "bg-neutral-100 text-neutral-900"
                    : "text-neutral-500 hover:text-neutral-900"
                }`}
              >
                <LayoutList className="h-3.5 w-3.5" /> List
              </button>
              <button
                type="button"
                onClick={openCalendar}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium ${
                  view === "calendar"
                    ? "bg-neutral-100 text-neutral-900"
                    : "text-neutral-500 hover:text-neutral-900"
                }`}
              >
                <CalendarDays className="h-3.5 w-3.5" /> Calendar
              </button>
            </div>
            <button
              type="button"
              onClick={() => openCreate()}
              className="inline-flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-700"
            >
              <Plus className="h-4 w-4" />
              Add booking
            </button>
          </div>
        )}
      </div>

      {notice && (
        <div
          className={`flex items-center gap-2 rounded-lg border px-4 py-3 text-sm ${
            notice.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-red-200 bg-red-50 text-red-700"
          }`}
        >
          {notice.type === "ok" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          {notice.text}
        </div>
      )}

      {loadError && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Could not load bookings: {loadError}. If the message mentions
            &quot;ends_at&quot; or &quot;no_show&quot;, run migration{" "}
            <code>supabase/migrations/0005_bookings_status_window.sql</code> in
            the Supabase SQL editor.
          </span>
        </div>
      )}

      {!clinicId ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-neutral-200 bg-neutral-50 px-6 py-16 text-center">
          <CalendarDays className="h-8 w-8 text-neutral-300" />
          <p className="text-sm font-medium text-neutral-600">
            Set up your clinic profile first
          </p>
          <p className="max-w-sm text-xs text-neutral-400">
            Bookings belong to a clinic, so create your clinic profile before
            scheduling appointments.
          </p>
          <Link
            href="/clinic-profile"
            className="text-xs font-medium text-neutral-700 underline"
          >
            Go to Clinic Profile
          </Link>
        </div>
      ) : (
        <>
          {missingInputs && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                You need at least one customer and one active service before
                creating bookings. Add them under Customers and Services first.
              </span>
            </div>
          )}

          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
              <input
                className={`${inputClass} pl-9`}
                placeholder="Search by customer, service, or notes"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            <select
              className={`${inputClass} sm:w-44`}
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              aria-label="Filter by status"
            >
              <option value="">All statuses</option>
              {BOOKING_STATUSES.map((status) => (
                <option key={status.value} value={status.value}>
                  {status.label}
                </option>
              ))}
            </select>
            <input
              type="date"
              className={`${inputClass} sm:w-44`}
              value={dateFilter}
              onChange={(event) => setDateFilter(event.target.value)}
              aria-label="Filter by date"
            />
            {dateFilter && (
              <button
                type="button"
                onClick={() => setDateFilter("")}
                className="rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-600 hover:bg-neutral-50"
              >
                Clear date
              </button>
            )}
          </div>

          {view === "list" ? (
            filtered.length === 0 ? (
              <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-neutral-200 bg-neutral-50 px-6 py-16 text-center">
                <CalendarDays className="h-8 w-8 text-neutral-300" />
                <p className="text-sm font-medium text-neutral-600">
                  {search.trim() || statusFilter || dateFilter
                    ? "No bookings match your filters"
                    : "No bookings yet"}
                </p>
                <p className="max-w-sm text-xs text-neutral-400">
                  {search.trim() || statusFilter || dateFilter
                    ? "Try clearing the filters."
                    : "Create your first appointment to see it here."}
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-neutral-200 bg-white">
                <table className="hidden w-full text-left text-sm md:table">
                  <thead>
                    <tr className="border-b border-neutral-100 text-xs uppercase tracking-wide text-neutral-400">
                      <th className="px-5 py-3 font-medium">Customer</th>
                      <th className="px-5 py-3 font-medium">Service</th>
                      <th className="px-5 py-3 font-medium">Date</th>
                      <th className="px-5 py-3 font-medium">Time</th>
                      <th className="px-5 py-3 font-medium">Status</th>
                      <th className="px-5 py-3 font-medium text-right">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((booking) => (
                      <tr
                        key={booking.id}
                        className="border-b border-neutral-50 last:border-0"
                      >
                        <td className="px-5 py-3.5 font-medium text-neutral-900">
                          {booking.customer_name}
                        </td>
                        <td className="px-5 py-3.5 text-neutral-600">
                          {booking.service_name}
                          {booking.staff_name && (
                            <p className="mt-0.5 text-xs text-neutral-400">
                              with {booking.staff_name}
                            </p>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-neutral-600">
                          {formatBookingDate(booking.starts_at)}
                        </td>
                        <td className="px-5 py-3.5 text-neutral-600">
                          {toTimeInput(booking.starts_at, timezone)}–
                          {toTimeInput(booking.ends_at, timezone)}
                        </td>
                        <td className="px-5 py-3.5">
                          <span
                            className={`${chipClass} ${statusBadgeClass(
                              booking.status
                            )}`}
                          >
                            {statusLabel(booking.status)}
                          </span>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setModal({ mode: "view", booking })
                              }
                              aria-label={`View booking for ${booking.customer_name}`}
                              className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
                            >
                              <Eye className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEdit(booking)}
                              aria-label={`Edit booking for ${booking.customer_name}`}
                              className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <ul className="divide-y divide-neutral-100 md:hidden">
                  {filtered.map((booking) => (
                    <li key={booking.id} className="space-y-2 px-5 py-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-medium text-neutral-900">
                            {booking.customer_name}
                          </p>
                          <p className="mt-0.5 text-xs text-neutral-500">
                            {booking.service_name}
                            {booking.staff_name
                              ? ` · with ${booking.staff_name}`
                              : ""}
                          </p>
                        </div>
                        <span
                          className={`${chipClass} ${statusBadgeClass(
                            booking.status
                          )}`}
                        >
                          {statusLabel(booking.status)}
                        </span>
                      </div>
                      <p className="text-xs text-neutral-500">
                        {formatBookingDate(booking.starts_at)} ·{" "}
                        {toTimeInput(booking.starts_at, timezone)}–
                        {toTimeInput(booking.ends_at, timezone)}
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setModal({ mode: "view", booking })
                          }
                          className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
                        >
                          View
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(booking)}
                          className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
                        >
                          Edit
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )
          ) : month ? (
            <div className="rounded-xl border border-neutral-200 bg-white p-4">
              <div className="mb-4 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  aria-label="Previous month"
                  className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <p className="text-sm font-semibold text-neutral-900">
                  {MONTHS[month.month]} {month.year}
                </p>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  aria-label="Next month"
                  className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-7 gap-1 text-center text-xs uppercase tracking-wide text-neutral-400">
                {WEEKDAYS.map((day) => (
                  <span key={day} className="py-1">
                    {day}
                  </span>
                ))}
              </div>
              <div className="mt-1 grid grid-cols-7 gap-1">
                {calendarCells.map((cell, index) => {
                  const dayBookings = cell.iso
                    ? bookingsByDate.get(cell.iso) ?? []
                    : [];
                  return (
                    <div
                      key={cell.iso ?? `empty-${index}`}
                      className={`min-h-20 rounded-lg border p-1.5 ${
                        cell.iso
                          ? "border-neutral-100 bg-white"
                          : "border-transparent"
                      }`}
                    >
                      {cell.iso && (
                        <>
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-neutral-500">
                              {cell.day}
                            </span>
                            <button
                              type="button"
                              onClick={() => openCreate(cell.iso as string)}
                              aria-label={`Add booking on ${cell.iso}`}
                              className="rounded p-0.5 text-neutral-300 hover:bg-neutral-100 hover:text-neutral-700"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                          <div className="mt-1 space-y-1">
                            {dayBookings.slice(0, 2).map((booking) => (
                              <button
                                key={booking.id}
                                type="button"
                                onClick={() =>
                                  setModal({ mode: "view", booking })
                                }
                                className={`w-full truncate rounded px-1.5 py-0.5 text-left text-[11px] font-medium ${statusBadgeClass(
                                  booking.status
                                )}`}
                              >
                                {toTimeInput(booking.starts_at, timezone)}{" "}
                                {booking.customer_name}
                              </button>
                            ))}
                            {dayBookings.length > 2 && (
                              <p className="px-1 text-[11px] text-neutral-400">
                                +{dayBookings.length - 2} more
                              </p>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-neutral-200 bg-neutral-50 px-6 py-16 text-center text-sm text-neutral-400">
              Loading calendar…
            </div>
          )}
        </>
      )}

      {/* View modal */}
      {modal.mode === "view" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <div
            className="absolute inset-0 bg-neutral-900/30"
            onClick={() => setModal({ mode: "closed" })}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-md rounded-xl border border-neutral-200 bg-white p-5 shadow-lg sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-neutral-900">
                Booking details
              </h2>
              <button
                type="button"
                onClick={() => setModal({ mode: "closed" })}
                aria-label="Close"
                className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="space-y-3 text-sm">
              <Row label="Customer" value={modal.booking.customer_name} />
              <Row label="Service" value={modal.booking.service_name} />
              <Row
                label="Staff"
                value={modal.booking.staff_name ?? "Unassigned"}
              />
              <Row
                label="Date"
                value={formatBookingDate(modal.booking.starts_at)}
              />
              <Row
                label="Start time"
                value={toTimeInput(modal.booking.starts_at, timezone)}
              />
              <Row label="End time" value={toTimeInput(modal.booking.ends_at, timezone)} />
              <Row label="Status" value={statusLabel(modal.booking.status)} />
              <Row
                label="Internal notes"
                value={modal.booking.notes ?? "None"}
              />
              <Row
                label="Created"
                value={formatBookingDate(modal.booking.created_at)}
              />
            </dl>
            <div className="mt-5 space-y-3">
              {(modal.booking.status === "pending" ||
                modal.booking.status === "confirmed") && (
                <div className="flex flex-wrap gap-2">
                  {modal.booking.status === "pending" && (
                    <button
                      type="button"
                      onClick={() => updateStatus(modal.booking, "confirmed")}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-500"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Confirm
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => updateStatus(modal.booking, "completed")}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 px-4 py-2 text-sm font-medium text-sky-700 hover:bg-sky-50"
                  >
                    Mark completed
                  </button>
                  <button
                    type="button"
                    onClick={() => updateStatus(modal.booking, "no_show")}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50"
                  >
                    No-show
                  </button>
                </div>
              )}
              <label className={`${labelClass} flex items-center gap-2`}>
                Update status
                <select
                  className={`${inputClass} ml-auto w-40`}
                  value={modal.booking.status}
                  onChange={(event) =>
                    updateStatus(
                      modal.booking,
                      event.target.value as BookingStatus
                    )
                  }
                >
                  {BOOKING_STATUSES.map((status) => (
                    <option key={status.value} value={status.value}>
                      {status.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex justify-end gap-2">
                {modal.booking.status !== "cancelled" && (
                  <button
                    type="button"
                    onClick={() =>
                      updateStatus(modal.booking, "cancelled")
                    }
                    className="rounded-lg border border-red-200 px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50"
                  >
                    Cancel booking
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openEdit(modal.booking)}
                  className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-700"
                >
                  Edit booking
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create / edit modal */}
      {(modal.mode === "create" || modal.mode === "edit") && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <div
            className="absolute inset-0 bg-neutral-900/30"
            onClick={() => setModal({ mode: "closed" })}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-md rounded-xl border border-neutral-200 bg-white p-5 shadow-lg sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-neutral-900">
                {modal.mode === "create" ? "Add booking" : "Edit booking"}
              </h2>
              <button
                type="button"
                onClick={() => setModal({ mode: "closed" })}
                aria-label="Close"
                className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              {formError && (
                <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}
              <div className="space-y-1.5">
                <label className={labelClass} htmlFor="bookingCustomer">
                  Customer <span className="text-red-500">*</span>
                </label>
                <select
                  id="bookingCustomer"
                  className={inputClass}
                  value={form.customerId}
                  onChange={(event) =>
                    setForm({ ...form, customerId: event.target.value })
                  }
                >
                  <option value="">Select a customer</option>
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className={labelClass} htmlFor="bookingService">
                  Service <span className="text-red-500">*</span>
                </label>
                <select
                  id="bookingService"
                  className={inputClass}
                  value={form.serviceId}
                  onChange={(event) =>
                    setForm({ ...form, serviceId: event.target.value })
                  }
                >
                  <option value="">Select an active service</option>
                  {services.map((service) => (
                    <option key={service.id} value={service.id}>
                      {service.label} ({service.duration_minutes} min)
                    </option>
                  ))}
                </select>
              </div>
              {activeStaff.length > 0 && (
                <div className="space-y-1.5">
                  <label className={labelClass} htmlFor="bookingStaff">
                    Staff
                  </label>
                  <select
                    id="bookingStaff"
                    className={inputClass}
                    value={form.staffId}
                    onChange={(event) =>
                      setForm({ ...form, staffId: event.target.value })
                    }
                  >
                    <option value="">Unassigned</option>
                    {activeStaff.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.full_name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className={labelClass} htmlFor="bookingDate">
                    Date <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="bookingDate"
                    type="date"
                    className={inputClass}
                    value={form.date}
                    onChange={(event) =>
                      setForm({ ...form, date: event.target.value })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <label className={labelClass} htmlFor="bookingTime">
                    Start time <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="bookingTime"
                    type="time"
                    className={inputClass}
                    value={form.time}
                    onChange={(event) =>
                      setForm({ ...form, time: event.target.value })
                    }
                  />
                </div>
              </div>
              <p className="text-xs text-neutral-400">
                End time:{" "}
                {selectedService
                  ? minutesToTime(
                      minutesFromMidnight(form.time || "00:00") +
                        selectedService.duration_minutes
                    )
                  : "select a service"}
              </p>
              <div className="space-y-1.5">
                <label className={labelClass} htmlFor="bookingStatus">
                  Status
                </label>
                <select
                  id="bookingStatus"
                  className={inputClass}
                  value={form.status}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      status: event.target.value as BookingStatus,
                    })
                  }
                >
                  {BOOKING_STATUSES.map((status) => (
                    <option key={status.value} value={status.value}>
                      {status.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className={labelClass} htmlFor="bookingNotes">
                  Internal notes
                </label>
                <textarea
                  id="bookingNotes"
                  className={`${inputClass} min-h-20 resize-y`}
                  value={form.notes}
                  onChange={(event) =>
                    setForm({ ...form, notes: event.target.value })
                  }
                  placeholder="Notes for your team only."
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModal({ mode: "closed" })}
                  className="rounded-lg border border-neutral-200 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  {modal.mode === "create" ? "Create booking" : "Save changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="text-neutral-400">{label}</dt>
      <dd className="text-right font-medium text-neutral-800">{value}</dd>
    </div>
  );
}

type BookingRowRaw = {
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
