// 封存：目前全遊戲沒有聲音，這個檔沒有任何地方 import。
// 之後要做聲音時拿出來用（瀏覽器要玩家點過畫面後才能出聲，開關預設關）。
// 原本在賽馬轉播（screens/keiba/Broadcast.tsx）的用法：
//   const ac = new AudioContext();               // 第一次開聲音時建立一次
//   進閘階段（phase === "load" 且 t >= LOAD_FIRST - LOAD_WALK）每場呼叫一次 fanfare(ac)
//   比賽中（phase === "race" 且 raceT > 0.5）每次重畫呼叫 hoof(ac)

/** 進閘時的號角（原創） */
export function fanfare(ac: AudioContext): void {
  [392, 523, 659, 523, 784, 659, 784, 1047].forEach((f, i) => {
    const o = ac.createOscillator();
    const g = ac.createGain();
    const at = ac.currentTime + i * 0.22;
    o.type = "sawtooth";
    o.frequency.value = f;
    g.gain.setValueAtTime(0.07, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + (i === 7 ? 0.9 : 0.2));
    o.connect(g).connect(ac.destination);
    o.start(at);
    o.stop(at + 1);
  });
}
/** 一聲蹄聲；比賽中每次重畫呼叫一次 */
export function hoof(ac: AudioContext): void {
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = "triangle";
  o.frequency.value = 70 + Math.random() * 50;
  g.gain.setValueAtTime(0.09, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.07);
  o.connect(g).connect(ac.destination);
  o.start();
  o.stop(ac.currentTime + 0.08);
}
