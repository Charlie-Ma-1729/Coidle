// 藝人經紀事務所的面板：事務所實景（Pixi）＋專攻、藝人名單（排案、課程、休養、續約）、徵選、設施與自動排檔、案子目錄。
import { castingOf, castingText, fitOf, profileOf, profileText, HOUSE, facilitySellBlocker, orderedOf, ordersOf, facilityOf, isLeased, APPRAISAL_RATE, EXT_JOBS, OFFER, talentAppraisal, JOBS, JOB_BY_ID, LESSONS, NPC_AGENCIES, SPLIT_RULE, WALKIN, wantSplit, groupBlocker, groupMult, isGroupArea, merchRoyalty, troupeOfArtist, troupesOf, alumniOf, areasOf, artistAreas, roleName, SUB, SUB_COMPAT, auditionDiscount, ROOM_SLOTS, lessonBusy, studioBusy, SPECIALTIES, SPECIALTY_NAME, STUDIO_SLOTS, TALENT, artistsOf, dayOfTick, fansOf, jobBlocker, jobsOf, canLesson, rosterMax, roomsOf, studiosOf, talentOf, timeInfo, SPECS, CAREER, STAGE_NAME, HIT_NAME, rankLabel, loadOf, needsAudition, runsOf, usedSlots, stageOf, tryoutOdds, tryoutBlocker, type TalentRun, type LessonKind, type Specialty, type TalentArtist, type TalentPlan, ventureRevMult, ymdOfDay } from "@coidle/shared";
import { useEffect, useState } from "preact/hooks";
import { loadNewcomers, newcomersSeen } from "./talent/newcomers";
import { MediaCard } from "../../components/MediaCard";
import { Btn, Card, Chip, Meter } from "../../components/ui";
import { money } from "../../format";
import { openSocialTag, run } from "../../store";
import { askOf, balanceOf, groupById, talentById, traitLabels } from "../../../../shared/src/game/talent/pool";
import { setTalentNames } from "../../irreversible";

setTalentNames((id) => talentById(id)?.name ?? groupById(id)?.name);
import type { DeepSceneProps } from "./index";
import { TalentGame, type Sel } from "./talent/TalentGame";
import { tutorialOf } from "./talent/office";

const OFFERS = [0.9, 1, 1.2] as const;
const PLAN_NAME: Record<TalentPlan, string> = { rest: "休養", normal: "一般", push: "衝刺" };
const AREA_NOTE: Record<Specialty, string> = {
  singer: "現場、專輯與音樂祭：案子短、報酬高、體力消耗大；夏祭與年末最忙。",
  voice: "動畫、遊戲、劇場版、吹替與廣播劇：要試鏡、可同時接案；作品紅了有續作和追加收錄，還能發角色歌、開後援會。",
  idol: "握手會、綜藝通告與團體公演：組成團體（3–5 人）才有大型演唱會與單曲發行；默契與編成平衡決定團體案子的報酬，還能簽周邊授權。",
  band: "錄音室樂手、廣告歌與團體演出（Live House、音樂祭、全國巡迴）：樂團要有主唱與鼓手；團體案子高報酬、默契是關鍵。",
  comedian: "小劇場、綜藝來賓與固定談話節目：體力負擔輕、人氣漲得快；12 月有年度漫才大賽。",
  model: "棚拍、雜誌、廣告與寫真集：換季與 3／9 月時裝週最忙，案子輕巧、對人氣敏感。",
  stage: "工作坊、公演與音樂劇巡演：案子長、吃實力，演技課效果最好；春秋公演季才有大舞台主演。",
  host: "廣播、活動、益智與新聞播報：體力負擔最小、報酬穩；運動賽季有轉播案。",
};

const runText = (r: TalentRun, day: number): string => `${JOB_BY_ID[r.id]?.icon ?? ""} ${JOB_BY_ID[r.id]?.name ?? r.id}（剩 ${Math.max(0, r.due - day)} 天）`;

function stateText(a: TalentArtist, day: number): string {
  if ((a.hurt ?? 0) > day) return `強制休養到第 ${a.hurt! - day} 天後`;
  const runs = runsOf(a);
  if (runs.length) return runs.length === 1 ? runText(runs[0]!, day) : `${runText(runs[0]!, day)} 等 ${runs.length} 件`;
  if (a.lesson) return `${LESSONS[a.lesson.kind].icon} ${LESSONS[a.lesson.kind].name}（剩 ${Math.max(0, a.lesson.until - day)} 天）`;
  if (stageOf(a) === "trainee") return "養成中";
  return `待命・${PLAN_NAME[a.plan ?? "normal"]}`;
}

/** 素質只給模糊評語：它只影響學得快慢，不是上限，紅不紅更看運氣 */
const talentNote = (pot: number): string => (pot >= 75 ? "吸收很快" : pot >= 55 ? "學習力普通" : "要花時間磨");
const oddsText = (o: number): string => (o >= 0.6 ? "很有機會" : o >= 0.4 ? "五五波" : o >= 0.2 ? "機會不大" : "很渺茫");

/** 身分階梯的進度 */
function stageNote(a: TalentArtist, day: number): string {
  const st = stageOf(a);
  const since = a.stageSince ?? a.since;
  if (st === "trainee" || st === "junior") {
    const left = Math.max(0, CAREER.stageDays[st] - (day - since));
    return `${left} 天後考核（要實力 ${CAREER.stageSkill[st]}）`;
  }
  if (st === "associate") return `再演 ${Math.max(0, CAREER.regularDone - (a.done ?? 0))} 部或滿一年升正所屬`;
  return rankLabel(a, day);
}

interface Ctx {
  s: DeepSceneProps["s"];
  v: DeepSceneProps["v"];
  vkey: string;
}

function useTalent({ s, v, vkey }: Ctx) {
  const day = dayOfTick(s.tick);
  const t = talentOf(v);
  const artists = artistsOf(v);
  const act = (action: string, args: Record<string, unknown>, ok: string) => run({ type: "ventureAct", kind: vkey, action, args }, ok);
  return { day, t, artists, act, max: rosterMax(v), m: v.last?.m ?? {}, area: t.area };
}

/** 接過的工作與收入：累計、各類型次數、最近做完的案子 */
function Career({ a }: { a: TalentArtist }) {
  const won = (n: number) => money(Math.round(n * ventureRevMult("talent")));
  const kinds = Object.entries(a.exp ?? {}).sort((x, y) => y[1] - x[1]);
  return (
    <details data-testid="career">
      <summary class="small">
        📒 工作與收入：做完 {a.done ?? 0} 件・累計替事務所賺 {won(a.earned ?? 0)}
      </summary>
      <div class="stack" style={{ gap: 4 }}>
        <small class="dim">累計收入包含案子、小通告、後援會與單曲。</small>
        {kinds.length > 0 && (
          <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {kinds.map(([id, n]) => (
              <Chip key={id} tone="dim">{`${JOB_BY_ID[id]?.name ?? id} ×${n}`}</Chip>
            ))}
          </div>
        )}
        {[...(a.past ?? [])].reverse().map((x, i) => (
          <div key={i} class="row" style={{ justifyContent: "space-between", gap: 8 }}>
            <small>
              {ymdOfDay(x.day).m}/{ymdOfDay(x.day).d}・{JOB_BY_ID[x.job]?.name ?? x.job}
              {x.title ? `「${x.title}」` : ""}
              {x.hit >= 2 ? `・${HIT_NAME[x.hit]}` : ""}
            </small>
            <small>{won(x.income)}</small>
          </div>
        ))}
        {!a.past?.length && <small class="dim">逐筆紀錄從下一件做完的案子開始。</small>}
      </div>
    </details>
  );
}

function ArtistCard(p: Ctx & { a: TalentArtist }) {
  const { s, v, a } = p;
  const { day, t, act } = useTalent(p);
  const tl = talentById(a.id);
  const left = a.end - day;
  const runs = runsOf(a);
  const stage = stageOf(a);
  const used = usedSlots(a);
  const split = a.split ?? CAREER.defaultSplit;
  const troupe = troupeOfArtist(v, a.id);
  const jobs = artistAreas(a).flatMap(jobsOf).filter((j) => !j.group);
  const direct = jobs.filter((j) => !needsAudition(j));
  const open = direct.filter((j) => !jobBlocker(v, a, j, day));
  const auditions = jobs.filter((j) => needsAudition(j) && !tryoutBlocker(v, a, j, day));
  const shut = jobs.filter((j) => (needsAudition(j) ? tryoutBlocker(v, a, j, day) : jobBlocker(v, a, j, day)));
  const waiting = (t.tryouts ?? []).filter((x) => x.artist === a.id);
  const shows = (t.shows ?? []).filter((x) => x.artist === a.id);
  const noLesson = canLesson(v, a, day);
  const hasStudio = (v.assets.studio ?? 0) > 0;
  return (
    <div class="stack">
      <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
        <Chip tone={stage === "trainee" || stage === "junior" ? "green" : "pink"}>{STAGE_NAME[stage]}</Chip>
        <Chip tone="cyan">{stateText(a, day)}</Chip>
        <Chip tone={left <= 60 ? "amber" : "dim"}>{`合約剩 ${Math.max(0, left)} 天`}</Chip>
        <Chip tone="pink">{roleName(a)}</Chip>
        {a.study && <Chip tone="amber">{`📚 進修${SPECIALTY_NAME[a.study.area]}・剩 ${a.study.left} 天`}</Chip>}
        {troupe && <Chip tone="pink">{`🎼 ${groupById(troupe.id)?.name ?? ""}`}</Chip>}
      </div>
      {profileOf(a.id) && <b class="small">🪪 {profileText(profileOf(a.id, day)!)}</b>}
      <small class="dim">
        {stageNote(a, day)}・{talentNote(a.pot)}
        {a.done ? `・演過 ${a.done} 件` : ""}
      </small>
      <Career a={a} />
      <div class="kv-grid">
        <Meter label="人氣" value={a.pop} hint={a.pop.toFixed(0)} tone="pink" />
        <Meter label="實力" value={a.skill} hint={a.skill.toFixed(0)} tone="cyan" />
        <Meter label="體力" value={a.stamina} hint={a.stamina.toFixed(0)} />
        <Meter label="士氣" value={a.morale} hint={a.morale.toFixed(0)} />
        <Meter label="忠誠" value={a.loyalty} hint={a.loyalty.toFixed(0)} tone="amber" />
        <Meter label="檔期" value={(used / CAREER.slots) * 100} hint={`${used}／${CAREER.slots} 格`} />
      </div>

      {!a.study && (a.sub?.length ?? 0) < SUB.max && (
        <details>
          <summary class="small">📚 進修第二專長（{SUB.studyDays} 天、{money(SUB.fee)}，佔 {SUB.load} 格）</summary>
          <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {SUB_COMPAT[a.area].filter((x) => !artistAreas(a).includes(x)).map((x) => (
              <Btn key={x} small kind="ghost" onClick={() => act("study", { id: a.id, area: x }, "開始進修")}>
                {SPECIALTY_NAME[x]}
              </Btn>
            ))}
          </div>
        </details>
      )}
      {left <= 60 && (
        <div class="tg-cand">
          <b>續約</b>
          <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {OFFERS.map((o) => (
              <Btn key={o} small kind={o === 1 ? "primary" : "ghost"} disabled={(a.renewLock ?? 0) > day} onClick={() => act("renew", { id: a.id, offer: o }, "已送出續約條件（結果看日誌）")}>
                ×{o} {money(Math.round(askOf(a.pop, a.pot) * TALENT.renewMult * o))}
              </Btn>
            ))}
          </div>
          <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
            <Btn small kind="ghost" disabled={(a.renewLock ?? 0) > day} onClick={() => act("renew", { id: a.id, offer: 1, long: true }, "已提出三年長約（結果看日誌）")}>
              三年長約 {money(Math.round(askOf(a.pop, a.pot) * TALENT.renewMult * SPLIT_RULE.longFee))}
            </Btn>
          </div>
          <small class="dim">長約要分成 {SPLIT_RULE.longSplit * 100}%、忠誠 {SPLIT_RULE.longLoyalty} 以上</small>
        </div>
      )}

      {runs.length > 0 && <b>手上的案子</b>}
      {runs.map((r) => (
        <div key={`${r.id}-${r.start}`} class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
          <small>
            {runText(r, day)}・占 {JOB_BY_ID[r.id] ? loadOf(JOB_BY_ID[r.id]!) : 0} 格
          </small>
          <Btn small kind="ghost" onClick={() => act("cancelJob", { id: a.id, job: r.id }, "已取消案子（士氣 −3）")}>
            取消
          </Btn>
        </div>
      ))}
      {waiting.map((x) => (
        <small key={x.job}>
          📝 {JOB_BY_ID[x.job]?.name}：{Math.max(0, x.due - day)} 天後公布
        </small>
      ))}
      {shows.map((sh) => (
        <small key={sh.id} class="dim">
          🎞️「{sh.title}」{JOB_BY_ID[sh.job]?.name}・{sh.season > 1 ? `第 ${sh.season} 季・` : ""}
          {HIT_NAME[sh.hit]}
          {sh.next !== undefined ? "・還有下文" : ""}
        </small>
      ))}

      {stage === "trainee" ? (
        <p class="small dim">研修生通過考核後才能接案。</p>
      ) : (
        <>
          {auditions.length > 0 && <b>投試鏡（{TALENT.tryoutDays} 天後公布）</b>}
          {auditions.map((j) => (
            <button key={j.id} type="button" class="tg-person" onClick={() => act("apply", { id: a.id, job: j.id }, `已投「${j.name}」試鏡`)}>
              <b>
                {j.icon} {j.name}
              </b>
              <small class="dim">
                {j.days} 天・占 {loadOf(j)} 格・{oddsText(tryoutOdds(a, j, day))}
              </small>
              <small class="dim">
                徵：{castingText(castingOf(j.id, j.area, day))}
                {fitOf(a, j, day).hits.length > 0 ? `　✓ 符合${fitOf(a, j, day).hits.join("、")}` : "　條件都不太合"}
              </small>
            </button>
          ))}
          {open.length > 0 && <b>直接能接的</b>}
          {open.map((j) => (
            <button key={j.id} type="button" class="tg-person" onClick={() => act("book", { id: a.id, job: j.id }, `已排「${j.name}」`)}>
              <b>
                {j.icon} {j.name}
              </b>
              <small class="dim">
                {j.days} 天・占 {loadOf(j)} 格・每天約 {money(j.perDay)}
              </small>
            </button>
          ))}
          {shut.length > 0 && (
            <details>
              <summary class="small dim">還不能接的 {shut.length} 種</summary>
              {shut.map((j) => (
                <small key={j.id} class="dim" style={{ display: "block" }}>
                  🔒 {j.icon} {j.name}：{needsAudition(j) ? tryoutBlocker(v, a, j, day) : jobBlocker(v, a, j, day)}
                </small>
              ))}
            </details>
          )}
          <b>案子以外的收入</b>
          <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {a.fan ? (
              <Chip tone="pink">{`💗 後援會 ${Math.round(a.fan.members).toLocaleString("en-US")} 人`}</Chip>
            ) : (
              <Btn small kind="ghost" disabled={a.pop < TALENT.fanMinPop} title={`人氣 ${TALENT.fanMinPop} 以上；每天收會費、付營運費`} onClick={() => act("openFanclub", { id: a.id }, "後援會開張了")}>
                💗 開付費後援會
              </Btn>
            )}
            {a.song && a.song.until > day ? (
              <Chip tone="amber">{`💿 單曲銷售中（剩 ${a.song.until - day} 天）`}</Chip>
            ) : (
              <Btn small kind="ghost" disabled={a.pop < TALENT.songMinPop || !hasStudio || stage === "junior"} title={`出道後、人氣 ${TALENT.songMinPop} 以上、要錄音室；賣不賣得動看運氣，可能賠`} onClick={() => act("releaseSong", { id: a.id }, "單曲發行了（結果看日誌）")}>
                💿 發單曲 {money(TALENT.songFee)}
              </Btn>
            )}
            <Btn small kind="ghost" disabled={a.pop < TALENT.soloMinPop || runs.some((r) => r.id === "ownevent")} title={`人氣 ${TALENT.soloMinPop} 以上；籌備 14 天後收票房，可能賠`} onClick={() => act("soloEvent", { id: a.id }, "開始籌備個人活動")}>
              🎉 個人活動 {money(TALENT.soloFee)}
            </Btn>
          </div>
        </>
      )}

      <b>上課（{TALENT.lessonDays} 天，占 {CAREER.lessonLoad} 格）</b>
      {noLesson ? (
        <small class="dim">{noLesson}</small>
      ) : (
        (Object.keys(LESSONS) as LessonKind[]).map((k) => (
          <button key={k} type="button" class="tg-person" onClick={() => act("lesson", { id: a.id, kind: k }, `已報名${LESSONS[k].name}`)}>
            <b>
              {LESSONS[k].icon} {LESSONS[k].name} {money(TALENT.lessonFee[k])}
            </b>
            <small class="dim">{LESSONS[k].hint}</small>
          </button>
        ))
      )}
      <b>分成（給藝人 {Math.round(split * 100)}%・事務所 {Math.round((1 - split) * 100)}%）</b>
      <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
        {[0.4, 0.5, 0.6, 0.7, 0.8].map((x) => (
          <Btn key={x} small kind={Math.abs(split - x) < 0.01 ? "primary" : "ghost"} onClick={() => act("setSplit", { id: a.id, split: x }, `分成改為藝人 ${x * 100}%`)}>
            藝人 {x * 100}%
          </Btn>
        ))}
      </div>
      <small class="dim">期望約 {Math.round(wantSplit(a) * 100)}%，給太少可能跳槽</small>
      <b>平常怎麼排</b>
      <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
        {(["rest", "normal", "push"] as TalentPlan[]).map((x) => (
          <Btn key={x} small kind={(a.plan ?? "normal") === x ? "primary" : "ghost"} onClick={() => act("setPlan", { id: a.id, plan: x }, PLAN_NAME[x])}>
            {PLAN_NAME[x]}
          </Btn>
        ))}
      </div>
      <small class="dim">{(a.plan ?? "normal") === "rest" ? "體力快速回復。" : a.plan === "push" ? "空檔塞小通告，體力和士氣慢慢掉。" : "照檔期工作，空檔越多回復越快。"}</small>

      {tl && (
        <Btn small kind="ghost" onClick={() => openSocialTag(tl.name.replace(/\s+/g, ""))}>
          💬 町聲上的 #{tl.name.replace(/\s+/g, "")}
        </Btn>
      )}
      {tl && (
        <small class="dim">
          {traitLabels(tl).join("・")}・{tl.birthplace}。{tl.persona}
        </small>
      )}
      <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
        {a.pop >= TALENT.gradPop && (a.done ?? 0) >= TALENT.gradDone && (
          <Btn small kind="ghost" onClick={() => act("graduate", { id: a.id }, "畢業了！")}>
            🎓 風光畢業
          </Btn>
        )}
        <Btn small kind="danger" onClick={() => act("release", { id: a.id }, "已解約")}>
          解約 {money(Math.round(askOf(a.pop, a.pot) * TALENT.releaseFee))}
        </Btn>
      </div>
    </div>
  );
}

/** 藝人名額怎麼來的、現在用掉多少 */
function RosterNote({ v }: { v: Ctx["v"] }) {
  const n = artistsOf(v).length;
  const max = rosterMax(v);
  const next = Math.min(TALENT.rosterMaxHard, 3 + 2 * (roomsOf(v) + orderedOf(v, "a:rehearsal")));
  return (
    <small class="dim">
      藝人名額 {n}／{max}（還可簽 {Math.max(0, max - n)} 位）。名額＝3＋練習室 {roomsOf(v)} 間×2，最多 {TALENT.rosterMaxHard} 位
      {next > max ? `；施工中的練習室到貨後變 ${next} 位` : ""}。
    </small>
  );
}

/** 哪些案子要錄音室（聲優配音在外面收錄，不用） */
function StudioNeeds({ v }: { v: Ctx["v"] }) {
  const areas = areasOf(talentOf(v));
  const jobs = [...areas.flatMap(jobsOf), ...EXT_JOBS.filter((j) => j.ext?.areas?.some((a) => areas.includes(a)))];
  const need = jobs.filter((j) => j.studio);
  const free = jobs.filter((j) => !j.studio);
  return (
    <>
      <small>🎙️ 要錄音室：{need.length ? `${need.map((j) => j.name).join("、")}、發行單曲` : "發行單曲"}</small>
      <small class="dim">不用錄音室：{free.map((j) => j.name).join("、")}{areas.includes("voice") ? "（配音在外面的錄音間收錄）" : ""}</small>
    </>
  );
}

function PickArea(p: Ctx) {
  const { act } = useTalent(p);
  return (
    <div class="stack">
      <p class="small dim">先選一個專攻：決定你能簽哪種藝人、接哪種案子。簽了藝人之後不能改，之後可以再開第二專攻。</p>
      {SPECIALTIES.map((a) => (
        <button key={a} type="button" class="tg-person" onClick={() => act("setSpecialty", { area: a }, `專攻領域：${SPECIALTY_NAME[a]}`)}>
          <b>{SPECIALTY_NAME[a]}</b>
          <small class="dim">{AREA_NOTE[a]}</small>
        </button>
      ))}
    </div>
  );
}

function Offers(p: Ctx) {
  const { s, v } = p;
  const { day, t, artists, act, max, area } = useTalent(p);
  return (
        <Card title="📨 外部邀約" right={<Chip tone={(t.offers ?? []).length ? "amber" : "dim"}>{`待回覆 ${(t.offers ?? []).length} 件`}</Chip>}>
          <div class="stack">
            {(t.offers ?? []).length === 0 && <p class="small dim">目前沒有待回覆的邀約。</p>}
            {(t.offers ?? []).map((o) => {
              const job = JOB_BY_ID[o.job];
              if (!job) return null;
              const eligible = artists.filter((a) => !job.ext?.areas || job.ext.areas.includes(a.area));
              return (
                <div key={o.id} class="stack" style={{ borderTop: "1px solid var(--line, #2a3350)", paddingTop: 8 }}>
                  <div class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <span>
                      <b>
                        {job.icon} {o.client}：{job.name}
                      </b>{" "}
                      <span class="small dim">
                        {job.days} 天・每日 {money(Math.round(job.perDay * o.x))}（再乘人氣與品質）・人氣 ≥ {job.minPop}・實力 ≥ {job.minSkill}
                      </span>
                    </span>
                    <Chip tone={o.until - day <= 1 ? "red" : "amber"}>{`×${o.x.toFixed(2)}・剩 ${Math.max(0, o.until - day)} 天`}</Chip>
                  </div>
                  <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                    {eligible.length === 0 && <span class="small dim">沒有符合領域的藝人</span>}
                    {eligible.map((a) => {
                      const why = jobBlocker(v, a, job, day, "offer");
                      return (
                        <Btn key={a.id} small kind="primary" disabled={!!why} title={why ?? `派 ${talentById(a.id)?.name ?? a.id} 去（人氣 ${Math.round(a.pop)}、實力 ${Math.round(a.skill)}）`} onClick={() => act("acceptOffer", { id: o.id, artist: a.id }, `已接下 ${o.client} 的邀約`)}>
                          {talentById(a.id)?.name ?? a.id}
                        </Btn>
                      );
                    })}
                    <Btn small kind="ghost" onClick={() => act("declineOffer", { id: o.id }, "已婉拒")}>
                      婉拒
                    </Btn>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
  );
}

function Appraisal(p: Ctx) {
  const { s, v } = p;
  const { day, t, artists, act, max, area } = useTalent(p);
  return (
        <Card title="📈 事務所評價（集團 IPO 估值）" right={<Chip tone="cyan">{money(talentAppraisal(s))}</Chip>}>
          <div class="stack">
            <p class="small dim">藝人簽約金估價的 {Math.round(APPRAISAL_RATE * 100)}%，計入集團股權估值（不能領出）。</p>
          </div>
        </Card>
  );
}

function VenueFilm(p: Ctx) {
  const { s, v } = p;
  const { day, t, artists, act, max, area } = useTalent(p);
  const [pickCast, setPickCast] = useState<string[]>([]);
  return (
        <Card title="🎪 商場場地演出・🎥 自製電影" right={<Chip tone="cyan">{`已演出 ${t.venues ?? 0} 場・拍片 ${t.films ?? 0} 部`}</Chip>}>
          <div class="stack">
            {(["event_space", "conference"] as const).map((k) => {
              const f = facilityOf(s, k);
              const name = k === "event_space" ? "活動場地" : "會議中心";
              const mine = (f?.ops?.bookings ?? []).filter((b) => b.kind === "artist" && b.day >= day);
              const ready = !!f && !f.building && f.units > 0 && !isLeased(f);
              return (
                <div key={k} class="stack" style={{ borderTop: "1px solid var(--line, #2a3350)", paddingTop: 8 }}>
                  <div class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <b>🎪 {name}</b>
                    <Chip tone={ready ? "green" : "dim"}>{ready ? `${f!.units} 間・排了 ${mine.length} 場` : f?.building ? "興建中" : f && isLeased(f) ? "已招商" : "尚未興建"}</Chip>
                  </div>
                  {ready && (
                    <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                      {artists.map((a) => {
                        const why = jobBlocker(v, a, JOB_BY_ID.xvenue!, day, "special");
                        return (
                          <Btn key={a.id} small kind="primary" disabled={!!why} title={why ?? `明天在${name}演出（場租 ×${(1 + Math.min(HOUSE.venueCap, a.pop / HOUSE.venuePopDiv)).toFixed(2)}）`} onClick={() => act("bookVenue", { artist: a.id, kind: k }, `已排 ${talentById(a.id)?.name ?? a.id} 明天在${name}演出`)}>
                            {talentById(a.id)?.name ?? a.id}
                          </Btn>
                        );
                      })}
                      {artists.length === 0 && <span class="small dim">還沒有藝人</span>}
                    </div>
                  )}
                  {mine.map((b) => (
                    <p key={`${b.day}-${b.unit}-${b.slot}`} class="small dim">
                      第 {b.day} 日・{b.client}・場租 {money(b.fee)}
                      {b.paid ? "（已結算）" : ""}
                    </p>
                  ))}
                </div>
              );
            })}
            {(() => {
              const cin = facilityOf(s, "cinema");
              const cinOk = !!cin && !cin.building && cin.units > 0 && !isLeased(cin);
              return (
                <div class="stack" style={{ borderTop: "1px solid var(--line, #2a3350)", paddingTop: 8 }}>
                  <div class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <b>🎥 自製電影</b>
                    <Chip tone={t.film ? "amber" : t.screening && t.screening.until >= day ? "green" : "dim"}>
                      {t.film ? `拍攝中・${Math.max(0, t.film.ready - day)} 天後上映` : t.screening && t.screening.until >= day ? `上映中・剩 ${t.screening.until - day + 1} 天` : cinOk ? "可以開拍" : "沒有影城"}
                    </Chip>
                  </div>
                  {t.film && (
                    <p class="small">
                      「{t.film.name}」主演：{t.film.cast.map((id) => talentById(id)?.name ?? id).join("、")}・預期熱度 ×{t.film.heat.toFixed(2)}
                    </p>
                  )}
                  {!t.film && t.screening && t.screening.until >= day && <p class="small">「{t.screening.name}」在影城上映中（授權費 {Math.round(HOUSE.licensePct * 100)}%）。</p>}
                  {!t.film && cinOk && (
                    <>
                      <p class="small dim">
                        製作費 {money(HOUSE.filmFee)}、主演 {HOUSE.filmMin}–{HOUSE.filmMax} 位（人氣 ≥ {JOB_BY_ID.xfilm!.minPop}）、拍 {HOUSE.filmDays} 天、上映 {HOUSE.filmRun} 天。
                      </p>
                      <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                        {artists.map((a) => {
                          const why = jobBlocker(v, a, JOB_BY_ID.xfilm!, day, "special");
                          const on = pickCast.includes(a.id);
                          return (
                            <Btn key={a.id} small kind={on ? "primary" : "ghost"} disabled={!!why} title={why ?? "選為主演"} onClick={() => setPickCast(on ? pickCast.filter((x) => x !== a.id) : [...pickCast, a.id].slice(0, HOUSE.filmMax))}>
                              {on ? "✔ " : ""}
                              {talentById(a.id)?.name ?? a.id}
                            </Btn>
                          );
                        })}
                      </div>
                      <Btn kind="primary" disabled={pickCast.length < HOUSE.filmMin} onClick={() => {
                          act("makeFilm", { ids: pickCast }, "開拍自製電影");
                          setPickCast([]);
                        }}>
                        開拍（{pickCast.length} 位主演）
                      </Btn>
                    </>
                  )}
                </div>
              );
            })()}
          </div>
        </Card>
  );
}

function Troupes(p: Ctx) {
  const { s, v } = p;
  const { day, t, artists, act, max, area } = useTalent(p);
  const [pickMembers, setPickMembers] = useState<string[]>([]);
  const troupes = troupesOf(v);
  return (
        <Card title="🎼 團體" right={<Chip tone="dim">{`${troupes.length} 個團體`}</Chip>}>
          <div class="stack">
            {troupes.map((g) => {
              const gi = groupById(g.id);
              const jobs = jobsOf(g.area).filter((j) => j.group);
              const merchOn = !!g.merch && g.merch.until > day;
              const ms = artists.filter((a) => g.members.includes(a.id));
              const doing = ms.flatMap(runsOf).find((r) => JOB_BY_ID[r.id]?.group);
              return (
                <div key={g.id} class="stack" style={{ borderTop: "1px solid var(--line, #2a3350)", paddingTop: 8 }}>
                  <div class="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <span>
                      <b>{gi?.name ?? g.id}</b> <span class="small dim">{SPECIALTY_NAME[g.area]}・{g.members.length} 人・成立 {Math.max(0, day - g.since)} 天・完成 {g.done ?? 0} 案</span>
                    </span>
                    <Chip tone={merchOn ? "amber" : "dim"}>{merchOn ? `🧸 周邊授權中（剩 ${g.merch!.until - day} 天）` : "未授權周邊"}</Chip>
                  </div>
                  {gi && <p class="small dim">{gi.concept}</p>}
                  <p class="small">成員：{ms.map((a) => talentById(a.id)?.name ?? a.id).join("、")}</p>
                  <div class="kv-grid">
                    <Meter label="默契" value={g.chem} hint={g.chem.toFixed(0)} tone="pink" />
                    <Meter label="編成平衡" value={g.bal * 100} hint={`${Math.round(g.bal * 100)}%`} tone="cyan" />
                  </div>
                  <p class="small dim">
                    團體案子報酬 ×{groupMult(g).toFixed(2)}（默契與編成加成）　
                    {merchOn ? `周邊授權金約 ${money(Math.round(merchRoyalty(g, artists, s.shops.filter((x) => x.category === "claw" || x.category === "anime_goods").length, day)))}／日` : "簽周邊授權後，每日依成員粉絲數與默契入帳；商場有夾娃娃機或動漫周邊店還有加成"}
                  </p>
                  <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                    {doing ? (
                      <Chip tone="pink">{`${JOB_BY_ID[doing.id]?.icon ?? ""} ${JOB_BY_ID[doing.id]?.name ?? doing.id}（剩 ${Math.max(0, doing.due - day)} 天）`}</Chip>
                    ) : (
                      jobs.map((j) => {
                        const why = groupBlocker(v, g, j, day);
                        return (
                          <Btn key={j.id} small kind="primary" disabled={!!why} title={why ?? `${j.hint}（${j.days} 天）`} onClick={() => act("bookGroup", { id: g.id, job: j.id }, `已排團體案子「${j.name}」`)}>
                            {j.icon} {j.name}
                          </Btn>
                        );
                      })
                    )}
                    <Btn small kind={merchOn ? "ghost" : "primary"} disabled={merchOn || g.chem < 25} title={g.chem < 25 ? "默契 25 以上才有廠商願意簽" : "一期 30 天；授權金依粉絲數、默契與商場周邊店鋪"} onClick={() => act("licenseMerch", { id: g.id }, "周邊聯名開賣")}>
                      🧸 周邊授權 {money(TALENT.merchFee)}
                    </Btn>
                    <Btn small kind="danger" disabled={!!doing} onClick={() => act("disbandGroup", { id: g.id }, "團體已解散")}>
                      解散
                    </Btn>
                  </div>
                </div>
              );
            })}
            {(() => {
              const free = artists.filter((a) => isGroupArea(a.area) && !troupeOfArtist(v, a.id));
              const sel = pickMembers.filter((id) => free.some((a) => a.id === id));
              const selArea = free.find((a) => a.id === sel[0])?.area;
              const bal = selArea && isGroupArea(selArea) && sel.length >= 2 ? balanceOf(selArea as "idol" | "band", sel) : null;
              const why = s.level < TALENT.groupMinLevel ? `商場 Lv${TALENT.groupMinLevel} 才能組團` : sel.length < TALENT.groupMin || sel.length > TALENT.groupMax ? `選 ${TALENT.groupMin}–${TALENT.groupMax} 位同領域成員` : null;
              return (
                <div class="stack" style={{ borderTop: "1px solid var(--line, #2a3350)", paddingTop: 8 }}>
                  <p class="small">
                    <b>成立新團體</b>：勾選 {TALENT.groupMin}–{TALENT.groupMax} 位同領域的偶像／樂手。偶像要有「中心位」、樂團要有「主唱」與「鼓手」，編成才完整。
                  </p>
                  {free.length === 0 && <p class="small dim">沒有可組團的藝人（先簽偶像或樂手）。</p>}
                  <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                    {free.map((a) => {
                      const on = sel.includes(a.id);
                      const diff = !!selArea && selArea !== a.area;
                      return (
                        <Btn key={a.id} small kind={on ? "primary" : "ghost"} disabled={diff} onClick={() => setPickMembers(on ? sel.filter((x) => x !== a.id) : [...sel, a.id])}>
                          {on ? "✔ " : ""}{talentById(a.id)?.name ?? a.id}（{traitLabels(talentById(a.id)!).slice(0, 2).join("・")}）
                        </Btn>
                      );
                    })}
                  </div>
                  <div class="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <Btn small kind="primary" disabled={!!why} title={why ?? ""} onClick={() => { act("formGroup", { ids: sel }, "團體成立了！"); setPickMembers([]); }}>
                      {why ?? `成立團體 ${money(TALENT.groupFee)}`}
                    </Btn>
                    {bal !== null && <Chip tone={bal >= 0.8 ? "green" : "amber"}>{`編成平衡 ${Math.round(bal * 100)}%`}</Chip>}
                  </div>
                </div>
              );
            })()}
          </div>
        </Card>
  );
}

function Recruit(p: Ctx) {
  const { s, v } = p;
  const { day, t, artists, act, max, area } = useTalent(p);
  const [pickArea, setPickArea] = useState<Specialty>(area ?? "singer");
  return (
        <Card title="🔍 徵選" right={<Chip tone={t.pending ? "amber" : "dim"}>{t.pending ? `報名中・剩 ${Math.max(1, t.pending.due - dayOfTick(s.tick))} 天` : t.cands?.length ? `候選 ${t.cands.length} 位` : "尚無候選"}</Chip>}>
          <div class="stack">
            <RosterNote v={v} />
            {areasOf(t).length > 1 && (
              <div class="row" style={{ gap: 6 }}>
                {areasOf(t).map((x) => (
                  <Btn key={x} small kind={pickArea === x ? "primary" : "ghost"} onClick={() => setPickArea(x)}>
                    {SPECIALTY_NAME[x]}
                  </Btn>
                ))}
              </div>
            )}
            <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
              {([1, 2, 3] as const).map((n) => (
                <Btn key={n} small kind={n === 2 ? "primary" : "ghost"} disabled={!!t.pending} onClick={() => act("audition", { tier: n, area: pickArea }, "徵選開始，候選人幾天後出爐")}>
                  {n === 1 ? "公開徵選" : n === 2 ? "星探推薦" : "挖角名單"} {money(Math.round(TALENT.audition[n] * (1 - auditionDiscount(t))))}・{TALENT.auditionDays[n]} 天
                </Btn>
              ))}
            </div>
            {alumniOf(t) > 0 && <p class="small dim">畢業生 {alumniOf(t)} 位：徵選費 −{Math.round(auditionDiscount(t) * 100)}%、候選人人氣 +{Math.min(10, alumniOf(t) * 2)}。</p>}
            {(t.walkins ?? []).map((w) => {
              const want = wantSplit(w.a);
              return (
                <div key={w.a.id} class="tg-cand">
                  <b>
                    {talentById(w.a.id)?.name ?? w.a.id}　<Chip tone="amber">上門自薦</Chip>
                  </b>
                  <small class="dim">
                    原屬{w.from}・{SPECIALTY_NAME[w.a.area]}・人氣 {Math.round(w.a.pop)}・實力 {Math.round(w.a.skill)}・剩 {Math.max(0, w.until - day)} 天
                  </small>
                  <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                    <Btn small kind="primary" disabled={artists.length >= max} onClick={() => act("signWalkin", { id: w.a.id, split: want }, "已收下")}>
                      分成 {Math.round(want * 100)}% 收下 {money(Math.round(askOf(w.a.pop, w.a.pot) * WALKIN.fee))}
                    </Btn>
                  </div>
                </div>
              );
            })}
            {(t.cands ?? []).map((c) => {
              const tl = talentById(c.id);
              const locked = (t.locks?.[c.id] ?? 0) > day;
              const why = artists.length >= max ? `事務所最多 ${max} 位` : locked ? "剛談不成，幾天後再談" : null;
              return (
                <div key={c.id} class="tg-cand">
                  <b>{tl?.name ?? c.id}</b>
                  <small class="dim">{tl ? traitLabels(tl).join("・") : ""}</small>
                  {tl && profileOf(tl.id) && <small>{profileText(profileOf(tl.id, day)!)}</small>}
                  <span class="small">
                    {c.tier === 1 ? "素人" : c.tier === 2 ? "養成所出身" : "現役"}・人氣 {c.pop}・實力 {c.skill}・{talentNote(c.pot)}
                  </span>
                  {tl && <small class="dim">{tl.persona}</small>}
                  {why ? (
                    <small class="dim">{why}</small>
                  ) : (
                    <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                      {([1, 0.9, 1.2] as const).map((o) => (
                        <Btn key={o} small kind={o === 1 ? "primary" : "ghost"} onClick={() => act("sign", { id: c.id, offer: o }, "已送出簽約條件（結果看日誌）")}>
                          {o === 1 ? "簽約" : o < 1 ? "壓價" : "高薪"} {money(Math.round(c.ask * o))}
                        </Btn>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
  );
}

function Slots(p: Ctx) {
  const { s, v } = p;
  const { day, t, artists, act, max, area } = useTalent(p);
  return (
        <Card title="🎯 專攻部門" right={<Chip tone="dim">{`${areasOf(t).length} 個`}</Chip>}>
          <div class="stack">
            <p class="small">
              {areasOf(t).map((x) => `${SPECIALTY_NAME[x]}（專精 ${Math.floor(v.xp[x] ?? 0)}）`).join("、")}
            </p>
            <details>
              <summary class="small">開新部門（{money(TALENT.secondFee * areasOf(t).length)}）</summary>
              <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {SPECIALTIES.filter((x) => !areasOf(t).includes(x)).map((x) => {
                  const need = TALENT.secondMinArtists * areasOf(t).length;
                  const why = s.level < TALENT.secondMinLevel ? `商場 Lv${TALENT.secondMinLevel} 才能開` : artists.length < need ? `要有 ${need} 位藝人` : null;
                  return (
                    <Btn key={x} small kind="ghost" disabled={!!why} title={why ?? ""} onClick={() => act("openSecond", { area: x }, `已開部門：${SPECIALTY_NAME[x]}`)}>
                      {SPECIALTY_NAME[x]}
                      {why ? `（${why}）` : ""}
                    </Btn>
                  );
                })}
              </div>
            </details>
          </div>
        </Card>
  );
}

function Facility(p: Ctx & { id: "rehearsal" | "studio" }) {
  const { s, v, id } = p;
  const { act } = useTalent(p);
  const a = SPECS.talent!.assets.find((x) => x.id === id)!;
  const n = id === "rehearsal" ? roomsOf(v) : studiosOf(v);
  const why = facilitySellBlocker(v, id);
  const slot = `a:${id}`;
  const coming = orderedOf(v, slot);
  const max = a.max(s.level);
  const day = dayOfTick(s.tick);
  return (
    <Card title={`${a.icon} ${a.name}`} right={<Chip tone="dim">{`${n}／${max} 間${coming ? `・施工中 ${coming}` : ""}`}</Chip>}>
      <div class="stack">
        <small class="dim">{id === "rehearsal" ? `每間 ${ROOM_SLOTS} 位同時上課、藝人上限 +2` : `每間 ${STUDIO_SLOTS} 個錄音案`}</small>
        {id === "rehearsal" ? (
          <>
            <small>
              上課中 {lessonBusy(artistsOf(v))}／{n * ROOM_SLOTS} 位
            </small>
            <RosterNote v={v} />
          </>
        ) : (
          <>
            <small>
              錄音中 {studioBusy(artistsOf(v))}／{n * STUDIO_SLOTS} 案
            </small>
            <StudioNeeds v={v} />
          </>
        )}
        {ordersOf(v)
          .filter((o) => o.slot === slot)
          .map((o, i) => (
            <small key={i}>
              🚧 施工中{o.n > 1 ? ` ×${o.n}` : ""}　剩 {Math.max(1, o.due - day)} 天
            </small>
          ))}
        <div class="row" style={{ gap: 6, flexWrap: "wrap" }}>
          <Btn small kind="ghost" disabled={n + coming >= max} onClick={() => act("buildFacility", { id }, `已增設${a.name}`)}>
            ＋1 {money(a.cost)}
          </Btn>
          <Btn small kind="ghost" disabled={!!why} onClick={() => act("sellFacility", { id }, `已賣掉一間${a.name}`)}>
            賣 1 間（{why ?? `回收 ${money(a.cost * a.refund)}`}）
          </Btn>
        </div>
      </div>
    </Card>
  );
}

function Catalog(p: Ctx) {
  const { s, v } = p;
  const { day, t, artists, act, max, area } = useTalent(p);
  return (
        <Card title="📋 案子目錄">
          <div class="stack">
            {areasOf(t).flatMap((x) => jobsOf(x)).map((j) => (
              <p key={j.id} class="small">
                <b>
                  {j.icon} {j.name}
                </b>
                　{j.days} 天・每日 {money(j.perDay)}（再乘人氣與品質）・人氣 ≥ {j.minPop}・實力 ≥ {j.minSkill}・體力 −{j.drain}／天{j.studio ? "・🎙️ 要錄音室" : "・不用錄音室"}
                {j.months ? `・${j.months.join("／")} 月開案` : ""}
                {j.group ? "・團體案子" : ""}
                <span class="dim">　{j.hint}</span>
              </p>
            ))}
          </div>
        </Card>
  );
}

const HELP = [
  "事務所簽下藝人、替他們排案子賺錢。新人要先養成、試鏡拿角色，一人可以同時接好幾件；紅不紅很看運氣。",
  "點樓裡的房間或藝人就能操作：櫃台徵選與收邀約、練習室上課、錄音室配音錄歌、舞台排大案子、休息室看誰閒著、社長室看今天的待辦。",
  "嫌排檔麻煩，就在「經營」開自動排檔：閒置的藝人自己接案、累了自己休息。",
];

/** 每個房間／底部按鈕打開什麼內容 */
function BossDesk(p: Ctx) {
  const { v } = p;
  const { day, t, artists } = useTalent(p);
  const month = v.hist.slice(-30).reduce((n, r) => n + r.revenue - r.cost, 0);
  const todo = [
    ...(t.walkins ?? []).map((w) => `🚪 ${talentById(w.a.id)?.name} 上門自薦（到櫃台回覆）`),
    ...artists.filter((a) => a.end - day <= 30).map((a) => `📝 ${talentById(a.id)?.name} 合約剩 ${Math.max(0, a.end - day)} 天`),
    ...artists.filter((a) => (a.hurt ?? 0) > day).map((a) => `🤕 ${talentById(a.id)?.name} 休養中`),
    ...((t.offers ?? []).length ? [`📨 外部邀約 ${(t.offers ?? []).length} 件（到櫃台回覆）`] : []),
  ];
  return (
    <Card title="👔 今天要看的" right={<Chip tone={month >= 0 ? "green" : "red"}>{`近 30 天 ${money(month)}`}</Chip>}>
      {todo.length ? (
        todo.map((x) => (
          <p key={x} class="small">
            {x}
          </p>
        ))
      ) : (
        <p class="small dim">沒有急事。所屬藝人 {artists.length} 位。</p>
      )}
    </Card>
  );
}

function PanelBody(p: Ctx & { sel: Sel; common: DeepSceneProps["common"]; tender: DeepSceneProps["tender"]; go: (s: Sel) => void }) {
  const { s, v, vkey, sel, go } = p;
  const { day, t, artists, act, area } = useTalent(p);
  const c = { s, v, vkey };
  const list = (who: TalentArtist[], empty: string) =>
    who.length === 0 ? (
      <p class="small dim">{empty}</p>
    ) : (
      <div class="tg-people">
        {who.map((a) => (
          <button key={a.id} type="button" class="tg-person" onClick={() => go({ kind: "artist", id: a.id })}>
            <b>{talentById(a.id)?.name ?? a.id}</b>
            <small class="dim">{stateText(a, day)}</small>
            <small class="dim">
              人氣 {Math.round(a.pop)}・體力 {Math.round(a.stamina)}
            </small>
          </button>
        ))}
      </div>
    );
  const needArea = (
    <Btn kind="primary" onClick={() => go({ kind: "room", room: "desk" })}>
      先到櫃台決定專攻
    </Btn>
  );

  if (sel.kind === "artist") {
    const a = artists.find((x) => x.id === sel.id);
    return a ? <ArtistCard {...c} a={a} /> : <p class="small dim">這位藝人已經不在事務所了。</p>;
  }
  if (sel.kind === "room") {
    switch (sel.room) {
      case "desk":
        return area ? (
          <>
            {(t.offers ?? []).length > 0 && <Offers {...c} />}
            <Recruit {...c} />
            {(t.offers ?? []).length === 0 && <Offers {...c} />}
          </>
        ) : (
          <PickArea {...c} />
        );
      case "practice":
        return area ? (
          <>
            <p class="small dim">點一位藝人送去上課。</p>
            {list(artists, "還沒有藝人。")}
            <Facility {...c} id="rehearsal" />
          </>
        ) : (
          needArea
        );
      case "studio":
        return area ? (
          <>
            {list(artists.filter((a) => runsOf(a).some((r) => JOB_BY_ID[r.id]?.studio || a.area === "voice")), "現在沒有人在錄音。專輯、主題曲這類案子要有錄音室（配音不用），從藝人身上排。")}
            <Facility {...c} id="studio" />
          </>
        ) : (
          needArea
        );
      case "stage":
        return area ? (
          <>
            {list(artists.filter((a) => a.area !== "voice" && runsOf(a).some((r) => !JOB_BY_ID[r.id]?.studio)), "舞台上現在沒人。點休息室的藝人幫他們接案。")}
            {areasOf(t).some(isGroupArea) && <Troupes {...c} />}
            <VenueFilm {...c} />
          </>
        ) : (
          needArea
        );
      case "lounge":
        return list(artists.filter((a) => !runsOf(a).length && !a.lesson), artists.length ? "大家都在忙。" : "還沒有藝人，到櫃台徵選。");
      default:
        return (
          <>
            <BossDesk {...c} />
            <Btn kind="ghost" onClick={() => go({ kind: "dock", tab: "books" })}>
              📒 看帳本
            </Btn>
          </>
        );
    }
  }
  switch (sel.tab) {
    case "tender":
      return <>{p.tender}</>;
    case "people":
      return (
        <>
          <RosterNote v={v} />
          {list(artists, "還沒有藝人，到櫃台徵選。")}
          {area && (
            <Btn kind="primary" onClick={() => go({ kind: "room", room: "desk" })}>
              去徵選
            </Btn>
          )}
        </>
      );
    case "jobs":
      return area ? (
        <>
          <Offers {...c} />
          {areasOf(t).some(isGroupArea) && <Troupes {...c} />}
          <VenueFilm {...c} />
          <Catalog {...c} />
        </>
      ) : (
        needArea
      );
    case "run":
      return area ? (
        <>
          <Btn kind={t.auto ? "primary" : "ghost"} onClick={() => act("setAuto", { on: !t.auto }, t.auto ? "已關閉自動排檔" : "已開啟自動排檔")}>
            自動排檔：{t.auto ? "開" : "關"}（閒置自動接案、累了自動休息）
          </Btn>
          <Slots {...c} />
          <MediaCard venture={vkey} />
        </>
      ) : (
        needArea
      );
    case "books":
      return (
        <>
          {p.common}
          {area && <Appraisal {...c} />}
        </>
      );
    default:
      return (
        <>
          {HELP.map((h) => (
            <p key={h} class="small">
              {h}
            </p>
          ))}
          <p class="small">
            <b>新手任務</b>
          </p>
          {tutorialOf(v).map((q, i) => (
            <p key={q.label} class="small">
              {q.done ? "✅" : "⬜"} {i + 1}. {q.label}
            </p>
          ))}
        </>
      );
  }
}

export function TalentPanel({ s, v, vkey, common, tender, onBack }: DeepSceneProps) {
  useEffect(() => void loadNewcomers(), []);
  newcomersSeen.value; // 新人抓到後重畫
  return <TalentGame s={s} v={v} vkey={vkey} onBack={onBack} render={(sel, go) => <PanelBody key={sel.kind === "artist" ? sel.id : sel.kind === "room" ? sel.room : sel.tab} s={s} v={v} vkey={vkey} sel={sel} go={go} common={common} tender={tender} />} />;
}
