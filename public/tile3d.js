// 用 three.js 把每種牌預先渲染成有厚度、斜角和光影的立體圖片 (透明背景)。
// 全部共用一個 WebGL renderer，渲染完就釋放；畫面上的牌仍然是普通的 .tile 元素，只是背景圖換成立體版。
import {
  WebGLRenderer, Scene, OrthographicCamera, Group, Mesh, MeshStandardMaterial, MeshBasicMaterial,
  ExtrudeGeometry, PlaneGeometry, Shape, CanvasTexture, SRGBColorSpace, AmbientLight, DirectionalLight,
  HemisphereLight, Box3,
} from './vendor/three.min.js';

// 尺寸單位跟 CSS 一致：牌寬 0.825、高 1.1
export const W = 0.825, H = 1.1, D = 0.3, R = 0.1, BEVEL = 0.035;
const OUT_W = 264, OUT_H = 352; // 輸出圖大小 (比例 0.75，等於牌的寬:高)
export const TILT_X = 0.087, TILT_Y = -0.087; // 從上方偏右各 5° (弧度)，才看得到牌的厚度

export function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('載入失敗 ' + url));
    img.src = url;
  });
}

export function bodyGeometry() {
  const w = W - 2 * BEVEL, h = H - 2 * BEVEL, r = R - BEVEL, x = -w / 2, y = -h / 2;
  const s = new Shape();
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const g = new ExtrudeGeometry(s, {
    depth: D - 2 * BEVEL, bevelEnabled: true, bevelThickness: BEVEL, bevelSize: BEVEL, bevelSegments: 4, curveSegments: 10,
  });
  g.translate(0, 0, -(D - 2 * BEVEL) / 2);
  return g;
}

// files: 牌面圖檔名 (不含副檔名)；back: 牌背圖檔名。
// 回傳 { [檔名]: dataURL }
export async function renderTiles({ dir, front, files, back }) {
  const canvas = document.createElement('canvas');
  canvas.width = OUT_W;
  canvas.height = OUT_H;
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(OUT_W, OUT_H, false);
  renderer.setClearColor(0x000000, 0);
  try {
    const scene = new Scene();
    scene.add(new HemisphereLight(0xffffff, 0x8a8470, 1.6));
    scene.add(new AmbientLight(0xffffff, 0.35));
    const key = new DirectionalLight(0xffffff, 1.9);
    key.position.set(-2, 3, 4);
    scene.add(key);

    const tile = new Group();
    const bodyMat = new MeshStandardMaterial({ color: 0xf1e9d2, roughness: 0.45, metalness: 0 });
    tile.add(new Mesh(bodyGeometry(), bodyMat));
    const faceMat = new MeshBasicMaterial({ transparent: true });
    const face = new Mesh(new PlaneGeometry(W - 2 * BEVEL, H - 2 * BEVEL), faceMat);
    face.position.z = D / 2 + 0.002;
    tile.add(face);
    tile.rotation.set(TILT_X, TILT_Y, 0);
    scene.add(tile);
    tile.updateMatrixWorld(true);

    // 正交相機：把立體牌的外框置中放進輸出圖，留一點邊
    const box = new Box3().setFromObject(tile);
    const cx = (box.min.x + box.max.x) / 2, cy = (box.min.y + box.max.y) / 2;
    let fw = (box.max.x - box.min.x) * 1.04, fh = (box.max.y - box.min.y) * 1.04;
    if (fw / fh > OUT_W / OUT_H) fh = fw * OUT_H / OUT_W; else fw = fh * OUT_W / OUT_H;
    const cam = new OrthographicCamera(cx - fw / 2, cx + fw / 2, cy + fh / 2, cy - fh / 2, 0.1, 20);
    cam.position.set(0, 0, 8);

    const frontImg = await loadImage(`${dir}/${front}.svg`);
    const out = {};
    const names = [...files, back];
    const textures = {};
    for (const name of names) {
      const img = await loadImage(`${dir}/${name}.svg`);
      const c = document.createElement('canvas');
      c.width = 600;
      c.height = 800;
      const g = c.getContext('2d');
      // 牌背圖本身已含牌身；牌面圖是透明的，要疊在牌身底圖上
      if (name !== back) g.drawImage(frontImg, 0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      const tex = new CanvasTexture(c);
      tex.colorSpace = SRGBColorSpace;
      tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      textures[name] = tex;
    }
    for (const name of names) {
      faceMat.map = textures[name];
      faceMat.needsUpdate = true;
      renderer.render(scene, cam);
      out[name] = canvas.toDataURL('image/png');
    }
    Object.values(textures).forEach((t) => t.dispose());
    return out;
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
