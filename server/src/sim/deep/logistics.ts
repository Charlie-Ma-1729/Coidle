// logistics 的深度模擬（server 端）。設計見 docs/venture-logistics.md；框架見 docs/venture-deep-framework.md。
// 這個檔案歸「logistics」那個子對話所有。daily 在 spec.day 之後、入帳之前呼叫；act 處理 ventureAct 指令。
import type { DeepSim } from "./index";

export const logisticsSim: DeepSim = {};
