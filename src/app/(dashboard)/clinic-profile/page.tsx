import Link from "next/link";
import { Lock } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { normalizeHours, type ClinicProfile } from "@/lib/clinic-profile";
import { ClinicProfileForm } from "./clinic-profile-form";

// This page reads the auth session and clinic row on every request, so it must
// not be prerendered; "instant = false" marks it as a blocking route.
export const instant = false;

export default async function ClinicProfilePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // RLS scopes every clinics row to clinics owned by the signed-in user, so
  // without a session there is nothing this page may read or write. No
  // temporary or bypassed access is created.
  if (!user) {
    return (
      <div className="mx-auto max-w-6xl space-y-8">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">
            Clinic Profile
          </h1>
          <p className="mt-1 text-sm text-neutral-500">
            View and edit your clinic information.
          </p>
        </div>
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-neutral-200 bg-neutral-50 px-6 py-16 text-center">
          <Lock className="h-8 w-8 text-neutral-300" />
          <p className="text-sm font-medium text-neutral-600">
            Sign-in required
          </p>
          <p className="max-w-md text-xs leading-relaxed text-neutral-400">
            Saving the clinic profile is protected by Supabase Row Level
            Security, which only allows access to clinics owned by your signed-in
            account. Sign in to view and edit your clinic.
          </p>
          <Link
            href="/login"
            className="text-xs font-medium text-neutral-700 underline"
          >
            Go to sign in
          </Link>
        </div>
      </div>
    );
  }

  const { data } = await supabase
    .from("clinics")
    .select(
      "id, name, contact_number, email, address, description, logo_url, slug, timezone, operating_hours"
    )
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  const clinic: ClinicProfile | null = data
    ? {
        id: data.id,
        name: data.name,
        contact_number: data.contact_number ?? null,
        email: data.email ?? null,
        address: data.address ?? null,
        description: data.description ?? null,
        logo_url: data.logo_url ?? null,
        slug: data.slug ?? null,
        timezone: data.timezone ?? null,
        operating_hours: normalizeHours(data.operating_hours),
      }
    : null;

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">
          Clinic Profile
        </h1>
        <p className="mt-1 text-sm text-neutral-500">
          {clinic
            ? "Keep your clinic details up to date."
            : "Set up your clinic before taking bookings."}
        </p>
      </div>
      <ClinicProfileForm clinic={clinic} />
    </div>
  );
}
