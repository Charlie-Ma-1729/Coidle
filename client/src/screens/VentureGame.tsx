// 事業的整頁畫面：場景是主畫面，功能分在底部列；上面是現金與收支，下面一條「下一步」。
// 藝人事務所有自己的版本（deep/talent/TalentGame）；其他事業共用這一個。
import { GameDate } from "../components/GameDate";
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useState } from "preact/hooks";
import { dayOfTick, TENDER_KINDS, issueById, keibaSiteOf, ordersOf, type GState, type PublicMallState, type VentureSpec } from "@coidle/shared";
import { money } from "../format";
import { VENTURE_TABS, VTabs, setVTab, vtabOf } from "../components/VTabs";
import { nextOf } from "./ventureGuide";
import { VentureHelp } from "./VentureHelp";
import { VentureIssueCard } from "./VentureIssueCard";
import { OwnStores } from "../components/OwnStores";
import { StationBuildPanel } from "../components/StationBuildPanel";
import { Sheet } from "../components/ui";
import { KeibaGame } from "./deep/keiba/KeibaGame";
import { CutawayView } from "./cutaway/CutawayView";
import { CUTAWAYS } from "./cutaway/rooms";
import { RoomPanel, opsAlerts, policyTabOf } from "./ops/OpsBoard";

type GameProps = { s: PublicMallState; spec: Pick<VentureSpec, "kind" | "icon">; v: GState; vkey: string; onBack: () => void; title: string; children: ComponentChildren };

/** 賽馬場蓋好之後是自己的園區主畫面，其他事業共用下面這一個 */
export function VentureGame(props: GameProps) {
  const built = props.spec.kind === "keiba" && !!keibaSiteOf(props.v) && (props.v.assets.course ?? 0) > 0;
  return built ? <KeibaGame {...props} /> : <SharedGame {...props} />;
}

/** 已經換成新版主畫面的事業（分批開） */
export const REVAMPED = new Set<string>(["food", "pharma", "tech", "finance", "staffing", "logistics", "ads", "energy", "rail", "estate", "hotel"]);

/** 地圖類事業下面最常用的兩個分頁；其餘收進「帳本」。
    園區類事業不用：場景裡的店面就是按鈕，下面只有帳本和說明 */
export const DOCK_MAIN: Record<string, string[]> = {
  logistics: ["board", "fleet", "policy"],
  ads: ["sched", "report", "policy"],
  energy: ["ops", "report", "policy"],
  rail: ["ops", "map", "policy"],
  estate: ["lots", "renew", "map", "policy"],
  hotel: ["revenue", "ops", "policy"],
};

/** 場景裡點得到的東西，下面不再放一次 */
export function dockOf(kind: string, tabs: [string, string][]): { dock: [string, string][]; books: [string, string][] } {
  const pick = (DOCK_MAIN[kind] ?? []).map((id) => tabs.find((t) => t[0] === id)!);
  const rooms = CUTAWAYS[kind]?.rooms.map((r) => r.tab);
  const tender = tabs.filter((t) => t[0] === "tender");
  const books = tabs.filter((t) => !tender.includes(t) && (rooms ? !rooms.includes(t[0]) : t !== tabs[0] && !pick.includes(t)));
  return { dock: [...pick, ...tender, ["books", "📒 帳本"], ["help", "❓ 說明"]], books };
}

type Pop = { tab: string; name: string; full?: boolean; books?: boolean } | { issue: string } | null;

function SharedGame(props: GameProps) {
  const { s, spec, v, vkey } = props;
  const fresh = REVAMPED.has(spec.kind);
  const cutaway = fresh && !!CUTAWAYS[spec.kind];
  const tabs: [string, string][] = fresh && (TENDER_KINDS as string[]).includes(spec.kind) ? [...VENTURE_TABS[spec.kind]!, ["tender", "📑 標案"]] : VENTURE_TABS[spec.kind]!;
  const [pop, setPop] = useState<Pop>(null);
  const [loc, setLoc] = useState<string | null>(null);
  const alerts = opsAlerts(vkey, v);
  const [opening, setOpening] = useState(false);
  const issues = fresh ? (v.issues ?? []).map((q) => issueById(spec.kind, q.id)).filter((q) => !!q) : [];
  const { dock, books } = fresh ? dockOf(spec.kind, tabs) : { dock: tabs, books: [] };
  // 新版場景一直在原地，其他內容疊在上面；舊版（賽馬還沒蓋場地）照舊換頁
  const scene = tabs[0]![0];
  const cur = fresh ? scene : vtabOf(vkey, tabs);
  const nameOf = (id: string) => tabs.find((t) => t[0] === id)?.[1] ?? "";
  const open = (id: string) => {
    setLoc(null);
    if (!fresh) return setVTab(vkey, id);
    if (id === "help") return setPop({ tab: id, name: "❓ 說明", full: true });
    if (id === "books" || books.some((t) => t[0] === id)) {
      const tab = id === "books" ? books[0]![0] : id;
      return setPop({ tab, name: "📒 帳本", full: true, books: true });
    }
    if (!cutaway && id === scene) return setPop(null);
    setPop({ tab: id, name: nameOf(id), full: !CUTAWAYS[spec.kind]?.rooms.some((r) => r.tab === id) || !cutaway });
  };
  const trouble = issues[0];
  const next = trouble ? { text: `${trouble.title}，去處理`, tab: scene, tag: "下一步", urgent: true, issue: trouble.id } : { ...nextOf(spec.kind, v, scene, dayOfTick(s.tick)), issue: undefined };
  const full = !!pop && "tab" in pop && !!pop.full;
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
    <div class={`tg tg-full${full ? " kv-on-full" : ""}`} style={below ? `bottom:${below}px` : undefined}>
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
        <GameDate s={s} />
      </header>
      <OwnStores venture={vkey} />
      {spec.kind === "rail" && (
        <button type="button" class="own-stores-open rail-open" onClick={() => setOpening(true)}>
          🛤 開拓新路線
        </button>
      )}
      {opening && (
        <Sheet title="開拓新路線" onClose={() => setOpening(false)}>
          <StationBuildPanel />
        </Sheet>
      )}

      <div class={`vg-body${cutaway || ["map", "geo"].includes(cur) && spec.kind !== "keiba" ? " vg-scene" : ""}`} key={cur}>
        {cutaway && <CutawayView s={s} kind={spec.kind} v={v} alerts={alerts} onOpen={(t, name) => (setLoc(null), setPop({ tab: t, name }))} issues={issues} onIssue={(id) => setPop({ issue: id })} />}
        {!cutaway && issues.length > 0 && (
          <div class="vg-issues">
            {issues.map((q) => (
              <button key={q.id} type="button" onClick={() => setPop({ issue: q.id })}>
                ❗ {q.title}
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
        {!cutaway && (
          <VTabs vkey={vkey} tabs={fresh ? [tabs[0]!] : tabs} bar={false}>
            {props.children}
          </VTabs>
        )}
      </div>

      <div class="tg-bottom">
        <button type="button" class={`tg-next${next.urgent ? " urgent" : ""}`} onClick={() => (next.issue ? setPop({ issue: next.issue }) : open(next.tab))}>
          <span class="tg-next-tag">{next.tag}</span>
          <b>{next.text}</b>
          <span aria-hidden="true">›</span>
        </button>
        <nav class="tg-dock vg-dock">
          {dock.map(([id, label]) => {
            const [icon, ...name] = label.split(" ");
            const on = !fresh ? cur === id : !!pop && "tab" in pop && (id === "books" ? !!pop.books : pop.tab === id);
            return (
              <button key={id} type="button" class={on ? "on" : ""} aria-pressed={on} onClick={() => (on && fresh ? setPop(null) : open(id))}>
                <span aria-hidden="true">{icon}</span>
                {name.join(" ")}
                {alerts.includes(id) ? " ❗" : ""}
              </button>
            );
          })}
        </nav>
      </div>

      {pop && (
        <div class={`tg-panel${full ? " kv-full" : ""}`} role="dialog" aria-label={"issue" in pop ? (issueById(spec.kind, pop.issue)?.title ?? "現場狀況") : pop.name}>
          <header>
            <h2>{"issue" in pop ? (issueById(spec.kind, pop.issue)?.title ?? "現場狀況") : pop.name}</h2>
            <button type="button" class="icon-btn" onClick={() => setPop(null)} aria-label="關閉">
              ✕
            </button>
          </header>
          <div class="tg-panel-body">
            {"issue" in pop ? (
              <VentureIssueCard kind={spec.kind} v={v} vkey={vkey} id={pop.issue} onNext={(id) => setPop({ issue: id })} />
            ) : pop.tab === "help" ? (
              <VentureHelp kind={spec.kind} v={v} />
            ) : (
              <>
                {pop.books && books.length > 1 && (
                  <div class="vg-books" role="tablist">
                    {books.map(([id, label]) => (
                      <button key={id} type="button" role="tab" class={pop.tab === id ? "on" : ""} aria-selected={pop.tab === id} onClick={() => setPop({ ...pop, tab: id })}>
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                <RoomPanel key={pop.tab} s={s} v={v} vkey={vkey} tab={pop.tab} sel={loc} onSel={setLoc} onGoto={(t, id) => (setLoc(id), setPop({ tab: t, name: nameOf(t), full: true }))}>
                  <VTabs vkey={vkey} tabs={[[pop.tab, pop.name]]} bar={false}>
                    {props.children}
                  </VTabs>
                </RoomPanel>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
