import { GameDate } from "../components/GameDate";
import { AvgNetTable } from "../components/AvgNetTable";
import { enterMall } from "../groupNav";
import { SubsidiaryList } from "./SubsidiaryList";
import { useEffect, useState } from "preact/hooks";
import { DISTRESS_NAME, distressStage, ALL_VENTURE_DEFS,
  UNDERCURRENT,
  GEO_PREF_BY_ID,
  hqRent,
  FOUNDING_COST,
  SITE_FEATURE,
  foundingFee,
  type PrefId,
  EXTRA_MIN_LEVEL,
  EXTRA_PROFIT_MULT,
  FIN,
  finBizGateOf,
  MAX_INSTANCES,
  SPECS,
  baseKind,
  cleanGroupName,
  groupCashOf,
  groupMode,
  GROUP_NAME_MAX,
  authorityMember,
  instanceCost,
  instanceKeys,
  instanceName,
  specOfKey,
  type GState,
  type PublicMallState,
  type StaffingState,
  dayOfTick,
  dayWeather,
  timeInfo,
} from "@coidle/shared";
import { Btn, Card, Chip, Field } from "../components/ui";
import { api, request } from "../api";
import { IpoIssuerBlock } from "../components/IpoPanels";
import { ShareholderMeeting } from "../components/ShareholderMeeting";
import { money } from "../format";
import { VentureIntroSheet, type Intro } from "../components/VentureIntro";
import { SitePicker } from "../components/SitePicker";
import { errMsg, groupPage, groupTab, leaveMall, mallId, mallInfo, myMalls, refreshHoldings, refreshMe, run, state, toast, user } from "../store";
import { GroupFinanceCard } from "./GroupFinance";
import { confirmThen } from "../components/ConfirmHost";
import { GroupMembers } from "../components/finance/GroupMembers";
import { GroupTodoList, groupTodos } from "./GroupTodos";
import { Staffing } from "./Group";
import { GroupTownView } from "./GroupTownView";
import { VenturePanel } from "./VenturePanel";
import { GAME_KINDS } from "./deep";
import { VentureGame } from "./VentureGame";
import { VTab } from "../components/VTabs";
import { SpecialCard } from "../components/SpecialCard";
import { GroupShadowCard } from "../components/GroupShadowCard";
import { TenderSummary } from "./TenderCard";
import { JointTenderCard } from "./JointTenderCard";
import { IndustryCard } from "./IndustryCard";
import { ElectionCard } from "./ElectionCard";
import { CrossGroupCard } from "./CrossGroupCard";
import { GuildCard } from "./GuildCard";
import { RelationCard } from "./RelationCard";
import { JvCard } from "./JvCard";
import { GroupMgmtCard } from "./GroupMgmtCard";
import { GroupCardCard } from "./GroupCard";

const GROUP_TABS = [
  { id: "overview", label: "🌆 總覽" },
  { id: "ventures", label: "🏢 事業" },
  { id: "malls", label: "🏬 旗下商場" },
  { id: "money", label: "👥 股東與資金" },
  { id: "outside", label: "🤝 對外" },
  { id: "shadow", label: "🌒 暗面" },
] as const;

/** 集團首頁：開設集團之後的新首頁。商場與每個事業都是一張卡，點進去就是各自的頁面 */
export function GroupHome() {
  const s = state.value;
  const gid = s?.hq?.groupId;
  useEffect(() => {
    if (gid !== undefined) void refreshHoldings();
  }, [gid]);
  if (!s?.group) return null;
  const last = s.reports[s.reports.length - 1];
  const vents = Object.entries(s.ventures ?? {}) as [string, GState | StaffingState][];
  const nets = vents.map(([, v]) => (v.last ? v.last.revenue - v.last.cost : 0));
  const ventureNet = nets.reduce((a, b) => a + b, 0);
  const total = last?.profit ?? 0;
  const funds = groupMode(s);
  const hq = s.hq; // 集團控股公司的本部：沒有自己的商場現金
  const groupCash = s.funds + groupCashOf(s);
  const todos = groupTodos(s);
  // 稽查決定好怎麼應對就不算「待處理」
  const mallWaiting = s.pending.length + s.inspections.pending.filter((n) => n.prep === null).length;
  // 本部才有街景與旗下商場；一般集團首頁直接看事業
  const picked = groupTab.value;
  const tab = !picked || (!hq && (picked === "overview" || picked === "malls")) ? (hq ? "overview" : "ventures") : picked;
  return (
    <div class="group-home">
      <div class="group-head">
        <h1>🏢 {s.group.name}</h1>
        <span class="small dim">{hq ? `集團首頁・持股過半商場 ${hq.malls} 座・事業 ${vents.length} 個` : `集團首頁・旗下 ${1 + vents.length} 個事業`}</span>
        <GameDate s={s} />
        <span style={{ marginLeft: "auto" }}>
          <Btn small onClick={() => leaveMall()}>
            {hq ? "大廳" : "換一座商場"}
          </Btn>
        </span>
      </div>
      <div class="group-kpis">
        <div>
          <small class="dim">集團現金合計</small>
          <b>{money(groupCash)}</b>
          {hq && <small class="dim">集團庫 {money(s.group.treasury ?? 0)}</small>}
          {funds && !hq && (
            <small class="dim">
              商場 {money(s.funds)}・集團庫 {money(s.group.treasury ?? 0)}
            </small>
          )}
        </div>
        <div>
          <small class="dim">昨日全集團損益</small>
          <b>{money(total)}</b>
        </div>
        <div>
          <small class="dim">其中事業合計</small>
          <b>{money(ventureNet)}</b>
        </div>
        <div>
          <small class="dim">需要處理</small>
          <b>{todos.length} 件</b>
        </div>
      </div>
      <nav class="zones" aria-label="集團分頁">
        {GROUP_TABS.filter((t) => (t.id !== "overview" && t.id !== "malls") || !!hq).filter((t) => t.id !== "shadow" || UNDERCURRENT.enabled).map((t) => (
          <button key={t.id} type="button" class={`zone-tab ${tab === t.id ? "active" : ""}`} aria-pressed={tab === t.id} onClick={() => (groupTab.value = t.id)}>
            {t.label}
          </button>
        ))}
      </nav>
      {tab === "overview" && hq && (
        <>
          {todos.length > 0 && <GroupTodoList items={todos} />}
          {(s.group.treasury ?? 0) <= 0 && (hq.wholly ?? []).some((m) => m.free > 0) && (
            <Card title="💴 集團庫還是空的">
              <div class="stack">
                <p class="small">開新事業、開新商場的錢從集團庫出。先把商場賺的錢「上繳」一部分到集團庫（不用繳稅，之後也能撥回去）。</p>
                <Btn small kind="primary" onClick={() => (groupTab.value = "malls")}>
                  去上繳資金
                </Btn>
              </div>
            </Card>
          )}
          <TownCard s={s} />
          <div class="company-grid">
            {(hq.list ?? []).map((m) => (
              <button type="button" key={m.id} class={`company-card ${(m.pending ?? 0) > 0 ? "alert" : ""}`} disabled={!myMalls.value.some((x) => x.id === m.id)} onClick={() => void enterMall(m.id)}>
                <span class="c-ico">🏬</span>
                <span class="c-name">{m.name}</span>
                <small class="dim">Lv.{m.level}・{m.shops} 間店</small>
                <small>進入商場 ›</small>
                {(m.pending ?? 0) > 0 && <Chip tone="amber">{m.pending} 件待處理</Chip>}
              </button>
            ))}
            {vents.map(([key, v]) => (
              <VentureCard key={key} k={key} v={v} />
            ))}
            <button type="button" class="company-card add" onClick={() => (groupTab.value = "ventures")}>
              <span class="c-ico">➕</span>
              <span class="c-name">開新事業</span>
              <small class="dim">飯店、物流、電力…</small>
            </button>
          </div>
        </>
      )}
      {tab === "ventures" && (
        <>
          <AvgNetTable
            title="各事業日均淨利"
            note="淨利＝當天營收扣營運成本。"
            rows={vents.map(([key, v]) => {
              const spec = specOfKey(key);
              const def = ALL_VENTURE_DEFS.find((d) => d.kind === baseKind(key));
              return { id: key, icon: def?.icon ?? "🏢", name: spec ? instanceName(spec, key, v as GState) : (def?.name ?? key), days: (v.hist ?? []).map((h) => ({ day: h.day, net: h.revenue - h.cost })) };
            })}
          />
          <div class="company-grid">
            {!hq && (
              <button type="button" class={`company-card ${mallWaiting > 0 ? "alert" : ""}`} onClick={() => (groupPage.value = "mall")}>
                <span class="c-ico">🏬</span>
                <span class="c-name">商場</span>
                <small class="dim">Lv.{s.level}・{s.shops.length} 間店</small>
                <small>現金 {money(s.funds)}</small>
                <small>昨日本業約 {money(total - ventureNet)}</small>
                {mallWaiting > 0 && <Chip tone="amber">{mallWaiting} 件待處理</Chip>}
              </button>
            )}
            {vents.map(([key, v]) => (
              <VentureCard key={key} k={key} v={v} />
            ))}
          </div>
          {hq?.malls === 0 && <p class="small">目前沒有持股過半的商場：現有事業照常營運，但不能開新事業。</p>}
          <OpenNew s={s} />
        </>
      )}
      {tab === "malls" && hq && (
        <>
          <SubsidiaryList hq={hq} />
          <HqCard hq={hq} />
          <GroupCardCard hq={hq} />
          <OpenMallCard hq={hq} treasury={s.group.treasury ?? 0} />
          {(hq.wholly?.length ?? 0) > 0 && <SubsidiaryFundsCard hq={hq} treasury={s.group.treasury ?? 0} />}
        </>
      )}
      {tab === "money" && (
        <>
        <GroupFinanceCard s={state.value!} />
        <>
          {hq && <GroupMembers groupId={hq.groupId} />}
          <FundsCard s={s} />
          <IpoCard />
          <GroupMgmtCard s={s} />
          {!hq && <MeetingCard />}
        </>
        </>
      )}
      {tab === "outside" && (
        <>
          <TenderSummary s={s} />
          <JointTenderCard s={s} />
          <ElectionCard s={s} />
          <IndustryCard s={s} />
          <RelationCard />
          <JvCard s={s} />
          <CrossGroupCard s={s} />
          <GuildCard s={s} />
        </>
      )}
      {tab === "shadow" && <GroupShadowCard s={s} />}
    </div>
  );
}

function VentureCard({ k, v }: { k: string; v: GState | StaffingState }) {
  const spec = specOfKey(k);
  const def = ALL_VENTURE_DEFS.find((d) => d.kind === baseKind(k));
  const name = spec ? instanceName(spec, k, v as GState) : (def?.name ?? k);
  const net = v.last ? v.last.revenue - v.last.cost : 0;
  return (
    <button type="button" class={`company-card ${v.event ? "alert" : ""}`} onClick={() => (groupPage.value = k)}>
      <span class="c-ico">{def?.icon ?? "🏢"}</span>
      <span class="c-name">{name}</span>
      {v.cash !== undefined && <small>現金 {money(v.cash)}{v.cash < 0 ? "（欠集團）" : ""}</small>}
      <small class="dim">累計損益 {money(v.profit)}</small>
      <small>昨日 {v.last ? money(net) : "—"}</small>
      {distressStage(v as GState, dayOfTick(state.value!.tick)) > 0 && <Chip tone="red">{DISTRESS_NAME[distressStage(v as GState, dayOfTick(state.value!.tick))]}</Chip>}
      {v.event && <Chip tone="amber">有狀況要處理</Chip>}
    </button>
  );
}

/** 集團街景：總部、持股過半商場與各事業的動態畫面 */
function TownCard({ s }: { s: PublicMallState }) {
  const hq = s.hq!;
  const names: Record<string, string> = {};
  for (const m of hq.list ?? []) names[`m${m.id}`] = m.name;
  const clock = timeInfo(s.tick);
  const day = dayOfTick(s.tick);
  const ventures = (Object.entries(s.ventures ?? {}) as [string, GState | StaffingState][]).map(([key, v]) => {
    const spec = specOfKey(key);
    const def = ALL_VENTURE_DEFS.find((d) => d.kind === baseKind(key));
    names[key] = spec ? instanceName(spec, key, v as GState) : (def?.name ?? key);
    return { key, icon: def?.icon ?? "🏢", net: v.last ? v.last.revenue - v.last.cost : 0, event: !!v.event };
  });
  const input = {
    day,
    minute: clock.hour * 60 + clock.minute,
    weather: dayWeather(day).kind,
    needPref: !!hq.needPref,
    treasury: s.group?.treasury ?? 0,
    malls: hq.list ?? [],
    ventures,
    scandal: (s.scandal ?? 0) > day,
    politics: s.politics && s.politics.until > day ? s.politics.level : 0,
    legal: s.hqLegal ?? 0,
  };
  return (
    <Card title="🌆 集團街景">
      <GroupTownView
        input={input}
        names={names}
        onOpen={(key) => {
          if (!/^m\d+$/.test(key)) return void (groupPage.value = key);
          const id = Number(key.slice(1));
          if (!myMalls.value.some((x) => x.id === id)) return toast("你不是這座商場的成員", "error");
          // 街景上誤點很常見：先問一聲再換畫面
          confirmThen(`進入「${names[key]}」的商場畫面？`, () => enterMall(id), { ok: "進入" });
        }}
      />
      <p class="small dim">金幣流向總部＝賺錢，紅幣＝由總部貼錢；總部亮燈樓層代表集團庫規模。</p>
    </Card>
  );
}

/** 總部：所在縣與月結地租；掌權者可以改 */
function HqCard({ hq }: { hq: NonNullable<PublicMallState["hq"]> }) {
  const name = (p: string) => GEO_PREF_BY_ID[p as PrefId]?.zh ?? p;
  const choose = async (pref: string) => {
    try {
      await request("POST", `/api/groups/${hq.groupId}/hq`, { pref });
      toast(`總部設在${name(pref)}`, "ok");
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  return (
    <Card title="🏯 集團總部" right={hq.needPref ? <Chip tone="red">要重選</Chip> : undefined}>
      <div class="stack">
        <p class="small dim">
          {hq.pref ? `目前在${name(hq.pref)}，每月地租 ${money(hqRent(hq.pref))}，從集團庫扣。` : "旗下商場還沒有所在車站，總部暫時沒有地點，也不收地租。"}
          {hq.needPref ? "這個縣已經沒有旗下商場：重選前照舊付租，也不能開新事業。" : ""}
        </p>
        {(hq.prefs?.length ?? 0) > 0 && (
          <div class="row" style={{ flexWrap: "wrap", gap: 6 }}>
            {hq.prefs!.map((p) => (
              <Btn key={p} small disabled={p === hq.pref && !hq.needPref} onClick={() => choose(p)}>
                {name(p)}（{money(hqRent(p))}／月）
              </Btn>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}

/** 用集團庫開新商場：空商場、集團持股 100%；只有掌權者會成功 */
function OpenMallCard({ hq, treasury }: { hq: NonNullable<PublicMallState["hq"]>; treasury: number }) {
  const [name, setName] = useState("");
  const [station, setStation] = useState<{ id: string; name: string } | null>(null);
  const [pick, setPick] = useState(false);
  const [busy, setBusy] = useState(false);
  const no = hq.openNo ?? 1;
  const fee = foundingFee(no);
  const open = async () => {
    setBusy(true);
    try {
      await request("POST", `/api/groups/${hq.groupId}/open`, { name: name.trim(), station: station?.id });
      toast(`「${name.trim()}」開好了，在總覽就能進入`, "ok");
      setName("");
      setStation(null);
      await refreshMe();
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="🏬 開新商場">
      <div class="stack">
        <p class="small dim">
          集團的第 {no} 座：從集團庫付 {money(fee)}，開出來是有 {money(FOUNDING_COST)} 現金的空商場，集團持股 100%
          {fee > FOUNDING_COST ? `；多出的 ${money(fee - FOUNDING_COST)} 是規費，不退` : ""}。只有掌權者可以開。
        </p>
        <Field label="商場名稱">
          <input type="text" maxLength={30} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        </Field>
        {SITE_FEATURE.enabled && (
          <div class="row between">
            <span class="small">{station ? `${station.name} 站` : "尚未選擇車站"}</span>
            <Btn small onClick={() => setPick(!pick)}>
              {pick ? "收起" : "選擇車站"}
            </Btn>
          </div>
        )}
        {SITE_FEATURE.enabled && pick && (
          <SitePicker
            confirmFirst
            selected={station?.id}
            onPick={(st) => {
              setStation(st);
              setPick(false);
            }}
          />
        )}
        <Btn kind="primary" disabled={busy || !name.trim() || treasury < fee} onClick={open}>
          {treasury < fee ? "集團庫不足" : `開幕（${money(fee)}）`}
        </Btn>
      </div>
    </Card>
  );
}

/** 集團持股 100% 的商場：上繳（配当）與撥入（増資），都不課稅；只有掌權者會成功 */
function SubsidiaryFundsCard({ hq, treasury }: { hq: NonNullable<PublicMallState["hq"]>; treasury: number }) {
  const list = hq.wholly ?? [];
  const [mall, setMall] = useState(list[0]!.id);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const cur = list.find((m) => m.id === mall) ?? list[0]!;
  const n = Math.floor(Number(amount));
  const ok = !busy && Number.isInteger(n) && n >= 1;
  const send = async (dir: "up" | "down") => {
    setBusy(true);
    try {
      await request("POST", `/api/groups/${hq.groupId}/funds`, { mallId: cur.id, dir, amount: n });
      toast(dir === "up" ? `已上繳 ${money(n)}` : `已撥入 ${money(n)}`, "ok");
      setAmount("");
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="🔁 100% 子公司資金">
      <div class="stack">
        <p class="small dim">上繳記成配当、撥入記成増資，都不課稅。上繳時要留下待繳帳單與未還借款；有未彌補虧損的商場不能上繳。只有掌權者可以做。</p>
        <select value={cur.id} onChange={(e) => setMall(Number((e.target as HTMLSelectElement).value))}>
          {list.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}（現金 {money(m.funds)}）
            </option>
          ))}
        </select>
        <p class="small">
          可上繳 {money(cur.free)}
          {cur.loss ? "（有未彌補的虧損）" : ""}・集團庫 {money(treasury)}
        </p>
        <Field label="金額">
          <input type="number" min={1} value={amount} onInput={(e) => setAmount((e.target as HTMLInputElement).value)} />
        </Field>
        <div class="row" style={{ gap: 8 }}>
          <Btn kind="primary" disabled={!ok || n > cur.free} onClick={() => send("up")}>
            上繳到集團庫
          </Btn>
          <Btn disabled={!ok || n > treasury} onClick={() => send("down")}>
            撥入這座商場
          </Btn>
        </div>
      </div>
    </Card>
  );
}

/** 公開發行（IPO）：上市的是集團，所以入口在集團首頁；只有管事的人（掌權者，沒有就是店主）看得到 */
export function IpoCard() {
  const id = mallId.value;
  const info = mallInfo.value;
  const me = user.value;
  const [total, setTotal] = useState<number | null>(null);
  useEffect(() => {
    if (id === null) return;
    api.holdings(id).then((v) => setTotal(v.total)).catch(() => setTotal(null));
  }, [id]);
  const isAuthority = !!info && authorityMember(info.members)?.userId === me?.id;
  if (id === null || !isAuthority || total === null) return null;
  return (
    <Card title="📈 公開發行（IPO）">
      <IpoIssuerBlock mallId={id} outstanding={total} />
    </Card>
  );
}

/** 股東會（階段 6.2）：集團首頁給成員看；股東不在成員名單時從股市頁的玩家集團進去 */
export function MeetingCard() {
  const id = mallId.value;
  const info = mallInfo.value;
  if (id === null || !info) return null;
  return (
    <Card title="🗳️ 股東會">
      <ShareholderMeeting bare mallId={id} members={info.members.map((m) => ({ userId: m.userId, name: m.displayName }))} />
    </Card>
  );
}

/** 資金分配：商場、集團庫與各事業各有自己的現金，集團在它們之間撥款（總量不變）；各事業的損益自己算 */
export function FundsCard({ s, to, from }: { s: PublicMallState; to?: string; from?: string }) {
  const [src, setSrc] = useState(from ?? (s.hq ? "treasury" : "mall"));
  const [dst, setDst] = useState(to ?? (s.hq ? (Object.keys(s.ventures ?? {})[0] ?? "treasury") : "treasury"));
  const [amount, setAmount] = useState("");
  if (!groupMode(s)) {
    return (
      <Card title="🏦 集團資金">
        <div class="stack">
          <p class="small dim">這個集團還是舊的資金方式：事業的收支直接進商場現金。改成「資金分配制」後，商場、集團庫與各事業各有自己的現金，集團再用撥款分配，各事業的損益自己算。只有掌權者可以升級；升級後商場現金照舊、集團庫與各事業現金從 0 開始。</p>
          <Btn kind="primary" onClick={() => run({ type: "upgradeGroupFunds" }, "已改成資金分配制")}>
            升級成資金分配制
          </Btn>
        </div>
      </Card>
    );
  }
  const nodes: { id: string; label: string; cash: number }[] = [
    ...(s.hq ? [] : [{ id: "mall", label: "🏬 商場", cash: s.funds }]),
    { id: "treasury", label: "🏦 集團庫", cash: s.group?.treasury ?? 0 },
    ...Object.entries(s.ventures ?? {})
      .filter(([, v]) => (v as { cash?: number }).cash !== undefined)
      .map(([key, raw]) => {
        const spec = specOfKey(key);
        const v = raw as GState;
        return { id: key, label: `${spec?.icon ?? "🏢"} ${spec ? instanceName(spec, key, v) : (v.name ?? key)}`, cash: v.cash ?? 0 };
      }),
  ];
  const n = Math.floor(Number(amount));
  const ok = Number.isFinite(n) && n >= 1 && src !== dst && (nodes.find((x) => x.id === src)?.cash ?? 0) >= n;
  const sel = (value: string, set: (v: string) => void, fixed?: string) => (
    <select value={value} disabled={fixed !== undefined} onChange={(e) => set((e.target as HTMLSelectElement).value)}>
      {nodes.map((x) => (
        <option key={x.id} value={x.id}>
          {x.label}（{money(x.cash)}）
        </option>
      ))}
    </select>
  );
  return (
    <Card title="🏦 集團資金分配">
      <div class="stack">
        <p class="small dim">撥款只是在口袋之間搬錢；事業現金為負＝欠集團。</p>
        <div class="row">
          <Field label="從">{sel(src, setSrc, from)}</Field>
          <Field label="撥到">{sel(dst, setDst, to)}</Field>
          <Field label="金額">
            <input type="number" min={1} step={1_000_000} value={amount} onInput={(e) => setAmount((e.target as HTMLInputElement).value)} />
          </Field>
        </div>
        <Btn kind="primary" disabled={!ok} onClick={() => run({ type: "groupTransfer", from: src, to: dst, amount: n }, "已撥款").then((r) => r && setAmount(""))}>
          撥款
        </Btn>
      </div>
    </Card>
  );
}

/** 開辦新事業（含同類多開，門檻極高） */
function OpenNew({ s }: { s: PublicMallState }) {
  const [names, setNames] = useState<Record<string, string>>({});
  const [intro, setIntro] = useState<Intro | null>(null);
  const mode = groupMode(s);
  return (
    <>
    <Card title="➕ 開辦事業">
      <div class="company-grid">
        {ALL_VENTURE_DEFS.map((def) => {
          const spec = SPECS[def.kind];
          const have = instanceKeys(s.ventures, def.kind);
          const n = have.length + (have.length === 0 && s.ventures?.[def.kind] ? 1 : 0);
          const cost = instanceCost(def.cost, n);
          let why: string | null = null;
          if (s.level < def.minLevel) why = `${s.hq ? "過半商場最高等級" : "商場"}要 Lv.${def.minLevel}`;
          else if (n > 0 && (!spec || spec.unique)) why = "這個事業只能開一間";
          else if (n >= MAX_INSTANCES) why = `最多 ${MAX_INSTANCES} 間`;
          else if (n > 0 && s.level < EXTRA_MIN_LEVEL) why = `多開要商場 Lv.${EXTRA_MIN_LEVEL}`;
          else if (n > 0) {
            const last = (s.ventures as Record<string, GState>)[have[have.length - 1]!];
            if (last && last.profit < def.cost * EXTRA_PROFIT_MULT) why = `上一間累計淨利要達 ${money(def.cost * EXTRA_PROFIT_MULT)}（現在 ${money(last.profit)}）`;
          }
          if (!why && def.kind === "finance") {
            const gate = finBizGateOf(s);
            if (gate.length > 0) why = gate.join("；");
            else if (!groupMode(s)) why = "要資金分配制的集團（準備金鎖在事業帳上）";
            else if ((s.group?.treasury ?? 0) + s.funds < cost + FIN.reserveBase) why = `資金不足（開辦費＋鎖定準備金 ${money(cost + FIN.reserveBase)}）`;
          }
          if (!why && s.hq?.malls === 0) why = "沒有持股過半的商場";
          if (!why && (s.hq ? (s.group?.treasury ?? 0) : s.funds) < cost) why = s.hq ? "集團庫不足" : "資金不足";
          return (
            <div key={def.kind} class="company-card add" style={{ cursor: "default" }}>
              <span class="c-ico">{def.icon}</span>
              <span class="c-name">{def.name}</span>
              <small class="dim">{n > 0 ? (spec?.unique ? "已開辦" : `已有 ${n} 間，再開第 ${n + 1} 間`) : "尚未開辦"}・{money(cost)}</small>
              <input
                type="text"
                maxLength={GROUP_NAME_MAX}
                placeholder={`事業名稱（可不填，預設「${def.name}${n > 0 ? ` ${n + 1}` : ""}」）`}
                value={names[def.kind] ?? ""}
                onInput={(e) => setNames({ ...names, [def.kind]: (e.target as HTMLInputElement).value })}
              />
              <Btn
                small
                kind={why ? "ghost" : "primary"}
                disabled={!!names[def.kind]?.trim() && !cleanGroupName(names[def.kind])}
                onClick={() => {
                  const title = names[def.kind]?.trim() || def.name;
                  setIntro({
                    def,
                    cost,
                    why,
                    name: title,
                    payNote: [mode ? (s.hq || (s.group?.treasury ?? 0) >= cost ? "集團庫出資" : "商場出資") : "", def.kind === "finance" ? `另鎖定準備金 ${money(FIN.reserveBase)}` : ""].filter(Boolean).join("，") || undefined,
                    onFound: () => run({ type: "foundVenture", kind: def.kind, ...(names[def.kind]?.trim() ? { name: names[def.kind]!.trim() } : {}) }, `開辦了「${title}」`),
                  });
                }}
              >
                看簡介・開辦
              </Btn>
              {why && <small class="dim">{why}。只有掌權者可以開辦。</small>}
            </div>
          );
        })}
      </div>
    </Card>
      {intro && <VentureIntroSheet {...intro} onClose={() => setIntro(null)} />}
    </>
  );
}

/** 事業頁：目前是共用面板（之後每個事業長出自己的場景與玩法，見 docs/group-world.md） */
export function VenturePage({ vkey }: { vkey: string }) {
  const s = state.value;
  if (!s) return null;
  const spec = specOfKey(vkey);
  const v = (s.ventures as Record<string, GState | StaffingState> | undefined)?.[vkey];
  const back = (
    <div class="row">
      <Btn small onClick={() => (groupPage.value = "home")}>
        ← 集團首頁
      </Btn>
      {!s.hq && (
        <Btn small onClick={() => (groupPage.value = "mall")}>
          🏬 商場
        </Btn>
      )}
    </div>
  );
  if (!v) {
    return (
      <div class="venture-page">
        {back}
        <p class="empty">找不到這個事業。</p>
      </div>
    );
  }
  if (spec && GAME_KINDS.has(spec.kind) && (v as { deep?: Record<string, unknown> }).deep?.[spec.kind]) {
    return (
      <div class="venture-page">
        <VenturePanel
          s={s}
          spec={spec}
          v={v as GState}
          vkey={vkey}
          onBack={() => (groupPage.value = "home")}
          special={spec.kind === "talent" ? <SpecialCard s={s} vkey={vkey} /> : undefined}
          extra={
            <>
              {spec.kind !== "talent" && <SpecialCard s={s} vkey={vkey} />}
              <RenameRow vkey={vkey} name={(v as { name?: string }).name} fallback={instanceName(spec, vkey, v as GState)} cash={(v as { cash?: number }).cash} />
              {(v as { cash?: number }).cash !== undefined && <FundsCard s={s} to={vkey} from="treasury" />}
            </>
          }
        />
      </div>
    );
  }
  if (!spec && vkey === "staffing") {
    const sv = v as StaffingState;
    const cash = (v as { cash?: number }).cash;
    return (
      <div class="venture-page">
        <VentureGame s={s} spec={{ kind: "staffing" as never, icon: "🧑‍🏫" }} title={sv.name ?? "人力派遣・教育"} v={v as unknown as GState} vkey={vkey} onBack={() => (groupPage.value = "home")}>
          <Staffing s={s} v={sv} game />
          <VTab id="boss">
            <SpecialCard s={s} vkey={vkey} />
            <RenameRow vkey={vkey} name={sv.name} fallback="人力派遣・教育" cash={cash} />
            {cash !== undefined && <FundsCard s={s} to={vkey} from="treasury" />}
          </VTab>
        </VentureGame>
      </div>
    );
  }
  return (
    <div class="venture-page">
      {back}
      <RenameRow vkey={vkey} name={(v as { name?: string }).name} fallback={spec ? instanceName(spec, vkey, v as GState) : "人力派遣・教育"} cash={(v as { cash?: number }).cash} />
      {spec ? <VenturePanel s={s} spec={spec} v={v as GState} vkey={vkey} extra={<SpecialCard s={s} vkey={vkey} />} /> : <Staffing s={s} v={v as StaffingState} />}
      {!spec && <SpecialCard s={s} vkey={vkey} />}
      {(v as { cash?: number }).cash !== undefined && <FundsCard s={s} to={vkey} from="treasury" />}
    </div>
  );
}


/** 事業名稱與自己的現金（掌權者可以改名） */
function RenameRow({ vkey, name, fallback, cash }: { vkey: string; name?: string; fallback: string; cash?: number }) {
  const [text, setText] = useState(name ?? fallback);
  return (
    <div class="row">
      <input type="text" value={text} maxLength={GROUP_NAME_MAX} onInput={(e) => setText((e.target as HTMLInputElement).value)} />
      <Btn small disabled={!cleanGroupName(text) || text.trim() === (name ?? fallback)} onClick={() => run({ type: "renameVenture", kind: vkey, name: text }, "已改名")}>
        改名
      </Btn>
      {cash !== undefined && <Chip tone={cash >= 0 ? "cyan" : "red"}>自己的現金 {money(cash)}{cash < 0 ? "（欠集團）" : ""}</Chip>}
    </div>
  );
}
