/** The drawn looks: which picture files each set has in `public/looks`, and the name paints. Generated from the approved drawings. */
import type { CSSProperties } from "react";

export type ArtPart = "frame-back" | "frame" | "ornament-back" | "ornament";

/** `-back` lies behind the card or the avatar, the other one over it. */
export const ART: Readonly<Record<string, readonly ArtPart[]>> = {
  samurai: ["frame", "ornament-back", "ornament"],
  ninja: ["frame", "ornament-back", "ornament"],
  dragon: ["frame-back", "frame", "ornament-back"],
  viking: ["frame-back", "frame", "ornament-back", "ornament"],
  knight: ["frame-back", "frame", "ornament-back", "ornament"],
  king: ["frame", "ornament-back", "ornament"],
  sakura: ["frame", "ornament-back", "ornament"],
  koi: ["frame", "ornament-back", "ornament"],
  cat: ["frame", "ornament-back"],
  space: ["frame", "ornament-back", "ornament"],
  cyber: ["frame", "ornament-back", "ornament"],
  crystal: ["frame-back", "frame", "ornament-back"],
  winter: ["frame", "ornament-back", "ornament"],
  blackcat: ["frame-back", "frame", "ornament-back"],
  tiger: ["frame-back", "frame", "ornament-back"],
  leopard: ["frame-back", "frame", "ornament-back"],
  tabby: ["frame-back", "frame", "ornament-back"],
  fox: ["frame-back", "frame", "ornament-back"],
  husky: ["frame-back", "frame", "ornament-back"],
  panda: ["frame-back", "frame", "ornament-back"],
};

/** Silent loops, by background. */
export const LOOPS: Readonly<Record<string, string>> = {
  blackhole: "blackhole",
  cat: "cat",
  crystal: "crystal",
  cyber: "cyber",
  dragon: "dragon",
  fire: "fire",
  fox: "fox",
  husky: "husky",
  king: "king",
  knight: "knight",
  koi: "koi",
  leopard: "leopard",
  nebula: "nebula",
  nightsea: "nightsea",
  ninja: "ninja",
  panda: "panda",
  rain: "rain",
  sakura: "sakura",
  samurai: "samurai",
  space: "space",
  storm: "storm",
  tabby: "tabby",
  tiger: "tiger",
  viking: "viking",
  winter: "winter",
  blackcat: "cat",
  dawn: "dawn",
  planet: "planet",
  eclipse: "eclipse",
  galaxy: "galaxy",
};

/** Backgrounds clipped to the letters: nothing is drawn per name, so a full chat costs what coloured text costs. */
export const PAINTS: Readonly<Record<string, Pick<CSSProperties, "backgroundImage" | "backgroundSize">>> = {
  samurai: {
    backgroundImage: "linear-gradient(180deg, #fff3dc, #ffc27a, #ff6a4d)",
  },
  ninja: {
    backgroundImage: "linear-gradient(180deg, #ffffff, #b9ccff, #7c97ec)",
  },
  dragon: {
    backgroundImage: "linear-gradient(180deg, #fff1b8, #ffb03a, #ff4f24)",
  },
  viking: {
    backgroundImage: "linear-gradient(180deg, #f3fffb, #8df5d8, #3fc3cf)",
  },
  knight: {
    backgroundImage: "linear-gradient(180deg, #ffffff, #dbe5fb, #94a9d8)",
  },
  king: {
    backgroundImage: "linear-gradient(180deg, #fff8d8, #ffd264, #d98a28)",
  },
  sakura: {
    backgroundImage: "linear-gradient(180deg, #ffffff, #ffd3e3, #ff93bf)",
  },
  koi: {
    backgroundImage: "linear-gradient(180deg, #ffffff, #ffb99a, #ff6a3a)",
  },
  cat: {
    backgroundImage: "linear-gradient(180deg, #fff0cf, #ffc074, #ff7a7a)",
  },
  space: {
    backgroundImage: "linear-gradient(100deg, #fff0cc, #ffa8c8, #a98bff)",
  },
  cyber: {
    backgroundImage: "linear-gradient(100deg, #2af0ff, #a98bff, #ff3fb4)",
  },
  crystal: {
    backgroundImage: "linear-gradient(100deg, #ffffff, #a6ecff, #a77bff)",
  },
  winter: {
    backgroundImage: "linear-gradient(180deg, #ffffff, #cdeaff, #7dbdf5)",
  },
  tiger: {
    backgroundImage:
      'url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2046%2040%22%3E%3Cpath%20fill%3D%22%23ffa133%22%20d%3D%22M0%200h46v40H0z%22%2F%3E%3Cpath%20fill%3D%22%23ffe2b0%22%20d%3D%22M0%2033h46v7H0z%22%2F%3E%3Cpath%20fill%3D%22%23a83c08%22%20d%3D%22M3%200h7q5%2014%201%2029-3-14-8-29M20%2040q-1-16%204-31%203%2015%202%2031M34%200h7q3%2013-1%2027-1-14-6-27%22%2F%3E%3C%2Fsvg%3E")',
    backgroundSize: "1.438em 1.25em",
  },
  leopard: {
    backgroundImage:
      'url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2044%2040%22%3E%3Cpath%20fill%3D%22%23ffd27a%22%20d%3D%22M0%200h44v40H0z%22%2F%3E%3Cg%20fill%3D%22%23b9601a%22%3E%3Cpath%20d%3D%22M5%209q5-6%2010%200%201%206-4%208-8-1-6-8M27%2014q6-5%2010%201%200%207-6%207-6-2-4-8M14%2025q6-4%209%202-1%207-6%206-6-2-3-8M34%2030q5-3%208%202-1%206-6%205-4-2-2-7M22%203q3-2%205%201-1%204-4%203-3-2-1-4%22%2F%3E%3C%2Fg%3E%3C%2Fsvg%3E")',
    backgroundSize: "1.375em 1.25em",
  },
  fox: {
    backgroundImage: "linear-gradient(180deg,#ff7a26 0 48%,#ff9a55 54%,#fff4e6 64%)",
  },
  tabby: {
    backgroundImage:
      'url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2054%2040%22%3E%3Cpath%20fill%3D%22%23f2b272%22%20d%3D%22M0%200h54v40H0z%22%2F%3E%3Cpath%20fill%3D%22%23fff0da%22%20d%3D%22M0%2031h54v9H0z%22%2F%3E%3Cpath%20fill%3D%22none%22%20stroke%3D%22%23b8672c%22%20stroke-width%3D%224.500%22%20d%3D%22M4%200q8%2014%200%2028M19%200q6%2012%201%2024M34%200q8%2014%200%2028M48%200q5%2012%201%2024%22%2F%3E%3C%2Fsvg%3E")',
    backgroundSize: "1.688em 1.25em",
  },
  husky: {
    backgroundImage: "linear-gradient(180deg,#8ea6c4 0 38%,#c9d8ea 46%,#fff 56%)",
  },
  panda: {
    backgroundImage:
      'url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2052%2040%22%3E%3Cpath%20fill%3D%22%23fff%22%20d%3D%22M0%200h52v40H0z%22%2F%3E%3Cpath%20fill%3D%22%238b8494%22%20d%3D%22M6%208q8-9%2014%201%202%2012-6%2015-10%200-8-16M36%2018q7-6%2011%202%201%2012-6%2013-7-2-5-15%22%2F%3E%3C%2Fsvg%3E")',
    backgroundSize: "1.625em 1.25em",
  },
  zebra: {
    backgroundImage:
      'url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2040%2040%22%3E%3Cpath%20fill%3D%22%23fff%22%20d%3D%22M0%200h40v40H0z%22%2F%3E%3Cpath%20fill%3D%22%238d93b3%22%20d%3D%22M4%200h6q6%2020-1%2040H4q5-20%200-40M22%200h5q-6%2018%202%2040h-6q-7-20-1-40%22%2F%3E%3C%2Fsvg%3E")',
    backgroundSize: "1.250em 1.25em",
  },
  gold: {
    backgroundImage: "linear-gradient(180deg,#fff6cf,#ffd764 38%,#d98f22 52%,#ffe58c 60%,#e9a93a)",
  },
  magma: {
    backgroundImage: "linear-gradient(180deg,#fff1a0,#ffb02e 40%,#ff4a1c 85%)",
  },
  frost: {
    backgroundImage: "linear-gradient(180deg,#fff,#c4f1ff 45%,#6cc4ff)",
  },
  hologram: {
    backgroundImage: "linear-gradient(100deg,#8ff5ff,#b6a2ff 25%,#ff9de0 50%,#ffe59a 72%,#96ffc8)",
  },
  duo: {
    backgroundImage: "linear-gradient(100deg,#c07aff 20%,#7dff9f 80%)",
  },
  blackcat: {
    backgroundImage: "linear-gradient(180deg, #ffd3d3, #ff9ea6)",
  },
};

/** Countries with a flag in `public/flags` (flag-icons, MIT). */
export const FLAGS: readonly string[] =
  "ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bl bm bn bo bq br bs bt bv bw by bz ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg eh er es et fi fj fk fm fo fr ga gb gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mf mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pc pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh si sj sk sl sm sn so sr ss st sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug um us uy uz va vc ve vg vi vn vu wf ws xk ye yt za zm zw".split(
    " ",
  );
