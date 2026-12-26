// 常客地區化：同一位常客（id、客群、類型、愛店、親密度與故事進度全部不變）在不同氣候區有各自的名字、長相與故事。
// 關東・甲信沿用原本的文字（也是沒有位置時的預設）；其他各區各有一份改寫。
// 常客的特質（traits）、愛店、獎勵數值全區共用；沒登錄改寫的人（例如 AI 新常客）一律用原文。
import type { RegularDef } from "../types";
import { REGULAR_BY_ID } from "../regulars";
import { zoneOfSite, type SiteZoneId } from "./zones";
import { RR_CS } from "./regionalRegulars/cs";
import { RR_HK } from "./regionalRegulars/hk";
import { RR_HS } from "./regionalRegulars/hs";
import { RR_KS } from "./regionalRegulars/ks";
import { RR_KY } from "./regionalRegulars/ky";
import { RR_TH } from "./regionalRegulars/th";
import { RR_TK } from "./regionalRegulars/tk";
import { RR_KF } from "./regionalRegulars/kf";
import { RR_NY } from "./regionalRegulars/ny";
import { RR_OK } from "./regionalRegulars/ok";
import { RR_TN } from "./regionalRegulars/tn";
import { RR_TS } from "./regionalRegulars/ts";
import { STORY_PATCH } from "./regionalRegulars/storyPatch";

/** [名字, 初見線索 hint, 簡介 bio, 第一段故事標題, 第一段內文, 第二段標題, 第二段內文] */
export type LocalRegularRow = [string, string, string, string, string, string, string];

const DATA: Partial<Record<SiteZoneId, Record<string, LocalRegularRow>>> = {
  hk: RR_HK,
  th: RR_TH,
  hs: RR_HS,
  tk: RR_TK,
  ks: RR_KS,
  cs: RR_CS,
  ky: RR_KY,
  ok: RR_OK,
  kf: RR_KF,
  tn: RR_TN,
  ts: RR_TS,
  ny: RR_NY,
};

/** 這位常客在這個氣候區的樣子（沒有區域、或沒有改寫＝原文）。傳回新物件，不改動原定義 */
const cache = new Map<string, { base: RegularDef; out: RegularDef }>();
export function localRegular(def: RegularDef, zone: SiteZoneId | undefined): RegularDef {
  const row = zone ? DATA[zone]?.[def.id] : undefined;
  if (!zone || !row) return def;
  const key = `${zone}:${def.id}`;
  const hit = cache.get(key);
  if (hit && hit.base === def) return hit.out;
  const out = build(def, row, STORY_PATCH[zone]?.[def.id]);
  cache.set(key, { base: def, out });
  return out;
}

function build(def: RegularDef, row: LocalRegularRow, patch?: [string, string, string, string]): RegularDef {
  const [name, hint, bio] = row;
  const t1 = patch?.[0] || row[3];
  const x1 = patch?.[1] || row[4];
  const t2 = patch?.[2] || row[5];
  const x2 = patch?.[3] || row[6];
  return {
    ...def,
    name,
    hint,
    bio,
    stories: def.stories.map((st, i) => (i === 0 ? { ...st, title: t1, text: x1 } : i === 1 ? { ...st, title: t2, text: x2 } : st)),
  };
}

/** 這座商場看到的常客（依商場所在區域改名換故事）。找不到 id 回傳 undefined */
export function regularOf(s: { site?: { station: string } }, id: string): RegularDef | undefined {
  const def = REGULAR_BY_ID[id];
  return def ? localRegular(def, zoneOfSite(s.site)) : undefined;
}

/** 有幾區有改寫（給測試與文件用） */
export const REGIONAL_REGULAR_ZONES = Object.keys(DATA) as SiteZoneId[];
export const regionalRegularRows = (zone: SiteZoneId): Record<string, LocalRegularRow> => DATA[zone] ?? {};
