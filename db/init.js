// เตรียมฐานข้อมูล happynum โดยใช้ตารางเดิม (games, list_counter, order_lists, tickets, draw_settings, draw_rates)
// สร้างเฉพาะตาราง users (ล็อกอิน) + แถวเริ่มต้นของ t001 ถ้ายังไม่มี — ไม่แก้/ลบตารางหรือ view เดิม
//   ADMIN_USER=may ADMIN_PASSWORD=xxxx npm run init     (รันซ้ำได้ปลอดภัย)
const bcrypt = require('bcryptjs');
const pool = require('./pool');

(async () => {
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS users (
      id            BIGINT AUTO_INCREMENT PRIMARY KEY,
      username      VARCHAR(50)  NOT NULL,
      password_hash VARCHAR(100) NOT NULL,
      created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_users_username (username)
    )`);
    await pool.query(`INSERT IGNORE INTO games (topic_no, name) VALUES ('t001', 'Happy Number')`);
    await pool.query(`INSERT IGNORE INTO list_counter (topic_no, last_seq) VALUES ('t001', 0)`);
    await pool.query(`INSERT IGNORE INTO draw_settings (topic_no) VALUES ('t001')`);
    await pool.query(`INSERT IGNORE INTO draw_rates (topic_no, market, currency) VALUES ('t001','thai','THB'), ('t001','korea','KRW')`);
    console.log('✓ ตรวจสอบตาราง/ข้อมูลเริ่มต้นเรียบร้อย');

    const u = process.env.ADMIN_USER || 'may', p = process.env.ADMIN_PASSWORD;
    if (!p) console.log('ℹ ไม่ได้ตั้ง ADMIN_PASSWORD จึงยังไม่ได้สร้าง/เปลี่ยนรหัสผ่านผู้ใช้');
    else {
      await pool.query(
        `INSERT INTO users (username, password_hash) VALUES (?, ?)
         ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash)`, [u, await bcrypt.hash(p, 10)]);
      console.log(`✓ ผู้ใช้ "${u}" พร้อมใช้งาน`);
    }
  } catch (e) {
    console.error('✗', e.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
