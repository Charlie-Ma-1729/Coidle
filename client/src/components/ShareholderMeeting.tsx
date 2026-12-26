// 股東會（階段 6.2）：玩家集團的股東（不一定是成員）看議案、提案（持股 ≥ 5%）、投票。規則見 shared/src/game/shareholder.ts、docs/group-ma.md §11。
import { RESOLUTION, RESOLUTION_KIND, RESOLUTION_STATUS_TEXT, type ResolutionKind, type ResolutionView, type ResolutionsView } from "@coidle/shared";
import { useEffect, useState } from "preact/hooks";
import { api } from "../api";
import { Btn, Card, Chip } from "./ui";
import { moneyShort } from "../format";
import { useAction } from "./finance/useAction";
import { ask } from "./ConfirmHost";

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : 0);
const leftText = (ms: number) => {
  const h = Math.max(0, Math.ceil(ms / 3_600_000));
  return h >= 24 ? `${Math.round(h / 24)} 天` : `${h} 小時`;
};

function Row(props: { r: ResolutionView; busy: boolean; run: ReturnType<typeof useAction>["run"]; reload: () => Promise<unknown> }) {
  const { r, busy, run } = props;
  const open = r.status === "open";
  const need = r.special ? "贊成要達全體 2/3（或投票期結束時出席過 1/2 且贊成達投票的 2/3）" : "贊成過半立刻通過（或投票期結束時出席過 1/3 且贊成多於反對）";
  const detail = r.kind === "rename" ? `新名「${r.payload.name}」` : r.kind === "dividend" ? `金額 ${moneyShort(r.payload.amount ?? 0)}` : r.kind === "appoint" ? `選任 ${r.payload.userName ?? "成員"}` : "撤退全部事業、集團庫分給股東、下市";
  return (
    <div class="st-stake" data-testid="resolution">
      <div class="st-li">
        <span class="grow">
          <b>
            {r.icon} {r.kindName}
          </b>{" "}
          <Chip tone={open ? "amber" : r.status === "passed" ? "green" : "dim"}>{RESOLUTION_STATUS_TEXT[r.status] ?? r.status}</Chip> {r.special && <Chip tone="red">特別決議</Chip>}
          <small>
            {detail}・提案人 {r.proposerName}
            {open ? `・還有 ${leftText(r.closesAt - Date.now())}` : r.note ? `・${r.note}` : ""}
          </small>
          <small>
            贊成 {r.yes.toLocaleString()}（{pct(r.yes, r.eligible)}%）／反對 {r.no.toLocaleString()}（{pct(r.no, r.eligible)}%）／全體 {r.eligible.toLocaleString()} 股（公司持股不投票）
          </small>
        </span>
      </div>
      {open && (
        <div class="row" style={{ gap: "6px", flexWrap: "wrap", marginTop: "4px" }}>
          <Btn small disabled={busy || r.myShares <= 0} kind={r.mine === true ? "primary" : "ghost"} onClick={() => run(() => api.resolutionVote(r.id, true), "已投贊成")}>
            贊成
          </Btn>
          <Btn small disabled={busy || r.myShares <= 0} kind={r.mine === false ? "danger" : "ghost"} onClick={() => run(() => api.resolutionVote(r.id, false), "已投反對")}>
            反對
          </Btn>
          <span class="small dim">{r.myShares > 0 ? `我的表決權 ${r.myShares.toLocaleString()} 股${r.mine === null ? "（還沒投）" : r.mine ? "（已投贊成，可改）" : "（已投反對，可改）"}` : "你沒有表決權"}</span>
          {r.mineProposal && (
            <Btn small kind="ghost" disabled={busy} onClick={() => run(() => api.resolutionWithdraw(r.id), "已撤回")}>
              撤回
            </Btn>
          )}
        </div>
      )}
      {open && <p class="st-hint">{need}。可隨時改票；結算時用你當下的持股計權重。</p>}
    </div>
  );
}

export function ShareholderMeeting(props: { mallId: number; /** 外面的卡片已經有標題 */ bare?: boolean; /** 現任成員（選任管事者要用；股市頁看不到成員就不給） */ members?: { userId: number; name: string }[]; /** 商場團隊頁用：只在「沒有集團、只能選任管事者」時顯示（自帶卡片） */ mallOnly?: boolean; onChanged?: () => unknown }) {
  const [v, setV] = useState<ResolutionsView | null>(null);
  const [kind, setKind] = useState<ResolutionKind>("rename");
  const [text, setText] = useState("");
  const [amount, setAmount] = useState("");
  const [uid, setUid] = useState("");
  const load = async () => {
    try {
      setV(await api.resolutions(props.mallId));
    } catch {
      setV(null);
    }
    await props.onChanged?.();
  };
  const { busy, run } = useAction(load);
  useEffect(() => {
    void load();
  }, [props.mallId]);
  const appointOnly = !!v?.appointOnly;
  useEffect(() => {
    if (appointOnly) setKind("appoint");
  }, [appointOnly]);
  if (!v || (props.mallOnly && !appointOnly)) return null;
  const kinds = (Object.keys(RESOLUTION_KIND) as ResolutionKind[]).filter((k) => k !== "exit" && (appointOnly ? k === "appoint" : k !== "appoint" || (props.members?.length ?? 0) > 0));
  const payload = kind === "rename" ? { name: text.trim() } : kind === "dividend" ? { amount: Math.floor(Number(amount)) } : kind === "appoint" ? { userId: Number(uid) } : {};
  const ready = kind === "rename" ? text.trim().length > 0 : kind === "dividend" ? Number(amount) >= 1 : kind === "appoint" ? Number(uid) > 0 : true;
  const submit = async () => {
    if (kind === "dissolve" && !(await ask("提出「解散集團」特別決議？", { danger: true, ok: "提出" }))) return;
    await run(() => api.resolutionPropose(props.mallId, kind, payload), "已提出議案");
  };
  const body = (
    <div class="st-sec" data-testid="shareholder-meeting">
      {!props.bare && !props.mallOnly && <h4>股東會</h4>}
      {appointOnly ? (
        <p class="st-hint">現在沒有人持股過半。持股 ≥ {RESOLUTION.proposePct}% 的股東可以提議選任管事者，所有個人股東照持股比例投票（1 真實日內）；沒有選任前由創辦人管事。</p>
      ) : (
        <p class="st-hint">
          持股 ≥ {RESOLUTION.proposePct}% 的股東可以提議案，所有個人股東照持股比例投票（1 真實日內）；掌權者持股過半時，普通決議（改名、股利、選任）會立刻通過，所以少數股東的保障是<b>資訊、提案權與特別決議的 2/3 門檻</b>。
          選任管事者只在「沒有人持股過半」時有用。公司（商場）持有的股份不投票。
        </p>
      )}
      {v.list.length === 0 && <p class="st-hint">還沒有議案。</p>}
      <div class="st-list">
        {v.list.map((r) => (
          <Row key={r.id} r={r} busy={busy} run={run} reload={load} />
        ))}
      </div>
      {v.canPropose && appointOnly && !props.members?.length ? (
        // 股市頁拿不到成員名單，沒辦法在這裡提選任案
        <p class="st-hint">要提選任管事者，請到這座商場的團隊頁。</p>
      ) : v.canPropose ? (
        <div class="row" style={{ gap: "6px", flexWrap: "wrap", marginTop: "6px" }}>
          <select aria-label="議案類型" value={kind} onChange={(e) => setKind((e.target as HTMLSelectElement).value as ResolutionKind)}>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {RESOLUTION_KIND[k].icon} {RESOLUTION_KIND[k].name}
              </option>
            ))}
          </select>
          {kind === "rename" && <input type="text" maxLength={RESOLUTION.nameMax} placeholder="新集團名" value={text} onInput={(e) => setText((e.target as HTMLInputElement).value)} />}
          {kind === "dividend" && <input type="number" min={1} step={1} placeholder="股利金額" style={{ width: "130px" }} value={amount} onInput={(e) => setAmount((e.target as HTMLInputElement).value)} />}
          {kind === "appoint" && (
            <select aria-label="被選任的成員" value={uid} onChange={(e) => setUid((e.target as HTMLSelectElement).value)}>
              <option value="">選一位成員</option>
              {props.members!.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
            </select>
          )}
          <Btn small disabled={busy || !ready} onClick={() => void submit()}>
            提出議案
          </Btn>
          <span class="small dim">{RESOLUTION_KIND[kind].blurb}</span>
        </div>
      ) : (
        <p class="st-hint">{v.proposeBlocked}</p>
      )}
    </div>
  );
  return props.mallOnly ? <Card title="🗳️ 股東會">{body}</Card> : body;
}
