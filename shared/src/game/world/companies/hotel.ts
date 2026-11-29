// hotel 新增的虛構企業（co:）。規則見 docs/fiction-world.md：每家至少一條 kin 連到現有登記項、名稱全世界唯一。
// 這個檔案歸「hotel」那個子對話所有；entities.ts 會自動併入，並由 entities.test.ts 的 validateRegistry 檢查。
// 這裡是各溫泉地的「同地區競爭旅館」（roles: rivalHotel）；飯店事業的選址地圖與 compset 用 deep/hotelGeo.ts 的 SITE_RIVALS 對照。
import type { WorldEntity } from "../entities";

const rival = (id: string, name: string, blurb: string, hq: string, branch = false): WorldEntity => ({
  id: `co:${id}`,
  kind: "company",
  name,
  blurb,
  sector: "溫泉旅館",
  hq,
  sites: [hq],
  kin: [{ rel: branch ? "subsidiaryOf" : "rivalOf", to: "g:momiji_hotels" }],
  roles: ["rivalHotel"],
});

export const HOTEL_COMPANIES: WorldEntity[] = [
  rival("hiiragitei", "柊亭", "有馬的老舖，金泉與會席料理的口碑店。", "hyogo"),
  rival("rokko_miharashi", "六甲見晴荘", "能眺望市街夜景的中型旅館，女子旅很多。", "hyogo"),
  rival("ginsen_shiori", "銀泉の宿 しおり", "主打銀泉與小而精緻的客房。", "hyogo"),
  rival("momiji_arima", "紅葉ホテルズ有馬館", "紅葉ホテルズ在有馬的分館，團體與商務都收。", "hyogo", true),
  rival("yanagiyu", "柳湯荘", "城崎外湯巡遊的老旅館，冬天的蟹料理是招牌。", "hyogo"),
  rival("kawabatatei", "円山川 川端亭", "面河的旅館，浴衣散步的客人最愛。", "hyogo"),
  rival("tajima_kani", "但馬の蟹御殿", "只在冬季客滿的蟹料理旅館，夏天很安靜。", "hyogo"),
  rival("shiosai", "潮騒荘", "白濱的海景旅館，暑假一房難求。", "wakayama"),
  rival("shirasuna", "白砂亭", "靠海水浴場的家族旅館。", "wakayama"),
  rival("misaki_tomoshibi", "岬の灯", "岬角上的小旅館，夕陽與露天風呂有名。", "wakayama"),
  rival("takimi", "瀧見荘", "箱根的老牌旅館，連假時總是客滿。", "kanagawa"),
  rival("kiri_no_hi", "霧の灯", "山間的小型旅館，情侶與訪日客偏多。", "kanagawa"),
  rival("sugi_no_sato", "杉の里", "杉林環繞的靜養型旅館。", "kanagawa"),
  rival("momiji_hakone", "紅葉ホテルズ箱根館", "紅葉ホテルズ在箱根的分館，交通方便。", "kanagawa", true),
  rival("shirane_yumori", "白根の湯 湯守庵", "草津強酸性泉的老湯守，療養客的老地方。", "gunma"),
  rival("yukige", "雪解荘", "湯畑旁的旅館，冬季滑雪客多。", "gunma"),
  rival("momiji_kusatsu", "紅葉ホテルズ草津館", "紅葉ホテルズ在草津的分館。", "gunma", true),
  rival("onizan", "鬼山荘", "別府地獄巡遊旁的大型旅館，團客多。", "oita"),
  rival("yukemuri", "湯けむり亭", "蒸氣與溫泉料理並重的中型旅館。", "oita"),
  rival("momiji_beppu", "紅葉ホテルズ別府館", "紅葉ホテルズ在別府的分館。", "oita", true),
  rival("seiryu_so", "清流荘", "下呂溫泉街的美肌泉旅館，週末客多。", "gifu"),
  rival("yuragi", "美肌の里 ゆらぎ", "主打女子旅與甜點的小旅館。", "gifu"),
  rival("tsuru_no_yu", "渓谷ホテル 鶴の湯", "鬼怒川的大型團客旅館。", "tochigi"),
  rival("danran", "団欒荘", "家族與銀髮團客的老旅館。", "tochigi"),
  rival("komorebi", "由布見の宿 こもれび", "田園小街裡的藝術旅館，單價高房間少。", "oita"),
  rival("komichi_iroha", "小径の宿 いろは", "女子旅喜愛的小旅館。", "oita"),
  rival("yunosawa", "湯の沢荘", "登別地獄谷旁的旅館，訪日客與冬雪是主場。", "hokkaido"),
  rival("kumazasa", "熊笹亭", "家族與團體客多的大型旅館。", "hokkaido"),
];
