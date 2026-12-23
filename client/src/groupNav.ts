import { signal } from "@preact/signals";
import { errMsg, groupPage, hqHome, leaveMall, mallId, openMall, setHqHome, state, toast } from "./store";

export { hqHome };

// 集團頁 ↔ 旗下商場的往返（不必離開到大廳）。
/** 從集團頁點主選單：舞台載入後要直接打開的頁面（舞台收到後清掉） */
export type GroupJump = "social" | "world" | "pending" | "settings";
export const groupJump = signal<GroupJump | null>(null);
/** 這個頁面是從集團頁開的：關掉就回集團，不停在平面圖 */
export const groupReturn = signal(false);

/** 進到某座商場（本部要換一座資料；一般集團的商場就是現在這份） */
export async function enterMall(id: number, jump: GroupJump | null = null): Promise<void> {
  const from = state.value?.hq ? mallId.value : null;
  try {
    if (from !== null && id !== from) {
      setHqHome(from);
      await openMall(id);
    }
    groupReturn.value = jump !== null;
    groupJump.value = jump;
    groupPage.value = "mall";
  } catch (e) {
    leaveMall(); // 換商場換到一半失敗：回大廳，不要停在兩邊資料混在一起的畫面
    toast(errMsg(e), "error");
  }
}

export async function backToGroup(): Promise<void> {
  groupReturn.value = false;
  groupJump.value = null;
  const hq = hqHome.value;
  try {
    if (hq !== null) {
      setHqHome(null);
      if (hq !== mallId.value) await openMall(hq);
    }
    groupPage.value = "home";
  } catch (e) {
    leaveMall(); // 換商場換到一半失敗：回大廳，不要停在兩邊資料混在一起的畫面
    toast(errMsg(e), "error");
  }
}
