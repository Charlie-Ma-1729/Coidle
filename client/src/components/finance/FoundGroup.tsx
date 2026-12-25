import { HOLDING, splitByValue, type HoldingFriend, type HoldingOption } from "@coidle/shared";
import { useState } from "preact/hooks";
import { openGroupHome } from "../../groupNav";
import { moneyShort } from "../../format";
import { errMsg, holdingPost, holdings, toast, user } from "../../store";
import { ask } from "../ConfirmHost";
import { Btn, Field } from "../ui";

/** 成立集團的引導：名字 → 放哪些商場 → 自己開或合資 → 設立費從哪裡付（docs/group-holding.md 第 2 節） */

/** 每座商場放幾成持股進集團（沒列的＝全部；0＝不放） */
export type Picks = Record<number, number>;
const pctOf = (p: Picks, id: number) => p[id] ?? 100;
const sharesOf = (o: HoldingOption, pct: number) => (pct >= 100 ? o.shares : Math.max(1, Math.floor((o.shares * pct) / 100)));
export const contributionsOf = (options: HoldingOption[], picks: Picks) => options.filter((o) => pctOf(picks, o.mallId) > 0).map((o) => ({ mallId: o.mallId, shares: sharesOf(o, pctOf(picks, o.mallId)) }));
const eligible = (o: HoldingOption) => o.level >= HOLDING.minLevel && o.revenue >= HOLDING.minRevenue;

/** 勾選要交給集團的商場；建立申請與受邀加入共用 */
export function MallPicker({ options, picks, onChange }: { options: HoldingOption[]; picks: Picks; onChange: (p: Picks) => void }) {
  if (options.length === 0) return <p class="small dim">你目前沒有任何商場持股可以放入。先開一座商場，或向別人買股份。</p>;
  return (
    <div class="fg-picks">
      {options.map((o) => {
        const pct = pctOf(picks, o.mallId);
        const own = (o.shares / o.total) * 100;
        return (
          <div class={`fg-pick ${pct > 0 ? "on" : ""}`} key={o.mallId}>
            <label>
              <input type="checkbox" checked={pct > 0} onChange={(e) => onChange({ ...picks, [o.mallId]: (e.target as HTMLInputElement).checked ? 100 : 0 })} />
              <span class="grow">
                <b>🏬 {o.name}</b>
                <small>
                  Lv.{o.level}・你持有 {own.toFixed(own < 100 ? 1 : 0)}%・你這份值 {moneyShort(o.value)}
                  {eligible(o) ? "・✅ 達到成立條件" : ""}
                </small>
              </span>
            </label>
            {pct > 0 && (
              <div class="fg-pct">
                <span>放入我股份的</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0.01}
                  max={100}
                  step="any"
                  aria-label={`${o.name}要放入的百分比`}
                  value={pct}
                  onInput={(e) => {
                    const v = Number((e.target as HTMLInputElement).value);
                    // 清空或打到一半先不動，離開欄位時補回原值
                    if (v > 0) onChange({ ...picks, [o.mallId]: Math.min(100, v) });
                  }}
                  onBlur={(e) => ((e.target as HTMLInputElement).value = String(pct))}
                />
                <span>%</span>
                <small>
                  放入 {sharesOf(o, pct).toLocaleString()} 股，個人名下留 {(o.shares - sharesOf(o, pct)).toLocaleString()} 股
                </small>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function FoundGroup({ wallet }: { wallet: number }) {
  const data = holdings.value!;
  const options = data.options;
  const [name, setName] = useState("");
  const [picks, setPicks] = useState<Picks>({});
  const [together, setTogether] = useState(false);
  const [friends, setFriends] = useState<number[]>([]);
  const [others, setOthers] = useState("");
  const [pay, setPay] = useState<"wallet" | number | null>(null); // null＝還沒選：錢包不夠時預設用商場的錢
  const [busy, setBusy] = useState(false);

  const chosen = contributionsOf(options, picks);
  const chosenOptions = options.filter((o) => pctOf(picks, o.mallId) > 0);
  const worth = chosenOptions.reduce((a, o) => a + Math.floor((o.value * sharesOf(o, pctOf(picks, o.mallId))) / o.shares), 0);
  const ready = chosenOptions.some(eligible);
  const best = [...options].sort((a, b) => b.revenue - a.revenue)[0];

  // 只有 100% 自己持股的商場能直接用商場資金付（合資商場要其他股東同意，成立後的申請卡片裡辦）
  const payers = chosenOptions.filter((o) => o.shares === o.total && o.funds > 0);
  const payer = pay === null && wallet < HOLDING.fee ? payers.find((o) => o.funds + wallet >= HOLDING.fee) : payers.find((o) => o.mallId === pay);
  const fromMall = payer ? Math.min(payer.funds, HOLDING.fee) : 0;
  const fromWallet = HOLDING.fee - fromMall;
  const invited = together ? friends.length + others.split(/[,、\s]+/).filter(Boolean).length : 0;

  const problem = !name.trim()
    ? "先幫集團取個名字"
    : chosen.length === 0
      ? "至少勾一座商場"
      : !together && !ready
        ? "勾選的商場裡沒有一座達到成立條件"
        : together && invited === 0
          ? "選一位要合資的朋友"
          : !together && wallet < fromWallet
            ? `個人錢包還差 ${moneyShort(fromWallet - wallet)}${payers.length > 0 && !payer ? "，可以改用商場的錢付" : ""}`
            : null;

  const submit = async () => {
    const title = name.trim();
    const summary = together
      ? `送出合資邀請「${title}」？\n朋友同意之前不會扣任何人的錢，你隨時可以取消。`
      : `成立「${title}」？\n${chosenOptions.map((o) => `・${o.name} 的 ${((sharesOf(o, pctOf(picks, o.mallId)) / o.total) * 100).toFixed(0)}% 股份改由集團持有`).join("\n")}\n・你拿到集團 100% 股份\n・設立費 ${moneyShort(HOLDING.fee)}（${payer ? `${payer.name} 付 ${moneyShort(fromMall)}${fromWallet ? `、你的錢包付 ${moneyShort(fromWallet)}` : ""}` : "從你的個人錢包付"}），付掉不退`;
    if (!(await ask(summary, { ok: together ? "送出邀請" : "成立集團" }))) return;
    setBusy(true);
    let appId: number | null = null;
    try {
      const created = await holdingPost("/api/groups/apps", { name: title, invite: together ? others.split(/[,、\s]+/).filter(Boolean) : [], inviteIds: together ? friends : [] });
      appId = created.apps.find((a) => a.founderId === user.value?.id)?.id ?? null;
      if (appId === null) throw new Error("建立申請失敗，請重新整理再試一次");
      await holdingPost(`/api/groups/apps/${appId}/contributions`, { contributions: chosen });
      if (together) {
        toast("邀請送出了，等朋友同意", "ok");
      } else {
        if (payer) await holdingPost(`/api/groups/apps/${appId}/mallpay`, { mallId: payer.mallId, amount: fromMall });
        const done = await holdingPost(`/api/groups/apps/${appId}/confirm`);
        const g = done.groups.find((x) => x.controllerId === user.value?.id);
        toast(`「${title}」成立了！`, "ok");
        if (g?.hqId) await openGroupHome(g.hqId);
      }
    } catch (e) {
      toast(errMsg(e), "error");
      // 獨資的申請沒有留著的意義，作廢重來
      if (appId !== null && !together) await holdingPost(`/api/groups/apps/${appId}/decline`).catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="st-sec fg">
      <h4>🏢 成立集團</h4>
      <GroupDiagram />

      {options.length > 0 && !options.some(eligible) && (
        <p class="fg-warn small">
          還不能自己成立：要有一座商場達到 Lv.{HOLDING.minLevel} 而且累計營收 {moneyShort(HOLDING.minRevenue)}
          {best ? `（最接近的是「${best.name}」：Lv.${best.level}、${moneyShort(best.revenue)}）` : ""}。可以和條件達到的朋友合資。
        </p>
      )}

      <div class="fg-step">
        <h5>① 集團名稱</h5>
        <input type="text" aria-label="集團名稱" maxLength={HOLDING.nameMax} placeholder="例：朝日集團（不要用真實的企業名）" value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
      </div>

      <div class="fg-step">
        <h5>② 哪些商場交給集團？</h5>
        <p class="small dim">商場還是你在經營，只是股份改登記在集團名下；你改持有集團的股份，身家不會變少。</p>
        <MallPicker options={options} picks={picks} onChange={setPicks} />
      </div>

      <div class="fg-step">
        <h5>③ 自己開，還是和朋友合資？</h5>
        <div class="fg-choice" role="group" aria-label="開法">
          <button type="button" class={!together ? "on" : ""} aria-pressed={!together} onClick={() => setTogether(false)}>
            <b>🧍 我自己開</b>
            <small>集團 100% 是你的，之後隨時可以讓朋友入股</small>
          </button>
          <button type="button" class={together ? "on" : ""} aria-pressed={together} onClick={() => setTogether(true)}>
            <b>🤝 和朋友合資</b>
            <small>大家各放自己的商場，按放入的價值分股份</small>
          </button>
        </div>
        {together && <FriendPicker friends={data.friends} picked={friends} onPick={setFriends} others={others} onOthers={setOthers} />}
      </div>

      <div class="fg-step">
        <h5>④ 設立費 {moneyShort(HOLDING.fee)}（付掉不退）</h5>
        {together ? (
          <p class="small dim">
            按每個人分到的股份比例分攤：分到 60% 的人付 {moneyShort(splitByValue([60, 40], HOLDING.fee)![0]!)}。每個人按「同意」時才從自己的個人錢包扣。
          </p>
        ) : (
          <div class="fg-pay" role="radiogroup" aria-label="設立費從哪裡付">
            <label class={!payer ? "on" : ""}>
              <input type="radio" name="fg-pay" checked={!payer} onChange={() => setPay("wallet")} />
              <span>
                <b>👛 我的個人錢包</b>
                <small>錢包是你個人的錢（股利、賣股份的收入），和商場的現金分開。目前 {moneyShort(wallet)}</small>
              </span>
            </label>
            {payers.map((o) => (
              <label key={o.mallId} class={payer?.mallId === o.mallId ? "on" : ""}>
                <input type="radio" name="fg-pay" checked={payer?.mallId === o.mallId} onChange={() => setPay(o.mallId)} />
                <span>
                  <b>🏬 「{o.name}」的現金</b>
                  <small>
                    商場目前 {moneyShort(o.funds)}
                    {o.funds < HOLDING.fee ? `，付不足的 ${moneyShort(HOLDING.fee - o.funds)} 由個人錢包補` : ""}
                  </small>
                </span>
              </label>
            ))}
          </div>
        )}
      </div>

      <div class="fg-foot">
        <small class="dim">放入的持股估值 {moneyShort(worth)}</small>
        <Btn kind="primary" disabled={busy || !!problem} onClick={() => void submit()}>
          {together ? "送出合資邀請" : "成立集團"}
        </Btn>
        {problem && <small class="fg-why">{problem}</small>}
      </div>
    </div>
  );
}

function FriendPicker(props: { friends: HoldingFriend[]; picked: number[]; onPick: (v: number[]) => void; others: string; onOthers: (v: string) => void }) {
  return (
    <div class="stack">
      {props.friends.length > 0 && (
        <div class="fg-friends" role="group" aria-label="邀請的朋友">
          {props.friends.map((f) => {
            const on = props.picked.includes(f.userId);
            return (
              <button type="button" key={f.userId} class={on ? "on" : ""} aria-pressed={on} onClick={() => props.onPick(on ? props.picked.filter((x) => x !== f.userId) : [...props.picked, f.userId])}>
                {on ? "✅" : "➕"} {f.name}
              </button>
            );
          })}
        </div>
      )}
      <Field label={props.friends.length > 0 ? "名單上沒有？打對方的登入帳號" : "打對方的登入帳號"} hint="多人用逗號分開">
        <input type="text" value={props.others} onInput={(e) => props.onOthers((e.target as HTMLInputElement).value)} />
      </Field>
      <p class="small dim">送出後，對方打開遊戲會看到「有集團邀請」，選好要放的商場再按同意。大家都同意的那一刻集團就成立。</p>
    </div>
  );
}

function GroupDiagram() {
  return (
    <div class="fg-diagram" aria-label="成立集團前後的關係">
      <div>
        <small>現在</small>
        <span class="node">🧍 你</span>
        <i>↓ 持股</i>
        <span class="node">🏬 商場</span>
      </div>
      <b aria-hidden="true">➜</b>
      <div>
        <small>成立之後</small>
        <span class="node">🧍 你</span>
        <i>↓ 持股</i>
        <span class="node main">🏢 集團</span>
        <i>↓ 旗下</i>
        <span class="row">
          <span class="node">🏬 商場</span>
          <span class="node new">🏨 飯店</span>
          <span class="node new">🚚 物流…</span>
        </span>
      </div>
    </div>
  );
}
