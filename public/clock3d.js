// 手牌區右上角的 3D 小鬧鐘 (three.js)：錶面顯示剩餘秒數與剩餘比例，最後 5 秒會抖動並變紅。
// 內建的 three.min.js 是精簡版，只有 ExtrudeGeometry / PlaneGeometry 等少數幾種形狀，所以全部用擠出的平面圖形組成。
import {
  WebGLRenderer, Scene, OrthographicCamera, Group, Mesh, MeshStandardMaterial, ExtrudeGeometry, PlaneGeometry, Shape,
  CanvasTexture, SRGBColorSpace, AmbientLight, DirectionalLight, HemisphereLight,
} from './vendor/three.min.js';

const SIZE = 96;
const URGENT = 5; // 剩幾秒開始響鈴

export function createClock(host) {
  const canvas = document.createElement('canvas');
  canvas.className = 'clock3d';
  host.appendChild(canvas);
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(SIZE, SIZE, false);
  const scene = new Scene();
  scene.add(new HemisphereLight(0xffffff, 0x556070, 1.3));
  scene.add(new AmbientLight(0xffffff, 0.3));
  const light = new DirectionalLight(0xffffff, 2.2);
  light.position.set(-3, 5, 8);
  scene.add(light);
  const cam = new OrthographicCamera(-2.4, 2.4, 2.6, -2.2, 1, 100);
  cam.position.set(0, 0, 20);

  const red = new MeshStandardMaterial({ color: 0xd8403a, roughness: 0.45, metalness: 0.1 });
  const gold = new MeshStandardMaterial({ color: 0xe0b040, roughness: 0.3, metalness: 0.7 });
  const dark = new MeshStandardMaterial({ color: 0x25282d, roughness: 0.6, metalness: 0.3 });
  const ext = (shape, depth, bevel) => new ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 32 });
  const discGeo = (r, depth, bevel = 0) => { const sh = new Shape(); sh.absarc(0, 0, r - bevel, 0, Math.PI * 2, false); return ext(sh, depth, bevel); };
  const domeGeo = (r, depth) => { const sh = new Shape(); sh.absarc(0, 0, r, 0, Math.PI, false); sh.lineTo(r, 0); return ext(sh, depth, 0.05); };
  const rectGeo = (x0, y0, x1, y1, depth) => { const sh = new Shape(); sh.moveTo(x0, y0); sh.lineTo(x1, y0); sh.lineTo(x1, y1); sh.lineTo(x0, y1); return ext(sh, depth, 0); };

  const g = new Group();
  g.rotation.set(-0.18, 0.22, 0); // 稍微轉個角度才看得出立體
  scene.add(g);
  const add = (geo, mat, x, y, z, rz = 0) => {
    const m = new Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.z = rz;
    g.add(m);
    return m;
  };
  for (const s of [-1, 1]) {
    add(rectGeo(-0.1, -0.5, 0.1, 0.1, 0.3), dark, s * 1.0, -1.25, -0.15, -s * 0.5); // 腳
    add(domeGeo(0.52, 0.4), gold, s * 0.85, 1.05, -0.2, -s * 0.6); // 鈴
  }
  add(rectGeo(-0.06, 0, 0.06, 0.5, 0.2), dark, 0, 1.3, -0.1); // 鈴鎚
  add(discGeo(0.15, 0.2, 0.03), dark, 0, 1.85, -0.1);
  add(discGeo(1.4, 0.7, 0.08), red, 0, 0, -0.35); // 鐘身
  add(discGeo(1.3, 0.05, 0.02), gold, 0, 0, 0.36); // 錶圈

  // 錶面：貼圖畫刻度、剩餘比例的弧、剩餘秒數
  const fc = document.createElement('canvas');
  fc.width = fc.height = 256;
  const ctx = fc.getContext('2d');
  const tex = new CanvasTexture(fc);
  tex.colorSpace = SRGBColorSpace;
  const faceMat = new MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0, transparent: true });
  add(new PlaneGeometry(2.3, 2.3), faceMat, 0, 0, 0.5);

  // 指針 (指向已過去的比例，從 12 點順時針走)
  const hand = new Group();
  hand.position.z = 0.52;
  hand.add(new Mesh(rectGeo(-0.045, -0.1, 0.045, 0.85, 0.05), dark));
  hand.add(new Mesh(discGeo(0.11, 0.08), dark));
  g.add(hand);

  let shown = null;
  function drawFace(left, frac) {
    const urgent = left <= URGENT;
    const c = 128;
    ctx.clearRect(0, 0, 256, 256);
    ctx.save();
    ctx.beginPath();
    ctx.arc(c, c, 128, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#fffaf0';
    ctx.fillRect(0, 0, 256, 256);
    // 剩餘比例的弧 (從 12 點順時針，隨時間縮短)
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.arc(c, c, 112, -Math.PI / 2 + (1 - frac) * Math.PI * 2, -Math.PI / 2 + Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = urgent ? '#f6b8b3' : '#cfe8d6';
    ctx.fill();
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 5;
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      const r0 = i % 3 === 0 ? 92 : 102;
      ctx.beginPath();
      ctx.moveTo(c + Math.sin(a) * r0, c - Math.cos(a) * r0);
      ctx.lineTo(c + Math.sin(a) * 118, c - Math.cos(a) * 118);
      ctx.stroke();
    }
    ctx.fillStyle = urgent ? '#c0261f' : '#222';
    ctx.font = 'bold 64px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(left), c, c + 52);
    ctx.restore();
    tex.needsUpdate = true;
  }

  const render = () => renderer.render(scene, cam);
  let raf = 0;
  function shake(t) {
    g.rotation.z = Math.sin(t / 25) * 0.09;
    render();
    raf = requestAnimationFrame(shake);
  }
  function stopShake() {
    if (!raf) return;
    cancelAnimationFrame(raf);
    raf = 0;
    g.rotation.z = 0;
    render();
  }

  render();
  return {
    // left: 剩餘秒數；total: 這一段總秒數
    set(left, total) {
      const frac = total > 0 ? Math.min(1, Math.max(0, left / total)) : 0;
      const key = left + '/' + Math.round(frac * 100);
      if (key !== shown) {
        shown = key;
        drawFace(left, frac);
        hand.rotation.z = -(1 - frac) * Math.PI * 2;
        if (!raf) render();
      }
      if (left <= URGENT && left > 0) { if (!raf) raf = requestAnimationFrame(shake); }
      else stopShake();
    },
    show(v) { canvas.style.display = v ? '' : 'none'; if (!v) stopShake(); },
    dispose() { stopShake(); renderer.dispose(); canvas.remove(); },
  };
}
