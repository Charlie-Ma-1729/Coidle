// 藝人事務所主畫面：整頁就是場景。點房間或藝人跳出和它有關的面板；上面是現金與收支、下面一條「下一步」和功能列。
import { GameDate } from "../../../components/GameDate";
import { OwnStores } from "../../../components/OwnStores";
import { dayOfTick, instanceName, ordersOf, artistsOf, lessonBusy, rosterMax, roomsOf, studioBusy, studiosOf, talentOf, ROOM_SLOTS, STUDIO_SLOTS, timeInfo, SPECS, SPECIALTY_NAME, type GState, type PublicMallState } from "@coidle/shared";
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { money } from "../../../format";
import { talentById } from "../../../../../shared/src/game/talent/pool";
import type { OfficeScene, View } from "./OfficeScene";
import { daysLeft, RoomWork } from "../../../components/RoomWork";
import { ROOM_NAME, actorsOf, nextStep, planOf, tutorialOf, type RoomId } from "./office";

export type Tab = "people" | "jobs" | "tender" | "run" | "books" | "help";
export type Sel = { kind: "room"; room: RoomId } | { kind: "artist"; id: string } | { kind: "dock"; tab: Tab };

const DOCK: { tab: Tab; icon: string; label: string }[] = [
  { tab: "people", icon: "🌟", label: "藝人" },
  { tab: "jobs", icon: "📋", label: "案子" },
  { tab: "tender", icon: "📑", label: "標案" },
  { tab: "run", icon: "🛠️", label: "經營" },
  { tab: "books", icon: "📒", label: "帳本" },
  { tab: "help", icon: "❓", label: "說明" },
];

export function TalentGame(props: { s: PublicMallState; v: GState; vkey: string; onBack?: () => void; render: (sel: Sel, go: (s: Sel) => void) => ComponentChildren }) {
  const { s, v, vkey } = props;
  const [sel, setSel] = useState<Sel | null>(null);
  const [portrait, setPortrait] = useState(true);
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const [ready, setReady] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<OfficeScene | null>(null);

  const day = dayOfTick(s.tick);
  const clock = timeInfo(s.tick);
  const t = talentOf(v);
  const plan = planOf(portrait);
  const actors = actorsOf(v, plan, day);
  const next = nextStep(v, day);
  const quest = tutorialOf(v);
  const done = quest.filter((q) => q.done).length;
  const last = v.last;
  const net = last ? last.revenue - last.cost : 0;

  // 整頁時不讓底下的頁面捲動
  useEffect(() => {
    if (!props.onBack) return;
    document.body.classList.add("no-scroll");
    return () => document.body.classList.remove("no-scroll");
  }, []);

  // 下面那列（社群／世界／待辦）高度會因徽章、手機底部安全區而不同：量出來讓開
  const [below, setBelow] = useState(0);
  useEffect(() => {
    const bar = props.onBack ? document.querySelector<HTMLElement>(".gdock") : null;
    if (!bar) return;
    const measure = () => setBelow(bar.offsetHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(bar);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let dead = false;
    let ro: ResizeObserver | null = null;
    const el = host.current;
    if (el && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => el.clientWidth && setPortrait(el.clientWidth < el.clientHeight * 1.15));
      ro.observe(el);
    }
    void import("./OfficeScene")
      .then(async ({ OfficeScene }) => {
        if (dead || !host.current) return;
        const sc = await OfficeScene.create(host.current, setView);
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
    scene.current?.setInput({ plan, actors, minute: clock.hour * 60 + clock.minute, rooms: roomsOf(v), studios: studiosOf(v), locked: !t.area, offers: (t.offers ?? []).length, cands: t.cands?.length ?? 0 });
  });

  const open = (o: { room: RoomId } | { artist: string }) => setSel("room" in o ? { kind: "room", room: o.room } : { kind: "artist", id: o.artist });
  const box = (x: number, y: number, w: number, h: number) => `left:${view.x + x * view.scale}px;top:${view.y + y * view.scale}px;width:${w * view.scale}px;height:${h * view.scale}px`;
  const title = !sel ? "" : sel.kind === "room" ? ROOM_NAME[sel.room] : sel.kind === "artist" ? (talentById(sel.id)?.name ?? "藝人") : DOCK.find((d) => d.tab === sel.tab)!.label;
  const badge = (tab: Tab) => (tab === "jobs" ? (t.offers ?? []).length : tab === "people" ? actors.filter((a) => a.mark === "contract").length : tab === "books" && v.event ? 1 : 0);

  return (
    <div class={`tg${props.onBack ? " tg-full" : ""}`} style={below ? `bottom:${below}px` : undefined}>
      <header class="tg-top">
        {props.onBack && (
          <button type="button" class="btn btn-sm btn-ghost" onClick={props.onBack} aria-label="回集團首頁">
            ←
          </button>
        )}
        <div class="tg-name">
          <b>{instanceName(SPECS.talent!, vkey, v)}</b>
          <small class="dim">{t.area ? `專攻 ${SPECIALTY_NAME[t.area]}` : "尚未選專攻"}</small>
          <small class="tg-cap">
            藝人 {artistsOf(v).length}／{rosterMax(v)}・上課 {lessonBusy(artistsOf(v))}／{roomsOf(v) * ROOM_SLOTS}・錄音 {studioBusy(artistsOf(v))}／{studiosOf(v) * STUDIO_SLOTS}
          </small>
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
      <OwnStores venture={vkey} />
      {ordersOf(v).length > 0 && (
        <div class="vg-orders">
          {ordersOf(v).map((o, i) => (
            <span key={i}>
              🚧 {o.label}
              {o.n > 1 ? ` ×${o.n}` : ""}　剩 {Math.max(1, o.due - day)} 天
            </span>
          ))}
        </div>
      )}

      <div class="tg-stage">
        <div class="tg-canvas" ref={host} />
        {plan.rooms.map((r) => {
          const left = daysLeft(v, r.id === "practice" ? ["a:rehearsal"] : r.id === "studio" ? ["a:studio"] : undefined, day);
          return (
            <button key={r.id} type="button" class="tg-room" style={box(r.x, r.y, r.w, r.h)} onClick={() => open({ room: r.id })}>
              <span>
                {!t.area && r.id !== "desk" && r.id !== "office" ? "🔒 " : ""}
                {ROOM_NAME[r.id]}
                {left !== null ? <>　<RoomWork left={left} /></> : ""}
              </span>
            </button>
          );
        })}
        {actors.map((a) => (
          <button key={a.id} type="button" class="tg-actor" style={box(a.x - 9, a.y - 30, 18, 34)} aria-label={a.name} onClick={() => open({ artist: a.id })}>
            {actors.filter((x) => x.room === a.room).length <= 4 && <span>{a.name}</span>}
          </button>
        ))}
      </div>

      <div class="tg-bottom">
        <button type="button" class={`tg-next${next.urgent ? " urgent" : ""}`} onClick={() => open(next.open)}>
          <span class="tg-next-tag">{done < quest.length ? `新手 ${done + 1}/${quest.length}` : "下一步"}</span>
          <b>{next.text}</b>
          <span aria-hidden="true">›</span>
        </button>
        <nav class="tg-dock">
          {DOCK.map((d) => (
            <button key={d.tab} type="button" class={sel?.kind === "dock" && sel.tab === d.tab ? "on" : ""} onClick={() => setSel({ kind: "dock", tab: d.tab })}>
              <span aria-hidden="true">{d.icon}</span>
              {d.label}
              {badge(d.tab) > 0 && <i>{badge(d.tab)}</i>}
            </button>
          ))}
        </nav>
      </div>

      {sel && (
        <div class="tg-panel" role="dialog" aria-label={title}>
          <header>
            <h2>{title}</h2>
            <button type="button" class="icon-btn" onClick={() => setSel(null)} aria-label="關閉">
              ✕
            </button>
          </header>
          <div class="tg-panel-body">{props.render(sel, setSel)}</div>
        </div>
      )}
    </div>
  );
}
