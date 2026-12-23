"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Inbox,
  Loader2,
  MessageSquare,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  conversationStatusClass,
  conversationStatusLabel,
  type ConversationSummary,
} from "@/lib/ai-receptionist";

function formatStamp(iso: string): string {
  const date = new Date(iso);
  return `${date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  })} ${date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  })}`;
}

export function AiReceptionistClient({
  clinicId,
  clinicName,
  initialEnabled,
  initialName,
  initialPersonality,
  initialConversations,
  loadError,
}: {
  clinicId: string | null;
  clinicName: string | null;
  initialEnabled: boolean;
  initialName: string;
  initialPersonality: string;
  initialConversations: ConversationSummary[];
  loadError: string | null;
}) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [aiName, setAiName] = useState(initialName || "Ava");
  const [personality, setPersonality] = useState(initialPersonality);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );
  const [conversations] = useState<ConversationSummary[]>(initialConversations);
  const [openConversation, setOpenConversation] =
    useState<ConversationSummary | null>(null);

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);

    const trimmedName = aiName.trim();
    if (trimmedName.length < 2 || trimmedName.length > 40) {
      setNotice({ type: "err", text: "Assistant name must be 2-40 characters." });
      return;
    }
    if (personality.trim().length > 500) {
      setNotice({
        type: "err",
        text: "Personality guidance must stay under 500 characters.",
      });
      return;
    }

    setSaving(true);
    const supabase = createClient();
    const { error } = await supabase
      .from("clinics")
      .update({
        ai_enabled: enabled,
        ai_name: trimmedName,
        ai_personality: personality.trim() || null,
      })
      .eq("id", clinicId as string);
    setSaving(false);

    if (error) {
      setNotice({ type: "err", text: `Saving failed: ${error.message}` });
      return;
    }
    setNotice({ type: "ok", text: "AI receptionist settings saved." });
  }

  const inputClass =
    "w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-400 focus:outline-none";
  const labelClass = "text-sm font-medium text-neutral-700";

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-900">
          AI Receptionist
        </h1>
        <p className="mt-1 text-sm text-neutral-500">
          {clinicName
            ? `Configure the assistant that chats with visitors of ${clinicName}.`
            : "Configure your clinic's chat assistant."}
        </p>
      </div>

      {notice && (
        <div
          className={`flex items-center gap-2 rounded-lg border px-4 py-3 text-sm ${
            notice.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-red-200 bg-red-50 text-red-700"
          }`}
        >
          {notice.type === "ok" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          {notice.text}
        </div>
      )}

      {loadError && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Could not load settings or conversations: {loadError}. If the
            message mentions &quot;ai_enabled&quot; or a missing table, run
            migration{" "}
            <code>supabase/migrations/0007_ai_receptionist.sql</code> in the
            Supabase SQL editor.
          </span>
        </div>
      )}

      {!clinicId ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-neutral-200 bg-neutral-50 px-6 py-16 text-center">
          <Bot className="h-8 w-8 text-neutral-300" />
          <p className="text-sm font-medium text-neutral-600">
            Set up your clinic profile first
          </p>
          <p className="max-w-sm text-xs text-neutral-400">
            The assistant uses your clinic details, so create your clinic
            profile before enabling it.
          </p>
          <Link
            href="/clinic-profile"
            className="text-xs font-medium text-neutral-700 underline"
          >
            Go to Clinic Profile
          </Link>
        </div>
      ) : (
        <>
          <form
            onSubmit={handleSave}
            className="space-y-5 rounded-xl border border-neutral-200 bg-white p-5 sm:p-6"
          >
            <h2 className="text-sm font-semibold text-neutral-900">
              Assistant settings
            </h2>
            <label className="flex items-center gap-3 text-sm text-neutral-700">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-neutral-300"
                checked={enabled}
                onChange={(event) => setEnabled(event.target.checked)}
              />
              Enable the AI receptionist on my public booking page
            </label>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className={labelClass} htmlFor="aiName">
                  Assistant name
                </label>
                <input
                  id="aiName"
                  className={inputClass}
                  value={aiName}
                  onChange={(event) => setAiName(event.target.value)}
                  placeholder="Ava"
                />
              </div>
              <div className="space-y-1.5">
                <label className={labelClass} htmlFor="aiPersonality">
                  Personality guidance
                </label>
                <textarea
                  id="aiPersonality"
                  className={`${inputClass} min-h-20 resize-y`}
                  value={personality}
                  onChange={(event) => setPersonality(event.target.value)}
                  placeholder="Warm, concise, always suggests booking online."
                />
                <p className="text-xs text-neutral-400">
                  {personality.length}/500 characters
                </p>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-neutral-400">
              The assistant answers only from your clinic profile and active
              services: prices, durations, operating hours, address, contact
              details, and your public booking URL. It never gives medical
              advice, and it hands the conversation to your team whenever it is
              unsure.
            </p>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Save settings
              </button>
            </div>
          </form>

          <div className="rounded-xl border border-neutral-200 bg-white">
            <div className="flex items-center gap-2 border-b border-neutral-200 px-5 py-4">
              <Inbox className="h-4 w-4 text-neutral-400" />
              <h2 className="text-sm font-semibold text-neutral-900">
                Conversation inbox
              </h2>
            </div>
            {conversations.length === 0 ? (
              <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
                <MessageSquare className="h-8 w-8 text-neutral-300" />
                <p className="text-sm font-medium text-neutral-600">
                  No conversations yet
                </p>
                <p className="max-w-sm text-xs text-neutral-400">
                  Visitor chats from your public booking page will appear here,
                  including any conversations that need human follow-up.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-neutral-100">
                {conversations.map((conversation) => (
                  <li key={conversation.id}>
                    <button
                      type="button"
                      onClick={() => setOpenConversation(conversation)}
                      className="flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left hover:bg-neutral-50"
                    >
                      <span>
                        <span className="block text-sm font-medium text-neutral-900">
                          Visitor chat · {formatStamp(conversation.created_at)}
                        </span>
                        <span className="mt-0.5 block max-w-md truncate text-xs text-neutral-400">
                          {conversation.messages.at(-1)?.content ??
                            "No messages"}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        <span className="text-xs text-neutral-400">
                          {conversation.messages.length} msg
                        </span>
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${conversationStatusClass(
                            conversation.status
                          )}`}
                        >
                          {conversationStatusLabel(conversation.status)}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}

      {openConversation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
          <div
            className="absolute inset-0 bg-neutral-900/30"
            onClick={() => setOpenConversation(null)}
            aria-hidden="true"
          />
          <div className="relative z-10 flex max-h-[80vh] w-full max-w-lg flex-col rounded-xl border border-neutral-200 bg-white shadow-lg">
            <div className="flex items-center justify-between border-b border-neutral-200 px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-neutral-900">
                  Visitor conversation
                </h2>
                <p className="mt-0.5 text-xs text-neutral-400">
                  Started {formatStamp(openConversation.created_at)} ·{" "}
                  {conversationStatusLabel(openConversation.status)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpenConversation(null)}
                aria-label="Close"
                className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
              {openConversation.messages.map((message, index) => (
                <div key={index}>
                  <div
                    className={`max-w-[85%] whitespace-pre-line rounded-xl px-3.5 py-2 text-sm ${
                      message.role === "visitor"
                        ? "bg-neutral-100 text-neutral-800"
                        : "ml-auto bg-neutral-900 text-white"
                    }`}
                  >
                    {message.content}
                  </div>
                  <p
                    className={`mt-1 text-[11px] text-neutral-400 ${
                      message.role === "assistant" ? "text-right" : ""
                    }`}
                  >
                    {formatStamp(message.created_at)}
                    {message.is_handoff ? " · human handoff" : ""}
                  </p>
                </div>
              ))}
            </div>
            <div className="border-t border-neutral-200 px-5 py-3 text-xs text-neutral-400">
              Contact details for follow-up are in your Clinic Profile and the
              booking record.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
