// 事業的整頁畫面：場景是主畫面，功能分在底部列；上面是現金與收支，下面一條「下一步」。
// 藝人事務所有自己的版本（deep/talent/TalentGame）；其他事業共用這一個。
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useState } from "preact/hooks";
import { dayOfTick, issueById, keibaSiteOf, ordersOf, type GState, type PublicMallState, type VentureSpec } from "@coidle/shared";
import { money } from "../format";
import { VENTURE_TABS, VTabs, setVTab, vtabOf } from "../components/VTabs";
import { nextOf } from "./ventureGuide";
import { VentureHelp } from "./VentureHelp";
import { VentureIssueCard } from "./VentureIssueCard";
import { KeibaGame } from "./deep/keiba/KeibaGame";
import { CutawayView } from "./cutaway/CutawayView";
import { CUTAWAYS } from "./cutaway/rooms";

type GameProps = { s: PublicMallState; spec: Pick<VentureSpec, "kind" | "icon">; v: GState; vkey: string; onBack: () => void; title: string; children: ComponentChildren };

/** 賽馬場蓋好之後是自己的園區主畫面，其他事業共用下面這一個 */
export function VentureGame(props: GameProps) {
  const built = props.spec.kind === "keiba" && !!keibaSiteOf(props.v) && (props.v.assets.course ?? 0) > 0;
  return built ? <KeibaGame {...props} /> : <SharedGame {...props} />;
}

/** 已經換成新版主畫面的事業（分批開） */
export const REVAMPED = new Set<string>(["food", "pharma", "tech", "finance", "staffing", "logistics", "ads", "energy", "rail", "estate", "hotel"]);

/** 下面功能列最多五個：場景、兩個最常用的分頁、「帳本」（其餘分頁收在裡面）、說明 */
export const DOCK_MAIN: Record<string, string[]> = {
  food: ["sales", "brand"],
  pharma: ["market", "rnd"],
  tech: ["ops", "data"],
  finance: ["card", "ins"],
  staffing: ["ops"],
  logistics: ["board", "fleet"],
  ads: ["sched", "report"],
  energy: ["ops", "report"],
  rail: ["ops", "map"],
  estate: ["lots", "map"],
  hotel: ["revenue", "ops"],
};

export function dockOf(kind: string, tabs: [string, string][]): { dock: [string, string][]; books: [string, string][] } {
  const scene = tabs[0]!;
  const main = DOCK_MAIN[kind];
  if (!main) return { dock: tabs, books: [] };
  const pick = main.map((id) => tabs.find((t) => t[0] === id)!);
  const books = tabs.filter((t) => t !== scene && t[0] !== "help" && !main.includes(t[0]));
  return { dock: [scene, ...pick, ["books", "📒 帳本"], ["help", "❓ 說明"]], books };
}

function SharedGame(props: GameProps) {
  const { s, spec, v, vkey } = props;
  // 有房間剖面的事業：第一頁是「館內」，原本的街景排第二
  const cutaway = !!CUTAWAYS[spec.kind] && spec.kind !== "keiba";
  const fresh = REVAMPED.has(spec.kind);
  const base: [string, string][] = cutaway ? [["home", fresh ? "🗺️ 園區" : "🏠 館內"], ...VENTURE_TABS[spec.kind]!] : VENTURE_TABS[spec.kind]!;
  const tabs: [string, string][] = fresh ? [...base, ["help", "❓ 說明"]] : base;
  // 跳出來的面板：房間（某個分頁）或現場狀況
  const [pop, setPop] = useState<{ tab: string; name: string } | { issue: string } | null>(null);
  const issues = fresh ? (v.issues ?? []).map((q) => issueById(spec.kind, q.id)).filter((q) => !!q) : [];
  const cur = vtabOf(vkey, tabs);
  const { dock, books } = dockOf(spec.kind, tabs);
  const inBooks = books.some((t) => t[0] === cur);
  const scene = tabs[0]![0];
  const trouble = issues[0];
  const next = trouble ? { text: `${trouble.title}，去處理`, tab: scene, tag: "下一步", urgent: true, issue: trouble.id } : { ...nextOf(spec.kind, v, scene), issue: undefined };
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
        {cur === "home" && <CutawayView s={s} kind={spec.kind} v={v} onOpen={(t, name) => (fresh ? setPop({ tab: t, name }) : setVTab(vkey, t))} issues={issues} onIssue={(id) => setPop({ issue: id })} />}
        {cur === scene && !cutaway && issues.length > 0 && (
          <div class="vg-issues">
            {issues.map((q) => (
              <button key={q.id} type="button" onClick={() => setPop({ issue: q.id })}>
                ❗ {q.title}
              </button>
            ))}
          </div>
        )}
        {cur === "help" && <VentureHelp kind={spec.kind} v={v} />}
        {inBooks && (
          <div class="vg-books" role="tablist">
            {books.map(([id, label]) => (
              <button key={id} type="button" role="tab" class={cur === id ? "on" : ""} aria-selected={cur === id} onClick={() => setVTab(vkey, id)}>
                {label}
              </button>
            ))}
          </div>
        )}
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
        <button type="button" class={`tg-next${next.urgent ? " urgent" : ""}`} onClick={() => (next.issue ? setPop({ issue: next.issue }) : setVTab(vkey, next.tab))}>
          <span class="tg-next-tag">{next.tag}</span>
          <b>{next.text}</b>
          <span aria-hidden="true">›</span>
        </button>
        <nav class="tg-dock vg-dock">
          {dock.map(([id, label]) => {
            const [icon, ...name] = label.split(" ");
            const on = id === "books" ? inBooks : cur === id;
            return (
              <button key={id} type="button" class={on ? "on" : ""} aria-pressed={on} onClick={() => setVTab(vkey, id === "books" ? (inBooks ? cur : books[0]![0]) : id)}>
                <span aria-hidden="true">{icon}</span>
                {name.join(" ")}
              </button>
            );
          })}
        </nav>
      </div>

      {pop && (
        <div class="tg-panel" role="dialog" aria-label={"issue" in pop ? (issueById(spec.kind, pop.issue)?.title ?? "現場狀況") : pop.name}>
          <header>
            <h2>{"issue" in pop ? (issueById(spec.kind, pop.issue)?.title ?? "現場狀況") : pop.name}</h2>
            <button type="button" class="icon-btn" onClick={() => setPop(null)} aria-label="關閉">
              ✕
            </button>
          </header>
          <div class="tg-panel-body">
            {"issue" in pop ? (
              <VentureIssueCard kind={spec.kind} v={v} vkey={vkey} id={pop.issue} />
            ) : (
              <VTabs vkey={vkey} tabs={[[pop.tab, pop.name]]} bar={false}>
                {props.children}
              </VTabs>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
