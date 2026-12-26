// 競馬事業的動作：選定用地與命名（全服的座數與日數上限在 mallService 先檢查）。
import { PREFS, prefQuota, venueNameError } from "@coidle/shared";
import type { DeepSim } from "./index";

export const keibaSim: DeepSim = {
  act(_s, v, _key, action, args) {
    if (action !== "site") return "沒有這個動作";
    const d = (v.deep ??= {}) as { keiba?: { site?: unknown } };
    if (d.keiba?.site) return "用地已經選定";
    const pref = String(args.pref ?? "");
    const name = String(args.name ?? "").trim();
    const days = Number(args.days);
    if (!PREFS.includes(pref)) return "請選都道府縣";
    const bad = venueNameError(name);
    if (bad) return bad;
    if (!Number.isInteger(days) || days < 12 || days > prefQuota(pref)) return "年間開催日數不正確";
    d.keiba = { site: { pref, name: name.endsWith("競馬場") ? name : `${name}競馬場`, turn: args.turn === "right" ? "right" : "left", days } };
    return null;
  },
};
