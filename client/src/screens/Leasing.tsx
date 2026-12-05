import { useState } from "preact/hooks";
import {
  CATEGORY_BY_ID,
  COUNTER_STEPS,
  LEASE_BURDEN_OK,
  LEASE_MIN_LEVEL,
  TICKS_PER_DAY,
  leaseEnabled,
  legacyFor,
  leaseLockDays,
  leaseRemainingRent,
  tenantStrikes,
  BREACH_POINTS,
  BREACH_WINDOW_DAYS,
  marketRent,
  directDailyEstimate,
  leaseDailyEstimate,
  leaseSpanMult,
  planResize,
  type Span,
  TERMINATE_PENALTY,
  type PublicMallState,
  type Shop,
  type TenantCandidate,
} from "@coidle/shared";
import { Btn, Card, Chip, Empty, Meter } from "../components/ui";
import { BrandEntryCard } from "../components/BrandEntryCard";
import { MediaCard } from "../components/MediaCard";
import { dateText, gameDeadline, money } from "../format";
import { categoryIcon } from "../icons";
import { FLOOR_LABELS } from "../stage/adapter";
import { run, state } from "../store";
import { confirmThen } from "../components/ConfirmHost";

function freeSlots(s: PublicMallState, zone: string, span: Span = 1): number[] {
  const free = s.slots.filter((x) => x.zone === zone && x.span !== 0 && !x.shopId && !s.builds.some((b) => b.slot === x.id)).map((x) => x.id);
  return span === 1 ? free : free.filter((id) => planResize(s, id, span).ok); // 大店要同區有相鄰空格
}

function Candidate({ s, c }: { s: PublicMallState; c: TenantCandidate }) {
  const cat = CATEGORY_BY_ID[c.category];
  const old = c.takeover ? s.shops.find((x) => x.id === c.takeover) : undefined;
  const free = c.takeover ? (old ? [old.slot] : []) : freeSlots(s, cat?.zone ?? "", c.span ?? 1);
  const [slot, setSlot] = useState<number | undefined>(undefined);
  const market = marketRent(c.category) * leaseSpanMult(c.span, c.category); // 大店要拿大店行情比
  const vsMarket = c.rent / Math.max(1, market);
  return (
    <div class="tenant">
      <div class="row between">
        <b>
          {categoryIcon(c.category)} {c.brand}
        </b>
        <span>
          <Chip tone={c.span && c.span > 1 ? "cyan" : "dim"}>{c.span && c.span > 1 ? `${c.span} 格大店` : "1 格小店"}</Chip> <Chip tone="dim">{cat?.name}</Chip>
        </span>
      </div>
      {c.blurb && <p class="small dim">{c.blurb}</p>}
      <div class="grid two">
        <Meter label="品牌品質" value={c.quality * 100} hint={`${Math.round(c.quality * 100)}`} tone="pink" />
        <Meter label="知名度（帶客力）" value={c.fame} hint={`${c.fame}`} tone="cyan" />
      </div>
      <p class="small">
        開價：每日租金 <b>{money(c.rent)}</b>（行情 {money(market)}，{vsMarket >= 1 ? "高" : "低"} {Math.abs(Math.round((vsMarket - 1) * 100))}%）＋ 營業額抽成 {Math.round(c.commission * 100)}%・租期 {c.termDays} 天
      </p>
      <p class="small" data-testid="lease-compare">
        💡 比一比（一級店估算）：自營每天約 <b>{money(directDailyEstimate(c.category, c.span))}</b>（要付建置費、薪資、進貨，還要自己顧）；招商每天約 <b>{money(leaseDailyEstimate(c.category, c.rent, c.commission, c.span))}</b>（零資本、零人手、零庫存）。
      </p>
      <p class="small dim">
        簽約後 {leaseLockDays(c.termDays)} 天鎖定期內不能解約，之後提前解約要付剩餘租金 {Math.round(TERMINATE_PENALTY * 100)}% 的違約金。{c.invited ? "（你主動邀約來的）" : ""}
      </p>
      {c.group && s.leasing.candidates.filter((x) => x.group === c.group).length > 1 && (
        <p class="small">🗳️ 同一次邀約有 {s.leasing.candidates.filter((x) => x.group === c.group).length} 家回覆，只能挑一家簽；簽下後其他家就離開。</p>
      )}
      <p class="small dim">
        想進駐的程度：{c.eagerness >= 0.7 ? "很想" : c.eagerness >= 0.45 ? "普通" : "不太急"}・洽談到{gameDeadline(c.expireTick, s.tick)}
      </p>
      {old && <p class="small">🔁 接手「{old.name}」的位置：沿用 Lv.{old.level}，簽約後原店收攤、租戶裝修。</p>}
      {!old && free.some((id) => legacyFor(s.slots[id], c.category, c.span ?? 1)) && <p class="small"><Chip tone="amber">★ 可接手舊裝潢</Chip> 簽在那一格，租戶沿用等級、裝修時間大幅縮短。</p>}
      {free.length > 1 && (
        <div class="row small">
          <span class="dim">店面：</span>
          {free.map((id) => (
            <button key={id} class={`zone-tab ${(slot ?? free.find((id) => legacyFor(s.slots[id], c.category, c.span ?? 1)) ?? free[0]) === id ? "active" : ""}`} onClick={() => setSlot(id)}>
              {FLOOR_LABELS[cat?.zone ?? ""] ?? ""} #{id + 1}
            </button>
          ))}
        </div>
      )}
      <div class="row">
        <Btn small kind="primary" disabled={free.length === 0} title={free.length === 0 ? (c.span && c.span > 1 ? "這個區域放不下大店了（要有相鄰的空格）" : "這個區域沒有空店面了") : ""} onClick={() => run({ type: "signTenant", candidateId: c.id, slot: slot ?? free.find((id) => legacyFor(s.slots[id], c.category, c.span ?? 1)) ?? free[0] }, `與「${c.brand}」簽約`)}>
          簽約
        </Btn>
        {!c.countered &&
          COUNTER_STEPS.map((m) => (
            <Btn key={m} small onClick={() => run({ type: "counterTenant", candidateId: c.id, rentMult: m }, "已提出還價")} title="租金加幾成：開得越高，越可能把對方嚇跑">
              租金 +{Math.round((m - 1) * 100)}%
            </Btn>
          ))}
        <Btn small onClick={() => run({ type: "declineTenant", candidateId: c.id })}>
          婉拒
        </Btn>
      </div>
      {c.countered && <p class="small dim">已經還過價，只能再簽約或婉拒。</p>}
    </div>
  );
}

function TenantRow({ s, shop }: { s: PublicMallState; shop: Shop }) {
  const t = shop.tenant;
  if (!t) return null;
  const left = t.endTick - s.tick;
  const penalty = Math.round(leaseRemainingRent(t.rent, t.endTick, s.tick) * TERMINATE_PENALTY);
  const fitting = t.startTick > s.tick;
  const lockLeft = t.lockEndTick !== undefined ? t.lockEndTick - s.tick : 0;
  const bad = tenantStrikes(t, s.tick);
  const badText = `近 ${BREACH_WINDOW_DAYS} 天：客訴 ${bad.complaints}、差評 ${bad.reviews}、法律糾紛 ${bad.lawsuits}`;
  return (
    <div class="tenant">
      <div class="row between">
        <b>
          {categoryIcon(shop.category)} {t.brand}
        </b>
        <span>
          <Chip tone={shop.span && shop.span > 1 ? "cyan" : "dim"}>{shop.span && shop.span > 1 ? `${shop.span} 格大店` : "1 格小店"}</Chip>{" "}
          <Chip tone={t.satisfaction >= 60 ? "green" : t.satisfaction >= 35 ? "amber" : "red"}>{fitting ? "裝修中" : `滿意度 ${Math.round(t.satisfaction)}`}</Chip>
        </span>
      </div>
      <Meter label="租戶滿意度" value={t.satisfaction} hint={t.lowDays > 0 ? `⚠️ 連續 ${t.lowDays} 天過低` : `${Math.round(t.satisfaction)}`} tone={t.satisfaction >= 60 ? "green" : t.satisfaction >= 35 ? "amber" : "red"} />
      <p class="small dim">
        每日租金 {money(t.rent)} ＋ 抽成 {Math.round(t.commission * 100)}%・品質 {Math.round(t.quality * 100)}・知名度 {t.fame}・
        {left > 0 ? `租約剩 ${Math.ceil(left / TICKS_PER_DAY)} 天（到 ${dateText(t.endTick)}）` : "租約已到期，等待續約"}
        {t.next && (t.next.leave ? "・到期後搬走" : `・已續約 ${t.next.termDays} 天，之後每日租金 ${money(t.next.rent)}`)}
      </p>
      {bad.points > 0 && (
        <p class={bad.breach ? "small neg" : "small dim"}>
          {badText}
          {bad.breach ? "。已達違約標準，可以無償解約。" : `（累積 ${bad.points}/${BREACH_POINTS} 點可無償解約）`}
        </p>
      )}
      <div class="row">
        {bad.breach ? (
          <Btn small kind="danger" onClick={() => confirmThen(`${badText}。無償解除與「${t.brand}」的租約，確定嗎？`, () => run({ type: "terminateLease", shopId: shop.id }, "已解約"))}>
            無償解約
          </Btn>
        ) : (
        <Btn small kind="danger" disabled={lockLeft > 0} title={lockLeft > 0 ? "簽約鎖定期內不能解約" : ""} onClick={() => confirmThen(`提前解約要付違約金 ${money(penalty)}，確定嗎？`, () => run({ type: "terminateLease", shopId: shop.id }, "已解約"))}>
          {lockLeft > 0 ? `鎖定期內不能解約（還 ${Math.ceil(lockLeft / TICKS_PER_DAY)} 天）` : `提前解約（違約金 ${money(penalty)}）`}
        </Btn>
        )}
      </div>
    </div>
  );
}

const ASK_TEXT = { sign: "想在走道加一塊大一點的招牌。", storage: "希望後場多拉一組倉儲層架與插座。", opening: "希望商場在開幕時幫忙發傳單。" } as const;

export function Leasing() {
  const s = state.value;
  if (!s) return null;
  if (!leaseEnabled(s)) {
    return (
      <Card title="🏪 招商">
        <Empty>商場升到 Lv.{LEASE_MIN_LEVEL} 就能招商：知名品牌會主動來洽談，簽約後由租戶自己裝修、經營，你收租金與營業額抽成。目前 Lv.{s.level}。</Empty>
      </Card>
    );
  }
  const tenants = s.shops.filter((x) => x.mode === "lease" && x.tenant && !x.tenant.own);
  const fitting = s.builds.filter((b) => b.tenant);
  const renewals = s.leasing.renewals;
  return (
    <>
      {(s.leasing.asks ?? [])
        .filter((a) => a.deadlineTick >= s.tick)
        .map((a) => (
          <div class="alert cyan" key={a.id}>
            <h4>💬 「{a.brand}」裝修中的小請求</h4>
            <p class="small">
              {ASK_TEXT[a.kind]}答應要付 {money(a.cost)}，對方開幕時的滿意度比較高；不理會也沒有任何扣分。（開幕前）
            </p>
            <div class="row">
              <Btn small kind="primary" onClick={() => run({ type: "resolveTenantAsk", id: a.id, accept: true }, "答應了")}>
                答應
              </Btn>
              <Btn small onClick={() => run({ type: "resolveTenantAsk", id: a.id, accept: false }, "回絕了")}>
                回絕
              </Btn>
            </div>
          </div>
        ))}
      {renewals.map((r) => {
        const shop = s.shops.find((x) => x.id === r.shopId);
        return (
          <div class="alert cyan" key={r.uid}>
            <h4>📄 「{r.brand}」{shop?.tenant && shop.tenant.endTick > s.tick ? `的租約剩 ${Math.ceil((shop.tenant.endTick - s.tick) / TICKS_PER_DAY)} 天` : "的租約到期了"}</h4>
            <p class="small">
              想續約 {r.termDays} 天，每日租金 {money(r.rent)}{shop?.tenant && shop.tenant.endTick > s.tick ? `（現在 ${money(shop.tenant.rent)}；新租期與新租金在原租期結束後才開始）` : ""}。滿意度 {Math.round(shop?.tenant?.satisfaction ?? 0)}。沒處理的話，滿意度夠高會自動續約，不夠就讓他走。（{gameDeadline(r.deadlineTick, s.tick)} 前）
            </p>
            <div class="row">
              <Btn small kind="primary" onClick={() => run({ type: "resolveRenewal", uid: r.uid, action: "renew" }, "續約完成")}>
                照開價續約
              </Btn>
              <Btn small onClick={() => run({ type: "resolveRenewal", uid: r.uid, action: "raise" })} title="要求再加租 10%：租戶滿意度夠高才會答應，否則搬走">
                要求加租 10%
              </Btn>
              <Btn small onClick={() => run({ type: "resolveRenewal", uid: r.uid, action: "release" })}>
                不續約
              </Btn>
            </div>
          </div>
        );
      })}

      {(s.leasing.invites ?? []).map((iv) => (
        <div class="alert cyan" key={iv.id}>
          <p class="small">
            📨 已向{CATEGORY_BY_ID[iv.category]?.name}品牌發出邀約（洽談費 {money(iv.fee)}），{gameDeadline(iv.readyTick, s.tick)}回覆。想再邀約，點場景裡的空地，切到「招商」分頁。
          </p>
        </div>
      ))}

      <p class="small dim">租金加抽成超過租戶營收的 {Math.round(LEASE_BURDEN_OK * 100)}% 開始扣滿意度，連續 4 天低於 30 就撤櫃。</p>

      <BrandEntryCard />
      <MediaCard />
      <Card title="🤝 洽談中的品牌" right={<span class="small dim">{s.leasing.candidates.length} 個</span>}>
        {s.leasing.candidates.length === 0 ? (
          <Empty>目前沒有品牌來洽談。有空店面、區域也開放的話，品牌會陸續上門；也可以點場景裡的空地，到「招商」分頁付洽談費主動邀約。升級與口碑越好，來的品牌越好。</Empty>
        ) : (
          <div class="stack">
            {s.leasing.candidates.map((c) => (
              <Candidate key={c.id} s={s} c={c} />
            ))}
          </div>
        )}
        <p class="small dim">簽約後租戶自己出錢裝修、自己進貨與營運，你不用付人事費，只要維持館內環境與人氣。租金太高、沒客人或館內髒亂，租戶會不滿並撤櫃。</p>
      </Card>

      <Card title="🏬 我的租戶" right={<span class="small dim">{tenants.length} 間</span>}>
        {tenants.length === 0 && fitting.length === 0 ? (
          <Empty>還沒有租戶。</Empty>
        ) : (
          <div class="stack">
            {fitting.map((b) => (
              <p class="small" key={b.id}>
                🚧 「{b.tenant?.brand}」裝修中，預計{gameDeadline(b.completeTick, s.tick)}開張。
              </p>
            ))}
            {tenants.map((x) => (
              <TenantRow key={x.id} s={s} shop={x} />
            ))}
          </div>
        )}
      </Card>

      <Card title="📜 招商紀錄">
        {s.leasing.log.length === 0 ? (
          <Empty>還沒有紀錄。</Empty>
        ) : (
          <div class="log">
            <ul>
              {s.leasing.log.slice(0, 8).map((l, i) => (
                <li key={i}>
                  <time>{dateText(l.tick)}</time>
                  <span>{l.text}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
    </>
  );
}
