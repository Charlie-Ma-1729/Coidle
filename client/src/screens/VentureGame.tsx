// 事業的整頁畫面：場景是主畫面，功能分在底部列；上面是現金與收支，下面一條「下一步」。
// 藝人事務所有自己的版本（deep/talent/TalentGame）；其他事業共用這一個。
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useState } from "preact/hooks";
import { dayOfTick, keibaSiteOf, ordersOf, type GState, type PublicMallState, type VentureSpec } from "@coidle/shared";
import { money } from "../format";
import { VENTURE_TABS, VTabs, setVTab, vtabOf } from "../components/VTabs";
import { nextOf } from "./ventureGuide";
import { KeibaGame } from "./deep/keiba/KeibaGame";
import { CutawayView } from "./cutaway/CutawayView";
import { CUTAWAYS } from "./cutaway/rooms";

type GameProps = { s: PublicMallState; spec: Pick<VentureSpec, "kind" | "icon">; v: GState; vkey: string; onBack: () => void; title: string; children: ComponentChildren };

/** 賽馬場蓋好之後是自己的園區主畫面，其他事業共用下面這一個 */
export function VentureGame(props: GameProps) {
  const built = props.spec.kind === "keiba" && !!keibaSiteOf(props.v) && (props.v.assets.course ?? 0) > 0;
  return built ? <KeibaGame {...props} /> : <SharedGame {...props} />;
}

function SharedGame(props: GameProps) {
  const { s, spec, v, vkey } = props;
  // 有房間剖面的事業：第一頁是「館內」，原本的街景排第二
  const cutaway = !!CUTAWAYS[spec.kind] && spec.kind !== "keiba";
  const tabs: [string, string][] = cutaway ? [["home", "🏠 館內"], ...VENTURE_TABS[spec.kind]!] : VENTURE_TABS[spec.kind]!;
  const cur = vtabOf(vkey, tabs);
  const scene = tabs[0]![0];
  const next = nextOf(spec.kind, v, scene);
  const net = v.last ? v.last.revenue - v.last.cost : 0;
  const [below, setBelow] = useState(0);
  // 進事業一律先看場景
  useLayoutEffect(() => setVTab(vkey, scene), [vkey]);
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

  return (
    <div class="tg tg-full" style={below ? `bottom:${below}px` : undefined}>
      <header class="tg-top">
        <button type="button" class="btn btn-sm btn-ghost" onClick={props.onBack} aria-label="回集團首頁">
          ←
        </button>
        <div class="tg-name">
          <b>
            {spec.icon} {props.title}
          </b>
        </div>
        <div class="tg-money">
          <b>{money(v.cash ?? s.funds)}</b>
          <small class={net >= 0 ? "tg-up" : "tg-down"}>
            昨天 {net >= 0 ? "+" : ""}
            {money(net)}
          </small>
        </div>
      </header>

      <div class={`vg-body${["home", "map", "room", "geo"].includes(cur) && !(cur === "map" && spec.kind === "keiba") ? " vg-scene" : ""}`} key={cur}>
        {cur === "home" && <CutawayView s={s} kind={spec.kind} v={v} onOpen={(t) => setVTab(vkey, t)} />}
        {ordersOf(v).length > 0 && (
          <div class="vg-orders">
            {ordersOf(v).map((o, i) => (
              <span key={i}>
                🚧 {o.label}{o.n > 1 ? ` ×${o.n}` : ""}　剩 {Math.max(1, o.due - dayOfTick(s.tick))} 天
              </span>
            ))}
          </div>
        )}
        <VTabs vkey={vkey} tabs={tabs} bar={false}>
          {props.children}
        </VTabs>
      </div>

      <div class="tg-bottom">
        <button type="button" class={`tg-next${next.urgent ? " urgent" : ""}`} onClick={() => setVTab(vkey, next.tab)}>
          <span class="tg-next-tag">{next.tag}</span>
          <b>{next.text}</b>
          <span aria-hidden="true">›</span>
        </button>
        <nav class="tg-dock vg-dock">
          {tabs.map(([id, label]) => {
            const [icon, ...name] = label.split(" ");
            return (
              <button key={id} type="button" class={cur === id ? "on" : ""} aria-pressed={cur === id} onClick={() => setVTab(vkey, id)}>
                <span aria-hidden="true">{icon}</span>
                {name.join(" ")}
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
