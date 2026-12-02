// 飯店的源泉開發（地圖玩法）：探勘→申請許可→掘削→湧出。規則見 docs/venture-hotel.md「選址與源泉開發」。
// 階段推進在每日結算開頭處理；亂數只用 (seed, 日, 點位) 的雜湊（決定性）。
import type { GState, MallState } from "@coidle/shared";
import { SITES, type HotelDeep } from "../../../../shared/src/game/deep/hotelData";
import {
  DRILL_DAYS,
  MAX_WELLS,
  PERMIT_COST,
  PERMIT_DAYS,
  PERMIT_RETRY_DAYS,
  SURVEY_DAYS,
  drillChance,
  drillCost,
  drillResult,
  parseProspectKey,
  permitChance,
  surveyCost,
  wellIncome,
  type Prospect,
} from "../../../../shared/src/game/deep/hotelGeo";
import { MAX_SPRINGS } from "../../../../shared/src/game/deep/hotelSpa";
import { addLog } from "../state";
import { createRng, hash32 } from "../rng";
import { credit, pay, walletOf } from "../wallet";
import { newEvent } from "./hotelEventSim";

type Err = string | null;
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;

/** 該溫泉地已有的源泉數（自家旅館在那裡的＋外售的） */
export function siteSprings(h: HotelDeep, site: string): number {
  return (h.site === site ? (h.springs?.length ?? 0) : 0) + (h.wells ?? []).filter((w) => w.site === site).length;
}

function spend(s: MallState, v: GState, n: number): Err {
  if (walletOf(s, v) < n) return `資金不足（要 ${money(n)}）`;
  pay(s, v, n);
  s.today.fixed += n;
  v.profit -= n;
  return null;
}

export function geoAct(s: MallState, v: GState, h: HotelDeep, action: string, args: Record<string, unknown>, day: number): Err {
  const pk = parseProspectKey(String(args.key ?? ""));
  if (!pk) return "沒有這個候補點";
  const key = String(args.key);
  const cur = (h.prospects ??= {})[key];
  const stage = cur?.stage;
  if (action === "survey") {
    if (stage && stage !== "failed") return "這個候補點已經探勘過或正在進行中";
    const e = spend(s, v, surveyCost(pk.site, h.home));
    if (e) return e;
    h.prospects![key] = { stage: "surveying", until: day + SURVEY_DAYS };
    return null;
  }
  if (action === "applyPermit") {
    if (stage === "denied") {
      if ((cur?.retryAt ?? 0) > day) return `被駁回後要等到第 ${cur!.retryAt} 天才能再申請`;
    } else if (stage !== undefined && stage !== "surveyed" && stage !== "failed") return "現在不能申請許可";
    const e = spend(s, v, PERMIT_COST);
    if (e) return e;
    h.prospects![key] = { stage: "permitting", until: day + PERMIT_DAYS, surveyed: cur?.surveyed };
    return null;
  }
  if (action === "drillAt") {
    if (stage !== "permitted") return "要先取得掘削許可";
    const use = args.use === "sell" ? "sell" : "own";
    if (use === "own") {
      if (pk.site !== h.site) return "自家旅館只能用同一個溫泉地的源泉；別處的請選外售";
      if ((h.springs?.length ?? 0) >= MAX_SPRINGS) return `源泉最多 ${MAX_SPRINGS} 條`;
    } else if ((h.wells?.length ?? 0) >= MAX_WELLS) return `外售的源泉最多 ${MAX_WELLS} 口`;
    const e = spend(s, v, drillCost(pk.site, pk.i));
    if (e) return e;
    h.prospects![key] = { ...cur!, stage: "drilling", until: day + DRILL_DAYS, use };
    return null;
  }
  return "沒有這個動作";
}

/** 每日開頭：推進各候補點的階段，回傳外售源泉今天的收入 */
export function stepGeo(s: MallState, v: GState, h: HotelDeep, day: number, seed: number, compliance: number): number {
  for (const key of Object.keys(h.prospects ?? {}).sort()) {
    const p = h.prospects![key] as Prospect;
    const pk = parseProspectKey(key);
    if (!pk || p.until === undefined || p.until > day) continue;
    const rng = createRng(hash32(hash32(seed ^ 0x6e0b, day), hash32(pk.i + 1, key.length * 977 + key.charCodeAt(0))));
    const name = `${SITES[pk.site].name}的候補點 ${pk.i + 1}`;
    const neighbors = siteSprings(h, pk.site);
    if (p.stage === "surveying") {
      h.prospects![key] = { stage: "surveyed", surveyed: true };
      addLog(s, "info", `♨️ 飯店：${name}探勘完成，可以在地圖上看到泉質與估計的溫度、湧出量。`);
    } else if (p.stage === "permitting") {
      if (rng.next() < permitChance(neighbors, compliance)) {
        h.prospects![key] = { stage: "permitted", surveyed: p.surveyed };
        addLog(s, "info", `♨️ 飯店：${name}的掘削許可核准了。`);
      } else {
        const back = Math.round(PERMIT_COST / 2);
        credit(s, v, back);
        s.today.fixed -= back;
        v.profit += back;
        h.prospects![key] = { stage: "denied", surveyed: p.surveyed, retryAt: day + PERMIT_RETRY_DAYS };
        addLog(s, "info", `♨️ 飯店：${name}的掘削許可被府縣審議會駁回（退回一半費用，${PERMIT_RETRY_DAYS} 天後可再申請）。`);
      }
    } else if (p.stage === "drilling") {
      if (rng.next() < drillChance(pk.site, !!p.surveyed, neighbors)) {
        const res = drillResult(pk.site, pk.i, !!p.surveyed, rng.next(), rng.next());
        h.prospects![key] = { stage: "done", surveyed: p.surveyed, use: p.use, result: res };
        if (p.use === "sell") (h.wells ??= []).push({ site: pk.site, ...res });
        else (h.springs ??= []).push({ kind: res.kind, flow: res.flow, mode: "flow", wear: 0, own: true, temp: res.temp });
        addLog(s, "info", `♨️ 飯店：${name}掘削成功！湧出量 ${res.flow} L/分、泉溫 ${res.temp}°C。`);
      } else {
        h.prospects![key] = { stage: "failed", surveyed: p.surveyed };
        addLog(s, "info", `♨️ 飯店：${name}掘削沒有出水，費用白花了。`);
        if (!h.ev && rng.next() < 0.4) h.ev = newEvent("neighbor_dispute", day);
      }
    }
  }
  return (h.wells ?? []).reduce((a, w) => a + wellIncome(w), 0);
}
