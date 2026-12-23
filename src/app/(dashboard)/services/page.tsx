import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Service } from "@/lib/services";
import { ServicesClient } from "./services-client";

// Reads the auth session and the merchant's data on every request.
export const instant = false;

export default async function ServicesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // RLS scopes this to clinics owned by the signed-in merchant.
  const { data: clinic } = await supabase
    .from("clinics")
    .select("id, name")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  let services: Service[] = [];
  let loadError: string | null = null;

  if (clinic) {
    const { data, error } = await supabase
      .from("services")
      .select("id, name, description, duration_minutes, price, is_active")
      .order("created_at", { ascending: false });

    if (error) {
      loadError = error.message;
    } else {
      services = data.map((row) => ({
        id: row.id,
        name: row.name,
        description: row.description ?? null,
        duration_minutes: row.duration_minutes,
        price: Number(row.price),
        is_active: row.is_active ?? true,
      }));
    }
  }

  return (
    <ServicesClient
      clinicId={clinic?.id ?? null}
      clinicName={clinic?.name ?? null}
      initialServices={services}
      loadError={loadError}
    />
  );
}
