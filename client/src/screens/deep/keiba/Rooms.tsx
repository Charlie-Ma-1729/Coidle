// 賽馬事業各房間的設定頁：看台、廄舍、繁殖牧場、美食層、停車接駁。
import { useState } from "preact/hooks";
import {
  CATEGORY_BY_ID,
  FOAL_DAYS,
  FOOD_SLOTS,
  HORSES_PER_STABLE,
  KEIBA_PROMOS,
  MAX_TRAINERS,
  RECRUIT_COST,
  SUPPLY_LOT,
  orderedOf,
  stallCap,
  stallDay,
  stallUnitCost,
  STALLIONS,
  VENUE_FOODS,
  auctionPrice,
  dayOfTick,
  keibaDay,
  keibaOf,
  shopBuildCost,
  shopUpgradeCost,
  stallionFee,
  vScale,
  type GState,
  type KeibaShop,
  type PublicMallState,
  type Trainer,
  type VentureSpec,
} from "@coidle/shared";
import { Btn, Card, Chip, Field } from "../../../components/ui";
import { confirmThen } from "../../../components/ConfirmHost";
import { money } from "../../../format";
import { run } from "../../../store";
import { FoodFloorView } from "./FoodFloor";

export interface RoomProps {
  s: PublicMallState;
  spec: VentureSpec;
  v: GState;
  vkey: string;
}

const act = (vkey: string, action: string, args: Record<string, unknown>, done: string) => run({ type: "ventureAct", kind: vkey, action, args } as never, done);

/** 一項設施畫成一排格子：亮的是已經蓋好的，點「＋」那格蓋一個，點最後一個亮格拆掉 */
function Asset({ s, spec, v, vkey, id }: RoomProps & { id: string }) {
  const a = spec.assets.find((x) => x.id === id)!;
  const coming = orderedOf(v, `a:${id}`);
  const built = v.assets[id] ?? 0;
  const n = built + coming;
  const max = a.max(s.level);
  const set = (to: number) => run({ type: "ventureOps", kind: vkey, assets: { [id]: to } }, "已調整");
  const poor = (v.cash ?? s.funds) < a.cost;
  return (
    <div class="kv-build">
      <p>
        <b>{a.name}</b>
        <small class="dim">
          下一{a.unit} {money(a.cost)}
        </small>
      </p>
      <div class="kv-tiles">
        {Array.from({ length: Math.max(max, n) }, (_, i) => {
          if (i < built)
            return (
              <button type="button" key={i} class="on" disabled={i !== n - 1} aria-label={i === n - 1 ? `減少${a.name}` : `${a.name}第 ${i + 1} ${a.unit}`} onClick={() => set(Math.min(max, n - 1))}>
                {a.icon}
              </button>
            );
          if (i < n)
            return (
              <button type="button" key={i} class="coming" disabled={i !== n - 1} aria-label={i === n - 1 ? `減少${a.name}` : "施工中"} onClick={() => set(n - 1)}>
                🚧
              </button>
            );
          return (
            <button type="button" key={i} disabled={i !== n || i >= max || poor} aria-label={i === n ? `增加${a.name}` : "空位"} onClick={() => set(n + 1)}>
              {i === n ? "＋" : ""}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** 定價拉桿：上面一排客人的臉跟著價錢變 */
function Slider(p: { label: string; value: number; min: number; max: number; step: number; refValue: number; show: (n: number) => string; onSet: (n: number) => void }) {
  const [val, setVal] = useState(p.value);
  const ratio = val / p.refValue;
  const sad = Math.max(0, Math.min(5, Math.round((ratio - 1) * 10)));
  return (
    <div class="kv-price">
      <div class="kv-faces" aria-hidden="true">
        {Array.from({ length: 5 }, (_, i) => (
          <span key={i}>{i < sad ? (ratio > 1.3 ? "😠" : "😕") : ratio < 0.95 ? "😄" : "🙂"}</span>
        ))}
      </div>
      <label>
        {p.label} <b>{p.show(val)}</b>
        <input type="range" min={p.min} max={p.max} step={p.step} value={val} onInput={(e) => setVal(Number((e.target as HTMLInputElement).value))} onChange={(e) => p.onSet(Number((e.target as HTMLInputElement).value))} />
      </label>
    </div>
  );
}

function Price({ spec, v, vkey, id }: RoomProps & { id: string }) {
  const p = spec.prices.find((x) => x.id === id)!;
  return <Slider label={p.label} value={v.prices[id] ?? 1} min={0.7} max={1.5} step={0.05} refValue={1} show={(n) => `${Math.round(n * 100)}%`} onSet={(n) => run({ type: "ventureOps", kind: vkey, prices: { [id]: n } }, "已更新")} />;
}

/** 大按鈕卡片：圖示、名稱、一行重點 */
function Pick(p: { icon: string; name: string; note: string; on?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" class={p.on ? "on" : ""} disabled={p.disabled} onClick={p.onClick}>
      <span aria-hidden="true">{p.icon}</span>
      <b>{p.name}</b>
      <small>{p.note}</small>
    </button>
  );
}

export function StandPage(p: RoomProps) {
  const d = keibaOf(p.v);
  return (
    <>
      <Card title="🪑 席位">
        <div class="stack">
          {["stand", "reserved", "vip"].map((id) => (
            <Asset key={id} {...p} id={id} />
          ))}
          <div class="row wrap">
            {["admission", "reserved", "vip"].map((id) => (
              <Price key={id} {...p} id={id} />
            ))}
          </div>
        </div>
      </Card>
      <Card title="📺 場內設備">
        <div class="stack">
          {["screen", "ads", "night"].map((id) => (
            <Asset key={id} {...p} id={id} />
          ))}
        </div>
      </Card>
      <Card title="🎆 下個開賽日的活動">
        <div class="kv-picks">
          {KEIBA_PROMOS.map((x) => (
            <Pick key={x.id} icon={x.id === "family" ? "🎈" : x.id === "night" ? "🏮" : "🍜"} name={x.name} note={d.promo === x.id ? "已排定" : money(vScale(x.cost))} on={d.promo === x.id} disabled={!!d.promo || (x.id === "night" && !(p.v.assets.night ?? 0))} onClick={() => act(p.vkey, "promo", { id: x.id }, "活動已排定")} />
          ))}
        </div>
      </Card>
    </>
  );
}

export function TrainerRow(p: RoomProps & { t: Trainer }) {
  const t = p.t;
  const hired = keibaOf(p.v).hired ?? [];
  const on = hired.some((x) => x.id === t.id);
  return (
    <div class="kv-row">
      <span class="kv-face" aria-hidden="true">
        🧑‍🌾
      </span>
      <div>
        <b>
          {t.name}・{t.good}
        </b>
        <small>{"★".repeat(Math.max(1, Math.round(t.appeal / 24)))}</small>
        <small class="dim">日薪 {money(vScale(t.salary))}</small>
      </div>
      <button type="button" class={`btn btn-sm ${on ? "btn-ghost" : "btn-primary"}`} disabled={!on && hired.length >= MAX_TRAINERS} onClick={() => (on ? confirmThen(`解聘練馬師 ${t.name}？\n解聘後名單上找不回來。`, () => act(p.vkey, "hire", { id: t.id }, "已解聘"), { danger: true }) : confirmThen(`聘用 ${t.name}？\n每天薪水 ${money(vScale(t.salary))}。`, () => act(p.vkey, "hire", { id: t.id }, "已聘用")))}>
        {on ? "解聘" : "聘用"}
      </button>
    </div>
  );
}

export function StablePage(p: RoomProps) {
  const d = keibaOf(p.v);
  const hired = d.hired ?? [];
  const cands = d.cands ?? [];
  const row = (t: Trainer) => <TrainerRow key={t.id} {...p} t={t} />;
  return (
    <>
      <Card title="🐴 廄舍與人手" right={<Chip tone="cyan">寄養 {Math.round(p.v.last?.m.horses ?? 0)} 匹／可收 {(p.v.assets.stable ?? 0) * HORSES_PER_STABLE}</Chip>}>
        <div class="stack">
          {["stable", "hands", "slope", "pool"].map((id) => (
            <Asset key={id} {...p} id={id} />
          ))}
          <Price {...p} id="boarding" />
          {d.homebred ? <p class="small dim">其中自家牧場出身 {d.homebred} 匹。</p> : null}
        </div>
      </Card>
      <Card title={`👤 練馬師 ${hired.length}／${MAX_TRAINERS}`}>
        <div class="stack">
          {hired.map(row)}
          {!hired.length && <p class="small dim">還沒有練馬師。</p>}
          <b class="small">應徵名單</b>
          {cands.map(row)}
          <Btn small onClick={() => act(p.vkey, "recruit", {}, "有新的人來應徵")}>
            招募 {money(RECRUIT_COST())}
          </Btn>
        </div>
      </Card>
    </>
  );
}

export function FoalRow(p: RoomProps & { id: number }) {
  const today = dayOfTick(p.s.tick);
  const f = keibaOf(p.v).foals?.find((x) => x.id === p.id);
  if (!f) return <p class="small dim">這匹已經離開牧場。</p>;
  const ready = today >= f.ready;
  return (
    <div class="kv-row">
      <div>
        <b>
          母 {f.dam} × {STALLIONS.find((x) => x.id === f.stallion)?.name}
        </b>
        {ready ? (
          <small>
            {"★".repeat(Math.max(1, Math.min(5, Math.round(f.quality * 5))))} 估價 {money(auctionPrice(f))}
          </small>
        ) : (
          <progress max={FOAL_DAYS} value={FOAL_DAYS - (f.ready - today)} />
        )}
      </div>
      {ready && (
        <>
          <button type="button" class="btn btn-sm btn-primary" onClick={() => act(p.vkey, "foal", { id: f.id, to: "auction" }, "已拍賣")}>
            拍賣
          </button>
          <button type="button" class="btn btn-sm btn-ghost" onClick={() => act(p.vkey, "foal", { id: f.id, to: "keep" }, "已留廄寄養")}>
            寄養
          </button>
        </>
      )}
    </div>
  );
}

export function FarmPage(p: RoomProps) {
  const d = keibaOf(p.v);
  const today = dayOfTick(p.s.tick);
  const mares = p.v.assets.farm ?? 0;
  const foals = d.foals ?? [];
  return (
    <>
      <Card title="🌾 繁殖母馬" right={<Chip tone="cyan">懷胎／育成中 {foals.length}／{mares}</Chip>}>
        <Asset {...p} id="farm" />
      </Card>
      <Card title="🧬 挑一匹種公馬配種">
        <div class="stack">
          <div class="kv-picks">
            {STALLIONS.map((x, i) => (
              <Pick key={x.id} icon={["🐎", "🐴", "🦄"][i]!} name={x.name} note={`${money(stallionFee(x.id))}・${"★".repeat(i + 1)}`} disabled={foals.length >= mares} onClick={() => act(p.vkey, "breed", { stallion: x.id }, "已配種")} />
            ))}
          </div>
          <label class="small">
            自動配種{" "}
            <select value={d.auto ?? ""} onChange={(e) => act(p.vkey, "auto", { stallion: (e.target as HTMLSelectElement).value || null }, "已更新")}>
              <option value="">不自動</option>
              {STALLIONS.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </Card>
      <Card title="🐎 幼駒">
        <div class="stack">
          {!foals.length && <p class="small dim">還沒有幼駒。配種後 60 天成長完成，可以拍賣或留在自家廄舍；兩種都會進名冊出賽。</p>}
          {foals.map((f) => (
            <FoalRow key={f.id} {...p} id={f.id} />
          ))}
        </div>
      </Card>
    </>
  );
}

export function FoodPage(p: RoomProps & { at?: number }) {
  const shops = keibaOf(p.v).shops ?? [];
  const [slot, setSlot] = useState(p.at ?? 0);
  const [category, setCategory] = useState(VENUE_FOODS[0]!.id as string);
  const [mode, setMode] = useState<"direct" | "lease">("direct");
  const shop = shops.find((x) => x.slot === slot);
  const crowd = Math.round(keibaDay(p.v, dayOfTick(p.s.tick)).m.crowd || p.v.last?.m.crowd || 15_000);
  return (
    <>
      <Card title="🍱 攤位" right={<Chip tone="cyan">{shops.length}／{FOOD_SLOTS} 櫃</Chip>}>
        <div class="stack">
          <FoodFloorView s={p.s} shops={shops} selected={slot} crowd={crowd} onSelect={setSlot} />
          <div class="kv-slots">
            {Array.from({ length: FOOD_SLOTS }, (_, i) => {
              const x = shops.find((y) => y.slot === i);
              return (
                <button type="button" key={i} class={slot === i ? "on" : ""} aria-pressed={slot === i} onClick={() => setSlot(i)}>
                  <b>{i + 1}</b>
                  <small>{x ? CATEGORY_BY_ID[x.category]?.name : "空櫃"}</small>
                </button>
              );
            })}
          </div>
        </div>
      </Card>
      {shop ? (
        <StallCard key={slot} {...p} shop={shop} shops={shops} crowd={crowd} />
      ) : (
        <Card title={`${slot + 1} 號櫃・開店`}>
          <div class="stack">
            <Field label="業態">
              <select value={category} onChange={(e) => setCategory((e.target as HTMLSelectElement).value)}>
                {VENUE_FOODS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="經營方式" hint="招商只收租和抽成，不用管進貨">
              <select value={mode} onChange={(e) => setMode((e.target as HTMLSelectElement).value as "direct" | "lease")}>
                <option value="direct">自營</option>
                <option value="lease">招商</option>
              </select>
            </Field>
            <Btn kind="primary" onClick={() => act(p.vkey, "shop", { slot, op: "open", category, mode }, "已開店")}>
              開店 {money(shopBuildCost())}
            </Btn>
          </div>
        </Card>
      )}
    </>
  );
}

function StallCard(p: RoomProps & { shop: KeibaShop; shops: KeibaShop[]; crowd: number }) {
  const { shop, shops, crowd } = p;
  const slot = shop.slot;
  const cat = CATEGORY_BY_ID[shop.category]!;
  const next = stallDay(shop, shops, crowd);
  const cap = stallCap(shop.level);
  const unit = stallUnitCost(shop.category);
  const room = Math.floor((cap - shop.stock) / SUPPLY_LOT) * SUPPLY_LOT;
  return (
    <Card title={`${slot + 1} 號櫃・${cat.name} Lv${shop.level}`} right={<Chip tone="green">{shop.mode === "lease" ? "招商" : "自營"}</Chip>}>
      <div class="stack">
        <p class="kv-sales">
          <span>
            下個開賽日<b>{money(next.profit)}</b>
          </span>
          {shop.last && (
            <span>
              上次<b>{money(shop.last.profit)}</b>
            </span>
          )}
        </p>
        <Slider key={shop.price} label="售價" value={shop.price} min={Math.round(cat.refPrice * 0.7)} max={Math.round(cat.refPrice * 1.5)} step={10} refValue={cat.refPrice} show={money} onSet={(price) => act(p.vkey, "price", { slot, price }, "已更新")} />
        {shop.mode === "direct" && (
          <div class="kv-stock">
            <div class="kv-shelf" role="img" aria-label={`庫存 ${shop.stock}／${cap} 份`}>
              {Array.from({ length: cap / SUPPLY_LOT }, (_, i) => (
                <span key={i} class={i < shop.stock / SUPPLY_LOT ? "on" : ""}>
                  📦
                </span>
              ))}
            </div>
            <div class="row wrap">
              {[SUPPLY_LOT * 2, room].filter((q, i, l) => q > 0 && q <= room && l.indexOf(q) === i).map((q) => (
                <Btn key={q} small kind="primary" onClick={() => act(p.vkey, "restock", { slot, qty: q }, "貨送到了")}>
                  🚚 {q === room ? "補滿" : `進 ${q} 份`} {money(q * unit)}
                </Btn>
              ))}
              <label class="small">
                <input type="checkbox" checked={shop.restock} onChange={(e) => act(p.vkey, "restock", { slot, auto: (e.target as HTMLInputElement).checked }, "已更新")} /> 自動進貨
              </label>
            </div>
          </div>
        )}
        <div class="row">
          {shop.level < 3 && (
            <Btn small kind="primary" onClick={() => act(p.vkey, "shop", { slot, op: "upgrade" }, "已升級")}>
              升級 {money(shopUpgradeCost(shop.level))}
            </Btn>
          )}
          <Btn small kind="ghost" onClick={() => confirmThen("撤掉這個攤位？\n只拿回三成開店費。", () => act(p.vkey, "shop", { slot, op: "close" }, "已撤店"), { danger: true })}>
            撤店（拿回 {money(Math.round(shopBuildCost() * 0.3))}）
          </Btn>
        </div>
      </div>
    </Card>
  );
}

export function ParkPage(p: RoomProps) {
  const cars = (p.v.assets.parking ?? 0) * 2500;
  const bus = (p.v.assets.shuttle ?? 0) * 1500;
  return (
    <Card title="🚌 停車與接駁" right={<Chip tone="cyan">最多容納 {(6000 + cars + bus).toLocaleString()} 人</Chip>}>
      <div class="stack">
        <Asset {...p} id="parking" />
        <Price {...p} id="parking" />
        <Asset {...p} id="shuttle" />
      </div>
    </Card>
  );
}
