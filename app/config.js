const mysql = require('mysql2/promise');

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
  allowPublicKeyRetrieval: true
});

const MONTH_NAMES = {
  1: 'Jan', 2: 'Feb', 3: 'Mar', 4: 'Apr', 5: 'May', 6: 'Jun',
  7: 'Jul', 8: 'Aug', 9: 'Sep', 10: 'Oct', 11: 'Nov', 12: 'Dec'
};

function formatListLabel(listId, year, month) {
  const m = MONTH_NAMES[Number(month)] || String(month).padStart(2, '0');
  return `List #${listId} (${m} ${year})`;
}

module.exports = {
  pool,
  PORT: Number(process.env.PORT) || 3000,
  formatListLabel
};
