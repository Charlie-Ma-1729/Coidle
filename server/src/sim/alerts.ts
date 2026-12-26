import { CATEGORY_BY_ID, EVENT_BY_ID, midEventView, INSPECTIONS, WORKSHOP_INFO, categoryHasStock, type MallState, type NotifyAlert } from "@coidle/shared";

const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;

function directOut(s: MallState): string[] {
  return s.shops
    .filter((x) => x.mode === "direct" && x.tenant === null && CATEGORY_BY_ID[x.category] && categoryHasStock(CATEGORY_BY_ID[x.category]!) && x.stock < 1)
    .map((x) => x.id);
}

/**
 * 比對模擬前後的狀態，找出「這段時間新發生」的事（純函式，不動狀態）。
 * 只看新出現的項目（用 uid／id 比對），所以離線補算很多天，每件事也只會各報一次；
 * 同一類事一次最多報 3 則，避免補算一大段時間時洗版。誰要收哪一類由玩家的通知設定決定（預設全關）。
 */
export function deriveAlerts(before: MallState, after: MallState): NotifyAlert[] {
  const out: NotifyAlert[] = [];
  const add = (a: NotifyAlert, counts: Map<string, number>) => {
    const n = counts.get(a.cat) ?? 0;
    if (n >= 3) return;
    counts.set(a.cat, n + 1);
    out.push(a);
  };
  const counts = new Map<string, number>();

  // 暫停等你
  const knownHold = new Set(before.clock.holds.events);
  const held = new Set<string>();
  for (const uid of after.clock.holds.events) {
    if (knownHold.has(uid)) continue;
    const pending = after.pending.find((p) => p.uid === uid);
    const def = pending ? EVENT_BY_ID[pending.defId] : undefined;
    const notice = after.inspections.pending.find((p) => p.uid === uid);
    const title = pending?.title ?? def?.title ?? (notice ? `${INSPECTIONS[notice.kind].name}預告` : null);
    if (!title) continue;
    held.add(uid);
    add({ cat: "hold", title: `⏸ 商場已暫停：${title}`, body: "有一件重要的事需要你決定，處理後時間會自動繼續。" }, counts);
  }

  // 新的待決事件（已經因為暫停通知過的不重複報）
  const knownEv = new Set(before.pending.map((p) => p.uid));
  for (const p of after.pending) {
    if (knownEv.has(p.uid) || held.has(p.uid)) continue;
    const def = EVENT_BY_ID[p.defId];
    add({ cat: "event", title: `⚡ ${p.title ?? def?.title ?? "新事件"}`, body: "有一件事等你決定處理方式，不處理的話到期會照預設方式處理。" }, counts);
  }

  // 研發中途出狀況（還沒選處理方式的新事件）
  const hadMid = new Set(before.workshop.jobs.filter((j) => j.mid).map((j) => j.uid));
  for (const j of after.workshop.jobs) {
    if (!j.mid || j.mid.pick || hadMid.has(j.uid)) continue;
    const shop = after.shops.find((x) => x.id === j.shopId);
    const ev = midEventView(j.mid.kind, CATEGORY_BY_ID[shop?.category ?? ""]?.group ?? "food");
    add({ cat: "rndevent", title: `${ev?.icon ?? "🧪"} 「${shop?.name ?? "工坊"}」研發出狀況：${ev?.title ?? "需要你決定"}`, body: "到研發完成前都可以處理，沒處理就照預設方式。" }, counts);
  }

  // 稽查預告
  const knownIns = new Set(before.inspections.pending.map((p) => p.uid));
  for (const n of after.inspections.pending) {
    if (knownIns.has(n.uid) || held.has(n.uid)) continue;
    add({ cat: "inspection", title: `🧾 ${INSPECTIONS[n.kind].name}預告`, body: "有稽查要來了，可以先到「設備與稽查」準備。" }, counts);
  }

  // 新客訴
  const knownInbox = new Set(before.inbox.map((i) => i.uid));
  for (const i of after.inbox) {
    if (i.kind !== "complaint" || knownInbox.has(i.uid)) continue;
    const shop = after.shops.find((x) => x.id === i.shopId);
    add({ cat: "complaint", title: `📬 ${shop ? `「${shop.name}」` : ""}收到客訴`, body: i.text.slice(0, 60) }, counts);
  }

  // 缺貨：本來有貨、現在歸零的直營店
  const wasOut = new Set(directOut(before));
  for (const id of directOut(after)) {
    if (wasOut.has(id)) continue;
    const shop = after.shops.find((x) => x.id === id);
    add({ cat: "stockout", title: `📦 「${shop?.name ?? "店面"}」缺貨了`, body: "庫存歸零，客人買不到。到「補貨與供應」補一些貨。" }, counts);
  }

  // 資金見底
  if (before.funds >= 0 && after.funds < 0) {
    add({ cat: "cash", title: "💴 資金見底", body: `帳上資金剩 ${money(after.funds)}，請盡快處理。` }, counts);
  }

  // 熟客心聲
  const knownVoice = new Set((before.voices ?? []).map((v) => v.uid));
  for (const v of after.voices ?? []) {
    if (knownVoice.has(v.uid)) continue;
    add({ cat: "voice", title: "🗣️ 熟客有話想說", body: v.text.slice(0, 60) }, counts);
  }

  // 研發完成（新的驗收結果：試吃／試用／試演／體驗，依業態）
  const knownTasting = new Set(before.workshop.tastings.map((t) => t.uid));
  for (const t of after.workshop.tastings) {
    if (knownTasting.has(t.uid)) continue;
    const shop = after.shops.find((x) => x.id === t.shopId);
    const group = (shop && CATEGORY_BY_ID[shop.category]?.group) || "food";
    add({ cat: "research", title: `🧪 「${shop?.name ?? "工坊"}」研發完成`, body: `${WORKSHOP_INFO[group].tasting}結果出來了，來決定要不要上架。` }, counts);
  }

  // 施工完成：原本在施工、現在不在了，而且店面確實出現／升級了
  const stillBuilding = new Set(after.builds.map((b) => b.id));
  for (const b of before.builds) {
    if (stillBuilding.has(b.id)) continue;
    const shop = b.shopId ? after.shops.find((x) => x.id === b.shopId) : after.shops.find((x) => x.slot === b.slot);
    if (!shop) continue; // 被取消
    add({ cat: "build", title: `🏗️ 「${shop.name}」施工完成`, body: b.kind === "upgrade" ? "擴建完工了。" : b.kind === "move" ? "搬遷完成了。" : b.kind === "convert" ? "改建完成，重新開張。" : b.kind === "enlarge" ? "原地擴建完成。" : "新店完工，可以開張了。" }, counts);
  }

  // 升級
  if (after.level > before.level) add({ cat: "levelup", title: `⭐ 商場升到 Lv.${after.level}`, body: "恭喜！新的店面格與功能可能已經解鎖。" }, counts);

  // 政府相關：新的紀錄裡跟政府有關的
  const oldLog = new Set(before.log.map((l) => `${l.tick}|${l.text}`));
  for (const l of after.log) {
    if (oldLog.has(`${l.tick}|${l.text}`) || !/^(🏛️|📜)/u.test(l.text)) continue;
    add({ cat: "gov", title: l.text.slice(0, 40), body: l.text.slice(0, 120) }, counts);
  }

  // 每日日報
  if (after.reports.length > before.reports.length) {
    const r = after.reports[after.reports.length - 1]!;
    add({ cat: "report", title: `📰 ${r.date} 日報`, body: `${r.profit >= 0 ? "盈餘" : "虧損"} ${money(Math.abs(r.profit))}・${r.groups} 組客人` }, counts);
  }
  return out;
}
