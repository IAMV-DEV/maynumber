# HAPPY-NUM (Express + TiDB Cloud)

เปลี่ยนจากข้อมูลในเบราว์เซอร์ (localStorage) / schema.sql มาเป็นฐานข้อมูล TiDB Cloud จริง

## ทำไมต้องมี server.js
เบราว์เซอร์ต่อ MySQL/TiDB (พอร์ต 4000) โดยตรงไม่ได้ และถ้าใส่รหัสผ่านฐานข้อมูลไว้ใน index.html ทุกคนจะเห็นรหัสผ่านได้
จึงให้ `server.js` เป็นตัวกลาง เก็บรหัสผ่านไว้ใน `.env` ฝั่งเซิร์ฟเวอร์เท่านั้น

## วิธีใช้
1. `npm install`
2. คัดลอก `.env.example` เป็น `.env` แล้วใส่ `DB_PASSWORD` และ `JWT_SECRET` (ข้อความสุ่มยาว ๆ)
3. สร้างตาราง users + ผู้ใช้ล็อกอิน (รันซ้ำได้):
   - Windows (cmd): `set ADMIN_PASSWORD=รหัสที่ต้องการ&& npm run init`
   - Mac/Linux: `ADMIN_PASSWORD=รหัสที่ต้องการ npm run init`
   (ผู้ใช้เริ่มต้นชื่อ `may` เปลี่ยนได้ด้วย `ADMIN_USER`)
4. `npm start` แล้วเปิด http://localhost:3000

## โครงสร้าง
- `public/index.html` หน้าเว็บ (เรียก `/api/...`)
- `server.js` API + ตรวจสอบสิทธิ์ (JWT 12 ชม., bcrypt, จำกัดการเดารหัส)
- `db/init.js` ใช้ตารางเดิมในฐานข้อมูล (games, list_counter, order_lists, tickets, draw_settings, draw_rates) สร้างเพิ่มเฉพาะ `users` สำหรับล็อกอิน ไม่แตะ view เดิม
- `db/pool.js` การเชื่อมต่อ TiDB แบบ TLS (ใช้ `DB_CA` ถ้ามีไฟล์ CA)

## ติดตั้งออนไลน์
GitHub Pages รัน Node.js ไม่ได้ ต้องใช้โฮสต์ที่รัน Node (เช่น Render, Railway, Fly.io, VPS)
ตั้งค่าตัวแปรใน `.env` เป็น Environment Variables ของโฮสต์นั้น
ถ้าแยกหน้าเว็บไว้ที่อื่น ให้ใส่ `<script>window.API_BASE='https://โดเมนของ-server'</script>` ก่อน script หลัก และเพิ่ม CORS ใน server.js
