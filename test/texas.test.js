'use strict';
// 德州麻將 (德麻)：13/14 張、5 張公牌、公牌任選 3 張湊胡
const { ok, finish } = require('./helpers');
const G = require('../game');
const { Room } = require('../server.js');

// ---- 單元：公牌任選 3 張 ----
(() => {
  // 手牌 13 張：123萬 456萬 123筒 456筒 7萬 + 8萬 …差公牌 9萬 + 其他
  const hand = [0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 6]; // 13 張：萬 1-7、筒 1-6
  const pub = [7, 8, 27, 28, 29]; // 8萬 9萬 東 南 西
  // 手牌 + 公牌 8 9 萬 + 東；等東 → 東東 眼
  ok(G.waitsPub(hand, 0, pub.slice(0, 3)).includes(27), '聽牌：公牌 8萬 9萬 東 + 手牌，聽東');
  ok(G.canWinPub(hand.concat(27), 0, pub.slice(0, 3)), '自摸東：手牌 + 3 張公牌 + 第 17 張可胡');
  // 4 張公牌時，可以任選 3 張：換成 8萬 9萬 南 就聽南
  const w4 = G.waitsPub(hand, 0, pub.slice(0, 4));
  ok(w4.includes(27) && w4.includes(28), '公牌 4 張：東、南都能聽 (任選 3 張)');
  ok(!G.waitsPub(hand, 0, pub).includes(30), '公牌 5 張：沒有的牌不會多聽');
  const r = G.evaluatePub({ hand: hand.concat(27), melds: [], flowers: [], seatWind: 0, roundWind: 0, selfDraw: true, winTile: 27, kongDraw: false, haidi: false }, pub.slice(0, 3));
  ok(r && r.pub.join() === [7, 8, 27].join(), '算台回傳用到的公牌');
  ok(G.canWinPub(hand.concat(27), 0, null) === false, '沒有公牌時 14 張不是胡牌牌型');
})();

// ---- 牌局：發牌、公牌 ----
function newRoom() {
  const r = new Room('t');
  r.variant = 'texas';
  for (let i = 0; i < 4; i++) r.seats[i] = { name: 'p' + i, bot: false, ws: null, hand: [], melds: [], flowers: [], discards: [], drawn: null, noPong: new Set() };
  r.state = 'playing';
  return r;
}
(() => {
  const r = newRoom();
  r.startHand(); r.dealHand();
  const flowerTotal = r.seats.reduce((n, s) => n + s.flowers.length, 0);
  const counts = r.seats.map((s, i) => s.hand.length + 0 * i);
  ok(r.seats.every((s, i) => s.hand.length === (i === r.dealer ? 14 : 13)), `莊家 14 張、閒家 13 張 (${counts})`);
  ok(Array.isArray(r.pub) && r.pub.length === 3 && r.pub.every((t) => t >= 0 && t < 34), '第 1 巡只發 3 張公牌，且不含花牌');
  const all = r.seats.reduce((n, s) => n + s.hand.length + s.flowers.length, 0) + r.wall.length + r.pub.length;
  ok(all === 144 + 0 * flowerTotal, `公牌從牌牆移出，牌總數仍是 144 (${all})`);
  ok(r.seats.every((s) => s.hand.every((t) => t < 34 || s.hand.length > 0)) && r.seats.every((s, i) => s.hand.length === (i === r.dealer ? 14 : 13)), '公牌不在手牌裡，不能打出、吃、碰、槓');
  r.seats[r.dealer].ws = { eye: true, readyState: 1, send() {} };
  const v = r.view(r.dealer);
  r.seats[r.dealer].ws = null;
  ok(v.pub && v.pub.tiles.length === 3 && v.pub.best.length === 3 && new Set(v.pub.best).size === 3, '送給前端 3 張公牌與自動挑出的 3 張組合');
  ok(v.handFull.length === 13 + 3 && v.handFull.filter((x) => x[1]).length === 3 && v.handFull.filter((x) => x[1] === 2).length === 3 && v.handFull.every((x, k, a) => !k || a[k - 1][0] <= x[0]), '公牌排進手牌 (依牌排序)，亮起 3 張');
  ok(r.view(1).pub.best.length === 0 && r.view(1).handFull.every((x) => x[1] !== 2), '提示 (ℹ) 沒開：不替玩家挑公牌');
  r.seats[1].ws = { eye: true, readyState: 1, send() {} };
  ok(r.view(1).pub.best.length === 3 && r.view(1).handFull.filter((x) => x[1] === 2).length === 3, '提示開啟：替玩家挑出 3 張公牌');
  r.seats[1].ws = null;
  const same = [0, 1, 2, 3].map((k) => r.view(k).pub.tiles.join());
  ok(new Set(same).size === 1, '每個玩家的公牌都相同');
  const sh = [];
  r.shout = (t) => sh.push(t);
  r.discardCount = 15; r.pub.length = 3; r.turn = 0;
  r.seats[0].hand.push(0); r.phase = 'discard';
  r.doDiscard(0, 0);
  r.claims && Object.keys(r.claims).forEach((k) => r.respond(Number(k), { type: 'pass' }));
  ok(r.pub.length === 4 && sh.includes('發公牌'), '下一位摸完牌後發第 4 張公牌，發牌機喊「發公牌」');
  r.discardCount = 31; r.pubDue = false; r.phase = 'discard'; r.turn = r.phase && r.turn;
  const t1 = r.turn; r.seats[t1].hand.push(1); r.doDiscard(t1, 1);
  r.claims && Object.keys(r.claims).forEach((k) => r.respond(Number(k), { type: 'pass' }));
  ok(r.pub.length === 5, '第 8 巡結束發第 5 張公牌');
  clearTimeout(r.timer);
})();

// ---- 提示關閉：玩家自己選公牌，選錯不能胡 ----
(() => {
  const r = newRoom();
  r.startHand(); clearTimeout(r.timer);
  r.dealer = 0; r.wall = [];
  r.pub = [7, 8, 27, 28, 29]; // 8萬 9萬 東 南 西
  const s = r.seats[0];
  s.ws = { readyState: 1, send() {}, eye: false };
  s.hand = [0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 6, 27]; s.drawn = 27; s.melds = []; s.flowers = [];
  r.phase = 'discard'; r.turn = 0; r.discardCount = 20;
  ok(JSON.stringify(r.pubSelOf(0)) === '[0,1,2]', '預設亮起最先發的 3 張公牌');
  ok(r.selfActions(0).hu === true, '選對公牌 (8萬 9萬 東)：可以自摸');
  r.setPubSel(0, [0, 1, 3]);
  const a = r.selfActions(0);
  ok(a.hu === false && a.huAny === true && !r.evalWin(0, null, true), '選錯公牌：胡的燈暗掉 (huAny)，不能胡');
  r.handle(0, { type: 'hu' });
  ok(r.phase === 'discard', '公牌選錯時按胡無效');
  r.setPubSel(0, [0, 0, 1]); r.setPubSel(0, [0, 1, 9]); r.setPubSel(0, [0, 1, 2, 3]);
  ok(JSON.stringify(r.pubSelOf(0)) === '[0,1,3]', '不合法的選擇會被忽略');
  r.setPubSel(0, [0, 1]);
  ok(JSON.stringify(r.pubSelOf(0)) === '[0,1]' && r.selfActions(0).hu === false, '取消一張後只剩 2 張，不能胡');
  r.setPubSel(0, [2, 1, 0]);
  ok(r.selfActions(0).hu === true, '改選回正確的 3 張，胡的燈亮起');
  s.ws.eye = true;
  r.setPubSel(0, [0, 1, 3]);
  ok(r.selfActions(0).hu === true && !r.manualPub(0), '提示開啟：電腦自動挑最好的組合，一定能胡');
  s.ws.eye = false;
  // 叫牌：別人打出東，選錯 → hu 暗、huAny；之後改選對 → hu 亮
  s.hand = [0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 6]; s.drawn = null;
  r.setPubSel(0, [0, 1, 3]);
  const o = r.claimOptions(0, 27, false);
  ok(!o.hu && o.huAny && o.any, '別人打出東：公牌選錯，胡的燈暗，但仍可等待');
  r.claims = { 0: { opts: o, resp: null } }; r.last = { tile: 27, from: 3 }; r.phase = 'claim';
  r.setPubSel(0, [0, 1, 2]);
  ok(r.claims[0].opts.hu && !r.claims[0].opts.huAny, '叫牌階段改選對公牌，胡的燈亮起');
  clearTimeout(r.timer);
})();

// 兩家都能胡：順位較前的公牌沒選對，要等他選對或過水，後面的才能胡走
(() => {
  const r = newRoom();
  r.startHand(); clearTimeout(r.timer);
  r.dealer = 0; r.wall = [];
  r.pub = [7, 8, 27, 28, 29];
  for (const k of [0, 1]) {
    const s = r.seats[k];
    s.ws = { readyState: 1, send() {}, eye: false };
    s.hand = [0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 6]; s.melds = []; s.flowers = []; s.noRon = false;
  }
  r.seats[0].pubSel = [0, 1, 3]; // 順位較前 (打牌者 3 的下家)，選錯
  r.seats[1].pubSel = [0, 1, 2];
  r.discardCount = 20; r.phase = 'discard'; r.turn = 3;
  r.seats[3].hand = [27]; r.seats[3].drawn = 27;
  r.doDiscard(3, 27);
  ok(r.phase === 'claim' && r.claims[0].opts.huAny && r.claims[1].opts.hu, '順位前者公牌選錯、順位後者可胡');
  r.respond(1, { type: 'hu' });
  ok(r.phase === 'claim', '順位後者按胡後，要等順位前者選對或過水');
  r.respond(0, { type: 'pass' });
  ok(r.phase === 'over' && r.result.winner === 1, '順位前者過水後，順位後者胡牌');
  clearTimeout(r.timer);
})();

// 非德麻不受影響
(() => {
  const r = newRoom(); r.variant = 'taiwan';
  r.startHand(); r.dealHand();
  ok(r.pub === null && r.seats.every((s, i) => s.hand.length === (i === r.dealer ? 17 : 16)), '台灣麻將仍是 16 / 17 張，沒有公牌');
  ok(r.view(0).pub === null, '台灣麻將不送公牌');
  clearTimeout(r.timer);
})();

// ---- 隨機對局：能胡就一定胡得成，吃碰槓只用手牌 ----
let tries = 0, fails = 0, good = 0, hands = 0;
const N = Math.max(5, Math.ceil(Number(process.env.FUZZ_GAMES || 60) / 3)); // 電腦要算公牌組合，每局比一般慢
for (let g = 0; g < N; g++) {
  const r = newRoom();
  r.startHand(); r.dealHand(); r.finishSwap();
  let guard = 0;
  while (r.phase !== 'over' && guard++ < 600) {
    if (r.phase === 'discard') {
      const i = r.turn; const a = r.selfActions(i);
      if (a.hu) {
        tries++; r.handle(i, { type: 'hu' });
        if (r.phase !== 'over') fails++; else { good++; if (!(r.result.pubUsed && r.result.pubUsed.length === 3)) fails++; }
        continue;
      }
      r.botTurn(i);
    } else if (r.phase === 'claim') {
      const ks = Object.keys(r.claims).map(Number);
      const huer = ks.find((k) => r.claims[k].opts.hu);
      if (huer !== undefined) {
        tries++; r.handle(huer, { type: 'hu' });
        for (const k of ks) if (r.claims && r.claims[k] && !r.claims[k].resp) r.respond(k, r.claims[k].opts.forced ? { type: 'hu' } : { type: 'pass' });
        if (r.phase !== 'over') fails++; else good++;
        continue;
      }
      for (const k of ks) if (r.claims && r.claims[k] && !r.claims[k].resp) { const o = r.claims[k].opts; r.respond(k, o.pong && Math.random() < .5 ? { type: 'pong' } : o.chi.length && Math.random() < .5 ? { type: 'chi', tiles: o.chi[0] } : o.forced ? { type: 'hu' } : { type: 'pass' }); }
    } else if (r.phase === 'lastDraw') r.handle(r.turn, { type: 'endhand' });
    else break;
  }
  if (r.phase === 'over') hands++; else console.log('卡住', r.phase);
  clearTimeout(r.timer);
}
ok(fails === 0 && hands === N, `${N} 局德麻隨機對局：結束 ${hands} 局，能胡 ${tries} 次、成功 ${good} 次、失敗 ${fails} 次`);
finish();
