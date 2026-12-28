import { db } from "./index";
import { eventCategories } from "./schema";

const DEFAULT_CATEGORIES = [
  { name: "Âm nhạc", slug: "am-nhac" },
  { name: "Sân khấu & Nghệ thuật", slug: "san-khau-nghe-thuat" },
  { name: "Hội thảo & Workshop", slug: "hoi-thao-workshop" },
  { name: "Thể thao", slug: "the-thao" },
  { name: "Triển lãm", slug: "trien-lam" },
  { name: "Khác", slug: "khac" },
];

async function seed() {
  console.log("Seeding event categories...");
  for (const cat of DEFAULT_CATEGORIES) {
    await db
      .insert(eventCategories)
      .values(cat)
      .onConflictDoNothing({ target: eventCategories.slug });
  }
  console.log("Seed completed.");
  process.exit(0);
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
