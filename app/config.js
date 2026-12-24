const mysql = require('mysql2/promise');
const { formatListLabel } = require('./utils/format');

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'mysql',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'top500user',
  password: process.env.DB_PASSWORD || 'top500pass',
  database: process.env.DB_NAME || 'top500',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  charset: 'utf8mb4',
  decimalNumbers: true,
  allowPublicKeyRetrieval: true,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  connectTimeout: 10000
});

module.exports = {
  pool,
  PORT: Number(process.env.PORT) || 3000,
  formatListLabel
};
