import { ShoppingBag } from "lucide-react";

export type AppView = "discover" | "genie" | "orders" | "group" | "profile";

interface NavbarProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  cartCount: number;
  onOpenCart: () => void;
}

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: "discover", label: "Discover" },
  { id: "genie", label: "Genie" },
  { id: "orders", label: "Orders" },
  { id: "group", label: "Group" },
  { id: "profile", label: "Profile" },
];

export function Navbar({ activeView, onNavigate, cartCount, onOpenCart }: NavbarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-stone-200 bg-[#faf9f6]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => onNavigate("discover")}
          className="font-display text-lg font-bold tracking-tight text-stone-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c84b11] rounded-sm"
        >
          Twiggy Genie
        </button>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-stone-600">
          {NAV_ITEMS.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`relative py-1 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c84b11] rounded-sm ${
                  active ? "text-stone-900 font-semibold" : "hover:text-stone-900"
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute inset-x-0 -bottom-3.5 h-0.5 bg-[#c84b11]" />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onOpenCart}
            className="inline-flex items-center gap-2 rounded-lg bg-[#c84b11] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#a83d0d] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c84b11] focus-visible:ring-offset-2"
          >
            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
            <span>Cart</span>
            {cartCount > 0 && (
              <span className="font-mono text-xs tabular-nums">({cartCount})</span>
            )}
          </button>
        </div>
      </div>

      {/* Mobile navigation row */}
      <nav className="flex md:hidden items-center justify-around border-t border-stone-200 px-2 py-2 text-xs font-medium text-stone-600 overflow-x-auto">
        {NAV_ITEMS.map((item) => {
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`px-2.5 py-1.5 whitespace-nowrap shrink-0 rounded-md ${
                active ? "text-[#c84b11] font-semibold bg-orange-50" : "hover:text-stone-900"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
