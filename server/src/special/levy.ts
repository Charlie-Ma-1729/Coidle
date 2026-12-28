// 特案（2026-12-28）：用別人的免費商場刷出來、原開場帳號已刪除的商場，追徵各自原本該付的開辦費。
// 名單由人工查資料庫確認；帳單開在各店自己身上。時程：啟動後 2 分鐘稽查風聲 → 遊戲 10/22 早上大新聞 → 2 分鐘後開帳單。
import { TICKS_PER_DAY, type MallState, type Resident, blockAt, tripOf } from "@coidle/shared";
import { REPLY_POOLS, type Say } from "./levyReplies";

export interface LevyTarget {
  mallId: number;
  owner: string;
  amount: number;
}

const list = (owner: string, rows: [number, number][]): LevyTarget[] => rows.map(([mallId, man]) => ({ mallId, owner, amount: man * 10_000 }));

/** 金額＝按開店順序原本該付的開辦費（萬圓）。#61 已解散，不追。 */
export const LEVY_TARGETS: LevyTarget[] = [
  ...list("sacyan88", [[45, 600], [58, 800], [60, 1000], [62, 1400], [63, 1600], [64, 1800], [68, 2000], [69, 2200], [70, 2400], [71, 2600], [72, 2800], [73, 3000], [74, 3200], [75, 3400]]),
  ...list("jameschen2", [[76, 400], [77, 400], [78, 400]]),
];

const tickAt = (y: number, m: number, d: number, hour: number) => (Date.UTC(y, m - 1, d, hour) - 9 * 3_600_000) / 300_000;
export const LEVY_DATES = { news: tickAt(2027, 10, 22, 8), due: tickAt(2027, 10, 31, 9) };
const TEASER_MS = 2 * 60_000;
const BILL_AFTER_NEWS_MS = 2 * 60_000;

const TEASER = "【風聲】本刊收到消息：商場營業登記所近日正在清查營業登記簿，據傳已有業者被列入稽查名單。詳情本刊持續追查中。";
const NEWS = `【獨家】多位商場業者遭追徵開辦規費　「名義人帳戶已註銷」

本刊掌握，商場營業登記所今日對多座商場發出追徵決定暨繳納催告書。經清查，上述商場之原登記名義人帳戶已註銷，且其應納之營業登記開辦規費迄未繳納，營業權及持分現由他人承繼。

依《商場營業登記規程》第 12 條，未納規費由承繼人繳納。本次僅就未納部分追徵，不加計罰鍰及利息；逾期將自營業資金強制扣繳，不足額者即移付清算。

登記所表示：「對個別案件不予評論。規費是開業的基本義務，名義人更換並不會使其消滅。」

業界人士透露，部分受通知商場的現金水位恐不足以支應，年內是否出現清算案件，值得關注。`;

const FOLLOW_REACTION = `【追蹤】規費追徵函送達首日　業界議論紛紛

多座商場接獲追徵催告書後，本刊訪問多位同業。一名商場經營者表示：「開店要繳規費是常識，換個名義人就想不算數，說不過去。」也有人認為期限過短，部分店家恐怕措手不及。

商場營業登記所僅回應：「期限與金額均依規程辦理。」`;
const FOLLOW_DEADLINE = `【追蹤】追徵繳納期限倒數　部分商場資金吃緊

距離繳納期限只剩兩天。本刊了解，仍有受通知商場尚未繳清。依規定，逾期將自營業資金強制扣繳，不足額者移付清算。

熟悉清算實務的人士提醒：「進入清算後資產會逐一變賣，再開張時一切從頭。能先繳清的話最好不要拖。」`;
const quoted = (names: string[]) => names.map((x) => `「${x}」`).join("、");
const RUMOR = (names: string[]) => `【追蹤】追徵期間傳出商場歇業　是否相關受關注

本刊發現，規費追徵繳納期間，${quoted(names)}停止營業。是否與本次追徵有關，目前尚未獲得證實，業界已有不少聯想。

商場營業登記所表示：「對個別商場的經營狀況不予評論。」`;
const FOLLOW_LIQUIDATED = (names: string[]) => `【快訊】追徵期限屆滿　${names.length} 座商場移付清算

規費追徵期限已過。本刊掌握，${quoted(names)}共 ${names.length} 座受通知商場因資金不足，經強制扣繳後移付清算程序，目前已由管財人接管。

商場營業登記所表示：「本案依規程處理完畢。新設商場的名義登記與規費繳納，今後將持續查核。」`;
const FOLLOW_PAID = `【快訊】追徵期限屆滿　受通知商場全數繳清

規費追徵期限已過，本刊掌握，受通知商場均已完成繳納，未有案件移付清算。

商場營業登記所表示：「今後將持續查核新設商場的名義登記與規費繳納。」`;

interface Case {
  newsTick: number;
  dueTick: number;
  newsAt?: number;
  issued?: boolean;
  /** 已發出的後續追蹤則數 */
  followed?: number;
  /** 爆出新聞時還在營業的被追繳商場（id → 名稱），用來發現繳納期間歇業的 */
  watch?: Record<string, string>;
  targets: LevyTarget[];
}
const KEY = "levy_case";

export interface LevyHost {
  now(): number;
  serverTick(): number;
  getMeta(key: string): string | null;
  setMeta(key: string, value: string): void;
  /** 商場還在、創辦人是這個帳號 */
  ownedBy(mallId: number, username: string): boolean;
  exists(mallId: number): boolean;
  nameOf(mallId: number): string;
  /** 目前還在營業的一般商場（不含測試商場、集團本部） */
  openMalls(): { id: number; name: string }[];
  state(mallId: number): MallState;
  issue(mallId: number, amount: number, dueTick: number): void;
  post(text: string, visibleAt: number): void;
  /** 週刊町角發過的主貼文 */
  newsPosts(): { id: number; visibleAt: number; text: string }[];
  reply(to: number, by: Resident, text: string, at: number): number;
  residents(): Resident[];
  /** 那一刻的遊戲日與幾點 */
  moment(at: number): { day: number; hour: number };
}

const REPLIED = "levy_replied";
const MIN = 60_000;

export class LevyService {
  constructor(private host: LevyHost) {}

  private read(): Case | null {
    const raw = this.host.getMeta(KEY);
    return raw ? (JSON.parse(raw) as Case) : null;
  }

  step(): void {
    this.advance();
    this.chatter();
  }

  /** 追繳新聞底下安排居民回覆（每篇只排一次）：先快後慢，約一小時內陸續出現 */
  private chatter(): void {
    const h = this.host;
    if (!this.read()) return;
    const done = new Set<number>(JSON.parse(h.getMeta(REPLIED) ?? "[]") as number[]);
    const people = h.residents();
    if (!people.length) return;
    let changed = false;
    for (const p of h.newsPosts()) {
      const pool = REPLY_POOLS.find((x) => p.text.startsWith(x.head));
      if (!pool || done.has(p.id)) continue;
      const want = 8 + Math.floor(Math.random() * 4);
      const used = new Set<string>();
      let at = Math.max(h.now(), p.visibleAt);
      let n = 0;
      for (const line of shuffle(pool.lines)) {
        if (n >= want) break;
        const [first, ...rest] = Array.isArray(line) ? line : [line];
        let t = at + Math.round((0.5 + Math.random()) * (1 + n * 0.6) * MIN);
        const by = this.speaker(people, first!, t, used);
        if (!by) continue; // 這個時間沒有對得上的人
        let parent = h.reply(p.id, by, textOf(first!), t);
        at = t;
        n++;
        for (const say of rest) {
          t += Math.round((1 + Math.random() * 3) * MIN);
          const next = this.speaker(people, say, t, used);
          if (!next) break;
          parent = h.reply(parent, next, textOf(say), t);
        }
      }
      done.add(p.id);
      changed = true;
    }
    if (changed) h.setMeta(REPLIED, JSON.stringify([...done]));
  }

  /** 挑一個那時候醒著、沒出遠門、身分對得上、還沒講過話的居民（有空的人優先） */
  private speaker(people: Resident[], say: Say, at: number, used: Set<string>): Resident | undefined {
    const { day, hour } = this.host.moment(at);
    const rule = typeof say === "string" ? undefined : say;
    const fits = shuffle(people).filter((r) => {
      const block = blockAt(r, day, hour);
      if (!block || used.has(r.key) || tripOf(r.key, day)) return false;
      return (!rule?.job || rule.job.includes(r.job)) && (!rule?.hobby || rule.hobby === r.hobby) && (!rule?.doing || rule.doing.includes(block.doing));
    });
    const by = fits.find((r) => blockAt(r, day, hour)!.free) ?? fits[0];
    if (by) used.add(by.key);
    return by;
  }

  private advance(): void {
    const h = this.host;
    const c = this.read();
    if (!c) {
      const targets = LEVY_TARGETS.filter((t) => h.ownedBy(t.mallId, t.owner));
      if (!targets.length) return;
      const start = h.serverTick();
      // 上線晚於預定時間：改成上線一小時（遊戲）後爆新聞，期限至少留 9 個遊戲日
      const newsTick = Math.max(LEVY_DATES.news, start + 12);
      const dueTick = newsTick > LEVY_DATES.due - 3 * TICKS_PER_DAY ? newsTick + 9 * TICKS_PER_DAY : LEVY_DATES.due;
      h.post(TEASER, h.now() + TEASER_MS);
      h.setMeta(KEY, JSON.stringify({ newsTick, dueTick, targets } satisfies Case));
      return;
    }
    if (c.issued) {
      this.closures(c);
      return this.follow(this.read()!);
    }
    if (c.newsAt === undefined) {
      if (h.serverTick() < c.newsTick) return;
      h.post(NEWS, h.now());
      h.setMeta(KEY, JSON.stringify({ ...c, newsAt: h.now(), watch: Object.fromEntries(h.openMalls().filter((m) => c.targets.some((t) => t.mallId === m.id)).map((m) => [m.id, m.name])) }));
      return;
    }
    if (h.now() < c.newsAt + BILL_AFTER_NEWS_MS) return;
    for (const t of c.targets) if (h.exists(t.mallId)) h.issue(t.mallId, t.amount, c.dueTick);
    h.setMeta(KEY, JSON.stringify({ ...c, issued: true }));
  }

  /** 繳納期間有被追繳的商場歇業（解散或進清算）：媒體猜測是否有關，每座只報一次 */
  private closures(c: Case): void {
    const h = this.host;
    if (!c.watch || h.serverTick() >= c.dueTick) return;
    const open = new Set(h.openMalls().map((m) => String(m.id)));
    const gone = Object.keys(c.watch).filter((id) => !open.has(id));
    if (!gone.length) return;
    h.post(RUMOR(gone.map((id) => c.watch![id]!)), h.now());
    const watch = Object.fromEntries(Object.entries(c.watch).filter(([id]) => open.has(id)));
    h.setMeta(KEY, JSON.stringify({ ...c, watch }));
  }

  /** 後續追蹤：開單隔一個遊戲日、期限前兩天、期限後一天（依有沒有商場清算分兩版） */
  private follow(c: Case): void {
    const h = this.host;
    const n = c.followed ?? 0;
    const at = [c.newsTick + TICKS_PER_DAY, c.dueTick - 2 * TICKS_PER_DAY, c.dueTick + TICKS_PER_DAY][n];
    if (at === undefined || h.serverTick() < at) return;
    let text = FOLLOW_REACTION;
    // 期限前全部繳清了就不發倒數那則
    if (n === 1) text = c.targets.some((t) => this.unpaid(t.mallId)) ? FOLLOW_DEADLINE : "";
    if (n === 2) {
      const down = c.targets.filter((t) => h.exists(t.mallId) && this.liquidated(h.state(t.mallId))).map((t) => h.nameOf(t.mallId));
      text = down.length ? FOLLOW_LIQUIDATED(down) : FOLLOW_PAID;
    }
    if (text) h.post(text, h.now());
    h.setMeta(KEY, JSON.stringify({ ...c, followed: n + 1 }));
  }

  private liquidated(s: MallState): boolean {
    return s.insolvency?.stage === "bankrupt" || s.insolvency?.stage === "closed" || (s.generation ?? 1) > 1;
  }

  /** 帳單還沒繳清：不能發股利、回購 */
  unpaid(mallId: number): boolean {
    return this.host.exists(mallId) && this.host.state(mallId).tax.bills.some((b) => b.kind === "founding_levy");
  }

  /** 列案中（含還沒開單）或欠繳：不能離開、解散、刪帳號 */
  held(mallId: number): boolean {
    const c = this.read();
    if (c && !c.issued && c.targets.some((t) => t.mallId === mallId)) return true;
    return this.unpaid(mallId);
  }
}

const textOf = (say: Say): string => (typeof say === "string" ? say : say.text);

function shuffle<T>(list: readonly T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}
