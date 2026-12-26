// 賽馬事業的動作與每日處理：用地、調教師、配種與幼駒、美食層、活動。
import {
  AUCTION_AFTER,
  FOAL_DAYS,
  FOOD_SLOTS,
  MAX_TRAINERS,
  PREFS,
  KEIBA_PROMOS,
  STALLIONS,
  TRAINERS,
  VENUE_FOODS,
  auctionPrice,
  damName,
  foalQuality,
  foalSeed,
  keibaOf,
  prefQuota,
  shopBuildCost,
  shopUpgradeCost,
  stallionFee,
  venueNameError,
  vScale,
  type GState,
  type KeibaFoal,
  type KeibaShop,
  type KeibaState,
  type MallState,
} from "@coidle/shared";
import { credit, walletOf } from "../wallet";
import type { DeepSim } from "./index";

type Err = string | null;
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;

const stateOf = (v: GState): KeibaState => ((v.deep ??= {}) as { keiba?: KeibaState }).keiba ?? ((v.deep as { keiba?: KeibaState }).keiba = {});

function spend(s: MallState, v: GState, cost: number): Err {
  if (walletOf(s, v) < cost) return `資金不足（要 ${money(cost)}）`;
  credit(s, v, -cost);
  s.today.fixed += cost;
  v.profit -= cost;
  return null;
}

/** 配一匹：找一匹沒有幼駒在身的母馬 */
function breed(s: MallState, v: GState, stallion: string, day: number): Err {
  const d = stateOf(v);
  if (!STALLIONS.some((x) => x.id === stallion)) return "沒有這匹種公馬";
  const mares = v.assets.farm ?? 0;
  const busy = new Set((d.foals ?? []).map((f) => f.dam));
  const mare = Array.from({ length: mares }, (_, i) => damName(i)).find((name) => !busy.has(name));
  if (!mare) return mares ? "每匹繁殖母馬都已經有幼駒在身" : "先買繁殖母馬";
  const bad = spend(s, v, stallionFee(stallion));
  if (bad) return bad;
  const id = (d.nextFoal = (d.nextFoal ?? 0) + 1);
  (d.foals ??= []).push({ id, stallion, dam: mare, ready: day + FOAL_DAYS, quality: foalQuality(v, stallion, foalSeed(v, id)) });
  return null;
}

/** 幼駒離開牧場：拍賣拿錢，或留在自家廄舍寄養。兩種都會登記進名冊出賽 */
function release(s: MallState, v: GState, f: KeibaFoal, to: "auction" | "keep"): void {
  const d = stateOf(v);
  d.foals = (d.foals ?? []).filter((x) => x.id !== f.id);
  (d.outbox ??= []).push({ id: f.id, stallion: f.stallion, dam: f.dam, quality: f.quality });
  if (to === "keep") d.homebred = (d.homebred ?? 0) + 1;
  else {
    const price = auctionPrice(f);
    credit(s, v, price);
    v.profit += price;
  }
}

export const keibaSim: DeepSim = {
  daily(s, v, _key, c, base) {
    const d = keibaOf(v);
    if (!d.site) return base;
    const st = stateOf(v);
    for (const f of [...(st.foals ?? [])]) if (c.day >= f.ready + (st.auto ? 0 : AUCTION_AFTER)) release(s, v, f, "auction");
    // 自動配種：有空的母馬就配，付不出來就算了
    if (st.auto) for (let i = 0; i < (v.assets.farm ?? 0); i++) if (breed(s, v, st.auto, c.day)) break;
    // 活動只辦一次開賽日
    if (base.m.raceDay) st.promo = null;
    return base;
  },
  act(s, v, _key, action, args, day) {
    const d = stateOf(v);
    if (action === "site") {
      if (d.site) return "用地已經選定";
      const pref = String(args.pref ?? "");
      const name = String(args.name ?? "").trim();
      const days = Number(args.days);
      if (!PREFS.includes(pref)) return "請選都道府縣";
      const bad = venueNameError(name);
      if (bad) return bad;
      if (!Number.isInteger(days) || days < 12 || days > prefQuota(pref)) return "全年開賽日數不正確";
      d.site = { pref, name: `${name.replace(/(競|賽)馬場$/, "")}賽馬場`, turn: args.turn === "right" ? "right" : "left", days };
      return null;
    }
    if (!d.site) return "先選定賽馬場用地";
    if (action === "trainer") {
      const id = String(args.id ?? "");
      if (!TRAINERS.some((t) => t.id === id)) return "沒有這位調教師";
      const hired = d.trainers ?? [];
      if (hired.includes(id)) d.trainers = hired.filter((x) => x !== id);
      else if (hired.length >= MAX_TRAINERS) return `最多聘 ${MAX_TRAINERS} 位調教師`;
      else d.trainers = [...hired, id];
      return null;
    }
    if (action === "breed") return breed(s, v, String(args.stallion ?? ""), day);
    if (action === "auto") {
      const id = args.stallion == null ? null : String(args.stallion);
      if (id !== null && !STALLIONS.some((x) => x.id === id)) return "沒有這匹種公馬";
      d.auto = id;
      return null;
    }
    if (action === "foal") {
      const f = d.foals?.find((x) => x.id === Number(args.id));
      if (!f) return "沒有這匹幼駒";
      if (day < f.ready) return "還沒成長完成";
      release(s, v, f, args.to === "keep" ? "keep" : "auction");
      return null;
    }
    if (action === "shop" || action === "price") {
      const slot = Number(args.slot);
      if (!Number.isInteger(slot) || slot < 0 || slot >= FOOD_SLOTS) return "沒有這個櫃位";
      const shops = d.shops ?? [];
      const cur = shops.find((x) => x.slot === slot);
      if (action === "price") {
        const price = Number(args.price);
        if (!cur) return "這個櫃位是空的";
        if (!(price >= 0.7 && price <= 1.5)) return "定價倍率要在 0.7–1.5";
        cur.price = Math.round(price * 100) / 100;
        return null;
      }
      const op = String(args.op ?? "");
      if (op === "open") {
        const category = String(args.category ?? "");
        if (cur) return "這個櫃位已經有店了";
        if (!VENUE_FOODS.some((c) => c.id === category)) return "美食層只能開餐飲店";
        const bad = spend(s, v, shopBuildCost());
        if (bad) return bad;
        const shop: KeibaShop = { slot, category, level: 1, mode: args.mode === "lease" ? "lease" : "direct", price: 1 };
        d.shops = [...shops, shop];
        return null;
      }
      if (!cur) return "這個櫃位是空的";
      if (op === "close") {
        d.shops = shops.filter((x) => x.slot !== slot);
        const back = Math.round(shopBuildCost() * 0.3);
        credit(s, v, back);
        v.profit += back;
        return null;
      }
      if (op === "upgrade") {
        if (cur.level >= 3) return "已經是最高級";
        const bad = spend(s, v, shopUpgradeCost(cur.level));
        if (bad) return bad;
        cur.level = (cur.level + 1) as 2 | 3;
        return null;
      }
      return "沒有這個動作";
    }
    if (action === "promo") {
      const p = KEIBA_PROMOS.find((x) => x.id === args.id);
      if (!p) return "沒有這個活動";
      if (d.promo) return "下一個開賽日已經排了活動";
      if (p.id === "night" && !(v.assets.night ?? 0)) return "要先裝夜間照明";
      const bad = spend(s, v, vScale(p.cost));
      if (bad) return bad;
      d.promo = p.id;
      return null;
    }
    return "沒有這個動作";
  },
};
