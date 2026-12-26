import { useEffect, useState } from "react";
import { FastForward, XCircle, RotateCcw } from "lucide-react";
import { api } from "../api";
import type { OrderRecord, PreferenceMemory } from "../types";

interface OrdersViewProps {
  token: string | null;
  onRequireAuth: () => void;
  onReorderDish: (dishId: string) => Promise<void>;
  onNotify: (msg: string, tone?: "ok" | "error") => void;
}

const LIFECYCLE = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

export function OrdersView({
  token,
  onRequireAuth,
  onReorderDish,
  onNotify,
}: OrdersViewProps) {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [memory, setMemory] = useState<PreferenceMemory | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [ordRes, memRes] = await Promise.all([api.listOrders(token), api.getMemory(token)]);
      setOrders(ordRes.orders);
      setMemory(memRes);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not load orders.", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Subscribe to SSE updates for active orders
  useEffect(() => {
    if (!token) return;
    const active = orders.filter((o) => o.status !== "DELIVERED" && o.status !== "CANCELLED");
    const sources = active.map((o) => {
      const es = new EventSource(
        `/api/orders/${encodeURIComponent(o.id)}/stream?token=${encodeURIComponent(token)}`
      );
      es.addEventListener("status", (ev) => {
        try {
          const updated = JSON.parse((ev as MessageEvent).data) as OrderRecord;
          setOrders((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
        } catch {
          // ignore
        }
      });
      return es;
    });
    return () => sources.forEach((es) => es.close());
  }, [token, orders.map((o) => `${o.id}:${o.status}`).join(",")]);

  const handleAdvance = async (id: string) => {
    if (!token) return;
    try {
      const res = await api.advanceOrder(token, id);
      setOrders((prev) => prev.map((o) => (o.id === id ? res.order : o)));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not advance order.", "error");
    }
  };

  const handleCancel = async (id: string) => {
    if (!token) return;
    try {
      const res = await api.cancelOrder(token, id);
      setOrders((prev) => prev.map((o) => (o.id === id ? res.order : o)));
      onNotify(`Order ${id} cancelled.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not cancel order.", "error");
    }
  };

  if (!token) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-stone-900">Your orders</h1>
        <p className="text-sm text-stone-600">
          Sign in to track live order status updates, cancel eligible orders, and reorder your usual favourites.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="rounded-lg bg-[#c84b11] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#a83d0d]"
        >
          Sign in or start
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8 space-y-8">
      <div className="flex items-baseline justify-between gap-4 border-b border-stone-200 pb-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-stone-950">Orders</h1>
          <p className="text-sm text-stone-500">
            Live order lifecycle driven by the backend simulator over Server-Sent Events.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="text-xs font-medium text-stone-600 hover:text-stone-900"
        >
          Refresh
        </button>
      </div>

      {memory && memory.usual_dishes.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-semibold text-stone-900">Your usuals</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {memory.usual_dishes.map((d) => (
              <div
                key={d.dish_id}
                className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-stone-900 truncate">{d.name}</p>
                  <p className="text-xs text-stone-500 truncate">
                    {d.restaurant_name} · Ordered {d.times_ordered}×
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void onReorderDish(d.dish_id)}
                  className="inline-flex items-center gap-1 rounded-md border border-stone-300 px-2.5 py-1.5 text-xs font-medium text-stone-800 hover:bg-stone-100 shrink-0"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add</span>
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {loading && orders.length === 0 ? (
        <p className="py-12 text-center text-sm text-stone-500">Loading order history…</p>
      ) : orders.length === 0 ? (
        <div className="rounded-xl border border-stone-200 bg-white py-14 text-center space-y-2">
          <p className="font-display text-lg font-semibold text-stone-900">No orders yet</p>
          <p className="text-sm text-stone-500">
            Once you confirm an order preview, it will stream live updates here.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const idx = LIFECYCLE.indexOf(order.status);
            const canCancel = ["PLACED", "ACCEPTED", "PREPARING"].includes(order.status);
            const canAdvance = order.status !== "DELIVERED" && order.status !== "CANCELLED";
            return (
              <article
                key={order.id}
                className="rounded-xl border border-stone-200 bg-white p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-stone-500 font-mono tabular-nums">
                      {order.id} · {order.status.replaceAll("_", " ")} · ETA {order.eta_minutes} min
                    </p>
                    <h3 className="font-display text-lg font-semibold text-stone-900">
                      {order.restaurant_name}
                    </h3>
                    <p className="text-xs text-stone-600">
                      {order.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="font-mono text-base font-semibold text-stone-900">
                      ₹{order.total}
                    </p>
                    <p className="text-[11px] text-stone-500">
                      {new Date(order.created_at).toLocaleString("en-IN", {
                        hour: "2-digit",
                        minute: "2-digit",
                        day: "numeric",
                        month: "short",
                      })}
                    </p>
                  </div>
                </div>

                {order.status !== "CANCELLED" ? (
                  <div className="grid grid-cols-5 gap-2">
                    {LIFECYCLE.map((st, i) => (
                      <div key={st} className="space-y-1">
                        <div
                          className={`h-1.5 rounded-full ${
                            i <= idx ? "bg-[#c84b11]" : "bg-stone-200"
                          }`}
                        />
                        <p className="text-[11px] text-stone-600 truncate">
                          {st.replaceAll("_", " ").toLowerCase()}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs font-medium text-red-700">Order cancelled.</p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3">
                  <p className="text-xs text-stone-500">
                    To: {order.delivery_address}
                  </p>
                  <div className="flex items-center gap-2">
                    {canAdvance && (
                      <button
                        type="button"
                        onClick={() => void handleAdvance(order.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-800 hover:bg-stone-50"
                      >
                        <FastForward className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Advance status</span>
                      </button>
                    )}
                    {canCancel && (
                      <button
                        type="button"
                        onClick={() => void handleCancel(order.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                      >
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Cancel order</span>
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
