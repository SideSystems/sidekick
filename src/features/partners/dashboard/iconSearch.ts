/** Czech words people look for, to parts of the icons' English names. Without accents; the beginning of a word is enough. */
const CZECH: Record<string, string> = {
  procesor: "cpu",
  grafika: "gpu",
  pamet: "memory",
  disk: "harddrive disc",
  klavesnice: "keyboard",
  mys: "mouse",
  sluchatka: "headphones headset",
  zidle: "armchair",
  svetlo: "lamp lightbulb",
  vetrak: "fan",
  srdce: "heart",
  hra: "gamepad joystick dice swords",
  hry: "gamepad joystick dice swords",
  hudba: "music disc headphones",
  darek: "gift",
  penize: "coin banknote wallet euro dollar",
  obchod: "shop store bag cart",
  merch: "shirt bag",
  tricko: "shirt",
  kalendar: "calendar",
  hvezda: "star",
  ohen: "flame fire",
  blesk: "zap",
  kamera: "camera video",
  mikrofon: "mic",
  pocitac: "computer monitor laptop cpu",
  telefon: "phone",
  pohar: "trophy",
  koruna: "crown",
  kava: "coffee",
  jidlo: "pizza utensils sandwich",
  kocka: "cat",
  pes: "dog",
  auto: "car",
  dum: "house",
  mapa: "map",
  zprava: "message mail",
  kniha: "book",
  lebka: "skull",
  raketa: "rocket",
  slunce: "sun",
  mesic: "moon",
  odkaz: "link",
  lide: "users",
  zvonek: "bell",
  zamek: "lock",
  duch: "ghost",
  mec: "sword",
  stit: "shield",
  klic: "key",
  cas: "clock timer",
  robot: "bot",
};

export const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[\s_-]/g, "");

/** The logos whose name has the query in it, as `[slug, title]`, in the same order as searchIcons. Brands have no Czech words. */
export function searchLogos(query: string, logos: readonly (readonly [string, string])[]): (readonly [string, string])[] {
  const asked = plain(query);
  const rank = (title: string) => (title === asked ? 0 : title.startsWith(asked) ? 1 : 2);
  return logos
    .map((logo) => ({ logo, title: plain(logo[1]) }))
    .filter(({ title }) => title.includes(asked))
    .sort((a, b) => rank(a.title) - rank(b.title))
    .map(({ logo }) => logo);
}

/** The names the search finds: the exact one first, then those that begin with it, then the rest. */
export function searchIcons(query: string, names: readonly string[]): string[] {
  const asked = plain(query);
  if (!asked) return [...names];
  const words = [asked];
  for (const [czech, english] of Object.entries(CZECH)) if (czech.startsWith(asked)) words.push(...english.split(" "));
  const rank = (name: string) =>
    Math.min(...words.map((word) => (name === word ? 0 : name.startsWith(word) ? 1 : name.includes(word) ? 2 : 3)));
  return names
    .map((name) => ({ name, rank: rank(name.toLowerCase()) }))
    .filter((found) => found.rank < 3)
    .sort((a, b) => a.rank - b.rank)
    .map((found) => found.name);
}
