// ads 的深度模組（共用資料層）。設計見 docs/venture-ads.md；框架見 docs/venture-deep-framework.md。
// 這個檔案歸「ads」那個子對話所有：內容池、公式、動作清單、型別都寫在這裡（或同資料夾下 ads 開頭的新檔）。
import type { DeepModule } from "./index";

export const ADS_DEEP: DeepModule = {
  kind: "ads",
  actions: {},
};
