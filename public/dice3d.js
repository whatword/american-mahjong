// 牌桌上的 3D 骰子 (three.js)：發牌機把骰子射向三位閒家，骰子在牌桌上彈跳、翻滾後停下，朝上的點數就是擲出的點數。
// 內建的 three.min.js 是精簡版 (沒有 BoxGeometry)，所以骰子用「擠出的圓角方塊 + 六面點數貼圖」組成。
import {
  WebGLRenderer, Scene, OrthographicCamera, Group, Mesh, MeshStandardMaterial, MeshBasicMaterial, ExtrudeGeometry, PlaneGeometry,
  Shape, CanvasTexture, SRGBColorSpace, AmbientLight, DirectionalLight, HemisphereLight,
} from './vendor/three.min.js';

const mob = () => (innerWidth <= 600 || innerHeight <= 500 ? 0.6 : 1);
export const DIE = 46; // 骰子邊長 (px)
const TILT = -0.5; // 牌桌往後傾斜的角度，才看得到骰子的上面與側面
const COS = Math.cos(TILT);
const TAU = Math.PI * 2;
const easeOut = (u) => 1 - (1 - u) ** 3;

// 每個點數貼在哪一面 (位置、面的轉向)；對面相加為 7
const FACES = {
  1: { p: [0, 0, 0.5], r: [0, 0] },
  6: { p: [0, 0, -0.5], r: [0, Math.PI] },
  2: { p: [0, 0.5, 0], r: [-Math.PI / 2, 0] },
  5: { p: [0, -0.5, 0], r: [Math.PI / 2, 0] },
  3: { p: [0.5, 0, 0], r: [0, Math.PI / 2] },
  4: { p: [-0.5, 0, 0], r: [0, -Math.PI / 2] },
};
// 讓點數 v 朝向鏡頭 (+z) 所需的旋轉 (x, y)
const UP = { 1: [0, 0], 2: [Math.PI / 2, 0], 3: [0, -Math.PI / 2], 4: [0, Math.PI / 2], 5: [-Math.PI / 2, 0], 6: [0, Math.PI] };
const PIPS = {
  1: [[1, 1]], 2: [[0, 2], [2, 0]], 3: [[0, 2], [1, 1], [2, 0]], 4: [[0, 0], [0, 2], [2, 0], [2, 2]],
  5: [[0, 0], [0, 2], [1, 1], [2, 0], [2, 2]], 6: [[0, 0], [0, 1], [0, 2], [2, 0], [2, 1], [2, 2]],
};

export function createDiceTable(host) {
  const canvas = document.createElement('canvas');
  canvas.className = 'dice3d';
  host.appendChild(canvas);
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const scene = new Scene();
  scene.add(new HemisphereLight(0xffffff, 0x667080, 1.5));
  scene.add(new AmbientLight(0xffffff, 0.3));
  const light = new DirectionalLight(0xffffff, 2.2);
  light.position.set(-300, 400, 600);
  scene.add(light);
  const cam = new OrthographicCamera(-1, 1, 1, -1, 1, 4000);
  cam.position.set(0, 0, 1500);
  const world = new Group();
  world.rotation.x = TILT;
  scene.add(world);
  let W = 1, H = 1;

  // 骰子本體：圓角方塊 (邊長 1，中心在原點)
  const core = (() => {
    const s = new Shape(), a = 0.41;
    s.moveTo(-a, -a); s.lineTo(a, -a); s.lineTo(a, a); s.lineTo(-a, a); s.lineTo(-a, -a);
    const g = new ExtrudeGeometry(s, { depth: 0.82, bevelEnabled: true, bevelThickness: 0.09, bevelSize: 0.09, bevelSegments: 3 });
    g.translate(0, 0, -0.41);
    return g;
  })();
  const ivory = new MeshStandardMaterial({ color: 0xf7f2e6, roughness: 0.35, metalness: 0 });
  const pipGeo = new PlaneGeometry(0.84, 0.84);
  const pipMats = {};
  function pipMat(v) {
    if (pipMats[v]) return pipMats[v];
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const red = v === 1 || v === 4;
    g.fillStyle = red ? '#d8302a' : '#1d1d1d';
    for (const [row, col] of PIPS[v]) {
      g.beginPath();
      g.arc(24 + col * 40, 24 + row * 40, v === 1 ? 20 : 11, 0, TAU);
      g.fill();
    }
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    return (pipMats[v] = new MeshBasicMaterial({ map: t, transparent: true }));
  }
  // 影子
  const shadowMat = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const rg = g.createRadialGradient(32, 32, 4, 32, 32, 32);
    rg.addColorStop(0, 'rgba(0,0,0,0.6)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, 64, 64);
    return new CanvasTexture(c);
  })();
  const shadowGeo = new PlaneGeometry(1, 1);

  const dice = [];
  function makeDie(value) {
    const root = new Group(); // 位置 + 高度
    const yaw = new Group(); // 停下時在桌面上的朝向
    const body = new Group(); // 翻滾
    body.add(new Mesh(core, ivory));
    for (let v = 1; v <= 6; v++) {
      const f = FACES[v];
      const m = new Mesh(pipGeo, pipMat(v));
      m.position.set(...f.p).multiplyScalar(1.004);
      m.rotation.set(f.r[0], f.r[1], 0);
      body.add(m);
    }
    yaw.add(body);
    root.add(yaw);
    const sm = new MeshBasicMaterial({ map: shadowMat, transparent: true, depthWrite: false });
    const shadow = new Mesh(shadowGeo, sm);
    world.add(shadow);
    world.add(root);
    return { value, root, yaw, body, shadow, sm, anim: null, yawEnd: Math.random() * TAU };
  }
  function place(d, u) {
    const a = d.anim;
    const e = easeOut(u);
    const x = a.sx + (a.tx - a.sx) * e, y = a.sy + (a.ty - a.sy) * e;
    const lift = u >= 1 ? 0 : 34 * (1 - u) ** 1.3 * Math.abs(Math.sin(u * Math.PI * 3.3));
    const sc = DIE * mob() * (0.55 + 0.45 * Math.min(1, u * 4)) * (1 + lift / 110);
    const wx = x - W / 2, wy = (H / 2 - y) / COS;
    const r = 1 - easeOut(Math.min(1, u / 0.9));
    const [fx, fy] = UP[d.value];
    d.body.rotation.set(fx + r * a.turn[0], fy + r * a.turn[1], r * a.turn[2]);
    d.yaw.rotation.z = d.yawEnd * easeOut(u);
    d.body.scale.setScalar(sc);
    d.root.position.set(wx, wy, sc / 2 + lift);
    const ss = DIE * mob() * 1.35 * (1 + lift / 140);
    d.shadow.scale.set(ss, ss, 1);
    d.shadow.position.set(wx + lift * 0.3, wy - lift * 0.3, 0.5);
    d.sm.opacity = 0.55 / (1 + lift / 18);
  }

  const render = () => renderer.render(scene, cam);
  let raf = 0;
  function frame(now) {
    raf = 0;
    let busy = false;
    for (const d of dice) {
      const a = d.anim;
      if (!a) continue;
      const t = now - a.t0;
      if (t < 0) { d.root.visible = false; d.shadow.visible = false; busy = true; continue; }
      d.root.visible = true;
      d.shadow.visible = true;
      const u = Math.min(1, t / a.ms);
      place(d, u);
      if (u < 1) busy = true; else d.done = true;
    }
    render();
    if (busy) raf = requestAnimationFrame(frame);
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };

  function layout() {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    W = w; H = h;
    renderer.setSize(w, h, false);
    cam.left = -w / 2; cam.right = w / 2; cam.top = h / 2; cam.bottom = -h / 2;
    cam.updateProjectionMatrix();
    for (const d of dice) if (d.done) place(d, 1);
    render();
  }
  const ro = new ResizeObserver(layout);
  ro.observe(host);
  layout();

  function clear() {
    if (!dice.length) return;
    for (const d of dice) { world.remove(d.root); world.remove(d.shadow); d.sm.dispose(); }
    dice.length = 0;
    render();
  }
  // items: [{ value, from: {x, y}, to: {x, y}, delay (ms) }]，座標是相對 host 左上角的 px；animate=false 就直接停在終點
  function show(items, animate = true) {
    clear();
    const now = performance.now();
    for (const it of items) {
      const d = makeDie(it.value);
      const turn = [0, 1, 2].map(() => (Math.random() < 0.5 ? -1 : 1) * (2 + Math.floor(Math.random() * 3)) * TAU);
      d.anim = { sx: it.from.x, sy: it.from.y, tx: it.to.x, ty: it.to.y, t0: now + (it.delay || 0), ms: 1500, turn };
      dice.push(d);
      if (!animate) { place(d, 1); d.done = true; } else { d.root.visible = false; d.shadow.visible = false; }
    }
    if (animate) kick(); else render();
  }
  return {
    show, clear, layout,
    dispose() { ro.disconnect(); clear(); renderer.dispose(); canvas.remove(); },
  };
}
