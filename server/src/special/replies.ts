// 在一則貼文底下排居民回覆：只挑那時候醒著、沒出遠門、身分對得上的人，陸陸續續出現。
import { blockAt, tripOf, type HobbyId, type JobId, type Resident } from "@coidle/shared";

/** 有身分或興趣的話只給對得上的居民說（doing＝要正在做這些事） */
export type Say = string | { text: string; job?: JobId[]; hobby?: HobbyId; doing?: string[] };
/** 陣列＝一句話加底下接話 */
export type Line = Say | [Say, ...Say[]];

export interface ReplyHost {
  reply(to: number, by: Resident, text: string, at: number): number;
  residents(): Resident[];
  /** 那一刻的遊戲日與幾點 */
  moment(at: number): { day: number; hour: number };
}

const MIN = 60_000;
const textOf = (say: Say): string => (typeof say === "string" ? say : say.text);

export function shuffle<T>(list: readonly T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

function speaker(host: ReplyHost, people: Resident[], say: Say, at: number, used: Set<string>): Resident | undefined {
  const { day, hour } = host.moment(at);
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

export function scheduleReplies(host: ReplyHost, post: number, start: number, lines: readonly Line[], want: number): void {
  const people = host.residents();
  const used = new Set<string>();
  let at = start;
  let n = 0;
  for (const line of shuffle(lines)) {
    if (n >= want) break;
    const [first, ...rest] = Array.isArray(line) ? line : [line];
    let t = at + Math.round((0.5 + Math.random()) * (1 + n * 0.6) * MIN);
    const by = speaker(host, people, first!, t, used);
    if (!by) continue; // 這個時間沒有對得上的人
    let parent = host.reply(post, by, textOf(first!), t);
    at = t;
    n++;
    for (const say of rest) {
      t += Math.round((1 + Math.random() * 3) * MIN);
      const next = speaker(host, people, say, t, used);
      if (!next) break;
      parent = host.reply(parent, next, textOf(say), t);
    }
  }
}
