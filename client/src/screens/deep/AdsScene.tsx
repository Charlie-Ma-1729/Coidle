// ads 的專屬畫面（候選案收件匣、事件、在檔合約、黃金檔競標與政策、版位與刊例倍率）。設計見 docs/venture-ads.md；框架見 docs/venture-deep-framework.md。
// 歸「ads」那個子對話所有。送動作：run({ type: "ventureAct", kind: vkey, action, args }, "已…")。
import { useState } from "preact/hooks";
import { dayOfTick, hourlyTraffic, timeInfo, weatherNow, worldEntity, type GState } from "@coidle/shared";
import {
  AD_EVENT_BY_ID,
  AD_STAGES,
  AUCTION_MAX,
  COUNTER_MIN_STAGE,
  CPM_MIN_STAGE,
  CREATIVES,
  CREATIVE_BY_ID,
  OBJECTIVE_LABEL,
  PLACEMENTS,
  PLACEMENT_BY_ID,
  PRIME_TYPES,
  REVIEWS,
  SLOTS,
  boardCount,
  maskName,
  placementMax,
  rateOf,
  repName,
  totalNoise,
  type AdLead,
  type AdsDeep,
  type AdsPlacementId,
  type ReviewLevel,
} from "../../../../shared/src/game/deep/adsData";
import { Btn, Card, Chip } from "../../components/ui";
import { money } from "../../format";
import { run } from "../../store";
import type { DeepSceneProps } from "./index";
import { AdsMapView } from "./AdsMapView";
import { slotBitOfMinute, slotNameOfBit, type SlotView } from "./AdsMap";
import { GoalsCard, ReportCard, ScheduleCard, StageCard, TechCard } from "./AdsGrowth";

const nameOf = (entity: string): string => worldEntity(entity)?.name ?? entity;
const LINE = "display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px";
import { AUDIENCES, BUNDLES, bundleFits } from "../../../../shared/src/game/deep/adsExtra";
import { AdsTeam } from "./AdsTeam";
type Act = (action: string, args: Record<string, unknown>, ok: string) => void;

/** 預設簽法：照廣告主想要的版位，用現在還有空的面數湊（和機器人一樣） */
export function defaultAlloc(a: AdsDeep, assets: Record<string, number>, lead: AdLead): Partial<Record<AdsPlacementId, number>> {
  const alloc: Partial<Record<AdsPlacementId, number>> = {};
  let left = Object.values(lead.want).reduce((n, x) => n + (x ?? 0), 0);
  const order = PLACEMENTS.map((p) => p.id).sort((x, y) => (lead.want[y] ?? 0) - (lead.want[x] ?? 0));
  for (const id of order) {
    if (left <= 0) break;
    const used = a.contracts.reduce((n, c) => n + (c.alloc[id] ?? 0), 0);
    const n = Math.min(left, Math.max(0, boardCount(a, assets, id) - used));
    if (n > 0) {
      alloc[id] = n;
      left -= n;
    }
  }
  return alloc;
}

const allocText = (alloc: Partial<Record<AdsPlacementId, number>>): string =>
  Object.entries(alloc)
    .map(([id, n]) => `${PLACEMENT_BY_ID[id]?.name ?? id} ×${n}`)
    .join("、") || "—";

function LeadCard({ a, v, l, day, act }: { a: AdsDeep; v: GState; l: AdLead; day: number; act: Act }) {
  const [mask, setMask] = useState(7);
  const [creative, setCreative] = useState("anim15");
  const [src, setSrc] = useState<"client" | "studio">("client");
  const [review, setReview] = useState<ReviewLevel>("none");
  const [cpm, setCpm] = useState(false);
  const [aud, setAud] = useState("");
  const [bundle, setBundle] = useState("");
  const alloc = defaultAlloc(a, v.assets, l);
  const can = Object.keys(alloc).length > 0;
  const hasStudio = (v.assets.studio ?? 0) > 0;
  const kind = CREATIVE_BY_ID[creative];
  const upfront = (src === "studio" ? (kind?.cost ?? 0) : 0) + REVIEWS[review].cost;
  const sign = () => act("sign", { leadId: l.id, alloc, mask, creative, src, review, billing: cpm && a.stage >= CPM_MIN_STAGE ? "cpm" : "flat", ...(aud ? { aud } : {}), ...(bundle ? { bundle } : {}) }, "已簽約");
  return (
    <div class="ads-lead" style="margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid rgba(128,128,128,.25)">
      <div>
        <strong>{nameOf(l.advertiser)}</strong> <Chip tone="dim">{OBJECTIVE_LABEL[l.objective]}</Chip> <Chip tone="amber">預算 {money(l.budget)}／天</Chip> <Chip>{l.termDays} 天</Chip>{" "}
        {l.cpmMult && <Chip tone="green">已加價 +{Math.round((l.cpmMult - 1) * 100)}%</Chip>}
      </div>
      <div class="dim">想要：{allocText(l.want)}・熱度 {Math.round(l.eagerness * 100)}・{l.expireDay - day} 天後離開</div>
      <div style={LINE}>
        <span class="dim">時段</span>
        {SLOTS.map((sl) => (
          <Btn key={sl.bit} small kind={(mask & sl.bit) !== 0 ? "primary" : "ghost"} onClick={() => setMask(((mask ^ sl.bit) & 7) || mask)}>
            {sl.name}
          </Btn>
        ))}
        <span class="dim">素材</span>
        <select value={creative} onChange={(e) => setCreative((e.target as HTMLSelectElement).value)}>
          {CREATIVES.filter((c) => c.stage <= a.stage).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select value={src} onChange={(e) => setSrc((e.target as HTMLSelectElement).value as "client" | "studio")}>
          <option value="client">客戶自備</option>
          <option value="studio" disabled={!hasStudio}>
            製作室代做{kind ? `（${money(kind.cost)}）` : ""}
          </option>
        </select>
        <select value={review} onChange={(e) => setReview((e.target as HTMLSelectElement).value as ReviewLevel)}>
          {(Object.keys(REVIEWS) as ReviewLevel[]).map((r) => (
            <option key={r} value={r}>
              {REVIEWS[r].name}
              {REVIEWS[r].cost ? `（${money(REVIEWS[r].cost)}）` : ""}
            </option>
          ))}
        </select>
        {a.stage >= 4 && (
          <>
            <select aria-label="受眾定向" value={aud} onChange={(e) => setAud((e.target as HTMLSelectElement).value)}>
              <option value="">不定向</option>
              {AUDIENCES.map((x) => (
                <option key={x.id} value={x.id}>受眾：{x.name}</option>
              ))}
            </select>
            <select aria-label="套餐" value={bundle} onChange={(e) => setBundle((e.target as HTMLSelectElement).value)}>
              <option value="">不用套餐</option>
              {BUNDLES.filter((b) => bundleFits(b, alloc as Record<string, number>, mask)).map((b) => (
                <option key={b.id} value={b.id}>{b.icon} {b.name}（+8%）</option>
              ))}
            </select>
          </>
        )}
        {a.stage >= CPM_MIN_STAGE && (
          <Btn small kind={cpm ? "primary" : "ghost"} onClick={() => setCpm(!cpm)}>
            {cpm ? "曝光保證" : "固定檔費"}
          </Btn>
        )}
      </div>
      <div style={LINE}>
        <Btn small kind="primary" disabled={!can || (upfront > 0 && (v.cash ?? 0) < upfront)} onClick={sign}>
          簽約
        </Btn>
        <span class="dim">{can ? `排入：${allocText(alloc)}・${maskName(mask)}${upfront ? `・先付 ${money(upfront)}` : ""}` : "目前沒有空的版位可排"}</span>
        {a.stage >= COUNTER_MIN_STAGE &&
          !l.countered &&
          [1.1, 1.2, 1.3].map((st) => (
            <Btn key={st} small kind="ghost" onClick={() => act("counter", { leadId: l.id, step: st }, "已還價")}>
              還價 +{Math.round((st - 1) * 100)}%
            </Btn>
          ))}
        <Btn small kind="ghost" onClick={() => act("decline", { leadId: l.id }, "已婉拒")}>
          婉拒
        </Btn>
      </div>
    </div>
  );
}

export function AdsScene({ s, v, vkey }: DeepSceneProps) {
  const a = v.deep?.ads as AdsDeep | undefined;
  const [tab, setTab] = useState<"map" | "sched" | "grow" | "report">("map");
  const [sel, setSel] = useState<SlotView | null>(null);
  const day = dayOfTick(s.tick);
  const act: Act = (action, args, ok) => run({ type: "ventureAct", kind: vkey, action, args }, ok);
  if (!a) {
    return (
      <Card title="📺 媒體網">
        <p class="dim">這個廣告事業還是舊版的簡易玩法。升級後有候選案、合約、曝光保證與更多種版位（不花錢，之後不能退回）。</p>
        <Btn kind="primary" onClick={() => act("upgrade", {}, "已升級為媒體網")}>
          升級為媒體網
        </Btn>
      </Card>
    );
  }
  const stage = AD_STAGES.find((x) => x.n === a.stage);
  const next = AD_STAGES.find((x) => x.n === a.stage + 1);
  const ev = a.event && AD_EVENT_BY_ID[a.event.id];
  const ti = timeInfo(s.tick);
  return (
    <div class="ads-scene" style="max-width:calc(100vw - 24px);min-width:0">
      <Card title={`📺 媒體網 M${a.stage}・${stage?.name ?? ""}`} right={<Chip tone="cyan">口碑 {a.rep.toFixed(1)}（{repName(a.rep)}）</Chip>}>
        <p class="dim">
          媒體分 {Math.round(a.score).toLocaleString("en-US")}
          {next ? `（下一階 M${next.n} 要 ${next.score.toLocaleString("en-US")} 分、商場 Lv.${next.level}）` : "（已是目前最高階）"}。嫌吵點數 {totalNoise(a, v.assets).toFixed(1)}，曝光飽和度 {Math.round((a.sat ?? 1) * 100)}%。
        </p>
      </Card>

      {ev && a.event && (
        <Card title={`${ev.icon} ${ev.title}`} right={<Chip tone="amber">{Math.max(0, a.event.deadline - day)} 天內處理</Chip>}>
          <p class="dim">
            {ev.text}
            {a.event.contractId ? `（${nameOf(a.contracts.find((c) => c.id === a.event!.contractId)?.advertiser ?? "")}）` : ""}
          </p>
          <div style={LINE}>
            {ev.options.map((o) => (
              <Btn key={o.id} small kind={o.id === ev.defaultOption ? "ghost" : "primary"} onClick={() => act("resolveEvent", { option: o.id }, "已處理")}>
                {o.label}
                <span class="dim"> {o.hint}</span>
              </Btn>
            ))}
          </div>
        </Card>
      )}

      <div style={LINE}>
        <Btn small kind={tab === "map" ? "primary" : "ghost"} onClick={() => setTab("map")}>街景</Btn>
        <Btn small kind={tab === "sched" ? "primary" : "ghost"} onClick={() => setTab("sched")}>檔期表</Btn>
        <Btn small kind={tab === "grow" ? "primary" : "ghost"} onClick={() => setTab("grow")}>
          成長與目標{a.research ? "（研發中）" : ""}
        </Btn>
        <Btn small kind={tab === "report" ? "primary" : "ghost"} onClick={() => setTab("report")}>
          報表與設定{a.leads.length > 0 ? `（候選案 ${a.leads.length}）` : ""}
        </Btn>
      </div>

      {tab === "map" && (
        <Card title="近畿商圈・看板網">
          <AdsMapView
            data={{ a, deals: v.cmIn?.deals.length ?? 0, assets: v.assets, level: s.level, day, minute: ti.hour * 60 + ti.minute, weather: weatherNow(s).kind, weekend: ti.weekend || ti.offDay, hourly: hourlyTraffic(ti.weekend || ti.offDay), selected: sel ? `${sel.type}:${sel.idx}` : undefined }}
            onSelect={setSel}
          />
          <div class="dim" style="margin-top:6px">
            {sel ? (
              <>
                <strong>{PLACEMENT_BY_ID[sel.type]?.name} #{sel.idx + 1}</strong>：
                {!sel.owned
                  ? `還沒買（${money(PLACEMENT_BY_ID[sel.type]!.cost)}／面）`
                  : sel.content.kind === "contract"
                    ? `正在播 ${nameOf(sel.content.advertiser)}（滿意 ${Math.round(sel.content.sat)}、疲勞 ${sel.content.fatigue.toFixed(1)}）`
                    : sel.content.kind === "remnant"
                      ? "剩餘聯播中"
                      : sel.content.kind === "idle"
                        ? "沒有合約，待機中"
                        : `現在不是檔期（${slotNameOfBit(slotBitOfMinute(ti.hour * 60 + ti.minute))}）`}
              </>
            ) : (
              "點一面看板看它在播什麼。亮著的是有合約的檔，灰的是空檔，虛線框是還沒買的位置，金框是上架競標中。"
            )}
          </div>
        </Card>
      )}

      {tab === "sched" && <ScheduleCard a={a} day={day} />}

      {tab === "grow" && (
        <>
          <StageCard a={a} v={v} level={s.level} act={act} />
          <TechCard a={a} v={v} day={day} act={act} />
          <AdsTeam a={a} act={act} />
          <GoalsCard a={a} />
        </>
      )}

      {tab === "report" && (
        <>
      <ReportCard a={a} day={day} />
      <Card title={`候選案（${a.leads.length}/5）`}>
        {a.leads.length === 0 && <p class="dim">今天沒有廣告主上門。口碑與媒體網階段越高，上門的越多。</p>}
        {a.leads.map((l) => (
          <LeadCard key={l.id} a={a} v={v} l={l} day={day} act={act} />
        ))}
      </Card>

      <Card title={`在檔合約（${a.contracts.length}）`}>
        {a.contracts.length === 0 && <p class="dim">還沒有簽約。</p>}
        {a.contracts.map((c) => {
          const canRenew = !c.renewed && day >= c.endDay - 3 && day < c.endDay;
          return (
            <div key={c.id} style="margin-bottom:10px">
              <div>
                <strong>{nameOf(c.advertiser)}</strong> <Chip tone={c.sat >= 70 ? "green" : c.sat >= 40 ? "amber" : "red"}>滿意 {Math.round(c.sat)}</Chip>{" "}
                <Chip>{c.billing === "cpm" ? `保證曝光 ${Math.round(c.guaranteed).toLocaleString("en-US")}/天` : `固定 ${money(c.fee)}/天`}</Chip>
              </div>
              <div class="dim">
                {allocText(c.alloc)}・{c.startDay > day ? `${c.startDay - day} 天後開檔` : `剩 ${c.endDay - day} 天`}・已收 {money(c.paid)}
                {c.owed > 0 ? `・欠量 ${Math.round(c.owed).toLocaleString("en-US")}` : ""}
                {c.cr ? `・${maskName(c.mask)}・${CREATIVE_BY_ID[c.cr.kind]?.name ?? ""}（品質 ${c.cr.q.toFixed(2)}、疲勞 ${c.cr.fatigue.toFixed(1)}）` : ""}
              </div>
              <div style={LINE}>
                {canRenew && (
                  <>
                    <Btn small kind="primary" onClick={() => act("renew", { contractId: c.id, mode: "renew" }, "已續約")}>
                      續約
                    </Btn>
                    <Btn small onClick={() => act("renew", { contractId: c.id, mode: "raise" }, "已談加價續約")}>加價 10%</Btn>
                    <Btn small kind="ghost" onClick={() => act("renew", { contractId: c.id, mode: "release" }, "已讓位")}>不續</Btn>
                  </>
                )}
                {c.cr && (
                  <Btn small kind="ghost" onClick={() => act("refresh", { contractId: c.id }, "已換版")}>
                    換版
                  </Btn>
                )}
                <Btn small kind="danger" onClick={() => act("terminate", { contractId: c.id }, "已撤檔")}>
                  撤檔
                </Btn>
              </div>
            </div>
          );
        })}
      </Card>

      <Card title="黃金檔競標與營運政策">
        <p class="dim">把未來的晚檔拿去拍賣（入口牆、中庭、拱廊、街頭），第二高價成交；底價太高會流標。週末與連假出價較高。</p>
        {(a.auction ?? []).map((l) => (
          <div key={l.id} style={LINE}>
            <Chip tone="amber">
              {PLACEMENT_BY_ID[l.type]?.name} ×{l.n}
            </Chip>
            <span class="dim">
              {l.day - day} 天後晚檔・底價 {money(l.reserve)}
            </span>
            <Btn small kind="ghost" onClick={() => act("cancelAuction", { auctionId: l.id }, "已撤下")}>
              撤下
            </Btn>
          </div>
        ))}
        <div style={LINE}>
          {PRIME_TYPES.filter((id) => boardCount(a, v.assets, id) > 0).map((id) => (
            <Btn key={id} small disabled={(a.auction?.length ?? 0) >= AUCTION_MAX} onClick={() => act("auction", { type: id, day: day + 3, n: 1, reserve: 0 }, "已上架（3 天後晚檔）")}>
              上架 {PLACEMENT_BY_ID[id]?.name}（3 天後）
            </Btn>
          ))}
          {PRIME_TYPES.every((id) => boardCount(a, v.assets, id) === 0) && <span class="dim">要有入口牆、中庭巨幕、拱廊或街頭巨幕才能競標。</span>}
        </div>
        <div style={LINE}>
          <Btn small kind={a.policy?.quiet ? "primary" : "ghost"} onClick={() => act("policy", { quiet: !a.policy?.quiet }, "已更新")}>
            安靜時段 {a.policy?.quiet ? "開" : "關"}（嫌吵 −15%、曝光 −8%）
          </Btn>
          {a.stage >= CPM_MIN_STAGE && (
            <Btn small kind={a.policy?.remnant?.on ? "primary" : "ghost"} onClick={() => act("policy", { remnant: { on: !a.policy?.remnant?.on, floor: a.policy?.remnant?.floor ?? 0.35 } }, "已更新")}>
              剩餘聯播 {a.policy?.remnant?.on ? "開" : "關"}（沒賣掉的檔自動低價填；有品牌安全風險）
            </Btn>
          )}
        </div>
      </Card>

      <Card title="版位與刊例倍率">
        <p class="dim">天吊屏與製作室在下方資產列買賣；其他版位依媒體網階段解鎖。倍率約 ×1.2 內廣告主接受。</p>
        {PLACEMENTS.map((p) => {
          const n = boardCount(a, v.assets, p.id);
          const max = placementMax(p.id, s.level);
          const locked = a.stage < p.stage;
          return (
            <div key={p.id} style={LINE}>
              <span>
                {p.icon} {p.name}
              </span>
              <Chip>
                {n}/{max} 面
              </Chip>
              {locked && <Chip tone="dim">M{p.stage} 解鎖</Chip>}
              <span class="dim">
                {money(p.cost)}／面・嫌吵 {p.noise}
              </span>
              {p.id !== "screens" && (
                <>
                  <Btn small disabled={locked || n >= max || (v.cash ?? s.funds) < p.cost} onClick={() => act("setBoard", { type: p.id, n: n + 1 }, "已買進")}>
                    ＋1
                  </Btn>
                  <Btn small kind="ghost" disabled={n <= 0} onClick={() => act("setBoard", { type: p.id, n: n - 1 }, "已賣出")}>
                    −1
                  </Btn>
                </>
              )}
              <input
                type="number"
                min={0.7}
                max={1.5}
                step={0.05}
                value={rateOf(a, p.id)}
                style="width:64px"
                onChange={(e) => act("rate", { type: p.id, mult: Number((e.target as HTMLInputElement).value) }, "已更新倍率")}
              />
            </div>
          );
        })}
      </Card>

      {a.log.length > 0 && (
        <Card title="近況">
          {a.log
            .slice(-6)
            .reverse()
            .map((l, i) => (
              <div key={i} class="dim">
                {l.text}
              </div>
            ))}
        </Card>
      )}
        </>
      )}
    </div>
  );
}
