'use strict';
// 揪團布告欄：發文、留言、+1 (同人只算一次)、只有作者能結束、重連後資料還在
process.env.STATS_FILE = require('path').join(require('os').tmpdir(), `mj-stats-bul-${process.pid}.json`);
process.env.BULLETIN_FILE = require('path').join(require('os').tmpdir(), `mj-bul-${process.pid}.json`);
process.env.BOT_DELAY = '100000';
const WebSocket = require('ws');
const { server } = require('../server');
const PORT = 3991;
let failed = 0;
const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) failed++; };
async function login(name, email) {
  const ws = new WebSocket(`ws://localhost:${PORT}`);
  const c = { ws, last: null, waiters: [] };
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.type === 'bulletin') c.last = m;
    c.waiters = c.waiters.filter((w) => (w.pred(m) ? (w.resolve(m), false) : true));
  });
  c.send = (o) => ws.send(JSON.stringify(o));
  c.wait = (pred, ms = 2000) => new Promise((resolve, reject) => { c.waiters.push({ pred, resolve }); setTimeout(() => reject(new Error('逾時')), ms); });
  await new Promise((r) => ws.on('open', r));
  const first = c.wait((m) => m.type === 'bulletin');
  c.send({ type: 'login', name, email });
  await first;
  return c;
}
async function main() {
  const a = await login('阿明', 'a@x.com');
  const b = await login('小華', 'b@x.com');
  ok(a.last.openCount === 0, '一開始沒有徵人');
  let up = b.wait((m) => m.type === 'bulletin' && m.posts.length === 1);
  a.send({ type: 'bulletinPost', text: '晚上十點打美麻 要的++' });
  let m = await up;
  ok(m.openCount === 1 && m.posts[0].text === '晚上十點打美麻 要的++', '發文後所有人都收到，徵人數 1');
  ok(!m.posts[0].mine && !JSON.stringify(m).includes('@x.com'), '不外洩 email，且對別人 mine=false');
  const id = m.posts[0].id;
  up = b.wait((m) => m.type === 'bulletin' && m.posts[0].plus === 1);
  b.send({ type: 'bulletinReply', id, plus: true });
  m = await up;
  ok(m.posts[0].iPlus, '+1 後 iPlus=true');
  up = b.wait((m) => m.type === 'bulletin' && m.posts[0].plus === 0);
  b.send({ type: 'bulletinReply', id, plus: true });
  await up; ok(true, '再按一次取消 +1');
  up = a.wait((m) => m.type === 'bulletin' && m.posts[0].replies.length === 1);
  b.send({ type: 'bulletinReply', id, text: '我可以！' });
  m = await up;
  ok(m.posts[0].replies[0].text === '我可以！', '留言');
  b.send({ type: 'bulletinClose', id });
  await b.wait((m) => m.type === 'toast');
  ok(true, '非作者不能結束');
  up = b.wait((m) => m.type === 'bulletin' && m.openCount === 0);
  a.send({ type: 'bulletinClose', id });
  m = await up;
  ok(!m.posts[0].open, '作者結束後徵人數 0');
  a.send({ type: 'bulletinPost', text: '   ' });
  await a.wait((m) => m.type === 'toast');
  ok(true, '空白內容被擋');
  a.ws.close(); b.ws.close();
  server.close();
  process.exit(failed ? 1 : 0);
}
server.listen(PORT, () => main().catch((e) => { console.error('FAIL', e.message); process.exit(1); }));
