import { CONTROLLER_TITLE, DIVIDEND_MIN, EQUITY_TEXT, authorityMember, sharesForCapital, type CapitalRequestView, type HoldingsView } from "@coidle/shared";
import { useEffect, useState } from "preact/hooks";
import { api } from "../api";
import { Btn, Card, Chip, Empty } from "./ui";
import { moneyShort } from "../format";
import { errMsg, mallId, mallInfo, openPersonal, toast, user } from "../store";
import { askText, confirmThen } from "./ConfirmHost";
import { ReitIssuerBlock } from "./ReitPanels";

const whole = (v: string) => Math.floor(Number(v));

/**
 * 這座商場的股權：股權表、注資換股、股利。
 * 「我自己的錢與股份」（賣出、撤資、出價、錢包、持股價值）不在這裡，集中在「個人財務」視窗。
 */
export function EquityCard() {
  const id = mallId.value;
  const info = mallInfo.value;
  const me = user.value;
  const [view, setView] = useState<HoldingsView | null>(null);
  const [requests, setRequests] = useState<CapitalRequestView[]>([]);
  const [capital, setCapital] = useState("");
  const [dividend, setDividend] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    if (id === null) return;
    try {
      const [v, o] = await Promise.all([api.holdings(id), api.shareOffers(id)]);
      setView(v);
      setRequests(o.requests);
    } catch {
      // 讀不到就維持現狀，不打擾
    }
  };
  useEffect(() => {
    void refresh();
  }, [id, info?.members.length]);

  if (id === null || !info || !me) return null;
  const mine = view?.holders.find((h) => h.userId === me.id)?.shares ?? 0;
  const myMember = info.members.find((m) => m.userId === me.id);
  const isAuthority = authorityMember(info.members)?.userId === me.id;

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast(ok, "ok");
      await refresh();
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };
  // 承接長期未上線（≥ 10 天）股東的股份：價款照估值，進對方託管（docs/group-inactive-holders.md）
  const takeOver = async (sellerId: number, name: string) => {
    try {
      const i = await api.takeoverInfo(id, sellerId);
      if (i.room <= 0) return toast("這位股東目前沒有可承接的額度（持股要 ≥ 5%；每天最多 10%、整段休眠期最多 50%）", "error");
      const t = await askText(`承接 ${name} 的股份（最多 ${i.room.toLocaleString()} 股，每股約 ${moneyShort(i.perShare)}）。要承接幾股？`, String(i.room));
      const n = whole(t ?? "");
      if (!t || !(n >= 1)) return;
      await run(() => api.takeOver(id, sellerId, n), `已承接 ${n.toLocaleString()} 股`);
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  // 股權表也列出 0 股的成員，看得出誰在團隊裡但沒有股份
  const unshared = info.members
    .filter((m) => !view?.holders.some((h) => h.userId === m.userId))
    .map((m) => ({ userId: m.userId, displayName: m.displayName, shares: 0, pct: 0, isController: m.isController === true, isMember: true, daysOffline: undefined }));
  const capNum = whole(capital);
  const capEst = view && capNum >= 1 ? sharesForCapital(capNum, view.equityValue ?? view.mallCash, view.total) : null;
  const divMax = view?.dividendMax ?? 0;
  const divReadyAt = view?.dividendReadyAt ?? 0;

  return (
    <Card title="📊 股權" right={view ? <Chip tone="dim">流通 {view.total.toLocaleString()} 股</Chip> : undefined}>
      <div class="stack">
        <p class="small dim">{EQUITY_TEXT.founder}</p>
        {!view || (view.holders.length === 0 && !view.holdingGroups?.length) ? (
          <Empty>還沒有股東資料。</Empty>
        ) : (
          <>
            {view.holdingGroups?.map((g) => (
              <div class="member" key={`g${g.groupId}`}>
                <div>
                  <b>{g.name}</b> <Chip tone="cyan">集團</Chip> {g.controller && <Chip tone="green">控股過半</Chip>}
                </div>
                <div class="small">
                  <b>{g.pct}%</b> <span class="dim">（{g.shares.toLocaleString()} 股）</span>
                </div>
              </div>
            ))}
            {view.holdingGroups?.map((g) => g.controller && (
              <p class="small" key={`c${g.groupId}`}>
                這座商場由 <b>{g.name}</b> 控制，{CONTROLLER_TITLE}是集團掌權者 <b>{g.controller}</b>。
              </p>
            ))}
            {[...view.holders, ...unshared].map((h) => {
              const m = info.members.find((x) => x.userId === h.userId);
              return (
                <div class="member" key={h.userId}>
                  <div>
                    <b>{h.displayName}</b> {h.userId === me.id && <Chip tone="pink">我</Chip>} {h.isController && <Chip tone="green">{CONTROLLER_TITLE}</Chip>}{" "}
                    {m?.isFounder && <Chip tone="amber">創辦人</Chip>} {!h.isMember && <Chip tone="dim">已離開</Chip>} {h.daysOffline !== undefined && <Chip tone={h.daysOffline >= 10 ? "red" : "amber"}>{h.daysOffline} 天未上線</Chip>} {h.shares >= view.relatedAt && <Chip tone="amber">≥20%</Chip>} {h.shares === 0 && <Chip tone="dim">未持股</Chip>}
                  </div>
                  <div class="small">
                    {(h.daysOffline ?? 0) >= 10 && h.userId !== me.id && !!myMember && (
                      <Btn small disabled={busy} onClick={() => void takeOver(h.userId, h.displayName)}>
                        承接
                      </Btn>
                    )}{" "}
                    <b>{h.pct}%</b> <span class="dim">（{h.shares.toLocaleString()} 股）</span>
                  </div>
                </div>
              );
            })}
            {view.treasury > 0 && (
              <div class="member">
                <div>
                  <b>商場庫藏股</b> <Chip tone="dim">不領股利</Chip>
                </div>
                <div class="small">
                  <b>{view.treasury.toLocaleString()} 股</b> <span class="dim">（不計入比例）</span>
                </div>
              </div>
            )}
            <p class="small dim">
              每股約 {moneyShort(view.sharePrice)}（商場估值 {moneyShort(view.equityValue ?? view.mallCash)} ÷ 總股數；估值＝現金＋庫存＋店面設備折舊價值－貸款，賺錢的商場再加一點溢價；現金 {moneyShort(view.mallCash)}）。
            </p>
          </>
        )}
        <p class="small dim">{EQUITY_TEXT.control}</p>
        <p class="small dim">{EQUITY_TEXT.related}</p>

        {mine > 0 && (
          <div class="row between">
            <span class="small">
              你持有 <b>{mine.toLocaleString()}</b> 股。賣出、撤資、出價與你的錢包都在「個人財務」。
            </span>
            <Btn small onClick={() => openPersonal("stakes")}>
              個人財務
            </Btn>
          </div>
        )}

        {myMember && (
          <div class="stack">
            <b class="small">注資換股</b>
            <p class="small dim">{EQUITY_TEXT.capital}</p>
            {view?.capitalRoom != null && <p class="small">管事的人已離線 3 天以上：你今天還能免核准直接注入 {moneyShort(view.capitalRoom)}，超過的部分送申請。</p>}
            <div class="row" style={{ gap: "6px", flexWrap: "wrap" }}>
              <input type="number" min={1} step={1} placeholder="投入金額" style={{ width: "140px" }} value={capital} onInput={(e) => setCapital((e.target as HTMLInputElement).value)} />
              <span class="small dim">{capEst ? (capEst.shares >= 1 ? `約換 ${capEst.shares.toLocaleString()} 股（花 ${moneyShort(capEst.cost)}）` : "這筆錢換不到 1 股") : ""}</span>
              <Btn
                small
                disabled={busy || !capEst || capEst.shares < 1}
                onClick={() =>
                  run(async () => {
                    const r = await api.requestCapital(id, capNum);
                    toast(r.applied ? `已成交，取得 ${r.shares.toLocaleString()} 股` : "已送出申請，等管事的人同意", "ok");
                    setCapital("");
                  }, "完成")
                }
              >
                {isAuthority ? "注資" : "申請注資"}
              </Btn>
            </div>
            {requests.map((r) => (
              <div class="member" key={r.id}>
                <div class="small">
                  {r.userName} 想投入 <b>{moneyShort(r.amount)}</b>，約換 {r.estShares.toLocaleString()} 股
                </div>
                <div class="row" style={{ gap: "6px" }}>
                  {isAuthority && (
                    <Btn small disabled={busy} onClick={() => confirmThen("核准這筆增資？\n股份會發出去，其他股東的比例被稀釋，不能收回。", () => run(() => api.respondCapital(r.id, true), "已核准"))}>
                      核准
                    </Btn>
                  )}
                  <Btn small kind="ghost" disabled={busy} onClick={() => run(() => api.respondCapital(r.id, false), isAuthority && r.userId !== me.id ? "已拒絕" : "已撤回")}>
                    {isAuthority && r.userId !== me.id ? "拒絕" : "撤回"}
                  </Btn>
                </div>
              </div>
            ))}
          </div>
        )}

        {isAuthority && view && <ReitIssuerBlock mallId={id} />}

        {isAuthority && view && (
          <div class="stack">
            <b class="small">股利</b>
            <p class="small dim">{EQUITY_TEXT.dividend}</p>
            {divMax >= DIVIDEND_MIN ? (
              <div class="row" style={{ gap: "6px", flexWrap: "wrap" }}>
                <input type="number" min={DIVIDEND_MIN} max={divMax} step={1} placeholder={`最多 ${divMax.toLocaleString()}`} style={{ width: "150px" }} value={dividend} onInput={(e) => setDividend((e.target as HTMLInputElement).value)} />
                <Btn
                  small
                  disabled={busy || whole(dividend) < DIVIDEND_MIN}
                  onClick={() => confirmThen(`發放股利 ${whole(dividend).toLocaleString()}，按持股分給所有股東（收到時扣 20% 所得稅）？`, () => run(async () => void (await api.declareDividend(id, whole(dividend))), "股利已發放"))}
                >
                  發股利
                </Btn>
              </div>
            ) : (
              <p class="small dim">{divReadyAt > 0 ? `還在冷卻，約 ${new Date(divReadyAt).toLocaleString()} 之後才能再發。` : "商場現金不足，這次發不出股利。"}</p>
            )}
          </div>
        )}
        <p class="small dim">{EQUITY_TEXT.market}</p>
      </div>
    </Card>
  );
}
