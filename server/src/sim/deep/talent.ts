// talent（藝人經紀事務所）的深度模擬：選專攻、徵選、簽約、排案子、課程、休養、續約／解約、增設練習室與錄音室。
// 每日推進（藝人工作、上課、體力士氣、收案子報酬）在 shared 的 talentDay（純函式）；這裡只處理玩家動作與日誌。
// 錢一律走 wallet（pay／walletOf），不新增資金路徑；案子報酬是系統發放的收入，由報酬倍率、體力與錄音室檔期限制，平衡見 docs/venture-talent.md。
import {
  JOB_BY_ID,
  LESSONS,
  SPECS,
  alumniOf,
  areasOf,
  auditionDiscount,
  renewThreshold,
  signThreshold,
  SPECIALTIES,
  SPECIALTY_NAME,
  isGroupArea,
  groupBlocker,
  startGroupJob,
  troupeOfArtist,
  troupesOf,
  type TalentTroupe,
  TALENT,
  artistsOf,
  canLesson,
  rosterMax,
  startJob,
  startOfferJob,
  talentDay,
  type GCtx,
  type GDay,
  type GState,
  type LessonKind,
  type MallState,
  type Specialty,
  type TalentArtist,
  type TalentDeep,
  type TalentPlan,
} from "@coidle/shared";
import { askOf, balanceOf, drawCands, groupById, nextGroupId, talentById } from "../../../../shared/src/game/talent/pool";
import { addLog } from "../state";
import { pay, walletOf } from "../wallet";
import type { DeepSim } from "./index";

type Err = string | null;
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
const deepOf = (v: GState): TalentDeep => {
  v.deep ??= {};
  return (v.deep.talent ??= {}) as TalentDeep;
};
const find = (v: GState, id: unknown): TalentArtist | undefined => artistsOf(v).find((a) => a.id === String(id));
const nameOf = (id: string): string => talentById(id)?.name ?? id;
const spendOut = (s: MallState, v: GState, n: number): void => {
  pay(s, v, n);
  s.today.fixed += n;
  v.profit -= n;
};
const ID_RE = /\b(?:singer|voice|idol|band|comedian|model|stage|host)-\d{3}\b/g;
const GID_RE = /\bgrp-(?:idol|band)-\d{2}\b/g;
const groupName = (id: string): string => groupById(id)?.name ?? id;

export function setSpecialty(v: GState, area: unknown): Err {
  if (!(SPECIALTIES as readonly string[]).includes(String(area))) return "沒有這個專攻領域";
  const t = deepOf(v);
  if (t.area && t.area !== area && artistsOf(v).length > 0) return "已有簽約藝人時不能改專攻領域（先解約或等合約到期）";
  t.area = area as Specialty;
  t.cands = [];
  return null;
}

export function audition(s: MallState, v: GState, tier: unknown, day: number, area?: unknown): Err {
  const t = deepOf(v);
  const n = Number(tier);
  if (n !== 1 && n !== 2 && n !== 3) return "徵選等級要是 1、2、3";
  if (!t.area) return "先選專攻領域";
  const want = (area ?? t.area) as Specialty;
  if (!areasOf(t).includes(want)) return "這個領域不是你的專攻";
  const fee = Math.round(TALENT.audition[n] * (1 - auditionDiscount(t)));
  if (walletOf(s, v) < fee) return `資金不足（徵選費 ${money(fee)}）`;
  spendOut(s, v, fee);
  t.seq = (t.seq ?? 0) + 1;
  t.auditionDay = day;
  t.cands = drawCands(want, n, s.seed, day, t.seq, new Set(artistsOf(v).map((a) => a.id)), TALENT.candCount, alumniOf(t));
  return null;
}

const offerOf = (x: unknown): number => Math.min(TALENT.offerMax, Math.max(TALENT.offerMin, Number.isFinite(Number(x)) && Number(x) > 0 ? Number(x) : 1));

/** 簽約洽談：出價倍率（0.8–1.4）要達到對方的門檻；被拒不扣錢、3 天內不再談（結果寫進日誌）。出價高的藝人起始忠誠也高 */
export function sign(s: MallState, v: GState, id: unknown, day: number, offerRaw?: unknown): Err {
  const t = deepOf(v);
  const cand = t.cands?.find((c) => c.id === String(id));
  if (!cand) return "這位不在候選名單裡";
  if (!areasOf(t).includes(cand.area)) return "這個領域已不是你的專攻";
  if (artistsOf(v).length >= rosterMax(v)) return `事務所最多 ${rosterMax(v)} 位藝人（增設練習室可以多收）`;
  if ((t.locks?.[cand.id] ?? 0) > day) return `對方還在生氣，${t.locks![cand.id]! - day} 天後再談`;
  const offer = offerOf(offerRaw);
  const price = Math.round(cand.ask * offer);
  if (walletOf(s, v) < price) return `資金不足（簽約金 ${money(price)}）`;
  if (offer < signThreshold(cand.id, day, s.seed)) {
    (t.locks ??= {})[cand.id] = day + TALENT.lockDays;
    addLog(s, "info", `🤝 ${nameOf(cand.id)} 拒絕了出價 ×${offer.toFixed(2)} 的條件，${TALENT.lockDays} 天內不再談。`);
    return null;
  }
  spendOut(s, v, price);
  (t.artists ??= []).push({ id: cand.id, area: cand.area, pop: cand.pop, skill: cand.skill, pot: cand.pot, stamina: 85, morale: 65, loyalty: Math.round(Math.min(90, Math.max(30, 55 + (offer - 1) * 60))), since: day, end: day + TALENT.contractDays, plan: "normal" });
  t.cands = t.cands!.filter((c) => c.id !== cand.id);
  addLog(s, "info", `🎤 ${nameOf(cand.id)} 簽約加入事務所（${SPECIALTY_NAME[cand.area]}，簽約金 ${money(price)}）。`);
  return null;
}

export function release(s: MallState, v: GState, id: unknown): Err {
  const a = find(v, id);
  if (!a) return "沒有這位藝人";
  const fee = Math.round(askOf(a.pop, a.pot) * TALENT.releaseFee);
  if (walletOf(s, v) < fee) return `資金不足（違約金 ${money(fee)}）`;
  spendOut(s, v, fee);
  deepOf(v).artists = artistsOf(v).filter((x) => x !== a);
  addLog(s, "info", `${nameOf(a.id)} 解約離開事務所（違約金 ${money(fee)}）。`);
  return null;
}

/** 續約談判：剩 60 天內；出價倍率對上門檻（忠誠、士氣高好談）才成；失敗忠誠 −6、2 天內不能再談 */
export function renew(s: MallState, v: GState, id: unknown, day: number, offerRaw?: unknown): Err {
  const a = find(v, id);
  if (!a) return "沒有這位藝人";
  if (a.end - day > 60) return "合約剩 60 天內才能續約";
  if ((a.renewLock ?? 0) > day) return "剛談崩，過兩天再談";
  const offer = offerOf(offerRaw);
  const fee = Math.round(askOf(a.pop, a.pot) * TALENT.renewMult * offer);
  if (walletOf(s, v) < fee) return `資金不足（續約金 ${money(fee)}）`;
  if (offer < renewThreshold(a, day, s.seed)) {
    a.renewLock = day + 2;
    a.loyalty = Math.max(0, a.loyalty - 6);
    addLog(s, "info", `🤝 ${nameOf(a.id)} 對續約條件（×${offer.toFixed(2)}）不滿意，談判破局。`);
    return null;
  }
  spendOut(s, v, fee);
  a.end += TALENT.contractDays;
  a.loyalty = Math.min(100, a.loyalty + 5);
  return null;
}

/** 慰留：回應他社的挖角邀約，付慰留金（簽約金 × 35% × 對方開價倍率），忠誠 +15 */
export function counter(s: MallState, v: GState, id: unknown): Err {
  const a = find(v, id);
  if (!a?.poach) return "這位藝人沒有收到挖角邀約";
  const fee = Math.round(askOf(a.pop, a.pot) * TALENT.counterFee * a.poach.raise);
  if (walletOf(s, v) < fee) return `資金不足（慰留金 ${money(fee)}）`;
  spendOut(s, v, fee);
  a.loyalty = Math.min(100, a.loyalty + 15);
  a.morale = Math.min(100, a.morale + 5);
  delete a.poach;
  addLog(s, "info", `🤝 ${nameOf(a.id)} 接受慰留，留在事務所（慰留金 ${money(fee)}）。`);
  return null;
}

/** 畢業：人氣與案件數夠的藝人風光送別；畢業生讓徵選更便宜、候選人更好（口碑，不是現金） */
export function graduate(s: MallState, v: GState, id: unknown): Err {
  const a = find(v, id);
  if (!a) return "沒有這位藝人";
  if (a.pop < TALENT.gradPop || (a.done ?? 0) < TALENT.gradDone) return `人氣要 ${TALENT.gradPop} 以上、完成 ${TALENT.gradDone} 個案子才能畢業`;
  const t = deepOf(v);
  t.artists = artistsOf(v).filter((x) => x !== a);
  t.alumni = alumniOf(t) + 1;
  addLog(s, "info", `🎓 ${nameOf(a.id)} 風光畢業！畢業生 ${t.alumni} 位，事務所的口碑更好了。`);
  return null;
}

/** 開第二專攻槽：商場等級、第一專攻的藝人數、開辦費 */
export function openSecond(s: MallState, v: GState, area: unknown): Err {
  const t = deepOf(v);
  if (!t.area) return "先選第一專攻";
  if (t.area2) return "第二專攻已經開了";
  if (!(SPECIALTIES as readonly string[]).includes(String(area)) || area === t.area) return "要選另一個領域";
  if (s.level < TALENT.secondMinLevel) return `商場要 Lv${TALENT.secondMinLevel} 才能開第二專攻`;
  if (artistsOf(v).filter((a) => a.area === t.area).length < TALENT.secondMinArtists) return `第一專攻至少要有 ${TALENT.secondMinArtists} 位藝人`;
  if (walletOf(s, v) < TALENT.secondFee) return `資金不足（${money(TALENT.secondFee)}）`;
  spendOut(s, v, TALENT.secondFee);
  t.area2 = area as Specialty;
  return null;
}

/** 成立團體：同領域（偶像／樂團）的 3–5 位藝人、付成立費；團名由名冊決定性抽出，編成平衡由成員特質決定 */
export function formGroup(s: MallState, v: GState, ids: unknown, day: number): Err {
  const t = deepOf(v);
  const list = Array.isArray(ids) ? [...new Set(ids.map(String))] : [];
  if (list.length < TALENT.groupMin || list.length > TALENT.groupMax) return `團體要 ${TALENT.groupMin}–${TALENT.groupMax} 位成員`;
  if (s.level < TALENT.groupMinLevel) return `商場要 Lv${TALENT.groupMinLevel} 才能成立團體`;
  const ms = list.map((id) => find(v, id));
  if (ms.some((a) => !a)) return "有成員不在事務所裡";
  const area = ms[0]!.area;
  if (!isGroupArea(area) || ms.some((a) => a!.area !== area)) return "團體的成員要是同一個領域的偶像或樂手";
  if (list.some((id) => troupeOfArtist(v, id))) return "有成員已經在別的團體裡了";
  if (ms.some((a) => a!.job || a!.lesson)) return "成員有案子或課程在進行，等結束再成立";
  if (walletOf(s, v) < TALENT.groupFee) return `資金不足（成立費 ${money(TALENT.groupFee)}）`;
  const gid = nextGroupId(area as "idol" | "band", new Set(troupesOf(v).map((g) => g.id)), s.seed, (t.seq ?? 0) + troupesOf(v).length);
  if (!gid) return "團名用完了";
  spendOut(s, v, TALENT.groupFee);
  const bal = balanceOf(area as "idol" | "band", list);
  (t.troupes ??= []).push({ id: gid, area: area as "idol" | "band", members: list, since: day, chem: 20 + 10 * bal, bal });
  for (const a of ms) a!.morale = Math.min(100, a!.morale + 4);
  addLog(s, "info", `🎼 團體「${groupName(gid)}」成立（${list.length} 人，編成平衡 ${Math.round(bal * 100)}%）。`);
  return null;
}

export function disbandGroup(s: MallState, v: GState, gid: unknown): Err {
  const g = troupesOf(v).find((x) => x.id === String(gid));
  if (!g) return "沒有這個團體";
  const busy = artistsOf(v).some((a) => g.members.includes(a.id) && a.job && JOB_BY_ID[a.job.id]?.group);
  if (busy) return "團體案子進行中，結束後才能解散";
  deepOf(v).troupes = troupesOf(v).filter((x) => x !== g);
  addLog(s, "info", `🎼 團體「${groupName(g.id)}」解散了，成員回到個人活動。`);
  return null;
}

export function bookGroup(s: MallState, v: GState, gid: unknown, jobId: unknown, day: number): Err {
  const g = troupesOf(v).find((x) => x.id === String(gid));
  const job = JOB_BY_ID[String(jobId)];
  if (!g) return "沒有這個團體";
  if (!job) return "沒有這個案子";
  return startGroupJob(v, g, job, day, s.seed);
}

/** 周邊授權（IP 聯名）：一期 30 天；授權金依成員粉絲數、團體默契、商場裡賣周邊與夾娃娃機的店數，每日入帳（talentDay） */
export function licenseMerch(s: MallState, v: GState, gid: unknown, day: number): Err {
  const g = troupesOf(v).find((x) => x.id === String(gid));
  if (!g) return "沒有這個團體";
  if (g.merch && g.merch.until > day) return "授權期還沒結束";
  if (g.chem < 25) return "團體默契太低（25 以上），周邊廠商不敢簽";
  if (walletOf(s, v) < TALENT.merchFee) return `資金不足（授權製作費 ${money(TALENT.merchFee)}）`;
  spendOut(s, v, TALENT.merchFee);
  g.merch = { until: day + TALENT.merchDays };
  addLog(s, "info", `🧸 「${groupName(g.id)}」周邊聯名開賣（${TALENT.merchDays} 天，製作費 ${money(TALENT.merchFee)}）。`);
  return null;
}

/** 接下外部邀約：指定藝人（品質、報酬倍率在 startOfferJob 定下；每日結算在 talentDay） */
export function acceptOffer(v: GState, offerId: unknown, artistId: unknown, day: number, seed: number): Err {
  const o = (deepOf(v).offers ?? []).find((x) => x.id === Number(offerId));
  if (!o) return "這個邀約已經不在了";
  const a = find(v, artistId);
  if (!a) return "沒有這位藝人";
  return startOfferJob(v, a, o, day, seed);
}

export function declineOffer(s: MallState, v: GState, offerId: unknown): Err {
  const t = deepOf(v);
  const o = (t.offers ?? []).find((x) => x.id === Number(offerId));
  if (!o) return "這個邀約已經不在了";
  t.offers = (t.offers ?? []).filter((x) => x !== o);
  addLog(s, "info", `📪 婉拒了 ${o.client} 的邀約。`);
  return null;
}

export function lesson(s: MallState, v: GState, id: unknown, kind: unknown, day: number): Err {
  const a = find(v, id);
  if (!a) return "沒有這位藝人";
  if (!Object.hasOwn(LESSONS, String(kind))) return "沒有這門課";
  const why = canLesson(v, a, day);
  if (why) return why;
  const fee = TALENT.lessonFee[kind as LessonKind];
  if (walletOf(s, v) < fee) return `資金不足（學費 ${money(fee)}）`;
  spendOut(s, v, fee);
  a.lesson = { kind: kind as LessonKind, until: day + TALENT.lessonDays };
  return null;
}

export function buildFacility(s: MallState, v: GState, id: unknown): Err {
  const spec = SPECS.talent;
  const asset = spec?.assets.find((x) => x.id === String(id));
  if (!spec || !asset) return "沒有這種設施";
  const have = v.assets[asset.id] ?? 0;
  if (have >= asset.max(s.level)) return `以現在的商場等級，${asset.name}最多 ${asset.max(s.level)} 間`;
  if (walletOf(s, v) < asset.cost) return `資金不足（${asset.name} ${money(asset.cost)}）`;
  spendOut(s, v, asset.cost);
  v.assets[asset.id] = have + 1;
  return null;
}

export const talentSim: DeepSim = {
  init(_s, v) {
    v.deep ??= {};
    v.deep.talent = { artists: [], cands: [], seq: 0, auto: false } satisfies TalentDeep;
    v.assets.rehearsal = Math.max(1, v.assets.rehearsal ?? 0);
  },
  daily(s, v, _key, c: GCtx, _base: GDay): GDay {
    const { logs, ...out } = talentDay(v, c, s.seed);
    for (const l of logs) addLog(s, "info", l.replace(ID_RE, nameOf).replace(GID_RE, groupName));
    return out;
  },
  act(s, v, _key, action, args, day) {
    switch (action) {
      case "setSpecialty":
        return setSpecialty(v, args.area);
      case "audition":
        return audition(s, v, args.tier, day, args.area);
      case "sign":
        return sign(s, v, args.id, day, args.offer);
      case "release":
        return release(s, v, args.id);
      case "renew":
        return renew(s, v, args.id, day, args.offer);
      case "counter":
        return counter(s, v, args.id);
      case "graduate":
        return graduate(s, v, args.id);
      case "openSecond":
        return openSecond(s, v, args.area);
      case "formGroup":
        return formGroup(s, v, args.ids, day);
      case "disbandGroup":
        return disbandGroup(s, v, args.id);
      case "bookGroup":
        return bookGroup(s, v, args.id, args.job, day);
      case "acceptOffer":
        return acceptOffer(v, args.id, args.artist, day, s.seed);
      case "declineOffer":
        return declineOffer(s, v, args.id);
      case "licenseMerch":
        return licenseMerch(s, v, args.id, day);
      case "book": {
        const a = find(v, args.id);
        const job = JOB_BY_ID[String(args.job)];
        if (!a) return "沒有這位藝人";
        if (!job) return "沒有這個案子";
        return startJob(v, a, job, day, s.seed);
      }
      case "cancelJob": {
        const a = find(v, args.id);
        if (!a?.job) return "這位藝人沒有進行中的案子";
        delete a.job;
        a.morale = Math.max(0, a.morale - 3);
        return null;
      }
      case "lesson":
        return lesson(s, v, args.id, args.kind, day);
      case "setPlan": {
        const a = find(v, args.id);
        if (!a) return "沒有這位藝人";
        if (!["rest", "normal", "push"].includes(String(args.plan))) return "計畫要是 rest／normal／push";
        if (a.job || a.lesson) return "正在跑案子或上課，結束後才能調整";
        a.plan = args.plan as TalentPlan;
        return null;
      }
      case "setAuto":
        deepOf(v).auto = !!args.on;
        return null;
      case "buildFacility":
        return buildFacility(s, v, args.id);
      default:
        return "沒有這個動作";
    }
  },
};
