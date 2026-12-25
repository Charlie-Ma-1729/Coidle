import { HOLDING, type HoldingAppView, type HoldingSaleView, type WealthView } from "@coidle/shared";
import { useEffect, useState } from "preact/hooks";
import { openGroupHome } from "../../groupNav";
import { moneyShort } from "../../format";
import { errMsg, holdingPost, holdings, refreshHoldings, toast, user, wealth } from "../../store";
import { Btn, Empty } from "../ui";
import { contributionsOf, FoundGroup, MallPicker, type Picks } from "./FoundGroup";

/** 「個人財務 → 集團」：邀請、我的集團入口、成立引導。集團裡的管理（股東、注資、退股）在集團首頁 */

export function GroupHolding(props: { wealth: WealthView | null; meId: number; reload: () => Promise<void> }) {
  const [loading, setLoading] = useState(!holdings.value);
  useEffect(() => {
    void refreshHoldings().then(() => setLoading(false));
  }, []);
  const data = holdings.value;
  if (!data) return <Empty>{loading ? "讀取中…" : "讀不到集團資料，請稍後再開一次"}</Empty>;
  const controls = data.groups.some((g) => g.controllerId === props.meId);
  // 手上有進行中的合資（自己發起或受邀）時，不再同時顯示一份成立表單
  const applying = data.apps.some((a) => a.members.some((m) => m.userId === props.meId));
  return (
    <div>
      {data.sales.map((s) => (
        <SaleOffer key={s.id} sale={s} after={props.reload} />
      ))}
      {data.apps.map((a) => (
        <AppCard key={a.id} app={a} after={props.reload} />
      ))}
      {data.groups.map((g) => (
        <div class="st-sec" key={g.id}>
          <h4>
            🏢 {g.name}
            {g.controllerId === props.meId ? "（你是掌權者）" : ""}
          </h4>
          <p class="small dim">
            你持有 {((g.myShares / g.total) * 100).toFixed(1)}%・集團價值 {moneyShort(g.value)}・旗下商場 {g.malls.length} 座
          </p>
          {g.hqId !== null && (
            <Btn kind="primary" onClick={() => void openGroupHome(g.hqId!)}>
              進入集團首頁
            </Btn>
          )}
          <p class="small dim">股東名冊、讓朋友入股、注資、退股都在集團首頁的「股東與資金」。</p>
        </div>
      ))}
      {!controls && !applying && <FoundGroup wallet={props.wealth?.cash ?? 0} />}
    </div>
  );
}

/** 別人出價要讓我入股（或把股份賣給我） */
export function SaleOffer({ sale: s, after }: { sale: HoldingSaleView; after?: () => Promise<void> }) {
  const act = async (verb: "accept" | "reject") => {
    try {
      await holdingPost(`/api/group-requests/${s.id}/${verb}`);
      if (verb === "accept") toast(`你現在是「${s.groupName}」的股東了`, "ok");
      await after?.();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  return (
    <div class="st-sec fg-invite">
      <h4>✉️ {s.fromName} 邀你入股「{s.groupName}」</h4>
      <p class="small">
        你付 {moneyShort(s.price)}（個人錢包），拿到集團 {s.pct}% 的股份。
        {!s.ctrlOk && " 目前還在等集團掌權者同意。"}
      </p>
      <div class="row" style={{ gap: 8 }}>
        <Btn kind="primary" disabled={!s.ctrlOk} onClick={() => void act("accept")}>
          接受
        </Btn>
        <Btn onClick={() => void act("reject")}>拒絕</Btn>
      </div>
    </div>
  );
}

/** 一份合資成立申請：誰好了、我下一步要按什麼 */
function AppCard({ app, after }: { app: HoldingAppView; after: () => Promise<void> }) {
  const meId = user.value?.id;
  const options = holdings.value?.options ?? [];
  const mine = app.members.find((m) => m.userId === meId);
  const founder = app.members.find((m) => m.userId === app.founderId);
  const [picks, setPicks] = useState<Picks>({});
  const [editing, setEditing] = useState(false);
  const [pay, setPay] = useState("");
  const url = (a: string) => `/api/groups/apps/${app.id}/${a}`;
  const act = async (a: string, body?: unknown) => {
    try {
      const r = await holdingPost(url(a), body);
      setEditing(false);
      await after();
      const g = r.groups.find((x) => x.name === app.name);
      if (g?.hqId && !r.apps.some((x) => x.id === app.id) && a !== "decline") {
        toast(`「${app.name}」成立了！`, "ok");
        await openGroupHome(g.hqId);
      }
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  const picking = !!mine && (mine.contributions.length === 0 || editing);
  const notPicked = app.members.filter((m) => m.contributions.length === 0).map((m) => m.name);
  const short = mine && wealth.value ? mine.fee - wealth.value.cash : 0;
  return (
    <div class="st-sec fg-invite">
      <h4>
        🤝 合資成立「{app.name}」{app.founderId !== meId && founder ? `（${founder.name} 邀請你）` : ""}
      </h4>
      <ol class="fg-status">
        {app.members.map((m) => (
          <li key={m.userId} class={m.confirmed ? "done" : ""}>
            <b>
              {m.confirmed ? "✅" : "⏳"} {m.name}
              {m.userId === meId ? "（你）" : ""}
            </b>
            <small>
              {m.contributions.length === 0
                ? "還沒選要放的商場"
                : notPicked.length > 0
                  ? `放 ${m.contributions.map((c) => c.mallName).join("、")}・股份等大家都選好再算`
                  : `放 ${m.contributions.map((c) => c.mallName).join("、")}・分到 ${(m.groupShares / 100).toFixed(1)}%・出 ${moneyShort(m.fee)}・${m.confirmed ? "已同意" : "還沒按同意"}`}
            </small>
          </li>
        ))}
      </ol>
      {app.blocker && !(mine && notPicked.length > 0) && <p class="fg-warn small">目前還不能成立：{app.blocker}</p>}
      {mine && !picking && notPicked.length > 0 && <p class="small">下一步：等 {notPicked.join("、")} 打開遊戲選要放的商場，選好才算得出各人的股份。</p>}

      {picking && (
        <div class="fg-step">
          <h5>下一步：選你要放進集團的商場</h5>
          <MallPicker options={options} picks={picks} onChange={setPicks} />
          <Btn kind="primary" disabled={contributionsOf(options, picks).length === 0} onClick={() => void act("contributions", { contributions: contributionsOf(options, picks) })}>
            就放這些，看我分到多少
          </Btn>
        </div>
      )}
      {mine && !picking && notPicked.length === 0 && !mine.confirmed && (
        <div class="fg-step">
          <h5>下一步：同意成立</h5>
          <p class="small dim">你分到 {(mine.groupShares / 100).toFixed(1)}%，出 {moneyShort(mine.fee)} 設立費（按下時從你的個人錢包扣，申請沒成立會退回）。</p>
          {short > 0 && <p class="fg-warn small">你的個人錢包還差 {moneyShort(short)}：可以到下面改用商場的錢付。</p>}
          <Btn kind="primary" disabled={!!app.blocker || short > 0} onClick={() => void act("confirm")}>
            同意並付 {moneyShort(mine.fee)}
          </Btn>
        </div>
      )}
      {mine?.confirmed && <p class="small">你這邊好了，等其他人按同意。</p>}

      {app.mallPay.map((p) => (
        <div class="row between" key={p.mallId}>
          <span class="small">
            「{p.mallName}」的現金出 {moneyShort(p.amount)}
            {p.waiting.length ? `（還沒同意：${p.waiting.join("、")}）` : "（股東都同意了）"}
          </span>
          {p.waiting.includes(user.value?.displayName ?? "") && (
            <Btn small onClick={() => void act("consent", { mallId: p.mallId })}>
              同意
            </Btn>
          )}
        </div>
      ))}

      {mine && mine.contributions.length > 0 && (
        <details>
          <summary class="small">改放入的商場、改用商場的錢付設立費</summary>
          <div class="stack">
            <Btn small onClick={() => setEditing(true)}>
              重選要放的商場
            </Btn>
            <div class="row" style={{ flexWrap: "wrap", gap: 6 }}>
              <input type="number" min={0} max={HOLDING.fee} placeholder="商場出多少（0＝不用）" value={pay} onInput={(e) => setPay((e.target as HTMLInputElement).value)} />
              {mine.contributions.map((c) => (
                <Btn small key={c.mallId} onClick={() => void act("mallpay", { mallId: c.mallId, amount: Number(pay || 0) })}>
                  由「{c.mallName}」出
                </Btn>
              ))}
            </div>
            <p class="small dim">改了任何內容，所有人都要重新按同意。</p>
          </div>
        </details>
      )}

      <p class="small dim">{new Date(app.expiresAt).toLocaleString("zh-TW")} 前沒有全部同意就作廢，已扣的錢全數退回。</p>
      {mine && (
        <Btn small kind="danger" onClick={() => void act("decline")}>
          {app.founderId === meId ? "取消邀請" : "不參加"}
        </Btn>
      )}
    </div>
  );
}
