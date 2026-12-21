/** Kick derives channel slugs from usernames: lowercase, `_` → `-`. */
export function slugOf(name: string): string {
  return name.toLowerCase().replace(/_/g, "-");
}
