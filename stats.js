'use strict';
// 計分板：每位玩家 (以 email 區分) 與每台電腦 (以名稱區分) 的累計戰績，存在 data/stats.json
const fs = require('fs');
const path = require('path');

const FILE = process.env.STATS_FILE || path.join(__dirname, 'data', 'stats.json');
const VARIANTS = ['american', 'taiwan', 'texas'];
const VFILE = FILE.replace(/\.json$/, '') + '.variants.json'; // 各麻將種類各自的戰績
let db = {}; // key -> 戰績 (所有種類加總，個人化頁面、成就、收藏用)
let vdb = Object.fromEntries(VARIANTS.map((v) => [v, {}])); // 種類 -> key -> 戰績 (各頁籤的計分板、台數榜用)
let saveTimer = null;

// 成就：所有可胡牌形式 (名稱要和 game.js evaluate 回傳的項目名稱一致)，依台數多到少排列
const ACHIEVEMENTS = [
  ['大四喜', 16], ['字一色', 16],
  ['小四喜', 8], ['大三元', 8], ['清一色', 8], ['五暗刻', 8], ['嚦咕嚦咕', 8], ['MIGI', 8], ['八仙過海', 8], ['七搶一', 8],
  ['四暗刻', 5],
  ['小三元', 4], ['混一色', 4], ['碰碰胡', 4],
  ['花槓', 2], ['三暗刻', 2], ['全求人', 2], ['平胡', 2],
  ['三元牌', 1], ['圈風', 1], ['門風', 1], ['正花', 1], ['自摸', 1], ['門清', 1], ['不求人', 1],
  ['獨聽', 1], ['槓上開花', 1], ['搶槓', 1], ['海底撈月', 1],
].map(([name, tai]) => ({ name, tai }));
const ACH_NAMES = new Set(ACHIEVEMENTS.map((a) => a.name));
const DRAGONS = new Set(['紅中', '發財', '白板']);

// 結算項目名稱 -> 成就名稱 (「圈風 東」「正花 春」「紅中」這類帶牌名的歸成同一個成就)
function achName(n) {
  if (DRAGONS.has(n)) return '三元牌';
  if (n === '四季' || n === '四君子') return '花槓';
  const base = n.split(' ')[0];
  return ACH_NAMES.has(base) ? base : null;
}

function load() {
  try {
    db = JSON.parse(fs.readFileSync(FILE, 'utf8')) || {};
  } catch {
    db = {};
  }
  // 各種類戰績：沒有這個檔 (舊版本) 時，舊紀錄全部歸入美國麻將
  let loaded = null;
  try { loaded = JSON.parse(fs.readFileSync(VFILE, 'utf8')); } catch { /* 沒有檔案 */ }
  vdb = Object.fromEntries(VARIANTS.map((v) => [v, loaded && loaded[v] ? loaded[v] : {}]));
  if (!loaded) vdb.american = JSON.parse(JSON.stringify(db));
  // 舊資料沒有分「跟玩家／跟電腦」的金額：只跟一種對手有過輸贏的，可以確定歸類；其餘留在「舊紀錄（未分類）」
  for (const e of [...Object.values(db), ...VARIANTS.flatMap((v) => Object.values(vdb[v]))]) {
    if (e.moneyVsHuman !== undefined) continue;
    const metHuman = e.vsHuman.w + e.vsHuman.l > 0;
    const metBot = e.vsBot.w + e.vsBot.l > 0;
    e.moneyVsHuman = metHuman && !metBot ? e.money : 0;
    e.moneyVsBot = metBot && !metHuman ? e.money : 0;
  }
}

// 延遲寫檔，並先寫暫存檔再改名，避免寫到一半當機造成檔案損毀
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.mkdirSync(path.dirname(FILE), { recursive: true });
      const tmp = FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(db));
      fs.renameSync(tmp, FILE);
      fs.writeFileSync(VFILE + '.tmp', JSON.stringify(vdb));
      fs.renameSync(VFILE + '.tmp', VFILE);
    } catch (e) {
      console.error('計分板存檔失敗', e.message);
    }
  }, 500);
}

function flush() {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(db));
  fs.writeFileSync(VFILE, JSON.stringify(vdb));
}

// 座位 -> 計分板身分
function keyOf(seat) {
  if (!seat) return null;
  if (seat.bot) return 'b:' + seat.name;
  return seat.token ? 'u:' + seat.token : null;
}

function entry(seat, db) {
  const key = keyOf(seat);
  if (!key) return null;
  if (!db[key]) {
    db[key] = {
      name: seat.name, bot: !!seat.bot, money: 0, moneyVsHuman: 0, moneyVsBot: 0, hands: 0, wins: 0, selfDraws: 0, dealIns: 0,
      vsHuman: { w: 0, l: 0 }, vsBot: { w: 0, l: 0 }, ach: {}, maxTai: 0,
    };
  }
  db[key].name = seat.name; // 暱稱以最新的為準
  return db[key];
}

// 記錄一局結果。seats: 房間座位；result: { draw, winner, from, selfDraw, delta }
// 對戰勝負：胡牌者「贏」每一位付錢的人，付錢的人「輸」給胡牌者；依對手是真人或電腦分開統計
function recordHand(seats, result, variant) {
  record(db, seats, result);
  record(vdb[VARIANTS.includes(variant) ? variant : 'american'], seats, result);
  save();
}
function record(db, seats, result) {
  const es = seats.map((s) => entry(s, db));
  es.forEach((e) => { if (e) e.hands++; });
  if (result && !result.draw) {
    const { winner, delta } = result;
    const we = es[winner];
    if (we) {
      we.wins++;
      if (result.selfDraw) we.selfDraws++;
      const tai = result.tai || 0;
      const items = (result.items || []).map((it) => ({ name: it.name, tai: it.tai }));
      if (tai > 0) {
        if (!Array.isArray(we.taiRecords)) {
          we.taiRecords = (we.maxTai || 0) > 0 ? [{ tai: we.maxTai, items: we.maxTaiItems || [] }] : [];
        }
        we.taiRecords.push({ tai, items });
        we.taiRecords.sort((a, b) => b.tai - a.tai);
        if (we.taiRecords.length > 10) we.taiRecords.length = 10;
      }
      // 最高台數：同時記錄當時的牌型細節
      if (tai > (we.maxTai || 0)) {
        we.maxTai = tai;
        we.maxTaiItems = items;
      }
      // 成就：這一局胡牌的牌型 (每種牌型每局只算一次)
      if (!we.ach) we.ach = {};
      const got = new Set();
      for (const it of result.items || []) { const a = achName(it.name); if (a) got.add(a); }
      for (const a of got) we.ach[a] = (we.ach[a] || 0) + 1;
      // 收藏：胡的那張牌 (萬筒條字，0-33；花牌不收，八仙過海／七搶一沒有胡牌的那張)
      if (Number.isInteger(result.tile) && result.tile >= 0 && result.tile < 34) {
        if (!we.tiles) we.tiles = {};
        we.tiles[result.tile] = (we.tiles[result.tile] || 0) + 1;
      }
    }
    for (let p = 0; p < 4; p++) {
      if (es[p]) es[p].money += delta[p] || 0;
      if (p === winner || !(delta[p] < 0)) continue; // 只有付錢的人和胡牌者之間算一場對戰
      if (!result.selfDraw && es[p]) es[p].dealIns++;
      // 金額依對手是真人或電腦分開累計：胡牌者向 p 收 amt，p 付給胡牌者 amt
      const amt = -delta[p];
      if (we) we[seats[p].bot ? 'moneyVsBot' : 'moneyVsHuman'] += amt;
      if (es[p]) es[p][seats[winner].bot ? 'moneyVsBot' : 'moneyVsHuman'] -= amt;
      if (we) (seats[p].bot ? we.vsBot : we.vsHuman).w++;
      if (es[p]) (seats[winner].bot ? es[p].vsBot : es[p].vsHuman).l++;
    }
  }
}
const allDb = () => db;
const rate = (w, n) => (n ? w / n : null);

// 計分板：金額由多到少。真人顯示「暱稱(email)」
function board(myEmail, variant) {
  const db = variant ? (vdb[variant] || {}) : allDb();
  const list = Object.entries(db).map(([key, e]) => ({
    id: key,
    you: key === 'u:' + myEmail,
    name: e.name,
    email: key.startsWith('u:') ? key.slice(2) : null,
    bot: e.bot,
    // 總金額 = 跟玩家輸贏 + 跟電腦輸贏 (+ 無法拆分的舊紀錄)
    money: e.money,
    moneyVsHuman: e.moneyVsHuman || 0,
    moneyVsBot: e.moneyVsBot || 0,
    moneyLegacy: e.money - (e.moneyVsHuman || 0) - (e.moneyVsBot || 0),
    hands: e.hands,
    wins: e.wins,
    selfDraws: e.selfDraws,
    dealIns: e.dealIns,
    maxTai: e.maxTai || 0,
    ach: e.ach || {},
    tiles: e.tiles || {},
    winRate: rate(e.wins, e.hands),
    vsHuman: { ...e.vsHuman, rate: rate(e.vsHuman.w, e.vsHuman.w + e.vsHuman.l) },
    vsBot: { ...e.vsBot, rate: rate(e.vsBot.w, e.vsBot.w + e.vsBot.l) },
  }));
  list.sort((a, b) => b.money - a.money || b.wins - a.wins || a.name.localeCompare(b.name));
  return list;
}

// 台數排行榜：所有 >= MIN_TAI 台的單局胡牌紀錄依台數降冪（同一玩家可重複上榜），每筆含牌型細節；分頁由前端處理
const MIN_TAI = 15;
function taiLeaderboard(myEmail, variant) {
  const db = variant ? (vdb[variant] || {}) : allDb();
  const list = [];
  for (const [key, e] of Object.entries(db)) {
    const records = Array.isArray(e.taiRecords)
      ? e.taiRecords
      : ((e.maxTai || 0) > 0 ? [{ tai: e.maxTai, items: e.maxTaiItems || [] }] : []);
    for (const r of records) {
      if (!((r.tai || 0) >= MIN_TAI)) continue;
      list.push({
        you: key === 'u:' + myEmail,
        name: e.name,
        email: key.startsWith('u:') ? key.slice(2) : null,
        bot: e.bot,
        maxTai: r.tai,
        maxTaiItems: r.items || [],
      });
    }
  }
  return list
    .sort((a, b) => b.maxTai - a.maxTai || a.name.localeCompare(b.name));
}

// 登入時更新暱稱：計分板以該 email 最新登入的暱稱顯示 (還沒有戰績就不建立)
function rename(email, name) {
  const e = db['u:' + email];
  if (e && e.name !== name) { e.name = name; save(); }
}

function reset() { db = {}; vdb = Object.fromEntries(VARIANTS.map((v) => [v, {}])); }

load();
module.exports = { MIN_TAI, VARIANTS, ACHIEVEMENTS, recordHand, board, taiLeaderboard, rename, flush, reset, FILE };
