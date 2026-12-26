// 賽馬事業各房間的設定頁：看台、廄舍、繁殖牧場、美食層、停車接駁。
import { useState } from "preact/hooks";
import {
  CATEGORY_BY_ID,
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

/** 一項設施：現有幾個、加減一個 */
function Asset({ s, spec, v, vkey, id }: RoomProps & { id: string }) {
  const a = spec.assets.find((x) => x.id === id)!;
  const coming = orderedOf(v, `a:${id}`);
  const n = (v.assets[id] ?? 0) + coming;
  const max = a.max(s.level);
  const set = (to: number) => run({ type: "ventureOps", kind: vkey, assets: { [id]: to } }, "已調整");
  return (
    <div class="kv-row">
      <div>
        <b>
          {a.icon} {a.name} {n}／{max} {a.unit}
          {coming > 0 && <Chip tone="amber">到貨中 {coming}</Chip>}
        </b>
        <small class="dim">{a.hint}・每{a.unit} {money(a.cost)}</small>
      </div>
      <button type="button" class="btn btn-sm btn-ghost" aria-label={`減少${a.name}`} disabled={n <= 0} onClick={() => set(Math.min(max, n - 1))}>
        −
      </button>
      <button type="button" class="btn btn-sm btn-primary" aria-label={`增加${a.name}`} disabled={n >= max || (v.cash ?? s.funds) < a.cost} onClick={() => set(n + 1)}>
        ＋
      </button>
    </div>
  );
}

function Price({ spec, v, vkey, id }: RoomProps & { id: string }) {
  const p = spec.prices.find((x) => x.id === id)!;
  return (
    <Field label={`${p.label}（倍率）`} hint={p.hint}>
      <input type="number" min={0.7} max={1.5} step={0.05} value={v.prices[id] ?? 1} onChange={(e) => run({ type: "ventureOps", kind: vkey, prices: { [id]: Number((e.target as HTMLInputElement).value) } }, "已更新")} />
    </Field>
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
      <Card title="🎆 活動" right={d.promo ? <Chip tone="green">下個開賽日：{KEIBA_PROMOS.find((x) => x.id === d.promo)?.name}</Chip> : undefined}>
        <div class="stack">
          {KEIBA_PROMOS.map((x) => (
            <Btn key={x.id} small disabled={!!d.promo || (x.id === "night" && !(p.v.assets.night ?? 0))} onClick={() => act(p.vkey, "promo", { id: x.id }, "活動已排定")}>
              {x.name} {money(vScale(x.cost))}　<span class="small dim">{x.hint}</span>
            </Btn>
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
      <div>
        <b>
          {t.name}（{t.good}）
        </b>
        <small class="dim">
          日薪 {money(vScale(t.salary))}・吸引寄養 +{t.appeal} 匹・自產馬素質 +{Math.round(t.boost * 100)}
        </small>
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
        <small class="dim">{ready ? `成長完成・素質 ${Math.round(f.quality * 100)}・拍賣估價 ${money(auctionPrice(f))}` : `還要 ${f.ready - today} 天`}</small>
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
      <Card title="🧬 配種">
        <div class="stack">
          {STALLIONS.map((x) => (
            <div class="kv-row" key={x.id}>
              <div>
                <b>{x.name}</b>
                <small class="dim">
                  配種費 {money(stallionFee(x.id))}・素質基準 {Math.round(x.base * 100)}
                </small>
              </div>
              <button type="button" class="btn btn-sm btn-primary" disabled={foals.length >= mares} onClick={() => act(p.vkey, "breed", { stallion: x.id }, "已配種")}>
                配種
              </button>
            </div>
          ))}
          <Field label="自動配種" hint="有空的母馬自動配，成長完成後自動拍賣">
            <select value={d.auto ?? ""} onChange={(e) => act(p.vkey, "auto", { stallion: (e.target as HTMLSelectElement).value || null }, "已更新")}>
              <option value="">不自動</option>
              {STALLIONS.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </Field>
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
        {shop.last && (
          <p class="small">
            上個開賽日：賣 {shop.last.sold.toLocaleString()} 份，獲利 {money(shop.last.profit)}
            {shop.last.missed > 0 ? `，缺貨少做 ${shop.last.missed.toLocaleString()} 份` : ""}
          </p>
        )}
        <p class="small dim">
          下個開賽日預估賣 {next.sold.toLocaleString()} 份、獲利 {money(next.profit)}
        </p>
        <Field label="售價（日圓）" hint={`參考價 ${money(cat.refPrice)}；超過 1.2 倍客人嫌貴走掉`}>
          <input type="number" min={1} step={10} value={shop.price} onChange={(e) => act(p.vkey, "price", { slot, price: Number((e.target as HTMLInputElement).value) }, "已更新")} />
        </Field>
        {shop.mode === "direct" && (
          <>
            <p class="small">
              庫存 {shop.stock.toLocaleString()}／{cap.toLocaleString()} 份・進貨每份 {money(unit)}
            </p>
            <div class="row wrap">
              {[SUPPLY_LOT * 2, room].filter((q, i, l) => q > 0 && q <= room && l.indexOf(q) === i).map((q) => (
                <Btn key={q} small onClick={() => act(p.vkey, "restock", { slot, qty: q }, "進貨了")}>
                  進 {q} 份 {money(q * unit)}
                </Btn>
              ))}
              <label class="small">
                <input type="checkbox" checked={shop.restock} onChange={(e) => act(p.vkey, "restock", { slot, auto: (e.target as HTMLInputElement).checked }, "已更新")} /> 自動進貨
              </label>
            </div>
          </>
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
        <p class="small dim">走路和電車可到 6,000 人；停車場每區再加 2,500 人，接駁車每輛加 1,500 人。超過上限的人進不來。</p>
        <Asset {...p} id="parking" />
        <Price {...p} id="parking" />
        <Asset {...p} id="shuttle" />
      </div>
    </Card>
  );
}
