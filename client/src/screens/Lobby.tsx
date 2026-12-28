import { useEffect, useState } from "preact/hooks";
import { FOUNDING_COST, HOLDING, ROLES, SITE_FEATURE, type RoleId } from "@coidle/shared";
import { api, ApiError } from "../api";
import { Btn, Card, Empty, Field } from "../components/ui";
import { AccountCard } from "../components/AccountCard";
import { confirmThen } from "../components/ConfirmHost";
import { moneyShort } from "../format";
import { errMsg, holdings, logout, myGroup, myMalls, openMall, openPersonal, personalPage, refreshHoldings, refreshMe, refreshWealth, toast, user, wealth } from "../store";
import { openGroupHome } from "../groupNav";
import { SitePicker } from "../components/SitePicker";
import { PersonalHost } from "./Personal";
import "../stage/stage.css";

export function Lobby() {
  const w = wealth.value;
  useEffect(() => {
    void refreshWealth();
    void refreshHoldings();
  }, []);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [role, setRole] = useState<RoleId>("ops");
  const [pending, setPending] = useState(false);
  const [station, setStation] = useState<{ id: string; name: string } | null>(null);
  const [pickSite, setPickSite] = useState(false);

  const guard = async (fn: () => Promise<void>) => {
    setPending(true);
    try {
      await fn();
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setPending(false);
    }
  };

  const create = (e: Event) => {
    e.preventDefault();
    return guard(async () => {
      const { id } = await api.createMall(name.trim(), station?.id);
      await refreshMe();
      await openMall(id);
    });
  };
  const join = (e: Event) => {
    e.preventDefault();
    const go = async (invest?: boolean) => {
      const { id } = await api.joinMall(code.trim(), role, invest);
      await refreshMe();
      await openMall(id);
    };
    return guard(async () => {
      try {
        await go();
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 428) throw e;
        confirmThen(e.message, () => guard(() => go(true)), { ok: "注資並加入" });
      }
    });
  };

  return (
    <main class="auth">
      <div class="auth-card" style={{ width: "min(100%, 520px)" }}>
        <h1>COIDLE</h1>
        <p class="tagline">哈囉，{user.value?.displayName}</p>

        <GroupEntry />

        <Card title="我的商場">
          {myMalls.value.length === 0 ? (
            <Empty>還沒有加入任何商場。建立一座，或用邀請碼加入朋友的商場。</Empty>
          ) : (
            <div class="stack">
              {myMalls.value.map((m) => (
                <div class="row between" key={m.id}>
                  <div>
                    <b>{m.name}</b> {m.isFounder && <span class="chip chip-amber">創辦人</span>}
                    {m.paused && <span class="chip chip-amber">{m.waiting ? `⏸ 暫停中・${m.waiting} 件事等你決定` : "⏸ 暫停中"}</span>}
                  </div>
                  <Btn kind="primary" small onClick={() => guard(() => openMall(m.id))}>
                    進入
                  </Btn>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card
          title="💰 我的財務"
          right={
            <Btn small onClick={() => openPersonal()}>
              打開
            </Btn>
          }
        >
          {w ? (
            <div class="stack">
              <div class="row between">
                <span class="small dim">總資產</span>
                <b>{moneyShort(w.totalValue)}</b>
              </div>
              <div class="row between">
                <span class="small dim">個人錢包</span>
                <b>{moneyShort(w.cash)}</b>
              </div>
              <p class="small dim">商場持股、股票與錢包明細都在這裡；沒有商場也看得到。</p>
            </div>
          ) : (
            <Empty>讀取中…</Empty>
          )}
        </Card>

        <Card title="建立新商場">
          <form class="stack" onSubmit={create}>
            <Field label="商場名稱">
              <input type="text" maxLength={30} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} required />
            </Field>
            {SITE_FEATURE.enabled && (
            <Field label="所在車站" hint="只能開在車站站前；決定客群、天氣與租金。公告期內可以先不選，之後在商場裡選。">
              <div class="row between">
                <span>{station ? `${station.name} 站` : "尚未選擇"}</span>
                <Btn small type="button" onClick={() => setPickSite(!pickSite)}>
                  {pickSite ? "收起" : "選擇車站"}
                </Btn>
              </div>
            </Field>
            )}
            {SITE_FEATURE.enabled && pickSite && (
              <SitePicker
                confirmFirst
                selected={station?.id}
                onPick={(st) => {
                  setStation(st);
                  setPickSite(false);
                }}
              />
            )}
            <p class="small dim">
              {!w
                ? "第一座商場免費，附起始店面。之後再開要從個人錢包出資，開出來是只有現金的空商場。"
                : w.foundCost === 0
                  ? "這座免費，附起始店面。"
                  : `這是你開的第 ${w.foundNo} 座商場：從個人錢包付 ${moneyShort(w.foundCost)}（目前有 ${moneyShort(w.cash)}），開出來是有 ${moneyShort(FOUNDING_COST)} 現金的空商場${w.foundCost > FOUNDING_COST ? `；多出的 ${moneyShort(w.foundCost - FOUNDING_COST)} 是規費，不退、不進商場` : ""}。`}
            </p>
            <Btn kind="primary" type="submit" disabled={pending}>
              開幕！
            </Btn>
          </form>
        </Card>

        <Card title="用邀請碼加入">
          <form class="stack" onSubmit={join}>
            <Field label="邀請碼">
              <input type="text" maxLength={16} value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value)} required />
            </Field>
            <Field label="我想負責">
              <select value={role} onChange={(e) => setRole((e.target as HTMLSelectElement).value as RoleId)}>
                {ROLES.map((r) => (
                  <option value={r.id} key={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </Field>
            <Btn type="submit" disabled={pending}>
              加入
            </Btn>
          </form>
        </Card>

        <AccountCard onDeleted={() => logout()} />

        <Btn small onClick={() => logout()}>
          登出
        </Btn>
      </div>
      {personalPage.value && (
        <div class="st-root">
          <PersonalHost />
        </div>
      )}
    </main>
  );
}

/** 大廳最上面的集團入口：有集團就直接進首頁，有邀請就提示，還沒有就引導成立 */
function GroupEntry() {
  const h = holdings.value;
  if (!h) return null;
  const g = myGroup();
  const invited = h.sales.length + h.apps.filter((a) => a.members.some((m) => m.userId === user.value?.id && !m.confirmed)).length;
  const ready = h.options.some((o) => o.level >= HOLDING.minLevel && o.revenue >= HOLDING.minRevenue);
  if (!g && invited === 0 && h.apps.length === 0 && !ready) return null;
  return (
    <Card title={g ? `🏢 ${g.name}` : "🏢 集團"}>
      <div class="stack">
        {g?.hqId != null && (
          <Btn kind="primary" onClick={() => void openGroupHome(g.hqId!)}>
            進入集團首頁
          </Btn>
        )}
        {invited > 0 && (
          <Btn kind={g ? undefined : "primary"} onClick={() => openPersonal("group")}>
            ✉️ 有 {invited} 個集團邀請
          </Btn>
        )}
        {!g && invited === 0 && (
          <>
            <p class="small dim">{h.apps.length > 0 ? "合資申請進行中。" : "你的商場已經可以成立集團：開飯店、物流、電力等新事業。"}</p>
            <Btn kind="primary" onClick={() => openPersonal("group")}>
              {h.apps.length > 0 ? "看進度" : "成立集團"}
            </Btn>
          </>
        )}
      </div>
    </Card>
  );
}
