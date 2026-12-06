const db = require("../config/db");

module.exports = (requiredRole) => async (req, res, next) => {
  try {
    const teamId = req.params.teamId || req.params.id || req.body.teamId;
    if (!teamId) return res.status(400).json({ error: "Team ID is required" });

    const [rows] = await db.execute(
      "SELECT role FROM team_members WHERE team_id = ? AND user_id = ?",
      [teamId, req.user.id]
    );
    if (!rows.length) return res.status(403).json({ error: "You are not a member of this team" });
    if (requiredRole === "leader" && rows[0].role !== "leader") {
      return res.status(403).json({ error: "Team leader permission required" });
    }
    req.teamRole = rows[0].role;
    next();
  } catch (error) {
    next(error);
  }
};
