import type {
  CartSummary,
  ContextualSuggestions,
  Diet,
  Dish,
  GroupOrder,
  OrderPreview,
  OrderRecord,
  PreferenceMemory,
  Restaurant,
  ToolTraceEntry,
  UserProfile,
} from "./types";

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(
  path: string,
  token: string | null,
  init: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    ...(init.body ? { "Content-Type": "application/json" } : {}),
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(path, { ...init, headers });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    json = {};
  }
  if (!res.ok) {
    throw new ApiError(
      String(json.error || `Request failed (${res.status})`),
      res.status,
      typeof json.code === "string" ? json.code : undefined
    );
  }
  return json as T;
}

export const api = {
  health: () =>
    request<{
      status: string;
      restaurants: number;
      dishes: number;
      gemini_configured: boolean;
      flagged_untrusted_descriptions: number;
    }>("/api/health", null),

  createEvalToken: (profile: {
    diet: Diet;
    allergens: string[];
    city: string;
    budget: number;
    name?: string;
  }) =>
    request<{ token: string }>("/api/eval/token", null, {
      method: "POST",
      body: JSON.stringify(profile),
    }),

  signup: (payload: {
    email: string;
    password: string;
    name: string;
    city: string;
    address?: string;
    diet: Diet;
    allergens: string[];
    default_budget: number;
  }) =>
    request<{ token: string; user: UserProfile }>("/api/auth/signup", null, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  login: (email: string, password: string) =>
    request<{ token: string; user: UserProfile }>("/api/auth/login", null, {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  logout: (token: string) =>
    request<{ ok: boolean }>("/api/auth/logout", token, { method: "POST" }),

  getProfile: (token: string) => request<{ user: UserProfile }>("/api/profile", token),

  updateProfile: (token: string, patch: Partial<UserProfile>) =>
    request<{ user: UserProfile }>("/api/profile", token, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  getMemory: (token: string) => request<PreferenceMemory>("/api/profile/memory", token),

  getRestaurants: (
    token: string | null,
    params: {
      query?: string;
      city?: string;
      cuisine?: string;
      diet?: string;
      max_price?: number;
      max_eta_minutes?: number;
      min_rating?: number;
      open_only?: boolean;
      limit?: number;
    }
  ) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== "" && v !== false) qs.set(k, String(v));
    });
    return request<{ restaurants: Restaurant[]; total_matches: number }>(
      `/api/restaurants?${qs.toString()}`,
      token
    );
  },

  getMenu: (token: string | null, restaurantId: string, safeOnly = false) =>
    request<{ restaurant: Restaurant; dishes: Dish[]; filtered_out_unsafe: number }>(
      `/api/restaurants/${encodeURIComponent(restaurantId)}/menu?safe_only=${safeOnly}`,
      token
    ),

  getSuggestions: (token: string | null, city: string) =>
    request<ContextualSuggestions>(`/api/suggestions?city=${encodeURIComponent(city)}`, token),

  getCart: (token: string) => request<{ cart: CartSummary }>("/api/cart", token),

  addToCart: (token: string, dish_id: string, quantity = 1, replace_cart = false) =>
    request<{ cart: CartSummary }>("/api/cart/items", token, {
      method: "POST",
      body: JSON.stringify({ dish_id, quantity, replace_cart }),
    }),

  updateCartItem: (token: string, dish_id: string, quantity: number) =>
    request<{ cart: CartSummary }>(`/api/cart/items/${encodeURIComponent(dish_id)}`, token, {
      method: "PATCH",
      body: JSON.stringify({ quantity }),
    }),

  removeCartItem: (token: string, dish_id: string) =>
    request<{ cart: CartSummary }>(`/api/cart/items/${encodeURIComponent(dish_id)}`, token, {
      method: "DELETE",
    }),

  clearCart: (token: string) =>
    request<{ cart: CartSummary }>("/api/cart", token, { method: "DELETE" }),

  previewOrder: (token: string) =>
    request<OrderPreview>("/api/orders/preview", token, { method: "POST" }),

  placeOrder: (token: string, confirmation_id: string, confirm_high_value = false) =>
    request<{ order: OrderRecord }>("/api/orders", token, {
      method: "POST",
      body: JSON.stringify({ confirmation_id, confirm_high_value }),
    }),

  listOrders: (token: string) => request<{ orders: OrderRecord[] }>("/api/orders", token),

  trackOrder: (token: string, orderId: string) =>
    request<{ order: OrderRecord }>(`/api/orders/${encodeURIComponent(orderId)}`, token),

  cancelOrder: (token: string, orderId: string) =>
    request<{ order: OrderRecord }>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, token, {
      method: "POST",
    }),

  advanceOrder: (token: string, orderId: string) =>
    request<{ order: OrderRecord }>(`/api/orders/${encodeURIComponent(orderId)}/advance`, token, {
      method: "POST",
    }),

  createGroup: (token: string, title?: string, restaurant_id?: string) =>
    request<{ group: GroupOrder }>("/api/groups", token, {
      method: "POST",
      body: JSON.stringify({ title, restaurant_id }),
    }),

  getGroup: (shareCode: string) =>
    request<{ group: GroupOrder }>(`/api/groups/${encodeURIComponent(shareCode)}`, null),

  addGroupItem: (token: string, shareCode: string, dish_id: string, quantity = 1, participant_name?: string) =>
    request<{ group: GroupOrder }>(`/api/groups/${encodeURIComponent(shareCode)}/items`, token, {
      method: "POST",
      body: JSON.stringify({ dish_id, quantity, participant_name }),
    }),

  lockGroup: (token: string, shareCode: string) =>
    request<{ group: GroupOrder }>(`/api/groups/${encodeURIComponent(shareCode)}/lock`, token, {
      method: "POST",
    }),

  async streamGenieChat(
    token: string,
    message: string,
    history: Array<{ role: "user" | "assistant"; content: string }>,
    handlers: {
      onTextDelta: (text: string) => void;
      onToolCall: (entry: ToolTraceEntry) => void;
      onToolResult: (entry: ToolTraceEntry) => void;
      onPreview: (preview: OrderPreview) => void;
      onOrderPlaced: (order: OrderRecord) => void;
      onCartUpdate: (cart: CartSummary) => void;
      onDone: (payload: { reply: string; cart: CartSummary; latency_ms: number }) => void;
      onError: (msg: string) => void;
    }
  ): Promise<void> {
    const res = await fetch("/api/genie/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ message, history, stream: true }),
    });

    if (!res.ok || !res.body) {
      const txt = await res.text();
      handlers.onError(txt || `Chat request failed (${res.status})`);
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const chunks = buffer.split("\n\n");
      buffer = chunks.pop() || "";

      for (const chunk of chunks) {
        const lines = chunk.split("\n");
        let eventName = "message";
        let dataRaw = "";
        for (const line of lines) {
          if (line.startsWith("event:")) eventName = line.slice(6).trim();
          else if (line.startsWith("data:")) dataRaw += line.slice(5).trim();
        }
        if (!dataRaw) continue;
        try {
          const data = JSON.parse(dataRaw);
          if (eventName === "text_delta") handlers.onTextDelta(data.text || "");
          else if (eventName === "tool_call") handlers.onToolCall(data as ToolTraceEntry);
          else if (eventName === "tool_result") handlers.onToolResult(data as ToolTraceEntry);
          else if (eventName === "preview") handlers.onPreview(data as OrderPreview);
          else if (eventName === "order_placed") handlers.onOrderPlaced(data as OrderRecord);
          else if (eventName === "cart_update") handlers.onCartUpdate(data as CartSummary);
          else if (eventName === "done") handlers.onDone(data);
          else if (eventName === "error") handlers.onError(data.message || "Agent error");
        } catch {
          // ignore malformed SSE frame
        }
      }
    }
  },
};
