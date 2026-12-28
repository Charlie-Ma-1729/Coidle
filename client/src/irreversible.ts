import { SPECIALTY_NAME, type Command, type PublicMallState } from "@coidle/shared";

/** 送出後改不回來、或拿不回已付的錢的指令：送出前要玩家確認。畫面上已經自己確認過的指令不列在這裡。 */
export interface Confirm {
  message: string;
  ok: string;
  danger?: boolean;
}

const c = (message: string, ok = "確定", danger = false): Confirm => ({ message, ok, danger });

type Args = Record<string, unknown>;
const spec = (a: unknown) => (SPECIALTY_NAME as Record<string, string>)[String(a)] ?? "";

/** 存檔裡只有名冊編號；名字在名冊（很大、不進主程式），由藝人畫面載入時交進來 */
let rosterName: (id: string) => string | undefined = () => undefined;
export const setTalentNames = (fn: typeof rosterName): void => {
  rosterName = fn;
};
/** 藝人／團體的名字（找不到就空白） */
function talentName(id: unknown): string {
  const name = typeof id === "string" ? rosterName(id) : undefined;
  return name ? `「${name}」` : "";
}

/** 深度事業的動作 */
function ventureActConfirm(s: PublicMallState | null, vkey: string, action: string, a: Args): Confirm | null {
  if (vkey.startsWith("baseball") || vkey.startsWith("soccer")) {
    if (action === "join") return c(`用「${String(a.name)}」這個名字${vkey.startsWith("baseball") ? "收購這支球團" : "成立俱樂部"}？\n費用立刻扣款，一個集團每項運動只能有一支。`, "確定");
    if (action === "release") return c("和這名選手解約？\n要付違約金，之後別隊可以簽走。", "解約", true);
    if (action === "post") return c("用入札制度讓這名選手赴海外？\n收讓渡金，人不會回來。", "送出", true);
    if (action === "stadium") return c(a.to === "own" ? "蓋自有球場？\n費用立刻扣款，蓋了不能拆。" : "爭取球場指定管理權？\n之後每年要付管理費。", "確定");
    if (action === "naming") return c("賣球場冠名權 3 季？\n有贊助收入，但球迷會有點不滿（人氣下降）。", "簽約");
    if (action === "offer") return c("送出這份轉隊出價？\n對方接受就立刻扣款。", "送出");
    return null;
  }
  switch (action) {
    case "setSpecialty":
      return c(`專攻領域選「${spec(a.area)}」？\n有簽約藝人之後就不能改了。`, "就選它");
    case "openSecond":
      return c(`開第二專攻「${spec(a.area)}」？\n費用立刻扣款，開了就不能收掉；多角化要付管理費、專精也會分散。`, "開第二專攻");
    case "sign":
      return a.leadId !== undefined
        ? c("簽下這份廣告合約？\n簽了就要照曝光保證履行。", "簽約")
        : c("送出這個簽約條件？\n對方答應就立刻付簽約金，之後解約要付違約金。", "送出");
    case "release":
      return c(`和藝人${talentName(a.id)}解約？\n要付違約金，解約後找不回來。`, "解約", true);
    case "graduate":
      return c(`讓${talentName(a.id) || "這位藝人"}畢業？\n畢業後就離開事務所，不能反悔。`, "畢業");
    case "disbandGroup":
      return c(`解散團體${talentName(a.id)}？\n累積的默契會歸零。`, "解散", true);
    case "cancelJob":
      return c("取消這個案子？\n做到一半的進度不算，藝人士氣下降。", "取消案子", true);
    case "declineOffer":
      return c("婉拒這個邀約？\n婉拒後邀約就消失。", "婉拒");
    case "makeFilm":
      return c("開拍自製電影？\n製作費立刻扣款，拍攝期間主演不能接別的案子，開拍後不能取消。", "開拍");
    case "bookVenue":
      return c("排進商場場地演出？\n排了就不能取消。", "排定");
    case "sell":
      return c("收掉／降級這項設備？\n只退一部分金額，要再建得重新付全額。", "確定收掉", true);
    case "sellFacility":
      return c("賣掉這間設施？\n只拿回一部分金額。", "賣掉", true);
    case "demolish":
      return c("拆除這棟大樓？\n只退回一小部分造價。", "拆除", true);
    case "sellLot":
      return c("賣掉這塊土地？\n照目前地價成交，不能買回同一塊。", "賣地", true);
    case "buyMallLand":
      return c("買下商場用地？\n款項立刻扣，賣回時照當時地價。", "買下");
    case "sellMallLand":
      return c("賣回商場用地？\n照目前地價成交。", "賣回", true);
    case "cancelBuild":
      return c("中止這項工程？\n只退一部分工程款。", "中止", true);
    case "closeOutlet":
      return c("關掉這間分店？\n開店花的錢拿不回來。", "關店", true);
    case "retireBrand":
      return c("停掉這個品牌？\n配方、品質與知名度全部作廢。", "停掉", true);
    case "cancelContract":
      return c("解除這份契約？", "解約", true);
    case "terminate":
      return c("撤下這份廣告合約？\n撤檔後拿不回來，可能要賠償。", "撤檔", true);
    case "decline":
      return c("婉拒這個案子？\n婉拒後就消失。", "婉拒");
    case "renew":
      return a.mode === "release" ? c("不續約、把版位讓出來？\n之後不保證拿得回這個客戶。", "不續") : null;
    case "upgrade":
      return c("升級？\n升級後不能退回。", "升級");
    case "stageUp":
      return c("送出升格申請？\n送出後不能撤回。", "送出");
    case "abandon":
      return c("放棄這個研發專案？\n已投入的成本不退。", "放棄", true);
    case "permit":
      return c("送出許可申請？\n申請費用不退。", "送出");
    case "siteApply":
      return c("送出開發申請？\n申請費用不退。", "送出");
    case "ppaSign":
      return c("簽長期購電契約（PPA）？\n契約期間價格固定，不能提前解除。", "簽約");
    case "certSell":
      return c("賣出全部憑證？", "賣出");
    case "certRetire":
      return c("註銷全部憑證？\n註銷後不能再賣。", "註銷", true);
    case "hedgeClose":
      return c("平倉？\n照目前價格結算。", "平倉");
    case "chooseSite":
      return c("換到這個溫泉地？\n可能要付進入成本，開張後就不能再換。", "換過去");
    case "drillAt":
      return c("開始掘削？\n掘削費不退，結果不保證。", "掘削");
    case "leaseSpring":
      return c("租下這口源泉？\n租金會持續支付。", "租下");
    case "contract":
      if (a.op === "sign") return c("簽這份長約？\n約期內要照約出車，提前終止會影響信用。", "簽約");
      if (a.op === "cut") return c("終止這份長約？", "終止", true);
      return null;
    case "base":
      return a.close ? c("關閉這個營業所？\n再開要重新付費用。", "關閉", true) : null;
    default:
      return null;
  }
}

export function confirmFor(cmd: Command, s: PublicMallState | null): Confirm | null {
  switch (cmd.type) {
    case "ventureAct":
      return ventureActConfirm(s, cmd.kind, cmd.action, (cmd.args ?? {}) as Args);
    case "ventureOps": {
      const have = (s?.ventures as Record<string, { assets?: Record<string, number> }> | undefined)?.[cmd.kind]?.assets ?? {};
      const down = Object.entries(cmd.assets ?? {}).some(([id, n]) => n < (have[id] ?? 0));
      return down ? c("賣掉部分設備？\n只拿回一部分金額，要再買得付全額。", "賣掉", true) : null;
    }
    case "foundGroup":
      return c(`設立集團「${cmd.name}」？\n設立費立刻扣款，設立後不能撤銷。`, "設立集團");
    case "upgradeGroupFunds":
      return c("改成資金分配制？\n改了之後不能改回來。", "改用");
    case "reviewChoice":
      return cmd.choice === "withdraw" ? c("撤退這個事業？\n事業會收掉，資產依回收價值併回集團庫，不能復原。", "撤退", true) : c("採用改善計畫？\n顧問費立刻扣款。", "採用");
    case "cancelBuild":
      return c("取消這項工程？\n已付的款項不一定全額退回。", "取消工程", true);
    case "clearLegacy":
      return c("清掉舊裝潢？\n清掉後，同業態重開就沒有折扣了。", "清掉", true);
    case "cancelContract":
      return c("解除供應商契約？\n提前解約可能有違約金。", "解約", true);
    case "cancelPromo":
      return c("取消這個活動？", "取消活動", true);
    case "cancelTech":
      return c("取消這項科技研發？\n只退一部分費用，進度作廢。", "取消研發", true);
    case "cancelRnd":
      return c("取消這項研發？\n只退一部分費用，進度作廢。", "取消研發", true);
    case "discardDish":
      return c("丟掉這道菜？\n丟掉就找不回來。", "丟掉", true);
    case "declineTenant":
      return c("婉拒這位承租人？\n婉拒後就不會再來。", "婉拒");
    case "declineFacilityOffer":
      return c("婉拒這個營運商？\n婉拒後這份報價就消失。", "婉拒");
    case "resolveRenewal":
      return cmd.action === "release" ? c("不續約？\n租約到期後承租人就離開。", "不續約", true) : null;
    default:
      return null;
  }
}
