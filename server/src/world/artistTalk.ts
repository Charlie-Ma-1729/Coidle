// 町聲上的藝人：簽約、開工、收工、累倒、退社時自己發一則近況，粉絲在底下回。
// 這裡是純邏輯（看前後兩次的狀態差在哪、寫什麼話）；貼文由 community.ts 寫入。只是熱鬧，不影響任何數值。

export interface ArtistTalk {
  /** `${stateId}:${venture}:${artistId}` */
  key: string;
  /** 事務所的町聲帳號 */
  agency: string;
  agencyName: string;
  name: string;
  persona: string;
  area: string;
  /** 進行中的案子名稱 */
  job: string | null;
  done: number;
  tired: boolean;
  morale: number;
  pop: number;
  /** 住在哪座商場附近（居民、地區） */
  mallKey: string;
  tag: string;
}

export type ArtistMoment = "joined" | "start" | "done" | "tired" | "down" | "left";

export interface Seen {
  job: string | null;
  done: number;
  tired: boolean;
  down: boolean;
  name: string;
  agency: string;
  agencyName: string;
  mallKey: string;
  tag: string;
  pop: number;
}

export interface ArtistNews {
  key: string;
  moment: ArtistMoment;
  who: ArtistTalk;
  /** 剛做完／剛開始的案子 */
  job: string;
}

const seenOf = (a: ArtistTalk): Seen => ({ job: a.job, done: a.done, tired: a.tired, down: a.morale < 30, name: a.name, agency: a.agency, agencyName: a.agencyName, mallKey: a.mallKey, tag: a.tag, pop: a.pop });

/** 第一次看（state＝null）只記下現況，不把舊事當新聞 */
export function artistNews(state: Record<string, Seen> | null, artists: readonly ArtistTalk[]): { items: ArtistNews[]; next: Record<string, Seen> } {
  const next = Object.fromEntries(artists.map((a) => [a.key, seenOf(a)]));
  const items: ArtistNews[] = [];
  if (!state) return { items, next };
  for (const a of artists) {
    const was = state[a.key];
    const add = (moment: ArtistMoment, job = "") => items.push({ key: a.key, moment, who: a, job });
    if (!was) add("joined");
    else if (a.done > was.done && was.job) add("done", was.job);
    else if (a.job && a.job !== was.job) add("start", a.job);
    else if (a.tired && !was.tired) add("tired");
    else if (a.morale < 30 && !was.down) add("down");
  }
  for (const [key, was] of Object.entries(state)) {
    if (next[key]) continue;
    items.push({ key, moment: "left", job: "", who: { key, ...was, persona: "", area: "", morale: 50 } });
  }
  return { items, next };
}

const POSTS: Record<ArtistMoment, readonly string[]> = {
  joined: ["今天起加入{agency}了，還請多多指教！", "簽約完成。從{agency}重新出發，請看著我。", "有新的歸屬了。{agency}的大家，以後麻煩了。"],
  start: ["接下來要忙「{job}」，敬請期待。", "「{job}」開工。緊張，但更多的是期待。", "今天開始進「{job}」，做出好東西給大家看。"],
  done: ["「{job}」順利收工！謝謝一路支持的各位。", "「{job}」做完了。回家要先睡一整天。", "平安結束「{job}」，成果很快就能讓大家看到。"],
  tired: ["最近有點累，今天早點休息。", "嗓子和身體都在抗議了……充個電再回來。", "行程排得很滿，先補個眠。"],
  down: ["有些事想不太通。……算了，當我沒說。", "今天狀態不好，抱歉。", "偶爾也會懷疑自己適不適合做這行。"],
  left: ["在{agency}的日子到此告一段落。謝謝照顧。", "今天是最後一天。{agency}，還有支持我的各位，謝謝。"],
};

const FANS: Record<ArtistMoment, readonly string[]> = {
  joined: ["新人！我先追蹤了。", "這間事務所眼光不錯喔。", "期待第一個作品。", "從今天開始推。"],
  start: ["「{job}」！一定會看。", "加油，不要太勉強自己。", "消息來得太突然，開心。", "先把那幾天空下來了。"],
  done: ["辛苦了！太棒了。", "等成品等到睡不著。", "這次一定要到現場支持。", "好好休息，你值得。"],
  tired: ["身體最重要，慢慢來。", "事務所也排太滿了吧……", "睡飽再說，我們等你。"],
  down: ["發生什麼事了？很擔心。", "不管怎樣都支持你。", "事務所有在照顧藝人嗎？"],
  left: ["咦！太突然了。", "不管去哪裡都會繼續支持。", "這幾年謝謝你。"],
};

const FAN_NAMES = ["夜行性的粉絲", "車站前的阿明", "推活手帳", "放學後的耳機", "珍奶三分糖", "應援扇收藏家", "早起的上班族", "商店街看板娘"];

/** 名字當 hashtag：去掉空白 */
export const artistTag = (name: string): string => name.replace(/\s+/g, "");

export function artistPost(n: ArtistNews, rnd: () => number): { text: string; replies: { name: string; handle: string; text: string }[]; likes: number; reposts: number } {
  const pick = <T,>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]!;
  const fill = (s: string) => s.replace("{agency}", n.who.agencyName).replace("{job}", n.job);
  const count = 1 + Math.floor(rnd() * Math.min(3, 1 + n.who.pop / 30));
  const lines = [...FANS[n.moment]];
  const names = [...FAN_NAMES];
  const replies = Array.from({ length: count }, () => {
    const i = Math.floor(rnd() * names.length);
    const name = names.splice(i, 1)[0]!;
    return { name, handle: `fan${FAN_NAMES.indexOf(name)}`, text: fill(lines.splice(Math.floor(rnd() * lines.length), 1)[0]!) };
  });
  const likes = 5 + Math.floor(n.who.pop * (1 + rnd() * 2));
  return { text: `${fill(pick(POSTS[n.moment]))} #${artistTag(n.who.name)}`, replies, likes, reposts: Math.floor(likes / 5) };
}
