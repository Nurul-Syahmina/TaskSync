const db = require("../config/db");

// Returns the assignment with the caller's role in its group, or undefined if they are not a member.
module.exports.getAssignmentAccess = async function (assignmentId, userId) {
  const [rows] = await db.execute(`
    SELECT a.id, a.team_id, a.stage, a.deadline, a.start_date, tm.role
    FROM assignments a JOIN team_members tm ON tm.team_id = a.team_id AND tm.user_id = ?
    WHERE a.id = ?`, [userId, assignmentId]);
  return rows[0];
};
