const T = window.__TAURI__;
const { invoke } = T.core;
const { listen } = T.event;
const appWindow = T.window.getCurrentWindow();

const $ = (sel) => document.querySelector(sel);
const state = { info: null, dir: "", desktop: true, launch: true, autoUpdate: true, deleteData: false, busy: false };

function show(id) {
  document.querySelectorAll(".screen").forEach((el) => el.classList.toggle("active", el.id === id));
}

function bindSwitch(id, key) {
  const el = $(id);
  el.addEventListener("click", () => {
    state[key] = !state[key];
    el.setAttribute("aria-checked", String(state[key]));
  });
}

const FUNNY = {
  install: [
    "Unpacking pixels",
    "Mining bitcoin",
    "Teaching chat to behave",
    "Warming up the emote engine",
    "Asking 7TV nicely",
    "Feeding the hamsters",
    "Reticulating splines",
    "Downloading more RAM",
    "Polishing the play button",
    "Bribing the Kick API",
    "Compiling the vibes",
    "Loading Kappa",
  ],
  uninstall: [
    "Packing up the emotes",
    "Deleting the evidence",
    "Saying goodbye to chat",
    "Returning the bits",
    "Un-mining bitcoin",
    "Sweeping up the pixels",
  ],
};
let funnyTimer = 0;

function startFunny(kind) {
  const pool = [...FUNNY[kind]].sort(() => Math.random() - 0.5);
  let i = 0;
  clearInterval(funnyTimer);
  setStatus(pool[0] + "...");
  funnyTimer = setInterval(() => setStatus(pool[++i % pool.length] + "..."), 850);
}

// ---- smooth progress -------------------------------------------------------
const view = { shown: 0, target: 0, raf: 0, onDone: null };

function frame() {
  view.shown += (view.target - view.shown) * 0.1;
  if (Math.abs(view.target - view.shown) < 0.15) view.shown = view.target;
  $("#bar").style.transform = `scaleX(${view.shown / 100})`;
  $("#pct").textContent = Math.round(view.shown);
  $("#fill-rect").setAttribute("y", String(1024 * (1 - view.shown / 100)));
  $("#fill-logo").style.setProperty("--p", String(view.shown / 100));
  if (view.shown >= 100 && view.onDone) {
    const done = view.onDone;
    view.onDone = null;
    setTimeout(done, 450);
  }
  view.raf = requestAnimationFrame(frame);
}

function startProgress(onDone) {
  view.shown = 0;
  view.target = 0;
  view.onDone = onDone;
  cancelAnimationFrame(view.raf);
  frame();
}

function stopProgress() {
  clearInterval(funnyTimer);
  cancelAnimationFrame(view.raf);
  view.onDone = null;
}

function setStatus(text) {
  const el = $("#status");
  if (el.textContent === text) return;
  el.classList.add("swap");
  setTimeout(() => {
    el.textContent = text;
    el.classList.remove("swap");
  }, 160);
}

async function track(command, args) {
  const unlisten = await listen("progress", (e) => {
    view.target = e.payload.pct;
  });
  try {
    await invoke(command, args);
  } finally {
    unlisten();
  }
}

// ---- finish screens --------------------------------------------------------
function finish({ title, sub, error = false, retry = null, open = false }) {
  stopProgress();
  $("#mark").classList.toggle("error", error);
  $("#d-title").textContent = title;
  $("#d-sub").textContent = sub;
  $("#btn-open").hidden = !open;
  $("#btn-retry").hidden = !retry;
  $("#btn-retry").onclick = retry;
  $("#btn-done").textContent = error || !open ? "Close" : "Done";
  show("s-done");
}

async function runInstall() {
  if (state.busy) return;
  state.busy = true;
  show("s-progress");
  let failed = null;
  const finished = new Promise((resolve) => startProgress(resolve));
  startFunny("install");
  try {
    await track("install", { dir: state.dir, desktop: state.desktop, autoUpdate: state.autoUpdate });
  } catch (err) {
    failed = String(err);
  }
  state.busy = false;
  if (failed) {
    return finish({ title: "Something went wrong", sub: failed, error: true, retry: runInstall });
  }
  await finished;
  if (state.launch) {
    // Start the app, show the success screen for a moment, then get out of the way.
    try {
      await invoke("launch", { dir: state.dir });
      finish({ title: "All set", sub: `${state.info.product} is starting.` });
      setTimeout(() => invoke("quit"), 2200);
      return;
    } catch (err) {
      return finish({ title: "Installed", sub: String(err), error: true });
    }
  }
  finish({ title: "All set", sub: `${state.info.product} is installed and ready.`, open: true });
}

async function runUninstall() {
  if (state.busy) return;
  state.busy = true;
  show("s-progress");
  let failed = null;
  const finished = new Promise((resolve) => startProgress(resolve));
  startFunny("uninstall");
  try {
    await track("uninstall", { deleteData: state.deleteData });
  } catch (err) {
    failed = String(err);
  }
  state.busy = false;
  if (failed) {
    return finish({ title: "Something went wrong", sub: failed, error: true, retry: runUninstall });
  }
  await finished;
  finish({ title: `${state.info.product} was removed`, sub: "Thanks for trying it." });
}

// ---- welcome ---------------------------------------------------------------
function renderWelcome() {
  const { installed, version, defaultDir } = state.info;
  state.dir = installed ? installed.dir : defaultDir;
  $("#dir-value").textContent = state.dir;

  if (installed) {
    const same = installed.version === version;
    $("#w-sub").textContent = installed.version
      ? same
        ? `Already installed, version ${version}.`
        : `Update ${installed.version} → ${version}`
      : `Update to version ${version}.`;
    $("#btn-install").textContent = same ? "Reinstall" : "Update";
    $("#btn-remove").hidden = false;
  } else {
    $("#w-sub").textContent = "Kick and Twitch, on your desktop.";
  }
  $("#ver").textContent = `v${version}`;
}

async function changeFolder() {
  const picked = await T.dialog.open({ directory: true, title: `Choose where to install ${state.info.product}`, defaultPath: state.dir });
  if (!picked) return;
  const clean = String(picked).replace(/[\\/]+$/, "");
  const product = state.info.product;
  state.dir = clean.toLowerCase().endsWith(`\\${product.toLowerCase()}`) ? clean : `${clean}\\${product}`;
  $("#dir-value").textContent = state.dir;
}

async function main() {
  state.info = await invoke("get_info");
  const { product } = state.info;
  document.title = `${product} Setup`;
  for (const el of document.querySelectorAll("[data-product]")) el.textContent = product;
  bindSwitch("#sw-desktop", "desktop");
  bindSwitch("#sw-launch", "launch");
  state.autoUpdate = state.info.updateMode ? state.info.updateMode === "auto" : true;
  $("#sw-autoupdate").setAttribute("aria-checked", String(state.autoUpdate));
  bindSwitch("#sw-autoupdate", "autoUpdate");
  bindSwitch("#sw-data", "deleteData");

  $("#btn-min").onclick = () => appWindow.minimize();
  $("#btn-close").onclick = () => invoke("quit");
  $("#btn-done").onclick = () => invoke("quit");
  $("#btn-open").onclick = () =>
    invoke("launch", { dir: state.dir }).then(
      () => invoke("quit"),
      () => {},
    );
  $("#btn-change").onclick = changeFolder;
  $("#btn-install").onclick = runInstall;
  $("#btn-remove").onclick = () => show("s-confirm");
  $("#btn-keep").onclick = () => (state.info.mode === "uninstall" ? invoke("quit") : show("s-welcome"));
  $("#btn-confirm").onclick = runUninstall;

  renderWelcome();
  show(state.info.mode === "uninstall" ? "s-confirm" : "s-welcome");
}

main();
