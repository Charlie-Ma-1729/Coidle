// 週刊町角的球界版：讀聯賽當天的比賽、大事與球員表現，挑幾則報導，底下排居民回覆。
// 只寫聯賽裡真的發生的事；只寫球隊與球員名，不寫球隊是哪位玩家的。
import type { Club, SportsWorld, TodayMatch } from "../../../shared/src/game/sports/world";
import type { Player } from "../../../shared/src/game/sports/players";
import { scheduleReplies, type Line, type ReplyHost } from "../special/replies";

export type StoryKind = "comeback" | "win" | "rout" | "star" | "hurt" | "title" | "move" | "club";
export interface Story {
  kind: StoryKind;
  text: string;
}

/** 一個遊戲日（真實 4 小時）最多幾則 */
const PER_DAY = 3;
const STARS = 12;
const MARKS = [10, 20, 30, 40, 50];

const record = (c: Club) => (c.sport === "soccer" ? `${c.st.w} 勝 ${c.st.d} 和 ${c.st.l} 敗` : `${c.st.w} 勝 ${c.st.l} 敗`);

/** 各項目實力前幾名的現役球員 */
function starsOf(w: SportsWorld): Set<number> {
  const out = new Set<number>();
  for (const sport of ["baseball", "soccer"] as const) {
    const all = w.clubs.filter((c) => c.sport === sport).flatMap((c) => c.roster);
    for (const p of all.sort((a, b) => b.ovr - a.ovr || a.id - b.id).slice(0, STARS)) out.add(p.id);
  }
  return out;
}

/** 當天最值得寫的一場：玩家球隊＞逆轉＞大比分 */
function gameStory(w: SportsWorld, skip: (c: Club) => boolean, rnd: () => number): Story | null {
  const clubs = new Map(w.clubs.map((c) => [c.id, c]));
  const scored = (w.today ?? [])
    .filter((m) => m.day === w.day && m.hs !== m.as)
    .flatMap((m) => {
      const h = clubs.get(m.home);
      const a = clubs.get(m.away);
      if (!h || !a || skip(h) || skip(a)) return [];
      const rout = Math.abs(m.hs - m.as) >= (h.sport === "baseball" ? 7 : 4);
      return [{ m, h, a, rout, score: (h.owner || a.owner ? 4 : 0) + (m.comeback ? 2 : 0) + (rout ? 1 : 0) + rnd() * 0.5 }];
    })
    .sort((x, y) => y.score - x.score);
  const top = scored[0];
  return top ? report(top.m, top.h, top.a, top.rout) : null;
}

function report(m: TodayMatch, h: Club, a: Club, rout: boolean): Story {
  const home = m.hs > m.as;
  const [win, lose] = home ? [h, a] : [a, h];
  const [ws, ls] = home ? [m.hs, m.as] : [m.as, m.hs];
  const tag = /例行賽|交流戰|節/.test(m.label) ? "球場" : m.label;
  if (m.comeback) return { kind: "comeback", text: `【${tag}】${win.name} ${home ? "主場" : "客場"} ${ws}－${ls} 逆轉 ${lose.name}\n${win.name}在落後的情況下反敗為勝，散場的球迷湧進街上找地方續攤。目前戰績 ${record(win)}。` };
  if (rout) return { kind: "rout", text: `【${tag}】${lose.name} ${ls}－${ws} 大敗給 ${win.name}　看台提早散場\n${lose.name}目前戰績 ${record(lose)}，球迷的耐心正在接受考驗。` };
  return { kind: "win", text: `【${tag}】${win.name} ${ws}－${ls} 擊敗 ${lose.name}\n${win.name}拿下勝利，目前戰績 ${record(win)}。` };
}

/** 球員動態：球星單場爆發、累積里程碑、受傷 */
function playerStory(w: SportsWorld, skip: (c: Club) => boolean, rnd: () => number): Story | null {
  const stars = starsOf(w);
  const found: (Story & { score: number })[] = [];
  const today = (w.today ?? []).filter((m) => m.day === w.day);
  for (const c of w.clubs) {
    if (skip(c)) continue;
    const mine = today.filter((m) => m.home === c.id || m.away === c.id);
    if (!mine.length) continue;
    for (const p of c.roster) {
      const got = mine.reduce((n, m) => n + m.stats.filter((x) => x === p.id).length, 0);
      const star = stars.has(p.id);
      const bias = (c.owner ? 2 : 0) + (star ? 1 : 0) + rnd() * 0.5;
      if (mine.some((m) => m.hurt.includes(p.id)) && (p.hurt ?? 0) > w.day && (star || c.owner)) {
        found.push({ kind: "hurt", text: `【球界】${c.name}的${p.name}受傷退場\n預計休養 ${p.hurt! - w.day} 天，球團正在調整出賽名單。`, score: 3 + bias });
      }
      if (!got) continue;
      const line = feat(c, p, got, star);
      if (line) found.push({ kind: "star", text: line.text, score: line.score + bias });
    }
  }
  found.sort((x, y) => y.score - x.score);
  const top = found[0];
  return top ? { kind: top.kind, text: top.text } : null;
}

function feat(c: Club, p: Player, got: number, star: boolean): { text: string; score: number } | null {
  const total = p.stat ?? 0;
  const pitcher = p.pos === "投";
  const unit = c.sport === "soccer" ? "球" : pitcher ? "勝" : "轟";
  const who = `${c.name}${star ? "球星" : ""}${p.name}`;
  const mark = MARKS.find((n) => total >= n && total - got < n);
  if (mark) return { text: `【球界】${who}本季第 ${mark} ${unit}達成\n看板球員的紀錄持續推進，周邊商品詢問度跟著升高。`, score: 2.5 };
  if (got >= 2 && !pitcher) return { text: `【球界】${who}單場 ${got} ${c.sport === "soccer" ? "球" : "響砲"}\n本季累積 ${total} ${unit}，球迷高喊名字久久不散。`, score: 2 };
  return null;
}

/** 聯賽的大消息改成週刊的標題 */
function bigStory(text: string): Story {
  const t = text.replace(/^[^\p{L}「]+/u, "").replace(/。$/, "");
  if (/奪得/.test(t)) return { kind: "title", text: `【獨家】${t.replace(/！$/, "")}\n本據地一片沸騰，慶功人潮湧上街頭。` };
  if (/轉到|FA|自由|交易|讓渡|海外|約滿/.test(t)) return { kind: "move", text: `【移籍】${t}\n新球季的戰力版圖跟著改寫。` };
  return { kind: "club", text: `【球界】${t}` };
}

export function sportsStories(w: SportsWorld, seen: readonly string[], fresh: boolean, skip: (c: Club) => boolean, rnd: () => number = Math.random): { stories: Story[]; seen: string[] } {
  const key = (n: { day: number; text: string }) => `${n.day}|${n.text}`;
  const known = new Set(seen);
  const clubs = new Map(w.clubs.map((c) => [c.id, c]));
  const big = w.news.filter((n) => n.big && n.day >= w.day - 1 && !known.has(key(n)) && !n.clubs.some((id) => clubs.has(id) && skip(clubs.get(id)!)));
  // 受傷由球員動態寫；兩隊都是玩家時的比分由戰報寫
  const usable = big.filter((n) => !/受傷|－/.test(n.text));
  const stories = usable.map((n) => bigStory(n.text)).slice(0, 1);
  if (fresh) for (const s of [gameStory(w, skip, rnd), playerStory(w, skip, rnd)]) if (s) stories.push(s);
  return { stories: stories.slice(0, PER_DAY), seen: [...big.map(key), ...seen].slice(0, 200) };
}

export const SPORTS_REPLIES: Record<StoryKind, Line[]> = {
  comeback: [{ text: "明天班上一定都在聊", job: ["student"] }, { text: "加班沒看到，回放在哪", job: ["office"] }, { text: "散場那波客人，今天腳要斷了", job: ["shop"] }, { text: "小孩吵著要買球衣了", job: ["parent"] }, "看到後面嗓子都喊啞了", "這種贏法心臟受不了", ["中途關掉的人出來面壁", "我只是去洗個澡啊"], "今晚的啤酒特別好喝"],
  win: ["穩穩拿下，舒服", { text: "出差的車上一路看文字轉播", job: ["sales"] }, { text: "孫子打電話來報喜", job: ["retiree"] }, "今年看起來有機會", "下次想進場看", { text: "放學跟同學約去球場外面看大螢幕", job: ["student"] }, "贏球的日子車站特別吵"],
  rout: ["看到一半默默關掉了", { text: "老闆是死忠球迷，明天小心說話", job: ["shop"] }, ["監督到底在想什麼", "別急，球季還長"], "門票錢還我啦", { text: "哄小孩別哭比看球還累", job: ["parent"] }, "輸成這樣反而笑出來"],
  star: ["這個人最近手感燙到不行", { text: "我要把他的名字寫在筆袋上", job: ["student"] }, "周邊又要賣光了", { text: "今天來問周邊的客人多一倍", job: ["shop"] }, "球星就是球星", ["拜託不要被別隊挖走", "出得起的球團沒幾個吧"], { text: "照片拍到了，清楚得很", hobby: "photo" }],
  hurt: ["拜託只是小傷", "早日回來，不要逞強", { text: "我的集換卡主力啊", job: ["student"] }, "這下打線要重排了", "球團的醫療室該升級了吧", "今天整個沒心情"],
  title: ["真的拿到了！！", { text: "活這麼久，總算又看到一次", job: ["retiree"] }, { text: "明天請假的訊息已經打好了", job: ["office"] }, "商店街是不是要辦優勝特賣", "整條路都在按喇叭", { text: "慶功客人排到門外，今天別想準時下班", job: ["shop"] }, "紙本號外哪裡拿"],
  move: ["咦，走了喔", "球衣才剛買耶", "有得有失啦", { text: "公司茶水間已經開戰了", job: ["office"] }, "希望新來的爭氣一點", "錢的事情沒辦法"],
  club: ["這種消息看了就開心", "不知道門票會不會變貴", "有空去現場看看", { text: "可以帶孫子去看了", job: ["retiree"] }, "球界最近好熱鬧"],
};

interface Saved {
  day: number;
  seen: string[];
  posted: number;
}
export interface PressHost extends ReplyHost {
  getMeta(key: string): string | null;
  setMeta(key: string, value: string): void;
  now(): number;
  world(): SportsWorld;
  /** 不進週刊的球隊（測試商場的） */
  skip(c: Club): boolean;
  post(text: string, visibleAt: number): number;
}

const KEY = "sports_press";

export class SportsPress {
  constructor(private readonly host: PressHost) {}

  step(): void {
    const h = this.host;
    const w = h.world();
    const saved = JSON.parse(h.getMeta(KEY) ?? "null") as Saved | null;
    const fresh = !saved || saved.day !== w.day;
    // 剛啟用時舊聞不補發
    const first = !saved;
    const old = first ? w.news.map((n) => `${n.day}|${n.text}`) : saved.seen;
    const { stories, seen } = sportsStories(w, old, fresh, (c) => h.skip(c));
    let posted = fresh ? 0 : saved.posted;
    let at = h.now();
    for (const s of stories) {
      if (posted >= PER_DAY) break;
      const id = h.post(s.text, at);
      scheduleReplies(h, id, at, SPORTS_REPLIES[s.kind], 2 + Math.floor(Math.random() * 4));
      posted++;
      at += 40 * 60_000; // 一個遊戲日 4 小時，錯開發
    }
    if (fresh || stories.length) h.setMeta(KEY, JSON.stringify({ day: w.day, seen, posted } satisfies Saved));
  }
}
