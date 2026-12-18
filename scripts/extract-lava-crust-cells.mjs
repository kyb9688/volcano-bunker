// 화산 지각 텍스처 전처리: 우측 하단 마크 제거 + 이미지 속 비정형 돌 하나하나를 다각형으로 추출.
//  입력: public/textures/lava_crust_albedo.png (심리스)
//  출력: public/textures/lava_crust_albedo_clean.png  (마크 제거)
//        src/Data/Configs/lava_crust_cells.json        (돌 템플릿: uvVertices·uvCenter·areaRatio·이웃)
//        scripts/debug_crust_polygons.png              (원본 + 청록 윤곽선 + 번호)
// 실행: node scripts/extract-lava-crust-cells.mjs
// 외부 라이브러리 없이 PNG 디코드/인코드(zlib)까지 직접 한다.
import { readFileSync, writeFileSync } from 'node:fs';
import { inflateSync, deflateSync } from 'node:zlib';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const IN = resolve(ROOT, 'public/textures/lava_crust_albedo.png');
const OUT_CLEAN = resolve(ROOT, 'public/textures/lava_crust_albedo_clean.png');
const OUT_JSON = resolve(ROOT, 'src/Data/Configs/lava_crust_cells.json');
const OUT_DEBUG = resolve(ROOT, 'scripts/debug_crust_polygons.png');

// ── 조정 값 ──
const P = {
  /** 분할 해상도 (원본을 정수 배로 줄인 한 변). */
  workSize: 500,
  /** 국소 평균 휘도 블러 반경 (분할 해상도 px). */
  localBlurRadius: 10,
  /** 국소 평균보다 이만큼(비율) 어두우면 틈새. */
  darkRatio: Number(process.env.DARK ?? 0.2),
  /** 적갈색 틈 흙: r − (g+b)/2 가 이 이상이고 휘도가 국소 평균 이하이면 틈새. */
  redExcess: Number(process.env.RED ?? 14),
  /** 틈새 마스크 팽창 (px) → 가는 다리 끊기. */
  crackDilate: Number(process.env.DIL ?? 1),
  /** 전체 면적의 이 비율 미만인 돌은 가장 많이 맞닿은 이웃 돌에 합친다. */
  minAreaRatio: 0.006,
  /** 씨앗: 틈새에서 이 거리(px, 4방향) 이상 떨어진 돌 속. */
  seedDistance: Number(process.env.SEED ?? 11),
  minVerts: 10,
  maxVerts: 22,
  /** 마크 탐지 영역 (우측 하단, 원본 px) 과 휘도 기준. */
  markSearch: 320,
  markLum: 118,
};

// ───────────── PNG ─────────────
function decodePng(buf) {
  let off = 8;
  let w = 0, h = 0, ct = 0, bd = 0;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4); bd = data[8]; ct = data[9];
      if (data[12] !== 0) throw new Error('인터레이스 PNG는 지원하지 않습니다');
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (bd !== 8 || (ct !== 2 && ct !== 6)) throw new Error(`8비트 RGB/RGBA만 지원 (bd ${bd}, ct ${ct})`);
  const bpp = ct === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const out = new Uint8Array(w * h * 3);
  const prev = new Uint8Array(stride);
  const cur = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      let v = row[i];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[i] = v & 255;
    }
    for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) out[(y * w + x) * 3 + k] = cur[x * bpp + k];
    prev.set(cur);
  }
  return { w, h, data: out };
}

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = -1;
  for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}

// ───────────── 1. 마크 제거 ─────────────
const src = decodePng(readFileSync(IN));
const W = src.w, H = src.h;
if (W !== H || W % P.workSize !== 0) throw new Error(`정사각형이고 ${P.workSize}의 배수여야 합니다 (${W}×${H})`);
const img = src.data;
const lumAt = (d, i) => 0.299 * d[i * 3] + 0.587 * d[i * 3 + 1] + 0.114 * d[i * 3 + 2];

function cloneBox(x0, y0, x1, y1, feather) {
  // 왼쪽으로 상자 폭 + 여유만큼 떨어진 현무암 영역을 복제해 덮고, 가장자리는 feather px로 섞는다
  // 후보 위치 중 상자 둘레(feather 띠)가 가장 비슷하고 내부가 고른(틈새 없는) 곳을 복제 원본으로 고른다
  const copy = img.slice();
  const px = (x, y) => (((y % H) + H) % H) * W + (((x % W) + W) % W);
  let best = Infinity, sxShift = 0, syShift = 0;
  for (let dy = -400; dy <= 400; dy += 20) for (let dx = -400; dx <= 400; dx += 20) {
    if (Math.abs(dx) < x1 - x0 + feather * 2 && Math.abs(dy) < y1 - y0 + feather * 2) continue;
    let score = 0;
    for (let y = y0 - feather; y < y1 + feather; y += 2) for (let x = x0 - feather; x < x1 + feather; x += 2) {
      const ring = x < x0 || x >= x1 || y < y0 || y >= y1;
      const a = px(x, y), b = px(x + dx, y + dy);
      if (ring) for (let k = 0; k < 3; k++) score += (copy[a * 3 + k] - copy[b * 3 + k]) ** 2;
      else score += Math.max(0, 70 - lumAt(copy, b)) ** 2 * 2; // 내부가 어두운 틈이면 벌점
    }
    if (score < best) { best = score; sxShift = dx; syShift = dy; }
  }
  for (let y = y0 - feather; y < y1 + feather; y++) {
    for (let x = x0 - feather; x < x1 + feather; x++) {
      const xx = ((x % W) + W) % W, yy = ((y % H) + H) % H;
      const dx = Math.max(x0 - x, x - (x1 - 1), 0), dy = Math.max(y0 - y, y - (y1 - 1), 0);
      const t = Math.max(0, 1 - Math.max(dx, dy) / feather);
      if (t <= 0) continue;
      const b = px(x + sxShift, y + syShift);
      for (let k = 0; k < 3; k++) img[(yy * W + xx) * 3 + k] = Math.round(copy[(yy * W + xx) * 3 + k] * (1 - t) + copy[b * 3 + k] * t);
    }
  }
}
// 가장 밝은 무채색 점을 찾고, 그 주변 60px 안의 밝은 무채색 픽셀만 마크로 본다 (돌 하이라이트 제외)
let peak = -1, px0 = 0, py0 = 0;
for (let y = H - P.markSearch; y < H; y++) for (let x = W - P.markSearch; x < W; x++) {
  const i = y * W + x;
  const sat = Math.max(img[i * 3], img[i * 3 + 1], img[i * 3 + 2]) - Math.min(img[i * 3], img[i * 3 + 1], img[i * 3 + 2]);
  const l = lumAt(img, i);
  if (sat < 30 && l > peak) { peak = l; px0 = x; py0 = y; }
}
let mx0 = W, my0 = H, mx1 = -1, my1 = -1, markPx = 0;
for (let y = py0 - 60; y < Math.min(H, py0 + 60); y++) for (let x = px0 - 60; x < Math.min(W, px0 + 60); x++) {
  const i = y * W + x;
  const sat = Math.max(img[i * 3], img[i * 3 + 1], img[i * 3 + 2]) - Math.min(img[i * 3], img[i * 3 + 1], img[i * 3 + 2]);
  if (lumAt(img, i) > P.markLum && sat < 30) {
    markPx++;
    mx0 = Math.min(mx0, x); my0 = Math.min(my0, y); mx1 = Math.max(mx1, x + 1); my1 = Math.max(my1, y + 1);
  }
}
if (markPx > 20) cloneBox(mx0 - 10, my0 - 10, mx1 + 10, my1 + 10, 14);
cloneBox(W - 64, H - 64, W, H, 12); // 명세: 우측 하단 64×64 구석도 덮는다
writeFileSync(OUT_CLEAN, encodePng(W, H, img));
console.log(`[mark] 탐지 픽셀 ${markPx}, 상자 (${mx0},${my0})~(${mx1},${my1}) → 복제·블렌드`);

// ───────────── 2. 분할 ─────────────
const S = P.workSize, F = W / S, N = S * S;
const L = new Float32Array(N), RED = new Float32Array(N);
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  let r = 0, g = 0, b = 0;
  for (let j = 0; j < F; j++) for (let i = 0; i < F; i++) {
    const k = ((y * F + j) * W + x * F + i) * 3;
    r += img[k]; g += img[k + 1]; b += img[k + 2];
  }
  r /= F * F; g /= F * F; b /= F * F;
  L[y * S + x] = 0.299 * r + 0.587 * g + 0.114 * b;
  RED[y * S + x] = r - (g + b) / 2;
}
const wrap = (v) => ((v % S) + S) % S;
function boxBlur(a, r) {
  const t = new Float32Array(N), o = new Float32Array(N);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { let s = 0; for (let k = -r; k <= r; k++) s += a[y * S + wrap(x + k)]; t[y * S + x] = s / (2 * r + 1); }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { let s = 0; for (let k = -r; k <= r; k++) s += t[wrap(y + k) * S + x]; o[y * S + x] = s / (2 * r + 1); }
  return o;
}
const Ls = boxBlur(L, 1);
const Lm = boxBlur(boxBlur(L, P.localBlurRadius), P.localBlurRadius);
let crack = new Uint8Array(N);
for (let i = 0; i < N; i++) {
  const dark = (Lm[i] - Ls[i]) / Math.max(1, Lm[i]);
  crack[i] = dark > P.darkRatio || (RED[i] > P.redExcess && Ls[i] < Lm[i] * 1.02) ? 1 : 0;
}
function morph(m, r, dilate) {
  const o = new Uint8Array(N);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let v = dilate ? 0 : 1;
    for (let j = -r; j <= r && v === (dilate ? 0 : 1); j++) for (let i = -r; i <= r; i++) {
      if (i * i + j * j > r * r) continue;
      const q = m[wrap(y + j) * S + wrap(x + i)];
      if (dilate && q) { v = 1; break; }
      if (!dilate && !q) { v = 0; break; }
    }
    o[y * S + x] = v;
  }
  return o;
}
// 잡티 제거(열림) 후 팽창 → 가는 다리 끊기
crack = morph(morph(crack, 1, false), 1, true);
if (P.crackDilate > 0) crack = morph(crack, P.crackDilate, true);

// 마커 기반 워터셰드: 틈새에서 멀리 떨어진 돌 속(거리 ≥ seedDistance)을 씨앗으로, 틈새 세기가 낮은 순서로 물을 채운다
const nb = (i) => { const x = i % S, y = (i / S) | 0; return [y * S + wrap(x + 1), y * S + wrap(x - 1), wrap(y + 1) * S + x, wrap(y - 1) * S + x]; };
const queue = new Int32Array(N);
const dist = new Int32Array(N).fill(-1);
{
  let qh = 0, qt = 0;
  for (let i = 0; i < N; i++) if (crack[i]) { dist[i] = 0; queue[qt++] = i; }
  while (qh < qt) { const i = queue[qh++]; for (const j of nb(i)) if (dist[j] < 0) { dist[j] = dist[i] + 1; queue[qt++] = j; } }
}
const label = new Int32Array(N).fill(-1);
let nLabels = 0;
for (let s0 = 0; s0 < N; s0++) {
  if (dist[s0] < P.seedDistance || label[s0] >= 0) continue;
  let qh = 0, qt = 0;
  queue[qt++] = s0; label[s0] = nLabels;
  while (qh < qt) { const i = queue[qh++]; for (const j of nb(i)) if (dist[j] >= P.seedDistance && label[j] < 0) { label[j] = nLabels; queue[qt++] = j; } }
  nLabels++;
}
// 고도 = 틈새 세기 (어두움 + 적갈색), 0~255
const elev = new Uint8Array(N);
for (let i = 0; i < N; i++) {
  const dark = Math.max(0, (Lm[i] - Ls[i]) / Math.max(1, Lm[i]));
  elev[i] = Math.min(255, Math.round(dark * 420 + Math.max(0, RED[i] - 4) * 3 + (crack[i] ? 40 : 0)));
}
{
  const buckets = Array.from({ length: 256 }, () => []);
  for (let i = 0; i < N; i++) if (label[i] >= 0) for (const j of nb(i)) if (label[j] < 0) buckets[elev[j]].push(j);
  for (let lv = 0; lv < 256; lv++) {
    const bk = buckets[lv];
    while (bk.length) {
      const i = bk.pop();
      if (label[i] >= 0) continue;
      let lab = -1;
      for (const j of nb(i)) if (label[j] >= 0) { lab = label[j]; break; }
      if (lab < 0) continue;
      label[i] = lab;
      for (const j of nb(i)) if (label[j] < 0) buckets[Math.max(lv, elev[j])].push(j);
    }
  }
}
// 작은 영역 병합 (가장 많이 맞닿은 이웃으로), 반복
for (let pass = 0; pass < 5000; pass++) {
  const area = new Map();
  for (let i = 0; i < N; i++) area.set(label[i], (area.get(label[i]) ?? 0) + 1);
  const small = [...area].filter(([, a]) => a < P.minAreaRatio * N).sort((a, b) => a[1] - b[1]);
  if (small.length === 0) break;
  const [id] = small[0];
  const touch = new Map();
  for (let i = 0; i < N; i++) if (label[i] === id) for (const j of nb(i)) if (label[j] !== id) touch.set(label[j], (touch.get(label[j]) ?? 0) + 1);
  const target = [...touch].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (target === undefined) break;
  for (let i = 0; i < N; i++) if (label[i] === id) label[i] = target;
}
const ids = [...new Set(label)];
const remap = new Map(ids.map((id, k) => [id, k]));
for (let i = 0; i < N; i++) label[i] = remap.get(label[i]);
const K = ids.length;

// ───────────── 3. 외곽선 ─────────────
// 영역마다 펼친 좌표: 한 픽셀에서 BFS, 이웃으로 갈 때 ±1 (토로이달 경계를 넘으면 S 밖 좌표가 된다)
const ux = new Int32Array(N), uy = new Int32Array(N);
const seen = new Uint8Array(N);
const templates = [];
for (let id = 0; id < K; id++) {
  const start = label.indexOf(id);
  let qh = 0, qt = 0;
  queue[qt++] = start; seen[start] = 1; ux[start] = start % S; uy[start] = (start / S) | 0;
  const pix = [];
  while (qh < qt) {
    const i = queue[qh++]; pix.push(i);
    const x = i % S, y = (i / S) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const j = wrap(y + dy) * S + wrap(x + dx);
      if (label[j] === id && !seen[j]) { seen[j] = 1; ux[j] = ux[i] + dx; uy[j] = uy[i] + dy; queue[qt++] = j; }
    }
  }
  // 경계 변 모으기 (픽셀 사각형의 바깥 변, 영역을 왼쪽에 두는 방향 = 이미지 좌표에서 시계 방향 고리)
  const inSet = new Set(pix.map((i) => `${ux[i]},${uy[i]}`));
  const edges = new Map();
  const addEdge = (ax, ay, bx, by) => edges.set(`${ax},${ay}`, [...(edges.get(`${ax},${ay}`) ?? []), [bx, by]]);
  for (const i of pix) {
    const x = ux[i], y = uy[i];
    if (!inSet.has(`${x},${y - 1}`)) addEdge(x, y, x + 1, y);
    if (!inSet.has(`${x + 1},${y}`)) addEdge(x + 1, y, x + 1, y + 1);
    if (!inSet.has(`${x},${y + 1}`)) addEdge(x + 1, y + 1, x, y + 1);
    if (!inSet.has(`${x - 1},${y}`)) addEdge(x, y + 1, x, y);
  }
  // 고리 잇기 → 가장 긴 고리 = 바깥 윤곽
  let best = [];
  while (edges.size) {
    const [k0] = edges.keys();
    const loop = [];
    let k = k0;
    for (let guard = 0; guard < 1e6; guard++) {
      const list = edges.get(k);
      if (!list) break;
      const [bx, by] = list.shift();
      if (list.length === 0) edges.delete(k);
      loop.push(k.split(',').map(Number));
      k = `${bx},${by}`;
      if (k === k0) break;
    }
    if (loop.length > best.length) best = loop;
  }
  // 계단형 픽셀 윤곽을 이동 평균(창 7)으로 다듬어 톱니 꼭짓점을 없앤다
  {
    const n = best.length, sm = [];
    for (let i = 0; i < n; i++) {
      let x = 0, y = 0;
      for (let k = -3; k <= 3; k++) { const p = best[(i + k + n) % n]; x += p[0]; y += p[1]; }
      sm.push([x / 7, y / 7]);
    }
    best = sm;
  }
  // Douglas–Peucker (닫힌 고리) → 꼭짓점 10~22개
  const simplify = (pts0, eps) => {
    const pts = [...pts0, pts0[0]];
    const dp = (a, b, out) => {
      let md = 0, mi = -1;
      const [ax, ay] = pts[a], [bx, by] = pts[b];
      const len = Math.hypot(bx - ax, by - ay) || 1;
      for (let i = a + 1; i < b; i++) {
        const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / len;
        if (d > md) { md = d; mi = i; }
      }
      if (md > eps) { dp(a, mi, out); dp(mi, b, out); } else out.push(pts[a]);
    };
    // 시작점과 가장 먼 점으로 둘로 나눠 처리
    let far = 0, fd = 0;
    for (let i = 0; i < pts0.length; i++) { const d = Math.hypot(pts0[i][0] - pts0[0][0], pts0[i][1] - pts0[0][1]); if (d > fd) { fd = d; far = i; } }
    const out = [];
    dp(0, far, out);
    dp(far, pts.length - 1, out);
    return out;
  };
  let eps = 1.2, poly = simplify(best, eps);
  for (let it = 0; it < 60 && poly.length > P.maxVerts; it++) poly = simplify(best, (eps *= 1.15));
  for (let it = 0; it < 60 && poly.length < P.minVerts && eps > 0.05; it++) poly = simplify(best, (eps *= 0.8));
  // 넓이 무게중심
  let A = 0, cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length];
    const c = x0 * y1 - x1 * y0;
    A += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
  }
  A /= 2; cx /= 6 * A; cy /= 6 * A;
  // 중심이 [0, S) 안에 오도록 정수 패치만큼 옮긴다
  const ox = Math.floor(cx / S) * S, oy = Math.floor(cy / S) * S;
  for (const i of pix) { ux[i] -= ox; uy[i] -= oy; }
  const uv = poly.map(([x, y]) => [+((x - ox) / S).toFixed(5), +(1 - (y - oy) / S).toFixed(5)]);
  // uv 공간(v 위쪽)에서 반시계가 되도록 (이미지 y 아래쪽 시계 고리 → v 뒤집으면 반시계)
  let su = 0;
  for (let i = 0; i < uv.length; i++) { const [a, b] = uv[i], [c, d] = uv[(i + 1) % uv.length]; su += a * d - c * b; }
  if (su < 0) uv.reverse();
  templates.push({ cellTemplateId: `LC_${String(id).padStart(2, '0')}`, uvVertices: uv, uvCenter: [+((cx - ox) / S).toFixed(5), +(1 - (cy - oy) / S).toFixed(5)], areaRatio: +(pix.length / N).toFixed(5), neighbors: [], _pix: pix });
}

// 이웃 (템플릿 id + 패치 오프셋 [du, dv])
for (let id = 0; id < K; id++) {
  const set = new Set();
  for (const i of templates[id]._pix) {
    const x = i % S, y = (i / S) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const j = wrap(y + dy) * S + wrap(x + dx);
      const other = label[j];
      if (other === id) continue;
      // 이웃 픽셀의 (이 돌 기준) 펼친 좌표 − 그 돌 기준 펼친 좌표 = 패치 오프셋 × S
      const du = Math.round((ux[i] + dx - ux[j]) / S), dv = -Math.round((uy[i] + dy - uy[j]) / S);
      set.add(`${other},${du},${dv}`);
    }
  }
  templates[id].neighbors = [...set].map((s) => s.split(',').map(Number)).map(([t, du, dv]) => [templates[t].cellTemplateId, du, dv]);
}

// ───────────── 3-2. 돌 1개 → 하위 조각 3~4개 (Sub-Shards) ─────────────
// 돌 중심 부근의 허브에서 지터링된 방사형 절단선 3~4개로 섹터를 나누고, 섹터(볼록 쐐기)마다
// Sutherland–Hodgman으로 돌 다각형을 잘라 빈틈없이 맞물리는 조각을 만든다.
// outwardDir = 돌 중심 → 조각 중심 (로컬 [dx, dz], z = −v), tiltAxis = outwardDir에 수직(바깥 모서리가 들리는 쪽) + 지터.
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const polyArea = (pts) => { let a = 0; for (let i = 0; i < pts.length; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length]; a += x0 * y1 - x1 * y0; } return a / 2; };
const polyCentroid = (pts) => {
  let A = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length]; const c = x0 * y1 - x1 * y0; A += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c; }
  return Math.abs(A) < 1e-12 ? pts[0] : [cx / (3 * A), cy / (3 * A)];
};
const inPoly = (x, y, pts) => { let s = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) s = !s; } return s; };
/** 반평면 f(p) = sx·(p − h) × d ≥ 0 으로 자르기. */
function clipHalf(pts, hx, hy, dx, dy, sign) {
  const f = ([x, y]) => sign * (dx * (y - hy) - dy * (x - hx));
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const fa = f(a), fb = f(b);
    if (fa >= 0) out.push(a);
    if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  // 거의 겹친 꼭짓점 정리
  return out.filter((p, i) => Math.hypot(p[0] - out[(i + 1) % out.length][0], p[1] - out[(i + 1) % out.length][1]) > 1e-5);
}
const SHARD = { minShare: 0.12, jitter: 0.22, hubOffset: 0.12, tiltJitterRad: 0.44 };
for (const [id, t] of templates.entries()) {
  const rng = mulberry32(9001 + id * 7919);
  const poly = t.uvVertices;
  const [cu, cv] = t.uvCenter;
  const area = Math.abs(polyArea(poly));
  let inner = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
    const ex = bx - ax, ey = by - ay;
    const s = Math.max(0, Math.min(1, ((cu - ax) * ex + (cv - ay) * ey) / Math.max(1e-12, ex * ex + ey * ey)));
    inner = Math.min(inner, Math.hypot(ax + ex * s - cu, ay + ey * s - cv));
  }
  let best = null;
  for (let attempt = 0; attempt < 40 && !best; attempt++) {
    const k = t.areaRatio > 0.022 ? (rng() < 0.75 ? 4 : 3) : rng() < 0.3 ? 4 : 3;
    const nominal = (Math.PI * 2) / k;
    const base = rng() * Math.PI * 2;
    const angles = Array.from({ length: k }, (_, i) => base + i * nominal + (rng() * 2 - 1) * SHARD.jitter * nominal);
    const ha = rng() * Math.PI * 2, hr = rng() * SHARD.hubOffset * inner;
    let hx = cu + Math.cos(ha) * hr, hy = cv + Math.sin(ha) * hr;
    if (!inPoly(hx, hy, poly)) { hx = cu; hy = cv; }
    const shards = [];
    for (let i = 0; i < k; i++) {
      const a0 = angles[i], a1 = angles[(i + 1) % k];
      let piece = clipHalf(poly, hx, hy, Math.cos(a0), Math.sin(a0), 1);
      if (piece.length >= 3) piece = clipHalf(piece, hx, hy, Math.cos(a1), Math.sin(a1), -1);
      if (piece.length < 3) break;
      shards.push(piece);
    }
    if (shards.length !== k) continue;
    const areas = shards.map((s) => Math.abs(polyArea(s)));
    const total = areas.reduce((a, b) => a + b, 0);
    if (Math.abs(total - area) > area * 0.01) continue;
    if (Math.min(...areas) < area * SHARD.minShare) continue;
    // 오목한 돌을 볼록 쐐기로 자르면 돌 밖을 지나는 다리 변이 생길 수 있다 → 모든 변의 중점이 돌 안(또는 윤곽 위)이어야 한다
    const onEdge = (x, y) => {
      for (let i = 0; i < poly.length; i++) {
        const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
        const ex = bx - ax, ey = by - ay;
        const s = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / Math.max(1e-12, ex * ex + ey * ey)));
        if (Math.hypot(ax + ex * s - x, ay + ey * s - y) < 2e-4) return true;
      }
      return false;
    };
    const bridged = shards.some((s) => s.some((a, i) => {
      const b = s[(i + 1) % s.length];
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      return !inPoly(mx, my, poly) && !onEdge(mx, my);
    }));
    if (bridged) continue;
    best = { shards, hub: [hx, hy] };
  }
  if (!best) throw new Error(`${t.cellTemplateId}: 하위 조각 분할 실패`);
  t._hub = best.hub;
  t.subShards = best.shards.map((pts, shardIndex) => {
    const [sx, sy] = polyCentroid(pts);
    // uv(v 위쪽) → 로컬 (x, z = −v)
    let dx = sx - cu, dz = -(sy - cv);
    const len = Math.hypot(dx, dz) || 1;
    dx /= len; dz /= len;
    // 바깥 모서리가 들리는 축 (축 × 바깥 방향의 y > 0) 에서 ±25° 흔든다
    const ta = Math.atan2(dx, -dz) + (rng() * 2 - 1) * SHARD.tiltJitterRad;
    return {
      shardIndex,
      uvVertices: pts.map(([u, v]) => [+u.toFixed(5), +v.toFixed(5)]),
      uvCenter: [+sx.toFixed(5), +sy.toFixed(5)],
      outwardDir: [+dx.toFixed(4), +dz.toFixed(4)],
      tiltAxis: [+Math.cos(ta).toFixed(4), +Math.sin(ta).toFixed(4)],
    };
  });
}

const json = {
  source: 'public/textures/lava_crust_albedo_clean.png',
  generatedBy: 'scripts/extract-lava-crust-cells.mjs',
  textureSizePx: W,
  params: { workSize: S, darkRatio: P.darkRatio, redExcess: P.redExcess, crackDilate: P.crackDilate, minAreaRatio: P.minAreaRatio },
  cells: templates.map(({ _pix, _hub, ...t }) => t),
};
writeFileSync(OUT_JSON, JSON.stringify(json, null, 1) + '\n');

// ───────────── 4. 디버그 이미지 ─────────────
const dbg = img.slice(); // 마크를 지운 클린 이미지 위에 그린다 (우측 하단 마크 제거 확인용)
const put = (x, y, r, g, b) => { x = ((Math.round(x) % W) + W) % W; y = ((Math.round(y) % H) + H) % H; const k = (y * W + x) * 3; dbg[k] = r; dbg[k + 1] = g; dbg[k + 2] = b; };
const line = (x0, y0, x1, y1, r, g, b, t = 2) => {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
  for (let s = 0; s <= n; s++) { const x = x0 + ((x1 - x0) * s) / n, y = y0 + ((y1 - y0) * s) / n; for (let j = -t; j <= t; j++) for (let i = -t; i <= t; i++) put(x + i, y + j, r, g, b); }
};
const FONT = ['111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001', '111100111001111', '111100111101111', '111001001001001', '111101111101111', '111101111001111'];
const text = (s, x, y, sc) => {
  [...s].forEach((ch, n) => {
    const g = FONT[+ch];
    for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) if (g[j * 3 + i] === '1') for (let b = 0; b < sc; b++) for (let a = 0; a < sc; a++) put(x + (n * 4 + i) * sc + a, y + j * sc + b, 255, 255, 80);
  });
};
// 하위 조각 분할선: 조각 변 중 바깥 윤곽 위에 있지 않은 변(= 절단선)을 노란 점선으로
const distToPoly = (x, y, pts) => {
  let d = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
    const ex = bx - ax, ey = by - ay;
    const s = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / Math.max(1e-12, ex * ex + ey * ey)));
    d = Math.min(d, Math.hypot(ax + ex * s - x, ay + ey * s - y));
  }
  return d;
};
// 점선 위상 = 허브(절단선이 모두 지나는 점)로부터의 거리 → 같은 절단선을 두 번 그려도 점선이 겹친다
const dashed = (x0, y0, x1, y1, hx, hy) => {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
  for (let s = 0; s <= n; s++) {
    const x = x0 + ((x1 - x0) * s) / n, y = y0 + ((y1 - y0) * s) / n;
    if (Math.floor(Math.hypot(x - hx, y - hy) / 14) % 2 === 1) continue;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) put(x + i, y + j, 255, 214, 0);
  }
};
let cutEdges = 0;
for (const t of templates) {
  const drawn = new Set(); // 이웃 조각이 같은 절단 변을 공유하므로 한 번만 (점선 위상이 겹쳐 실선처럼 보이지 않게)
  for (const sh of t.subShards) {
    const p = sh.uvVertices;
    for (let i = 0; i < p.length; i++) {
      let a = p[i], b = p[(i + 1) % p.length];
      if (distToPoly((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, t.uvVertices) < 2e-4) continue;
      if (a[0] > b[0] || (a[0] === b[0] && a[1] > b[1])) [a, b] = [b, a];
      const key = `${a[0].toFixed(4)},${a[1].toFixed(4)},${b[0].toFixed(4)},${b[1].toFixed(4)}`;
      if (drawn.has(key)) continue;
      drawn.add(key);
      dashed(a[0] * W, (1 - a[1]) * H, b[0] * W, (1 - b[1]) * H, t._hub[0] * W, (1 - t._hub[1]) * H);
      cutEdges++;
    }
  }
}
for (const [n, t] of templates.entries()) {
  // 펼친 좌표 그대로 그리고 토로이달로 감싸 찍는다
  const pts = t.uvVertices.map(([u, v]) => [u * W, (1 - v) * H]);
  for (let i = 0; i < pts.length; i++) line(pts[i][0], pts[i][1], pts[(i + 1) % pts.length][0], pts[(i + 1) % pts.length][1], 0, 229, 255);
  for (const p of pts) for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) put(p[0] + i, p[1] + j, 255, 255, 255);
  text(String(n), t.uvCenter[0] * W - 12, (1 - t.uvCenter[1]) * H - 15, 6);
}
writeFileSync(OUT_DEBUG, encodePng(W, H, dbg));
const vc = templates.map((t) => t.uvVertices.length);
const diam = templates.map((t) => 2 * Math.sqrt((t.areaRatio * 3.2 * 3.2) / Math.PI));
const shardCounts = templates.map((t) => t.subShards.length);
console.log(`[shards] 하위 조각 ${shardCounts.reduce((a, b) => a + b, 0)}개 (돌당 3개 ${shardCounts.filter((c) => c === 3).length} · 4개 ${shardCounts.filter((c) => c === 4).length}) · 절단 변 ${cutEdges}`);
console.log(`[cells] 돌 ${K}개 · 꼭짓점 ${Math.min(...vc)}~${Math.max(...vc)} · 지름(3.2m 패치) ${Math.min(...diam).toFixed(2)}~${Math.max(...diam).toFixed(2)}m 평균 ${(diam.reduce((a, b) => a + b) / K).toFixed(2)}m`);
