// 商場位置（階段 7.5）：160 個 JR 站。真實站名是「商場內容不點名真實地點」的例外（見 docs/mall-site.md）。
// 氣候區由縣推得（zones.ts 的 ZONE_OF_PREF）；地價基準由縣地價水準（estate.ts PREF_LAND）× 站分級。
import type { PrefId } from "../geo/prefectures";
import { EXTRA_STATIONS, type AreaId, type BuildKind } from "./stationsExtra";
import type { SiteZoneId } from "./zones";

export type StationType = "biz" | "shop" | "tour" | "res" | "air" | "retro" | "campus";
/** xs＝超小站：幾乎沒有客人，開店多半虧損 */
export type StationTier = "xl" | "l" | "m" | "s" | "xs";
/** 都市圈：tk 首都圈、os 京阪神、ng 名古屋、sp 札幌、sd 仙台、fk 福岡北九州、none 獨立 */
export type MetroId = "tk" | "os" | "ng" | "sp" | "sd" | "fk" | "none";

export interface Station {
  id: string;
  /** 站名（漢字；繁中與日文共用） */
  name: string;
  /** 都道府縣；日本以外的地區用 AreaId */
  pref: PrefId | AreaId;
  /** 擴張地區的站才有：氣候區、座標、需要自建軌道的種類 */
  zone?: SiteZoneId;
  lat?: number;
  lon?: number;
  build?: BuildKind;
  type: StationType;
  tier: StationTier;
  metro: MetroId;
  /** 臨海站：海嘯風險（7.5g） */
  coastal: boolean;
}

export const STATION_TYPE_NAME: Record<StationType, string> = { biz: "商務", shop: "繁華", tour: "觀光", res: "住宅", air: "機場", retro: "老街", campus: "學園" };
export const STATION_TIER_NAME: Record<StationTier, string> = { xl: "特大", l: "大", m: "中", s: "小", xs: "超小" };
export const METRO_NAME: Record<MetroId, string> = { tk: "首都圈", os: "京阪神圈", ng: "名古屋圈", sp: "札幌圈", sd: "仙台圈", fk: "福岡北九州圈", none: "" };

// id|站名|縣|站型|分級|都市圈|臨海(1)
const ROWS = `
tokyo|東京|tokyo|biz|xl|tk|0
shinjuku|新宿|tokyo|shop|xl|tk|0
shibuya|渋谷|tokyo|shop|xl|tk|0
ikebukuro|池袋|tokyo|shop|xl|tk|0
yokohama|横浜|kanagawa|shop|xl|tk|1
nagoya|名古屋|aichi|biz|xl|ng|0
osaka|大阪|osaka|biz|xl|os|1
hakata|博多|fukuoka|shop|xl|fk|0
shinagawa|品川|tokyo|biz|l|tk|1
ueno|上野|tokyo|tour|l|tk|0
akihabara|秋葉原|tokyo|shop|l|tk|0
tachikawa|立川|tokyo|shop|l|tk|0
kawasaki|川崎|kanagawa|res|l|tk|1
omiya|大宮|saitama|res|l|tk|0
chiba|千葉|chiba|res|l|tk|1
sapporo|札幌|hokkaido|shop|l|sp|0
sendai|仙台|miyagi|biz|l|sd|1
niigata|新潟|niigata|res|l|none|1
kanazawa|金澤|ishikawa|tour|l|none|0
shizuoka|静岡|shizuoka|res|l|none|1
kyoto|京都|kyoto|tour|l|os|0
shin-osaka|新大阪|osaka|biz|l|os|0
tennoji|天王寺|osaka|retro|l|os|0
sannomiya|三ノ宮|hyogo|shop|l|os|1
hiroshima|広島|hiroshima|biz|l|none|1
okayama|岡山|okayama|res|l|none|0
kokura|小倉|fukuoka|res|l|fk|1
kumamoto|熊本|kumamoto|res|l|none|0
shin-yokohama|新横浜|kanagawa|biz|l|tk|0
machida|町田|tokyo|shop|l|tk|0
funabashi|船橋|chiba|res|l|tk|1
urawa|浦和|saitama|res|l|tk|0
new-chitose-airport|新千歳空港|hokkaido|air|m|sp|0
hakodate|函館|hokkaido|tour|m|none|1
asahikawa|旭川|hokkaido|res|m|none|0
morioka|盛岡|iwate|res|m|none|0
aomori|青森|aomori|res|m|none|1
akita|秋田|akita|res|m|none|1
fukushima|福島|fukushima|res|m|none|0
shimbashi|新橋|tokyo|biz|m|tk|0
kita-senju|北千住|tokyo|retro|m|tk|0
kichijoji|吉祥寺|tokyo|campus|m|tk|0
kamakura|鎌倉|kanagawa|tour|m|tk|1
odawara|小田原|kanagawa|tour|m|none|1
narita-airport|成田空港|chiba|air|m|tk|0
utsunomiya|宇都宮|tochigi|res|m|none|0
mito|水戸|ibaraki|res|m|none|0
nagano|長野|nagano|tour|m|none|0
toyama|富山|toyama|res|m|none|1
matsumoto|松本|nagano|tour|m|none|0
hamamatsu|浜松|shizuoka|res|m|none|1
gifu|岐阜|gifu|res|m|ng|0
atami|熱海|shizuoka|tour|m|none|1
kobe|神戸|hyogo|shop|m|os|1
kyobashi|京橋|osaka|retro|m|os|0
nara|奈良|nara|tour|m|os|0
himeji|姫路|hyogo|tour|m|none|1
kansai-airport|関西空港|osaka|air|m|os|1
kurashiki|倉敷|okayama|tour|m|none|0
takamatsu|高松|kagawa|res|m|none|1
matsuyama|松山|ehime|res|m|none|0
nagasaki|長崎|nagasaki|tour|m|none|1
oita|大分|oita|res|m|none|1
kagoshima-chuo|鹿児島中央|kagoshima|res|m|none|1
kashiwa|柏|chiba|res|m|tk|0
matsudo|松戸|chiba|res|m|tk|0
tsudanuma|津田沼|chiba|res|m|tk|0
kamata|蒲田|tokyo|retro|m|tk|0
ebisu|恵比寿|tokyo|shop|m|tk|0
meguro|目黒|tokyo|biz|m|tk|0
takadanobaba|高田馬場|tokyo|campus|m|tk|0
nakano|中野|tokyo|shop|m|tk|0
kokubunji|国分寺|tokyo|campus|m|tk|0
hachioji|八王子|tokyo|res|m|tk|0
fujisawa|藤沢|kanagawa|res|m|tk|1
kawagoe|川越|saitama|tour|m|tk|0
takasaki|高崎|gunma|res|m|none|0
kofu|甲府|yamanashi|tour|m|none|0
koriyama|郡山|fukushima|res|m|none|0
hachinohe|八戸|aomori|res|m|none|1
nagaoka|長岡|niigata|res|m|none|0
karuizawa|軽井沢|nagano|tour|m|none|0
toyohashi|豊橋|aichi|res|m|none|1
okazaki|岡崎|aichi|res|m|ng|0
kanayama|金山|aichi|biz|m|ng|0
yokkaichi|四日市|mie|res|m|none|1
kusatsu|草津|shiga|res|m|os|0
nishinomiya|西宮|hyogo|res|m|os|1
amagasaki|尼崎|hyogo|res|m|os|1
akashi|明石|hyogo|tour|m|os|1
saga-arashiyama|嵯峨嵐山|kyoto|tour|m|os|0
fukuyama|福山|hiroshima|res|m|none|1
shimonoseki|下関|yamaguchi|res|m|none|1
tokushima|徳島|tokushima|res|m|none|0
miyazaki|宮崎|miyazaki|res|m|none|0
kurume|久留米|fukuoka|res|m|fk|0
otaru|小樽|hokkaido|tour|s|sp|1
kushiro|釧路|hokkaido|res|s|none|1
yamagata|山形|yamagata|res|s|none|0
uguisudani|鶯谷|tokyo|retro|s|tk|0
akabane|赤羽|tokyo|retro|s|tk|0
nikko|日光|tochigi|tour|s|none|0
maebashi|前橋|gunma|res|s|none|0
fukui|福井|fukui|res|s|none|0
takayama|高山|gifu|tour|s|none|0
echigo-yuzawa|越後湯沢|niigata|tour|s|none|0
tsu|津|mie|res|s|none|1
ise-shi|伊勢市|mie|tour|s|none|0
shin-imamiya|新今宮|osaka|retro|s|os|0
tsuruhashi|鶴橋|osaka|retro|s|os|0
wakayama|和歌山|wakayama|res|s|none|1
tottori|鳥取|tottori|res|s|none|0
matsue|松江|shimane|tour|s|none|0
kochi|高知|kochi|res|s|none|1
shin-yamaguchi|新山口|yamaguchi|res|s|none|0
saga|佐賀|saga|res|s|none|0
tomakomai|苫小牧|hokkaido|res|s|sp|1
obihiro|帯広|hokkaido|res|s|none|0
kitami|北見|hokkaido|res|s|none|0
wakkanai|稚内|hokkaido|tour|s|none|1
abashiri|網走|hokkaido|tour|s|none|1
furano|富良野|hokkaido|tour|s|none|0
noboribetsu|登別|hokkaido|tour|s|none|1
ichinoseki|一ノ関|iwate|res|s|none|0
matsushima-kaigan|松島海岸|miyagi|tour|s|sd|1
hirosaki|弘前|aomori|tour|s|none|0
aizu-wakamatsu|会津若松|fukushima|tour|s|none|0
sakata|酒田|yamagata|res|s|none|1
tsuchiura|土浦|ibaraki|res|s|none|0
oyama|小山|tochigi|res|s|none|0
tateyama|館山|chiba|tour|s|none|1
joetsu-myoko|上越妙高|niigata|res|s|none|0
tsuruga|敦賀|fukui|tour|s|none|1
kami-suwa|上諏訪|nagano|tour|s|none|0
nanao|七尾|ishikawa|tour|s|none|1
mishima|三島|shizuoka|res|s|none|0
numazu|沼津|shizuoka|res|s|none|1
tajimi|多治見|gifu|res|s|ng|0
ogaki|大垣|gifu|res|s|ng|0
owari-ichinomiya|尾張一宮|aichi|res|s|ng|0
otsu|大津|shiga|res|s|os|0
nagahama|長浜|shiga|tour|s|none|0
uji|宇治|kyoto|tour|s|os|0
fukuchiyama|福知山|kyoto|res|s|none|0
shingu|新宮|wakayama|tour|s|none|1
shirahama|白浜|wakayama|tour|s|none|1
miyajimaguchi|宮島口|hiroshima|tour|s|none|1
kure|呉|hiroshima|res|s|none|1
yonago|米子|tottori|res|s|none|0
imabari|今治|ehime|res|s|none|1
iwakuni|岩国|yamaguchi|tour|s|none|1
tsuyama|津山|okayama|res|s|none|0
moji-ko|門司港|fukuoka|tour|s|fk|1
sasebo|佐世保|nagasaki|res|s|none|1
beppu|別府|oita|tour|s|none|1
yufuin|由布院|oita|tour|s|none|0
karatsu|唐津|saga|res|s|none|1
takeo-onsen|武雄温泉|saga|tour|s|none|0
ibusuki|指宿|kagoshima|tour|s|none|1
miyazaki-airport|宮崎空港|miyazaki|air|s|none|0
`;

/** 原本的 160 站（客流正規化的基準，不受擴張影響） */
export const BASE_STATIONS: Station[] = ROWS.trim()
  .split("\n")
  .map((line) => {
    const [id, name, pref, type, tier, metro, coast] = line.split("|");
    return { id: id!, name: name!, pref: pref as PrefId, type: type as StationType, tier: tier as StationTier, metro: metro as MetroId, coastal: coast === "1" };
  });

export const STATIONS: Station[] = [...BASE_STATIONS, ...EXTRA_STATIONS];
export const STATION_BY_ID: Record<string, Station> = Object.fromEntries(STATIONS.map((s) => [s.id, s]));
export const stationById = (id?: string): Station | undefined => (id ? STATION_BY_ID[id] : undefined);
