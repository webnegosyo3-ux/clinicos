import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BookingClient } from "./booking-client";
import { ChatWidget } from "./chat-widget";

// Public clinic page: no session, anon-key reads limited by RLS and column
// grants to published clinics and their active services.
export const instant = false;

type ClinicPublicRow = {
  id: string;
  name: string;
  description: string | null;
  logo_url: string | null;
};

export default async function PublicBookingPage({
  params,
}: PageProps<"/book/[slug]">) {
  const { slug } = await params;

  if (!slug || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
    notFound();
  }

  const supabase = await createClient();
  const { data: clinic } = await supabase
    .from("clinics")
    .select("id, name, description, logo_url")
    .eq("slug", slug)
    .limit(1)
    .maybeSingle();

  if (!clinic) {
    notFound();
  }

  const { data: services } = await supabase
    .from("services")
    .select("id, name, description, duration_minutes, price")
    .eq("clinic_id", clinic.id)
    .eq("is_active", true)
    .order("name", { ascending: true });

  return (
    <>
      <BookingClient
        slug={slug}
        clinic={{
          name: (clinic as ClinicPublicRow).name,
          description: (clinic as ClinicPublicRow).description ?? "",
          logoUrl: (clinic as ClinicPublicRow).logo_url ?? null,
        }}
        services={(services ?? []).map((row) => ({
          id: row.id,
          name: row.name,
          description: row.description ?? "",
          durationMinutes: row.duration_minutes,
          price: Number(row.price),
        }))}
      />
      <ChatWidget slug={slug} clinicName={(clinic as ClinicPublicRow).name} />
    </>
  );
}