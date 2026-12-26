// 樺太、沖繩、台灣、南洋與離島的車站（docs/map-expansion.md）。
// build：沒有軌道、要集團自建的站（rail＝鐵路或輕軌都可以蓋；lrt＝只能輕軌）。這些清單是預製好的，不能自由選點。
import type { Station, StationType, StationTier } from "./stations";
import type { SiteZoneId } from "./zones";
import { GEO_PREF_BY_ID, type PrefId } from "../geo/prefectures";

export type AreaId = "karafuto" | "taiwan" | "nanyo";
export const AREA_NAME: Record<AreaId, string> = { karafuto: "樺太", taiwan: "台灣", nanyo: "南洋諸島" };

// id|站名|地區（縣 id 或 AreaId）|站型|分級|氣候區|緯度|經度|臨海|自建（空＝已有軌道）
const ROWS = `
naha-airport|那覇空港|okinawa|air|m|ok|26.206|127.652|1|
kencho-mae|県庁前|okinawa|biz|m|ok|26.214|127.680|1|
makishi|牧志|okinawa|tour|m|ok|26.216|127.692|0|
omoromachi|おもろまち|okinawa|shop|m|ok|26.224|127.698|0|
shuri|首里|okinawa|tour|s|ok|26.219|127.726|0|
tedako-uranishi|てだこ浦西|okinawa|res|s|ok|26.243|127.743|0|
nago|名護|okinawa|tour|s|ok|26.591|127.977|1|rail
okinawa-city|沖縄市|okinawa|shop|s|ok|26.334|127.805|0|rail
chatan|北谷|okinawa|shop|s|ok|26.316|127.758|1|rail
ishigaki|石垣|okinawa|tour|xs|ok|24.340|124.156|1|lrt
miyako|宮古|okinawa|tour|xs|ok|24.806|125.281|1|lrt
toyohara|豊原|karafuto|shop|m|kf|46.959|142.738|0|
maoka|真岡|karafuto|retro|s|kf|47.041|142.043|1|
ochiai|落合|karafuto|res|s|kf|47.325|142.798|0|
shisuka|敷香|karafuto|res|xs|kf|49.222|143.110|1|
shirutoru|知取|karafuto|res|xs|kf|48.632|142.800|1|
nogliki|ノグリキ|karafuto|res|xs|kf|51.799|143.140|0|
otomari|大泊|karafuto|retro|s|kf|46.633|142.779|1|rail
esutoru|恵須取|karafuto|res|xs|kf|49.082|142.033|1|rail
ako|亜港|karafuto|res|xs|kf|50.900|142.160|1|rail
honto|本斗|karafuto|retro|xs|kf|46.677|141.863|1|lrt
rutaka|留多加|karafuto|res|xs|kf|46.764|142.516|1|lrt
oha|オハ|karafuto|res|xs|kf|53.574|142.948|0|lrt
taipei|台北|taiwan|biz|l|tn|25.048|121.517|0|
banqiao|板橋|taiwan|res|l|tn|25.014|121.464|0|
taichung|台中|taiwan|shop|l|tn|24.137|120.687|0|
kaohsiung|高雄|taiwan|shop|l|ts|22.639|120.302|1|
ximen|西門|taiwan|shop|m|tn|25.042|121.508|0|
shizhengfu|市政府|taiwan|biz|m|tn|25.041|121.566|0|
tamsui|淡水|taiwan|tour|m|tn|25.168|121.446|1|
taoyuan-airport|桃園機場|taiwan|air|m|tn|25.077|121.232|0|
zhongli|中壢|taiwan|res|m|tn|24.953|121.226|0|
hsinchu|新竹|taiwan|biz|m|tn|24.802|120.972|0|
tainan|台南|taiwan|retro|m|ts|22.997|120.213|0|
zuoying|左營|taiwan|res|m|ts|22.687|120.308|0|
keelung|基隆|taiwan|retro|s|tn|25.132|121.739|1|
yilan|宜蘭|taiwan|tour|s|tn|24.755|121.758|0|
chiayi|嘉義|taiwan|res|s|ts|23.479|120.441|0|
pingtung|屏東|taiwan|res|s|ts|22.669|120.486|0|
hualien|花蓮|taiwan|tour|s|tn|23.993|121.601|1|
taitung|台東|taiwan|tour|s|ts|22.794|121.123|1|
jingtong|菁桐|taiwan|retro|xs|tn|25.024|121.724|0|
neiwan|內灣|taiwan|retro|xs|tn|24.705|121.182|0|
checheng|車埕|taiwan|tour|xs|tn|23.833|120.866|0|
haiduan|海端|taiwan|res|xs|ts|23.103|121.177|0|
puli|埔里|taiwan|tour|s|tn|23.966|120.969|0|rail
hengchun|恆春|taiwan|tour|s|ts|22.004|120.744|1|rail
nantou|南投|taiwan|res|s|tn|23.916|120.685|0|rail
garapan|彩帆|nanyo|tour|s|ny|15.207|145.720|1|lrt
tinian|天仁央|nanyo|tour|xs|ny|14.968|145.622|1|lrt
rota|ロタ|nanyo|res|xs|ny|14.140|145.146|1|lrt
akashi_guam|大宮島明石|nanyo|tour|s|ny|13.475|144.750|1|lrt
ryotsu|両津|niigata|retro|xs|hs|38.079|138.433|1|lrt
izuhara|厳原|nagasaki|retro|xs|ky|34.202|129.287|1|lrt
gonoura|郷ノ浦|nagasaki|res|xs|ky|33.749|129.691|1|lrt
fukue|福江|nagasaki|tour|xs|ky|32.696|128.841|1|lrt
naze|名瀬|kagoshima|shop|xs|ok|28.377|129.494|1|lrt
nishinoomote|西之表|kagoshima|res|xs|ky|30.732|130.997|1|lrt
saigo|西郷|shimane|res|xs|cs|36.203|133.335|1|lrt
sumoto|洲本|hyogo|tour|xs|ks|34.343|134.895|1|lrt
hachijo|八丈島|tokyo|tour|xs|kt|33.113|139.790|1|lrt
oshima|伊豆大島|tokyo|tour|xs|kt|34.750|139.357|1|lrt
yakushima|屋久島|kagoshima|tour|xs|ky|30.427|130.573|1|lrt
tokunoshima|徳之島|kagoshima|res|xs|ok|27.728|128.998|1|lrt
kumejima|久米島|okinawa|tour|xs|ok|26.340|126.805|1|lrt
yonaguni|与那国|okinawa|tour|xs|ok|24.468|122.999|1|lrt
rishiri|利尻|hokkaido|tour|xs|hk|45.244|141.230|1|lrt
chichijima|父島|tokyo|tour|xs|ny|27.094|142.192|1|lrt
hahajima|母島|tokyo|res|xs|ny|26.640|142.160|1|lrt
iwoto|硫黄島|tokyo|res|xs|ny|24.784|141.323|1|lrt
wajima|輪島|ishikawa|retro|xs|hs|37.391|136.899|1|rail
esashi|江差|hokkaido|retro|xs|hk|41.869|140.127|1|rail
towada|十和田|aomori|res|xs|th|40.612|141.206|0|rail
oma|大間|aomori|tour|xs|th|41.527|140.907|1|lrt
`;

export type BuildKind = "rail" | "lrt";

export const EXTRA_STATIONS: Station[] = ROWS.trim()
  .split("\n")
  .map((row) => {
    const [id, name, pref, type, tier, zone, lat, lon, coast, build] = row.split("|");
    return {
      id: id!,
      name: name!,
      pref: pref as Station["pref"],
      type: type as StationType,
      tier: tier as StationTier,
      metro: "none" as const,
      coastal: coast === "1",
      zone: zone as SiteZoneId,
      lat: Number(lat),
      lon: Number(lon),
      ...(build ? { build: build as BuildKind } : {}),
    };
  });

/** 地區名（縣名或擴張地區名） */
export const placeName = (pref: string): string => GEO_PREF_BY_ID[pref as PrefId]?.short ?? AREA_NAME[pref as AreaId] ?? "";
