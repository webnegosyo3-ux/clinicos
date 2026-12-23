"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";
import { Sidebar, NAV_ITEMS } from "@/components/sidebar";

const TITLES: Record<string, string> = {
  "/": "Dashboard",
  "/bookings": "Bookings",
  "/customers": "Customers",
  "/services": "Services",
  "/inventory": "Inventory",
  "/expenses": "Expenses",
  "/staff": "Staff",
  "/clinic-profile": "Clinic Profile",
  "/ai-receptionist": "AI Receptionist",
  "/settings": "Settings",
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  const active =
    NAV_ITEMS.find((item) => item.href === pathname)?.label ??
    TITLES[pathname] ??
    "Operayt PH";

  return (
    <div className="min-h-screen bg-white">
      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-neutral-200 bg-white px-4 py-3 lg:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open menu"
          className="rounded-md p-1.5 text-neutral-600 hover:bg-neutral-100"
        >
          <Menu className="h-5 w-5" />
        </button>
        <span className="text-sm font-semibold text-neutral-900">{active}</span>
      </header>

      <Sidebar open={open} onClose={() => setOpen(false)} />

      <main className="px-4 py-6 sm:px-6 lg:ml-64 lg:px-10 lg:py-10">
        {children}
      </main>
    </div>
  );
}
