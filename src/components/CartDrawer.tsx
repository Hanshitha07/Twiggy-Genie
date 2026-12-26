import { useState } from "react";
import { Minus, Plus, Trash2, X, ShieldAlert } from "lucide-react";
import type { CartSummary, OrderPreview } from "../types";
import { OrderPreviewCard } from "./OrderPreviewCard";

interface CartDrawerProps {
  open: boolean;
  onClose: () => void;
  cart: CartSummary | null;
  preview: OrderPreview | null;
  isAuthenticated: boolean;
  onSignInClick: () => void;
  onUpdateQty: (dishId: string, qty: number) => Promise<void>;
  onRemove: (dishId: string) => Promise<void>;
  onClear: () => Promise<void>;
  onPreview: () => Promise<void>;
  onConfirmOrder: (confirmationId: string, confirmHighValue: boolean) => Promise<void>;
}

export function CartDrawer({
  open,
  onClose,
  cart,
  preview,
  isAuthenticated,
  onSignInClick,
  onUpdateQty,
  onRemove,
  onClear,
  onPreview,
  onConfirmOrder,
}: CartDrawerProps) {
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const handleAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  const cartSignature = (c: CartSummary) =>
    `${c.restaurant_id}::${c.items
      .map((i) => `${i.dish_id}:${i.quantity}:${i.unit_price}`)
      .sort()
      .join("|")}`;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-stone-950/35 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col bg-[#faf9f6] border-l border-stone-200 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-4">
          <h2 className="font-display text-lg font-semibold text-stone-900">Your cart</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cart"
            className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-200/70 hover:text-stone-900 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {!isAuthenticated ? (
            <div className="py-12 text-center space-y-3">
              <p className="text-sm text-stone-600">
                Sign in or create a quick dining profile so we can apply your dietary and allergen guardrails to your cart.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onSignInClick();
                }}
                className="rounded-lg bg-[#c84b11] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#a83d0d]"
              >
                Sign in or start
              </button>
            </div>
          ) : !cart || cart.items.length === 0 ? (
            <div className="py-14 text-center space-y-2">
              <p className="font-display text-base font-medium text-stone-900">Your cart is empty</p>
              <p className="text-sm text-stone-500">
                Browse menus or ask Genie to build a safe meal tailored to your profile.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-baseline justify-between border-b border-stone-200 pb-3">
                <div>
                  <p className="text-xs text-stone-500">
                    {cart.diet_summary} · ETA {cart.eta_minutes} min
                  </p>
                  <h3 className="font-display text-base font-semibold text-stone-900">
                    {cart.restaurant_name}
                  </h3>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleAction(onClear)}
                  className="text-xs font-medium text-stone-500 hover:text-red-700 transition-colors"
                >
                  Clear all
                </button>
              </div>

              <div className="divide-y divide-stone-200">
                {cart.items.map((item) => (
                  <div key={item.dish_id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-stone-900 truncate">{item.name}</p>
                      <p className="text-xs text-stone-500 tabular-nums">
                        ₹{item.unit_price} ·{" "}
                        {item.veg_type === "veg"
                          ? item.jain_friendly
                            ? "Jain veg"
                            : "Veg"
                          : item.veg_type === "egg"
                            ? "Egg"
                            : "Non-veg"}
                        {item.allergens.length > 0 ? ` · Contains: ${item.allergens.join(", ")}` : " · Allergen-free"}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="inline-flex items-center rounded-lg border border-stone-300 bg-white">
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Decrease quantity of ${item.name}`}
                          onClick={() => handleAction(() => onUpdateQty(item.dish_id, item.quantity - 1))}
                          className="p-1.5 text-stone-600 hover:text-stone-900"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-6 text-center font-mono text-xs tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Increase quantity of ${item.name}`}
                          onClick={() => handleAction(() => onUpdateQty(item.dish_id, item.quantity + 1))}
                          className="p-1.5 text-stone-600 hover:text-stone-900"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`Remove ${item.name}`}
                        onClick={() => handleAction(() => onRemove(item.dish_id))}
                        className="p-1.5 text-stone-400 hover:text-red-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-1 border-t border-stone-200 pt-3 text-xs text-stone-600 tabular-nums">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span className="font-mono">₹{cart.subtotal}</span>
                </div>
                <div className="flex justify-between">
                  <span>Delivery fee</span>
                  <span className="font-mono">
                    {cart.delivery_fee === 0 ? "Free" : `₹${cart.delivery_fee}`}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>GST (5%)</span>
                  <span className="font-mono">₹{cart.taxes}</span>
                </div>
                <div className="flex justify-between border-t border-stone-200 pt-2 text-sm font-semibold text-stone-900">
                  <span>Total</span>
                  <span className="font-mono">₹{cart.total}</span>
                </div>
              </div>

              {cart.budget_warning && !preview && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
                  <span>{cart.budget_warning}</span>
                </div>
              )}

              {preview && cartSignature(preview.cart) === cartSignature(cart) ? (
                <OrderPreviewCard
                  preview={preview}
                  disabled={busy}
                  onConfirm={async (confId, hv) => {
                    await onConfirmOrder(confId, hv);
                  }}
                />
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleAction(onPreview)}
                  className="w-full rounded-lg bg-[#c84b11] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#a83d0d] disabled:opacity-50"
                >
                  {busy ? "Validating…" : "Preview order and get confirmation ID"}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
