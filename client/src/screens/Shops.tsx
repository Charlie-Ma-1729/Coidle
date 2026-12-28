import { useEffect, useState } from "preact/hooks";
import { CATEGORY_BY_ID, MAX_SHOP_LEVEL, PRICE_HARD_MAX, PRICE_MIN, UPGRADE_TICKS, categoryHasStock, currentUnitCost, upgradeCostOf, type PublicMallState, type Shop } from "@coidle/shared";
import { Btn, Card, Chip, Empty } from "../components/ui";
import { confirmThen } from "../components/ConfirmHost";
import { gameDuration, money, num } from "../format";
import { locateShop, toStageModel } from "../stage/adapter";
import { busy, run } from "../store";
import { ShopSheet } from "./ShopSheet";

// 店鋪總管理：全館的店排成一張清單，常用操作就地做，細部設定開各店的完整頁面。

/** 庫存低於這個份數算「該補了」 */
export const LOW_STOCK = 30;
const REFILL_QTY = 200;

const stocked = (x: Shop) => x.mode === "direct" && categoryHasStock(CATEGORY_BY_ID[x.category]!);
export const isLow = (x: Shop) => stocked(x) && x.stock < LOW_STOCK;

/** 這家店有哪些需要注意的事 */
export function shopAlerts(s: PublicMallState, x: Shop): { text: string; tone: "red" | "amber" }[] {
  const out: { text: string; tone: "red" | "amber" }[] = [];
  if (x.closedUntilTick > s.tick) out.push({ text: "暫停營業", tone: "red" });
  if (stocked(x) && x.stock < 1) out.push({ text: "缺貨", tone: "red" });
  else if (isLow(x)) out.push({ text: "庫存偏低", tone: "amber" });
  if (x.mode === "direct" && x.freshness < 40) out.push({ text: "太老氣", tone: "amber" });
  const complaints = s.inbox.filter((i) => i.shopId === x.id).length;
  if (complaints > 0) out.push({ text: `客人的事 ${complaints}`, tone: "amber" });
  return out;
}

/** 現在就升得了級：直營、還沒滿級、沒在翻新、錢夠 */
const upgradable = (s: PublicMallState, x: Shop) => x.mode === "direct" && x.level < MAX_SHOP_LEVEL && !s.builds.some((b) => b.kind === "upgrade" && b.shopId === x.id) && s.funds >= upgradeCostOf(x);

const FILTERS: { id: string; label: string; match: (s: PublicMallState, x: Shop) => boolean }[] = [
  { id: "all", label: "全部", match: () => true },
  { id: "alert", label: "需要處理", match: (s, x) => shopAlerts(s, x).length > 0 },
  { id: "low", label: "缺貨／偏低", match: (_, x) => isLow(x) },
  { id: "upgrade", label: "可升級", match: upgradable },
  { id: "guest", label: "客人的事", match: (s, x) => s.inbox.some((i) => i.shopId === x.id) },
  { id: "stale", label: "太老氣", match: (_, x) => x.mode === "direct" && x.freshness < 40 },
  { id: "closed", label: "暫停營業", match: (s, x) => x.closedUntilTick > s.tick },
  { id: "direct", label: "直營", match: (_, x) => x.mode === "direct" },
  { id: "lease", label: "招商", match: (_, x) => x.mode === "lease" },
];

const SORTS = [
  { id: "floor", label: "依樓層" },
  { id: "revenue", label: "依今日營收" },
  { id: "stock", label: "依庫存少到多" },
] as const;

function Row({ s, x, where, open }: { s: PublicMallState; x: Shop; where: string; open: () => void }) {
  const cat = CATEGORY_BY_ID[x.category]!;
  const [price, setPrice] = useState(x.price);
  useEffect(() => setPrice(x.price), [x.price]);
  const step = Math.max(10, Math.round((cat.refPrice * 0.05) / 10) * 10);
  const direct = x.mode === "direct";
  const uc = currentUnitCost(s, x.category);
  const upgrading = s.builds.some((b) => b.kind === "upgrade" && b.shopId === x.id);
  const cost = upgradeCostOf(x);
  return (
    <article class="tenant shop-row">
      <div class="row between">
        <button type="button" class="linklike" onClick={open}>
          <b>{x.name}</b>
        </button>
        <span class="small dim">
          {where}・{cat.name}・Lv.{x.level}・{direct ? "直營" : x.tenant && !x.tenant.own ? "招商" : "出租"}
        </span>
      </div>
      <div class="row" style={{ gap: "4px", flexWrap: "wrap" }}>
        {shopAlerts(s, x).map((a) => (
          <Chip key={a.text} tone={a.tone}>
            {a.text}
          </Chip>
        ))}
      </div>
      <div class="small">
        {direct ? "今日營收" : "租戶營業額"} <b>{money(x.day.revenue)}</b>・接待 {num(x.day.groups)} 組{stocked(x) ? `・庫存 ${num(x.stock)}` : ""}
      </div>
      {direct && (
        <div class="row" style={{ gap: "6px", flexWrap: "wrap" }}>
          <Btn small title="降價" disabled={price <= PRICE_MIN} onClick={() => setPrice((p) => Math.max(PRICE_MIN, p - step))}>
            −
          </Btn>
          <b>{money(price)}</b>
          <Btn small title="漲價" disabled={price >= PRICE_HARD_MAX} onClick={() => setPrice((p) => Math.min(PRICE_HARD_MAX, p + step))}>
            ＋
          </Btn>
          {price !== x.price && (
            <Btn small kind="primary" disabled={busy.value} onClick={() => void run({ type: "setPrice", shopId: x.id, price }, "價格已更新")}>
              套用
            </Btn>
          )}
        </div>
      )}
      <div class="row" style={{ gap: "6px", flexWrap: "wrap" }}>
        {stocked(x) && (
          <Btn small disabled={busy.value || s.funds < uc * REFILL_QTY} onClick={() => void run({ type: "orderStock", shopId: x.id, qty: REFILL_QTY }, `已訂購 ${REFILL_QTY} 份`)}>
            補 {REFILL_QTY} 份（{money(uc * REFILL_QTY)}）
          </Btn>
        )}
        {direct && x.level < MAX_SHOP_LEVEL && (
          <Btn
            small
            disabled={busy.value || upgrading || s.funds < cost}
            onClick={() => confirmThen(`把「${x.name}」翻新升級到 Lv.${x.level + 1}？\n費用 ${money(cost)}，現在就會扣款；施工${gameDuration(UPGRADE_TICKS)}。`, () => run({ type: "upgradeShop", shopId: x.id }, "開始翻新"))}
          >
            {upgrading ? "翻新中…" : `升級（${money(cost)}）`}
          </Btn>
        )}
        <Btn small onClick={open}>
          詳細設定
        </Btn>
      </div>
    </article>
  );
}

export function Shops({ s }: { s: PublicMallState }) {
  const [filter, setFilter] = useState<string>("all");
  const [sort, setSort] = useState<string>("floor");
  const [detail, setDetail] = useState<string | null>(null);
  const model = toStageModel(s);
  const place = new Map(s.shops.map((x) => [x.id, locateShop(model, x.id)]));
  const order = (x: Shop) => (place.get(x.id)?.floor ?? 99) * 100 + x.slot;
  const rows = s.shops
    .filter((x) => FILTERS.find((f) => f.id === filter)!.match(s, x))
    .sort((a, b) => (sort === "revenue" ? b.day.revenue - a.day.revenue : sort === "stock" ? (stocked(a) ? a.stock : Infinity) - (stocked(b) ? b.stock : Infinity) || order(a) - order(b) : order(a) - order(b)));
  const low = s.shops.filter(isLow);
  const lowCost = low.reduce((n, x) => n + currentUnitCost(s, x.category) * REFILL_QTY, 0);
  const alerts = s.shops.filter((x) => shopAlerts(s, x).length > 0).length;
  const refillAll = async () => {
    for (const x of low) await run({ type: "orderStock", shopId: x.id, qty: REFILL_QTY }, `${x.name}：已訂購 ${REFILL_QTY} 份`);
  };
  return (
    <div class="stack">
      <Card title="🏪 店鋪總覽">
        <p class="small">
          共 <b>{s.shops.length}</b> 間・今日營業額合計 <b>{money(s.shops.reduce((n, x) => n + x.day.revenue, 0))}</b>・需要處理 <b>{alerts}</b> 間
        </p>
        {low.length > 0 && (
          <Btn small kind="primary" disabled={busy.value || s.funds < lowCost} onClick={() => confirmThen(`幫 ${low.length} 間庫存偏低的店各補 ${REFILL_QTY} 份？\n合計約 ${money(lowCost)}，現在就會扣款。`, () => void refillAll())}>
            一次補貨 {low.length} 間（{money(lowCost)}）
          </Btn>
        )}
        <div class="row" style={{ gap: "6px", flexWrap: "wrap" }}>
          {FILTERS.map((f) => {
            const n = s.shops.filter((x) => f.match(s, x)).length;
            // 沒有店符合的條件不列出（全部與目前選的除外）
            if (n === 0 && f.id !== "all" && f.id !== filter) return null;
            return (
              <button key={f.id} type="button" class={`zone-tab ${filter === f.id ? "active" : ""}`} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                {f.label}
                {f.id === "all" ? "" : ` ${n}`}
              </button>
            );
          })}
        </div>
        <select aria-label="排序" value={sort} onChange={(e) => setSort((e.target as HTMLSelectElement).value)}>
          {SORTS.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </Card>
      {rows.map((x) => {
        const at = place.get(x.id);
        const floor = at ? model.floors[at.floor] : undefined;
        return <Row key={x.id} s={s} x={x} where={floor?.label ?? ""} open={() => setDetail(x.id)} />;
      })}
      {rows.length === 0 && <Empty>{s.shops.length === 0 ? "還沒有店。回到平面圖點空地開第一間。" : "沒有符合的店。"}</Empty>}
      {detail && <ShopSheet shopId={detail} onClose={() => setDetail(null)} />}
    </div>
  );
}
