// Runs in the kick.com sign-in window (web_session.rs) on every page it shows.
// - On kick.com: opens the login form straight away and hides the rest of the site (header,
//   streams, ads) and the cookie banner, so only the form is left. Nothing is clicked on the
//   user's behalf except opening the form; the cookie banner is only hidden, never accepted.
// - On id.kick.com (the "Allow SideKick" page): nothing is hidden, only a step label is added.
(() => {
  const host = location.hostname;
  const onKick = host === "kick.com";
  const onId = host === "id.kick.com";
  if (!onKick && !onId) return;

  // The login form, or any other dialog Kick has open: after Google or Apple it asks for the authenticator code, or for the
  // rest of a new account, in dialogs of their own that carry no test id.
  const FORM = ':is([data-testid="auth-modal"], [role="dialog"][data-state="open"])';
  // Kick is waiting for one of those two; opening the login form would cover it.
  const stepPending = () => /(?:^|; )oauth_(?:challenge|pending)_provider=(?:google|apple)/.test(document.cookie);

  const style = document.createElement("style");
  style.textContent = `
    html, body { background: #0a0c0b !important; }
    #sidekick-step {
      position: fixed; top: 0; left: 0; right: 0; z-index: 2147483647; height: 40px;
      display: flex; align-items: center; gap: 10px; padding: 0 16px; box-sizing: border-box;
      background: #0a0c0b; border-bottom: 1px solid #222725;
      font: 600 13px/1 "Segoe UI", system-ui, sans-serif; color: #eef1ef;
    }
    #sidekick-step i { width: 8px; height: 8px; border-radius: 50%; background: #53fc18; box-shadow: 0 0 10px #53fc18; }
    #sidekick-step span { margin-left: auto; font-weight: 500; color: #858c88; }
    ${onId ? "body { padding-top: 40px !important; }" : ""}
    ${onKick ? `
    /* only the form stays visible */
    body > * { visibility: hidden !important; }
    body > *:has(${FORM}) { visibility: visible !important; }
    ${FORM}, ${FORM} * { visibility: visible !important; }
    #sidekick-step { visibility: visible !important; }
    [id^="onetrust"], .onetrust-pc-dark-filter, .ot-sdk-container { display: none !important; }
    ${FORM} { top: 48px !important; max-height: calc(100vh - 56px) !important; overflow-y: auto !important; }
    ` : ""}
  `;
  // The script can run before the document has any elements, so the style is attached as soon as it can be.
  let removed = false;
  const mount = () => {
    if (removed || style.isConnected) return;
    const root = document.head || document.documentElement;
    if (root) root.appendChild(style);
  };
  mount();

  const addBanner = () => {
    if (document.getElementById("sidekick-step") || !document.body) return false;
    const bar = document.createElement("div");
    bar.id = "sidekick-step";
    bar.innerHTML = onKick
      ? "<i></i>Sign in to Kick<span>Step 1 of 2</span>"
      : "<i></i>Allow SideKick<span>Step 2 of 2</span>";
    document.body.appendChild(bar);
    return true;
  };

  let sawModal = false;
  let lastClick = 0;
  let ticks = 0;
  const timer = setInterval(() => {
    ticks += 1;
    mount();
    addBanner();
    if (!onKick) {
      if (ticks > 20) clearInterval(timer);
      return;
    }
    if (document.querySelector(FORM)) {
      sawModal = true;
      return;
    }
    // Kick changed its page and the form cannot be found: show the site as it is rather than a blank window.
    if (!sawModal && ticks === 28) {
      removed = true;
      style.remove();
      document.getElementById("sidekick-step")?.remove();
      clearInterval(timer);
      return;
    }
    const open = document.querySelector('button[data-testid="login"]');
    if (open && !stepPending() && Date.now() - lastClick > 1500) {
      lastClick = Date.now();
      open.click();
    }
    // Stop looking after a while: the user may have gone elsewhere on purpose.
    if (ticks > 120) clearInterval(timer);
  }, 250);
})();
