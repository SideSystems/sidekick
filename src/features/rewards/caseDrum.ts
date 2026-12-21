import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { AfterimagePass } from "three/examples/jsm/postprocessing/AfterimagePass.js";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { call } from "@/lib/ipc";
import { rarityColor } from "./rarity";
import { drumSounds } from "./drumSounds";

/**
 * The daily case as a 3D drum (WebGL): the cards stand on a curved drum, spin past a marker leaving light trails, crawl to a stop, and
 * the prize flies out of the drum, turns, and lands with a shockwave over a glowing floor, rays and sparks. The rarer it is, the bigger
 * the show. Loaded only when it is needed (three.js is large); RewardReveal falls back to the simple reel when the setting says so.
 */

// Colours are given as plain hex and drawn as they are: the scene is not colour-managed (it renders straight to the screen).
THREE.ColorManagement.enabled = false;

/** What the slab's label says about the prize. */
export interface PrizeLabel {
  rarity: string;
  title: string;
  /** "12%", or null when the odds are not known. */
  chance: string | null;
  serial: string;
  /** The box it came from, in the fine print: "DAILY CASE" or an event's name. */
  box: string;
}

export interface DrumItem {
  rarity: string;
  image: string | null;
  /** For a bare prize picture (an event box's), drawn onto the card: "emote", "badge". */
  kind?: string;
  name?: string;
}

const RARITIES = ["common", "uncommon", "rare", "epic", "legendary", "mythic"];
const FOIL = [0, 0.12, 0.35, 0.55, 0.75, 0.95];
export const rarityLevel = (rarity: string): number => Math.max(0, RARITIES.indexOf(rarity.toLowerCase()));

const CARD_W = 1;
const CARD_H = 1.326; // Kick's cards are 2356 × 3126
const SPACING = 1.16;
/** How thick a card is: seen from the side it is a thin block, not a sheet. */
const CARD_T = 0.016;
const CURVE = 0.085;
const SPIN_S = 7.6;
/** The theme's accent (Kick green by default), read when a scene is built so the light and glow follow the chosen theme. */
function accent(): string {
  return getComputedStyle(document.documentElement).getPropertyValue("--color-signal").trim() || "#53fc18";
}
/** Where the prize floats once it is in its slab (the slab hangs below the card, for the label). */
const HELD_Y = 0.62;

const easeOut = (k: number, p = 4.6) => 1 - Math.pow(1 - k, p);
const easeInOut = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const easeBack = (k: number, s = 1.6) => 1 + (s + 1) * Math.pow(k - 1, 3) + s * Math.pow(k - 1, 2);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

const HOLO_VS = `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){ vUv=uv; vN=normalize(normalMatrix*normal); vec4 mv=modelViewMatrix*vec4(position,1.); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }`;
// The card's picture with a holographic foil that shifts with the viewing angle, a light band running across it, and dimming and glow.
const HOLO_FS = `uniform sampler2D map; uniform float foil; uniform float time; uniform float dim; uniform float glow; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){ vec4 b=texture2D(map,vUv); if(b.a<.5) discard; float ang=clamp(dot(vN,vV),0.,1.);
 vec3 ir=.5+.5*cos(6.2831*(vec3(0.,.33,.67)+vUv.x*1.4+vUv.y*.9+ang*2.2+time*.07));
 float band=1.-smoothstep(0.,.06,abs(fract(vUv.x*.55-vUv.y*.45+(1.-ang)*1.8-time*.16)-.5));
 vec3 c=b.rgb + ir*foil*.32*(.25+b.rgb) + band*(.04+foil*.28);
 c*=(1.-dim*.8); c*=1.+glow; gl_FragColor=vec4(c,1.); }`;

type Update = (dt: number, t: number) => void;

interface Card {
  group: THREE.Group;
  front: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  back: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  halo: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  level: number;
}

interface Spark {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
  size: number;
  r: number;
  g: number;
  b: number;
  drag: number;
  grav: number;
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  return [el, el.getContext("2d") as CanvasRenderingContext2D];
}

function textureOf(el: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(el);
  t.anisotropy = 8;
  return t;
}

/**
 * SideKick's card back, in the colour of the card's rarity, like a banknote or a trading card: a fine engraved rosette (guilloche) in green over black, an inner frame with
 * corner marks, a glowing medallion with "SK" in the middle and the name under it.
 */
function backTexture(color: string): THREE.CanvasTexture {
  const tint = (a: number) =>
    `${color}${Math.round(a * 255)
      .toString(16)
      .padStart(2, "0")}`;
  const W = 512,
    H = 679,
    cx = W / 2,
    cy = H * 0.46;
  const [el, c] = canvas(W, H);
  roundRect(c, 0, 0, W, H, 40);
  c.save();
  c.clip();
  const g = c.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, "#0d1410");
  g.addColorStop(0.5, "#060908");
  g.addColorStop(1, "#0b120e");
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  // The engraving: many offset wavy rings, drawn faintly, add up to a rosette.
  c.globalCompositeOperation = "lighter";
  c.lineWidth = 1.1;
  for (let k = 0; k < 46; k++) {
    c.strokeStyle = tint(0.035 + (k % 3) * 0.012);
    c.beginPath();
    for (let t = 0; t <= Math.PI * 2 + 0.01; t += 0.012) {
      const r = 168 + 34 * Math.sin(9 * t + k * 0.137) + 10 * Math.sin(3 * t - k * 0.21);
      const x = cx + Math.cos(t) * r,
        y = cy + Math.sin(t) * r * 1.18;
      if (t === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.stroke();
  }
  for (let k = 0; k < 30; k++) {
    c.strokeStyle = "rgba(255,255,255,0.03)";
    c.beginPath();
    for (let t = 0; t <= Math.PI * 2 + 0.01; t += 0.015) {
      const r = 86 + 16 * Math.sin(6 * t + k * 0.21);
      const x = cx + Math.cos(t) * r,
        y = cy + Math.sin(t) * r;
      if (t === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.stroke();
  }
  c.globalCompositeOperation = "source-over";
  // Frames and corner marks.
  roundRect(c, 22, 22, W - 44, H - 44, 26);
  c.strokeStyle = "rgba(255,255,255,.08)";
  c.lineWidth = 2;
  c.stroke();
  roundRect(c, 32, 32, W - 64, H - 64, 20);
  c.strokeStyle = tint(0.3);
  c.lineWidth = 1.5;
  c.stroke();
  c.fillStyle = color;
  for (const [x, y] of [
    [32, 32],
    [W - 32, 32],
    [32, H - 32],
    [W - 32, H - 32],
  ] as const) {
    c.beginPath();
    c.moveTo(x, y - 9);
    c.lineTo(x + 9, y);
    c.lineTo(x, y + 9);
    c.lineTo(x - 9, y);
    c.closePath();
    c.fill();
  }
  // The medallion.
  const m = c.createRadialGradient(cx, cy, 0, cx, cy, 70);
  m.addColorStop(0, tint(0.22));
  m.addColorStop(1, "#060908");
  c.fillStyle = m;
  c.beginPath();
  c.arc(cx, cy, 66, 0, Math.PI * 2);
  c.fill();
  c.shadowColor = color;
  c.shadowBlur = 34;
  c.strokeStyle = color;
  c.lineWidth = 4;
  c.beginPath();
  c.arc(cx, cy, 66, 0, Math.PI * 2);
  c.stroke();
  c.lineWidth = 1.5;
  c.beginPath();
  c.arc(cx, cy, 78, 0, Math.PI * 2);
  c.stroke();
  c.fillStyle = color;
  c.font = "900 54px Inter, system-ui, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText("SK", cx, cy + 2);
  c.shadowBlur = 0;
  c.textBaseline = "alphabetic";
  c.font = "900 24px Inter, system-ui, sans-serif";
  c.fillText("S I D E K I C K", cx, H - 74);
  c.fillStyle = "rgba(255,255,255,.4)";
  c.font = "700 13px Inter, system-ui, sans-serif";
  c.fillText("C O L L E C T I B L E", cx, 70);
  c.restore();
  roundRect(c, 4, 4, W - 8, H - 8, 37);
  const edge = c.createLinearGradient(0, 0, W, H);
  edge.addColorStop(0, tint(0.9));
  edge.addColorStop(0.5, tint(0.15));
  edge.addColorStop(1, tint(0.9));
  c.strokeStyle = edge;
  c.lineWidth = 6;
  c.stroke();
  return textureOf(el);
}

/** The slab's label: rarity, the prize's name, the drop chance large on the right, and a serial line. */
function labelTexture(label: PrizeLabel | null, color: string): THREE.CanvasTexture {
  const W = 640,
    H = 268;
  const [el, c] = canvas(W, H);
  roundRect(c, 4, 4, W - 8, H - 8, 26);
  c.fillStyle = "rgba(9,12,11,.9)";
  c.fill();
  c.strokeStyle = `${color}8c`;
  c.lineWidth = 3;
  c.stroke();
  // The back of the label is the plate alone.
  if (!label) return textureOf(el);
  c.textBaseline = "alphabetic";
  c.fillStyle = color;
  c.font = "900 26px Inter, system-ui, sans-serif";
  c.fillText(label.rarity.toUpperCase().split("").join(" "), 40, 70);
  c.fillStyle = "#f3f6f4";
  c.font = "900 46px Inter, system-ui, sans-serif";
  let title = label.title.toUpperCase();
  while (c.measureText(title).width > 400 && title.length > 4) title = title.slice(0, -2) + "…";
  c.fillText(title, 38, 140);
  c.fillStyle = "#6f7974";
  c.font = "600 22px Consolas, ui-monospace, monospace";
  // A long event name gives way, the serial stays.
  let box = label.box.toUpperCase();
  const fine = () => `SIDEKICK · ${box} · ${label.serial}`;
  while (c.measureText(fine()).width > 400 && box.length > 4) box = box.slice(0, -2).trimEnd() + "…";
  c.fillText(fine(), 40, 214);
  if (label.chance) {
    c.textAlign = "right";
    c.fillStyle = color;
    c.font = "900 64px Inter, system-ui, sans-serif";
    c.fillText(label.chance, W - 40, 128);
    c.fillStyle = "#8a948f";
    c.font = "800 18px Inter, system-ui, sans-serif";
    c.fillText("D R O P   C H A N C E", W - 40, 162);
  }
  return textureOf(el);
}

/** A block with rounded corners seen from the front and straight, flat sides: the shape of a graded card slab. */
function slabGeometry(w: number, h: number, depth: number, r: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const x = -w / 2,
    y = -h / 2;
  shape.moveTo(x + r, y);
  shape.lineTo(x + w - r, y);
  shape.quadraticCurveTo(x + w, y, x + w, y + r);
  shape.lineTo(x + w, y + h - r);
  shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  shape.lineTo(x + r, y + h);
  shape.quadraticCurveTo(x, y + h, x, y + h - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);
  const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 10 });
  geometry.translate(0, 0, -depth / 2);
  return geometry;
}

/** A face of the acrylic slab: a bright rim with a bevel line inside it and a soft diagonal gloss. */
function glassTexture(): THREE.CanvasTexture {
  const W = 496,
    H = 832;
  const [el, c] = canvas(W, H);
  const gloss = c.createLinearGradient(0, 0, W, H);
  gloss.addColorStop(0, "rgba(255,255,255,.16)");
  gloss.addColorStop(0.35, "rgba(255,255,255,.02)");
  gloss.addColorStop(0.55, "rgba(255,255,255,.0)");
  gloss.addColorStop(0.62, "rgba(255,255,255,.07)");
  gloss.addColorStop(0.7, "rgba(255,255,255,.0)");
  roundRect(c, 3, 3, W - 6, H - 6, 26);
  c.fillStyle = gloss;
  c.fill();
  c.strokeStyle = "rgba(255,255,255,.55)";
  c.lineWidth = 4;
  c.stroke();
  roundRect(c, 14, 14, W - 28, H - 28, 18);
  c.strokeStyle = "rgba(255,255,255,.14)";
  c.lineWidth = 2;
  c.stroke();
  return textureOf(el);
}

/** Until a card's picture arrives (or when it cannot): a dark card in its rarity's colour. */
function placeholderTexture(color: string): THREE.CanvasTexture {
  const W = 256,
    H = 340;
  const [el, c] = canvas(W, H);
  roundRect(c, 0, 0, W, H, 22);
  c.save();
  c.clip();
  c.fillStyle = "#050706";
  c.fillRect(0, 0, W, H);
  const g = c.createRadialGradient(W / 2, H * 0.4, 6, W / 2, H * 0.4, 220);
  g.addColorStop(0, color);
  g.addColorStop(0.35, `${color}55`);
  g.addColorStop(1, `${color}00`);
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  c.restore();
  roundRect(c, 3, 3, W - 6, H - 6, 20);
  c.strokeStyle = color;
  c.lineWidth = 5;
  c.stroke();
  return textureOf(el);
}

/**
 * A bare prize picture (an event box's emote or badge) drawn as one of Kick's collectible cards, so it sits among them: dark card
 * with dotted edges, the kind on a tab at the top, the picture in a shield outlined in the rarity's colour, a chevron under it and
 * the name at the bottom. Laid out on Kick's 640 × 850 card.
 */
function framedTexture(image: ImageBitmap, color: string, kind: string, name: string): THREE.CanvasTexture {
  const W = 640,
    H = 850;
  const [el, c] = canvas(W, H);
  const font = (size: number) => `800 ${size}px Inter, system-ui, sans-serif`;
  const fit = (text: string, max: number) => {
    let s = text.toUpperCase();
    while (c.measureText(s).width > max && s.length > 2) s = s.slice(0, -2) + "…";
    return s;
  };

  // The card, a light rim, and the halftone dots down its edges.
  roundRect(c, 0, 0, W, H, 30);
  c.fillStyle = "#23272b";
  c.fill();
  c.save();
  c.clip();
  c.fillStyle = "rgb(255 255 255 / 0.22)";
  for (let y = 10; y < H; y += 12)
    for (let x = 4; x < 46; x += 12) {
      const r = 3.4 * (1 - x / 46) * (0.6 + 0.4 * Math.sin(y / 37));
      if (r < 0.4) continue;
      for (const px of [x, W - x]) {
        c.beginPath();
        c.arc(px, y, r, 0, Math.PI * 2);
        c.fill();
      }
    }
  c.restore();
  roundRect(c, 3, 3, W - 6, H - 6, 28);
  c.strokeStyle = "rgb(255 255 255 / 0.55)";
  c.lineWidth = 4;
  c.stroke();

  // The kind on a tab at the top.
  c.beginPath();
  c.moveTo(190, 0);
  c.lineTo(450, 0);
  c.lineTo(436, 70);
  c.quadraticCurveTo(434, 78, 424, 78);
  c.lineTo(216, 78);
  c.quadraticCurveTo(206, 78, 204, 70);
  c.closePath();
  c.fillStyle = "#16191c";
  c.fill();
  c.strokeStyle = "rgb(255 255 255 / 0.5)";
  c.lineWidth = 3;
  c.stroke();
  c.fillStyle = "#ffffff";
  c.font = font(40);
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(fit(kind || "reward", 230), W / 2, 41);

  // The shield, outlined in the rarity's colour, the picture inside it.
  const shield = () => {
    c.beginPath();
    c.moveTo(128, 122);
    c.lineTo(512, 122);
    c.lineTo(540, 178);
    c.lineTo(598, 190);
    c.lineTo(598, 520);
    c.lineTo(320, 680);
    c.lineTo(42, 520);
    c.lineTo(42, 190);
    c.lineTo(100, 178);
    c.closePath();
  };
  shield();
  c.fillStyle = "#1b1e21";
  c.fill();
  c.save();
  shield();
  c.clip();
  const box = 330;
  const scale = Math.min(box / image.width, box / image.height);
  const w = image.width * scale,
    h = image.height * scale;
  c.drawImage(image, (W - w) / 2, 365 - h / 2, w, h);
  c.restore();
  shield();
  c.strokeStyle = color;
  c.lineWidth = 7;
  c.stroke();

  // The chevron under the shield.
  c.beginPath();
  c.moveTo(106, 576);
  c.lineTo(320, 700);
  c.lineTo(534, 576);
  c.lineTo(534, 604);
  c.lineTo(320, 728);
  c.lineTo(106, 604);
  c.closePath();
  c.fillStyle = color;
  c.fill();

  // The name at the bottom.
  c.fillStyle = "#ffffff";
  c.font = font(38);
  c.fillText(fit(name, 520), W / 2, 772);
  image.close();
  return textureOf(el);
}

function haloTexture(): THREE.CanvasTexture {
  const [el, c] = canvas(256, 320);
  c.shadowColor = "#fff";
  c.shadowBlur = 54;
  c.fillStyle = "#fff";
  for (let i = 0; i < 3; i++) {
    roundRect(c, 64, 80, 128, 160, 18);
    c.fill();
  }
  c.globalCompositeOperation = "destination-out";
  c.shadowBlur = 0;
  roundRect(c, 68, 84, 120, 152, 16);
  c.fill();
  return textureOf(el);
}

function spriteTexture(): THREE.CanvasTexture {
  const [el, c] = canvas(64, 64);
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.25, "rgba(255,255,255,.8)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  return textureOf(el);
}

function raysTexture(): THREE.CanvasTexture {
  const S = 512;
  const [el, c] = canvas(S, S);
  c.translate(S / 2, S / 2);
  for (let i = 0; i < 26; i++) {
    c.rotate((Math.PI * 2) / 26 + (Math.random() - 0.5) * 0.08);
    const g = c.createLinearGradient(0, 0, 0, -S / 2);
    g.addColorStop(0, "rgba(255,255,255,.9)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g;
    const w = 6 + Math.random() * 16;
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(-w, -S / 2);
    c.lineTo(w, -S / 2);
    c.fill();
  }
  c.setTransform(1, 0, 0, 1, 0, 0);
  const g = c.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(0.6, "rgba(0,0,0,0)");
  g.addColorStop(1, "rgba(0,0,0,1)");
  c.globalCompositeOperation = "destination-out";
  c.fillStyle = g;
  c.fillRect(0, 0, S, S);
  return textureOf(el);
}

export class CaseDrum {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(36, 2, 0.1, 100);
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly trails: AfterimagePass;
  private readonly time = { value: 0 };
  private readonly updates = new Set<Update>();
  private readonly cam = new THREE.Vector3(0, 0.4, 7.6);
  private readonly look = new THREE.Vector3(0, 0.05, 0);
  private readonly textures: THREE.Texture[] = [];
  private readonly tex: {
    halo: THREE.Texture;
    sprite: THREE.Texture;
    rays: THREE.Texture;
  };
  private readonly reel = new THREE.Group();
  private readonly marker = new THREE.Group();
  private readonly markerMat: THREE.MeshBasicMaterial;
  private readonly floor: THREE.ShaderMaterial;
  private readonly rays: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly sparks: Spark[] = [];
  private readonly sparkGeo = new THREE.BufferGeometry();
  private readonly sparkMax = 4000;
  private readonly flash: HTMLDivElement;
  private readonly observer: ResizeObserver;
  private readonly loader = new THREE.TextureLoader();
  private cards: Card[] = [];
  private offset = 0;
  private shake = 0;
  private bloomBase = 0.75;
  private drifting = true;
  private frame = 0;
  private last = performance.now();
  private disposed = false;

  constructor(private readonly host: HTMLElement) {
    // A see-through canvas: the darkened, blurred app shows behind the drum (the overlay draws that), and the light adds over it.
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    const el = this.renderer.domElement;
    el.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
    host.prepend(el);
    this.flash = document.createElement("div");
    this.flash.style.cssText = "position:absolute;inset:0;pointer-events:none;opacity:0;mix-blend-mode:screen";
    host.append(this.flash);

    this.scene.fog = new THREE.FogExp2(0x040605, 0.055);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.trails = new AfterimagePass(0);
    this.trails.enabled = false;
    this.composer.addPass(this.trails);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.75, 0.55, 0.62);
    this.composer.addPass(this.bloom);
    // The glow adds light but must not cover: its blur comes out opaque, which would black out the app behind the see-through canvas.
    const glow = this.bloom.blendMaterial;
    glow.blending = THREE.CustomBlending;
    glow.blendEquation = THREE.AddEquation;
    glow.blendSrc = THREE.OneFactor;
    glow.blendDst = THREE.OneFactor;
    glow.blendSrcAlpha = THREE.ZeroFactor;
    glow.blendDstAlpha = THREE.OneFactor;
    // The bloom pass draws the final picture to the screen with an opaque material, which would make the whole canvas solid.
    this.bloom.basic.transparent = true;
    this.bloom.basic.blending = THREE.NoBlending;

    this.tex = {
      halo: this.keep(haloTexture()),
      sprite: this.keep(spriteTexture()),
      rays: this.keep(raysTexture()),
    };

    this.floor = this.makeFloor();
    this.rays = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: this.tex.rays,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.rays.renderOrder = -1;
    this.scene.add(this.rays);
    this.updates.add((dt) => (this.rays.rotation.z += dt * 0.25));

    this.markerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(accent()).multiplyScalar(1.5),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.marker.add(new THREE.Mesh(new THREE.PlaneGeometry(0.03, 1.85), this.markerMat));
    for (const s of [1, -1]) {
      const tip = new THREE.Mesh(new THREE.CircleGeometry(0.09, 3), this.markerMat);
      tip.position.y = s * 0.97;
      tip.rotation.z = s > 0 ? -Math.PI / 2 : Math.PI / 2;
      this.marker.add(tip);
    }
    this.marker.position.set(0, 0, 0.9);
    this.scene.add(this.marker, this.reel);
    this.makeSparks();
    this.makeMotes();
    this.backdrop = new THREE.ShaderMaterial({
      uniforms: { c: { value: new THREE.Color(accent()) }, k: { value: 0 } },
      depthWrite: false,
      transparent: true,
      blending: THREE.AdditiveBlending,
      premultipliedAlpha: true,
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `uniform vec3 c; uniform float k; varying vec2 vUv; void main(){ float d=length((vUv-vec2(.5,.56))*vec2(1.6,1.)); vec3 g=c*exp(-d*d*14.)*.32*k; gl_FragColor=vec4(g,max(g.r,max(g.g,g.b))); }`,
    });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(60, 30), this.backdrop);
    back.position.set(0, 3, -14);
    back.renderOrder = -2;
    this.scene.add(back);
    this.listen();

    // Before the spin, the drum turns slowly by itself.
    this.updates.add((dt) => {
      if (!this.drifting || this.cards.length === 0) return;
      this.offset += dt * 0.25;
      this.layout();
    });

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
    this.frame = requestAnimationFrame(this.tick);
  }

  /** Puts the cards on the drum; the prize is at `winAt`. */
  setReel(items: DrumItem[], winAt: number): void {
    for (const card of this.cards) {
      this.reel.remove(card.group);
      card.group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(material)) material.forEach((m) => m.dispose());
        else material?.dispose();
      });
    }
    this.held = null;
    if (this.backdrop) this.backdrop.uniforms.k!.value = 0;
    this.renderer.domElement.style.cursor = "";
    this.cards = items.map((item) => this.makeCard(item));
    this.winAt = winAt;
    this.offset = SPACING * 2.6;
    this.drifting = true;
    this.layout();
  }

  private winAt = 0;

  /** The whole opening: the spin, the stop, and the prize coming out. Resolves when the prize is shown. */
  async spin(label: PrizeLabel): Promise<void> {
    const cards = this.cards;
    const prize = cards[this.winAt];
    if (!prize) return;
    this.drifting = false;
    drumSounds.whoosh(2.8, 4600, 0.25);
    const from = this.offset;
    const to = this.winAt * SPACING + (Math.random() - 0.5) * SPACING * 0.7;
    let last = Math.round(this.offset / SPACING);
    const green = new THREE.Color(accent()).multiplyScalar(1.5);
    await this.tween(SPIN_S, (k, dt) => {
      const prev = this.offset;
      this.offset = lerp(from, to, easeOut(k));
      this.layout();
      const speed = (this.offset - prev) / Math.max(dt, 0.001);
      const damp = Math.min(0.9, speed * 0.045);
      (this.trails.uniforms.damp as THREE.IUniform<number>).value = damp;
      this.trails.enabled = damp > 0.001;
      const index = Math.round(this.offset / SPACING);
      if (index !== last) {
        last = index;
        drumSounds.tick(cards[index]?.level ?? 0, k > 0.82 ? 1.3 : 0.75);
        this.markerMat.color.setRGB(2, 2, 2);
      }
      this.markerMat.color.lerp(green, 0.2);
    });
    (this.trails.uniforms.damp as THREE.IUniform<number>).value = 0;
    this.trails.enabled = false;
    const settle = this.offset;
    await this.tween(0.5, (k) => {
      this.offset = lerp(settle, this.winAt * SPACING, easeInOut(k));
      this.layout();
    });
    drumSounds.snap();
    await this.reveal(prize, label);
  }

  /** A box Kick gives no prize list for: the one card glides to the front and comes out, no spin. */
  async unveil(label: PrizeLabel): Promise<void> {
    const prize = this.cards[this.winAt];
    if (!prize) return;
    this.drifting = false;
    drumSounds.whoosh(0.9, 2200);
    const from = this.offset;
    await this.tween(0.9, (k) => {
      this.offset = lerp(from, this.winAt * SPACING, easeInOut(k));
      this.layout();
    });
    drumSounds.snap();
    await this.reveal(prize, label);
  }

  /** For reduced motion: no spin, the prize is simply there. */
  showPrize(label: PrizeLabel): void {
    const prize = this.cards[this.winAt];
    if (!prize) return;
    this.drifting = false;
    this.offset = this.winAt * SPACING;
    this.layout();
    for (const card of this.cards) if (card !== prize) this.setU(card, "dim", 0.93);
    this.marker.visible = false;
    prize.group.position.set(0, HELD_Y, 1.3);
    prize.group.rotation.set(0, 0, 0);
    prize.halo.material.opacity = 0.5;
    this.cam.set(0, 0.6, 6.7);
    this.look.set(0, 0.3, 0);
    this.backdrop.uniforms.c!.value.set(rarityColor(RARITIES[prize.level] ?? "common"));
    this.backdrop.uniforms.k!.value = 1;
    this.encase(prize, label, true);
    this.floor.uniforms.c!.value.set(rarityColor(RARITIES[prize.level] ?? "common"));
    this.hold(prize);
    drumSounds.chime(prize.level);
  }

  private async reveal(prize: Card, label: PrizeLabel): Promise<void> {
    const level = prize.level;
    const color = rarityColor(RARITIES[level] ?? "common");
    this.marker.visible = false;
    for (const card of this.cards) {
      if (card === prize) continue;
      const from = card.front.material.uniforms.dim!.value as number;
      void this.tween(0.6, (k) => this.setU(card, "dim", lerp(from, 0.93, k)));
    }
    this.floor.uniforms.c!.value.set(color);
    this.motes?.color.set(color).multiplyScalar(0.6);
    void this.tween(0.8, (k) => (this.floor.uniforms.k!.value = lerp(0.35, 0.6 + level * 0.1, k)));
    void this.tween(1.2, (k) => {
      const e = easeInOut(k);
      this.cam.set(0, lerp(0.4, 0.55, e), lerp(7.6, 6.1, e));
      this.look.set(0, lerp(0.05, 0.3, e), 0);
    });
    drumSounds.whoosh(0.8, 3000);
    const g = prize.group;
    await this.tween(0.55, (k) => {
      const e = easeOut(k, 3);
      g.position.set(0, 0.3 * e, 1.3 * e);
      g.scale.setScalar(1 + 0.12 * e);
      g.rotation.set(0, e * Math.PI, 0);
      prize.halo.material.opacity = e * 0.8;
      this.setU(prize, "glow", e * 0.3);
    });
    this.impact(new THREE.Vector3(0, 0.3, 1.3), color, level);
    await this.tween(0.9, (k) => {
      g.rotation.y = Math.PI + easeBack(k, 1.4) * Math.PI;
      this.setU(prize, "glow", lerp(0.3, 0.04, k));
      prize.halo.material.opacity = lerp(0.8, 0.35 + level * 0.06, k);
    });
    // Then it is sealed in its acrylic slab, which rises a little to make room for the label.
    this.encase(prize, label, false);
    void this.tween(0.9, (k) => {
      const e = easeInOut(k);
      g.position.y = lerp(0.3, HELD_Y, e);
      this.cam.set(0, lerp(0.55, 0.6, e), lerp(6.1, 6.7, e));
    });
    this.hold(prize);
  }

  /**
   * The acrylic slab around the prize, like a graded trading card: a clear block with bright edges and a sheen that moves as it turns,
   * the card in its upper part and the label (rarity, name, drop chance, serial) below. It turns with the card.
   */
  private encase(card: Card, label: PrizeLabel, instant: boolean): void {
    const color = rarityColor(label.rarity);
    const W = 1.24,
      H = 2.08,
      D = 0.09,
      centerY = -0.31;
    const acrylic = new THREE.ShaderMaterial({
      uniforms: { c: { value: new THREE.Color(color) }, o: { value: instant ? 1 : 0 }, time: this.time },
      transparent: true,
      depthWrite: false,
      vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying float vSide;
void main(){ vUv=uv; vSide=1.-abs(normal.z); vN=normalize(normalMatrix*normal); vec4 mv=modelViewMatrix*vec4(position,1.); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }`,
      // The big faces are clear with bright rims; the narrow sides are solid-looking acrylic, so seen edge-on it is a block.
      fragmentShader: `uniform vec3 c; uniform float o; uniform float time; varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying float vSide;
void main(){ float f=pow(1.-abs(dot(vN,vV)),2.2);
  float sheen=1.-smoothstep(0.,.08,abs(fract(vUv.x*.6-vUv.y*.5+dot(vN,vec3(.6,.2,0.))*.8-time*.05)-.5));
  vec3 col=vec3(1.)*(f*.9+sheen*.18)+c*f*.35;
  vec3 side=mix(vec3(.75,.85,.82),c,.35)*(.35+f*.6);
  col=mix(col,side,vSide);
  gl_FragColor=vec4(col,mix(.05+f*.8+sheen*.06,.55,vSide)*o); }`,
    });
    const slab = new THREE.Mesh(slabGeometry(W, H, D, 0.07), acrylic);
    slab.position.y = centerY;
    slab.renderOrder = 2;
    const tag = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 0.46),
      new THREE.MeshBasicMaterial({
        map: this.keep(labelTexture(label, color)),
        transparent: true,
        opacity: instant ? 1 : 0,
        depthWrite: false,
      }),
    );
    tag.position.set(0, -0.98, 0.02);
    tag.renderOrder = 1;
    // The same label on the back, so the slab reads from both sides.
    const backTag = new THREE.Mesh(
      tag.geometry,
      new THREE.MeshBasicMaterial({
        map: this.keep(labelTexture(null, color)),
        transparent: true,
        opacity: instant ? 1 : 0,
        depthWrite: false,
      }),
    );
    backTag.position.set(0, -0.98, -0.02);
    backTag.rotation.y = Math.PI;
    backTag.renderOrder = 1;
    const faceMaterial = new THREE.MeshBasicMaterial({
      map: this.glass(),
      transparent: true,
      opacity: instant ? 1 : 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const faces = [D / 2 + 0.002, -D / 2 - 0.002].map((z) => {
      const face = new THREE.Mesh(new THREE.PlaneGeometry(W, H), faceMaterial);
      face.position.set(0, centerY, z);
      face.renderOrder = 3;
      return face;
    });
    card.group.add(slab, tag, backTag, ...faces);
    if (instant) return;
    drumSounds.whoosh(0.5, 2200, 0.16);
    window.setTimeout(() => drumSounds.snap(), 380);
    void this.tween(0.6, (k) => {
      const e = easeOut(k, 3);
      slab.scale.setScalar(lerp(1.18, 1, e));
      acrylic.uniforms.o!.value = e;
      tag.material.opacity = e;
      backTag.material.opacity = e;
      faceMaterial.opacity = e;
      for (const face of faces) face.scale.setScalar(lerp(1.18, 1, e));
    });
    const level = rarityLevel(label.rarity);
    void this.tween(1.2, (k) => {
      this.backdrop.uniforms.c!.value.set(color);
      this.backdrop.uniforms.k!.value = easeInOut(k) * (0.7 + level * 0.06);
    });
  }

  // ---- turning the prize by hand ----
  private held: Card | null = null;
  private yaw = 0;
  private pitch = 0;
  private spinYaw = 0;
  private spinPitch = 0;
  private dragging = false;
  private touched = -10;
  private pointer: { x: number; y: number; t: number } | null = null;

  /**
   * After the reveal the prize floats and can be turned: dragged with the mouse (it keeps spinning with the throw), or pushed with the
   * arrow keys (nudge). Left alone for a few seconds it turns back to face you, swaying a little so the foil catches the light.
   */
  private hold(card: Card): void {
    this.held = card;
    this.yaw = 0;
    this.pitch = 0;
    this.renderer.domElement.style.cursor = "grab";
    this.updates.add((dt, t) => {
      if (this.held !== card) return;
      const g = card.group;
      if (!this.dragging) {
        this.yaw += this.spinYaw * dt;
        this.pitch += this.spinPitch * dt;
        const drag = Math.pow(0.08, dt);
        this.spinYaw *= drag;
        this.spinPitch *= drag;
        if (t - this.touched > 3) {
          const home = Math.round(this.yaw / (Math.PI * 2)) * Math.PI * 2 + Math.sin(t * 0.9) * 0.26;
          const k = 1 - Math.pow(0.25, dt);
          this.yaw = lerp(this.yaw, home, k);
          this.pitch = lerp(this.pitch, 0, k);
        }
      }
      this.pitch = Math.max(-0.7, Math.min(0.7, this.pitch));
      g.rotation.set(this.pitch, Math.PI * 2 + this.yaw, 0);
      g.position.y = HELD_Y + Math.sin(t * 1.6) * 0.035;
    });
  }

  /** A push from the keyboard: `dx` turns it sideways, `dy` tips it. */
  nudge(dx: number, dy: number): void {
    if (!this.held) return;
    this.spinYaw += dx * 6;
    this.spinPitch += dy * 2.5;
    this.touched = this.time.value;
  }

  private listen(): void {
    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", (e) => {
      if (!this.held) return;
      this.dragging = true;
      this.pointer = { x: e.clientX, y: e.clientY, t: performance.now() };
      this.spinYaw = this.spinPitch = 0;
      el.setPointerCapture(e.pointerId);
      el.style.cursor = "grabbing";
    });
    el.addEventListener("pointermove", (e) => {
      if (!this.dragging || !this.pointer) return;
      const now = performance.now(),
        dt = Math.max(1, now - this.pointer.t) / 1000;
      const dYaw = (e.clientX - this.pointer.x) * 0.011,
        dPitch = (e.clientY - this.pointer.y) * 0.008;
      this.yaw += dYaw;
      this.pitch += dPitch;
      this.spinYaw = dYaw / dt;
      this.spinPitch = dPitch / dt;
      this.pointer = { x: e.clientX, y: e.clientY, t: now };
      this.touched = this.time.value;
    });
    const release = () => {
      if (!this.dragging) return;
      this.dragging = false;
      // A throw keeps going; a slow let-go just stays.
      if (this.pointer && performance.now() - this.pointer.t > 80) this.spinYaw = this.spinPitch = 0;
      this.pointer = null;
      this.touched = this.time.value;
      el.style.cursor = "grab";
    };
    el.addEventListener("pointerup", release);
    el.addEventListener("pointercancel", release);
    document.addEventListener("visibilitychange", this.onVisibility);
  }

  private readonly onVisibility = () => {
    if (this.disposed) return;
    if (document.hidden) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    } else if (this.frame === 0) {
      this.last = performance.now();
      this.frame = requestAnimationFrame(this.tick);
    }
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.observer.disconnect();
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(material)) material.forEach((m) => m.dispose());
      else material?.dispose();
    });
    for (const t of this.textures) t.dispose();
    this.mirror?.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    this.flash.remove();
  }

  private keep<T extends THREE.Texture>(t: T): T {
    this.textures.push(t);
    return t;
  }

  private readonly tick = (now: number) => {
    this.frame = 0;
    if (this.disposed || document.hidden) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const t = now / 1000;
    this.time.value = t;
    for (const update of this.updates) update(dt, t);
    this.shake *= Math.pow(0.015, dt);
    const s = this.shake;
    this.camera.position.set(
      this.cam.x + (Math.random() - 0.5) * s,
      this.cam.y + (Math.random() - 0.5) * s,
      this.cam.z + (Math.random() - 0.5) * s * 0.5,
    );
    this.camera.lookAt(this.look);
    this.bloom.strength = lerp(this.bloom.strength, this.bloomBase, 1 - Math.pow(0.08, dt));
    this.composer.render(dt);
    this.frame = requestAnimationFrame(this.tick);
  };

  private resize(): void {
    const w = this.host.clientWidth,
      h = this.host.clientHeight;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    // A narrow window sees the drum from further back, so the prize still fits.
    this.camera.fov = w / h < 1.4 ? 44 : 36;
    this.camera.updateProjectionMatrix();
    const pts = this.sparkGeo.userData.material as THREE.ShaderMaterial | undefined;
    if (pts) pts.uniforms.scale!.value = h;
  }

  private tween(dur: number, fn: (k: number, dt: number) => void): Promise<void> {
    return new Promise((resolve) => {
      let t = 0;
      const update: Update = (dt) => {
        t += dt;
        const k = Math.min(1, t / dur);
        fn(k, dt);
        if (k >= 1) {
          this.updates.delete(update);
          resolve();
        }
      };
      this.updates.add(update);
    });
  }

  private layout(): void {
    this.cards.forEach((card, i) => {
      const x = i * SPACING - this.offset;
      const shown = Math.abs(x) < 8.5;
      card.group.visible = shown;
      if (!shown) return;
      card.group.position.set(x, 0, -CURVE * x * x);
      card.group.rotation.set(0, Math.atan(2 * CURVE * x), 0);
      this.setU(card, "dim", Math.min(0.85, Math.pow(Math.abs(x) / 5.5, 1.4)));
    });
  }

  private setU(card: Card, key: "dim" | "glow", value: number): void {
    card.front.material.uniforms[key]!.value = value;
    card.back.material.uniforms[key]!.value = value;
  }

  private makeCard(item: DrumItem): Card {
    const level = rarityLevel(item.rarity);
    const color = rarityColor(item.rarity);
    const material = (map: THREE.Texture, foil: number) =>
      new THREE.ShaderMaterial({
        uniforms: {
          map: { value: map },
          foil: { value: foil },
          time: this.time,
          dim: { value: 0 },
          glow: { value: 0 },
        },
        vertexShader: HOLO_VS,
        fragmentShader: HOLO_FS,
      });
    const placeholder = this.keep(placeholderTexture(color));
    const front = new THREE.Mesh(new THREE.PlaneGeometry(CARD_W, CARD_H), material(placeholder, FOIL[level] ?? 0));
    const back = new THREE.Mesh(new THREE.PlaneGeometry(CARD_W, CARD_H), material(this.back(color), 0.12));
    back.rotation.y = Math.PI;
    front.position.z = CARD_T / 2 + 0.001;
    back.position.z = -CARD_T / 2 - 0.001;
    const body = new THREE.Mesh(this.cardBody(), [
      new THREE.MeshBasicMaterial({ color: 0x0b0e0d }),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(0.55) }),
    ]);
    const halo = new THREE.Mesh(
      new THREE.PlaneGeometry(2.0, 2.4),
      new THREE.MeshBasicMaterial({
        map: this.tex.halo,
        color: new THREE.Color(color),
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        // Only from the front: from behind it would lie over the card's back.
      }),
    );
    halo.position.z = -0.015;
    const group = new THREE.Group();
    group.add(halo, body, front, back);
    this.reel.add(group);
    // The real card picture replaces the placeholder once it has loaded.
    if (item.image)
      void this.picture(item.image, color, item.kind ?? "", item.name ?? "")
        .then((texture) => {
          if (!this.disposed) front.material.uniforms.map!.value = texture;
        })
        .catch(() => undefined);
    return { group, front, back, halo, level };
  }

  private bodyGeo: THREE.ExtrudeGeometry | null = null;

  /** The card's block, shared by every card. */
  private cardBody(): THREE.ExtrudeGeometry {
    this.bodyGeo ??= slabGeometry(CARD_W - 0.01, CARD_H - 0.01, CARD_T, 0.045);
    return this.bodyGeo;
  }

  private glassTex: THREE.Texture | null = null;

  private glass(): THREE.Texture {
    this.glassTex ??= this.keep(glassTexture());
    return this.glassTex;
  }

  private readonly backs = new Map<string, THREE.Texture>();

  /** The card back for a rarity's colour, drawn once. */
  private back(color: string): THREE.Texture {
    let texture = this.backs.get(color);
    if (!texture) {
      texture = this.keep(backTexture(color));
      this.backs.set(color, texture);
    }
    return texture;
  }

  private readonly pictures = new Map<string, Promise<THREE.Texture>>();

  /**
   * A card picture as a texture, once per address (the same card is on the drum many times). Kick's card host sends no CORS headers,
   * which WebGL needs, so the native layer fetches the bytes and the picture is drawn from them.
   */
  private picture(url: string, color: string, kind: string, name: string): Promise<THREE.Texture> {
    // Kick's collectible cards come drawn as cards; an event prize (GTA VI, …) is a bare picture and gets a card drawn round it.
    const bare = !url.includes("/cards/");
    const key = bare ? `${url}|${color}|${kind}|${name}` : url;
    let pending = this.pictures.get(key);
    if (!pending) {
      pending = call<ArrayBuffer>("fetch_card_image", { url }).then(async (bytes) => {
        if (bare) return this.keep(framedTexture(await createImageBitmap(new Blob([bytes])), color, kind, name));
        const objectUrl = URL.createObjectURL(new Blob([bytes]));
        try {
          const texture = await this.loader.loadAsync(objectUrl);
          texture.anisotropy = 8;
          return this.keep(texture);
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      });
      this.pictures.set(key, pending);
    }
    return pending;
  }

  /** The floor: a dark, glossy stage that mirrors the cards softly, lit from below in the colour of the moment. */
  private makeFloor(): THREE.ShaderMaterial {
    const w = Math.max(256, Math.round(this.host.clientWidth * 0.5)),
      h = Math.max(256, Math.round(this.host.clientHeight * 0.5));
    const mirror = new Reflector(new THREE.PlaneGeometry(40, 40), {
      textureWidth: w,
      textureHeight: h,
      clipBias: 0.003,
      shader: {
        name: "GlossFloor",
        uniforms: {
          color: { value: null },
          tDiffuse: { value: null },
          textureMatrix: { value: null },
          c: { value: new THREE.Color(accent()) },
          k: { value: 0.35 },
        },
        vertexShader: `uniform mat4 textureMatrix; varying vec4 vUv; varying vec2 vPos;
void main(){ vUv=textureMatrix*vec4(position,1.); vPos=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: `uniform sampler2D tDiffuse; uniform vec3 c; uniform float k; varying vec4 vUv; varying vec2 vPos;
void main(){
  vec2 uv=vUv.xy/vUv.w; vec3 r=vec3(0.); float s=.0035;
  for(int x=-2;x<=2;x++) for(int y=-2;y<=2;y++) r+=texture2D(tDiffuse,uv+vec2(float(x),float(y))*s).rgb;
  r/=25.;
  float d=length(vPos); float fade=exp(-d*.13);
  vec3 col=r*.42*fade + c*(exp(-d*.5)*k*.55 + exp(-d*.12)*.025);
  float a=clamp(.5*exp(-d*.09) + max(col.r,max(col.g,col.b))*1.5, 0., 1.);
  gl_FragColor=vec4(col,a);
}`,
      },
    });
    const glass = mirror.material as THREE.ShaderMaterial;
    glass.transparent = true;
    glass.premultipliedAlpha = true;
    mirror.rotation.x = -Math.PI / 2;
    mirror.position.y = -1.2;
    this.scene.add(mirror);
    this.mirror = mirror;
    return mirror.material as THREE.ShaderMaterial;
  }

  private mirror: Reflector | null = null;
  private backdrop!: THREE.ShaderMaterial;

  /** Dust floating in the light, slowly. */
  private makeMotes(): void {
    const n = 260;
    const pos = new Float32Array(n * 3);
    const speed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 16;
      pos[i * 3 + 1] = -1 + Math.random() * 4.5;
      pos[i * 3 + 2] = -5 + Math.random() * 7;
      speed[i] = 0.05 + Math.random() * 0.15;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const material = new THREE.PointsMaterial({
      map: this.tex.sprite,
      size: 0.05,
      color: new THREE.Color(accent()).multiplyScalar(0.6),
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.motes = material;
    const points = new THREE.Points(geo, material);
    this.scene.add(points);
    this.updates.add((dt, t) => {
      for (let i = 0; i < n; i++) {
        pos[i * 3 + 1] = (pos[i * 3 + 1] ?? 0) + (speed[i] ?? 0) * dt;
        pos[i * 3] = (pos[i * 3] ?? 0) + Math.sin(t * 0.4 + i) * 0.002;
        if ((pos[i * 3 + 1] ?? 0) > 3.5) pos[i * 3 + 1] = -1.1;
      }
      (geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    });
  }

  private motes: THREE.PointsMaterial | null = null;

  private makeSparks(): void {
    const max = this.sparkMax;
    const geo = this.sparkGeo;
    const pos = new Float32Array(max * 3),
      col = new Float32Array(max * 3),
      size = new Float32Array(max),
      alpha = new Float32Array(max);
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("pcolor", new THREE.BufferAttribute(col, 3));
    geo.setAttribute("size", new THREE.BufferAttribute(size, 1));
    geo.setAttribute("alpha", new THREE.BufferAttribute(alpha, 1));
    const material = new THREE.ShaderMaterial({
      uniforms: {
        map: { value: this.tex.sprite },
        scale: { value: this.host.clientHeight || 600 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `attribute float size; attribute float alpha; attribute vec3 pcolor; uniform float scale; varying vec3 vC; varying float vA;
void main(){ vC=pcolor; vA=alpha; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=size*scale/-mv.z; gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `uniform sampler2D map; varying vec3 vC; varying float vA; void main(){ float a=texture2D(map,gl_PointCoord).a*vA; if(a<.01) discard; gl_FragColor=vec4(vC*1.25,a); }`,
    });
    geo.userData.material = material;
    const points = new THREE.Points(geo, material);
    points.frustumCulled = false;
    this.scene.add(points);
    this.updates.add((dt) => {
      const list = this.sparks;
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i] as Spark;
        p.life -= dt;
        if (p.life <= 0) {
          list.splice(i, 1);
          continue;
        }
        const drag = Math.pow(p.drag, dt * 60);
        p.vx *= drag;
        p.vy = p.vy * drag - p.grav * dt;
        p.vz *= drag;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
      }
      let n = 0;
      for (const p of list) {
        if (n >= max) break;
        pos[n * 3] = p.x;
        pos[n * 3 + 1] = p.y;
        pos[n * 3 + 2] = p.z;
        col[n * 3] = p.r;
        col[n * 3 + 1] = p.g;
        col[n * 3 + 2] = p.b;
        const k = p.life / p.max;
        size[n] = p.size * (0.4 + k * 0.8);
        alpha[n] = Math.min(1, k * 1.6);
        n++;
      }
      geo.setDrawRange(0, n);
      for (const name of ["position", "pcolor", "size", "alpha"]) (geo.attributes[name] as THREE.BufferAttribute).needsUpdate = true;
    });
  }

  private burst(
    o: THREE.Vector3,
    color: string,
    n: number,
    speed: number,
    opt: {
      rainbow?: boolean;
      size?: number;
      life?: number;
      grav?: number;
    } = {},
  ): void {
    const base = new THREE.Color(color);
    const life = opt.life ?? 1.6;
    for (let i = 0; i < n && this.sparks.length < this.sparkMax; i++) {
      const u = Math.random() * 2 - 1,
        th = Math.random() * Math.PI * 2,
        sq = Math.sqrt(1 - u * u);
      const v = speed * (0.25 + Math.pow(Math.random(), 0.6));
      const c = opt.rainbow ? new THREE.Color().setHSL(Math.random(), 1, 0.6) : base;
      this.sparks.push({
        x: o.x,
        y: o.y,
        z: o.z,
        vx: sq * Math.cos(th) * v,
        vy: u * v * 0.45 + 1.2,
        vz: sq * Math.sin(th) * v * 0.6,
        drag: 0.955,
        grav: opt.grav ?? 2.2,
        life: life * (0.5 + Math.random()),
        max: life * 1.5,
        size: (opt.size ?? 0.05) * (0.4 + Math.random()),
        r: c.r * (0.7 + Math.random() * 0.5),
        g: c.g * (0.7 + Math.random() * 0.5),
        b: c.b * (0.7 + Math.random() * 0.5),
      });
    }
  }

  private shockwave(pos: THREE.Vector3, color: string, size: number, dur = 1.1, delay = 0): void {
    window.setTimeout(() => {
      if (this.disposed) return;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.92, 1, 96),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(color).multiplyScalar(1.6),
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(pos.x, -1.19, pos.z);
      this.scene.add(ring);
      void this.tween(dur, (k) => {
        const s = 0.2 + size * easeOut(k, 3);
        ring.scale.set(s, s, s);
        ring.material.opacity = 1 - k;
      }).then(() => {
        this.scene.remove(ring);
        ring.geometry.dispose();
        ring.material.dispose();
      });
    }, delay);
  }

  private sphereWave(pos: THREE.Vector3, color: string, size: number): void {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 48, 24),
      new THREE.ShaderMaterial({
        uniforms: { c: { value: new THREE.Color(color) }, o: { value: 1 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: HOLO_VS,
        fragmentShader: `uniform vec3 c; uniform float o; varying vec3 vN; varying vec3 vV; void main(){ float f=pow(1.-abs(dot(vN,vV)),3.); gl_FragColor=vec4(c*2.,f*o); }`,
      }),
    );
    mesh.position.copy(pos);
    this.scene.add(mesh);
    void this.tween(0.9, (k) => {
      const s = 0.3 + size * easeOut(k, 3);
      mesh.scale.set(s, s, s);
      mesh.material.uniforms.o!.value = 1 - k;
    }).then(() => {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    });
  }

  private impact(pos: THREE.Vector3, color: string, level: number): void {
    this.shake = 0.14 + level * 0.06;
    this.bloom.strength = 1.1 + level * 0.18;
    this.flash.style.background = `radial-gradient(circle at 50% 48%, #fff, ${color} 40%, transparent 85%)`;
    this.flash.animate([{ opacity: 0.12 + level * 0.05 }, { opacity: 0 }], {
      duration: 900,
      easing: "cubic-bezier(.1,.6,.3,1)",
    });
    this.burst(pos, color, 300 + level * 220, 5 + level * 1.2, {
      rainbow: level === 5,
      size: 0.04,
      life: 1.7,
    });
    this.burst(pos, "#ffffff", 60 + level * 30, 3 + level, {
      size: 0.022,
      life: 1,
    });
    this.shockwave(pos, color, 6 + level);
    if (level >= 3) this.shockwave(pos, color, 9 + level, 1.4, 140);
    if (level >= 4) this.shockwave(pos, "#ffffff", 12, 1.6, 280);
    this.sphereWave(pos, color, 5 + level);
    if (level >= 4)
      window.setTimeout(
        () =>
          !this.disposed &&
          this.burst(pos, color, 600, 9, {
            rainbow: level === 5,
            size: 0.045,
            life: 2.2,
            grav: 0.8,
          }),
        420,
      );
    this.rays.material.color.set(color);
    this.rays.position.set(pos.x, pos.y, pos.z - 0.6);
    void this.tween(1.2, (k) => {
      const s = (2 + level * 1.1) * easeOut(k, 3) + 0.1;
      this.rays.scale.set(s, s, 1);
      this.rays.material.opacity = Math.min(1, k * 3) * (0.12 + level * 0.05);
    });
    drumSounds.impact(level);
    window.setTimeout(() => drumSounds.chime(level), 90);
  }
}
