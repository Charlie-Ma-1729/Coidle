// energy 的深度模組（共用資料層）。設計見 docs/venture-energy.md；框架見 docs/venture-deep-framework.md。
// 這個檔案歸「energy」那個子對話所有：內容池、公式、動作清單、型別都寫在這裡（或同資料夾下 energy 開頭的新檔）。
import type { DeepModule } from "./index";

export const ENERGY_DEEP: DeepModule = {
  kind: "energy",
  actions: {},
};
