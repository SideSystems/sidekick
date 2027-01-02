type Row = { name: string; role: string };

/** The team with the moderators it does not have yet; `left` is how many did not fit. */
export function withModerators(rows: readonly Row[], names: readonly string[], role: string, max: number): { rows: Row[]; left: number } {
  const kept = rows.filter((row) => row.name.trim() || row.role.trim());
  const known = new Set(kept.map((row) => row.name.trim().toLowerCase()));
  const all = [...kept, ...names.filter((name) => !known.has(name.toLowerCase())).map((name) => ({ name, role }))];
  return { rows: all.slice(0, max), left: Math.max(0, all.length - max) };
}
