"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bot,
  Building2,
  CalendarDays,
  FileText,
  LayoutDashboard,
  LogOut,
  Package,
  Receipt,
  Settings,
  Sparkles,
  UserCog,
  Users,
  X,
} from "lucide-react";

export const NAV_ITEMS = [
  { label: "Dashboard",       href: "/",               icon: LayoutDashboard },
  { label: "Bookings",        href: "/bookings",        icon: CalendarDays },
  { label: "Customers",       href: "/customers",       icon: Users },
  { label: "Services",        href: "/services",        icon: Sparkles },
  { label: "Inventory",       href: "/inventory",       icon: Package },
  { label: "Expenses",        href: "/expenses",        icon: Receipt },
  { label: "Invoices",        href: "/invoices",        icon: FileText },
  { label: "Staff",           href: "/staff",           icon: UserCog },
  { label: "Clinic Profile",  href: "/clinic-profile",  icon: Building2 },
  { label: "AI Receptionist", href: "/ai-receptionist", icon: Bot },
  { label: "Settings",        href: "/settings",        icon: Settings },
] as const;

export function Sidebar({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const pathname = usePathname();

  async function handleSignOut() {
    onClose();
    const { createClient } = await import("@/lib/supabase/client");
    const supabase = createClient();
    await supabase.auth.signOut();
    // Hard navigate so the server proxy picks up the cleared session cookies.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/login");
  }

  return (
    <>
      {/* Overlay for mobile drawer */}
      {open && (
        <div
          className="fixed inset-0 z-40 bg-neutral-900/30 lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-neutral-200 bg-white transition-transform duration-200 lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between px-5 py-5">
          <Link
            href="/"
            onClick={onClose}
            className="flex items-center gap-2 text-base font-semibold tracking-tight text-neutral-900"
          >
            <Image
              src="/operayt-logo.jpg"
              alt="Operayt PH"
              width={32}
              height={32}
              className="h-8 w-8 rounded-lg object-contain"
            />
            Operayt PH
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 px-3">
          {NAV_ITEMS.map(({ label, href, icon: Icon }) => {
            const isActive =
              href === "/" ? pathname === "/" : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                onClick={onClose}
                className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-neutral-100 text-neutral-900"
                    : "text-neutral-600 hover:bg-neutral-50 hover:text-neutral-900"
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-neutral-200 px-3 py-4">
          <button
            type="button"
            onClick={handleSignOut}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-neutral-600 transition-colors hover:bg-neutral-50 hover:text-neutral-900"
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </button>
          <div className="mt-3 flex items-center gap-2.5 rounded-lg bg-neutral-50 px-3 py-2.5">
            <Image
              src="/operayt-logo.jpg"
              alt="Operayt PH"
              width={40}
              height={40}
              className="h-10 w-10 rounded-lg object-contain"
            />
            <p className="text-xs leading-tight text-neutral-400">
              Powered by
              <span className="block text-sm font-semibold text-neutral-800">
                Operayt PH
              </span>
            </p>
          </div>
        </div>
      </aside>
    </>
  );
}
