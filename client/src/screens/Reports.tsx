import { useState } from "preact/hooks";
import { CATEGORY_BY_ID, FACILITY_BY_KIND, PERSONAS, WEEKDAY_NAMES, dayLedger, dayOfTick, timeInfo, type DailyReport, type ReportLine } from "@coidle/shared";
import { AvgNetTable, type AvgRow } from "../components/AvgNetTable";
import { Card, Chip, Empty, Meter } from "../components/ui";
import { VTab, VTabs } from "../components/VTabs";
import { money, moneyShort, num, signed } from "../format";
import { categoryIcon, PERSONA_ICONS } from "../icons";
import { state } from "../store";
import { WEATHER_EMOJI, reportWeatherText } from "../ui/weatherUi";

const WHY_ICON = { good: "🟢", bad: "🔴", info: "🔹" } as const;

function Parts({ title, total, parts, sign }: { title: string; total: number; parts: ReportLine[]; sign: "+" | "−" }) {
  if (total === 0 && parts.length === 0) return null;
  return (
    <>
      <div>
        <span>
          {sign} {title}
        </span>
        <b>{money(total)}</b>
      </div>
      {parts.length > 1 &&
        parts.map((p) => (
          <div class="sub" key={p.label}>
            <span>{p.label}</span>
            <b>{money(p.amount)}</b>
          </div>
        ))}
    </>
  );
}

/** 一天的損益拆項：收入從哪來、錢花去哪，加總等於當天利潤 */
function PlCard({ r }: { r: DailyReport }) {
  const pl = r.pl;
  const lg = dayLedger({ revenue: r.revenue, rentIncome: r.rentIncome, purchases: r.purchases, fixed: r.fixed, repairs: r.repairs, stockBought: r.stockBought, stockCost: r.stockCost, fixedClosed: pl?.fixedClosed });
  const invest = r.invest ?? 0;
  const signedMoney = (n: number) => `${n > 0 ? "+" : ""}${money(n)}`;
  const costs = pl ? [...pl.otherParts, ...pl.fixedParts, ...pl.repairParts].filter((x) => x.amount > 0) : [];
  const costMax = Math.max(1, lg.stockCost, ...costs.map((x) => x.amount));
  return (
    <Card title="損益明細" right={<span class="small dim">錢從哪來、花去哪</span>}>
      <div class="ledger">
        <Parts title="營收" total={lg.revenue} parts={pl?.revenueParts ?? []} sign="+" />
        {lg.rentIncome > 0 && <Parts title="租金與抽成" total={lg.rentIncome} parts={pl?.rentParts ?? []} sign="+" />}
        <div>
          <span>− 賣出商品的成本（賣掉的貨，不是進的貨）</span>
          <b>{money(lg.stockCost)}</b>
        </div>
        {lg.otherCosts > 0 && <Parts title="其他變動支出" total={lg.otherCosts} parts={pl?.otherParts ?? []} sign="−" />}
        <Parts title="固定成本" total={lg.fixed} parts={pl?.fixedParts ?? []} sign="−" />
        {lg.fixedClosed > 0 && (
          <div class="sub">
            <span>其中打烊時段花的</span>
            <b>{money(lg.fixedClosed)}</b>
          </div>
        )}
        {lg.repairs !== 0 && <Parts title="維修、利息與罰款" total={lg.repairs} parts={pl?.repairParts ?? []} sign="−" />}
        <div class="total">
          <span>營運損益</span>
          <b class={lg.operating >= 0 ? "pos" : "neg"}>{signedMoney(lg.operating)}</b>
        </div>
        {invest !== 0 && (
          <div>
            <span>＋ 投資損益（賣股與配息）</span>
            <b>{signedMoney(invest)}</b>
          </div>
        )}
        {lg.stockBought > 0 && (
          <div class="sub">
            <span>今天進貨（變成庫存，不算虧損）</span>
            <b>{money(lg.stockBought)}</b>
          </div>
        )}
        <div class="total">
          <span>現金變化（資金實際增減）</span>
          <b class={r.profit >= 0 ? "pos" : "neg"}>{signedMoney(r.profit)}</b>
        </div>
      </div>
      {pl?.grossMargin !== undefined && (
        <p class="small dim" style={{ marginTop: "8px" }}>
          毛利率 {Math.round(pl.grossMargin * 100)}%{pl.breakEven !== undefined ? `・今天要賣到 ${money(pl.breakEven)} 才打平（實際 ${money(r.revenue)}）` : ""}
        </p>
      )}
      {costs.length > 1 && (
        <div class="stack" style={{ marginTop: "8px" }}>
          <div class="small dim">支出排行</div>
          {[{ label: "賣出商品成本", amount: lg.stockCost }, ...costs]
            .filter((x) => x.amount > 0)
            .sort((a, b) => b.amount - a.amount)
            .slice(0, 6)
            .map((x) => (
              <Meter key={x.label} label={x.label} value={(x.amount / costMax) * 100} hint={moneyShort(x.amount)} tone="amber" />
            ))}
        </div>
      )}
      {!pl && <p class="small dim" style={{ marginTop: "8px" }}>這天的日報是舊格式，沒有記錄各項來源；之後的日報會附上完整拆項。</p>}
    </Card>
  );
}

const REPORT_TABS: [string, string][] = [["day", "📰 今日"], ["pl", "💴 損益"], ["guests", "👥 客人"], ["rank", "🏆 排行"]];

export function Reports() {
  const s = state.value;
  const [sel, setSel] = useState<number | null>(null);
  if (!s) return null;
  if (s.reports.length === 0) {
    return (
      <Card title="營運日報">
        <Empty>還沒有日報。每個遊戲日（約 6 真實小時）結束時會出一份。</Empty>
      </Card>
    );
  }

  const list = s.reports.slice(-14);
  const idx = sel !== null && sel < list.length ? sel : list.length - 1;
  const r = list[idx]!;
  const max = Math.max(1, ...list.map((x) => Math.abs(x.profit)));
  const weekday = WEEKDAY_NAMES[timeInfo(r.day * 288).dow];
  const dow = new Date(`${r.date}T00:00:00Z`).getUTCDay();
  // 設施的人次換算成組數，和店鋪客人放在同一張客群比例圖
  const byPersona = Object.fromEntries(
    PERSONAS.map((p) => {
      const heads = (r.facilities ?? []).reduce((a, f) => a + (f.personas?.[p.id] ?? 0), 0);
      return [p.id, (r.groupsByPersona?.[p.id] ?? 0) + Math.round(heads / ((p.party[0] + p.party[1]) / 2))];
    }),
  );
  const allGroups = PERSONAS.reduce((a, p) => a + (byPersona[p.id] ?? 0), 0);
  // 舊日報沒有記房東收入：那天之前就租出去的店，用現在的租約回推
  const shops = r.shops.map((sh) => {
    if (sh.leaseIncome !== undefined) return sh;
    const cur = s.shops.find((x) => x.id === sh.id);
    if (cur?.mode !== "lease" || !cur.tenant || dayOfTick(cur.tenant.startTick) >= r.day) return sh;
    return { ...sh, leaseIncome: Math.round(sh.revenue * cur.commission + cur.rent) };
  });
  const ranking = [
    ...shops.map((sh) => ({ id: sh.id, icon: categoryIcon(sh.category), name: sh.name, kind: `${CATEGORY_BY_ID[sh.category]?.name ?? ""}${sh.leaseIncome === undefined ? "" : "・出租"}`, revenue: sh.leaseIncome ?? sh.revenue, extra: sh.leaseIncome === undefined ? "" : `租戶營業額 ${moneyShort(sh.revenue)}`, warn: sh.stockouts > 0 ? `缺${sh.stockouts}` : "", net: sh.net, reason: sh.reason })),
    ...(r.facilities ?? []).map((f) => {
      const legacy = FACILITY_BY_KIND[f.kind]?.legacyCategory ?? "";
      const count = f.kind === "parking" ? "" : f.visitors > 0 ? `${num(f.visitors)}${f.kind === "conference" || f.kind === "event_space" ? (f.leased ? " 人次" : " 場") : " 人次"}` : "";
      return { id: `fac:${f.kind}`, icon: categoryIcon(legacy), name: f.name, kind: f.leased ? "設施・招商" : "設施", revenue: f.revenue, extra: [count, f.cost > 0 ? `成本 ${moneyShort(f.cost)}` : ""].filter(Boolean).join("・"), warn: f.turned >= 20 ? "客滿" : "", net: undefined as number | undefined, reason: undefined as string | undefined };
    }),
  ].sort((a, b) => b.revenue - a.revenue);

  // 各店／設施每天的淨利（店的淨利舊日報沒有，略過那幾天）
  const byId = new Map<string, AvgRow>();
  const add = (id: string, icon: string, name: string, day: number, net: number) => {
    const row = byId.get(id) ?? { id, icon, name, days: [] };
    row.days.push({ day, net });
    byId.set(id, row);
  };
  for (const x of s.reports) {
    for (const sh of x.shops) if (sh.net !== undefined && s.shops.some((c) => c.id === sh.id)) add(sh.id, categoryIcon(sh.category), sh.name, x.day, sh.net);
    for (const f of x.facilities ?? []) add(`fac:${f.kind}`, categoryIcon(FACILITY_BY_KIND[f.kind]?.legacyCategory ?? ""), f.name, x.day, f.revenue - f.cost);
  }

  return (
    <>
      <Card title="每日利潤" right={<span class="small dim">近 {list.length} 天・點選查看</span>}>
        <div class="bars">
          {list.map((x, i) => (
            <div
              key={x.day}
              class={`bar ${x.profit < 0 ? "neg" : ""} ${i === idx ? "sel" : ""}`}
              style={{ height: `${Math.max(3, (Math.abs(x.profit) / max) * 100)}%`, cursor: "pointer" }}
              title={`${x.date} ${x.weather ? WEATHER_EMOJI[x.weather.kind] + " " : ""}${moneyShort(x.profit)}`}
              onClick={() => setSel(i)}
            />
          ))}
        </div>
      </Card>

      <VTabs vkey="mallReport" tabs={REPORT_TABS}>
      <VTab id="day">
      <Card
        title={`${r.date}（${WEEKDAY_NAMES[dow] ?? weekday}）`}
        right={
          <span class="row">
            {r.weather && <Chip tone={r.weather.kind === "storm" ? "red" : r.weather.kind === "rain" ? "cyan" : "amber"}>{reportWeatherText(r.weather)}</Chip>}
            <Chip tone={r.profit >= 0 ? "green" : "red"}>{r.profit >= 0 ? "盈" : "虧"} {moneyShort(r.profit)}</Chip>
          </span>
        }
      >
        <div class="stack">
          <div class="news">
            <h4>{r.headline}</h4>
            <ul>
              {r.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          </div>

          <div class="stat-grid">
            <div class="stat">
              <span>營收</span>
              <b>{moneyShort(r.revenue)}</b>
            </div>
            <div class="stat">
              <span>租金抽成</span>
              <b>{moneyShort(r.rentIncome)}</b>
            </div>
            <div class="stat">
              <span>進貨／變動</span>
              <b>{moneyShort(r.purchases)}</b>
              {(r.stockBought ?? 0) > 0 && <small class="dim">其中進貨 {moneyShort(r.stockBought ?? 0)}（存貨）</small>}
            </div>
            <div class="stat">
              <span>固定成本</span>
              <b>{moneyShort(r.fixed)}</b>
            </div>
            <div class="stat">
              <span>維修</span>
              <b>{moneyShort(r.repairs)}</b>
            </div>
            <div class="stat">
              <span>接待組數</span>
              <b>{num(r.groups)}</b>
            </div>
          </div>

          <div class="row small">
            <span>
              🏮 在地口碑 {r.localRep.end.toFixed(1)}（{signed(r.localRep.end - r.localRep.start)}）
            </span>
            <span>
              🧳 觀光熱度 {r.touristHeat.end.toFixed(1)}（{signed(r.touristHeat.end - r.touristHeat.start)}）
            </span>
            <span class="dim">離開的客人 {num(r.walkouts)} 組</span>
          </div>
        </div>
      </Card>

      {r.why && r.why.length > 0 && (
        <Card title={r.profit >= 0 ? "為什麼今天賺錢" : "為什麼今天虧錢"} right={<span class="small dim">原因與建議</span>}>
          <ul class="why-list" style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "6px" }}>
            {r.why.map((w, i) => (
              <li key={i} class="small">
                {WHY_ICON[w.tone]} {w.text}
              </li>
            ))}
          </ul>
        </Card>
      )}

      </VTab>
      <VTab id="pl">
        <PlCard r={r} />
      </VTab>
      <VTab id="guests">
      {r.groupsByPersona && allGroups > 0 && (
        <Card title="當日客群比例" right={<span class="small dim">{r.facilities?.length ? "依接待組數・含設施" : "依接待組數"}</span>}>
          <div class="stack">
            {PERSONAS.map((p) => {
              const n = byPersona[p.id] ?? 0;
              const pct = (n / allGroups) * 100;
              return <Meter key={p.id} label={`${PERSONA_ICONS[p.id]} ${p.name}`} value={pct} hint={`${Math.round(pct)}%（${num(n)} 組）`} tone="cyan" />;
            })}
          </div>
        </Card>
      )}

        <Card title="各類客人滿意度">
          <div class="stack">
            {PERSONAS.map((p) => {
              const v = r.avgSat[p.id];
              return v === null ? (
                <div class="small dim" key={p.id}>
                  {PERSONA_ICONS[p.id]} {p.name}：今日沒來
                </div>
              ) : (
                <Meter key={p.id} label={`${PERSONA_ICONS[p.id]} ${p.name}`} value={v * 100} hint={`${Math.round(v * 100)}`} />
              );
            })}
          </div>
        </Card>
      </VTab>
      <VTab id="rank">
        <Card title={r.facilities?.length ? "店鋪與設施排行" : "店鋪排行"} right={shops.some((x) => x.leaseIncome !== undefined) ? <span class="small dim">出租店依你的收入</span> : undefined}>
          <div class="stack">
            {ranking.map((x) => (
              <div class="row between small" key={x.id}>
                <span>
                  {x.icon} {x.name}
                  <span class="dim"> {x.kind}{x.extra ? `・${x.extra}` : ""}</span>
                  {x.reason && <div class="dim" style={{ fontSize: "0.85em" }}>{x.reason}</div>}
                </span>
                <span>
                  <b>{moneyShort(x.revenue)}</b>
                  {x.net !== undefined && <span class={x.net >= 0 ? "pos" : "neg"}> 淨{x.net >= 0 ? "賺" : "虧"} {moneyShort(Math.abs(x.net))}</span>}
                  {x.warn && <span class="neg"> {x.warn}</span>}
                </span>
              </div>
            ))}
          </div>
        </Card>
        <AvgNetTable title="日均淨利排行" rows={[...byId.values()]} note="店鋪淨利＝營收扣賣出成本與薪資（招商店是租金＋抽成）；設施＝收入扣成本。不含整座商場的固定開銷。" />
      </VTab>
      <VTab id="day">
      {r.events.length > 0 && (
        <Card title="當日事件">
          <div class="row">
            {r.events.map((e, i) => (
              <Chip key={i} tone="amber">
                {e}
              </Chip>
            ))}
          </div>
        </Card>
      )}
      </VTab>
      </VTabs>
      <p class="small dim" style={{ textAlign: "center" }}>
        資金目前 {money(s.funds)}
      </p>
    </>
  );
}
