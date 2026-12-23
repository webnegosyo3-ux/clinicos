import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Expense, ExpenseCategory } from "@/lib/expenses";
import { ExpensesClient } from "./expenses-client";

export const instant = false;

export default async function ExpensesPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: clinic } = await supabase
    .from("clinics")
    .select("id, name")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  let expenses: Expense[] = [];
  let categories: ExpenseCategory[] = [];
  let loadError: string | null = null;

  if (clinic) {
    const [expRes, catRes] = await Promise.all([
      supabase
        .from("expenses")
        .select("id, category_id, description, amount, expense_date, payment_method, receipt_url, notes, created_at, expense_categories(name)")
        .order("expense_date", { ascending: false })
        .order("created_at", { ascending: false }),
      supabase
        .from("expense_categories")
        .select("id, name")
        .order("name"),
    ]);

    if (expRes.error || catRes.error) {
      loadError = expRes.error?.message ?? catRes.error?.message ?? null;
    } else {
      categories = catRes.data as ExpenseCategory[];
      expenses = (expRes.data as unknown as {
        id: string; category_id: string | null; description: string;
        amount: number; expense_date: string; payment_method: string;
        receipt_url: string | null; notes: string | null; created_at: string;
        expense_categories: { name: string } | null;
      }[]).map((r) => ({
        id: r.id,
        category_id: r.category_id,
        category_name: r.expense_categories?.name ?? null,
        description: r.description,
        amount: Number(r.amount),
        expense_date: r.expense_date,
        payment_method: r.payment_method,
        receipt_url: r.receipt_url,
        notes: r.notes,
        created_at: r.created_at,
      }));
    }
  }

  return (
    <ExpensesClient
      clinicId={clinic?.id ?? null}
      clinicName={clinic?.name ?? null}
      initialExpenses={expenses}
      initialCategories={categories}
      loadError={loadError}
    />
  );
}
