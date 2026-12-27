// 營運看板（docs/reality-overhaul-plan.md §12）：集團負責人看各據點、裁決偶爾冒出來的事、知道何時忙。
import { useEffect, useRef, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { createPortal } from "preact/compat";
import { PlacesContext, type Places } from "../../ui/camera";
import { Application, Graphics, Text } from "pixi.js";
import { VENTURE_LINKS, LINK_CAP, linksFor, linkCtx, AGENCY, AGENCY_BRANDS, AGENCY_LEVEL_NAME, agencySignBlocker, agencyTarget, brandById, type AgencyLevel, type AgencyState, OPS_CALENDAR, OPS_EVENT_BY_ID, busyOf, dayOfTick, healthOf, opsCost, opsLocations, calendarDay, vScale, type OpsVenture, type PublicMallState } from "@coidle/shared";
import { Btn, Card, Chip } from "../../components/ui";
import { money } from "../../format";
import { run } from "../../store";
import { lifeBegin, lifeEnd, retireApp } from "../../ui/pixiLife";
import { H, W, drawFacade, drawPlace, drawTown } from "./opsDraw";

type V = OpsVenture & { last?: { revenue: number; cost: number } };

const KIND_NAME: Record<string, string> = { talent: "藝人事務所", rail: "私鐵", ads: "廣告媒體", staffing: "人力派遣", tech: "科技", estate: "不動產", logistics: "物流" };

/** 全景裡第 i 個據點的左下角（一排 5 個、不滿一排置中） */
const slot = (i: number, n: number): { x: number; y: number } => {
  const row = Math.floor(i / 5);
  const inRow = Math.min(5, n - row * 5);
  const top = n <= 5 ? 140 : 82;
  return { x: (W - (inRow * 70 - 12)) / 2 + (i % 5) * 70, y: top + row * 92 };
};

export function OpsScene({ v, kind, sel, month, onPick, fill }: { v: V; kind: string; sel: string | null; month: number; onPick: (id: string) => void; fill?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const live = useRef({ v, kind, sel, month });
  live.current = { v, kind, sel, month };

  useEffect(() => {
    let gone = false;
    let app: Application | null = null;
    lifeBegin();
    const a = new Application();
    void a
      .init({ width: W * 2, height: H * 2, background: 0x1b2238, antialias: false })
      .then(() => {
        if (gone) {
          lifeEnd(a);
          retireApp(a, true, { children: true });
          return;
        }
        app = a;
        lifeEnd(a);
        a.canvas.style.width = "100%";
        a.canvas.style.display = "block";
        a.canvas.style.imageRendering = "pixelated";
        if (fill) a.canvas.style.height = "100%";
        host.current?.appendChild(a.canvas);
        a.stage.scale.set(2);
        const g = new Graphics();
        a.stage.addChild(g);
        const labels: Text[] = [];
        let t = 0;
        a.ticker.add((tk) => {
          t += tk.deltaMS / 1000;
          const { v, kind, sel, month } = live.current;
          const locs = opsLocations(kind, v);
          const cur = locs.find((l) => l.id === sel);
          g.clear();
          labels.forEach((x) => (x.visible = false));
          if (cur) {
            const h = healthOf(v.ops, cur.id);
            // 狀態差的時候人也少
            drawPlace(g, cur.theme, t, busyOf(kind, month) * (0.4 + h / 130), new Date().getHours() >= 18);
            return;
          }
          drawTown(g, t, locs.length, busyOf(kind, month));
          locs.forEach((l, i) => {
            const { x, y } = slot(i, locs.length);
            drawFacade(g, l.theme, x, y, 58, healthOf(v.ops, l.id), !!v.ops?.q?.some((c) => c.loc === l.id), t);
            let tx = labels[i];
            if (!tx) {
              tx = new Text({ text: "", style: { fontSize: 9, fill: 0x1b2238, fontFamily: "sans-serif" }, resolution: 4 });
              tx.anchor.set(0.5, 0);
              labels[i] = tx;
              a.stage.addChild(tx);
            }
            tx.visible = true;
            tx.text = l.name.length > 9 ? `${l.name.slice(0, 8)}…` : l.name;
            tx.position.set(x + 29, y + 10);
          });
        });
      })
      .catch(() => lifeEnd(null));
    return () => {
      gone = true;
      if (app) retireApp(app, true, { children: true });
    };
  }, []);

  return (
    <div
      ref={host}
      style={{ borderRadius: 8, overflow: "hidden", cursor: sel ? "default" : "pointer", ...(fill ? { height: "100%" } : { aspectRatio: `${W} / ${H}` }), background: "#1b2238" }}
      onClick={(e) => {
        if (sel) return;
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const x = ((e.clientX - r.left) / r.width) * W;
        const y = ((e.clientY - r.top) / r.height) * H;
        const i = opsLocations(kind, v).findIndex((_, i, all) => {
          const s = slot(i, all.length);
          return x >= s.x && x <= s.x + 58 && y >= s.y - 60 && y <= s.y + 24;
        });
        const l = opsLocations(kind, v)[i];
        if (l) onPick(l.id);
      }}
    />
  );
}

/** 讓事業原本的場景也能切到各據點內部 */
export function OpsPlaces({ s, v, vkey, children }: { s: PublicMallState; v: V; vkey: string; children: ComponentChildren }) {
  const kind = vkey.split("#")[0]!;
  const month = calendarDay(dayOfTick(s.tick)).m;
  const places: Places = {
    list: opsLocations(kind, v).map((l) => ({ id: l.id, icon: l.icon, name: l.name, alert: !!v.ops?.q?.some((c) => c.loc === l.id) })),
    render: (id) => <OpsScene v={v} kind={kind} sel={id} month={month} onPick={() => {}} fill />,
  };
  return <PlacesContext.Provider value={places}>{children}</PlacesContext.Provider>;
}

function AgencyCard({ s, v, vkey }: { s: PublicMallState; v: V; vkey: string }) {
  const a = (v as V & { agency?: AgencyState }).agency;
  const day = dayOfTick(s.tick);
  const deals = a?.deals ?? [];
  return (
    <Card title="🌐 海外品牌代理" right={<Chip tone="cyan">{`${deals.length}／${AGENCY.max}・續約成功 ${a?.wins ?? 0} 次`}</Chip>}>
      {deals.map((d) => {
        const b = brandById(d.brand)!;
        const rate = Math.round((d.sold / agencyTarget(b.tier)) * 100);
        return (
          <div key={d.brand} class="stack" style={{ marginBottom: 12 }}>
            <b>
              {b.name}・{b.what}
            </b>
            <div class="small">
              年度目標 {rate}%（剩 {Math.max(0, 360 - (day - d.since))} 天）・庫存 {money(d.stock)}・缺貨少賣 {money(d.missed)}・下次進貨 {Math.max(0, d.next - day)} 天後
            </div>
            <div class="row wrap">
              {(Object.keys(AGENCY.levels) as AgencyLevel[]).map((l) => (
                <Btn key={l} small kind={d.level === l ? "primary" : "ghost"} onClick={() => run({ type: "agency", key: vkey, op: "level", brand: d.brand, level: l }, "進貨量已調整")}>
                  {AGENCY_LEVEL_NAME[l]}
                </Btn>
              ))}
              <Btn small kind="danger" onClick={() => run({ type: "agency", key: vkey, op: "drop", brand: d.brand }, "已中止代理")}>
                中止代理
              </Btn>
            </div>
          </div>
        );
      })}
      <details>
        <summary class="small">洽談新代理</summary>
        <div class="row wrap">
          {AGENCY_BRANDS.filter((b) => !deals.some((d) => d.brand === b.id)).map((b) => {
            const why = agencySignBlocker(a, b.id);
            return (
              <Btn key={b.id} small kind="ghost" disabled={!!why} title={why ?? ""} onClick={() => run({ type: "agency", key: vkey, op: "sign", brand: b.id }, "簽下代理權")}>
                {b.name}（{b.what}）{why ? `・${why}` : `・簽約金 ${money(AGENCY.fee[b.tier]!)}`}
              </Btn>
            );
          })}
        </div>
      </details>
      <p class="small dim">每季照選的量自動進貨：積極進貨忙季不缺貨、淡季壓庫存。一年內賣到目標才續約。有自家物流時毛利多 3%。</p>
    </Card>
  );
}

export function OpsBoard({ s, v, vkey, title }: { s: PublicMallState; v: V; vkey: string; title: string }) {
  const kind = vkey.split("#")[0]!;
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const locs = opsLocations(kind, v);
  // 科技事業還沒有據點也要能洽談代理
  if (!locs.length && kind !== "tech") return null;
  const links = linksFor(kind, linkCtx(s.ventures as unknown as Record<string, unknown> | undefined, !!s.hq?.cardRate));
  const day = dayOfTick(s.tick);
  const month = calendarDay(day).m;
  const cases = v.ops?.q ?? [];
  const cur = locs.find((l) => l.id === sel);
  const cal = OPS_CALENDAR[kind];
  const shown = cur ? cases.filter((c) => c.loc === cur.id) : cases;
  // 掛到 body：事業畫面有 transform 的容器會把 fixed 定位關住
  return createPortal(
    <>
      <button
        type="button"
        class="btn primary"
        onClick={() => setOpen(true)}
        style={{ position: "fixed", right: 10, top: 72, zIndex: 80, boxShadow: "0 3px 10px #0008" }}
      >
        📋 營運看板{cases.length ? `（待裁決 ${cases.length}）` : ""}
      </button>
      {open && (
        <div role="dialog" aria-label={`${title}營運看板`} style={{ position: "fixed", inset: 0, zIndex: 90, background: "var(--bg, #141a2e)", overflow: "auto", padding: 10 }}>
          <div style={{ maxWidth: 860, margin: "0 auto" }} class="stack">
            <div class="row between">
              <b>📋 {title}・營運看板</b>
              <Btn onClick={() => setOpen(false)}>關閉</Btn>
            </div>
            <OpsScene v={v} kind={kind} sel={sel} month={month} onPick={setSel} />
            <div class="row wrap" role="tablist" aria-label="鏡位">
              <Btn kind={cur ? "ghost" : "primary"} onClick={() => setSel(null)}>
                🗺️ 全景
              </Btn>
              {locs.map((l) => (
                <Btn key={l.id} kind={sel === l.id ? "primary" : "ghost"} onClick={() => setSel(l.id)}>
                  {l.icon} {l.name}
                  {cases.some((c) => c.loc === l.id) ? " ❗" : ""}
                </Btn>
              ))}
            </div>
            {cur && (
              <p class="small">
                {cur.name}：狀態 {Math.round(healthOf(v.ops, cur.id))}／100（{healthOf(v.ops, cur.id) >= 75 ? "運作良好" : healthOf(v.ops, cur.id) >= 50 ? "有點吃力" : "問題很多"}）
              </p>
            )}
            <Card title="📌 待裁決" right={<Chip tone={shown.length ? "amber" : "dim"}>{shown.length} 件</Chip>}>
              {!shown.length && <p class="small dim">目前沒事，照常營運。忙季比較常出狀況。</p>}
              {shown.map((c) => {
                const ev = OPS_EVENT_BY_ID[c.ev];
                if (!ev) return null;
                return (
                  <div key={c.id} class="stack" style={{ marginBottom: 12 }}>
                    <div>
                      <b>
                        {locs.find((l) => l.id === c.loc)?.name}・{ev.title}
                      </b>
                      <span class="small dim">　剩 {Math.max(0, c.due - day)} 天</span>
                      <div class="small">{ev.text}</div>
                    </div>
                    <div class="row wrap">
                      {ev.options.map((o) => {
                        const cost = opsCost(v, o, vScale(30_000));
                        return (
                          <Btn key={o.id} kind={o.id === "fix" ? "primary" : "ghost"} onClick={() => run({ type: "opsChoice", key: vkey, id: c.id, option: o.id }, "已裁決")}>
                            {o.label}（{cost ? money(cost) : "不花錢"}）・{o.hint}
                          </Btn>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              {!!shown.length && <p class="small dim">逾期沒裁決，會照右邊那個選項處理。</p>}
            </Card>
            {kind === "tech" && <AgencyCard s={s} v={v} vkey={vkey} />}
            <Card title="🔗 集團連動" right={<Chip tone={links.length ? "green" : "dim"}>{`營收 +${Math.round(Math.min(LINK_CAP, links.reduce((n, l) => n + l.bonus, 0)) * 100)}%`}</Chip>}>
              {links.length ? (
                links.map((l) => (
                  <p key={l.id} class="small">
                    ✅ {l.text} +{Math.round(l.bonus * 100)}%
                  </p>
                ))
              ) : (
                <p class="small dim">開了相關的事業就會互相撐場。</p>
              )}
              {VENTURE_LINKS.filter((l) => l.to.includes(kind) && !links.includes(l)).map((l) => (
                <p key={l.id} class="small dim">
                  ⬜ {l.text}（{l.from === "mall" ? "要啟用集團共用會員" : `要有${KIND_NAME[l.from] ?? l.from}${l.need === "star" ? "的當紅藝人" : ""}`}）
                </p>
              ))}
            </Card>
            {cal && (
              <Card title="🗓️ 年度忙閒">
                <div class="row" style={{ alignItems: "flex-end", gap: 4, height: 70 }}>
                  {cal.busy.map((b, i) => (
                    <div key={i} style={{ flex: 1, textAlign: "center" }}>
                      <div style={{ height: b * 30, background: i + 1 === month ? "#ffb84f" : b >= 1.3 ? "#ff6f91" : "#4a5578", borderRadius: 3 }} />
                      <div class="small dim">{i + 1}</div>
                    </div>
                  ))}
                </div>
                <p class="small dim">{cal.note}</p>
              </Card>
            )}
          </div>
        </div>
      )}
    </>,
    document.body,
  );
}
