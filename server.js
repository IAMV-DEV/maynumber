require('dotenv').config();
const path = require('path');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('./db/pool');

const TOPIC = 't001';
const SECRET = process.env.JWT_SECRET;
if (!SECRET || SECRET.length < 16) { console.error('ตั้ง JWT_SECRET ใน .env (อย่างน้อย 16 ตัวอักษร)'); process.exit(1); }

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const wrap = fn => (req, res) => fn(req, res).catch(e => {
  console.error(e);
  res.status(500).json({ error: 'เกิดข้อผิดพลาดที่เซิร์ฟเวอร์/ฐานข้อมูล' });
});

/* ---------- login (จำกัดการเดารหัส: ผิด 10 ครั้ง/15 นาที/IP) ---------- */
const fails = new Map();
const blocked = ip => { const f = fails.get(ip); return f && f.n >= 10 && Date.now() - f.t < 15 * 60e3; };
app.post('/api/login', wrap(async (req, res) => {
  const ip = req.ip;
  if (blocked(ip)) return res.status(429).json({ error: 'ลองผิดหลายครั้งเกินไป กรุณารอ 15 นาที' });
  const { username, password } = req.body || {};
  const [[u]] = await pool.query('SELECT id, username, password_hash FROM users WHERE username = ?', [String(username || '')]);
  const ok = u && await bcrypt.compare(String(password || ''), u.password_hash);
  if (!ok) {
    const f = fails.get(ip);
    fails.set(ip, f && Date.now() - f.t < 15 * 60e3 ? { n: f.n + 1, t: Date.now() } : { n: 1, t: Date.now() });
    return res.status(401).json({ error: 'User หรือ Password ไม่ถูกต้อง' });
  }
  fails.delete(ip);
  res.json({ token: jwt.sign({ sub: u.id, u: u.username }, SECRET, { expiresIn: '12h' }) });
}));

/* ---------- ทุกเส้นทางด้านล่างต้องล็อกอิน ---------- */
app.use('/api', (req, res, next) => {
  const m = /^Bearer (.+)$/.exec(req.get('Authorization') || '');
  try { req.user = jwt.verify(m && m[1], SECRET); next(); }
  catch (e) { res.status(401).json({ error: 'กรุณาเข้าสู่ระบบใหม่' }); }
});

/* ---------- helpers ---------- */
function cleanItems(items) {
  if (!Array.isArray(items) || !items.length || items.length > 2000) throw new Error('รายการตั๋วไม่ถูกต้อง');
  const m = new Map(); // รวมตั๋วซ้ำ (ตลาด+ประเภท+เลข) เพราะตาราง tickets มี unique key uq_line
  items.forEach(i => {
    const market = i.market, type = i.type, num = String(i.num), amt = Math.round(+i.amt * 100) / 100;
    if (!['thai', 'korea'].includes(market) || !['upper', 'down'].includes(type)) throw new Error('ตลาด/ประเภทไม่ถูกต้อง');
    if (!/^\d{2,3}$/.test(num) || (num.length === 3 && type !== 'upper')) throw new Error('เลขไม่ถูกต้อง: ' + num);
    if (!(amt > 0) || amt > 1e9) throw new Error('จำนวนเงินไม่ถูกต้อง');
    const k = market + type + num, e = m.get(k);
    e ? (e[4] = Math.round((e[4] + amt) * 100) / 100) : m.set(k, [market, type, num, amt]);
  });
  return [...m.values()].map(([market, type, num, amt]) => [market, type, num, amt]);
}
const bad = (res, e) => res.status(400).json({ error: e.message });

async function tx(fn) {
  const c = await pool.getConnection();
  try { await c.beginTransaction(); const r = await fn(c); await c.commit(); return r; }
  catch (e) { await c.rollback(); throw e; }
  finally { c.release(); }
}
async function putTickets(c, listNo, rows) {
  await c.query('INSERT INTO tickets (topic_no, list_no, market, type, `number`, amount) VALUES ?',
    [rows.map(r => [TOPIC, listNo, ...r])]);
}

/* ---------- state ---------- */
app.get('/api/state', wrap(async (req, res) => {
  const [os] = await pool.query(
    "SELECT list_no, created_at FROM order_lists WHERE topic_no = ? AND status = 'submitted' ORDER BY list_no", [TOPIC]);
  const [ts] = await pool.query(
    `SELECT t.list_no, t.market, t.type, t.\`number\` AS num, t.amount
       FROM tickets t JOIN order_lists o ON o.topic_no = t.topic_no AND o.list_no = t.list_no AND o.status = 'submitted'
      WHERE t.topic_no = ?
      ORDER BY t.list_no, t.market DESC, t.type DESC, CHAR_LENGTH(t.\`number\`), t.\`number\``, [TOPIC]);
  const by = {};
  ts.forEach(t => (by[t.list_no] = by[t.list_no] || []).push({ market: t.market, type: t.type, num: t.num, amt: t.amount }));
  const orders = os.map(o => ({ no: String(o.list_no), topic: TOPIC, at: o.created_at.toISOString(), items: by[o.list_no] || [] }));

  const [[lc]] = await pool.query('SELECT last_seq FROM list_counter WHERE topic_no = ?', [TOPIC]);
  const [[mx]] = await pool.query('SELECT COALESCE(MAX(list_no), 0) AS m FROM order_lists WHERE topic_no = ?', [TOPIC]);
  const seq = Math.max(lc ? lc.last_seq : 0, mx.m) + 1;

  const [[s]] = await pool.query('SELECT win3, win_down2 FROM draw_settings WHERE topic_no = ?', [TOPIC]);
  const [rs] = await pool.query('SELECT market, rate3, rate2 FROM draw_rates WHERE topic_no = ?', [TOPIC]);
  const rate = m => { const r = rs.find(x => x.market === m); return { r3: r ? r.rate3 : 500, r2: r ? r.rate2 : 90 }; };
  const cfg = { w3: (s && s.win3) || '', wd: (s && s.win_down2) || '', thai: rate('thai'), korea: rate('korea') };
  cfg.wu = cfg.w3.length === 3 ? cfg.w3.slice(1) : '';
  res.json({ orders, seq, cfg });
}));

/* ---------- orders (order_lists + tickets) ---------- */
app.post('/api/orders', wrap(async (req, res) => {
  let rows; try { rows = cleanItems(req.body.items); } catch (e) { return bad(res, e); }
  const no = await tx(async c => {
    await c.query('INSERT IGNORE INTO list_counter (topic_no, last_seq) VALUES (?, 0)', [TOPIC]);
    const [[lc]] = await c.query('SELECT last_seq FROM list_counter WHERE topic_no = ? FOR UPDATE', [TOPIC]);
    const [[mx]] = await c.query('SELECT COALESCE(MAX(list_no), 0) AS m FROM order_lists WHERE topic_no = ?', [TOPIC]);
    const n = Math.max(lc.last_seq, mx.m) + 1;
    await c.query('UPDATE list_counter SET last_seq = ? WHERE topic_no = ?', [n, TOPIC]);
    await c.query("INSERT INTO order_lists (topic_no, list_no, status) VALUES (?, ?, 'submitted')", [TOPIC, n]);
    await putTickets(c, n, rows);
    return n;
  });
  res.json({ no: String(no) });
}));

app.put('/api/orders/:no', wrap(async (req, res) => {
  let rows; try { rows = cleanItems(req.body.items); } catch (e) { return bad(res, e); }
  const no = +req.params.no;
  const ok = await tx(async c => {
    const [[o]] = await c.query('SELECT list_no FROM order_lists WHERE topic_no = ? AND list_no = ? FOR UPDATE', [TOPIC, no]);
    if (!o) return false;
    await c.query('DELETE FROM tickets WHERE topic_no = ? AND list_no = ?', [TOPIC, no]);
    await putTickets(c, no, rows);
    await c.query('UPDATE order_lists SET updated_at = CURRENT_TIMESTAMP WHERE topic_no = ? AND list_no = ?', [TOPIC, no]);
    return true;
  });
  ok ? res.json({ ok: true }) : res.status(404).json({ error: 'ไม่พบ list นี้' });
}));

app.delete('/api/orders/:no', wrap(async (req, res) => {
  const no = +req.params.no;
  await tx(async c => {
    await c.query('DELETE FROM tickets WHERE topic_no = ? AND list_no = ?', [TOPIC, no]);
    await c.query('DELETE FROM order_lists WHERE topic_no = ? AND list_no = ?', [TOPIC, no]);
  });
  res.json({ ok: true });
}));

app.delete('/api/orders', wrap(async (req, res) => { // ล้างข้อมูลทั้งหมดของ t001 (คงการตั้งค่าไว้) และเริ่มนับ list ใหม่จาก 1
  await tx(async c => {
    await c.query('DELETE FROM tickets WHERE topic_no = ?', [TOPIC]);
    await c.query('DELETE FROM order_lists WHERE topic_no = ?', [TOPIC]);
    await c.query('UPDATE list_counter SET last_seq = 0 WHERE topic_no = ?', [TOPIC]);
  });
  res.json({ ok: true });
}));

/* ---------- settings (draw_settings + draw_rates) ---------- */
app.put('/api/settings', wrap(async (req, res) => {
  const b = req.body || {}, num = v => Math.min(Math.max(Math.round((+v || 0) * 100) / 100, 0), 9999999);
  const w3 = String(b.w3 || ''), wd = String(b.wd || '');
  if (!/^\d{0,3}$/.test(w3) || !/^\d{0,2}$/.test(wd)) return res.status(400).json({ error: 'เลขรางวัลไม่ถูกต้อง' });
  const wu = w3.length === 3 ? w3.slice(1) : null; // 2 หลักบน = 2 หลักท้ายของ 3 หลัก
  const t = b.thai || {}, k = b.korea || {};
  await tx(async c => {
    await c.query(
      `INSERT INTO draw_settings (topic_no, win3, win_up2, win_down2) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE win3 = VALUES(win3), win_up2 = VALUES(win_up2), win_down2 = VALUES(win_down2)`,
      [TOPIC, w3 || null, wu, wd || null]);
    await c.query(
      `INSERT INTO draw_rates (topic_no, market, currency, rate3, rate2) VALUES (?, 'thai', 'THB', ?, ?), (?, 'korea', 'KRW', ?, ?)
       ON DUPLICATE KEY UPDATE rate3 = VALUES(rate3), rate2 = VALUES(rate2)`,
      [TOPIC, num(t.r3), num(t.r2), TOPIC, num(k.r3), num(k.r2)]);
  });
  res.json({ ok: true });
}));

app.listen(+process.env.PORT || 3000, () => console.log('HAPPY-NUM พร้อมที่ http://localhost:' + (process.env.PORT || 3000)));
