import { describe, expect, it } from "vitest";
import { STAFF_CLIENT, acceptStaffOffer, staffClientsDaily, staffFill, staffingDay, type StaffingState } from "@coidle/shared";

const v = (): StaffingState => ({ since: 0, workers: 10, classes: 0, xp: { dispatch: 0, training: 0 }, hist: [], log: [], profit: 0 }) as unknown as StaffingState;

describe("派遣客戶契約", () => {
  it("舊事業自動補契約；閒置的人賺得比派出去的少", () => {
    const a = v();
    staffClientsDaily(a, 1, 7, 8);
    expect(a.contracts).toHaveLength(1);
    const placed = staffingDay(a, 1, 8).revenue;
    a.contracts = [];
    expect(staffingDay(a, 1, 8).revenue).toBeLessThan(placed);
  });
  it("邀約要有閒置人手才能接；接了占用人手", () => {
    const a = v();
    a.contracts = [];
    a.offers = [{ id: 9, client: "x", heads: 20, rate: 1.1, until: 100 }, { id: 10, client: "y", heads: 4, rate: 1.1, until: 100 }];
    expect(acceptStaffOffer(a, 9, 1)).toMatch(/人手/);
    expect(acceptStaffOffer(a, 10, 1)).toBeNull();
    expect(staffFill(a).idle).toBe(6);
    expect(a.contracts[0]!.until).toBe(1 + STAFF_CLIENT.days);
  });
});
