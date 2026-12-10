'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const G = require('./game');
const AI = require('./ai');
const Stats = require('./stats');
const Habits = require('./habits');
const Bulletin = require('./bulletin');

const PORT = process.env.PORT || 3000;
const BASE = 50; // 底錢
const TAI_VALUE = 20; // 台錢
const START_SCORE = 1000;
const BOT_NAMES = ['Claude', 'ChatGPT', 'Gemini'];
const MAX_ROOMS = 4; // 大廳最多同時 4 間房
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const DEAD_WALL = 16; // 海底保留牌數
const CLAIM_MS = 20000;
const TURN_MS = 45000;
const NEXT_HAND_MS = Number(process.env.NEXT_HAND_MS ?? 15000);
const SWAP_MS = 20000;
const SEAT_LAND_MS = Number(process.env.SEAT_LAND_MS ?? 800); // 抓位：最後一張風牌飛到玩家座位後，等動畫結束才排座位
const DEAL_ANIM_MS = Number(process.env.DEAL_ANIM_MS ?? 3300); // 發牌動畫的時間，播完才補花、換牌
const DOOR_ANIM_MS = Number(process.env.DOOR_ANIM_MS ?? 800); // 開門：發牌機發一張門牌給莊家的動畫時間
const FLOWER_ANIM_MS = Number(process.env.FLOWER_ANIM_MS ?? 2400); // 補花：發牌機補牌給有花的玩家的動畫時間 (每多一朵花再加 250ms)
const SEAT_DEAL_MS = Number(process.env.SEAT_DEAL_MS ?? 450); // 抓位：發牌機每發一張風牌的間隔
const SEAT_SHOW_MS = Number(process.env.SEAT_SHOW_MS ?? 900); // 座位結果展示時間
const DICE_MS = Number(process.env.DICE_MS ?? 1200); // 自動擲骰前的等待時間
const DICE_SHOW_MS = Number(process.env.DICE_SHOW_MS ?? 3500); // 骰子結果展示時間 (含發牌機射出骰子、骰子在桌上滾動的時間)
const SELECT_MS = 40000;
const PICK_MS = 30000;
const FORCED_PICK_MS = Number(process.env.FORCED_PICK_MS ?? 1500); // 每家都只剩一張可取時，自動取牌前的展示時間
const MAX_SWAPS = 2;
const VARIANTS = ['american', 'taiwan', 'texas'];
const PUB_PAUSE_MS = Number(process.env.PUB_PAUSE_MS ?? 1500); // 德麻：每次發公牌後的停頓 (讓大家看到公牌)，停完才繼續
const PUB_FIRST_PAUSE_MS = Number(process.env.PUB_FIRST_PAUSE_MS ?? 2600); // 德麻：第 1 巡 3 張公牌 (每位玩家 3 張依序發) 的動畫時間，播完才開始打牌
const PUB_COUNT = 5; // 德麻：公牌總張數 (分 3 + 1 + 1 次發出)
const PUB_USE = 3; // 德麻：胡牌時可用的公牌張數
const PUB_OPEN4 = 16; // 全桌打出 16 張 (第 4 巡結束) 翻開第 4 張公牌
const PUB_OPEN5 = 32; // 全桌打出 32 張 (第 8 巡結束) 翻開第 5 張公牌
const MIGI_ASK_MS = 15000; // 換牌後已聽牌者決定是否 MIGI 的時間
const BOT_DELAY = Number(process.env.BOT_DELAY ?? 700);
const FLOWER_MS = Number(process.env.FLOWER_MS ?? 350); // 補花：花牌留在手牌的展示時間 (0 = 不等待，測試用)
const FLOWER_DRAW_MS = Math.round(FLOWER_MS * 0.6); // 花牌放進花區、喊「花」後，到補牌的間隔

// 玩家思考太久時發牌機的吐槽：由伺服器挑選並同時送給所有玩家與觀戰者，大家看到的內容一致
const NAG_MS = Number(process.env.NAG_MS ?? 8000);
const NAG_LINES = [
  '好了沒？晚餐都涼了！',
  '牌太重？需要搬家公司嗎？',
  '你在等牌長腳走出去嗎？',
  '別算牌了！去算命比較快！',
  '別在這思考人生！快打！',
  '這局打完，孫子都上大學了！',
  '你跟牌有血緣關係嗎？捨不得？',
  '慢慢想，反正還是會放槍！',
  '根本沒聽牌，想那麼久幹嘛？',
  '快一點，青春都浪費了！',
  '在逛百貨公司是不是？選多久？',
  '要過年了同學！打不打？',
  '看這麼久，寫考卷是不是？',
  '這張牌是你的傳家寶嗎？',
  '你在等這張牌升值嗎？',
  '這張牌要發霉了！還不打！',
  '我們都睡著了！到底打不打？',
  '這牌是有三秒膠？黏在手上？',
  '我阿嬤打的都比你快！',
  '你在跟牌培養感情嗎？',
  '這張牌是你的初戀情人嗎？',
  '你是樹懶派來的臥底嗎？',
  '你要不要擲筊問神還比較快！',
  '你在幫牌取名字嗎？',
  '你在幫牌做健康檢查嗎？',
  '慢慢來並沒有比較快！',
  '時間就是金錢！',
];
// ---------- 靜態檔案 ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(__dirname, 'public', p));
  if (!file.startsWith(path.join(__dirname, 'public'))) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
    // 牌面圖幾乎不會變，讓瀏覽器快取 1 天；html/js/css 每次用 ETag 確認，有更新才重新下載
    const etag = `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    const cache = p.startsWith('/tiles/') ? 'public, max-age=86400' : 'no-cache';
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, { ETag: etag, 'Cache-Control': cache }); return res.end(); }
    fs.readFile(file, (err2, data) => {
      if (err2) { res.writeHead(404); return res.end('Not found'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', ETag: etag, 'Cache-Control': cache });
      res.end(data);
    });
  });
});

const wss = new WebSocketServer({ server });
const rooms = new Map();

function send(ws, o) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(o));
}

const sortTiles = (a) => a.slice().sort((x, y) => x - y);
const tileName = (t) => (t == null ? null : G.TILE_NAMES[t]);
const tileNames = (a) => sortTiles(a).map(tileName);

class Room {
  constructor(id) {
    this.id = id;
    this.variant = 'american'; // american | taiwan | texas (台灣麻將、德麻沒有換牌)
    this.seats = [null, null, null, null];
    this.spectators = new Map(); // ws -> { name, email, viewSeat }
    this.state = 'lobby'; // lobby | playing
    this.scores = [START_SCORE, START_SCORE, START_SCORE, START_SCORE];
    this.dealer = 0;
    this.streak = 0; // 連莊數
    this.round = 0; // 圈風 0-3
    this.phase = 'idle'; // discard | claim | over
    this.seq = 0;
    this.timer = null;
    this.deadline = 0;
    this.chat = [];
    this.result = null;
    this.handNo = 0;
  }

  // 打牌習慣紀錄：只記錄真人親自操作 (電腦、離線由電腦代打都不記)。ev 用函式延後計算，出錯也不能影響牌局
  habit(i, ev) {
    const s = this.seats[i];
    if (!s || s.bot || !s.ws || !s.token) return;
    try { Habits.log(s.token, { ts: Date.now(), h: this.handUid, ...ev(s) }); } catch (e) { console.error('打牌紀錄失敗', e.message); }
  }

  // ----- 座位管理 -----
  isAuto(i) { const s = this.seats[i]; return !!s && (s.bot || !s.ws || !!s.auto || !!s.yan || !!s.migi); } // 眼牌／MIGI 後自動摸打
  humanCount() { return this.seats.filter((s) => s && !s.bot && s.ws).length; }
  host() { return this.seats.findIndex((s) => s && !s.bot && s.ws); }

  join(ws, name, token) {
    // 重連
    let idx = this.seats.findIndex((s) => s && !s.bot && s.token === token);
    if (idx >= 0) {
      const s = this.seats[idx];
      if (s.ws && s.ws !== ws) send(s.ws, { type: 'kicked' });
      s.ws = ws;
      s.name = name || s.name;
    } else {
      idx = this.seats.findIndex((s) => !s);
      if (idx < 0 || this.state === 'playing') return -1;
      this.seats[idx] = { name, token, ws, bot: false, hand: [], melds: [], flowers: [], discards: [], drawn: null };
    }
    if (this.spectators.has(ws)) this.spectators.delete(ws);
    ws.ctx = { room: this, seat: idx, spectator: false };
    this.sys(`${this.seats[idx].name} 加入了房間`);
    this.broadcast();
    this.maybeAct();
    hallChanged();
    return idx;
  }

  joinSpectator(ws, name, email) {
    if (this.state !== 'playing') {
      send(ws, { type: 'toast', text: '遊戲尚未開始，無法觀戰' });
      return false;
    }
    const defaultSeat = this.dealer >= 0 && this.dealer < 4 ? this.dealer : 0;
    const spec = { name, email, viewSeat: defaultSeat };
    this.spectators.set(ws, spec);
    ws.ctx = { room: this, seat: -1, spectator: true, viewSeat: defaultSeat };
    this.sys(`${name} 進入了觀戰`);
    const joinMsg = { type: 'specJoin', name };
    for (const s of this.seats) if (s && s.ws) send(s.ws, joinMsg);
    for (const [sws] of this.spectators) if (sws.readyState === 1) send(sws, joinMsg);
    send(ws, this.viewForSpectator(ws));
    hallChanged();
    return true;
  }

  leaveSpectator(ws) {
    if (this.spectators.has(ws)) {
      this.spectators.delete(ws);
      hallChanged();
    }
  }

  disconnect(ws) {
    if (!ws.ctx) return;
    if (ws.ctx.spectator) {
      this.leaveSpectator(ws);
      return;
    }
    const idx = ws.ctx.seat;
    if (idx < 0 || !this.seats[idx] || this.seats[idx].ws !== ws) return;
    const s = this.seats[idx];
    s.ws = null;
    this.sys(`${s.name} 離線${this.state === 'playing' ? '（由電腦代打）' : ''}`);
    if (this.state === 'lobby') this.seats[idx] = null;
    // 沒有任何真人在房間 (等待中或牌局中都一樣) → 直接關閉房間
    if (this.humanCount() === 0) {
      this.close();
      return;
    }
    this.broadcast();
    this.maybeAct();
    hallChanged();
  }

  close() {
    clearTimeout(this.timer);
    this.seq++;
    rooms.delete(this.id);
    const specs = [...this.spectators.keys()];
    this.spectators.clear();
    for (const sws of specs) {
      send(sws, { type: 'toast', text: '房間已關閉' });
      sws.ctx = null;
      sendHall(sws);
    }
    hallChanged();
  }

  addBot() {
    if (this.state !== 'lobby') return;
    const idx = this.seats.findIndex((s) => !s);
    if (idx < 0) return;
    // 電腦名稱：從這桌還沒使用的名字中隨機挑一個 (一桌最多 3 台電腦，不會重複)
    const used = new Set(this.seats.filter((x) => x && x.bot).map((x) => x.name));
    const free = BOT_NAMES.filter((n) => !used.has(n));
    const name = free.length ? free[Math.floor(Math.random() * free.length)] : `電腦${idx + 1}`;
    this.seats[idx] = { name, bot: true, hand: [], melds: [], flowers: [], discards: [], drawn: null };
    this.broadcast();
    hallChanged();
  }

  removeSeat(i) {
    if (this.state !== 'lobby') return;
    const s = this.seats[i];
    if (s && s.bot) { this.seats[i] = null; this.broadcast(); hallChanged(); }
  }

  sys(text) { this.chat.push({ sys: true, text }); this.chat = this.chat.slice(-50); }

  // ----- 開局 -----
  startGame() {
    if (this.state !== 'lobby' || this.seats.some((s) => !s)) return;
    this.state = 'playing';
    this.scores = [START_SCORE, START_SCORE, START_SCORE, START_SCORE];
    this.dealer = 0;
    this.startDealer = 0; // 起莊者，莊家輪回此人時換圈風
    this.streak = 0;
    this.round = 0;
    this.handNo = 0;
    this.jiang = 0;
    this.sys('遊戲開始！');
    this.enterSeatPick();
    hallChanged();
  }

  // ----- 每將開始：在海底放東南西北，玩家各選一張決定座位 -----
  enterSeatPick() {
    clearTimeout(this.timer);
    this.jiang++;
    this.round = 0;
    this.streak = 0;
    this.result = null;
    this.last = null;
    this.claims = null;
    this.dice = null;
    this.breakInfo = null;
    this.wall = [];
    for (const s of this.seats) { s.hand = []; s.melds = []; s.flowers = []; s.discards = []; s.drawn = null; s.cover = null; s.migi = false; s.ting = false; s.yan = false; s.viewSeat = null; }
    // tiles: 海底上 4 張蓋著的風牌 (隨機)；owners: 位置 -> 選擇者座位；picks: 風 -> 選擇者座位
    this.seatPick = { tiles: G.shuffle([0, 1, 2, 3]), owners: [null, null, null, null], picks: {}, done: false };
    this.phase = 'seatPick';
    this.sys(`第 ${this.jiang} 將開始，發牌機抓位（東南西北）`);
    this.setTimer(SEAT_DEAL_MS, () => this.dealSeatStep());
    this.broadcast();
    this.maybeAct();
  }

  // slot：發給玩家的是第幾張蓋牌 (0-3)，翻開後才知道是哪個風 (由發牌機隨機決定，玩家不能自己選)
  pickSeat(i, slot) {
    const sp = this.seatPick;
    if (this.phase !== 'seatPick' || sp.done) return;
    if (!Number.isInteger(slot) || slot < 0 || slot > 3 || sp.owners[slot] !== null) return;
    if (sp.owners.includes(i)) return;
    const wind = sp.tiles[slot];
    sp.owners[slot] = i;
    sp.picks[wind] = i;
    this.sys(`發牌機發給 ${this.seats[i].name}「${['東', '南', '西', '北'][wind]}」`);
    this.broadcast();
  }

  // 發牌機依座位順序，每次隨機發一張風牌給還沒有座位的玩家；發完四張就決定座位
  dealSeatStep() {
    const sp = this.seatPick;
    if (this.phase !== 'seatPick' || sp.done) return;
    const i = [0, 1, 2, 3].find((p) => !sp.owners.includes(p));
    if (i === undefined) return;
    const free = [0, 1, 2, 3].filter((k) => sp.owners[k] === null);
    this.pickSeat(i, free[Math.floor(Math.random() * free.length)]);
    if (this.phase !== 'seatPick' || sp.done) return;
    if (Object.keys(sp.picks).length < 4) this.setTimer(SEAT_DEAL_MS, () => this.dealSeatStep());
    else if (SEAT_LAND_MS) this.setTimer(SEAT_LAND_MS, () => this.applySeats()); // 等最後一張牌飛到座位
    else this.applySeats();
  }
  // 依選到的風重排座位：東=座位0，依打牌順序 南=1、西=2、北=3
  applySeats() {
    const sp = this.seatPick;
    sp.done = true;
    const oldSeats = this.seats.slice();
    const oldScores = this.scores.slice();
    for (let w = 0; w < 4; w++) {
      const from = sp.picks[w];
      this.seats[w] = oldSeats[from];
      this.scores[w] = oldScores[from];
      if (this.seats[w].ws && this.seats[w].ws.ctx) this.seats[w].ws.ctx.seat = w;
    }
    // 換位後 owners/picks 改成指向新座位，方便畫面顯示
    sp.owners = sp.tiles.map((w) => w);
    for (let w = 0; w < 4; w++) sp.picks[w] = w;
    this.sys(`座位決定：${this.seats.map((x, w) => `${['東', '南', '西', '北'][w]} ${x.name}`).join('、')}`);
    this.setTimer(SEAT_SHOW_MS, () => this.startHand(true));
    this.broadcast();
  }

  // 每局開始：firstHand 時先擲骰決定起莊，再由莊家擲骰決定開門位置
  startHand(firstHand = false) {
    clearTimeout(this.timer);
    this.handNo++;
    this.handUid = `${Date.now().toString(36)}-${this.id}-${this.handNo}`;
    this.wall = [];
    this.result = null;
    this.last = null;
    this.claims = null;
    this.kongDraw = false;
    for (const s of this.seats) { s.hand = []; s.melds = []; s.flowers = []; s.discards = []; s.drawn = null; s.cover = null; s.taken = []; s.confirmed = false; s.noPong = new Set(); s.migi = false; s.ting = false; s.yan = false; s.viewSeat = null; s.swapIn = null; s.forbid = null; s.justDiscarded = null; s.noRon = false; s.dn = 0; }
    this.breakInfo = null;
    this.handDice = null;
    this.dealStage = null;
    for (const x of this.seats) if (x) x.pubSel = null;
    this.pub = null;
    this.pubDue = false;
    this.pubWait = null;
    if (firstHand) {
      // 抓位完成：東家 (座位 0) 就是莊家，直接擲骰開門
      this.seatPick = null;
      this.dealer = 0;
      this.startDealer = 0;
    }
    this.enterDice('break', this.dealer);
  }

  // ----- 擲骰 -----
  // 3 顆骰子；從擲骰者算 1，依打牌順序 (下家 2、對家 3、上家 4) 數到總點數的那一家
  enterDice(stage, thrower) {
    this.phase = 'dice';
    this.turn = thrower;
    this.dice = { stage, thrower, values: null, total: 0, target: -1 };
    this.setTimer(DICE_MS, () => this.rollDice(thrower));
    this.broadcast();
    this.maybeAct();
  }

  rollDice(i) {
    if (this.phase !== 'dice' || this.dice.values || i !== this.dice.thrower) return;
    const values = [0, 0, 0].map(() => 1 + Math.floor(Math.random() * 6));
    const total = values[0] + values[1] + values[2];
    const target = (i + total - 1) % 4;
    Object.assign(this.dice, { values, total, target, rolledAt: Date.now() });
    const who = this.seats[i].name;
    this.sys(`莊家 ${who} 擲骰 ${values.join('、')} 共 ${total} 點，從 ${this.seats[target].name} 的牌牆第 ${total + 1} 墩開門`);
    this.setTimer(DICE_SHOW_MS, () => this.afterDice());
    this.broadcast();
  }

  afterDice() {
    const d = this.dice;
    this.handDice = d.values;
    this.dealHand(d.target, d.total);
  }

  // 依骰子點數開門：每家面前 18 墩 (36 張)，從 owner 牌牆右側數 total 墩後開始抓牌
  dealHand(owner = this.dealer, total = 3) {
    const tiles = G.newWall(); // 144 張洗好依牌桌位置排列：座位 k 的牌牆為 [k*36, k*36+36)
    const start = (owner * 36 + total * 2) % tiles.length;
    this.wall = tiles.slice(start).concat(tiles.slice(0, start)); // 前端順抓，尾端為補花/槓尾
    this.breakInfo = { owner, stack: total + 1 };
    this.discardCount = 0; // 全桌已打出張數 (MIGI 判定用)
    this.discardLog = []; // 全桌出牌順序 (電腦判斷安全牌用，皆為公開資訊)
    this.called = false; // 是否有人吃/碰/槓過
    const texas = this.variant === 'texas';
    // 德麻：閒家 13 張、莊家 13 + 開門牌 = 14 張；發完牌後從牌牆隨機抽 5 張非花牌當公牌
    for (let r = 0; r < (texas ? 13 : 16); r++) for (let i = 0; i < 4; i++) this.seats[i].hand.push(this.wall.shift());
    this.pub = texas ? [] : null; // 公牌之後才一張一張發 (dealPub)
    this.afterBack = false;
    // 開局流程 (每段都等前端動畫播完)：發牌 (每人 16 張) → 開門 (發一張門牌給莊家) → 補花 (發補牌給有花的玩家) → 換牌
    // ms 為 0 (測試) 就不等待、也不廣播
    const wait = (ms, fn) => {
      if (!ms) return fn();
      this.phase = 'flower';
      this.turn = this.dealer;
      this.setTimer(ms, fn);
      this.broadcast();
    };
    const order = [0, 1, 2, 3].map((k) => (this.dealer + k) % 4);
    const finish = () => {
      this.dealStage = null;
      for (let i = 0; i < 4; i++) if (i !== this.dealer) this.seats[i].drawn = null;
      for (let i = 0; i < 4; i++) {
        this.habit(i, (s) => ({ k: 'start', no: this.handNo, dealer: i === this.dealer, seatWind: '東南西北'[(i - this.dealer + 4) % 4], roundWind: '東南西北'[this.round], hand: tileNames(s.hand), flowers: s.flowers.length }));
      }
      if (this.flowerWin()) return;
      this.swapsDone = 0;
      if (this.variant === 'texas') {
        // 德麻：第 1 巡發牌機喊「發公牌」，發 3 張公牌到手牌內
        for (let k = 0; k < 3; k++) this.dealPub();
        this.shout('發公牌');
        if (PUB_FIRST_PAUSE_MS) { // 等公牌依序發完 (動畫)，再開始打牌
          this.phase = 'flower';
          this.turn = this.dealer;
          this.pubWait = this.dealer; // 莊家已經開門 (門牌已在摸牌位)，等待期間仍留在摸牌位，開始打牌時不必再跑一次發牌動畫
          this.setTimer(PUB_FIRST_PAUSE_MS, () => { this.pubWait = null; this.phase = 'swapAsk'; this.finishSwap(); });
          return this.broadcast();
        }
      }
      if (this.variant !== 'american') { this.phase = 'swapAsk'; return this.finishSwap(); } // 台灣麻將、德麻沒有換牌
      this.enterSwapAsk();
    };
    const flowers = () => {
      // 補花 (從莊家開始，一家補完換下一家)：全部一次補完，前端依序播放補牌動畫
      const step = (n) => {
        if (n < 4) return this.flowerStep(order[n], () => step(n + 1), true);
        const most = Math.max(...this.seats.map((x) => x.flowers.length));
        if (!most) return finish();
        this.dealStage = 'flower';
        // 一家補完才換下一家：每家 650ms + 每多一朵花 180ms，最後留 900ms 讓最後一張牌飛完
        const total = this.seats.reduce((sum, x) => (x.flowers.length ? sum + 650 + 180 * (x.flowers.length - 1) : sum), 0);
        wait(FLOWER_ANIM_MS ? total + 900 : 0, finish);
      };
      step(0);
    };
    const door = () => {
      // 開門：莊家先抽門牌 (第 17 張)
      this.kongDraw = false;
      this.afterBack = false;
      const d = this.seats[this.dealer];
      d.drawn = this.wall.shift();
      d.hand.push(d.drawn);
      this.sys(`莊家 ${d.name} 抽門牌`);
      this.dealStage = 'door';
      wait(DOOR_ANIM_MS, flowers);
    };
    this.dealStage = 'deal';
    wait(DEAL_ANIM_MS, door);
  }

  // ----- 德州麻將：公牌 -----
  // 發牌機從牌牆隨機抽一張非花牌當公牌 (移出牌牆)，發到每個人的手牌內。公牌不在 hand，所以不能打出、吃、碰、槓
  dealPub() {
    if (!this.pub || this.pub.length >= PUB_COUNT) return;
    const idx = this.wall.map((t, k) => k).filter((k) => this.wall[k] < 34 && k < this.wall.length - DEAD_WALL);
    if (!idx.length) return;
    const k = idx[Math.floor(Math.random() * idx.length)];
    this.pub.push(this.wall.splice(k, 1)[0]);
  }

  // 發牌機喊話：同時送給所有玩家與觀戰者 (只是畫面效果)
  shout(text) {
    const msg = { type: 'dealerShout', text };
    for (const x of this.seats) if (x && x.ws) send(x.ws, msg);
    for (const [sws] of this.spectators) if (sws.readyState === 1) send(sws, msg);
  }

  // 已發出的公牌 (非德麻回傳 null)
  pubOpen() {
    return this.pub ? this.pub.slice() : null;
  }

  // 德麻：提示 (ℹ) 沒開的真人玩家，要自己選 3 張公牌；胡牌用他選的那 3 張。電腦、代打、提示開啟時由伺服器自動挑最高台數
  manualPub(i) {
    const s = this.seats[i];
    return !!(this.pub && this.pub.length >= 3 && s && !this.isAuto(i) && !(s.ws && s.ws.eye));
  }
  // 玩家自己選的公牌編號 (預設最先發的 3 張)
  pubSelOf(i) {
    const sel = this.seats[i] && this.seats[i].pubSel;
    return Array.isArray(sel) && sel.every((k) => k < this.pub.length) ? sel : [0, 1, 2];
  }
  setPubSel(i, sel) {
    const s = this.seats[i];
    if (!this.pub || !s || !Array.isArray(sel) || sel.length > PUB_USE) return;
    if (!sel.every((k) => Number.isInteger(k) && k >= 0 && k < this.pub.length) || new Set(sel).size !== sel.length) return;
    s.pubSel = sel.slice();
    this.refreshHuOpts(i);
    this.broadcast();
  }
  // 別人打牌時 (叫牌階段)，玩家改了公牌選擇或提示開關，胡的燈要跟著變
  refreshHuOpts(i) {
    const c = this.claims && this.claims[i];
    if (this.phase !== 'claim' || !c || c.resp || !this.last) return;
    const o = c.opts, s = this.seats[i];
    const st = this.huState(i, this.last.tile);
    o.hu = st.hu && !s.noRon;
    o.huAny = st.any && !st.hu && !s.noRon;
    o.any = o.hu || o.huAny || o.pong || o.kong || o.chi.length > 0;
  }
  // 能不能胡 tile：hu = 照目前的公牌選擇能胡；any = 換一組公牌就能胡 (選錯了)
  huState(i, tile) {
    const s = this.seats[i];
    const any = this.canWinOf([...s.hand, tile], s.melds.length);
    if (!any) return { hu: false, any: false };
    if (!this.manualPub(i)) return { hu: true, any: true };
    return { hu: !!this.evalWin(i, tile, false), any: true };
  }

  // 玩家 i 的公牌最佳 3 張 (回傳 pub 的索引)：能胡就取台數最高的組合；否則取向聽數最低的 (聽牌時比較胡牌台數)
  pubBest(i) {
    const pub = this.pub, s = this.seats[i];
    if (!pub || pub.length < 3 || !s) return [];
    const byTiles = (tiles) => {
      const need = tiles.slice(), out = [];
      pub.forEach((t, k) => { const j = need.indexOf(t); if (j >= 0) { need.splice(j, 1); out.push(k); } });
      return out;
    };
    const myDraw = this.phase === 'discard' && this.turn === i && s.drawn != null;
    if (this.phase === 'over' && this.result && this.result.winner === i && this.result.pubUsed) return byTiles(this.result.pubUsed);
    if (myDraw && !s.noRon) { const r = this.evalWin(i, null, true); if (r && r.pub) return byTiles(r.pub); }
    if (this.phase === 'claim' && this.claims && this.claims[i] && this.claims[i].opts.hu && this.last) {
      const r = this.evalWin(i, this.last.tile, false);
      if (r && r.pub) return byTiles(r.pub);
    }
    const key = `${this.handNo}|${pub.join()}|${s.hand.join()}|${s.melds.length}|${myDraw}`;
    if (!this.pubBestCache) this.pubBestCache = {};
    const hit = this.pubBestCache[i];
    if (hit && hit.key === key) return hit.best;
    const mc = s.melds.length;
    const unseen = AI.unseenCounts(this, i);
    const rule = { seatWind: (i - this.dealer + 4) % 4, roundWind: this.round };
    const bestTai = (rest, combo) => {
      let m = 0, n = 0;
      const full = rest.concat(combo);
      for (const w of G.waits(full, mc)) {
        n += unseen[w];
        const r = G.evaluate({ hand: [...full, w], melds: s.melds, flowers: s.flowers, ...rule, selfDraw: false, winTile: w, kongDraw: false, haidi: false, migi: false, yan: false });
        if (r) m = Math.max(m, r.tai);
      }
      return m * 10 + n;
    };
    const rests = [];
    if (s.hand.length % 3 === 2) for (const t of new Set(s.hand)) { const r = s.hand.slice(); r.splice(r.indexOf(t), 1); rests.push(r); }
    else rests.push(s.hand);
    let best = null;
    const seen = new Set();
    for (let a = 0; a < pub.length; a++) for (let b = a + 1; b < pub.length; b++) for (let c = b + 1; c < pub.length; c++) {
      const combo = [pub[a], pub[b], pub[c]];
      const k = combo.slice().sort((x, y) => x - y).join();
      if (seen.has(k)) continue;
      seen.add(k);
      let sc = -Infinity;
      for (const rest of rests) {
        const sh = AI.handShanten(rest.concat(combo), mc);
        // 向聽數最少優先；同向聽數時，聽牌看胡牌台數，未聽牌看台數潛力
        sc = Math.max(sc, -sh * 1000 + (sh === 0 ? bestTai(rest, combo) : AI.potentialTai(this, i, rest.concat(combo), s.melds)));
      }
      if (!best || sc > best.sc) best = { sc, idx: [a, b, c] };
    }
    const out = best ? best.idx : [0, 1, 2];
    this.pubBestCache[i] = { key, best: out };
    return out;
  }
  // 手牌 (不含公牌) 的聽牌 / 能否胡 / 算台：德麻會從已翻開的公牌任選 3 張一起計算
  waitsOf(hand, mc) { return G.waitsPub(hand, mc, this.pubOpen()); }
  canWinOf(hand, mc) { return G.canWinPub(hand, mc, this.pubOpen()); }

  // ----- 換牌 (莊家決定是否換，最多 2 次) -----
  // swapAsk: 莊家決定 -> swapSelect: 每人選 3 張蓋牌並確定 -> swapPick: 從莊家開始依序，向其他三家各取一張
  enterSwapAsk() {
    this.turn = this.dealer;
    this.phase = 'swapAsk';
    this.setTimer(SWAP_MS, () => this.finishSwap());
    this.broadcast();
    this.maybeAct();
  }

  finishSwap() {
    if (!this.phase.startsWith('swap')) return;
    for (const s of this.seats) { s.cover = null; s.taken = []; s.confirmed = false; }
    // 莊家已在開局抽過門牌 (17 張)，換牌結束直接出牌，不再摸牌
    const d = this.seats[this.dealer];
    // 不論有沒有換牌：以排序後最右邊 (最大) 的牌當作第 17 張，畫面上手牌維持排序
    if (this.variant !== 'texas' || d.drawn == null) d.drawn = Math.max(...d.hand); // 德麻：門牌就留在摸牌位，不重排
    this.startMigiAsk();
  }

  // 換牌結束後：換完就已聽牌的閒家 (16 張、不用打牌) 可以直接 MIGI。
  // 全部決定完才輪到莊家出牌，因此下家 (或任何人) 都是先決定 MIGI，才會有吃碰槓胡
  startMigiAsk() {
    const pending = [];
    for (let i = 0; i < 4; i++) {
      const s = this.seats[i];
      if (i !== this.dealer && !s.migi && s.melds.length === 0 && s.hand.length % 3 === 1 && this.waitsOf(s.hand, 0).length > 0) pending.push(i);
    }
    this.migiPending = new Set(pending);
    if (!pending.length) return this.enterDiscard(this.dealer);
    this.phase = 'migiAsk';
    this.turn = this.dealer;
    this.claims = null;
    this.setTimer(MIGI_ASK_MS, () => this.finishMigiAsk());
    this.broadcast();
    this.maybeAct();
  }

  migiAnswer(i, declare) {
    if (this.phase !== 'migiAsk' || !this.migiPending.has(i)) return;
    this.migiPending.delete(i);
    if (declare) {
      const s = this.seats[i];
      s.migi = true;
      this.sys(`${s.name} 宣告 MIGI！`);
      this.say(i, 'migi', null);
    }
    if (this.migiPending.size === 0) this.finishMigiAsk();
    else this.broadcast();
  }

  finishMigiAsk() {
    if (this.phase !== 'migiAsk') return;
    this.migiPending = new Set();
    this.enterDiscard(this.dealer);
  }

  startSwapSelect() {
    this.phase = 'swapSelect';
    for (const s of this.seats) { s.cover = null; s.taken = []; s.confirmed = false; }
    this.setTimer(SELECT_MS, () => this.autoSelectAll());
    this.broadcast();
    this.maybeAct();
  }

  confirmCover(i, tiles) {
    const s = this.seats[i];
    if (this.phase !== 'swapSelect' || s.confirmed) return;
    if (!Array.isArray(tiles) || tiles.length !== 3 || !tiles.every((t) => Number.isInteger(t) && t >= 0 && t < 34)) return;
    const need = G.counts(tiles);
    const have = G.counts(s.hand);
    if (need.some((n, t) => n > have[t])) return;
    for (const t of tiles) s.hand.splice(s.hand.indexOf(t), 1);
    s.cover = G.shuffle(tiles.slice()); // 蓋牌時洗一次，看不出原本選牌順序；之後取牌不再洗
    s.confirmed = true;
    if (this.seats.every((x) => x.confirmed)) this.startSwapPick();
    else this.broadcast();
  }

  autoSelectAll() {
    for (let i = 0; i < 4 && this.phase === 'swapSelect'; i++) {
      const s = this.seats[i];
      if (s.confirmed) continue;
      this.confirmCover(i, this.isAuto(i) ? AI.chooseWorst(this, i, 3) : G.shuffle(s.hand.slice()).slice(0, 3));
    }
  }

  startSwapPick() {
    this.phase = 'swapPick';
    this.pickIdx = 0;
    this.turn = this.dealer;
    this.setTimer(this.pickWait(), () => this.autoPick(this.turn));
    this.broadcast();
    this.maybeAct();
  }

  // 輪到的玩家如果每一家都只剩一張蓋牌可取 (沒得選)，就直接幫他取，只留一點時間讓大家看到
  pickWait() {
    const i = this.turn;
    const forced = this.seats.every((s, p) => p === i || (s.cover && s.cover.filter((t) => t !== null).length === 1));
    return forced ? FORCED_PICK_MS : PICK_MS;
  }

  // check
  checkPicks(i) {
    const s = this.seats[i];
    const slots = [];
    for (let p = 0; p < 4; p++) {
      if (p === i) continue;
      const opts = [];
      this.seats[p].cover.forEach((t, k) => { if (t !== null) opts.push({ p, k, t }); });
      slots.push(opts);
    }
    const unseen = AI.unseenCounts(this, i);
    const mc = s.melds.length;
    let best = null;
    for (const a of slots[0]) for (const b of slots[1]) for (const c of slots[2]) {
      const hand = s.hand.concat([a.t, b.t, c.t]);
      const sh = AI.handShanten(hand, mc);
      if (best && sh > best.sh) continue;
      let uk = 0;
      for (let t = 0; t < 34; t++) if (unseen[t] > 0 && AI.handShanten(hand.concat(t), mc) < sh) uk += unseen[t];
      if (!best || sh < best.sh || uk > best.uk) best = { sh, uk, picks: { [a.p]: a.k, [b.p]: b.k, [c.p]: c.k } };
    }
    return best && best.picks;
  }
  autoPick(i) {
    if (this.phase !== 'swapPick' || this.turn !== i) return;
    const cs = this.seats[i];
    if (cs && !cs.bot && cs.ws && cs.ws.check && cs.ws.eye) {
      const cp = this.checkPicks(i);
      if (cp) return this.doPick(i, cp);
    }
    const picks = {};
    for (let p = 0; p < 4; p++) {
      if (p === i) continue;
      const slots = this.seats[p].cover.map((t, k) => (t === null ? -1 : k)).filter((k) => k >= 0);
      picks[p] = slots[Math.floor(Math.random() * slots.length)];
    }
    this.doPick(i, picks);
  }

  doPick(i, picks) {
    if (this.phase !== 'swapPick' || this.turn !== i || !picks) return;
    for (let p = 0; p < 4; p++) {
      if (p === i) continue;
      const k = picks[p];
      if (!Number.isInteger(k) || k < 0 || k > 2 || this.seats[p].cover[k] === null) return;
    }
    for (let p = 0; p < 4; p++) {
      if (p === i) continue;
      const k = picks[p];
      this.seats[i].taken.push(this.seats[p].cover[k]);
      this.seats[p].cover[k] = null;
    }
    this.pickIdx++;
    if (this.pickIdx >= 4) return this.finishPick();
    this.turn = (this.dealer + this.pickIdx) % 4;
    this.setTimer(this.pickWait(), () => this.autoPick(this.turn));
    this.broadcast();
    this.maybeAct();
  }

  finishPick() {
    // swapIn：這次換進來的牌，畫面上標示給本人看，打出第一張牌後清除
    for (const s of this.seats) { s.hand.push(...s.taken); s.swapIn = s.taken.slice(); s.taken = []; s.cover = null; s.confirmed = false; }
    this.swapsDone++;
    this.sys(`第 ${this.swapsDone} 次換牌完成`);
    if (this.swapsDone >= MAX_SWAPS) this.finishSwap();
    else this.enterSwapAsk();
  }

  // 補花流程：手牌裡有花 -> 先留在手牌讓大家看到 -> 放進花區並喊「花」-> 從牌尾補一張
  // 補到花就再來一次；沒有花了呼叫 done。FLOWER_MS = 0 時不等待 (測試用)
  // quiet = true (開局補花)：一次補完，不等待、不喊花
  flowerStep(i, done, quiet = false) {
    const s = this.seats[i];
    const fi = s.hand.findIndex(G.isFlower);
    if (fi < 0) return done();
    if (this.wall.length === 0) return this.endHand(null);
    const place = () => {
      const [f] = s.hand.splice(s.hand.findIndex(G.isFlower), 1);
      s.flowers.push(f);
      if (s.drawn === f) s.drawn = null;
      if (!quiet) this.say(i, 'flower', f);
    };
    const refill = () => {
      if (this.wall.length === 0) return this.endHand(null);
      const t = this.wall.pop();
      s.hand.push(t);
      s.drawn = t;
      if (!quiet) this.afterBack = true;
      this.flowerStep(i, done, quiet);
    };
    if (quiet || !FLOWER_MS) { place(); return refill(); }
    this.phase = 'flower';
    this.turn = i;
    this.claims = null;
    this.broadcast();
    this.setTimer(FLOWER_MS, () => {
      place();
      this.broadcast();
      this.setTimer(FLOWER_DRAW_MS, refill);
    });
  }

  // 八仙過海 / 七搶一 (各 8 台)，成立即結束本局
  flowerWin() {
    const eight = this.seats.findIndex((s) => s.flowers.length === 8);
    if (eight >= 0) {
      this.endHand({ winner: eight, from: -1, tile: null, selfDraw: true, special: '八仙過海', r: { tai: 8, items: [{ name: '八仙過海', tai: 8 }] } });
      return true;
    }
    const seven = this.seats.findIndex((s) => s.flowers.length === 7);
    const one = this.seats.findIndex((s) => s.flowers.length === 1);
    if (seven >= 0 && one >= 0) {
      this.endHand({ winner: seven, from: one, tile: null, selfDraw: false, special: '七搶一', r: { tai: 8, items: [{ name: '七搶一', tai: 8 }] } });
      return true;
    }
    return false;
  }

  turnDraw(i) {
    if (this.wall.length <= DEAD_WALL) return this.endHand(null);
    this.seats[i].justDiscarded = null;
    this.seats[i].noPong.clear(); // 輪到自己 → 過碰解除
    // 要摸最後一張牌、但還沒聽牌：可以選擇不摸，直接流局
    const s = this.seats[i];
    if (this.wall.length === DEAD_WALL + 1 && s.hand.length % 3 === 1 && this.waitsOf(s.hand, s.melds.length).length === 0) {
      this.turn = i;
      this.phase = 'lastDraw';
      this.claims = null;
      this.setTimer(TURN_MS, () => this.lastDrawChoice(i, true));
      this.broadcast();
      this.maybeAct();
      return;
    }
    this.doDraw(i);
  }

  doDraw(i) {
    this.kongDraw = false;
    this.afterBack = false;
    const s = this.seats[i];
    s.drawn = this.wall.shift();
    s.hand.push(s.drawn);
    this.flowerStep(i, () => {
      if (this.flowerWin()) return;
      this.enterDiscard(i);
    });
  }

  // draw=true 摸最後一張牌繼續；false 不摸，直接流局
  lastDrawChoice(i, draw) {
    if (this.phase !== 'lastDraw' || this.turn !== i) return;
    if (!draw) {
      this.sys(`${this.seats[i].name} 未聽牌，選擇不摸最後一張牌`);
      return this.endHand(null);
    }
    this.doDraw(i);
  }

  enterDiscard(i) {
    if (this.pubDue && this.pub) {
      // 第 4、8 巡結束：玩家的牌發完了，現在發公牌 (畫面從莊家開始依序發)，停一下，再繼續
      this.pubDue = false;
      this.dealPub();
      this.sys(`第 ${this.discardCount / 4} 巡結束，發第 ${this.pub.length} 張公牌：${G.TILE_NAMES[this.pub[this.pub.length - 1]]}`);
      this.shout('發公牌');
      if (PUB_PAUSE_MS) {
        this.turn = i;
        this.phase = 'flower';
        this.claims = null;
        this.pubWait = i;
        this.setTimer(PUB_PAUSE_MS, () => { this.pubWait = null; this.enterDiscard(i); });
        return this.broadcast();
      }
    }
    this.turn = i;
    this.phase = 'discard';
    this.claims = null;
    this.setTimer(TURN_MS, () => this.autoDiscard(i));
    this.broadcast();
    this.maybeAct();
  }

  setTimer(ms, fn) {
    clearTimeout(this.timer);
    this.seq++;
    const seq = this.seq;
    this.deadline = Date.now() + ms;
    this.timer = setTimeout(() => { if (seq === this.seq) fn(); }, ms);
    this.scheduleNag(seq);
  }
  // 同一個等待期間，每 NAG_MS 由伺服器挑一句不重複的吐槽，廣播給所有人
  scheduleNag(seq) {
    clearTimeout(this.nagTimer);
    this.nagUsed = new Set();
    if (!NAG_MS) return;
    const step = () => {
      if (seq !== this.seq || !['discard', 'lastDraw', 'claim'].includes(this.phase)) return;
      const left = NAG_LINES.filter((_, n) => !this.nagUsed.has(n));
      if (left.length) {
        const text = left[Math.floor(Math.random() * left.length)];
        this.nagUsed.add(NAG_LINES.indexOf(text));
        const msg = { type: 'dealerNag', text };
        for (const x of this.seats) if (x && x.ws) send(x.ws, msg);
        for (const [sws] of this.spectators) if (sws.readyState === 1) send(sws, msg);
      }
      this.nagTimer = setTimeout(step, NAG_MS);
      if (this.nagTimer.unref) this.nagTimer.unref();
    };
    this.nagTimer = setTimeout(step, NAG_MS);
    if (this.nagTimer.unref) this.nagTimer.unref();
  }

  // ----- 玩家可選動作 -----
  selfActions(i) {
    const s = this.seats[i];
    const c = G.counts(s.hand);
    const angang = [];
    // 碰/吃之後 (沒有摸牌) 只能出牌，不能槓
    const justClaimed = s.drawn == null;
    if (!justClaimed) for (let t = 0; t < 34; t++) if (c[t] === 4) angang.push(t);
    const jiagang = justClaimed ? [] : s.melds.filter((m) => m.type === 'pong' && c[m.tiles[0]] >= 1).map((m) => m.tiles[0]);
    // 過水中連自摸都不行
    const hu = s.drawn != null && !s.noRon && !!this.evalWin(i, null, true);
    // 德麻：沒開提示的玩家公牌選錯 (換一組就能自摸)，胡的燈暗掉，等玩家選對
    const huAny = !hu && s.drawn != null && !s.noRon && this.manualPub(i) && this.canWinOf(s.hand, s.melds.length);
    if (s.migi || s.yan) return { hu, angang: [], jiagang: [], migi: [], ting: [], yan: false, locked: true };
    const allowed = new Set(this.allowedDiscards(i));
    const forbid = [...new Set(s.hand.filter((t) => !allowed.has(t)))];
    const yan = !!(s.ting && !s.yan && !s.migi && s.drawn != null && !hu && !s.noRon);
    return { hu, huAny, angang, jiagang, migi: this.migiOptions(i).filter((t) => allowed.has(t)), ting: this.tingOptions(i).filter((t) => allowed.has(t)), yan, forbid };
  }

  // 聽：任何時候，打出某張後即聽牌者可宣告
  // 過水中 (noRon) 打出的牌若仍是胡牌，過水不會解除，宣告後永遠不能胡，所以不列入
  tingOptions(i) {
    const s = this.seats[i];
    if (s.migi || s.yan || s.ting) return [];
    const res = [];
    for (const t of new Set(s.hand)) {
      const rest = s.hand.slice();
      rest.splice(rest.indexOf(t), 1);
      const w = this.waitsOf(rest, s.melds.length);
      if (w.length > 0 && !(s.noRon && w.includes(t))) res.push(t);
    }
    return res;
  }

  // MIGI：全桌前 8 張捨牌內、無人吃碰槓，打出某張後即聽牌者可宣告
  migiOptions(i) {
    const s = this.seats[i];
    if (s.migi || this.called || this.discardCount >= 8 || s.melds.length > 0) return [];
    const res = [];
    for (const t of new Set(s.hand)) {
      const rest = s.hand.slice();
      rest.splice(rest.indexOf(t), 1);
      if (this.waitsOf(rest, 0).length > 0) res.push(t);
    }
    return res;
  }

  evalWin(i, tile, selfDraw) {
    const s = this.seats[i];
    const hand = tile == null ? s.hand : [...s.hand, tile];
    const winTile = tile == null ? s.drawn : tile;
    // 換完牌莊家第一手 (還沒有人打牌、吃碰槓) 就自摸：算 MIGI 自摸
    const dealerFirst = selfDraw && i === this.dealer && this.discardCount === 0 && !this.called && s.melds.length === 0;
    const ctx = {
      hand, melds: s.melds, flowers: s.flowers,
      seatWind: (i - this.dealer + 4) % 4, roundWind: this.round,
      selfDraw, winTile, kongDraw: this.kongDraw || !!this.afterBack, haidi: this.wall.length <= DEAD_WALL,
      migi: s.migi || dealerFirst, yan: s.yan, robKong: !!(this.last && this.last.rob && tile != null),
    };
    if (this.manualPub(i)) {
      // 自己選公牌：只用他選的 3 張
      const combo = this.pubSelOf(i).map((k) => this.pub[k]);
      if (combo.length !== PUB_USE) return null; // 還沒選滿 3 張
      const r = G.evaluate({ ...ctx, hand: hand.concat(combo), pubAll: this.pubOpen(), pubUsed: combo });
      return r ? { ...r, pub: combo } : null;
    }
    return G.evaluatePub(ctx, this.pubOpen());
  }

  claimOptions(i, tile, isNext) {
    const s = this.seats[i];
    const c = G.counts(s.hand);
    const o = { hu: false, pong: false, kong: false, chi: [] };
    // 過水：之前可以胡卻沒胡，要等自己打出一張牌後才能再胡別人打的牌 (自摸不受影響)
    if (!s.noRon) {
      const st = this.huState(i, tile);
      o.hu = st.hu;
      o.huAny = st.any && !st.hu; // 德麻：公牌選錯，胡的燈暗掉
    }
    if (s.migi || s.yan) { o.any = o.hu; o.forced = o.hu; return o; } // MIGI／眼牌後只能胡，且有槍牌必須胡
    if (s.ting) { o.any = o.hu; return o; } // 聽牌後只能胡，不詢問吃／碰／槓 (可選擇不胡)
    // 過碰：之前放棄碰同一張牌，且自己尚未打出牌，就不能再碰/槓
    // 自己剛打出的牌，在還沒輪到自己之前，別家打出同一張也不能碰/槓/吃 (打 1 又碰 1 沒有意義)
    const justOut = s.justDiscarded === tile;
    const blocked = (s.noPong && s.noPong.has(tile)) || justOut;
    if (c[tile] >= 2 && !blocked) o.pong = true;
    // 明槓不能槓上家的牌 (isNext = 上家打出)
    if (c[tile] >= 3 && !blocked && !isNext && this.wall.length > DEAD_WALL) o.kong = true;
    if (isNext && tile < 27 && !justOut) {
      const r = tile % 9;
      const has = (d) => { const r2 = r + d; return r2 >= 0 && r2 <= 8 && c[tile + d] > 0; };
      if (has(-2) && has(-1)) o.chi.push([tile - 2, tile - 1]);
      if (has(-1) && has(1)) o.chi.push([tile - 1, tile + 1]);
      if (has(1) && has(2)) o.chi.push([tile + 1, tile + 2]);
    }
    o.any = o.hu || !!o.huAny || o.pong || o.kong || o.chi.length > 0;
    return o;
  }

  // ----- 動作處理 -----
  handle(i, msg) {
    if (this.state !== 'playing') return;
    const s = this.seats[i];
    if (msg.type === 'cancelTing') {
      if (s && s.ting && !s.yan && !s.migi && (this.phase === 'discard' || this.phase === 'claim')) {
        s.ting = false;
        this.broadcast();
      }
      return;
    }
    if (this.phase === 'seatPick') return; // 抓位由發牌機自動發牌，玩家不用操作
    if (this.phase === 'dice') {
      if (msg.type === 'roll') this.rollDice(i);
      return;
    }
    if (this.phase.startsWith('swap')) {
      if (this.phase === 'swapAsk' && i === this.dealer) {
        if (msg.type === 'swapstart') this.startSwapSelect();
        else if (msg.type === 'skipswap') this.finishSwap();
      } else if (this.phase === 'swapSelect' && msg.type === 'cover') this.confirmCover(i, msg.tiles);
      else if (this.phase === 'swapPick' && msg.type === 'swappick') this.doPick(i, msg.picks);
      return;
    }
    if (this.phase === 'migiAsk') {
      if (msg.type === 'migi' || msg.type === 'skipmigi') this.migiAnswer(i, msg.type === 'migi');
      return;
    }
    if (this.phase === 'lastDraw') {
      if (this.turn === i && (msg.type === 'draw' || msg.type === 'endhand')) this.lastDrawChoice(i, msg.type === 'draw');
      return;
    }
    if (this.phase === 'discard' && this.turn === i) {
      if (msg.type === 'discard') {
        const idx = s.hand.indexOf(msg.tile);
        if (idx < 0) return;
        if (s.migi || s.yan) {
          // MIGI／眼牌後手牌鎖定：只能打出摸進的牌；能自摸時必須胡
          if (this.evalWin(i, null, true)) return send(s.ws, { type: 'toast', text: '已眼牌，自摸必須胡牌' });
          if (msg.tile !== s.drawn) return send(s.ws, { type: 'toast', text: '已眼牌／MIGI，只能打出摸進的牌' });
        } else if (s.ting && !msg.ting && !msg.migi) {
          const rest = s.hand.slice();
          rest.splice(idx, 1);
          if (this.waitsOf(rest, s.melds.length).length === 0) {
            return send(s.ws, { type: 'toast', text: '聽牌中，只能打出能聽的牌（或先取消聽牌）' });
          }
        }
        if (!this.allowedDiscards(i).includes(msg.tile)) {
          return send(s.ws, { type: 'toast', text: `剛${s.melds[s.melds.length - 1].type === 'chi' ? '吃' : '碰'}牌，不能馬上打出 ${G.TILE_NAMES[msg.tile]}` });
        }
        if (msg.migi) {
          if (!this.migiOptions(i).includes(msg.tile)) return send(s.ws, { type: 'toast', text: '打出這張後沒有聽牌，不能 MIGI' });
          s.migi = true;
          this.sys(`${s.name} 宣告 MIGI！`);
        } else if (msg.ting) {
          if (!this.tingOptions(i).includes(msg.tile)) return send(s.ws, { type: 'toast', text: '打出這張後沒有聽牌，不能聽' });
          s.ting = true;
          s.noRon = false;
        }
        this.doDiscard(i, msg.tile, !!msg.migi, null, false);
      } else if (msg.type === 'yan') {
        if (s.bot || s.migi || s.yan || s.noRon || this.evalWin(i, null, true)) return;
        const tile = msg.tile != null ? msg.tile : s.drawn;
        if (tile == null) return;
        const idx = s.hand.indexOf(tile);
        if (idx < 0 || !this.allowedDiscards(i).includes(tile)) return;
        const rest = s.hand.slice();
        rest.splice(idx, 1);
        if (this.waitsOf(rest, s.melds.length).length === 0) {
          return send(s.ws, { type: 'toast', text: '打出這張後沒有聽牌，不能眼牌' });
        }
        s.ting = true;
        s.yan = true;
        s.noRon = false;
        this.sys(`${s.name} 眼牌！眼牌 +1 台，眼牌放槍 -1 台`);
        this.doDiscard(i, tile, false, null, true);
      } else if (msg.type === 'hu') {
        if (s.noRon) return send(s.ws, { type: 'toast', text: '過水中，要先打出一張不是胡牌的牌才能再胡' });
        const r = s.drawn != null && this.evalWin(i, null, true);
        if (r) this.endHand({ winner: i, from: -1, tile: s.drawn, r, selfDraw: true });
        else send(s.ws, { type: 'toast', text: '目前無法胡牌' });
      } else if (s.migi || s.yan) {
        // MIGI／眼牌後不可暗槓/加槓
      } else if (msg.type === 'angang') {
        if (s.drawn != null && G.counts(s.hand)[msg.tile] === 4) this.doAngang(i, msg.tile);
      } else if (msg.type === 'jiagang') {
        const m = s.melds.find((x) => x.type === 'pong' && x.tiles[0] === msg.tile);
        if (s.drawn != null && m && s.hand.includes(msg.tile)) this.doJiagang(i, m);
      }
    } else if (this.phase === 'claim' && this.claims && this.claims[i] && !this.claims[i].resp) {
      this.respond(i, msg);
    } else if (msg.type === 'hu') {
      send(s.ws, { type: 'toast', text: '已超過時間或目前無法胡牌' });

    }
  }

  // 玩家「說話」：打牌、吃、碰、槓、胡時，在該玩家旁邊跳出對話框 (電腦也一樣)
  // 只是畫面效果，不存進牌局狀態
  say(i, kind, tile = null, text = null, fx = null) {
    const msg = { type: 'say', seat: i, kind, tile, text };
    if (fx) msg.fx = fx; // 自摸特效：胡牌的整副牌與牌型文字
    for (const s of this.seats) if (s && s.ws) send(s.ws, msg);
    for (const [sws] of this.spectators) if (sws.readyState === 1) send(sws, msg);
  }

  // 聊天室訊息：存進聊天記錄，並在說話者旁跳出對話框 (觀戰者 seat = -1)
  chatMsg(seat, name, text) {
    this.chat.push({ from: name, text });
    this.chat = this.chat.slice(-50);
    const msg = { type: 'say', seat, kind: 'chat', tile: null, text, name };
    for (const s of this.seats) if (s && s.ws) send(s.ws, msg);
    for (const [sws] of this.spectators) if (sws.readyState === 1) send(sws, msg);
    this.broadcast();
  }

  // 自摸特效的內容：胡牌的整副牌 (摸進的牌放最右)，以及要顯示的文字
  // 第一行：4 台以上的牌型 (用 + 連接)；第二行：門清一摸三 (門清自摸 + 不求人) 或 自摸
  zimoFx(win, gangZimo = false) {
    const s = this.seats[win.winner];
    const items = win.r.items;
    const big = items.filter((x) => x.tai >= 4).map((x) => x.name);
    const mq = items.some((x) => x.name === '門清') && items.some((x) => x.name === '不求人');
    const hand = s.hand.slice();
    const drawn = win.tile != null ? win.tile : s.drawn;
    if (drawn != null && hand.includes(drawn)) hand.splice(hand.indexOf(drawn), 1);
    return {
      hand: sortTiles(hand), drawn: drawn != null ? drawn : null,
      melds: s.melds.map((m) => ({ type: m.type, tiles: m.tiles, claimed: m.claimed })),
      flowers: s.flowers,
      pubUsed: !win.special && win.r.pub ? win.r.pub.slice() : null,
      lines: win.special ? [win.special] : [...(big.length ? [big.join('+')] : []), ...(gangZimo && mq ? ['門清一摸三'] : []), gangZimo ? '槓上自摸' : mq ? '門清一摸三' : '自摸'],
    };
  }

  doDiscard(i, tile, migi = false, how = null, yan = false) {
    const s = this.seats[i];
    this.habit(i, () => {
      const r = AI.reviewDiscard(this, i, tile, [...new Set(this.allowedDiscards(i))]);
      return {
        k: 'discard', n: ++s.dn, hand: tileNames(s.hand), drawn: tileName(s.drawn), tile: tileName(tile), migi, yan, auto: (s.yan || s.migi) && !migi && !yan, timeout: how === 'timeout',
        wall: Math.max(0, this.wall.length - DEAD_WALL), melds: s.melds.length,
        chosen: r.chosen, best: { ...r.best, tile: tileName(r.best.tile) }, threat: r.threat, defending: r.defending,
      };
    });
    this.say(i, migi ? 'migi' : yan ? 'yan' : 'discard', tile);
    s.hand.splice(s.hand.indexOf(tile), 1);
    if (s.ting && !yan && this.waitsOf(s.hand, s.melds.length).length === 0) s.ting = false;
    s.noPong.clear();
    // 過水解除：打出的是「非胡牌」才解除。打出的牌如果正好是自己聽的牌 (摸到胡牌又打掉)，仍在過水中
    if (s.noRon && !this.canWinOf([...s.hand, tile], s.melds.length)) s.noRon = false;
    s.swapIn = null;
    s.forbid = null;
    s.justDiscarded = tile;
    s.discards.push(tile);
    this.discardCount++;
    // 第 4、8 巡結束：先等下一位玩家的牌發完 (摸牌)，再發公牌 (enterDiscard)
    if (this.pub && (this.discardCount === PUB_OPEN4 || this.discardCount === PUB_OPEN5)) this.pubDue = true;
    if (this.discardLog) this.discardLog.push({ seat: i, tile });
    s.drawn = null;
    this.last = { tile, from: i };
    this.kongDraw = false;
    this.afterBack = false;
    this.openClaim();
  }

  // 吃/碰後不能馬上打出的牌 (無意義的換牌)：
  //   吃：被吃的那張，以及跟同一組搭子能湊成另一個順子的牌 (234 吃 1 後不能打 4；吃 5 配 67 後不能打 8)
  //   碰：碰的那張
  // 打出一張牌後解除
  forbiddenAfterCall(tile, type, pair) {
    const f = new Set([tile]);
    if (type === 'chi' && tile < 27) {
      const [a, b] = pair.slice().sort((x, y) => x - y);
      const r = tile % 9;
      if (a === tile + 1 && b === tile + 2 && r + 3 <= 8) f.add(tile + 3); // 吃低張 (1 配 23) → 不能打 4
      if (b === tile - 1 && a === tile - 2 && r - 3 >= 0) f.add(tile - 3); // 吃高張 (4 配 23) → 不能打 1
    }
    return f;
  }

  // 這次能打的牌 (全部都被禁止時就不限制)
  allowedDiscards(i) {
    const s = this.seats[i];
    const f = s.forbid;
    if (!f || !f.size) return s.hand.slice();
    const ok = s.hand.filter((t) => !f.has(t));
    return ok.length ? ok : s.hand.slice();
  }

  autoDiscard(i) {
    const s = this.seats[i];
    if (this.phase !== 'discard' || this.turn !== i) return;
    if ((s.migi || s.yan) && this.evalWin(i, null, true)) return this.handle(i, { type: 'hu' });
    const allowed = this.allowedDiscards(i);
    const t = s.drawn != null && allowed.includes(s.drawn) ? s.drawn : allowed[allowed.length - 1];
    this.doDiscard(i, t, false, 'timeout');
  }

  doAngang(i, tile) {
    const s = this.seats[i];
    s.ting = false;
    this.say(i, 'kong');
    this.habit(i, () => ({ k: 'kong', type: 'angang', tile: tileName(tile) }));
    s.hand = s.hand.filter((t) => t !== tile);
    s.melds.push({ type: 'angang', tiles: [tile, tile, tile, tile] });
    this.afterKong(i, false);
  }

  // 加槓 (明槓) 可被搶槓；暗槓不可搶
  doJiagang(i, meld) {
    const tile = meld.tiles[0];
    this.habit(i, () => ({ k: 'kong', type: 'jiagang', tile: tileName(tile) }));
    const claims = {};
    const prevLast = this.last;
    for (let k = 1; k <= 3; k++) {
      const p = (i + k) % 4;
      const ps = this.seats[p];
      if (!ps.noRon) {
        this.last = { tile, from: i, rob: true, meld };
        const st = this.huState(p, tile);
        if (st.any) claims[p] = { opts: { hu: st.hu, huAny: !st.hu, pong: false, kong: false, chi: [], any: true, forced: !!(ps.migi || ps.yan) }, resp: null };
      }
    }
    if (Object.keys(claims).length === 0) { this.last = prevLast; return this.applyJiagang(i, meld); }
    this.last = { tile, from: i, rob: true, meld };
    this.phase = 'claim';
    this.claims = claims;
    this.sys(`${this.seats[i].name} 加槓 ${G.TILE_NAMES[tile]}`);
    this.setTimer(CLAIM_MS, () => this.resolveClaims());
    this.broadcast();
    this.maybeAct();
  }

  applyJiagang(i, meld) {
    const s = this.seats[i];
    s.ting = false;
    this.say(i, 'kong');
    s.hand.splice(s.hand.indexOf(meld.tiles[0]), 1);
    meld.type = 'kong';
    meld.tiles = [meld.tiles[0], meld.tiles[0], meld.tiles[0], meld.tiles[0]];
    this.afterKong(i, true);
  }

  // exposed: 明槓 (大明槓/加槓)。明槓後補牌不能自摸，補到胡牌進入過水
  afterKong(i, exposed) {
    const s = this.seats[i];
    s.drawn = null;
    if (this.wall.length <= DEAD_WALL) return this.endHand(null);
    this.kongDraw = true;
    this.afterBack = true;
    s.drawn = this.wall.pop();
    s.hand.push(s.drawn);
    this.flowerStep(i, () => {
      if (this.flowerWin()) return;
      if (exposed && s.drawn != null && !s.noRon && this.evalWin(i, null, true)) {
        s.noRon = true;
        this.sys(`${s.name} 明槓後摸到胡牌，不能自摸，進入過水`);
      }
      this.enterDiscard(i);
    });
  }

  openClaim() {
    const { tile, from } = this.last;
    this.phase = 'claim';
    this.claims = {};
    for (let k = 1; k <= 3; k++) {
      const p = (from + k) % 4;
      const o = this.claimOptions(p, tile, k === 1);
      if (o.any) this.claims[p] = { opts: o, resp: null };
    }
    if (Object.keys(this.claims).length === 0) return this.nextTurn();
    this.setTimer(CLAIM_MS, () => this.resolveClaims());
    this.broadcast();
    this.maybeAct();
  }

  nextTurn() {
    this.claims = null;
    this.turnDraw((this.last.from + 1) % 4);
  }

  respond(i, msg) {
    const c = this.claims[i];
    const o = c.opts;
    const type = msg.type;
    let ok = false;
    if (type === 'pass') {
      ok = !o.forced;
      if (!ok) send(this.seats[i].ws, { type: 'toast', text: '已聽牌／MIGI，不能過水，必須胡牌' });
    }
    else if (type === 'hu') ok = o.hu;
    else if (type === 'pong') ok = o.pong;
    else if (type === 'kong') ok = o.kong;
    else if (type === 'chi') {
      // 吃的兩張不限順序
      const m = Array.isArray(msg.tiles) && msg.tiles.length === 2 ? msg.tiles.slice().sort((x, y) => x - y) : null;
      const hit = m && o.chi.find((p) => { const q = p.slice().sort((x, y) => x - y); return q[0] === m[0] && q[1] === m[1]; });
      ok = !!hit;
      if (hit) msg = { ...msg, tiles: hit };
    }
    if (!ok) return;
    c.resp = { type, tiles: msg.tiles };
    if (Object.values(this.claims).every((x) => x.resp) || this.huDecided() || this.pongDecided()) this.resolveClaims();
    else this.broadcast();
  }

  // 碰/槓比吃優先：有人選碰或槓，且能胡、能碰、能槓的人都已決定 (都沒胡)，
  // 就不必等只能吃的人，直接碰/槓，吃牌被打斷
  pongDecided() {
    const cs = Object.values(this.claims);
    if (!cs.some((c) => c.resp && (c.resp.type === 'pong' || c.resp.type === 'kong'))) return false;
    return cs.every((c) => c.resp || !(c.opts.hu || c.opts.huAny || c.opts.pong || c.opts.kong));
  }

  // 胡牌最大：依順位找第一位「可以胡、且還沒選過」的玩家；
  // 若他已選胡，就不必等其他人 (只有一人能胡時即刻胡；多人能胡則順位最前者截胡)
  huDecided() {
    const { from } = this.last;
    for (let k = 1; k <= 3; k++) {
      const p = (from + k) % 4;
      const c = this.claims[p];
      if (!c || !(c.opts.hu || c.opts.huAny)) continue; // 德麻：順位較前、公牌還沒選對的人，要等他選對或過水
      const t = c.resp && c.resp.type;
      if (t === 'hu') return true;
      if (!t) return false; // 順位較前的可胡者還沒決定，要等他
    }
    return false;
  }

  resolveClaims() {
    if (this.phase !== 'claim' || !this.claims) return;
    clearTimeout(this.timer);
    this.seq++;
    const { tile, from } = this.last;
    const order = [1, 2, 3].map((k) => (from + k) % 4).filter((p) => this.claims[p]);
    const timedOut = Date.now() >= this.deadline - 100;
    for (const p of order) {
      const c = this.claims[p];
      const t = c.resp && c.resp.type;
      this.habit(p, () => {
        const o = c.opts;
        return {
          k: 'claim', tile: tileName(tile), from: ['', '上家', '對家', '下家'][(p - from + 4) % 4],
          options: [o.hu && 'hu', o.pong && 'pong', o.kong && 'kong', o.chi && o.chi.length && 'chi'].filter(Boolean),
          auto: !!(this.seats[p].yan || this.seats[p].migi),
          action: t || (o.forced ? 'hu' : timedOut ? 'timeout' : 'none'), tiles: c.resp && c.resp.tiles ? c.resp.tiles.map(tileName) : undefined,
          ref: o.hu ? 'hu' : AI.decideClaim(this, p, o, tile).type, sh: AI.currentState(this, p).sh,
        };
      });
      // 過碰：可以碰卻沒碰，到輪到自己之前不能再碰同一張
      if ((c.opts.pong || c.opts.kong) && t !== 'pong' && t !== 'kong' && t !== 'hu') this.seats[p].noPong.add(tile);
      // 過水：可以胡卻沒胡 (按過、時間到、改選吃碰)，到自己打出一張牌前都不能胡別人的牌
      if ((c.opts.hu || c.opts.huAny) && t !== 'hu' && !c.opts.forced) this.seats[p].noRon = true; // 公牌沒選對、時間到，一樣過水
    }
    const respOf = (p) => {
      const c = this.claims[p];
      if (c.resp) return c.resp;
      return { type: c.opts.forced ? 'hu' : 'pass' };
    };
    const rob = this.last.rob;
    // 胡 > 碰/槓 > 吃
    for (const p of order) {
      if (respOf(p).type === 'hu') {
        const r = this.evalWin(p, tile, false);
        if (r) {
          // 截胡：通知其他同樣可以胡的玩家
          for (const q of order) if (q !== p && this.claims[q].opts.hu) send(this.seats[q].ws, { type: 'toast', text: `${this.seats[p].name} 順位較前，已截胡` });
          if (rob) { const ks = this.seats[from]; ks.hand.splice(ks.hand.indexOf(tile), 1); }
          return this.endHand({ winner: p, from, tile, r, selfDraw: false });
        }
      }
    }
    if (rob) { const { meld } = this.last; this.last = null; return this.applyJiagang(from, meld); }
    for (const p of order) {
      const r = respOf(p);
      if (r.type === 'pong' || r.type === 'kong') {
        // 通知可以吃 (或已選吃) 的玩家：吃牌被打斷
        for (const q of order) {
          if (q !== p && this.claims[q].opts.chi && this.claims[q].opts.chi.length) {
            send(this.seats[q].ws, { type: 'toast', text: `${this.seats[p].name} ${r.type === 'pong' ? '碰' : '槓'}牌，吃牌被打斷` });
          }
        }
        return this.doMeld(p, r.type, tile, from);
      }
    }
    for (const p of order) {
      const r = respOf(p);
      if (r.type === 'chi') return this.doMeld(p, 'chi', tile, from, r.tiles);
    }
    this.nextTurn();
  }

  doMeld(p, type, tile, from, tiles) {
    const s = this.seats[p];
    s.ting = false;
    const take = (t, n) => { for (let k = 0; k < n; k++) s.hand.splice(s.hand.indexOf(t), 1); };
    this.say(p, type, tile); // 碰！ 吃！ 槓！
    this.seats[from].discards.pop();
    this.called = true;
    if (type === 'pong') { take(tile, 2); s.melds.push({ type: 'pong', tiles: [tile, tile, tile], from }); }
    else if (type === 'kong') { take(tile, 3); s.melds.push({ type: 'kong', tiles: [tile, tile, tile, tile], from }); }
    else { take(tiles[0], 1); take(tiles[1], 1); const [a, b] = sortTiles(tiles); s.melds.push({ type: 'chi', tiles: [a, tile, b], claimed: 1, from }); }
    s.drawn = null;
    this.last = null;
    s.justDiscarded = null;
    s.forbid = type === 'kong' ? null : this.forbiddenAfterCall(tile, type, tiles || []);
    if (type === 'kong') return this.afterKong(p, true);
    this.kongDraw = false;
    this.afterBack = false;
    this.enterDiscard(p);
  }

  // ----- 結算 -----
  endHand(win) {
    if (win) {
      const kind = win.special || win.selfDraw ? 'zimo' : this.last && this.last.rob ? 'rob' : 'hu';
      // 槓牌或補花 (從牌尾補牌) 後自摸：喊「槓上自摸」
      const gangZimo = kind === 'zimo' && !win.special && (this.kongDraw || this.afterBack);
      this.say(win.winner, kind, win.tile, win.special || (gangZimo ? '槓上自摸' : null), kind === 'zimo' ? this.zimoFx(win, gangZimo) : null);
    }
    clearTimeout(this.timer);
    this.seq++;
    this.phase = 'over';
    this.claims = null;
    const delta = [0, 0, 0, 0];
    const dealerTai = 1 + 2 * this.streak;
    let dealerStays;
    if (!win) {
      this.result = { draw: true, text: '流局' };
      dealerStays = true;
    } else {
      const { winner, from, r, selfDraw } = win;
      const rule = G.diceRule(this.handDice);
      const ruleTai = rule ? rule.tai : 0;
      const mult = rule ? rule.mult : 1;
      const fromYan = !selfDraw && from >= 0 && this.seats[from] && this.seats[from].yan;
      const pay = (payer) => {
        let tai = r.tai;
        if (winner === this.dealer || payer === this.dealer) tai += dealerTai;
        tai += ruleTai; // 骰規順子 +2 台
        if (payer === from && fromYan) tai += 1; // 眼牌放槍：多扣一台
        if (selfDraw && this.seats[payer] && this.seats[payer].yan) tai += 1; // 眼牌被自摸：多扣一台
        const amt = (BASE + tai * TAI_VALUE) * mult; // 骰規豹子：(底 + 台數) 整筆 ×2
        delta[payer] -= amt;
        delta[winner] += amt;
        return amt;
      };
      const items = r.items.slice();
      const dealerInvolved = winner === this.dealer || (selfDraw ? winner !== this.dealer : from === this.dealer);
      if (dealerInvolved) {
        const dealerSeat = this.dealer;
        const dealerName = this.seats[dealerSeat].name;
        items.unshift({ name: (this.streak > 0 ? `莊家 連${this.streak}拉${this.streak}` : '莊家') + `（${dealerName}）`, tai: dealerTai });
      }
      if (fromYan) items.push({ name: `眼牌放槍（${this.seats[from].name}）`, tai: 1 });
      const zimoYanPayers = selfDraw ? this.seats.reduce((arr, s, p) => { if (p !== winner && s && s.yan) arr.push(s.name); return arr; }, []) : [];
      if (zimoYanPayers.length) items.push({ name: `眼牌被自摸（${zimoYanPayers.join('、')}）`, tai: 1 });
      if (rule) items.push({ name: rule.name, tai: rule.tai, text: rule.text });
      if (selfDraw) { for (let p = 0; p < 4; p++) if (p !== winner) pay(p); }
      else pay(from);
      const shownDealer = dealerInvolved ? dealerTai : 0;
      const shownFromYan = fromYan ? 1 : 0;
      this.result = {
        draw: false, winner, from, selfDraw, tile: win.tile, items, special: win.special || null, rob: !!(this.last && this.last.rob),
        pubUsed: r.pub || null, tai: r.tai + shownDealer + ruleTai + shownFromYan, mult, handTai: r.tai, diceRule: rule ? rule.text : null, dice: this.handDice || null, delta,
      };
      dealerStays = winner === this.dealer;
      for (let p = 0; p < 4; p++) this.scores[p] += delta[p];
    }
    for (let p = 0; p < 4; p++) {
      this.habit(p, (s) => {
        const r = this.result;
        const outcome = r.draw ? 'draw' : r.winner === p ? (r.selfDraw ? 'zimo' : 'win') : r.selfDraw ? 'zimoLoss' : r.from === p ? 'dealin' : 'otherWin';
        return {
          k: 'end', no: this.handNo, outcome, dealer: p === this.dealer, delta: r.delta ? r.delta[p] : 0, tai: r.draw ? 0 : r.tai,
          items: r.draw ? [] : r.items.map((x) => x.name), hand: tileNames(s.hand), flowers: s.flowers.length,
          melds: s.melds.map((m) => ({ type: m.type, tiles: m.tiles.map((t) => (t == null ? null : tileName(t))) })),
          ting: s.hand.length % 3 === 1 ? this.waitsOf(s.hand, s.melds.length).length > 0 : null,
        };
      });
    }
    Stats.recordHand(this.seats, this.result, this.variant); // 計分板：累計金額、勝率、自摸、放槍
    hallChanged(); // 大廳的計分板即時更新
    if (dealerStays) this.streak++;
    else {
      this.streak = 0;
      this.dealer = (this.dealer + 1) % 4;
      if (this.dealer === this.startDealer) {
        this.round++;
        if (this.round >= 4) { this.round = 3; this.jiangOver = true; } // 北風圈打完，一將結束
      }
    }
    this.result.jiangOver = !!this.jiangOver;
    this.result.jiang = this.jiang;
    this.result.nextAt = Date.now() + NEXT_HAND_MS;
    this.nextReady = new Set();
    for (let p = 0; p < 4; p++) {
      const s = this.seats[p];
      if (!s || s.bot || !s.ws) this.nextReady.add(p);
    }
    this.result.nextReady = this.seats.map((_, p) => this.nextReady.has(p));
    const winName = win ? this.seats[win.winner].name : null;
    this.sys(win ? `${winName} ${win.special || (win.selfDraw ? '自摸' : '胡牌')}！共 ${this.result.tai} 台` : '流局');
    this.broadcast();
    this.timer = setTimeout(() => this.nextHandIfReady(), NEXT_HAND_MS);
  }

  confirmNext(i) {
    if (this.phase !== 'over') return;
    if (!this.nextReady) this.nextReady = new Set();
    if (this.nextReady.has(i)) return;
    this.nextReady.add(i);
    if (this.result) this.result.nextReady = this.seats.map((_, p) => this.nextReady.has(p));
    if (this.nextReady.size >= 4) {
      this.nextHandIfReady();
    } else {
      this.broadcast();
    }
  }

  nextHandIfReady() {
    if (this.phase !== 'over') return;
    if (this.humanCount() === 0) return;
    this.nextReady = null;
    if (this.jiangOver) {
      this.jiangOver = false;
      this.sys(`第 ${this.jiang} 將結束`);
      return this.enterSeatPick();
    }
    this.startHand();
  }

  // ----- 聽牌提示 -----
  // 16 張 (等別人出牌) 時：目前聽哪些牌、各剩幾張
  // 17 張 (輪到自己打) 時：打出哪一張後會聽牌、聽哪些牌
  // 剩餘張數只扣掉自己看得到的牌 (自己手牌、牌河、明牌副露)
  tingInfo(i) {
    if (this.phase !== 'discard' && this.phase !== 'claim') return null;
    const s = this.seats[i];
    const mc = s.melds.length;
    const unseen = AI.unseenCounts(this, i);
    // 預估台數：別人打出來胡 (ron) 與自摸 (tsumo) 各幾台。
    // 自己是莊家會加莊家台；骰規順子 +2 台；骰規豹子另外標 ×2 (底 + 台 一起加倍)
    const rule = G.diceRule(this.handDice);
    const extra = (i === this.dealer ? 1 + 2 * this.streak : 0) + (rule ? rule.tai : 0);
    const taiOf = (hand, w, selfDraw) => {
      const r = G.evaluatePub({
        hand: [...hand, w], melds: s.melds, flowers: s.flowers,
        seatWind: (i - this.dealer + 4) % 4, roundWind: this.round,
        selfDraw, winTile: w, kongDraw: false, haidi: false, migi: s.migi, yan: s.yan,
      }, this.pubOpen());
      return r ? r.tai + extra : null;
    };
    const list = (hand) => this.waitsOf(hand, mc).map((t) => ({ tile: t, left: unseen[t], ron: taiOf(hand, t, false), tsumo: taiOf(hand, t, true) }));
    const mult = rule ? rule.mult : 1;
    if (s.hand.length % 3 === 1) {
      const w = list(s.hand);
      return w.length ? { waits: w, mult, noRon: !!s.noRon } : null;
    }
    if (this.phase !== 'discard' || this.turn !== i) return null;
    const byDiscard = {};
    for (const t of new Set(s.hand)) {
      const rest = s.hand.slice();
      rest.splice(rest.indexOf(t), 1);
      const w = list(rest);
      if (w.length) byDiscard[t] = w;
    }
    return Object.keys(byDiscard).length ? { byDiscard, mult, noRon: !!s.noRon } : null;
  }

  // ----- 電腦 / 離線代打 -----
  maybeAct() {
    if (this.state !== 'playing') return;
    const seq = this.seq;
    if (this.phase === 'over') {
      for (let i = 0; i < 4; i++) {
        const s = this.seats[i];
        if ((!s || s.bot || !s.ws) && (!this.nextReady || !this.nextReady.has(i))) {
          this.confirmNext(i);
          if (this.phase !== 'over') return;
        }
      }
      return;
    }
    if (this.phase === 'seatPick') {
      // 抓位由 dealSeatStep 自動進行
    } else if (this.phase === 'dice') {
      const i = this.dice.thrower;
      if (!this.dice.values && this.isAuto(i)) setTimeout(() => { if (seq === this.seq) this.rollDice(i); }, BOT_DELAY);
    } else if (this.phase === 'swapAsk') {
      if (this.isAuto(this.dealer)) setTimeout(() => {
        if (seq !== this.seq || this.phase !== 'swapAsk') return;
        // 電腦莊家：評估換牌後是否明顯變好
        const swap = AI.decideSwap(this, this.dealer);
        this.sys(`莊家 ${this.seats[this.dealer].name} ${swap ? '決定換牌' : '決定不換牌'}`);
        if (swap) this.startSwapSelect();
        else this.finishSwap();
      }, BOT_DELAY);
    } else if (this.phase === 'swapSelect') {
      for (let i = 0; i < 4; i++) {
        if (this.isAuto(i)) setTimeout(() => {
          if (seq === this.seq && this.phase === 'swapSelect' && !this.seats[i].confirmed) this.confirmCover(i, AI.chooseWorst(this, i, 3));
        }, BOT_DELAY);
      }
    } else if (this.phase === 'swapPick') {
      const i = this.turn;
      // 取牌一律隨機自動取，不論真人或電腦
      setTimeout(() => { if (seq === this.seq && this.phase === 'swapPick' && this.turn === i) this.autoPick(i); }, BOT_DELAY);
    } else if (this.phase === 'migiAsk') {
      // 電腦已聽牌就 MIGI (與打牌時一致)
      for (const i of this.migiPending) {
        if (this.isAuto(i)) setTimeout(() => { if (seq === this.seq && this.phase === 'migiAsk') this.migiAnswer(i, true); }, BOT_DELAY);
      }
    } else if (this.phase === 'lastDraw' && this.isAuto(this.turn)) {
      const i = this.turn;
      // 電腦未聽牌：不摸，直接結束
      setTimeout(() => { if (seq === this.seq && this.phase === 'lastDraw' && this.turn === i) this.lastDrawChoice(i, false); }, BOT_DELAY);
    } else if (this.phase === 'discard' && this.isAuto(this.turn)) {
      const i = this.turn;
      setTimeout(() => { if (seq === this.seq && this.phase === 'discard' && this.turn === i) this.botTurn(i); }, BOT_DELAY);
    } else if (this.phase === 'claim' && this.claims) {
      for (const k of Object.keys(this.claims)) {
        const i = Number(k);
        if (this.isAuto(i) && !this.claims[i].resp) {
          setTimeout(() => {
            if (seq === this.seq && this.phase === 'claim' && this.claims && this.claims[i] && !this.claims[i].resp) this.botClaim(i);
          }, BOT_DELAY * 0.7);
        }
      }
    }
  }

  botTurn(i) {
    const s = this.seats[i];
    const a = this.selfActions(i);
    if (a.hu) return this.handle(i, { type: 'hu' });
    if (s.migi || s.yan) return this.handle(i, { type: 'discard', tile: s.drawn != null ? s.drawn : s.hand[s.hand.length - 1] });
    const k = AI.decideKong(this, i, a);
    if (k) return this.handle(i, k);
    // 依向聽數 + 進張數選捨牌
    const best = AI.chooseDiscard(this, i, [...new Set(this.allowedDiscards(i))]).tile;
    if (s.ting) {
      const rest = s.hand.slice();
      rest.splice(rest.indexOf(best), 1);
      if (this.waitsOf(rest, s.melds.length).length === 0) this.handle(i, { type: 'cancelTing' });
    }
    // 打出後可 MIGI 就宣告；否則評估要不要聽
    if (a.migi.includes(best)) return this.handle(i, { type: 'discard', tile: best, migi: true });
    const tt = a.ting.length ? this.botTingChoice(i, a, best) : null;
    if (tt != null) return this.handle(i, { type: 'discard', tile: tt, ting: true });
    this.handle(i, { type: 'discard', tile: best });
  }

  // 電腦判斷聽牌是否划算：
  // 挑打出後「剩餘進張」最多的聽牌打法；進張夠多才宣告，場上有人已高度威脅時要更多進張
  botTingChoice(i, a, best) {
    const s = this.seats[i];
    const unseen = AI.unseenCounts(this, i);
    let pick = null, outs = -1;
    for (const t of a.ting) {
      const rest = s.hand.slice();
      rest.splice(rest.indexOf(t), 1);
      const n = this.waitsOf(rest, s.melds.length).reduce((x, w) => x + unseen[w], 0);
      if (n > outs || (n === outs && t === best)) { pick = t; outs = n; }
    }
    let threat = 0;
    for (let p = 0; p < 4; p++) if (p !== i) threat = Math.max(threat, AI.threatOf(this, i, p));
    return outs >= (threat >= 0.9 ? 6 : 4) ? pick : null;
  }

  botClaim(i) {
    const o = this.claims[i].opts;
    const t = this.last.tile;
    if (o.hu) return this.respond(i, { type: 'hu' });
    this.respond(i, AI.decideClaim(this, i, o, t));
  }

  // ----- 廣播 -----
  view(i) {
    const me = this.seats[i];
    const over = this.phase === 'over';
    // 德麻：提示 (ℹ) 開啟時才幫玩家挑公牌；沒開就由玩家自己選
    const pubBest = !this.pub || !me ? [] : this.manualPub(i) ? this.pubSelOf(i) : me.ws && me.ws.eye ? this.pubBest(i) : [];
    const v = {
      type: 'state', room: this.id, title: this.title || `第 ${this.id} 桌`, variant: this.variant, you: i, state: this.state, host: this.host(),
      scores: this.scores, dealer: this.dealer, streak: this.streak, round: this.round,
      phase: this.phase, turn: this.turn, wall: this.wall ? Math.max(0, this.wall.length - DEAD_WALL) : 0,
      dice: this.dice || null, breakInfo: this.breakInfo || null,
      jiang: this.jiang, dealStage: this.dealStage || null,
      // 未翻開的風牌不送給前端，避免偷看
      seatPick: this.phase === 'seatPick' ? {
        done: this.seatPick.done,
        slots: this.seatPick.tiles.map((w, k) => {
          const owner = this.seatPick.owners[k];
          return { owner, wind: owner !== null ? w : null };
        }),
      } : null,
      // 德麻公牌：已發出的公牌，best = 自動挑出的台數最高 3 張 (索引)，其餘暗掉
      pub: this.pub && this.seats[i] ? { tiles: this.pub.slice(), best: pubBest, manual: !!(this.pub && me && this.manualPub(i)), use: PUB_USE } : null,
      handDice: this.handDice || null,
      last: this.last, deadline: this.deadline, handNo: this.handNo, chat: this.chat.slice(-30),
      result: this.result, swapLeft: this.phase.startsWith('swap') ? MAX_SWAPS - this.swapsDone : 0, swapMax: MAX_SWAPS, base: BASE, taiValue: TAI_VALUE,
      seats: this.seats.map((s, k) => s && {
        name: s.name, bot: s.bot, auto: !!s.auto, online: s.bot || !!s.ws,
        migi: !!s.migi, confirmed: !!s.confirmed, cover: s.cover ? s.cover.map((t) => t !== null) : null,
        handCount: s.hand.length,
        // 暗槓牌面只給本人看；結算時才公開
        melds: k === i || this.phase === 'over' ? s.melds : s.melds.map((m) => (m.type === 'angang' ? { type: 'angang', tiles: [null, null, null, null] } : m)), flowers: s.flowers, discards: s.discards,
        ting: k === i ? !!s.ting : false,
        yan: !!s.yan,
        hand: over && this.state === 'playing' && this.phase === 'over' ? sortTiles(s.hand) : undefined,
      }),
    };
    if (this.state === 'playing' && me) {
      const hand = me.hand.slice();
      let drawn = null;
      if (me.drawn != null && ((this.phase === 'discard' && this.turn === i) || this.pubWait === i || (this.dealStage === 'door' && this.dealer === i))) {
        hand.splice(hand.indexOf(me.drawn), 1);
        drawn = me.drawn;
      }
      // 換牌取牌中：取到的牌直接顯示在手牌並標示「換」，不必等其他玩家
      const taken = this.phase === 'swapPick' && me.taken ? me.taken : [];
      v.hand = sortTiles([...hand, ...taken]);
      // 德麻：公牌直接排進手牌 [牌, 0 手牌 / 1 暗掉的公牌 / 2 亮起的公牌, 公牌編號]，公牌不在 hand，所以不能打出
      if (this.pub && this.pub.length) {
        const best = new Set(pubBest);
        const items = v.hand.map((t) => [t, 0, -1]);
        this.pub.forEach((t, k) => items.push([t, best.has(k) ? 2 : 1, k]));
        v.handFull = items.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
      }
      v.myTaken = [];
      v.swapIn = taken.length ? taken.slice() : me.swapIn || [];
      v.myCover = me.cover ? me.cover.filter((t) => t !== null) : [];
      v.drawn = drawn;
      if (this.phase === 'discard' && this.turn === i) v.actions = this.selfActions(i);
      // check：自己回合可以槓 (暗槓、加槓) 時，推薦要不要槓
      if (me.ws && me.ws.check && v.actions && (v.actions.angang.length || v.actions.jiagang.length) && !v.actions.hu && !v.actions.locked) {
        const key = `${this.handNo}|${me.hand.join(',')}|${me.drawn}|${me.melds.length}|${v.actions.angang}|${v.actions.jiagang}`;
        if (!this.kongHintCache) this.kongHintCache = {};
        if (!this.kongHintCache[i] || this.kongHintCache[i].key !== key) {
          let hint = null;
          try { hint = AI.decideKong(this, i, v.actions) || { type: 'pass' }; } catch (e) { console.error('槓牌推薦失敗', e.message); }
          this.kongHintCache[i] = { key, hint };
        }
        v.kongHint = this.kongHintCache[i].hint;
      }
      v.ting = this.tingInfo(i);
      v.watchedBy = this.phase !== 'over'
        ? this.seats.filter((s, p) => p !== i && s && (s.yan || s.migi) && s.viewSeat === i).map((s) => s.name)
        : [];
      if (this.phase === 'migiAsk') { v.migiAsk = this.migiPending.has(i); v.waiting = [...this.migiPending]; }
      // check
      const swapTurn = (this.phase === 'swapAsk' && i === this.dealer && this.swapsDone < MAX_SWAPS) || (this.phase === 'swapSelect' && !me.confirmed);
      if (me.ws && me.ws.check && swapTurn) {
        const key = `${this.handNo}|${this.phase}|${this.swapsDone}|${me.hand.join(',')}|${this.seats.map((x) => (x.confirmed ? 1 : 0)).join('')}`;
        if (!this.swapHintCache) this.swapHintCache = {};
        if (!this.swapHintCache[i] || this.swapHintCache[i].key !== key) {
          let hint = null;
          try { hint = AI.recommendSwap(this, i); } catch (e) { console.error('換牌推薦失敗', e.message); }
          this.swapHintCache[i] = { key, hint };
        }
        v.swapHint = this.swapHintCache[i].hint;
      }
      if (this.phase === 'claim' && this.claims && this.claims[i]) {
        v.claim = { opts: this.claims[i].opts, resp: this.claims[i].resp && this.claims[i].resp.type };
        // check
        if (me.ws && me.ws.check && !this.claims[i].resp && this.last) {
          // 同一個叫牌狀態只算一次 (廣播很頻繁)
          const key = `${this.handNo}|${this.last.from}|${this.last.tile}|${me.hand.join(',')}|${this.seats.reduce((n, x) => n + x.discards.length + x.melds.length, 0)}`;
          if (!this.hintCache) this.hintCache = {};
          if (!this.hintCache[i] || this.hintCache[i].key !== key) {
            let hint = null;
            try { hint = AI.recommendClaim(this, i, this.claims[i].opts, this.last.tile); } catch (e) { console.error('叫牌推薦失敗', e.message); }
            this.hintCache[i] = { key, hint };
          }
          v.claim.hint = this.hintCache[i].hint;
        }
      }
      if (this.phase === 'claim' && this.claims) v.waiting = Object.keys(this.claims).filter((k) => !this.claims[k].resp).map(Number);
    }
    return v;
  }

  // 已眼牌／MIGI 的玩家可以像觀戰者一樣切換視角，看其他人的手牌 (自動摸打不需要操作)
  viewForPlayer(i) {
    const s = this.seats[i];
    const vs = s && (s.yan || s.migi) && this.phase !== 'over' ? s.viewSeat : null;
    if (vs == null || vs === i || !this.seats[vs]) return this.view(i);
    const v = this.view(vs);
    v.spectating = true;
    v.tingViewer = true;
    v.spectatorSeat = vs;
    v.spectatorCount = this.spectators.size;
    v.actions = null;
    v.claim = null;
    return v;
  }

  viewForSpectator(ws) {
    const spec = this.spectators.get(ws);
    let viewSeat = spec ? spec.viewSeat : (this.dealer ?? 0);
    if (!Number.isInteger(viewSeat) || viewSeat < 0 || viewSeat > 3 || !this.seats[viewSeat]) {
      viewSeat = 0;
    }
    const v = this.view(viewSeat);
    v.spectating = true;
    v.spectatorSeat = viewSeat;
    v.spectatorCount = this.spectators.size;
    // 觀戰者只能觀看，移除所有操作按鈕與鳴牌選項
    v.actions = null;
    v.claim = null;
    return v;
  }

  broadcast() {
    for (let i = 0; i < 4; i++) {
      const s = this.seats[i];
      if (s && s.ws) send(s.ws, this.viewForPlayer(i));
    }
    for (const [sws] of this.spectators) {
      if (sws.readyState === 1) send(sws, this.viewForSpectator(sws));
    }
  }
}

// 網頁程式的版本：public/ 底下 html、js、css 最後修改時間。
// 玩家重新連線登入時拿來比對，網頁程式更新過就讓瀏覽器重新整理，避免分頁一直跑舊版
function assetVersion() {
  const dir = path.join(__dirname, 'public');
  let v = 0;
  for (const f of fs.readdirSync(dir)) {
    if (/\.(html|js|css)$/.test(f)) v = Math.max(v, fs.statSync(path.join(dir, f)).mtimeMs);
  }
  return String(Math.floor(v));
}

// ---------- 大廳 ----------
function hallList(email) {
  return [...rooms.values()].map((r) => ({
    id: r.id,
    title: r.title || `第 ${r.id} 桌`,
    variant: r.variant,
    state: r.state,
    count: r.seats.filter(Boolean).length,
    spectators: r.spectators ? r.spectators.size : 0,
    players: r.seats.map((x) => (x ? x.name : null)),
    mine: r.seats.some((x) => x && !x.bot && x.token === email),
  }));
}

function sendBulletin(ws) { send(ws, { type: 'bulletin', ...Bulletin.view(ws.user.email) }); }
function bulletinChanged() { for (const c of wss.clients) if (c.user) sendBulletin(c); }
function sendHall(ws) {
  send(ws, { type: 'hall', rooms: hallList(ws.user.email), max: MAX_ROOMS, me: ws.user, board: Stats.board(ws.user.email), taiBoard: Stats.taiLeaderboard(ws.user.email),
    variantBoards: Object.fromEntries(VARIANTS.map((v) => [v, { board: Stats.board(ws.user.email, v), taiBoard: Stats.taiLeaderboard(ws.user.email, v) }])), achievements: Stats.ACHIEVEMENTS });
}

// 房間有變動時，更新所有在大廳的玩家畫面 (同一輪事件只送一次)
let hallPending = false;
function hallChanged() {
  if (hallPending) return;
  hallPending = true;
  setImmediate(() => {
    hallPending = false;
    for (const c of wss.clients) if (c.user && !c.ctx) sendHall(c);
  });
}

// 玩家是否還有進行中的牌局 (離線由電腦代打中)
function activeRoomOf(email) {
  return [...rooms.values()].find((r) => r.state === 'playing' && r.seats.some((x) => x && !x.bot && x.token === email));
}

function enterRoom(ws, room) {
  const active = activeRoomOf(ws.user.email);
  if (active && active !== room) return send(ws, { type: 'toast', text: `你還在「${active.title}」的牌局中，請先回到該房間` });
  const idx = room.join(ws, ws.user.name, ws.user.email);
  if (idx < 0) {
    send(ws, { type: 'toast', text: '房間已滿或遊戲已開始' });
    sendHall(ws);
  }
}

function spectateRoom(ws, room) {
  const active = activeRoomOf(ws.user.email);
  if (active && active !== room) return send(ws, { type: 'toast', text: `你還在「${active.title}」的牌局中，請先回到該房間` });
  if (room.state !== 'playing') {
    send(ws, { type: 'toast', text: '遊戲尚未開始，無法觀戰' });
    return sendHall(ws);
  }
  // 如果此人本來就是這間房的玩家，回到原本座位
  const mySeat = room.seats.findIndex((s) => s && !s.bot && s.token === ws.user.email);
  if (mySeat >= 0) {
    return enterRoom(ws, room);
  }
  room.joinSpectator(ws, ws.user.name, ws.user.email);
}

// ---------- WebSocket ----------
wss.on('connection', (ws) => {
  ws.ctx = null;
  ws.user = null;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg.type !== 'string') return;

    // 登入：暱稱 + 帳號 (email)
    if (msg.type === 'login') {
      if (ws.user) return;
      const name = String(msg.name || '').trim().slice(0, 10);
      const email = String(msg.email || '').trim().toLowerCase().slice(0, 254);
      if (!name) return send(ws, { type: 'loginError', text: '請輸入暱稱' });
      if (!EMAIL_RE.test(email)) return send(ws, { type: 'loginError', text: '帳號必須是有效的 email' });
      // 同一帳號只能在一個視窗登入
      for (const c of wss.clients) {
        if (c !== ws && c.user && c.user.email === email) { send(c, { type: 'kicked' }); c.close(); }
      }
      ws.user = { name, email };
      ws.check = msg.check === 'auto';
      Stats.rename(email, name); // 計分板顯示這個 email 最新登入的暱稱
      send(ws, { type: 'loggedIn', me: ws.user, version: assetVersion() });
      sendBulletin(ws);
      return sendHall(ws);
    }
    if (!ws.user) return;

    // 牌面提示 (ℹ️) 開關：只在 check 模式下，自動取牌才會用 checkPicks
    if (msg.type === 'eye') {
      const was = !!ws.eye;
      ws.eye = !!msg.on;
      const rm = ws.ctx && ws.ctx.room;
      if (was !== ws.eye && rm && rm.pub) { // 德麻：提示開關會改變公牌亮起、能不能胡
        if (!ws.ctx.spectator) rm.refreshHuOpts(ws.ctx.seat);
        rm.broadcast();
      }
      return;
    }
    if (msg.type === 'pubsel') { // 德麻：玩家自己選的 3 張公牌
      if (ws.ctx && ws.ctx.room && !ws.ctx.spectator) ws.ctx.room.setPubSel(ws.ctx.seat, msg.sel);
      return;
    }

    // 揪團布告欄 (大廳與個人頁面使用)
    if (msg.type === 'bulletinPost' || msg.type === 'bulletinReply' || msg.type === 'bulletinClose') {
      const done = msg.type === 'bulletinPost' ? Bulletin.add(ws.user, msg.text)
        : msg.type === 'bulletinReply' ? Bulletin.reply(ws.user, msg.id, msg.text, !!msg.plus)
          : Bulletin.close(ws.user, msg.id);
      if (!done) return send(ws, { type: 'toast', text: '無法送出（內容空白、已結束或沒有權限）' });
      return bulletinChanged();
    }
    // 個人化頁面：下載打牌習慣 (md = 附 AI 分析指示的檔案，json = 原始資料)；只能下載自己登入帳號的紀錄
    if (msg.type === 'habitExport') {
      const fmt = msg.fmt === 'json' ? 'json' : 'md';
      const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const content = fmt === 'json' ? Habits.exportJson(ws.user.email, ws.user.name) : Habits.exportMarkdown(ws.user.email, ws.user.name);
      return send(ws, { type: 'habitFile', fmt, filename: `mahjong-habits-${date}.${fmt}`, content });
    }

    if (msg.type === 'habitRadar') {
      let data = null;
      try { data = Habits.radar(ws.user.email); } catch (e) { console.error('雷達圖計算失敗', e.message); }
      return send(ws, { type: 'habitRadar', data });
    }

    if (msg.type === 'habitClear') {
      Habits.clear(ws.user.email);
      send(ws, { type: 'habitRadar', data: null });
      return send(ws, { type: 'toast', text: '已清除你的打牌紀錄' });
    }

    // 大廳
    if (!ws.ctx) {
      if (msg.type === 'create') {
        const variant = VARIANTS.includes(msg.variant) ? msg.variant : 'american';
        // 每種麻將各自最多 MAX_ROOMS 間 (房間編號全域唯一，桌名在各種類內從 1 開始)
        const same = [...rooms.values()].filter((r) => r.variant === variant);
        if (same.length >= MAX_ROOMS) { send(ws, { type: 'toast', text: `這個麻將的房間已達上限 ${MAX_ROOMS} 間` }); return sendHall(ws); }
        const id = Array.from({ length: MAX_ROOMS * VARIANTS.length }, (_, k) => String(k + 1)).find((k) => !rooms.has(k));
        const no = [1, 2, 3, 4].find((n) => !same.some((r) => r.title === `第 ${n} 桌`));
        const room = new Room(id);
        room.variant = variant;
        room.title = `第 ${no} 桌`;
        rooms.set(id, room);
        enterRoom(ws, room);
        if (!ws.ctx) { rooms.delete(id); hallChanged(); }
      } else if (msg.type === 'joinRoom') {
        const room = rooms.get(String(msg.room || ''));
        if (!room) { send(ws, { type: 'toast', text: '房間不存在' }); return sendHall(ws); }
        enterRoom(ws, room);
      } else if (msg.type === 'spectate' || msg.type === 'spectateRoom') {
        const room = rooms.get(String(msg.room || ''));
        if (!room) { send(ws, { type: 'toast', text: '房間不存在' }); return sendHall(ws); }
        spectateRoom(ws, room);
      } else if (msg.type === 'hall') sendHall(ws);
      return;
    }

    // 觀戰者處理
    if (ws.ctx.spectator) {
      const { room } = ws.ctx;
      switch (msg.type) {
        case 'leave':
          room.leaveSpectator(ws);
          ws.ctx = null;
          sendHall(ws);
          break;
        case 'switchView': {
          const seat = Number(msg.seat);
          if (Number.isInteger(seat) && seat >= 0 && seat < 4 && room.seats[seat]) {
            ws.ctx.viewSeat = seat;
            const spec = room.spectators.get(ws);
            if (spec) spec.viewSeat = seat;
            send(ws, room.viewForSpectator(ws));
          }
          break;
        }
        case 'chat': {
          const text = String(msg.text || '').trim().slice(0, 100);
          const spec = room.spectators.get(ws);
          if (text && spec) room.chatMsg(-1, `👀 ${spec.name}`, text);
          break;
        }
        default:
          break;
      }
      return;
    }

    const { room, seat } = ws.ctx;
    switch (msg.type) {
      case 'leave': // 回大廳；牌局中離開由電腦代打，可從大廳回來
        room.disconnect(ws);
        ws.ctx = null;
        sendHall(ws);
        break;
      case 'chat': {
        const text = String(msg.text || '').trim().slice(0, 100);
        if (text) room.chatMsg(seat, room.seats[seat].name, text);
        break;
      }
      case 'recommend': {
        if (room.phase !== 'discard' || room.turn !== seat) break;
        const allowed = [...new Set(room.allowedDiscards(seat))];
        const s = room.seats[seat];
        // check
        const omni = ws.check && !s.migi && !s.yan ? AI.chooseDiscardOmni(room, seat, allowed) : null;
        const tile = omni ? omni.tile : s.migi || s.yan ? s.drawn : AI.chooseDiscard(room, seat, allowed).tile;
        const adv = omni || AI.adviseTiles(room, seat, allowed);
        send(ws, { type: 'recommend', tile, danger: adv.danger, safe: adv.safe, key: msg.key });
        break;
      }
      case 'switchView': {
        const s = room.seats[seat];
        const to = Number(msg.seat);
        if (!s || (!s.yan && !s.migi) || !Number.isInteger(to) || to < 0 || to > 3 || !room.seats[to]) break;
        const prev = s.viewSeat;
        s.viewSeat = to === seat ? null : to;
        if (s.viewSeat != null && s.viewSeat !== prev && room.seats[s.viewSeat] && room.seats[s.viewSeat].ws) {
          send(room.seats[s.viewSeat].ws, { type: 'toast', text: `${s.name} 正在觀看您的手牌` });
        }
        room.broadcast();
        break;
      }
      case 'auto': {
        const s = room.seats[seat];
        if (!s || s.bot || room.state !== 'playing') break;
        s.auto = !!msg.on;
        room.broadcast();
        if (s.auto) room.maybeAct();
        break;
      }
      case 'addbot': if (seat === room.host()) room.addBot(); break;
      case 'removebot': if (seat === room.host()) room.removeSeat(Number(msg.seat)); break;
      case 'setvariant':
        // 麻將種類在建立房間時決定 (房間數量依種類分頁計算)，不能中途更換
        send(ws, { type: 'toast', text: '麻將種類在建立房間時決定，不能更換' });
        break;
      case 'start': if (seat === room.host()) room.startGame(); break;
      case 'next': if (room.phase === 'over') room.confirmNext(seat); break;
      case 'seatpick': case 'roll': case 'swapstart': case 'skipswap': case 'migi': case 'skipmigi': case 'cover': case 'swappick': case 'discard': case 'yan': case 'cancelTing': case 'draw': case 'endhand': case 'hu': case 'angang': case 'jiagang': case 'pass': case 'pong': case 'kong': case 'chi':
        room.handle(seat, msg);
        break;
    }
  });
  ws.on('close', () => {
    if (ws.ctx) {
      if (ws.ctx.spectator) ws.ctx.room.leaveSpectator(ws);
      else ws.ctx.room.disconnect(ws);
    }
    ws.ctx = null;
  });
  ws.on('error', () => { });
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);

if (require.main === module) {
  server.listen(PORT, () => console.log(`麻將伺服器啟動： http://localhost:${PORT}`));
  // 關閉伺服器前把計分板寫入檔案
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { Stats.flush(); process.exit(0); });
}
module.exports = { server, Room };
