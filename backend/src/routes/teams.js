const router = require("express").Router();
const { z } = require("zod");
const db = require("../config/db");
const asyncHandler = require("../utils/asyncHandler");
const validate = require("../middleware/validation");
const teamAccess = require("../middleware/teamAccess");
const insertTeam = require("../utils/groupFactory");

router.get("/", asyncHandler(async (req, res) => {
  const [rows] = await db.execute(`
    SELECT t.id, t.name, t.description, t.invite_code, t.created_at,
           tm.role, tm.weekly_capacity_hours, tm.availability_set_at,
           (SELECT COUNT(*) FROM team_members x WHERE x.team_id=t.id) AS member_count
    FROM teams t JOIN team_members tm ON tm.team_id=t.id
    WHERE tm.user_id=? ORDER BY t.created_at DESC
  `, [req.user.id]);
  res.json({ teams: rows });
}));

router.post("/", validate(z.object({ body: z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().max(5000).optional()
})})), asyncHandler(async (req, res) => {
  const { name, description } = req.validated.body;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const { teamId, inviteCode } = await insertTeam(conn, name, description, req.user.id);
    await conn.commit();
    res.status(201).json({ team: { id: teamId, name, description: description || null, inviteCode } });
  } catch (e) { await conn.rollback(); throw e; }
  finally { conn.release(); }
}));

router.get("/:teamId/members", teamAccess(), asyncHandler(async (req, res) => {
  const [rows] = await db.execute(`
    SELECT u.id, u.name, tm.role, tm.weekly_capacity_hours, tm.availability_set_at, tm.joined_at
    FROM team_members tm JOIN users u ON u.id=tm.user_id
    WHERE tm.team_id=? ORDER BY tm.role, u.name
  `, [req.params.teamId]);
  res.json({ members: rows });
}));

// FR-14 / FR-15: a member submits or updates their own weekly availability.
router.put("/:teamId/availability", teamAccess(),
  validate(z.object({ body: z.object({ weeklyCapacityHours: z.number().min(0).max(168) })})),
  asyncHandler(async (req, res) => {
    await db.execute(
      "UPDATE team_members SET weekly_capacity_hours=?, availability_set_at=NOW() WHERE team_id=? AND user_id=?",
      [req.validated.body.weeklyCapacityHours, req.params.teamId, req.user.id]);
    res.json({ message: "Availability saved", weeklyCapacityHours: req.validated.body.weeklyCapacityHours });
  })
);

// Leader can still add a registered user by email or correct someone's availability.
router.post("/:teamId/members", teamAccess("leader"),
  validate(z.object({ body: z.object({
    email: z.string().trim().email(),
    role: z.enum(["leader", "member"]).default("member"),
    weeklyCapacityHours: z.number().min(0).max(168).default(10)
  })})),
  asyncHandler(async (req, res) => {
    const { email, role, weeklyCapacityHours } = req.validated.body;
    const [users] = await db.execute("SELECT id FROM users WHERE email=?", [email.toLowerCase()]);
    if (!users.length) return res.status(404).json({ error: "User not found. Ask them to register first." });
    await db.execute(
      "INSERT INTO team_members (team_id, user_id, role, weekly_capacity_hours, availability_set_at) VALUES (?, ?, ?, ?, NOW())",
      [req.params.teamId, users[0].id, role, weeklyCapacityHours]);
    res.status(201).json({ message: "Member added" });
  })
);

router.patch("/:teamId/members/:userId/capacity", teamAccess("leader"),
  validate(z.object({ body: z.object({ weeklyCapacityHours: z.number().min(0).max(168) })})),
  asyncHandler(async (req, res) => {
    const [result] = await db.execute(
      "UPDATE team_members SET weekly_capacity_hours=?, availability_set_at=NOW() WHERE team_id=? AND user_id=?",
      [req.validated.body.weeklyCapacityHours, req.params.teamId, req.params.userId]);
    if (!result.affectedRows) return res.status(404).json({ error: "Team member not found" });
    res.json({ message: "Capacity updated" });
  })
);
module.exports = router;
