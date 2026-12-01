// 選舉日程（D2 選舉案）：接下來的選舉（統一地方選、參議院選、眾議院選、補選）與公示後出現的選舉案標案。
// 日程是真實日期的純函式（全服同一份）；政黨、候選人都不出現，遊戲不替任何立場背書。見 docs/fiction-world.md §二。
import { ELECTION_TENDER, calendarDay, campaignOn, dayOfTick, openOn, upcomingElections, type PublicMallState } from "@coidle/shared";
import { Card, Chip } from "../components/ui";

const KIND_ICON: Record<string, string> = { logistics: "🚚", ads: "📺", hotel: "♨️", energy: "⚡" };
const KIND_NAME: Record<string, string> = { logistics: "物流", ads: "廣告", hotel: "飯店", energy: "電力" };
const dateOf = (day: number): string => {
  const c = calendarDay(day);
  return `${c.y}/${c.m}/${c.d}`;
};

export function ElectionCard({ s }: { s: PublicMallState }) {
  const day = dayOfTick(s.serverTick ?? s.tick);
  const now = campaignOn(day);
  const next = upcomingElections(day, 4);
  const tenders = openOn(day).filter((t) => t.election);
  return (
    <Card title="🗳️ 選舉日程" right={<Chip tone={now ? "amber" : "dim"}>{now ? `${now.short}・選舉運動中` : "目前沒有選舉"}</Chip>}>
      <div class="stack">
        {next.length === 0 && <p class="small dim">近期沒有選舉。</p>}
        {next.map((e) => {
          const left = e.vote - day;
          const started = day >= e.notice;
          return (
            <div key={e.id} class="row small" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <span>
                <b>{e.name}</b>
                <small class="dim">　公示 {dateOf(e.notice)}（運動 {e.campaign} 天）・投票 {dateOf(e.vote)}（日）</small>
              </span>
              <Chip tone={started ? "amber" : "dim"}>{left === 0 ? "今天投票" : started ? `投票倒數 ${left} 天` : `${e.notice - day} 天後公示`}</Chip>
            </div>
          );
        })}
        <b class="small">進行中的選舉案</b>
        {tenders.length === 0 && <p class="small dim">選舉公示時，選舉管理委員會會對四種事業各發一件案子（宣導、票匭輸送、事務人員住宿、備援電力）；到事業頁的「標案」投標。</p>}
        {tenders.map((t) => (
          <div key={t.id} class="small" style={{ borderTop: "1px solid var(--line, #2a3350)", paddingTop: 4 }}>
            {KIND_ICON[t.kind]} <b>{t.title}</b>
            <span class="dim">　{KIND_NAME[t.kind]}・{t.issuer.name}・{dateOf(t.closes)} 開標</span>
          </div>
        ))}
        <p class="small dim">
          選舉案預算小、毛利薄，但得標的集團品牌 +{ELECTION_TENDER.brandBonus}（品牌會加成之後所有標案的信用分）。選舉結果與日程都不影響股價，遊戲也不替任何政黨或立場背書。
        </p>
      </div>
    </Card>
  );
}
