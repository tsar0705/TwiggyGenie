import { getDb, seedIfEmpty } from "../src/lib/db";
import { createUserWithDefaultAddress } from "../src/lib/auth";

function main() {
  const db = getDb();
  const counts = seedIfEmpty(db, true);
  console.log(`Seeded ${counts.restaurants} restaurants and ${counts.dishes} dishes.`);

  const demoEmail = "demo@twiggy.ai";
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(demoEmail);
  if (!existing) {
    const { user } = createUserWithDefaultAddress({
      email: demoEmail,
      password: "password123",
      name: "Demo Foodie",
      diet: "veg",
      allergens: ["peanut"],
      budget: 500,
      city: "Bengaluru",
      isEval: false,
    });
    console.log(`Created demo user: ${user.email} (password: password123)`);
  } else {
    console.log(`Demo user ${demoEmail} already exists.`);
  }
}

main();
