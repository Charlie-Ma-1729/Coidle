// 特案（2026-12-28）：用別人的免費商場刷出來、原開場帳號已刪除的商場，追徵各自原本該付的開辦費。
// 名單由人工查資料庫確認；帳單開在各店自己身上。時程：啟動後 2 分鐘稽查風聲 → 遊戲 10/22 早上大新聞 → 2 分鐘後開帳單。
import { TICKS_PER_DAY, type MallState } from "@coidle/shared";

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

interface Case {
  newsTick: number;
  dueTick: number;
  newsAt?: number;
  issued?: boolean;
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
  state(mallId: number): MallState;
  issue(mallId: number, amount: number, dueTick: number): void;
  post(text: string, visibleAt: number): void;
}

export class LevyService {
  constructor(private host: LevyHost) {}

  private read(): Case | null {
    const raw = this.host.getMeta(KEY);
    return raw ? (JSON.parse(raw) as Case) : null;
  }

  step(): void {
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
    if (c.issued) return;
    if (c.newsAt === undefined) {
      if (h.serverTick() < c.newsTick) return;
      h.post(NEWS, h.now());
      h.setMeta(KEY, JSON.stringify({ ...c, newsAt: h.now() }));
      return;
    }
    if (h.now() < c.newsAt + BILL_AFTER_NEWS_MS) return;
    for (const t of c.targets) if (h.exists(t.mallId)) h.issue(t.mallId, t.amount, c.dueTick);
    h.setMeta(KEY, JSON.stringify({ ...c, issued: true }));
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
