const jwt = require("jsonwebtoken");
const db = require("../config/db");

module.exports = async function authenticate(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: "Authentication required" });

    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const [rows] = await db.execute(
      "SELECT id, name, email FROM users WHERE id = ?",
      [payload.sub]
    );
    if (!rows.length) return res.status(401).json({ error: "Invalid session" });
    req.user = rows[0];
    next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
};
