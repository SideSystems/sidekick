import { searchKick } from "@/kick/unofficial/search";
import { getCategory } from "@/kick/unofficial/categories";

/** Which category `/category name` means: the id for the change, or the names that came close when it is not clear. */
export type CategoryMatch = { id: number; name: string } | { candidates: string[] };

/**
 * Kick's search finds categories by what is typed; an exact name (any case) wins, and a single result is taken as meant.
 * Anything else is left to the moderator, with the closest names listed.
 */
export async function findCategory(name: string): Promise<CategoryMatch> {
  const { categories } = await searchKick(name);
  const key = name.trim().toLowerCase();
  const pick = categories.find((c) => c.name.toLowerCase() === key) ?? (categories.length === 1 ? categories[0] : undefined);
  if (!pick) return { candidates: categories.slice(0, 5).map((c) => c.name) };
  // The search has no category ids; the category's own page does.
  const detail = await getCategory(pick.slug);
  return detail ? { id: detail.id, name: detail.name } : { candidates: [] };
}
