// 世界→球賽：轉播，以及各隊戰績與球員名單。
import { useEffect, useState } from "preact/hooks";
import type { Sport, SportsPlayerView, SportsRoster, SportsStandings } from "@coidle/shared";
import { Btn, Chip } from "../../components/ui";
import { request } from "../../api";
import { errMsg, toast } from "../../store";
import { MatchesPanel } from "./MatchesPage";

const SPORTS: [Sport, string][] = [["baseball", "⚾ 棒球"], ["soccer", "⚽ 足球"]];
const POSITIONS: Record<Sport, [string, string][]> = {
  baseball: [["投", "投手"], ["捕", "捕手"], ["一", "一壘手"], ["二", "二壘手"], ["三", "三壘手"], ["游", "游擊手"], ["外", "外野手"]],
  soccer: [["門", "守門員"], ["衛", "後衛"], ["中", "中場"], ["鋒", "前鋒"]],
};
/** 球員那一欄累計數字的意思 */
const statLabel = (sport: Sport, pos: string): string => (sport === "soccer" ? "進球" : pos === "投" ? "勝投" : "全壘打");

export function SportsWorldPanel() {
  const [view, setView] = useState<"cast" | "league">("cast");
  return (
    <div class="stack">
      <div class="row sp-wrap">
        <Btn small kind={view === "cast" ? "primary" : "ghost"} onClick={() => setView("cast")}>📺 轉播</Btn>
        <Btn small kind={view === "league" ? "primary" : "ghost"} onClick={() => setView("league")}>📋 戰績與名冊</Btn>
      </div>
      {view === "cast" ? <MatchesPanel /> : <League />}
    </div>
  );
}

function League() {
  const [all, setAll] = useState<SportsStandings[] | null>(null);
  const [sport, setSport] = useState<Sport>("baseball");
  const [club, setClub] = useState<SportsRoster | null>(null);

  useEffect(() => {
    request<SportsStandings[]>("GET", "/api/sports/standings").then(setAll, (e) => toast(errMsg(e), "error"));
  }, []);
  const open = (id: number) => request<SportsRoster>("GET", `/api/sports/club/${id}`).then(setClub, (e) => toast(errMsg(e), "error"));

  if (!all) return <p class="small dim">讀取中…</p>;
  const cur = all.find((s) => s.sport === sport)!;
  if (club) return <Roster sport={sport} club={club} onBack={() => setClub(null)} />;

  return (
    <div class="stack" data-testid="league">
      <div class="row sp-wrap">
        {SPORTS.map(([id, label]) => (
          <Btn key={id} small kind={sport === id ? "primary" : "ghost"} onClick={() => setSport(id)}>{label}</Btn>
        ))}
        <span class="small dim">
          {cur.season} 年球季{cur.last ? "最終成績" : `・${cur.stageText}`}。點球隊看名單。
        </span>
      </div>
      {cur.groups.map((g) => (
        <div key={g.name}>
          <b>{g.name}</b>
          <table class="lg-table">
            <thead>
              <tr>
                <th>#</th>
                <th class="l">球隊</th>
                <th>勝</th>
                <th>敗</th>
                <th>和</th>
                <th>{sport === "soccer" ? "積分" : "勝率"}</th>
                <th>{sport === "soccer" ? "淨勝球" : "得失分"}</th>
              </tr>
            </thead>
            <tbody>
              {g.rows.map((r, i) => (
                <tr key={r.id}>
                  <td>{i + 1}</td>
                  <td class="l">
                    <button type="button" class="lg-club" onClick={() => void open(r.id)}>{r.name}</button>
                    {r.player && <Chip tone="green">玩家</Chip>}
                  </td>
                  <td>{r.w}</td>
                  <td>{r.l}</td>
                  <td>{r.d}</td>
                  <td>{sport === "soccer" ? r.pts : r.w + r.l ? (r.w / (r.w + r.l)).toFixed(3).replace(/^0/, "") : "—"}</td>
                  <td>{r.diff > 0 ? `+${r.diff}` : r.diff}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

function Roster({ sport, club, onBack }: { sport: Sport; club: SportsRoster; onBack: () => void }) {
  const tags = (p: SportsPlayerView): string => [p.foreign && "外援", p.farm && "二軍", p.loan && "租借", p.hurtDays && `傷 ${p.hurtDays} 天`].filter(Boolean).join("・");
  return (
    <div class="stack" data-testid="roster">
      <div class="row sp-wrap">
        <Btn small onClick={onBack}>← 回戰績</Btn>
        <b>{club.name}</b>
        <span class="small dim">目前 {club.roster.length} 人</span>
      </div>
      {POSITIONS[sport].map(([pos, label]) => {
        const rows = club.roster.filter((p) => p.pos === pos);
        if (!rows.length) return null;
        return (
          <div key={pos}>
            <b>{label}</b> <span class="small dim">{rows.length} 人</span>
            <table class="lg-table">
              <thead>
                <tr>
                  <th class="l">球員</th>
                  <th>年齡</th>
                  <th>能力</th>
                  <th>出賽</th>
                  <th>{statLabel(sport, pos)}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id}>
                    <td class="l">
                      {p.name}
                      {tags(p) && <small class="dim">　{tags(p)}</small>}
                    </td>
                    <td>{p.age}</td>
                    <td>{p.ovr}</td>
                    <td>{p.apps}</td>
                    <td>{p.stat}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}
