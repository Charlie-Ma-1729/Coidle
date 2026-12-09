import { useState } from "preact/hooks";
import { CATEGORY_BY_ID, FACILITY_BY_KIND, PERSONAS, WEEKDAY_NAMES, dayOfTick, timeInfo } from "@coidle/shared";
import { Card, Chip, Empty, Meter } from "../components/ui";
import { money, moneyShort, num, signed } from "../format";
import { categoryIcon, PERSONA_ICONS } from "../icons";
import { state } from "../store";
import { WEATHER_EMOJI, reportWeatherText } from "../ui/weatherUi";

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
    ...shops.map((sh) => ({ id: sh.id, icon: categoryIcon(sh.category), name: sh.name, kind: `${CATEGORY_BY_ID[sh.category]?.name ?? ""}${sh.leaseIncome === undefined ? "" : "・出租"}`, revenue: sh.leaseIncome ?? sh.revenue, extra: sh.leaseIncome === undefined ? "" : `租戶營業額 ${moneyShort(sh.revenue)}`, warn: sh.stockouts > 0 ? `缺${sh.stockouts}` : "" })),
    ...(r.facilities ?? []).map((f) => {
      const legacy = FACILITY_BY_KIND[f.kind]?.legacyCategory ?? "";
      const count = f.kind === "parking" ? "" : f.visitors > 0 ? `${num(f.visitors)}${f.kind === "conference" || f.kind === "event_space" ? (f.leased ? " 人次" : " 場") : " 人次"}` : "";
      return { id: `fac:${f.kind}`, icon: categoryIcon(legacy), name: f.name, kind: f.leased ? "設施・招商" : "設施", revenue: f.revenue, extra: [count, f.cost > 0 ? `成本 ${moneyShort(f.cost)}` : ""].filter(Boolean).join("・"), warn: f.turned >= 20 ? "客滿" : "" };
    }),
  ].sort((a, b) => b.revenue - a.revenue);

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

      <div class="grid two">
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

        <Card title={r.facilities?.length ? "店鋪與設施排行" : "店鋪排行"} right={shops.some((x) => x.leaseIncome !== undefined) ? <span class="small dim">出租店依你的收入</span> : undefined}>
          <div class="stack">
            {ranking.map((x) => (
              <div class="row between small" key={x.id}>
                <span>
                  {x.icon} {x.name}
                  <span class="dim"> {x.kind}{x.extra ? `・${x.extra}` : ""}</span>
                </span>
                <span>
                  <b>{moneyShort(x.revenue)}</b>
                  {x.warn && <span class="neg"> {x.warn}</span>}
                </span>
              </div>
            ))}
          </div>
        </Card>
      </div>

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
      <p class="small dim" style={{ textAlign: "center" }}>
        資金目前 {money(s.funds)}
      </p>
    </>
  );
}
