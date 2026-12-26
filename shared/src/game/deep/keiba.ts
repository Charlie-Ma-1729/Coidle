// 賽馬事業的深度登記：玩家可以做的動作。
import type { DeepModule } from "./index";

export const KEIBA_DEEP: DeepModule = {
  kind: "keiba",
  actions: { site: { label: "選定用地與命名", scope: "authority" } },
};
