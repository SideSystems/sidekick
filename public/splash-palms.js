// The palm silhouettes of the GTA VI theme's sunset loading screen (index.html), drawn once the splash exists.
(() => {
  if (document.documentElement.dataset.splash !== "sunset") return;
  const canvas = document.getElementById("sunset-palms");
  if (!canvas) return;
  const draw = () => {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.fillStyle = ctx.strokeStyle = "#2a1546";
    const W = rect.width;
    const H = rect.height;
    const base = H * 0.72;
    const palm = (px, h, lean) => {
      const tx = px + lean;
      const ty = base - h;
      ctx.lineWidth = Math.max(3, h * 0.045);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(px, base);
      ctx.quadraticCurveTo(px + lean * 0.2, base - h * 0.5, tx, ty);
      ctx.stroke();
      for (let i = 0; i < 9; i++) {
        const a = -Math.PI * 0.95 + (i / 8) * Math.PI * 0.9 + (i % 2 ? 0.08 : -0.05);
        const len = h * (0.42 + (i % 3) * 0.06);
        const ex = tx + Math.cos(a) * len;
        const ey = ty + Math.sin(a) * len * 0.55 + len * 0.35;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.quadraticCurveTo(tx + Math.cos(a) * len * 0.55, ty + Math.sin(a) * len * 0.6 - len * 0.12, ex, ey);
        ctx.quadraticCurveTo(tx + Math.cos(a) * len * 0.5, ty + Math.sin(a) * len * 0.45, tx, ty);
        ctx.fill();
      }
    };
    ctx.fillRect(0, base, W, H - base);
    palm(W * 0.1, H * 0.62, W * 0.06);
    palm(W * 0.2, H * 0.44, -W * 0.03);
    palm(W * 0.86, H * 0.68, -W * 0.07);
    palm(W * 0.76, H * 0.4, W * 0.025);
  };
  const onResize = () => {
    if (!canvas.isConnected) {
      window.removeEventListener("resize", onResize);
      return;
    }
    draw();
  };
  draw();
  window.addEventListener("resize", onResize);
})();
