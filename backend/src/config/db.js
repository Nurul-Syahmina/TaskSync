
const mysql = require("mysql2/promise");

const isProduction = process.env.NODE_ENV === "production";

const pool = mysql.createPool({
  host: isProduction
    ? process.env.MYSQLHOST
    : process.env.DB_HOST,

  port: Number(
    isProduction
      ? process.env.MYSQLPORT
      : process.env.DB_PORT || 3306
  ),

  user: isProduction
    ? process.env.MYSQLUSER
    : process.env.DB_USER,

  password: isProduction
    ? process.env.MYSQLPASSWORD
    : process.env.DB_PASSWORD,

  database: isProduction
    ? process.env.MYSQLDATABASE
    : process.env.DB_NAME,

  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  timezone: "Z",
  decimalNumbers: true
});

module.exports = pool;
