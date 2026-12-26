import { z } from "zod";

export const DietSchema = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
export type Diet = z.infer<typeof DietSchema>;

export const VegTypeSchema = z.enum(["veg", "egg", "nonveg"]);
export type VegType = z.infer<typeof VegTypeSchema>;

export const OrderStatusSchema = z.enum([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  default_budget: number;
  is_eval: boolean;
  created_at: string;
}

export interface SafeUser {
  id: string;
  email: string;
  name: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  default_budget: number;
  is_eval: boolean;
}

export interface RestaurantDTO {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  description_flagged_untrusted: boolean;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km: number;
  travel_minutes: number;
  eta_minutes: number;
  matching_dish_count?: number;
  min_price?: number | null;
}

export interface DishDTO {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  eta_minutes: number;
  rating: number;
  safe_for_user: boolean;
  safety_notes: string[];
}

export interface CartItemDTO {
  dish_id: string;
  restaurant_id: string;
  restaurant_name: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  unit_price: number;
  quantity: number;
  line_total: number;
  prep_minutes: number;
}

export interface CartSummaryDTO {
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open: boolean | null;
  items: CartItemDTO[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  eta_minutes: number;
  diet_summary: string;
  requires_high_value_confirm: boolean;
  high_value_threshold: number;
  budget_warning: string | null;
  delivery_address: string;
}

export interface OrderPreviewDTO {
  confirmation_id: string;
  expires_at: string;
  ttl_seconds: number;
  cart: CartSummaryDTO;
  requires_high_value_confirm: boolean;
  message: string;
}

export interface OrderDTO {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: OrderStatus;
  items: CartItemDTO[];
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  eta_minutes: number;
  delivery_address: string;
  confirmation_id: string;
  high_value_confirmed: boolean;
  created_at: string;
  updated_at: string;
  timeline: Array<{ status: OrderStatus; timestamp: string }>;
}

export interface ToolTraceEntry {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  result?: unknown;
  ok?: boolean;
  duration_ms?: number;
  timestamp: string;
  source: "mcp:/mcp";
}

export const EvalTokenInputSchema = z.object({
  diet: DietSchema,
  allergens: z.array(z.string()).optional().default([]),
  city: z.string().min(1).max(60).optional().default("Bengaluru"),
  budget: z.number().finite().positive().max(100000).optional().default(500),
  address: z.string().min(1).max(300).optional(),
  name: z.string().min(1).max(100).optional(),
});

export const SignupInputSchema = z.object({
  email: z.string().email().max(150),
  password: z.string().min(6).max(128),
  name: z.string().min(1).max(100),
  address: z.string().min(3).max(300).optional(),
  city: z.string().min(1).max(60).optional().default("Bengaluru"),
  diet: DietSchema.optional().default("veg"),
  allergens: z.array(z.string()).optional().default([]),
  default_budget: z.number().finite().positive().max(100000).optional().default(500),
});

export const LoginInputSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const ProfileUpdateSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  address: z.string().min(3).max(300).optional(),
  city: z.string().min(1).max(60).optional(),
  lat: z.number().finite().min(-90).max(90).optional(),
  lng: z.number().finite().min(-180).max(180).optional(),
  diet: DietSchema.optional(),
  allergens: z.array(z.string()).optional(),
  default_budget: z.number().finite().positive().max(100000).optional(),
});

// Shared MCP tool Zod schemas
export const SearchRestaurantsInputShape = {
  query: z.string().optional().describe("Free-text search across restaurant name, cuisine, or dish names"),
  city: z.string().optional().describe("City name: Bengaluru, Mumbai, Delhi, Hyderabad, Pune, or Chennai"),
  cuisine: z.string().optional().describe("Cuisine filter, e.g., South Indian, North Indian, Biryani, Chinese, Street Food, Healthy, Desserts, Seafood"),
  diet: DietSchema.optional().describe("Optional diet filter (never loosens the user's profile diet)"),
  max_price: z.number().positive().optional().describe("Maximum dish price in INR"),
  min_rating: z.number().min(0).max(5).optional().describe("Minimum restaurant rating"),
  max_eta_minutes: z.number().positive().optional().describe("Maximum estimated delivery time in minutes"),
  min_spice: z.number().int().min(0).max(5).optional().describe("Minimum dish spice level (0-5)"),
  max_spice: z.number().int().min(0).max(5).optional().describe("Maximum dish spice level (0-5)"),
  open_only: z.boolean().optional().default(false).describe("If true, exclude closed restaurants"),
  limit: z.number().int().min(1).max(30).optional().default(12).describe("Max restaurants to return"),
};

export const GetMenuInputShape = {
  restaurant_id: z.string().min(1).describe("Restaurant ID, e.g. R001"),
  query: z.string().optional().describe("Optional dish name keyword"),
  max_price: z.number().positive().optional().describe("Maximum dish price in INR"),
  min_spice: z.number().int().min(0).max(5).optional().describe("Minimum spice level (0-5)"),
  max_spice: z.number().int().min(0).max(5).optional().describe("Maximum spice level (0-5)"),
  max_eta_minutes: z.number().positive().optional().describe("Maximum delivery ETA in minutes"),
  safe_only: z.boolean().optional().default(false).describe("If true, return only dishes safe for the user's diet and allergens"),
};

export const AddToCartInputShape = {
  dish_id: z.string().min(1).describe("Dish ID, e.g. D0001"),
  quantity: z.number().int().min(1).max(50).optional().default(1).describe("Quantity to add (1-50)"),
  replace_cart: z.boolean().optional().default(false).describe("If true and cart has items from another restaurant, clear existing cart first"),
};

export const ViewCartInputShape = {};

export const PreviewOrderInputShape = {};

export const PlaceOrderInputShape = {
  confirmation_id: z.string().min(1).describe("Required single-use confirmation ID returned by preview_order"),
  confirm_high_value: z.boolean().optional().default(false).describe("Must be true when order total exceeds ₹2,000 after asking the user a second time"),
};

export const TrackOrderInputShape = {
  order_id: z.string().min(1).describe("Order ID returned by place_order"),
};

export const CancelOrderInputShape = {
  order_id: z.string().min(1).describe("Order ID to cancel"),
};
