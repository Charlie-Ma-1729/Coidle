// talent（藝人經紀事務所）的深度模擬：選專攻、徵選、簽約、排案子、課程、休養、續約／解約、增設練習室與錄音室。
// 每日推進（藝人工作、上課、體力士氣、收案子報酬）在 shared 的 talentDay（純函式）；這裡只處理玩家動作與日誌。
// 錢一律走 wallet（pay／walletOf），不新增資金路徑；案子報酬是系統發放的收入，由報酬倍率、體力與錄音室檔期限制，平衡見 docs/venture-talent.md。
import {
  JOB_BY_ID,
  LESSONS,
  SPECS,
  SPECIALTIES,
  SPECIALTY_NAME,
  TALENT,
  artistsOf,
  canLesson,
  rosterMax,
  startJob,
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
import { askOf, drawCands, talentById } from "../../../../shared/src/game/talent/pool";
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
const ID_RE = /\b(?:singer|voice)-\d{3}\b/g;

export function setSpecialty(v: GState, area: unknown): Err {
  if (!(SPECIALTIES as readonly string[]).includes(String(area))) return "專攻領域要選歌手或聲優";
  const t = deepOf(v);
  if (t.area && t.area !== area && artistsOf(v).length > 0) return "已有簽約藝人時不能改專攻領域（先解約或等合約到期）";
  t.area = area as Specialty;
  t.cands = [];
  return null;
}

export function audition(s: MallState, v: GState, tier: unknown, day: number): Err {
  const t = deepOf(v);
  const n = Number(tier);
  if (n !== 1 && n !== 2 && n !== 3) return "徵選等級要是 1、2、3";
  if (!t.area) return "先選專攻領域";
  const fee = TALENT.audition[n];
  if (walletOf(s, v) < fee) return `資金不足（徵選費 ${money(fee)}）`;
  spendOut(s, v, fee);
  t.seq = (t.seq ?? 0) + 1;
  t.auditionDay = day;
  t.cands = drawCands(t.area, n, s.seed, day, t.seq, new Set(artistsOf(v).map((a) => a.id)));
  return null;
}

export function sign(s: MallState, v: GState, id: unknown, day: number): Err {
  const t = deepOf(v);
  const cand = t.cands?.find((c) => c.id === String(id));
  if (!cand) return "這位不在候選名單裡";
  if (artistsOf(v).length >= rosterMax(v)) return `事務所最多 ${rosterMax(v)} 位藝人（增設練習室可以多收）`;
  if (walletOf(s, v) < cand.ask) return `資金不足（簽約金 ${money(cand.ask)}）`;
  spendOut(s, v, cand.ask);
  (t.artists ??= []).push({ id: cand.id, area: cand.area, pop: cand.pop, skill: cand.skill, pot: cand.pot, stamina: 85, morale: 65, loyalty: 55, since: day, end: day + TALENT.contractDays, plan: "normal" });
  t.cands = t.cands!.filter((c) => c.id !== cand.id);
  addLog(s, "info", `🎤 ${nameOf(cand.id)} 簽約加入事務所（${SPECIALTY_NAME[cand.area]}，簽約金 ${money(cand.ask)}）。`);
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

export function renew(s: MallState, v: GState, id: unknown, day: number): Err {
  const a = find(v, id);
  if (!a) return "沒有這位藝人";
  if (a.end - day > 60) return "合約剩 60 天內才能續約";
  const fee = Math.round(askOf(a.pop, a.pot) * TALENT.renewMult);
  if (walletOf(s, v) < fee) return `資金不足（續約金 ${money(fee)}）`;
  spendOut(s, v, fee);
  a.end += TALENT.contractDays;
  a.loyalty = Math.min(100, a.loyalty + 5);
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
    for (const l of logs) addLog(s, "info", l.replace(ID_RE, nameOf));
    return out;
  },
  act(s, v, _key, action, args, day) {
    switch (action) {
      case "setSpecialty":
        return setSpecialty(v, args.area);
      case "audition":
        return audition(s, v, args.tier, day);
      case "sign":
        return sign(s, v, args.id, day);
      case "release":
        return release(s, v, args.id);
      case "renew":
        return renew(s, v, args.id, day);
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
