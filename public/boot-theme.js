// Runs before anything else draws: applies the theme the app last ran with (src/app/appearance.ts writes it),
// so the loading screen and the first frame already match. A file, not inline, because the CSP allows 'self' scripts only.
// Nothing stored yet (first start) means the default: SIDEKICK, as in settings.ts.
try {
  const root = document.documentElement;
  const boot = JSON.parse(localStorage.getItem("sidekick-boot-theme") || '{"theme":"sidekick"}');
  if (boot.theme === "doomsday") {
    root.dataset.theme = "doomsday";
    if (boot.splash !== "off") {
      root.dataset.splash = "doom";
      // One line of his under the picture, a different one each start (his lines from the film's D23 footage and Disney+ teaser). Home shows
      // the same one (DOOM_LINES in ThemeBanner.tsx, in the same order: keep the two in step).
      const cs = (boot.lang || navigator.language || "").toLowerCase().startsWith("cs");
      const lines = cs
        ? [
            "Peklo se zodpovídá mně.",
            "Teď se budete zodpovídat mně. Neboť já jsem Doom.",
          ]
        : [
            "Hell answers to me.",
            "Now you must answer to me. For I am Doom.",
          ];
      // This runs in <head>, before the splash exists: the line goes in once the page is parsed.
      window.__doomLine = Math.floor(Math.random() * lines.length);
      const line = lines[window.__doomLine];
      document.addEventListener("DOMContentLoaded", () => {
        const quote = document.querySelector("#doom-quote span");
        if (quote) quote.textContent = line;
      });
      const ready = () => (root.dataset.splashReady = "");
      const img = new Image();
      img.src = "/themes/doomsday/splash.webp";
      Promise.all([img.decode().catch(() => undefined), document.fonts.load('900 1em "Big Shoulders Display"').catch(() => undefined)]).then(ready);
      setTimeout(ready, 700);
    }
  }
  // The night sky: its colours, and with its moving sky on, a still frame of that sky behind the splash.
  if (boot.theme === "stargazing") {
    root.dataset.theme = "stargazing";
    if (boot.sky) {
      root.dataset.splash = "stars";
      const ready = () => (root.dataset.splashReady = "");
      const img = new Image();
      img.src = "/themes/stargazing/splash.webp";
      img.decode().catch(() => undefined).then(ready);
      setTimeout(ready, 700);
    }
  }
  // Ghost of Tsushima: its colours, and with its pictures on, the key art Home opens with behind the wordmark.
  if (boot.theme === "tsushima") {
    root.dataset.theme = "tsushima";
    if (boot.sky) {
      root.dataset.splash = "tsushima";
      const ready = () => (root.dataset.splashReady = "");
      Promise.all([
        ...["scene.jpg", "jin.webp", "logo.webp", "ink_red.webp"].map((file) => {
          const img = new Image();
          img.src = `/themes/tsushima/${file}`;
          return img.decode().catch(() => undefined);
        }),
        document.fonts.load('700 1em "Libre Baskerville"').catch(() => undefined),
      ]).then(ready);
      setTimeout(ready, 700);
    }
  }
  // SIDEKICK: its colours; index.html draws the mark.
  if (boot.theme === "sidekick") root.dataset.theme = "sidekick";
  // Metro 2039: its colours, and with its pictures on, the key art Home opens with.
  if (boot.theme === "metro") {
    root.dataset.theme = "metro";
    if (boot.sky) {
      root.dataset.splash = "metro";
      const ready = () => (root.dataset.splashReady = "");
      const img = new Image();
      img.src = "/themes/metro/scene.jpg";
      img.decode().catch(() => undefined).then(ready);
      setTimeout(ready, 700);
    }
  }
  if (boot.theme === "gta6") {
    root.dataset.theme = "gta6";
    if (boot.splash === "poster" || boot.splash === "sunset") {
      root.dataset.splash = boot.splash;
      // The splash comes in once its pictures are decoded, all at once, instead of the logo popping in mid-animation.
      const pictures = boot.splash === "poster" ? ["/themes/gta6/keyart.webp", "/themes/gta6/logo.webp"] : ["/themes/gta6/logo.webp"];
      const ready = () => (root.dataset.splashReady = "");
      Promise.all([
        ...pictures.map((src) => {
          const img = new Image();
          img.src = src;
          return img.decode().catch(() => undefined);
        }),
        boot.splash === "sunset" ? document.fonts.load('1em "Bungee"').catch(() => undefined) : undefined,
      ]).then(ready);
      // A slow disk never keeps the splash blank.
      setTimeout(ready, 700);
    }
  }
} catch {
  // Unreadable: the plain splash.
}
