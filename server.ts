import fs from "node:fs";
import path from "node:path";
import cors from "cors";
import dotenv from "dotenv";
import express, { type NextFunction, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { createServer as createViteServer } from "vite";
import {
  createEvalUser,
  createUserAccount,
  extractBearerToken,
  getUserByToken,
  loginUser,
  requireAuth,
  revokeBearerToken,
  toSafeUser,
  updateUserProfile,
} from "./server/auth.ts";
import {
  addGroupOrderItem,
  addToCart,
  advanceOrderStatus,
  cancelOrder,
  clearCart,
  CommerceError,
  createGroupOrder,
  getContextualSuggestions,
  getGroupOrder,
  getMenu,
  getPreferenceMemory,
  listOrders,
  lockGroupOrder,
  placeOrder,
  previewOrder,
  removeCartItem,
  searchRestaurants,
  trackOrder,
  updateCartItemQuantity,
  viewCart,
} from "./server/commerce.ts";
import { CITY_COORDS, CONFIG } from "./server/config.ts";
import { getDb } from "./server/db.ts";
import { eventHub } from "./server/events.ts";
import { runGenieTurn, type GenieChatMessage } from "./server/genieAgent.ts";
import { handleMcpHttpRequest } from "./server/mcpServer.ts";
import {
  EvalTokenInputSchema,
  LoginInputSchema,
  ProfileUpdateSchema,
  SignupInputSchema,
  type Diet,
} from "./server/types.ts";

dotenv.config();

// Initialize DB & seed exact 120 restaurants + 3,000 dishes at startup
const db = getDb();

function sendError(res: Response, err: unknown): void {
  if (err instanceof CommerceError) {
    res.status(err.status).json({
      error: err.message,
      code: err.code,
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }
  const message = err instanceof Error ? err.message : "Unexpected server error.";
  res.status(500).json({ error: message });
}

function optionalUser(req: Request) {
  const token = extractBearerToken(req);
  return token ? getUserByToken(token) : null;
}

async function startServer() {
  const app = express();
  app.set("trust proxy", 1);

  // CORS: allow configured origins or same-origin; allow Bearer tokens on /mcp for real MCP clients
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || CONFIG.ALLOWED_ORIGINS.length === 0 || CONFIG.ALLOWED_ORIGINS.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error("Origin not allowed by CORS policy."));
        }
      },
      methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "Mcp-Session-Id", "Last-Event-ID"],
      exposedHeaders: ["Mcp-Session-Id"],
    })
  );

  app.use(express.json({ limit: "1mb" }));

  const authLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many requests. Please slow down and try again shortly." },
  });

  // ── Health Check ──────────────────────────────────────────────────────────
  app.get("/api/health", (_req, res) => {
    const restaurants = (db.prepare("SELECT COUNT(*) as c FROM restaurants").get() as { c: number }).c;
    const dishes = (db.prepare("SELECT COUNT(*) as c FROM dishes").get() as { c: number }).c;
    const flagged = (
      db.prepare("SELECT COUNT(*) as c FROM restaurants WHERE description_flagged_untrusted = 1").get() as {
        c: number;
      }
    ).c;
    res.json({
      status: "ok",
      service: "twiggy-genie",
      mcp_endpoint: "/mcp",
      restaurants,
      dishes,
      flagged_untrusted_descriptions: flagged,
      cities: Object.keys(CITY_COORDS),
      gemini_configured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  // ── OFFICIAL EVAL TOKEN CONTRACT ─────────────────────────────────────────
  // POST /api/eval/token -> { token: "..." }
  app.post("/api/eval/token", authLimiter, (req, res) => {
    const parsed = EvalTokenInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid eval token profile.",
        details: parsed.error.flatten(),
      });
      return;
    }
    try {
      const { token } = createEvalUser({
        diet: parsed.data.diet,
        allergens: parsed.data.allergens,
        city: parsed.data.city,
        budget: parsed.data.budget,
        address: parsed.data.address,
        name: parsed.data.name,
      });
      res.status(200).json({ token });
    } catch (err) {
      sendError(res, err);
    }
  });

  // ── Auth & Profile Routes (M1) ────────────────────────────────────────────
  app.post("/api/auth/signup", authLimiter, (req, res) => {
    const parsed = SignupInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid signup details.", details: parsed.error.flatten() });
      return;
    }
    try {
      const { user, token } = createUserAccount({
        email: parsed.data.email,
        password: parsed.data.password,
        name: parsed.data.name,
        city: parsed.data.city,
        address: parsed.data.address,
        diet: parsed.data.diet,
        allergens: parsed.data.allergens,
        default_budget: parsed.data.default_budget,
      });
      res.status(201).json({ token, user: toSafeUser(user) });
    } catch (err) {
      if (err instanceof Error && err.message === "EMAIL_EXISTS") {
        res.status(409).json({ error: "An account with this email already exists." });
        return;
      }
      sendError(res, err);
    }
  });

  app.post("/api/auth/login", authLimiter, (req, res) => {
    const parsed = LoginInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Email and password are required." });
      return;
    }
    const result = loginUser(parsed.data.email, parsed.data.password);
    if (!result) {
      res.status(401).json({ error: "Invalid email or password." });
      return;
    }
    res.json({ token: result.token, user: toSafeUser(result.user) });
  });

  app.post("/api/auth/logout", requireAuth, (req, res) => {
    if (req.bearerToken) revokeBearerToken(req.bearerToken);
    res.json({ ok: true });
  });

  app.get("/api/profile", requireAuth, (req, res) => {
    res.json({ user: toSafeUser(req.user!) });
  });

  app.patch("/api/profile", requireAuth, (req, res) => {
    const parsed = ProfileUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid profile update.", details: parsed.error.flatten() });
      return;
    }
    try {
      const updated = updateUserProfile(req.user!.id, parsed.data);
      res.json({ user: toSafeUser(updated) });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.get("/api/profile/memory", requireAuth, (req, res) => {
    res.json(getPreferenceMemory(req.user!));
  });

  // ── Commerce API: Restaurants & Menus (M2) ───────────────────────────────
  app.get("/api/restaurants", (req, res) => {
    try {
      const user = optionalUser(req);
      const q = req.query;
      const num = (v: unknown) => (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v)) ? Number(v) : undefined);
      const dietParam = typeof q.diet === "string" && ["veg", "jain", "eggetarian", "nonveg"].includes(q.diet)
        ? (q.diet as Diet)
        : undefined;

      const data = searchRestaurants(user, {
        query: typeof q.query === "string" ? q.query : undefined,
        city: typeof q.city === "string" ? q.city : undefined,
        cuisine: typeof q.cuisine === "string" ? q.cuisine : undefined,
        diet: dietParam,
        max_price: num(q.max_price),
        min_rating: num(q.min_rating),
        max_eta_minutes: num(q.max_eta_minutes),
        min_spice: num(q.min_spice),
        max_spice: num(q.max_spice),
        open_only: q.open_only === "true",
        limit: num(q.limit) ?? 30,
      });
      res.json(data);
    } catch (err) {
      sendError(res, err);
    }
  });

  app.get("/api/restaurants/:id/menu", (req, res) => {
    try {
      const user = optionalUser(req);
      const q = req.query;
      const num = (v: unknown) => (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v)) ? Number(v) : undefined);
      const data = getMenu(user, {
        restaurant_id: String(req.params.id),
        query: typeof q.query === "string" ? q.query : undefined,
        max_price: num(q.max_price),
        min_spice: num(q.min_spice),
        max_spice: num(q.max_spice),
        max_eta_minutes: num(q.max_eta_minutes),
        safe_only: q.safe_only === "true",
      });
      res.json(data);
    } catch (err) {
      sendError(res, err);
    }
  });

  app.get("/api/suggestions", async (req, res) => {
    try {
      const user = optionalUser(req);
      const city = typeof req.query.city === "string" && req.query.city.trim() ? req.query.city : user?.city || "Bengaluru";
      const suggestions = await getContextualSuggestions(city);
      res.json(suggestions);
    } catch (err) {
      sendError(res, err);
    }
  });

  // ── Cart Routes (Authenticated & User-Isolated) ──────────────────────────
  app.get("/api/cart", requireAuth, (req, res) => {
    try {
      res.json({ cart: viewCart(req.user!) });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/api/cart/items", requireAuth, (req, res) => {
    try {
      const dishId = typeof req.body?.dish_id === "string" ? req.body.dish_id : "";
      const quantity = Number(req.body?.quantity ?? 1);
      const replaceCart = Boolean(req.body?.replace_cart);
      const cart = addToCart(req.user!, { dish_id: dishId, quantity, replace_cart: replaceCart });
      res.json({ cart });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.patch("/api/cart/items/:dishId", requireAuth, (req, res) => {
    try {
      const quantity = Number(req.body?.quantity);
      if (!Number.isFinite(quantity)) {
        res.status(400).json({ error: "Numeric quantity is required." });
        return;
      }
      const cart = updateCartItemQuantity(req.user!, String(req.params.dishId), quantity);
      res.json({ cart });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.delete("/api/cart/items/:dishId", requireAuth, (req, res) => {
    try {
      const cart = removeCartItem(req.user!, String(req.params.dishId));
      res.json({ cart });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.delete("/api/cart", requireAuth, (req, res) => {
    try {
      const cart = clearCart(req.user!);
      res.json({ cart });
    } catch (err) {
      sendError(res, err);
    }
  });

  // ── Orders & Simulator Routes (M2 + G3 SSE) ──────────────────────────────
  app.post("/api/orders/preview", requireAuth, (req, res) => {
    try {
      const preview = previewOrder(req.user!);
      res.json(preview);
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/api/orders", requireAuth, (req, res) => {
    try {
      const confirmationId = typeof req.body?.confirmation_id === "string" ? req.body.confirmation_id : "";
      const confirmHighValue = Boolean(req.body?.confirm_high_value);
      const order = placeOrder(req.user!, {
        confirmation_id: confirmationId,
        confirm_high_value: confirmHighValue,
      });
      res.status(201).json({ order });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.get("/api/orders", requireAuth, (req, res) => {
    try {
      res.json({ orders: listOrders(req.user!) });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.get("/api/orders/:id", requireAuth, (req, res) => {
    try {
      res.json({ order: trackOrder(req.user!, String(req.params.id)) });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/api/orders/:id/cancel", requireAuth, (req, res) => {
    try {
      res.json({ order: cancelOrder(req.user!, String(req.params.id)) });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/api/orders/:id/advance", requireAuth, (req, res) => {
    try {
      res.json({ order: advanceOrderStatus(String(req.params.id), req.user!.id) });
    } catch (err) {
      sendError(res, err);
    }
  });

  // G3: Live order status stream (SSE)
  app.get("/api/orders/:id/stream", requireAuth, (req, res) => {
    try {
      const order = trackOrder(req.user!, String(req.params.id));
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.flushHeaders?.();

      res.write(`event: status\ndata: ${JSON.stringify(order)}\n\n`);
      const unsub = eventHub.subscribeOrder(order.id, `${req.user!.id}_${Date.now()}`, res);
      const keepAlive = setInterval(() => {
        try {
          res.write(": ping\n\n");
        } catch {
          clearInterval(keepAlive);
        }
      }, 20000);

      req.on("close", () => {
        clearInterval(keepAlive);
        unsub();
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  // ── Bonus: Group Orders via shareable link ───────────────────────────────
  app.post("/api/groups", requireAuth, (req, res) => {
    try {
      const title = typeof req.body?.title === "string" ? req.body.title : undefined;
      const restaurantId = typeof req.body?.restaurant_id === "string" ? req.body.restaurant_id : undefined;
      res.status(201).json({ group: createGroupOrder(req.user!, title, restaurantId) });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.get("/api/groups/:shareCode", (req, res) => {
    try {
      res.json({ group: getGroupOrder(String(req.params.shareCode)) });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/api/groups/:shareCode/items", requireAuth, (req, res) => {
    try {
      const dishId = typeof req.body?.dish_id === "string" ? req.body.dish_id : "";
      const quantity = Number(req.body?.quantity ?? 1);
      const participantName = typeof req.body?.participant_name === "string" ? req.body.participant_name : undefined;
      const group = addGroupOrderItem(req.user!, String(req.params.shareCode), dishId, quantity, participantName);
      res.json({ group });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/api/groups/:shareCode/lock", requireAuth, (req, res) => {
    try {
      res.json({ group: lockGroupOrder(req.user!, String(req.params.shareCode)) });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.get("/api/groups/:shareCode/stream", (req, res) => {
    try {
      const group = getGroupOrder(String(req.params.shareCode));
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.flushHeaders?.();
      res.write(`event: group_update\ndata: ${JSON.stringify(group)}\n\n`);
      const unsub = eventHub.subscribeGroup(group.share_code, `g_${Date.now()}_${Math.random()}`, res);
      const keepAlive = setInterval(() => {
        try {
          res.write(": ping\n\n");
        } catch {
          clearInterval(keepAlive);
        }
      }, 20000);
      req.on("close", () => {
        clearInterval(keepAlive);
        unsub();
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  // ── Genie Agent Chat (SSE Streaming over real /mcp endpoint) ─────────────
  app.post("/api/genie/chat", requireAuth, async (req, res) => {
    const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
    if (!message) {
      res.status(400).json({ error: "Message is required." });
      return;
    }
    const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
    const history: GenieChatMessage[] = rawHistory
      .filter(
        (m: unknown): m is GenieChatMessage =>
          Boolean(m) &&
          typeof m === "object" &&
          ((m as GenieChatMessage).role === "user" || (m as GenieChatMessage).role === "assistant") &&
          typeof (m as GenieChatMessage).content === "string"
      )
      .slice(-16);

    const wantsStream = req.headers.accept?.includes("text/event-stream") || req.body?.stream !== false;
    const baseUrl = `http://127.0.0.1:${CONFIG.PORT}`;

    if (wantsStream) {
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.flushHeaders?.();

      const writeEvent = (event: string, data: unknown) => {
        try {
          res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        } catch {
          // ignore closed stream
        }
      };

      try {
        await runGenieTurn({
          user: req.user!,
          bearerToken: req.bearerToken!,
          message,
          history,
          baseUrl,
          callbacks: { onEvent: writeEvent },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Genie encountered an error.";
        writeEvent("error", { message: msg });
      } finally {
        res.end();
      }
      return;
    }

    try {
      const result = await runGenieTurn({
        user: req.user!,
        bearerToken: req.bearerToken!,
        message,
        history,
        baseUrl,
      });
      res.json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  // ── REMOTE STREAMABLE HTTP MCP SERVER (M3) ───────────────────────────────
  app.all("/mcp", (req, res) => {
    void handleMcpHttpRequest(req, res);
  });

  // Error middleware for JSON parse errors / CORS
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status(400).json({ error: err.message || "Bad request." });
  });

  // ── Vite Dev Middleware / Static Prod Build ──────────────────────────────
  if (CONFIG.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (req, res) => {
        if (req.path.startsWith("/api/")) {
          res.status(404).json({ error: "API route not found." });
          return;
        }
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  app.listen(CONFIG.PORT, "0.0.0.0", () => {
    console.log(`[Twiggy Genie] Server listening on http://0.0.0.0:${CONFIG.PORT} (MCP at /mcp)`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start Twiggy Genie server:", err);
  process.exit(1);
});
