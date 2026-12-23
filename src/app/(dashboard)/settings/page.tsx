import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { PaymentConfig } from "@/lib/payments";
import { PaymentSettingsClient } from "./payment-settings-client";

export const instant = false;

export default async function SettingsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: clinic } = await supabase
    .from("clinics")
    .select("id, name, gcash_qr_url, gcash_number, maya_qr_url, maya_number, bank_name, bank_account_name, bank_account_number, paymongo_enabled, currency")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  const config: PaymentConfig = {
    gcash_qr_url:        clinic?.gcash_qr_url        ?? null,
    gcash_number:        clinic?.gcash_number        ?? null,
    maya_qr_url:         clinic?.maya_qr_url         ?? null,
    maya_number:         clinic?.maya_number         ?? null,
    bank_name:           clinic?.bank_name           ?? null,
    bank_account_name:   clinic?.bank_account_name   ?? null,
    bank_account_number: clinic?.bank_account_number ?? null,
    paymongo_enabled:    clinic?.paymongo_enabled     ?? false,
    currency:            clinic?.currency             ?? "PHP",
  };

  return (
    <PaymentSettingsClient
      clinicId={clinic?.id ?? null}
      clinicName={clinic?.name ?? null}
      initialConfig={config}
    />
  );
}
