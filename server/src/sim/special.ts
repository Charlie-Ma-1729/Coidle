// 暗潮湧動：各事業獨有玩法的指令與每日結算。錢只和系統往來（按事業自己的營收計），不在玩家之間流動。
import { ADS_JOBS, DATA_MAX, HQ_LEGAL, RAIL_PICKS, SECRET_MAX, UNDERCURRENT, specialKindOf, specialView, type MallState, type SpecialKind, type SpecialState } from "@coidle/shared";
import { applyIndexDelta } from "./events";
import { createRng, hash32 } from "./rng";
import { scandalize } from "./shady";
import { addLog } from "./state";

type Venture = { cash?: number; last?: { revenue?: number } };
const venture = (s: MallState, vkey: string): Venture | undefined =>
  Object.hasOwn(s.ventures ?? {}, vkey) ? (s.ventures as unknown as Record<string, Venture | undefined>)[vkey] : undefined;
export const specialBase = (s: MallState, vkey: string): number => Math.max(0, Math.round(venture(s, vkey)?.last?.revenue ?? 0));

/** 事業手上可以花的錢 */
export const specialWallet = (s: MallState, v: Venture): number => v.cash ?? (s.hq ? (s.group?.treasury ?? 0) : s.funds);
/** 收入（正）或支出（負）。罰款允許讓事業現金變負（欠集團） */
export function specialMoney(s: MallState, v: Venture, amount: number): void {
  const n = Math.round(amount);
  if (v.cash !== undefined) v.cash += n;
  else if (s.hq && s.group) s.group.treasury = Math.max(0, (s.group.treasury ?? 0) + n);
  else s.funds = Math.max(0, s.funds + n);
}

function say(s: MallState, text: string): void {
  addLog(s, "warn", text);
  if (s.today.systemNotes.length < 8) s.today.systemNotes.push(text);
}

/** 被查獲：罰款、掉口碑、上新聞 */
function bust(s: MallState, v: Venture, day: number, fine: number, text: string): void {
  specialMoney(s, v, -fine * (HQ_LEGAL[s.hqLegal ?? 0]?.fineMult ?? 1));
  applyIndexDelta(s, "localRep", -6);
  scandalize(s, day);
  say(s, `📰 ${text}`);
}

const roll = (s: MallState, vkey: string, day: number, salt: number): number =>
  createRng(hash32(s.seed ^ salt, day * 131 + vkey.length * 7 + vkey.charCodeAt(0) + (vkey.charCodeAt(vkey.length - 1) || 0))).next();

/** 鐵路：公布的是哪一條（開案那天就定了） */
export const railWinner = (s: MallState, vkey: string, start: number): number => Math.floor(roll(s, vkey, start, 0x7a11) * RAIL_PICKS.length);

export function specialAct(s: MallState, vkey: string, action: string, arg: number, day: number): string | null {
  const kind = specialKindOf(vkey);
  const v = venture(s, vkey);
  if (!kind || !v) return "沒有這個事業";
  const x: SpecialState = { ...s.special?.[vkey] };
  const base = specialBase(s, vkey);
  const view = specialView(kind, x, { day, base, gang: s.ties?.gang !== undefined, scandal: (s.scandal ?? 0) > day });
  const wanted = view.actions.find((a) => a.id === action && (a.arg ?? 0) === arg);
  if (!wanted || wanted.disabled) return "現在做不了這件事";
  const need = (cost: number): boolean => {
    if (specialWallet(s, v) < cost) return false;
    specialMoney(s, v, -cost);
    return true;
  };
  const broke = "資金不足";
  switch (action) {
    case "mode":
      x.mode = arg;
      if (kind === "finance") x.start = day;
      break;
    case "wash":
      x.inside = !x.inside;
      break;
    case "job": {
      const job = ADS_JOBS[arg]!;
      x.day = day;
      if (roll(s, vkey, day, 0x1ad0 + arg) < job.caught) bust(s, v, day, base * job.pay * 4, `接的地下案子「${job.name}」被起底。`);
      else {
        specialMoney(s, v, base * job.pay);
        say(s, `📣 「${job.name}」收尾了，款項入帳。`);
      }
      break;
    }
    case "spin":
      if (!need(base)) return broke;
      delete s.scandal;
      say(s, "📣 風向帶開了，沒人再提那件事。");
      break;
    case "suppress":
      if (kind === "hotel") {
        x.stock = (x.stock ?? 0) - 1;
        delete s.scandal;
        say(s, "🚪 一通電話，記者撤稿了。");
      } else {
        if (!need(base * 2)) return broke;
        x.day = day;
        if (roll(s, vkey, day, 0x5e1f) < 0.1) {
          s.scandal = Math.max(s.scandal ?? 0, day) + 5;
          say(s, "🎭 壓新聞的事反而被寫出來了。");
        } else {
          delete s.scandal;
          say(s, "🎭 醜聞壓下來了。");
        }
      }
      break;
    case "start":
      if (!need(base * 3)) return broke;
      Object.assign(x, { start: day, end: day + (arg === 1 ? 10 : 30), stake: base * 3, pick: arg });
      break;
    case "sell": {
      const n = x.stock ?? 0;
      x.stock = 0;
      if (roll(s, vkey, day, 0xda7a) < n * 0.006) bust(s, v, day, base * 10, "客流資料外流案曝光。");
      else specialMoney(s, v, base * 0.12 * n);
      break;
    }
    case "polish":
      specialMoney(s, v, base * 8);
      Object.assign(x, { start: day, end: day + 60, stake: base * 8 });
      break;
    case "recall":
      if (!need((x.stake ?? 0) * 1.2)) return broke;
      delete x.end;
      break;
    case "sellSecret":
      x.stock = (x.stock ?? 0) - 1;
      specialMoney(s, v, base * 1.5);
      break;
    case "tipoff":
      if (!need(base)) return broke;
      x.inside = true;
      say(s, `🗺️ 打聽到了：下一步是「${RAIL_PICKS[railWinner(s, vkey, day)]}」。今天內買才算數。`);
      x.day = day;
      break;
    case "buy":
      if (!need(base * 4)) return broke;
      // 內線只在打聽當天有效
      if (x.inside && x.day !== day) x.inside = false;
      Object.assign(x, { start: x.inside ? x.day : day, end: day + 30, stake: base * 4, pick: arg });
      break;
    case "inspect":
      if (!need(base * (x.meter ?? 0) * 0.05)) return broke;
      x.meter = 0;
      break;
    default:
      return "指令格式不正確";
  }
  s.special = { ...s.special, [vkey]: x };
  return null;
}

/** 每個遊戲日一次 */
export function specialDaily(s: MallState, day: number): void {
  if (!UNDERCURRENT.enabled || !s.special) return;
  for (const [vkey, x] of Object.entries(s.special)) {
    const kind = specialKindOf(vkey);
    const v = venture(s, vkey);
    if (!kind || !v) {
      delete s.special[vkey];
      continue;
    }
    daily(s, vkey, kind, v, x, day);
  }
}

function daily(s: MallState, vkey: string, kind: SpecialKind, v: Venture, x: SpecialState, day: number): void {
  const base = specialBase(s, vkey);
  const mode = x.mode ?? 0;
  const hit = (p: number, salt: number): boolean => p > 0 && roll(s, vkey, day, salt) < p;
  switch (kind) {
    case "finance":
      if (x.inside && s.ties?.gang === undefined) x.inside = false;
      specialMoney(s, v, base * ((mode === 2 ? 0.1 : 0) + (x.inside ? 0.15 : 0)));
      if (hit(mode * 0.004 + (x.inside ? 0.005 : 0), 0xf1a)) {
        bust(s, v, day, base * 10, "財報不實與資金流向被查出來。");
        x.mode = 0;
        x.inside = false;
      }
      break;
    case "logistics":
      specialMoney(s, v, base * 0.07 * mode);
      if (hit(mode * 0.002 + mode * mode * 0.0005, 0x10c)) {
        bust(s, v, day, base * 20, "貨車上查到走私品。");
        x.mode = 0;
      }
      break;
    case "food":
      specialMoney(s, v, base * [0, 0.1, 0.22][mode]!);
      if (hit([0, 0.004, 0.012][mode]!, 0xf00d)) {
        bust(s, v, day, base * 15, "產地偽裝被檢舉。");
        x.mode = 0;
      }
      break;
    case "staffing":
      specialMoney(s, v, base * 0.15 * mode);
      if (hit(mode * 0.005, 0x57a)) {
        bust(s, v, day, base * 20, "偽裝承攬被勞動局查獲。");
        x.mode = 0;
      }
      break;
    case "hotel":
      if (!mode) break;
      specialMoney(s, v, base * 0.08);
      if (hit(0.04, 0x5ec) && (x.stock ?? 0) < SECRET_MAX) {
        x.stock = (x.stock ?? 0) + 1;
        say(s, "🚪 包廂裡撞見了不該一起出現的兩個人。手上多了一個把柄。");
      }
      if (hit(0.003, 0x4070)) {
        bust(s, v, day, base * 15, "密會包廂遭記者直擊。");
        x.mode = 0;
        x.stock = 0;
      }
      break;
    case "tech":
      if (mode) x.stock = Math.min(DATA_MAX, (x.stock ?? 0) + 1);
      break;
    case "energy":
      if (mode) {
        specialMoney(s, v, base * 0.1);
        x.meter = Math.min(100, (x.meter ?? 0) + 1);
      }
      if (hit((x.meter ?? 0) * 0.0002, 0xe0e)) {
        bust(s, v, day, base * (x.meter ?? 0) * 0.3, "設備事故，檢查紀錄造假一併曝光。");
        x.meter = 0;
        x.mode = 0;
      }
      break;
    case "pharma":
      if (x.end === undefined) break;
      if (day >= x.end) delete x.end;
      else if (hit(0.004, 0x9a2)) {
        bust(s, v, day, base * 25, "試驗數據造假被揭發。");
        delete x.end;
      }
      break;
    case "estate":
      if (x.end === undefined) break;
      if (x.pick === 1 && hit(0.02, 0xe57)) {
        bust(s, v, day, base * 10, "逼遷手段遭到告發，收購案告吹。");
        delete x.end;
      } else if (day >= x.end) {
        specialMoney(s, v, (x.stake ?? 0) * (x.pick === 1 ? 2.2 : 1.4));
        delete x.end;
        say(s, "🏚️ 街區整合完成，土地脫手。");
      }
      break;
    case "rail": {
      if (x.end === undefined || day < x.end) break;
      const win = railWinner(s, vkey, x.start ?? day) === x.pick;
      specialMoney(s, v, (x.stake ?? 0) * (win ? 2.6 : 0.7));
      say(s, win ? `🗺️ 延伸線公布，押中了${RAIL_PICKS[x.pick!]}，地價大漲。` : "🗺️ 延伸線公布，走的是別條，土地只能打折脫手。");
      if (x.inside && hit(0.25, 0x1a5)) bust(s, v, day, base * 12, "內部人炒地案爆發。");
      delete x.end;
      x.inside = false;
      break;
    }
  }
}
