import { errMsg, groupPage, groupWindow, hqHome, leaveMall, mallId, myGroup, openMall, personalPage, setHqHome, state, toast } from "./store";

export { hqHome };

// 集團首頁 ↔ 旗下商場的往返（不必離開到大廳）。

/** 到集團首頁（從大廳、個人財務、任何一座商場都可以） */
export async function openGroupHome(hqId: number): Promise<void> {
  personalPage.value = null;
  groupWindow.value = null;
  setHqHome(null);
  groupPage.value = "home";
  try {
    if (hqId !== mallId.value) await openMall(hqId);
  } catch (e) {
    leaveMall(); // 換商場換到一半失敗：回大廳，不要停在兩邊資料混在一起的畫面
    toast(errMsg(e), "error");
  }
}

/** 進到某座商場（本部要換一座資料；一般集團的商場就是現在這份） */
export async function enterMall(id: number): Promise<void> {
  const from = state.value?.hq ? mallId.value : null;
  try {
    groupWindow.value = null;
    if (from !== null && id !== from) {
      setHqHome(from);
      await openMall(id);
    }
    groupPage.value = "mall";
  } catch (e) {
    leaveMall();
    toast(errMsg(e), "error");
  }
}

/** 商場畫面上「回集團」要回哪裡；null＝沒有集團 */
export function groupHomeId(): number | null {
  if (hqHome.value !== null) return hqHome.value;
  return state.value?.group ? mallId.value : (myGroup()?.hqId ?? null);
}

export async function backToGroup(): Promise<void> {
  const hq = groupHomeId();
  if (hq !== null) await openGroupHome(hq);
}
