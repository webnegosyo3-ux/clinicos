import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  customerSelect,
  mapCustomer,
  type Customer,
  type CustomerRow,
} from "@/lib/customers";
import { CustomersClient } from "./customers-client";

// Reads the auth session and the merchant's data on every request.
export const instant = false;

export default async function CustomersPage() {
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

  let customers: Customer[] = [];
  let loadError: string | null = null;

  if (clinic) {
    const { data, error } = await supabase
      .from("customers")
      .select(customerSelect())
      .order("created_at", { ascending: false });

    if (error) {
      loadError = error.message;
    } else {
      customers = (data as unknown as CustomerRow[]).map(mapCustomer);
    }
  }

  return (
    <CustomersClient
      clinicId={clinic?.id ?? null}
      clinicName={clinic?.name ?? null}
      initialCustomers={customers}
      loadError={loadError}
    />
  );
}
