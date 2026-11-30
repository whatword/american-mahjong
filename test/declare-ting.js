'use strict';
// 聽 & 眼牌：
// 1. 按聽打出聽牌後進入「聽」狀態（不自動摸打、不進入觀察者模式、不加台）
// 2. 已按聽且摸牌未胡時，可點選「眼」進入「眼牌」狀態（自動摸打、只能胡、不可過水、可看他人手牌、眼牌 +1 台、眼牌放槍 +1 台）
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
s.bot = false; s.ws = { readyState: 1, send() {} };
s.hand = [0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 27, 30, 30, 3, 4, 33]; s.drawn = 33;
const a = r.selfActions(0);
ok(a.ting.join() === '33', '只有打白板後會聽牌 → ' + a.ting);
r.handle(0, { type: 'discard', tile: 27, ting: true });
ok(!s.ting && s.hand.includes(27), '打出後沒聽牌的牌不能宣告聽');

const says = [];
const origSay = r.say.bind(r);
r.say = (i, kind, tile, text, fx) => { says.push({ i, kind, tile }); origSay(i, kind, tile, text, fx); };

r.handle(0, { type: 'discard', tile: 33, ting: true });
ok(s.ting === true && !s.yan, '宣告聽成功（尚未眼牌）');
ok(r.view(1).seats[0].ting === false, '其他人看不到我已按聽');
ok(says.filter((x) => x.kind !== 'flower').pop().kind === 'discard', '宣告聽牌不喊聽牌特效');
ok(!r.isAuto(0), '聽牌後尚未眼牌，不會自動摸打');
s.viewSeat = 2;
ok(r.viewForPlayer(0).you === 0 && !r.viewForPlayer(0).tingViewer, '聽牌後尚未眼牌，不能切換觀察者視角');
s.viewSeat = null;

// 輪到自己摸一張非胡牌 (ex: 12 四筒)
r.turn = 0; r.phase = 'discard';
s.hand.push(12); s.drawn = 12;
const a2 = r.selfActions(0);
ok(a2.yan === true && !a2.hu, '已按聽且摸牌未胡時，可點選「眼」');

// 聽牌狀態時，不能打出會破壞聽牌的牌
r.handle(0, { type: 'discard', tile: 27 });
ok(s.ting === true && s.hand.includes(27), '聽牌狀態不能打出會破壞聽牌的牌');

// 可以取消聽牌，取消後即可自由打牌，也能重新按聽
r.handle(0, { type: 'cancelTing' });
ok(s.ting === false, '取消聽牌成功');
ok(r.selfActions(0).yan === false, '取消聽牌後不顯示眼');
r.handle(0, { type: 'discard', tile: 12, ting: true });
ok(s.ting === true, '取消後可重新宣告聽牌');
r.turn = 0; r.phase = 'discard';
s.hand.push(12); s.drawn = 12;

// 點選眼後選牌打：打出會破壞聽牌的牌不能眼牌；選出能聽的牌才進入眼牌並喊牌「眼牌！」
r.handle(0, { type: 'yan', tile: 27 });
ok(!s.yan && s.hand.includes(27), '打出後沒聽牌的牌不能眼牌');
r.handle(0, { type: 'yan', tile: 12 });
ok(s.yan === true, '宣告眼牌成功');
const lastSay = says.filter((x) => x.kind !== 'flower').pop(); // 下一家補花也會喊「花」，不算
ok(lastSay.kind === 'yan' && lastSay.tile === 12, '眼牌時喊牌為 yan（眼牌！）');
ok(r.view(1).seats[0].yan === true, '其他人看得到我已眼牌');
ok(!r.viewForPlayer(0).spectating && r.viewForPlayer(0).you === 0, '預設看自己的牌');
s.viewSeat = 2;
const vv = r.viewForPlayer(0);
ok(vv.spectating && vv.tingViewer && vv.you === 2 && vv.hand.length > 0 && !vv.actions, '眼牌後可像觀戰者切換視角看他人手牌');
ok(r.viewForPlayer(2).watchedBy.includes(s.name), '被觀察的玩家會收到誰正在觀看其手牌的資訊');
s.viewSeat = null;
r.seats[1].viewSeat = 2;
ok(r.viewForPlayer(1).you === 1, '未眼牌的人不能切換視角');
ok(r.isAuto(0), '眼牌後自動摸打');

// 放槍牌：不能過水，必須胡
r.phase = 'discard'; r.turn = 3; r.last = { tile: 2, from: 3 };
const o = r.claimOptions(0, 2, false);
ok(o.hu && o.forced && !o.pong && !o.chi.length, '眼牌後能胡就必須胡，不能吃碰槓');
const o2 = r.claimOptions(0, 3, false);
ok(!o2.any, '不能胡的牌不會有任何選項');

// 眼牌放槍 -1 台 (對手胡自己打出的牌，多扣一台)
const rDealIn = mk();
rDealIn.seats[0].yan = true;
rDealIn.seats[1].hand = [0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 27, 30, 30, 3, 4];
const winEval = rDealIn.evalWin(1, 2, false);
rDealIn.endHand({ winner: 1, from: 0, tile: 2, r: winEval, selfDraw: false });
ok(rDealIn.result.items.some((x) => x.name.startsWith('眼牌放槍') && x.tai === 1), '眼牌放槍多扣 1 台');

// 自摸自動胡 + 眼牌 +1 台
r.turn = 0; r.phase = 'discard'; s.hand = [0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 27, 30, 30, 3, 4, 2]; s.drawn = 2;
r.handle(0, { type: 'discard', tile: 3 });
ok(r.phase === 'discard', '眼牌中不能打手牌 (只能打摸進的牌/自摸必須胡)');
r.botTurn(0);
ok(r.phase === 'over' && r.result && r.result.winner === 0 && r.result.selfDraw, '自摸時自動胡牌');
ok(r.result.items.some((x) => x.name === '眼牌' && x.tai === 1), '宣告眼牌 +1 台');

// MIGI：自動摸打，不另加眼牌台
const r2 = mk();
r2.seats[0].migi = true;
ok(r2.isAuto(0), 'MIGI 後自動摸打');
const w = r2.seats[0];
w.hand = [0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 27, 30, 30, 3, 4, 2]; w.drawn = 2;
ok(r2.evalWin(0, null, true).items.every((x) => x.name !== '眼牌' && x.name !== '聽牌'), 'MIGI 不加眼牌／聽牌台');

// 電腦：進張足夠時可宣告聽牌，但不可選擇眼牌
const r3 = mk();
r3.discardCount = 8; // 超過 MIGI 時機
const b = r3.seats[0];
b.hand = [0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 27, 30, 30, 3, 4, 33]; b.drawn = 33;
r3.botTurn(0);
ok(b.ting === true && !b.yan, '電腦進張足夠時可宣告聽牌');
r3.turn = 0; r3.phase = 'discard';
b.hand.push(12); b.drawn = 12;
r3.botTurn(0);
ok(b.yan === false, '電腦不可選擇眼牌');
r3.handle(0, { type: 'yan' });
ok(b.yan === false, '電腦即使送出 yan 指令也不會進入眼牌');
// 不用等下一輪摸牌：尚未進入 s.ting 時也可直接宣告眼牌
const rDirect = mk();
rDirect.seats[0].bot = false; rDirect.seats[0].ws = { readyState: 1, send() {} };
rDirect.seats[0].hand = [0, 1, 2, 9, 10, 11, 18, 19, 20, 27, 27, 27, 30, 30, 3, 4, 33];
rDirect.seats[0].drawn = 33;
rDirect.handle(0, { type: 'yan', tile: 33 });
ok(rDirect.seats[0].ting && rDirect.seats[0].yan && !rDirect.seats[0].hand.includes(33), '同巡選聽後可直接選眼牌打出');

finish();
