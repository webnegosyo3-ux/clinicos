import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { InventoryCategory, InventoryItem } from "@/lib/inventory";
import { InventoryClient } from "./inventory-client";

export const instant = false;

export default async function InventoryPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: clinic } = await supabase
    .from("clinics")
    .select("id, name")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  let items: InventoryItem[] = [];
  let categories: InventoryCategory[] = [];
  let loadError: string | null = null;

  if (clinic) {
    const [itemsRes, catRes] = await Promise.all([
      supabase
        .from("inventory_items")
        .select("id, category_id, name, sku, description, unit, current_stock, minimum_stock, cost_per_unit, is_active, inventory_categories(name)")
        .eq("tenant_id", clinic.id)
        .order("name"),
      supabase
        .from("inventory_categories")
        .select("id, name, description")
        .eq("tenant_id", clinic.id)
        .order("name"),
    ]);

    if (itemsRes.error || catRes.error) {
      loadError = itemsRes.error?.message ?? catRes.error?.message ?? null;
    } else {
      categories = catRes.data as InventoryCategory[];
      items = (itemsRes.data as unknown as {
        id: string; category_id: string | null; name: string; sku: string | null;
        description: string | null; unit: string; current_stock: number;
        minimum_stock: number; cost_per_unit: number; is_active: boolean;
        inventory_categories: { name: string } | null;
      }[]).map((r) => ({
        id: r.id,
        category_id: r.category_id,
        category_name: r.inventory_categories?.name ?? null,
        name: r.name,
        sku: r.sku,
        description: r.description,
        unit: r.unit,
        current_stock: Number(r.current_stock),
        minimum_stock: Number(r.minimum_stock),
        cost_per_unit: Number(r.cost_per_unit),
        is_active: r.is_active,
      }));
    }
  }

  return (
    <InventoryClient
      clinicId={clinic?.id ?? null}
      clinicName={clinic?.name ?? null}
      initialItems={items}
      initialCategories={categories}
      loadError={loadError}
    />
  );
}
