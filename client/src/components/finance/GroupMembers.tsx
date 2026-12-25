import { PERM_LEVEL_NAME, type HoldingView, type PermLevel } from "@coidle/shared";
import { useEffect, useState } from "preact/hooks";
import { request } from "../../api";
import { moneyShort } from "../../format";
import { errMsg, holdingPost, holdings, refreshHoldings, toast, user } from "../../store";
import { ask, askText } from "../ConfirmHost";
import { Btn, Card, Chip, Empty, Field } from "../ui";
import { contributionsOf, MallPicker, type Picks } from "./FoundGroup";

/** 集團首頁「股東與資金」：股東名冊、讓朋友入股、注資、放入商場、退股、股利 */

interface Pending {
  id: number;
  kind: "capital" | "contribute" | "sale";
  userId: number;
  userName: string;
  data: { amount?: number; shares?: number; price?: number; ctrlOk?: boolean; contributions?: { mallId: number; shares: number }[] };
}

const num = (v: string) => Math.floor(Number(v));
const val = (e: Event) => (e.target as HTMLInputElement | HTMLSelectElement).value;

export function GroupMembers({ groupId }: { groupId: number }) {
  useEffect(() => {
    void refreshHoldings();
  }, [groupId]);
  const g = holdings.value?.groups.find((x) => x.id === groupId);
  if (!g) return <Empty>讀取股東資料中…</Empty>;
  return <Members g={g} />;
}

function Members({ g }: { g: HoldingView }) {
  const meId = user.value?.id;
  const boss = g.controllerId === meId;
  const url = (a: string) => `/api/groups/${g.id}/${a}`;
  const [pending, setPending] = useState<Pending[]>([]);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    request<{ requests: Pending[] }>("GET", url("requests")).then((r) => setPending(r.requests ?? []), () => undefined);
  }, [g.id, version]);
  const act = async (u: string, body?: unknown, ok?: string) => {
    try {
      await holdingPost(u, body);
      setVersion((v) => v + 1);
      if (ok) toast(ok, "ok");
      return true;
    } catch (e) {
      toast(errMsg(e), "error");
      return false;
    }
  };
  const describe = (p: Pending) =>
    p.kind === "capital"
      ? `想出 ${moneyShort(p.data.amount ?? 0)} 換股份`
      : p.kind === "contribute"
        ? `想把 ${p.data.contributions?.length ?? 0} 座商場的持股放進集團換股份`
        : `要把 ${(((p.data.shares ?? 0) / g.total) * 100).toFixed(1)}% 賣給別人（${moneyShort(p.data.price ?? 0)}）`;

  return (
    <>
      {pending.length > 0 && (
        <Card title="📨 等待中的申請">
          <div class="stack">
            {pending.map((p) => (
              <div class="row between tenant" key={p.id}>
                <span class="small">
                  <b>{p.userName}</b> {describe(p)}
                </span>
                <span class="row" style={{ gap: 6 }}>
                  {boss && p.userId !== meId && !(p.kind === "sale" && p.data.ctrlOk) && (
                    <Btn small kind="primary" onClick={() => void act(`/api/group-requests/${p.id}/approve`)}>
                      同意
                    </Btn>
                  )}
                  {(boss || p.userId === meId) && (
                    <Btn small onClick={() => void act(`/api/group-requests/${p.id}/reject`)}>
                      {p.userId === meId ? "撤回" : "拒絕"}
                    </Btn>
                  )}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card title="👥 股東" right={<Chip tone="cyan">你 {((g.myShares / g.total) * 100).toFixed(1)}%（共 {g.total.toLocaleString()} 股）</Chip>}>
        <div class="stack">
          <div class="gm-bar" aria-hidden="true">
            {g.holders.map((h, i) => (
              <i key={h.userId} style={{ width: `${h.pct}%`, background: `hsl(${(330 + i * 75) % 360} 75% 62%)` }} />
            ))}
          </div>
          {g.holders.map((h, i) => (
            <div class="row between tenant" key={h.userId}>
              <span>
                <i class="gm-dot" style={{ background: `hsl(${(330 + i * 75) % 360} 75% 62%)` }} />
                <b>{h.name}</b> {h.pct}% <span class="small dim">（{h.shares.toLocaleString()} 股）</span> {h.isController && <Chip tone="amber">掌權者</Chip>}
                {h.daysOffline !== undefined && <span class="small dim">（{h.daysOffline} 天未上線）</span>}
              </span>
              <span class="row" style={{ gap: 6 }}>
                {boss && !h.isController && (
                  <select
                    aria-label={`${h.name}能在集團裡做什麼`}
                    value=""
                    onChange={(e) => {
                      const lv = val(e) as PermLevel;
                      (e.target as HTMLSelectElement).value = "";
                      if (lv) void act(url("perm"), { userId: h.userId, perm: { ops: lv, fin: lv } }, `已設定 ${h.name} 的權限`);
                    }}
                  >
                    <option value="">設定權限…</option>
                    {(["view", "operate", "decide"] as PermLevel[]).map((lv) => (
                      <option key={lv} value={lv}>
                        {PERM_LEVEL_NAME[lv]}
                      </option>
                    ))}
                  </select>
                )}
                {(h.daysOffline ?? 0) >= 10 && h.userId !== meId && g.myShares > 0 && (
                  <Btn
                    small
                    onClick={async () => {
                      const t = await askText(`承接 ${h.name} 的股份：要承接幾股？（每天最多對方持股的 10%，價格照集團估值）`, "");
                      if (t && num(t) >= 1) await act(url("takeover"), { sellerId: h.userId, shares: num(t) });
                    }}
                  >
                    承接
                  </Btn>
                )}
              </span>
            </div>
          ))}
          <p class="small dim">持股超過一半的人是掌權者（沒有人過半時是發起人）。</p>
        </div>
      </Card>

      <Invite g={g} act={act} />
      <MoreActions g={g} boss={boss} act={act} />
    </>
  );
}

type Mode = "capital" | "contribute" | "buyback" | "dividend";
type Act = (u: string, body?: unknown, ok?: string) => Promise<boolean>;

/** 讓朋友入股＝把自己的一部分股份賣給他（他接受才成交） */
function Invite({ g, act }: { g: HoldingView; act: Act }) {
  const friends = holdings.value?.friends ?? [];
  const [who, setWho] = useState("");
  const [account, setAccount] = useState("");
  const [pct, setPct] = useState("10");
  const [price, setPrice] = useState<string | null>(null);
  const mine = (g.myShares / g.total) * 100;
  const shares = Math.floor((g.total * (Number(pct) || 0)) / 100);
  const fair = Math.floor((g.value * shares) / g.total);
  const amount = price === null ? fair : num(price || "0");
  const other = who === "other";
  const name = other ? account.trim() : (friends.find((f) => String(f.userId) === who)?.name ?? "");
  const ok = !!name && shares >= 1 && shares <= g.myShares && amount >= 0;
  return (
    <Card title="🤝 讓朋友入股">
      <div class="stack">
        <p class="small dim">從你自己的股份裡分一部分給朋友，朋友付錢給你。朋友按「接受」才會成交。</p>
        <Field label="要邀請誰">
          <select value={who} onChange={(e) => setWho(val(e))}>
            <option value="">選一位…</option>
            {friends.map((f) => (
              <option key={f.userId} value={String(f.userId)}>
                {f.name}
              </option>
            ))}
            <option value="other">其他人（打登入帳號）</option>
          </select>
        </Field>
        {other && (
          <Field label="對方的登入帳號">
            <input type="text" value={account} onInput={(e) => setAccount(val(e))} />
          </Field>
        )}
        <Field label={`給對方多少股份（你目前有 ${mine.toFixed(1)}%）`}>
          <input type="number" min={1} max={mine} value={pct} onInput={(e) => (setPct(val(e)), setPrice(null))} />
        </Field>
        <Field label="開價" hint={`照集團估值大約是 ${moneyShort(fair)}；填 0 就是送（可能要繳贈與稅）`}>
          <input type="number" min={0} value={price ?? String(fair)} onInput={(e) => setPrice(val(e))} />
        </Field>
        <Btn
          kind="primary"
          disabled={!ok}
          onClick={async () => {
            if (!(await ask(`邀請 ${name} 入股？\n對方付 ${moneyShort(amount)}，拿到 ${Number(pct)}% 的「${g.name}」股份。`, { ok: "送出邀請" }))) return;
            await act(url(g.id, "sale"), { ...(other ? { to: name } : { toId: Number(who) }), shares, price: amount }, "邀請送出了，等對方接受");
          }}
        >
          送出邀請
        </Btn>
      </div>
    </Card>
  );
}

const url = (id: number, a: string) => `/api/groups/${id}/${a}`;

/** 注資、放入商場、退股、股利：不常用，收成一張卡 */
function MoreActions({ g, boss, act }: { g: HoldingView; boss: boolean; act: Act }) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [amount, setAmount] = useState("");
  const [picks, setPicks] = useState<Picks>({});
  const options = holdings.value?.options ?? [];
  const list: { id: Mode; label: string }[] = [
    { id: "capital", label: "💴 我要增資" },
    { id: "contribute", label: "🏬 再放入商場" },
    { id: "buyback", label: "🚪 我要退股" },
    ...(boss ? [{ id: "dividend" as const, label: "🎁 發股利" }] : []),
  ];
  const n = num(amount);
  const send = async (a: string, body: unknown, ok: string) => {
    if (await act(url(g.id, a), body, ok)) {
      setMode(null);
      setAmount("");
    }
  };
  return (
    <Card title="其他資金操作">
      <div class="stack">
        <div class="row" style={{ flexWrap: "wrap", gap: 6 }}>
          {list.map((x) => (
            <Btn key={x.id} small kind={mode === x.id ? "primary" : "ghost"} onClick={() => (setMode(mode === x.id ? null : x.id), setAmount(""))}>
              {x.label}
            </Btn>
          ))}
        </div>
        {mode === "capital" && (
          <>
            <p class="small dim">
              你的個人錢包出錢進集團庫，換發新股給你{boss ? "" : "（要掌權者同意）"}。
              {g.capitalRoom != null && ` 掌權者已離線 3 天以上：今天還能免核准注入 ${moneyShort(g.capitalRoom)}。`}
            </p>
            <Field label="金額">
              <input type="number" min={1} value={amount} onInput={(e) => setAmount(val(e))} />
            </Field>
            <Btn kind="primary" disabled={!(n >= 1)} onClick={() => void send("capital", { amount: n }, boss ? "增資完成" : "送出申請了")}>
              增資
            </Btn>
          </>
        )}
        {mode === "contribute" && (
          <>
            <p class="small dim">把你手上其他商場的持股放進集團，換集團新股{boss ? "" : "（要掌權者同意）"}。</p>
            <MallPicker options={options} picks={picks} onChange={setPicks} />
            <Btn kind="primary" disabled={contributionsOf(options, picks).length === 0} onClick={() => void send("contribute", { contributions: contributionsOf(options, picks) }, boss ? "放進集團了" : "送出申請了")}>
              放進集團
            </Btn>
          </>
        )}
        {mode === "buyback" && (
          <>
            <p class="small dim">集團用集團庫買回你的股份，錢進你的個人錢包。新買的股份要鎖一段時間，回購價有折扣。</p>
            <Field label="要退掉幾 %（占整個集團）">
              <input type="number" min={1} value={amount} onInput={(e) => setAmount(val(e))} />
            </Field>
            <Btn kind="danger" disabled={!(n >= 1)} onClick={async () => (await ask(`讓集團買回你的 ${n}% 股份？`, { danger: true, ok: "退股" })) && void send("buyback", { shares: Math.floor((g.total * n) / 100) }, "退股完成")}>
              退股
            </Btn>
          </>
        )}
        {mode === "dividend" && (
          <>
            <p class="small dim">從集團庫發給所有股東（按持股比例，扣稅後進各人錢包）。一次最多集團庫的 30%，目前集團庫 {moneyShort(g.cash)}。</p>
            <Field label="總金額">
              <input type="number" min={1} value={amount} onInput={(e) => setAmount(val(e))} />
            </Field>
            <Btn kind="primary" disabled={!(n >= 1)} onClick={() => void send("dividend", { amount: n }, "股利發出了")}>
              發股利
            </Btn>
          </>
        )}
      </div>
    </Card>
  );
}
