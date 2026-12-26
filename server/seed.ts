import { getDb, seedDatabase } from "./db.ts";

const db = getDb();
const res = seedDatabase(db, true);
console.log(
  `Seeded Twiggy database successfully: ${res.restaurants} restaurants, ${res.dishes} dishes, ${res.flagged} restaurants flagged for untrusted prompt-injection text.`
);
