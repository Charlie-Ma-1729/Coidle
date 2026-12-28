import { signal } from "@preact/signals";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { DISCLOSE_COST, SOCIAL, TIME_SCALE, TROLL_MIN_LEVEL, UNDERCURRENT, type SocialPostView } from "@coidle/shared";
import { api, type SocialAccount, type SocialProfile } from "../api";
import { actingAs, actingKey, Banner, FaceEditor, faceImage, loadFaces, pageLock } from "./socialFaces";
import { Btn, Card, Chip, Empty } from "../components/ui";
import { money } from "../format";
import { mallId, state, toast, socialTag } from "../store";
import { ask } from "../components/ConfirmHost";

// 町聲：虛擬社群。時間軸、話題、通知、官方帳號；點貼文看回覆串，點名字看個人頁。

/** 按過的追蹤：同一帳號的每則貼文一起變，不必整頁重抓 */
const followPatch = signal<Record<string, boolean>>({});

const fail = (e: unknown) => toast(e instanceof Error ? e.message : "失敗了", "error");
/** 貼文多久以前：用遊戲時間算（町聲講的時段本來就是遊戲時間） */
const ago = (ts: number) => {
  const m = Math.max(0, Math.round(((Date.now() - ts) * TIME_SCALE) / 60_000));
  return m < 1 ? "剛剛" : m < 60 ? `${m} 分鐘前` : m < 1440 ? `${Math.floor(m / 60)} 小時前` : `${Math.floor(m / 1440)} 天前`;
};
const HUES = [340, 200, 150, 40, 265, 15, 180, 95];
/** 大頭貼：同一個帳號永遠同一個顏色；匿名帳號是預設灰頭像 */
function Avatar({ k, name, kind, big }: { k: string; name: string; kind: string; big?: boolean }) {
  const hue = HUES[[...k].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length];
  const plain = kind === "anon";
  const img = plain ? null : faceImage(k);
  return (
    <span class={`sx-ava ${kind === "mall" || kind === "media" ? "sx-ava-org" : ""} ${big ? "sx-ava-big" : ""}`} style={{ background: plain ? "#4a5170" : `linear-gradient(140deg, hsl(${hue} 72% 62%), hsl(${(hue ?? 0) + 40} 66% 44%))` }} aria-hidden="true">
      {plain ? "👤" : (img ?? [...name][0])}
    </span>
  );
}

const ICONS = {
  reply: "M4 5.5h16v11H11l-5 4v-4H4z",
  repost: "M6 9l3-3 3 3M9 6v10h7M18 15l-3 3-3-3M15 18V8H8",
  like: "M12 20s-7.500-4.600-7.500-10.200A4.300 4.300 0 0 1 12 7a4.300 4.300 0 0 1 7.500 2.800C19.500 15.400 12 20 12 20z",
  quote: "M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3",
} as const;

function Act({ icon, n, label, on, tone, onClick }: { icon: keyof typeof ICONS; n?: number; label: string; on?: boolean; tone: string; onClick: () => void }) {
  return (
    <button type="button" class={`sx-act sx-${tone} ${on ? "on" : ""}`} title={label} aria-label={n === undefined ? label : `${label} ${n}`} aria-pressed={on} onClick={onClick}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={ICONS[icon]} />
      </svg>
      {n ? <span>{n}</span> : null}
    </button>
  );
}

/** #話題上色，點了看同話題的貼文 */
const rich = (text: string, open: (o: Open) => void) =>
  text.replace(/\n{3,}/g, "\n\n").split(/(#[^\s#，。！？、]{1,20})/).map((x, i) =>
    x.startsWith("#") ? (
      <button
        key={i}
        type="button"
        class="sx-tag"
        onClick={(e) => {
          e.stopPropagation(); // 在引用框裡時不要順便打開原貼文
          open({ tag: x.slice(1) });
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        {x}
      </button>
    ) : (
      x
    ),
  );

/** 讀一次資料；reload() 重讀 */
function useData<T>(load: (id: number) => Promise<T>, deps: unknown[]): [T | null, () => void] {
  const [data, setData] = useState<T | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    const id = mallId.value;
    if (id === null) return;
    let dead = false;
    void load(id).then((d) => !dead && setData(d), (e) => !dead && fail(e));
    return () => void (dead = true);
  }, [...deps, n]);
  return [data, useCallback(() => setN((x) => x + 1), [])];
}

type Open = { thread: number } | { profile: string } | { tag: string } | null;

interface Actions {
  reload: () => void;
  open: (o: Open) => void;
}

function Post({ p, act, inThread }: { p: SocialPostView; act: Actions; inThread?: boolean }) {
  const [replying, setReplying] = useState<"reply" | "quote" | null>(null);
  // 按讚、轉發只改這一則：整頁重抓會讓時間軸重新排序，手上這則就跑掉了
  const [mine, setMine] = useState<{ like?: boolean; repost?: boolean }>({});
  useEffect(() => setMine({}), [p]);
  const liked = mine.like ?? p.liked ?? false;
  const reposted = mine.repost ?? p.reposted ?? false;
  const likes = p.likes + (liked ? 1 : 0) - (p.liked ? 1 : 0);
  const reposts = p.reposts + (reposted ? 1 : 0) - (p.reposted ? 1 : 0);
  const followed = followPatch.value[p.author.key] ?? p.followed ?? false;
  const react = async (kind: "like" | "repost", on: boolean) => {
    const id = mallId.value;
    if (id === null) return;
    setMine((m) => ({ ...m, [kind]: on }));
    try {
      await api.socialReact(id, p.id, kind, on);
    } catch (e) {
      setMine((m) => ({ ...m, [kind]: !on }));
      fail(e);
    }
  };
  const follow = async () => {
    const id = mallId.value;
    if (id === null) return;
    try {
      await api.socialFollow(id, p.author.key, !followed);
      followPatch.value = { ...followPatch.value, [p.author.key]: !followed };
      toast(followed ? "已取消追蹤" : "追蹤了，可以在時間軸的「追蹤中」看", "ok");
    } catch (e) {
      fail(e);
    }
  };
  return (
    <article class="sx-post">
      <button type="button" class="sx-plain" aria-label={`${p.author.name}的個人頁`} onClick={() => act.open({ profile: p.author.key })}>
        <Avatar k={p.author.key} name={p.author.name} kind={p.author.kind} />
      </button>
      <div class="sx-main">
        <div class="sx-head">
          <button type="button" class="sx-plain sx-who" onClick={() => act.open({ profile: p.author.key })}>
            <b>{p.author.name}</b>
            {(p.author.kind === "mall" || p.author.kind === "media") && <span class={`sx-badge ${p.author.kind}`} title={p.author.key.startsWith("g:") ? "集團官方" : p.author.key.startsWith("v:") ? "事業官方" : p.author.kind === "mall" ? "商場官方" : "媒體"}>✓</span>}
            <span class="dim">@{p.author.handle}</span>
          </button>
          {p.author.owns && <Chip tone="cyan">{p.author.owns}</Chip>}
          <span class="dim">・{ago(p.ts)}</span>
          {/* 匿名帳號用完即丟，不給追蹤 */}
          {!p.mine && p.author.kind !== "anon" && (
            <button type="button" class={followed ? "sx-mini on" : "sx-mini"} aria-pressed={followed} onClick={() => void follow()}>
              {followed ? "追蹤中" : "＋追蹤"}
            </button>
          )}
        </div>
        {(p.mine || p.pending) && (
          <div class="sx-flags">
            {p.mine && <Chip tone="pink">我們</Chip>}
            {p.pending && <Chip tone="amber">審核中（只有你看得到）</Chip>}
          </div>
        )}
        <p class="sx-text">{rich(p.text, act.open)}</p>
        {p.quote && (
          <blockquote
            class="sx-quote"
            role="button"
            tabIndex={0}
            aria-label={`看 ${p.quote.name} 的原貼文`}
            onClick={() => act.open({ thread: p.quote!.id })}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                act.open({ thread: p.quote!.id });
              }
            }}
          >
            <b>{p.quote.name}</b>
            <span>{rich(p.quote.text, act.open)}</span>
          </blockquote>
        )}
        <div class="sx-actions">
          <Act icon="reply" tone="cyan" label="回覆" n={p.replies} onClick={() => (inThread ? setReplying(replying === "reply" ? null : "reply") : act.open({ thread: p.id }))} />
          <Act icon="repost" tone="green" label="轉發" n={reposts} on={reposted} onClick={() => void react("repost", !reposted)} />
          <Act icon="like" tone="pink" label="按讚" n={likes} on={liked} onClick={() => void react("like", !liked)} />
          <Act icon="quote" tone="cyan" label="引用" on={replying === "quote"} onClick={() => setReplying(replying === "quote" ? null : "quote")} />
        </div>
        {replying && (
          <Composer instant
            placeholder={replying === "reply" ? "發佈你的回覆" : "引用並加上你的話"}
            action={replying === "reply" ? "回覆" : "引用"}
            submit={async (id, text) => {
              await api.socialPost(id, { text, as: actingKey(), ...(replying === "reply" ? { replyTo: p.id } : { quoteOf: p.id }) });
              setReplying(null);
              act.reload();
            }}
          />
        )}
      </div>
    </article>
  );
}

function Composer({ placeholder, submit, children, disabled, action = "發佈", instant }: { placeholder: string; submit: (id: number, text: string) => Promise<void>; children?: ComponentChildren; disabled?: boolean; action?: string; instant?: boolean }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    const id = mallId.value;
    if (id === null || busy || !text.trim()) return;
    setBusy(true);
    try {
      await submit(id, text.trim());
      setText("");
      toast(instant ? "送出了" : "送出了，審核通過後大家就看得到", "ok");
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="sx-compose">
      <textarea rows={2} maxLength={SOCIAL.maxLength} placeholder={placeholder} aria-label={placeholder} value={text} onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} />
      {children}
      <div class="sx-compose-bar">
        <span class="small dim">
          {actingKey() ? `以「${actingAs.value && actingAs.value.key === actingKey() ? actingAs.value.name : pageLock()?.startsWith("g:") ? "這個集團" : "這個事業"}」發言・` : ""}
          {text.length}／{SOCIAL.maxLength}{instant ? "" : "・AI 審核"}
        </span>
        <button type="button" class="sx-send" disabled={busy || disabled || !text.trim()} onClick={() => void send()}>
          {action}
        </button>
      </div>
    </div>
  );
}

/** 集團與事業帳號發文的效果（和商場帳號不同） */
/** 官方帳號的發文框（時間軸頂端與帳號頁共用） */
function NewPost({ data, done }: { data: SocialAccount; done: () => void }) {
  const wait = Math.ceil((data.nextPostAt - Date.now()) / 60_000);
  const personal = !!data.person;
  return (
    <div class="sx-post sx-new">
      <Avatar k={data.key} name={data.name} kind={personal ? "person" : "mall"} />
      <div class="sx-main">
        {wait > 0 ? (
          <p class="small dim">官方帳號每 {SOCIAL.postCooldownMs / 3_600_000} 小時一則，還要等 {wait >= 60 ? `${Math.floor(wait / 60)} 小時 ${wait % 60} 分` : `${wait} 分鐘`}。</p>
        ) : (
          <Composer
            placeholder="有什麼新鮮事？可以用 #話題"
            submit={async (id, text) => {
              await api.socialPost(id, { text, as: personal ? data.key : actingKey() });
              done();
            }}
          >
          </Composer>
        )}
      </div>
    </div>
  );
}

function Thread({ id, act }: { id: number; act: Actions }) {
  const [data, reload] = useData((m) => api.socialThread(m, id), [id]);
  if (!data) return <Empty>讀取中…</Empty>;
  const inner = { ...act, reload };
  return (
    <div class="sx-feed">
      <Post p={data.post} act={inner} inThread />
      {data.replies.map((r) => (
        <div key={r.id} class={r.replyTo === id ? undefined : "sx-nested"}>
          <Post p={r} act={inner} inThread />
        </div>
      ))}
      {data.replies.length === 0 && <Empty>還沒有人回覆。</Empty>}
    </div>
  );
}

const PROFILE_TABS = [
  { id: "posts", label: "貼文", empty: "還沒有貼文。" },
  { id: "replies", label: "回覆", empty: "還沒有回覆。" },
  { id: "reposts", label: "轉發", empty: "還沒有轉發。" },
] as const;

function Profile({ k, act }: { k: string; act: Actions }) {
  const [tab, setTab] = useState<(typeof PROFILE_TABS)[number]["id"]>("posts");
  const [data, reload] = useData<SocialProfile>((m) => api.socialProfile(m, k, undefined, tab), [k, tab]);
  if (!data) return <Empty>讀取中…</Empty>;
  const follow = async () => {
    const id = mallId.value;
    if (id === null) return;
    try {
      await api.socialFollow(id, k, !data.following);
      followPatch.value = { ...followPatch.value, [k]: !data.following };
      reload();
    } catch (e) {
      fail(e);
    }
  };
  return (
    <div class="sx-feed">
      <header class="sx-profile">
        <Banner k={k} />
        <div class="sx-profile-row">
          <Avatar k={k} name={data.name} kind={k.startsWith("u:") ? "person" : /^[mgv]:/.test(k) ? "mall" : k.startsWith("w:") ? "media" : k.startsWith("t:") && !k.startsWith("t:s") ? "anon" : "resident"} big />
          <button type="button" class={data.following ? "sx-follow on" : "sx-follow"} onClick={() => void follow()}>
            {data.following ? "取消追蹤" : "追蹤"}
          </button>
        </div>
        <b class="sx-name">{data.name}</b>
        <span class="dim small">@{data.handle}</span>
        {data.owns && <Chip tone="cyan">{data.owns}</Chip>}
        {data.bio && <p class="sx-bio">{data.bio}</p>}
      </header>
      <nav class="sx-tabs" aria-label="主頁內容">
        {PROFILE_TABS.map((t) => (
          <button key={t.id} type="button" class={tab === t.id ? "active" : ""} aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
      {data.posts.map((p) => (
        <ThreadCard key={p.id} p={p} act={{ ...act, reload }} />
      ))}
      <Older key={`${tab}:${data.next?.id ?? 0}`} load={(id, before) => api.socialProfile(id, k, before, tab)} from={data.next} act={{ ...act, reload }} />
      {data.posts.length === 0 && <Empty>{PROFILE_TABS.find((t) => t.id === tab)!.empty}</Empty>}
    </div>
  );
}

/** 主頁往下滑：快到底就接著讀更舊的 */
type Cursor = { ts: number; id: number };

function Older({ load, from, act }: { load: (id: number, before: Cursor) => Promise<{ posts: SocialPostView[]; next?: Cursor }>; from: Cursor | undefined; act: Actions }) {
  const [posts, setPosts] = useState<SocialPostView[]>([]);
  const [next, setNext] = useState(from);
  const busy = useRef(false);
  const end = useRef<HTMLButtonElement>(null);
  const more = async () => {
    const id = mallId.value;
    if (id === null || !next || busy.current) return;
    busy.current = true;
    try {
      const d = await load(id, next);
      setPosts((p) => [...p, ...d.posts]);
      setNext(d.next);
    } catch (e) {
      fail(e);
    } finally {
      busy.current = false;
    }
  };
  useEffect(() => {
    if (!end.current || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((x) => x.some((y) => y.isIntersecting) && void more(), { rootMargin: "400px" });
    io.observe(end.current);
    return () => io.disconnect();
  }, [next]);
  return (
    <>
      {posts.map((p) => (
        <ThreadCard key={p.id} p={p} act={act} />
      ))}
      {next && (
        <button type="button" ref={end} class="sx-more" onClick={() => void more()}>
          載入更早的貼文
        </button>
      )}
    </>
  );
}

/** 往下滑遠了出現「回到最上面」 */
function ToTop({ scroller }: { scroller: () => HTMLElement | null | undefined }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const el = scroller();
    if (!el) return;
    const on = () => setShow(el.scrollTop > 600);
    el.addEventListener("scroll", on, { passive: true });
    return () => el.removeEventListener("scroll", on);
  }, []);
  if (!show) return null;
  return (
    <button type="button" class="sx-top" aria-label="回到最上面" onClick={() => scroller()?.scrollTo({ top: 0, behavior: "smooth" })}>
      ↑
    </button>
  );
}

/** 清單頁共用：點進回覆串或個人頁時，整頁換成它，上方可返回 */
function Stack({ children }: { children: (act: (reload: () => void) => Actions) => ComponentChildren }) {
  const [open, setOpenState] = useState<Open>(socialTag.value ? { tag: socialTag.value } : null);
  useEffect(() => {
    socialTag.value = null;
  }, []);
  const top = useRef<HTMLDivElement>(null);
  const back = useRef(0);
  const scroller = () => top.current?.closest<HTMLElement>(".st-win-body");
  const setOpen = (o: Open) => {
    if (o && !open) back.current = scroller()?.scrollTop ?? 0;
    setOpenState(o);
  };
  // 打開時從頭看起；返回時回到原本看到的地方
  useLayoutEffect(() => {
    const el = scroller();
    if (el) el.scrollTop = open ? 0 : back.current;
  }, [open]);
  const act = (reload: () => void): Actions => ({ reload, open: setOpen });
  useEffect(() => loadFaces(), [mallId.value]);
  // 清單留著只是藏起來，返回時不必重抓、位置也才回得去
  const inner = act(() => undefined);
  return (
    <div ref={top}>
      <ToTop scroller={scroller} />
      <div style={{ display: open ? "none" : "contents" }}>{children(act)}</div>
      {open && (
    <div class="stack">
      <div class="row">
        <Btn small onClick={() => setOpen(null)}>
          ← 返回
        </Btn>
      </div>
      {"thread" in open ? <Thread id={open.thread} act={inner} /> : "tag" in open ? <TagPage key={open.tag} tag={open.tag} act={inner} /> : <Profile k={open.profile} act={inner} />}
    </div>
      )}
    </div>
  );
}

function List({ posts, act, empty }: { posts: SocialPostView[] | undefined; act: Actions; empty: string }) {
  if (!posts) return <Empty>讀取中…</Empty>;
  if (posts.length === 0) return <Empty>{empty}</Empty>;
  return (
    <div class="sx-feed">
      {posts.map((p) => (
        <ThreadCard key={p.id} p={p} act={act} />
      ))}
    </div>
  );
}

/** 一串顯示的回覆上限，超過的按一下展開 */
const THREAD_SHOWN = 12;

/** 串文：貼文和底下的回覆接在一起看 */
function ThreadCard({ p, act }: { p: SocialPostView; act: Actions }) {
  const [all, setAll] = useState(false);
  const thread = p.thread ?? [];
  if (thread.length === 0) return <Post p={p} act={act} />;
  const names = new Map([p, ...thread].map((x) => [x.id, x.author.name]));
  return (
    <div class="sx-chain">
      <Post p={p} act={act} inThread />
      {(all ? thread : thread.slice(0, THREAD_SHOWN)).map((r) => (
        <div key={r.id} class="sx-reply">
          {r.replyTo !== p.id && <p class="sx-to">回覆 {names.get(r.replyTo!) ?? "上一則"}</p>}
          <Post p={r} act={act} inThread />
        </div>
      ))}
      {!all && thread.length > THREAD_SHOWN && (
        <button type="button" class="sx-more" onClick={() => setAll(true)}>
          還有 {thread.length - THREAD_SHOWN} 則回覆
        </button>
      )}
    </div>
  );
}

const FEEDS = [
  { id: "hot", label: "推薦" },
  { id: "following", label: "追蹤中" },
  { id: "local", label: "本地" },
] as const;

export function Timeline() {
  const [feed, setFeed] = useState<string>("hot");
  const [data, reload] = useData((m) => api.socialFeed(m, feed), [feed]);
  const [me, reloadMe] = useData<SocialAccount>((m) => api.socialAccount(m, actingKey()), [actingKey()]);
  return (
    <Stack>
      {(act) => (
        <div>
          <nav class="sx-tabs" aria-label="時間軸來源">
            {FEEDS.map((f) => (
              <button key={f.id} type="button" class={feed === f.id ? "active" : ""} aria-pressed={feed === f.id} onClick={() => setFeed(f.id)}>
                <span>{f.label}</span>
              </button>
            ))}
            <button type="button" class="sx-refresh" aria-label="重新整理" title="重新整理" onClick={reload}>
              ⟳
            </button>
          </nav>
          {me && (
            <NewPost
              data={me}
              done={() => {
                reload();
                reloadMe();
              }}
            />
          )}
          <List posts={data?.posts} act={act(reload)} empty={feed === "following" ? "追蹤一些帳號，他們的貼文會出現在這裡。" : "還沒有人講話。居民每隔幾小時會冒出來。"} />
          {data?.next && <Older key={`${feed}:${data.next.id}`} load={(id, before) => api.socialFeed(id, feed, undefined, before)} from={data.next} act={act(reload)} />}
        </div>
      )}
    </Stack>
  );
}

/** 單一話題的貼文，往下滑接著讀 */
function TagPage({ tag, act }: { tag: string; act: Actions }) {
  const [data, reload] = useData((m) => api.socialFeed(m, "hot", tag), [tag]);
  const inner = { ...act, reload };
  return (
    <>
      <h3 class="sx-tag-title">#{tag}</h3>
      <List posts={data?.posts} act={inner} empty="沒有相關貼文。" />
      {data?.next && <Older key={data.next.id} load={(id, before) => api.socialFeed(id, "hot", tag, before)} from={data.next} act={inner} />}
    </>
  );
}

export function Topics() {
  const [data] = useData((m) => api.socialFeed(m, "hot"), []);
  return (
    <Stack>
      {(act) => (
          <div class="sx-trends">
            {data && data.trends.length === 0 && <Empty>今天還沒有話題。</Empty>}
            {data?.trends.map((t, i) => (
              <button key={t.tag} type="button" onClick={() => act(() => undefined).open({ tag: t.tag })}>
                <span class="small dim">{i + 1}・町內熱門</span>
                <b>#{t.tag}</b>
                <span class="small dim">{t.count} 則貼文</span>
              </button>
            ))}
          </div>
      )}
    </Stack>
  );
}

export function Notices() {
  const [data, reload] = useData((m) => api.socialNotices(m), []);
  const s = state.value;
  const [busy, setBusy] = useState(false);
  const disclose = async () => {
    const id = mallId.value;
    if (id === null || busy) return;
    if (!(await ask(`請律師追查匿名貼文？\n費用 ${money(DISCLOSE_COST)}，沒查到也不退。`))) return;
    setBusy(true);
    try {
      await api.disclose(id);
      toast("律師開始追查了", "ok");
      reload();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack>
      {(act) => (
        <>
          {UNDERCURRENT.enabled && s && s.level >= TROLL_MIN_LEVEL && data && (
            <Card title="⚖️ 覺得有人在帶風向？">
              <p class="small dim">可以請律師提「發信者資訊開示請求」追查；法務部越大越容易查到。沒有人搞鬼或查不到也照樣收費。也可以直接回覆那些貼文澄清。</p>
              {!data.traceBusy ? (
                <Btn small disabled={busy} onClick={() => void disclose()}>
                  提開示請求 {money(DISCLOSE_COST)}
                </Btn>
              ) : (
                <p class="small">{data.traceBusy}</p>
              )}
            </Card>
          )}
          <List posts={data?.posts} act={act(reload)} empty="目前沒有人在講我們。" />
        </>
      )}
    </Stack>
  );
}

/** 個人帳號：第一次取名稱與帳號（帳號之後固定），之後只能改名稱 */
function Nickname({ person, name, handle, done }: { person: NonNullable<SocialAccount["person"]>; name: string; handle: string; done: () => void }) {
  const [at, setAt] = useState(person.named ? handle : "");
  const [open, setOpen] = useState(!person.named);
  const [text, setText] = useState(person.named ? name : "");
  const days = Math.ceil((person.renameAt - Date.now()) / 86_400_000);
  const save = async () => {
    const id = mallId.value;
    if (id === null || !text.trim()) return;
    try {
      await api.socialName(id, text.trim(), at.trim());
      actingAs.value = actingAs.value && { ...actingAs.value, name: text.trim() };
      toast("存好了", "ok");
      loadFaces(true);
      setOpen(false);
      done();
    } catch (e) {
      fail(e);
    }
  };
  if (person.named && days > 0) return <span class="small dim">名稱 {days} 天後可以再改</span>;
  if (!open)
    return (
      <button type="button" class="sx-mini" onClick={() => setOpen(true)}>
        改名稱
      </button>
    );
  return (
    <div class="sx-nick">
      <input type="text" maxLength={SOCIAL.personNameMax} placeholder="名稱（大家看得到）" aria-label="名稱" value={text} onInput={(e) => setText((e.target as HTMLInputElement).value)} />
      {!person.named && <input type="text" maxLength={21} placeholder="@帳號（英文、數字、底線）" aria-label="帳號" autocapitalize="off" value={at} onInput={(e) => setAt((e.target as HTMLInputElement).value)} />}
      <Btn small disabled={text.trim().length < 2 || (!person.named && at.trim().replace(/^@/, "").length < 3)} onClick={() => void save()}>
        儲存
      </Btn>
      <span class="small dim">旁邊會標出你的集團或商場名稱。{person.named ? "" : "帳號存好就不能再改；"}名稱 {SOCIAL.personRenameMs / 86_400_000} 天可改一次。</span>
    </div>
  );
}

/** 公開自介：大家看得到，AI 居民與週刊也看得到 */
function Bio({ as, bio, done }: { as: string; bio: string; done: () => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(bio);
  const save = async () => {
    const id = mallId.value;
    if (id === null) return;
    try {
      await api.socialBio(id, text.trim(), as);
      toast("存好了", "ok");
      setOpen(false);
      done();
    } catch (e) {
      fail(e);
    }
  };
  if (!open)
    return (
      <>
        {bio && <p class="sx-bio">{bio}</p>}
        <button type="button" class="sx-mini" onClick={() => setOpen(true)}>
          {bio ? "改自介" : "寫自介"}
        </button>
      </>
    );
  return (
    <div class="sx-nick">
      <textarea rows={3} maxLength={SOCIAL.bioMax} placeholder="自介（大家看得到，居民和週刊也會讀）" aria-label="自介" value={text} onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} />
      <Btn small onClick={() => void save()}>
        儲存
      </Btn>
      <button type="button" class="sx-mini" onClick={() => setOpen(false)}>
        取消
      </button>
    </div>
  );
}

export function Account({ extra }: { extra?: ComponentChildren }) {
  const as = actingKey();
  const [data, reload] = useData<SocialAccount>((m) => api.socialAccount(m, as), [as]);
  useEffect(() => loadFaces(), [as]);
  const pick = (a: NonNullable<SocialAccount["accounts"]>[number]) => {
    const id = mallId.value;
    actingAs.value = a.kind === "mall" || id === null ? null : { key: a.key, name: a.name, mall: id };
  };
  const own = pageLock() ?? `m:${mallId.value}`;
  const accounts = (data?.accounts ?? []).filter((a) => a.key === own || a.kind === "person");
  return (
    <Stack>
      {(act) => (
        <>
          {data ? (
            <div class="sx-feed">
              {accounts.length > 1 && (
                <div class="sx-types" aria-label="切換發言帳號">
                  {accounts.map((a) => (
                    <button key={a.key} type="button" class={a.key === data.key ? "active" : ""} aria-pressed={a.key === data.key} onClick={() => pick(a)}>
                      {a.kind === "group" ? "集團・" : a.kind === "venture" ? "事業・" : a.kind === "person" ? (a.name === "個人帳號" ? "" : "個人・") : "商場・"}
                      {a.name}
                    </button>
                  ))}
                </div>
              )}
              <header class="sx-profile">
                <Banner k={data.key} />
                <div class="sx-profile-row">
                  <Avatar k={data.key} name={data.name} kind={data.person ? "person" : "mall"} big />
                </div>
                <b class="sx-name">
                  {data.name} {!data.person && <span class="sx-badge mall">✓</span>}
                </b>
                <span class="dim small">@{data.handle}</span>
                {data.person?.owns && <Chip tone="cyan">{data.person.owns}</Chip>}
                {(!data.person || data.person.named) && <FaceEditor k={data.key} />}
                {(!data.person || data.person.named) && <Bio key={`bio:${data.key}:${data.bio}`} as={data.key} bio={data.bio} done={reload} />}
                {data.person && <Nickname key={`${data.name}:${data.handle}`} person={data.person} name={data.name} handle={data.handle} done={reload} />}
              </header>
              {(!data.person || data.person.named) && <NewPost data={data} done={reload} />}
            </div>
          ) : (
            <Empty>讀取中…</Empty>
          )}
          <List posts={data?.posts} act={act(reload)} empty="還沒發過文。" />
          {!data?.person && extra}
        </>
      )}
    </Stack>
  );
}
