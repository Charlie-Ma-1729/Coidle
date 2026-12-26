/**
 * 轉接層：PublicMallState → StageModel。
 * 場景只認 StageModel；真實資料與示範資料（fixtures）走同一條路。
 * 純函式、不依賴 DOM／Pixi。
 */
import { TICKS_PER_DAY, CASE_BY_ID, dayOfTick, CATEGORY_BY_ID, FACILITY_BY_KIND, ZONES, calendarDay, facilityFloors, dayLedger, calendarLabel, dayWeather, expandInfo, isZoneUnlocked, licenseOf, mallStars, moveQuote, stationById, STATION_TYPE_NAME, spanTicksFactor, techFx, timeInfo, weatherNow, zoneOfSite, type CategoryDef, type PublicMallState, type Shop, ROWDY, rowdyActive, UNDERCURRENT,
  guardOf, hoursOn } from "@coidle/shared";
import { dateText } from "../format";
import { buildAttention, shopFlagsFrom, type PendingInvite } from "../ui/attention";
import type { FloorLinkKind } from "./floorplan";
import type { Archetype, ShopFlag, StageFloor, StageLot, StageModel, StageShop, StageSecurity } from "./model";

/** 區域 → 樓層標籤（依區域階層由下往上） */
export const FLOOR_LABELS: Record<string, string> = { b1: "B1", f1: "1F", ent: "2F", cul: "3F", life: "4F", dining: "5F", plaza: "6F", biz: "7F" };

/** 只有地面層（1F）有對外的街道門；其他樓層客人只能搭電扶梯或電梯 */
export const GROUND_ZONE = "f1";

/** 露天樓層：屋頂廣場（展望台、餐車、市集），風雨直接打在整層上 */
export const OUTDOOR_ZONE = "plaza";

/** 例外：B1 是「連通車站的地下美食街」（區域設定），多一條車站連通道。停車場是 1F 的業態，已在地面層。 */
export const FLOOR_LINKS: Record<string, FloorLinkKind[]> = { b1: ["rail"] };

const CAFE_RE = /咖啡|茶|甜點|蛋糕|麵包|烘焙|冰|飲|果汁|輕食|早餐|可麗餅|鬆餅/;
const RACK_RE = /服|衣|鞋|包|飾|美妝|化妝|藥妝|配件|選物|精品|珠寶|眼鏡|美容|SPA|診所|造型|美髮|美甲/;

/** 84 種業態只對應到 5 種室內擺設 */
function siteOfState(s: PublicMallState): { name: string; type: string; typeName: string } | undefined {
  const st = stationById(s.site?.station);
  return st ? { name: st.name, type: st.type, typeName: STATION_TYPE_NAME[st.type] } : undefined;
}

/** 鬧事現場；警察到場後再停留 1 遊戲小時 */
function rowdyScene(s: PublicMallState): Pick<StageSecurity, "rowdy"> {
  const r = s.rowdy;
  if (!r?.power) return {};
  const wild = r.until - r.from >= ROWDY.escalateTicks && s.tick - r.from >= ROWDY.escalateTicks;
  if (rowdyActive(s)) return { rowdy: { n: r.scale === 3 ? 6 : r.scale === 1 ? 2 : 4, wild, zone: r.zone } };
  if ((r.done === "arrested" || r.done === "persuaded") && s.tick < r.until + 12) return { rowdy: { n: 0, wild: false, police: r.done, zone: r.zone } };
  return {};
}

export function archetypeOf(cat: Pick<CategoryDef, "name" | "group">): Archetype {
  // 有自己內裝的店
  if (cat.name.includes("銀行")) return "bank";
  if (cat.name.includes("保險")) return "desk";
  if (cat.name.includes("充電")) return "charge";
  switch (cat.group) {
    case "food":
      return CAFE_RE.test(cat.name) ? "cafe" : "counter";
    case "retail":
      return RACK_RE.test(cat.name) ? "rack" : "shelf";
    case "entertainment":
      return "arcade";
    case "service":
      return RACK_RE.test(cat.name) ? "rack" : "shelf";
  }
}

const SIGN_COLORS = [0xd9534f, 0xf0a030, 0x52b788, 0x4f8fe3, 0xe05fa2, 0x8a5ff0, 0x3a8fb0, 0xb07a4a, 0xf0c040, 0x6fae5e, 0xc0504d, 0xe8a0c0];

export const CHAIN_SIGN = 0xf2c94c;

/** 同一種業態永遠同一個招牌色 */
export function colorOfCategory(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return SIGN_COLORS[h % SIGN_COLORS.length]!;
}

function civicScene(s: PublicMallState): Pick<StageModel, "civic"> {
  const day = dayOfTick(s.tick);
  const cases = (s.govCases ?? []).filter((h) => day >= h.from && day <= h.until).map((h) => CASE_BY_ID[h.id]).filter((c) => !!c);
  const civic = {
    naming: cases.some((c) => c.cat === "naming"),
    desk: cases.some((c) => c.cat === "commission" || c.cat === "facility"),
    works: cases.some((c) => c.cat === "redev") || !!s.govBuilding || (s.govFx ?? []).some((g) => g.id === "works" && day >= g.from && day <= g.until),
    race: s.raceDay === day,
  };
  return civic.naming || civic.desk || civic.works || civic.race ? { civic } : {};
}

function toStageShop(s: PublicMallState, shop: Shop, flags: Set<ShopFlag>): StageShop {
  const cat = CATEGORY_BY_ID[shop.category];
  const closed = shop.closedUntilTick > s.tick;
  const media = s.modifiers?.find((m) => m.kind === "demand" && m.tag === "media" && m.category === shop.category && m.endTick > s.tick);
  return {
    ...(media?.kind === "demand" && media.poster ? { poster: media.poster, ...(media.queue ? { queue: media.queue } : {}) } : {}),
    ...(s.licenses?.some((h) => h.shopId === shop.id && dayOfTick(s.tick) >= h.from && dayOfTick(s.tick) <= h.until) ? { license: true } : {}),
    id: shop.id,
    slot: shop.slot,
    // 事業的自有品牌進駐店：金色招牌＋菱形記號
    name: shop.tenant?.chain ? `◆${shop.name}` : shop.name,
    category: cat?.name ?? shop.category,
    archetype: cat ? archetypeOf(cat) : "shelf",
    color: shop.tenant?.chain ? CHAIN_SIGN : colorOfCategory(shop.category),
    ...(shop.tenant?.chain ? { chain: true } : {}),
    level: shop.level,
    mode: shop.mode,
    state: closed ? "closed" : "open",
    price: shop.price,
    stock: shop.stock,
    freshness: shop.freshness,
    todayRevenue: shop.day.revenue,
    todayGroups: shop.day.groups,
    flags: [...flags],
  };
}

export function toStageModel(s: PublicMallState, userId?: string | number | null, invites: PendingInvite[] = []): StageModel {
  const attention = buildAttention(s, userId, invites);
  const flagMap = shopFlagsFrom(attention);
  const shopBySlot = new Map<number, Shop>();
  for (const sh of s.shops) shopBySlot.set(sh.slot, sh);
  const buildBySlot = new Map<number, (typeof s.builds)[number]>();
  for (const b of s.builds) if (b.kind === "open" || b.kind === "move") buildBySlot.set(b.slot, b);

  const floors: StageFloor[] = ZONES.map((z) => {
    const unlocked = isZoneUnlocked(s, z.id);
    // 墓碑（被大店吸收的格子）留在清單裡（版面位置依區內順序），標上被誰吸收；平面圖把它併進那間店的寬房間
    const slots = s.slots.filter((x) => x.zone === z.id);
    const lots: StageLot[] = slots.map((slot) => {
      if (slot.span === 0) return { slot: slot.id, shop: null, into: slot.into ?? -1 };
      if (!unlocked) return { slot: slot.id, shop: null };
      const shop = slot.shopId ? s.shops.find((x) => x.id === slot.shopId) : shopBySlot.get(slot.id);
      if (shop) return { slot: slot.id, shop: toStageShop(s, shop, flagMap.get(shop.id) ?? new Set()) };
      const task = buildBySlot.get(slot.id);
      if (task) {
        // 搬遷：目的地顯示成「搬遷中」的工地，業態取自要搬的店
        const moving = task.kind === "move" ? s.shops.find((x) => x.id === task.shopId) : undefined;
        const catId = moving?.category ?? task.category ?? "";
        const cat = CATEGORY_BY_ID[catId];
        // 總工期：新存檔有 startTick；舊存檔依業態×大小（√span）＋許認可延長推算，避免大店進度算錯
        const fallback =
          moving && cat
            ? moveQuote(cat.buildCost, cat.buildTicks, 1).ticks
            : Math.round((cat?.buildTicks ?? 144) * spanTicksFactor(slot.span)) + (task.category ? (licenseOf(task.category)?.extraTicks ?? 0) : 0);
        const total = Math.max(1, task.startTick !== undefined ? task.completeTick - task.startTick : fallback);
        const left = Math.max(0, task.completeTick - s.tick);
        return {
          slot: slot.id,
          shop: {
            id: `build:${task.id}`,
            slot: slot.id,
            name: moving ? `${moving.name}（搬遷中）` : (cat?.name ?? "新店"),
            category: cat?.name ?? "",
            archetype: cat ? archetypeOf(cat) : "shelf",
            color: colorOfCategory(catId),
            level: 1,
            mode: "direct",
            state: "building",
            price: 0,
            stock: 0,
            freshness: 0,
            todayRevenue: 0,
            todayGroups: 0,
            flags: [],
            progress: Math.min(1, Math.max(0, 1 - left / total)),
          },
        };
      }
      const old = slot.legacy && CATEGORY_BY_ID[slot.legacy.category];
      if (old)
        return {
          slot: slot.id,
          shop: null,
          legacy: {
            name: old.name,
            level: slot.legacy!.level,
            days: Math.max(1, Math.ceil((slot.legacy!.expireTick - s.tick) / TICKS_PER_DAY)),
            fromLease: !!slot.legacy!.fromLease,
            archetype: archetypeOf(old),
            color: colorOfCategory(old.id),
          },
        };
      return { slot: slot.id, shop: null };
    });
    const info = unlocked && z.maxExpand > 0 ? expandInfo(s, z.id) : null;
    return {
      id: z.id,
      zoneId: z.id,
      label: FLOOR_LABELS[z.id] ?? z.id,
      name: z.name.replace(/^(?:B1|\d+F)\s/, ""), // 只拿掉樓層前綴（「3C 與文創」的 3C 是名稱的一部分）
      description: z.description,
      lots,
      ground: z.id === GROUND_ZONE,
      outdoor: z.id === OUTDOOR_ZONE,
      links: FLOOR_LINKS[z.id] ?? [],
      lockedLevel: unlocked ? null : z.unlockLevel,
      ...(s.insolvency ? { notice: s.insolvency.stage } : {}),
      expand: info && info.n < info.max ? { n: info.n, max: info.max, cost: info.cost, canBuy: info.canBuy, reason: info.reason } : null,
    };
  });

  // 大型設施樓層接在商業樓層後面（不佔店面格）
  for (const ff of facilityFloors(s)) {
    floors.push({ id: ff.id, label: ff.label, name: ff.name, description: FACILITY_BY_KIND[ff.kind]?.desc, lots: [], lockedLevel: null, facility: { kind: ff.kind, from: ff.from, to: ff.to, ...(ff.part ? { part: ff.part } : {}) } });
  }

  const t = timeInfo(s.tick);
  const d = s.today;
  return {
    mallName: "",
    ...(siteOfState(s) ? { site: siteOfState(s)! } : {}),
    floors,
    funds: s.funds,
    todayProfit: dayLedger(d).operating, // 營運損益：進貨是存貨不是虧損，明細在「資金與損益」
    todayRevenue: d.revenue + d.rentIncome,
    todayGroups: d.groups,
    level: s.level,
    stars: mallStars(s as never),
    localRep: s.localRep,
    touristHeat: s.touristHeat,
    cleanliness: s.cleanliness,
    equipment: s.equipment,
    minuteOfDay: t.hour * 60 + t.minute,
    dateLabel: dateText(s.tick),
    dateBadge: s.recess ? "🚪 休館中" : calendarLabel(calendarDay(t.day)),
    weekend: t.offDay,
    cleaningLevel: s.cleaningLevel,
    ...(UNDERCURRENT.enabled ? { security: { guard: guardOf(s), floors: ZONES.filter((z) => isZoneUnlocked(s as never, z.id)).map((z) => z.id), ground: GROUND_ZONE, ...rowdyScene(s), ...(s.smear && s.tick < s.smear.until ? { press: { weekly: s.smear.weekly } } : {}), ...(s.trolls && s.tick < s.trolls.until ? { reviews: { good: s.trolls.good } } : {}), ...((s.shady?.smuggle ?? 0) >= 2 ? { blackTruck: true } : {}), ...(s.shady?.auditUntil && s.tick < s.shady.auditUntil ? { raid: true } : {}), ...(s.ties?.guild ? { guild: true } : {}), ...(s.ties?.gang !== undefined ? { gang: true } : {}), ...(s.ties?.official ? { official: true } : {}) } } : {}),
    ...civicScene(s),
    weather: weatherNow(s),
    // 「客流預測」科技才看得到明日預報；事件強制的天氣預報不到
    tomorrow: techFx(s.tech.done).forecast ? dayWeather(t.day + 1, zoneOfSite(s.site)) : null,
    openHour: s.recess ? 0 : hoursOn(s, timeInfo(s.tick).offDay).open,
    closeHour: s.recess ? 0 : hoursOn(s, timeInfo(s.tick).offDay).close,
    attention,
  };
}

/** slot id → 所在樓層索引（找不到回傳 -1） */
export function floorIndexOfSlot(model: StageModel, slot: number): number {
  return model.floors.findIndex((f) => f.lots.some((l) => l.slot === slot));
}

/** 店 id → [樓層索引, slot]；找不到回傳 null */
export function locateShop(model: StageModel, shopId: string): { floor: number; slot: number } | null {
  for (let i = 0; i < model.floors.length; i++) {
    const lot = model.floors[i]!.lots.find((l) => l.shop?.id === shopId);
    if (lot) return { floor: i, slot: lot.slot };
  }
  return null;
}
