// 投票：照 JRA 即PAT 的順序——式別 → 方式 → 馬番（マークカード式） → 金額（100 円單位） → セット
// → 購入予定リスト → 入力終了 → 確認畫面輸入合計金額 → 購入。
import { useEffect, useState } from "preact/hooks";
import { BET_LIMIT, BET_TYPES, type BetType, type KeibaBoard, type RaceView } from "@coidle/shared";
import { request } from "../../api";
import { errMsg, toast } from "../../store";
import { money } from "../../format";
import { Chip } from "./Broadcast";
import { countdown, gameDate, onSale } from "./common";
import { methodsFor, sellable } from "./ticket";

export interface SlipItem {
  key: number;
  raceId: string;
  postMs: number;
  where: string;
  type: BetType;
  method: string;
  combos: number[][];
  /** 每一點的金額 */
  stake: number;
}

const totalOf = (i: SlipItem): number => i.combos.length * i.stake;
const shown = (combos: number[][]): string => combos.slice(0, 12).map((c) => c.join("-")).join("、") + (combos.length > 12 ? `…等 ${combos.length} 點` : "");

export function Vote({ view, now, slip, setSlip, onBought }: { view: RaceView; now: number; slip: SlipItem[]; setSlip: (s: SlipItem[]) => void; onBought: (v: RaceView) => void }) {
  const [confirming, setConfirming] = useState(false);
  if (confirming && slip.length) return <Confirm now={now} wallet={view.wallet} slip={slip} setSlip={setSlip} onBought={onBought} onBack={() => setConfirming(false)} raceId={view.race.id} />;
  return (
    <div>
      <Mark key={view.race.id} view={view} now={now} onSet={(item) => setSlip([...slip, { ...item, key: (slip.at(-1)?.key ?? 0) + 1 }])} />
      <Slip slip={slip} setSlip={setSlip} now={now} />
      {slip.length > 0 && (
        <button type="button" class="kb-primary" onClick={() => setConfirming(true)}>
          入力終了（購入確認へ）
        </button>
      )}
    </div>
  );
}

function Mark({ view, now, onSet }: { view: RaceView; now: number; onSet: (i: Omit<SlipItem, "key">) => void }) {
  const [type, setType] = useState<BetType>("win");
  const [methodId, setMethodId] = useState("normal");
  const [sel, setSel] = useState<number[][]>([[], [], []]);
  const [units, setUnits] = useState("1");
  const [odds, setOdds] = useState<number[]>([]);
  const methods = methodsFor(type);
  const method = methods.find((m) => m.id === methodId) ?? methods[0]!;
  const horsesIn = (w: number) => view.runners.filter((r) => r.waku === w).length;
  const combos = sellable(type, method.build(sel), horsesIn);
  const stake = (Number(units) || 0) * BET_LIMIT.unit;
  const open = onSale(view.race, now);
  const numbers = type === "bracket" ? [...new Set(view.runners.map((r) => r.waku))] : view.runners.map((r) => r.no);
  const ticketKey = `${type}:${combos.map((c) => c.join("-")).join(",")}`;

  useEffect(() => {
    if (combos.length === 0 || combos.length > 30) return setOdds([]);
    request<{ odds: number[] }>("POST", `/api/keiba/race/${view.race.id}/quote`, { type, combos }).then((r) => setOdds(r.odds), () => setOdds([]));
  }, [ticketKey]);

  const pickType = (t: BetType) => {
    setType(t);
    setMethodId("normal");
    setSel([[], [], []]);
  };
  const toggle = (col: number, n: number) =>
    setSel(sel.map((c, i) => (i !== col ? c : c.includes(n) ? c.filter((x) => x !== n) : method.columns[col]!.single ? [n] : [...c, n])));
  const set = () => {
    onSet({ raceId: view.race.id, postMs: view.race.postMs, where: `${gameDate(view.race.day)} ${view.race.venue.name} ${view.race.no}R`, type, method: method.label, combos, stake });
    setSel([[], [], []]);
  };

  return (
    <section>
      <h3>1　式別</h3>
      <div class="kb-controls">
        {(Object.keys(BET_TYPES) as BetType[]).map((k) => (
          <button type="button" key={k} class={k === type ? "on" : ""} onClick={() => pickType(k)}>
            {BET_TYPES[k].label}
          </button>
        ))}
      </div>
      {methods.length > 1 && (
        <>
          <h3>2　方式</h3>
          <div class="kb-controls">
            {methods.map((m) => (
              <button type="button" key={m.id} class={m.id === method.id ? "on" : ""} onClick={() => (setMethodId(m.id), setSel([[], [], []]))}>
                {m.label}
              </button>
            ))}
          </div>
        </>
      )}
      <h3>{methods.length > 1 ? 3 : 2}　{type === "bracket" ? "枠番" : "馬番"}</h3>
      <div class="kb-mark">
        <table>
          <thead>
            <tr>
              <th>{type === "bracket" ? "枠" : "馬番・馬名"}</th>
              {method.columns.map((c) => (
                <th key={c.label}>{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {numbers.map((n) => {
              const r = type === "bracket" ? view.runners.find((x) => x.waku === n)! : view.runners[n - 1]!;
              return (
                <tr key={n}>
                  <th scope="row">
                    <Chip r={type === "bracket" ? { ...r, no: n } : r} small />
                    <span>{type === "bracket" ? view.runners.filter((x) => x.waku === n).map((x) => x.name).join("／") : r.name}</span>
                  </th>
                  {method.columns.map((c, col) => (
                    <td key={c.label}>
                      <button type="button" class={sel[col]!.includes(n) ? "on" : ""} aria-pressed={sel[col]!.includes(n)} aria-label={`${c.label} ${n}`} disabled={!open} onClick={() => toggle(col, n)}>
                        {n}
                      </button>
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <h3>{methods.length > 1 ? 4 : 3}　金額</h3>
      <div class="kb-amount">
        <label>
          1 點
          <input type="number" inputMode="numeric" min={1} value={units} onInput={(e) => setUnits((e.target as HTMLInputElement).value)} />
          <b>00 円</b>
        </label>
        <span>
          {combos.length} 點・合計 <b>{money(combos.length * stake)}</b>
        </span>
        <button type="button" class="kb-primary" disabled={!open || combos.length === 0 || combos.length > BET_LIMIT.maxCombos || !Number.isInteger(stake / BET_LIMIT.unit) || stake <= 0} onClick={set}>
          セット
        </button>
      </div>
      {!open && <p class="gov-note">這場已經締切。</p>}
      {combos.length > BET_LIMIT.maxCombos && <p class="gov-note">一次最多 {BET_LIMIT.maxCombos} 點。</p>}
      {odds.length > 0 && <p class="gov-note">目前賠率：{combos.map((c, i) => `${c.join("-")} ${odds[i]?.toFixed(1) ?? "-"}`).join("・")}</p>}
      <p class="gov-note">賠率隨投注金額變動，以発走時為準。返還率 {Math.round(BET_TYPES[type].rate * 1000) / 10}%。</p>
    </section>
  );
}

function Slip({ slip, setSlip, now }: { slip: SlipItem[]; setSlip: (s: SlipItem[]) => void; now: number }) {
  return (
    <section class="kb-slip">
      <h3>購入予定リスト</h3>
      {slip.length === 0 && <p class="gov-note">還沒有項目。選好號碼和金額後按「セット」。</p>}
      {slip.map((i) => (
        <div key={i.key} class="kb-slip-item">
          <span>
            {i.where}　{BET_TYPES[i.type].label}（{i.method}）
            <small>{shown(i.combos)}</small>
            <small>
              {i.combos.length} 點 × {money(i.stake)}・{now < i.postMs - 60_000 ? `締切まで ${countdown(i.postMs - 60_000 - now)}` : "已締切"}
            </small>
          </span>
          <em>{money(totalOf(i))}</em>
          <button type="button" class="kb-row" aria-label="刪除" onClick={() => setSlip(slip.filter((x) => x.key !== i.key))}>
            ✕
          </button>
        </div>
      ))}
    </section>
  );
}

function Confirm({ slip, setSlip, now, wallet, raceId, onBought, onBack }: { slip: SlipItem[]; setSlip: (s: SlipItem[]) => void; now: number; wallet: number; raceId: string; onBought: (v: RaceView) => void; onBack: () => void }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const total = slip.reduce((a, i) => a + totalOf(i), 0);
  const expired = slip.some((i) => now >= i.postMs - 60_000);
  const buy = async () => {
    setBusy(true);
    let left = slip;
    try {
      for (const i of slip) {
        const v = await request<RaceView>("POST", `/api/keiba/race/${i.raceId}/bet`, { type: i.type, combos: i.combos, stake: i.stake });
        left = left.filter((x) => x.key !== i.key);
        setSlip(left);
        if (i.raceId === raceId) onBought(v);
      }
      toast(`投票を受け付けました（${slip.length} 件・${money(total)}）`, "info");
      onBack();
    } catch (e) {
      toast(`${errMsg(e)}（沒買到的還留在清單裡）`, "error");
    }
    setBusy(false);
  };
  return (
    <div>
      <h3>投票内容確認</h3>
      <Slip slip={slip} setSlip={setSlip} now={now} />
      <p>
        合計 <b>{money(total)}</b>・錢包 {money(wallet)}・購入後 {money(wallet - total)}
      </p>
      <div class="kb-amount">
        <label>
          請輸入合計金額
          <input type="number" inputMode="numeric" value={typed} onInput={(e) => setTyped((e.target as HTMLInputElement).value)} />
          <b>円</b>
        </label>
        <button type="button" class="kb-primary" disabled={busy || expired || Number(typed) !== total || total > wallet} onClick={() => void buy()}>
          購入する
        </button>
        <button type="button" class="kb-row" onClick={onBack}>
          返回修改
        </button>
      </div>
      {expired && <p class="gov-note">清單裡有已經締切的場次，請先刪除。</p>}
      {total > wallet && <p class="gov-note">錢包現金不足。</p>}
    </div>
  );
}

export function Win5({ open, now, onDone }: { open: NonNullable<KeibaBoard["win5"]>; now: number; onDone: (b: KeibaBoard) => void }) {
  const [picks, setPicks] = useState<number[][]>(() => open.legs.map(() => []));
  const [busy, setBusy] = useState(false);
  const combos = picks.reduce((a, p) => a * p.length, 1);
  const toggle = (leg: number, n: number) => setPicks(picks.map((p, i) => (i !== leg ? p : p.includes(n) ? p.filter((x) => x !== n) : [...p, n])));
  const buy = async () => {
    setBusy(true);
    try {
      onDone(await request<KeibaBoard>("POST", "/api/keiba/win5", { day: open.day, picks, stake: 100 }));
      toast("WIN5 を購入しました", "info");
      setPicks(open.legs.map(() => []));
    } catch (e) {
      toast(errMsg(e), "error");
    }
    setBusy(false);
  };
  return (
    <section>
      <h3>
        WIN5 {gameDate(open.day)}（締切まで {countdown(open.closesMs - now)}）
      </h3>
      {open.legs.map((leg, i) => (
        <div class="kb-controls" key={leg.id}>
          <b>{leg.label}</b>
          {Array.from({ length: leg.runners }, (_, k) => k + 1).map((n) => (
            <button type="button" key={n} class={picks[i]!.includes(n) ? "on" : ""} aria-pressed={picks[i]!.includes(n)} onClick={() => toggle(i, n)}>
              {n}
            </button>
          ))}
        </div>
      ))}
      <div class="kb-amount">
        <span>
          {combos} 點 × ¥100 ＝ {money(combos * 100)}
        </span>
        <button type="button" class="kb-primary" disabled={busy || combos === 0 || combos > BET_LIMIT.maxCombos} onClick={() => void buy()}>
          購入する
        </button>
      </div>
      <p class="gov-note">五場的冠軍全中才算中。返還率 70%。{open.carry > 0 && `累積獎金 ${money(open.carry)}。`}</p>
    </section>
  );
}
