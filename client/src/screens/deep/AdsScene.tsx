// ads 的專屬畫面（第一期：候選案收件匣、在檔合約、版位與刊例倍率）。設計見 docs/venture-ads.md；框架見 docs/venture-deep-framework.md。
// 歸「ads」那個子對話所有。送動作：run({ type: "ventureAct", kind: vkey, action, args }, "已…")。
import { dayOfTick, worldEntity } from "@coidle/shared";
import {
  AD_STAGES,
  COUNTER_MIN_STAGE,
  CPM_MIN_STAGE,
  OBJECTIVE_LABEL,
  PLACEMENTS,
  PLACEMENT_BY_ID,
  boardCount,
  isImageObjective,
  placementMax,
  rateOf,
  repName,
  totalNoise,
  type AdLead,
  type AdsDeep,
  type AdsPlacementId,
} from "../../../../shared/src/game/deep/adsData";
import { Btn, Card, Chip } from "../../components/ui";
import { money } from "../../format";
import { run } from "../../store";
import type { DeepSceneProps } from "./index";

const nameOf = (entity: string): string => worldEntity(entity)?.name ?? entity;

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

export function AdsScene({ s, v, vkey }: DeepSceneProps) {
  const a = v.deep?.ads as AdsDeep | undefined;
  const day = dayOfTick(s.tick);
  const act = (action: string, args: Record<string, unknown>, ok: string) => run({ type: "ventureAct", kind: vkey, action, args }, ok);
  if (!a) {
    return (
      <Card title="📺 媒體網">
        <p class="dim">這個廣告事業還是舊版的簡易玩法。升級後有候選案、合約、曝光保證與更多種版位（不花錢，之後不能退回）。</p>
        <Btn kind="primary" onClick={() => act("upgrade", {}, "已升級為媒體網")}>升級為媒體網</Btn>
      </Card>
    );
  }
  const stage = AD_STAGES.find((x) => x.n === a.stage);
  const next = AD_STAGES.find((x) => x.n === a.stage + 1);
  return (
    <div class="ads-scene">
      <Card
        title={`📺 媒體網 M${a.stage}・${stage?.name ?? ""}`}
        right={<Chip tone="cyan">口碑 {a.rep.toFixed(1)}（{repName(a.rep)}）</Chip>}
      >
        <p class="dim">
          媒體分 {Math.round(a.score).toLocaleString("en-US")}
          {next ? `（下一階 M${next.n} 要 ${next.score.toLocaleString("en-US")} 分、商場 Lv.${next.level}）` : "（已是目前最高階）"}。嫌吵點數 {totalNoise(a, v.assets).toFixed(1)}，曝光飽和度 {Math.round((a.sat ?? 1) * 100)}%。
        </p>
      </Card>

      <Card title={`候選案（${a.leads.length}/5）`}>
        {a.leads.length === 0 && <p class="dim">今天沒有廣告主上門。口碑與媒體網階段越高，上門的越多。</p>}
        {a.leads.map((l) => {
          const alloc = defaultAlloc(a, v.assets, l);
          const imageNoStudio = isImageObjective(l.objective) && (v.assets.studio ?? 0) === 0;
          const can = Object.keys(alloc).length > 0;
          return (
            <div key={l.id} class="row" style="margin-bottom:8px">
              <div>
                <strong>{nameOf(l.advertiser)}</strong> <Chip tone="dim">{OBJECTIVE_LABEL[l.objective]}</Chip> <Chip tone="amber">預算 {money(l.budget)}／天</Chip>{" "}
                <Chip>{l.termDays} 天</Chip> {l.cpmMult && <Chip tone="green">已加價 +{Math.round((l.cpmMult - 1) * 100)}%</Chip>}
                <div class="dim">想要：{allocText(l.want)}・熱度 {Math.round(l.eagerness * 100)}・{l.expireDay - day} 天後離開</div>
              </div>
              <div>
                <Btn small kind="primary" disabled={!can} onClick={() => act("sign", { leadId: l.id, alloc }, "已簽約")}>簽約（{allocText(alloc)}）</Btn>
                {a.stage >= CPM_MIN_STAGE && (
                  <Btn small disabled={!can} onClick={() => act("sign", { leadId: l.id, alloc, billing: "cpm" }, "已簽約（曝光保證）")}>
                    保證曝光
                  </Btn>
                )}
                {a.stage >= COUNTER_MIN_STAGE && !l.countered && [1.1, 1.2, 1.3].map((st) => (
                  <Btn key={st} small kind="ghost" onClick={() => act("counter", { leadId: l.id, step: st }, "已還價")}>+{Math.round((st - 1) * 100)}%</Btn>
                ))}
                <Btn small kind="ghost" onClick={() => act("decline", { leadId: l.id }, "已婉拒")}>婉拒</Btn>
                {imageNoStudio && <span class="dim">（形象廣告建議有內容製作室）</span>}
              </div>
            </div>
          );
        })}
      </Card>

      <Card title={`在檔合約（${a.contracts.length}）`}>
        {a.contracts.length === 0 && <p class="dim">還沒有簽約。</p>}
        {a.contracts.map((c) => {
          const canRenew = !c.renewed && day >= c.endDay - 3 && day < c.endDay;
          return (
            <div key={c.id} class="row" style="margin-bottom:8px">
              <div>
                <strong>{nameOf(c.advertiser)}</strong> <Chip tone={c.sat >= 70 ? "green" : c.sat >= 40 ? "amber" : "red"}>滿意 {Math.round(c.sat)}</Chip>{" "}
                <Chip>{c.billing === "cpm" ? `保證曝光 ${Math.round(c.guaranteed).toLocaleString("en-US")}/天` : `固定 ${money(c.fee)}/天`}</Chip>
                <div class="dim">
                  {allocText(c.alloc)}・{c.startDay > day ? `${c.startDay - day} 天後開檔` : `剩 ${c.endDay - day} 天`}・已收 {money(c.paid)}
                  {c.owed > 0 ? `・欠量 ${Math.round(c.owed).toLocaleString("en-US")}` : ""}
                </div>
              </div>
              <div>
                {canRenew && (
                  <>
                    <Btn small kind="primary" onClick={() => act("renew", { contractId: c.id, mode: "renew" }, "已續約")}>續約</Btn>
                    <Btn small onClick={() => act("renew", { contractId: c.id, mode: "raise" }, "已談加價續約")}>加價 10%</Btn>
                    <Btn small kind="ghost" onClick={() => act("renew", { contractId: c.id, mode: "release" }, "已讓位")}>不續</Btn>
                  </>
                )}
                <Btn small kind="danger" onClick={() => act("terminate", { contractId: c.id }, "已撤檔")}>撤檔</Btn>
              </div>
            </div>
          );
        })}
      </Card>

      <Card title="版位與刊例倍率">
        <p class="dim">天吊屏與製作室在下方資產列買賣；其他版位依媒體網階段解鎖。倍率約 ×1.2 內廣告主接受。</p>
        {PLACEMENTS.map((p) => {
          const n = boardCount(a, v.assets, p.id);
          const max = placementMax(p.id, s.level);
          const locked = a.stage < p.stage;
          return (
            <div key={p.id} class="row" style="margin-bottom:4px">
              <div>
                {p.icon} {p.name} <Chip>{n}/{max} 面</Chip> {locked && <Chip tone="dim">M{p.stage} 解鎖</Chip>} <span class="dim">{money(p.cost)}／面・嫌吵 {p.noise}</span>
              </div>
              <div>
                {p.id !== "screens" && (
                  <>
                    <Btn small disabled={locked || n >= max || (v.cash ?? s.funds) < p.cost} onClick={() => act("setBoard", { type: p.id, n: n + 1 }, "已買進")}>＋1</Btn>
                    <Btn small kind="ghost" disabled={n <= 0} onClick={() => act("setBoard", { type: p.id, n: n - 1 }, "已賣出")}>−1</Btn>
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
            </div>
          );
        })}
      </Card>

      {a.log.length > 0 && (
        <Card title="近況">
          {a.log.slice(-6).reverse().map((l, i) => (
            <div key={i} class="dim">{l.text}</div>
          ))}
        </Card>
      )}
    </div>
  );
}
