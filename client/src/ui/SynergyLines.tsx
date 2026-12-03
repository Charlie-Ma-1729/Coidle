import { shopSynergyNotes } from "@coidle/shared";
import { state } from "../store";

/** 這間店的附帶效益備註（沒有效益就不顯示） */
export function SynergyLines({ shopId }: { shopId: string }) {
  const s = state.value;
  if (!s) return null;
  return (
    <>
      {shopSynergyNotes(s, shopId).map((n) => (
        <p key={n.id} class="small dim">
          {n.text}
        </p>
      ))}
    </>
  );
}
