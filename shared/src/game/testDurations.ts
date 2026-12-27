// 只給測試用：把照現實拉長的工期換回短的。那些測試驗的是機制，不是工期長短。
// 用法：在測試檔最上面 import 一次（Vitest 每個檔案獨立，不會影響別的測試）。
import { ORDER_DAYS } from "./orders";
import { RAIL } from "./rail";
import { ESTATE } from "./estate";
import { BALANCE } from "./deep/energyTypes";
import { DEVICE_DAYS, DRUG_DAYS, RND } from "./deep/pharmaRnd";
import { PERMITS } from "./deep/logisticsData";
import { TECHS } from "./deep/logisticsTech";

Object.assign(ORDER_DAYS, { fast: 1, medium: 2, build: 3, license: 2, other: 3 });
Object.assign(RAIL.buildDays, { tracks: 20, stations: 12, trains: 6 });
(ESTATE as { leaseDays: number }).leaseDays = 45;
ESTATE.buildings.housing.days = 40 as never;
ESTATE.buildings.office.days = 55 as never;
const BUILD: Record<string, number> = { solar: 4, wind: 8, hydro: 10, geo: 14, bio: 6, battery: 3 };
for (const [k, u] of Object.entries(BALANCE.unit)) (u as { build: number }).build = BUILD[k]!;
BALANCE.gridDays.splice(0, 4, 0, 8, 20, 45);
DRUG_DAYS.splice(0, 4, 20, 30, 40, 15);
DEVICE_DAYS.splice(0, 1, 35);
(RND as { patentDays: number }).patentDays = 330;
const RANK_DAYS: Record<number, number> = { 4: 5, 5: 6, 6: 7, 7: 9, 8: 12 };
for (const p of PERMITS) if (RANK_DAYS[p.to]) p.days = RANK_DAYS[p.to]!;
const TECH_DAYS: Record<string, number> = { recorder: 2, eco: 3, ev: 5, backhaul: 6, wms: 4, coldchain: 5, autowh: 8, app: 3, gps: 4, forecast: 5, portal: 4, aidispatch: 7 };
for (const t of TECHS) if (TECH_DAYS[t.id]) t.days = TECH_DAYS[t.id]!;
