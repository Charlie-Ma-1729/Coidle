// logistics 新增的虛構企業（co:）。規則見 docs/fiction-world.md：每家至少一條 kin 連到現有登記項、名稱全世界唯一。
// 這個檔案歸「logistics」那個子對話所有；entities.ts 會自動併入，並由 entities.test.ts 的 validateRegistry 檢查。
import type { WorldEntity } from "../entities";

export const LOGISTICS_COMPANIES: WorldEntity[] = [];
