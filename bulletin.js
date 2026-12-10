'use strict';
// 揪團布告欄：玩家發文找人，其他人留言或按 +1。資料存在 data/bulletin.json
const fs = require('fs');
const path = require('path');
const FILE = process.env.BULLETIN_FILE || path.join(__dirname, 'data', 'bulletin.json');
const MAX_POSTS = 50;       // 最多保留幾則 (超過就丟掉最舊的)
const MAX_REPLIES = 100;    // 每則最多幾則留言
const POST_LEN = 100;
const REPLY_LEN = 50;
const EXPIRE_MS = 24 * 3600 * 1000; // 徵人超過 24 小時自動結束

let posts = [];
try { posts = JSON.parse(fs.readFileSync(FILE, 'utf8')).posts || []; } catch { posts = []; }
let nextId = posts.reduce((m, p) => Math.max(m, p.id), 0) + 1;

function save() {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ posts }));
    fs.renameSync(tmp, FILE);
  } catch (e) { console.error('布告欄存檔失敗', e.message); }
}
const clean = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
const isOpen = (p, now = Date.now()) => !p.closed && now - p.ts < EXPIRE_MS;

function add(user, text) {
  text = clean(text, POST_LEN);
  if (!text) return null;
  const p = { id: nextId++, email: user.email, name: user.name, text, ts: Date.now(), closed: false, replies: [] };
  posts.push(p);
  if (posts.length > MAX_POSTS) posts = posts.slice(-MAX_POSTS);
  save();
  return p;
}
// plus=true：+1 (同一人只算一次，再按一次取消)；否則是一般留言
function reply(user, id, text, plus) {
  const p = posts.find((x) => x.id === Number(id));
  if (!p || !isOpen(p)) return null;
  if (plus) {
    const i = p.replies.findIndex((r) => r.plus && r.email === user.email);
    if (i >= 0) p.replies.splice(i, 1);
    else p.replies.push({ email: user.email, name: user.name, text: '+1', plus: true, ts: Date.now() });
  } else {
    text = clean(text, REPLY_LEN);
    if (!text || p.replies.length >= MAX_REPLIES) return null;
    p.replies.push({ email: user.email, name: user.name, text, plus: false, ts: Date.now() });
  }
  save();
  return p;
}
// 只有發文的人可以結束徵人
function close(user, id) {
  const p = posts.find((x) => x.id === Number(id));
  if (!p || p.email !== user.email || p.closed) return null;
  p.closed = true;
  save();
  return p;
}
// 給前端的資料：不送 email，只送「是不是我」
function view(email) {
  const now = Date.now();
  const list = posts.slice().reverse().map((p) => ({
    id: p.id, name: p.name, text: p.text, ts: p.ts, open: isOpen(p, now), mine: p.email === email,
    plus: new Set(p.replies.filter((r) => r.plus).map((r) => r.email)).size,
    iPlus: p.replies.some((r) => r.plus && r.email === email),
    replies: p.replies.filter((r) => !r.plus).map((r) => ({ name: r.name, text: r.text, ts: r.ts, mine: r.email === email })),
  }));
  return { posts: list, openCount: list.filter((p) => p.open).length };
}
module.exports = { add, reply, close, view };
