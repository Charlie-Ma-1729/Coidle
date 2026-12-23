import { useCallback, useEffect, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { DISCLOSE_COST, POST_TYPES, SOCIAL, TROLL_MIN_LEVEL, UNDERCURRENT, type PostType, type SocialPostView } from "@coidle/shared";
import { api, type SocialAccount, type SocialProfile } from "../api";
import { Btn, Card, Chip, Empty } from "../components/ui";
import { money } from "../format";
import { mallId, state, toast } from "../store";

// 町聲：虛擬社群。時間軸、話題、通知、官方帳號；點貼文看回覆串，點名字看個人頁。

const fail = (e: unknown) => toast(e instanceof Error ? e.message : "失敗了", "error");
const ago = (ts: number) => {
  const m = Math.max(0, Math.round((Date.now() - ts) / 60_000));
  return m < 1 ? "剛剛" : m < 60 ? `${m} 分鐘前` : m < 1440 ? `${Math.floor(m / 60)} 小時前` : `${Math.floor(m / 1440)} 天前`;
};
const AVATAR = { resident: "🙂", mall: "🏬", media: "🗞️", anon: "👤" } as const;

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

type Open = { thread: number } | { profile: string } | null;

interface Actions {
  reload: () => void;
  open: (o: Open) => void;
}

function Post({ p, act, inThread }: { p: SocialPostView; act: Actions; inThread?: boolean }) {
  const [replying, setReplying] = useState<"reply" | "quote" | null>(null);
  const react = async (kind: "like" | "repost", on: boolean) => {
    const id = mallId.value;
    if (id === null) return;
    try {
      await api.socialReact(id, p.id, kind, on);
      act.reload();
    } catch (e) {
      fail(e);
    }
  };
  return (
    <article class="tenant social-post">
      <div class="row between">
        <button type="button" class="linklike" onClick={() => act.open({ profile: p.author.key })}>
          {AVATAR[p.author.kind]} <b>{p.author.name}</b> <span class="small dim">@{p.author.handle}</span>
        </button>
        <span class="small dim">{ago(p.ts)}</span>
      </div>
      <div class="row" style={{ gap: "4px", flexWrap: "wrap" }}>
        {p.mine && <Chip tone="pink">我們</Chip>}
        {p.pending && <Chip tone="amber">審核中（只有你看得到）</Chip>}
        {p.author.isNew && <Chip tone="dim">剛註冊</Chip>}
        {p.suspicious && <Chip tone="red">疑似水軍</Chip>}
      </div>
      <p style={{ whiteSpace: "pre-wrap", margin: "4px 0" }}>{p.text}</p>
      {p.quote && (
        <blockquote class="small dim">
          <b>{p.quote.name}</b>：{p.quote.text}
        </blockquote>
      )}
      <div class="row small" style={{ gap: "6px", flexWrap: "wrap" }}>
        <Btn small onClick={() => (inThread ? setReplying(replying === "reply" ? null : "reply") : act.open({ thread: p.id }))}>
          💬 {p.replies}
        </Btn>
        <Btn small kind={p.reposted ? "primary" : undefined} title="轉發" onClick={() => void react("repost", !p.reposted)}>
          🔁 {p.reposts}
        </Btn>
        <Btn small kind={p.liked ? "primary" : undefined} title="按讚" onClick={() => void react("like", !p.liked)}>
          ♥ {p.likes}
        </Btn>
        <Btn small title="引用" onClick={() => setReplying(replying === "quote" ? null : "quote")}>
          ✍️ 引用
        </Btn>
      </div>
      {replying && (
        <Composer
          placeholder={replying === "reply" ? "用官方帳號回覆" : "引用並加上你的話"}
          submit={async (id, text) => {
            await api.socialPost(id, replying === "reply" ? { text, replyTo: p.id } : { text, quoteOf: p.id });
            setReplying(null);
            act.reload();
          }}
        />
      )}
    </article>
  );
}

function Composer({ placeholder, submit, children, disabled }: { placeholder: string; submit: (id: number, text: string) => Promise<void>; children?: ComponentChildren; disabled?: boolean }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    const id = mallId.value;
    if (id === null || busy || !text.trim()) return;
    setBusy(true);
    try {
      await submit(id, text.trim());
      setText("");
      toast("送出了，審核通過後大家就看得到", "ok");
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="stack" style={{ marginTop: "6px" }}>
      {children}
      <textarea rows={2} maxLength={SOCIAL.maxLength} placeholder={placeholder} aria-label={placeholder} value={text} onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} />
      <div class="row between">
        <span class="small dim">
          {text.length}／{SOCIAL.maxLength}・內容會交給 AI 審核
        </span>
        <Btn small kind="primary" disabled={busy || disabled || !text.trim()} onClick={() => void send()}>
          發佈
        </Btn>
      </div>
    </div>
  );
}

function Thread({ id, act }: { id: number; act: Actions }) {
  const [data, reload] = useData((m) => api.socialThread(m, id), [id]);
  if (!data) return <Empty>讀取中…</Empty>;
  const inner = { ...act, reload };
  return (
    <div class="stack">
      <Post p={data.post} act={inner} inThread />
      {data.replies.map((r) => (
        <div key={r.id} style={{ marginLeft: "18px" }}>
          <Post p={r} act={inner} inThread />
        </div>
      ))}
      {data.replies.length === 0 && <Empty>還沒有人回覆。</Empty>}
    </div>
  );
}

function Profile({ k, act }: { k: string; act: Actions }) {
  const [data, reload] = useData<SocialProfile>((m) => api.socialProfile(m, k), [k]);
  if (!data) return <Empty>讀取中…</Empty>;
  const follow = async () => {
    const id = mallId.value;
    if (id === null) return;
    try {
      await api.socialFollow(id, k, !data.following);
      reload();
    } catch (e) {
      fail(e);
    }
  };
  return (
    <div class="stack">
      <Card
        title={data.name}
        right={
          <Btn small kind={data.following ? undefined : "primary"} onClick={() => void follow()}>
            {data.following ? "取消追蹤" : "追蹤"}
          </Btn>
        }
      >
        <p class="small dim">@{data.handle}</p>
      </Card>
      {data.posts.map((p) => (
        <Post key={p.id} p={p} act={{ ...act, reload }} />
      ))}
      {data.posts.length === 0 && <Empty>還沒有貼文。</Empty>}
    </div>
  );
}

/** 清單頁共用：點進回覆串或個人頁時，整頁換成它，上方可返回 */
function Stack({ children }: { children: (act: (reload: () => void) => Actions) => ComponentChildren }) {
  const [open, setOpen] = useState<Open>(null);
  const act = (reload: () => void): Actions => ({ reload, open: setOpen });
  if (!open) return <>{children(act)}</>;
  const inner = act(() => undefined);
  return (
    <>
      <div class="row">
        <Btn small onClick={() => setOpen(null)}>
          ← 返回
        </Btn>
      </div>
      {"thread" in open ? <Thread id={open.thread} act={inner} /> : <Profile k={open.profile} act={inner} />}
    </>
  );
}

function List({ posts, act, empty }: { posts: SocialPostView[] | undefined; act: Actions; empty: string }) {
  if (!posts) return <Empty>讀取中…</Empty>;
  if (posts.length === 0) return <Empty>{empty}</Empty>;
  return (
    <div class="stack">
      {posts.map((p) => (
        <Post key={p.id} p={p} act={act} />
      ))}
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
  return (
    <Stack>
      {(act) => (
        <>
          <nav class="zones" aria-label="時間軸來源">
            {FEEDS.map((f) => (
              <button key={f.id} type="button" class={`zone-tab ${feed === f.id ? "active" : ""}`} aria-pressed={feed === f.id} onClick={() => setFeed(f.id)}>
                {f.label}
              </button>
            ))}
            <button type="button" class="zone-tab" onClick={reload}>
              ⟳ 重新整理
            </button>
          </nav>
          <List posts={data?.posts} act={act(reload)} empty={feed === "following" ? "追蹤一些帳號，他們的貼文會出現在這裡。" : "還沒有人講話。居民每隔幾小時會冒出來。"} />
        </>
      )}
    </Stack>
  );
}

export function Topics() {
  const [tag, setTag] = useState<string | undefined>(undefined);
  const [data, reload] = useData((m) => api.socialFeed(m, "hot", tag), [tag]);
  return (
    <Stack>
      {(act) => (
        <>
          <Card title="🔥 熱門話題">
            {data && data.trends.length === 0 && <Empty>今天還沒有話題。</Empty>}
            <div class="row" style={{ gap: "6px", flexWrap: "wrap" }}>
              {data?.trends.map((t) => (
                <Btn key={t.tag} small kind={tag === t.tag ? "primary" : undefined} onClick={() => setTag(tag === t.tag ? undefined : t.tag)}>
                  #{t.tag}（{t.count}）
                </Btn>
              ))}
            </div>
          </Card>
          {tag && <List posts={data?.posts} act={act(reload)} empty="沒有相關貼文。" />}
        </>
      )}
    </Stack>
  );
}

export function Notices() {
  const [data, reload] = useData((m) => api.socialNotices(m), []);
  const s = state.value;
  const [busy, setBusy] = useState(false);
  const attacked = data?.posts.some((p) => p.kind === "troll" || p.kind === "smear");
  const disclose = async () => {
    const id = mallId.value;
    if (id === null || busy) return;
    setBusy(true);
    try {
      await api.disclose(id);
      toast("律師開始追查了", "ok");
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
          {UNDERCURRENT.enabled && s && s.level >= TROLL_MIN_LEVEL && attacked && (
            <Card title="⚖️ 有人在帶風向">
              <p class="small dim">可以請律師提「發信者資訊開示請求」追出是誰；法務部越大越容易查到。也可以直接回覆那些貼文澄清。</p>
              <Btn small disabled={busy} onClick={() => void disclose()}>
                提開示請求 {money(DISCLOSE_COST)}
              </Btn>
            </Card>
          )}
          <List posts={data?.posts} act={act(reload)} empty="目前沒有人在講我們。" />
        </>
      )}
    </Stack>
  );
}

export function Account({ extra }: { extra?: ComponentChildren }) {
  const [data, reload] = useData<SocialAccount>((m) => api.socialAccount(m), []);
  const [type, setType] = useState<PostType>("talk");
  const wait = data ? Math.ceil((data.nextPostAt - Date.now()) / 60_000) : 0;
  return (
    <Stack>
      {(act) => (
        <>
          <Card title="📝 用官方帳號發文" right={data ? <span class="small dim">今天還能回覆 {data.repliesLeft} 則</span> : undefined}>
            {wait > 0 && <p class="small dim">每 4 小時一則，還要等 {wait >= 60 ? `${Math.floor(wait / 60)} 小時 ${wait % 60} 分` : `${wait} 分鐘`}。</p>}
            <Composer
              placeholder="想跟大家說什麼？可以用 #話題"
              disabled={wait > 0}
              submit={async (id, text) => {
                await api.socialPost(id, { text, type });
                reload();
              }}
            >
              <div class="seg">
                {POST_TYPES.map((t) => (
                  <button key={t.id} type="button" class={type === t.id ? "active" : ""} onClick={() => setType(t.id)}>
                    <b>{t.name}</b>
                  </button>
                ))}
              </div>
              <p class="small dim">{POST_TYPES.find((t) => t.id === type)!.hint}</p>
            </Composer>
          </Card>
          <List posts={data?.posts} act={act(reload)} empty="還沒發過文。" />
          {extra}
        </>
      )}
    </Stack>
  );
}
