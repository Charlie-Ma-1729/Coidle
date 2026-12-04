// food（外食・食品）的深度模擬：蓋工廠／通路櫃位、在車站前開外食分店、研發與改良自有品牌（稀有度消耗與恢復）、生產／品管／行銷方案；每日結算。
// 規則在 shared/src/game/deep/foodRules.ts。錢一律走 wallet（和 ventureOps 同樣的記帳）。
import { CATEGORY_BY_ID, FOOD, FOOD_TOPICS, brandCap, cleanShopName, improveCostOf, rndLines, type FoodTopic, vScale, foodIngOf, foodOf, groupOfCategory, initFood, foodDay, outletCostOf, specOfKey, stationById, type GCtx, type GDay, type GState, type MallState, type FoodAssetId, type CategoryId } from "@coidle/shared";
import { credit, walletOf } from "../wallet";
import type { DeepSim } from "./index";

type Err = string | null;
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
const ASSETS: FoodAssetId[] = ["plant", "shelf", "lab"];

const sumAsset = (s: MallState, kind: string, asset: string): number => {
  let n = 0;
  for (const [key, raw] of Object.entries((s.ventures ?? {}) as Record<string, GState | undefined>)) if (key.split("#")[0] === kind) n += raw?.assets?.[asset] ?? 0;
  return n;
};

/** 商場的食品類店數、所在區域原料倍率、跨事業接點（冷鏈倉庫、電子看板、客房） */
function refresh(s: MallState, v: GState): void {
  const d = foodOf(v);
  d.link = s.shops.filter((sh) => groupOfCategory(sh.category as CategoryId) === "food").length;
  d.ingSite = s.site ? foodIngOf(s.site) : 1;
  d.synCold = sumAsset(s, "logistics", "cold");
  d.synAds = sumAsset(s, "ads", "screens");
  d.synRooms = sumAsset(s, "hotel", "rooms");
  v.assets.outlet = d.outlets?.length ?? 0;
}

export function build(s: MallState, v: GState, key: string, id: unknown, n: unknown): Err {
  if (!ASSETS.includes(id as FoodAssetId)) return "沒有這種設施（外食分店要用「開分店」）";
  const asset = id as FoodAssetId;
  const a = specOfKey(key)?.assets.find((x) => x.id === asset);
  if (!a) return "沒有這種設施";
  const k = Math.max(1, Math.min(10, Math.round(Number(n) || 1)));
  const cur = v.assets[asset] ?? 0;
  const max = a.max(s.level);
  if (cur + k > max) return `以現在的規模，${a.name}最多 ${max} ${a.unit}`;
  const cost = k * a.cost;
  if (walletOf(s, v) < cost) return `資金不足（要 ${money(cost)}）`;
  credit(s, v, -cost);
  s.today.fixed += cost;
  v.profit -= cost;
  v.assets[asset] = cur + k;
  return null;
}

export function sell(s: MallState, v: GState, key: string, id: unknown): Err {
  if (!ASSETS.includes(id as FoodAssetId)) return "沒有這種設施";
  const asset = id as FoodAssetId;
  const a = specOfKey(key)?.assets.find((x) => x.id === asset);
  const cur = v.assets[asset] ?? 0;
  if (!a || cur <= 0) return "沒有可以收掉的";
  if (asset === "lab" && brandsInUse(v) > brandCap(v) - 1) return "品牌數超過降級後的上限，要先停掉一個品牌";
  const refund = a.cost * a.refund;
  credit(s, v, refund);
  s.today.repairs = Math.max(0, s.today.repairs - refund);
  v.profit += refund;
  v.assets[asset] = cur - 1;
  return null;
}

const tier = (x: unknown, max: number): number | null => {
  const n = Number(x);
  return Number.isInteger(n) && n >= 0 && n <= max ? n : null;
};

function openOutlet(s: MallState, v: GState, key: string, station: unknown, day: number): Err {
  const d = foodOf(v);
  const st = stationById(String(station));
  if (!st) return "找不到這個車站";
  const outlets = (d.outlets ??= []);
  if ((d.brands?.length ?? 0) === 0) return "要先有自有品牌，分店才有東西賣";
  if (outlets.some((o) => o.st === st.id)) return "這個車站已經有一間分店了（每站最多 1 間）";
  if (outlets.length >= FOOD.outletCap) return `外食分店最多 ${FOOD.outletCap} 間`;
  const a = specOfKey(key)?.assets.find((x) => x.id === "outlet");
  if (!a) return "沒有這種設施";
  const cost = outletCostOf(a.cost, st);
  if (walletOf(s, v) < cost) return `資金不足（要 ${money(cost)}）`;
  credit(s, v, -cost);
  s.today.fixed += cost;
  v.profit -= cost;
  outlets.push({ st: st.id, day });
  v.assets.outlet = outlets.length;
  return null;
}

function closeOutlet(s: MallState, v: GState, key: string, station: unknown): Err {
  const d = foodOf(v);
  const outlets = (d.outlets ??= []);
  const i = outlets.findIndex((o) => o.st === String(station));
  if (i < 0) return "沒有這間分店";
  const a = specOfKey(key)?.assets.find((x) => x.id === "outlet");
  const refund = a ? outletCostOf(a.cost, stationById(String(station))) * a.refund : 0;
  credit(s, v, refund);
  s.today.repairs = Math.max(0, s.today.repairs - refund);
  v.profit += refund;
  outlets.splice(i, 1);
  v.assets.outlet = outlets.length;
  return null;
}

/** 已佔用的品牌名額：現有品牌＋研發中的新品牌 */
const brandsInUse = (v: GState): number => (foodOf(v).brands?.length ?? 0) + (foodOf(v).rnd?.filter((r) => !r.topic).length ?? 0);

const foodCategory = (id: unknown): string | null => {
  const c = CATEGORY_BY_ID[String(id)];
  return c && c.group === "food" && !c.facility ? c.id : null;
};

function pay(s: MallState, v: GState, cost: number): Err {
  if (walletOf(s, v) < cost) return `資金不足（要 ${money(cost)}）`;
  credit(s, v, -cost);
  s.today.fixed += cost;
  v.profit -= cost;
  return null;
}

function developBrand(s: MallState, v: GState, catId: unknown, rawName: unknown, day: number): Err {
  const d = foodOf(v);
  const cat = foodCategory(catId);
  if (!cat) return "只能做餐飲業態的品牌";
  const name = cleanShopName(rawName);
  if (!name) return "品牌名要 1–12 個字";
  if ([...(d.brands ?? []), ...(d.rnd ?? []).filter((r) => !r.topic)].some((b) => b.name === name)) return "已經有同名的品牌了";
  if (brandsInUse(v) >= brandCap(v)) return `自有品牌最多同時 ${brandCap(v)} 個（蓋研發中心可增加）`;
  if ((d.rnd?.length ?? 0) >= rndLines(v)) return "研發線都在忙";
  const err = pay(s, v, FOOD.devCost);
  if (err) return err;
  d.rndSeq = (d.rndSeq ?? 0) + 1;
  (d.rnd ??= []).push({ brand: `fb${day}-${d.rndSeq}`, name, cat, start: day, done: day + FOOD.devDays });
  return null;
}

function improveBrand(s: MallState, v: GState, brandId: unknown, topic: unknown, day: number): Err {
  const d = foodOf(v);
  const b = d.brands?.find((x) => x.dish === String(brandId));
  if (!b) return "沒有這個品牌";
  const t = FOOD_TOPICS.find((x) => x.id === topic)?.id as FoodTopic | undefined;
  if (!t) return "沒有這個改良題目";
  if (t !== "taste" && (b.imp?.[t] ?? 0) >= FOOD.impMax) return `這個題目最多 ${FOOD.impMax} 級`;
  if (d.rnd?.some((r) => r.brand === b.dish)) return "這個品牌正在改良中";
  if ((d.rnd?.length ?? 0) >= rndLines(v)) return "研發線都在忙";
  const err = pay(s, v, improveCostOf(b));
  if (err) return err;
  (d.rnd ??= []).push({ brand: b.dish, name: b.name, topic: t, start: day, done: day + FOOD.improveDays });
  return null;
}

function setBrandCat(v: GState, brandId: unknown, catId: unknown): Err {
  const b = foodOf(v).brands?.find((x) => x.dish === String(brandId));
  if (!b) return "沒有這個品牌";
  if (b.cat) return "這個品牌的業態已經定了";
  const cat = foodCategory(catId);
  if (!cat) return "只能選餐飲業態";
  b.cat = cat;
  return null;
}

function signContract(s: MallState, v: GState, chain: unknown, day: number): Err {
  const d = foodOf(v);
  const ch = FOOD.channels[String(chain)];
  if (!ch) return "沒有這種通路";
  const list = (d.contracts ??= []).filter((x) => x.end > day);
  d.contracts = list;
  if (list.some((x) => x.chain === String(chain))) return "這個通路已經簽約了";
  if (list.length >= FOOD.maxContracts) return `外部通路合約最多同時 ${FOOD.maxContracts} 份`;
  const brands = d.brands ?? [];
  if (brands.length === 0) return "要先有自有品牌";
  if ((v.assets.plant ?? 0) <= 0) return "要先蓋食品工廠";
  if ((d.aw ?? 0) < ch.minAw) return `知名度要到 ${ch.minAw} 以上（現在 ${Math.round(d.aw ?? 0)}）`;
  const avgR = brands.reduce((a, b) => a + b.rarity, 0) / brands.length;
  if (avgR < ch.minRarity) return `品牌平均稀有度要到 ${ch.minRarity} 以上（現在 ${Math.round(avgR)}）`;
  if (ch.needCold && (d.synCold ?? 0) <= 0) return "宅配要冷鏈：集團要有物流事業的冷鏈倉庫";
  const fee = vScale(ch.fee);
  if (walletOf(s, v) < fee) return `資金不足（簽約金 ${money(fee)}）`;
  credit(s, v, -fee);
  s.today.fixed += fee;
  v.profit -= fee;
  list.push({ chain: String(chain), end: day + ch.term });
  return null;
}

function cancelContract(s: MallState, v: GState, chain: unknown, day: number): Err {
  const d = foodOf(v);
  const list = (d.contracts ??= []);
  const i = list.findIndex((x) => x.chain === String(chain));
  if (i < 0) return "沒有這份合約";
  const ch = FOOD.channels[String(chain)];
  const fee = ch ? vScale(ch.fee) : 0; // 提前解約：賠一筆簽約金，口碑也受影響
  if (walletOf(s, v) < fee) return `資金不足（違約金 ${money(fee)}）`;
  credit(s, v, -fee);
  s.today.fixed += fee;
  v.profit -= fee;
  d.rep = Math.max(0, (d.rep ?? 50) - FOOD.contractRepHit);
  list.splice(i, 1);
  void day;
  return null;
}

export const foodSim: DeepSim = {
  init(s, v) {
    v.deep ??= {};
    v.deep.food = {};
    initFood(v);
    refresh(s, v);
  },
  daily(s, v, _key, c: GCtx, base: GDay): GDay {
    const d = foodOf(v);
    if (d.brands === undefined) initFood(v);
    refresh(s, v);
    const out = foodDay(v, c);
    return { day: base.day, revenue: out.revenue, cost: out.cost, m: out.m };
  },
  act(s, v, key, action, args, day) {
    const d = foodOf(v);
    refresh(s, v);
    switch (action) {
      case "build":
        return build(s, v, key, args.asset, args.n);
      case "sell":
        return sell(s, v, key, args.asset);
      case "openOutlet":
        return openOutlet(s, v, key, args.station, day);
      case "closeOutlet":
        return closeOutlet(s, v, key, args.station);
      case "signContract":
        return signContract(s, v, args.chain, day);
      case "cancelContract":
        return cancelContract(s, v, args.chain, day);
      case "developBrand":
        return developBrand(s, v, args.cat, args.name, day);
      case "improveBrand":
        return improveBrand(s, v, args.dish, args.topic, day);
      case "setBrandCat":
        return setBrandCat(v, args.dish, args.cat);
      case "retireBrand": {
        const brands = (d.brands ??= []);
        const i = brands.findIndex((b) => b.dish === String(args.dish));
        if (i < 0) return "沒有這個品牌";
        if (d.stores?.some((x) => x.brand === String(args.dish))) return "這個品牌還有進駐商場的店，要先撤櫃";
        brands.splice(i, 1);
        if (d.rnd) d.rnd = d.rnd.filter((r) => r.brand !== String(args.dish));
        return null;
      }
      case "setRun": {
        const n = tier(args.tier, 2);
        if (n === null) return "生產強度要是 0–2";
        d.run = n as 0 | 1 | 2;
        return null;
      }
      case "setQa": {
        const n = tier(args.tier, 2);
        if (n === null) return "品管等級要是 0–2";
        d.qa = n as 0 | 1 | 2;
        return null;
      }
      case "setMkt": {
        const n = tier(args.tier, 2);
        if (n === null) return "行銷等級要是 0–2";
        d.mkt = n as 0 | 1 | 2;
        return null;
      }
      default:
        return "沒有這個動作";
    }
  },
};
