import { useEffect, useState } from "preact/hooks";
import { ALL_VENTURE_BY_KIND, JV, jvCapitalSplit, jvMinCapital, type JvView, type PublicMallState, type VentureKind } from "@coidle/shared";
import { api } from "../api";
import { Btn, Card, Chip } from "../components/ui";
import { money } from "../format";
import { errMsg, mallId, toast } from "../store";
import { confirmThen } from "../components/ConfirmHost";
import { VENTURE_INTRO } from "../components/VentureIntro";

type Partner = { key: string; name: string };
const STATUS: Record<JvView["status"], string> = { pending: "邀請中", active: "合資中", ending: "解散中", ended: "已解散", declined: "已婉拒", cancelled: "已撤回", expired: "已過期" };

/** 集團首頁的「合資事業」卡：和關係友好的集團一起出錢開辦深度事業。夥伴出資 20–50%、不能操作事業，只看報表、分利潤、可解散 */
export function JvCard({ s }: { s: PublicMallState }) {
  const id = mallId.value;
  const [deals, setDeals] = useState<JvView[]>([]);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [target, setTarget] = useState("");
  const [kind, setKind] = useState<string>(JV.kinds[0]!);
  const [pct, setPct] = useState(30);
  const [mult, setMult] = useState(4);
  const [busy, setBusy] = useState(false);
  const reload = () => {
    if (id === null) return;
    api.jvDeals(id).then((r) => setDeals(r.deals)).catch(() => setDeals([]));
  };
  useEffect(() => {
    if (id === null) return;
    reload();
    api
      .relations(id)
      .then((r) => {
        const ok = r.relations.filter((x) => x.jointVenture && x.key.startsWith("m:")).map((x) => ({ key: x.key, name: x.name }));
        setPartners(ok);
        setTarget((t) => t || ok[0]?.key || "");
      })
      .catch(() => setPartners([]));
  }, [id]);
  if (id === null || !s.group) return null;
  const live = deals.filter((d) => d.status === "pending" || d.status === "active" || d.status === "ending");
  if (live.length === 0 && partners.length === 0) return null;
  const def = ALL_VENTURE_BY_KIND[kind]!;
  const total = Math.round(def.cost * mult);
  const split = jvCapitalSplit(total, pct);
  const act = async (fn: () => Promise<{ deals: JvView[] }>, ok: string) => {
    setBusy(true);
    try {
      const r = await fn();
      setDeals(r.deals);
      toast(ok, "ok");
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="🤝 合資事業" right={<Chip tone="dim">{live.length}／{JV.maxPerGroup}</Chip>}>
      <div class="stack">
        <p class="small dim">
          和關係友好的集團一起出錢開辦深度事業：夥伴出資 {JV.minSharePct}–{JV.maxSharePct}%，事業由發起的集團經營。每 {JV.payoutDays} 個遊戲日把新增利潤依比例分給夥伴（扣 {JV.fee * 100}% 手續費），虧損不分、夥伴最多虧掉出資。合資事業的現金不能轉出，事業的營運和獨資完全相同。
        </p>
        {live.map((d) => (
          <div key={d.id} class="card-inner" style={{ border: "1px solid var(--line, #2a3150)", borderRadius: 8, padding: 8 }}>
            <div class="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
              <b class="small">
                {d.kindName}　<span class="dim">{d.role === "operator" ? `夥伴：${d.otherName}` : `經營：${d.otherName}`}</span>
              </b>
              <span class="row" style={{ gap: 4 }}>
                <Chip tone={d.status === "active" ? "green" : "amber"}>{STATUS[d.status]}</Chip>
                <Chip tone="dim">{d.role === "operator" ? "我是經營者" : "我是出資夥伴"}</Chip>
              </span>
            </div>
            <p class="small dim">
              夥伴出資 {d.sharePct}%（{money(d.capital)}）／總出資 {money(d.total)}
              {d.status === "pending" ? `・邀請 ${Math.max(0, Math.round((d.expiresAt - Date.now()) / 3_600_000))} 小時後失效` : ""}
            </p>
            {d.report && (
              <p class="small">
                事業現金 {money(d.report.cash)}・累計損益 {money(d.report.profit)}・近 7 日營收 {money(d.report.revenue7)}／成本 {money(d.report.cost7)}
                ・已分配 {money(d.report.paidOut)}
                {d.role === "partner" ? `・你收到 ${money(d.report.received)}（淨額）` : ""}
              </p>
            )}
            <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
              {d.status === "pending" && d.role === "partner" && (
                <>
                  <Btn small kind="primary" disabled={busy} onClick={() => confirmThen(`確定合資？\n從你的集團庫出資 ${money(d.capital)}。`, () => act(() => api.jvRespond(id, d.id, true), "合資成立"))}>
                    接受（出資 {money(d.capital)}）
                  </Btn>
                  <Btn small kind="ghost" disabled={busy} onClick={() => act(() => api.jvRespond(id, d.id, false), "已婉拒")}>
                    婉拒
                  </Btn>
                </>
              )}
              {d.status === "pending" && d.role === "operator" && (
                <Btn small kind="ghost" disabled={busy} onClick={() => act(() => api.jvCancel(id, d.id), "已撤回邀請")}>
                  撤回邀請
                </Btn>
              )}
              {d.status === "active" && (
                <Btn small kind="danger" disabled={busy} onClick={() => confirmThen("提出解散合資？\n提出後不能撤回。", () => act(() => api.jvEnd(id, d.id), "已提出解散，等對方回應"), { danger: true })}>
                  提出解散
                </Btn>
              )}
              {d.status === "ending" &&
                (d.endBy === "other" ? (
                  <Btn small kind="primary" disabled={busy} onClick={() => confirmThen("同意解散？\n立刻清算，不能復原。", () => act(() => api.jvAgree(id, d.id), "已同意解散並完成清算"), { danger: true })}>
                    同意解散（清算）
                  </Btn>
                ) : (
                  <span class="small dim">已提出解散，等對方同意（逾期視為同意）</span>
                ))}
            </div>
          </div>
        ))}
        {partners.length > 0 && live.length < JV.maxPerGroup && (
          <div class="stack">
            <b class="small">發起合資</b>
            <div class="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <select value={target} onChange={(e) => setTarget((e.target as HTMLSelectElement).value)}>
                {partners.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select value={kind} onChange={(e) => setKind((e.target as HTMLSelectElement).value)}>
                {JV.kinds.map((k) => (
                  <option key={k} value={k}>
                    {ALL_VENTURE_BY_KIND[k]?.name ?? k}
                  </option>
                ))}
              </select>
              <label class="small row" style={{ gap: 4, alignItems: "center" }}>
                夥伴
                <input type="number" min={JV.minSharePct} max={JV.maxSharePct} value={pct} style={{ width: 64, maxWidth: 64, flex: "0 0 64px" }} onInput={(e) => setPct(Number((e.target as HTMLInputElement).value))} />%
              </label>
              <label class="small row" style={{ gap: 4, alignItems: "center" }}>
                總出資 開辦費的
                <input type="number" min={JV.minCapitalMult} max={50} step={0.5} value={mult} style={{ width: 64, maxWidth: 64, flex: "0 0 64px" }} onInput={(e) => setMult(Number((e.target as HTMLInputElement).value))} />倍
              </label>
            </div>
            <p class="small dim">
              總出資 {money(total)}（至少 {money(jvMinCapital(def.cost))}）：你出 {money(split.operator)}、夥伴出 {money(split.partner)}，都從各自的集團庫扣。開辦費 {money(def.cost)} 由總出資支付，其餘成為事業現金。
            </p>
            <Btn
              small
              kind="primary"
              disabled={busy || !target || pct < JV.minSharePct || pct > JV.maxSharePct || total < jvMinCapital(def.cost)}
              onClick={() => confirmThen(`送出合資邀請？\n對方接受後，你出資 ${money(split.operator)}。\n${VENTURE_INTRO[kind as VentureKind].join(" ")}`, () => act(() => api.jvPropose(id, target, kind, Math.round(pct), total), "已送出合資邀請"))}
            >
              送出邀請
            </Btn>
          </div>
        )}
      </div>
    </Card>
  );
}
