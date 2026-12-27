// 營運看板（docs/reality-overhaul-plan.md §12、§15）：事業 → 分店列表 → 單一分店。
// 集團負責人看狀況、定經營方針、派店長、裁決偶爾冒出來的事。
import { useEffect, useRef, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { Application, Graphics, Text } from "pixi.js";
import {
  AGENCY, AGENCY_BRANDS, AGENCY_LEVEL_NAME, FOCUS, LINK_CAP, MANAGER_BY_ID, OPS_CALENDAR, OPS_EVENT_BY_ID, STYLE, STYLE_AXES, VENTURE_LINKS,
  agencySignBlocker, agencyTarget, brandById, busyOf, calendarDay, dayOfTick, healthOf, linkCtx, linksFor, managerCands, opsCost, opsLocations, opsMult, optionOf, repName, repOf, vScale, PLACE_TIER, freeStations, isPlaceAsset, placeCost, placeEffect, FOOD, outletsOf, stationById, type GState,
  type AgencyLevel, type AgencyState, type OpsLoc, type OpsVenture, type PublicMallState, type StyleFx,
} from "@coidle/shared";
import { Btn, Card, Chip } from "../../components/ui";
import { money } from "../../format";
import { run } from "../../store";
import { PlacesContext, type Places } from "../../ui/camera";
import { lifeBegin, lifeEnd, retireApp } from "../../ui/pixiLife";
import { H, W, drawFacade, drawPlace, drawTown } from "./opsDraw";

type V = OpsVenture & { last?: { revenue: number; cost: number } };

const KIND_NAME: Record<string, string> = { talent: "藝人事務所", rail: "私鐵", ads: "廣告媒體", staffing: "人力派遣", tech: "科技", estate: "不動產", logistics: "物流" };

/** 同一種據點歸成一類（外食分店、派駐客戶…） */
const catOf = (id: string): string => (id.indexOf("_") > 0 ? id.slice(0, id.indexOf("_")) : id.replace(/\d+$/, ""));
const catName = (l: OpsLoc): string => {
  if (l.cat) return l.cat;
  const c = catOf(l.id);
  return c === "c" ? "派駐客戶" : c === "class" ? "研修教室" : c === "ag" ? "代理專櫃" : l.name.replace(/ \d+號$/, "");
};
interface Item {
  id: string;
  name: string;
  theme: OpsLoc["theme"];
  health: number;
  alert: boolean;
  count: number;
}
/** 全景裡第 i 個建物的左下角（一排 5 個、不滿一排置中） */
const slot = (i: number, n: number): { x: number; y: number } => {
  const row = Math.floor(i / 5);
  const inRow = Math.min(5, n - row * 5);
  const top = n <= 5 ? 140 : 82;
  return { x: (W - (inRow * 70 - 12)) / 2 + (i % 5) * 70, y: top + row * 92 };
};

interface Inside {
  theme: OpsLoc["theme"];
  health: number;
  alert: boolean;
  variant: number;
  manager?: string;
}

/** 有 inside＝據點內部；否則是一排建物的全景 */
export function OpsScene({ draw, items, inside, busy, onPick, fill }: { draw?: (g: Graphics, t: number) => void; items?: Item[]; inside?: Inside; busy: number; onPick?: (id: string) => void; fill?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const live = useRef({ draw, items, inside, busy });
  live.current = { draw, items, inside, busy };

  useEffect(() => {
    let gone = false;
    let app: Application | null = null;
    lifeBegin();
    const a = new Application();
    void a
      .init({ width: W * 3, height: H * 3, background: 0x1b2238, antialias: false })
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
        a.stage.scale.set(3);
        const g = new Graphics();
        a.stage.addChild(g);
        const labels: Text[] = [];
        const label = (i: number, text: string, x: number, y: number, size = 9, fill = 0x1b2238): void => {
          let tx = labels[i];
          if (!tx) {
            tx = new Text({ text: "", style: { fontSize: size, fill, fontFamily: "sans-serif" }, resolution: 4 });
            tx.anchor.set(0.5, 0);
            labels[i] = tx;
            a.stage.addChild(tx);
          }
          tx.style.fill = fill;
          tx.style.fontSize = size;
          tx.visible = true;
          tx.text = text;
          tx.position.set(x, y);
        };
        let t = 0;
        a.ticker.add((tk) => {
          t += tk.deltaMS / 1000;
          const { draw, items, inside, busy } = live.current;
          g.clear();
          labels.forEach((x) => (x.visible = false));
          const night = new Date().getHours() >= 18 || new Date().getHours() < 6;
          if (draw) return draw(g, t);
          if (inside) {
            drawPlace(g, inside.theme, t, busy * (0.4 + inside.health / 130), night, inside);
            if (inside.manager) label(0, `店長 ${inside.manager}`, 30, 2, 8, 0x1b2238);
            return;
          }
          const list = items ?? [];
          drawTown(g, t, list.length, busy, night);
          list.forEach((it, i) => {
            const { x, y } = slot(i, list.length);
            drawFacade(g, it.theme, x, y, 58, it.health, it.alert, t);
            label(i, `${it.name}${it.count > 1 ? ` ×${it.count}` : ""}`, x + 29, y + 8, 8);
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
      style={{ borderRadius: 8, overflow: "hidden", cursor: inside ? "default" : "pointer", ...(fill ? { height: "100%" } : { aspectRatio: `${W} / ${H}` }), background: "#1b2238" }}
      onClick={(e) => {
        if (inside || !onPick || !items) return;
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const x = ((e.clientX - r.left) / r.width) * W;
        const y = ((e.clientY - r.top) / r.height) * H;
        const i = items.findIndex((_, i) => {
          const s = slot(i, items.length);
          return x >= s.x && x <= s.x + 58 && y >= s.y - 60 && y <= s.y + 24;
        });
        if (items[i]) onPick(items[i]!.id);
      }}
    />
  );
}

const insideOf = (v: V, l: OpsLoc, i: number): Inside => ({ theme: l.theme, health: healthOf(v.ops, l.id), alert: !!v.ops?.q?.some((c) => c.loc === l.id), variant: i, manager: v.ops?.mgr?.[l.id]?.name });

/** 讓事業原本的場景也能切到各據點內部 */
export function OpsPlaces({ s, v, vkey, children }: { s: PublicMallState; v: V; vkey: string; children: ComponentChildren }) {
  const kind = vkey.split("#")[0]!;
  const month = calendarDay(dayOfTick(s.tick)).m;
  const locs = opsLocations(kind, v);
  const places: Places = {
    // 鏡位列放不下幾十間：有事的排前面，最多 10 個
    list: [...locs].sort((a, b) => Number(!!v.ops?.q?.some((c) => c.loc === b.id)) - Number(!!v.ops?.q?.some((c) => c.loc === a.id))).slice(0, 10).map((l) => ({ id: l.id, icon: l.icon, name: l.name, alert: !!v.ops?.q?.some((c) => c.loc === l.id) })),
    render: (id) => {
      const i = locs.findIndex((l) => l.id === id);
      return locs[i] ? <OpsScene key={id} inside={insideOf(v, locs[i]!, i)} busy={busyOf(kind, month)} fill /> : null;
    },
  };
  return <PlacesContext.Provider value={places}>{children}</PlacesContext.Provider>;
}

const pct = (n: number): string => `${n > 0 ? "+" : "−"}${Math.round(Math.abs(n) * 100)}%`;
function fxText(f: Partial<StyleFx>): string {
  const out: string[] = [];
  if (f.rev) out.push(`營收${pct(f.rev)}`);
  if (f.cost) out.push(`支出${pct(f.cost)}`);
  if (f.health) out.push(`現場狀態${f.health > 0 ? "↑" : "↓"}`);
  if (f.events) out.push(`狀況${pct(f.events)}`);
  if (f.rep) out.push(`口碑${f.rep > 0 ? "↑" : "↓"}${Math.abs(f.rep) >= 0.1 ? (f.rep > 0 ? "↑" : "↓") : ""}`);
  return out.join("・") || "持平";
}
const Bar = ({ v }: { v: number }) => (
  <div style={{ height: 6, borderRadius: 3, background: "#333948", overflow: "hidden" }}>
    <div style={{ width: `${v}%`, height: "100%", background: v >= 75 ? "#4fd18b" : v >= 50 ? "#f2c230" : "#ff6b6b" }} />
  </div>
);

function Cases({ v, vkey, day, locs, only, goto }: { v: V; vkey: string; day: number; locs: OpsLoc[]; only?: string; goto?: (id: string) => void }) {
  const list = (v.ops?.q ?? []).filter((c) => !only || c.loc === only);
  return (
    <Card title="📌 待處理" right={<Chip tone={list.length ? "amber" : "dim"}>{list.length} 件</Chip>}>
      {!list.length && <p class="small dim">目前沒事。忙季、狀況差的時候比較常出事。</p>}
      {list.map((c) => {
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
              {goto ? (
                <Btn small kind="primary" onClick={() => goto(c.loc)}>
                  到現場處理
                </Btn>
              ) : (
                ev.options.map((o) => {
                  const cost = opsCost(v, o, vScale(30_000));
                  return (
                    <Btn key={o.id} kind={o.id === "fix" ? "primary" : "ghost"} onClick={() => run({ type: "opsChoice", key: vkey, id: c.id, option: o.id }, "已裁決")}>
                      {o.label}（{cost ? money(cost) : "不花錢"}）・{o.hint}
                    </Btn>
                  );
                })
              )}
            </div>
          </div>
        );
      })}
      {!!list.length && <p class="small dim">逾期沒處理，會照「放著不管」那個選項。</p>}
    </Card>
  );
}

const pctOf = (n: number): string => `${n >= 0 ? "+" : "−"}${Math.round(Math.abs(n) * 100)}%`;

/** 開新分店：自己選車站。大站客人多、開辦費高；小站便宜、報酬率高 */
export function BranchOpener({ v, asset, name, cost, disabled, onOpen }: { v: V; asset: string; name: string; cost: number; disabled?: string | null; onOpen: (station: string) => void }) {
  const [pick, setPick] = useState("");
  return (
    <div class="row wrap" style={{ gap: 6 }}>
      <select aria-label={`${name}開在哪一站`} value={pick} onChange={(e) => setPick((e.currentTarget as HTMLSelectElement).value)}>
        <option value="">選擇車站…</option>
        {freeStations(v as unknown as GState, asset).map((st) => (
          <option key={st.id} value={st.id}>
            {st.name}（{PLACE_TIER[st.tier].name}）{money(placeCost(cost, st.id))}・營收 {pctOf(placeEffect(st.id))}
          </option>
        ))}
      </select>
      <Btn small kind="primary" disabled={!pick || !!disabled} onClick={() => (onOpen(pick), setPick(""))}>
        {disabled ?? `開${name}`}
      </Btn>
    </div>
  );
}

/** 分店的站級與關掉這一間 */
function PlaceInfo({ vkey, loc }: { vkey: string; loc: OpsLoc }) {
  const asset = loc.id.slice(0, loc.id.indexOf("_"));
  const st = stationById(loc.id.slice(asset.length + 1));
  if (!st) return null;
  const close = () => run({ type: "ventureAct", kind: vkey, action: "sell", args: { asset, station: st.id } }, "已收掉");
  return (
    <div class="row between small" style={{ flexWrap: "wrap", gap: 8 }}>
      <span>
        {PLACE_TIER[st.tier].name}・站點對營收 {pctOf(placeEffect(st.id))}
      </span>
      {asset !== "branch" && asset !== "broker" && (
        <Btn small kind="ghost" onClick={close}>
          收掉這一間
        </Btn>
      )}
    </div>
  );
}

/** 外食分店的站級、開幕天數與關店 */
function OutletInfo({ v, vkey, loc, day }: { v: V; vkey: string; loc: OpsLoc; day: number }) {
  const id = loc.id.slice("outlet_".length);
  const o = outletsOf(v as unknown as GState).find((x) => x.st === id);
  if (!o) return null;
  return (
    <div class="row between small" style={{ flexWrap: "wrap", gap: 8 }}>
      <span>
        {STATION_TIER[stationById(o.st)?.tier ?? "m"]}・開幕第 {Math.max(0, day - o.day)} 天{day - o.day < FOOD.rampDays ? "（爬坡中）" : ""}
      </span>
      <Btn small kind="ghost" onClick={() => run({ type: "ventureAct", kind: vkey, action: "closeOutlet", args: { station: o.st } }, "已關閉分店")}>
        關閉（退 30%）
      </Btn>
    </div>
  );
}

const STATION_TIER: Record<string, string> = { xl: "特大站", l: "大站", m: "中站", s: "小站" };

function BranchPage({ s, v, vkey, loc, index, locs }: { s: PublicMallState; v: V; vkey: string; loc: OpsLoc; index: number; locs: OpsLoc[] }) {
  const kind = vkey.split("#")[0]!;
  const day = dayOfTick(s.tick);
  const month = calendarDay(day).m;
  const h = healthOf(v.ops, loc.id);
  const mgr = v.ops?.mgr?.[loc.id];
  const focus = v.ops?.focus?.[loc.id] ?? "std";
  const fee = Math.round(STYLE.hireCost * Math.max(vScale(30_000), v.last?.cost ?? 0) * 0.5);
  return (
    <>
      <OpsScene key={loc.id} inside={insideOf(v, loc, index)} busy={busyOf(kind, month)} />
      <Card title={`${loc.icon} ${loc.name}`} right={<Chip tone={h >= 75 ? "green" : h >= 50 ? "amber" : "red"}>{h >= 75 ? "運作良好" : h >= 50 ? "有點吃力" : "問題很多"}</Chip>}>
        <div class="stack">
          {isPlaceAsset(loc.id.split("_")[0]!) && <PlaceInfo vkey={vkey} loc={loc} />}
          {loc.id.startsWith("outlet_") && <OutletInfo v={v} vkey={vkey} loc={loc} day={day} />}
          <div class="small">現場狀態 {Math.round(h)}／100</div>
          <Bar v={h} />
          <div class="small">
            店長：
            {mgr ? (
              <>
                <b>{mgr.name}</b>（{MANAGER_BY_ID[mgr.type]?.name}：{MANAGER_BY_ID[mgr.type]?.hint}）
              </>
            ) : (
              "還沒指派，由資深員工代管"
            )}
          </div>
          <details>
            <summary class="small">{mgr ? "換店長" : "指派店長"}（人事費 {money(fee)}，本月人選）</summary>
            <div class="stack" style={{ gap: 6 }}>
              {managerCands(vkey, loc.id, month).map((m) => {
                const t = MANAGER_BY_ID[m.type]!;
                return (
                  <Btn key={m.type} small kind="ghost" onClick={() => run({ type: "opsSet", key: vkey, what: "manager", target: loc.id, value: m.type }, "店長上任")}>
                    {m.name}・{t.name}：{t.hint}（{fxText(t.fx)}{t.busyRev ? `・忙季營收${pct(t.busyRev)}` : ""}）
                  </Btn>
                );
              })}
            </div>
          </details>
          <div class="small">這間店現在的重點</div>
          <div class="row wrap">
            {FOCUS.map((o) => (
              <Btn key={o.id} small kind={focus === o.id ? "primary" : "ghost"} title={o.hint} onClick={() => run({ type: "opsSet", key: vkey, what: "focus", target: loc.id, value: o.id }, "已交代下去")}>
                {o.name}（{fxText(o)}）
              </Btn>
            ))}
          </div>
        </div>
      </Card>
      <Cases v={v} vkey={vkey} day={day} locs={locs} only={loc.id} />
    </>
  );
}

function StyleTab({ s, v, vkey }: { s: PublicMallState; v: V; vkey: string }) {
  const kind = vkey.split("#")[0]!;
  const day = dayOfTick(s.tick);
  const rep = repOf(v.ops);
  const effect = opsMult(kind, v, calendarDay(day).m) - 1;
  return (
    <>
      <Card title="⭐ 口碑" right={<Chip tone={rep >= 65 ? "green" : rep >= 40 ? "dim" : "red"}>{`${repName(rep)}・${Math.round(rep)}`}</Chip>}>
        <Bar v={rep} />
        <p class="small dim">
          口碑靠方針與店長慢慢累積，每多 1 分營收多 0.3%。現在整體（狀態＋方針＋口碑）對利潤 {effect >= 0 ? "+" : "−"}
          {Math.round(Math.abs(effect) * 100)}%。
        </p>
      </Card>
      {v.ops?.exam && (
        <Card title="🌸 合格發表" right={<Chip tone={v.ops.exam.rate >= 65 ? "green" : v.ops.exam.rate >= 45 ? "amber" : "red"}>{`${v.ops.exam.year} 年 ${v.ops.exam.rate}%`}</Chip>}>
          <p class="small dim">每年 3 月發表；教室狀態與口碑越好，合格率越高，合格率又回頭影響口碑。</p>
        </Card>
      )}
      {(STYLE_AXES[kind] ?? []).map((a) => {
        const cur = optionOf(kind, a.id, v.ops)!.id;
        const left = v.ops?.policyAt?.[a.id] !== undefined ? STYLE.policyCooldown - (day - v.ops.policyAt[a.id]!) : 0;
        return (
          <Card key={a.id} title={`🧭 ${a.name}`} right={left > 0 ? <Chip tone="dim">{left} 天後可改</Chip> : undefined}>
            <div class="stack" style={{ gap: 6 }}>
              {a.options.map((o) => (
                <Btn key={o.id} kind={cur === o.id ? "primary" : "ghost"} disabled={left > 0 && cur !== o.id} onClick={() => cur !== o.id && run({ type: "opsSet", key: vkey, what: "policy", target: a.id, value: o.id }, `改為${o.name}`)}>
                  {cur === o.id ? "● " : ""}
                  {o.name}：{o.hint}（{fxText(o)}）
                </Btn>
              ))}
            </div>
          </Card>
        );
      })}
      <p class="small dim">方針改了要 {STYLE.policyCooldown} 天才能再改。</p>
    </>
  );
}

function AgencyTab({ s, v, vkey }: { s: PublicMallState; v: V; vkey: string }) {
  const a = (v as V & { agency?: AgencyState }).agency;
  const day = dayOfTick(s.tick);
  const deals = a?.deals ?? [];
  return (
    <>
      <Card title="🌐 目前代理" right={<Chip tone="cyan">{`${deals.length}／${AGENCY.max}・續約成功 ${a?.wins ?? 0} 次`}</Chip>}>
        {!deals.length && <p class="small dim">還沒有代理任何品牌，從下面挑一個簽。</p>}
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
              <Bar v={Math.min(100, rate)} />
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
      </Card>
      <Card title="🤝 可洽談的海外品牌">
        <div class="stack" style={{ gap: 6 }}>
          {AGENCY_BRANDS.filter((b) => !deals.some((d) => d.brand === b.id)).map((b) => {
            const why = agencySignBlocker(a, b.id);
            return (
              <Btn key={b.id} kind="ghost" disabled={!!why} onClick={() => run({ type: "agency", key: vkey, op: "sign", brand: b.id }, "簽下代理權")}>
                {b.name}（{b.what}）{why ? `・${why}` : `・簽約金 ${money(AGENCY.fee[b.tier]!)}`}
              </Btn>
            );
          })}
        </div>
        <p class="small dim">每季照選的量自動進貨：積極進貨忙季不缺貨、淡季壓庫存。一年內賣到目標才續約。有自家物流時毛利多 3%。</p>
      </Card>
    </>
  );
}

function LinksTab({ s, v, vkey }: { s: PublicMallState; v: V; vkey: string }) {
  const kind = vkey.split("#")[0]!;
  const links = linksFor(kind, linkCtx(s.ventures as unknown as Record<string, unknown> | undefined, !!s.hq?.cardRate));
  const month = calendarDay(dayOfTick(s.tick)).m;
  const cal = OPS_CALENDAR[kind];
  return (
    <>
      <Card title="🔗 集團連動" right={<Chip tone={links.length ? "green" : "dim"}>{`營收 +${Math.round(Math.min(LINK_CAP, links.reduce((n, l) => n + l.bonus, 0)) * 100)}%`}</Chip>}>
        {links.map((l) => (
          <p key={l.id} class="small">
            ✅ {l.text} +{Math.round(l.bonus * 100)}%
          </p>
        ))}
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
    </>
  );
}

/** 哪一頁（房間）管哪些據點（asset 名；class＝研修教室、c＝派駐客戶） */
export const ROOM_LOCS: Record<string, Record<string, string[]>> = {
  food: { plant: ["plant"], brand: ["lab"], shelf: ["shelf"], sales: ["outlet"] },
  pharma: { store: ["store"], clinic: ["clinic"], depot: ["depot"], rnd: ["lab"] },
  tech: { fc: ["fc", "buy"], locker: ["locker"], pay: ["hub"], data: ["tower"], agency: ["ag"] },
  finance: { branch: ["branch"], card: ["center"], broker: ["broker"] },
  staffing: { class: ["class"], disp: ["c"] },
  logistics: { fleet: ["trucks"], wh: ["cold"] },
  ads: { sched: ["screens", "studio"] },
  energy: { ops: ["site"] },
  rail: { ops: ["sta", "trains"] },
  estate: { lots: ["lot"] },
  hotel: { ops: ["rooms", "onsen"] },
};
/** 經營方針放哪一頁：有社長室的放社長室，地圖類事業另有「經營方針」頁 */
export const policyTabOf = (kind: string): string => (["food", "pharma", "tech", "finance", "staffing"].includes(kind) ? "boss" : "policy");
/** 全事業的待處理清單放營運室（沒有營運室的放方針頁） */
const casesTabOf = (kind: string): string => (["food", "tech", "staffing"].includes(kind) ? "ops" : policyTabOf(kind));
export const tabOfLoc = (kind: string, id: string): string | undefined => Object.entries(ROOM_LOCS[kind] ?? {}).find(([, a]) => a.includes(catOf(id)))?.[0];

/** 有事情要處理的房間／分頁 */
export function opsAlerts(vkey: string, v: V): string[] {
  const kind = vkey.split("#")[0]!;
  return [...new Set((v.ops?.q ?? []).map((c) => tabOfLoc(kind, c.loc)).filter((t): t is string => !!t))];
}

/**
 * 房間面板：上面是這一類的分店列表，點進去是單一分店（看狀態、派店長、處理事情）。
 * 社長室放經營方針與連動，營運室放全部待處理。children＝原本那一頁的內容，看單一分店時收起來。
 */
export function RoomPanel({ s, v, vkey, tab, sel, onSel, onGoto, children }: { s: PublicMallState; v: V; vkey: string; tab: string; sel: string | null; onSel: (id: string | null) => void; onGoto: (tab: string, loc: string) => void; children: ComponentChildren }) {
  const kind = vkey.split("#")[0]!;
  const all = opsLocations(kind, v);
  const prefixes = ROOM_LOCS[kind]?.[tab] ?? [];
  const locs = all.filter((l) => prefixes.includes(catOf(l.id)));
  const index = all.findIndex((l) => l.id === sel);
  const cur = locs.find((l) => l.id === sel);
  const day = dayOfTick(s.tick);
  const cases = v.ops?.q ?? [];
  if (cur)
    return (
      <div class="stack">
        <div class="row">
          <Btn small kind="ghost" onClick={() => onSel(null)}>
            ← 返回列表
          </Btn>
        </div>
        <BranchPage s={s} v={v} vkey={vkey} loc={cur} index={index} locs={all} />
      </div>
    );
  return (
    <div class="stack">
      {!!locs.length && (
        <Card title={`${locs[0]!.icon} ${catName(locs[0]!)}列表`} right={<Chip tone="dim">{locs.length}</Chip>}>
          <div class="stack" style={{ gap: 8 }}>
            {locs.map((l) => {
              const h = healthOf(v.ops, l.id);
              const m = v.ops?.mgr?.[l.id];
              const n = cases.filter((c) => c.loc === l.id).length;
              return (
                <button key={l.id} type="button" class="card" onClick={() => onSel(l.id)} style={{ textAlign: "left", cursor: "pointer", color: "inherit" }}>
                  <div class="row between">
                    <b>
                      {l.icon} {l.name}
                    </b>
                    {n ? <Chip tone="amber">待處理 {n}</Chip> : <Chip tone="dim">管理 ›</Chip>}
                  </div>
                  <div class="small dim">
                    狀態 {Math.round(h)}・{m ? `店長 ${m.name}（${MANAGER_BY_ID[m.type]?.name}）` : "未指派店長"}・{FOCUS.find((o) => o.id === (v.ops?.focus?.[l.id] ?? "std"))?.name}
                  </div>
                  <Bar v={h} />
                </button>
              );
            })}
          </div>
        </Card>
      )}
      {tab === casesTabOf(kind) && !!all.length && <Cases v={v} vkey={vkey} day={day} locs={all} goto={(id) => onGoto(tabOfLoc(kind, id) ?? tab, id)} />}
      {tab === "agency" && <AgencyTab s={s} v={v} vkey={vkey} />}
      {tab === policyTabOf(kind) && (
        <>
          <StyleTab s={s} v={v} vkey={vkey} />
          <LinksTab s={s} v={v} vkey={vkey} />
        </>
      )}
      {children}
    </div>
  );
}
