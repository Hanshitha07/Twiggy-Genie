import { useEffect, useState } from "react";
import { Users, Copy, Lock, Plus } from "lucide-react";
import { api } from "../api";
import type { GroupOrder, UserProfile } from "../types";

interface GroupOrderViewProps {
  token: string | null;
  user: UserProfile | null;
  onRequireAuth: () => void;
  onNotify: (msg: string, tone?: "ok" | "error") => void;
}

export function GroupOrderView({
  token,
  user,
  onRequireAuth,
  onNotify,
}: GroupOrderViewProps) {
  const [title, setTitle] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [activeGroup, setActiveGroup] = useState<GroupOrder | null>(null);
  const [dishId, setDishId] = useState("D0001");
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);

  // Check URL query for ?group=CODE
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("group");
    if (code) {
      setJoinCode(code);
      void loadGroup(code);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Subscribe to SSE live updates for the active group order
  useEffect(() => {
    if (!activeGroup) return;
    const es = new EventSource(`/api/groups/${encodeURIComponent(activeGroup.share_code)}/stream`);
    es.addEventListener("group_update", (ev) => {
      try {
        setActiveGroup(JSON.parse((ev as MessageEvent).data) as GroupOrder);
      } catch {
        // ignore
      }
    });
    return () => es.close();
  }, [activeGroup?.share_code]);

  const loadGroup = async (code: string) => {
    try {
      const res = await api.getGroup(code.trim());
      setActiveGroup(res.group);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Group link not found.", "error");
    }
  };

  const handleCreate = async () => {
    if (!token) return onRequireAuth();
    setBusy(true);
    try {
      const res = await api.createGroup(token, title || undefined);
      setActiveGroup(res.group);
      onNotify(`Created shared group code ${res.group.share_code}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to create group order.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleAddItem = async () => {
    if (!token) return onRequireAuth();
    if (!activeGroup) return;
    setBusy(true);
    try {
      const res = await api.addGroupItem(token, activeGroup.share_code, dishId, qty, user?.name);
      setActiveGroup(res.group);
      onNotify(`Added ${dishId} to group cart.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Blocked by guardrail.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleLock = async () => {
    if (!token || !activeGroup) return;
    try {
      const res = await api.lockGroup(token, activeGroup.share_code);
      setActiveGroup(res.group);
      onNotify("Group order locked.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Only the host can lock.", "error");
    }
  };

  const copyShareLink = () => {
    if (!activeGroup) return;
    const url = `${window.location.origin}/?group=${activeGroup.share_code}`;
    navigator.clipboard
      .writeText(url)
      .then(() => onNotify("Copied shareable group link."))
      .catch(() => onNotify(`Share code: ${activeGroup.share_code}`, "ok"));
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8 space-y-8">
      <div className="border-b border-stone-200 pb-4">
        <h1 className="font-display text-3xl font-bold text-stone-950">Group orders</h1>
        <p className="text-sm text-stone-500">
          Create a shareable link so friends can add dishes into one live cart. Every addition still enforces each participant&apos;s own diet and allergen profile.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="rounded-xl border border-stone-200 bg-white p-5 space-y-3">
          <h2 className="font-display text-base font-semibold text-stone-900">Start a group cart</h2>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Friday team lunch"
            className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-[#c84b11] focus:outline-none"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleCreate()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#c84b11] px-4 py-2 text-sm font-medium text-white hover:bg-[#a83d0d] disabled:opacity-50"
          >
            <Users className="h-4 w-4" aria-hidden="true" />
            <span>Create group link</span>
          </button>
        </div>

        <div className="rounded-xl border border-stone-200 bg-white p-5 space-y-3">
          <h2 className="font-display text-base font-semibold text-stone-900">Join with share code</h2>
          <div className="flex gap-2">
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              placeholder="e.g. a1b2c3d4"
              className="flex-1 rounded-lg border border-stone-300 px-3 py-2 font-mono text-sm focus:border-[#c84b11] focus:outline-none"
            />
            <button
              type="button"
              disabled={!joinCode.trim()}
              onClick={() => void loadGroup(joinCode)}
              className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-800 hover:bg-stone-50 disabled:opacity-45"
            >
              Join
            </button>
          </div>
        </div>
      </div>

      {activeGroup && (
        <div className="rounded-xl border border-stone-200 bg-white p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-4">
            <div>
              <p className="text-xs text-stone-500 font-mono">
                Code: {activeGroup.share_code} · {activeGroup.city} · {activeGroup.status}
              </p>
              <h3 className="font-display text-xl font-bold text-stone-900">
                {activeGroup.title}
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={copyShareLink}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-800 hover:bg-stone-50"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy link</span>
              </button>
              {activeGroup.status === "OPEN" && user?.id === activeGroup.owner_user_id && (
                <button
                  type="button"
                  onClick={() => void handleLock()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-stone-800"
                >
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Lock cart</span>
                </button>
              )}
            </div>
          </div>

          {activeGroup.status === "OPEN" && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={dishId}
                onChange={(e) => setDishId(e.target.value)}
                placeholder="Dish ID (e.g. D0001)"
                className="w-40 rounded-lg border border-stone-300 px-3 py-2 font-mono text-sm focus:border-[#c84b11] focus:outline-none"
              />
              <input
                type="number"
                min={1}
                max={20}
                value={qty}
                onChange={(e) => setQty(Number(e.target.value) || 1)}
                className="w-20 rounded-lg border border-stone-300 px-3 py-2 text-sm tabular-nums focus:border-[#c84b11] focus:outline-none"
              />
              <button
                type="button"
                disabled={busy || !dishId.trim()}
                onClick={() => void handleAddItem()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#c84b11] px-4 py-2 text-sm font-medium text-white hover:bg-[#a83d0d] disabled:opacity-45"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add dish</span>
              </button>
            </div>
          )}

          {activeGroup.items.length === 0 ? (
            <p className="text-sm text-stone-500 py-4">No dishes added to this group order yet.</p>
          ) : (
            <div className="divide-y divide-stone-200">
              {activeGroup.items.map((item) => (
                <div key={item.id} className="flex items-center justify-between py-2.5 text-sm">
                  <div>
                    <span className="font-medium text-stone-900">{item.dish_name}</span>
                    <span className="text-xs text-stone-500">
                      {" "}
                      × {item.quantity} · Added by {item.participant_name} ({item.dish_id})
                    </span>
                  </div>
                  <span className="font-mono text-sm text-stone-900 tabular-nums">
                    ₹{item.line_total}
                  </span>
                </div>
              ))}
              <div className="flex justify-between pt-3 text-base font-semibold text-stone-900 tabular-nums">
                <span>Group subtotal</span>
                <span className="font-mono">₹{activeGroup.subtotal}</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
