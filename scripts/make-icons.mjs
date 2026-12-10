// Draws the TUMBO "T" mark as a vector and renders every icon the site and app need into public/.
// Run: node scripts/make-icons.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";
import opentype from "opentype.js";

const OUT = new URL("../public/", import.meta.url);
const font = opentype.parse(readFileSync(new URL("../node_modules/@fontsource/bricolage-grotesque/files/bricolage-grotesque-latin-800-normal.woff", import.meta.url)).buffer);

// ------------------------------------------------------------ the T, on a 100 x 100 grid
// Measured from the TUMBO logo: a magenta pill on top, and two ribbons that wrap round its ends, run
// under it (purple left, orange right) and turn down into the stem (blue left, green right), with thin
// white gaps between the pieces. Drawn round x = 50.1, then centred in the ring.
const BAR = { x0: 21, x1: 79.3, y0: 27, y1: 39.3 };
// The left ribbon. The right one is its mirror image.
const HALF = [
  "M21 33",
  "V45.6C21 50.2 23.8 53.4 28.4 53.4", // outer corner of the fold
  "H38.2V72",
  "C38.2 77.6 42.6 82.4 50.1 82.4", // the stem's rounded bottom, meeting the other half
  "C49 80.6 47.9 78.2 47.9 74.5", // inner edge, closing the gap at the bottom
  "V52.6C47.9 46.6 44.6 42.6 38.4 42.6", // inner corner under the bar
  "H28.6C27.3 42.6 26.3 41.4 26.3 39.3", // top of the fold, then up round the bar's end
  "V33Z",
].join("");
// Shapes, the T as a whole (for silhouettes), and the pieces with their colours.
const SIL = `M${BAR.x0 + 6.15} ${BAR.y0}H${BAR.x1 - 6.15}A6.15 6.15 0 0 1 ${BAR.x1} ${BAR.y0 + 6.15}V33H${BAR.x0}V${BAR.y0 + 6.15}A6.15 6.15 0 0 1 ${BAR.x0 + 6.15} ${BAR.y0}Z${HALF}`;
const MIRROR = "translate(100.2 0) scale(-1 1)";

let uid = 0;
function tMark() {
  const id = `t${uid++}`;
  return `
  <defs>
    <clipPath id="${id}l"><path d="${HALF}"/></clipPath>
    <clipPath id="${id}r"><path d="${HALF}" transform="${MIRROR}"/></clipPath>
    <linearGradient id="${id}bar" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#D3168F"/><stop offset="1" stop-color="#C0047F"/>
    </linearGradient>
    <linearGradient id="${id}sh" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#000" stop-opacity=".2"/><stop offset="1" stop-color="#000" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <g transform="translate(-0.1 -4.7)">
    <g clip-path="url(#${id}l)">
      <rect width="100" height="100" fill="#1673D2"/>
      <path d="M0 0H36.6C36.6 44 37.4 50 38.2 53.6V100H0Z" fill="#9238F0"/>
      <rect y="39.3" width="100" height="6" fill="url(#${id}sh)"/>
    </g>
    <g clip-path="url(#${id}r)">
      <rect width="100" height="100" fill="#F25A0A"/>
      <path d="M0 100V54.2C3.2 53.4 7 53.2 11 53.4H60V100Z" fill="#5A9E1F" transform="translate(40 0)"/>
      <rect y="39.3" width="100" height="6" fill="url(#${id}sh)"/>
    </g>
    <rect x="${BAR.x0}" y="${BAR.y0}" width="${BAR.x1 - BAR.x0}" height="${BAR.y1 - BAR.y0}" rx="6.15" fill="url(#${id}bar)"/>
  </g>`;
}

// A ring whose colour runs round the circle, like the logo's.
const STOPS = [[0, "#F06A1E"], [45, "#E0245E"], [95, "#B620E0"], [140, "#1E7FD6"], [185, "#2E9E44"], [230, "#1E7FD6"], [280, "#8A2EEB"], [325, "#C3048F"], [360, "#F06A1E"]];
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function colourAt(deg) {
  for (let i = 1; i < STOPS.length; i++) {
    const [a, ca] = STOPS[i - 1], [b, cb] = STOPS[i];
    if (deg <= b) {
      const t = (deg - a) / (b - a), x = hex(ca), y = hex(cb);
      return `rgb(${x.map((v, k) => Math.round(v + (y[k] - v) * t)).join(",")})`;
    }
  }
  return STOPS[0][1];
}
function ring(r = 42, w = 3.6) {
  const n = 120, out = [];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * 360, a1 = ((i + 1.6) / n) * 360; // a little overlap, no hairline gaps
    const p = (a) => [50 + r * Math.sin((a * Math.PI) / 180), 50 - r * Math.cos((a * Math.PI) / 180)];
    const [x0, y0] = p(a0), [x1, y1] = p(a1);
    out.push(`<path d="M${x0.toFixed(3)} ${y0.toFixed(3)}A${r} ${r} 0 0 1 ${x1.toFixed(3)} ${y1.toFixed(3)}" stroke="${colourAt((a0 + a1) / 2)}" stroke-width="${w}" fill="none"/>`);
  }
  return out.join("");
}

// "BETS" as outlines, slightly condensed like the header badge.
function word(text, size, spacing) {
  let x = 0;
  const paths = [];
  for (const ch of text) {
    const g = font.charToGlyph(ch);
    paths.push(g.getPath(x, 0, size).toPathData(2));
    x += (g.advanceWidth * size) / font.unitsPerEm + spacing;
  }
  return { d: paths.join(""), width: x - spacing };
}

function badge(cx, top, h) {
  const size = h * 0.62, sx = 0.86;
  const w = word("BETS", size, size * 0.06);
  const textW = w.width * sx, padX = h * 0.42, bw = textW + padX * 2;
  const x = cx - bw / 2, baseline = top + h / 2 + size * 0.35;
  return `
  <defs>
    <linearGradient id="bets" x1="0" y1="0.35" x2="1" y2="0.65">
      <stop offset="0" stop-color="#D6168B"/><stop offset=".22" stop-color="#B620E0"/><stop offset=".45" stop-color="#F07A1A"/>
      <stop offset=".58" stop-color="#FFC83D"/><stop offset=".74" stop-color="#2E9E44"/><stop offset="1" stop-color="#1E7FD6"/>
    </linearGradient>
  </defs>
  <rect x="${x - h * 0.08}" y="${top - h * 0.08}" width="${bw + h * 0.16}" height="${h * 1.16}" rx="${h * 0.3}" fill="#fff"/>
  <rect x="${x}" y="${top}" width="${bw}" height="${h}" rx="${h * 0.24}" fill="url(#bets)"/>
  <path transform="translate(${cx - textW / 2} ${baseline}) scale(${sx} 1)" d="${w.d}" fill="#fff"/>`;
}

// ------------------------------------------------------------ compositions
const mark = (x, y, s, ringW = 3.6) => `<g transform="translate(${x} ${y}) scale(${s})">${ring(42, ringW)}${tMark()}</g>`;

/** The app icon: the ringed T with the BETS badge tucked under it. `k` shrinks the art for safe zones. */
function appIcon({ size = 512, bg = "square", k = 1 } = {}) {
  const S = 512, c = S / 2;
  const m = 3.25 * k, markH = 100 * m;
  const badgeH = 86 * k, gap = -26 * k;
  const total = markH * 0.92 + gap + badgeH;
  const top = c - total / 2 - markH * 0.04;
  const back = bg === "rounded"
    ? `<rect x="16" y="16" width="480" height="480" rx="108" fill="#fff"/>`
    : `<rect width="512" height="512" fill="#fff"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${S} ${S}">
  <defs><radialGradient id="glow" cx=".5" cy=".95" r=".7"><stop offset="0" stop-color="#F1E6FB"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>
  ${back}
  ${bg === "rounded" ? `<rect x="16" y="16" width="480" height="480" rx="108" fill="url(#glow)"/>` : `<rect width="512" height="512" fill="url(#glow)"/>`}
  ${mark(c - markH / 2, top, m)}
  ${badge(c, top + markH * 0.92 + gap, badgeH)}
</svg>`;
}

const favicon = (ringW = 5.2) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${ring(42.5, ringW)}${tMark()}</svg>`;
// Small sizes: the T alone, bigger, so it stays readable at 16 px.
const tiny = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="19 19 62 62">${tMark()}</svg>`;
// Android's notification badge: a plain white silhouette.
const mono = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="12 12 76 76"><g transform="translate(-0.1 -4.7)" fill="#fff"><path d="${SIL}"/><path d="${HALF}" transform="${MIRROR}"/></g></svg>`;

function png(svg, width) {
  return new Resvg(svg, { fitTo: { mode: "width", value: width }, background: "rgba(0,0,0,0)" }).render().asPng();
}
function ico(images) {
  const head = Buffer.alloc(6 + images.length * 16);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const e = 6 + i * 16;
    head.writeUInt8(size >= 256 ? 0 : size, e); head.writeUInt8(size >= 256 ? 0 : size, e + 1);
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(data.length, e + 8); head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((i) => i.data)]);
}

const write = (name, data) => { writeFileSync(new URL(name, OUT), data); console.log(name); };

write("favicon.svg", favicon());
write("icon.svg", appIcon({ bg: "rounded" }));
write("favicon.ico", ico([
  { size: 16, data: png(tiny, 16) },
  { size: 32, data: png(favicon(6), 32) },
  { size: 48, data: png(favicon(), 48) },
]));
write("favicon-48.png", png(favicon(), 48));
write("favicon-96.png", png(favicon(), 96));
write("icon-192.png", png(appIcon({ bg: "rounded" }), 192));
write("icon-512.png", png(appIcon({ bg: "rounded" }), 512));
write("icon-maskable-512.png", png(appIcon({ bg: "square", k: 0.74 }), 512));
write("icon-maskable-192.png", png(appIcon({ bg: "square", k: 0.74 }), 192));
write("apple-touch-icon.png", png(appIcon({ bg: "square", k: 0.9 }), 180));
write("badge-96.png", png(mono, 96));
write("preview-icons.png", png(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="420" viewBox="0 0 1200 420"><rect width="1200" height="420" fill="#e9e7f3"/>
  <g transform="translate(20 20) scale(.75)">${appIcon({ bg: "rounded" }).replace(/^<svg[^>]*>|<\/svg>$/g, "")}</g>
  <g transform="translate(420 20)"><circle cx="190" cy="190" r="190" fill="#fff"/><g transform="scale(.742)">${appIcon({ bg: "square", k: 0.74 }).replace(/^<svg[^>]*>|<\/svg>$/g, "")}</g></g>
  <g transform="translate(840 40) scale(1.6)">${favicon().replace(/^<svg[^>]*>|<\/svg>$/g, "")}</g>
  <g transform="translate(860 320)"><rect width="300" height="64" rx="12" fill="#fff"/><g transform="translate(14 16) scale(.32)">${favicon().replace(/^<svg[^>]*>|<\/svg>$/g, "")}</g><text x="56" y="40" font-family="Arial" font-size="18" fill="#333">TUMBO Bets</text></g>
</svg>`, 1200));
