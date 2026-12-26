import { useState } from "preact/hooks";
import {
  TICKS_PER_DAY,
  JOINT,
  checkJointBid,
  creditOf,
  dayOfTick,
  depositFor,
  jointById,
  jointOpenOn,
  jointScore,
  jointScoreParts,
  memberPrice,
  specOfKey,
  ventureGradeHook,
  type GState,
  type JointMember,
  type JointTender,
  type PublicMallState,
} from "@coidle/shared";
import { Btn, Card, Chip } from "../components/ui";
import { dateText, money } from "../format";
import { run } from "../store";

const nameOf = (key: string, v?: GState): string => v?.name ?? specOfKey(key)?.name ?? key;
const baseRev = (v: GState): number => {
  const last = v.hist.slice(-7);
  if (last.length === 0) return 0;
  return Math.max(0, last.reduce((a, r) => a + r.revenue, 0) / last.length - (v.tn?.contracts ?? []).reduce((a, c) => a + c.price, 0));
};
const memberOf = (s: PublicMallState, key: string, v: GState): JointMember => ({
  key,
  kind: specOfKey(key)?.kind ?? key,
  book: v.tn,
  histDays: v.hist.length,
  avgRevenue: baseRev(v),
  cash: v.cash ?? s.funds,
  gradeOf: ventureGradeHook(key, v),
});
const splitEven = (n: number): number[] => Array.from({ length: n }, (_, i) => Math.floor(100 / n) + (i < 100 - Math.floor(100 / n) * n ? 1 : 0));

/** 集團首頁的「共同企業體標案」：大案要集團裡 2–3 個不同種類的事業一起投，各自分攤、各自簽約 */
export function JointTenderCard({ s }: { s: PublicMallState }) {
  const day = dayOfTick(s.tick);
  const vents = Object.entries((s.ventures ?? {}) as Record<string, GState>).filter(([k, v]) => k !== "staffing" && v.hist !== undefined);
  const open = jointOpenOn(day).filter((t) => !s.group?.tj?.bids[t.id]);
  const bids = Object.values(s.group?.tj?.bids ?? {});
  if (vents.length < 2) return null; // 要有兩個以上的事業才有共同企業體
  return (
    <Card title="🏗️ 共同企業體標案" right={<Chip tone="cyan">投標中 {bids.length}</Chip>}>
      <div class="stack">
        <p class="small dim">
          大案預算太大，單一事業的合約上限（日營收 {Math.round(30)}%）吃不下，要由集團裡 {JOINT.minMembers}–{JOINT.maxMembers} 個不同種類的事業一起投：各自依出資比例付保證金、分攤合約，履約出狀況也各自算。異業合作的品質分有加成。
        </p>
        {bids.map((b) => {
          const t = jointById(b.tenderId);
          return (
            <div key={b.tenderId} class="row" style={{ justifyContent: "space-between", gap: 8 }}>
              <span class="small">
                {t ? `${t.issuer.name}「${t.title}」` : b.tenderId}　全案 {money(b.price)}／日　{Object.entries(b.shares).map(([k, x]) => `${nameOf(k, (s.ventures as Record<string, GState>)[k])} ${Math.round(x * 100)}%`).join("・")}　{t ? `${dateText(t.closes * TICKS_PER_DAY)} 開標` : ""}
              </span>
              {t && day < t.closes && (
                <Btn small kind="ghost" onClick={() => run({ type: "tenderWithdraw", kind: "joint", tenderId: b.tenderId }, "已撤標（扣 20% 保證金）")}>
                  撤標
                </Btn>
              )}
            </div>
          );
        })}
        {open.length === 0 && <p class="small dim">目前沒有新的共同案公告（大約每 4–5 天一件）。</p>}
        {open.map((t) => (
          <JointRow key={t.id} s={s} t={t} vents={vents} day={day} />
        ))}
      </div>
    </Card>
  );
}

function JointRow({ s, t, vents, day }: { s: PublicMallState; t: JointTender; vents: [string, GState][]; day: number }) {
  const eligible = vents.filter(([k]) => t.kinds.includes(specOfKey(k)?.kind ?? ""));
  const [picked, setPicked] = useState<string[]>(eligible.slice(0, 2).map(([k]) => k));
  const [pct, setPct] = useState<Record<string, number>>({});
  const [price, setPrice] = useState(Math.round(t.budget * 0.9));
  const lo = Math.ceil(t.budget * 0.7);
  const even = splitEven(picked.length);
  const shares = Object.fromEntries(picked.map((k, i) => [k, pct[k] ?? even[i]!]));
  const members = picked.map((k) => memberOf(s, k, (s.ventures as Record<string, GState>)[k]!));
  const sum = Object.values(shares).reduce((a, b) => a + b, 0);
  const frac = Object.fromEntries(Object.entries(shares).map(([k, x]) => [k, x / 100]));
  const err = sum !== 100 ? "出資比例加總要等於 100%" : picked.length < JOINT.minMembers ? "至少要選 2 個事業" : checkJointBid(s.group?.tj, t, price, frac, members, day);
  const parts = jointScoreParts(members, frac);
  const my = jointScore(t, price, parts.quality, parts.credit);
  const rivals = t.rivals.map((r) => jointScore(t, Math.round(t.budget * r.priceRatio), r.quality, r.credit));
  const better = rivals.filter((x) => x >= my).length;
  const toggle = (k: string) => {
    setPct({});
    setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : p.length >= JOINT.maxMembers ? p : [...p, k]));
  };
  return (
    <div class="card-inner" style={{ border: "1px solid var(--line, #2a3150)", borderRadius: 8, padding: 8 }}>
      <div class="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
        <b class="small">
          {t.title}　<span class="dim">{t.issuer.name}</span>
        </b>
        <span class="row" style={{ gap: 4 }}>
          <Chip tone="dim">大型</Chip>
          <Chip tone="dim">要 {t.minGrade} 級</Chip>
        </span>
      </div>
      <p class="small dim">
        {t.period} 天・預算上限 {money(t.budget)}／日・{dateText(t.closes * TICKS_PER_DAY)} 開標・對手 {t.rivals.length} 家・可參加的事業：{t.kinds.map((k) => nameOf(k + "")).join("、")}
      </p>
      {eligible.length < 2 ? (
        <p class="small" style={{ color: "var(--warn, #f0a35e)" }}>
          集團裡要有兩個以上、不同種類的合格事業才能參加。
        </p>
      ) : (
        <>
          <div class="row" style={{ flexWrap: "wrap", gap: 8 }}>
            {eligible.map(([k, v]) => (
              <label key={k} class="small row" style={{ gap: 4, alignItems: "center" }}>
                <input type="checkbox" checked={picked.includes(k)} onChange={() => toggle(k)} />
                {nameOf(k, v)}
                {picked.includes(k) && (
                  <>
                    <input
                      type="number"
                      min={JOINT.minSharePct}
                      max={100 - JOINT.minSharePct}
                      value={shares[k]}
                      style={{ width: 64, maxWidth: 64, flex: "0 0 64px" }}
                      onInput={(e) => setPct({ ...shares, [k]: Number((e.target as HTMLInputElement).value) })}
                    />
                    %
                  </>
                )}
              </label>
            ))}
          </div>
          <div class="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <input type="number" inputMode="numeric" min={lo} max={t.budget} step={1000} value={price} onChange={(e) => setPrice(Number((e.target as HTMLInputElement).value))} style={{ width: "9em" }} />
            <span class="small">
              全案報價 <b>{money(price)}</b>／日
            </span>
          </div>
          <p class="small dim">
            共同評分約 {my}（品質 {Math.round(parts.quality)}・信用 {Math.round(parts.credit)}）・{better === 0 ? "目前領先全部對手" : `落後 ${better} 家對手`}・
            {picked.map((k) => `${nameOf(k, (s.ventures as Record<string, GState>)[k])} 每日 ${money(memberPrice(price, (shares[k] ?? 0) / 100))}／保證金 ${money(depositFor(memberPrice(price, (shares[k] ?? 0) / 100), t.period))}`).join("；")}
            {members.length > 0 ? `・平均信用 ${Math.round(members.reduce((a, m) => a + creditOf(m.book), 0) / members.length)}` : ""}
          </p>
          {err && <p class="small" style={{ color: "var(--warn, #f0a35e)" }}>{err}</p>}
          <Btn small kind="primary" disabled={!!err} onClick={() => run({ type: "tenderBid", kind: "joint", tenderId: t.id, price, shares }, "已送出共同投標")}>
            共同投標
          </Btn>
        </>
      )}
    </div>
  );
}
