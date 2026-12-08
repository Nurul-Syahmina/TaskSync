const inviteCode = require("./inviteCode");

// Creates a group and its leader membership inside the caller's transaction. Retries if a code collides.
module.exports = async function insertTeam(conn, name, description, leaderUserId) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = inviteCode();
    try {
      const [team] = await conn.execute(
        "INSERT INTO teams (name, description, invite_code, created_by) VALUES (?, ?, ?, ?)",
        [name, description || null, code, leaderUserId]
      );
      await conn.execute("INSERT INTO team_members (team_id, user_id, role) VALUES (?, ?, 'leader')", [team.insertId, leaderUserId]);
      return { teamId: team.insertId, inviteCode: code };
    } catch (e) {
      if (e.code !== "ER_DUP_ENTRY") throw e;
    }
  }
  throw new Error("Could not generate a unique invitation code");
};
