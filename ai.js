'use strict';
// 電腦 AI：依「向聽數」與「進張數」(有效牌剩餘張數) 做取捨
// 向聽數：還差幾張可以聽牌 (0 = 聽牌, -1 = 胡牌)
// 進張數：打出某張後，牌桌上尚未現身、能讓向聽數下降的牌總張數
const G = require('./game');

// 一般型向聽數。c: 34 格計數 (會暫時修改但結束時還原)，need: 還需要的面子數 (5 - 副露數)
function shanten(c, need) {
  let best = 2 * need;
  const dfs = (i, m, t, p) => {
    while (i < 34 && c[i] === 0) i++;
    if (i >= 34) {
      const tt = Math.min(t, need - m);
      const s = 2 * (need - m) - tt - p;
      if (s < best) best = s;
      return;
    }
    // 剪枝：剩下的牌全部變成面子也不會更好
    if (2 * (need - m) - Math.min(t, need - m) - p - 2 * Math.floor(remaining(c, i) / 3) >= best + 2) return;
    const seqOk = i < 27 && i % 9 <= 6;
    if (c[i] >= 3) { c[i] -= 3; dfs(i, m + 1, t, p); c[i] += 3; }
    if (seqOk && c[i + 1] && c[i + 2]) { c[i]--; c[i + 1]--; c[i + 2]--; dfs(i, m + 1, t, p); c[i]++; c[i + 1]++; c[i + 2]++; }
    if (c[i] >= 2) {
      c[i] -= 2;
      if (!p) dfs(i, m, t, 1);
      if (m + t < need) dfs(i, m, t + 1, p);
      c[i] += 2;
    }
    if (m + t < need && i < 27) {
      if (i % 9 <= 7 && c[i + 1]) { c[i]--; c[i + 1]--; dfs(i, m, t + 1, p); c[i]++; c[i + 1]++; }
      if (i % 9 <= 6 && c[i + 2]) { c[i]--; c[i + 2]--; dfs(i, m, t + 1, p); c[i]++; c[i + 2]++; }
    }
    c[i]--; dfs(i, m, t, p); c[i]++; // 當作孤張
  };
  dfs(0, 0, 0, 0);
  return best;
}

function remaining(c, from) {
  let n = 0;
  for (let k = from; k < 34; k++) n += c[k];
  return n;
}

// 嚦咕嚦咕 (7 對 + 1 刻，門清 17 張) 向聽數
function pairsShanten(c) {
  let pairs = 0, tri = 0;
  for (let t = 0; t < 34; t++) {
    if (c[t] >= 3) tri++;
    if (c[t] >= 2) pairs++;
  }
  // 需要 8 組：7 對 + 1 刻 (刻子同時算一組對子)。胡牌 = 8 組含刻子 → -1
  return 8 - Math.min(pairs, 8) - (tri > 0 ? 1 : 0);
}

// 德麻：目前已翻開的公牌 (由下方的包裝函式依 room 設定)。向聽數取「公牌任選 3 張」中最好的
let PUB = null;
const waitsX = (hand, mc) => G.waitsPub(hand, mc, PUB);
const canWinX = (hand, mc) => G.canWinPub(hand, mc, PUB);

function handShanten(hand, meldCount) {
  if (PUB && PUB.length >= 3) {
    let best = Infinity;
    for (const combo of G.pubCombos(PUB)) best = Math.min(best, plainShanten(hand.concat(combo), meldCount));
    return best;
  }
  return plainShanten(hand, meldCount);
}
function plainShanten(hand, meldCount) {
  const c = G.counts(hand);
  const need = 5 - meldCount;
  let s = shanten(c, need);
  if (meldCount === 0) s = Math.min(s, pairsShanten(c));
  return s;
}

// 牌桌上尚未現身的張數 (以這位玩家看得到的資訊計算)
function unseenCounts(room, seat) {
  const u = new Array(34).fill(4);
  const see = (t) => { if (t != null && t < 34) u[t]--; };
  room.seats[seat].hand.forEach(see);
  if (room.pubOpen) (room.pubOpen() || []).forEach(see); // 已翻開的公牌大家都看得到
  for (let p = 0; p < 4; p++) {
    const s = room.seats[p];
    s.discards.forEach(see);
    for (const m of s.melds) {
      if (m.type === 'angang' && p !== seat) continue; // 別人的暗槓看不到
      m.tiles.forEach(see);
    }
  }
  return u.map((n) => Math.max(0, n));
}

// 打出 discard 後的向聽數與進張數
function evalDiscard(hand, meldCount, discard, unseen) {
  const after = hand.slice();
  after.splice(after.indexOf(discard), 1);
  const sh = handShanten(after, meldCount);
  let uk = 0;
  for (let x = 0; x < 34; x++) {
    if (!unseen[x]) continue;
    after.push(x);
    if (handShanten(after, meldCount) < sh) uk += unseen[x];
    after.pop();
  }
  return { sh, uk };
}

// 同分時的取捨：孤立字牌、么九先打；有價值的字牌 (三元、圈風、門風) 晚一點打；別人打過的牌較安全
function tieBreak(room, seat, t) {
  let v = 0;
  if (t >= 27) {
    const seatWind = (seat - room.dealer + 4) % 4;
    const valuable = t >= 31 || t === 27 + room.round || t === 27 + seatWind;
    v += valuable ? -0.5 : 1;
  } else {
    const r = t % 9;
    if (r === 0 || r === 8) v += 0.6;
    else if (r === 1 || r === 7) v += 0.3;
  }
  // 安全度：其他家已打出過同一張
  for (let p = 0; p < 4; p++) if (p !== seat && room.seats[p].discards.includes(t)) v += 0.4;
  return v;
}

// ---------- 防守 ----------
// 只使用公開資訊：MIGI 宣告、副露、牌河、出牌順序、剩餘牌數

// 對手聽牌的威脅度 (0~1)
function threatOf(room, me, p) {
  const s = room.seats[p];
  if (s.migi || s.ting || s.yan) return 1; // 宣告 MIGI／聽／眼牌 = 確定聽牌
  const open = s.melds.filter((m) => m.type !== 'angang').length;
  let t = [0, 0.15, 0.4, 0.7, 0.9, 1][Math.min(open, 5)];
  const left = room.wall ? room.wall.length - 16 : 99;
  if (left < 30) t += 0.2;
  if (left < 15) t += 0.2;
  if (s.discards.length >= 10) t += 0.15;
  return Math.min(1, t);
}

// 對手 p 已「放過」的牌：p 上次打牌之後，其他家打出、p 沒有胡的牌
function passedBy(room, p) {
  const log = room.discardLog || [];
  const res = new Set();
  for (let k = log.length - 1; k >= 0; k--) {
    if (log[k].seat === p) break;
    res.add(log[k].tile);
  }
  return res;
}

// 對手 p 若在聽牌，打出 t 放槍的危險度 (0~1)
function dangerFor(room, p, t, unseen) {
  const s = room.seats[p];
  if (passedBy(room, p).has(t)) return 0.05; // 剛放過同一張，幾乎安全
  let d;
  if (t >= 27) {
    // 字牌只能單吊或對碰：看不到的張數越少越安全
    d = [0, 0.25, 0.6, 0.8, 0.8][unseen[t]];
  } else {
    const r = t % 9;
    d = r === 0 || r === 8 ? 0.6 : r === 1 || r === 7 ? 0.8 : 1;
    // 附近的牌都已現身 4 張，能組成的聽牌形就少
    const near = [t - 2, t - 1, t + 1, t + 2].filter((x) => x >= 0 && x < 27 && Math.floor(x / 9) === Math.floor(t / 9));
    const dead = near.filter((x) => unseen[x] === 0).length;
    d *= 1 - 0.15 * dead;
  }
  // 自己打過的牌 (台灣規則沒有振聽，仍有風險，但通常已不需要這張)
  if (s.discards.includes(t)) d *= 0.35;
  // 副露全是同一門 (做清一色/混一色)：該門危險、其他門安全
  const suits = new Set(s.melds.filter((m) => m.type !== 'angang').map((m) => G.suitOf(m.tiles[0])).filter((x) => x !== 3));
  if (s.melds.length >= 2 && suits.size === 1) {
    const [suit] = suits;
    if (G.suitOf(t) === suit) d *= 1.4;
    else if (t < 27) d *= 0.3;
  }
  return Math.min(1, d);
}

// 打出 t 的總危險度 = Σ 威脅度 × 危險度
function dangerOf(room, me, t, unseen, threats) {
  let sum = 0;
  for (let p = 0; p < 4; p++) {
    if (p === me || !threats[p]) continue;
    sum += threats[p] * dangerFor(room, p, t, unseen);
  }
  return sum;
}

function threatsFor(room, me) {
  return [0, 1, 2, 3].map((p) => (p === me ? 0 : threatOf(room, me, p)));
}

// 防守權重：自己離聽牌越遠、越該棄胡；已聽牌就只避開非常危險的牌
const DEF = {
  trigger: Number(process.env.AI_DEF_TRIGGER ?? 0.9), // 最大威脅度達此值才開始防守
  w2: Number(process.env.AI_DEF_W2 ?? 2500), // 二向聽以上
  w1: Number(process.env.AI_DEF_W1 ?? 1000), // 一向聽
  w0: Number(process.env.AI_DEF_W0 ?? 100), // 已聽牌
};
function defenseWeight(sh) {
  return sh >= 2 ? DEF.w2 : sh === 1 ? DEF.w1 : DEF.w0;
}

// 選出最佳捨牌：進攻分數 (向聽、進張) − 防守權重 × 危險度
function chooseDiscard(room, seat, candidates) {
  const s = room.seats[seat];
  const unseen = unseenCounts(room, seat);
  const tiles = candidates || [...new Set(s.hand)];
  const threats = threatsFor(room, seat);
  const maxThreat = Math.max(...threats);
  const evals = tiles.map((t) => ({ tile: t, ...evalDiscard(s.hand, s.melds.length, t, unseen) }));
  const bestSh = Math.min(...evals.map((e) => e.sh));
  const w = maxThreat >= DEF.trigger ? defenseWeight(bestSh) : 0;
  let best = null;
  for (const e of evals) {
    const danger = w ? dangerOf(room, seat, e.tile, unseen, threats) : 0;
    const score = -e.sh * 1000 + e.uk * 10 + tieBreak(room, seat, e.tile) - w * danger;
    if (!best || score > best.score) best = { ...e, score, danger, defending: w > 0 };
  }
  return best;
}

// 對手已聽的牌 (只看 16 張待出牌狀態) 一律避開；進張數只算牌牆裡真的還沒摸的牌
function opponentWaits(room, seat) {
  const res = {};
  for (let p = 0; p < 4; p++) {
    const o = room.seats[p];
    if (p === seat || !o || !o.hand || o.hand.length % 3 !== 1 || o.hand.some(G.isFlower)) continue;
    const w = waitsX(o.hand, o.melds.length);
    if (w.length) res[p] = w;
  }
  return res;
}
// 牌牆裡還沒摸的牌 (不含海底保留牌) 各有幾張
function liveCounts(room) {
  const live = new Array(34).fill(0);
  for (const t of room.wall.slice(0, Math.max(0, room.wall.length - 16))) if (t < 34) live[t]++;
  return live;
}
// 台數：hand 不含胡的那張 w
function winTai(room, seat, hand, melds, w, selfDraw) {
  const s = room.seats[seat];
  const r = G.evaluatePub({
    hand: [...hand, w], melds, flowers: s.flowers,
    seatWind: (seat - room.dealer + 4) % 4, roundWind: room.round,
    selfDraw, winTile: w, kongDraw: false, haidi: false, migi: s.migi, yan: s.yan,
  }, PUB);
  return r ? r.tai : 0;
}
// 還沒聽牌時的台數潛力 (粗估)：清一色／混一色、三元牌／風牌的刻子或對子、門清
function potentialTai(room, seat, hand, melds) {
  const c = new Array(34).fill(0);
  let n = 0;
  for (const t of hand) { c[t]++; n++; }
  for (const m of melds) for (const t of m.tiles) { c[t]++; n++; }
  if (!n) return 0;
  const suit = [0, 0, 0];
  let honors = 0;
  for (let t = 0; t < 34; t++) { if (t < 27) suit[Math.floor(t / 9)] += c[t]; else honors += c[t]; }
  const best = Math.max(...suit);
  let tai = 0;
  const share = (best + honors) / n;
  const full = honors === n ? 16 : honors > 0 ? 4 : 8;
  if (share === 1) tai += full;
  else if (share >= 0.85) tai += full * 0.5;
  const seatWind = (seat - room.dealer + 4) % 4;
  for (const v of [31, 32, 33, 27 + room.round, 27 + seatWind]) {
    if (c[v] >= 3) tai += 1;
    else if (c[v] === 2) tai += 0.4;
  }
  if (melds.every((m) => m.type === 'angang')) tai += 1;
  return tai;
}
const TAI_W = 10; // 聽牌時每張胡牌 × 台數 × TAI_W；沒聽牌時潛力台數 × 25
// 打完牌 (等摸牌) 的手牌：台數加成。聽牌 = 每個胡牌的剩餘張數 × 台數；沒聽牌 = 台數潛力
function taiBonus(room, seat, hand, melds, sh, live) {
  if (sh === 0) {
    let sum = 0;
    for (const w of waitsX(hand, melds.length)) {
      if (!live[w]) continue;
      const tai = (winTai(room, seat, hand, melds, w, false) + winTai(room, seat, hand, melds, w, true)) / 2;
      sum += live[w] * tai * TAI_W;
    }
    return sum;
  }
  return 25 * potentialTai(room, seat, hand, melds);
}
// 有人打出 t：誰會吃碰？(用電腦對手自己的判斷，碰比吃優先)
// from: 打牌的人，drawer: 我 (要算我下次摸牌前牌牆被摸走幾張)，skip: 不會叫牌的人 (自己選擇過)
// inPool: t 已經在牌河裡 (叫牌階段)；否則暫時放進去，AI 的判斷才會和真的一樣
// 沒人吃碰：打牌者下家開始每人摸一張；有人吃碰：吃碰的人不摸，他的下家開始摸。
// between = 我摸牌之前會摸牌的人
function predictClaim(room, from, t, drawer = from, opts = {}) {
  const order = [1, 2, 3].map((k) => (from + k) % 4);
  let claimer = null;
  const pool = room.seats[from].discards, log = room.discardLog;
  if (!opts.inPool) { pool.push(t); if (log) log.push({ seat: from, tile: t }); }
  try {
    for (const p of order) {
      if (p === opts.skip) continue;
      const o = room.claimOptions(p, t, p === order[0]);
      if (o.hu || !o.any) continue;
      const r = decideClaim(room, p, o, t);
      if (r.type === 'pong' || r.type === 'kong') { claimer = p; break; }
      if (r.type === 'chi' && claimer === null) claimer = p;
    }
  } finally {
    if (!opts.inPool) { pool.pop(); if (log) log.pop(); }
  }
  const between = [];
  for (let p = ((claimer === null ? from : claimer) + 1) % 4; p !== drawer; p = (p + 1) % 4) between.push(p);
  return { claimer, between };
}
// 依牌牆順序預測：先由 between 的人各摸一張，接著輪到我摸；之後每輪 3 家 + 我
// 花牌：摸到花要從牌尾補，所以牌頭的順序不受影響
function predictDraws(room, between, nMine) {
  const wall = room.wall, live = Math.max(0, wall.length - 16);
  let f = 0, b = 0;
  const draw = () => {
    if (f >= live) return null;
    let x = wall[f++];
    while (x >= 34) {
      const i = wall.length - 1 - b++;
      if (i < live) return null;
      x = wall[i];
    }
    return x;
  };
  const firstDraws = {};
  for (const p of between) firstDraws[p] = draw();
  const mine = [];
  for (let k = 0; k < nMine; k++) {
    if (k > 0) for (let q = 0; q < 3; q++) draw();
    mine.push(draw());
  }
  return { firstDraws, mine };
}
// 抽到 x 後最好的打法：回傳打完的向聽數 (16 張，0 = 聽牌) 與打完的手牌；17 張已胡則 win
function afterDraw(hand, mc, x) {
  const h = hand.concat(x);
  if (handShanten(h, mc) === -1) return { win: true, sh: -1, hand: h };
  let best = null;
  for (const d of new Set(h)) {
    const r = h.slice();
    r.splice(r.indexOf(d), 1);
    const sh = handShanten(r, mc);
    if (!best || sh < best.sh) best = { sh, hand: r };
  }
  return best;
}
// 預測我接下來摸到的牌 (mine)，加減分：胡牌 (台數越大加越多)、向聽數、其他人先自摸
function lookaheadScore(room, seat, after, melds, pr, between, waits) {
  const mc = melds.length;
  let score = 0;
  for (const p of between) if (waits[p] && pr.firstDraws[p] != null && waits[p].includes(pr.firstDraws[p])) score -= 4000;
  if (pr.mine[0] == null) return score;
  const a1 = afterDraw(after, mc, pr.mine[0]);
  if (a1.win) return score + 20000 + 800 * winTai(room, seat, after, melds, pr.mine[0], true);
  score -= a1.sh * 800;
  if (pr.mine[1] != null) {
    const a2 = afterDraw(a1.hand, mc, pr.mine[1]);
    score += a2.win ? 8000 + 300 * winTai(room, seat, a1.hand, melds, pr.mine[1], true) : -a2.sh * 300;
  }
  return score;
}
// 從 hand (要打出一張) 選最佳捨牌。台數越大越好：聽牌時看每張胡牌的台數，沒聽牌看台數潛力
// nLook：預測往後摸幾張 (打牌推薦 2 張；叫牌比較時 1 張，因為吃碰拿到的那張已經算一張)
function omniDiscard(room, seat, hand, melds, tiles, live, waits, nLook = 2) {
  const mc = melds.length;
  let best = null;
  for (const t of tiles) {
    const e = evalDiscard(hand, mc, t, live);
    const rons = Object.values(waits).filter((w) => w.includes(t)).length;
    const after = hand.slice();
    after.splice(after.indexOf(t), 1);
    let score = -e.sh * 1000 + e.uk * 10 + tieBreak(room, seat, t) - 5000 * rons;
    if (!rons) {
      score += taiBonus(room, seat, after, melds, e.sh, live);
      const pc = predictClaim(room, seat, t);
      score += lookaheadScore(room, seat, after, melds, predictDraws(room, pc.between, nLook), pc.between, waits);
    }
    if (!best || score > best.score) best = { tile: t, ...e, score, rons };
  }
  return best;
}
function chooseDiscardOmni(room, seat, candidates) {
  const s = room.seats[seat];
  const live = liveCounts(room);
  const waits = opponentWaits(room, seat);
  const tiles = candidates || [...new Set(s.hand)];
  const best = omniDiscard(room, seat, s.hand, s.melds, tiles, live, waits);
  const danger = [], safe = [];
  if (Object.keys(waits).length) {
    for (const t of new Set(tiles)) (Object.values(waits).some((w) => w.includes(t)) ? danger : safe).push(t);
  }
  return { ...best, danger, safe };
}
// 別人打出牌時，自己能吃碰槓胡：推薦動作 (看得到對手手牌與牌牆)
// 比較「過」和每一種吃／碰／槓：叫牌後再打出最好的一張，算上台數、預測摸牌順序 (吃碰會讓摸牌順序改變)
function recommendClaim(room, seat, o, tile) {
  if (o.hu) return { type: 'hu' };
  const s = room.seats[seat], mc = s.melds.length;
  const live = liveCounts(room);
  const waits = opponentWaits(room, seat);
  const from = room.last.from;
  // 過和吃碰要用「拿到同樣張數的牌」來比：
  // 過 = 摸下一張牌 (預測) 打一張，再往後看 1 張；吃碰 = 拿這張牌打一張，再往後看 1 張
  // (之前「過」沒算下一張摸牌，吃碰等於多看一張牌，所以常常推薦吃碰)
  const pcs = predictClaim(room, from, tile, seat, { skip: seat, inPool: true });
  const pr = predictDraws(room, pcs.between, 2);
  let passScore, passSh;
  const uk = (h, sh) => { let n = 0; for (let x = 0; x < 34; x++) if (live[x] && handShanten([...h, x], mc) < sh) n += live[x]; return n; };
  let tsumoPen = 0;
  for (const p of pcs.between) if (waits[p] && pr.firstDraws[p] != null && waits[p].includes(pr.firstDraws[p])) tsumoPen -= 4000;
  if (pr.mine[0] == null) {
    passSh = handShanten(s.hand, mc);
    passScore = -passSh * 1000 + uk(s.hand, passSh) * 10 + taiBonus(room, seat, s.hand, s.melds, passSh, live) + tsumoPen;
  } else {
    const a1 = afterDraw(s.hand, mc, pr.mine[0]);
    if (a1.win) return { type: 'pass' }; // 過了下一張就自摸
    passSh = a1.sh;
    passScore = -a1.sh * 1000 + uk(a1.hand, a1.sh) * 10 + taiBonus(room, seat, a1.hand, s.melds, a1.sh, live) + tsumoPen
      + lookaheadScore(room, seat, a1.hand, s.melds, { firstDraws: {}, mine: [pr.mine[1]] }, [], waits);
  }
  const menqing = s.melds.every((m) => m.type === 'angang');
  let best = { type: 'pass', score: passScore };
  const consider = (resp, remove, meld, extraDraw) => {
    const hand = s.hand.slice();
    for (const t of remove) hand.splice(hand.indexOf(t), 1);
    if (extraDraw != null) hand.push(extraDraw);
    const melds = [...s.melds, meld];
    const forbid = room.forbiddenAfterCall ? room.forbiddenAfterCall(tile, resp.type, resp.tiles || []) : null;
    let tiles = [...new Set(hand)].filter((t) => !forbid || !forbid.has(t));
    if (!tiles.length) tiles = [...new Set(hand)];
    const r = omniDiscard(room, seat, hand, melds, tiles, live, waits, 1);
    // 門清時 (和電腦一樣)：吃碰要比「過、摸下一張」的向聽數更低才推薦，否則白白破門清
    if (r && menqing && resp.type !== 'kong' && r.sh >= passSh) return;
    if (r && r.score - 50 > best.score) best = { ...resp, score: r.score - 50 }; // 叫牌要明顯比較好才推薦 (會露牌、失去門清)
  };
  // 手上已經有暗刻就不碰 (和電腦一樣)：碰只用掉兩張，剩一張孤張，還把暗刻變成明刻
  if (o.pong && s.hand.filter((t) => t === tile).length < 3) consider({ type: 'pong' }, [tile, tile], { type: 'pong', tiles: [tile, tile, tile] });
  if (o.kong) {
    // 槓完從牌尾補牌 (y)。明槓會破門清、暗刻變明刻：
    // 門清時只有補牌直接胡 (槓上開花) 才推薦；已經有副露 (門清早就破了) 才照一般方式比較
    let y = null;
    for (let i = room.wall.length - 1; i >= room.wall.length - 4 && i >= 0; i--) if (room.wall[i] < 34) { y = room.wall[i]; break; }
    if (y != null) {
      const rest = s.hand.slice();
      for (let k = 0; k < 3; k++) rest.splice(rest.indexOf(tile), 1);
      if (canWinX([...rest, y], mc + 1)) best = { type: 'kong', score: Infinity };
      else if (!menqing) consider({ type: 'kong' }, [tile, tile, tile], { type: 'kong', tiles: [tile, tile, tile, tile] }, y);
    }
  }
  for (const pair of o.chi || []) {
    const [a, b] = pair.slice().sort((x, y2) => x - y2);
    consider({ type: 'chi', tiles: pair }, pair, { type: 'chi', tiles: [a, tile, b] });
  }
  return { type: best.type, tiles: best.tiles };
}
// check
// 其他家的蓋牌：已確定的用真正的蓋牌，還沒確定的用電腦的選法預測 (chooseWorst)
// 取牌時 (check) 會從三家各挑最好的一張，所以這裡也假設能拿到最好的組合
function swapHandScore(room, seat, hand, melds, live) {
  const mc = melds.length;
  const sh = handShanten(hand, mc);
  return { sh, base: -sh * 1000 + 25 * potentialTai(room, seat, hand, melds) };
}
function swapUk(hand, mc, sh, live) {
  let uk = 0;
  for (let x = 0; x < 34; x++) if (live[x] && handShanten([...hand, x], mc) < sh) uk += live[x];
  return uk;
}
function recommendSwap(room, seat) {
  const s = room.seats[seat], melds = s.melds, mc = melds.length;
  const live = liveCounts(room);
  const covers = [];
  for (let p = 0; p < 4; p++) {
    if (p === seat) continue;
    const o = room.seats[p];
    covers.push(o.confirmed && o.cover ? o.cover.filter((t) => t !== null) : chooseWorst(room, p, 3));
  }
  // 候選：最不需要的前 8 張 (依序挑出)，從中選 3 張的所有組合
  const pool = chooseWorst(room, seat, Math.min(8, s.hand.length));
  const seen = new Set();
  let best = null;
  const cur = swapHandScore(room, seat, s.hand, melds, live);
  const curScore = cur.base + 10 * swapUk(s.hand, mc, cur.sh, live);
  for (let a = 0; a < pool.length; a++) for (let b = a + 1; b < pool.length; b++) for (let c = b + 1; c < pool.length; c++) {
    const cover = [pool[a], pool[b], pool[c]].sort((x, y) => x - y);
    const k = cover.join();
    if (seen.has(k)) continue;
    seen.add(k);
    const rest = s.hand.slice();
    for (const t of cover) rest.splice(rest.indexOf(t), 1);
    // 先只算向聽數，最好的那種才算進張 (省時間)
    const opts = [];
    for (const x of new Set(covers[0])) for (const y of new Set(covers[1])) for (const z of new Set(covers[2])) {
      const h = rest.concat([x, y, z]);
      opts.push({ h, ...swapHandScore(room, seat, h, melds, live) });
    }
    opts.sort((p, q) => q.base - p.base);
    // 向聽數比目前最佳差就不必再算進張
    const top = opts[0];
    if (best && top.sh > best.sh) continue;
    const score = top.base + 10 * swapUk(top.h, mc, top.sh, live);
    if (!best || score > best.score) best = { tiles: cover, score, sh: top.sh };
  }
  return { swap: !!best && best.score > curScore, tiles: best ? best.tiles : [] };
}
// 眼睛提示用：每種可打的牌標成危險 / 安全 (沒有對手威脅時都不標)
function adviseTiles(room, seat, candidates) {
  const unseen = unseenCounts(room, seat);
  const threats = threatsFor(room, seat);
  if (Math.max(...threats) < 0.5) return { danger: [], safe: [] };
  const danger = [], safe = [];
  for (const t of new Set(candidates)) {
    const d = dangerOf(room, seat, t, unseen, threats);
    if (d >= 0.6) danger.push(t);
    else if (d <= 0.15) safe.push(t);
  }
  return { danger, safe };
}

// 依序挑出最不需要的 n 張 (換牌用)
function chooseWorst(room, seat, n) {
  const s = room.seats[seat];
  const saved = s.hand;
  const hand = saved.slice();
  const out = [];
  try {
    for (let k = 0; k < n; k++) {
      s.hand = hand;
      const b = chooseDiscard(room, seat);
      out.push(b.tile);
      hand.splice(hand.indexOf(b.tile), 1);
    }
  } finally {
    s.hand = saved;
  }
  return out;
}

// 吃/碰/槓後能打出的最佳結果 (向聽數、進張數)
function afterCall(room, seat, removeTiles, newMeldCount, forbid) {
  const s = room.seats[seat];
  const hand = s.hand.slice();
  for (const t of removeTiles) hand.splice(hand.indexOf(t), 1);
  const unseen = unseenCounts(room, seat);
  let best = null;
  const cands = [...new Set(hand)].filter((t) => !forbid || !forbid.has(t));
  for (const t of cands.length ? cands : new Set(hand)) {
    const e = evalDiscard(hand, newMeldCount, t, unseen);
    if (!best || e.sh < best.sh || (e.sh === best.sh && e.uk > best.uk)) best = e;
  }
  return best;
}

// 目前手牌 (16 張狀態) 的向聽數與進張數
function currentState(room, seat) {
  const s = room.seats[seat];
  const unseen = unseenCounts(room, seat);
  const sh = handShanten(s.hand, s.melds.length);
  let uk = 0;
  for (let x = 0; x < 34; x++) {
    if (!unseen[x]) continue;
    if (handShanten([...s.hand, x], s.melds.length) < sh) uk += unseen[x];
  }
  return { sh, uk };
}

// 是否吃/碰：只有能讓向聽數下降才叫牌；有價值字牌的刻子即使向聽不變、進張不減也碰 (多 1 台)
function decideClaim(room, seat, opts, tile) {
  const s = room.seats[seat];
  const cur = currentState(room, seat);
  const mc = s.melds.length;
  const seatWind = (seat - room.dealer + 4) % 4;
  const valuable = tile >= 31 || tile === 27 + room.round || tile === 27 + seatWind;
  // 別家威脅大、自己又離聽牌還遠：不吃碰，保留手牌好防守
  if (Math.max(...threatsFor(room, seat)) >= 0.6 && cur.sh >= 2) return { type: 'pass' };
  let choice = { type: 'pass' }, bestSh = cur.sh, bestUk = cur.uk;
  // 門清時，碰三元/風牌多的 1 台會被少掉的門清 1 台抵銷，所以只有向聽數下降才叫牌
  const menqing = s.melds.every((m) => m.type === 'angang');
  const consider = (resp, remove, extraBonus) => {
    const forbid = room.forbiddenAfterCall ? room.forbiddenAfterCall(tile, resp.type, resp.tiles || []) : null;
    const e = afterCall(room, seat, remove, mc + 1, forbid);
    if (!e) return;
    const better = e.sh < bestSh || (extraBonus && e.sh === bestSh && e.uk >= bestUk);
    if (better) { choice = resp; bestSh = e.sh; bestUk = e.uk; }
  };
  // 手上已經有暗刻 (三張) 就不碰：碰只用掉兩張，剩一張孤張，還把暗刻變成明刻
  const own = s.hand.filter((t) => t === tile).length;
  if (opts.pong && own < 3) consider({ type: 'pong' }, [tile, tile], valuable && !menqing);
  for (const pair of opts.chi || []) consider({ type: 'chi', tiles: pair }, pair, false);
  // 不明槓別人打的牌：會破壞門清 (門清、不求人)，手上的暗刻也會變成明槓 (少算暗刻)，
  // 只換來多摸一張，台數上划不來
  return choice;
}

// 暗槓 / 加槓：槓完後向聽數不變才槓
// 槓牌的必要性不高，只在不吃虧時才槓：
// - 暗槓：不破壞門清、仍算暗刻；槓完 (補一張前) 的向聽數與進張數不能比「直接打一張」差
// - 加槓：只在那張牌本來就是要打出去的牌時才加槓 (多摸一張，又不必把它打給別人)
function decideKong(room, seat, actions) {
  const s = room.seats[seat];
  const mc = s.melds.length;
  if (!actions.angang.length && !actions.jiagang.length) return null;
  const best = chooseDiscard(room, seat); // 不槓的話，最好的打法
  const unseen = unseenCounts(room, seat);
  for (const t of actions.angang) {
    const after = s.hand.filter((x) => x !== t);
    const sh = handShanten(after, mc + 1);
    if (sh > best.sh) continue;
    let uk = 0;
    for (let x = 0; x < 34; x++) {
      if (!unseen[x]) continue;
      after.push(x);
      if (handShanten(after, mc + 1) < sh) uk += unseen[x];
      after.pop();
    }
    if (sh < best.sh || uk >= best.uk) return { type: 'angang', tile: t };
  }
  for (const t of actions.jiagang) {
    if (t === best.tile) return { type: 'jiagang', tile: t };
  }
  return null;
}

// ---------- 莊家是否換牌 ----------
// 依實測 (每家蓋出最不需要的 3 張、從莊家開始依序各取一張，400 手隨機起手)：
//   起手向聽 ≥ 3：換牌後平均向聽 -0.46 ~ -1.5，且從未變差
//   起手向聽 ≤ 2：換牌後沒有變好，40% 變差 (好牌型被拆掉)
// 所以莊家手牌還差 3 張以上才聽牌時換，否則不換
const SWAP_MIN_SHANTEN = 3;
function decideSwap(room, seat) {
  return currentState(room, seat).sh >= SWAP_MIN_SHANTEN;
}

// 打牌習慣紀錄用：評估玩家實際打出的牌，並和電腦會選的牌比較 (只讀取牌局，不改變任何狀態)
// 必須在牌還在手上 (尚未打出) 時呼叫。sh: 打出後的向聽數 (0 = 聽牌)，uk: 進張數，danger: 放槍危險度
function reviewDiscard(room, seat, tile, candidates) {
  const s = room.seats[seat];
  const unseen = unseenCounts(room, seat);
  const threats = threatsFor(room, seat);
  const round2 = (x) => Math.round(x * 100) / 100;
  const cur = evalDiscard(s.hand, s.melds.length, tile, unseen);
  const best = chooseDiscard(room, seat, candidates);
  return {
    chosen: { sh: cur.sh, uk: cur.uk, danger: round2(dangerOf(room, seat, tile, unseen, threats)) },
    best: { tile: best.tile, sh: best.sh, uk: best.uk, danger: round2(dangerOf(room, seat, best.tile, unseen, threats)) },
    threat: round2(Math.max(...threats)),
    defending: !!best.defending,
  };
}

const api = { potentialTai, recommendSwap, recommendClaim, predictClaim, predictDraws, chooseDiscardOmni, adviseTiles, reviewDiscard, decideSwap, threatOf, dangerFor, passedBy, shanten, handShanten, unseenCounts, chooseDiscard, chooseWorst, decideClaim, decideKong, currentState };

// 對外函式的第一個參數是 room：呼叫期間把該房已翻開的公牌設成 PUB (德麻)，內部的向聽、聽牌、算台才會一起算進去
const wrap = (fn) => (room, ...args) => {
  const prev = PUB;
  PUB = room && room.pubOpen ? room.pubOpen() : null;
  try { return fn(room, ...args); } finally { PUB = prev; }
};
const out = {};
for (const [k, fn] of Object.entries(api)) out[k] = k === 'shanten' || k === 'handShanten' ? fn : wrap(fn);
module.exports = out;
