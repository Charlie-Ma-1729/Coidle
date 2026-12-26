// 飯店動態場景的 Preact 外殼：進到事業頁才載入 Pixi；輸入變動時更新場景；點房間顯示房型卡。
import { useEffect, useRef, useState } from "preact/hooks";
import { ROOM_TYPES } from "../../../../shared/src/game/deep/hotelData";
import { roomStatus, type RoomCell, type StageInput } from "./HotelStage.sim";
import type { HotelStage } from "./HotelStage";
import { CameraBar } from "../../ui/camera";
import { hotelCams } from "./cameras";

const STATUS_TEXT = { vacant: "空房", occupied: "住客入住中", reserved: "已預約・尚未入住", leaving: "退房中", closed: "休業中" } as const;

export function HotelStageView({ input }: { input: StageInput }) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<HotelStage | null>(null);
  const latest = useRef(input);
  latest.current = input;
  const [picked, setPicked] = useState<RoomCell | null>(null);

  useEffect(() => {
    let dead = false;
    void import("./HotelStage").then(async ({ HotelStage }) => {
      if (dead || !host.current) return;
      const st = await HotelStage.create(host.current);
      if (dead) return st.destroy();
      stage.current = st;
      st.setInput(latest.current);
    });
    return () => {
      dead = true;
      stage.current?.destroy();
      stage.current = null;
    };
  }, []);

  useEffect(() => {
    stage.current?.setInput(input);
  }, [input]);

  const room = picked ? ROOM_TYPES[picked.type] : null;
  return (
    <div class="stack">
      <CameraBar stage={stage} cams={hotelCams()} />
      <div
        class="st-facmap"
        ref={host}
        style="aspect-ratio:360/226;max-height:560px;min-height:220px;width:100%;cursor:pointer"
        aria-label="飯店剖面圖"
        onClick={(e) => setPicked(stage.current?.cellAtClient(e.clientX, e.clientY) ?? null)}
      />
      <p class="small dim">
        暖黃＝住客入住中、藍＝已預約待入住、暗＝空房、橘＝退房中；房底色線代表房型。點房間看房型資訊。
        {picked && room && (
          <b>
            {" "}
            ▸ {picked.floor + 1} 樓・{room.name.split("（")[0]} #{picked.slot + 1}：{STATUS_TEXT[roomStatus(picked, input)]}，今日標價 ¥{(input.prices[picked.type] ?? 0).toLocaleString("en-US")}
          </b>
        )}
      </p>
    </div>
  );
}
