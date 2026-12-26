// 賽馬事業各房間的設定頁：看台、廄舍、繁殖牧場、美食層、停車接駁。
import { useState } from "preact/hooks";
import {
  CATEGORY_BY_ID,
  FOOD_SLOTS,
  HORSES_PER_STABLE,
  KEIBA_PROMOS,
  MAX_TRAINERS,
  STALLIONS,
  TRAINERS,
  VENUE_FOODS,
  auctionPrice,
  dayOfTick,
  keibaDay,
  keibaOf,
  shopBuildCost,
  shopProfit,
  shopUpgradeCost,
  stallionFee,
  vScale,
  type GState,
  type KeibaShop,
  type PublicMallState,
  type VentureSpec,
} from "@coidle/shared";
import { Btn, Card, Chip, Field } from "../../../components/ui";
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
  const n = v.assets[id] ?? 0;
  const max = a.max(s.level);
  const set = (to: number) => run({ type: "ventureOps", kind: vkey, assets: { [id]: to } }, "已調整");
  return (
    <div class="kv-row">
      <div>
        <b>
          {a.icon} {a.name} {n}／{max} {a.unit}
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

export function StablePage(p: RoomProps) {
  const d = keibaOf(p.v);
  const hired = d.trainers ?? [];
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
      <Card title={`👤 調教師（最多 ${MAX_TRAINERS} 位）`}>
        <div class="stack">
          {TRAINERS.map((t) => {
            const on = hired.includes(t.id);
            return (
              <div class="kv-row" key={t.id}>
                <div>
                  <b>
                    {t.name}（{t.good}）
                  </b>
                  <small class="dim">
                    日薪 {money(vScale(t.salary))}・吸引寄養 +{t.appeal} 匹・自產馬素質 +{Math.round(t.boost * 100)}
                  </small>
                </div>
                <button type="button" class={`btn btn-sm ${on ? "btn-ghost" : "btn-primary"}`} disabled={!on && hired.length >= MAX_TRAINERS} onClick={() => act(p.vkey, "trainer", { id: t.id }, on ? "已解聘" : "已聘用")}>
                  {on ? "解聘" : "聘用"}
                </button>
              </div>
            );
          })}
        </div>
      </Card>
    </>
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
          {foals.map((f) => {
            const ready = today >= f.ready;
            return (
              <div class="kv-row" key={f.id}>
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
          })}
        </div>
      </Card>
    </>
  );
}

export function FoodPage(p: RoomProps) {
  const shops = keibaOf(p.v).shops ?? [];
  const [slot, setSlot] = useState(0);
  const [category, setCategory] = useState(VENUE_FOODS[0]!.id as string);
  const [mode, setMode] = useState<"direct" | "lease">("direct");
  const shop = shops.find((x) => x.slot === slot);
  const crowd = Math.round(keibaDay(p.v, dayOfTick(p.s.tick)).m.crowd || p.v.last?.m.crowd || 15_000);
  const gain = (x: KeibaShop) => vScale(shopProfit(x, shops, crowd));
  return (
    <>
      <Card title="🍱 美食層" right={<Chip tone="cyan">{shops.length}／{FOOD_SLOTS} 櫃</Chip>}>
        <div class="stack">
          <FoodFloorView shops={shops} selected={slot} crowd={crowd} />
          <div class="kv-slots">
            {Array.from({ length: FOOD_SLOTS }, (_, i) => {
              const x = shops.find((y) => y.slot === i);
              return (
                <button type="button" key={i} class={slot === i ? "on" : ""} aria-pressed={slot === i} onClick={() => setSlot(i)}>
                  <b>{i + 1}</b>
                  <small>{x ? `${CATEGORY_BY_ID[x.category]?.name} Lv${x.level}` : "空櫃"}</small>
                </button>
              );
            })}
          </div>
        </div>
      </Card>
      {shop ? (
        <Card title={`${slot + 1} 號櫃・${CATEGORY_BY_ID[shop.category]?.name} Lv${shop.level}`} right={<Chip tone="green">{shop.mode === "lease" ? "招商" : "自營"}</Chip>}>
          <div class="stack">
            <p class="small">開賽日毛利約 {money(gain(shop))}（非開賽日約一成）。</p>
            <Field label="定價（倍率）" hint="超過 1.2 倍客人嫌貴走掉">
              <input key={slot} type="number" min={0.7} max={1.5} step={0.05} value={shop.price} onChange={(e) => act(p.vkey, "price", { slot, price: Number((e.target as HTMLInputElement).value) }, "已更新")} />
            </Field>
            <div class="row">
              {shop.level < 3 && (
                <Btn small kind="primary" onClick={() => act(p.vkey, "shop", { slot, op: "upgrade" }, "已升級")}>
                  升級 {money(shopUpgradeCost(shop.level))}
                </Btn>
              )}
              <Btn small kind="ghost" onClick={() => act(p.vkey, "shop", { slot, op: "close" }, "已撤店")}>
                撤店（拿回 {money(Math.round(shopBuildCost() * 0.3))}）
              </Btn>
            </div>
          </div>
        </Card>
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
            <Field label="經營方式" hint="招商省事，收入略低於自營">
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
