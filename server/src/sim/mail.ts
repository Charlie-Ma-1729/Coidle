import { ALLIANCE_MAX_ACTIVE, PROMO_BY_ID, nearbyDef, nearbyEventMult, nearbyEventPersonas, dayOfTick, jointById, tenderById, EVENT_BY_ID, JOINT_PROMO_MULT, JOINT_PROMO_TICKS, SHOCK_KINDS, SUPPLIER_BY_ID, TICKS_PER_DAY, WEATHER_NAMES, supplierState, taxPortion, CONSUMPTION_STANDARD, type GState, type MallState, type ShockKind, EXPOSED_REP, SMEAR_TOPICS, SMEAR_HIT, WEEKLY_MULT, TROLL_PRAISE, TROLL_SCALES, trollScaleOf, TROLL_HIT, TROLL_EXPOSED_REP, POST_TYPES, REPLY_REWARD_REP, SOCIAL, TIME_SCALE, PERSONA_IDS, REVIEW_DEADLINE_TICKS, brandOf, clampBrand, timeInfo } from "@coidle/shared";
import { applyEffects, applyIndexDelta, spawnEvent } from "./events";
import { createRng, hash32 } from "./rng";
import { addLog, nextId } from "./state";
import { rowdyStatement, startRowdy } from "./rowdy";
import { applyCmPay } from "./commission";
import { applyChainSettle } from "./chainStore";
import { credit } from "./wallet";
import { scandalize, auditMall } from "./shady";

// 跨商場的信件：伺服器層把「寄給這座商場、已到期」的信交給商場，由這裡轉成這座商場自己的變化。
// 信件的內容全部經過伺服器驗證與夾限；模擬本身不知道對方是誰、也讀不到對方的狀態。

export interface Mail {
  id: number;
  kind: string;
  payload: Record<string, unknown>;
}

const MAX_NOTICES = 20;
const num = (v: unknown, lo: number, hi: number): number => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0);
const str = (v: unknown, max = 120): string => (typeof v === "string" ? v.slice(0, max) : "");

function notice(s: MallState, text: string, extra?: { from?: string; persona?: string }): void {
  s.world.notices.unshift({ tick: s.tick, text, ...extra });
  if (s.world.notices.length > MAX_NOTICES) s.world.notices.length = MAX_NOTICES;
  if (s.today.systemNotes.length < 8) s.today.systemNotes.push(text);
  addLog(s, "info", `🌐 ${text}`);
}

/** 把一封信套用到商場。不認得的種類一律忽略（只算收過一封）。 */
export function applyMail(s: MallState, mail: Mail): void {
  s.world.mailCount += 1;
  const p = mail.payload;
  switch (mail.kind) {
    case "season_reward": {
      const funds = Math.round(num(p.funds, 0, 50_000_000));
      const rank = Math.round(num(p.rank, 1, 999));
      const of = Math.round(num(p.of, 1, 999));
      const season = Math.round(num(p.season, 0, 9999));
      const title = str(p.title, 20) || "參賽商場";
      s.funds += funds;
      s.world.seasons.unshift({ season, rank, of, title, reward: funds });
      if (s.world.seasons.length > 12) s.world.seasons.length = 12;
      notice(s, `第 ${season + 1} 季結算：在 ${of} 座商場中名列第 ${rank}，獲得「${title}」與獎金 ¥${funds.toLocaleString("en-US")}。`);
      break;
    }
    case "notice":
      notice(s, str(p.text));
      break;
    // 合資：夥伴收到利潤分配（net 已經扣過手續費）或解散清算；進集團庫（沒有分配制就進商場現金）
    case "jv_payout":
    case "jv_settle": {
      const net = Math.round(num(p.net, 0, 1e13));
      const id = String(Math.round(num(p.dealId, 0, 1e9)));
      const name = str(p.ventureName, 40) || "合資事業";
      if (s.group && s.group.treasury !== undefined) s.group.treasury += net;
      else s.funds += net;
      const st = s.group?.jvStakes?.[id];
      if (st) st.received += net;
      if (mail.kind === "jv_settle" && s.group?.jvStakes) delete s.group.jvStakes[id];
      if (net > 0 || mail.kind === "jv_settle") notice(s, mail.kind === "jv_settle" ? `合資事業「${name}」已解散，清算收到 ¥${net.toLocaleString("en-US")}（已扣手續費）。` : `合資事業「${name}」分配利潤 ¥${net.toLocaleString("en-US")}（已扣手續費）。`);
      break;
    }
    // Overseer 調整天氣：用現有的 weather 效果（會取代原本的天氣修飾值）
    case "admin_weather": {
      const kind = str(p.kind, 10);
      if (!["clear", "cloudy", "rain", "storm"].includes(kind)) break;
      const temp = Math.round(num(p.temp, -10, 42));
      const ticks = Math.round(num(p.ticks, 12, 864));
      const rng = createRng(hash32(s.seed ^ 0x57ea, s.tick));
      applyEffects(s, [{ t: "weather", kind: kind as never, temp, ticks }], rng);
      notice(s, `天氣有了變化：${WEATHER_NAMES[kind as never] ?? kind}，氣溫約 ${temp}°C，預計持續 ${Math.round(ticks / 12)} 小時。`);
      break;
    }
    // Overseer 觸發一個事件（內建、AI 或手寫的都可以）
    case "admin_event": {
      const def = EVENT_BY_ID[str(p.eventId, 60)];
      if (!def) break;
      const rng = createRng(hash32(s.seed ^ 0x3e11, s.tick));
      spawnEvent(s, def, rng);
      break;
    }
    // Overseer 對某家供應商手動加一段衝擊（取代該供應商目前的衝擊；到期自然結束）
    case "admin_supply_shock": {
      const def = SUPPLIER_BY_ID[str(p.supplierId, 40)];
      const kind = str(p.kind, 20) as ShockKind;
      const st = def ? supplierState(s, def.id) : undefined;
      if (!def || !st || !(kind in SHOCK_KINDS)) break;
      const days = Math.round(num(p.days, 1, 10)) || 3;
      const k = SHOCK_KINDS[kind];
      const fill = num(p.fill, 0, 1);
      st.shock = { id: `admin:${mail.id}`, kind, warnTick: s.tick, startTick: s.tick, endTick: s.tick + days * TICKS_PER_DAY, fill, ...(k.price ? { priceMult: k.price[0] } : {}) };
      st.lastShockId = st.shock.id;
      notice(s, `${k.icon}「${def.name}」${k.startText}（預計 ${days} 天）。`);
      break;
    }
    // 有人派人來鬧場（暗潮湧動）：伺服器已決定保全有沒有抓到；出手者匿名
    case "rowdy_hit": {
      const scale = p.scale === 1 || p.scale === 3 ? p.scale : 2;
      startRowdy(s, { id: num(p.id, 0, 1e12), scale, c: num(p.c, 0, 1) * (num(p.boost, 0.5, 2) || 1), gang: p.gang === true });
      break;
    }
    // 被人拿狀況做文章（爆料者匿名）。公關部能壓低傷害
    case "smear_hit": {
      const def = SMEAR_TOPICS.find((x) => x.id === p.topic);
      if (!def) break;
      const weekly = p.weekly === true;
      const d = SMEAR_HIT;
      const k = num(p.c, 0, 1) * Math.min(1, Math.max(0.3, num(p.damage, 0, 1))) * (weekly ? WEEKLY_MULT : 1);
      const rng = createRng(hash32(s.seed ^ 0x2b1f, s.tick));
      applyEffects(
        s,
        [
          { t: "traffic", persona: "all", mult: 1 - (1 - d.trafficMult) * k, ticks: d.ticks },
          { t: "index", which: "localRep", amount: d.rep * k },
        ],
        rng,
      );
      s.smear = { from: s.tick, until: s.tick + d.ticks, weekly };
      notice(s, weekly ? `📰 週刊跟進報導「${def.headline}」，事情鬧大了。` : `📣 網路上有人爆料「${def.headline}」，不少人信了。`);
      break;
    }
    // 水軍：灌自己好評，或被人灌負評
    case "troll_praise":
    case "troll_hit": {
      const good = mail.kind === "troll_praise";
      const d = good ? TROLL_PRAISE : TROLL_HIT;
      const k = TROLL_SCALES[trollScaleOf(p.scale)].effect * (good ? 1 : num(p.c, 0, 1) * Math.min(1, Math.max(0.3, num(p.damage, 0, 1))));
      const rng = createRng(hash32(s.seed ^ 0x2b20, s.tick));
      applyEffects(
        s,
        [
          { t: "traffic", persona: "all", mult: 1 + (d.trafficMult - 1) * k, ticks: d.ticks },
          { t: "index", which: "localRep", amount: d.rep * k },
        ],
        rng,
      );
      s.trolls = { until: s.tick + d.ticks, good };
      notice(s, good ? "📱 網路上突然多了很多好評。" : "📱 網路上突然湧出一批負評，看起來像有組織的。");
      break;
    }
    // 有人向國稅局檢舉：帳上真的有問題才查得出東西
    case "scandal":
      scandalize(s, dayOfTick(s.tick));
      notice(s, p.real === true ? "📰 集團的黑料被人爆給媒體，股權估值下跌。" : "⚖️ 爆出去的料查無實據，反被求償、上了新聞。");
      break;
    // 町聲：官方帳號發文／回覆客訴的小幅效果。效果只看類型，不看文字
    case "social_effect": {
      // 集團／事業官方帳號：品牌分數與該事業的短期營收
      if (p.type === "rowdy_statement") {
        rowdyStatement(s, typeof p.rep === "number" && p.rep > 0);
        break;
      }
      if (p.type === "brand") {
        if (s.group) s.group.brand = { ...s.group.brand, score: clampBrand(brandOf(s.group) + num(p.amount, 0, 1)) };
        const v = typeof p.venture === "string" && Object.hasOwn(s.ventures ?? {}, p.venture) ? (s.ventures as Record<string, { promo?: { until: number; mult: number } }>)[p.venture] : undefined;
        if (v && typeof p.mult === "number") v.promo = { until: timeInfo(s.tick).day + 2, mult: num(p.mult, 1, 1.03) };
        break;
      }
      // 老闆的個人貼文：影響小、不疊加，和官方帳號的加成分開算
      if (p.type === "personal") {
        const mult = num(p.traffic, 1 - SOCIAL.personTraffic, 1 + SOCIAL.personTraffic);
        s.modifiers = s.modifiers.filter((m) => !(m.kind === "traffic" && m.tag === "me"));
        // 一天結算一次，所以管到下次結算（真實一天）
        if (mult !== 1) s.modifiers.push({ kind: "traffic", persona: "all", mult, endTick: s.tick + TICKS_PER_DAY * TIME_SCALE, tag: "me" });
        const amount = typeof p.rep === "number" ? Math.min(SOCIAL.personRep, Math.max(-SOCIAL.personRep, p.rep)) : 0;
        if (amount) applyEffects(s, [{ t: "index", which: "localRep", amount }], createRng(hash32(s.seed ^ 0x2b31, s.tick)));
        break;
      }
      const def = POST_TYPES.find((x) => x.id === p.type);
      // 伺服器依時機算好的數值優先；舊信件只有類型
      // 只有吵架的風向可以讓客人變少
      // 主貼文的客流效果在 ±3% 以內，而且不疊加：新的一則蓋掉上一則
      const traffic = typeof p.traffic === "number" ? num(p.traffic, def ? 0.97 : p.type === "feud" ? 0.95 : 1, def ? 1.03 : 1.05) : (def?.traffic ?? 1);
      if (def) {
        s.modifiers = s.modifiers.filter((m) => !(m.kind === "traffic" && m.tag === "post"));
        if (traffic !== 1) s.modifiers.push({ kind: "traffic", persona: "all", mult: traffic, endTick: s.tick + TICKS_PER_DAY, tag: "post" });
      }
      const days = p.type === "feud" ? num(p.days, 1, 3) : 1;
      if (typeof p.mood === "number") s.buzz = { stars: Math.min(1, Math.max(-1, p.mood)), until: s.tick + TICKS_PER_DAY * days };
      const rep = typeof p.rep === "number" ? Math.min(2, Math.max(-1, p.rep)) : def ? def.rep : p.type === "reply" ? REPLY_REWARD_REP : 0;
      const rng = createRng(hash32(s.seed ^ 0x2b31, s.tick));
      applyEffects(
        s,
        [
          ...(!def && traffic !== 1 ? [{ t: "traffic" as const, persona: "all" as const, mult: traffic, ticks: TICKS_PER_DAY * days }] : []),
          ...(rep ? [{ t: "index" as const, which: "localRep" as const, amount: rep }] : []),
        ],
        rng,
      );
      if (typeof p.note === "string") notice(s, str(p.note, 90));
      // 網路評價上的質疑：和一般評價一樣可以回應
      if (typeof p.review === "string") s.inbox.push({ uid: nextId(s, "in"), kind: "review", createdTick: s.tick, deadlineTick: s.tick + REVIEW_DEADLINE_TICKS, shopId: null, persona: PERSONA_IDS[rng.int(0, PERSONA_IDS.length - 1)]!, text: str(p.review, 80), stars: Math.min(3, Math.max(2, num(p.stars, 2, 3))) });
      break;
    }
    case "tax_tip": {
      if (auditMall(s)) notice(s, p.official === true ? "📮 稅務單位突然對本館特別有興趣。" : "📮 有人向國稅局檢舉了本館。");
      break;
    }
    // 警方查出金主：被鬧的一方收到通知與賠償
    case "rowdy_solved": {
      const comp = Math.round(num(p.comp, 0, 1e12));
      s.funds += comp;
      if (p.kind === "troll" || p.kind === "mole") {
        const what = p.kind === "troll" ? "那批負評" : "收買員工打聽內情";
        notice(s, `🚔 查出${what}是「${str(p.who, 30) || "某商場"}」幹的${comp > 0 ? `，對方賠償 ¥${comp.toLocaleString("en-US")}` : ""}。`);
        break;
      }
      notice(s, `🚔 ${p.kind === "smear" ? "查出爆料的幕後" : "警方查出鬧場"}是「${str(p.who, 30) || "某商場"}」${p.kind === "smear" ? "" : "指使的"}${comp > 0 ? `，對方賠償 ¥${comp.toLocaleString("en-US")}` : ""}。`);
      break;
    }
    case "trace_none": {
      notice(s, "⚖️ 律師回報：這次沒有查到可以追究的人。可能沒有人在搞鬼，也可能對方沒留下紀錄。");
      break;
    }
    // 出手者事跡敗露（賠償已由伺服器扣過）
    // 徵信社、內線、媒體的回報
    case "intel": {
      const text = str(p.text, 120);
      if (text) notice(s, text);
      break;
    }
    case "rowdy_exposed": {
      const rng = createRng(hash32(s.seed ^ 0x2b1e, s.tick));
      const troll = p.kind === "troll" || p.kind === "troll_praise";
      applyEffects(s, [{ t: "index", which: "localRep", amount: troll ? TROLL_EXPOSED_REP : EXPOSED_REP }], rng);
      if (troll) {
        notice(s, "📰 雇水軍假裝一般客人寫評價的事被公開了，商場口碑重挫。");
        break;
      }
      if (p.kind === "mole") {
        notice(s, `🚨 安排在「${str(p.who, 30) || "對方商場"}」的內鬼被抓包，商場口碑受損。`);
        break;
      }
      notice(s, p.kind === "smear" ? `🚔 爆料「${str(p.who, 30) || "對方商場"}」的幕後被查出是我們，商場口碑受損。` : `🚔 派人到「${str(p.who, 30) || "對方商場"}」鬧場的事被警方查出來了，商場口碑受損。`);
      break;
    }
    case "poach_hit":
    case "poach_gain": {
      const persona = str(p.persona, 12);
      const known = ["tourist", "local", "commuter", "family", "student", "couple"];
      if (!known.includes(persona)) break;
      const hit = mail.kind === "poach_hit";
      const mult = hit ? Math.min(1, Math.max(0.85, num(p.mult, 0, 2) || 0.9)) : Math.min(1.2, Math.max(1, num(p.mult, 0, 2) || 1.15));
      const ticks = Math.round(Math.min(288, Math.max(12, num(p.ticks, 0, 1000) || 144)));
      const rng = createRng(hash32(s.seed ^ 0x90ac, s.tick));
      applyEffects(s, [{ t: "traffic", persona: persona as never, mult, ticks }], rng);
      const who = str(p.who, 30) || "對面的商場";
      const from = hit && /^m:\d{1,9}$/.test(str(p.key, 12)) ? str(p.key, 12) : undefined; // 對方的名錄 key：只收真人商場的格式
      notice(s, hit ? `「${who}」辦了針對特定客群的促銷，把我們一部分客人搶走了（暫時的）。` : `針對「${who}」的搶客促銷上線，這一類客人往我們這邊靠過來了。`, hit && from ? { from, persona } : undefined);
      break;
    }
    // 附近的商場辦活動：依距離係數吸走一小部分客人（暫時的）；影響期間不疊加
    case "nearby_event": {
      const defId = str(p.defId, 20);
      const def = nearbyDef(defId);
      if (!def) break;
      if ((s.world.nearbyUntil ?? 0) > s.tick) break;
      const c = num(p.c, 0, 1);
      if (c <= 0) break;
      const factor = p.factor === undefined ? 1 : num(p.factor, 0, 1);
      const ticks = Math.round(Math.min(def.durationTicks, Math.max(1, num(p.ticks, 0, 10_000) || def.durationTicks)));
      const effects = nearbyEventPersonas(defId).map((persona) => ({ t: "traffic" as const, persona: persona as never, mult: nearbyEventMult(defId, persona, c, factor), ticks }));
      const rng = createRng(hash32(s.seed ^ 0x6e3a, s.tick));
      applyEffects(s, effects, rng);
      s.world.nearbyUntil = s.tick + ticks;
      notice(s, `附近的「${str(p.who, 30) || "商場"}」辦起了${def.icon}「${def.name}」，一部分客人被吸過去了（暫時的）。`);
      break;
    }
    // 其他玩家集團對同一份標案投了標（D3 互搶）：記下它的評分，開標時一起比；撤標就移除
    case "tender_rival": {
      const id = str(p.tenderId, 40);
      const t = tenderById(id) ?? jointById(id);
      if (!t) break;
      const nonce = Math.round(num(p.nonce, 0, 4294967295));
      const book = (s.world.tenderRivals ??= {});
      // 順手清掉已經開完很久的案子
      const today = dayOfTick(s.tick);
      if (t.closes < today - 1) break; // 已經開完的案子，通知沒有意義
      for (const k of Object.keys(book)) {
        const o = tenderById(k) ?? jointById(k);
        if (!o || o.closes < today - 3) delete book[k];
      }
      const list = (book[id] ??= []).filter((x) => x.nonce !== nonce);
      if (p.withdraw !== true) list.push({ name: str(p.name, 30) || "其他集團", score: num(p.score, 0, 100), nonce });
      if (list.length > 0) book[id] = list;
      else delete book[id];
      break;
    }
    // 藝人作品的銷售分成（系統發放）
    case "media_settle": {
      const v = ((s.ventures ?? {}) as Record<string, GState | undefined>)[str(p.vkey, 30)];
      const amount = Math.round(num(p.amount, 0, 1e10));
      if (!v) break;
      credit(s, v, amount);
      v.profit += amount;
      s.today.revenue += amount;
      s.totalRevenue += amount;
      s.today.outTax += taxPortion(amount, CONSUMPTION_STANDARD);
      break;
    }
    // 自有品牌進駐店的每日結算（寄給品牌方；淨額可以是負的）
    case "brand_settle":
      applyChainSettle(s, {
        entry: Math.round(num(p.entry, 0, 1e9)),
        owner: Math.round(num(p.owner, 0, 1e9)),
        vkey: str(p.vkey, 30),
        brand: str(p.brand, 40),
        revenue: Math.round(num(p.revenue, 0, 1e11)),
        units: Math.round(num(p.units, 0, 1e7)),
        cost: Math.round(num(p.cost, 0, 1e11)),
        rent: Math.round(num(p.rent, 0, 1e11)),
        commission: Math.round(num(p.commission, 0, 1e11)),
      });
      break;
    // 事業間委託：發包方的付款通知（款進承包事業；ended＝委託終止）
    case "cm_pay":
      applyCmPay(s, Math.round(num(p.dealId, 0, 1e9)), Math.round(num(p.amount, 0, 1e12)), p.ended === true);
      break;
    // 集團共用會員：友店把「在這裡兌換的點數」清算過來（不算營收、不計稅，記在其他收入）
    // 自建軌道的使用費：付款商場扣錢（負數），建設者的私鐵事業收錢
    case "station_fee": {
      const amount = Math.round(num(p.amount, -1e11, 1e11));
      const v = typeof p.venture === "string" ? (s.ventures as Record<string, { cash?: number }> | undefined)?.[p.venture] : undefined;
      if (v && v.cash !== undefined) v.cash += amount;
      else s.funds += amount;
      if (amount < 0) s.today.purchases -= amount;
      else s.today.rentIncome += amount;
      notice(s, `📍 ${str(p.label, 40)} ¥${Math.abs(amount).toLocaleString("en-US")}`);
      break;
    }
    case "gcard_clear": {
      const amount = Math.round(num(p.amount, 0, 1e11));
      if (amount <= 0) break;
      s.funds += amount;
      s.today.rentIncome += amount;
      s.today.memberClearIn = (s.today.memberClearIn ?? 0) + amount;
      if (s.members) s.members.totalCleared = (s.members.totalCleared ?? 0) + amount;
      break;
    }
    case "funds_gift": {
      const amount = Math.round(num(p.amount, 0, 20_000_000));
      s.funds += amount;
      s.today.purchases -= 0;
      notice(s, `收到「${str(p.from, 30) || "友好商場"}」送來的資金 ¥${amount.toLocaleString("en-US")}，雪中送炭。`);
      break;
    }
    case "goods": {
      const qty = Math.round(num(p.qty, 0, 2000));
      const category = str(p.category, 30);
      const from = str(p.from, 30) || "友好商場";
      const targets = s.shops.filter((x) => x.category === category && x.mode === "direct" && x.tenant === null);
      const shop = targets.sort((a, b) => a.stock - b.stock)[0];
      if (!shop || qty <= 0) {
        notice(s, `「${from}」送來的貨沒有地方放（找不到同業態的直營店），貨被退回了。`);
        break;
      }
      const wasOut = shop.stock < 1;
      shop.stock += qty;
      notice(s, `收到「${from}」送來的 ${qty} 份貨，補進了「${shop.name}」${wasOut ? "——正好解了缺貨的燃眉之急" : ""}。`);
      if (wasOut) applyIndexDelta(s, "localRep", 0.2);
      break;
    }
    case "alliance_start": {
      const id = Math.round(num(p.id, 0, 1e9));
      const partner = str(p.partner, 30) || "友好商場";
      const days = Math.round(num(p.days, 1, 90)) || 28;
      s.world.alliances = s.world.alliances.filter((a) => a.endTick > s.tick && a.id !== id);
      if (s.world.alliances.length >= ALLIANCE_MAX_ACTIVE) break; // 名額滿了（伺服器已先擋過，這裡是保險）
      const boost = Math.min(1.2, Math.max(1, num(p.boost, 0, 2) || 1));
      s.world.alliances.push({ id, partner, endTick: s.tick + days * TICKS_PER_DAY, ...(boost > 1 ? { boost } : {}) });
      notice(s, `和「${partner}」的聯名協議開始了：雙方互相導客，客流小幅增加。`);
      break;
    }
    case "alliance_end": {
      const id = Math.round(num(p.id, 0, 1e9));
      const had = s.world.alliances.find((a) => a.id === id);
      s.world.alliances = s.world.alliances.filter((a) => a.id !== id);
      if (had) notice(s, str(p.text, 80) || `和「${had.partner}」的聯名協議結束了。`);
      break;
    }
    // 關係企業座數（預設合作導流）：只是狀態旗標，沒有期限；數量變動才由伺服器寄來
    case "affiliate_set": {
      const n = Math.round(num(p.count, 0, 50));
      const was = s.world.affiliates ?? 0;
      if (n === was) break;
      s.world.affiliates = n;
      if (n > was) notice(s, "你和另一座商場有共同的經營者，成為關係企業：預設互相導流、不會搶客，客流小幅增加。");
      break;
    }
    case "joint_promo": {
      const partner = str(p.partner, 30) || "友好商場";
      const rng = createRng(hash32(s.seed ^ 0x701a, s.tick));
      applyEffects(
        s,
        [
          { t: "traffic", persona: "all", mult: JOINT_PROMO_MULT, ticks: JOINT_PROMO_TICKS },
          { t: "index", which: "localRep", amount: 0.4 },
          { t: "index", which: "touristHeat", amount: 0.4 },
        ],
        rng,
      );
      notice(s, `和「${partner}」的聯名活動開跑，兩邊的客人都變多了。`);
      break;
    }
    default:
      break;
  }
}
