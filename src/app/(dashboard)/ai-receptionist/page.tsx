import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { ConversationSummary } from "@/lib/ai-receptionist";
import { AiReceptionistClient } from "./ai-receptionist-client";

// Reads the auth session and the merchant's data on every request.
export const instant = false;

export default async function AiReceptionistPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: clinic } = await supabase
    .from("clinics")
    .select("id, name, ai_enabled, ai_name, ai_personality")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  let conversations: ConversationSummary[] = [];
  let loadError: string | null = null;

  if (clinic) {
    const [conversationResult, messageResult] = await Promise.all([
      supabase
        .from("conversations")
        .select("id, status, created_at, updated_at")
        .order("updated_at", { ascending: false })
        .limit(50),
      supabase
        .from("messages")
        .select("conversation_id, role, content, is_handoff, created_at")
        .order("created_at", { ascending: true }),
    ]);

    if (conversationResult.error || messageResult.error) {
      loadError =
        conversationResult.error?.message ??
        messageResult.error?.message ??
        null;
    } else {
      const grouped = new Map<string, ConversationSummary>();
      for (const row of conversationResult.data as {
        id: string;
        status: ConversationSummary["status"];
        created_at: string;
        updated_at: string;
      }[]) {
        grouped.set(row.id, {
          id: row.id,
          status: row.status,
          created_at: row.created_at,
          updated_at: row.updated_at,
          messages: [],
        });
      }
      for (const row of messageResult.data as {
        conversation_id: string;
        role: "visitor" | "assistant";
        content: string;
        is_handoff: boolean;
        created_at: string;
      }[]) {
        grouped.get(row.conversation_id)?.messages.push({
          role: row.role,
          content: row.content,
          is_handoff: row.is_handoff,
          created_at: row.created_at,
        });
      }
      conversations = [...grouped.values()];
    }
  }

  return (
    <AiReceptionistClient
      clinicId={clinic?.id ?? null}
      clinicName={clinic?.name ?? null}
      initialEnabled={clinic?.ai_enabled ?? false}
      initialName={clinic?.ai_name ?? ""}
      initialPersonality={clinic?.ai_personality ?? ""}
      initialConversations={conversations}
      loadError={loadError}
    />
  );
}
