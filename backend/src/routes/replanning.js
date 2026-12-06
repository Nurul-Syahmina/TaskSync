const router = require("express").Router();
const { z } = require("zod");
const db = require("../config/db");
const asyncHandler = require("../utils/asyncHandler");

router.post("/assignments/:assignmentId/proposals", asyncHandler(async (req, res) => {
  const { reason } = z.object({ reason: z.string().trim().min(5).max(2000) }).parse(req.body);
  const [access] = await db.execute(`
    SELECT a.id,a.team_id,tm.role FROM assignments a
    JOIN team_members tm ON tm.team_id=a.team_id
    WHERE a.id=? AND tm.user_id=?
  `, [req.params.assignmentId, req.user.id]);
  if (!access) return res.status(404).json({ error: "Assignment not found" });

  const [tasks] = await db.execute(`
    SELECT t.id,t.title,t.due_date,t.status,t.estimated_hours,
      (SELECT MAX(p.reported_at) FROM progress_updates p WHERE p.task_id=t.id) AS last_update
    FROM tasks t WHERE t.assignment_id=? AND t.status <> 'done'
    ORDER BY t.due_date IS NULL, t.due_date, t.id
  `, [req.params.assignmentId]);

  // Baseline proposal: shift unfinished tasks one day later, preserving task order.
  // This is a transparent heuristic, not an AI-generated schedule.
  const changes = tasks.map((task, index) => {
    const oldDate = task.due_date ? new Date(task.due_date) : new Date();
    const proposed = new Date(oldDate);
    proposed.setUTCDate(proposed.getUTCDate() + index + 1);
    return {
      taskId: Number(task.id),
      title: task.title,
      previousDueDate: task.due_date ? new Date(task.due_date).toISOString().slice(0,10) : null,
      proposedDueDate: proposed.toISOString().slice(0,10),
      reason: "Unfinished task shifted to create a revised sequence"
    };
  });

  const [result] = await db.execute(`
    INSERT INTO replanning_proposals (assignment_id,requested_by,reason,proposed_changes)
    VALUES (?,?,?,?)
  `, [req.params.assignmentId, req.user.id, reason, JSON.stringify(changes)]);
  res.status(201).json({
    proposal: { id: result.insertId, status: "pending", changes },
    note: "This starter uses a simple date-shift heuristic. Replace it with dependency-aware scheduling / Gemini output when that service is implemented."
  });
}));

router.get("/assignments/:assignmentId/proposals", asyncHandler(async (req, res) => {
  const [access] = await db.execute(`
    SELECT 1 FROM assignments a JOIN team_members tm ON tm.team_id=a.team_id
    WHERE a.id=? AND tm.user_id=?
  `, [req.params.assignmentId, req.user.id]);
  if (!access.length) return res.status(404).json({ error: "Assignment not found" });
  const [rows] = await db.execute(
    "SELECT * FROM replanning_proposals WHERE assignment_id=? ORDER BY created_at DESC",
    [req.params.assignmentId]
  );
  res.json({ proposals: rows });
}));

router.patch("/proposals/:proposalId/review", asyncHandler(async (req, res) => {
  const { decision } = z.object({ decision: z.enum(["approved","rejected"]) }).parse(req.body);
  const [rows] = await db.execute(`
    SELECT p.*,a.team_id,tm.role FROM replanning_proposals p
    JOIN assignments a ON a.id=p.assignment_id
    JOIN team_members tm ON tm.team_id=a.team_id AND tm.user_id=?
    WHERE p.id=?
  `, [req.user.id, req.params.proposalId]);
  if (!rows.length) return res.status(404).json({ error: "Proposal not found" });
  const proposal = rows[0];
  if (proposal.role !== "leader") return res.status(403).json({ error: "Only the team leader can review proposals" });
  if (proposal.status !== "pending") return res.status(409).json({ error: "Proposal has already been reviewed" });

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    if (decision === "approved") {
      const changes = typeof proposal.proposed_changes === "string"
        ? JSON.parse(proposal.proposed_changes) : proposal.proposed_changes;
      for (const change of changes) {
        await conn.execute(
          "UPDATE tasks SET due_date=? WHERE id=? AND assignment_id=?",
          [change.proposedDueDate, change.taskId, proposal.assignment_id]
        );
      }
    }
    await conn.execute(
      "UPDATE replanning_proposals SET status=?,reviewed_by=?,reviewed_at=NOW() WHERE id=?",
      [decision, req.user.id, req.params.proposalId]
    );
    await conn.commit();
  } catch (e) { await conn.rollback(); throw e; }
  finally { conn.release(); }
  res.json({ message: `Proposal ${decision}`, status: decision });
}));
module.exports = router;
