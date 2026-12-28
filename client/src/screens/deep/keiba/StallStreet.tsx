// 攤位街：整頁是屋台場景，點一攤（或空地）才跳出那一櫃的面板。攤位一律招商；有同業態的自有品牌可以讓它進駐。
import { useEffect, useRef, useState } from "preact/hooks";
import { CATEGORY_BY_ID, FOOD_SLOTS, VENUE_FOODS, dayOfTick, isHostDay, keibaOf, ownBrands, shopBuildCost, shopUpgradeCost, type GState, type KeibaShop, type PublicMallState } from "@coidle/shared";
import { confirmThen } from "../../../components/ConfirmHost";
import { money, num } from "../../../format";
import { run } from "../../../store";
import { colorOfCategory } from "../../../stage/adapter";
import "../../../stage/stage.css";
import type { StallLayout, StallScene } from "./StallScene";

interface Props {
  s: PublicMallState;
  v: GState;
  vkey: string;
  /** 球場攤商沿用同一條街：自己給攤位、營業狀態與送出方式 */
  shops?: KeibaShop[];
  open?: boolean;
  dayName?: string;
  field?: "track" | "pitch";
  /** 全版攤位街蓋住外層標題時，在左上角放返回鈕 */
  back?: { label: string; go: () => void };
  send?: (action: string, args: Record<string, unknown>, done: string) => unknown;
}

const act = (vkey: string, action: string, args: Record<string, unknown>, done: string) => run({ type: "ventureAct", kind: vkey, action, args } as never, done);
const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;

export function StallStreet(p: Props) {
  const d = keibaOf(p.v);
  const shops = p.shops ?? d.shops ?? [];
  const [slot, setSlot] = useState<number | null>(null);
  const open = p.open ?? (!!d.site && (p.v.assets.course ?? 0) > 0 && isHostDay(d.site.days, dayOfTick(p.s.tick)));
  const shop = shops.find((x) => x.slot === slot);
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<StallScene | null>(null);
  const [ready, setReady] = useState(false);
  // 沒有畫布（測試環境）時照常給熱區按鈕
  const [layout, setLayout] = useState<StallLayout | null>(null);

  useEffect(() => {
    let dead = false;
    void import("./StallScene")
      .then(async ({ StallScene, stallLayout }) => {
        if (dead || !host.current) return;
        setLayout(stallLayout(host.current.clientWidth || 500, host.current.clientHeight || 300, FOOD_SLOTS));
        const sc = await StallScene.create(host.current, setLayout);
        if (dead) return sc.destroy();
        scene.current = sc;
        setReady(true);
      })
      .catch(() => {});
    return () => {
      dead = true;
      scene.current?.destroy();
      scene.current = null;
    };
  }, []);

  const stalls = Array.from({ length: FOOD_SLOTS }, (_, i) => {
    const x = shops.find((q) => q.slot === i);
    return x ? { category: x.category, color: colorOfCategory(x.category), level: x.level, own: !!x.brand } : null;
  });
  const sig = JSON.stringify([stalls, open, slot]);
  useEffect(() => {
    if (ready) scene.current?.setInput({ stalls, open, selected: slot, field: p.field });
  }, [ready, sig]);

  return (
    <div class="st-root kv-street">
      <div class="kv-street-canvas" ref={host} />
      {Array.from({ length: FOOD_SLOTS }, (_, i) => {
        const x = shops.find((q) => q.slot === i);
        const name = x ? (x.brand?.name ?? CATEGORY_BY_ID[x.category]!.name) : "招租中";
        const c = layout?.cells[i];
        const at = layout && c ? { left: `${layout.x + c.x * layout.scale}px`, top: `${layout.y + c.y * layout.scale}px`, width: `${96 * layout.scale}px`, height: `${82 * layout.scale}px` } : undefined;
        return (
          <button key={i} type="button" class="kv-stallspot" aria-label={`${i + 1} 號櫃 ${name}`} style={at} onClick={() => setSlot(i)}>
            <span>{name}</span>
          </button>
        );
      })}
      <div class="st-top">
        {p.back && (
          <button type="button" class="st-btn" onClick={p.back.go}>
            ‹ {p.back.label}
          </button>
        )}
        <span class="kv-hud st-panel">
          {shops.length}／{FOOD_SLOTS} 櫃・{open ? "營業中" : `${p.dayName ?? "開賽日"}營業`}
        </span>
      </div>
      {slot !== null && (shop ? <StallPanel key={slot} {...p} shop={shop} onClose={() => setSlot(null)} /> : <OpenPanel key={slot} {...p} slot={slot} onClose={() => setSlot(null)} />)}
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
  const cat = pick ? CATEGORY_BY_ID[pick] : undefined;
  return (
    <aside class="st-side st-panel" aria-label="招租">
      <Head title="招租中" sub={`${p.slot + 1} 號櫃`} color="#3a3a5a" onClose={p.onClose} />
      <div class="st-side-body">
        <div class="st-sec">
          <h4>招哪一種攤</h4>
          <div class="st-chips">
            {VENUE_FOODS.map((c) => (
              <button key={c.id} type="button" class={`st-cat ${pick === c.id ? "on" : ""}`} onClick={() => setPick(c.id)}>
                <b>{c.name}</b>
              </button>
            ))}
          </div>
        </div>
        <div class="st-cta">
          <button type="button" class="st-btn pri" disabled={!cat} onClick={() => (p.send ? p.send : act.bind(null, p.vkey))("shop", { slot: p.slot, op: "open", category: pick }, "招商成功")}>
            {cat ? `招商：${cat.name}（裝修 ${money(shopBuildCost())}）` : "先選一種"}
          </button>
        </div>
      </div>
    </aside>
  );
}

function StallPanel(p: Props & { shop: KeibaShop; onClose: () => void }) {
  const { shop } = p;
  const slot = shop.slot;
  const cat = CATEGORY_BY_ID[shop.category]!;
  const brands = ownBrands(p.s, shop.category);
  return (
    <aside class="st-side st-panel" aria-label={cat.name}>
      <Head title={shop.brand?.name ?? cat.name} sub={`${slot + 1} 號櫃・Lv${shop.level}・${shop.brand ? "自有品牌" : "招商"}`} color={hex(colorOfCategory(shop.category))} onClose={p.onClose} />
      <div class="st-side-body">
        <div class="st-sec">
          <h4>上一個開賽日</h4>
          {shop.last ? (
            <p>
              賣出 {num(shop.last.sold)} 份・{shop.brand ? "收入" : "租金收入"} {money(shop.last.profit)}
            </p>
          ) : (
            <p class="st-hint">還沒營業過。</p>
          )}
        </div>
        {(brands.length > 0 || shop.brand) && (
          <div class="st-sec">
            <h4>自有品牌</h4>
            <div class="st-chips">
              {brands.map((b) => (
                <button key={`${b.key}:${b.id}`} type="button" class={`st-cat ${shop.brand?.id === b.id ? "on" : ""}`} onClick={() => (p.send ? p.send : act.bind(null, p.vkey))("brand", { slot, key: b.key, brand: b.id }, "自有品牌進駐了")}>
                  <b>{b.name}</b>
                </button>
              ))}
              {shop.brand && (
                <button type="button" class="st-cat" onClick={() => (p.send ? p.send : act.bind(null, p.vkey))("brand", { slot, brand: null }, "改回招商")}>
                  <b>改回招商</b>
                </button>
              )}
            </div>
          </div>
        )}
        {shop.level < 3 && (
          <div class="st-cta">
            <button type="button" class="st-btn pri" onClick={() => (p.send ? p.send : act.bind(null, p.vkey))("shop", { slot, op: "upgrade" }, "已升級")}>
              升到 Lv{shop.level + 1}（{money(shopUpgradeCost(shop.level))}）
            </button>
          </div>
        )}
        <div class="st-cta">
          <button type="button" class="st-btn" onClick={() => confirmThen("讓這攤撤櫃？\n只拿回三成裝修費。", () => (p.send ? p.send : act.bind(null, p.vkey))("shop", { slot, op: "close" }, "已撤櫃"), { danger: true })}>
            撤櫃（拿回 {money(Math.round(shopBuildCost() * 0.3))}）
          </button>
        </div>
      </div>
    </aside>
  );
}
