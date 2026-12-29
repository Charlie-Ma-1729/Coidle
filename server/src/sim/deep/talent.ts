// talent（藝人經紀事務所）的深度模擬：選專攻、徵選、簽約、排案子、課程、休養、續約／解約、增設練習室與錄音室。
// 每日推進（藝人工作、上課、體力士氣、收案子報酬）在 shared 的 talentDay（純函式）；這裡只處理玩家動作與日誌。
// 錢一律走 wallet（pay／walletOf），不新增資金路徑；案子報酬是系統發放的收入，由報酬倍率、體力與錄音室檔期限制，平衡見 docs/venture-talent.md。
import { assetCost } from "../../../../shared/src/game/ventureKit";
import {
  BOOKING_FEE,
  BOOKING_SLOT_HOURS,
  HOUSE,
  HOUSE_FILM_PREFIX,
  facilityOf,
  facilitySellBlocker,
  filmHeat,
  houseFilmOf,
  isLeased,
  jobBlocker,
  priceMultOf,
  startSpecialJob,
  JOB_BY_ID,
  LESSONS,
  SPECS,
  alumniOf,
  areasOf,
  artistAreas,
  SUB,
  SUB_COMPAT,
  auditionDiscount,
  instantBuildEnabled,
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
  applyRole,
  SPLIT_RULE,
  WALKIN,
  wantSplit,
  splitOf,
  leaveRoster,
  runsOf,
  usedSlots,
  loadOf,
  stageOf,
  normalizeArtist,
  dayOfTick,
  CAREER,
  fansOf,
  rosterMax,
  startJob,
  startOfferJob,
  talentDay,
  tStrHash,
  jobQuality,
  studiosOf,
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
import { cHash, hitRoll, starOf, HIT_NAME, HIT_POP } from "../../../../shared/src/game/deep/talentCareer";
import { addLog } from "../state";
import { credit, pay, walletOf } from "../wallet";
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
  delete t.pending;
  return null;
}

export function audition(s: MallState, v: GState, tier: unknown, day: number, area?: unknown): Err {
  const t = deepOf(v);
  const n = Number(tier);
  if (n !== 1 && n !== 2 && n !== 3) return "徵選等級要是 1、2、3";
  if (!t.area) return "先選專攻領域";
  if (t.pending) return `上一場徵選還在進行中（剩 ${Math.max(1, t.pending.due - day)} 天）`;
  const want = (area ?? t.area) as Specialty;
  if (!areasOf(t).includes(want)) return "這個領域不是你的專攻";
  const fee = Math.round(TALENT.audition[n] * (1 - auditionDiscount(t)));
  if (walletOf(s, v) < fee) return `資金不足（徵選費 ${money(fee)}）`;
  spendOut(s, v, fee);
  t.seq = (t.seq ?? 0) + 1;
  t.auditionDay = day;
  const drawn = drawCands(want, n, s.seed, day, t.seq, new Set(artistsOf(v).map((a) => a.id)), TALENT.candCount, alumniOf(t));
  if (instantBuildEnabled(s)) t.cands = drawn;
  else t.pending = { due: day + TALENT.auditionDays[n], cands: drawn };
  return null;
}

const offerOf = (x: unknown): number => Math.min(TALENT.offerMax, Math.max(TALENT.offerMin, Number.isFinite(Number(x)) && Number(x) > 0 ? Number(x) : 1));

/** 從別家轉籍過來（上門自薦）：保留人氣實力與經歷，重新起約 */
export function joinArtist(s: MallState, v: GState, from: TalentArtist, splitRaw: number, fee: number, day: number): Err {
  const t = deepOf(v);
  if (!areasOf(t).includes(from.area)) return `你的事務所沒有${SPECIALTY_NAME[from.area]}這個專攻`;
  if (artistsOf(v).length >= rosterMax(v)) return `事務所最多 ${rosterMax(v)} 位藝人（增設練習室可以多收）`;
  if (artistsOf(v).some((a) => a.id === from.id)) return "這位已經在你旗下";
  if (walletOf(s, v) < fee) return `資金不足（簽約金 ${money(fee)}）`;
  spendOut(s, v, fee);
  const split = Math.min(CAREER.maxSplit, Math.max(CAREER.minSplit, splitRaw || CAREER.defaultSplit));
  (t.artists ??= []).push({
    ...structuredClone(from),
    stamina: 85,
    morale: 70,
    loyalty: Math.round(Math.min(90, Math.max(30, 55 + (split - CAREER.defaultSplit) * 100))),
    since: day,
    end: day + TALENT.contractDays,
    stageSince: day,
    split,
    ...(from.debut === undefined ? {} : { debut: Math.min(from.debut, day) }),
    ...(from.lastWork === undefined ? {} : { lastWork: Math.min(from.lastWork, day) }),
  });
  addLog(s, "info", `🎤 ${nameOf(from.id)} 轉籍加入事務所（簽約金 ${money(fee)}，分成 ${Math.round(split * 100)}%）。`);
  return null;
}

/** 收下上門自薦的藝人：分成要開到他期望的數字 */
export function signWalkin(s: MallState, v: GState, id: unknown, splitRaw: unknown, day: number): Err {
  const t = deepOf(v);
  const w = t.walkins?.find((x) => x.a.id === String(id) && x.until > day);
  if (!w) return "這位已經去別家了";
  const split = Number(splitRaw);
  if (!(split >= wantSplit(w.a))) return `對方要分成 ${Math.round(wantSplit(w.a) * 100)}% 以上`;
  const err = joinArtist(s, v, w.a, split, Math.round(askOf(w.a.pop, w.a.pot) * WALKIN.fee), day);
  if (!err) t.walkins = t.walkins!.filter((x) => x !== w);
  return err;
}

/** 簽約洽談：出價倍率（0.8–1.4）要達到對方的門檻；被拒不扣錢、3 天內不再談（結果寫進日誌）。出價高的藝人起始忠誠也高 */
export function sign(s: MallState, v: GState, id: unknown, day: number, offerRaw?: unknown, splitRaw?: unknown): Err {
  const t = deepOf(v);
  const cand = t.cands?.find((c) => c.id === String(id));
  if (!cand) return "這位不在候選名單裡";
  if (!areasOf(t).includes(cand.area)) return "這個領域已不是你的專攻";
  if (artistsOf(v).length >= rosterMax(v)) return `事務所最多 ${rosterMax(v)} 位藝人（增設練習室可以多收）`;
  if ((t.locks?.[cand.id] ?? 0) > day) return `對方還在生氣，${t.locks![cand.id]! - day} 天後再談`;
  const offer = offerOf(offerRaw);
  const price = Math.round(cand.ask * offer);
  if (walletOf(s, v) < price) return `資金不足（簽約金 ${money(price)}）`;
  const split = Math.min(CAREER.maxSplit, Math.max(CAREER.minSplit, Number.isFinite(Number(splitRaw)) && Number(splitRaw) > 0 ? Number(splitRaw) : CAREER.defaultSplit));
  // 分成給得多，門檻就低
  if (offer < signThreshold(cand.id, day, s.seed) - (split - CAREER.defaultSplit)) {
    (t.locks ??= {})[cand.id] = day + TALENT.lockDays;
    addLog(s, "info", `🤝 ${nameOf(cand.id)} 拒絕了出價 ×${offer.toFixed(2)} 的條件，${TALENT.lockDays} 天內不再談。`);
    return null;
  }
  spendOut(s, v, price);
  const stage = cand.tier === 1 ? "trainee" : cand.tier === 2 ? "junior" : "regular";
  // 有些人進公司前就有第二把刷子（養成所、現役的比例高）
  const innate = [...cand.id].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const sub = innate % 100 < 6 * cand.tier ? [SUB_COMPAT[cand.area][innate % SUB_COMPAT[cand.area].length]!] : undefined;
  (t.artists ??= []).push({ ...(sub ? { sub } : {}), id: cand.id, area: cand.area, pop: cand.pop, skill: cand.skill, pot: cand.pot, stamina: 85, morale: 65, loyalty: Math.round(Math.min(90, Math.max(30, 55 + (offer - 1) * 60))), since: day, end: day + TALENT.contractDays, plan: "normal", stage, stageSince: day, split, ...(stage === "regular" ? { debut: day - CAREER.newRankDays, done: 12 } : {}) });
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
  leaveRoster(deepOf(v), a, "release");
  addLog(s, "info", `${nameOf(a.id)} 解約離開事務所（違約金 ${money(fee)}）。`);
  return null;
}

/** 續約談判：剩 60 天內；出價倍率對上門檻（忠誠、士氣高好談）才成；失敗忠誠 −6、2 天內不能再談 */
export function renew(s: MallState, v: GState, id: unknown, day: number, offerRaw?: unknown, long?: unknown): Err {
  const a = find(v, id);
  if (!a) return "沒有這位藝人";
  if (a.end - day > 60) return "合約剩 60 天內才能續約";
  if ((a.renewLock ?? 0) > day) return "剛談崩，過兩天再談";
  const offer = offerOf(offerRaw);
  const wantLong = long === true || long === 1;
  const fee = Math.round(askOf(a.pop, a.pot) * TALENT.renewMult * offer * (wantLong ? SPLIT_RULE.longFee : 1));
  if (walletOf(s, v) < fee) return `資金不足（續約金 ${money(fee)}）`;
  const split = splitOf(a);
  if (wantLong && (split < SPLIT_RULE.longSplit || a.loyalty < SPLIT_RULE.longLoyalty)) {
    a.renewLock = day + 2;
    addLog(s, "info", `🤝 ${nameOf(a.id)} 不願意簽三年長約（要分成 ${SPLIT_RULE.longSplit * 100}% 以上、忠誠 ${SPLIT_RULE.longLoyalty} 以上）。`);
    return null;
  }
  const fedUp = split < SPLIT_RULE.refuseSplit && a.loyalty < SPLIT_RULE.refuseLoyalty;
  if (fedUp || offer < renewThreshold(a, day, s.seed) - (split - CAREER.defaultSplit) * 0.8) {
    a.renewLock = day + 2;
    a.loyalty = Math.max(0, a.loyalty - 6);
    addLog(s, "info", `🤝 ${nameOf(a.id)} 對續約條件（×${offer.toFixed(2)}）不滿意，談判破局。`);
    return null;
  }
  spendOut(s, v, fee);
  a.end += wantLong ? SPLIT_RULE.longDays : TALENT.contractDays;
  a.grudge = (a.grudge ?? 0) / 2;
  delete a.seeking;
  if (wantLong) a.long = true;
  else delete a.long;
  a.loyalty = Math.min(100, a.loyalty + 5);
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
  const have = areasOf(t);
  if (!(SPECIALTIES as readonly string[]).includes(String(area)) || have.includes(area as Specialty)) return "要選另一個領域";
  if (s.level < TALENT.secondMinLevel) return `商場要 Lv${TALENT.secondMinLevel} 才能開新部門`;
  const need = TALENT.secondMinArtists * have.length;
  if (artistsOf(v).length < need) return `事務所至少要有 ${need} 位藝人才撐得起新部門`;
  const fee = TALENT.secondFee * have.length;
  if (walletOf(s, v) < fee) return `資金不足（${money(fee)}）`;
  spendOut(s, v, fee);
  if (!t.area2) t.area2 = area as Specialty;
  else (t.more ??= []).push(area as Specialty);
  return null;
}

/** 送藝人進修副專長：付學費、佔檔期，90 天後學成 */
export function study(s: MallState, v: GState, id: unknown, area: unknown): Err {
  const a = artistsOf(v).find((x) => x.id === id);
  if (!a) return "沒有這位藝人";
  const to = area as Specialty;
  if (a.study) return "正在進修中";
  if (artistAreas(a).includes(to)) return "已經有這個專長";
  if ((a.sub?.length ?? 0) >= SUB.max) return `副專長最多 ${SUB.max} 個`;
  if (!SUB_COMPAT[a.area].includes(to)) return "這個組合業界沒有人這樣培養";
  if (usedSlots(a) + SUB.load > CAREER.slots) return "檔期排不下進修";
  if (walletOf(s, v) < SUB.fee) return `資金不足（${money(SUB.fee)}）`;
  spendOut(s, v, SUB.fee);
  a.study = { area: to, left: SUB.studyDays };
  addLog(s, "info", `📚 ${nameOf(a.id)} 開始進修${SPECIALTY_NAME[to]}（${SUB.studyDays} 天）。`);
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
  if (ms.some((a) => runsOf(a!).length || a!.lesson)) return "成員有案子或課程在進行，等結束再成立";
  if (ms.some((a) => stageOf(a!) === "trainee")) return "研修生還不能組團";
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
  const busy = artistsOf(v).some((a) => g.members.includes(a.id) && runsOf(a).some((r) => JOB_BY_ID[r.id]?.group));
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

/**
 * 商場場地演出（掛點：FacilityBooking.kind="artist"）：在自家活動場地／會議中心明天的空檔排一場藝人演出。
 * 場租＝標準場租 ×（1＋人氣加成），進商場營收（既有的 settleBookings 結算，不是新資金路徑）；藝人拿演出費（案子報酬）。
 * 只用已經補好的檔期（≤ bookedDay），不碰設施的預約補齊邏輯。
 */
export function bookVenue(s: MallState, v: GState, artistId: unknown, kind: unknown, day: number): Err {
  const a = find(v, artistId);
  if (!a) return "沒有這位藝人";
  const k = String(kind);
  if (k !== "event_space" && k !== "conference") return "場地要是活動場地或會議中心";
  const f = facilityOf(s, k);
  if (!f || f.building || f.units <= 0) return `商場還沒有${k === "event_space" ? "活動場地" : "會議中心"}`;
  if (isLeased(f)) return "這個場地已招商給營運商，檔期不歸你";
  const ops = (f.ops ??= {});
  const target = day + 1;
  if ((ops.bookedDay ?? -1) < target) return "明天的檔期還沒開放預約，等商場過一天再排";
  const hours = BOOKING_SLOT_HOURS[k]!;
  const list = (ops.bookings ??= []);
  let found: { unit: number; slot: number } | null = null;
  for (let slot = hours.length - 1; slot >= 0 && !found; slot--) {
    for (let unit = 0; unit < f.units && !found; unit++) if (!list.some((b) => b.day === target && b.unit === unit && b.slot === slot)) found = { unit, slot };
  }
  if (!found) return "明天的檔期都被訂滿了";
  const job = JOB_BY_ID.xvenue!;
  const why = startSpecialJob(v, a, job, day, s.seed, 1);
  if (why) return why;
  const fee = Math.round((BOOKING_FEE[k]! * (priceMultOf(f) * (1 + Math.min(HOUSE.venueCap, a.pop / HOUSE.venuePopDiv)))) / 100) * 100;
  list.push({ day: target, unit: found.unit, slot: found.slot, kind: "artist", client: nameOf(a.id), fee });
  deepOf(v).venues = (deepOf(v).venues ?? 0) + 1;
  addLog(s, "info", `🎪 ${nameOf(a.id)} 明天在商場${k === "event_space" ? "活動場地" : "會議中心"}演出（場租 ${money(fee)} 進商場）。`);
  return null;
}

const FILM_TITLES = ["夜明けの交差点", "ネオン横丁の約束", "星屑ラジオ", "最後の改札", "路地裏のコンチェルト", "はちみつ色の午後", "夏の終わりの二重奏", "さよならバスターミナル", "雨上がりのスクリーン", "月曜日のアンコール"];
/** 自製電影：付製作費、主演 1–3 位藝人拍 10 天；殺青日（daily）自動排進自家影城一廳，上映 14 天 */
export function makeFilm(s: MallState, v: GState, ids: unknown, day: number): Err {
  const t = deepOf(v);
  if (t.film) return "已經有一部電影在拍了";
  const cast = Array.isArray(ids) ? [...new Set(ids.map(String))] : [];
  if (cast.length < HOUSE.filmMin || cast.length > HOUSE.filmMax) return `主演要 ${HOUSE.filmMin}–${HOUSE.filmMax} 位藝人`;
  const as = cast.map((id) => find(v, id));
  if (as.some((a) => !a)) return "有藝人不在事務所裡";
  const cin = facilityOf(s, "cinema");
  if (!cin || cin.building || cin.units <= 0) return "商場還沒有影城";
  if (isLeased(cin)) return "影城已招商給營運商，不能排自製片";
  if (walletOf(s, v) < HOUSE.filmFee) return `資金不足（製作費 ${money(HOUSE.filmFee)}）`;
  const job = JOB_BY_ID.xfilm!;
  for (const a of as) {
    const why = jobBlocker(v, a!, job, day, "special");
    if (why) return `${nameOf(a!.id)}：${why}`;
  }
  spendOut(s, v, HOUSE.filmFee);
  for (const a of as) startSpecialJob(v, a!, job, day, s.seed, HOUSE.filmDays);
  const star = nameOf(cast[0]!);
  const title = FILM_TITLES[Math.abs(s.seed + day + (t.films ?? 0) * 3) % FILM_TITLES.length]!;
  t.film = { name: `${title}`, cast, ready: day + HOUSE.filmDays, heat: filmHeat(as.map((a) => a!.pop)) };
  addLog(s, "info", `🎥 自製電影「${title}」開拍（主演 ${star}${cast.length > 1 ? ` 等 ${cast.length} 位` : ""}，製作費 ${money(HOUSE.filmFee)}，${HOUSE.filmDays} 天後上映）。`);
  return null;
}

/** 殺青日把片掛進影城：優先放沒有自製片的廳；寫成 `h:` 片 id（見 facilityOps.houseFilmOf） */
function releaseFilm(s: MallState, v: GState, day: number): void {
  const t = deepOf(v);
  const m = t.film;
  if (!m || day < m.ready) return;
  t.film = undefined;
  const cin = facilityOf(s, "cinema");
  if (!cin || cin.building || cin.units <= 0 || isLeased(cin)) {
    addLog(s, "info", `🎥 「${m.name}」殺青了，但影城已經不能放（沒有影城或已招商），改成串流發行，沒有票房。`);
    return;
  }
  const ops = (cin.ops ??= {});
  const films = (ops.films ??= []);
  while (films.length < cin.units) films.push("");
  let idx = films.findIndex((id, i) => i < cin.units && !houseFilmOf(id, day));
  if (idx < 0) idx = 0;
  films[idx] = `${HOUSE_FILM_PREFIX}${Math.round(m.heat * 100)}:${day + HOUSE.filmRun}:${m.name}`;
  t.films = (t.films ?? 0) + 1;
  t.screening = { name: m.name, until: day + HOUSE.filmRun };
  addLog(s, "info", `🎬 自製電影「${m.name}」在影城第 ${idx + 1} 廳上映（熱度 ×${m.heat.toFixed(2)}，${HOUSE.filmRun} 天）。`);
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
  const cost = assetCost(asset, have);
  if (walletOf(s, v) < cost) return `資金不足（${asset.name} ${money(cost)}）`;
  spendOut(s, v, cost);
  v.assets[asset.id] = have + 1;
  return null;
}

export function sellFacility(s: MallState, v: GState, id: unknown): Err {
  const asset = SPECS.talent?.assets.find((x) => x.id === String(id));
  if (!asset || (asset.id !== "rehearsal" && asset.id !== "studio")) return "沒有這種設施";
  const why = facilitySellBlocker(v, asset.id);
  if (why) return why;
  const refund = asset.cost * asset.refund;
  credit(s, v, refund);
  s.today.repairs = Math.max(0, s.today.repairs - refund); // 回收款沖掉當天費用，不當營收（同通用事業賣資產）
  v.profit += refund;
  v.assets[asset.id] = (v.assets[asset.id] ?? 0) - 1;
  return null;
}

/** 開付費後援會：之後每天收會費（會員數跟著粉絲與活動量走） */
export function openFanclub(s: MallState, v: GState, id: unknown, day: number): Err {
  const a = find(v, id);
  if (!a) return "沒有這位藝人";
  if (a.fan) return "已經有後援會了";
  if (a.pop < TALENT.fanMinPop) return `人氣要 ${TALENT.fanMinPop} 以上才有人願意付費`;
  a.fan = { since: day, members: Math.round(fansOf(a) * TALENT.fanRate * 0.4) };
  addLog(s, "info", `💗 ${nameOf(a.id)} 的付費後援會開張了。`);
  return null;
}

/** 發單曲：先付製作費，銷售看人氣與運氣，分 60 天入帳 */
export function releaseSong(s: MallState, v: GState, id: unknown, day: number): Err {
  const a = find(v, id);
  if (!a) return "沒有這位藝人";
  if (a.song && a.song.until > day) return "上一張還在銷售期";
  if (stageOf(a) === "trainee" || stageOf(a) === "junior") return "出道後才能發單曲";
  if (a.pop < TALENT.songMinPop) return `人氣要 ${TALENT.songMinPop} 以上`;
  if ((v.assets.studio ?? 0) <= 0) return "需要自家錄音室";
  if (walletOf(s, v) < TALENT.songFee) return `資金不足（製作費 ${money(TALENT.songFee)}）`;
  spendOut(s, v, TALENT.songFee);
  const hit = hitRoll(cHash(s.seed ^ tStrHash(a.id), day * 67), 0.7 + a.skill / 160, starOf(s.seed, tStrHash(a.id)));
  const total = fansOf(a) * TALENT.songPerFan[hit]!;
  a.song = { until: day + TALENT.songDays, daily: Math.round(total / TALENT.songDays) };
  a.pop = Math.min(100, a.pop + HIT_POP[hit] * 0.8 * Math.max(0, 1 - a.pop / 105));
  addLog(s, "info", `💿 ${nameOf(a.id)} 發行單曲：${HIT_NAME[hit]}（預估銷售 ${money(total)}）。`);
  return null;
}

/** 自辦個人活動：先付場地與製作費，14 天後收票房（可能賠） */
export function soloEvent(s: MallState, v: GState, id: unknown, day: number): Err {
  const a = find(v, id);
  if (!a) return "沒有這位藝人";
  if (a.pop < TALENT.soloMinPop) return `人氣要 ${TALENT.soloMinPop} 以上`;
  const job = JOB_BY_ID.ownevent!;
  if (runsOf(a).some((r) => r.id === "ownevent")) return "已經在籌備活動了";
  const why = jobBlocker(v, a, job, day);
  if (why) return why;
  if (walletOf(s, v) < TALENT.soloFee) return `資金不足（場地與製作費 ${money(TALENT.soloFee)}）`;
  spendOut(s, v, TALENT.soloFee);
  a.jobs = [...runsOf(a), { id: "ownevent", start: day, due: day + job.days, q: jobQuality(a, job, studiosOf(v), s.seed, day) }];
  delete a.job;
  return null;
}

export const talentSim: DeepSim = {
  init(_s, v) {
    v.deep ??= {};
    v.deep.talent = { artists: [], cands: [], seq: 0, auto: false } satisfies TalentDeep;
    v.assets.rehearsal = Math.max(1, v.assets.rehearsal ?? 0);
  },
  daily(s, v, _key, c: GCtx, _base: GDay): GDay {
    const dt = deepOf(v);
    if (dt.pending && dt.pending.due <= c.day) {
      dt.cands = dt.pending.cands;
      delete dt.pending;
      addLog(s, "info", `🔍 徵選結果出爐：${dt.cands.length} 位候選人到櫃台等你洽談。`);
    }
    const { logs, ...out } = talentDay(v, c, s.seed);
    for (const l of logs) addLog(s, "info", l.replace(ID_RE, nameOf).replace(GID_RE, groupName));
    releaseFilm(s, v, c.day);
    return out;
  },
  act(s, v, _key, action, args, day) {
    for (const a of artistsOf(v)) normalizeArtist(a, day);
    switch (action) {
      case "apply": {
        const a = find(v, args.id);
        const job = JOB_BY_ID[String(args.job)];
        if (!a) return "沒有這位藝人";
        if (!job) return "沒有這個案子";
        return applyRole(v, a, job, day);
      }
      case "setSplit": {
        const a = find(v, args.id);
        const x = Number(args.split);
        if (!a) return "沒有這位藝人";
        if (!(x >= CAREER.minSplit && x <= CAREER.maxSplit)) return "分成比例超出範圍";
        const old = a.split ?? CAREER.defaultSplit;
        if (x < old) {
          a.loyalty = Math.max(0, a.loyalty - (old - x) * 80);
          a.morale = Math.max(0, a.morale - (old - x) * 50);
        }
        a.split = x;
        return null;
      }
      case "openFanclub":
        return openFanclub(s, v, args.id, day);
      case "releaseSong":
        return releaseSong(s, v, args.id, day);
      case "soloEvent":
        return soloEvent(s, v, args.id, day);
      case "setSpecialty":
        return setSpecialty(v, args.area);
      case "audition":
        return audition(s, v, args.tier, day, args.area);
      case "sign":
        return sign(s, v, args.id, day, args.offer, args.split);
      case "release":
        return release(s, v, args.id);
      case "renew":
        return renew(s, v, args.id, day, args.offer, args.long);
      case "signWalkin":
        return signWalkin(s, v, args.id, args.split, day);
      case "graduate":
        return graduate(s, v, args.id);
      case "study":
        return study(s, v, args.id, args.area);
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
      case "bookVenue":
        return bookVenue(s, v, args.artist, args.kind, day);
      case "makeFilm":
        return makeFilm(s, v, args.ids, day);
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
        const runs = a ? runsOf(a) : [];
        const at = args.job === undefined ? 0 : runs.findIndex((r) => r.id === String(args.job));
        if (!a || !runs[at]) return "這位藝人沒有進行中的案子";
        a.jobs = runs.filter((_, i) => i !== at);
        a.morale = Math.max(0, a.morale - 3);
        return null;
      }
      case "lesson":
        return lesson(s, v, args.id, args.kind, day);
      case "setPlan": {
        const a = find(v, args.id);
        if (!a) return "沒有這位藝人";
        if (!["rest", "normal", "push"].includes(String(args.plan))) return "計畫要是 rest／normal／push";

        a.plan = args.plan as TalentPlan;
        return null;
      }
      case "setAuto":
        deepOf(v).auto = !!args.on;
        return null;
      case "buildFacility":
        return buildFacility(s, v, args.id);
      case "sellFacility":
        return sellFacility(s, v, args.id);
      default:
        return "沒有這個動作";
    }
  },
};
