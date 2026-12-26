import { useEffect, useState } from "react";
import { Copy, LogOut } from "lucide-react";
import { api } from "../api";
import { ALLERGENS, CITIES, type Diet, type UserProfile } from "../types";

interface ProfileViewProps {
  token: string | null;
  user: UserProfile | null;
  onAuthSuccess: (token: string, user: UserProfile) => void;
  onProfileUpdated: (user: UserProfile) => void;
  onLogout: () => void;
  onNotify: (msg: string, tone?: "ok" | "error") => void;
}

const DIET_OPTIONS: Array<{ value: Diet; label: string }> = [
  { value: "veg", label: "Vegetarian" },
  { value: "jain", label: "Jain" },
  { value: "eggetarian", label: "Eggetarian" },
  { value: "nonveg", label: "Non-vegetarian" },
];

export function ProfileView({
  token,
  user,
  onAuthSuccess,
  onProfileUpdated,
  onLogout,
  onNotify,
}: ProfileViewProps) {
  const [mode, setMode] = useState<"quick" | "login" | "signup">("quick");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState(user?.name || "Aarav");
  const [city, setCity] = useState<string>(user?.city || "Bengaluru");
  const [address, setAddress] = useState(user?.address || "");
  const [diet, setDiet] = useState<Diet>(user?.diet || "veg");
  const [allergens, setAllergens] = useState<string[]>(user?.allergens || ["peanut"]);
  const [budget, setBudget] = useState<number>(user?.default_budget || 500);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user) {
      setName(user.name);
      setCity(user.city);
      setAddress(user.address);
      setDiet(user.diet);
      setAllergens(user.allergens);
      setBudget(user.default_budget);
    }
  }, [user]);

  const toggleAllergen = (key: string) => {
    setAllergens((prev) =>
      prev.includes(key) ? prev.filter((a) => a !== key) : [...prev, key]
    );
  };

  const handleQuickStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { token: t } = await api.createEvalToken({
        diet,
        allergens,
        city,
        budget,
        name: name.trim() || undefined,
      });
      const { user: profile } = await api.getProfile(t);
      onAuthSuccess(t, profile);
      onNotify("Fresh isolated profile and MCP bearer token created.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not create session.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.login(email, password);
      onAuthSuccess(res.token, res.user);
      onNotify(`Welcome back, ${res.user.name}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Login failed.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.signup({
        email,
        password,
        name,
        city,
        address: address || undefined,
        diet,
        allergens,
        default_budget: budget,
      });
      onAuthSuccess(res.token, res.user);
      onNotify("Account created.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Signup failed.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    try {
      const cityChanged = user ? city !== user.city : false;
      const addressUnchanged = user ? address.trim() === user.address.trim() : false;
      const res = await api.updateProfile(token, {
        name: name.trim() || undefined,
        city,
        address: cityChanged && addressUnchanged ? undefined : address.trim() || undefined,
        diet,
        allergens,
        default_budget: budget,
      });
      onProfileUpdated(res.user);
      onNotify("Dietary and delivery profile saved.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to save profile.", "error");
    } finally {
      setBusy(false);
    }
  };

  const mcpUrl = `${window.location.origin}/mcp`;

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8 space-y-8">
      <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-stone-200 pb-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-stone-950">
            {user ? "Dining profile" : "Sign in or start"}
          </h1>
          <p className="text-sm text-stone-500">
            Dietary rules, allergen exclusions, and default budget are enforced in backend code for both Genie and external MCP clients.
          </p>
        </div>
        {user && (
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-600 hover:text-red-700"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        )}
      </div>

      {!user ? (
        <div className="rounded-xl border border-stone-200 bg-white p-6 space-y-5">
          <div className="flex items-center gap-1 p-1 bg-stone-100 rounded-lg w-fit">
            {[
              { id: "quick" as const, label: "Quick profile" },
              { id: "login" as const, label: "Log in" },
              { id: "signup" as const, label: "Sign up" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMode(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  mode === tab.id ? "bg-white text-stone-900 shadow-sm" : "text-stone-600 hover:text-stone-900"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {mode === "login" ? (
            <form onSubmit={handleLogin} className="space-y-4 max-w-md">
              <div className="space-y-1">
                <label className="text-xs font-medium text-stone-700">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-[#c84b11] focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-stone-700">Password</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-[#c84b11] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#c84b11] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#a83d0d] disabled:opacity-50"
              >
                {busy ? "Signing in…" : "Log in"}
              </button>
            </form>
          ) : (
            <form onSubmit={mode === "quick" ? handleQuickStart : handleSignup} className="space-y-4">
              {mode === "signup" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-stone-700">Email</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-[#c84b11] focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-stone-700">Password (min 6 chars)</label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-[#c84b11] focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-stone-700">Name</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-[#c84b11] focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-stone-700">City</label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:border-[#c84b11] focus:outline-none"
                  >
                    {CITIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-stone-700">Default budget (₹)</label>
                  <input
                    type="number"
                    min={100}
                    max={50000}
                    value={budget}
                    onChange={(e) => setBudget(Number(e.target.value) || 500)}
                    className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm tabular-nums focus:border-[#c84b11] focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-stone-700">Diet</label>
                <div className="flex flex-wrap gap-2">
                  {DIET_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setDiet(opt.value)}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                        diet === opt.value
                          ? "bg-stone-900 text-white"
                          : "bg-stone-100 text-stone-700 hover:bg-stone-200"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-stone-700">Allergens to strictly block</label>
                <div className="flex flex-wrap gap-3">
                  {ALLERGENS.map((a) => (
                    <label key={a.key} className="inline-flex items-center gap-1.5 text-xs text-stone-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allergens.includes(a.key)}
                        onChange={() => toggleAllergen(a.key)}
                        className="accent-[#c84b11]"
                      />
                      <span>{a.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#c84b11] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#a83d0d] disabled:opacity-50"
              >
                {busy
                  ? "Creating…"
                  : mode === "quick"
                    ? "Create session via /api/eval/token"
                    : "Create account"}
              </button>
            </form>
          )}
        </div>
      ) : (
        <form onSubmit={handleSaveProfile} className="rounded-xl border border-stone-200 bg-white p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-medium text-stone-700">Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-[#c84b11] focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-stone-700">City</label>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:border-[#c84b11] focus:outline-none"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1 sm:col-span-2">
              <label className="text-xs font-medium text-stone-700">Delivery address</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder={user.address}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-[#c84b11] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-stone-700">Diet</label>
              <div className="flex flex-wrap gap-2">
                {DIET_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setDiet(opt.value)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      diet === opt.value
                        ? "bg-stone-900 text-white"
                        : "bg-stone-100 text-stone-700 hover:bg-stone-200"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-stone-700">Default budget (₹)</label>
              <input
                type="number"
                min={100}
                max={50000}
                value={budget}
                onChange={(e) => setBudget(Number(e.target.value) || 500)}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm tabular-nums focus:border-[#c84b11] focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-stone-700">Allergens strictly blocked</label>
            <div className="flex flex-wrap gap-3">
              {ALLERGENS.map((a) => (
                <label key={a.key} className="inline-flex items-center gap-1.5 text-xs text-stone-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allergens.includes(a.key)}
                    onChange={() => toggleAllergen(a.key)}
                    className="accent-[#c84b11]"
                  />
                  <span>{a.label}</span>
                </label>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-[#c84b11] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#a83d0d] disabled:opacity-50"
          >
            {busy ? "Saving…" : "Save preferences"}
          </button>
        </form>
      )}

      {/* Remote MCP Server Connection Info */}
      <section className="rounded-xl border border-stone-200 bg-white p-6 space-y-3">
        <h2 className="font-display text-lg font-semibold text-stone-900">
          Connect an external MCP client
        </h2>
        <p className="text-sm text-stone-600">
          Point Claude Desktop, Cursor, or MCP Inspector to the Streamable HTTP endpoint below using your Bearer token.
        </p>
        <div className="flex items-center justify-between gap-2 rounded-lg bg-stone-50 border border-stone-200 px-3 py-2">
          <code className="font-mono text-xs text-stone-900 truncate">{mcpUrl}</code>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard
                .writeText(mcpUrl)
                .then(() => onNotify("Copied MCP endpoint URL."))
                .catch(() => onNotify(`MCP URL: ${mcpUrl}`, "ok"));
            }}
            className="inline-flex items-center gap-1 text-xs font-medium text-stone-700 hover:text-stone-900 shrink-0"
          >
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Copy</span>
          </button>
        </div>
        {token && (
          <div className="flex items-center justify-between gap-2 rounded-lg bg-stone-50 border border-stone-200 px-3 py-2">
            <code className="font-mono text-xs text-stone-700 truncate">
              Authorization: Bearer {token.slice(0, 12)}…{token.slice(-6)}
            </code>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard
                  .writeText(token)
                  .then(() => onNotify("Copied Bearer token."))
                  .catch(() => onNotify("Copy blocked by browser — select the token manually.", "error"));
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-stone-700 hover:text-stone-900 shrink-0"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Copy token</span>
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
