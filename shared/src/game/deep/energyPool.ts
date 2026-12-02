// 電力深度事業的內容池（第一期：場址 16、設備廠牌 9）。設計見 docs/venture-energy.md 的 B1／B2。
// 場址是地點（不入登記簿）；廠牌的企業一律引用世界登記簿 id（co:／g:），名稱與介紹從 entities.ts 讀。
import type { GenType, UnitType } from "./energyTypes";
import { vScale } from "../economy";

export type GridNode = "hokushin" | "hinoto" | "nanrei";
/** 各節點的出力抑制偏壓（北部風力壅塞、平原午間太陽能壅塞最深、南嶺山地友善） */
export const NODE_CURTAIL: Record<GridNode, number> = { hokushin: 1.15, hinoto: 1.1, nanrei: 0.5 };

export interface SiteDef {
  /** 所在都道府縣（沒寫＝近畿；見 energyGrid.ts 的 SITE_PREF） */
  pref?: string;
  id: string;
  name: string;
  area: string;
  node: GridNode;
  allow: GenType[];
  /** 各電源的場址倍率（沒寫＝1） */
  mult: Partial<Record<GenType, number>>;
  /** 機組槽位 */
  slots: number;
  /** 土地費（一次）、日租 */
  land: number;
  lease: number;
  permitDays: number;
  /** 地方反對初值（第三期用） */
  oppose0: number;
  /** 需要的認證階級 */
  rank: number;
  /** 造價倍率（離岸、山稜道路） */
  capexMult?: number;
  /** 地熱地質評分 */
  geology?: number;
  /** 起始併網等級（工業團地跡高壓免排隊） */
  gridTier?: 0 | 1;
  /** 小水力的春融／冬枯倍率 */
  hydroSeason?: boolean;
  /** 生質燃料運費折減（0–1） */
  fuelDiscount?: number;
  desc: string;
}

export const SITES: SiteDef[] = [
  { id: "s_koga", name: "古賀原遊休地", area: "平地", node: "hinoto", allow: ["solar"], mult: {}, slots: 8, land: vScale(1_200_000), lease: vScale(1_500), permitDays: 6, oppose0: 10, rank: 0, desc: "平坦的遊休地，什麼都不特別，也沒有什麼麻煩。" },
  { id: "s_himawari", name: "向日葵ヶ丘休耕田", area: "農地", node: "hinoto", allow: ["solar"], mult: { solar: 1.03 }, slots: 10, land: vScale(1_000_000), lease: vScale(1_200), permitDays: 14, oppose0: 20, rank: 1, desc: "日照好，但農地轉用許可很慢。" },
  { id: "s_kitashio", name: "北潮港倉庫屋頂", area: "屋頂", node: "hinoto", allow: ["solar"], mult: { solar: 0.97 }, slots: 4, land: vScale(0), lease: vScale(2_000), permitDays: 3, oppose0: 5, rank: 0, desc: "港邊倉庫的屋頂，不用買土地，許可最快。" },
  { id: "s_aonami", name: "青波貯水池水面", area: "水面", node: "hinoto", allow: ["solar"], mult: { solar: 1.04 }, slots: 6, land: vScale(600_000), lease: vScale(1_000), permitDays: 12, oppose0: 25, rank: 1, desc: "水冷讓面板多發 4%，但夏天會有藻害。" },
  { id: "s_satoyama", name: "里山ため池跡", area: "山地", node: "nanrei", allow: ["solar", "bio"], mult: {}, slots: 6, land: vScale(800_000), lease: vScale(800), permitDays: 10, oppose0: 35, rank: 1, desc: "便宜的山地，土砂災害風險高。" },
  { id: "s_kirigamine", name: "霧ヶ嶺ヒルズ山稜", area: "山稜", node: "hokushin", allow: ["wind"], mult: { wind: 1.25 }, slots: 6, land: vScale(3_500_000), lease: vScale(3_000), permitDays: 20, oppose0: 55, rank: 2, capexMult: 1.15, desc: "風況 A 的山稜，施工道路很貴。" },
  { id: "s_shiomi", name: "潮見灘護岸", area: "海岸", node: "hokushin", allow: ["wind", "solar"], mult: { wind: 1.1 }, slots: 5, land: vScale(2_500_000), lease: vScale(2_500), permitDays: 16, oppose0: 40, rank: 2, desc: "風況 B 的海岸，鹽害讓維護多花錢。" },
  { id: "s_offshore", name: "灘外浮體式風力海域", area: "離岸", node: "hokushin", allow: ["wind"], mult: { wind: 1.45 }, slots: 4, land: vScale(12_000_000), lease: vScale(6_000), permitDays: 40, oppose0: 30, rank: 5, capexMult: 1.5, desc: "風況 S 的離岸海域，造價是陸上的兩倍以上。" },
  { id: "s_aomizu", name: "碧水川第二用水路", area: "河川", node: "nanrei", allow: ["hydro"], mult: {}, slots: 3, land: vScale(2_000_000), lease: vScale(2_000), permitDays: 24, oppose0: 20, rank: 1, desc: "流量穩定的用水路，水利權許可要等。" },
  { id: "s_yukidoke", name: "雪解渓谷落差工", area: "河川", node: "nanrei", allow: ["hydro"], mult: {}, slots: 3, land: vScale(2_400_000), lease: vScale(2_000), permitDays: 28, oppose0: 25, rank: 2, hydroSeason: true, desc: "春融時水量大、冬天枯水。" },
  { id: "s_yunohana", name: "湯ノ花温泉郷熱水帯", area: "溫泉地", node: "nanrei", allow: ["geo"], mult: {}, slots: 2, land: vScale(8_000_000), lease: vScale(5_000), permitDays: 35, oppose0: 70, rank: 5, geology: 0.8, desc: "地質好，但溫泉旅館的反對聲浪極高。" },
  { id: "s_jigoku", name: "鬼首地獄谷試掘區", area: "溫泉地", node: "nanrei", allow: ["geo"], mult: {}, slots: 2, land: vScale(5_000_000), lease: vScale(4_000), permitDays: 30, oppose0: 45, rank: 5, geology: 0.55, desc: "高風險高報酬的試掘區，探勘有近半機率落空。" },
  { id: "s_sugi", name: "杉ノ森間伐材集積所", area: "林地", node: "nanrei", allow: ["bio"], mult: {}, slots: 3, land: vScale(1_500_000), lease: vScale(2_000), permitDays: 12, oppose0: 30, rank: 1, fuelDiscount: 0.3, desc: "燃料就在隔壁，運費省三成。" },
  { id: "s_konan", name: "港南工業団地跡", area: "工業", node: "hinoto", allow: ["solar", "bio"], mult: {}, slots: 8, land: vScale(4_000_000), lease: vScale(3_000), permitDays: 8, oppose0: 15, rank: 2, gridTier: 1, desc: "併網容量大，高壓免排隊。" },
  { id: "s_asahi", name: "朝日パーキング跡", area: "平地", node: "hinoto", allow: ["solar"], mult: {}, slots: 4, land: vScale(2_000_000), lease: vScale(2_000), permitDays: 5, oppose0: 5, rank: 0, desc: "商場鄰地，之後可以把電直接供給商場。" },
  { id: "s_kazami", name: "風見台牧場跡", area: "高原", node: "hokushin", allow: ["wind", "solar"], mult: { wind: 1.1, solar: 1.03 }, slots: 6, land: vScale(2_200_000), lease: vScale(2_000), permitDays: 18, oppose0: 35, rank: 3, desc: "風況 B 加上日照好，冬天有雪害。" },
  // 擴張期場址（全國，名稱虛構；docs/venture-energy.md §J）
  { id: "s_tomakomai", pref: "hokkaido", name: "勇払原野風力団地", area: "平原", node: "hokushin", allow: ["wind"], mult: { wind: 1.3 }, slots: 8, land: vScale(4_500_000), lease: vScale(3_000), permitDays: 24, oppose0: 25, rank: 4, desc: "北海道的平原風場，風況 A，冬季積雪。" },
  { id: "s_aomori", pref: "aomori", name: "津軽平野風力", area: "平原", node: "hokushin", allow: ["wind"], mult: { wind: 1.28 }, slots: 6, land: vScale(3_800_000), lease: vScale(2_800), permitDays: 22, oppose0: 25, rank: 4, desc: "津輕平原的風場，冬強夏弱更明顯。" },
  { id: "s_niigata", pref: "niigata", name: "魚沼雪解の渓谷", area: "河川", node: "nanrei", allow: ["hydro"], mult: {}, slots: 3, land: vScale(2_600_000), lease: vScale(2_000), permitDays: 26, oppose0: 20, rank: 2, hydroSeason: true, desc: "春融時水量豐沛、冬天枯水。" },
  { id: "s_shizuoka", pref: "shizuoka", name: "遠州灘のメガソーラー", area: "平地", node: "hinoto", allow: ["solar"], mult: { solar: 1.1 }, slots: 10, land: vScale(3_000_000), lease: vScale(2_500), permitDays: 10, oppose0: 15, rank: 2, gridTier: 1, desc: "日照多、併網容量大的大型太陽能用地。" },
  { id: "s_oita", pref: "oita", name: "九重の地熱帯", area: "溫泉地", node: "nanrei", allow: ["geo"], mult: {}, slots: 3, land: vScale(7_000_000), lease: vScale(4_500), permitDays: 34, oppose0: 60, rank: 5, geology: 0.9, desc: "地質評分高的地熱帶，居民反對聲浪不小。" },
  { id: "s_miyazaki", pref: "miyazaki", name: "日向灘の沿岸太陽光", area: "海岸", node: "hinoto", allow: ["solar"], mult: { solar: 1.12 }, slots: 10, land: vScale(2_800_000), lease: vScale(2_400), permitDays: 12, oppose0: 20, rank: 3, desc: "日照最好的海岸用地，颱風季要小心。" },
  // 起步區在近畿以外的商場用（2026-12，商場位置）：每個區域至少有一處免費門檻的近場址
  { id: "s_chiba_roof", pref: "chiba", name: "京葉港倉庫屋頂", area: "屋頂", node: "hinoto", allow: ["solar"], mult: { solar: 0.97 }, slots: 4, land: vScale(0), lease: vScale(2_000), permitDays: 3, oppose0: 5, rank: 0, desc: "東京灣岸倉庫的屋頂，不用買土地，許可最快。" },
  { id: "s_chiba_field", pref: "chiba", name: "房総の遊休地", area: "平地", node: "hinoto", allow: ["solar"], mult: {}, slots: 8, land: vScale(1_300_000), lease: vScale(1_600), permitDays: 6, oppose0: 10, rank: 0, desc: "平坦的遊休地，離大消費地近。" },
  { id: "s_ibaraki", pref: "ibaraki", name: "鹿島灘の海風", area: "海岸", node: "hokushin", allow: ["wind"], mult: { wind: 1.1 }, slots: 5, land: vScale(2_000_000), lease: vScale(2_000), permitDays: 16, oppose0: 25, rank: 1, desc: "海岸線的穩定海風。" },
  { id: "s_aichi_roof", pref: "aichi", name: "名港物流倉庫屋頂", area: "屋頂", node: "hinoto", allow: ["solar"], mult: { solar: 0.98 }, slots: 4, land: vScale(0), lease: vScale(2_000), permitDays: 3, oppose0: 5, rank: 0, desc: "港邊物流倉庫的屋頂，許可最快。" },
  { id: "s_fukuoka_field", pref: "fukuoka", name: "筑紫野の遊休地", area: "平地", node: "hinoto", allow: ["solar"], mult: { solar: 1.04 }, slots: 8, land: vScale(1_100_000), lease: vScale(1_400), permitDays: 6, oppose0: 10, rank: 0, desc: "日照充足的平坦遊休地。" },
  { id: "s_hiroshima_field", pref: "hiroshima", name: "芸予の段々畑跡", area: "農地", node: "hinoto", allow: ["solar"], mult: { solar: 1.05 }, slots: 8, land: vScale(1_000_000), lease: vScale(1_300), permitDays: 10, oppose0: 15, rank: 0, desc: "瀬戶內少雨日照多的廢棄梯田。" },
]
export const SITE_BY_ID: Record<string, SiteDef> = Object.fromEntries(SITES.map((s) => [s.id, s]));

export interface BrandDef {
  /** 登記簿 id（co:） */
  entity: string;
  types: UnitType[];
  /** 單價、出力、年劣化、故障率、工期（相對基準 1.00；蓄電另有 rte／壽命循環） */
  capex: number;
  out: number;
  degrade: number;
  fail: number;
  lead: number;
  /** 蓄電的往返效率 */
  rte?: number;
  note: string;
}

export const BRANDS: BrandDef[] = [
  { entity: "co:yoen_solar", types: ["solar"], capex: 1.15, out: 1.1, degrade: 0.004, fail: 0.8, lead: 1.0, note: "高效率單結晶，貴。" },
  { entity: "co:mirai_panel", types: ["solar"], capex: 0.8, out: 0.93, degrade: 0.02, fail: 1.3, lead: 0.8, note: "便宜、劣化快。" },
  { entity: "co:seiten_kogyo", types: ["solar"], capex: 1.0, out: 1.0, degrade: 0.006, fail: 1.0, lead: 1.0, note: "均衡基準。" },
  { entity: "co:souran_wind", types: ["wind"], capex: 1.2, out: 1.12, degrade: 0.005, fail: 1.1, lead: 1.3, note: "大型高風況機，颱風停機門檻高。" },
  { entity: "co:kazamidori_heavy", types: ["wind"], capex: 0.95, out: 1.05, degrade: 0.007, fail: 0.9, lead: 1.0, note: "低風速型。" },
  { entity: "co:volt_cube", types: ["battery"], capex: 0.85, out: 1, degrade: 0, fail: 1.2, lead: 0.8, rte: 0.85, note: "便宜短命。" },
  { entity: "co:suisei_cell", types: ["battery"], capex: 1.3, out: 1, degrade: 0, fail: 0.7, lead: 1.2, rte: 0.92, note: "貴、長壽。" },
  { entity: "co:suisha_koubou", types: ["hydro"], capex: 1.0, out: 1.0, degrade: 0.003, fail: 0.8, lead: 1.5, note: "水車與引水管。" },
  { entity: "co:chimyaku_techno", types: ["geo"], capex: 1.1, out: 1.0, degrade: 0.005, fail: 0.9, lead: 1.4, note: "還原井技術，降低結垢。" },
];
export const BRAND_BY_ENTITY: Record<string, BrandDef> = Object.fromEntries(BRANDS.map((b) => [b.entity, b]));

/** 沒有專屬廠牌的電源（生質）用的標準規格 */
export const STANDARD_BRAND: BrandDef = { entity: "std", types: ["bio"], capex: 1, out: 1, degrade: 0.006, fail: 1, lead: 1, note: "標準規格。" };
/** 蓄電沒指定時的預設廠牌、各電源預設廠牌 */
export const DEFAULT_BRAND: Record<UnitType, string> = {
  solar: "co:seiten_kogyo",
  wind: "co:kazamidori_heavy",
  hydro: "co:suisha_koubou",
  geo: "co:chimyaku_techno",
  bio: "std",
  battery: "co:volt_cube",
};
export const brandOf = (entity: string): BrandDef | undefined => (entity === "std" ? STANDARD_BRAND : BRAND_BY_ENTITY[entity]);

// ───────── PPA 買家（企業一律引用世界登記簿；信用與溢價是本事業專屬欄位） ─────────
export interface BuyerDef {
  entity: string;
  /** 信用等級：A 穩、B 有違約風險 */
  credit: "A" | "B";
  /** 價格溢價（買家願意多付或要折價） */
  premium: number;
  /** 最短合約天數 */
  minTerm: number;
  /** 需要的認證階級 */
  rank: number;
  note: string;
}
export const BUYERS: BuyerDef[] = [
  { entity: "g:hokurei_rail", credit: "A", premium: -0.02, minTerm: 180, rank: 1, note: "私鐵，日間與尖峰用電，穩定。" },
  { entity: "g:minato_rail", credit: "A", premium: -0.02, minTerm: 180, rank: 1, note: "另一家私鐵，價格敏感度低。" },
  { entity: "co:shirasagi_univ", credit: "A", premium: -0.04, minTerm: 120, rank: 1, note: "低價長約但極穩。" },
  { entity: "g:hinata_retail", credit: "B", premium: -0.01, minTerm: 90, rank: 2, note: "小單，在地零售商。" },
  { entity: "g:momiji_hotels", credit: "B", premium: -0.02, minTerm: 120, rank: 2, note: "飯店連鎖，夏冬雙峰。" },
  { entity: "g:ginsei_warehouse", credit: "B", premium: -0.03, minTerm: 180, rank: 2, note: "冷鏈倉庫，夜間基載。" },
  { entity: "g:nanbu_steel", credit: "B", premium: -0.05, minTerm: 180, rank: 2, note: "價格敏感，違約風險中。" },
  { entity: "co:akatsuki_dc", credit: "A", premium: -0.03, minTerm: 240, rank: 3, note: "資料中心，要綠電、要長約。" },
  { entity: "g:tokai_semi", credit: "A", premium: 0.02, minTerm: 240, rank: 3, note: "願意付溢價，要求穩定供電。" },
];
export const BUYER_BY_ENTITY: Record<string, BuyerDef> = Object.fromEntries(BUYERS.map((b) => [b.entity, b]));
