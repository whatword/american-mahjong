// 用 three.js 畫牌桌 (木框＋絨布桌面)，以及「打出的牌從手上飛到牌河」的動畫。
// 牌桌：畫在 #center 後面的 canvas，只在尺寸改變時重畫一次。
// 飛牌：蓋在整個畫面上的透明 canvas，只在有牌飛行時才跑動畫。
import {
  WebGLRenderer, Scene, OrthographicCamera, Group, Mesh, MeshStandardMaterial, MeshBasicMaterial,
  ExtrudeGeometry, PlaneGeometry, Shape, CanvasTexture, SRGBColorSpace, AmbientLight, DirectionalLight, HemisphereLight,
} from './vendor/three.min.js';
import { W, H, D, TILT_X, TILT_Y, bodyGeometry, loadImage } from './tile3d.js';

const DPR = () => Math.min(window.devicePixelRatio || 1, 2);

function roundedRect(shape, x, y, w, h, r) {
  shape.moveTo(x + r, y);
  shape.lineTo(x + w - r, y); shape.quadraticCurveTo(x + w, y, x + w, y + r);
  shape.lineTo(x + w, y + h - r); shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  shape.lineTo(x + r, y + h); shape.quadraticCurveTo(x, y + h, x, y + h - r);
  shape.lineTo(x, y + r); shape.quadraticCurveTo(x, y, x + r, y);
  return shape;
}

function feltCanvas(w, h, rim) {
  const c = document.createElement('canvas');
  c.width = Math.max(2, Math.round(w * DPR()));
  c.height = Math.max(2, Math.round(h * DPR()));
  const g = c.getContext('2d');
  g.scale(DPR(), DPR());
  // 中間亮、四周暗，像頂燈照在桌上
  const grad = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.1, w / 2, h / 2, Math.hypot(w, h) * 0.55);
  grad.addColorStop(0, '#18784d');
  grad.addColorStop(1, '#0b4a2f');
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  // 絨布顆粒
  for (let i = 0; i < (w * h) / 40; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
    g.fillRect(Math.random() * w, Math.random() * h, 1.2, 1.2);
  }
  // 金色細線
  g.strokeStyle = 'rgba(244,197,66,0.28)';
  g.lineWidth = 1.5;
  g.beginPath();
  g.roundRect(rim + 5, rim + 5, w - 2 * rim - 10, h - 2 * rim - 10, 8);
  g.stroke();
  // 木框在絨布上的內陰影
  const sh = 16;
  for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [
    [0, rim, 0, rim + sh, 0, rim, w, sh],
    [0, h - rim, 0, h - rim - sh, 0, h - rim - sh, w, sh],
    [rim, 0, rim + sh, 0, rim, 0, sh, h],
    [w - rim, 0, w - rim - sh, 0, w - rim - sh, 0, sh, h],
  ]) {
    const sg = g.createLinearGradient(x0, y0, x1, y1);
    sg.addColorStop(0, 'rgba(0,0,0,0.38)');
    sg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = sg;
    g.fillRect(rx, ry, rw, rh);
  }
  return c;
}

// 把 host (#center) 的背景換成 three.js 畫的牌桌。回傳 { redraw, dispose }。
export function createTable(host) {
  const canvas = document.createElement('canvas');
  canvas.className = 'table3d';
  host.prepend(canvas);
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);
  const RIM = 9;
  let scene = null;
  const clear = () => {
    if (!scene) return;
    scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
    });
    scene = null;
  };
  function redraw() {
    const w = host.clientWidth, h = host.clientHeight;
    if (w < 20 || h < 20) return;
    clear();
    renderer.setPixelRatio(DPR());
    renderer.setSize(w, h, false);
    scene = new Scene();
    scene.add(new HemisphereLight(0xfff4e0, 0x4a2c14, 1.3));
    const key = new DirectionalLight(0xffffff, 2.4);
    key.position.set(-w * 0.4, h * 0.5, 260);
    scene.add(key);
    // 絨布
    const tex = new CanvasTexture(feltCanvas(w, h, RIM));
    tex.colorSpace = SRGBColorSpace;
    scene.add(new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ map: tex })));
    // 木框：外框挖掉中間，斜角讓光打出立體感
    const bevel = 3;
    const outer = roundedRect(new Shape(), -w / 2 + bevel, -h / 2 + bevel, w - 2 * bevel, h - 2 * bevel, 10);
    outer.holes.push(roundedRect(new Shape(), -w / 2 + RIM, -h / 2 + RIM, w - 2 * RIM, h - 2 * RIM, 5));
    const geo = new ExtrudeGeometry(outer, { depth: 8, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 10 });
    scene.add(new Mesh(geo, new MeshStandardMaterial({ color: 0x7a4a26, roughness: 0.42, metalness: 0.05 })));
    const cam = new OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 1, 1000);
    cam.position.set(0, 0, 500);
    renderer.render(scene, cam);
  }
  const ro = new ResizeObserver(redraw);
  ro.observe(host);
  host.classList.add('has3d');
  redraw();
  return {
    redraw,
    dispose() { ro.disconnect(); clear(); renderer.dispose(); canvas.remove(); host.classList.remove('has3d'); },
  };
}

const easeOut = (t) => 1 - (1 - t) ** 3;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

// 飛牌。fly({ file, faceDown, from, to, ms, onLand })
//   file: 牌面圖檔名；mode: 'front' 牌面朝上 (預設)、'flipUp' 牌背朝上起飛、飛行中翻成正面、
//   'flipDown' 牌面朝上起飛、翻成牌背 (蓋牌)、'back' 全程牌背 (不知道是什麼牌)。faceDown: true 等於 'flipUp'
//   from: DOMRect 或 {left,top,width,height}；to: 同上，或回傳它的函式 (牌河版面變動時跟著走)
export function createFlyer({ dir, front, back }) {
  const canvas = document.createElement('canvas');
  canvas.className = 'fly3d';
  canvas.style.display = 'none';
  document.body.appendChild(canvas);
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);
  const scene = new Scene();
  scene.add(new HemisphereLight(0xffffff, 0x8a8470, 1.6));
  scene.add(new AmbientLight(0xffffff, 0.35));
  const light = new DirectionalLight(0xffffff, 1.9);
  light.position.set(-2, 3, 4);
  scene.add(light);
  const cam = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  let vw = 0, vh = 0, dist = 1;
  // 透視投影：z=0 的平面 1 單位 = 1 螢幕像素，翻轉、飛高時才有遠近感
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    if (w === vw && h === vh) return;
    vw = w; vh = h;
    renderer.setPixelRatio(DPR());
    renderer.setSize(w, h, false);
    dist = h * 1.4;
    const n = dist * 0.2, f = dist * 3, k = n / dist;
    const r = (w / 2) * k, t = (h / 2) * k;
    cam.projectionMatrix.set(n / r, 0, 0, 0, 0, n / t, 0, 0, 0, 0, -(f + n) / (f - n), (-2 * f * n) / (f - n), 0, 0, -1, 0);
    cam.position.set(0, 0, dist);
    cam.updateMatrixWorld(true);
  }
  const bodyGeo = bodyGeometry();
  const bodyMat = new MeshStandardMaterial({ color: 0xf1e9d2, roughness: 0.45, metalness: 0 });
  const planeGeo = new PlaneGeometry(W - 0.07, H - 0.07);
  const shadowGeo = new PlaneGeometry(1, 1);
  const sc = document.createElement('canvas');
  sc.width = sc.height = 64;
  const sg = sc.getContext('2d');
  const rg = sg.createRadialGradient(32, 32, 4, 32, 32, 32);
  rg.addColorStop(0, 'rgba(0,0,0,0.9)');
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  sg.fillStyle = rg;
  sg.fillRect(0, 0, 64, 64);
  const shadowTex = new CanvasTexture(sc);
  const textures = new Map();
  function texture(name, isBack) {
    if (!textures.has(name)) {
      textures.set(name, (async () => {
        const c = document.createElement('canvas');
        c.width = 600; c.height = 800;
        const g = c.getContext('2d');
        // 牌背圖本身已含牌身；牌面圖是透明的，要疊在牌身底圖上
        if (!isBack) g.drawImage(await loadImage(`${dir}/${front}.svg`), 0, 0, c.width, c.height);
        g.drawImage(await loadImage(`${dir}/${name}.svg`), 0, 0, c.width, c.height);
        const tex = new CanvasTexture(c);
        tex.colorSpace = SRGBColorSpace;
        tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
        return tex;
      })());
    }
    return textures.get(name);
  }
  const flights = [];
  let raf = 0;
  const rectOf = (r) => (typeof r === 'function' ? r() : r);
  function frame(now) {
    raf = 0;
    for (let i = flights.length - 1; i >= 0; i--) {
      const f = flights[i];
      const t = Math.min(1, (now - f.t0) / f.ms);
      const to = rectOf(f.to) || f.lastTo;
      f.lastTo = to;
      const e = easeOut(t);
      const cx0 = f.from.left + f.from.width / 2, cy0 = f.from.top + f.from.height / 2;
      const cx1 = to.left + to.width / 2, cy1 = to.top + to.height / 2;
      const px = cx0 + (cx1 - cx0) * e, py = cy0 + (cy1 - cy0) * e;
      const lift = Math.sin(Math.PI * t) * dist * 0.22;
      const hpx = f.from.height + (to.height - f.from.height) * e;
      // 畫面上的牌圖會把 5° 傾斜後的外框多留 4% 邊，這裡同樣放大，落地時跟 DOM 牌一樣大
      const s = hpx / H / 1.04;
      f.group.position.set(px - vw / 2, vh / 2 - py, lift);
      f.group.scale.setScalar(s);
      const spin = f.dir * (1 - e);
      const flip = f.flip0 + (f.flip1 - f.flip0) * easeInOut(Math.min(1, t / 0.7));
      f.group.rotation.set(TILT_X - 0.7 * (1 - e), TILT_Y + flip + 0.5 * spin, 0.6 * spin);
      f.shadow.position.set(px - vw / 2 + lift * 0.25, vh / 2 - py - lift * 0.35 - hpx * 0.04, -2);
      f.shadow.scale.set(hpx * 0.9 * (1 + lift / dist), hpx * 0.8 * (1 + lift / dist), 1);
      f.shadow.material.opacity = 0.45 * Math.sin(Math.PI * t) ** 0.6;
      if (t >= 1) {
        flights.splice(i, 1);
        scene.remove(f.group, f.shadow);
        f.faceMat.dispose();
        f.shadow.material.dispose();
        try { f.onLand && f.onLand(); } catch (err) { console.warn(err); }
      }
    }
    renderer.render(scene, cam);
    if (flights.length) raf = requestAnimationFrame(frame);
    else canvas.style.display = 'none';
  }
  async function fly({ file, faceDown = false, mode, from, to, ms = 520, onLand }) {
    mode = mode || (faceDown ? 'flipUp' : 'front');
    const [flip0, flip1] = { front: [0, 0], flipUp: [Math.PI, 0], flipDown: [0, Math.PI], back: [Math.PI, Math.PI] }[mode];
    const front3 = mode === 'back' ? await texture(back, true) : await texture(file, false);
    const back3 = mode === 'front' ? null : await texture(back, true);
    resize();
    const group = new Group();
    group.add(new Mesh(bodyGeo, bodyMat));
    const faceMat = new MeshBasicMaterial({ map: front3 });
    const face = new Mesh(planeGeo, faceMat);
    face.position.z = D / 2 + 0.002;
    group.add(face);
    if (back3) {
      const bk = new Mesh(planeGeo, new MeshBasicMaterial({ map: back3 }));
      bk.rotation.y = Math.PI;
      bk.position.z = -D / 2 - 0.002;
      group.add(bk);
    }
    const shadow = new Mesh(shadowGeo, new MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0, depthWrite: false }));
    scene.add(shadow, group);
    const dir = (from.left + from.width / 2) < vw / 2 ? -1 : 1;
    flights.push({ group, shadow, faceMat, from, to, lastTo: rectOf(to), ms, dir, flip0, flip1, onLand, t0: performance.now() });
    canvas.style.display = '';
    if (!raf) raf = requestAnimationFrame(frame);
  }
  window.addEventListener('resize', resize);
  return { fly, get busy() { return flights.length > 0; } };
}
