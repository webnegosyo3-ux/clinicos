"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, MessageCircle, Send, X } from "lucide-react";

type ChatMessage = {
  role: "assistant" | "user";
  content: string;
  handoff?: boolean;
};

function visitorKey(): string {
  const storageKey = "clinic-os-visitor";
  try {
    const existing = window.sessionStorage.getItem(storageKey);
    if (existing) return existing;
    const generated =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `v-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    window.sessionStorage.setItem(storageKey, generated);
    return generated;
  } catch {
    return "anonymous-visitor";
  }
}

export function ChatWidget({
  slug,
  clinicName,
}: {
  slug: string;
  clinicName: string;
}) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      content: `Hi! Ask me about our services, prices, opening hours, or how to book.`,
    },
  ]);
  const [input, setInput] = useState("");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
    });
  }, [messages, open]);

  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = input.trim();
    if (!message || busy) return;
    setInput("");
    setMessages((current) => [...current, { role: "user", content: message }]);
    setBusy(true);
    try {
      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug,
          conversationId,
          visitorKey: visitorKey(),
          message,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) {
        const code = data.error ?? "";
        setMessages((current) => [
          ...current,
          {
            role: "assistant",
            content:
              code === "ai_disabled"
                ? "The assistant is currently offline, but you can still browse services and book on this page."
                : code === "too_many_requests"
                  ? "You're sending messages a bit fast. Please wait a moment and try again."
                  : "Sorry, something went wrong. Please try again.",
          },
        ]);
        return;
      }
      setConversationId(data.conversationId ?? null);
      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          content: data.reply ?? "",
          handoff: data.handoff === true,
        },
      ]);
    } catch {
      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          content: "Sorry, something went wrong. Please try again.",
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Open chat with ${clinicName}`}
          className="fixed bottom-5 right-5 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-neutral-900 text-white shadow-lg transition-colors hover:bg-neutral-700"
        >
          <MessageCircle className="h-5 w-5" />
        </button>
      )}

      {open && (
        <div className="fixed inset-x-3 bottom-3 z-40 flex max-h-[75vh] flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-lg sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-96">
          <div className="flex items-center justify-between border-b border-neutral-200 px-4 py-3">
            <div>
              <p className="text-sm font-semibold text-neutral-900">
                {clinicName} assistant
              </p>
              <p className="text-[11px] text-neutral-400">
                Answers come only from clinic information
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close chat"
              className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
            {messages.map((message, index) => (
              <div key={index}>
                <div
                  className={`max-w-[85%] whitespace-pre-line rounded-xl px-3.5 py-2 text-sm ${
                    message.role === "user"
                      ? "ml-auto bg-neutral-900 text-white"
                      : "bg-neutral-100 text-neutral-800"
                  }`}
                >
                  {message.content}
                </div>
                {message.handoff && (
                  <p className="mt-1 text-[11px] text-amber-600">
                    Our team will follow up personally.
                  </p>
                )}
              </div>
            ))}
            {busy && (
              <p className="flex items-center gap-2 text-xs text-neutral-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Typing…
              </p>
            )}
          </div>

          <form
            onSubmit={send}
            className="flex items-center gap-2 border-t border-neutral-200 px-4 py-3"
          >
            <input
              className="flex-1 rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-400 focus:outline-none"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Ask about services, prices, hours…"
              maxLength={1000}
            />
            <button
              type="submit"
              disabled={busy}
              aria-label="Send message"
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-neutral-900 text-white transition-colors hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
