import {
  ArrowUpRight,
  CalendarDays,
  Sparkles,
  TrendingUp,
  Users,
} from "lucide-react";

const stats = [
  {
    label: "Bookings today",
    value: "24",
    change: "+12% vs last week",
    icon: CalendarDays,
  },
  {
    label: "Total customers",
    value: "1,284",
    change: "+36 this month",
    icon: Users,
  },
  {
    label: "Active services",
    value: "12",
    change: "2 updated recently",
    icon: Sparkles,
  },
  {
    label: "Revenue this month",
    value: "₱86.4M",
    change: "+8.2% vs last month",
    icon: TrendingUp,
  },
];

const recentBookings = [
  {
    customer: "Amelia Hartono",
    service: "Dental Checkup",
    doctor: "Dr. Ratna Sari",
    time: "09:00",
    status: "Confirmed",
  },
  {
    customer: "Budi Santoso",
    service: "Physiotherapy Session",
    doctor: "Dr. Ivan Wijaya",
    time: "10:30",
    status: "Confirmed",
  },
  {
    customer: "Clara Wijaya",
    service: "Skin Consultation",
    doctor: "Dr. Maya Putri",
    time: "13:00",
    status: "Pending",
  },
  {
    customer: "Dimas Prakoso",
    service: "Annual Health Screening",
    doctor: "Dr. Ratna Sari",
    time: "15:30",
    status: "Cancelled",
  },
];

const statusStyles: Record<string, string> = {
  Confirmed: "bg-emerald-50 text-emerald-600",
  Pending: "bg-amber-50 text-amber-600",
  Cancelled: "bg-neutral-100 text-neutral-500",
};

export default function DashboardPage() {
  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">
          Dashboard
        </h1>
        <p className="mt-1 text-sm text-neutral-500">
          Overview of your clinic activity.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map(({ label, value, change, icon: Icon }) => (
          <div
            key={label}
            className="rounded-xl border border-neutral-200 bg-white p-5"
          >
            <div className="flex items-start justify-between">
              <span className="text-sm font-medium text-neutral-500">
                {label}
              </span>
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-neutral-100 text-neutral-600">
                <Icon className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-3 text-2xl font-semibold tracking-tight text-neutral-900">
              {value}
            </p>
            <p className="mt-1 flex items-center gap-1 text-xs text-neutral-400">
              <ArrowUpRight className="h-3 w-3" />
              {change}
            </p>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-neutral-200 bg-white">
        <div className="flex items-center justify-between border-b border-neutral-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-neutral-900">
            Recent bookings
          </h2>
          <span className="text-xs text-neutral-400">Today</span>
        </div>

        {/* Table on desktop */}
        <table className="hidden w-full text-left text-sm md:table">
          <thead>
            <tr className="border-b border-neutral-100 text-xs uppercase tracking-wide text-neutral-400">
              <th className="px-5 py-3 font-medium">Customer</th>
              <th className="px-5 py-3 font-medium">Service</th>
              <th className="px-5 py-3 font-medium">Doctor</th>
              <th className="px-5 py-3 font-medium">Time</th>
              <th className="px-5 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {recentBookings.map((booking) => (
              <tr
                key={booking.customer}
                className="border-b border-neutral-50 last:border-0"
              >
                <td className="px-5 py-3.5 font-medium text-neutral-900">
                  {booking.customer}
                </td>
                <td className="px-5 py-3.5 text-neutral-600">
                  {booking.service}
                </td>
                <td className="px-5 py-3.5 text-neutral-600">
                  {booking.doctor}
                </td>
                <td className="px-5 py-3.5 text-neutral-600">
                  {booking.time}
                </td>
                <td className="px-5 py-3.5">
                  <span
                    className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      statusStyles[booking.status]
                    }`}
                  >
                    {booking.status}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Cards on mobile */}
        <ul className="divide-y divide-neutral-100 md:hidden">
          {recentBookings.map((booking) => (
            <li key={booking.customer} className="space-y-1 px-5 py-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-neutral-900">
                  {booking.customer}
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                    statusStyles[booking.status]
                  }`}
                >
                  {booking.status}
                </span>
              </div>
              <p className="text-sm text-neutral-600">{booking.service}</p>
              <p className="text-xs text-neutral-400">
                {booking.doctor} · {booking.time}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
