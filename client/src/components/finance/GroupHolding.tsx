import { HOLDING, PERM_LEVEL_NAME, type HoldingAppView, type HoldingView, type PermLevel, type WealthView } from "@coidle/shared";
import { useEffect, useState } from "preact/hooks";
import { request } from "../../api";
import { moneyShort } from "../../format";
import { errMsg, groupPage, leaveMall, personalPage, openMall, toast } from "../../store";
import { Btn, Empty, Field } from "../ui";
import { askText } from "../ConfirmHost";

/** 集團控股公司（docs/group-holding.md 第 1–4 節）：成立申請、股東、旗下商場、集團庫。總開關關閉時整個分頁不出現 */

interface Overview {
  groups: HoldingView[];
  apps: HoldingAppView[];
  sales: { id: number; groupName: string; shares: number; price: number; ctrlOk: boolean }[];
}
interface Pending {
  id: number;
  kind: "capital" | "contribute" | "sale";
  userId: number;
  userName: string;
  data: { amount?: number; shares?: number; price?: number; ctrlOk?: boolean; contributions?: { mallId: number; shares: number }[] };
}
type Act = (url: string, body?: unknown) => Promise<void>;

const val = (e: Event) => (e.target as HTMLInputElement | HTMLSelectElement).value;

export function GroupHolding(props: { wealth: WealthView | null; meId: number; reload: () => Promise<void> }) {
  const [data, setData] = useState<Overview | null>(null);
  const [version, setVersion] = useState(0);
  const [name, setName] = useState("");
  const [invite, setInvite] = useState("");

  useEffect(() => {
    request<Overview>("GET", "/api/groups").then(setData, (e) => toast(errMsg(e), "error"));
  }, []);

  const act: Act = async (url, body = {}) => {
    try {
      setData(await request<Overview>("POST", url, body));
      setVersion((v) => v + 1);
      await props.reload();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };

  if (!data) return <Empty>讀取中…</Empty>;
  const stakes = props.wealth?.stakes.filter((s) => s.shares > 0) ?? [];
  return (
    <div>
      {data.sales.length > 0 && (
        <div class="st-sec">
          <h4>給你的集團股份出價</h4>
          <div class="st-list">
            {data.sales.map((s) => (
              <div class="st-li" key={s.id}>
                <span class="grow">
                  {s.groupName} {s.shares.toLocaleString()} 股，價金 {moneyShort(s.price)}
                  {!s.ctrlOk && <small>還在等掌權者同意</small>}
                </span>
                <Btn small kind="primary" disabled={!s.ctrlOk} onClick={() => act(`/api/group-requests/${s.id}/accept`)}>
                  買下
                </Btn>
                <Btn small onClick={() => act(`/api/group-requests/${s.id}/reject`)}>
                  拒絕
                </Btn>
              </div>
            ))}
          </div>
        </div>
      )}

      {data.groups.map((g) => (
        <GroupCard key={g.id} group={g} meId={props.meId} stakes={stakes} act={act} version={version} />
      ))}

      {data.apps.map((a) => (
        <AppCard key={a.id} app={a} meId={props.meId} stakes={stakes} act={act} />
      ))}

      <div class="st-sec">
        <h4>發起成立集團</h4>
        <p class="small dim">
          設立費 {moneyShort(HOLDING.fee)}，按各人分到的集團股份分攤。放入的商場裡至少一座要達到 Lv.{HOLDING.minLevel}、累計營收 {moneyShort(HOLDING.minRevenue)}。
        </p>
        <form
          class="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void act("/api/groups/apps", { name, invite: invite.split(/[,、\s]+/).filter(Boolean) });
          }}
        >
          <Field label="集團名稱">
            <input type="text" maxLength={HOLDING.nameMax} value={name} required onInput={(e) => setName(val(e))} />
          </Field>
          <Field label="邀請的玩家帳號" hint="多人用逗號分開；一個人成立就留空">
            <input type="text" value={invite} onInput={(e) => setInvite(val(e))} />
          </Field>
          <Btn kind="primary" type="submit">
            建立申請
          </Btn>
        </form>
      </div>
    </div>
  );
}

type Stakes = WealthView["stakes"];

/** 選一座自己持股的商場與股數 */
function StakePick(props: { stakes: Stakes; label: string; onPick: (mallId: number, shares: number) => void }) {
  const [mall, setMall] = useState(0);
  const [shares, setShares] = useState("");
  const pick = props.stakes.find((s) => s.mallId === mall) ?? props.stakes[0];
  if (!pick) return <p class="small dim">你目前沒有任何商場持股可以放入。</p>;
  return (
    <div class="row">
      <select value={pick.mallId} onChange={(e) => setMall(Number(val(e)))}>
        {props.stakes.map((s) => (
          <option value={s.mallId} key={s.mallId}>
            {s.mallName}（{s.shares.toLocaleString()} 股）
          </option>
        ))}
      </select>
      <input type="number" min={1} max={pick.shares} placeholder="股數" value={shares} onInput={(e) => setShares(val(e))} />
      <Btn small onClick={() => props.onPick(pick.mallId, Number(shares || pick.shares))}>
        {props.label}
      </Btn>
    </div>
  );
}

function AppCard(props: { app: HoldingAppView; meId: number; stakes: Stakes; act: Act }) {
  const { app, act } = props;
  const url = (a: string) => `/api/groups/apps/${app.id}/${a}`;
  const mine = app.members.find((m) => m.userId === props.meId);
  const [pay, setPay] = useState("");
  return (
    <div class="st-sec">
      <h4>成立申請：{app.name}</h4>
      <p class="small dim">
        {new Date(app.expiresAt).toLocaleString("zh-TW")} 前沒有全部確認就作廢，預扣全額退回。任何人改了內容，所有人要重新確認。
      </p>
      <div class="st-list">
        {app.members.map((m) => (
          <div class="st-li" key={m.userId}>
            <span class="grow">
              {m.name}
              {m.userId === app.founderId ? "（發起人）" : ""}：{m.contributions.map((c) => `${c.mallName} ${c.shares.toLocaleString()} 股`).join("、") || "還沒放入持股"}
              <small>
                估值 {moneyShort(m.value)}・集團股份 {(m.groupShares / 100).toFixed(2)}%・設立費分攤 {moneyShort(m.fee)}
              </small>
            </span>
            <span>{m.confirmed ? "已確認" : "未確認"}</span>
          </div>
        ))}
        {app.mallPay.map((p) => (
          <div class="st-li" key={p.mallId}>
            <span class="grow">
              {p.mallName} 的商場資金付 {moneyShort(p.amount)}
              <small>{p.waiting.length ? `還沒同意：${p.waiting.join("、")}` : "股東全體同意"}</small>
            </span>
            <Btn small onClick={() => act(url("consent"), { mallId: p.mallId })}>
              同意
            </Btn>
          </div>
        ))}
      </div>
      {app.blocker && <p class="small">目前不能成立：{app.blocker}</p>}
      {mine && (
        <div class="stack">
          <StakePick
            stakes={props.stakes}
            label="放入這份持股"
            onPick={(mallId, shares) => act(url("contributions"), { contributions: [...mine.contributions.filter((c) => c.mallId !== mallId).map((c) => ({ mallId: c.mallId, shares: c.shares })), { mallId, shares }] })}
          />
          {mine.contributions.length > 0 && (
            <div class="row">
              <input type="number" min={0} max={HOLDING.fee} placeholder="用商場資金付的金額" value={pay} onInput={(e) => setPay(val(e))} />
              {mine.contributions.map((c) => (
                <Btn small key={c.mallId} onClick={() => act(url("mallpay"), { mallId: c.mallId, amount: Number(pay || 0) })}>
                  由{c.mallName}付
                </Btn>
              ))}
            </div>
          )}
          <div class="row">
            <Btn kind="primary" small disabled={mine.confirmed || !!app.blocker} onClick={() => act(url("confirm"))}>
              確認並預扣 {moneyShort(mine.fee)}
            </Btn>
            <Btn kind="danger" small onClick={() => act(url("decline"))}>
              取消申請
            </Btn>
          </div>
        </div>
      )}
    </div>
  );
}

function GroupCard(props: { group: HoldingView; meId: number; stakes: Stakes; act: Act; version: number }) {
  const { group: g, act, meId } = props;
  const boss = g.controllerId === meId;
  const url = (a: string) => `/api/groups/${g.id}/${a}`;
  const [pending, setPending] = useState<Pending[]>([]);
  const [amount, setAmount] = useState("");
  const [shares, setShares] = useState("");
  const [to, setTo] = useState("");
  useEffect(() => {
    request<{ requests: Pending[] }>("GET", `/api/groups/${g.id}/requests`).then((r) => setPending(r.requests), () => undefined);
  }, [g.id, props.version]);

  const describe = (p: Pending) =>
    p.kind === "capital" ? `注資 ${moneyShort(p.data.amount ?? 0)} 換股` : p.kind === "contribute" ? `放入 ${p.data.contributions?.length ?? 0} 座商場的持股換股` : `出售 ${p.data.shares?.toLocaleString()} 股（${moneyShort(p.data.price ?? 0)}）`;

  return (
    <div class="st-sec">
      <h4>
        {g.name}
        {boss ? "（你是掌權者）" : ""}
      </h4>
      <p class="small dim">
        集團價值 {moneyShort(g.value)}・集團庫 {moneyShort(g.cash)}・你持有 {((g.myShares / g.total) * 100).toFixed(2)}%
      </p>
      {g.hqId !== null && (
        <Btn
          small
          kind="primary"
          onClick={() => {
            leaveMall();
            personalPage.value = null;
            groupPage.value = "home";
            void openMall(g.hqId!).catch((e) => toast(errMsg(e), "error"));
          }}
        >
          進入集團本部（事業）
        </Btn>
      )}
      <div class="st-list">
        {g.malls.map((m) => (
          <div class="st-li" key={m.mallId}>
            <span class="grow">
              {m.mallName}
              <small>{m.controlled ? "集團過半，掌權者管理" : "集團是一般股東"}</small>
            </span>
            <span>
              {m.pct}%・{moneyShort(m.value)}
            </span>
          </div>
        ))}
        {g.holders.map((h) => (
          <div class="st-li" key={h.userId}>
            <span class="grow">
              {h.name}
              {h.isController ? "（掌權）" : ""}
              {h.daysOffline !== undefined ? `（${h.daysOffline} 天未上線）` : ""}
            </span>
            <span>{h.pct}%</span>
            {(h.daysOffline ?? 0) >= 10 && h.userId !== meId && g.holders.some((x) => x.userId === meId) && (
              <Btn
                small
                onClick={async () => {
                  const t = await askText(`承接 ${h.name} 的股份：要承接幾股？（每天最多他持股的 10%，價格照集團估值）`, "");
                  const n = Math.floor(Number(t ?? ""));
                  if (t && n >= 1) await act(url("takeover"), { sellerId: h.userId, shares: n });
                }}
              >
                承接
              </Btn>
            )}
            {boss && !h.isController && (
              <>
                {(["view", "operate", "decide"] as PermLevel[]).map((lv) => (
                  <Btn small key={lv} onClick={() => act(url("perm"), { userId: h.userId, perm: { ops: lv, fin: lv } })}>
                    {PERM_LEVEL_NAME[lv]}
                  </Btn>
                ))}
              </>
            )}
          </div>
        ))}
        {pending.map((p) => (
          <div class="st-li" key={`p${p.id}`}>
            <span class="grow">
              {p.userName}：{describe(p)}
            </span>
            {boss && !(p.kind === "sale" && p.data.ctrlOk) && (
              <Btn small kind="primary" onClick={() => act(`/api/group-requests/${p.id}/approve`)}>
                同意
              </Btn>
            )}
            {(boss || p.userId === meId) && (
              <Btn small onClick={() => act(`/api/group-requests/${p.id}/reject`)}>
                {p.userId === meId ? "撤回" : "拒絕"}
              </Btn>
            )}
          </div>
        ))}
      </div>

      <div class="stack">
        <div class="row">
          <input type="number" min={1} placeholder="金額" value={amount} onInput={(e) => setAmount(val(e))} />
          <Btn small onClick={() => act(url("capital"), { amount: Number(amount) })}>
            注資換股
          </Btn>
          <span class="small dim">
            {g.capitalRoom != null
              ? `掌權者已離線 3 天以上：你今天還能免核准直接注入 ${moneyShort(g.capitalRoom)}，超過的部分送申請`
              : "掌權者離線 3 天以上時，現有股東每天在集團估值 5% 內的注資免核准"}
          </span>
          {boss && (
            <Btn small onClick={() => act(url("dividend"), { amount: Number(amount) })}>
              發股利
            </Btn>
          )}
        </div>
        <div class="row">
          <input type="number" min={1} placeholder="股數" value={shares} onInput={(e) => setShares(val(e))} />
          <Btn small onClick={() => act(url("buyback"), { shares: Number(shares) })}>
            讓集團回購
          </Btn>
        </div>
        <div class="row">
          <input type="text" placeholder="買方帳號" value={to} onInput={(e) => setTo(val(e))} />
          <Btn small onClick={() => act(url("sale"), { to, shares: Number(shares), price: Number(amount || 0) })}>
            用上面的股數與金額出售
          </Btn>
        </div>
        <StakePick stakes={props.stakes} label="放入持股換股" onPick={(mallId, n) => act(url("contribute"), { contributions: [{ mallId, shares: n }] })} />
      </div>
    </div>
  );
}
