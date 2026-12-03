// 世界企業登記簿（R0，見 docs/fiction-world.md）：同一家虛構企業在各事業、標案、供應商裡反覆出現時，
// 大家只引用登記項的 id，不各自再編一批孤立的名字。**只讀資料**，不是存檔狀態：存檔只存 id，新增登記項不用遷移。
// R0 只登記既有的 40 檔上市集團（g:）、8 家 NPC 商場（m:）與全部供應商（sup:），不改任何現有行為。
import { NPC_MALLS } from "../world";
import { STOCK_GROUPS } from "../market/stocks";
import { SUPPLIERS } from "../supply";
import { ADS_COMPANIES } from "./companies/ads";
import { ENERGY_COMPANIES } from "./companies/energy";
import { HOTEL_COMPANIES } from "./companies/hotel";
import { LOGISTICS_COMPANIES } from "./companies/logistics";
import { TECH_COMPANIES } from "./companies/tech";
import { FOOD_COMPANIES } from "./companies/food";
import { PHARMA_COMPANIES } from "./companies/pharma";

/** 命名空間：g 上市集團、m NPC 商場、sup 供應商、co 新增的虛構企業、pol 虛構政黨與候選人（之後） */
export type EntityKind = "group" | "mall" | "supplier" | "company" | "party";

/** 關係種類：to 是另一個登記項的 id */
export type KinRel =
  | "subsidiaryOf" /* 屬於（旗下） */
  | "supplierOf" /* 是 to 的供應商 */
  | "customerOf" /* 是 to 的客戶 */
  | "rivalOf" /* 同業對手 */
  | "affiliate"; /* 關係企業／夥伴 */

export interface EntityKin {
  rel: KinRel;
  to: string;
}

/** 在各事業裡扮演的角色（內容池用它篩選） */
export type EntityRole =
  | "shipper" /* 物流貨主 */
  | "advertiser" /* 廣告主 */
  | "powerBuyer" /* 用電大戶／買電方 */
  | "equipmentMaker" /* 設備商 */
  | "rivalHotel" /* 同地區競爭旅館 */
  | "tenderIssuer" /* 標案發案方 */
  | "retailer"
  | "supplier";

export interface WorldEntity {
  /** 帶命名空間的鍵：g:<id>、m:<id>、sup:<id>、co:<id>、pol:<id> */
  id: string;
  kind: EntityKind;
  name: string;
  /** 一句話介紹 */
  blurb: string;
  /** 主業（沒有就略） */
  sector?: string;
  /** 總部所在的都道府縣代碼（見 PREFECTURES）；玩家集團與其子公司只能是近畿圈，虛構企業不限 */
  hq?: string;
  /** 據點與營運地（都道府縣代碼；之後的海外用 country） */
  sites?: string[];
  /** 之後的海外預留（超大後期，現在只留欄位） */
  country?: string;
  kin: EntityKin[];
  roles: EntityRole[];
}

// ───────── 地理：總部限制在近畿圈，事業內容不限 ─────────
export const KANSAI_PREFECTURES = ["osaka", "hyogo", "kyoto", "nara", "wakayama"] as const;
export type KansaiPrefecture = (typeof KANSAI_PREFECTURES)[number];
export const PREFECTURE_NAME: Record<string, string> = {
  osaka: "大阪府",
  hyogo: "兵庫縣",
  kyoto: "京都府",
  nara: "奈良縣",
  wakayama: "和歌山縣",
};
export const isKansai = (pref: string | undefined): pref is KansaiPrefecture => !!pref && (KANSAI_PREFECTURES as readonly string[]).includes(pref);
/** 玩家集團的總部固定在大阪府；子公司（事業）的登記總部只能是近畿圈 */
export const GROUP_HQ_PREFECTURE: KansaiPrefecture = "osaka";

// ───────── NPC 商場的歸屬與所在地（敘事用，不是股權，不產生關係企業） ─────────
/** 每家 NPC 商場所在的府縣與歸屬（旗下的一個事業）；昭和拱廊街是老店聯合體，不屬於任何集團 */
const MALL_PLACE: Record<string, { hq: KansaiPrefecture; owner?: string }> = {
  harbor: { hq: "osaka", owner: "hinata_retail" },
  airport: { hq: "osaka", owner: "sorakoh_air" },
  skyline: { hq: "hyogo", owner: "aoba_estate" },
  gourmet: { hq: "osaka", owner: "hoshino_ent" },
  umeda_hill: { hq: "nara", owner: "aoba_estate" },
  kita_gate: { hq: "kyoto", owner: "hokurei_rail" },
  bayside: { hq: "wakayama", owner: "mitsuhashi_trading" },
  old_arcade: { hq: "osaka" },
};

// ───────── 登記簿本體 ─────────
const groupEntities = (): WorldEntity[] =>
  STOCK_GROUPS.map((g) => ({
    id: g.key,
    kind: "group" as const,
    name: g.name,
    blurb: g.blurb,
    sector: g.sector,
    kin: [],
    roles: [],
  }));

const mallEntities = (): WorldEntity[] =>
  NPC_MALLS.map((m) => {
    const place = MALL_PLACE[m.id];
    return {
      id: `m:${m.id}`,
      kind: "mall" as const,
      name: m.name,
      blurb: m.bio,
      sector: "商場",
      hq: place?.hq,
      sites: place ? [place.hq] : undefined,
      kin: place?.owner ? [{ rel: "subsidiaryOf" as const, to: `g:${place.owner}` }] : [],
      roles: ["retailer" as const],
    };
  });

const supplierEntities = (): WorldEntity[] =>
  SUPPLIERS.map((s) => ({
    id: `sup:${s.id}`,
    kind: "supplier" as const,
    name: s.name,
    blurb: s.bio,
    sector: s.family,
    kin: [],
    roles: ["supplier" as const],
  }));

/**
 * 新增的虛構企業（co:）：各事業計畫的內容池落地時（R1）把登記項加在這裡。
 * 規則：至少一條 kin 連到現有登記項、名稱全世界唯一（見 validateRegistry）。
 */
export const COMPANY_ENTITIES: WorldEntity[] = [...LOGISTICS_COMPANIES, ...ADS_COMPANIES, ...HOTEL_COMPANIES, ...ENERGY_COMPANIES, ...TECH_COMPANIES, ...FOOD_COMPANIES, ...PHARMA_COMPANIES];

export const WORLD_ENTITIES: WorldEntity[] = [...groupEntities(), ...mallEntities(), ...supplierEntities(), ...COMPANY_ENTITIES];
const BY_ID = new Map(WORLD_ENTITIES.map((e) => [e.id, e]));

export const worldEntity = (id: string): WorldEntity | undefined => BY_ID.get(id);
export const entitiesOfKind = (kind: EntityKind): WorldEntity[] => WORLD_ENTITIES.filter((e) => e.kind === kind);
export const entitiesWithRole = (role: EntityRole): WorldEntity[] => WORLD_ENTITIES.filter((e) => e.roles.includes(role));
/** 某企業旗下的登記項（kin 為 subsidiaryOf） */
export const subsidiariesOf = (id: string): WorldEntity[] => WORLD_ENTITIES.filter((e) => e.kin.some((k) => k.rel === "subsidiaryOf" && k.to === id));
/** NPC 商場所屬集團的名稱（名錄小字標註用）；沒有歸屬就是 undefined */
export function npcGroupName(npcId: string): string | undefined {
  const up = BY_ID.get(`m:${npcId}`)?.kin.find((k) => k.rel === "subsidiaryOf");
  return up ? BY_ID.get(up.to)?.name : undefined;
}
/** 它還出現在哪裡：扮演的角色與所有牽連到它的項目（玩家介面「這家企業還出現在哪裡」用） */
export function appearsIn(id: string): { roles: EntityRole[]; related: { rel: KinRel; from: string }[] } {
  const e = BY_ID.get(id);
  return {
    roles: e ? e.roles : [],
    related: WORLD_ENTITIES.flatMap((x) => x.kin.filter((k) => k.to === id).map((k) => ({ rel: k.rel, from: x.id }))),
  };
}

/** 登記簿的健檢：回傳問題清單（空＝通過）。登記項增加時由測試呼叫，之後的文案生成腳本也用它檢查新企業 */
export function validateRegistry(list: WorldEntity[] = WORLD_ENTITIES): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  const names = new Map<string, string>();
  for (const e of list) {
    if (ids.has(e.id)) problems.push(`重複的 id：${e.id}`);
    ids.add(e.id);
  }
  for (const e of list) {
    const prev = names.get(e.name);
    if (prev) problems.push(`名稱重複：「${e.name}」（${prev}、${e.id}）`);
    names.set(e.name, e.id);
    if (!e.name.trim() || !e.blurb.trim()) problems.push(`${e.id} 缺名稱或介紹`);
    for (const k of e.kin) {
      if (!ids.has(k.to)) problems.push(`${e.id} 的關係指向不存在的 ${k.to}`);
      if (k.to === e.id) problems.push(`${e.id} 的關係指向自己`);
    }
    if (e.kind === "company" && e.kin.length === 0) problems.push(`${e.id} 是新增的虛構企業，至少要有一條 kin 連到現有登記項`);
    if (e.hq !== undefined && !PREFECTURE_NAME[e.hq] && e.kind !== "company") problems.push(`${e.id} 的總部代碼不認得：${e.hq}`);
    if ((e.kind === "mall") && !isKansai(e.hq)) problems.push(`${e.id} 是商場，總部必須在近畿圈`);
  }
  // 歸屬不能成環
  for (const e of list) {
    const seen = new Set<string>([e.id]);
    let cur = e;
    for (;;) {
      const up = cur.kin.find((k) => k.rel === "subsidiaryOf");
      if (!up) break;
      if (seen.has(up.to)) {
        problems.push(`${e.id} 的歸屬成環`);
        break;
      }
      seen.add(up.to);
      const next = list.find((x) => x.id === up.to);
      if (!next) break;
      cur = next;
    }
  }
  return problems;
}
