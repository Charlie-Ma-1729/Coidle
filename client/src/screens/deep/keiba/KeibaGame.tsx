// 賽馬事業主畫面：整頁就是賽馬場園區。點跑道看轉播，點看台、攤位、停車場、廄舍裡的人、牧場裡的幼駒直接處理。
import { GameDate } from "../../../components/GameDate";
import { ordersOf, dayOfTick as dayAt } from "@coidle/shared";
import { useEffect, useRef, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { SPECS, dayOfTick, instanceName, isHostDay, keibaDay, keibaOf, keibaSiteOf, timeInfo, type GState, type PublicMallState, type VentureSpec } from "@coidle/shared";
import { money } from "../../../format";
import { colorOfCategory } from "../../../stage/adapter";
import { useVenueRace } from "../../keiba/venueRace";
import { setVTab, VTabs } from "../../../components/VTabs";
import type { GroundsScene, View } from "./GroundsScene";
import { groundsPlan, spotsOf, type AreaId, type Spot } from "./grounds";
import { KeibaHelp, keibaTutorial } from "./Help";
import { IssueCard } from "./Issue";
import { FarmPage, FoalRow, ParkPage, StablePage, StandPage, TrainerRow } from "./Rooms";
import { StallStreet } from "./StallStreet";
import { VenuePage } from "./VenuePage";
import { daysLeft, RoomWork } from "../../../components/RoomWork";

/** 場地各區對應的下單 slot（下單中要在標籤上看得到） */
const AREA_ORDERS: Partial<Record<AreaId, string[]>> = { track: ["a:course"], stand: ["a:stand"], stable: ["a:stable"], pasture: ["a:farm"], parking: ["a:parking", "a:shuttle"] };

/** 轉播和攤位街在底部列有自己的按鈕，打開是全畫面 */
const FULL: { id: AreaId; icon: string; label: string }[] = [
  { id: "track", icon: "📺", label: "轉播" },
  { id: "stalls", icon: "🍱", label: "攤位街" },
];

type Sel = { area: AreaId } | { spot: Spot } | { books: true } | { help: true };

export function KeibaGame(props: { s: PublicMallState; spec: Pick<VentureSpec, "kind" | "icon">; v: GState; vkey: string; onBack: () => void; children: ComponentChildren }) {
  const { s, v, vkey } = props;
  const spec = SPECS.keiba!;
  const site = keibaSiteOf(v)!;
  const [sel, setSel] = useState<Sel | null>(null);
  const [portrait, setPortrait] = useState(true);
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const [ready, setReady] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<GroundsScene | null>(null);
  const venue = useVenueRace(site.name);
  const [below, setBelow] = useState(0);
  const plan = groundsPlan(portrait);
  const spots = spotsOf(v, plan, s.tick);
  const clock = timeInfo(s.tick);
  const d = keibaOf(v);
  const day = dayOfTick(s.tick);
  const host_ = isHostDay(site.days, day);
  const net = v.last ? v.last.revenue - v.last.cost : 0;
  const crowd = Math.round(keibaDay(v, day).m.crowd || v.last?.m.crowd || 0);
  const seats = (v.assets.stand ?? 0) * 3000 + 3000;

  useEffect(() => {
    document.body.classList.add("no-scroll");
    const bar = document.querySelector<HTMLElement>(".gdock");
    const measure = () => setBelow(bar?.offsetHeight ?? 0);
    measure();
    const ro = bar && typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (bar) ro?.observe(bar);
    return () => {
      ro?.disconnect();
      document.body.classList.remove("no-scroll");
    };
  }, []);

  useEffect(() => {
    let dead = false;
    let ro: ResizeObserver | null = null;
    const el = host.current;
    if (el && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => el.clientWidth && setPortrait(el.clientWidth < el.clientHeight * 1.15));
      ro.observe(el);
    }
    void import("./GroundsScene")
      .then(async ({ GroundsScene }) => {
        if (dead || !host.current) return;
        const sc = await GroundsScene.create(host.current, setView);
        if (dead) return sc.destroy();
        scene.current = sc;
        setReady(true);
      })
      .catch(() => {
        // 沒有畫布（無 WebGL／測試環境）：熱區按鈕照常可用
      });
    return () => {
      dead = true;
      ro?.disconnect();
      scene.current?.destroy();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    scene.current?.setInput({
      plan,
      spots,
      minute: clock.hour * 60 + clock.minute,
      frame: venue.frame,
      workout: !host_,
      fill: host_ ? Math.min(1, Math.max(0.15, crowd / Math.max(1, seats))) : 0.04,
      stands: v.assets.stand ?? 0,
      screen: v.assets.screen ?? 0,
      horses: Math.round(v.last?.m.horses ?? 0),
      stables: v.assets.stable ?? 0,
      mares: v.assets.farm ?? 0,
      stalls: (d.shops ?? []).map((x) => ({ slot: x.slot, color: colorOfCategory(x.category), level: x.level })),
      parking: v.assets.parking ?? 0,
      shuttle: v.assets.shuttle ?? 0,
      issues: spots.filter((q) => q.issue).map((q) => ({ kind: q.issue!.kind, x: q.x, y: q.y })),
    });
  });

  const open = (next: Sel) => {
    if ("books" in next) setVTab(vkey, "sum");
    setSel(next);
  };
  const box = (x: number, y: number, w: number, h: number) => `left:${view.x + x * view.scale}px;top:${view.y + y * view.scale}px;width:${w * view.scale}px;height:${h * view.scale}px`;
  const ready_ = (d.foals ?? []).filter((f) => day >= f.ready).length;
  const trouble = spots.find((q) => q.issue);
  const quest = keibaTutorial(v);
  const todo = quest.find((q) => !q.done);
  const next = trouble ? { text: `${trouble.name}，去現場處理`, open: { spot: trouble } as Sel } : ready_ ? { text: `${ready_} 匹幼駒成長完成`, open: { area: "pasture" } as Sel } : todo ? { text: todo.todo, open: { area: todo.area } as Sel } : { text: host_ ? "今天開賽，看轉播" : "看賽程", open: { area: "track" } as Sel };
  const title = !sel ? "" : "help" in sel ? "說明" : "books" in sel ? "帳本" : "area" in sel ? plan.areas.find((a) => a.id === sel.area)!.name : sel.spot.kind === "issue" ? sel.spot.name : sel.spot.kind === "trainer" ? "練馬師" : sel.spot.kind === "recruit" ? "招募練馬師" : "幼駒";
  const page = { s, spec, v, vkey };

  const body = () => {
    if (!sel) return null;
    if ("help" in sel) return <KeibaHelp v={v} />;
    if ("books" in sel) return <VTabs vkey={vkey} tabs={[["sum", "📊 總覽"]]} bar={false}>{props.children}</VTabs>;
    if ("area" in sel) {
      if (sel.area === "track") return <VenuePage name={site.name} />;
      if (sel.area === "stand") return <StandPage {...page} />;
      if (sel.area === "stable") return <StablePage {...page} />;
      if (sel.area === "pasture") return <FarmPage {...page} />;
      if (sel.area === "stalls") return <StallStreet {...page} />;
      return <ParkPage {...page} />;
    }
    const spot = sel.spot;
    if (spot.kind === "issue") return <IssueCard {...page} id={Number(spot.id)} />;
    if (spot.kind === "foal") return <FoalRow {...page} id={Number(spot.id)} />;
    if (spot.kind === "recruit") return <StablePage {...page} />;
    const t = d.hired?.find((x) => x.id === spot.id);
    return t ? <TrainerRow {...page} t={t} /> : <p class="small dim">這位練馬師已經離開。</p>;
  };

  const full = !!sel && ("books" in sel || "help" in sel || ("area" in sel && FULL.some((x) => x.id === sel.area)));

  return (
    <div class={`tg tg-full${full ? " kv-on-full" : ""}`} style={below ? `bottom:${below}px` : undefined}>
      <header class="tg-top">
        <button type="button" class="btn btn-sm btn-ghost" onClick={props.onBack} aria-label="回集團首頁">
          ←
        </button>
        <div class="tg-name">
          <b>
            {spec.icon} {instanceName(spec, vkey, v)}
          </b>
          <small class="dim">{host_ ? `今天開賽・預估 ${crowd.toLocaleString()} 人` : "今天沒有開賽"}</small>
        </div>
        <div class="tg-money">
          <b>{money(v.cash ?? s.funds)}</b>
          <small class={net >= 0 ? "tg-up" : "tg-down"}>
            昨天 {net >= 0 ? "+" : ""}
            {money(net)}
          </small>
        </div>
        <GameDate s={s} />
      </header>
      {ordersOf(v).length > 0 && (
        <div class="vg-orders">
          {ordersOf(v).map((o, i) => (
            <span key={i}>
              🚧 {o.label}
              {o.n > 1 ? ` ×${o.n}` : ""}　剩 {Math.max(1, o.due - dayAt(s.tick))} 天
            </span>
          ))}
        </div>
      )}

      <div class="tg-stage">
        <div class="tg-canvas" ref={host} />
        {plan.areas.map((a) => {
          const left = daysLeft(v, AREA_ORDERS[a.id], dayAt(s.tick));
          return (
            <button key={a.id} type="button" class="tg-room" style={box(a.x, a.y, a.w, a.h)} onClick={() => open({ area: a.id })}>
              <span>
                {a.name}
                {left !== null ? <>　<RoomWork left={left} /></> : ""}
              </span>
            </button>
          );
        })}
        {spots.map((p) => (
          <button key={p.key} type="button" class="tg-actor" style={box(p.x - 14, p.y - 24, 28, 30)} aria-label={`${p.name}`} onClick={() => open({ spot: p })}>
            <span>{p.issue ? "處理" : p.name}</span>
          </button>
        ))}
      </div>

      <div class="tg-bottom">
        <button type="button" class="tg-next" onClick={() => open(next.open)}>
          <span class="tg-next-tag">{!trouble && !ready_ && todo ? `新手 ${quest.indexOf(todo) + 1}/${quest.length}` : "下一步"}</span>
          <b>{next.text}</b>
          <span aria-hidden="true">›</span>
        </button>
        <nav class="tg-dock">
          {FULL.map((x) => (
            <button key={x.id} type="button" class={sel && "area" in sel && sel.area === x.id ? "on" : ""} onClick={() => open({ area: x.id })}>
              <span aria-hidden="true">{x.icon}</span>
              {x.label}
            </button>
          ))}
          <button type="button" class={sel && "books" in sel ? "on" : ""} onClick={() => open({ books: true })}>
            <span aria-hidden="true">📒</span>帳本{v.event && <i>1</i>}
          </button>
          <button type="button" class={sel && "help" in sel ? "on" : ""} onClick={() => open({ help: true })}>
            <span aria-hidden="true">❓</span>說明
          </button>
        </nav>
      </div>

      {sel && (
        <div class={`tg-panel${full ? " kv-full" : ""}`} role="dialog" aria-label={title}>
          <header>
            <h2>{title}</h2>
            <button type="button" class="icon-btn" onClick={() => setSel(null)} aria-label="關閉">
              ✕
            </button>
          </header>
          <div class={`tg-panel-body${sel && "area" in sel && sel.area === "stalls" ? " kv-bare" : ""}`}>{body()}</div>
        </div>
      )}
    </div>
  );
}
