// 離線產生 geo.data.json：把 Natural Earth 1:10m「Admin 1 – States, Provinces」的日本 47 縣簡化後存成緊湊 JSON。
// 用法：node build-geo.mjs <ne_10m_admin_1_states_provinces.geojson> <輸出 geo.data.json>
// 來源與授權見 docs/geomap.md（Natural Earth 是公有領域）。執行時不連外部，這支腳本只在更新資料時手動跑。
import fs from "node:fs";

const [inFile, outFile] = process.argv.slice(2);
if (!inFile || !outFile) throw new Error("用法：node build-geo.mjs <input.geojson> <output.json>");
const g = JSON.parse(fs.readFileSync(inFile, "utf8"));

// ISO 3166-2:JP 編號（＝ JIS X 0401）→ 遊戲 id
const ID = { 1: "hokkaido", 2: "aomori", 3: "iwate", 4: "miyagi", 5: "akita", 6: "yamagata", 7: "fukushima", 8: "ibaraki", 9: "tochigi", 10: "gunma", 11: "saitama", 12: "chiba", 13: "tokyo", 14: "kanagawa", 15: "niigata", 16: "toyama", 17: "ishikawa", 18: "fukui", 19: "yamanashi", 20: "nagano", 21: "gifu", 22: "shizuoka", 23: "aichi", 24: "mie", 25: "shiga", 26: "kyoto", 27: "osaka", 28: "hyogo", 29: "nara", 30: "wakayama", 31: "tottori", 32: "shimane", 33: "okayama", 34: "hiroshima", 35: "yamaguchi", 36: "tokushima", 37: "kagawa", 38: "ehime", 39: "kochi", 40: "fukuoka", 41: "saga", 42: "nagasaki", 43: "kumamoto", 44: "oita", 45: "miyazaki", 46: "kagoshima", 47: "okinawa" };
/** 沖繩縣放進插圖：整體平移（度）。必須和 project.ts 的 OKINAWA_INSET 一致 */
const INSET = { dx: 7.5, dy: 3.5 };
const TOL = 0.005; // Douglas-Peucker 容差（度，約 0.5 公里）
const MIN_AREA = 0.0012; // 小於這個面積（平方度，約 12 平方公里）的離島省略
const Q = 100; // 量化到 0.01 度

const area = (r) => { let a = 0; for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return Math.abs(a) / 2; };
function dp(pts, tol) {
  if (pts.length < 4) return pts;
  // 封閉環首尾同點，先從最遠的點切成兩段再各自簡化
  let far = 1, fd = -1;
  for (let i = 1; i < pts.length - 1; i++) { const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]); if (d > fd) { fd = d; far = i; } }
  const a = dp1(pts.slice(0, far + 1), tol), b = dp1(pts.slice(far), tol);
  return a.concat(b.slice(1));
}
function dp1(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let md = 0, mi = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b]; const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-9;
    for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / L; if (d > md) { md = d; mi = i; } }
    if (md > tol && mi > 0) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

const out = {};
let total = 0;
for (const f of g.features) {
  if (f.properties.iso_a2 !== "JP") continue;
  const id = ID[parseInt(f.properties.iso_3166_2.slice(3), 10)];
  const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  let rings = polys.map((p) => p[0]).filter((r) => r.length > 3);
  rings.sort((a, b) => area(b) - area(a));
  const big = rings.filter((r, i) => i === 0 || area(r) >= MIN_AREA);
  const rs = [];
  for (let r of big) {
    // 鹿兒島的與論島（北緯 27.2 以南）在插圖裡會和沖繩混在一起，略過
    if (id === "kagoshima" && r[0][1] < 27.2) continue;
    if (id === "okinawa") r = r.map(([x, y]) => [x + INSET.dx, y + INSET.dy]);
    const pts = dp(r, area(r) < 0.02 ? TOL * 0.5 : TOL);
    const q = pts.map(([x, y]) => [Math.round(x * Q), Math.round(y * Q)]);
    const flat = []; let px = 0, py = 0;
    for (const [x, y] of q) { if (flat.length && x === px && y === py) continue; flat.push(x - px, y - py); px = x; py = y; }
    if (flat.length >= 6 * 2) rs.push(flat); else if (flat.length >= 8) rs.push(flat);
    total += flat.length / 2;
  }
  out[id] = rs;
}
if (Object.keys(out).length !== 47) throw new Error("縣數不是 47：" + Object.keys(out).length);
fs.writeFileSync(outFile, JSON.stringify({ q: Q, rings: out }));
console.log("points", total, "bytes", fs.statSync(outFile).size);
