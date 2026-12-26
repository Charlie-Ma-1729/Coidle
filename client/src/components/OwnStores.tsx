// 事業主畫面上的一排招牌：自己開了哪些店、昨天賺多少，最後一塊是再開一間。
import { useEffect, useState } from "preact/hooks";
import { BRAND_ENTRY, entryKindOf } from "@coidle/shared";
import { api, type BrandEntryList } from "../api";
import { money } from "../format";
import { categoryIcon } from "../icons";
import { mallId } from "../store";
import { BrandEntryCard } from "./BrandEntryCard";

export function OwnStores({ venture }: { venture: string }) {
  const id = mallId.value;
  const [data, setData] = useState<BrandEntryList | null>(null);
  const [open, setOpen] = useState(false);
  const has = !!BRAND_ENTRY.kinds[entryKindOf(venture)];
  useEffect(() => {
    if (id !== null && has && !open) api.brandEntries(id).then(setData, () => setData(null));
  }, [id, venture, open]);
  if (!has || !data?.enabled) return null;
  const mine = data.entries.filter((e) => e.vkey === venture);
  const stores = mine.filter((e) => e.status === "agreed");
  const talking = mine.filter((e) => e.status === "open").length;
  return (
    <>
      <div class="vg-stores" aria-label="我的店">
        {stores.map((e) => {
          const net = e.store?.net;
          return (
            <button key={e.id} type="button" class="vg-sign" onClick={() => setOpen(true)}>
              <b>
                {categoryIcon(e.cat)} {e.brandName}
              </b>
              <small>{e.mallName}</small>
              <small class={net === undefined ? "dim" : net >= 0 ? "tg-up" : "tg-down"}>{net === undefined ? "裝修中" : `昨天 ${net >= 0 ? "+" : ""}${money(net)}`}</small>
            </button>
          );
        })}
        <button type="button" class="vg-sign vg-sign-add" onClick={() => setOpen(true)}>
          <b>＋ {stores.length ? "再開一間" : "開第一間店"}</b>
          <small>{talking ? `${talking} 件議價中` : "進駐商場招商"}</small>
        </button>
      </div>
      {open && (
        <div class="tg-panel kv-full" role="dialog" aria-label="我的店">
          <header>
            <h2>🏬 我的店</h2>
            <button type="button" class="icon-btn" onClick={() => setOpen(false)} aria-label="關閉">
              ✕
            </button>
          </header>
          <div class="tg-panel-body">
            <BrandEntryCard venture={venture} />
          </div>
        </div>
      )}
    </>
  );
}
