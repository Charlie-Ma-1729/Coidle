// 自有品牌進駐的議價桌。事業頁（傳 venture）是品牌端；招商頁（不傳）是商場端。總開關關閉時整張卡不出現。
import { useEffect, useState } from "preact/hooks";
import { BRAND_ENTRY, CATEGORY_BY_ID, LEASE_TERMS, entryBand, entryCatName, entryFacilityQuote, entryKindOf, entryQuote, isFacilityEntry, type BrandEntryView, type EntryOption, type EntryTerms } from "@coidle/shared";
import { api, type BrandEntryList } from "../api";
import { errMsg, mallId, spectating, toast } from "../store";
import { money } from "../format";
import { Btn, Card, Chip } from "./ui";
import { confirmThen } from "./ConfirmHost";

const STATUS: Record<string, string> = { open: "議價中", agreed: "已進駐", left: "沒談成", expired: "逾期作廢", ended: "已結束" };
const timeLeft = (at: number) => {
  const m = Math.max(0, Math.floor((at - Date.now()) / 60_000));
  return `剩 ${Math.floor(m / 60)} 小時 ${m % 60} 分`;
};
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

function TermsForm({ quote, init, label, onSubmit }: { quote: { rent: number; commission: number }; init: EntryTerms; label: string; onSubmit: (t: EntryTerms) => void }) {
  const band = entryBand(quote);
  const [rent, setRent] = useState(init.rent);
  const [com, setCom] = useState(Math.round(init.commission * 1000) / 10);
  const [term, setTerm] = useState(init.termDays);
  return (
    <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
      <label class="small">
        每日租金 <input type="number" step={100} min={band.rent[0]} max={band.rent[1]} value={rent} onInput={(e) => setRent(Number((e.currentTarget as HTMLInputElement).value))} />
      </label>
      <label class="small">
        抽成％ <input type="number" step={0.1} min={band.commission[0] * 100} max={band.commission[1] * 100} value={com} onInput={(e) => setCom(Number((e.currentTarget as HTMLInputElement).value))} />
      </label>
      <select value={String(term)} onChange={(e) => setTerm(Number((e.currentTarget as HTMLSelectElement).value))}>
        {LEASE_TERMS.map((t) => (
          <option key={t} value={String(t)}>
            {t} 天
          </option>
        ))}
      </select>
      <Btn small kind="primary" onClick={() => onSubmit({ rent: Math.round(rent), commission: Math.round(com * 10) / 1000, termDays: term })}>
        {label}
      </Btn>
      <small class="dim">
        行情 {money(quote.rent)}／{pct(quote.commission)}；可出 {money(band.rent[0])}～{money(band.rent[1])}、{pct(band.commission[0])}～{pct(band.commission[1])}
      </small>
    </div>
  );
}

function NameRow({ o, onSave }: { o: EntryOption; onSave: (name: string) => void }) {
  const [name, setName] = useState(o.name);
  return (
    <div class="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
      <span class="small">
        <b>{entryCatName(o.cat)}</b>　知名度 {o.fame}・品質 {o.q}　進駐 {o.used}
        {o.max === null ? "" : `／${o.max}`}
      </span>
      <input maxLength={12} placeholder="品牌名" value={name} onInput={(e) => setName((e.currentTarget as HTMLInputElement).value)} />
      <Btn small disabled={!name.trim() || name === o.name} onClick={() => onSave(name)}>
        {o.name ? "改名" : "取名"}
      </Btn>
    </div>
  );
}

export function BrandEntryCard({ venture }: { venture?: string }) {
  const id = mallId.value;
  const [data, setData] = useState<BrandEntryList | null>(null);
  const [brand, setBrand] = useState("");
  const [target, setTarget] = useState("");
  const [countering, setCountering] = useState<number | null>(null);
  useEffect(() => {
    if (id !== null) api.brandEntries(id).then(setData, () => setData(null));
  }, [id]);
  if (id === null || !data?.enabled) return null;
  const kind = venture ? entryKindOf(venture) : "";
  if (venture && !BRAND_ENTRY.kinds[kind]) return null;
  const side = venture ? "brand" : "mall";
  const entries = data.entries.filter((e) => (venture ? e.vkey === venture : true) && (e.side === side || data.targets.some((t) => t.mallId === e.mallId)));
  if (!venture && entries.length === 0) return null;
  const options = data.options.filter((o) => o.vkey === venture);
  const go = (p: Promise<BrandEntryList>, ok: string) =>
    p.then(
      (d) => {
        setData(d);
        setCountering(null);
        toast(ok, "ok");
      },
      (e) => toast(errMsg(e), "error"),
    );
  const picked = options.find((o) => o.brand === brand);
  const row = (e: BrandEntryView) => {
    // 沒有集團時兩邊是同一個人：看是哪張卡，才知道有沒有輪到這一邊
    const mine = e.status === "open" && e.turn === e.side && e.turn === side;
    return (
      <div key={e.id} class="stack" style={{ borderTop: "1px solid var(--line, #2a3350)", paddingTop: 6 }}>
        <span class="small">
          <b>
            「{e.brandName}」（{e.catName}）
          </b>
          　{venture ? `→ ${e.mallName}` : e.groupName ? `來自集團「${e.groupName}」` : `來自「${e.ownerName}」`}　知名度 {e.fame}・品質 {Math.round(e.quality * 100)}　<Chip tone={e.status === "agreed" ? "green" : e.status === "open" ? "amber" : "dim"}>{STATUS[e.status] ?? e.status}</Chip>
        </span>
        <span class="small">
          目前條件：每日租金 {money(e.offer.rent)}、抽成 {pct(e.offer.commission)}、{e.offer.termDays} 天{e.status === "open" ? `（${mine ? "等你回應" : "等對方回應"}，${timeLeft(e.expiresAt)}）` : ""}
        </span>
        {e.status === "open" && !spectating.value ? (
          <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {mine ? (
              <>
                <Btn small kind="primary" onClick={() => confirmThen("接受這份進駐條件？\n談定後照約收租與抽成。", () => go(api.brandAct(id, e.id, "accept"), venture ? "已進駐" : "已接受"))}>
                  {venture ? "進駐" : "接受"}
                </Btn>
                <Btn small onClick={() => setCountering(countering === e.id ? null : e.id)}>
                  還價
                </Btn>
              </>
            ) : null}
            <Btn small kind="ghost" onClick={() => confirmThen("取消這筆進駐？\n取消後這份條件就作廢。", () => go(api.brandAct(id, e.id, "leave"), venture ? "已取消進駐" : "已回覆不接受"), { danger: true })}>
              {venture ? "取消進駐" : "不接受"}
            </Btn>
          </div>
        ) : null}
        {e.status === "agreed" && venture && !spectating.value ? (
          <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
            <Btn small kind="ghost" onClick={() => confirmThen("撤出這個據點？\n裝潢費拿不回來。", () => go(api.brandAct(id, e.id, "withdraw"), isFacilityEntry(e.cat) ? "已撤出" : "已撤櫃"), { danger: true })}>
              {isFacilityEntry(e.cat) ? "撤出" : "撤櫃"}
            </Btn>
            {e.renewable ? <small class="dim">租約快到期：用上面的表單重新提出申請即可續約。</small> : null}
          </div>
        ) : null}
        {venture && e.store ? (
          <small class="dim">
            昨天：{Math.round(e.store.units ?? 0)} {isFacilityEntry(e.cat) ? "人次" : "份"}、營業額 {money(e.store.revenue ?? 0)}、淨利 {money(e.store.net ?? 0)}
          </small>
        ) : null}
        {countering === e.id && mine ? <TermsForm quote={e.quote} init={e.offer} label="送出還價" onSubmit={(t) => go(api.brandAct(id, e.id, "counter", t), "已還價")} /> : null}
      </div>
    );
  };
  const fac = picked && isFacilityEntry(picked.cat) ? data.targets.find((t) => String(t.mallId) === target)?.facility?.[picked.cat] : undefined;
  const quote = !picked || !CATEGORY_BY_ID[picked.cat] ? null : isFacilityEntry(picked.cat) ? (fac?.base ? entryFacilityQuote(fac.base, picked.fame) : null) : entryQuote(picked.cat, picked.fame);
  return (
    <Card title={venture ? "🏬 進駐商場" : "🤝 品牌申請進駐"} right={<Chip tone="dim">{`${entries.filter((e) => e.status === "open").length} 件議價中`}</Chip>}>
      <div class="stack">
        {venture && !spectating.value ? (
          <>
            {kind === "food" ? null : options.map((o) => <NameRow key={`${o.cat}-${o.name}`} o={o} onSave={(name) => go(api.brandName(id, venture, o.cat, name), "已取名")} />)}
            <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <select value={brand} onChange={(e) => setBrand((e.currentTarget as HTMLSelectElement).value)}>
                <option value="">選品牌…</option>
                {options
                  .filter((o) => o.name)
                  .map((o) => (
                    <option key={o.brand} value={o.brand}>
                      {o.name}（{entryCatName(o.cat)}）
                    </option>
                  ))}
              </select>
              <select value={target} onChange={(e) => setTarget((e.currentTarget as HTMLSelectElement).value)}>
                <option value="">選商場…</option>
                {data.targets.map((t) => (
                  <option key={t.mallId} value={String(t.mallId)}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            {quote && target ? <TermsForm key={`${brand}-${target}`} quote={quote} init={{ ...quote, termDays: 60 }} label="提出申請" onSubmit={(t) => go(api.brandPropose(id, Number(target), venture, brand, t), "已送出申請")} /> : null}
            {fac?.blocked ? <p class="small dim">{fac.blocked}。</p> : null}
            {fac?.fitout !== undefined ? <p class="small dim">接手開辦費 {money(fac.fitout)}（已蓋單位建設費的兩成）。營業後每天扣單位固定成本、變動成本、營運費（營業額 10%）、租金與抽成；品牌營運的客單價比一般營運商高 25%。商場可照合約提前收回。</p> : null}
            <p class="small dim">集團持有商場任何股份就能申請，商場經營者同意後才進駐。雙方可以來回還價（行情 ±30%，不限次數），從提出申請起 24 小時內要談定；商場可以隨時不接受，事業可以隨時取消進駐。開店面時事業付裝潢費（該業態蓋店費），營業後每天扣商品成本、店員、營運費（營業額的 8–51%，依業態）、租金與抽成。自己的商場不用申請：在商場點空店面的「招商」，就能照行情直接開。</p>
          </>
        ) : null}
        {entries.map(row)}
      </div>
    </Card>
  );
}
