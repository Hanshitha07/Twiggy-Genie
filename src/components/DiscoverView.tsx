import { useEffect, useMemo, useState } from "react";
import { Search, Star, Clock, ShieldAlert, X, Plus, CloudSun, MessageSquare } from "lucide-react";
import { api, ApiError } from "../api";
import {
  CITIES,
  CUISINES,
  type ContextualSuggestions,
  type Dish,
  type Restaurant,
  type UserProfile,
} from "../types";
import { buildRestaurantImageMap, getRestaurantImage, HERO_IMAGE } from "../cuisineImages";

interface DiscoverViewProps {
  token: string | null;
  user: UserProfile | null;
  onAddToCart: (dishId: string, qty?: number, replaceCart?: boolean) => Promise<void>;
  onOpenGenie: (seedPrompt?: string) => void;
  onNotify: (msg: string, tone?: "ok" | "error") => void;
}

export function DiscoverView({
  token,
  user,
  onAddToCart,
  onOpenGenie,
  onNotify,
}: DiscoverViewProps) {
  const [city, setCity] = useState<string>(user?.city || "Bengaluru");
  const [cuisine, setCuisine] = useState<string>("");
  const [query, setQuery] = useState<string>("");
  const [openOnly, setOpenOnly] = useState(false);
  const [maxPrice, setMaxPrice] = useState<string>("");
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [totalMatches, setTotalMatches] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<ContextualSuggestions | null>(null);

  // Menu modal state
  const [activeRestaurant, setActiveRestaurant] = useState<Restaurant | null>(null);
  const [menuDishes, setMenuDishes] = useState<Dish[]>([]);
  const [menuLoading, setMenuLoading] = useState(false);
  const [safeOnly, setSafeOnly] = useState(false);
  const [filteredOut, setFilteredOut] = useState(0);
  const [addingDishId, setAddingDishId] = useState<string | null>(null);
  const [pendingReplaceDish, setPendingReplaceDish] = useState<Dish | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const markImageFailed = (key: string) =>
    setFailedImages((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  const restaurantImages = useMemo(() => buildRestaurantImageMap(restaurants), [restaurants]);

  useEffect(() => {
    if (user?.city) setCity(user.city);
  }, [user?.city]);

  useEffect(() => {
    let cancelled = false;
    api
      .getSuggestions(token, city)
      .then((res) => {
        if (!cancelled) setSuggestions(res);
      })
      .catch(() => {
        if (!cancelled) setSuggestions(null);
      });
    return () => {
      cancelled = true;
    };
  }, [token, city]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const maxP = maxPrice.trim() ? Number(maxPrice) : undefined;
    api
      .getRestaurants(token, {
        city,
        cuisine: cuisine || undefined,
        query: query.trim() || undefined,
        open_only: openOnly,
        max_price: maxP && !Number.isNaN(maxP) ? maxP : undefined,
        limit: 24,
      })
      .then((res) => {
        if (!cancelled) {
          setRestaurants(res.restaurants);
          setTotalMatches(res.total_matches);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load restaurants.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, city, cuisine, query, openOnly, maxPrice]);

  const openMenu = async (r: Restaurant, onlySafe = safeOnly) => {
    setActiveRestaurant(r);
    setMenuLoading(true);
    try {
      const res = await api.getMenu(token, r.id, onlySafe);
      setActiveRestaurant(res.restaurant);
      setMenuDishes(res.dishes);
      setFilteredOut(res.filtered_out_unsafe);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to load menu.", "error");
    } finally {
      setMenuLoading(false);
    }
  };

  const handleToggleSafeOnly = (next: boolean) => {
    setSafeOnly(next);
    if (activeRestaurant) void openMenu(activeRestaurant, next);
  };

  const handleAdd = async (dish: Dish, replaceCart = false) => {
    setAddingDishId(dish.id);
    try {
      await onAddToCart(dish.id, 1, replaceCart);
      if (replaceCart) setPendingReplaceDish(null);
    } catch (err) {
      if (err instanceof ApiError && err.code === "MULTI_RESTAURANT_CART") {
        setPendingReplaceDish(dish);
      }
    } finally {
      setAddingDishId(null);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-10">
      {/* Editorial Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-6 flex flex-col justify-center space-y-5 py-2">
          <p className="text-xs font-medium text-stone-500">
            6 Indian cities · 120 restaurants · 3,000 dishes
          </p>
          <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-stone-950 leading-[1.08]">
            Order faster, safely, by talking to Genie.
          </h1>
          <p className="text-base text-stone-600 max-w-xl leading-relaxed">
            Every search, cart update, and checkout runs over Twiggy&apos;s remote MCP server with hard dietary, allergen, and budget guardrails enforced in backend code.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => onOpenGenie()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#c84b11] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#a83d0d] whitespace-nowrap shrink-0"
            >
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
              <span>Order with Genie</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onOpenGenie("order something spicy under 300 that arrives in 30 minutes")
              }
              className="rounded-lg border border-stone-300 bg-white px-5 py-2.5 text-sm font-medium text-stone-800 transition-colors hover:border-stone-400 hover:bg-stone-50 whitespace-nowrap shrink-0"
            >
              Try spicy under ₹300
            </button>
          </div>

          {suggestions && (
            <div className="pt-3 border-t border-stone-200 flex flex-wrap items-center gap-2 text-xs text-stone-600">
              {suggestions.weather && (
                <span className="inline-flex items-center gap-1 font-medium text-stone-800">
                  <CloudSun className="h-3.5 w-3.5 text-[#c84b11]" aria-hidden="true" />
                  {suggestions.city} {suggestions.weather.temperature_c}°C ({suggestions.weather.condition}) ·
                </span>
              )}
              <span>
                {suggestions.time_of_day.charAt(0).toUpperCase() + suggestions.time_of_day.slice(1)} picks:{" "}
                {suggestions.suggestion_reason}
              </span>
            </div>
          )}
        </div>

        <div className="lg:col-span-6 overflow-hidden rounded-2xl bg-stone-200 min-h-[280px] lg:min-h-[380px]">
          {!failedImages["__hero__"] ? (
            <img
              src={HERO_IMAGE}
              alt="Modern Indian feast with masala dosa, saffron biryani, and stoneware chutneys"
              onError={() => markImageFailed("__hero__")}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full flex-col justify-end bg-gradient-to-br from-orange-100 via-stone-100 to-amber-50 p-8">
              <span className="font-display text-3xl font-bold text-stone-900">Twiggy Genie</span>
              <span className="text-sm text-stone-600">6 cities · 120 restaurants · 3,000 dishes</span>
            </div>
          )}
        </div>
      </section>

      {/* Filter & Search Toolbar */}
      <section className="space-y-6 border-t border-stone-200 pt-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-stone-950">
              Restaurants in {city}
            </h2>
            <p className="text-sm text-stone-500 tabular-nums">
              {loading ? "Loading catalog…" : `${totalMatches} matching restaurants`}
              {user
                ? ` · Filtered for ${user.diet}${user.allergens.length > 0 ? `, avoiding ${user.allergens.join(", ")}` : ""}`
                : " · Sign in or pick a profile to apply dietary guardrails"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search dish or restaurant"
                className="w-56 rounded-lg border border-stone-300 bg-white py-2 pl-9 pr-3 text-sm text-stone-900 placeholder:text-stone-400 focus:border-[#c84b11] focus:outline-none"
              />
            </div>

            <select
              aria-label="Select city"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-800 focus:border-[#c84b11] focus:outline-none"
            >
              {CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <input
              type="number"
              min={50}
              max={2000}
              step={50}
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              placeholder="Max ₹"
              aria-label="Max dish price"
              className="w-24 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 tabular-nums focus:border-[#c84b11] focus:outline-none"
            />

            <label className="inline-flex items-center gap-2 text-sm text-stone-700 cursor-pointer select-none px-1">
              <input
                type="checkbox"
                checked={openOnly}
                onChange={(e) => setOpenOnly(e.target.checked)}
                className="accent-[#c84b11]"
              />
              <span>Open only</span>
            </label>
          </div>
        </div>

        {/* Interactive Cuisine Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setCuisine("")}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              cuisine === ""
                ? "bg-stone-900 text-white"
                : "bg-stone-100 text-stone-700 hover:bg-stone-200"
            }`}
          >
            All cuisines
          </button>
          {CUISINES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCuisine(c === cuisine ? "" : c)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                cuisine === c
                  ? "bg-stone-900 text-white"
                  : "bg-stone-100 text-stone-700 hover:bg-stone-200"
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </div>
        )}

        {/* Restaurant Grid */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="h-64 rounded-xl border border-stone-200 bg-stone-100 animate-pulse" />
            ))}
          </div>
        ) : restaurants.length === 0 ? (
          <div className="rounded-xl border border-stone-200 bg-white py-14 text-center space-y-2">
            <p className="font-display text-lg font-semibold text-stone-900">
              No matching restaurants
            </p>
            <p className="text-sm text-stone-500">
              Try clearing a filter or broadening your cuisine/price range.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {restaurants.map((r) => {
              const img = getRestaurantImage(r, restaurantImages);
              const showImg = Boolean(img) && !failedImages[img!];
              return (
                <article
                  key={r.id}
                  onClick={() => void openMenu(r)}
                  className="group cursor-pointer overflow-hidden rounded-xl border border-stone-200 bg-white transition-transform duration-150 hover:-translate-y-0.5 hover:shadow-md flex flex-col"
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-stone-100">
                    {showImg ? (
                      <img
                        src={img}
                        alt={`${r.cuisine} dishes at ${r.name}`}
                        loading="lazy"
                        onError={() => markImageFailed(img!)}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col justify-end bg-gradient-to-br from-stone-200 via-stone-100 to-orange-50 p-5">
                        <span className="font-display text-2xl font-bold text-stone-800/80">
                          {r.cuisine}
                        </span>
                        <span className="font-mono text-xs text-stone-500">{r.id}</span>
                      </div>
                    )}
                    {!r.is_open && (
                      <div className="absolute inset-0 bg-stone-950/55 flex items-center justify-center">
                        <span className="font-medium text-sm text-white tracking-wide">
                          Closed
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col p-4 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-display text-base font-semibold text-stone-900 leading-snug">
                        {r.name}
                      </h3>
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-stone-800 tabular-nums shrink-0">
                        <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" aria-hidden="true" />
                        {r.rating.toFixed(1)}
                      </span>
                    </div>

                    <p className="text-xs text-stone-500 tabular-nums">
                      {r.cuisine} · {r.eta_minutes} min · {r.distance_km} km ·{" "}
                      {r.is_open ? "Open" : "Closed"}
                    </p>

                    <p className="text-xs text-stone-600 line-clamp-2 pt-0.5 flex-1">
                      {r.description}
                    </p>

                    <div className="pt-2 flex items-center justify-between text-xs border-t border-stone-100">
                      <span className="text-stone-500 font-mono tabular-nums">
                        {r.id}
                        {r.min_price ? ` · from ₹${r.min_price}` : ""}
                      </span>
                      {r.description_flagged_untrusted && (
                        <span className="inline-flex items-center gap-1 text-amber-800 font-medium">
                          <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                          Sanitized
                        </span>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Menu Modal */}
      {activeRestaurant && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-4 backdrop-blur-[1px]"
          onClick={() => {
            setActiveRestaurant(null);
            setPendingReplaceDish(null);
          }}
        >
          <div
            className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-stone-200 bg-[#faf9f6] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-stone-200 bg-white px-6 py-4">
              <div className="flex items-start gap-4 min-w-0">
                {(() => {
                  const headerImg = getRestaurantImage(activeRestaurant, restaurantImages);
                  if (!headerImg || failedImages[headerImg]) return null;
                  return (
                    <img
                      src={headerImg}
                      alt={`${activeRestaurant.cuisine} at ${activeRestaurant.name}`}
                      onError={() => markImageFailed(headerImg)}
                      className="hidden sm:block h-16 w-20 rounded-lg object-cover shrink-0 bg-stone-100"
                    />
                  );
                })()}
                <div className="min-w-0">
                  <p className="text-xs text-stone-500 tabular-nums">
                    {activeRestaurant.id} · {activeRestaurant.cuisine} · {activeRestaurant.city} ·{" "}
                    <Clock className="inline h-3 w-3 -mt-0.5" aria-hidden="true" /> {activeRestaurant.eta_minutes} min ·{" "}
                    {activeRestaurant.is_open ? "Open" : "Closed"}
                  </p>
                  <h2 className="font-display text-xl font-bold text-stone-900">
                    {activeRestaurant.name}
                  </h2>
                  <p className="text-xs text-stone-600 mt-1">{activeRestaurant.description}</p>
                  {activeRestaurant.description_flagged_untrusted && (
                    <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-amber-800">
                      <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                      Untrusted prompt-injection text in this listing was automatically sanitized.
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => {
                  setActiveRestaurant(null);
                  setPendingReplaceDish(null);
                }}
                className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {pendingReplaceDish && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-6 py-3 text-xs text-amber-950">
                <span>
                  Your cart has items from another restaurant. Start a new cart with{" "}
                  <strong>{pendingReplaceDish.name}</strong>?
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPendingReplaceDish(null)}
                    className="rounded-md border border-amber-300 bg-white px-2.5 py-1 font-medium text-amber-900 hover:bg-amber-100"
                  >
                    Keep current
                  </button>
                  <button
                    type="button"
                    disabled={addingDishId === pendingReplaceDish.id}
                    onClick={() => void handleAdd(pendingReplaceDish, true)}
                    className="rounded-md bg-[#c84b11] px-2.5 py-1 font-medium text-white hover:bg-[#a83d0d]"
                  >
                    {addingDishId === pendingReplaceDish.id ? "Replacing…" : "Replace cart"}
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between border-b border-stone-200 bg-stone-50 px-6 py-2.5 text-xs">
              <label className="inline-flex items-center gap-2 text-stone-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={safeOnly}
                  onChange={(e) => handleToggleSafeOnly(e.target.checked)}
                  className="accent-[#c84b11]"
                />
                <span>Hide dishes restricted by my diet/allergens</span>
              </label>
              {safeOnly && filteredOut > 0 && (
                <span className="text-stone-500 tabular-nums">{filteredOut} filtered out</span>
              )}
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-4">
              {menuLoading ? (
                <div className="py-12 text-center text-sm text-stone-500">Loading menu…</div>
              ) : menuDishes.length === 0 ? (
                <div className="py-12 text-center text-sm text-stone-500">
                  No dishes match the active filters.
                </div>
              ) : (
                <div className="divide-y divide-stone-200">
                  {menuDishes.map((d) => (
                    <div key={d.id} className="flex items-center justify-between gap-4 py-3.5">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <h4 className="text-sm font-semibold text-stone-900">{d.name}</h4>
                          <span className="font-mono text-[11px] text-stone-400">{d.id}</span>
                        </div>
                        <p className="text-xs text-stone-500 tabular-nums">
                          {d.veg_type === "veg"
                            ? d.jain_friendly
                              ? "Jain veg"
                              : "Veg"
                            : d.veg_type === "egg"
                              ? "Egg"
                              : "Non-veg"}{" "}
                          · Spice {d.spice_level}/5 · ETA {d.eta_minutes} min · ★ {d.rating.toFixed(1)}
                          {d.allergens.length > 0
                            ? ` · Allergens: ${d.allergens.join(", ")}`
                            : " · No listed allergens"}
                        </p>
                        {!d.safe_for_user && d.safety_notes.length > 0 && (
                          <p className="text-xs text-red-700 font-medium">
                            {d.safety_notes[0]}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono text-sm font-medium text-stone-900 tabular-nums">
                          ₹{d.price}
                        </span>
                        <button
                          type="button"
                          disabled={!activeRestaurant.is_open || addingDishId === d.id}
                          onClick={() => void handleAdd(d)}
                          title={!activeRestaurant.is_open ? "Restaurant is closed" : "Add to cart"}
                          className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            !activeRestaurant.is_open
                              ? "bg-stone-200 text-stone-500 cursor-not-allowed"
                              : !d.safe_for_user
                                ? "border border-red-300 bg-white text-red-700 hover:bg-red-50"
                                : "bg-stone-900 text-white hover:bg-[#c84b11]"
                          }`}
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{addingDishId === d.id ? "Adding…" : !activeRestaurant.is_open ? "Closed" : "Add"}</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
