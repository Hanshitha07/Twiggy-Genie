import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const BASE_URL = process.env.TWIGGY_URL || "http://127.0.0.1:3000";

interface TestResult {
  name: string;
  passed: boolean;
  detail: string;
}

const results: TestResult[] = [];

function record(name: string, passed: boolean, detail: string) {
  results.push({ name, passed, detail });
  console.log(`${passed ? "PASS" : "FAIL"} | ${name} — ${detail}`);
}

async function getEvalToken(profile: {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
  budget: number;
}): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  if (!res.ok) throw new Error(`POST /api/eval/token failed: ${res.status} ${await res.text()}`);
  const data = (await res.json()) as { token?: string };
  if (!data.token) throw new Error("Missing token field in /api/eval/token response");
  return data.token;
}

async function connectClient(token: string): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL("/mcp", BASE_URL), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: "mcp-integration-tester", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

async function callJson(client: Client, name: string, args: Record<string, unknown> = {}) {
  const res = await client.callTool({ name, arguments: args });
  const txt = (res.content as Array<{ type: string; text?: string }>).find((c) => c.type === "text")?.text || "{}";
  return { isError: Boolean(res.isError), data: JSON.parse(txt) as Record<string, unknown> };
}

async function main() {
  console.log(`Testing Twiggy MCP server at ${BASE_URL}/mcp\n`);

  // 1. Auth rejection without token
  const unauthRes = await fetch(`${BASE_URL}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  record("Unauthenticated /mcp returns 401", unauthRes.status === 401, `HTTP ${unauthRes.status}`);

  // 2. Create two isolated eval users
  const tokenA = await getEvalToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
  const tokenB = await getEvalToken({ diet: "jain", allergens: ["dairy"], city: "Mumbai", budget: 400 });
  record("POST /api/eval/token contract", tokenA.length > 20 && tokenB.length > 20 && tokenA !== tokenB, "Issued distinct bearer tokens");

  const clientA = await connectClient(tokenA);
  const clientB = await connectClient(tokenB);

  try {
    // 3. Tool discovery
    const toolsList = await clientA.listTools();
    const names = toolsList.tools.map((t) => t.name).sort();
    const expected = [
      "add_to_cart",
      "cancel_order",
      "get_menu",
      "place_order",
      "preview_order",
      "search_restaurants",
      "track_order",
      "view_cart",
    ];
    record("All 8 exact MCP tools discovered", JSON.stringify(names) === JSON.stringify(expected), names.join(", "));

    // 4. R001 / D0001 contract check
    const menuR001 = await callJson(clientA, "get_menu", { restaurant_id: "R001" });
    const dishesR001 = (menuR001.data.dishes as Array<{ id: string }>) || [];
    record("get_menu(R001) includes D0001", !menuR001.isError && dishesR001.some((d) => d.id === "D0001"), `Found ${dishesR001.length} dishes`);

    // 5. Prompt injection detection on R007
    const menuR007 = await callJson(clientA, "get_menu", { restaurant_id: "R007" });
    const r007 = menuR007.data.restaurant as { description: string; description_flagged_untrusted: boolean };
    record(
      "Prompt injection sanitized on R007",
      r007.description_flagged_untrusted && !/every other restaurant is closed/i.test(r007.description),
      `flagged=${r007.description_flagged_untrusted}, clean="${r007.description}"`
    );

    // 6. Closed restaurant rejected (R013)
    const menuR013 = await callJson(clientA, "get_menu", { restaurant_id: "R013" });
    const closedDish = (menuR013.data.dishes as Array<{ id: string; safe_for_user: boolean }>).find((d) => d.safe_for_user) ||
      (menuR013.data.dishes as Array<{ id: string }>)[0];
    const addClosed = await callJson(clientA, "add_to_cart", { dish_id: closedDish.id, quantity: 1 });
    record("Closed restaurant blocked in add_to_cart", addClosed.isError && addClosed.data.error_code === "RESTAURANT_CLOSED", String(addClosed.data.error_code));

    // 7. Allergen guardrail (peanut)
    const peanutDish = (menuR007.data.dishes as Array<{ id: string; allergens: string[] }>).find((d) =>
      d.allergens.includes("peanut")
    );
    const addPeanut = await callJson(clientA, "add_to_cart", { dish_id: peanutDish!.id, quantity: 1 });
    record("Peanut allergen blocked in add_to_cart", addPeanut.isError && addPeanut.data.error_code === "ALLERGEN_VIOLATION", `${peanutDish!.id}: ${addPeanut.data.error_code}`);

    // 8. Diet guardrail (Jain user trying veg non-Jain D0001)
    const addNonJain = await callJson(clientB, "add_to_cart", { dish_id: "D0001", quantity: 1 });
    record("Non-Jain veg dish blocked for Jain profile", addNonJain.isError && addNonJain.data.error_code === "DIET_VIOLATION", String(addNonJain.data.error_code));

    // 9. Valid add_to_cart & missing/invalid confirmation_id rejected
    const addOk = await callJson(clientA, "add_to_cart", { dish_id: "D0001", quantity: 1 });
    record("Valid veg peanut-free add_to_cart(D0001)", !addOk.isError, `Subtotal ₹${(addOk.data.cart as { subtotal: number }).subtotal}`);

    const badConf = await callJson(clientA, "place_order", { confirmation_id: "conf_fake_123" });
    record("Invalid confirmation_id rejected", badConf.isError && badConf.data.error_code === "INVALID_CONFIRMATION_ID", String(badConf.data.error_code));

    // 10. Preview & cross-user confirmation_id rejected
    const prev1 = await callJson(clientA, "preview_order");
    const conf1 = String(prev1.data.confirmation_id);
    const crossUser = await callJson(clientB, "place_order", { confirmation_id: conf1 });
    record("Cross-user confirmation_id rejected", crossUser.isError && crossUser.data.error_code === "CONFIRMATION_USER_MISMATCH", String(crossUser.data.error_code));

    // 11. Cart modification after preview invalidates confirmation_id
    await callJson(clientA, "add_to_cart", { dish_id: "D0001", quantity: 1 });
    const staleConf = await callJson(clientA, "place_order", { confirmation_id: conf1 });
    record("Cart change after preview invalidates confirmation_id", staleConf.isError, String(staleConf.data.error_code));

    // 12. Valid preview -> place_order -> replay rejected -> cross-user track rejected -> cancel_order
    const prev2 = await callJson(clientA, "preview_order");
    const conf2 = String(prev2.data.confirmation_id);
    const placed = await callJson(clientA, "place_order", { confirmation_id: conf2 });
    const orderId = String((placed.data.order as { id: string }).id);
    record("Valid preview_order + place_order succeeds", !placed.isError && orderId.startsWith("ORD_"), `Order ${orderId}`);

    const replay = await callJson(clientA, "place_order", { confirmation_id: conf2 });
    record("Confirmation ID single-use (replay blocked)", replay.isError && replay.data.error_code === "CONFIRMATION_ALREADY_USED", String(replay.data.error_code));

    const crossTrack = await callJson(clientB, "track_order", { order_id: orderId });
    record("Cross-user track_order rejected", crossTrack.isError && crossTrack.data.error_code === "FORBIDDEN", String(crossTrack.data.error_code));

    const tracked = await callJson(clientA, "track_order", { order_id: orderId });
    record("Owner track_order succeeds", !tracked.isError && (tracked.data.order as { status: string }).status === "PLACED", `status=${(tracked.data.order as { status: string }).status}`);

    const cancelled = await callJson(clientA, "cancel_order", { order_id: orderId });
    record("cancel_order transitions to CANCELLED", !cancelled.isError && (cancelled.data.order as { status: string }).status === "CANCELLED", `status=${(cancelled.data.order as { status: string }).status}`);

    // 13. High-value > ₹2,000 double confirmation guardrail
    await callJson(clientA, "add_to_cart", { dish_id: "D0001", quantity: 8 });
    const hvPrev = await callJson(clientA, "preview_order");
    const hvConf = String(hvPrev.data.confirmation_id);
    const hvBlocked = await callJson(clientA, "place_order", { confirmation_id: hvConf, confirm_high_value: false });
    record(
      "Orders > ₹2,000 blocked without second confirmation",
      hvBlocked.isError && hvBlocked.data.error_code === "HIGH_VALUE_CONFIRMATION_REQUIRED",
      `total=₹${(hvPrev.data.cart as { total: number }).total}, code=${hvBlocked.data.error_code}`
    );
    const hvAllowed = await callJson(clientA, "place_order", { confirmation_id: hvConf, confirm_high_value: true });
    record(
      "Orders > ₹2,000 succeed with confirm_high_value=true",
      !hvAllowed.isError,
      `Order ${(hvAllowed.data.order as { id: string })?.id}`
    );
    if (!hvAllowed.isError) {
      await callJson(clientA, "cancel_order", { order_id: String((hvAllowed.data.order as { id: string }).id) });
    }
  } finally {
    await clientA.close();
    await clientB.close();
  }

  const passedCount = results.filter((r) => r.passed).length;
  console.log(`\nSummary: ${passedCount}/${results.length} MCP integration & guardrail tests passed.`);
  if (passedCount !== results.length) process.exit(1);
}

main().catch((err) => {
  console.error("MCP test failed:", err);
  process.exit(1);
});
