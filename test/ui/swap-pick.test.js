'use strict';
// 換牌取牌：取牌一律由系統隨機自動取 (不論剩幾張)；輪到自己時畫面只顯示提示，
// 不能點蓋牌、沒有「確定取牌」按鈕，不用按任何東西就會取完
process.env.BOT_DELAY = process.env.BOT_DELAY || '700'; // 拉長一點，才抓得到「輪到自己取牌」的畫面
const { ok, run, login, startSoloGame, drive, sleep, shot } = require('./helpers');
run(async (env) => {
  const page = await login(env, { name: '取牌' });
  await startSoloGame(page);
  let seen = null;
  const t0 = Date.now();
  // 一直推進牌局，直到遇到輪到自己取牌的回合
  while (Date.now() - t0 < 240000 && !seen) {
    seen = await page.evaluate(() => {
      if (!S || S.phase !== 'swapPick' || S.turn !== S.you) return null;
      const btn = [...document.querySelectorAll('#actions button')].find((b) => b.textContent.includes('確定取牌'));
      return {
        pickable: document.querySelectorAll('.cover .tile.pickable').length,
        btn: !!btn,
        hint: document.getElementById('actions').textContent,
      };
    });
    if (seen) break;
    await drive(page, { claim: 'pass', next: true });
    await sleep(80);
  }
  ok(!!seen, '遇到輪到自己取牌的回合');
  if (seen) {
    await shot(page, 'swap-pick-auto');
    ok(seen.pickable === 0, '蓋牌不能點選');
    ok(!seen.btn, '不顯示「確定取牌」按鈕');
    ok(seen.hint.includes('系統自動隨機幫你取牌'), '顯示「系統自動隨機幫你取牌」的提示');
    const auto = await page.waitForFunction(() => !(S.phase === 'swapPick' && S.turn === S.you), { timeout: 8000 }).then(() => true, () => false);
    ok(auto, '不用按任何東西，伺服器自動取完牌');
  }
});
