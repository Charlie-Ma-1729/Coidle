import { useEffect, useState } from "preact/hooks";
import { CATEGORY_BY_ID, entryCatName, type OwnBrand } from "@coidle/shared";
import { api } from "../api";
import { money } from "../format";
import { categoryIcon } from "../icons";
import { errMsg, mallId, spectating, toast } from "../store";
import { Btn } from "./ui";

/** 空店面的「招自己的品牌」：自己旗下事業的店，照行情直接進駐 */
export function OwnBrands({ slotId, zoneId, onDone }: { slotId: number; zoneId: string; onDone: () => void }) {
  const id = mallId.value;
  const [brands, setBrands] = useState<OwnBrand[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const load = () => (id === null ? undefined : api.ownBrands(id).then((r) => setBrands(r.brands), () => setBrands([])));
  useEffect(() => void load(), [id]);
  const whyNot = (b: OwnBrand) => (b.here ? "這座商場已經有了" : b.max !== null && b.used >= b.max ? (b.max === 0 ? "事業規模還不夠" : `最多 ${b.max} 間，已開滿`) : "");
  // 開得了的排前面
  const list = brands.filter((b) => CATEGORY_BY_ID[b.cat]?.zone === zoneId).sort((x, y) => Number(!!whyNot(x)) - Number(!!whyNot(y)));
  if (id === null || spectating.value || list.length === 0) return null;
  const act = async (p: () => Promise<unknown>, ok: string, close?: boolean) => {
    setBusy(true);
    try {
      await p();
      toast(ok, "ok");
      if (close) onDone();
      else await load();
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="stack own-brands">
      <b>🏬 招自己的品牌</b>
      {list.map((b) => {
        const key = `${b.owner}:${b.vkey}:${b.brand}`;
        const why = whyNot(b);
        return (
          <div class="build-item" key={key}>
            <span class="b-ico">{categoryIcon(b.cat)}</span>
            <div>
              <b>{b.name || entryCatName(b.cat)}</b> {b.name ? <span class="small dim">{entryCatName(b.cat)}</span> : null}
              <div class="small dim">
                {why || `開店裝潢 ${money(b.fitout)}（事業付）・商場每日收租 ${money(b.quote.rent)}＋抽成 ${Math.round(b.quote.commission * 100)}%`}
              </div>
            </div>
            {b.name || why ? (
              <Btn small kind="primary" disabled={busy || !!why} onClick={() => void act(() => api.openOwnBrand(id, b, slotId), `「${b.name}」進駐了`, true)}>
                開在這裡
              </Btn>
            ) : (
              <span class="row" style={{ gap: 4 }}>
                <input maxLength={12} placeholder="先取品牌名" value={names[key] ?? ""} onInput={(e) => setNames({ ...names, [key]: (e.currentTarget as HTMLInputElement).value })} />
                <Btn small disabled={busy || !names[key]?.trim()} onClick={() => void act(() => api.brandName(b.owner, b.vkey, b.cat, names[key]!.trim()), "已取名")}>
                  取名
                </Btn>
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
