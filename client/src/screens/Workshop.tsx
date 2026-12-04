import { signal } from "@preact/signals";
import { useEffect, useState } from "preact/hooks";
import {
  CATEGORY_BY_ID,
  EXCESS_TAG,
  PERSONA_BY_ID,
  REFINE_COST_RATE,
  REFINE_TOPICS,
  REFINE_MAX,
  REFINE_TICKS,
  AUTO_RND_COST,
  RND_BASE_COST,
  RND_PACE,
  RND_TICKS,
  RND_TICKS_SPECIAL,
  SLOT_KINDS,
  TAG_BY_ID,
  WORKSHOP_INFO,
  ZONES,
  workshopWords,
  briefRatio,
  comboKey,
  dishFitsShop,
  ingredientFitsCategory,
  MID_BY_ID,
  menuSlots,
  rndCostOf,
  type Dish,
  type IngredientInfo,
  type PublicMallState,
  type RndOutcome,
  type RndPace,
  type Shop,
  type SlotKind,
  type Tasting,
} from "@coidle/shared";
import { Btn, Card, Chip, Empty, Meter } from "../components/ui";
import { clockText, dateText, gameDeadline, gameDuration, money } from "../format";
import { PERSONA_ICONS } from "../icons";
import { FLOOR_LABELS } from "../stage/adapter";
import { run, state } from "../store";

/** 從別處（例如店面面板的「去工坊研發」）指定要先看哪一間店；工坊讀過就清掉 */
export const workshopFocus = signal<string | null>(null);

type Sub = "rnd" | "menu" | "book" | "notes";
/** 分頁名稱依店的業態換說法（餐飲＝菜單／食譜本，零售＝陳列／樣品簿…；混著開就用中性說法） */
const subsFor = (w: { menu: string; book: string }): { id: Sub; label: string }[] => [
  { id: "rnd", label: "🧪 研發" },
  { id: "menu", label: `${w.menu === "菜單" ? "🍽️" : "🏷️"} ${w.menu}` },
  { id: "book", label: `📖 ${w.book}` },
  { id: "notes", label: "🗒️ 筆記" },
];

const OUTCOME: Record<RndOutcome, { label: string; tone: "green" | "cyan" | "red" | "amber" }> = {
  signature: { label: "🌟 招牌誕生", tone: "green" },
  original: { label: "普通創作", tone: "cyan" },
  flop: { label: "搭配失衡", tone: "red" },
  burnt: { label: "手滑失敗", tone: "red" },
  almost: { label: "差一點點", tone: "amber" },
};

function directShops(s: PublicMallState): Shop[] {
  return s.shops.filter((x) => x.mode === "direct");
}

/** 店面在哪一層（區域）：先看實際蓋在哪個店面格，找不到就用業態預設的區域 */
export function zoneOfShop(s: PublicMallState, shop: Shop): string {
  return s.slots.find((x) => x.id === shop.slot)?.zone ?? CATEGORY_BY_ID[shop.category]?.zone ?? "";
}

export function floorTitle(zoneId: string): string {
  const z = ZONES.find((x) => x.id === zoneId);
  return `${FLOOR_LABELS[zoneId] ?? zoneId} ${(z?.name ?? "").replace(/^(?:B1|\d+F)\s/, "")}`.trim();
}

/** 有直營店的樓層（照樓層順序） */
function floorsWithShops(s: PublicMallState, shops: Shop[]): string[] {
  const have = new Set(shops.map((x) => zoneOfShop(s, x)));
  return ZONES.map((z) => z.id).filter((id) => have.has(id));
}

function ingName(s: PublicMallState, id: string | undefined): string {
  return (id && s.workshop.ingredients.find((i) => i.id === id)?.name) || "？";
}

function TagChips({ group, tags }: { group: keyof typeof TAG_BY_ID; tags: string[] }) {
  return (
    <>
      {tags.map((t) => (
        <Chip key={t} tone="cyan">
          {TAG_BY_ID[group][t]?.name ?? t}
        </Chip>
      ))}
    </>
  );
}

function AppealChips({ dish }: { dish: Pick<Dish, "appeal"> }) {
  const top = Object.entries(dish.appeal)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);
  if (top.length === 0) return <span class="small dim">沒有特別偏好的客群</span>;
  return (
    <>
      {top.map(([p, v]) => (
        <Chip key={p} tone="pink">
          {PERSONA_ICONS[p] ?? ""} {PERSONA_BY_ID[p as keyof typeof PERSONA_BY_ID]?.name} {Math.round(v * 100)}
        </Chip>
      ))}
    </>
  );
}

function TastingCard({ s, t }: { s: PublicMallState; t: Tasting }) {
  const shop = s.shops.find((x) => x.id === t.shopId);
  const dish = t.dishId ? s.workshop.dishes.find((d) => d.id === t.dishId) : undefined;
  if (!shop) return null;
  const o = OUTCOME[t.outcome];
  const full = shop.menu.length >= menuSlots(shop.level);
  const w = WORKSHOP_INFO[CATEGORY_BY_ID[shop.category]?.group ?? "food"];
  return (
    <div class="alert cyan">
      <div class="row between">
        <h4>
          {w.icon} 「{shop.name}」的{w.tasting}結果
        </h4>
        <Chip tone={o.tone}>{o.label}</Chip>
      </div>
      {dish && (
        <p>
          {dish.icon} <b>{dish.name}</b>　品質 {dish.quality}
        </p>
      )}
      {t.feedback.map((f, i) => (
        <p class="small" key={i}>
          {f}
        </p>
      ))}
      {t.clue && <p class="small">💡 {t.clue}</p>}
      {t.tips && t.tips.length > 0 && (
        <div class="small">
          <b>🔧 想做得更好：</b>
          <ul style={{ margin: "2px 0 0 18px", padding: 0 }}>
            {t.tips.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </div>
      )}
      {t.brief && (
        <p class="small">
          🎯 題目「{t.brief.title}」達成 {Math.round(t.brief.ratio * 100)}%
        </p>
      )}
      <div class="row">
        {dish ? (
          <>
            <Btn small kind="primary" disabled={full} title={full ? `${w.menu}滿了，先到上方「${w.menu}」分頁換掉一個` : ""} onClick={() => run({ type: "tastingAction", uid: t.uid, action: "list" }, "上架了")}>
              上架到{w.menu}
            </Btn>
            <Btn small onClick={() => run({ type: "tastingAction", uid: t.uid, action: "keep" })}>
              收進{w.book}
            </Btn>
            {!dish.signature && (
              <Btn small onClick={() => run({ type: "tastingAction", uid: t.uid, action: "discard" })}>
                丟掉
              </Btn>
            )}
          </>
        ) : (
          <Btn small onClick={() => run({ type: "tastingAction", uid: t.uid, action: "keep" })}>
            知道了
          </Btn>
        )}
      </div>
    </div>
  );
}

function tagLine(group: keyof typeof TAG_BY_ID, tags: Record<string, number> | undefined): string {
  return Object.entries(tags ?? {})
    .sort((a, b) => b[1] - a[1])
    .map(([t, v]) => `${TAG_BY_ID[group][t]?.name ?? t}${v}`)
    .join(" ");
}

function IngredientButton({ d, picked, onPick }: { d: IngredientInfo; picked: boolean; onPick: () => void }) {
  return (
    <button class={`zone-tab ${picked ? "active" : ""}`} onClick={onPick} title={d.desc}>
      {d.icon} {d.name}
      <small class="dim"> ¥{d.cost.toLocaleString()}</small>
      {d.tags && <small> ·{tagLine(d.group, d.tags)}</small>}
    </button>
  );
}

/** 選到的素材加總出來的特性條：有題目就標出要求；超過上限會失衡 */
function TagBars({ group, totals, want }: { group: keyof typeof TAG_BY_ID; totals: Record<string, number>; want?: Record<string, number> }) {
  const ids = [...new Set([...Object.keys(want ?? {}), ...Object.entries(totals).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([k]) => k)])];
  if (ids.length === 0) return <p class="small dim">選好素材，這裡會即時加總各項特性。</p>;
  return (
    <div class="stack">
      {ids.map((t) => {
        const v = totals[t] ?? 0;
        const need = want?.[t];
        const over = v > EXCESS_TAG;
        const tone = over ? "red" : need !== undefined ? (v >= need ? "green" : "amber") : "cyan";
        return <Meter key={t} label={TAG_BY_ID[group][t]?.name ?? t} value={Math.min(100, (v / EXCESS_TAG) * 100)} hint={`${v}${need !== undefined ? `／要 ${need}` : ""}${over ? "（太多了）" : ""}`} tone={tone} />;
      })}
    </div>
  );
}

function Research({ s, shop }: { s: PublicMallState; shop: Shop }) {
  const cat = CATEGORY_BY_ID[shop.category]!;
  const info = WORKSHOP_INFO[cat.group];
  const [picks, setPicks] = useState<Partial<Record<SlotKind, string>>>({});
  const [pace, setPace] = useState<RndPace>("std");
  const [briefId, setBriefId] = useState<string | null>(null);
  const job = s.workshop.jobs.find((j) => j.shopId === shop.id);
  const pool = (k: SlotKind) => s.workshop.ingredients.filter((i) => ingredientFitsCategory(i, shop.category) && i.slot === k);
  const chosen = SLOT_KINDS.map((k) => s.workshop.ingredients.find((i) => i.id === picks[k])).filter((x): x is IngredientInfo => !!x);
  const P = RND_PACE[pace];
  const cost = Math.round(rndCostOf(cat.group, chosen.map((c) => c.cost)) * P.cost);
  const ticks = Math.round((picks.special ? RND_TICKS_SPECIAL : RND_TICKS) * P.time);
  const ready = !!picks.base && !!picks.season && !!picks.method;
  const prev = ready ? s.workshop.tried[comboKey(shop.category, picks)] : undefined;
  const blocked = prev === "signature" || prev === "original" || prev === "flop";
  const skill = s.workshop.skill[shop.id] ?? 0;
  const briefs = (s.workshop.briefs ?? []).filter((b) => b.category === shop.category && b.expireTick > s.tick);
  const brief = briefs.find((b) => b.id === briefId);
  const totals: Record<string, number> = {};
  for (const c of chosen) for (const [t, v] of Object.entries(c.tags ?? {})) totals[t] = (totals[t] ?? 0) + v;
  const ratio = brief ? briefRatio(brief.want, totals) : 0;
  const overTag = Object.entries(totals).find(([, v]) => v > EXCESS_TAG)?.[0];

  if (job) {
    const total = job.endTick - job.startTick;
    const done = Math.min(100, ((s.tick - job.startTick) / total) * 100);
    const refining = job.refine ? s.workshop.dishes.find((d) => d.id === job.refine) : undefined;
    return (
      <Card title={`${info.icon} ${refining ? "精進" : info.name}進行中`}>
        <div class="stack">
          {refining ? (
            <p class="small">
              🔧 正在精進 {refining.icon}「{refining.name}」（第 {(refining.version ?? 0) + 1} 次）
            </p>
          ) : (
            <p class="small">{SLOT_KINDS.filter((k) => job.picks[k]).map((k) => `${info.slots[k]}：${ingName(s, job.picks[k])}`).join("　")}</p>
          )}
          {job.auto && <p class="small dim">🧑‍🍳 請人試作：素材由對方挑選，品質略低，費用多 30%。</p>}
          {job.pace && <p class="small dim">節奏：{RND_PACE[job.pace].label}（{RND_PACE[job.pace].hint}）</p>}
          {job.brief && <p class="small">🎯 題目：{job.brief.title}</p>}
          <Meter label="進度" value={done} hint={`到${gameDeadline(job.endTick, s.tick)}（離線也會繼續）`} tone="cyan" />
          {job.mid && MID_BY_ID[job.mid.kind] && (
            <div class="stack">
              <b>
                {MID_BY_ID[job.mid.kind]!.icon} {MID_BY_ID[job.mid.kind]!.title}
              </b>
              <p class="small dim">{MID_BY_ID[job.mid.kind]!.text}</p>
              {job.mid.pick ? (
                <p class="small">
                  {job.mid.auto ? "沒人處理，自動採預設：" : "已處理："}
                  {MID_BY_ID[job.mid.kind]!.options.find((o) => o.id === job.mid!.pick)?.label}
                </p>
              ) : (
                <div class="stack">
                  {MID_BY_ID[job.mid.kind]!.options.map((o) => (
                    <Btn key={o.id} small kind={o.id === MID_BY_ID[job.mid!.kind]!.defaultOption ? "ghost" : "primary"} onClick={() => run({ type: "resolveRndEvent", shopId: shop.id, optionId: o.id }, "已處理")}>
                      {o.label}　<span class="small dim">{o.hint}{o.id === MID_BY_ID[job.mid!.kind]!.defaultOption ? "（預設）" : ""}</span>
                    </Btn>
                  ))}
                </div>
              )}
            </div>
          )}
          <div class="row">
            <Btn small kind="danger" onClick={() => run({ type: "cancelRnd", shopId: shop.id }, "已取消，退回一半費用")}>
              取消（退回一半）
            </Btn>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card title={`${info.icon} ${info.name}`} right={<span class="small dim">{info.skill}經驗 {skill}</span>}>
      <div class="stack">
        <p class="small dim">
          素材的特性分數看得到，選好就即時加總。搭配沒有運氣成分：特性有一項超過 {EXCESS_TAG} 會失衡；某些特性組合會做出隱藏的招牌（線索在「筆記」）。
        </p>
        <div>
          <div class="small dim">🎯 題目（選填，用一次就沒了；做到會加品質與該客群的吸引力）</div>
          {briefs.length === 0 ? (
            <p class="small dim">目前沒有題目，新的一天會補上。</p>
          ) : (
            <nav class="zones">
              {briefs.map((b) => (
                <button key={b.id} class={`zone-tab ${briefId === b.id ? "active" : ""}`} onClick={() => setBriefId(briefId === b.id ? null : b.id)} title={`${gameDeadline(b.expireTick, s.tick)}前有效`}>
                  {PERSONA_ICONS[b.persona] ?? ""} {b.title}
                </button>
              ))}
            </nav>
          )}
        </div>
        {SLOT_KINDS.map((k) => (
          <div key={k}>
            <div class="small dim">
              {info.slots[k]}
              {k === "special" ? "（選填）" : ""}
            </div>
            <nav class="zones">
              {pool(k).map((d) => (
                <IngredientButton key={d.id} d={d} picked={picks[k] === d.id} onPick={() => setPicks((p) => ({ ...p, [k]: p[k] === d.id ? undefined : d.id }))} />
              ))}
            </nav>
          </div>
        ))}
        <TagBars group={cat.group} totals={totals} want={brief?.want} />
        {brief && chosen.length > 0 && <p class="small">🎯 達成度 {Math.round(ratio * 100)}%{ratio >= 0.999 ? "：完全符合，品質＋6" : ratio >= 0.5 ? "：大致符合，有部分加成" : "：還不夠（要過半才有加成）"}</p>}
        {overTag && <p class="small">⚠️ {TAG_BY_ID[cat.group][overTag]?.much ?? "搭配失衡"}——這樣會失敗，換掉一個素材。</p>}
        {prev && <p class="small">⚠️ 這個組合你試過了：{OUTCOME[prev].label}。{prev === "original" ? "可以到「{info.book}」精進那個作品。" : "換個搭配吧。"}</p>}
        <div>
          <div class="small dim">節奏</div>
          <nav class="zones">
            {(Object.keys(RND_PACE) as RndPace[]).map((p) => (
              <button key={p} class={`zone-tab ${pace === p ? "active" : ""}`} onClick={() => setPace(p)} title={RND_PACE[p].hint}>
                {RND_PACE[p].label} <small class="dim">{RND_PACE[p].hint}</small>
              </button>
            ))}
          </nav>
        </div>
        <p class="small dim">
          費用 {money(ready ? cost : Math.round(RND_BASE_COST[cat.group] * P.cost))}　時間 {gameDuration(ticks)}
        </p>
        <div class="row">
          <Btn kind="primary" disabled={!ready || blocked || !!overTag || s.funds < cost} onClick={() => run({ type: "startRnd", shopId: shop.id, picks, pace, ...(briefId ? { briefId } : {}) }, "開始研發！")}>
            🧪 開始{info.verb}
          </Btn>
          <Btn small disabled={s.funds < Math.round(RND_BASE_COST[cat.group] * AUTO_RND_COST)} onClick={() => run({ type: "startRnd", shopId: shop.id, picks: {}, auto: true, ...(briefId ? { briefId } : {}) }, "已請人試作！")} title={`多花 30% 的錢請人代為試作：${briefId ? "對方會依你選的題目挑素材（不一定全中）" : "沒選題目就隨機搭一組還沒試過的素材"}，品質略低（−3）`}>
            🧑‍🍳 請人{info.verb}（費用 +30%）
          </Btn>
          <Btn small onClick={() => setPicks({})}>
            清空
          </Btn>
        </div>
      </div>
    </Card>
  );
}

function MenuView({ s, shop }: { s: PublicMallState; shop: Shop }) {
  const slots = menuSlots(shop.level);
  const avail = s.workshop.dishes.filter((d) => dishFitsShop(d, shop) && !shop.menu.some((e) => e.dishId === d.id));
  const [replace, setReplace] = useState<number | null>(null);
  const wd = WORKSHOP_INFO[CATEGORY_BY_ID[shop.category]?.group ?? "food"];
  return (
    <>
      <Card title={`${wd.menu === "菜單" ? "🍽️" : "🏷️"} 「${shop.name}」的${wd.menu}`} right={<span class="small dim">{shop.menu.length}／{slots} 欄</span>}>
        <div class="stack">
          {Array.from({ length: slots }, (_, i) => {
            const e = shop.menu[i];
            return e ? (
              <div class="rank" key={i}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div class="row between small">
                    <b>
                      {e.icon} {e.name} {e.signature && <Chip tone="green">招牌</Chip>}
                    </b>
                    <span>品質 {e.quality}</span>
                  </div>
                  <Meter label="新鮮度" value={e.novelty} hint={`${Math.round(e.novelty)}`} tone={e.novelty < 50 ? "amber" : "cyan"} />
                  <div class="row">
                    <AppealChips dish={e} />
                  </div>
                  <div class="row">
                    <Btn small onClick={() => run({ type: "unlistDish", shopId: shop.id, slotIndex: i })}>
                      下架
                    </Btn>
                    <Btn small onClick={() => setReplace(replace === i ? null : i)}>
                      {replace === i ? "取消更換" : "換一個"}
                    </Btn>
                  </div>
                </div>
              </div>
            ) : (
              <p class="small dim" key={i}>
                （空欄位）
              </p>
            );
          })}
        </div>
      </Card>
      <Card title="可以上架的作品">
        {avail.length === 0 ? (
          <Empty>{wd.book}裡沒有適合這間店的作品。到「研發」分頁做做看吧。</Empty>
        ) : (
          <div class="stack">
            {avail.map((d) => (
              <div class="row between" key={d.id}>
                <span class="small">
                  {d.icon} <b>{d.name}</b> {d.signature && <Chip tone="green">招牌</Chip>}　品質 {d.quality}　新鮮度 {Math.round(d.novelty)}
                </span>
                <Btn small kind="primary" disabled={shop.menu.length >= slots && replace === null} onClick={() => run({ type: "listDish", shopId: shop.id, dishId: d.id, slotIndex: replace ?? undefined }, "上架了")}>
                  {shop.menu.length >= slots ? (replace === null ? "先選要換掉的" : "換上去") : "上架"}
                </Btn>
              </div>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}

/** 這道作品是用哪些素材搭出來的，例如「主料：豬里肌　調味：柑橘汁　手法：酥炸」 */
function recipeLine(s: PublicMallState, d: Dish): string {
  const slots = WORKSHOP_INFO[d.group].slots;
  const parts = SLOT_KINDS.filter((k) => d.picks[k]).map((k) => `${slots[k]}：${ingName(s, d.picks[k])}`);
  return parts.join("　");
}

/** 食譜本裡的一道作品：可以直接上架到適合的店（菜單滿了就選一道換掉） */
function BookEntry({ s, d }: { s: PublicMallState; d: Dish }) {
  const [open, setOpen] = useState(false);
  const fitting = directShops(s).filter((x) => dishFitsShop(d, x));
  const listedIn = s.shops.filter((x) => x.menu.some((e) => e.dishId === d.id));
  const free = fitting.filter((x) => !x.menu.some((e) => e.dishId === d.id));
  const refineShop = d.madeShopId ? fitting.find((x) => x.id === d.madeShopId) : fitting[0];
  const refineCost = refineShop ? Math.round(RND_BASE_COST[d.group] * REFINE_COST_RATE) : 0;
  return (
    <div>
      <div class="row between">
        <b>
          {d.icon} {d.name} {d.signature && <Chip tone="green">招牌</Chip>}
        </b>
        <span class="small">品質 {d.quality}{(d.version ?? 0) > 0 ? `（精進 ${d.version}）` : ""}</span>
      </div>
      {d.briefTitle && <p class="small dim">🎯 為「{d.briefTitle}」而做</p>}
      <p class="small dim">{d.desc}（{d.madeAt}・{dateText(d.madeTick)}）</p>
      <p class="small">🧾 {recipeLine(s, d) || "（沒有素材紀錄）"}</p>
      {listedIn.length > 0 && <p class="small dim">上架中：{listedIn.map((x) => x.name).join("、")}</p>}
      <div class="row">
        <TagChips group={d.group} tags={d.tags} />
        <AppealChips dish={d} />
      </div>
      <div class="row">
        <Btn small kind="primary" disabled={free.length === 0} title={free.length === 0 ? "沒有適合的店，或已經在每間適合的店上架了" : ""} onClick={() => setOpen(!open)}>
          {open ? "收起" : "上架到…"}
        </Btn>
        {refineShop && (d.version ?? 0) < REFINE_MAX && d.group === "food" &&
          REFINE_TOPICS.filter((tp) => tp.id === "taste").map((tp) => (
            <Btn key={tp.id} small disabled={!!s.workshop.jobs.some((j) => j.shopId === refineShop.id) || s.funds < refineCost} title={`精進題目「${tp.name}」：${tp.hint}（同時品質＋、新鮮度回升）。花 ${money(refineCost)}、${gameDuration(REFINE_TICKS)}`} onClick={() => run({ type: "refineDish", shopId: refineShop.id, dishId: d.id, topic: tp.id }, `開始${tp.name}！`)}>
              🔧 {tp.name}（{d.version ?? 0}／{REFINE_MAX}）
            </Btn>
          ))}
        {refineShop && (d.version ?? 0) < REFINE_MAX && d.group !== "food" && (
          <Btn small disabled={!!s.workshop.jobs.some((j) => j.shopId === refineShop.id) || s.funds < refineCost} title={`再打磨一次：品質＋、新鮮度回升、之後退流行變慢。花 ${money(refineCost)}、${gameDuration(REFINE_TICKS)}`} onClick={() => run({ type: "refineDish", shopId: refineShop.id, dishId: d.id }, "開始精進！")}>
            🔧 精進（{d.version ?? 0}／{REFINE_MAX}）
          </Btn>
        )}
        {listedIn.length === 0 && !d.signature && (
          <Btn small onClick={() => run({ type: "discardDish", dishId: d.id })}>
            丟掉
          </Btn>
        )}
      </div>
      {open && (
        <div class="stack">
          {free.map((x) => {
            const slots = menuSlots(x.level);
            const full = x.menu.length >= slots;
            return (
              <div key={x.id}>
                <div class="row between small">
                  <span>
                    {floorTitle(zoneOfShop(s, x))}・<b>{x.name}</b>　{WORKSHOP_INFO[CATEGORY_BY_ID[x.category]?.group ?? "food"].menu} {x.menu.length}／{slots}
                  </span>
                  {!full && (
                    <Btn small kind="primary" onClick={() => run({ type: "listDish", shopId: x.id, dishId: d.id }, "上架了")}>
                      上架
                    </Btn>
                  )}
                </div>
                {full && (
                  <div class="row">
                    {x.menu.map((e, i) => (
                      <Btn key={e.dishId} small onClick={() => run({ type: "listDish", shopId: x.id, dishId: d.id, slotIndex: i }, "已換上去")}>
                        換掉「{e.name}」
                      </Btn>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Book({ s }: { s: PublicMallState }) {
  const dishes = s.workshop.dishes.slice().reverse();
  const w = workshopWords(directShops(s).map((x) => CATEGORY_BY_ID[x.category]?.group ?? "food"));
  return (
    <Card title={`📖 ${w.book}`} right={<span class="small dim">招牌 {s.workshop.discovered.length} 個</span>}>
      {dishes.length === 0 ? (
        <Empty>還沒有作品。做出第一個{w.noun}之後，會收在這裡。</Empty>
      ) : (
        <div class="stack">
          {dishes.map((d) => (
            <BookEntry key={d.id} s={s} d={d} />
          ))}
        </div>
      )}
    </Card>
  );
}

function Notes({ s, floor }: { s: PublicMallState; floor: string | undefined }) {
  // 素材圖鑑：只列所選樓層的業態，每個業態各自一組
  const cats = [...new Set(directShops(s).filter((x) => zoneOfShop(s, x) === floor).map((x) => x.category))].filter((c) => CATEGORY_BY_ID[c]);
  const clues = s.workshop.clues.slice().sort((a, b) => Number(a.solved) - Number(b.solved) || b.tick - a.tick);
  return (
    <>
      <Card title="💡 線索簿" right={<span class="small dim">客人、供應商與對手的閒聊裡藏著配方的方向</span>}>
        {clues.length === 0 ? (
          <Empty>還沒有線索。多和常客互動、認識供應商、刺探對手，會慢慢聽到一些。</Empty>
        ) : (
          <div class="log">
            <ul>
              {clues.map((c) => (
                <li key={c.id}>
                  <time>{c.solved ? "✅ 已解開" : c.source}</time>
                  <span class={c.solved ? "dim" : ""}>{c.text}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
      <Card title="🧾 實驗紀錄">
        {s.workshop.log.length === 0 ? (
          <Empty>還沒做過研發。</Empty>
        ) : (
          <div class="log">
            <ul>
              {s.workshop.log
                .slice()
                .reverse()
                .slice(0, 15)
                .map((l, i) => (
                  <li key={i}>
                    <time>
                      {dateText(l.tick)} {clockText(l.tick)}
                    </time>
                    <span>
                      「{l.shopName}」{SLOT_KINDS.filter((k) => l.picks[k]).map((k) => ingName(s, l.picks[k])).join("＋")} → {OUTCOME[l.outcome].label}
                      {l.dishName ? `《${l.dishName}》` : ""}：{l.feedback.join(" ")}
                    </span>
                  </li>
                ))}
            </ul>
          </div>
        )}
      </Card>
      <Card title="🥬 素材圖鑑" right={<span class="small dim">{floor ? floorTitle(floor) : ""}</span>}>
        {cats.length === 0 ? (
          <Empty>這一層還沒有直營的店。</Empty>
        ) : (
          <div class="stack">
            {cats.map((c) => {
              const cat = CATEGORY_BY_ID[c]!;
              const g = cat.group;
              const list = s.workshop.ingredients.filter((i) => ingredientFitsCategory(i, c));
              return (
                <div key={c}>
                  <b class="small">
                    {WORKSHOP_INFO[g].icon} {cat.name}　<span class="dim">{list.length} 種</span>
                  </b>
                  {list.map((i) => (
                    <p class="small" key={i.id}>
                      {i.icon} {i.name}（{WORKSHOP_INFO[g].slots[i.slot]}）— <span class="dim">{i.desc}</span>{" "}
                      <Chip tone="cyan">{tagLine(g, i.tags)}</Chip>
                    </p>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </>
  );
}

export function Workshop() {
  const s = state.value;
  const [sub, setSub] = useState<Sub>("rnd");
  const [floorId, setFloorId] = useState<string | null>(null);
  /** 每一層各自記得上次選的店 */
  const [shopByFloor, setShopByFloor] = useState<Record<string, string>>({});

  // 別處指定要看的店：切到它那一層、選到它，然後清掉
  const focus = workshopFocus.value;
  useEffect(() => {
    const cur = state.value;
    if (!focus || !cur) return;
    const target = directShops(cur).find((x) => x.id === focus);
    if (target) {
      const z = zoneOfShop(cur, target);
      setFloorId(z);
      setShopByFloor((m) => ({ ...m, [z]: target.id }));
      setSub("rnd");
    }
    workshopFocus.value = null;
  }, [focus]);

  if (!s) return null;
  const allShops = directShops(s);
  const floors = floorsWithShops(s, allShops);
  const floor = floorId && floors.includes(floorId) ? floorId : floors[0];
  const words = workshopWords(allShops.map((x) => CATEGORY_BY_ID[x.category]?.group ?? "food"));
  const shops = allShops.filter((x) => zoneOfShop(s, x) === floor);
  const shop = shops.find((x) => x.id === shopByFloor[floor ?? ""]) ?? shops[0];
  const floorBadge = (z: string): string => {
    const here = allShops.filter((x) => zoneOfShop(s, x) === z);
    const working = here.some((x) => s.workshop.jobs.some((j) => j.shopId === x.id));
    const tasting = here.some((x) => s.workshop.tastings.some((t) => t.shopId === x.id));
    return `${working ? " ⏳" : ""}${tasting ? " 📋" : ""}`;
  };

  return (
    <>
      {s.workshop.tastings.map((t) => (
        <TastingCard key={t.uid} s={s} t={t} />
      ))}
      <nav class="zones" aria-label="工坊">
        {subsFor(words).map((x) => (
          <button key={x.id} class={`zone-tab ${sub === x.id ? "active" : ""}`} onClick={() => setSub(x.id)}>
            {x.label}
          </button>
        ))}
      </nav>
      {sub !== "book" && floors.length > 0 && (
        <nav class="zones" aria-label="選擇樓層">
          {floors.map((z) => (
            <button key={z} class={`zone-tab ${floor === z ? "active" : ""}`} onClick={() => setFloorId(z)}>
              {floorTitle(z)}
              {floorBadge(z)}
            </button>
          ))}
        </nav>
      )}
      {(sub === "rnd" || sub === "menu") && (
        <nav class="zones" aria-label="選擇店面">
          {shops.map((x) => (
            <button key={x.id} class={`zone-tab ${shop?.id === x.id ? "active" : ""}`} onClick={() => setShopByFloor({ ...shopByFloor, [floor ?? ""]: x.id })}>
              {WORKSHOP_INFO[CATEGORY_BY_ID[x.category]!.group].icon} {x.name}
              {s.workshop.jobs.some((j) => j.shopId === x.id) ? " ⏳" : ""}
              {s.workshop.tastings.some((t) => t.shopId === x.id) ? " 📋" : ""}
            </button>
          ))}
        </nav>
      )}
      {sub === "rnd" && (shop ? <Research key={shop.id} s={s} shop={shop} /> : <Empty>還沒有直營的店。</Empty>)}
      {sub === "menu" && (shop ? <MenuView key={shop.id} s={s} shop={shop} /> : <Empty>還沒有直營的店。</Empty>)}
      {sub === "book" && <Book s={s} />}
      {sub === "notes" && <Notes s={s} floor={floor} />}
    </>
  );
}
