# SideKick Supporters v overlay chatu

Jak v chatu na `https://botti2k.com/overlay/...` zobrazit srdíčka a barevná jména lidí, kteří podporují SideKick.

## Přehled

| Endpoint                                                      | Co vrací                        | Jak často volat                 |
| ------------------------------------------------------------- | ------------------------------- | ------------------------------- |
| `GET https://sidekick-peach.vercel.app/api/supporters/list`   | kdo podporuje a co má nastavené | při startu a pak po 10 minutách |
| `GET https://sidekick-peach.vercel.app/api/supporters/design` | obrázky srdíček a CSS jmen      | spolu s `list`                  |

- Oba jsou bez tokenu a bez parametrů. Dotaz na jednoho člověka není: stáhni celý seznam a hledej v něm. Nevolej ho pro každou zprávu.
- Z prohlížeče je smí číst jen stránka na `https://botti2k.com`. `www`, jiné subdomény ani `localhost` neprojdou, při lokálním vývoji volej přes vlastní proxy.
- Volej obyčejný `fetch(url)` bez vlastních hlaviček. S `Authorization` nebo `Content-Type: application/json` ho prohlížeč zablokuje.

## `list`

Pole lidí:

```json
[
  {
    "kickUserId": 123,
    "twitchLogin": null,
    "tier": 2,
    "past": false,
    "look": {
      "palette": "ocean",
      "name": "gradient",
      "flag": null,
      "heart": true,
      "nameColor": true,
      "ornament": "ring",
      "frame": "none",
      "background": "gradient",
      "sheen": true,
      "showDays": true,
      "showNumber": false
    },
    "ownBackground": null,
    "accent": false,
    "since": "2026-03-14",
    "number": null,
    "days": 200
  }
]
```

Pro chat jsou důležitá tato pole:

| Pole             | Význam                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------------ |
| `kickUserId`     | ID uživatele na Kicku. Páruj podle něj, ne podle jména: jméno se může změnit.                    |
| `twitchLogin`    | Login na Twitchi, nebo `null`, když účet není propojený či zobrazený. Porovnávej malými písmeny. |
| `tier`           | Stupeň srdce 0–4: od začátku, 90, 180, 365 a 730 dní podpory.                                    |
| `past`           | `true`: podpora skončila. `look` je `null`, kreslí se jen šedé srdce.                            |
| `look.palette`   | Paleta barev srdce a jména.                                                                      |
| `look.name`      | Styl jména.                                                                                      |
| `look.flag`      | Kód země, např. `cz`, nebo `null`. Vlajka má přednost před `look.name`.                          |
| `look.heart`     | `false`: nekresli srdce.                                                                         |
| `look.nameColor` | `false`: nebarvi jméno, nech barvu z chatu.                                                      |

V `look` mohou klíče chybět. Chybějící doplň z `design.defaultLook`.

Ostatní pole patří ke kartě profilu a v chatu nejsou potřeba. Kdo odznak skryl, v seznamu není.

## `design`

| Klíč                    | Co obsahuje                                                                   |
| ----------------------- | ----------------------------------------------------------------------------- |
| `hearts[palette][tier]` | SVG srdce jako data URL, rovnou do `<img src>`                                |
| `pastHeart`             | šedé srdce pro `past: true`                                                   |
| `names[palette][name]`  | CSS jména pro styly `solid`, `gradient`, `halves` a `glow`                    |
| `paints[name]`          | CSS ostatních stylů (`gold`, `tiger`, `hologram`…), stejné pro všechny palety |
| `palettes[palette]`     | název palety a její barvy `a` a `b`                                           |
| `defaultLook`           | výchozí hodnoty pro klíče, které v `look` chybí                               |

CSS je objekt s názvy pro JavaScript (`backgroundImage`), takže jde předat do `Object.assign(el.style, css)` nebo do `style` v Reactu.

## Celý kód

```js
const API = "https://sidekick-peach.vercel.app/api/supporters";
const REFRESH_MS = 10 * 60_000;

let design = null;
let byKickId = new Map();
let byTwitchLogin = new Map();

async function getJson(route) {
  const response = await fetch(`${API}/${route}`);
  if (!response.ok) throw new Error(`${route}: ${response.status}`);
  return response.json();
}

async function refreshSupporters() {
  try {
    const [list, newDesign] = await Promise.all([getJson("list"), getJson("design")]);
    design = newDesign;
    byKickId = new Map(list.map((s) => [s.kickUserId, s]));
    byTwitchLogin = new Map(list.filter((s) => s.twitchLogin).map((s) => [s.twitchLogin.toLowerCase(), s]));
  } catch (error) {
    // Při výpadku zůstane poslední načtený seznam a chat běží dál.
    console.warn("SideKick supporters", error);
  }
}

function findSupporter(platform, userId, login) {
  if (platform === "kick") return byKickId.get(Number(userId)) ?? null;
  return byTwitchLogin.get(String(login).toLowerCase()) ?? null;
}

/** Vrací `{ heart, nameCss }`. Co je `null`, to nekresli. */
function supporterStyle(supporter) {
  if (!supporter || !design) return { heart: null, nameCss: null };
  if (supporter.past) return { heart: design.pastHeart, nameCss: null };
  const look = { ...design.defaultLook, ...supporter.look };
  return {
    heart: look.heart ? (design.hearts[look.palette]?.[supporter.tier] ?? null) : null,
    nameCss: look.nameColor ? nameCssOf(look) : null,
  };
}

function nameCssOf(look) {
  if (look.flag) return flagCss(look.flag);
  return design.paints[look.name] ?? design.names[look.palette]?.[look.name] ?? null;
}

function flagCss(code) {
  // Vlajky ze SideKicku: na rozdíl od původních flag-icons se roztáhnou přes celé jméno.
  const url = `https://cdn.jsdelivr.net/gh/SideSystems/sidekick@main/public/flags/${code}.svg`;
  return {
    backgroundClip: "text",
    WebkitBackgroundClip: "text",
    color: "transparent",
    // Bílá pod vlajkou a světlý závoj přes ni drží tmavé pruhy čitelné.
    backgroundImage: `linear-gradient(#ffffff38, #ffffff38), url(${url}), linear-gradient(#fff, #fff)`,
    backgroundSize: "auto, 100% 0.95em, auto",
    backgroundPosition: "0 0, 0 62%, 0 0",
    backgroundRepeat: "no-repeat",
  };
}

/** Prvek se jménem, před ním případně srdce. */
function renderName({ platform, userId, login, displayName, chatColor }) {
  const { heart, nameCss } = supporterStyle(findSupporter(platform, userId, login));
  const wrap = document.createElement("span");
  if (heart) {
    const img = document.createElement("img");
    img.src = heart;
    img.alt = "";
    img.width = 16;
    img.height = 16;
    img.style.verticalAlign = "-3px";
    img.style.marginRight = "4px";
    wrap.append(img);
  }
  const name = document.createElement("span");
  name.textContent = displayName;
  name.style.color = chatColor;
  if (nameCss) Object.assign(name.style, nameCss);
  wrap.append(name);
  return wrap;
}

await refreshSupporters();
setInterval(refreshSupporters, REFRESH_MS);
```

Kód patří do `<script type="module">`, kvůli `await` na konci. Použití u zprávy z Kicku:

```js
messageEl.prepend(
  renderName({
    platform: "kick",
    userId: message.sender.id,
    login: message.sender.slug,
    displayName: message.sender.username,
    chatColor: message.sender.identity.color,
  }),
);
```

## Na co si dát pozor

- **Dvojtečka a text zprávy** patří mimo prvek se jménem, jinak se obarví taky.
- **Obrys nebo stín textu:** barevná jména mají průhledné písmo s pozadím oříznutým do písmen. `text-shadow` z overlaye by ležel přes barvu, proto ho u nich vypni. Místo něj jde na obal použít `filter: drop-shadow(...)`.
- **Větší písmo:** rozměr srdce změň podle velikosti písma, v appce má 16 px. Je to SVG s výchozím rozměrem 96 × 96.
- **Změna nastavení** se projeví až po dalším načtení. Server navíc odpovědi drží v cache zhruba minutu.
- **Nové styly** přidáváme na server, do overlaye se dostanou samy při dalším načtení `design`.

## Když to nefunguje

| Příznak              | Příčina                                                                               |
| -------------------- | ------------------------------------------------------------------------------------- |
| CORS chyba v konzoli | Stránka neběží přesně na `https://botti2k.com`, nebo `fetch` posílá vlastní hlavičky. |
| `design` vrací 404   | Nová verze serveru ještě není nasazená.                                               |
| Člověk nemá srdce    | Vypnul si ho, skryl odznak, nebo na Twitchi nemá propojený účet.                      |
| Jméno je neviditelné | Overlay přepsal `background-image`, ale `color: transparent` zůstalo.                 |
