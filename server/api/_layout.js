// The check of a partner's layout (the Streamer Dashboard). It builds a clean copy from known fields and refuses the rest, so nothing
// a partner sends reaches a viewer unchecked. Tested in server/test/layout.js; the app's own schema is
// src/features/partners/layout/schema.ts, and both read server/testing/layout-sample.json.

import { HttpError } from "./_partners.js";

const COLS = 12;
const MAX_ROWS = 28;
const MAX_BLOCKS = 24;
const MAX_BYTES = 32 * 1024;
const MAX_URL = 500;
const MAX_TITLE = 60;
const MAX_TEXT = 500;

/** Where a link of each platform may lead, subdomains included. `web` may lead anywhere. */
const HOSTS = {
  instagram: ["instagram.com"],
  x: ["x.com", "twitter.com"],
  youtube: ["youtube.com", "youtu.be"],
  tiktok: ["tiktok.com"],
  discord: ["discord.gg", "discord.com"],
  facebook: ["facebook.com", "fb.com"],
  twitch: ["twitch.tv"],
  kick: ["kick.com"],
  spotify: ["open.spotify.com"],
  soundcloud: ["soundcloud.com"],
  web: null,
};

function refuse(at) {
  throw new HttpError(400, { error: "bad_layout", at });
}

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

// A checker takes the value and its path, and returns the clean value or refuses. `undefined` from an optional one leaves the field out.

/** Control characters, and the ones that turn the direction of the text around them. */
const UNSAFE = /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u;

const str =
  (max, { lines = false, filled = false } = {}) =>
  (value, at) => {
    if (typeof value !== "string" || value.length > max) refuse(at);
    if (UNSAFE.test(lines ? value.replace(/[\n\t]/g, "") : value)) refuse(at);
    if (filled && !value.trim()) refuse(at);
    return value;
  };

const optional = (check) => (value, at) => (value === undefined || value === null || value === "" ? undefined : check(value, at));

const pattern = (regex) => (value, at) => (typeof value === "string" && regex.test(value) ? value : refuse(at));

const oneOf =
  (...values) =>
  (value, at) =>
    values.includes(value) ? value : refuse(at);

const UUID = "[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const icon = pattern(new RegExp(`^(brand:[a-z]{1,20}|logo:[a-z0-9_]{1,40}|lucide:[A-Za-z0-9]{1,40}|own:${UUID}\\.png)$`));
const picture = pattern(new RegExp(`^own:${UUID}\\.jpg$`));
const time = pattern(/^([01]\d|2[0-3]):[0-5]\d$/);

function bool(value, at) {
  return typeof value === "boolean" ? value : refuse(at);
}

function weekday(value, at) {
  return Number.isInteger(value) && value >= 0 && value <= 6 ? value : refuse(at);
}

function address(value, at) {
  if (typeof value !== "string" || value.length > MAX_URL || UNSAFE.test(value)) refuse(at);
  let url;
  try {
    url = new URL(value);
  } catch {
    refuse(at);
  }
  if (url.protocol !== "https:" || url.username || url.password) refuse(at);
  return url;
}

function https(value, at) {
  address(value, at);
  return value;
}

function invite(value, at) {
  const { host, pathname } = address(value, at);
  const where = host.replace(/^www\./, "") + pathname;
  return /^(discord\.gg|discord\.com\/invite)\/[\w-]+\/?$/.test(where) ? value : refuse(at);
}

/** A day that exists: `2027-02-30` does not. */
function date(value, at) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value)) refuse(at);
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value) ? value : refuse(at);
}

function moment(value, at) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)$/.test(value)) refuse(at);
  date(value.slice(0, 10), at);
  return Number.isNaN(Date.parse(value)) ? refuse(at) : value;
}

function zone(value, at) {
  if (typeof value !== "string" || value.length > 60) refuse(at);
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
  } catch {
    refuse(at);
  }
  return value;
}

const color = pattern(/^#[0-9a-f]{6}$/i);

const whole = (max) => (value, at) => (Number.isInteger(value) && value >= 0 && value <= max ? value : refuse(at));

/** `bg` is also the colour under a picture, and what stands in for one that viewers may not see. `dark` is black over it, in percent. */
const PICTURE = { picture: optional(picture), dark: optional(whole(100)) };
const BACKGROUNDS = {
  bg: optional(color),
  bg2: optional(color),
  ...PICTURE,
};
const TEXT = { text: optional(color) };
const OPACITY = { opacity: optional(whole(100)) };
const FILLED = ["color", "gradient", "picture"];
const ANY_KIND = [...FILLED, "none"];

/** How something looks, with `kinds` of background; an empty one is left out. Only colours and whole numbers, as they end up in CSS. */
const style = (kinds, fields) => (value, at) => {
  const bgType = (kind, where) => (kinds.includes(kind) ? kind : refuse(where));
  const clean = object({ bgType: optional(bgType), ...BACKGROUNDS, ...fields })(value, at);
  if (FILLED.includes(clean.bgType) && !clean.bg) refuse(`${at}.bg`);
  if (clean.bgType === "gradient" && !clean.bg2) refuse(`${at}.bg2`);
  return Object.keys(clean).length > 0 ? clean : undefined;
};
const blockStyle = optional(
  style(ANY_KIND, { ...TEXT, ...OPACITY, button: optional(color), accent: optional(color), radius: optional(whole(28)) }),
);

/** All the blocks, what is behind them, the whole page, and its chat. */
const LOOKS = {
  theme: blockStyle,
  zone: optional(style(FILLED, {})),
  page: optional(style(FILLED, TEXT)),
  chat: optional(style(ANY_KIND, { ...TEXT, ...OPACITY })),
};

const object = (fields) => (value, at) => (isObject(value) ? pick(fields, value, at) : refuse(at));

const rows = (max, fields, check) => (value, at) => {
  if (!Array.isArray(value) || value.length > max) refuse(at);
  return value.map((row, i) => {
    const clean = object(fields)(row, `${at}.${i}`);
    check?.(clean, `${at}.${i}`);
    return clean;
  });
};

function pick(fields, value, at) {
  const clean = {};
  for (const [name, check] of Object.entries(fields)) {
    const checked = check(value[name], at ? `${at}.${name}` : name);
    if (checked !== undefined) clean[name] = checked;
  }
  return clean;
}

function platformLink(row, at) {
  const hosts = HOSTS[row.platform];
  const { hostname } = address(row.url, `${at}.url`);
  if (hosts && !hosts.some((host) => hostname === host || hostname.endsWith(`.${host}`))) refuse(`${at}.url`);
}

const title = str(MAX_TITLE);
const label = str(40, { filled: true });
const prose = str(MAX_TEXT, { lines: true });
const link = (url) => ({ label, url, icon: optional(icon), cta: optional(str(24)) });

/** Per type: its looks with the smallest width and height, whether it may repeat, and its own fields. */
const TYPES = {
  text: { looks: { plain: [2, 1], highlight: [2, 1], banner: [4, 1] }, repeat: true, fields: { text: prose } },
  link: { looks: { row: [3, 1], button: [3, 1], card: [3, 2] }, repeat: true, fields: link(https) },
  discord: { looks: { row: [3, 1], button: [3, 1], card: [3, 2] }, fields: link(invite) },
  links: {
    looks: { list: [3, 2], brand: [3, 2], cards: [4, 2], buttons: [3, 1], icons: [2, 1] },
    fields: {
      rows: rows(
        10,
        {
          platform: (value, at) => (typeof value === "string" && Object.hasOwn(HOSTS, value) ? value : refuse(at)),
          label: str(40),
          url: https,
          icon: optional(icon),
          note: optional(title),
          color: optional(color),
        },
        platformLink,
      ),
    },
  },
  list: {
    looks: { table: [3, 2], tiles: [3, 2], names: [3, 2] },
    repeat: true,
    fields: { rows: rows(20, { name: str(40), value: str(120), icon: optional(icon) }) },
  },
  schedule: {
    looks: { list: [5, 3], week: [8, 2], next: [4, 2] },
    fields: {
      tz: zone,
      pause: optional(date),
      liveText: optional(title),
      freeText: optional(title),
      rows: rows(14, { day: weekday, start: time, end: optional(time), title: optional(title) }),
    },
  },
  countdown: {
    looks: { numbers: [4, 2], flip: [4, 2], line: [5, 1] },
    repeat: true,
    fields: { at: moment, done: optional(title) },
  },
  faq: { looks: { fold: [4, 2], open: [4, 2] }, fields: { rows: rows(10, { q: str(100), a: prose }) } },
  team: { looks: { list: [3, 2], cards: [4, 2] }, fields: { rows: rows(12, { name: str(40), role: str(40) }) } },
  code: {
    looks: { coupon: [4, 2], voucher: [3, 3], large: [3, 4], line: [7, 1] },
    repeat: true,
    fields: {
      value: optional(str(16)),
      code: str(30, { filled: true }),
      url: optional(https),
      until: optional(object({ day: date, tz: zone })),
      ad: bool,
    },
  },
  card: {
    looks: { banner: [3, 2], side: [5, 2], over: [3, 2], only: [3, 1] },
    repeat: true,
    fields: {
      text: prose,
      bg: optional(color),
      bg2: optional(color),
      ink: optional(color),
      ...PICTURE,
      /** Which part of the picture a low banner shows, in percent from the top. */
      focus: optional(whole(100)),
      alt: optional(str(120)),
      height: optional((value, at) => (Number.isInteger(value) && value >= 48 && value <= 240 ? value : refuse(at))),
      url: optional(https),
      cta: optional(str(24)),
    },
  },
  game: { looks: { cover: [3, 2], banner: [3, 2] }, fields: { past: bool } },
  goals: { looks: { bars: [3, 2], rings: [5, 1] }, fields: {} },
  clip: {
    looks: { large: [3, 3], row: [3, 1] },
    repeat: true,
    fields: { clip: optional(pattern(/^clip_[A-Za-z0-9]{10,40}$/)) },
  },
  gallery: { looks: { grid: [4, 3], slide: [3, 3] }, fields: { sort: oneOf("week", "newest"), count: oneOf(3, 4, 6) } },
  recordings: { looks: { grid: [4, 3], list: [3, 2] }, fields: { count: oneOf(3, 4, 6) } },
  supporters: {
    looks: { list: [3, 2], podium: [4, 3] },
    fields: { source: oneOf("subs", "kicks"), period: oneOf("week", "month", "allTime"), count: oneOf(3, 5, 10) },
  },
  friends: {
    looks: { list: [3, 2], row: [3, 2] },
    fields: { liveFirst: bool, rows: rows(12, { slug: pattern(/^[A-Za-z0-9_-]{1,25}$/) }) },
  },
  emotes: { looks: { grid: [3, 2], large: [3, 2] }, fields: { source: oneOf("all", "kick", "7tv") } },
  spotify: { looks: { row: [3, 1], cover: [4, 2], record: [3, 3] }, fields: { idle: optional(title) } },
  blerp: { looks: { row: [3, 1], card: [3, 2] }, fields: { text: optional(title) } },
};

const ALIGN = object({ x: optional(oneOf("left", "center", "right")), y: optional(oneOf("top", "middle", "bottom")) });

function cleanBlock(raw, at) {
  if (!isObject(raw)) refuse(at);
  if (typeof raw.type !== "string" || !Object.hasOwn(TYPES, raw.type)) refuse(`${at}.type`);
  const { looks, fields } = TYPES[raw.type];
  if (typeof raw.look !== "string" || !Object.hasOwn(looks, raw.look)) refuse(`${at}.look`);
  const id = pattern(/^[a-z0-9]{1,12}$/)(raw.id, `${at}.id`);
  const { x, y, w, h } = raw;
  const [minW, minH] = looks[raw.look];
  if (![x, y, w, h].every(Number.isInteger) || x < 0 || y < 0 || w < minW || h < minH || x + w > COLS || y + h > MAX_ROWS) refuse(at);
  const common = pick({ title: optional(title), titleIcon: optional(icon), style: blockStyle, align: optional(ALIGN) }, raw, at);
  return { id, type: raw.type, look: raw.look, x, y, w, h, ...common, ...pick(fields, raw, at) };
}

const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The layout rebuilt from known fields; throws 400 `{ error: "bad_layout", at }` with the path of what is wrong. */
export function cleanLayout(raw) {
  if (!isObject(raw) || raw.v !== 1 || !Array.isArray(raw.blocks)) refuse("");
  if (raw.blocks.length > MAX_BLOCKS) refuse("blocks");
  const blocks = [];
  for (const [i, rawBlock] of raw.blocks.entries()) {
    const at = `blocks.${i}`;
    const block = cleanBlock(rawBlock, at);
    if (blocks.some((b) => b.id === block.id)) refuse(`${at}.id`);
    if (!TYPES[block.type].repeat && blocks.some((b) => b.type === block.type)) refuse(at);
    if (blocks.some((b) => overlap(b, block))) refuse(at);
    blocks.push(block);
  }
  const layout = { v: 1, blocks, ...pick(LOOKS, raw, "") };
  if (Buffer.byteLength(JSON.stringify(layout)) > MAX_BYTES) refuse("");
  return layout;
}

/** The name from `blerp.com/x/<name>`, given alone or as the whole address; empty is null (the app then guesses it). */
export function cleanBlerpName(raw) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") refuse("blerpName");
  const name = raw.trim().replace(/^(https:\/\/)?(www\.)?blerp\.com\/x\/([^/]*)\/?$/i, "$3");
  if (name === "") return null;
  return /^[A-Za-z0-9_-]{1,50}$/.test(name) ? name : refuse("blerpName");
}

const PICTURE_FIELDS = { icon: "icon", titleIcon: "icon", picture: "picture" };

/** The partner's own pictures in a layout as `{ id, kind }`. */
export function ownPictures(value) {
  if (Array.isArray(value)) return value.flatMap(ownPictures);
  if (!isObject(value)) return [];
  return Object.entries(value).flatMap(([name, v]) => (isOwn(name, v) ? [{ id: v.slice(4), kind: PICTURE_FIELDS[name] }] : ownPictures(v)));
}

/** Only these fields: a text may say anything. */
const isOwn = (name, value) => Object.hasOwn(PICTURE_FIELDS, name) && typeof value === "string" && value.startsWith("own:");

/** A layout without the own pictures that are not among `ids`: a colour or the usual icon takes their place. */
export function onlyPictures(value, ids) {
  if (Array.isArray(value)) return value.map((v) => onlyPictures(v, ids));
  if (!isObject(value)) return value;
  const kept = Object.entries(value).filter(([name, v]) => !isOwn(name, v) || ids.has(v.slice(4)));
  return Object.fromEntries(kept.map(([name, v]) => [name, onlyPictures(v, ids)]));
}
