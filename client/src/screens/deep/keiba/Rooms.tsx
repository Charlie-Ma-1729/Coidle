// 賽馬事業各房間的設定頁：看台、廄舍、繁殖牧場、停車接駁。
import { dayOfTick as dayAt } from "@coidle/shared";
import { Coming } from "../../../components/Coming";
import { useState } from "preact/hooks";
import {
  FOAL_DAYS,
  HORSES_PER_STABLE,
  KEIBA_PROMOS,
  MAX_TRAINERS,
  RECRUIT_COST,
  orderedOf,
  STALLIONS,
  auctionPrice,
  dayOfTick,
  keibaOf,
  stallionFee,
  vScale,
  type GState,
  type PublicMallState,
  type Trainer,
  type VentureSpec,
} from "@coidle/shared";
import { Btn, Card, Chip, Field } from "../../../components/ui";
import { confirmThen } from "../../../components/ConfirmHost";
import { money } from "../../../format";
import { run } from "../../../store";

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
          {a.name} {n}／{max} {a.unit}
          <Coming v={v} slot={`a:${id}`} day={dayAt(s.tick)} />
        </b>
        <small class="dim">
          每{a.unit} {money(a.cost)}
        </small>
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

/** 價格倍率：直接打數字（％），Enter 或離開欄位就套用 */
function Price({ spec, v, vkey, id }: RoomProps & { id: string }) {
  const p = spec.prices.find((x) => x.id === id)!;
  const now = Math.round((v.prices[id] ?? 1) * 100);
  return (
    <label class="kv-price">
      <span>{p.label}</span>
      <span class="kv-num">
        <input
          key={now}
          type="number"
          inputMode="numeric"
          min={70}
          max={150}
          step={1}
          defaultValue={String(now)}
          onChange={(e) => {
            const el = e.target as HTMLInputElement;
            const n = Math.min(150, Math.max(70, Math.round(Number(el.value) || now)));
            el.value = String(n);
            if (n !== now) run({ type: "ventureOps", kind: vkey, prices: { [id]: n / 100 } }, "已更新");
          }}
        />
        ％
      </span>
    </label>
  );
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
