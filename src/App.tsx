import { useEffect, useState } from "react";
import { api, ApiError } from "./api";
import { CartDrawer } from "./components/CartDrawer";
import { DiscoverView } from "./components/DiscoverView";
import { GenieChatView } from "./components/GenieChatView";
import { GroupOrderView } from "./components/GroupOrderView";
import { Navbar, type AppView } from "./components/Navbar";
import { OrdersView } from "./components/OrdersView";
import { ProfileView } from "./components/ProfileView";
import type { CartSummary, OrderPreview, OrderRecord, UserProfile } from "./types";

export default function App() {
  const [view, setView] = useState<AppView>(() => {
    const code = new URLSearchParams(window.location.search).get("group");
    return code ? "group" : "discover";
  });
  // Session Bearer token held strictly in React memory (never localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [genieSeed, setGenieSeed] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; tone: "ok" | "error" } | null>(null);

  const notify = (msg: string, tone: "ok" | "error" = "ok") => {
    setToast({ msg, tone });
    setTimeout(() => {
      setToast((curr) => (curr?.msg === msg ? null : curr));
    }, 3800);
  };

  useEffect(() => {
    if (!token) {
      setCart(null);
      setPreview(null);
      return;
    }
    api
      .getCart(token)
      .then((res) => setCart(res.cart))
      .catch(() => setCart(null));
  }, [token]);

  const handleAuthSuccess = (nextToken: string, nextUser: UserProfile) => {
    setToken(nextToken);
    setUser(nextUser);
    setPreview(null);
  };

  const handleLogout = async () => {
    if (token) {
      await api.logout(token).catch(() => {});
    }
    setToken(null);
    setUser(null);
    setCart(null);
    setPreview(null);
    notify("Signed out.");
  };

  const handleAddToCart = async (dishId: string, qty = 1, replaceCart = false) => {
    if (!token) {
      notify("Sign in or create a quick dining profile to add dishes.", "error");
      setView("profile");
      return;
    }
    try {
      const res = await api.addToCart(token, dishId, qty, replaceCart);
      setCart(res.cart);
      setPreview(null);
      notify(`Added ${dishId} to cart.`);
    } catch (err) {
      if (!(err instanceof ApiError && err.code === "MULTI_RESTAURANT_CART")) {
        const msg = err instanceof Error ? err.message : "Could not add dish.";
        notify(msg, "error");
      }
      throw err;
    }
  };

  const handleUpdateQty = async (dishId: string, qty: number) => {
    if (!token) return;
    try {
      const res = await api.updateCartItem(token, dishId, qty);
      setCart(res.cart);
      setPreview(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not update quantity.", "error");
    }
  };

  const handleRemove = async (dishId: string) => {
    if (!token) return;
    try {
      const res = await api.removeCartItem(token, dishId);
      setCart(res.cart);
      setPreview(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not remove item.", "error");
    }
  };

  const handleClear = async () => {
    if (!token) return;
    try {
      const res = await api.clearCart(token);
      setCart(res.cart);
      setPreview(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not clear cart.", "error");
    }
  };

  const handlePreview = async () => {
    if (!token) return;
    try {
      const nextPreview = await api.previewOrder(token);
      setPreview(nextPreview);
      setCart(nextPreview.cart);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Preview failed.", "error");
    }
  };

  const handleConfirmOrder = async (
    confirmationId: string,
    confirmHighValue: boolean
  ): Promise<OrderRecord | null> => {
    if (!token) return null;
    try {
      const res = await api.placeOrder(token, confirmationId, confirmHighValue);
      setPreview(null);
      const nextCart = await api.getCart(token);
      setCart(nextCart.cart);
      setCartOpen(false);
      notify(`Order ${res.order.id} placed.`);
      return res.order;
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not place order.", "error");
      return null;
    }
  };

  return (
    <div className="min-h-screen bg-[#faf9f6] text-stone-900 flex flex-col">
      <Navbar
        activeView={view}
        onNavigate={setView}
        cartCount={cart?.item_count ?? 0}
        onOpenCart={() => setCartOpen(true)}
      />

      <main className="flex-1">
        {view === "discover" && (
          <DiscoverView
            token={token}
            user={user}
            onAddToCart={handleAddToCart}
            onOpenGenie={(seed) => {
              if (seed) setGenieSeed(seed);
              setView("genie");
            }}
            onNotify={notify}
          />
        )}

        {view === "genie" && (
          <GenieChatView
            token={token}
            user={user}
            cart={cart}
            initialPrompt={genieSeed}
            onConsumeInitialPrompt={() => setGenieSeed(null)}
            onCartSync={(c) => setCart(c)}
            onOrderPlaced={(o) => notify(`Order ${o.id} placed via Genie.`)}
            onRequireAuth={() => setView("profile")}
            onConfirmOrder={handleConfirmOrder}
            onOpenCart={() => setCartOpen(true)}
          />
        )}

        {view === "orders" && (
          <OrdersView
            token={token}
            onRequireAuth={() => setView("profile")}
            onReorderDish={(dishId) => handleAddToCart(dishId, 1, true)}
            onNotify={notify}
          />
        )}

        {view === "group" && (
          <GroupOrderView
            token={token}
            user={user}
            onRequireAuth={() => setView("profile")}
            onNotify={notify}
          />
        )}

        {view === "profile" && (
          <ProfileView
            token={token}
            user={user}
            onAuthSuccess={handleAuthSuccess}
            onProfileUpdated={(u) => setUser(u)}
            onLogout={() => void handleLogout()}
            onNotify={notify}
          />
        )}
      </main>

      <footer className="border-t border-stone-200 bg-white/60 py-6 text-center text-xs text-stone-500">
        Twiggy Genie · 6 cities · Remote Streamable HTTP MCP at <span className="font-mono">/mcp</span>
      </footer>

      <CartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        cart={cart}
        preview={preview}
        isAuthenticated={Boolean(token && user)}
        onSignInClick={() => setView("profile")}
        onUpdateQty={handleUpdateQty}
        onRemove={handleRemove}
        onClear={handleClear}
        onPreview={handlePreview}
        onConfirmOrder={async (cid, hv) => {
          const placed = await handleConfirmOrder(cid, hv);
          if (placed) setView("orders");
        }}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-[60] max-w-sm rounded-lg px-4 py-3 text-sm font-medium shadow-lg border ${
            toast.tone === "error"
              ? "bg-red-950 text-red-50 border-red-800"
              : "bg-stone-900 text-stone-50 border-stone-700"
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
