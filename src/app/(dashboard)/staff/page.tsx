import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Staff } from "@/lib/staff";
import { StaffClient } from "./staff-client";

// Reads the auth session and the merchant's data on every request.
export const instant = false;

export default async function StaffPage() {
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

  let staff: Staff[] = [];
  let loadError: string | null = null;

  if (clinic) {
    const { data, error } = await supabase
      .from("staff")
      .select("id, full_name, role, is_active")
      .order("created_at", { ascending: false });

    if (error) {
      loadError = error.message;
    } else {
      staff = data.map((row) => ({
        id: row.id,
        full_name: row.full_name,
        role: row.role ?? null,
        is_active: row.is_active,
      }));
    }
  }

  return (
    <StaffClient
      clinicId={clinic?.id ?? null}
      clinicName={clinic?.name ?? null}
      initialStaff={staff}
      loadError={loadError}
    />
  );
}
