require('dotenv').config();
const fs = require('fs');
const mysql = require('mysql2/promise');

for (const k of ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME']) {
  if (!process.env[k]) { console.error(`ขาดค่า ${k} ในไฟล์ .env`); process.exit(1); }
}

// TiDB Cloud ต้องเชื่อมต่อผ่าน TLS เสมอ
const ssl = { minVersion: 'TLSv1.2', rejectUnauthorized: true };
if (process.env.DB_CA) ssl.ca = fs.readFileSync(process.env.DB_CA);

module.exports = mysql.createPool({
  host: process.env.DB_HOST,
  port: +process.env.DB_PORT || 4000,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  ssl,
  charset: 'utf8mb4',
  timezone: 'Z',
  decimalNumbers: true,
  waitForConnections: true,
  connectionLimit: 5
});
