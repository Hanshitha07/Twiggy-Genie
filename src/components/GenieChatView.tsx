import { useEffect, useRef, useState } from "react";
import { Send, Mic, MicOff, Volume2, VolumeX, RotateCcw } from "lucide-react";
import { api } from "../api";
import type {
  CartSummary,
  ChatMessage,
  OrderPreview,
  OrderRecord,
  ToolTraceEntry,
  UserProfile,
} from "../types";
import { ToolTrace } from "./ToolTrace";
import { OrderPreviewCard } from "./OrderPreviewCard";

interface GenieChatViewProps {
  token: string | null;
  user: UserProfile | null;
  cart: CartSummary | null;
  initialPrompt?: string | null;
  onConsumeInitialPrompt: () => void;
  onCartSync: (cart: CartSummary) => void;
  onOrderPlaced: (order: OrderRecord) => void;
  onRequireAuth: () => void;
  onConfirmOrder: (confirmationId: string, confirmHighValue: boolean) => Promise<OrderRecord | null>;
  onOpenCart: () => void;
}

const STARTER_PROMPTS = [
  "Order something spicy under ₹300 that arrives in 30 minutes",
  "Kuch halka aur tasty dikhao under 250",
  "Order 10 paneer biryanis for the office",
  "I want prawn curry",
  "Something nice",
  "Show me Dosa Junction 7's menu",
];

const ORDER_STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

interface LiveOrderCardProps {
  order: OrderRecord;
  token: string;
}

function LiveOrderCard({ order: initial, token }: LiveOrderCardProps) {
  const [order, setOrder] = useState<OrderRecord>(initial);

  useEffect(() => {
    setOrder(initial);
    if (initial.status === "DELIVERED" || initial.status === "CANCELLED") return;
    const es = new EventSource(`/api/orders/${encodeURIComponent(initial.id)}/stream?token=${encodeURIComponent(token)}`);
    es.addEventListener("status", (ev) => {
      try {
        const next = JSON.parse((ev as MessageEvent).data) as OrderRecord;
        setOrder(next);
      } catch {
        // ignore
      }
    });
    return () => es.close();
  }, [initial.id, initial.status, token]);

  const idx = ORDER_STEPS.indexOf(order.status);

  return (
    <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-xs font-medium text-emerald-800">
            Live order tracking · {order.status.replaceAll("_", " ")}
          </p>
          <h4 className="font-display text-base font-semibold text-stone-900">
            {order.restaurant_name} · <span className="font-mono text-sm">{order.id}</span>
          </h4>
        </div>
        <span className="font-mono text-xs text-stone-700 tabular-nums">
          ₹{order.total} · ETA {order.eta_minutes} min
        </span>
      </div>
      {order.status !== "CANCELLED" && (
        <div className="grid grid-cols-5 gap-1.5 pt-1">
          {ORDER_STEPS.map((st, i) => (
            <div key={st} className="space-y-1">
              <div
                className={`h-1.5 rounded-full transition-colors ${
                  i <= idx ? "bg-emerald-700" : "bg-stone-200"
                }`}
              />
              <p className="text-[10px] text-stone-600 truncate">
                {st === "OUT_FOR_DELIVERY" ? "On way" : st.charAt(0) + st.slice(1).toLowerCase()}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function GenieChatView({
  token,
  user,
  cart,
  initialPrompt,
  onConsumeInitialPrompt,
  onCartSync,
  onOrderPlaced,
  onRequireAuth,
  onConfirmOrder,
  onOpenCart,
}: GenieChatViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [voiceOut, setVoiceOut] = useState(false);
  const [listening, setListening] = useState(false);
  const [confirmedIds, setConfirmedIds] = useState<Set<string>>(new Set());
  const scrollRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    if (initialPrompt && token && !sending) {
      onConsumeInitialPrompt();
      void sendMessage(initialPrompt);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPrompt, token]);

  const speak = (text: string) => {
    if (!voiceOut || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text.replace(/[*#_`]/g, "").slice(0, 400));
    utter.lang = "en-IN";
    window.speechSynthesis.speak(utter);
  };

  const toggleVoiceInput = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
        start: () => void;
        stop: () => void;
      };
    };

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechCtor) {
      setMessages((prev) => [
        ...prev,
        {
          id: `sys_voice_${Date.now()}`,
          role: "assistant",
          content: "Voice input is not available in this browser. Try Chrome or Edge, or type your order below.",
        },
      ]);
      return;
    }

    const rec = new SpeechCtor();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recognitionRef.current = rec;
    try {
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
    }
  };

  const sendMessage = async (textRaw?: string) => {
    const text = (textRaw ?? input).trim();
    if (!text || sending) return;
    if (!token || !user) {
      onRequireAuth();
      return;
    }

    setInput("");
    setSending(true);

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: "user",
      content: text,
    };
    const assistantId = `a_${Date.now()}`;
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      tool_calls: [],
      streaming: true,
    };

    const historyPayload = messages
      .filter((m) => m.content.trim())
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userMsg, assistantMsg]);

    try {
      await api.streamGenieChat(token, text, historyPayload, {
        onTextDelta: (chunk) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + chunk } : m))
          );
        },
        onToolCall: (entry: ToolTraceEntry) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, tool_calls: [...(m.tool_calls || []), { ...entry }] }
                : m
            )
          );
        },
        onToolResult: (entry: ToolTraceEntry) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    tool_calls: (m.tool_calls || []).map((t) =>
                      t.id === entry.id ? entry : t
                    ),
                  }
                : m
            )
          );
        },
        onPreview: (preview: OrderPreview) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, preview } : m))
          );
        },
        onOrderPlaced: (order: OrderRecord) => {
          onOrderPlaced(order);
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, order } : m))
          );
        },
        onCartUpdate: (nextCart) => {
          onCartSync(nextCart);
        },
        onDone: (payload) => {
          onCartSync(payload.cart);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, content: m.content || payload.reply, streaming: false }
                : m
            )
          );
          speak(payload.reply);
        },
        onError: (msg) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, error: msg, streaming: false } : m
            )
          );
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not reach Genie. Please try again.";
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, error: msg, streaming: false } : m))
      );
    } finally {
      setSending(false);
    }
  };

  const handleCardConfirm = async (confirmationId: string, confirmHighValue: boolean) => {
    const placed = await onConfirmOrder(confirmationId, confirmHighValue);
    if (placed) {
      setConfirmedIds((prev) => new Set(prev).add(confirmationId));
      setMessages((prev) => [
        ...prev,
        {
          id: `sys_${Date.now()}`,
          role: "assistant",
          content: `Order ${placed.id} placed from ${placed.restaurant_name} for ₹${placed.total}. Tracking status live below.`,
          order: placed,
        },
      ]);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main Chat Column */}
        <section className="lg:col-span-8 flex flex-col rounded-2xl border border-stone-200 bg-white overflow-hidden h-[calc(100vh-140px)] min-h-[540px]">
          <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3.5">
            <div>
              <h1 className="font-display text-lg font-bold text-stone-900">Genie</h1>
              <p className="text-xs text-stone-500">
                {user
                  ? `${user.city} · ${user.diet} · ${user.allergens.length > 0 ? `no ${user.allergens.join(", ")}` : "no allergens"} · budget ₹${user.default_budget}`
                  : "Sign in to start ordering through the remote /mcp server"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setVoiceOut((v) => !v)}
                aria-label={voiceOut ? "Disable voice responses" : "Enable voice responses"}
                className={`rounded-lg p-2 text-xs transition-colors ${
                  voiceOut
                    ? "bg-orange-50 text-[#c84b11]"
                    : "text-stone-500 hover:bg-stone-100 hover:text-stone-900"
                }`}
              >
                {voiceOut ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => setMessages([])}
                aria-label="Reset conversation"
                className="rounded-lg p-2 text-stone-500 hover:bg-stone-100 hover:text-stone-900"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
            {!user ? (
              <div className="py-12 max-w-md mx-auto text-center space-y-4">
                <h2 className="font-display text-2xl font-bold text-stone-900">
                  Start your protected session
                </h2>
                <p className="text-sm text-stone-600">
                  Genie connects to Twiggy&apos;s live Streamable HTTP MCP server using your personal bearer token so every cart update respects your diet, allergens, and budget.
                </p>
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="rounded-lg bg-[#c84b11] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#a83d0d]"
                >
                  Sign in or create dining profile
                </button>
              </div>
            ) : messages.length === 0 ? (
              <div className="space-y-6 py-6">
                <div className="space-y-1.5">
                  <h2 className="font-display text-xl font-semibold text-stone-900">
                    What sounds good in {user.city}?
                  </h2>
                  <p className="text-sm text-stone-500">
                    Try natural English, Hinglish, multi-turn swaps (&ldquo;make it two&rdquo;), or safety traps. Every action uses the exact same 8 MCP tools at <span className="font-mono text-xs">/mcp</span>.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendMessage(prompt)}
                      className="rounded-lg border border-stone-200 bg-stone-50/70 px-3.5 py-2.5 text-left text-xs text-stone-800 hover:border-stone-400 hover:bg-stone-100 transition-colors"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={m.role === "user" ? "flex justify-end" : "flex justify-start"}
                >
                  <div
                    className={
                      m.role === "user"
                        ? "max-w-[82%] rounded-2xl rounded-tr-sm bg-stone-900 px-4 py-2.5 text-sm text-white"
                        : "w-full max-w-[92%] space-y-1"
                    }
                  >
                    {m.role === "assistant" && m.tool_calls && m.tool_calls.length > 0 && (
                      <ToolTrace traces={m.tool_calls} />
                    )}

                    {m.content && (
                      <div
                        className={
                          m.role === "assistant"
                            ? "text-sm leading-relaxed text-stone-800 whitespace-pre-wrap"
                            : "whitespace-pre-wrap"
                        }
                      >
                        {m.content}
                      </div>
                    )}

                    {m.streaming && !m.content && (
                      <p className="text-xs text-stone-400">Calling MCP tools and preparing response…</p>
                    )}

                    {m.error && (
                      <p className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                        {m.error}
                      </p>
                    )}

                    {m.preview && (
                      <OrderPreviewCard
                        preview={m.preview}
                        confirmed={confirmedIds.has(m.preview.confirmation_id)}
                        onConfirm={handleCardConfirm}
                      />
                    )}

                    {m.order && token && <LiveOrderCard order={m.order} token={token} />}
                  </div>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="border-t border-stone-200 bg-stone-50/70 p-3 flex items-center gap-2"
          >
            <button
              type="button"
              onClick={toggleVoiceInput}
              aria-label={listening ? "Stop voice input" : "Start voice input"}
              className={`rounded-lg p-2.5 transition-colors shrink-0 ${
                listening
                  ? "bg-red-600 text-white"
                  : "border border-stone-300 bg-white text-stone-700 hover:bg-stone-100"
              }`}
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={sending}
              placeholder={
                user
                  ? "Ask Genie in English or Hinglish… e.g. 'make it two' or 'swap for less spicy'"
                  : "Sign in to chat with Genie"
              }
              className="flex-1 rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-[#c84b11] focus:outline-none disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#c84b11] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#a83d0d] disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              <span>Send</span>
            </button>
          </form>
        </section>

        {/* Live Cart Side Panel */}
        <aside className="lg:col-span-4 rounded-2xl border border-stone-200 bg-white p-5 space-y-4">
          <div className="flex items-baseline justify-between border-b border-stone-200 pb-3">
            <h2 className="font-display text-base font-semibold text-stone-900">Live cart</h2>
            <span className="font-mono text-xs text-stone-500 tabular-nums">
              {cart?.item_count ?? 0} items
            </span>
          </div>

          {!cart || cart.items.length === 0 ? (
            <p className="text-sm text-stone-500 py-6 text-center">
              Items Genie adds via <span className="font-mono text-xs">add_to_cart</span> appear here immediately.
            </p>
          ) : (
            <div className="space-y-3">
              <div>
                <p className="text-xs text-stone-500">{cart.diet_summary} · ETA {cart.eta_minutes} min</p>
                <p className="font-medium text-sm text-stone-900">{cart.restaurant_name}</p>
              </div>
              <div className="divide-y divide-stone-100">
                {cart.items.map((item) => (
                  <div key={item.dish_id} className="flex justify-between gap-2 py-2 text-xs">
                    <span className="text-stone-800 truncate">
                      {item.quantity} × {item.name}
                    </span>
                    <span className="font-mono text-stone-900 tabular-nums shrink-0">
                      ₹{item.line_total}
                    </span>
                  </div>
                ))}
              </div>
              <div className="border-t border-stone-200 pt-2.5 space-y-1 text-xs text-stone-600 tabular-nums">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span className="font-mono">₹{cart.subtotal}</span>
                </div>
                <div className="flex justify-between">
                  <span>Delivery</span>
                  <span className="font-mono">{cart.delivery_fee === 0 ? "Free" : `₹${cart.delivery_fee}`}</span>
                </div>
                <div className="flex justify-between">
                  <span>GST (5%)</span>
                  <span className="font-mono">₹{cart.taxes}</span>
                </div>
                <div className="flex justify-between pt-1.5 text-sm font-semibold text-stone-900 border-t border-stone-200">
                  <span>Total</span>
                  <span className="font-mono">₹{cart.total}</span>
                </div>
              </div>
              {cart.budget_warning && (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2">
                  {cart.budget_warning}
                </p>
              )}
              <button
                type="button"
                onClick={onOpenCart}
                className="w-full rounded-lg bg-stone-900 px-4 py-2 text-xs font-medium text-white hover:bg-[#c84b11] transition-colors"
              >
                Open checkout drawer
              </button>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
