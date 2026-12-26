// 攤位街：和商場同一種玩法。整頁是場景，點一間店（或空地）才跳出那一間的面板。
import { useState } from "preact/hooks";
import { CATEGORY_BY_ID, FOOD_SLOTS, SUPPLY_LOT, VENUE_FOODS, dayOfTick, keibaDay, keibaOf, shopBuildCost, shopUpgradeCost, stallCap, stallUnitCost, type GState, type KeibaShop, type PublicMallState } from "@coidle/shared";
import { confirmThen } from "../../../components/ConfirmHost";
import { money, num } from "../../../format";
import { run } from "../../../store";
import { colorOfCategory } from "../../../stage/adapter";
import { FoodFloorView } from "./FoodFloor";

interface Props {
  s: PublicMallState;
  v: GState;
  vkey: string;
}

const act = (vkey: string, action: string, args: Record<string, unknown>, done: string) => run({ type: "ventureAct", kind: vkey, action, args } as never, done);
const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;

export function StallStreet(p: Props) {
  const shops = keibaOf(p.v).shops ?? [];
  const [slot, setSlot] = useState<number | null>(null);
  const crowd = Math.round(keibaDay(p.v, dayOfTick(p.s.tick)).m.crowd || p.v.last?.m.crowd || 15_000);
  const shop = shops.find((x) => x.slot === slot);
  return (
    <div class="st-root kv-street">
      <FoodFloorView s={p.s} shops={shops} selected={slot} crowd={crowd} onSelect={setSlot} />
      <div class="st-top">
        <span class="kv-hud st-panel">
          {shops.length}／{FOOD_SLOTS} 櫃
        </span>
      </div>
      {slot !== null && (shop ? <StallPanel key={slot} {...p} shop={shop} onClose={() => setSlot(null)} /> : <OpenPanel key={slot} {...p} slot={slot} onClose={() => setSlot(null)} />)}
      {/* 沒有畫布（無 WebGL／測試環境）或用鍵盤時，從這裡選櫃位 */}
      <div class="kv-sr">
        {Array.from({ length: FOOD_SLOTS }, (_, i) => (
          <button key={i} type="button" onClick={() => setSlot(i)}>
            {i + 1} 號櫃
          </button>
        ))}
      </div>
    </div>
  );
}

function Head(p: { title: string; sub: string; color: string; onClose: () => void }) {
  return (
    <div class="st-side-head">
      <div class="st-sign" style={{ background: p.color }} />
      <div>
        <h2>{p.title}</h2>
        <small>{p.sub}</small>
      </div>
      <button type="button" class="st-btn sq st-x" onClick={p.onClose} aria-label="關閉">
        ✕
      </button>
    </div>
  );
}

function OpenPanel(p: Props & { slot: number; onClose: () => void }) {
  const [pick, setPick] = useState<string | null>(null);
  const [mode, setMode] = useState<"direct" | "lease">("direct");
  const cat = pick ? CATEGORY_BY_ID[pick] : undefined;
  return (
    <aside class="st-side st-panel" aria-label="空地">
      <Head title="空地" sub={`${p.slot + 1} 號櫃`} color="#3a3a5a" onClose={p.onClose} />
      <div class="st-side-body">
        <div class="st-sec">
          <h4>選擇業種</h4>
          <div class="st-chips">
            {VENUE_FOODS.map((c) => (
              <button key={c.id} type="button" class={`st-cat ${pick === c.id ? "on" : ""}`} onClick={() => setPick(c.id)}>
                <b>{c.name}</b>
              </button>
            ))}
          </div>
        </div>
        <div class="st-sec">
          <h4>經營方式</h4>
          <div class="row">
            {(["direct", "lease"] as const).map((m) => (
              <button key={m} type="button" class={`st-btn ${mode === m ? "on" : ""}`} onClick={() => setMode(m)}>
                {m === "direct" ? "自營" : "招商"}
              </button>
            ))}
          </div>
        </div>
        <div class="st-cta">
          <button type="button" class="st-btn pri" disabled={!cat} onClick={() => act(p.vkey, "shop", { slot: p.slot, op: "open", category: pick, mode }, "已開店")}>
            {cat ? `開店：${cat.name}（${money(shopBuildCost())}）` : "先選一種業種"}
          </button>
        </div>
      </div>
    </aside>
  );
}

type Tab = "info" | "price" | "stock" | "upgrade";

function StallPanel(p: Props & { shop: KeibaShop; onClose: () => void }) {
  const { shop } = p;
  const slot = shop.slot;
  const cat = CATEGORY_BY_ID[shop.category]!;
  const direct = shop.mode === "direct";
  const tabs: [Tab, string][] = [["info", "概況"], ["price", "定價"], ...(direct ? [["stock", "進貨"] as [Tab, string]] : []), ["upgrade", "升級"]];
  const [tab, setTab] = useState<Tab>("info");
  const [price, setPrice] = useState(shop.price);
  const cap = stallCap(shop.level);
  const unit = stallUnitCost(shop.category);
  const room = Math.floor((cap - shop.stock) / SUPPLY_LOT) * SUPPLY_LOT;
  const fill = Math.round((100 * shop.stock) / cap);
  return (
    <aside class="st-side st-panel" aria-label={cat.name}>
      <Head title={cat.name} sub={`${slot + 1} 號櫃・Lv${shop.level}・${direct ? "自營" : "招商"}`} color={hex(colorOfCategory(shop.category))} onClose={p.onClose} />
      <div class="st-tabs">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" class={tab === id ? "on" : ""} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      <div class="st-side-body">
        {tab === "info" && (
          <div class="st-sec">
            <h4>上一個開賽日</h4>
            {shop.last ? (
              <>
                <p>賣出 {num(shop.last.sold)} 份</p>
                <p>獲利 {money(shop.last.profit)}</p>
                {shop.last.missed > 0 && <p>缺貨少做 {num(shop.last.missed)} 份</p>}
              </>
            ) : (
              <p class="st-hint">還沒營業過。</p>
            )}
          </div>
        )}
        {tab === "price" && (
          <div class="st-sec">
            <h4>售價 {money(price)}</h4>
            <p class="st-hint">參考價 {money(cat.refPrice)}</p>
            <input type="range" aria-label="售價" min={Math.round(cat.refPrice * 0.7)} max={Math.round(cat.refPrice * 1.5)} step={10} value={price} onInput={(e) => setPrice(Number((e.target as HTMLInputElement).value))} />
            <div class="st-cta">
              <button type="button" class="st-btn pri" disabled={price === shop.price} onClick={() => act(p.vkey, "price", { slot, price }, "已改價")}>
                套用
              </button>
            </div>
          </div>
        )}
        {tab === "stock" && (
          <div class="st-sec">
            <h4>
              庫存 {num(shop.stock)}／{num(cap)} 份
            </h4>
            <div class="st-meter">
              <i class={fill < 30 ? "red" : fill < 50 ? "amber" : ""} style={{ width: `${fill}%` }} />
            </div>
            <div class="row wrap">
              {[SUPPLY_LOT * 2, room].filter((q, i, l) => q > 0 && q <= room && l.indexOf(q) === i).map((q) => (
                <button key={q} type="button" class="st-btn pri" onClick={() => act(p.vkey, "restock", { slot, qty: q }, "貨送到了")}>
                  {q === room ? "補滿" : `進 ${q} 份`} {money(q * unit)}
                </button>
              ))}
            </div>
            <label>
              <input type="checkbox" checked={shop.restock} onChange={(e) => act(p.vkey, "restock", { slot, auto: (e.target as HTMLInputElement).checked }, "已更新")} /> 自動進貨
            </label>
          </div>
        )}
        {tab === "upgrade" && (
          <div class="st-sec">
            <h4>目前 Lv{shop.level}</h4>
            {shop.level < 3 ? (
              <div class="st-cta">
                <button type="button" class="st-btn pri" onClick={() => act(p.vkey, "shop", { slot, op: "upgrade" }, "已升級")}>
                  升到 Lv{shop.level + 1}（{money(shopUpgradeCost(shop.level))}）
                </button>
              </div>
            ) : (
              <p class="st-hint">已經是最高級。</p>
            )}
            <div class="st-cta">
              <button type="button" class="st-btn" onClick={() => confirmThen("撤掉這個攤位？\n只拿回三成開店費。", () => act(p.vkey, "shop", { slot, op: "close" }, "已撤店"), { danger: true })}>
                撤店（拿回 {money(Math.round(shopBuildCost() * 0.3))}）
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
