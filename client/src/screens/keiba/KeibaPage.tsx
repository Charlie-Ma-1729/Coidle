// 賽馬（「個人財務」視窗的分頁）：行事曆、賽程、出馬表、投票、轉播、紀錄各一頁。
import { useEffect, useRef, useState } from "preact/hooks";
import { BET_TYPES, type KeibaBoard, type RaceView } from "@coidle/shared";
import { request } from "../../api";
import { errMsg, toast } from "../../store";
import { money } from "../../format";
import { Broadcast } from "./Broadcast";
import { RaceCard } from "./Card";
import { Horses } from "./Horses";
import { Calendar, RaceList } from "./Schedule";
import { Vote, Win5, type SlipItem } from "./Vote";
import { NowRace, RUN_MS, RaceBar, gameDate, onSale } from "./common";
import { reminders, takeDue } from "./reminders";

/** 放在畫面最上層：大賽提醒不管在哪一頁都要跳 */
export function KeibaReminders() {
  useEffect(() => {
    const id = setInterval(() => takeDue(Date.now()).forEach((r) => toast(`🏇 ${r.label} 的亮相圈要開始了`, "info")), 10_000);
    return () => clearInterval(id);
  }, []);
  return null;
}

const TABS = [["calendar", "行事曆"], ["races", "賽程"], ["card", "出馬表"], ["horses", "馬匹"], ["vote", "投票"], ["live", "轉播"], ["history", "紀錄"]] as const;
type Tab = (typeof TABS)[number][0];

export function KeibaPanel() {
  const [tab, setTab] = useState<Tab>("calendar");
  const [board, setBoard] = useState<KeibaBoard | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<RaceView | null>(null);
  const [marked, setMarked] = useState(() => reminders());
  const [slip, setSlip] = useState<SlipItem[]>([]);
  const [win5, setWin5] = useState(false);
  const [horse, setHorse] = useState<number | null>(null);
  const [, setTick] = useState(0);
  const offset = useRef(0);

  const loadBoard = () =>
    request<KeibaBoard>("GET", "/api/keiba").then((b) => {
      offset.current = b.nowMs - Date.now();
      setBoard(b);
      // 預設看正在進行或下一場
      setSelected((s) => s ?? b.races.find((r) => r.postMs + RUN_MS > b.nowMs)?.id ?? b.races[0]?.id ?? null);
    }, (e) => toast(errMsg(e), "error"));
  const loadRace = (id: string) =>
    request<RaceView>("GET", `/api/keiba/race/${id}`).then((v) => {
      // 網路延遲的小誤差不跟著改，不然畫面每次更新都會跳一下
      if (Math.abs(v.nowMs - Date.now() - offset.current) > 500) offset.current = v.nowMs - Date.now();
      setView(v);
    }, (e) => toast(errMsg(e), "error"));

  // 換分頁時重抓一次：紀錄和行事曆才不會停在剛開啟時的樣子
  useEffect(() => void loadBoard(), [tab]);
  useEffect(() => {
    if (!selected) return;
    void loadRace(selected);
    const id = setInterval(() => void loadRace(selected), 4000);
    return () => clearInterval(id);
  }, [selected]);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const now = Date.now() + offset.current;
  const race = board?.races.find((r) => r.id === selected);
  const current = view && view.race.id === selected ? view : null;
  // 進投票頁時，目前的場次已經截止就跳到下一場發售中的（同場地優先）
  const show = (id: Tab) => {
    if (id === "vote" && board && race && !onSale(race, now)) {
      const next = board.races.find((r) => r.venue.id === race.venue.id && onSale(r, now)) ?? board.races.find((r) => onSale(r, now));
      if (next) setSelected(next.id);
    }
    setTab(id);
  };
  const open = (id: string) => {
    setSelected(id);
    setTab("card");
  };

  return (
    <div class="gov-page gov-embed kb-page">
      <div class="kb-head">
        {race && <NowRace race={race} now={now} onOpen={() => show("card")} />}
        <nav class="zones" role="tablist" aria-label="賽馬">
          {TABS.map(([id, label]) => (
            <button type="button" role="tab" key={id} aria-selected={tab === id} class={`zone-tab ${tab === id ? "active" : ""}`} onClick={() => show(id)}>
              {label}
              {id === "vote" && slip.length > 0 ? ` (${slip.length})` : ""}
            </button>
          ))}
        </nav>
      </div>

      {!board ? (
        <p class="empty">載入中…</p>
      ) : (
        <>
          {tab === "calendar" && <Calendar board={board} now={now} selected={selected} marked={marked} onMark={setMarked} onOpen={open} />}
          {tab === "races" && <RaceList board={board} now={now} race={race} onOpen={open} />}
          {tab === "horses" && <Horses horse={horse} onPick={setHorse} onRace={(id) => board.races.some((r) => r.id === id) ? open(id) : toast("這場已經過了三天以上，看不到出馬表了", "info")} />}
          {(tab === "card" || tab === "live" || (tab === "vote" && !win5)) && race && <RaceBar board={board} race={race} now={now} onPick={setSelected} />}
          {tab === "vote" && board.win5 && board.win5.closesMs > now && (
            <div class="kb-controls">
              <button type="button" class={win5 ? "" : "on"} onClick={() => setWin5(false)}>一般投注</button>
              <button type="button" class={win5 ? "on" : ""} onClick={() => setWin5(true)}>WIN5</button>
            </div>
          )}
          {tab === "card" && (current ? <RaceCard key={current.race.id} view={current} onHorse={(id) => (setHorse(id), setTab("horses"))} /> : <p class="empty">載入中…</p>)}
          {tab === "live" && (current ? <Broadcast key={current.race.id} view={current} offset={offset.current} /> : <p class="empty">載入中…</p>)}
          {tab === "vote" && (win5 && board.win5 && board.win5.closesMs > now ? <Win5 key={board.win5.day} open={board.win5} now={now} onDone={setBoard} /> : current ? <Vote view={current} now={now} slip={slip} setSlip={setSlip} onBought={setView} /> : <p class="empty">載入中…</p>)}
          {tab === "history" && <History board={board} onOpen={open} />}
        </>
      )}
    </div>
  );
}

function History({ board, onOpen }: { board: KeibaBoard; onOpen: (id: string) => void }) {
  const paid = board.bets.reduce((a, b) => a + b.stake, 0);
  const back = board.bets.reduce((a, b) => a + b.payout, 0);
  const done = board.bets.filter((b) => b.status !== "open").reduce((a, b) => a + b.stake, 0);
  return (
    <div>
      <p>
        錢包 {money(board.wallet)}
        <br />
        購入 {money(paid)}・派彩 {money(back)}・回收率 {done > 0 ? `${Math.round((back / done) * 100)}%` : "-"}
      </p>
      {board.bets.length === 0 && <p class="empty">還沒有買過馬票。</p>}
      <div class="kb-list">
        {board.bets.map((b) => (
          <button type="button" class="kb-row" key={b.id} onClick={() => b.type !== "win5" && onOpen(b.raceId)}>
            <span>
              {b.label}
              <small>
                {b.type === "win5" ? "WIN5" : BET_TYPES[b.type].label} {b.combo.join("-")} {money(b.stake)}
                {b.type !== "win5" && board.races.some((r) => r.id === b.raceId) ? `・${gameDate(board.races.find((r) => r.id === b.raceId)!.day)}` : ""}
              </small>
            </span>
            <em>{b.status === "open" ? "未確定" : b.status === "won" ? `的中 ${money(b.payout)}` : "不的中"}</em>
          </button>
        ))}
      </div>
    </div>
  );
}
