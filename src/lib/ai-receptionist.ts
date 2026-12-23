export type ConversationMessage = {
  role: "visitor" | "assistant";
  content: string;
  is_handoff: boolean;
  created_at: string;
};

export type ConversationSummary = {
  id: string;
  status: "open" | "handoff" | "closed";
  created_at: string;
  updated_at: string;
  messages: ConversationMessage[];
};

export function conversationStatusClass(status: string): string {
  if (status === "handoff") return "bg-amber-50 text-amber-600";
  if (status === "closed") return "bg-neutral-100 text-neutral-500";
  return "bg-emerald-50 text-emerald-600";
}

export function conversationStatusLabel(status: string): string {
  if (status === "handoff") return "Needs human follow-up";
  if (status === "closed") return "Closed";
  return "Open";
}
