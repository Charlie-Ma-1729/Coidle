import { useEffect, useState } from "preact/hooks";
import {
  CATEGORY_BY_ID,
  SHORTAGE,
  shopWagePerDay,
  MAX_SHOP_LEVEL,
  refreshCostOf,
  RUSH_PREMIUM,
  SHOCK_KINDS,
  SMART_COVER_DAYS,
  SUPPLY_LEAD_TICKS,
  SUPPLY_LOT,
  coverDays,
  restockPlan,
  shopLedger,
  timeInfo,
  storageCap,
  upgradeCostOf,
  UPGRADE_TICKS,
  categoryHasStock,
  chosenSupplier,
  currentUnitCost,
  familyOf,
  PRICE_TOLERANCE, techFx,
  PRICE_MIN,
  PRICE_HARD_MAX,
  SHOP_NAME_MAX,
  nameDraw,
  shopNameScore,
  BRAND_TIER_NAME,
  brandByName,
  TERMINATE_PENALTY,
  leaseRemainingRent,
  spanFactor,
  BIG_UNLOCK,
  PERSONA_BY_ID,
  ZONE_BY_ID,
  isLiveSlot,
  moveQuote,
  convertQuote,
  enlargeQuote,
  footprintOf,
  openPlanEnabled,
  planResizeOccupied,
  inviteFee,
  leaseEnabled,
  TAKEOVER_INVITE_RATE,
  convertTargets,
  isCategoryAvailable,
  slotBusy,
  slotSpan,
  type Shop,
} from "@coidle/shared";
import { Btn, Card, Chip, Field, Meter, Sheet } from "../components/ui";
import { gameDuration, money, num } from "../format";
import { categoryIcon } from "../icons";
import { run, state } from "../store";
import { GroupChip } from "../ui/GroupChip";
import { SynergyLines } from "../ui/SynergyLines";
import { PersonaTags } from "../ui/PersonaTags";
import { CancelBuild } from "../ui/CancelBuild";
import { FLOOR_LABELS } from "../stage/adapter";
import { confirmThen } from "../components/ConfirmHost";

function NumberInput(props: { value: number; onChange: (v: number) => void; step?: number; min?: number }) {
  return (
    <input
      type="number"
      inputMode="numeric"
      value={props.value}
      step={props.step}
      min={props.min ?? 0}
      onInput={(e) => props.onChange(Number((e.target as HTMLInputElement).value))}
    />
  );
}

/** 搬遷：選一個空店面，顯示費用與工期；搬遷期間歇業 */
function MoveCard({ shop }: { shop: Shop }) {
  const s = state.value!;
  const cat = CATEGORY_BY_ID[shop.category]!;
  const from = s.slots[shop.slot];
  const moving = s.builds.some((b) => b.shopId === shop.id);
  const free = s.slots.filter((x) => x.id !== shop.slot && x.zone === from?.zone && isLiveSlot(x) && slotSpan(x) === 1 && !slotBusy(s, x));
  const [to, setTo] = useState<number | null>(null);
  const dest = free.find((x) => x.id === to) ?? free[0] ?? null;
  const q = dest ? moveQuote(cat.buildCost, cat.buildTicks, 1) : null;
  const label = (x: (typeof free)[number]) => `${FLOOR_LABELS[x.zone] ?? ""} #${x.id + 1}`;
  return (
    <Card title="🚚 搬遷">
      <div class="stack">
        <p class="small dim">把店搬到同一層樓的另一個空店面：要付搬遷費、搬遷期間歇業；庫存、等級與上架品都會帶過去。</p>
        {free.length === 0 ? (
          <p class="small dim">這一層沒有空店面可搬（先擴建或讓別間店歇業）。</p>
        ) : (
          <div class="row small">
            <span class="dim">店面：</span>
            {free.map((x) => (
              <button key={x.id} class={`zone-tab ${dest?.id === x.id ? "active" : ""}`} onClick={() => setTo(x.id)}>
                {label(x)}
              </button>
            ))}
          </div>
        )}
        <Btn
          disabled={!dest || !q || moving || s.funds < q.cost}
          onClick={() => dest && q && confirmThen(`把「${shop.name}」搬到${label(dest)}？\n搬遷費 ${money(q.cost)}，現在就會扣款；搬遷${gameDuration(q.ticks)}，期間歇業。`, () => run({ type: "moveShop", shopId: shop.id, toSlot: dest.id }, "開始搬遷"))}
        >
          {moving ? "施工中…" : q ? `搬遷（${money(q.cost)}・${gameDuration(q.ticks)}）` : "搬遷"}
        </Btn>
        {s.builds.filter((b) => b.kind === "move" && b.shopId === shop.id).map((b) => (
          <CancelBuild key={b.id} build={b} />
        ))}
      </div>
    </Card>
  );
}

/** 改建：同一大類換業態，保留大小與等級，完工後新鮮感全滿 */
function ConvertCard({ shop }: { shop: Shop }) {
  const s = state.value!;
  const targets = convertTargets(shop).filter((c) => isCategoryAvailable(s, c.id));
  const task = s.builds.find((b) => b.shopId === shop.id);
  const researching = s.workshop.jobs.some((j) => j.shopId === shop.id);
  const [pick, setPick] = useState<string | null>(null);
  const to = targets.find((c) => c.id === pick) ?? targets[0];
  const q = to ? convertQuote(shop, to) : null;
  if (!to || !q) return null;
  return (
    <Card title="🛠️ 改建">
      <div class="stack">
        <p class="small dim">直接換成同一大類的其他業態：保留店面大小與 Lv.{shop.level}，完工後新鮮感全滿；施工期間歇業，庫存、上架品與補貨設定重新開始。</p>
        <div class="row small">
          {targets.map((c) => (
            <button key={c.id} class={`zone-tab ${to.id === c.id ? "active" : ""}`} onClick={() => setPick(c.id)}>
              {c.name}
            </button>
          ))}
        </div>
        <Btn
          disabled={!!task || researching || s.funds < q.cost}
          onClick={() => confirmThen(`把「${shop.name}」改建成${to.name}？\n改建費 ${money(q.cost)}（歇業重蓋要 ${money(q.rebuild)}），施工${gameDuration(q.ticks)}。`, () => run({ type: "convertShop", shopId: shop.id, category: to.id }, "開始改建"))}
        >
          {task?.kind === "convert" ? "改建中…" : `改建（${money(q.cost)}・${gameDuration(q.ticks)}）`}
        </Btn>
        {researching && <p class="small dim">這間店正在研發，完成或取消後才能改建。</p>}
        {task?.kind === "convert" && <CancelBuild build={task} />}
      </div>
    </Card>
  );
}

/** 直營店改招商：付較低的洽談費，同業態品牌三選一，接手這個位置並沿用等級 */
function TakeoverCard({ shop }: { shop: Shop }) {
  const s = state.value!;
  if (!leaseEnabled(s)) return null;
  const fee = Math.round((inviteFee(shop.category, shop.span ?? 1, s.level) * TAKEOVER_INVITE_RATE) / 1000) * 1000;
  const invited = (s.leasing.invites ?? []).some((i) => i.category === shop.category) || s.leasing.candidates.some((c) => c.category === shop.category);
  return (
    <Card title="🤝 改招商">
      <div class="stack">
        <p class="small dim">邀同業態的品牌接手這個位置（最多 3 家挑 1 家），沿用 Lv.{shop.level}。簽約前照常營業；到「招商」頁簽約或婉拒。</p>
        <Btn
          disabled={invited || s.funds < fee || s.builds.some((b) => b.shopId === shop.id)}
          onClick={() => confirmThen(`付洽談費 ${money(fee)}，替「${shop.name}」招商？`, () => run({ type: "inviteTenant", category: shop.category, shopId: shop.id }, "已發出邀約"))}
        >
          {invited ? "這個業態已在洽談中" : `招商（洽談費 ${money(fee)}）`}
        </Btn>
      </div>
    </Card>
  );
}

/** 小店原地擴成大店 */
function EnlargeCard({ shop }: { shop: Shop }) {
  const s = state.value!;
  const task = s.builds.find((b) => b.shopId === shop.id);
  if (!openPlanEnabled(s) || !footprintOf({ id: shop.category }).options.includes(2) || ((shop.span ?? 1) !== 1 && task?.kind !== "enlarge")) return null;
  const q = enlargeQuote(shop);
  const rp = task ? null : planResizeOccupied(s, shop.slot, 2);
  return (
    <Card title="↔️ 原地擴成大店">
      <div class="stack">
        <p class="small dim">併下旁邊一個空店面變成 2 格大店：只付大小店的投資差額，等級、庫存、上架品都保留；施工期間歇業。</p>
        {rp && !rp.ok && <p class="small dim">{rp.error}</p>}
        <Btn
          disabled={!!task || !rp?.ok || s.funds < q.cost}
          onClick={() => confirmThen(`把「${shop.name}」擴成大店？\n擴建費 ${money(q.cost)}，施工${gameDuration(q.ticks)}。`, () => run({ type: "enlargeShop", shopId: shop.id }, "開始擴建"))}
        >
          {task?.kind === "enlarge" ? "擴建中…" : `擴建（${money(q.cost)}・${gameDuration(q.ticks)}）`}
        </Btn>
        {task?.kind === "enlarge" && <CancelBuild build={task} />}
      </div>
    </Card>
  );
}

/** 欠薪後離職：缺工店面的招募 */
function RehireCard({ shop }: { shop: Shop }) {
  const s = state.value!;
  const cost = Math.round(SHORTAGE.rehireDays * shopWagePerDay(s, { ...shop, understaffed: false }));
  return (
    <div class="card stack" data-testid="rehire">
      <b>🚶 缺工中</b>
      <span class="small dim">店員離職，接客上限只剩 {Math.round(SHORTAGE.capacity * 100)}%。招募到的人隔天上工。</span>
      {shop.returning !== undefined ? (
        <span class="small">招募中，明天上工。</span>
      ) : (
        <Btn kind="primary" disabled={s.funds < cost} onClick={() => run({ type: "rehire", shopId: shop.id }, "開始招募")}>
          招募（{money(cost)}）
        </Btn>
      )}
    </div>
  );
}

export function ShopSheet({ shopId, onClose }: { shopId: string; onClose: () => void }) {
  const s = state.value;
  const shop = s?.shops.find((x) => x.id === shopId);

  const [price, setPrice] = useState(shop?.price ?? 0);
  const [rule, setRule] = useState(shop?.restock ?? { enabled: true, min: 100, target: 350, dailyBudget: 0 });
  const [newName, setNewName] = useState(shop?.name ?? "");
  useEffect(() => {
    if (shop) setNewName(shop.name);
  }, [shop?.name]);

  // 伺服器那邊價格／規則變動（隊友改了）時同步表單
  useEffect(() => {
    if (shop) setPrice(shop.price);
  }, [shop?.price]);
  useEffect(() => {
    if (shop) setRule(shop.restock);
  }, [shop?.restock.enabled, shop?.restock.min, shop?.restock.target, shop?.restock.dailyBudget, shop?.restock.smart, shop?.restock.coverDays, shop?.restock.preShock]);

  if (!s || !shop) {
    return (
      <Sheet title="店鋪" onClose={onClose}>
        <p class="empty">這間店不見了。</p>
      </Sheet>
    );
  }
  const cat = CATEGORY_BY_ID[shop.category]!;
  const stocked = categoryHasStock(cat);
  const direct = shop.mode === "direct";
  const uc = currentUnitCost(s, shop.category);
  const fam = familyOf(shop.category);
  const main = fam ? chosenSupplier(s, fam) : null;
  const margin = stocked ? (price - uc) / Math.max(1, price) : 1 - cat.costRatio;
  const curMargin = stocked ? (shop.price - uc) / Math.max(1, shop.price) : 1 - cat.costRatio;
  const step = Math.max(10, Math.round((cat.refPrice * 0.05) / 10) * 10);
  const incoming = shop.incoming.reduce((a, b) => a + b.qty, 0);
  const upgrading = s.builds.some((b) => b.kind === "upgrade" && b.shopId === shop.id);
  const upgradeCost = upgradeCostOf(shop);
  const refreshCost = refreshCostOf(shop.level, shop.freshness);
  const ruleChanged =
    rule.enabled !== shop.restock.enabled ||
    rule.min !== shop.restock.min ||
    rule.target !== shop.restock.target ||
    rule.dailyBudget !== shop.restock.dailyBudget ||
    !!rule.smart !== !!shop.restock.smart ||
    (rule.coverDays ?? SMART_COVER_DAYS) !== (shop.restock.coverDays ?? SMART_COVER_DAYS) ||
    (rule.preShock !== false) !== (shop.restock.preShock !== false);
  const cap = storageCap(shop);
  const have = shop.stock + incoming;
  const cover = coverDays(shop);
  const plan = stocked ? restockPlan(s, { ...shop, restock: rule }) : null;
  const mainShock = main?.st.shock && main.st.shock.endTick > s.tick ? main.st.shock : null;
  const outOfRange = !Number.isFinite(price) || price < PRICE_MIN || price > PRICE_HARD_MAX;
  const priceTone = price > cat.refPrice * 1.3 ? "amber" : price < cat.refPrice * 0.8 ? "cyan" : "green";

  return (
    <Sheet
      title={
        <>
          {categoryIcon(shop.category)} {shop.name}
        </>
      }
      onClose={onClose}
    >
      <div class="row">
        <Chip tone="amber">Lv.{shop.level}</Chip>
        <Chip tone="dim">{cat.name}</Chip>
        <GroupChip category={shop.category} />
        {shop.closedUntilTick > s.tick && <Chip tone="red">休息中</Chip>}
        {shop.mode === "lease" && <Chip tone="cyan">{shop.tenant && !shop.tenant.own ? "招商" : "出租"}</Chip>}
      </div>
      <PersonaTags category={shop.category} />
      <SynergyLines shopId={shop.id} />

      <div class="stat-grid">
        <div class="stat">
          <span>{shop.mode === "lease" ? "租戶營業額" : "今日營收"}</span>
          <b>{money(shop.day.revenue)}</b>
        </div>
        {shop.mode === "lease" && (
          <div class="stat">
            <span>你的今日收入</span>
            <b>{money(shopLedger(s, shop, (timeInfo(s.tick).hour * 60 + timeInfo(s.tick).minute) / 1440).net)}</b>
            <small class="dim">抽成＋日租</small>
          </div>
        )}
        <div class="stat">
          <span>售出份數</span>
          <b>{num(shop.day.units)}</b>
        </div>
        <div class="stat">
          <span>接待組數</span>
          <b>{num(shop.day.groups)}</b>
        </div>
        <div class="stat">
          <span>缺貨損失</span>
          <b class={shop.day.stockouts > 0 ? "neg" : ""}>{num(shop.day.stockouts)}</b>
        </div>
        <div class="stat">
          <span>排不到位子</span>
          <b class={shop.day.lost > 0 ? "neg" : ""}>{num(shop.day.lost)}</b>
        </div>
        <div class="stat">
          <span>每 5 分鐘容量</span>
          <b>{Math.ceil(cat.baseCapacity * (1 + 0.3 * (shop.level - 1)) * spanFactor(shop.span))}</b>
        </div>
      </div>
      {shop.span && shop.span > 1 && BIG_UNLOCK[shop.category] && (
        <p class="small dim">
          🏬 大店解鎖客層：{BIG_UNLOCK[shop.category]!.label}（{Object.keys(BIG_UNLOCK[shop.category]!.demand).map((p) => PERSONA_BY_ID[p as keyof typeof PERSONA_BY_ID]?.name ?? p).join("、")}）
        </p>
      )}

      {direct && (
        <>
          <Card title="💰 定價">
            <div class="stack">
              {techFx(s.tech.done).autoPricing && (
                <div class="row between small">
                  <span>🏷️ AI 動態定價：{shop.autoPriceOff ? "這間店目前手動定價" : "每天自動調整（手動改價會關閉）"}</span>
                  <Btn small onClick={() => run({ type: "setAutoPrice", shopId: shop.id, on: !!shop.autoPriceOff }, shop.autoPriceOff ? "已開啟自動定價" : "已改回手動定價")}>
                    {shop.autoPriceOff ? "開啟自動" : "改手動"}
                  </Btn>
                </div>
              )}
              <div class="stepper">
                <Btn disabled={price <= PRICE_MIN} onClick={() => setPrice(Math.max(PRICE_MIN, price - step))}>−</Btn>
                <NumberInput value={price} onChange={setPrice} step={step} min={PRICE_MIN} />
                <Btn disabled={price >= PRICE_HARD_MAX} onClick={() => setPrice(Math.min(PRICE_HARD_MAX, price + step))}>＋</Btn>
              </div>
              <div class="row between small">
                <span class="dim">參考價 {money(cat.refPrice)}（試算價是它的 {(price / cat.refPrice).toFixed(2)} 倍）</span>
                <span>
                  {stocked ? `進貨 ${money(uc)}／份・` : ""}試算毛利率 <Chip tone={priceTone}>{Math.round(margin * 100)}%</Chip>
                  {price !== shop.price && <span class="dim">（現在 {Math.round(curMargin * 100)}%）</span>}
                </span>
              </div>
              <p class="small">
                目前價格 {money(shop.price)}　→　試算 {money(price)}：目前價格的 <b>{(price / Math.max(1, shop.price)).toFixed(2)}</b> 倍
              </p>
              <p class="small dim">定太高客人會跑掉、口碑下滑；定太低賺不到錢，但客人開心、人氣好。標價超過參考價約 {PRICE_TOLERANCE} 倍後，客人看了價格就會走。</p>
              {outOfRange && <p class="small neg">價格要在 {money(PRICE_MIN)}～{money(PRICE_HARD_MAX)} 之間。</p>}
              <Btn kind="primary" disabled={price === shop.price || outOfRange} onClick={() => run({ type: "setPrice", shopId: shop.id, price }, "價格已更新")}>
                套用價格
              </Btn>
            </div>
          </Card>

          {stocked && (
            <Card title="📦 庫存與自動補貨" right={<Chip tone={shop.stock < 1 ? "red" : "dim"}>庫存 {num(shop.stock)}</Chip>}>
              <div class="stack">
                {main && (
                  <p class="small dim">
                    進貨：{main.def.name}
                    {main.st.status !== "ok" && main.st.statusUntil > s.tick ? `（${mainShock ? SHOCK_KINDS[mainShock.kind].label : { shortage: "出貨吃緊", strike: "罷工中", closed: "已倒閉", cold: "鬧翻了" }[main.st.status]}）` : ""}
                    ・每份 {money(uc)}
                  </p>
                )}
                {mainShock && (
                  <p class="small" style={{ color: "var(--amber, #d89b00)" }}>
                    {SHOCK_KINDS[mainShock.kind].icon} {mainShock.startTick > s.tick ? `供應商預告：${SHOCK_KINDS[mainShock.kind].warnText || SHOCK_KINDS[mainShock.kind].label}` : `供應商${SHOCK_KINDS[mainShock.kind].label}中`}。{rule.smart && rule.preShock !== false ? "智慧補貨已提前加大備貨。" : "可以先多備一些貨，或開啟智慧補貨。"}
                  </p>
                )}
                <Meter label={`倉庫（容量 ${num(cap)} 份，含在途）`} value={Math.min(100, (have / cap) * 100)} hint={`${num(have)} / ${num(cap)}`} tone={have >= cap ? "red" : "cyan"} />
                <div class="row small" style={{ gap: "6px" }}>
                  {cover !== null && <Chip tone={cover < 1 ? "red" : cover < 1.5 ? "amber" : "green"}>夠賣約 {cover.toFixed(1)} 天</Chip>}
                  {shop.avgDaily !== undefined && <span class="dim">日均賣出 {num(Math.round(shop.avgDaily))} 份</span>}
                  {(shop.day.waste ?? 0) > 0 && <Chip tone="amber">今天放壞 {num(shop.day.waste ?? 0)} 份</Chip>}
                  {(shop.day.short ?? 0) > 0 && <Chip tone="red">今天缺口 {num(shop.day.short ?? 0)} 份沒補到</Chip>}
                </div>
                {incoming > 0 && <p class="small dim">在途 {num(incoming)} 份（約{gameDuration(SUPPLY_LEAD_TICKS)}內送到，依供應商而異）</p>}
                <label class="row">
                  <input type="checkbox" checked={rule.enabled} onChange={(e) => setRule({ ...rule, enabled: (e.target as HTMLInputElement).checked })} />
                  <span>啟用自動補貨</span>
                </label>
                <label class="row">
                  <input type="checkbox" checked={!!rule.smart} onChange={(e) => setRule({ ...rule, smart: (e.target as HTMLInputElement).checked })} />
                  <span>智慧補貨：依日均銷量與供應商交期自動決定下限與目標</span>
                </label>
                {rule.smart ? (
                  <>
                    <div class="two-col">
                      <Field label="備貨天數" hint="備太多會放壞（易腐品）、佔倉庫">
                        <NumberInput value={rule.coverDays ?? SMART_COVER_DAYS} onChange={(v) => setRule({ ...rule, coverDays: v })} step={0.5} min={1} />
                      </Field>
                      <label class="row" style={{ alignSelf: "end" }}>
                        <input type="checkbox" checked={rule.preShock !== false} onChange={(e) => setRule({ ...rule, preShock: (e.target as HTMLInputElement).checked })} />
                        <span>預告時先囤貨</span>
                      </label>
                    </div>
                    {plan && (
                      <p class="small dim">
                        目前規則：低於 <b>{num(plan.min)}</b> 就補、補到 <b>{num(plan.target)}</b>。{plan.notes.join("；")}
                      </p>
                    )}
                  </>
                ) : (
                  <div class="two-col">
                    <Field label="低於此量就補">
                      <NumberInput value={rule.min} onChange={(v) => setRule({ ...rule, min: v })} step={SUPPLY_LOT} />
                    </Field>
                    <Field label="補到">
                      <NumberInput value={rule.target} onChange={(v) => setRule({ ...rule, target: v })} step={SUPPLY_LOT} />
                    </Field>
                  </div>
                )}
                <Field label="每日採購預算上限" hint={`約可買 ${num(rule.dailyBudget / Math.max(1, uc))} 份`}>
                  <NumberInput value={rule.dailyBudget} onChange={(v) => setRule({ ...rule, dailyBudget: v })} step={10000} />
                </Field>
                <Btn disabled={!ruleChanged} onClick={() => run({ type: "setRestock", shopId: shop.id, rule }, "補貨規則已儲存")}>
                  儲存補貨規則
                </Btn>
                <div class="row">
                  <span class="small dim">手動進貨：</span>
                  {[50, 200, 500].map((q) => (
                    <Btn key={q} small disabled={have >= cap} onClick={() => run({ type: "orderStock", shopId: shop.id, qty: q }, `已訂購 ${q} 份`)}>
                      +{q}（{money(uc * q)}）
                    </Btn>
                  ))}
                </div>
                <div class="row">
                  <span class="small dim" title="貴三成、交期縮短，適合臨時缺貨">急件：</span>
                  {[50, 200].map((q) => (
                    <Btn key={q} small disabled={have >= cap} onClick={() => run({ type: "orderStock", shopId: shop.id, qty: q, rush: true }, `已下急件 ${q} 份`)}>
                      +{q}（{money(Math.ceil(uc * RUSH_PREMIUM) * q)}）
                    </Btn>
                  ))}
                </div>
              </div>
            </Card>
          )}

          <Card title="✨ 新鮮感" right={<span class="small dim">每遊戲日 −4</span>}>
            <div class="stack">
              <Meter label="品項／店面新鮮感" value={shop.freshness} hint={`${Math.round(shop.freshness)}`} />
              <Btn disabled={shop.freshness >= 90} onClick={() => confirmThen(`幫「${shop.name}」辦一場新鮮活動？\n費用 ${money(refreshCost)}，現在就會扣款，新鮮感會回升。`, () => run({ type: "refreshShop", shopId: shop.id }, "新鮮活動辦好了！"))}>
                辦新鮮活動（{money(refreshCost)}）
              </Btn>
            </div>
          </Card>
        </>
      )}

      {shop.mode === "lease" && shop.tenant ? (
        <Card title="🔨 翻新升級">
          <p class="small dim">這是出租的店，升級由租戶自己決定：客人連續幾天超過容量（簽約租戶還要滿意度夠、租約還有一段時間）時，租戶會自己出錢翻新（Lv.{shop.level}{shop.level >= MAX_SHOP_LEVEL ? "，已達最高等級" : ""}），每日租金會跟著調高。</p>
        </Card>
      ) : (
      <Card title="🔨 翻新升級">
        <div class="stack">
          <p class="small dim">
            升級提升品質、容量與滿意度，並吸引更多客人上門（Lv.{shop.level} → Lv.{Math.min(MAX_SHOP_LEVEL, shop.level + 1)}），施工{gameDuration(UPGRADE_TICKS)}；店內人事成本同步增加。
          </p>
          <Btn kind="primary" disabled={shop.level >= MAX_SHOP_LEVEL || upgrading} onClick={() => confirmThen(`把「${shop.name}」翻新升級到 Lv.${shop.level + 1}？\n費用 ${money(upgradeCost)}，現在就會扣款；施工${gameDuration(UPGRADE_TICKS)}，店內人事成本也會增加。`, () => run({ type: "upgradeShop", shopId: shop.id }, "開始翻新"))}>
            {shop.level >= MAX_SHOP_LEVEL ? "已達最高等級" : upgrading ? "翻新中…" : `升級（${money(upgradeCost)}）`}
          </Btn>
          {s.builds.filter((b) => b.kind === "upgrade" && b.shopId === shop.id).map((b) => (
            <CancelBuild key={b.id} build={b} />
          ))}
        </div>
      </Card>
      )}

      {shop.mode === "direct" && shop.understaffed && <RehireCard shop={shop} />}
      {shop.mode === "direct" && <EnlargeCard shop={shop} />}
      {shop.mode === "direct" && <ConvertCard shop={shop} />}
      {shop.mode === "direct" && <TakeoverCard shop={shop} />}
      {shop.mode === "direct" && (shop.span ?? 1) === 1 && <MoveCard shop={shop} />}

      {shop.tenant?.chain && <p class="small">◆ 事業的自有品牌進駐店，由該事業管理（條件與撤櫃在事業頁）。</p>}
      {shop.tenant && !shop.tenant.own && (
        <Card title={`🤝 租戶：${shop.tenant.brand}`}>
          <p class="small">
            滿意度 {Math.round(shop.tenant.satisfaction)}・品質 {Math.round(shop.tenant.quality * 100)}・知名度 {shop.tenant.fame}・每日租金 {money(shop.tenant.rent)} ＋ 抽成 {Math.round(shop.tenant.commission * 100)}%。到「開發 → 招商」可以續約或解約。
          </p>
          <Btn
            small
            kind="danger"
            disabled={shop.tenant.lockEndTick !== undefined && shop.tenant.lockEndTick > s.tick}
            title={shop.tenant.lockEndTick !== undefined && shop.tenant.lockEndTick > s.tick ? "簽約鎖定期內不能解約" : ""}
            onClick={() => {
              const t = shop.tenant!;
              const penalty = Math.round(leaseRemainingRent(t.rent, t.endTick, s.tick) * TERMINATE_PENALTY);
              confirmThen(`提前解約要付違約金 ${money(penalty)}，店面會空出來，確定嗎？`, async () => {
                if (await run({ type: "terminateLease", shopId: shop.id }, "已解約")) onClose();
              });
            }}
          >
            提前解約
          </Btn>
        </Card>
      )}
      {shop.mode === "direct" && (
        <Card title="🏷️ 店名與歇業">
          {brandByName(shop.name) && (
            <p class="small dim">
              連鎖品牌「{brandByName(shop.name)!.name}」（{BRAND_TIER_NAME[brandByName(shop.name)!.tier]}）：{brandByName(shop.name)!.blurb}
            </p>
          )}
          <div class="stack">
            <div class="row">
              <input type="text" value={newName} maxLength={SHOP_NAME_MAX} onInput={(e) => setNewName((e.target as HTMLInputElement).value)} />
              <Btn small disabled={!newName.trim() || newName.trim() === shop.name} onClick={() => run({ type: "renameShop", shopId: shop.id, name: newName.trim() }, "已改名")}>
                改名
              </Btn>
            </div>
            {(() => {
              const sc = shopNameScore(shop, CATEGORY_BY_ID[shop.category]?.name ?? "");
              const ai = shop.nameScore?.by === "ai" && shop.nameScore.name === shop.name;
              return (
                <p class="small dim">
                  🏷️ 店名評分 {Math.round(sc * 100)} 分・這間店客流 +{((nameDraw(sc) - 1) * 100).toFixed(1)}%
                  {ai ? `（AI 評語：${shop.nameScore?.note ?? "不錯的名字"}）` : sc > 0 ? "（暫以規則評分，AI 稍後會再評）" : "（取一個自己的店名會有小小加成）"}
                </p>
              );
            })()}
            <Btn
              small
              kind="danger"
              onClick={() =>
                confirmThen(`讓「${shop.name}」歇業？\n庫存與研發進度作廢、不退費；內裝保留 14 遊戲日，同業態重開比較便宜，之後可以重新蓋別的店或招商。${shop.span && shop.span > 1 ? "" : ""}`, async () => {
                  if (await run({ type: "closeShop", shopId: shop.id }, "已歇業")) onClose();
                })
              }
            >
              歇業
            </Btn>
          </div>
        </Card>
      )}
      {shop.mode === "lease" && (!shop.tenant || shop.tenant.own) && (
        <Card title="🤝 出租中">
          <p class="small dim">每日租金 {money(shop.rent)}＋抽成 {Math.round(shop.commission * 100)}%。「改為出租」已取消，店面只分直營與招商；這間可以收回自營。</p>
          <Btn onClick={() => run({ type: "setLease", shopId: shop.id, enabled: false }, "改回直營")}>收回自營</Btn>
        </Card>
      )}
    </Sheet>
  );
}
