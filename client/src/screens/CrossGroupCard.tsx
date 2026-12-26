// 集團之間的往來（D3）：事業間委託（發包／承包）與集團間聯合投標。零和：款項只在兩個集團庫之間搬。見 docs/group-interaction.md。
import { useEffect, useState } from "preact/hooks";
import { COMMISSION_BY_KIND, COMMISSION_TYPES, DEALS, JOINT, RELATION_JV_MIN, ALL_VENTURE_BY_KIND, TENDER, calendarDay, commissionRange, dayOfTick, groupMode, jointOpenOn, specOfKey, type GState, type GroupDealView, type PublicMallState } from "@coidle/shared";
import { api } from "../api";
import { Btn, Card, Chip } from "../components/ui";
import { money } from "../format";
import { errMsg, mallId, toast } from "../store";
import { confirmThen } from "../components/ConfirmHost";

type Partner = { key: string; name: string; value: number };
const kindOf = (key: string): string => key.split("#")[0]!;
const KIND_NAME = (k: string): string => ALL_VENTURE_BY_KIND[k]?.name ?? k;
const dateOf = (day: number): string => {
  const c = calendarDay(day);
  return `${c.m}/${c.d}`;
};

export function CrossGroupCard({ s }: { s: PublicMallState }) {
  const id = mallId.value;
  const [deals, setDeals] = useState<GroupDealView[]>([]);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"commission" | "joint">("commission");
  // 委託表單
  const [cmTarget, setCmTarget] = useState("");
  const [cmKind, setCmKind] = useState(COMMISSION_TYPES[0]!.kind);
  const [cmRate, setCmRate] = useState(0);
  const [cmDays, setCmDays] = useState(30);
  // 聯合投標表單
  const [jTarget, setJTarget] = useState("");
  const [jTender, setJTender] = useState("");
  const [jOwn, setJOwn] = useState("");
  const [jPct, setJPct] = useState(50);
  const [jPrice, setJPrice] = useState(0);
  const [pick, setPick] = useState<Record<number, string>>({});

  const reload = () => {
    if (id === null) return;
    api.groupDeals(id).then((r) => setDeals(r.deals), () => undefined);
  };
  useEffect(() => {
    if (id === null || !s.group) return;
    reload();
    api
      .relations(id)
      .then((r) => {
        const ok = r.relations.filter((x) => x.key.startsWith("m:") && x.value >= DEALS.minRelation).map((x) => ({ key: x.key, name: x.name, value: x.value }));
        setPartners(ok);
        setCmTarget((t) => t || ok[0]?.key || "");
        setJTarget((t) => t || ok.find((p) => p.value >= RELATION_JV_MIN)?.key || "");
      })
      .catch(() => setPartners([]));
  }, [id, s.group?.name]);
  if (id === null || !s.group) return null;
  const day = dayOfTick(s.serverTick ?? s.tick);
  const vents = Object.entries((s.ventures ?? {}) as Record<string, GState>).filter(([k, v]) => k !== "staffing" && v.hist !== undefined);
  const live = deals.filter((d) => d.status === "pending" || d.status === "active");
  const act = async (fn: () => Promise<{ deals: GroupDealView[] }>, ok: string) => {
    setBusy(true);
    try {
      const r = await fn();
      setDeals(r.deals);
      toast(ok, "ok");
    } catch (e) {
      toast(errMsg(e), "error");
    }
    setBusy(false);
  };
  if (vents.length === 0 && live.length === 0) return null;

  const recent = s.reports.slice(-7);
  const avgRev = recent.length === 0 ? 0 : recent.reduce((a, r) => a + r.revenue, 0) / recent.length;
  const range = commissionRange(cmKind, avgRev);
  const rate = Math.min(range.max, Math.max(range.min, cmRate || range.market));
  const canOut = groupMode(s) && range.market > 0;

  const open = jointOpenOn(day).filter((t) => t.closes >= day + 1 && !s.group!.tj?.bids[t.id]);
  const tender = open.find((t) => t.id === jTender) ?? open[0];
  const ownChoices = tender ? vents.filter(([k]) => tender.kinds.includes(kindOf(k))) : [];
  const own = ownChoices.find(([k]) => k === jOwn) ?? ownChoices[0];
  const lo = tender ? Math.ceil(tender.budget * TENDER.floorRatio) : 0;
  const price = tender ? Math.min(tender.budget, Math.max(lo, jPrice || Math.round(tender.budget * 0.85))) : 0;
  const jointPartners = partners.filter((p) => p.value >= RELATION_JV_MIN);

  return (
    <Card title="🤝 集團間往來" right={<Chip tone={live.length > 0 ? "green" : "dim"}>{live.length > 0 ? `${live.length} 件進行中` : "委託・聯合投標"}</Chip>}>
      <div class="stack">
        {live.length === 0 && <p class="small dim">和關係友好的集團往來：把商場的配送、供電、宣傳、招待委託給對方的事業，或兩個集團的事業一起投一份共同企業體標案。款項只在兩邊的集團庫之間搬（零和）。</p>}
        {live.map((d) => (
          <div key={d.id} class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap", borderTop: "1px solid var(--line, #2a3350)", paddingTop: 4 }}>
            <span class="small">
              {d.commission && (
                <>
                  {d.role === "from" ? `委託「${d.otherName}」` : `「${d.otherName}」委託你`}：<b>{d.commission.kindName}</b>　每日 {money(d.commission.rate)}・{d.commission.days} 天
                  {d.commission.start !== undefined && <small class="dim">　{dateOf(d.commission.start)}–{dateOf(d.commission.end!)}</small>}
                </>
              )}
              {d.joint && (
                <>
                  與「{d.otherName}」聯合投標「<b>{d.joint.title}</b>」　全案每日 {money(d.joint.price)}・我方 {d.joint.ownPct}%・{d.joint.closes ? `${dateOf(d.joint.closes)} 開標` : ""}
                </>
              )}
              <Chip tone={d.status === "active" ? "green" : "amber"}>{d.status === "active" ? "進行中" : d.role === "from" ? "等對方回覆" : "等你回覆"}</Chip>
            </span>
            <span class="row" style={{ gap: 6, flexWrap: "wrap" }}>
              {d.status === "pending" && d.role === "to" && (
                <>
                  <select value={pick[d.id] ?? ""} onChange={(e) => setPick({ ...pick, [d.id]: (e.target as HTMLSelectElement).value })}>
                    <option value="">選你的事業…</option>
                    {vents
                      .filter(([k]) => (d.commission ? kindOf(k) === d.commission.kind : d.joint ? d.joint.partnerKinds.includes(kindOf(k)) : false))
                      .map(([k, v]) => (
                        <option key={k} value={k}>
                          {v.name ?? specOfKey(k)?.name ?? k}
                        </option>
                      ))}
                  </select>
                  <Btn small kind="primary" disabled={busy || !pick[d.id]} onClick={() => confirmThen("接受這份合作？\n接受後照約履行。", () => act(() => api.dealRespond(id, d.id, true, pick[d.id]), "已接受"))}>
                    接受
                  </Btn>
                  <Btn small kind="ghost" disabled={busy} onClick={() => act(() => api.dealRespond(id, d.id, false), "已婉拒")}>
                    婉拒
                  </Btn>
                </>
              )}
              {((d.status === "pending" && d.role === "from") || d.status === "active") && (
                <Btn small kind="ghost" disabled={busy} onClick={() => act(() => api.dealCancel(id, d.id), d.status === "pending" ? "已撤回" : "已結束")}>
                  {d.status === "pending" ? "撤回" : d.joint ? "撤標（沒收 20% 保證金）" : "結束委託"}
                </Btn>
              )}
            </span>
          </div>
        ))}
        <div class="row" style={{ gap: 6 }}>
          {(["commission", "joint"] as const).map((t) => (
            <button key={t} type="button" class={`chip ${tab === t ? "chip-on" : ""}`} onClick={() => setTab(t)} style={{ cursor: "pointer", opacity: tab === t ? 1 : 0.6 }}>
              {t === "commission" ? "發包委託" : "邀請聯合投標"}
            </button>
          ))}
        </div>
        {partners.length === 0 && <p class="small dim">要和你的關係值達 {DEALS.minRelation}（友好）的真人集團才能往來；多辦聯名與貿易累積關係。</p>}
        {tab === "commission" && partners.length > 0 && (
          <div class="stack">
            <div class="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <select value={cmTarget} onChange={(e) => setCmTarget((e.target as HTMLSelectElement).value)}>
                {partners.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select
                value={cmKind}
                onChange={(e) => {
                  setCmKind((e.target as HTMLSelectElement).value);
                  setCmRate(0);
                }}
              >
                {COMMISSION_TYPES.map((t) => (
                  <option key={t.kind} value={t.kind}>
                    {t.name}（{KIND_NAME(t.kind)}）
                  </option>
                ))}
              </select>
              <select value={cmDays} onChange={(e) => setCmDays(Number((e.target as HTMLSelectElement).value))}>
                {[7, 14, 30, 45, 60].map((n) => (
                  <option key={n} value={n}>
                    {n} 天
                  </option>
                ))}
              </select>
            </div>
            <div class="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <input type="number" inputMode="numeric" min={range.min} max={range.max} step={Math.max(1, Math.round((range.max - range.min) / 100))} value={rate} onChange={(e) => setCmRate(Number((e.target as HTMLInputElement).value))} style={{ width: "9em" }} />
              <span class="small">
                每日 <b>{money(rate)}</b>（市價 {money(range.market)}）
              </span>
            </div>
            <p class="small dim">
              好處：{COMMISSION_BY_KIND[cmKind]?.desc}。市價＝你商場近 7 日平均日營收的 {COMMISSION_BY_KIND[cmKind]?.marketPct}%，可議價 {Math.round(DEALS.cmPriceMin * 100)}–{Math.round(DEALS.cmPriceMax * 100)}%。每天從集團庫付給對方，付不出來委託終止、集團品牌 −1。對方的事業收款當營收、扣履約成本（毛利約日常毛利），沒有系統發錢。
            </p>
            <Btn small kind="primary" disabled={busy || !cmTarget || !canOut} onClick={() => act(() => api.dealCommission(id, cmTarget, cmKind, rate, cmDays), "已送出委託邀請")}>
              {canOut ? "送出委託邀請" : "要先有分配制集團與營收紀錄"}
            </Btn>
          </div>
        )}
        {tab === "joint" && (
          <div class="stack">
            {open.length === 0 && <p class="small dim">目前沒有還來得及邀請夥伴的共同企業體標案（要在截止前一天以前發出邀請）。</p>}
            {open.length > 0 && jointPartners.length === 0 && <p class="small dim">聯合投標要關係值 {RELATION_JV_MIN} 以上的集團。</p>}
            {tender && jointPartners.length > 0 && (
              <>
                <div class="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <select value={tender.id} onChange={(e) => setJTender((e.target as HTMLSelectElement).value)}>
                    {open.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}（{dateOf(t.closes)} 開標）
                      </option>
                    ))}
                  </select>
                  <select value={jTarget} onChange={(e) => setJTarget((e.target as HTMLSelectElement).value)}>
                    {jointPartners.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <select value={own?.[0] ?? ""} onChange={(e) => setJOwn((e.target as HTMLSelectElement).value)}>
                    {ownChoices.length === 0 && <option value="">沒有符合的事業</option>}
                    {ownChoices.map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.name ?? specOfKey(k)?.name ?? k}
                      </option>
                    ))}
                  </select>
                </div>
                <div class="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <span class="small">我方出資</span>
                  <input type="range" min={JOINT.minSharePct} max={100 - JOINT.minSharePct} step={5} value={jPct} onInput={(e) => setJPct(Number((e.target as HTMLInputElement).value))} />
                  <b class="small">{jPct}%</b>
                  <span class="small dim">夥伴 {100 - jPct}%</span>
                </div>
                <div class="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <input type="number" inputMode="numeric" min={lo} max={tender.budget} step={500} value={price} onChange={(e) => setJPrice(Number((e.target as HTMLInputElement).value))} style={{ width: "9em" }} />
                  <span class="small">
                    全案報價 <b>{money(price)}</b>／日（預算上限 {money(tender.budget)}）
                  </span>
                </div>
                <p class="small dim">
                  這份案子收 {tender.kinds.map(KIND_NAME).join("、")}，夥伴要出另一種事業。對方接受後雙方各付自己那份保證金，評分用兩邊事業的品質與信用依出資比例加權（異業 +3）；開標結果兩邊一致，得標各簽自己那份。單方撤標沒收保證金 20%，開標當天不能撤。其他玩家集團也投同一份案子時會一起比分。
                </p>
                <Btn small kind="primary" disabled={busy || !own || !jTarget} onClick={() => act(() => api.dealJoint(id, jTarget, tender.id, price, own![0], jPct), "已送出聯合投標邀請")}>
                  送出聯合投標邀請
                </Btn>
              </>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
