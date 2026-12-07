'use strict';
// 計分板戰績計算與存檔：金額 (跟玩家 / 跟電腦)、勝率、自摸、放槍、顯示暱稱(email)
const { ok, finish } = require('./helpers');
const fs = require('fs');
const FILE = process.env.STATS_FILE;
fs.rmSync(FILE, { force: true });
const Stats = require('../stats.js');

const A = { name: '阿明', token: 'a@x.com' }, B = { name: '小華', token: 'b@x.com' }, C = { name: 'Claude', bot: true }, G = { name: 'Gemini', bot: true };
const seats = [A, B, C, G];
// 1. 阿明 自摸：三家各付 (小華 -100, Claude -100, Gemini -150)
Stats.recordHand(seats, { draw: false, winner: 0, from: -1, selfDraw: true, tai: 15, items: [{ name: '自摸', tai: 1 }, { name: '混一色', tai: 14 }], delta: [350, -100, -100, -150] });
// 2. Claude 胡 小華 放槍
Stats.recordHand(seats, { draw: false, winner: 2, from: 1, selfDraw: false, tai: 16, items: [{ name: '門清', tai: 1 }, { name: '平胡', tai: 15 }], delta: [0, -130, 130, 0] });
// 3. 流局
Stats.recordHand(seats, { draw: true });
// 4. 小華 胡 阿明 放槍
Stats.recordHand(seats, { draw: false, winner: 1, from: 0, selfDraw: false, tai: 1, items: [{ name: '獨聽', tai: 1 }], delta: [-90, 90, 0, 0] });
// 5. 阿明 再胡一次（不同台數，驗證台數排行榜人物可重複）
Stats.recordHand(seats, { draw: false, winner: 0, from: 1, selfDraw: false, tai: 18, items: [{ name: '清一色', tai: 18 }], delta: [190, -190, 0, 0] });

const b = Stats.board('a@x.com');
const by = (n) => b.find((p) => p.name === n);
ok(b.map((p) => p.name).join() === '阿明,Claude,Gemini,小華', '金額由多到少：' + b.map((p) => `${p.name} ${p.money}`).join('、'));
const a = by('阿明');
ok(a.you && a.hands === 5 && a.wins === 2 && a.winRate === 0.4, '阿明 總勝率 2/5 = 40%');
ok(a.selfDraws === 1 && a.dealIns === 1, '阿明 自摸 1、放槍 1');
ok(a.vsHuman.w === 2 && a.vsHuman.l === 1 && a.vsHuman.rate === 2 / 3, '阿明 跟玩家：贏小華 2、輸小華 1 → 66.7%');
ok(a.vsBot.w === 2 && a.vsBot.l === 0 && a.vsBot.rate === 1, '阿明 跟電腦：自摸贏 Claude、Gemini → 2 勝 0 負');
ok(a.money === a.moneyVsHuman + a.moneyVsBot && a.moneyVsHuman === 200 && a.moneyVsBot === 250, '阿明 總金額 450 = 跟玩家 200 + 跟電腦 250');
const h = by('小華');
ok(h.dealIns === 2 && h.vsBot.l === 1 && h.vsHuman.w === 1 && h.vsHuman.l === 2, '小華 放槍 2、輸電腦 1、跟玩家 1 勝 2 負');
const c = by('Claude');
ok(c.bot && c.vsHuman.w === 1 && c.vsHuman.l === 1 && c.vsBot.w === 0 && c.vsBot.l === 0, 'Claude 跟玩家 1 勝 1 負，跟電腦無對戰');
ok(c.vsBot.rate === null, '沒有對戰時勝率為「—」');
ok(b.every((p) => p.money === p.moneyVsHuman + p.moneyVsBot && p.moneyLegacy === 0), '每個人 總金額 = 跟玩家 + 跟電腦');
ok(a.email === 'a@x.com' && c.email === null, '真人顯示 email，電腦沒有 email');

// 台數排行榜：同一玩家可重複上榜，依台數降冪排列
const tb = Stats.taiLeaderboard('a@x.com');
ok(tb.length === 3 && tb.map((x) => `${x.name}:${x.maxTai}`).join() === '阿明:18,Claude:16,阿明:15',
  '台數榜只列 >= 15 台、允許人物重複且依台數降冪：' + tb.map((x) => `${x.name}:${x.maxTai}`).join('、'));
ok(tb[0].maxTaiItems[0].name === '清一色' && tb[2].maxTaiItems.length === 2, '每筆上榜紀錄各自保留牌型細節');

// 暱稱以最新登入為準
Stats.rename('a@x.com', '明哥');
ok(Stats.board('a@x.com').find((p) => p.email === 'a@x.com').name === '明哥', '換暱稱登入 → 計分板顯示新暱稱，戰績不變');
ok(Stats.taiLeaderboard('a@x.com').filter((x) => x.email === 'a@x.com').every((x) => x.name === '明哥'),
  '換暱稱後台數榜上的重複紀錄也同步顯示新暱稱');

// 存檔、重新載入
Stats.flush();
const saved = JSON.parse(fs.readFileSync(FILE, 'utf8'));
ok(Object.keys(saved).length === 4, '戰績已寫入檔案');
delete require.cache[require.resolve('../stats.js')];
const S2 = require('../stats.js');
ok(S2.board('a@x.com').find((p) => p.email === 'a@x.com').money === 450, '重啟後讀回檔案，金額 +450');
ok(S2.taiLeaderboard('a@x.com').length === 3, '重啟後台數榜仍保留重複紀錄');
// 各麻將種類各自記分：台麻、德麻的戰績不會混進美麻，重啟後仍保留
fs.rmSync(FILE, { force: true });
fs.rmSync(FILE.replace(/\.json$/, '') + '.variants.json', { force: true });
delete require.cache[require.resolve('../stats.js')];
const V = require('../stats.js');
V.recordHand(seats, { draw: false, winner: 0, selfDraw: true, tai: 5, items: [{ name: '自摸', tai: 1 }], delta: [300, -100, -100, -100] }, 'taiwan');
V.recordHand(seats, { draw: false, winner: 1, selfDraw: true, tai: 15, items: [{ name: '清一色', tai: 15 }], delta: [-200, 200, 0, 0] }, 'texas');
const money = (list, e) => (list.find((p) => p.email === e) || {}).money;
ok(money(V.board('a@x.com', 'taiwan'), 'a@x.com') === 300 && money(V.board('a@x.com', 'texas'), 'a@x.com') === -200, '各種類的金額分開計算');
ok(V.board('a@x.com', 'american').length === 0, '沒打過的種類計分板是空的');
ok(V.taiLeaderboard('a@x.com', 'texas').length === 1 && V.taiLeaderboard('a@x.com', 'texas')[0].maxTai === 15, '台數榜只列該種類的紀錄');
ok(money(V.board('a@x.com'), 'a@x.com') === 100, '不指定種類時是全部加總');
V.flush();
delete require.cache[require.resolve('../stats.js')];
ok(money(require('../stats.js').board('a@x.com', 'taiwan'), 'a@x.com') === 300, '重啟後各種類戰績仍保留');
fs.rmSync(FILE, { force: true });
fs.rmSync(FILE.replace(/\.json$/, '') + '.variants.json', { force: true });
finish();
