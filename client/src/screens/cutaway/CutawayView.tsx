// 房間剖面主畫面：Pixi 場景＋每個房間一個可點的熱區。點房間打開它的分頁。
import { dayOfTick, isHostDay, keibaSiteOf, timeInfo, type GState, type PublicMallState, type VentureIssue } from "@coidle/shared";
import { daysLeft, RoomWork } from "../../components/RoomWork";
import { useVenueRace } from "../keiba/venueRace";
import { useEffect, useRef, useState } from "preact/hooks";
import type { CutawayScene, View } from "./CutawayScene";
import { CUTAWAYS, planFor } from "./rooms";

export function CutawayView({ s, kind, v, onOpen, issues = [], onIssue, alerts = [] }: { alerts?: string[]; s: PublicMallState; kind: string; v: GState; onOpen: (tab: string, name: string) => void; issues?: VentureIssue[]; onIssue?: (id: string) => void }) {
  const [portrait, setPortrait] = useState(true);
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const [ready, setReady] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<CutawayScene | null>(null);
  const plan = planFor(kind, v, portrait);
  const clock = timeInfo(s.tick);
  const site = kind === "keiba" ? keibaSiteOf(v) : undefined;
  const venue = useVenueRace(site && (v.assets.course ?? 0) > 0 ? site.name : null);
  const race = site ? { frame: venue.frame, workout: !isHostDay(site.days, dayOfTick(s.tick)) } : undefined;

  useEffect(() => {
    let dead = false;
    let ro: ResizeObserver | null = null;
    const el = host.current;
    if (el && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => el.clientWidth && setPortrait(el.clientWidth < el.clientHeight * 1.15));
      ro.observe(el);
    }
    void import("./CutawayScene")
      .then(async ({ CutawayScene }) => {
        if (dead || !host.current) return;
        const sc = await CutawayScene.create(host.current, setView);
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
    if (ready) scene.current?.setInput({ plan, minute: clock.hour * 60 + clock.minute, sign: CUTAWAYS[kind]!.sign, race });
  });

  return (
    <div class="tg-stage">
      <div class="tg-canvas" ref={host} />
      {plan.rooms.map((r) => {
        const left = daysLeft(v, r.def.orders, dayOfTick(s.tick));
        return (
        <button key={r.def.name} type="button" class="tg-room" style={`left:${view.x + r.x * view.scale}px;top:${view.y + r.y * view.scale}px;width:${r.w * view.scale}px;height:${r.h * view.scale}px`} onClick={() => onOpen(r.n > 0 ? r.def.tab : (r.def.buildTab ?? r.def.tab), r.def.name)}>
          <span>
            {r.def.name}
            {r.def.count && r.n > 0 ? ` ×${r.n}` : ""}
            {r.def.count && r.n <= 0 && left === null ? <>　<span class="tg-room-add">＋建置</span></> : ""}
            {left !== null ? <>　<RoomWork left={left} word={r.def.word} /></> : ""}
            {alerts.includes(r.def.tab) ? " ❗" : ""}
          </span>
        </button>
        );
      })}
      {issues.map((q, i) => {
        const roomOf = (x: VentureIssue) => plan.rooms.find((r) => r.def.theme === x.room) ?? plan.rooms[0]!;
        const room = roomOf(q);
        // 同一間房有好幾件時左右排開
        const same = issues.filter((x) => roomOf(x) === room).length;
        const at = issues.slice(0, i).filter((x) => roomOf(x) === room).length;
        return (
          <button key={q.id} type="button" class="vg-bang" style={`left:${view.x + (room.x + room.w / 2) * view.scale + (at - (same - 1) / 2) * 34}px;top:${view.y + (room.y + room.h / 2) * view.scale}px`} aria-label={q.title} onClick={() => onIssue?.(q.id)}>
            !
          </button>
        );
      })}
    </div>
  );
}
