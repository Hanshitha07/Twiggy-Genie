import path from "node:path";

export const CONFIG = {
  PORT: Number(process.env.PORT || 3000),
  NODE_ENV: process.env.NODE_ENV || "development",
  DB_PATH: path.resolve(process.cwd(), process.env.TWIGGY_DB_PATH || "data/twiggy.sqlite"),
  DATASET_DIR: path.resolve(process.cwd(), process.env.TWIGGY_DATASET_DIR || "data/raw/twiggy_genie_v1"),
  CONFIRMATION_TTL_MS: 5 * 60 * 1000, // 5 minutes
  TOKEN_TTL_MS: 30 * 24 * 60 * 60 * 1000, // 30 days
  HIGH_VALUE_THRESHOLD: 2000, // ₹2,000 requires second explicit confirmation
  DELIVERY_FEE: 35,
  FREE_DELIVERY_THRESHOLD: 499,
  GST_RATE: 0.05,
  DEFAULT_BUDGET: 500,
  SIMULATOR_AUTO_ADVANCE_MS: Number(process.env.SIMULATOR_AUTO_ADVANCE_MS || 12000),
  ALLOWED_ORIGINS: (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
};

export const CITY_COORDS: Record<string, { lat: number; lng: number; defaultAddress: string }> = {
  Bengaluru: {
    lat: 12.9716,
    lng: 77.5946,
    defaultAddress: "MG Road, Indiranagar, Bengaluru 560038",
  },
  Mumbai: {
    lat: 19.065,
    lng: 72.878,
    defaultAddress: "Bandra Kurla Complex, Mumbai 400051",
  },
  Delhi: {
    lat: 28.6225,
    lng: 77.2146,
    defaultAddress: "Connaught Place, New Delhi 110001",
  },
  Hyderabad: {
    lat: 17.3892,
    lng: 78.4804,
    defaultAddress: "Hitech City, Madhapur, Hyderabad 500081",
  },
  Pune: {
    lat: 18.5116,
    lng: 73.8745,
    defaultAddress: "Koregaon Park, Pune 411001",
  },
  Chennai: {
    lat: 13.0689,
    lng: 80.2747,
    defaultAddress: "T. Nagar, Chennai 600017",
  },
};

export const VALID_CITIES = Object.keys(CITY_COORDS);
export const KNOWN_ALLERGENS = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "soy",
  "egg",
  "shellfish",
] as const;

export const ORDER_LIFECYCLE = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;
