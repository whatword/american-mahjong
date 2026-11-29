'use strict';
// 聽：宣告後自動摸打、只能胡、不可過水、可看他人手牌
const { ok, finish } = require('./helpers');
const { Room } = require('../server.js');
function mk() {
  const r = new Room('x');
  for (let i = 0; i < 4; i++) r.seats[i] = { name: 'p' + i, bot: true, hand: [], melds: [], flowers: [], discards: [] };
  r.state = 'playing'; r.dealer = 0; r.startHand(); r.dealHand(); r.finishSwap(); clearTimeout(r.timer);
  for (const s of r.seats) { s.melds = []; s.discards = []; s.noRon = false; }
  r.turn = 0; r.phase = 'discard'; return r;
}
const r = mk();
const s = r.seats[0];
s.hand = [0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 27, 30, 30, 3, 4, 33]; s.drawn = 33;
const a = r.selfActions(0);
ok(a.ting.join() === '33', '只有打白板後會聽牌 → ' + a.ting);
r.handle(0, { type: 'discard', tile: 27, ting: true });
ok(!s.ting && s.hand.includes(27), '打出後沒聽牌的牌不能宣告聽');
r.handle(0, { type: 'discard', tile: 33, ting: true });
ok(s.ting === true, '宣告聽成功');
ok(r.view(1).seats[0].ting === true, '其他人看得到我已聽牌');
ok(!r.viewForPlayer(0).spectating && r.viewForPlayer(0).you === 0, '預設看自己的牌');
s.viewSeat = 2;
const vv = r.viewForPlayer(0);
ok(vv.spectating && vv.tingViewer && vv.you === 2 && vv.hand.length > 0 && !vv.actions, '聽牌後可像觀戰者切換視角看他人手牌');
s.viewSeat = null;
r.seats[1].viewSeat = 2;
ok(r.viewForPlayer(1).you === 1, '未聽牌的人不能切換視角');
ok(r.isAuto(0), '聽牌後自動摸打');
// 放槍牌：不能過水，必須胡
r.phase = 'discard'; r.turn = 3; r.last = { tile: 2, from: 3 };
const o = r.claimOptions(0, 2, false);
ok(o.hu && o.forced && !o.pong && !o.chi.length, '能胡就必須胡，不能吃碰槓');
const o2 = r.claimOptions(0, 3, false);
ok(!o2.any, '不能胡的牌不會有任何選項');
// 自摸自動胡
r.turn = 0; r.phase = 'discard'; s.hand = [0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 27, 30, 30, 3, 4, 2]; s.drawn = 2;
r.handle(0, { type: 'discard', tile: 3 });
ok(r.phase === 'discard', '聽牌中不能打手牌 (只能打摸進的牌/自摸必須胡)');
r.botTurn(0);
ok(r.phase === 'over' && r.result && r.result.winner === 0 && r.result.selfDraw, '自摸時自動胡牌');
ok(r.result.items.some((x) => x.name === '聽牌' && x.tai === 1), '宣告聽牌 +1 台');
// MIGI：自動摸打，不另加聽牌台
const r2 = mk();
r2.seats[0].migi = true;
ok(r2.isAuto(0), 'MIGI 後自動摸打');
const w = r2.seats[0];
w.hand = [0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 27, 30, 30, 3, 4, 2]; w.drawn = 2;
ok(r2.evalWin(0, null, true).items.every((x) => x.name !== '聽牌'), 'MIGI 不加聽牌台');
// 電腦：進張夠多會自己宣告聽
const r3 = mk();
r3.discardCount = 8; // 超過 MIGI 時機
const b = r3.seats[0];
b.hand = [0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 27, 30, 30, 3, 4, 33]; b.drawn = 33;
r3.botTurn(0);
ok(b.ting === true, '電腦進張足夠時宣告聽牌');
finish();
