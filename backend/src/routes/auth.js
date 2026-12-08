const router = require("express").Router();
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { z } = require("zod");
const db = require("../config/db");
const asyncHandler = require("../utils/asyncHandler");
const validate = require("../middleware/validation");
const auth = require("../middleware/auth");
const insertTeam = require("../utils/groupFactory");

const signToken = (id) => jwt.sign({ sub: id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || "14d" });

const registerSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(190),
    password: z.string().min(8).max(72)
  })
});
const loginSchema = z.object({
  body: z.object({
    email: z.string().trim().email(),
    password: z.string().min(1)
  })
});

router.post("/register", validate(registerSchema), asyncHandler(async (req, res) => {
  const { name, email, password } = req.validated.body;
  const rounds = Number(process.env.BCRYPT_ROUNDS || 12);
  const hash = await bcrypt.hash(password, rounds);
  const [result] = await db.execute(
    "INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)",
    [name, email.toLowerCase(), hash]
  );
  const token = jwt.sign({ sub: result.insertId }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || "1d"
  });
  res.status(201).json({
    token,
    user: { id: result.insertId, name, email: email.toLowerCase() }
  });
}));

router.post("/login", validate(loginSchema), asyncHandler(async (req, res) => {
  const { email, password } = req.validated.body;
  const [rows] = await db.execute(
    "SELECT id, name, email, password_hash FROM users WHERE email = ?",
    [email.toLowerCase()]
  );
  if (!rows.length || !(await bcrypt.compare(password, rows[0].password_hash))) {
    return res.status(401).json({ error: "Invalid email or password" });
  }
  const user = rows[0];
  const token = jwt.sign({ sub: user.id }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || "1d"
  });
  res.json({ token, user: { id: user.id, name: user.name, email: user.email } });
}));


// SRS flow: the leader creates a group with a name; members join with the invitation code and their name. No password.
router.post("/start-group", validate(z.object({ body: z.object({
  name: z.string().trim().min(2).max(100),
  groupName: z.string().trim().min(2).max(120)
})})), asyncHandler(async (req, res) => {
  const { name, groupName } = req.validated.body;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [user] = await conn.execute("INSERT INTO users (name) VALUES (?)", [name]);
    const { teamId, inviteCode } = await insertTeam(conn, groupName, null, user.insertId);
    await conn.commit();
    res.status(201).json({ token: signToken(user.insertId), user: { id: user.insertId, name },
      team: { id: teamId, name: groupName, inviteCode, role: "leader" } });
  } catch (e) { await conn.rollback(); throw e; }
  finally { conn.release(); }
}));

router.post("/join", validate(z.object({ body: z.object({
  inviteCode: z.string().trim().min(4).max(8),
  name: z.string().trim().min(2).max(100)
})})), asyncHandler(async (req, res) => {
  const { inviteCode, name } = req.validated.body;
  const [teams] = await db.execute("SELECT id, name FROM teams WHERE invite_code = ?", [inviteCode.toUpperCase()]);
  if (!teams.length) return res.status(404).json({ error: "Invalid invitation code" });
  const [dup] = await db.execute(
    "SELECT 1 FROM team_members tm JOIN users u ON u.id = tm.user_id WHERE tm.team_id = ? AND LOWER(u.name) = LOWER(?)",
    [teams[0].id, name]);
  if (dup.length) return res.status(409).json({ error: "That name is already used in this group. Add a surname or initial." });
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [user] = await conn.execute("INSERT INTO users (name) VALUES (?)", [name]);
    await conn.execute("INSERT INTO team_members (team_id, user_id, role) VALUES (?, ?, 'member')", [teams[0].id, user.insertId]);
    await conn.commit();
    res.status(201).json({ token: signToken(user.insertId), user: { id: user.insertId, name },
      team: { id: teams[0].id, name: teams[0].name, role: "member" } });
  } catch (e) { await conn.rollback(); throw e; }
  finally { conn.release(); }
}));

router.get("/me", auth, (req, res) => res.json({ user: req.user }));
module.exports = router;
