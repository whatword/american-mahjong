// 牌桌正中央的發牌機 (three.js)：小小一台，托盤剛好裝得下一顆麻將牌。
// 輪到哪位玩家，砲口就轉向那位；發牌、摸牌時把牌彈出去 (牌從砲口飛出，接 table3d.js 的飛牌動畫)。
import {
  WebGLRenderer, Scene, OrthographicCamera, Group, Mesh, MeshStandardMaterial, MeshBasicMaterial, ExtrudeGeometry, Shape,
  PlaneGeometry, CanvasTexture, AmbientLight, DirectionalLight, HemisphereLight,
} from './vendor/three.min.js';

const DPR = () => Math.min(window.devicePixelRatio || 1, 2);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const easeOut = (t) => 1 - (1 - t) ** 3;
// 牌 (含牌圖) 在機器裡的大小：寬 TW、高 TH (像素)，高的那邊沿著砲管
export const TW = 30, TH = 40;
const TRAY_X0 = -2, TRAY_X1 = 48, TRAY_HW = 20; // 托盤範圍 (砲管朝 +x)
const TILE_X = 22; // 牌在托盤裡的中心
const LEAD = 100; // 呼叫發牌到牌離手 (ms)
const ROT = 320; // 轉向下一位玩家要多久 (ms)，發牌時每家之間要留這段時間
const BASE_R = 26;
export const DEALER_REACH = 56; // 機器離中心最遠的地方 (給版面留空間)

function box(x0, y0, x1, y1, r, depth, bevel = 0) {
  const s = new Shape();
  s.moveTo(x0 + r, y0); s.lineTo(x1 - r, y0); s.quadraticCurveTo(x1, y0, x1, y0 + r);
  s.lineTo(x1, y1 - r); s.quadraticCurveTo(x1, y1, x1 - r, y1);
  s.lineTo(x0 + r, y1); s.quadraticCurveTo(x0, y1, x0, y1 - r);
  s.lineTo(x0, y0 + r); s.quadraticCurveTo(x0, y0, x0 + r, y0);
  return new ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 8 });
}
function disc(r, depth, bevel) {
  const s = new Shape();
  s.absarc(0, 0, r - bevel, 0, Math.PI * 2, false);
  return new ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 32 });
}

export function createDealer(host) {
  const canvas = document.createElement('canvas');
  canvas.className = 'dealer3d';
  host.appendChild(canvas);
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);
  const scene = new Scene();
  scene.add(new HemisphereLight(0xffffff, 0x556070, 1.4));
  scene.add(new AmbientLight(0xffffff, 0.25));
  const light = new DirectionalLight(0xffffff, 2.4);
  light.position.set(-250, 300, 400);
  scene.add(light);
  const cam = new OrthographicCamera(-1, 1, 1, -1, 1, 2000);
  cam.position.set(0, 0, 1000);
  const metal = new MeshStandardMaterial({ color: 0x3b414a, roughness: 0.4, metalness: 0.5 });
  const dark = new MeshStandardMaterial({ color: 0x1b1e23, roughness: 0.7, metalness: 0.2 });
  const gold = new MeshStandardMaterial({ color: 0xe0b040, roughness: 0.3, metalness: 0.7 });
  const cream = new MeshStandardMaterial({ color: 0xf1e9d2, roughness: 0.45, metalness: 0 });
  const back = new MeshBasicMaterial({ color: 0x1f9a62 });
  const sc = document.createElement('canvas');
  sc.width = sc.height = 64;
  const sg = sc.getContext('2d');
  const rg = sg.createRadialGradient(32, 32, 2, 32, 32, 32);
  rg.addColorStop(0, 'rgba(0,0,0,0.6)');
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  sg.fillStyle = rg;
  sg.fillRect(0, 0, 64, 64);
  const shadowTex = new CanvasTexture(sc);
  const shadowMat = new MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.85, depthWrite: false });

  let geos = [], group = null, tray = null, tile = null, lastKey = '';
  let cur = -Math.PI / 2, tgt = cur; // 砲口目前、想要的方向 (數學角度，y 向上)
  const aims = []; // { at, ang }
  const kicks = []; // 開火的時間
  let raf = 0, last = 0;

  const add = (parent, geo, mat, x, y, z) => {
    geos.push(geo);
    const m = new Mesh(geo, mat);
    m.position.set(x, y, z);
    m.frustumCulled = false;
    parent.add(m);
    return m;
  };
  function clear() {
    if (group) scene.remove(group);
    geos.forEach((g) => g.dispose());
    geos = []; group = tray = tile = null;
  }
  function layout() {
    const w = host.clientWidth, h = host.clientHeight;
    if (w < 20 || h < 20) { clear(); canvas.style.visibility = 'hidden'; return; }
    canvas.style.visibility = '';
    const ms = innerWidth <= 600 || innerHeight <= 500 ? 0.6 : 1;
    const key = w + ',' + h + ',' + ms;
    if (group && key === lastKey) return;
    lastKey = key;
    clear();
    renderer.setPixelRatio(DPR());
    renderer.setSize(w, h, false);
    cam.left = -w / 2; cam.right = w / 2; cam.top = h / 2; cam.bottom = -h / 2;
    cam.updateProjectionMatrix();
    group = new Group();
    group.scale.setScalar(ms);
    scene.add(group);
    // 影子 (不跟著轉)
    const sh = new Mesh(new PlaneGeometry(1, 1), shadowMat);
    geos.push(sh.geometry);
    sh.scale.set(BASE_R * 3.6, BASE_R * 3.6, 1);
    sh.position.set(3, -5, -30);
    group.add(sh);
    // 圓座 (不跟著轉)：深色底盤、金邊
    add(group, disc(BASE_R, 8, 2), metal, 0, 0, 0);
    add(group, disc(BASE_R - 7, 2, 1), dark, 0, 0, 11);
    const turret = new Group(); // 會轉向的部分
    turret.position.z = 12;
    group.add(turret);
    group.userData.turret = turret;
    // 托盤：外殼、凹下去的牌槽、牌
    tray = new Group();
    turret.add(tray);
    add(tray, box(TRAY_X0, -TRAY_HW - 3, TRAY_X1 + 4, TRAY_HW + 3, 6, 6, 1.5), metal, 0, 0, 0);
    add(tray, box(TRAY_X0 + 3, -TRAY_HW + 1, TRAY_X1 + 6, TRAY_HW - 1, 3, 1, 0), dark, 0, 0, 8.5);
    add(tray, box(TRAY_X1 + 2, -TRAY_HW - 3, TRAY_X1 + 6, TRAY_HW + 3, 1.5, 7, 0.5), gold, 0, 0, 0.5); // 砲口金邊
    tile = new Group();
    tile.position.set(TILE_X, 0, 9.5);
    tray.add(tile);
    add(tile, box(-TH / 2, -TW / 2, TH / 2, TW / 2, 3, 6, 0.5), cream, 0, 0, 0);
    const bk = add(tile, new PlaneGeometry(TH - 6, TW - 6), back, 0, 0, 7.6);
    bk.frustumCulled = false;
    // 砲管中軸上的小圓鈕
    add(turret, disc(5, 4, 1), gold, -2, 0, 7);
    draw(performance.now());
  }

  function draw(now) {
    if (!group) return;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
    last = now;
    // 到時間的轉向指令
    while (aims.length && aims[0].at <= now) tgt = aims.shift().ang;
    let d = tgt - cur;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    cur += d * (1 - Math.exp(-dt * 14));
    group.userData.turret.rotation.z = cur;
    // 開火：托盤往後一震，牌離開，再裝上下一顆
    let off = 0, hidden = false, grow = 1;
    for (const T of kicks) {
      const u = (now - T) / 240;
      if (u >= 0 && u <= 1) off = Math.min(off, -6 * Math.sin(Math.PI * Math.sqrt(u)));
      if (now >= T && now < T + 160) hidden = true;
      else if (now >= T + 160 && now < T + 300) grow = Math.min(grow, (now - T - 160) / 140);
    }
    tray.position.x = off;
    tile.visible = !hidden;
    tile.scale.setScalar(Math.max(0.05, easeOut(grow)));
    while (kicks.length && now - kicks[0] > 500) kicks.shift();
    renderer.render(scene, cam);
    return Math.abs(d) > 0.004 || aims.length || kicks.length;
  }
  function frame(now) {
    raf = 0;
    if (draw(performance.now())) raf = requestAnimationFrame(frame);
    else last = 0;
  }
  const kickstart = () => { if (!raf) raf = requestAnimationFrame(frame); };

  const angleTo = (to) => {
    const b = host.getBoundingClientRect();
    return Math.atan2(b.top + b.height / 2 - (to.top + to.height / 2), to.left + to.width / 2 - (b.left + b.width / 2));
  };
  // 閒置時對準某個位置 (輪到的玩家)；有發牌動作排隊時不去動它
  function aimAt(to) {
    if (!group || !to || !to.width || aims.length || kicks.length) return;
    const ang = angleTo(to);
    if (Math.abs(ang - tgt) < 0.01) return;
    tgt = ang;
    kickstart();
  }
  // 朝 to (螢幕座標的矩形) 發一張牌：delay 毫秒後。回傳 { release: 牌離手是幾毫秒後, from: 牌離手時的位置 }
  function throwTo(delay, to) {
    if (!group) return null;
    const now = performance.now(), T = now + delay + LEAD, ang = angleTo(to);
    aims.push({ at: Math.max(now, T - ROT), ang });
    kicks.push(T);
    kickstart();
    const b = host.getBoundingClientRect();
    const px = b.left + b.width / 2 + Math.cos(ang) * TILE_X, py = b.top + b.height / 2 - Math.sin(ang) * TILE_X;
    return { release: delay + LEAD, from: { left: px - TW / 2, top: py - TH / 2, width: TW, height: TH } };
  }
  // 牌從機器中心的位置 (沒有機器時的備用)
  const ro = new ResizeObserver(layout);
  ro.observe(host);
  host.classList.add('hasDealer');
  layout();
  return {
    layout, aimAt, throwTo, ROT,
    dispose() { ro.disconnect(); clear(); renderer.dispose(); canvas.remove(); host.classList.remove('hasDealer'); },
  };
}
