'use strict';
const NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const SUIT = ['萬', '筒', '條'];
const HONOR = ['東', '南', '西', '北', '中', '發', '白'];
const FLOWER = ['春', '夏', '秋', '冬', '梅', '蘭', '菊', '竹'];
const WINDS = ['東', '南', '西', '北'];
const $ = (id) => document.getElementById(id);

let swapSel = [], swapPicks = {}, swapKey = '';
let tingChoice = false; // 按下「聽」後：只有打出後能聽牌的牌亮起，其餘不能點
let yanChoice = false; // 按下「眼」後：顯示提示字，只有打出後能聽牌的牌可選
let migiChoice = null; // 可 MIGI 時要先選：null 未選 / 'yes' / 'no'
let ws, S = null, selected = null, tick = null; // selected: 手牌位置 (index)

// 牌面圖 (tiles/)：圖案是去背的，疊在 front.svg 牌身底圖上
const TILE_DIR = 'tiles';
const TILE_FRONT = `${TILE_DIR}/front.svg`;
const HONOR_FILE = ['wind-east', 'wind-south', 'wind-west', 'wind-north', 'dragon-red', 'dragon-green', 'dragon-white'];
const FLOWER_FILE = ['flower-spring', 'flower-summer', 'flower-autumn', 'flower-winter', 'flower-plum', 'flower-orchid', 'flower-chrysanthemum', 'flower-bamboo'];
function tileFile(t) {
  if (t < 9) return 'wan-' + (t + 1);
  if (t < 18) return 'tong-' + (t - 8);
  if (t < 27) return 'tiao-' + (t - 17);
  if (t < 34) return HONOR_FILE[t - 27];
  return FLOWER_FILE[t - 34];
}

// 牌的大小一律由 font-size 決定 (寬 0.825em、高 1.1em)，所以各處原本的 font-size 設定都照樣有效
function tileEl(t, extra = '') {
  const d = document.createElement('div');
  d.className = `tile ${t >= 34 ? 'f' : ''} ${extra}`;
  d.dataset.t = t; // 牌面圖由下方的 <style id="tileImages"> 依 data-t 指定
  d.title = tileName(t);
  return d;
}

// 預先載入所有牌面，避免第一次出現時閃爍
new Image().src = TILE_FRONT;
for (const f of ['back', ...HONOR_FILE, ...FLOWER_FILE, ...[1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap((n) => ['wan-' + n, 'tong-' + n, 'tiao-' + n])]) {
  new Image().src = `${TILE_DIR}/${f}.svg`;
}
// 牌面圖樣式：先用平面 SVG；three.js 把立體圖渲染好之後 (tile3d.js) 再整組換成立體版。
// 渲染失敗 (不支援 WebGL 等) 就維持平面 SVG。
const TILE_FILES = Array.from({ length: 42 }, (_, t) => tileFile(t));
const tileStyleEl = document.head.appendChild(document.createElement('style'));
tileStyleEl.id = 'tileImages';
function setTileImages(urlOf, backUrl) {
  const back = backUrl ? `.tile.back-t,.seatpick .tile.facedown{background-image:url(${backUrl})}` : '';
  tileStyleEl.textContent = TILE_FILES.map((f, t) => `.tile[data-t="${t}"]{background-image:${urlOf(f)}}`).join('') + back;
}
setTileImages((f) => `url(${TILE_DIR}/${f}.svg),url(${TILE_FRONT})`);
import('./tile3d.js')
  .then((m) => m.renderTiles({ dir: TILE_DIR, front: 'front', files: TILE_FILES, back: 'back' }))
  .then((img) => {
    setTileImages((f) => `url(${img[f]})`, img.back);
    document.documentElement.classList.add('tiles3d');
  })
  .catch((e) => console.warn('3D 牌面無法使用，改用平面牌面', e));
// three.js 牌桌 (#center 的木框與絨布) 與飛牌動畫 (table3d.js)；載入失敗就沿用原本的平面牌桌。
let flyer = null;
let diceTable = null; // 牌桌上的 3D 骰子 (dice3d.js)
const pubSeen = { hand: null, me: null, n: 0 };
const dealerShout = { text: null, until: 0 }; // 發牌機臨時喊的話 (牌局開始)
const diceSeen = { idleHand: null, key: null, finished: null };
let dealer = null; // 牌桌中央的發牌機 (dealer3d.js)：輪到誰就對準誰，發牌、摸牌時把牌彈出去
let lastHandClick = null; // 最近一次點手牌的位置，打出時牌從這裡起飛
const discardSeen = { hand: null, n: [] }; // 每家牌河已有幾張，增加一張就代表有人打牌
const flyHold = {}; // k → 這個牌河最後一張還在空中，先藏起來
const claimSeen = { hand: null, melds: [], last: [], phase: null }; // 上一次畫面的副露數、各家牌河最後一張
import('./table3d.js')
  .then((m) => {
    m.createTable(document.getElementById('center'));
    import('./dealer3d.js')
      .then((f) => { dealer = f.createDealer(document.getElementById('center')); })
      .catch((e) => console.warn('發牌機無法使用', e));
    import('./dice3d.js')
      .then((f) => { diceTable = f.createDiceTable(document.getElementById('center')); })
      .catch((e) => console.warn('3D 骰子無法使用', e));
    flyer = m.createFlyer({ dir: TILE_DIR, front: 'front', back: 'back' });
  })
  .catch((e) => console.warn('3D 牌桌無法使用，改用平面牌桌', e));
// 手牌區右上角的 3D 小鬧鐘 (clock3d.js)：顯示這一段的剩餘秒數；載入失敗就沿用文字倒數
let clock = null;
import('./clock3d.js')
  .then((m) => { clock = m.createClock(document.getElementById('me')); clock.show(false); })
  .catch((e) => console.warn('3D 鬧鐘無法使用，改用文字倒數', e));
const noMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
function flyDiscard(k, i, t) {
  if (!flyer || noMotion.matches || document.hidden) return;
  const poolEl = $('pool' + k);
  const dest = poolEl.lastElementChild;
  if (!dest) return;
  const dr = dest.getBoundingClientRect();
  if (!dr.width) return;
  let from;
  const mine = k === 0 && lastHandClick && performance.now() - lastHandClick.at < 8000;
  if (mine) from = lastHandClick.rect;
  else {
    const src = (k === 0 ? $('myHand') : $('seat' + k)).getBoundingClientRect();
    const h = k === 0 ? dr.height * 1.15 : dr.height;
    from = { left: src.left + src.width / 2 - h * 0.375, top: src.top + src.height / 2 - h / 2, width: h * 0.75, height: h };
  }
  lastHandClick = null;
  flyHold[k] = true;
  dest.style.visibility = 'hidden';
  const land = () => {
    flyHold[k] = false;
    for (const e of poolEl.children) e.style.visibility = '';
  };
  flyer.fly({ file: tileFile(t), faceDown: k !== 0, from, to: () => (dest.isConnected ? dest.getBoundingClientRect() : dr), onLand: land })
    .catch((e) => { console.warn(e); land(); });
}
// 吃碰槓：被叫的牌從牌河飛到叫牌那家的副露 (胡牌不飛)
// 目的地每一幀都重新找副露區最新那張牌：畫面重畫時元素可能被換掉，不能抓著舊元素。
function flyClaim(from, t, k, size) {
  if (!flyer || noMotion.matches || document.hidden || !from || !from.width) return;
  const box = () => (k === 0 ? $('myMelds') : $('seat' + k).querySelector('.melds'));
  let landed = false, good = null, hidden = null;
  const target = () => {
    const b = box();
    const melds = b ? b.querySelectorAll('.meld') : [];
    const last = melds.length ? melds[melds.length - 1] : null;
    const el = last ? last.querySelector('.claimed') || last.lastElementChild : null;
    if (el && !landed) {
      if (hidden && hidden !== el) { hidden.style.visibility = ''; hidden._flyHidden = false; }
      el.style.visibility = 'hidden';
      el._flyHidden = true;
      hidden = el;
    }
    const r = el ? el.getBoundingClientRect() : null;
    if (r && r.width) good = r;
    return good;
  };
  // 副露區還沒畫出來時，先以副露區 (或座位) 中央當暫定目的地
  const first = target() || (() => {
    const b = box() || (k === 0 ? $('myHand') : $('seat' + k));
    const r = b.getBoundingClientRect();
    return { left: r.left + 6, top: r.top + 6, width: size * 0.75, height: size };
  })();
  good = good || first;
  const land = () => {
    landed = true;
    const b = box();
    if (b) for (const e of b.querySelectorAll('.tile')) { e.style.visibility = ''; e._flyHidden = false; }
    if (hidden) { hidden.style.visibility = ''; hidden._flyHidden = false; }
  };
  flyer.fly({ file: tileFile(t), from, to: target, ms: 460, onLand: land }).catch((e) => { console.warn(e); land(); });
}
// 換牌：選好的牌飛到蓋牌區 (牌面翻成牌背)；取牌時蓋牌飛進取牌的人手裡
const drawSeen = { hand: null, drawn: undefined, turn: null, phase: null, armed: false, flowers: [], kongs: [] }; // 上一次畫面的摸牌、各家手牌張數
const seatPickSeen = { key: null, owners: null }; // 抓位：上一次畫面各張風牌的擁有者，有人新拿到就彈牌
const swapSeen = { hand: null, cover: [], turn: null, phase: null, snap: [] };
// find() 每幀重新找目的地元素 (畫面重畫時元素會被換掉)，找不到時用 fallback()；飛行中把目的地元素藏起來
function flyToEl({ file, mode, from, find, fallback, delay = 0, ms = 480, collapse = false }) {
  if (!flyer || noMotion.matches || document.hidden || !from || !from.width) return;
  let landed = false, good = null, hidden = null;
  // collapse：目的地的牌先從手牌排列中拿掉 (其他牌合起來)，落地時才補進去；否則只是藏起來 (留空位)
  const hide = (el) => {
    el._flyHidden = collapse ? 'collapse' : 'hide';
    if (collapse) el.style.display = 'none'; else el.style.visibility = 'hidden';
  };
  const show = (el) => { el.style.visibility = ''; el.style.display = ''; el._flyHidden = false; };
  const target = () => {
    const el = find();
    if (el && !landed) {
      if (hidden && hidden !== el) show(hidden);
      if (collapse && !el._flyHidden) { const r0 = el.getBoundingClientRect(); if (r0.width) good = r0; } // 先量好落地位置
      hide(el);
      hidden = el;
    }
    const r = el ? el.getBoundingClientRect() : null;
    if (r && r.width) good = r;
    return good || fallback();
  };
  const land = () => { landed = true; if (hidden) show(hidden); };
  const go = () => flyer.fly({ file, mode, from, to: target, ms, onLand: land }).catch((e) => { console.warn(e); land(); });
  // 起飛前目的地先藏起來，不然牌會先出現在終點
  target();
  // 從小人手上丟出去：手先揮起來，舉到最高時牌才離手
  if (from.fig && dealer) {
    const th = dealer.throwTo(delay, target());
    if (th) { from = th.from; delay = th.release; }
  }
  if (delay) setTimeout(go, delay); else go();
}
// 發牌機彈牌的位置 (沒有發牌機就從牌桌中心)
const mobScale = () => (innerWidth <= 600 || innerHeight <= 500 ? 0.6 : 1); // 手機上發牌機、飛出的牌縮小
function dealerRect(h) {
  const r = centerRect($('center'), h * mobScale());
  return dealer ? { ...r, fig: true } : r;
}
function centerRect(el, h, dx = 0) {
  const b = el.getBoundingClientRect();
  return { left: b.left + b.width / 2 - h * 0.375 + dx, top: b.top + b.height / 2 - h / 2, width: h * 0.75, height: h };
}
function tileName(t) {
  if (t < 27) return NUM[t % 9] + SUIT[Math.floor(t / 9)];
  if (t < 34) return ['東', '南', '西', '北', '紅中', '發財', '白板'][t - 27];
  return FLOWER[t - 34];
}

// ---------- 畫面差異更新 ----------
// 重畫時不整排刪掉重建，而是沿用原本的元素、只改有變的屬性。
// 牌面是 SVG 背景圖，元素一旦重建，手機瀏覽器會重新繪製而閃一下；沿用元素就不會。
function morph(o, n) {
  if (o.nodeType === 3) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; return; }
  for (const a of [...o.attributes]) if (!n.hasAttribute(a.name)) o.removeAttribute(a.name);
  for (const a of n.attributes) if (o.getAttribute(a.name) !== a.value) o.setAttribute(a.name, a.value);
  if (o._flyHidden === 'collapse') o.style.display = 'none'; else if (o._flyHidden) o.style.visibility = 'hidden'; // 飛牌還沒落地：重畫時不能讓這張牌先露出來 (手牌會閃一下)
  o.onclick = n.onclick;
  patchChildren(o, [...n.childNodes]);
}
// 左右玩家的牌河長到碰到中央發牌機時，把最舊的牌從畫面上移除
function trimPoolAtDealer(pool) {
  const c = $('center').getBoundingClientRect();
  const R = 60 * mobScale(), cx = c.left + c.width / 2, cy = c.top + c.height / 2;
  const hit = () => [...pool.children].some((t) => {
    const r = t.getBoundingClientRect();
    return r.right > cx - R && r.left < cx + R && r.bottom > cy - R && r.top < cy + R;
  });
  while (pool.children.length > 1 && hit()) pool.firstElementChild.remove();
}

function patchChildren(parent, nodes) {
  const old = [...parent.childNodes];
  nodes.forEach((n, k) => {
    const o = old[k];
    if (!o) parent.appendChild(n);
    else if (o.nodeType === n.nodeType && o.nodeName === n.nodeName) morph(o, n);
    else parent.replaceChild(n, o);
  });
  for (let k = nodes.length; k < old.length; k++) old[k].remove();
}

const CHECK = new URLSearchParams(location.search).get('check') === 'auto'; // check
function send(o) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); }

// ---------- 登入 ----------
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
let me = null, hall = null, kicked = false, clientVersion = null;
$('name').value = localStorage.getItem('mj_name') || '';
$('email').value = localStorage.getItem('mj_email') || '';

function show(id) {
  for (const k of ['login', 'hall', 'profile', 'lobby', 'game']) $(k).classList.toggle('hidden', k !== id);
}

$('loginForm').onsubmit = (e) => {
  e.preventDefault();
  const name = $('name').value.trim();
  const email = $('email').value.trim().toLowerCase();
  if (!name) return ($('loginErr').textContent = '請輸入暱稱');
  if (!EMAIL_RE.test(email)) return ($('loginErr').textContent = '帳號必須是有效的 email');
  $('loginErr').textContent = '';
  connect(name, email);
};

$('logoutBtn').onclick = $('profileLogout').onclick = () => {
  localStorage.removeItem('mj_email');
  me = null;
  setBulletinOpen(false);
  bulletin = { posts: [], openCount: 0 };
  profileOpen = false;
  if (ws) { ws.onclose = null; ws.close(); }
  show('login');
};

/* ---------- 揪團布告欄 ---------- */
let bulletin = { posts: [], openCount: 0 };
function bulletinOpen() { return !$('bulletinDrawer').classList.contains('hidden'); }
function setBulletinOpen(on) {
  $('bulletinDrawer').classList.toggle('hidden', !on);
  $('bulletinMask').classList.toggle('hidden', !on);
  if (on) { renderBulletin(); $('bulletinInput').focus(); }
}
function timeAgo(ts) {
  const m = Math.floor((Date.now() - ts) / 60000);
  return m < 1 ? '剛剛' : m < 60 ? `${m} 分鐘前` : `${Math.floor(m / 60)} 小時前`;
}
function renderBulletin() {
  document.querySelectorAll('.bulletinBtn').forEach((b) => { b.textContent = `📢 揪團布告欄 (${bulletin.openCount})`; });
  if (!bulletinOpen()) return;
  const list = $('bulletinList');
  // 重畫前記住每則留言框的內容與焦點，避免別人留言時打到一半的字被清掉
  const drafts = {};
  list.querySelectorAll('form.breply').forEach((f) => { drafts[f.dataset.id] = f.querySelector('input').value; });
  const focused = document.activeElement && document.activeElement.closest && document.activeElement.closest('form.breply');
  const focusId = focused ? focused.dataset.id : null;
  list.innerHTML = '';
  if (!bulletin.posts.length) list.innerHTML = '<p class="hint">還沒有人發文，來揪第一團吧！</p>';
  for (const p of bulletin.posts) {
    const el = document.createElement('div');
    el.className = 'bpost' + (p.open ? '' : ' closed');
    const reps = p.replies.map((r) => `<li><b>${escapeHtml(r.name)}</b>：${escapeHtml(r.text)}</li>`).join('');
    el.innerHTML = `<div class="bmeta"><b>${escapeHtml(p.name)}</b> · ${timeAgo(p.ts)}${p.open ? '' : ' · <em>已結束</em>'}</div>
      <div class="btext">${escapeHtml(p.text)}</div>
      <div class="bacts">${p.open ? `<button type="button" class="bplus${p.iPlus ? ' on' : ''}">＋1 要的 (${p.plus})</button>` : `<span class="hint">${p.plus} 人要</span>`}${p.open && p.mine ? '<button type="button" class="ghost small bend">結束徵人</button>' : ''}</div>
      ${reps ? `<ul class="breplies">${reps}</ul>` : ''}
      ${p.open ? `<form class="breply" data-id="${p.id}"><input maxlength="50" placeholder="留言..." autocomplete="off"><button>送出</button></form>` : ''}`;
    const plus = el.querySelector('.bplus');
    if (plus) plus.onclick = () => send({ type: 'bulletinReply', id: p.id, plus: true });
    const end = el.querySelector('.bend');
    if (end) end.onclick = () => send({ type: 'bulletinClose', id: p.id });
    const f = el.querySelector('form.breply');
    if (f) {
      const inp = f.querySelector('input');
      if (drafts[p.id]) inp.value = drafts[p.id];
      f.onsubmit = (e) => {
        e.preventDefault();
        const text = inp.value.trim();
        if (!text) return;
        inp.value = '';
        send({ type: 'bulletinReply', id: p.id, text });
      };
    }
    list.appendChild(el);
  }
  if (focusId) { const i = list.querySelector(`form.breply[data-id="${focusId}"] input`); if (i) i.focus(); }
}
document.querySelectorAll('.bulletinBtn').forEach((b) => { b.onclick = () => setBulletinOpen(true); });
$('bulletinClose').onclick = $('bulletinMask').onclick = () => setBulletinOpen(false);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && bulletinOpen()) setBulletinOpen(false); });
$('bulletinForm').onsubmit = (e) => {
  e.preventDefault();
  const text = $('bulletinInput').value.trim();
  if (!text) return;
  $('bulletinInput').value = '';
  send({ type: 'bulletinPost', text });
};
function connect(name, email) {
  if (ws) { ws.onclose = null; ws.close(); }
  kicked = false;
  $('loginBtn').disabled = true;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}`);
  ws.onopen = () => { send({ type: 'login', name, email, check: CHECK ? 'auto' : undefined }); if (eyeOn) send({ type: 'eye', on: true }); };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'loggedIn') {
      // 重新連線時發現網頁程式已更新 (例如伺服器改版重啟)：重新整理頁面載入新版，之後會自動登入
      if (clientVersion && m.version && m.version !== clientVersion) { location.reload(); return; }
      clientVersion = m.version;
      me = m.me;
      localStorage.setItem('mj_name', me.name);
      localStorage.setItem('mj_email', me.email);
      $('loginBtn').disabled = false;
    } else if (m.type === 'bulletin') {
      bulletin = m; renderBulletin();
    } else if (m.type === 'loginError') {
      $('loginErr').textContent = m.text;
      $('loginBtn').disabled = false;
      ws.onclose = null;
      ws.close();
    } else if (m.type === 'hall') {
      if (S) profileOpen = false;
      S = null; hall = m; renderHall();
      // 回到大廳：發牌機氣泡和其他對話框都收掉，不留在大廳畫面上
      dealerShout.text = null; dealerShout.until = 0; dealerShout.nag = false;
      hideDealerSay();
      $('sayLayer').querySelectorAll('.say').forEach((e) => e.remove());
      for (const k of Object.keys(sayEls)) delete sayEls[k];
    }
    else if (m.type === 'state') { S = m; hallVariant = VARIANT_SHORT[m.variant] ? m.variant : hallVariant; render(); }
    else if (m.type === 'toast') toast(m.text);
    else if (m.type === 'say') showSay(m);
    else if (m.type === 'dealerShout') { if (S) { Object.assign(dealerShout, { text: m.text, until: Date.now() + 2200, nag: false }); syncDealerSay(); setTimeout(syncDealerSay, 2250); } }
    else if (m.type === 'dealerNag') { if (S && ['discard', 'lastDraw', 'claim'].includes(S.phase)) showDealerNag(m.text); }
    else if (m.type === 'specJoin') showSpecJoin(m.name);
    else if (m.type === 'recommend') {
      if (!S || S.phase !== 'discard' || S.turn !== S.you) return;
      advice = { key: m.key, tile: m.tile, danger: new Set(m.danger || []), safe: new Set(m.safe || []) };
      renderGame();
    }
    else if (m.type === 'habitFile') downloadFile(m);
    else if (m.type === 'habitRadar') renderRadar(m.data);
    else if (m.type === 'kicked') kicked = true;
  };
  ws.onclose = () => {
    S = null;
    $('loginBtn').disabled = false;
    show('login');
    $('loginErr').textContent = kicked ? '此帳號已在其他視窗登入' : '連線中斷，請重新登入';
  };
}

// 重新整理頁面時，用上次的暱稱與帳號自動登入
if ($('name').value && EMAIL_RE.test($('email').value)) connect($('name').value.trim(), $('email').value.trim().toLowerCase());

// ---------- 大廳 ----------
const VARIANT_SHORT = { american: '美麻', taiwan: '台麻', texas: '德麻' };
const VARIANT_INTRO = {
  american: [
    '美麻：手牌換三張',
    '十六張麻將為底，莊家開局可與其他玩家交換手牌，每次換三張，最多兩次。',
    '支援 MIGI（前兩巡無吃碰可喊）、嚦咕嚦咕、八仙過海、七搶一等特殊牌型。',
  ],
  taiwan: [
    '台麻：經典十六張',
    '正統台灣十六張麻將規則，無額外變體機制，考驗純粹的做牌與防守功力。',
    '支援 MIGI（前兩巡無吃碰可喊）、嚦咕嚦咕、八仙過海、七搶一等特殊牌型。',
  ],
  texas: [
    '德麻：公牌五選三',
    '開局閒家 13 張、莊家 14 張，場上共有 5 張全體共用的「公牌」（第 1、4、8 巡依序翻開 3/1/1 張）。',
    '公牌不可打出亦不可吃碰槓，胡牌時須從公牌任選 3 張搭配手牌，湊齊 17 張（5 搭 1 對）。',
  ],
};
let hallVariant = VARIANT_SHORT[localStorage.getItem('mj_hall_variant')] ? localStorage.getItem('mj_hall_variant') : 'american';
function setHallVariant(v) {
  hallVariant = v;
  localStorage.setItem('mj_hall_variant', v);
  if (hall) renderHall();
}
document.querySelectorAll('#folderTabs .ftab').forEach((b) => { b.onclick = () => setHallVariant(b.dataset.variant); });
function renderHall() {
  show(profileOpen ? 'profile' : 'hall');
  $('hallMe').textContent = $('profileMe').textContent = `👤 ${me.name}`;
  $('hallMe').title = '前往玩家頁面';
  $('profileMe').title = me.email;
  const list = $('roomList');
  list.innerHTML = '';
  document.querySelectorAll('#folderTabs .ftab').forEach((b) => {
    const on = b.dataset.variant === hallVariant;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on);
  });
  $('hallIntro').innerHTML = VARIANT_INTRO[hallVariant].map((t) => `<p>${escapeHtml(t)}</p>`).join('');
  const rooms = hall.rooms.filter((r) => r.variant === hallVariant);
  $('hallCount').textContent = `${rooms.length} / ${hall.max}`;
  const vb = (hall.variantBoards || {})[hallVariant] || { board: [], taiBoard: [] };
  if (pageVariant !== hallVariant) { pageVariant = hallVariant; boardPage = 0; taiPage = 0; }
  renderBoard(vb.board);
  renderMe(hall.board || [], hall.achievements || []); // 個人化頁面：所有麻將加總
  renderTaiBoard(vb.taiBoard);
  for (const r of rooms) {
    const card = document.createElement('div');
    card.className = 'roomcard' + (r.mine ? ' mine' : '');
    const status = r.state === 'playing' ? '<span class="tag playing">遊戲中</span>' : '<span class="tag waiting">等待中</span>';
    const seats = r.players.map((n) => `<li>${n ? escapeHtml(n) : '<em>空位</em>'}</li>`).join('');
    const specText = r.spectators ? ` <span class="spec-count">(${r.spectators} 人觀戰)</span>` : '';
    card.innerHTML = `<div class="rtitle">${escapeHtml(r.title)} ${status}</div><div class="rcount">${r.count} / 4 人${specText}</div><ul>${seats}</ul>`;
    const b = document.createElement('button');
    if (r.mine) {
      b.textContent = '回到房間';
      b.onclick = () => send({ type: 'joinRoom', room: r.id });
    } else if (r.state === 'playing') {
      b.textContent = '觀戰';
      b.className = 'spectate-btn';
      b.onclick = () => send({ type: 'spectate', room: r.id });
    } else if (r.count >= 4) {
      b.textContent = '已滿';
      b.disabled = true;
    } else {
      b.textContent = '加入';
      b.onclick = () => send({ type: 'joinRoom', room: r.id });
    }
    card.appendChild(b);
    list.appendChild(card);
  }
  // 「＋」按鈕：這種麻將最多 hall.max 間房
  if (rooms.length < hall.max) {
    const add = document.createElement('button');
    add.type = 'button';
    add.id = 'createBtn';
    add.className = 'roomadd';
    add.setAttribute('aria-label', '開新房間');
    add.title = '開新房間';
    add.textContent = '＋';
    add.onclick = () => send({ type: 'create', variant: hallVariant });
    list.appendChild(add);
  }
}

// ---------- 計分板 ----------
const money = (n) => (n > 0 ? '+' : '') + n.toLocaleString();
const sign = (n) => (n > 0 ? 'pos' : n < 0 ? 'neg' : '');
// 金額拆分：跟玩家 / 跟電腦
const split = (p) => `<div class="msplit"><span>玩家 <i class="${sign(p.moneyVsHuman)}">${money(p.moneyVsHuman)}</i></span><span>電腦 <i class="${sign(p.moneyVsBot)}">${money(p.moneyVsBot)}</i></span>${p.moneyLegacy ? `<span>舊 <i class="${sign(p.moneyLegacy)}">${money(p.moneyLegacy)}</i></span>` : ''}</div>`;
const pctText = (r) => (r == null ? '—' : (r * 100).toFixed(1) + '%');
// 真人顯示「暱稱(email)」，暱稱為該 email 最新登入時的暱稱
const who = (p) => `${p.bot ? '🤖 ' : ''}${escapeHtml(p.name)}${p.email ? `<span class="em">(${escapeHtml(p.email)})</span>` : ''}${p.you ? '（你）' : ''}`;

function renderPodium(podium, list, bodyHtml, onSelect, emptyText, hide) {
  podium.innerHTML = '';
  if (hide) return;
  if (!list.length) {
    podium.innerHTML = `<p class="hint">${emptyText}</p>`;
    return;
  }
  // 頒獎台：第二名在左、第一名在中間最高、第三名在右
  const medals = ['🥇', '🥈', '🥉'];
  for (const rank of [1, 0, 2]) {
    const p = list[rank];
    const col = document.createElement('div');
    col.className = `pcol r${rank + 1}`;
    if (p) {
      col.innerHTML = `<div class="pcard${p.you ? ' you' : ''}"><div class="medal">${medals[rank]}</div>` +
        `<div class="pname">${who(p)}</div>${bodyHtml(p)}</div>` +
        `<div class="step">${rank + 1}</div>`;
      col.querySelector('.pcard').onclick = () => onSelect(p, rank + 1);
    } else col.innerHTML = '<div class="pcard empty"></div><div class="step"></div>';
    podium.appendChild(col);
  }
}

// 分頁：每頁 15 筆；第 1 頁前三名用頒獎台，其餘（含後續頁）用列表，名次為全榜名次
const PAGE_SIZE = 15;
let pageVariant = null, boardPage = 0, taiPage = 0;
function renderPager(box, total, page, onGo) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  box.innerHTML = '';
  if (pages <= 1) return;
  const btn = (label, to, disabled) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ghost';
    b.textContent = label;
    b.disabled = disabled;
    b.onclick = () => onGo(to);
    box.appendChild(b);
  };
  btn('‹ 上一頁', page - 1, page === 0);
  const t = document.createElement('span');
  t.className = 'pageinfo';
  t.textContent = `第 ${page + 1} / ${pages} 頁（共 ${total} 筆）`;
  box.appendChild(t);
  btn('下一頁 ›', page + 1, page >= pages - 1);
}
function renderBoard(list) {
  const rest = $('rankList');
  rest.innerHTML = '';
  boardPage = Math.min(boardPage, Math.max(0, Math.ceil(list.length / PAGE_SIZE) - 1));
  const start = boardPage * PAGE_SIZE;
  renderPodium(
    $('podium'),
    list,
    (p) => `<div class="pmoney ${p.money >= 0 ? 'pos' : 'neg'}">${money(p.money)}</div>${split(p)}`,
    showStats,
    '還沒有任何戰績，打完一局後就會出現。',
    boardPage > 0,
  );
  renderPager($('rankPager'), list.length, boardPage, (pg) => { boardPage = pg; renderBoard(list); });
  list.slice(boardPage === 0 ? 3 : start, start + PAGE_SIZE).forEach((p, i) => {
    const k = (boardPage === 0 ? 3 : start) + i - 3;
    const row = document.createElement('div');
    row.className = 'rankrow' + (p.you ? ' you' : '');
    row.innerHTML = `<span class="rk">${k + 4}</span><span class="nm">${who(p)}</span><span class="rmoney"><b class="${p.money >= 0 ? 'pos' : 'neg'}">${money(p.money)}</b>${split(p)}</span>`;
    row.onclick = () => showStats(p, k + 4);
    rest.appendChild(row);
  });
}

// 戰績明細 (計分板的彈窗和個人化頁面共用)
function statGridHtml(p) {
  const vs = (o) => `${pctText(o.rate)} <small>（${o.w} 勝 ${o.l} 負）</small>`;
  return `<div class="statgrid">
      <div class="wide"><span>總金額 = 跟玩家輸贏 + 跟電腦輸贏</span>
        <b class="${p.money >= 0 ? 'pos' : 'neg'}">${money(p.money)}</b>
        <small>= 跟玩家 <i class="${sign(p.moneyVsHuman)}">${money(p.moneyVsHuman)}</i> ＋ 跟電腦 <i class="${sign(p.moneyVsBot)}">${money(p.moneyVsBot)}</i>${p.moneyLegacy ? ` ＋ 舊紀錄（未分類） <i class="${sign(p.moneyLegacy)}">${money(p.moneyLegacy)}</i>` : ''}</small></div>
      <div><span>總勝率</span><b>${pctText(p.winRate)} <small>（${p.wins} 胡 / ${p.hands} 局）</small></b></div>
      <div><span>跟玩家勝率</span><b>${vs(p.vsHuman)}</b></div>
      <div><span>跟電腦勝率</span><b>${vs(p.vsBot)}</b></div>
      <div><span>自摸次數</span><b>${p.selfDraws}</b></div>
      <div><span>放槍次數</span><b>${p.dealIns}</b></div>
      <div><span>最高台數</span><b>${p.maxTai || 0} 台</b></div>
    </div>`;
}

function showStats(p, rank) {
  const m = $('statModal');
  m.innerHTML = `<div class="box">
    <h2>第 ${rank} 名　${who(p)}</h2>
    ${statGridHtml(p)}
    <p class="hint">總勝率 = 胡牌局數 ÷ 參與局數。跟玩家／電腦勝率 = 和真人／電腦之間有輸贏的次數中，自己贏的比例（胡牌時贏每位付錢的人，付錢時輸給胡牌的人）。</p>
    <button id="statClose">關閉</button>
  </div>`;
  m.classList.remove('hidden');
  $('statClose').onclick = () => m.classList.add('hidden');
  m.onclick = (e) => { if (e.target === m) m.classList.add('hidden'); };
}

// ---------- 個人化頁面 ----------
let hallTab = 'board';
function setHallTab(t) {
  hallTab = t;
  $('boardPane').classList.toggle('hidden', t !== 'board');
  $('taiPane').classList.toggle('hidden', t !== 'tai');
  $('tabBoard').classList.toggle('active', t === 'board');
  $('tabTai').classList.toggle('active', t === 'tai');
}
// ---------- 玩家頁面 (個人化、成就、收藏) ----------
let profileOpen = false, profileTab = 'me';
function setProfileTab(t) {
  profileTab = t;
  $('mePane').classList.toggle('hidden', t !== 'me');
  $('achPane').classList.toggle('hidden', t !== 'ach');
  $('colPane').classList.toggle('hidden', t !== 'col');
  $('tabMe').classList.toggle('active', t === 'me');
  $('tabAch').classList.toggle('active', t === 'ach');
  $('tabCol').classList.toggle('active', t === 'col');
  if (t === 'me') send({ type: 'habitRadar' });
}
function openProfile() {
  if (!me || !hall) return;
  profileOpen = true;
  show('profile');
  setProfileTab(profileTab);
}
function openHall() {
  profileOpen = false;
  if (me && hall) show('hall');
}
$('hallTitle').onclick = $('profileHall').onclick = openHall;
$('hallMe').onclick = openProfile;
// 打牌習慣六角雷達圖 (Chart.js 從 CDN 載入，載入失敗就不顯示圖)
let radarChart = null;
function renderRadar(data) {
  const empty = $('radarEmpty');
  const canvas = $('habitRadar');
  if (radarChart) { radarChart.destroy(); radarChart = null; }
  canvas.classList.toggle('hidden', !data);
  empty.classList.toggle('hidden', !!data);
  if (!data || typeof Chart === 'undefined') return;
  const luck = data.values[5];
  const labels = data.labels.map((l, i) => (i === 5 ? `${l} (${luck >= 50 ? '順風' : '逆風'})` : l));
  radarChart = new Chart(canvas.getContext('2d'), {
    type: 'radar',
    data: {
      labels,
      datasets: [
        {
          label: '目前表現',
          data: data.values,
          backgroundColor: 'rgba(56, 189, 248, 0.28)',
          borderColor: '#38bdf8',
          borderWidth: 2.5,
          pointBackgroundColor: data.values.map((v, i) => (i === 5 && v < 50 ? '#f87171' : '#38bdf8')),
          pointBorderColor: '#fff',
          pointRadius: 4,
          order: 1,
        },
        {
          label: '50 分基準線',
          data: [50, 50, 50, 50, 50, 50],
          fill: false,
          backgroundColor: 'transparent',
          borderColor: '#fbbf24',
          borderWidth: 2,
          borderDash: [6, 5],
          pointRadius: 0,
          pointHoverRadius: 0,
          order: 2,
        },
      ],
    },
    options: {
      responsive: true,
      scales: {
        r: {
          min: 0, max: 100,
          ticks: { stepSize: 25, color: '#94a3b8', backdropColor: 'transparent', font: { size: 11 } },
          grid: { color: 'rgba(148, 163, 184, 0.25)' },
          angleLines: { color: 'rgba(148, 163, 184, 0.3)' },
          pointLabels: { color: '#f1f5f9', font: { size: 13, weight: 'bold' } },
        },
      },
      plugins: {
        legend: { position: 'bottom', labels: { color: '#cbd5e1', padding: 16, usePointStyle: true } },
        tooltip: {
          callbacks: {
            label(ctx) {
              if (ctx.datasetIndex === 1) return ' 基準線: 50 分';
              const diff = ctx.raw - 50;
              return ` ${ctx.dataset.label}: ${ctx.raw} 分 (相對基準 ${diff >= 0 ? '+' : ''}${diff})`;
            },
          },
        },
      },
    },
  });
}
$('tabBoard').onclick = () => setHallTab('board');
$('tabTai').onclick = () => setHallTab('tai');
$('tabMe').onclick = () => setProfileTab('me');
$('tabAch').onclick = () => setProfileTab('ach');
$('tabCol').onclick = () => setProfileTab('col');

// ---------- 台數排行榜 ----------
function renderTaiBoard(list) {
  const box = $('taiList');
  box.innerHTML = '';
  taiPage = Math.min(taiPage, Math.max(0, Math.ceil(list.length / PAGE_SIZE) - 1));
  const start = taiPage * PAGE_SIZE;
  renderPodium(
    $('taiPodium'),
    list,
    (p) => `<div class="pmoney ptai">${p.maxTai} 台</div>`,
    showTaiStats,
    '還沒有 15 台以上的紀錄，胡牌後就會出現。',
    taiPage > 0,
  );
  renderPager($('taiPager'), list.length, taiPage, (pg) => { taiPage = pg; renderTaiBoard(list); });
  list.slice(taiPage === 0 ? 3 : start, start + PAGE_SIZE).forEach((p, i) => {
    const k = (taiPage === 0 ? 3 : start) + i - 3;
    const row = document.createElement('div');
    row.className = 'tairow' + (p.you ? ' you' : '');
    row.innerHTML =
      `<span class="tairk">${k + 4}</span>` +
      `<span class="tainm">${who(p)}</span>` +
      `<span class="taitai">${p.maxTai} 台</span>`;
    row.onclick = () => showTaiStats(p, k + 4);
    box.appendChild(row);
  });
}

function showTaiStats(p, rank) {
  const m = $('statModal');
  const rows = p.maxTaiItems.length
    ? p.maxTaiItems.map((it) => `<div><span>${escapeHtml(it.name)}</span><b>${it.tai} 台</b></div>`).join('')
    : '<p class="hint">沒有牌型細節（歷史資料）。</p>';
  m.innerHTML = `<div class="box">
    <h2>第 ${rank} 名　${who(p)}</h2>
    <p class="taibig">🔥 ${p.maxTai} 台</p>
    <div class="statgrid">${rows}</div>
    <button id="statClose">關閉</button>
  </div>`;
  m.classList.remove('hidden');
  $('statClose').onclick = () => m.classList.add('hidden');
  m.onclick = (e) => { if (e.target === m) m.classList.add('hidden'); };
}

// 打牌習慣：向伺服器要檔案，收到後用 Blob 觸發瀏覽器下載
$('habitMd').onclick = () => send({ type: 'habitExport', fmt: 'md' });
$('habitJson').onclick = () => send({ type: 'habitExport', fmt: 'json' });
$('habitClear').onclick = async () => {
  const yes = await confirmDialog({
    title: '清除打牌紀錄？',
    body: '<p>會刪除你這個帳號所有的打牌習慣紀錄，<b>無法復原</b>。計分板的戰績與成就不受影響。</p>',
    ok: '清除',
    cancel: '取消',
    danger: true,
  });
  if (yes) send({ type: 'habitClear' });
};
function downloadFile({ filename, content, fmt }) {
  const type = fmt === 'json' ? 'application/json' : 'text/markdown';
  const url = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderMe(list, achievements) {
  const empty = {
    money: 0, moneyVsHuman: 0, moneyVsBot: 0, moneyLegacy: 0, hands: 0, wins: 0, selfDraws: 0, dealIns: 0, winRate: null,
    vsHuman: { w: 0, l: 0, rate: null }, vsBot: { w: 0, l: 0, rate: null }, ach: {}, tiles: {},
  };
  const p = list.find((x) => x.you) || empty;
  $('meStats').innerHTML = statGridHtml(p);
  const done = achievements.filter((a) => p.ach[a.name] > 0);
  const todo = achievements.filter((a) => !(p.ach[a.name] > 0));
  const item = (a, n) => `<div class="ach ${n ? 'done' : 'todo'}"><span class="atai">${a.tai} 台</span><span class="aname">${n ? '✅' : '🔒'} ${escapeHtml(a.name)}</span>${n ? `<span class="acnt">×${n}</span>` : ''}</div>`;
  $('achList').innerHTML =
    `<h4>已完成 ${done.length} / ${achievements.length}</h4><div class="achgrid">${done.map((a) => item(a, p.ach[a.name])).join('') || '<p class="hint">還沒有完成的成就。</p>'}</div>` +
    `<h4>未完成 ${todo.length}</h4><div class="achgrid">${todo.map((a) => item(a, 0)).join('') || '<p class="hint">全部完成了！🎉</p>'}</div>`;
  renderCollection(p.tiles || {});
}

// 收藏：萬、筒、條各 9 張加上 7 種字牌 (不含花牌)，胡過的牌點亮並顯示次數
function renderCollection(tiles) {
  const groups = [['萬子', 0, 9], ['筒子', 9, 18], ['條子', 18, 27], ['字牌', 27, 34]];
  const got = Array.from({ length: 34 }, (_, t) => t).filter((t) => tiles[t] > 0).length;
  const box = $('colList');
  box.innerHTML = `<h4>已收藏 ${got} / 34</h4>`;
  for (const [title, a, b] of groups) {
    const h = document.createElement('h4');
    h.textContent = title;
    const grid = document.createElement('div');
    grid.className = 'colgrid';
    for (let t = a; t < b; t++) {
      const n = tiles[t] || 0;
      const cell = document.createElement('div');
      cell.className = 'colcell ' + (n ? 'done' : 'todo');
      cell.appendChild(tileEl(t));
      if (n) { const c = document.createElement('span'); c.className = 'colcnt'; c.textContent = '×' + n; cell.appendChild(c); }
      grid.appendChild(cell);
    }
    box.append(h, grid);
  }
}
$('leaveBtn').onclick = async () => {
  const yes = await confirmDialog({
    title: '要離開房間嗎？',
    body: '<p>遊戲還沒開始，離開後會<b>讓出座位</b>。</p><p>你是最後一位玩家的話，房間會被關閉。</p>',
    ok: '離開房間',
    cancel: '留在房間',
    danger: true,
  });
  if (yes) send({ type: 'leave' });
};

// 確認視窗：回傳 Promise<boolean>。點背景、按 Esc 都算取消
function confirmDialog({ title, body, ok = '確定', cancel = '取消', danger = false }) {
  const m = $('confirmModal');
  $('confirmTitle').textContent = title;
  $('confirmBody').innerHTML = body;
  $('confirmOk').textContent = ok;
  $('confirmOk').className = danger ? 'danger' : '';
  $('confirmCancel').textContent = cancel;
  m.classList.remove('hidden');
  $('confirmCancel').focus();
  return new Promise((resolve) => {
    const done = (v) => {
      m.classList.add('hidden');
      document.removeEventListener('keydown', onKey);
      m.onclick = $('confirmOk').onclick = $('confirmCancel').onclick = null;
      resolve(v);
    };
    const onKey = (e) => { if (e.key === 'Escape') done(false); if (e.key === 'Enter') done(true); };
    document.addEventListener('keydown', onKey);
    $('confirmOk').onclick = () => done(true);
    $('confirmCancel').onclick = () => done(false);
    m.onclick = (e) => { if (e.target === m) done(false); };
  });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- 渲染 ----------
function render() {
  $('login').classList.add('hidden');
  $('hall').classList.add('hidden');
  if (S.state === 'lobby') {
    $('game').classList.add('hidden');
    $('lobby').classList.remove('hidden');
    renderLobby();
  } else {
    $('lobby').classList.add('hidden');
    $('game').classList.remove('hidden');
    renderGame();
  }
}

function renderLobby() {
  $('lobbyRoom').textContent = S.title;
  const box = $('lobbySeats');
  box.innerHTML = '';
  const isHost = S.host === S.you;
  S.seats.forEach((s, i) => {
    const d = document.createElement('div');
    d.className = 'lseat';
    d.innerHTML = `<span>座位 ${i + 1}：${s ? s.name + (i === S.you ? '（你）' : '') + (i === S.host ? ' 👑' : '') : '<em>空位</em>'}</span>`;
    if (s && s.bot && isHost) {
      const b = document.createElement('button');
      b.textContent = '移除';
      b.onclick = () => send({ type: 'removebot', seat: i });
      d.appendChild(b);
    }
    box.appendChild(d);
  });
  const full = S.seats.every(Boolean);
  $('addBotBtn').disabled = !isHost || full;
  $('startBtn').disabled = !isHost || !full;
  $('startBtn').textContent = isHost ? '開始遊戲' : '等待房主開始';
}
$('addBotBtn').onclick = () => send({ type: 'addbot' });
$('startBtn').onclick = () => send({ type: 'start' });

// 蓋著的牌：用牌背圖，大小跟同位置的正面牌一致
function backEl(extra = '') {
  const e = document.createElement('div');
  e.className = 'tile back-t ' + extra;
  return e;
}

// 德麻公牌：左上角標「公」
function pubMark(e, t) {
  e.title = `公牌 ${tileName(t)}`;
  e.appendChild(Object.assign(document.createElement('span'), { className: 'pub-mark', textContent: '公' }));
  return e;
}
// 胡牌時的手牌：手牌加上實際用到的公牌 (沒用到的不顯示)，依牌面排序，公牌標「公」
function hand_with_pub(hand, used, cls) {
  const items = hand.map((t) => [t, false]);
  (used || []).forEach((t) => items.push([t, true]));
  items.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  return items.map(([t, p]) => (p ? pubMark(tileEl(t, `${cls} pub`), t) : tileEl(t, cls)));
}
function meldEl(m) {
  const d = document.createElement('div');
  d.className = 'meld';
  m.tiles.forEach((t, k) => {
    // 暗槓：對手收到的是 null，全部蓋牌；自己看得到牌面，兩端仍以蓋牌表示
    if (t === null || (m.type === 'angang' && (k === 0 || k === 3))) {
      d.appendChild(backEl());
      return;
    }
    const e = tileEl(t, 'sm' + (m.claimed === k ? ' claimed' : ''));
    d.appendChild(e);
  });
  return d;
}
function renderGame() {
  updateUnread();
  const isSpectator = !!S.spectating;
  const me = S.you;
  const swapMode = ((S.phase === 'swapSelect' && !S.seats[me].confirmed) || (S.phase === 'swapAsk' && S.swapLeft > 0)) && !isSpectator; // 我正在選要蓋的 3 張牌
  const pickMode = false; // 取牌改為系統自動隨機取；原條件：S.phase === 'swapPick' && S.turn === me && !isSpectator; // 輪到我取牌
  // swapAsk 與 swapSelect 視為同一階段，讓非莊家在莊家按換牌前先選的牌不會被清掉
  const keyPhase = (S.phase === 'swapAsk' || S.phase === 'swapSelect') ? 'swapSel' : S.phase;
  const key = `${S.handNo}-${keyPhase}-${S.swapLeft}-${pickMode ? S.turn : ''}`;
  if (key !== swapKey) { swapKey = key; swapSel = []; swapPicks = {}; }
  // 換牌取牌：某一家只剩一張蓋牌可取時，直接幫玩家選好
  const forcedPicks = [];
  if (pickMode) {
    for (let p = 0; p < 4; p++) {
      if (p === me || !S.seats[p].cover) continue;
      const left = S.seats[p].cover.map((has, k) => (has ? k : -1)).filter((k) => k >= 0);
      if (left.length === 1) { swapPicks[p] = left[0]; forcedPicks.push(p); }
    }
  }
  const rel = (k) => (me + k) % 4; // k: 0 自己, 1 下家(右), 2 對家, 3 上家(左)

  const specBadge = isSpectator
    ? `<span class="tag spectating-tag">${S.tingViewer ? '👀 眼牌中・觀看他人手牌' : '👀 觀戰中'}</span>`
    : (S.watchedBy && S.watchedBy.length ? `<span class="tag spectating-tag">👀 ${S.watchedBy.join('、')}正在觀看您的手牌</span>` : '');
  const specCountText = isSpectator && S.spectatorCount > 1 ? `<span class="opt">(${S.spectatorCount} 人觀戰)</span>` : '';
  const backBtnText = isSpectator && !S.tingViewer ? '離開觀戰' : '回大廳';

  $('topbar').innerHTML = `<button id="backHallBtn" class="ghost small">${backBtnText}</button>${specBadge}<span>${S.title}</span>${specCountText}<span>第 ${S.jiang} 將 ・ ${WINDS[S.round]}風圈 ・ 第 ${S.handNo} 局</span>` +
    `<span>莊家：${S.seats[S.dealer].name}</span>` +
    (S.breakInfo ? `<span class="opt2">開門：${S.seats[S.breakInfo.owner].name} 牌牆第 ${S.breakInfo.stack} 墩</span>` : '') +
    `<span>剩餘牌數：${S.wall}</span><span class="opt">底${S.base} / 每台${S.taiValue}</span>` +
    (VOICE_OK ? (() => { const on = voiceOn && !!zhVoice; return `<button id="voiceToggle" class="ghost small${on ? ' on' : ''}" title="打牌、吃、碰、胡時念出來" aria-label="${on ? '語音開' : '語音關'}">${on ? '🔊<span class="lbl"> 語音開</span>' : '🔇<span class="lbl"> 語音關</span>'}</button>`; })() : '') +
    `<button id="chatToggle" class="ghost small" aria-label="聊天">💬<span class="lbl"> 聊天</span>${chatUnread ? `<b class="dot">${chatUnread}</b>` : ''}</button>`;
  if (VOICE_OK) $('voiceToggle').onclick = () => toggleVoicePanel();
  $('chatToggle').onclick = () => {
    document.body.classList.toggle('chat-open');
    chatUnread = 0;
    chatSeen = S.chat.length;
    renderGame();
  };

  $('backHallBtn').onclick = async () => {
    if (isSpectator && !S.tingViewer) {
      send({ type: 'leave' });
      return;
    }
    const alone = S.seats.every((x, k) => k === S.you || !x || x.bot || !x.online);
    const yes = await confirmDialog({
      title: '要離開牌局嗎？',
      // 只剩自己一位真人時，離開房間就會直接關閉
      body: alone
        ? '<p class="warn">目前只有你一位玩家，離開後<b>房間會直接關閉</b>，這場牌局就結束了。</p>'
        : '<p>離開後由<b>電腦代打</b>你的座位，牌局會繼續進行。</p><p>之後可以從大廳點「<b>回到房間</b>」，回到原本的座位接著打。</p>',
      ok: '回大廳',
      cancel: '繼續打牌',
      danger: true,
    });
    if (yes) send({ type: 'leave' });
  };
  const taken = []; // 這次畫面更新中，被別人拿走的牌河牌
  const swapEv = { appear: [], gone: [] }; // 這次畫面更新中，新蓋出的牌／被取走的蓋牌
  for (let k = 0; k < 4; k++) {
    const i = rel(k);
    const s = S.seats[i];
    const wind = WINDS[(i - S.dealer + 4) % 4];
    if (k !== 0) {
      const seatEl = $('seat' + k);
      seatEl.className = 'seat ' + ['', 'right', 'top', 'left'][k] + (S.phase !== 'over' && S.turn === i ? ' turn' : '') + (s.migi ? ' migi-on' : '') + (s.yan ? ' ting-on' : '') + (isSpectator || S.seats[me].yan || S.seats[me].migi ? ' spectator-clickable' : '');
      if (isSpectator || S.seats[me].yan || S.seats[me].migi) {
        seatEl.title = `點擊切換至 ${s.name} 的視角`;
        seatEl.onclick = () => send({ type: 'switchView', seat: i });
      } else {
        seatEl.title = '';
        seatEl.onclick = null;
      }
      const el = document.createElement('div'); // 先畫在暫存容器，最後差異更新到畫面
      const nm = document.createElement('div');
      nm.className = 'nm';
      nm.innerHTML = '';
      nm.append(`${wind} ${s.name}${s.online ? '' : '(離線)'}${i === S.dealer ? ' 莊' : ''}`);
      if (i === S.dealer && S.streak) nm.append(' ', Object.assign(document.createElement('b'), { className: 'streak', textContent: `🔥 連${S.streak}拉${S.streak}` }));
      if (s.migi) nm.appendChild(Object.assign(document.createElement('span'), { className: 'migi-badge', textContent: 'MIGI' }));
      if (s.yan) nm.appendChild(Object.assign(document.createElement('span'), { className: 'ting-badge', textContent: '眼' }));
      else if (s.ting) nm.appendChild(Object.assign(document.createElement('span'), { className: 'ting-badge', textContent: '聽' }));
      if (!s.bot && s.online) {
        const mine = i === S.you && !isSpectator;
        const tg = document.createElement('button');
        tg.type = 'button';
        tg.className = 'auto-toggle' + (s.auto ? ' on' : '');
        tg.textContent = s.auto ? '代打中' : '代打';
        if (mine) { tg.title = '開啟後所有決策由電腦自動完成'; tg.onclick = (e) => { e.stopPropagation(); send({ type: 'auto', on: !s.auto }); }; }
        else { tg.disabled = true; if (!s.auto) tg.style.display = 'none'; }
        nm.append(' ', tg);
      }
      const sc = document.createElement('div');
      sc.className = 'sc';
      sc.textContent = `💰 ${S.scores[i]}`;
      const nmrow = document.createElement('div');
      nmrow.className = 'nmrow';
      nmrow.appendChild(nm);
      nmrow.appendChild(sc);
      el.appendChild(nmrow);
      const hc = document.createElement('div');
      hc.className = 'hcount';
      hc.textContent = `🀫 ${s.handCount} 張`;
      el.appendChild(hc);
      const backs = document.createElement('div');
      backs.className = 'backs' + (S.phase === 'over' && s.hand ? ' revealed' : '');
      if (S.phase === 'over' && s.hand) s.hand.forEach((t) => backs.appendChild(tileEl(t, 'sm')));
      else for (let n = 0; n < s.handCount; n++) {
        const b = document.createElement('div');
        b.className = 'back';
        backs.appendChild(b);
      }
      el.appendChild(backs);
      const ml = document.createElement('div');
      ml.className = 'melds';
      s.melds.forEach((m) => ml.appendChild(meldEl(m)));
      const fl = document.createElement('div');
      fl.className = 'flw';
      s.flowers.forEach((t) => fl.appendChild(tileEl(t, 'sm')));
      const mf = document.createElement('div');
      mf.className = 'mf';
      const sw = seatWindEl(i); // 風牌放進預留高度的吃碰槓區，抓位時座位框才不會變大再縮小
      if (sw) mf.appendChild(sw);
      mf.appendChild(ml);
      mf.appendChild(fl);
      el.appendChild(mf);
      patchChildren(seatEl, [...el.childNodes]);
    }
    // 牌河
    const pool = document.createElement('div');
    // 換牌時蓋著的牌送進發牌機，不再擺在海底
    s.discards.forEach((t, n) => {
      const latest = S.last && !S.last.rob && S.phase === 'claim' && S.last.from === i && n === s.discards.length - 1;
      pool.appendChild(tileEl(t, 'sm' + (latest ? ' latest' : '')));
    });
    const tailEl = $('pool' + k).lastElementChild;
    const tailRect = tailEl ? tailEl.getBoundingClientRect() : null;
    patchChildren($('pool' + k), [...pool.childNodes]);
    if (k === 1 || k === 3) trimPoolAtDealer($('pool' + k));
    // 牌河多了一張：讓那張牌從手上 (或對家的位置) 飛過來
    if (discardSeen.hand !== S.handNo) { discardSeen.hand = S.handNo; discardSeen.n = []; }
    const prevN = discardSeen.n[i];
    discardSeen.n[i] = s.discards.length;
    if (swapSeen.hand !== S.handNo) { swapSeen.hand = S.handNo; swapSeen.cover = []; swapSeen.turn = null; swapSeen.phase = null; }
    const pc = swapSeen.cover[i];
    swapSeen.cover[i] = s.cover ? s.cover.slice() : s.cover;
    if (pc === null && s.cover) swapEv.appear.push({ i, k });
    else if (Array.isArray(pc)) pc.forEach((had, n) => { if (had && !(s.cover && s.cover[n])) swapEv.gone.push({ i, k }); });
    if (claimSeen.hand !== S.handNo) { claimSeen.hand = S.handNo; claimSeen.melds = []; claimSeen.last = []; }
    if (prevN !== undefined && s.discards.length === prevN - 1 && tailRect && claimSeen.last[i] != null) taken.push({ i, rect: tailRect, t: claimSeen.last[i] });
    claimSeen.last[i] = s.discards.length ? s.discards[s.discards.length - 1] : null;
    if (prevN !== undefined && s.discards.length === prevN + 1) flyDiscard(k, i, s.discards[prevN]);
    else if (flyHold[k] && $('pool' + k).lastElementChild) $('pool' + k).lastElementChild.style.visibility = 'hidden';
  }

  // 被叫走的牌飛到叫牌的人那裡
  const grew = {}; // 這次畫面更新中副露增加的座位 (剛吃碰槓，不是摸牌)
  for (let j = 0; j < 4; j++) {
    const mj = S.seats[j] ? S.seats[j].melds.length : 0;
    const before = claimSeen.melds[j];
    claimSeen.melds[j] = mj;
    if (before !== undefined && mj > before) grew[j] = true;
    if (before === undefined || mj <= before || !taken.length) continue;
    const tk = taken.shift();
    flyClaim(tk.rect, tk.t, (j - me + 4) % 4, tk.rect.height);
  }
  claimSeen.phase = S.phase;
  // 換牌：選好的牌飛進發牌機 (自己的牌邊飛邊翻成牌背)
  for (const ev of swapEv.appear) {
    const h = 66;
    const toMachine = () => centerRect($('center'), 18); // 越靠近發牌機牌越小，像被吸進去
    if (ev.i === me && !isSpectator) {
      const pool = swapSeen.snap.slice();
      (S.myCover || []).forEach((t, n) => {
        const at = pool.findIndex((x) => x.t === t);
        const src = at >= 0 ? pool.splice(at, 1)[0].rect : centerRect($('myHand'), h);
        flyToEl({ file: tileFile(t), mode: 'flipDown', from: src, delay: n * 90, find: () => null, fallback: toMachine });
      });
    } else {
      for (let n = 0; n < 3; n++) {
        flyToEl({ file: null, mode: 'back', from: centerRect(ev.k === 0 ? $('myHand') : $('seat' + ev.k), h), delay: n * 90, find: () => null, fallback: toMachine });
      }
    }
  }
  // 換牌：發牌機把取走的牌發給取牌的人 (自己取的牌邊飛邊翻開)
  if (swapEv.gone.length && swapSeen.phase === 'swapPick' && swapSeen.turn != null) {
    const picker = swapSeen.turn;
    const toMe = picker === me;
    const kp = (picker - me + 4) % 4;
    const mine = toMe && !isSpectator ? (S.swapIn || []) : [];
    const h = 66;
    swapEv.gone.forEach((g, n) => {
      const d = n * (mine.length ? 70 : 220); // 自己的牌幾乎同時落地，手牌只會長開一次 (間隔太大會一張一張長開，像重複縮放)
      if (mine[n] != null) {
        flyToEl({ file: tileFile(mine[n]), mode: 'flipUp', from: dealerRect(h), ms: 720, delay: d, collapse: true, find: () => $('myHand').querySelectorAll('.tile.swapin')[n] || null, fallback: () => centerRect($('myHand'), h) });
      } else {
        flyToEl({ file: null, mode: 'back', from: dealerRect(h), ms: 720, delay: d, find: () => null, fallback: () => centerRect(kp === 0 ? $('myHand') : $('seat' + kp), h) });
      }
    });
  }
  // 換牌結束：發牌機喊「牌局開始」
  if ((swapSeen.phase || '').startsWith('swap') && !S.phase.startsWith('swap')) {
    dealerShout.text = '牌局開始';
    dealerShout.until = Date.now() + 1800;
    setTimeout(syncDealerSay, 1850);
  }
  swapSeen.turn = S.turn;
  swapSeen.phase = S.phase;
  syncDice3d();
  // 抓位：發牌機把風牌彈到拿到的玩家座位
  if (S.phase === 'seatPick' && S.seatPick) {
    const key = `${S.handNo}-${S.jiang}`;
    if (seatPickSeen.key !== key) { seatPickSeen.key = key; seatPickSeen.owners = null; }
    S.seatPick.slots.forEach((slot, n) => {
      const was = seatPickSeen.owners ? seatPickSeen.owners[n] : slot.owner;
      if (slot.owner === null || was !== null) return;
      const k = (slot.owner - me + 4) % 4;
      flyToEl({ file: tileFile(27 + slot.wind), mode: 'flipUp', from: dealerRect(70), ms: 420, delay: 0, find: () => (k === 0 ? $('myMelds') : $('seat' + k)).querySelector('.seatwind .tile'), fallback: () => centerRect(k === 0 ? $('myHand') : $('seat' + k), 70) });
    });
    seatPickSeen.owners = S.seatPick.slots.map((x) => x.owner);
  } else seatPickSeen.key = null;
  syncDealerSay();
  // 中央資訊框：所有提示都已移除 (改由發牌機氣泡、按鈕下方提示呈現)，只剩 3D 鬧鐘載入失敗時的文字倒數
  let info = '';
  info += `<div class="timer" id="timer"></div>`;
  $('info').innerHTML = info;
  // 發牌機外圍一圈點點：一點一張剩餘牌，每少一張熄一點；前期綠、中期黃、後期紅
  let ring = $('wallRing');
  if (!ring) { ring = document.createElement('div'); ring.id = 'wallRing'; $('center').appendChild(ring); }
  if (!(S.wall <= ring._total)) ring._total = S.wall; // 牌數變多 = 新的一局，重新計算總數
  const total = ring._total || 0;
  if (ring.children.length !== total) {
    ring.textContent = '';
    for (let n = 0; n < total; n++) {
      const d = document.createElement('i');
      d.style.transform = `rotate(${(360 * n) / total}deg) translateY(-65px)`;
      ring.appendChild(d);
    }
  }
  [...ring.children].forEach((d, n) => d.classList.toggle('off', n < total - S.wall));
  ring.style.transform = `scale(${mobScale()})`; // 手機上和發牌機一起縮小
  ring.className = S.wall > total * 2 / 3 ? 'early' : S.wall > total / 3 ? 'mid' : 'late';
  $('info').classList.toggle('blank', !$('info').textContent.trim()); // 沒有文字就不顯示空框
  // 輪到誰，發牌機就轉向誰
  if (dealer && S.turn != null && (S.phase === 'discard' || S.phase === 'lastDraw' || S.phase === 'flower')) {
    const k = (S.turn - me + 4) % 4;
    dealer.aimAt((k === 0 ? $('myHand') : $('seat' + k)).getBoundingClientRect());
  }

  // 我的牌
  const wind = WINDS[(me - S.dealer + 4) % 4];
  const myTurn = S.phase === 'discard' && S.turn === me && !isSpectator;
  const mm = document.createElement('div');
  $('me').classList.toggle('turn', S.phase !== 'over' && S.turn === me);
  $('me').classList.toggle('migi-on', !!S.seats[me].migi);
  $('me').classList.toggle('ting-on', !!S.seats[me].yan);
  const viewingBadge = isSpectator ? '<span class="tag viewing-tag">當前視角</span>' : '';
  // 名稱下方放聽牌小燈泡 (亮起時點一下看聽牌內容)
  const lampBtns = (!isSpectator && S.ting ? '<button type="button" id="tingLamp" class="ting-lamp" title="聽牌提醒" aria-label="聽牌提醒">💡</button>' : '') +
    (!isSpectator && !S.seats[me].bot ? `<button type="button" id="eyeBtn" class="ting-lamp eye-btn${eyeOn ? ' on' : ''}" title="牌面提示（推薦／危險／安全）" aria-label="牌面提示" aria-pressed="${eyeOn}">ℹ️</button>` : '');
  const lamp = `<span class="myicons">${lampBtns}</span>`;
  mm.innerHTML = `<span class="myname"><span>${wind} ${S.seats[me].name}${viewingBadge}${me === S.dealer ? ' 莊' : ''}${me === S.dealer && S.streak ? ` <b class="streak">🔥 連${S.streak}拉${S.streak}</b>` : ''} 💰${S.scores[me]}</span>${lamp}</span>` +
    (S.seats[me].migi ? '<span class="migi-badge">MIGI</span>' : '') + (S.seats[me].yan ? '<span class="ting-badge">眼</span>' : S.seats[me].ting ? '<span class="ting-badge">聽</span>' : '');
  const lampEl = mm.querySelector('#tingLamp');
  if (lampEl) lampEl.onclick = (ev) => { ev.stopPropagation(); tingOpen = !tingOpen; renderGame(); };
  const eyeEl = mm.querySelector('#eyeBtn');
  if (eyeEl) eyeEl.onclick = (ev) => { ev.stopPropagation(); eyeOn = !eyeOn; send({ type: 'eye', on: eyeOn }); renderGame(); };
  // 眼睛開啟時，輪到自己就向伺服器要建議 (每個手牌狀態只問一次)
  const adviceKey = `${(S.hand || []).join(',')}|${S.drawn}`;
  const haveAdvice = !!(advice && advice.key === adviceKey);
  const adv = eyeOn && myTurn && haveAdvice ? advice : null;
  if (eyeOn && myTurn && !haveAdvice && askedKey !== adviceKey) {
    askedKey = adviceKey;
    send({ type: 'recommend', key: adviceKey });
  }
  if (!myTurn || !eyeOn) askedKey = null;
  const recMarked = { done: false };
  // check
  const swapHint = CHECK && eyeOn && swapMode && S.swapHint ? S.swapHint : null;
  const swapRec = swapHint && (S.phase === 'swapSelect' || swapHint.swap) ? { left: swapHint.tiles.reduce((m, t) => ((m[t] = (m[t] || 0) + 1), m), {}) } : null;
  if (!isSpectator && !S.seats[me].bot) {
    const tg = document.createElement('button');
    const on = !!S.seats[me].auto;
    tg.type = 'button';
    tg.className = 'ting-lamp auto-icon' + (on ? ' on' : '');
    tg.textContent = '🤖';
    tg.title = on ? '代打中（點一下取消）' : '開啟後所有決策由電腦自動完成';
    tg.setAttribute('aria-label', '電腦代打');
    tg.setAttribute('aria-pressed', String(on));
    tg.onclick = () => send({ type: 'auto', on: !on });
    mm.querySelector('.myicons').appendChild(tg);
  }
  const mySw = seatWindEl(me);
  if (mySw) mm.appendChild(mySw);
  if (S.myTaken && S.myTaken.length) {
    const tk = document.createElement('span');
    tk.style.cssText = 'display:flex;gap:2px;margin-left:10px;align-items:center';
    tk.append('取得：');
    S.myTaken.forEach((t) => tk.appendChild(tileEl(t, 'sm')));
    mm.appendChild(tk);
  }
  // 吃碰槓的牌依發生順序翻開，放在花牌旁
  if (S.seats[me].melds.length) {
    const zone = document.createElement('div');
    zone.className = 'meld-zone';
    const lb = document.createElement('span');
    lb.className = 'meld-label';
    lb.textContent = '吃碰槓';
    zone.appendChild(lb);
    const ms = document.createElement('div');
    ms.className = 'meld-list';
    S.seats[me].melds.forEach((m) => ms.appendChild(meldEl(m)));
    zone.appendChild(ms);
    mm.appendChild(zone);
  }
  const fl = document.createElement('span');
  fl.style.cssText = 'display:flex;gap:2px;margin-left:10px';
  S.seats[me].flowers.forEach((t) => fl.appendChild(tileEl(t, 'sm')));
  mm.appendChild(fl);
  patchChildren($('myMelds'), [...mm.childNodes]);

  const handEl = $('myHand');
  handEl.className = 'row' + (myTurn || swapMode ? '' : ' disabled') + (isSpectator ? ' spectator-hand' : '');
  const hand = document.createElement('div');
  const related = isSpectator ? null : claimRelated();
  if (S.phase !== 'claim') claimPick = null;
  if (S.phase !== 'discard' || S.turn !== S.you) kongPick = false;
  const addTile = (t, cls, idx) => {
    const e = tileEl(t, cls);
    if (related && related.has(t)) e.classList.add('sel');
    if (!isSpectator) {
      // 選取中的牌：上浮、黃框發光，上方標示下一步要做什麼
      const tag = (text) => e.appendChild(Object.assign(document.createElement('span'), { className: 'seltag', textContent: text }));
      if (myTurn && selected === idx) { e.classList.add('sel'); tag('再點一次打出'); }
      if (swapMode && swapSel.includes(idx)) { e.classList.add('sel'); tag('蓋牌'); }
      // e 是暫存容器裡的元素 (morph 只複製 onclick 給畫面上的牌)，位置要用事件的 currentTarget
      e.onclick = (ev) => {
        const r = ev && ev.currentTarget ? ev.currentTarget.getBoundingClientRect() : null;
        lastHandClick = r && r.width ? { rect: r, at: performance.now() } : null;
        if (swapMode) {
          const p = swapSel.indexOf(idx);
          if (p >= 0) swapSel.splice(p, 1);
          else if (swapSel.length < 3) swapSel.push(idx);
          renderGame();
          return;
        }
        if (!myTurn) return;
        if (S.actions && S.actions.locked && idx !== 'drawn') return toast('眼牌／MIGI 中只能打出摸進的牌');
        if (S.actions && S.actions.forbid && S.actions.forbid.includes(t)) return toast(`剛吃碰完，不能馬上打出 ${tileName(t)}`);
        if (tingChoice) {
          if (!(S.actions && S.actions.ting && S.actions.ting.includes(t))) return toast('打出這張後沒有聽牌');
          if (selected === idx) { selected = null; tingChoice = false; send({ type: 'discard', tile: t, ting: true }); }
          else { selected = idx; renderGame(); }
          return;
        }
        if (yanChoice) {
          if (!(S.ting && S.ting.byDiscard && S.ting.byDiscard[t])) return toast('打出這張後沒有聽牌，不能眼牌');
          if (selected === idx) { selected = null; yanChoice = false; send({ type: 'yan', tile: t }); }
          else { selected = idx; renderGame(); }
          return;
        }
        if (inTing) {
          if (!(S.ting && S.ting.byDiscard && S.ting.byDiscard[t])) return toast('聽牌中，只能打出能聽的牌（或先取消聽牌）');
          if (selected === idx) { selected = null; send({ type: 'discard', tile: t }); }
          else { selected = idx; renderGame(); }
          return;
        }
        const mo = S.actions && S.actions.migi && S.actions.migi.length ? S.actions.migi : null;
        if (mo && migiChoice == null) return toast('請先選擇要不要 MIGI');
        if (mo && migiChoice === 'yes' && !mo.includes(t)) return toast('打出這張後沒有聽牌，不能 MIGI');
        if (selected === idx) { selected = null; send(mo && migiChoice === 'yes' ? { type: 'discard', tile: t, migi: true } : { type: 'discard', tile: t }); }
        else { selected = idx; renderGame(); }
      };
    }
    if (swapRec && swapRec.left[t] > 0) {
      swapRec.left[t]--;
      e.appendChild(Object.assign(document.createElement('span'), { className: 'eye-mark rec', textContent: '🤖換', title: '電腦推薦蓋這張' }));
    }
    if (adv) {
      // 只是標示，不會讓牌進入選取狀態
      const mark = (cls, text, title) => e.appendChild(Object.assign(document.createElement('span'), { className: 'eye-mark ' + cls, textContent: text, title }));
      if (!recMarked.done && t === adv.tile) {
        recMarked.done = true;
        mark('rec', '🤖⬇', '電腦推薦打這張');
      } else if (adv.danger.has(t)) mark('danger', '⚠️', '危險牌');
      else if (adv.safe.has(t)) mark('safe', '✅', '安全牌');
    }
    hand.appendChild(e);
  };
  // 打出後能聽牌的牌，在牌上加小標記；點選「眼」時改顯示眼睛標記
  const tingable = (t) => (myTurn && S.ting && S.ting.byDiscard && S.ting.byDiscard[t] ? (yanChoice ? ' tingable yanable' : ' tingable') : '');
  // MIGI 中只能摸打：手上其他牌變暗、不能點
  const migiOpts = myTurn && S.actions && S.actions.migi && S.actions.migi.length ? S.actions.migi : null;
  if (!migiOpts) migiChoice = null;
  const inTing = !!(S.seats[me] && S.seats[me].ting && !S.seats[me].yan && !S.seats[me].migi);
  const locked = myTurn && S.actions && S.actions.locked ? ' locked' : '';
  const tingOpts = myTurn && S.actions && S.actions.ting && S.actions.ting.length ? S.actions.ting : null;
  if (!tingOpts) tingChoice = false;
  const canYan = !!(myTurn && S.actions && !S.actions.hu && !S.actions.locked && (S.actions.yan || (tingOpts && tingOpts.length)));
  if (!canYan) yanChoice = false;
  const migiDim = (t) => (inTing && myTurn) || yanChoice
    ? (S.ting && S.ting.byDiscard && S.ting.byDiscard[t] ? '' : ' locked')
    : tingChoice
      ? (tingOpts.includes(t) ? '' : ' locked')
      : (migiOpts && (migiChoice == null || (migiChoice === 'yes' && !migiOpts.includes(t))) ? ' locked' : '');
  // 剛吃/碰完，不能馬上打出的牌 (變暗、不能點)
  const forbid = new Set(myTurn && S.actions && S.actions.forbid ? S.actions.forbid : []);
  // 剛換進來的牌加上「換」標記 (同樣的牌換進幾張就標幾張)
  const swapLeft = {};
  for (const t of S.swapIn || []) swapLeft[t] = (swapLeft[t] || 0) + 1;
  const swapped = (t) => (swapLeft[t] > 0 ? (swapLeft[t]--, ' swapin') : '');
  // 德麻：公牌 (p = 1 暗掉、2 亮起) 直接排進手牌，左上角標「公」，不能點、不能打出
  let realIdx = 0;
  (S.handFull || (S.hand || []).map((t) => [t, 0, -1])).forEach(([t, p, pk]) => {
    if (!p) { addTile(t, tingable(t) + locked + migiDim(t) + swapped(t) + (forbid.has(t) ? ' forbid' : ''), realIdx++); return; }
    // 一開始亮著 3 張。提示 (ℹ) 開啟：電腦挑；沒開：玩家自己選，最多 3 張
    // 選聽／MIGI／眼牌時公牌不能打，所以不亮起
    const choosing = tingChoice || yanChoice || migiChoice === 'yes' || (inTing && myTurn);
    const on = p === 2;
    const e = tileEl(t, 'pub ' + (on && !choosing ? 'lit' : 'dim'));
    e.dataset.pk = pk;
    e.title = `公牌 ${tileName(t)}${on ? '' : '（未使用）'}`;
    e.appendChild(Object.assign(document.createElement('span'), { className: 'pub-mark', textContent: '公' }));
    e.onclick = () => {
      if (choosing) return toast('公牌不能打，不能吃碰槓');
      if (isSpectator) return;
      if (!S.pub.manual) return toast('提示開啟中，公牌由電腦挑選；關閉提示後可自己選 3 張');
      // 亮著的點一下取消；暗著的點了，已經選滿 3 張就提示只能選三張 (S.pub.best 依選擇順序排列)
      if (on) return send({ type: 'pubsel', sel: S.pub.best.filter((x) => x !== pk) });
      if (S.pub.best.length >= 3) return toast('只能選三張公牌（要換就先點亮著的公牌取消）');
      send({ type: 'pubsel', sel: [...S.pub.best, pk] });
    };
    hand.appendChild(e);
  });
  if (S.drawn != null) addTile(S.drawn, 'drawn' + tingable(S.drawn) + migiDim(S.drawn) + swapped(S.drawn), 'drawn');
  patchChildren(handEl, [...hand.childNodes]);
  const prevSnap = swapSeen.snap;
  swapSeen.snap = [...handEl.querySelectorAll('.tile:not(.pub)')].map((e) => ({ t: +e.dataset.t, rect: e.getBoundingClientRect() }));
  // ---- 發牌、摸牌、補花、槓後補牌：畫面都畫好之後才找目的地 ----
  const FLY_SLOW = 720; // 這幾種飛牌慢一點，才看得清楚
  const FLY_FAST = 480; // 開門、開局補花：節奏快一點
  const center = () => $('center');
  const handTiles = () => [...handEl.querySelectorAll('.tile:not(.pub)')];
  const handNow = handTiles().length;
  const kongCount = (j) => S.seats[j].melds.filter((m) => m.tiles.length === 4).length;
  let dealing = false;
  if (drawSeen.hand !== S.handNo) {
    // 新的一局：手牌還是空的就等發牌，已經有牌 (重新連線) 就不播
    Object.assign(drawSeen, { hand: S.handNo, me, drawn: undefined, turn: null, phase: null, armed: handNow === 0, flowers: [], kongs: [] });
  } else if (drawSeen.me !== me) {
    // 觀戰者切換視角：只是換看另一家的牌，不是新的一局，不播發牌、補花、摸牌動畫
    Object.assign(drawSeen, { me, drawn: undefined, turn: null, phase: null, armed: false, flowers: [], kongs: [], doorHand: S.handNo });
  } else if (drawSeen.armed && handNow > 0) {
    drawSeen.armed = false;
    dealing = true;
  }
  const kg = (j) => drawSeen.kongs[j] !== undefined && kongCount(j) > drawSeen.kongs[j];
  if (dealing && !noMotion.matches && !document.hidden) {
    // 發牌：發牌機一家一家轉過去，一張一張把牌彈出去；自己的牌飛到手牌的位置並翻開
    const GAP = 30; // 每張牌的間隔 (ms)
    const TURN = 220; // 轉向下一家的時間 (ms)
    let base = 0;
    // 從當前莊家開始，依座位順序一家一家發
    for (let q = 0; q < 4; q++) {
      const j = (S.dealer + q) % 4, k = (j - me + 4) % 4;
      if (k === 0) {
        const mine = handTiles().length;
        handTiles().forEach((el, n) => {
          flyToEl({ file: tileFile(+el.dataset.t), mode: 'flipUp', from: dealerRect(70), ms: FLY_FAST, delay: base + n * GAP, find: () => handTiles()[n] || null, fallback: () => centerRect(handEl, 70) });
        });
        base += mine * GAP + TURN;
      } else {
        const c = Math.min(S.seats[j].handCount || 0, 16);
        for (let n = 0; n < c; n++) {
          flyToEl({ file: null, mode: 'back', from: dealerRect(50), ms: FLY_FAST, delay: base + n * GAP, find: () => null, fallback: () => centerRect($('seat' + k), 50) });
        }
        base += c * GAP + TURN;
      }
    }
  }
  // 德麻發公牌：發牌機從莊家開始，依序把每一張公牌發給每個人 (重新連線時不播)
  const pubN = S.pub ? S.pub.tiles.length : 0;
  if (pubSeen.hand !== S.handNo || pubSeen.me !== me) Object.assign(pubSeen, { hand: S.handNo, me, n: pubN });
  else if (pubN > pubSeen.n) {
    // 從莊家開始，一位玩家發完他的公牌 (第 1 巡 3 張) 再換下一位
    const cnt = pubN - pubSeen.n;
    for (let q = 0; q < 4; q++) {
      const k = ((S.dealer + q) % 4 - me + 4) % 4;
      for (let p = pubSeen.n; p < pubN; p++) {
        const t = S.pub.tiles[p];
        flyToEl({ file: tileFile(t), mode: 'flipUp', from: dealerRect(70), ms: FLY_FAST, delay: (q * cnt + (p - pubSeen.n)) * 160, collapse: k === 0, // 同換牌：手牌先合起來，公牌飛到才展開
          find: k === 0 ? () => handEl.querySelector(`.tile.pub[data-pk="${p}"]`) : () => null,
          fallback: () => centerRect(k === 0 ? handEl : $('seat' + k), k === 0 ? 70 : 50) });
      }
    }
    pubSeen.n = pubN;
  } else pubSeen.n = pubN;
  // 開門：發牌機發一張門牌給莊家
  if (S.dealStage === 'door' && drawSeen.doorHand !== S.handNo && drawSeen.hand === S.handNo && !dealing) {
    drawSeen.doorHand = S.handNo;
    const dk = (S.dealer - me + 4) % 4;
    if (dk === 0 && S.drawn != null) {
      flyToEl({ file: tileFile(S.drawn), mode: 'flipUp', from: dealerRect(70), ms: FLY_FAST, delay: 150,
        find: () => handEl.querySelector('.tile.drawn'),
        fallback: () => { const b = handEl.getBoundingClientRect(); return { left: b.right - 60, top: b.top, width: 52, height: 70 }; } });
    } else if (dk !== 0) {
      flyToEl({ file: null, mode: 'back', from: dealerRect(50), ms: FLY_FAST, delay: 150, find: () => null, fallback: () => centerRect($('seat' + dk), 50) });
    }
  }
  if (!dealing && drawSeen.hand === S.handNo && !drawSeen.armed) {
    // 補花：花牌從手上 (別家從座位) 飛到花區；別家補的牌再從牌桌中心飛過去
    // 從莊家開始，一家補完再換下一家 (每家佔用的時間要跟伺服器的等待時間一致)
    let base = 0;
    for (let q = 0; q < 4; q++) {
      const j = (S.dealer + q) % 4;
      const fls = S.seats[j].flowers, before = drawSeen.flowers[j], k = (j - me + 4) % 4;
      if (before === undefined || fls.length <= before) continue;
      for (let f = before; f < fls.length; f++) {
        const t = fls[f], n = f - before;
        const src = k === 0 ? (prevSnap.find((x) => x.t === t) || {}).rect || centerRect(handEl, 70) : centerRect($('seat' + k), 50);
        const box = () => (k === 0 ? $('myMelds').lastElementChild : $('seat' + k).querySelector('.flw'));
        flyToEl({ file: tileFile(t), mode: 'front', from: src, ms: FLY_FAST, delay: base + n * 180, find: () => (box() ? box().lastElementChild : null), fallback: () => centerRect(k === 0 ? $('myMelds') : $('seat' + k), 40) });
        if (k !== 0) flyToEl({ file: null, mode: 'back', from: dealerRect(50), ms: FLY_FAST, delay: base + 450 + n * 180, find: () => null, fallback: () => centerRect($('seat' + k), 50) });
      }
      if (k === 0) {
        // 補進手牌的牌要由發牌機發出：新進手牌的牌先藏起來，等發牌機的牌飛到才顯示
        const left = {};
        for (const x of prevSnap) left[x.t] = (left[x.t] || 0) + 1;
        const fresh = handTiles().filter((el) => (left[+el.dataset.t] > 0 ? (left[+el.dataset.t]--, false) : true));
        fresh.forEach((el, r) => {
          const ft = +el.dataset.t;
          flyToEl({ file: tileFile(ft), mode: 'flipUp', from: dealerRect(70), ms: FLY_FAST, delay: base + 450 + r * 180, collapse: true,
            find: () => (el.isConnected ? el : handTiles().find((x) => +x.dataset.t === ft) || null),
            fallback: () => centerRect(handEl, 70) });
        });
      }
      base += 650 + 180 * (fls.length - before - 1);
    }
    // 自己摸牌 (含補花、槓後補牌)：從牌桌中心翻開飛到摸牌位
    // 換牌結束後莊家直接帶著 17 張牌開始出牌，不是摸牌，不播
    const afterSwap = (drawSeen.phase || '').startsWith('swap');
    if (!afterSwap && S.dealStage !== 'door' && S.drawn != null && S.phase !== 'over' && ((drawSeen.drawn !== undefined && drawSeen.drawn == null) || kg(me))) {
      flyToEl({ file: tileFile(S.drawn), mode: 'flipUp', from: dealerRect(70), ms: FLY_SLOW, delay: kg(me) ? 600 : 0,
        find: () => handEl.querySelector('.tile.drawn'),
        fallback: () => { const b = handEl.getBoundingClientRect(); return { left: b.right - 60, top: b.top, width: 52, height: 70 }; } });
    }
    // 別家摸牌：伺服器不告訴我們摸了什麼，輪到他出牌、而且不是剛吃碰的，就是摸了一張；槓後補牌也算
    const kt = S.turn !== me && S.seats[S.turn] && kg(S.turn);
    if (!afterSwap && S.phase === 'discard' && S.turn !== me && !grew[S.turn] && drawSeen.phase != null &&
        (drawSeen.phase === 'claim' || (drawSeen.phase === 'discard' && drawSeen.turn !== S.turn)) || (S.phase !== 'over' && kt)) {
      const k = (S.turn - me + 4) % 4;
      flyToEl({ file: null, mode: 'back', from: dealerRect(50), ms: FLY_SLOW, delay: kt ? 600 : 0, find: () => null, fallback: () => centerRect($('seat' + k), 50) });
    }
  }
  drawSeen.drawn = S.drawn;
  drawSeen.turn = S.turn;
  drawSeen.phase = S.phase;
  for (let j = 0; j < 4; j++) if (S.seats[j]) { drawSeen.flowers[j] = S.seats[j].flowers.length; drawSeen.kongs[j] = kongCount(j); }

  // 有選牌時，其他牌稍微變暗，讓選到的牌更突出
  handEl.classList.toggle('has-sel', !isSpectator && !!handEl.querySelector('.tile.sel'));
  if (!myTurn) { selected = null; migiChoice = null; tingChoice = false; yanChoice = false; }

  renderTing(myTurn);
  renderActions();
  renderChat();
  renderResult();
  startTimer();
}
// 聽牌提示：聽哪些牌、各剩幾張 (只扣掉自己看得到的牌)
let tingOpen = false;
let eyeOn = false; // 眼睛提示，預設關閉
let advice = null;
let askedKey = null;
document.addEventListener('click', (ev) => {
  if (tingOpen && !ev.target.closest('#tingBar')) { tingOpen = false; if (S) renderGame(); }
});
function renderTing(myTurn) {
  const bar = $('tingBar');
  const full = document.createElement('div');
  const t = S.ting;
  // 內容先畫到暫存容器，有內容燈泡就亮，點燈泡才顯示在 #tingBar
  const finish = () => {
    const lit = full.childNodes.length > 0;
    const lamp = $('tingLamp');
    if (lamp) lamp.classList.toggle('on', lit);
    if (!lit) tingOpen = false;
    // 選了一張打出後會聽牌的牌：直接顯示；已經聽牌時則要點燈泡才展開
    bar.replaceChildren(...((tingOpen || auto) && lit ? [...full.childNodes] : []));
    // 雲朵泡泡浮在燈泡正上方，尾巴 (小圓點) 指向燈泡
    if (lamp && bar.childNodes.length) {
      bar.style.left = '0px';
      const me = $('me').getBoundingClientRect(), l = lamp.getBoundingClientRect();
      const cx = l.left + l.width / 2, bw = bar.offsetWidth;
      const left = Math.max(8, Math.min(window.innerWidth - bw - 8, cx - 48));
      bar.style.left = left - me.left + 'px';
      bar.style.bottom = me.bottom - l.top + 26 + 'px';
      bar.style.setProperty('--tail-x', Math.max(14, Math.min(bw - 14, cx - left)) + 'px');
    }
  };
  let auto = false;
  if (!t) return finish();
  const show = (label, waits) => {
    const total = waits.reduce((n, w) => n + w.left, 0);
    const d = document.createElement('div');
    d.className = 'ting';
    d.append(label);
    for (const w of waits) {
      const cell = document.createElement('span');
      cell.className = 'tw' + (w.left === 0 ? ' dead' : '');
      cell.appendChild(tileEl(w.tile, 'sm'));
      // 剩幾張 + 預估台數 (胡 = 別人打出、摸 = 自摸)
      const info = document.createElement('span');
      info.className = 'tinfo';
      info.innerHTML = `<span>${w.left}張</span><span class="ttai">${w.ron}台</span>`;
      cell.appendChild(info);
      d.appendChild(cell);
    }
    const sum = document.createElement('span');
    sum.className = 'tsum';
    sum.textContent = (total ? `共 ${total} 張` : '已無牌可胡') + (t.mult > 1 ? `・骰規豹子 (底+台)×${t.mult}` : '');
    d.appendChild(sum);
    full.appendChild(d);
  };
  const inTing = !!(S.seats[S.you] && S.seats[S.you].ting && !S.seats[S.you].yan && !S.seats[S.you].migi);
  if (t.waits) {
    if (inTing) auto = true;
    show(t.noRon ? '聽牌 (過水中，暫時不能胡)：' : '聽牌：', t.waits);
    if (t.noRon) full.firstChild.classList.add('noron');
    return finish();
  }
  if (!myTurn || !t.byDiscard) return finish();
  const selTile = selected === 'drawn' ? S.drawn : selected != null ? S.hand[selected] : null;
  if (selTile != null && t.byDiscard[selTile]) {
    // 過水中：打出的牌如果是自己聽的牌，打完還在過水
    auto = true;
    const stillNoRon = t.noRon && t.byDiscard[selTile].some((w) => w.tile === selTile);
    show(`打出「${tileName(selTile)}」聽${t.noRon ? (stillNoRon ? '（打這張仍在過水中）' : '（打這張可解除過水）') : ''}：`, t.byDiscard[selTile]);
    if (stillNoRon) full.firstChild.classList.add('noron');
    return finish();
  }
  if (inTing && S.drawn != null && t.byDiscard[S.drawn]) {
    auto = true;
    show(t.noRon ? '聽牌 (過水中，暫時不能胡)：' : '聽牌：', t.byDiscard[S.drawn]);
    if (t.noRon) full.firstChild.classList.add('noron');
    return finish();
  }
  // 沒選牌時不顯示內容 (燈泡不亮)，▲ 的說明併到下方操作提示裡
  finish();
}

// 圓角方形的動作按鈕：可以做的亮起來，不能做的灰掉
function roundBtn(row, label, cls, enabled, fn, active) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'rbtn ' + cls + (enabled ? ' ready' : '') + (active ? ' active' : '');
  b.textContent = label;
  b.disabled = !enabled;
  if (enabled && fn) b.onclick = fn;
  row.appendChild(b);
  return b;
}

function btn(text, cls, fn) {
  const b = document.createElement('button');
  b.textContent = text;
  if (cls) b.className = cls;
  b.onclick = fn;
  actBox.appendChild(b);
  return b;
}

let actBox = null;
// 目前展開選擇框的動作 (目前只有 'chi')
let claimPick = null;
// 自己回合有多種槓法時，是否展開選擇框
let kongPick = false;

// 有人打牌可以吃碰槓時，手牌中跟這些動作有關的牌 (用牌值表示)
function claimRelated() {
  if (!S || S.phase !== 'claim' || !S.claim || S.claim.resp || !S.last) return null;
  const o = S.claim.opts, lt = S.last.tile, set = new Set();
  if (o.pong || o.kong) set.add(lt);
  (o.chi || []).forEach((p) => p.forEach((t) => set.add(t)));
  return set.size ? set : null;
}
// check
function swapTip(box, row) {
  const h = CHECK && eyeOn ? S.swapHint : null;
  if (!h) return;
  const names = h.tiles.map(tileName).join(' ');
  const text = S.phase === 'swapAsk' ? (h.swap ? `推薦：換（蓋 ${names}）` : '推薦：不換') : `推薦蓋：${names}`;
  if (S.phase === 'swapAsk') { const b = row.querySelector(h.swap ? 'button.rbtn.swap' : 'button.rbtn.swapno'); if (b) b.classList.add('rec'); }
  box.appendChild(Object.assign(document.createElement('span'), { className: 'hint rec-tip', textContent: text }));
}
// 先畫到暫存容器，內容沒變就保留舊按鈕，避免點擊途中按鈕被重建而失效
function renderActions() {
  // 聽牌／眼牌後的提示放在按鈕下方
  const me = S.seats[S.you];
  $('stateHint').textContent = S.spectating || !me || S.phase === 'over' || S.phase === 'seatPick' ? ''
    : me.yan ? '眼牌中，只能摸打'
    : '';
  const real = $('actions');
  actBox = document.createElement('div');
  renderActionsInto(actBox);
  if (actBox.innerHTML === real.innerHTML) return;
  real.replaceChildren(...actBox.childNodes);
}

function renderActionsInto(box) {
  if (S.spectating || (S.seats[S.you] && (S.seats[S.you].yan || S.seats[S.you].migi) && S.phase !== 'over')) {
    const bar = document.createElement('div');
    bar.className = 'spectator-bar';
    const lbl = document.createElement('span');
    lbl.className = 'spec-lbl';
    lbl.textContent = S.spectating && !S.tingViewer ? '👀 觀看視角：點選玩家座位即可觀看手牌' : '👀 眼牌／MIGI 中：點選玩家座位即可觀看手牌';
    bar.appendChild(lbl);
    box.appendChild(bar);
    return;
  }
  if (S.phase === 'seatPick') return;
  if (S.phase === 'dice') return;
  if (S.phase === 'swapAsk') {
    if (S.spectating) return;
    if (S.dealer !== S.you) {
      // 非莊家可先選牌，但要等莊家按換牌才能按
      const wrow = document.createElement('div');
      wrow.className = 'claimbtns';
      roundBtn(wrow, '換', 'swap', false, () => {});
      box.appendChild(wrow);
      return;
    }
    const row = document.createElement('div');
    row.className = 'claimbtns';
    roundBtn(row, '換', 'swap', swapSel.length === 3, () => {
      const tiles = swapSel.map((k) => S.hand[k]);
      send({ type: 'swapstart' });
      send({ type: 'cover', tiles });
    });
    roundBtn(row, '不換', 'pass swapno', true, () => send({ type: 'skipswap' }));
    box.appendChild(row);
    swapTip(box, row);
    return;
  }
  if (S.phase === 'swapSelect') {
    if (S.seats[S.you].confirmed) { box.innerHTML = '<span class="hint">已確定，等待其他玩家…</span>'; return; }
    const row = document.createElement('div');
    row.className = 'claimbtns';
    roundBtn(row, '換', 'swap', swapSel.length === 3, () => send({ type: 'cover', tiles: swapSel.map((k) => S.hand[k]) }));
    box.appendChild(row);
    swapTip(box, row);
    return;
  }
  if (S.phase === 'migiAsk') {
    if (!S.migiAsk) return;
    const row = document.createElement('div');
    row.className = 'claimbtns';
    roundBtn(row, 'MIGI', 'migi', true, () => send({ type: 'migi' }));
    roundBtn(row, '不 MIGI', 'pass swapno', true, () => send({ type: 'skipmigi' }));
    box.appendChild(row);
    return;
  }
  if (S.phase === 'swapPick') {
    box.innerHTML = `<span class="hint">${S.turn === S.you ? '系統自動隨機幫你取牌…' : `${S.seats[S.turn].name} 取牌中…`}</span>`;
    return;
  }
  if (S.phase === 'lastDraw') {
    if (S.turn !== S.you) return;
    const row = document.createElement('div');
    row.className = 'claimbtns';
    roundBtn(row, '摸', 'swap', true, () => send({ type: 'draw' }));
    roundBtn(row, '不摸', 'pass swapno', true, () => send({ type: 'endhand' }));
    box.appendChild(row);
    return;
  }
  if (S.phase === 'discard' && S.turn === S.you && S.actions) {
    const a = S.actions;
    // 可以自摸時，只顯示自摸按鈕 (不顯示 MIGI、暗槓、加槓)
    // 可以自摸時，一樣顯示五個按鈕，「胡」改成「自摸」；不胡就直接打牌，所以「過」不能按
    if (a.huAny && !a.hu) {
      box.appendChild(Object.assign(document.createElement('span'), { className: 'hint', textContent: '可以自摸，但公牌沒選對：請選出能胡的 3 張公牌' }));
    }
    if (a.hu) {
      const row = document.createElement('div');
      row.className = 'claimbtns';
      roundBtn(row, '吃', 'chi', false);
      roundBtn(row, '碰', 'pong', false);
      roundBtn(row, '槓', 'kong', false);
      roundBtn(row, '聽', 'ting', false);
      roundBtn(row, '自摸', 'hu zimo', true, () => send({ type: 'hu' }));
      roundBtn(row, '過', 'pass', false);
      box.appendChild(row);
      return;
    }
    if (a.locked) {
      box.appendChild(Object.assign(document.createElement('span'), { className: 'hint', textContent: '眼牌／MIGI 中：自動摸打，能胡就自動胡' }));
      return;
    }
    if (a.migi && a.migi.length) {
      const row = document.createElement('div');
      row.className = 'claimbtns';
      if (migiChoice == null) {
        roundBtn(row, 'MIGI', 'migi', true, () => { migiChoice = 'yes'; tingChoice = false; selected = null; renderGame(); });
        roundBtn(row, '不 MIGI', 'pass swapno', true, () => { migiChoice = 'no'; selected = null; renderGame(); });
        box.appendChild(row);
        box.appendChild(Object.assign(document.createElement('span'), { className: 'hint', textContent: '可以 MIGI！請先選擇，再打牌' }));
        return;
      } else if (migiChoice === 'yes') {
        roundBtn(row, '取消', 'pass swapno', true, () => { migiChoice = null; selected = null; renderGame(); });
        box.appendChild(row);
        box.appendChild(Object.assign(document.createElement('span'), { className: 'hint', textContent: 'MIGI：點兩下亮著的牌打出' }));
        return;
      }
      // migiChoice === 'no'：繼續顯示一般的出牌按鈕
    }
    // 暗槓、加槓：一樣用吃碰槓胡過五個按鈕，有得槓時「槓」亮起來。多種槓法時點「槓」展開選擇框
    const kongs = [...a.angang.map((t) => ({ type: 'angang', tile: t })), ...a.jiagang.map((t) => ({ type: 'jiagang', tile: t }))];
    const tingList = a.ting || [];
    const inTing = !!(S.seats[S.you] && S.seats[S.you].ting && !S.seats[S.you].yan && !S.seats[S.you].migi);
    if (kongs.length || tingList.length || a.yan || inTing) {
      const row = document.createElement('div');
      row.className = 'claimbtns';
      // 連續槓：按鈕外觀相同但槓的牌不同時，不能沿用舊按鈕 (舊的點擊會送出上一次的槓)
      row.dataset.kongs = tingList.length + '|' + (a.yan ? 'yan|' : '') + (inTing ? 'inting|' : '') + kongs.map((k) => `${k.type}:${k.tile}`).join(',');
      const doKong = (k) => { kongPick = false; tingChoice = false; yanChoice = false; send({ type: k.type, tile: k.tile }); };
      roundBtn(row, '吃', 'chi', false);
      roundBtn(row, '碰', 'pong', false);
      const kongBtn = roundBtn(row, '槓', 'kong', kongs.length > 0, kongs.length > 0 ? () => {
        if (kongs.length === 1) doKong(kongs[0]);
        else { kongPick = !kongPick; tingChoice = false; yanChoice = false; renderGame(); }
      } : null, kongPick);
      // check：推薦要不要槓
      const kh = CHECK && eyeOn ? S.kongHint : null;
      if (kh && kh.type !== 'pass' && kongBtn) kongBtn.classList.add('rec');
      roundBtn(row, '聽', 'ting', tingList.length > 0 || inTing, () => {
        if (inTing) {
          kongPick = false; tingChoice = false; yanChoice = false; selected = null;
          send({ type: 'cancelTing' });
          return;
        }
        tingChoice = !tingChoice; yanChoice = false; migiChoice = null; kongPick = false; selected = null; renderGame();
      }, inTing || tingChoice);
      const canYanNow = !!(a.yan || (tingChoice && tingList.length > 0));
      roundBtn(row, canYanNow || yanChoice ? '眼' : '胡', 'hu' + (canYanNow || yanChoice ? ' yan' : ''), canYanNow || yanChoice, (canYanNow || yanChoice) ? () => {
        yanChoice = !yanChoice;
        kongPick = false;
        tingChoice = false;
        selected = null;
        if (yanChoice) toast('支付一台為代價，可看對手手牌，自動摸打，不可過水');
        renderGame();
      } : null, yanChoice);
      roundBtn(row, '過', 'pass', false);
      if (kongPick && kongs.length > 1 && !tingChoice) {
        const pick = document.createElement('div');
        pick.className = 'claimpick';
        kongs.forEach((k) => {
          const d = document.createElement('div');
          d.className = 'chiopt';
          d.title = k.type === 'angang' ? '暗槓' : '加槓';
          if (kh && kh.type === k.type && kh.tile === k.tile) d.classList.add('rec');
          d.appendChild(tileEl(k.tile, 'sm'));
          d.onclick = () => doKong(k);
          pick.appendChild(d);
        });
        row.appendChild(pick);
      }
      box.appendChild(row);
      if (kh) {
        const kt = Object.assign(document.createElement('span'), { className: 'hint rec-tip', textContent: kh.type === 'pass' ? '推薦：不槓' : `推薦：${kh.type === 'angang' ? '暗槓' : '加槓'} ${tileName(kh.tile)}` });
        box.appendChild(kt);
      }
    }
    if (box.children.length === 1) {
      const tingTip = S.ting && S.ting.byDiscard ? '・▲ 打出就聽牌，點選看聽什麼' : '';
      box.insertAdjacentHTML('beforeend', `<span class="hint">${yanChoice ? '支付一台為代價，可看對手手牌，自動摸打，不可過水（點兩下亮著的牌打出）' : inTing ? '' : tingChoice ? '聽：點兩下亮著的牌打出' : '點兩下打出' + tingTip}</span>`);
    }
  } else if (S.phase === 'claim' && S.claim && !S.claim.resp) {
    const o = S.claim.opts;
    const lt = S.last.tile;
    const chi = o.chi || [];
    const done = (msg) => { claimPick = null; send(msg); };
    // check
    const hint = CHECK && eyeOn ? S.claim.hint : null;
    // 五個圓形按鈕：可以做的亮起來，不能做的灰掉不能點
    const row = document.createElement('div');
    row.className = 'claimbtns';
    const round = (label, cls, enabled, fn) => roundBtn(row, label, cls, enabled, fn, claimPick === cls);
    // 只有一種選擇就直接執行，有多種 (例如吃 123 / 234) 才跳出選擇框
    const choose = (kind, count, run) => () => {
      if (count > 1) { claimPick = claimPick === kind ? null : kind; renderGame(); }
      else run();
    };
    round('吃', 'chi', chi.length > 0, choose('chi', chi.length, () => done({ type: 'chi', tiles: chi[0] })));
    // 點吃後，選擇框取代碰、槓、胡：吃 [選擇框] 過。再點一次吃就回復原狀
    if (claimPick === 'chi' && chi.length > 1) {
      const pick = document.createElement('div');
      pick.className = 'claimpick';
      chi.forEach((p) => {
        const [a, b] = p.slice().sort((x, y) => x - y);
        const d = document.createElement('div');
        d.className = 'chiopt';
        [a, lt, b].forEach((t, k) => d.appendChild(tileEl(t, 'sm' + (k === 1 ? ' claimed' : ''))));
        d.onclick = () => done({ type: 'chi', tiles: p });
        if (hint && hint.type === 'chi' && hint.tiles && [...hint.tiles].sort((x, y) => x - y).join() === [a, b].join()) d.classList.add('rec');
        pick.appendChild(d);
      });
      row.appendChild(pick);
    } else {
      round('碰', 'pong', !!o.pong, () => done({ type: 'pong' }));
      round('槓', 'kong', !!o.kong, () => done({ type: 'kong' }));
      const inTing = !!(S.seats[S.you] && S.seats[S.you].ting && !S.seats[S.you].yan && !S.seats[S.you].migi);
      round('聽', 'ting', inTing, inTing ? () => done({ type: 'cancelTing' }) : null);
      round('胡', 'hu', !!o.hu, () => done({ type: 'hu' }));
    }
    // 可以胡別人的牌時，不胡就是「過水」
    round(o.hu || o.huAny ? '過水' : '過', 'pass' + (o.hu || o.huAny ? ' guoshui' : ''), !o.forced, () => done({ type: 'pass' }));
    if (hint) {
      const b = row.querySelector('button.rbtn.' + hint.type);
      if (b) b.classList.add('rec');
      const names = { hu: '胡', pong: '碰', kong: '槓', chi: '吃', pass: o.hu ? '過水' : '過' };
      const tip = document.createElement('span');
      tip.className = 'hint rec-tip';
      tip.textContent = `推薦：${names[hint.type]}${hint.type === 'chi' && hint.tiles ? '（' + [...hint.tiles, lt].sort((x, y) => x - y).map(tileName).join(' ') + '）' : ''}`;
      box.appendChild(row);
      box.appendChild(tip);
    } else box.appendChild(row);
    if (o.huAny) box.appendChild(Object.assign(document.createElement('span'), { className: 'hint', textContent: '可以胡，但公牌沒選對：請選出能胡的 3 張公牌，超時就過水' }));
    if (o.forced) box.appendChild(Object.assign(document.createElement('span'), { className: 'hint', textContent: '已眼牌／MIGI，必須胡牌' }));
  } else if (S.phase === 'claim' && S.claim && S.claim.resp) {
    box.innerHTML = '<span class="hint">已選擇，等待其他玩家…</span>';
  }
}

// 手機聊天視窗收起時，計算未讀訊息數
let chatSeen = 0, chatUnread = 0;
function updateUnread() {
  if (document.body.classList.contains('chat-open')) { chatSeen = S.chat.length; chatUnread = 0; }
  else chatUnread = Math.min(99, S.chat.filter((c, k) => k >= chatSeen && !c.sys).length);
}
$('chatClose').onclick = () => { document.body.classList.remove('chat-open'); if (S) renderGame(); };
function renderChat() {

  const log = $('chatlog');
  const atBottom = log.scrollTop + log.clientHeight >= log.scrollHeight - 20;
  log.innerHTML = '';
  S.chat.forEach((c) => {
    const d = document.createElement('div');
    if (c.sys) { d.className = 'sys'; d.textContent = '• ' + c.text; }
    else d.textContent = `${c.from}：${c.text}`;
    log.appendChild(d);
  });
  if (atBottom) log.scrollTop = log.scrollHeight;
}
$('chatForm').onsubmit = (e) => {
  e.preventDefault();
  const v = $('chatInput').value.trim();
  if (v) send({ type: 'chat', text: v });
  $('chatInput').value = '';
};

let resultShownKey = '', resultTimer = null;
function renderResult() {
  const m = $('resultModal');
  if (S.phase !== 'over' || !S.result) { m.classList.add('hidden'); return; }
  // 先讓「胡！」「自摸！」的對話框秀一下，再跳出結算畫面
  const key = `${S.handNo}-${S.result.nextAt}`;
  if (key !== resultShownKey) {
    m.classList.add('hidden');
    if (!resultTimer) {
      resultTimer = setTimeout(() => {
        resultTimer = null;
        resultShownKey = key;
        if (S && S.phase === 'over') renderResult();
      }, S.result.draw ? 600 : (S.result.selfDraw || S.result.special) && fxActive() ? ZIMO_FX_MS + 200 : 1500);
    }
    return;
  }
  const r = S.result;
  let h = '<div class="box">';
  if (r.draw) h += '<h2>流局</h2><p>牌牆已摸完，莊家連莊。' + ` <b class="streak">🔥 連${S.streak}拉${S.streak}</b>` + '</p>';
  else {
    const w = S.seats[r.winner].name;
    h += `<h2>${w} ${r.special || (r.selfDraw ? '自摸' : r.rob ? '搶槓' : '胡牌')}　${r.tai} 台${r.mult > 1 ? `　(底 + 台) ×${r.mult}` : ''}</h2>`;
    if (r.special === '七搶一') h += `<p>付款：${S.seats[r.from].name}（持有第 8 張花）</p>`;
    else if (!r.selfDraw) h += `<p>放槍：${S.seats[r.from].name}　胡 ${tileName(r.tile)}</p>`;
    h += '<div class="items">' + r.items.map((i) => `<div><span>${i.name}</span><span>${i.text || i.tai + ' 台'}</span></div>`).join('') + '</div>';
    if (r.dice) h += `<p class="hint">本局骰子：${r.dice.map((v) => DICE_FACE[v - 1]).join(' ')}${r.diceRule ? `（骰規：${r.diceRule}）` : '（無骰規）'}</p>`;
    h += '<div class="row" style="margin:10px 0">';
    const hand = S.seats[r.winner].hand || [];
    const tmp = document.createElement('div');
    hand_with_pub(hand, r.special ? null : r.pubUsed, 'sm').forEach((e) => tmp.appendChild(e));
    S.seats[r.winner].melds.forEach((mm) => tmp.appendChild(meldEl(mm)));
    if (!r.selfDraw && r.tile != null) tmp.appendChild(tileEl(r.tile, 'sm latest'));
    if (r.special) S.seats[r.winner].flowers.forEach((t) => tmp.appendChild(tileEl(t, 'sm')));
    h += tmp.innerHTML + '</div>';
  }
  h += '<table>' + S.seats.map((s, i) => {
    const d = r.delta ? r.delta[i] : 0;
    return `<tr><td>${s.name}</td><td>${S.scores[i]}</td><td class="${d > 0 ? 'pos' : d < 0 ? 'neg' : ''}">${d > 0 ? '+' : ''}${d}</td></tr>`;
  }).join('') + '</table>';
  if (r.jiangOver) h += `<p class="big" style="color:#f4c542">第 ${r.jiang} 將結束！下一將重新選座位、擲骰決定莊家</p>`;
  const ready = r.nextReady || [];
  const iReady = !!ready[S.you];
  const nextBtnHtml = S.spectating ? '' : `<button id="nextBtn"${iReady ? ' disabled' : ''}>${iReady ? '已確認' : r.jiangOver ? '下一將' : '下一局'}</button> `;
  const waitNames = S.seats.map((s, p) => (ready[p] ? '' : s.name)).filter(Boolean);
  const waitHtml = waitNames.length ? `<p class="hint">等待確認：${waitNames.join('、')}</p>` : '';
  h += `${waitHtml}${nextBtnHtml}<span class="timer" id="nextTimer"></span></div>`;
  m.innerHTML = h;
  m.classList.remove('hidden');
  if (!S.spectating && !iReady) {
    $('nextBtn').onclick = () => { const b = $('nextBtn'); b.disabled = true; b.textContent = '已確認'; send({ type: 'next' }); };
  }
}

let clockDeadline = 0, clockTotal = 0;
// 玩家思考太久：發牌機的吐槽由伺服器挑選、同時送給所有人 (dealerNag)，這裡只負責顯示；換到下一個等待階段就收起來
const nag = { key: null };
function showDealerNag(text) {
  Object.assign(dealerShout, { text, until: Date.now() + 3000, nag: true });
  syncDealerSay();
  setTimeout(syncDealerSay, 3050);
}
function nagTick() {
  const thinking = S.phase === 'discard' || S.phase === 'lastDraw' || S.phase === 'claim';
  const key = thinking ? `${S.handNo}|${S.phase}|${S.turn}|${S.deadline}` : null;
  if (key !== nag.key) {
    nag.key = key;
    if (dealerShout.nag) { dealerShout.text = null; dealerShout.until = 0; dealerShout.nag = false; syncDealerSay(); }
  }
}
function startTimer() {
  clearInterval(tick);
  const upd = () => {
    if (!S) { clearInterval(tick); return; }
    const left = Math.max(0, Math.ceil((S.deadline - Date.now()) / 1000));
    const timed = S.phase === 'discard' || S.phase === 'lastDraw' || S.phase === 'claim' || S.phase === 'migiAsk' || S.phase === 'seatPick' || S.phase === 'dice' || S.phase.startsWith('swap');
    if (S.deadline !== clockDeadline) { clockDeadline = S.deadline; clockTotal = left; }
    clockTotal = Math.max(clockTotal, left);
    if (clock) { clock.show(timed); if (timed) clock.set(left, clockTotal); }
    const t = $('timer');
    if (t && timed && !clock) t.textContent = `⏱ ${left}s`;
    nagTick();
    const nt = $('nextTimer');
    if (nt && S.result && S.result.nextAt) nt.textContent = `${Math.max(0, Math.ceil((S.result.nextAt - Date.now()) / 1000))} 秒後自動開始`;
  };
  upd();
  tick = setInterval(upd, 500);
}

function toast(text) {
  const d = document.createElement('div');
  d.className = 'toast';
  d.textContent = text;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 2500);
}

// 觀戰者加入的顯眼提示
function showSpecJoin(name) {
  const d = document.createElement('div');
  d.className = 'spec-join';
  d.textContent = `👀 ${name} 開始觀戰`;
  specBox().appendChild(d);
  setTimeout(() => { d.classList.add('out'); setTimeout(() => d.remove(), 400); }, 4000);
}

const DICE_FACE = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
// 牌桌上的 3D 骰子：發牌機把 3 顆骰子分別射向右邊、自己、左邊，在牌桌上滾動後停下
function syncDice3d() {
  if (!diceTable) return;
  if (S.phase !== 'dice' || !S.dice) { diceSeen.key = null; diceTable.clear(); return; }
  const d = S.dice;
  if (!d.values) { diceSeen.idleHand = S.handNo; diceSeen.key = null; diceTable.clear(); return; }
  const key = `${S.handNo}-${d.rolledAt}`;
  if (diceSeen.key === key) return;
  diceSeen.key = key;
  const box = $('center').getBoundingClientRect();
  if (!box.width) return;
  const animate = diceSeen.idleHand === S.handNo && !noMotion.matches && !document.hidden; // 中途連線進來就直接顯示結果
  const dir = [[0, 1], [1, 0], [0, -1], [-1, 0]]; // 自己 (下)、下家 (右)、對家 (上)、上家 (左)
  const rnd = (n) => (Math.random() * 2 - 1) * n;
  const items = d.values.map((value, j) => {
    const k = [1, 0, 3][j]; // 只往右、自己、左三個方向丟，不往上丟 (上方會被對話框擋住)
    const [dx, dy] = dir[k];
    const along = 0.5 + Math.random() * 0.12; // 沿著朝向那位玩家的方向，離中心的距離 (佔半個牌桌的比例)
    const to = {
      x: box.width / 2 + dx * (box.width / 2) * along * 0.9 + (dx ? rnd(box.width * 0.04) : rnd(box.width * 0.18)),
      y: box.height / 2 + dy * (box.height / 2) * along * 0.9 + (dy ? rnd(box.height * 0.04) : rnd(box.height * 0.18)),
    };
    return { value, to, from: { x: box.width / 2, y: box.height / 2 }, delay: 0, k };
  });
  if (!animate) { diceSeen.finished = key; diceTable.show(items, false); return; }
  setTimeout(() => { diceSeen.finished = key; syncDealerSay(); }, 2300); // 骰子停下來之後氣泡就收起來
  // 發牌機一顆一顆轉向、射出：骰子從砲口飛出的時間，跟著發牌機的出手時間
  items.forEach((it, j) => {
    const to = { left: box.left + it.to.x - 20, top: box.top + it.to.y - 20, width: 40, height: 40 };
    const th = dealer ? dealer.throwTo(j * 380, to) : null;
    if (th) {
      it.from = { x: th.from.left + th.from.width / 2 - box.left, y: th.from.top + th.from.height / 2 - box.top };
      it.delay = th.release;
    } else it.delay = j * 380;
  });
  diceTable.show(items, true);
}
// 每將開始：發牌機把東南西北各發一張給玩家，牌直接放在玩家的手牌區 (大家都看得到)，發到哪張就決定座位
// 玩家 i 抓到的風牌 (抓位階段才有)；還沒發到就是 null
function pickedWind(i) {
  if (S.phase !== 'seatPick' || !S.seatPick) return null;
  const slot = S.seatPick.slots.find((x) => x.owner === i);
  return slot ? slot.wind : null;
}
function seatWindEl(i) {
  const w = pickedWind(i);
  if (w === null) return null;
  const d = document.createElement('div');
  d.className = 'seatwind';
  d.appendChild(tileEl(27 + w, ''));
  return d;
}
// 發牌機的說話氣泡：放在牌桌中央發牌機的上方，依階段喊話：抓位 → 莊家 XXX 擲骰 → 發牌 → 開門 → 補花 → 選三張換牌 → 牌局開始 (抓位完畢、擲骰結束時不顯示)
function dealerSayText() {
  if (!S) return null;
  if (dealerShout.text && Date.now() < dealerShout.until && !S.phase.startsWith('swap')) return dealerShout.text;
  if (S.phase === 'swapSelect') return '選三張換牌';
  if (S.phase === 'seatPick' && S.seatPick) return S.seatPick.done ? null : '抓位';
  if (S.phase === 'dice' && S.dice) {
    const d = S.dice;
    if (d.values && diceSeen.finished === `${S.handNo}-${d.rolledAt}`) return null;
    return `莊家 ${S.seats[d.thrower].name} 擲骰`;
  }
  if (S.phase === 'flower' && S.dealStage) return { deal: '發牌', door: '開門', flower: '補花' }[S.dealStage] || null;
  return null;
}
function syncDealerSay() {
  const text = dealerSayText();
  if (text === null) return hideDealerSay();
  showDealerSay(text);
}
function showDealerSay(text) {
  let el = $('dealerSay');
  if (el && el.dataset.text !== text) { el.remove(); el = null; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'dealerSay';
    el.dataset.text = text;
    el.className = 'say say-dealer from0';
    el.appendChild(Object.assign(document.createElement('span'), { className: 'say-name', textContent: '發牌機' }));
    el.appendChild(Object.assign(document.createElement('div'), { className: 'say-line', textContent: text }));
    $('sayLayer').appendChild(el);
    if (voiceOn) { speechSynthesis.cancel(); speak(text, 3); } // 發牌機的話也念出來 (只在新氣泡出現時念一次)
  }
  const c = $('center').getBoundingClientRect();
  if (!c.width) return;
  el.style.left = Math.max(4, c.left + c.width / 2 - el.offsetWidth / 2) + 'px';
  el.style.top = Math.max(4, c.top + c.height / 2 - el.offsetHeight - 52) + 'px';
}
function hideDealerSay() {
  const el = $('dealerSay');
  if (el) el.remove();
}
// ---------- 玩家說話 ----------
// 伺服器在打牌、吃、碰、槓、胡時送來 say 事件，在該玩家旁邊跳出對話框 (電腦也一樣)
const SAY_TEXT = { pong: '碰！', chi: '吃！', kong: '槓！', hu: '胡！', zimo: '自摸！', rob: '搶槓！', flower: '花！' };
const sayEls = {};
// 觀戰者的聊天對話框：固定疊在右上角的觀看區
function specBox() {
  let box = $('specSayBox');
  if (!box) {
    box = document.createElement('div');
    box.id = 'specSayBox';
    $('sayLayer').appendChild(box);
  }
  return box;
}
function showSpecSay(m) {
  const box = specBox();
  const el = document.createElement('div');
  el.className = 'say say-chat say-spec';
  el.appendChild(Object.assign(document.createElement('span'), { className: 'say-name', textContent: m.name || '👀' }));
  el.appendChild(Object.assign(document.createElement('div'), { className: 'say-line', textContent: m.text || '' }));
  box.appendChild(el);
  while (box.children.length > 4) box.firstChild.remove();
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 250); }, 4000);
}
function showSay(m) {
  if (!S || S.state !== 'playing') return;
  const fromSpec = m.seat < 0; // 觀戰者聊天：沒有座位，對話框放在自己的牌區
  const k = fromSpec ? 0 : (m.seat - S.you + 4) % 4; // 0 自己、1 下家 (右)、2 對家、3 上家 (左)
  if (fromSpec) { showSpecSay(m); return; }
  const anchor = k === 0 ? $('me') : $('seat' + k);
  if (!anchor || !anchor.offsetParent) return;
  const win = ['hu', 'zimo', 'rob', 'special'].includes(m.kind);
  const call = ['pong', 'chi', 'kong', 'flower'].includes(m.kind);
  const el = document.createElement('div');
  el.className = 'say ' + (win ? 'say-win' : call ? 'say-call' : m.kind === 'migi' || m.kind === 'ting' || m.kind === 'yan' ? 'say-migibox' : m.kind === 'chat' ? 'say-chat' : 'say-discard') + ' from' + k + (fromSpec ? ' inside' : '');
  const name = document.createElement('span');
  name.className = 'say-name';
  name.textContent = m.kind === 'chat' && m.name ? m.name : S.seats[m.seat] ? S.seats[m.seat].name : '';
  el.appendChild(name);
  const line = document.createElement('div');
  line.className = 'say-line';
  if (m.kind === 'chat') {
    line.textContent = m.text || '';
  } else if (m.kind === 'discard' || m.kind === 'migi' || m.kind === 'ting' || m.kind === 'yan') {
    if (m.kind === 'migi' || m.kind === 'ting' || m.kind === 'yan') {
      line.appendChild(Object.assign(document.createElement('b'), { className: 'say-migi', textContent: m.kind === 'yan' ? '眼牌！' : m.kind === 'ting' ? '聽牌！' : 'MIGI！' }));
      if (m.tile != null) {
        const tileRow = document.createElement('div');
        tileRow.className = 'say-tile-row';
        tileRow.appendChild(tileEl(m.tile, 'sm'));
        tileRow.append(' ' + tileName(m.tile));
        line.appendChild(tileRow);
      }
    } else {
      if (m.tile != null) {
        line.appendChild(tileEl(m.tile, 'sm'));
        line.append(tileName(m.tile));
      }
    }
  } else {
    line.append(m.text && (m.kind === 'special' || m.kind === 'zimo') ? `${m.text}！` : SAY_TEXT[m.kind] || '');
  }
  el.appendChild(line);
  if (m.kind !== 'chat') speakSay(m);
  if (m.kind === 'zimo' && m.fx) showZimoFx(m);
  // 同一位玩家的新對話框取代舊的
  if (sayEls[m.seat]) sayEls[m.seat].remove();
  sayEls[m.seat] = el;
  $('sayLayer').appendChild(el);
  placeSay(el, anchor, k);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => { el.remove(); if (sayEls[m.seat] === el) delete sayEls[m.seat]; }, 250); }, win ? 2200 : m.kind === 'chat' ? 3000 : call || m.kind === 'migi' || m.kind === 'ting' || m.kind === 'yan' ? 800 : 1300);
}

// ---------- 自摸特效 ----------
// 全螢幕暗幕 + 光芒，胡牌的整副牌放在正中間，下方依序顯示 4 台以上的牌型、門清一摸三 / 自摸
const ZIMO_FX_MS = 4000;
let fxEl = null;
const fxActive = () => !!fxEl;
function showZimoFx(m) {
  const fx = m.fx;
  if (fxEl) fxEl.remove();
  const el = document.createElement('div');
  el.id = 'zimoFx';
  const rays = document.createElement('div');
  rays.className = 'fx-rays';
  el.appendChild(rays);
  const box = document.createElement('div');
  box.className = 'fx-box';
  const who = document.createElement('div');
  who.className = 'fx-who';
  who.textContent = S.seats[m.seat] ? S.seats[m.seat].name : '';
  box.appendChild(who);
  const row = document.createElement('div');
  row.className = 'fx-hand';
  let n = 0;
  const add = (node) => { node.style.setProperty('--i', n++); node.classList.add('fx-in'); row.appendChild(node); };
  hand_with_pub(fx.hand, fx.pubUsed, 'sm').forEach(add);
  fx.melds.forEach((mm) => add(meldEl(mm)));
  if (fx.drawn != null) add(tileEl(fx.drawn, 'sm latest fx-drawn'));
  box.appendChild(row);
  const txt = document.createElement('div');
  txt.className = 'fx-text';
  fx.lines.forEach((l, k) => {
    const d = document.createElement('div');
    d.className = k === fx.lines.length - 1 ? 'fx-main' : 'fx-big';
    d.textContent = l;
    d.style.animationDelay = `${0.5 + k * 0.35}s`;
    txt.appendChild(d);
  });
  box.appendChild(txt);
  el.appendChild(box);
  document.body.appendChild(el);
  fxEl = el;
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => { el.remove(); if (fxEl === el) fxEl = null; }, 400);
  }, ZIMO_FX_MS - 400);
  setTimeout(() => { if (fxEl === el) fxEl = null; }, ZIMO_FX_MS);
}

// 對話框位置：不能遮住海底的牌 (各家牌河、換牌蓋牌)，也盡量不蓋到其他人的對話框
// 電腦版：放在牌桌中央的空位 (海底裡沒有牌的地方)，由靠近說話玩家的位置先挑
// 手機版：放在說話玩家的手牌／座位區域 (對家在上方、上家在左、下家在右、自己在下方)
function placeSay(el, anchor, k) {
  const w = el.offsetWidth, h = el.offsetHeight;
  const vw = window.innerWidth, vh = window.innerHeight;
  const rects = (sel) => [...document.querySelectorAll(sel)].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height);
  const others = [...document.querySelectorAll('#sayLayer .say')].filter((e) => e !== el && !e.classList.contains('out')).map((e) => e.getBoundingClientRect());
  const area = (x, y, r) => Math.max(0, Math.min(x + w, r.right) - Math.max(x, r.left)) * Math.max(0, Math.min(y + h, r.bottom) - Math.max(y, r.top));
  const sum = (x, y, list) => list.reduce((t, r) => t + area(x, y, r), 0);
  const pool = rects('#center .pool .tile, #center .cover');
  const hand = rects('#myHand .tile');
  const a = anchor.getBoundingClientRect();
  const ax = a.left + a.width / 2, ay = a.top + a.height / 2;

  let x0, x1, y0, y1;
  {
    if (k === 3) {
      // 上家 (左)：在左側玩家區域，沿垂直方向挑選不遮海底的位置
      x0 = Math.max(2, Math.min(vw - w - 4, a.left + 2));
      x1 = Math.max(x0, Math.min(vw - w - 4, a.left + 6));
      y0 = Math.max(4, a.top + 4);
      y1 = Math.max(y0, Math.min(vh - h - 4, a.bottom - h - 4));
    } else if (k === 1) {
      // 下家 (右)：在右側玩家區域，沿垂直方向挑選不遮海底的位置
      x0 = Math.max(4, Math.min(vw - w - 2, a.right - w - 6));
      x1 = Math.max(x0, Math.min(vw - w - 2, a.right - w - 2));
      y0 = Math.max(4, a.top + 4);
      y1 = Math.max(y0, Math.min(vh - h - 4, a.bottom - h - 4));
    } else if (k === 2) {
      // 對家 (上)：在上方對家手牌／座位區
      const cx = a.left + (a.width - w) / 2;
      x0 = Math.max(4, Math.min(vw - w - 4, cx - 16));
      x1 = Math.max(x0, Math.min(vw - w - 4, cx + 16));
      y0 = Math.max(4, a.top + 2);
      y1 = Math.max(y0, Math.min(vh - h - 4, a.bottom - h - 2));
    } else {
      // 自己 (下)：在自己的手牌／操作區上方，避開手牌
      x0 = Math.max(4, a.left + 4);
      x1 = Math.max(x0, Math.min(vw - w - 4, a.right - w - 4));
      y0 = Math.max(4, a.top + 2);
      y1 = Math.max(y0, Math.min(vh - h - 4, a.bottom - h - 4));
    }
  }
  let best = null;
  const N = 16;
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
    const x = x0 + ((x1 - x0) * i) / N, y = y0 + ((y1 - y0) * j) / N;
    // 先比遮住的牌 (海底最重要，其次是別人的對話框；自己喊牌時避開自己的手牌)，再比離說話玩家的距離
    const c = sum(x, y, pool) * 20 + sum(x, y, others) * 4 + (k === 0 ? sum(x, y, hand) * 0.05 : 0);
    const d = Math.hypot(x + w / 2 - ax, y + h / 2 - ay);
    if (!best || c < best.c - 1 || (Math.abs(c - best.c) <= 1 && d < best.d)) best = { x, y, c, d };
  }
  el.style.left = (best ? best.x : x0) + 'px';
  el.style.top = (best ? best.y : y0) + 'px';
  el.classList.add('inside'); // 對話框在牌桌中央或座位區，不需要指向座位的小尾巴
}

// ---------- 語音朗讀 (瀏覽器內建 Web Speech API) ----------
// 預設關閉。按牌桌上方的「語音」打開設定面板：開關、調語速、試聽。設定存在這台裝置
const VOICE_OK = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
let voiceOn = VOICE_OK && localStorage.getItem('mj_voice') === 'on';
let voiceRate = Number(localStorage.getItem('mj_voice_rate')) || 1.1;
let zhVoice = null;

// 只用「Google 國語（臺灣）」：這個聲音內建在電腦版 Google Chrome，需要連網。
// 其他瀏覽器 (Safari、Edge、Firefox、手機) 沒有這個聲音，語音功能就不提供
const GOOGLE_TW = '國語（臺灣）';
function pickVoice() {
  if (!VOICE_OK) return;
  zhVoice = speechSynthesis.getVoices().find((v) => /Google/i.test(v.name) && /zh[-_]TW/i.test(v.lang)) || null;
  if (!$('voicePanel').classList.contains('hidden')) fillVoicePanel();
  if (S && S.state === 'playing') renderGame();
}
if (VOICE_OK) { pickVoice(); speechSynthesis.addEventListener('voiceschanged', pickVoice); }

function speak(text, seat = 0, force = false) {
  if ((!voiceOn && !force) || !text || !zhVoice) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = zhVoice.lang;
  u.voice = zhVoice;
  u.rate = voiceRate;
  u.pitch = [1, 1.12, 0.9, 1.05][seat % 4]; // 四個座位音調稍微不同，聽得出是誰
  speechSynthesis.speak(u);
}

// 打牌很快：新的一句直接蓋掉還沒念完的，避免越念越慢
function speakSay(m) {
  if (!voiceOn) return;
  const text = m.kind === 'discard' ? tileName(m.tile)
    : m.kind === 'yan' ? (m.tile != null ? `眼牌，${tileName(m.tile)}` : '眼牌')
    : m.kind === 'ting' ? (m.tile != null ? `聽，${tileName(m.tile)}` : '聽')
    : m.kind === 'migi' ? (m.tile != null ? `MIGI，${tileName(m.tile)}` : 'MIGI')
      : m.kind === 'special' || (m.kind === 'zimo' && m.text) ? m.text
        : ({ pong: '碰', chi: '吃', kong: '槓', hu: '胡', zimo: '自摸', rob: '搶槓', flower: '花' })[m.kind];
  speechSynthesis.cancel();
  speak(text, m.seat);
}

function setVoice(on) {
  voiceOn = on;
  localStorage.setItem('mj_voice', on ? 'on' : 'off');
  if (on) speak('語音已開啟'); // 手機瀏覽器要在點擊時先念一次，之後才能自動念
  else if (VOICE_OK) speechSynthesis.cancel();
}

// ----- 語音設定面板 -----
function fillVoicePanel() {
  const has = !!zhVoice;
  $('vpOn').checked = voiceOn && has;
  $('vpOn').disabled = !has;
  $('vpTest').disabled = !has;
  $('vpRate').value = voiceRate;
  $('vpRateVal').textContent = `${voiceRate.toFixed(2)}×`;
  $('vpVoiceName').textContent = has ? `Google ${GOOGLE_TW}` : '這個瀏覽器沒有';
  $('vpTip').innerHTML = has ? '' :
    `語音只使用「Google ${GOOGLE_TW}」，這個聲音內建在<b>電腦版 Google Chrome</b>（需要連網）。<br>` +
    'Safari、Edge、Firefox 和手機瀏覽器沒有這個聲音，所以不提供語音。';
}
function toggleVoicePanel(force) {
  const p = $('voicePanel');
  const open = force !== undefined ? force : p.classList.contains('hidden');
  p.classList.toggle('hidden', !open);
  if (open) fillVoicePanel();
}
if (VOICE_OK) {
  $('vpClose').onclick = () => toggleVoicePanel(false);
  $('vpOn').onchange = (e) => { setVoice(e.target.checked && !!zhVoice); fillVoicePanel(); if (S) renderGame(); };
  $('vpRate').oninput = (e) => {
    voiceRate = Number(e.target.value);
    localStorage.setItem('mj_voice_rate', String(voiceRate));
    $('vpRateVal').textContent = `${voiceRate.toFixed(2)}×`;
  };
  $('vpTest').onclick = () => { speechSynthesis.cancel(); speak('三萬，碰！自摸，三台！', 0, true); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleVoicePanel(false); });
}
