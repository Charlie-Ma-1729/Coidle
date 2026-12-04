import { describe, expect, it } from "vitest";
import { ROUTE_BY_ID, ZONE_BY_ID, zonePinName } from "../../shared/src/game/deep/logisticsData";
import { routeUnlocked } from "../../shared/src/game/deep/logisticsSim";
import { newLogistics } from "./sim/deep/logistics";

describe("物流起步區跟著商場位置", () => {
  it("近畿（或沒位置）＝舊的起步線", () => {
    const st = newLogistics();
    expect(st.region).toBe("kinki");
    expect(st.hq).toBeUndefined();
    expect(Object.keys(st.routes).sort()).toEqual(["rk_bay", "rk_osaka"]);
  });
  it("關東起步：總部在關東，起步線是關東開線費最低的兩條，近畿線要另設營業所", () => {
    const st = newLogistics("kanto");
    expect(st.region).toBe("kanto");
    expect(st.bases).toEqual(["kanto"]);
    const ids = Object.keys(st.routes);
    expect(ids).toHaveLength(2);
    for (const id of ids) expect(ROUTE_BY_ID[id]!.group).toBe("kanto");
    expect(routeUnlocked(st, ROUTE_BY_ID.r_city!)).toBe(true);
    expect(routeUnlocked(st, ROUTE_BY_ID.rk_osaka!)).toBe(false);
    expect(routeUnlocked(st, ROUTE_BY_ID.r_osaka!)).toBe(true); // 幹線大家都能跑
  });
  it("地圖圖釘：總部標在實際的地方，其他地方是營業所", () => {
    expect(zonePinName(ZONE_BY_ID.kinki!, undefined)).toBe("近畿總部");
    expect(zonePinName(ZONE_BY_ID.kanto!, "kanto")).toBe("關東總部");
    expect(zonePinName(ZONE_BY_ID.kinki!, "kanto")).toBe("大阪營業所");
  });
  it("中國・四國起步借近畿線", () => {
    const st = newLogistics("chugoku");
    expect(st.region).toBe("chugoku");
    expect(routeUnlocked(st, ROUTE_BY_ID.rk_osaka!)).toBe(true);
  });
});
