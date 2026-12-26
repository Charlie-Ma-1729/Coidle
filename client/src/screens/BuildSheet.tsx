import { useState } from "preact/hooks";
import { BRAND_TIER_NAME, CATEGORIES, CATEGORY_BY_ID, LEASE_MIN_LEVEL, inviteFee, leaseEnabled, leaseSpanMult, marketRent, type PublicMallState, PERSONA_BY_ID, brandsOfCategory, SHOP_NAME_MAX, ZONE_BY_ID, availableSpans, footprintOf, isCategoryAvailable, licenseOf, openPlanEnabled, planResize, BIG_UNLOCK, spanCostFactor, legacyFor, legacyBuildQuote, TAKEOVER_INVITE_RATE, spanDraw, spanFactor, type PersonaId, type Span } from "@coidle/shared";
import { Btn, Chip, Sheet } from "../components/ui";
import { gameDeadline, gameDuration, money } from "../format";
import { categoryIcon, PERSONA_ICONS } from "../icons";
import { run, state } from "../store";
import { OwnBrands } from "../components/OwnBrands";
import { GroupChip } from "../ui/GroupChip";
import { SpanPreview, mergeCandidates } from "./SpanPreview";

export function BuildSheet({ slotId, onClose }: { slotId: number; onClose: () => void }) {
  const s = state.value;
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<Record<string, Span>>({});
  const [tab, setTab] = useState<"build" | "lease">("build");
  const [cell, setCell] = useState<number | null>(null);
  const slot = s?.slots[slotId];
  if (!s || !slot) return null;
  const zone = ZONE_BY_ID[slot.zone];
  const options = CATEGORIES.filter((c) => c.zone === slot.zone && !c.facility);
  const canLease = leaseEnabled(s);

  return (
    <Sheet title={`開店與招商・${zone?.name ?? ""}`} onClose={onClose}>
      <div class="row" role="tablist" aria-label="開店方式">
        <button type="button" role="tab" aria-selected={tab === "build"} class={`zone-tab ${tab === "build" ? "active" : ""}`} onClick={() => setTab("build")}>
          自己開店
        </button>
        <button type="button" role="tab" aria-selected={tab === "lease"} class={`zone-tab ${tab === "lease" ? "active" : ""}`} onClick={() => setTab("lease")}>
          招商（租給品牌）
        </button>
      </div>
      {tab === "lease" && <LeaseTab s={s} slotId={slotId} zoneId={slot.zone} canLease={canLease} onDone={onClose} />}
      {tab === "build" && (<>
      <p class="small dim">選一種業態開在這個店面，錢由你出、營收全歸你。組合越多元，整體客流越大；同一種開太多則會互相搶客。</p>
      <label class="small">
        店名（可自取，或點下面的連鎖品牌；留空則自動命名；開張後也能改）
        <input type="text" value={name} maxLength={SHOP_NAME_MAX} placeholder="例如：七福食堂" onInput={(e) => setName((e.target as HTMLInputElement).value)} />
      </label>
      {slot.legacy && (
        <div role="note" style={{ border: `2px solid ${slot.legacy.fromLease ? "#ffc83d" : "#9fb4ff"}`, background: slot.legacy.fromLease ? "rgba(255,200,61,.14)" : "rgba(159,180,255,.12)", borderRadius: "10px", padding: "8px 12px", margin: "8px 0" }}>
          <b>
            {slot.legacy.fromLease ? "★ 招商解約接手" : "🪧 舊裝潢"}：{CATEGORY_BY_ID[slot.legacy.category]?.name} Lv.{slot.legacy.level}（{slot.span || 1} 格）
          </b>
          <p class="small">
            到{gameDeadline(slot.legacy.expireTick, s.tick)}。同業態、同大小重開沿用等級，工期{slot.legacy.fromLease ? "只要 1/4" : "減半"}。{slot.legacy.tenantBuilt ? "這間是租戶蓋的，建造費省一成" : "建造費打 4 折"}
            {(slot.legacy.paid ?? slot.legacy.level) < slot.legacy.level ? "；租戶出錢升的等級打 8 折。" : "。"}
          </p>
          <Btn small onClick={() => run({ type: "clearLegacy", slot: slotId }, "已清掉舊裝潢")}>
            清掉舊裝潢
          </Btn>
        </div>
      )}
      {[...options].sort((a, b) => Number(b.id === slot.legacy?.category) - Number(a.id === slot.legacy?.category)).map((c) => {
        const have = s.shops.filter((x) => x.category === c.id).length;
        const top = (Object.entries(c.demand) as [PersonaId, number][])
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3);
        const lic = licenseOf(c.id);
        // 樓層空地化（旗標開了才有）：可選的大小＝業態允許的大小 ∩ 這一區空地放得下的
        const spans: Span[] = openPlanEnabled(s) && footprintOf(c).options.length > 1 ? availableSpans(s, slotId, c) : [1];
        const dflt = footprintOf(c).default; // 體驗型業態預設大店（KTV、健身房…），1 格是迷你版
        const kept = slot.legacy?.category === c.id ? ((slot.span || 1) as Span) : undefined;
        const span: Span = picked[c.id] !== undefined && spans.includes(picked[c.id]!) ? picked[c.id]! : kept && spans.includes(kept) ? kept : spans.includes(dflt) ? dflt : 1;
        const legacy = legacyFor(slot, c.id, span);
        const reuse = legacy ? legacyBuildQuote(c, span, legacy) : null;
        const cost = reuse ? reuse.cost : c.buildCost * spanCostFactor(span) + (lic?.fee ?? 0);
        const afford = s.funds >= cost;
        const open = isCategoryAvailable(s, c.id);
        // 大店要併入的空格：沒挑過就用自動挑的那格（和伺服器同一支 planResize）
        const absorb = span > 1 ? (cell !== null && mergeCandidates(s, slotId).includes(cell) ? cell : planResize(s, slotId, span).absorb[0]) : undefined;
        return (
          <div class="build-item" key={c.id}>
            <span class="b-ico">{categoryIcon(c.id)}</span>
            <div>
              <b>{c.name}</b> <GroupChip category={c.id} /> {have > 0 && <Chip tone="dim">已有 {have} 間</Chip>}
              <div class="small dim">
                客單價約 {money(c.refPrice)}・施工 {gameDuration(reuse ? reuse.ticks : c.buildTicks + (lic?.extraTicks ?? 0))}
                {legacy && <Chip tone="amber">沿用舊裝潢・開張即 Lv.{legacy.level}</Chip>}
              </div>
              {spans.length > 1 && (
                <div class="span-pick" role="radiogroup" aria-label="店面大小">
                  {spans.map((sp) => (
                    <button key={sp} type="button" role="radio" aria-checked={sp === span} class={`span-opt ${sp === span ? "on" : ""}`} onClick={() => setPicked({ ...picked, [c.id]: sp })}>
                      <span class="span-ico" aria-hidden="true">{sp > 1 ? "▮▮" : "▮"}</span>
                      <b>{sp > 1 ? `${sp} 格大店` : sp === 1 && spans.length > 1 ? "1 格迷你版" : "1 格"}</b>
                      <small>{sp > 1 ? `併入 1 個空格・容量 ×${spanFactor(sp)}・吸客力 ×${spanDraw(sp, c.id)}` : "只佔 1 個空格"}</small>
                      <small class="span-cost">建造費 ×{spanCostFactor(sp)}</small>
                    </button>
                  ))}
                </div>
              )}
              {absorb !== undefined && <SpanPreview s={s} slotId={slotId} absorb={absorb} onPick={setCell} />}
              {span > 1 && BIG_UNLOCK[c.id] && (
                <div class="small dim">
                  🏬 解鎖客層：{BIG_UNLOCK[c.id]!.label}（{Object.keys(BIG_UNLOCK[c.id]!.demand).map((p) => PERSONA_BY_ID[p as PersonaId]?.name ?? p).join("、")}）
                </div>
              )}
              {openPlanEnabled(s) && spans.length === 1 && footprintOf(c).options.length > 1 && <div class="small dim">這格左右沒有可併的空地，只能開 1 格。</div>}
              {lic && (
                <div class="small dim">
                  📜 {lic.name}（{lic.law}）規費 {money(lic.fee)}
                </div>
              )}
              {brandsOfCategory(c.id).length > 0 && (
                <div class="persona-tags">
                  <span class="small dim">連鎖品牌：</span>
                  {brandsOfCategory(c.id).map((br) => {
                    const used = s.shops.some((x) => x.name === br.name) || s.builds.some((x) => x.name === br.name);
                    return (
                      <button key={br.id} type="button" class="chip" disabled={used} title={`${BRAND_TIER_NAME[br.tier]}・${br.blurb}`} onClick={() => setName(br.name)}>
                        {br.name}
                      </button>
                    );
                  })}
                </div>
              )}
              <div class="persona-tags">
                {top.map(([p]) => (
                  <Chip key={p} tone="cyan">
                    {PERSONA_ICONS[p]} {PERSONA_BY_ID[p]?.name}
                  </Chip>
                ))}
              </div>
            </div>
            <Btn
              kind="primary"
              small
              disabled={!afford || !open}
              onClick={async () => {
                if (await run({ type: "buildShop", slot: slotId, category: c.id, ...(span > 1 ? { span } : {}), ...(absorb !== undefined ? { cells: [absorb] } : {}), ...(name.trim() ? { name: name.trim() } : {}) }, `開始興建「${name.trim() || c.name}」`)) onClose();
              }}
            >
              {open ? money(cost) : `Lv.${c.minLevel}`}
            </Btn>
          </div>
        );
      })}
      </>)}
    </Sheet>
  );
}

/** 主動招商：付洽談費邀請品牌，約 1.5 遊戲日後在「開發 → 招商」收到回覆 */
function LeaseTab({ s, slotId, zoneId, canLease, onDone }: { s: PublicMallState; slotId: number; zoneId: string; canLease: boolean; onDone: () => void }) {
  const [picked, setPicked] = useState<Record<string, Span>>({});
  if (!canLease) return <p class="small dim">商場升到 Lv.{LEASE_MIN_LEVEL} 就能招商。目前 Lv.{s.level}。</p>;
  const options = CATEGORIES.filter((c) => c.zone === zoneId && !c.facility && isCategoryAvailable(s, c.id));
  const invites = s.leasing.invites ?? [];
  return (
    <>
      <OwnBrands slotId={slotId} zoneId={zoneId} onDone={onDone} />
      <p class="small dim">
        不想自己出錢蓋店：付一筆洽談費邀請品牌，約 1.5 遊戲日後，最多 3 家願意來的品牌會出現在「開發 → 招商」，挑 1 家簽約。簽約後租戶自己裝修、經營，你收租金與抽成。簽約有鎖定期（租期的 1/4），期間不能解約，之後提前解約要付剩餘租金 30% 的違約金。邀約數量不限，同一業態一次一個。
      </p>
      {invites.length > 0 && (
        <div class="stack">
          {invites.map((iv) => (
            <p class="small" key={iv.id}>
              📨 已向{CATEGORY_BY_ID[iv.category]?.name}品牌發出邀約，{gameDeadline(iv.readyTick, s.tick)}回覆。
            </p>
          ))}
        </div>
      )}
      {options.map((c) => {
        // 大店（樓層空地化開了才有）：可選的大小＝業態允許的大小 ∩ 這一區放得下的，和自己開店一樣
        const spans: Span[] = openPlanEnabled(s) && footprintOf(c).options.length > 1 ? availableSpans(s, slotId, c) : [1];
        const dflt = footprintOf(c).default;
        const span: Span = picked[c.id] !== undefined && spans.includes(picked[c.id]!) ? picked[c.id]! : spans.includes(dflt) ? dflt : 1;
        const reuse = s.slots.some((x) => !x.shopId && !s.builds.some((b) => b.slot === x.id) && legacyFor(x, c.id, span));
        const fee = reuse ? Math.round((inviteFee(c.id, span, s.level) * TAKEOVER_INVITE_RATE) / 1000) * 1000 : inviteFee(c.id, span, s.level);
        const waiting = invites.some((i) => i.category === c.id) || s.leasing.candidates.some((x) => x.category === c.id);
        return (
          <div class="build-item" key={c.id}>
            <span class="b-ico">{categoryIcon(c.id)}</span>
            <div>
              <b>{c.name}</b> <GroupChip category={c.id} /> {waiting && <Chip tone="amber">洽談中</Chip>} {reuse && <Chip tone="amber">★ 有舊裝潢可沿用</Chip>}
              <div class="small dim">行情租金約 {money(marketRent(c.id) * leaseSpanMult(span, c.id))}／日・洽談費 {money(fee)}</div>
              {spans.length > 1 && (
                <div class="span-pick" role="radiogroup" aria-label="店面大小">
                  {spans.map((sp) => (
                    <button key={sp} type="button" role="radio" aria-checked={sp === span} class={`span-opt ${sp === span ? "on" : ""}`} onClick={() => setPicked({ ...picked, [c.id]: sp })}>
                      <span class="span-ico" aria-hidden="true">{sp > 1 ? "▮▮" : "▮"}</span>
                      <b>{sp > 1 ? `${sp} 格大店` : "1 格"}</b>
                      <small>{sp > 1 ? "租金高、客人多，要併相鄰空格" : "只佔 1 個空格"}</small>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <Btn kind="primary" small disabled={waiting || s.funds < fee} title={waiting ? "這個業態已經在洽談" : ""} onClick={() => run({ type: "inviteTenant", category: c.id, ...(span > 1 ? { span } : {}) }, `已向${c.name}品牌發出${span > 1 ? "大店" : ""}邀約`)}>
              邀約 {money(fee)}
            </Btn>
          </div>
        );
      })}
    </>
  );
}
