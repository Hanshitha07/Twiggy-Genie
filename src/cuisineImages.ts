import heroIndianFeast from "./assets/images/hero_indian_feast_1798266740345.jpg";

import cuisineBiryani from "./assets/images/cuisine_biryani_1798266741079.jpg";
import biryaniMatkaClaypot from "./assets/images/biryani_matka_claypot_1798274163846.jpg";

import cuisineChinese from "./assets/images/cuisine_chinese_1798273655118.jpg";
import chineseDimsumNoodles from "./assets/images/chinese_dimsum_noodles_1798274163728.jpg";

import cuisineDesserts from "./assets/images/cuisine_desserts_1798266741572.jpg";
import dessertsGulabJamun from "./assets/images/desserts_gulab_jamun_1798274163605.jpg";
import dessertsKulfiRasmalai from "./assets/images/desserts_kulfi_rasmalai_1798274381592.jpg";

import cuisineHealthy from "./assets/images/cuisine_healthy_1798273657652.jpg";
import healthyBuddhaBowl from "./assets/images/healthy_buddha_bowl_1798274379915.jpg";
import healthyAcaiToast from "./assets/images/healthy_acai_toast_1798274381703.jpg";

import cuisineNorthIndian from "./assets/images/cuisine_north_indian_1798266741646.jpg";
import northIndianTandoori from "./assets/images/north_indian_tandoori_1798274162148.jpg";
import northIndianCholeBhature from "./assets/images/north_indian_chole_bhature_1798274381737.jpg";

import cuisineSeafood from "./assets/images/cuisine_seafood_1798273658348.jpg";
import seafoodGoanCurry from "./assets/images/seafood_goan_curry_1798274381034.jpg";
import seafoodTandooriFish from "./assets/images/seafood_tandoori_fish_1798274380153.jpg";

import cuisineSouthIndian from "./assets/images/cuisine_south_indian_1798266741237.jpg";
import southIndianIdli from "./assets/images/south_indian_idli_1798274162914.jpg";

import cuisineStreetFood from "./assets/images/cuisine_street_food_1798273657063.jpg";
import streetFoodChaat from "./assets/images/street_food_chaat_1798274165186.jpg";

export const HERO_IMAGE: string = heroIndianFeast;

export const CUISINE_IMAGES: Record<string, string[]> = {
  "South Indian": [cuisineSouthIndian, southIndianIdli],
  "North Indian": [cuisineNorthIndian, northIndianTandoori, northIndianCholeBhature],
  Biryani: [cuisineBiryani, biryaniMatkaClaypot],
  Chinese: [cuisineChinese, chineseDimsumNoodles],
  "Street Food": [cuisineStreetFood, streetFoodChaat],
  Healthy: [cuisineHealthy, healthyBuddhaBowl, healthyAcaiToast],
  Desserts: [cuisineDesserts, dessertsGulabJamun, dessertsKulfiRasmalai],
  Seafood: [cuisineSeafood, seafoodGoanCurry, seafoodTandooriFish],
};

// Backwards-compatible default image per cuisine
export const CUISINE_IMAGE: Record<string, string> = Object.fromEntries(
  Object.entries(CUISINE_IMAGES).map(([cuisine, imgs]) => [cuisine, imgs[0]]),
);

/**
 * Assigns a distinct photo URL to each restaurant in display order so
 * restaurants sharing a cuisine cycle cleanly across all generated variants
 * instead of repeating side-by-side.
 */
export function buildRestaurantImageMap(
  restaurants: Array<{ id: string; cuisine: string }>,
): Record<string, string> {
  const seenByCuisine: Record<string, number> = {};
  const map: Record<string, string> = {};
  for (const r of restaurants) {
    const pool = CUISINE_IMAGES[r.cuisine];
    if (!pool || pool.length === 0) continue;
    const idx = seenByCuisine[r.cuisine] ?? 0;
    map[r.id] = pool[idx % pool.length];
    seenByCuisine[r.cuisine] = idx + 1;
  }
  return map;
}

export function getRestaurantImage(
  restaurant: { id: string; cuisine: string },
  imageMap?: Record<string, string>,
): string | undefined {
  if (imageMap && imageMap[restaurant.id]) return imageMap[restaurant.id];
  const pool = CUISINE_IMAGES[restaurant.cuisine];
  if (!pool || pool.length === 0) return undefined;
  const numericId = Number(restaurant.id.replace(/\D/g, "")) || 0;
  // Divide by 6 (number of cities) so restaurants inside a single city rotate
  // rather than all sharing the same parity (e.g. Bengaluru IDs are all 1 mod 6).
  return pool[Math.floor(Math.max(0, numericId - 1) / 6) % pool.length];
}
