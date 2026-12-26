import { useEffect, useState } from "react";
import { ShieldAlert, Clock, Check } from "lucide-react";
import type { OrderPreview } from "../types";

interface OrderPreviewCardProps {
  preview: OrderPreview;
  onConfirm: (confirmationId: string, confirmHighValue: boolean) => Promise<void> | void;
  disabled?: boolean;
  confirmed?: boolean;
}

export function OrderPreviewCard({
  preview,
  onConfirm,
  disabled = false,
  confirmed = false,
}: OrderPreviewCardProps) {
  const [highValueChecked, setHighValueChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  useEffect(() => {
    setHighValueChecked(false);
  }, [preview.confirmation_id]);
  const { cart } = preview;
  const needsExtra = preview.requires_high_value_confirm || cart.requires_high_value_confirm;

  const handleConfirm = async () => {
    if (needsExtra && !highValueChecked) return;
    setSubmitting(true);
    try {
      await onConfirm(preview.confirmation_id, needsExtra ? highValueChecked : false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mt-3 rounded-xl border border-stone-300 bg-white p-4 space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-stone-200 pb-2.5">
        <div>
          <p className="text-xs text-stone-500">Order preview · {cart.diet_summary}</p>
          <h4 className="font-display text-base font-semibold text-stone-900">
            {cart.restaurant_name}
          </h4>
        </div>
        <div className="text-right text-xs text-stone-500 tabular-nums">
          <div className="inline-flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>ETA {cart.eta_minutes} min</span>
          </div>
          <div className="font-mono text-[11px] text-stone-400">
            {preview.confirmation_id}
          </div>
        </div>
      </div>

      <div className="space-y-1.5 text-sm">
        {cart.items.map((item) => (
          <div key={item.dish_id} className="flex items-baseline justify-between gap-3">
            <div className="min-w-0">
              <span className="font-medium text-stone-900">{item.name}</span>
              <span className="text-xs text-stone-500">
                {" "}
                × {item.quantity} · ₹{item.unit_price} each · {item.veg_type === "veg" ? (item.jain_friendly ? "Jain veg" : "Veg") : item.veg_type === "egg" ? "Egg" : "Non-veg"}
              </span>
            </div>
            <span className="font-mono text-sm text-stone-900 tabular-nums shrink-0">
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
          <span>Delivery fee</span>
          <span className="font-mono">
            {cart.delivery_fee === 0 ? "Free" : `₹${cart.delivery_fee}`}
          </span>
        </div>
        <div className="flex justify-between">
          <span>GST (5%)</span>
          <span className="font-mono">₹{cart.taxes}</span>
        </div>
        <div className="flex justify-between pt-1.5 text-sm font-semibold text-stone-900 border-t border-stone-200">
          <span>Total payable</span>
          <span className="font-mono">₹{cart.total}</span>
        </div>
        <p className="text-[11px] text-stone-500 pt-1">
          Delivering to: {cart.delivery_address}
        </p>
      </div>

      {cart.budget_warning && (
        <div className="flex items-start gap-2 rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-xs text-amber-900">
          <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" aria-hidden="true" />
          <p>{cart.budget_warning}</p>
        </div>
      )}

      {confirmed ? (
        <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800">
          <Check className="h-4 w-4" aria-hidden="true" />
          <span>Confirmed and placed</span>
        </div>
      ) : (
        <div className="space-y-2.5 pt-1">
          {needsExtra && (
            <label className="flex items-start gap-2 text-xs text-stone-800 cursor-pointer">
              <input
                type="checkbox"
                checked={highValueChecked}
                onChange={(e) => setHighValueChecked(e.target.checked)}
                className="mt-0.5 accent-[#c84b11]"
              />
              <span>
                Second confirmation: I explicitly approve placing this high-value order of{" "}
                <strong className="font-mono tabular-nums">₹{cart.total}</strong> (above ₹2,000).
              </span>
            </label>
          )}
          <button
            type="button"
            disabled={disabled || submitting || (needsExtra && !highValueChecked)}
            onClick={handleConfirm}
            className="w-full rounded-lg bg-[#c84b11] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#a83d0d] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {submitting ? "Placing order…" : `Confirm and place order · ₹${cart.total}`}
          </button>
        </div>
      )}
    </div>
  );
}
