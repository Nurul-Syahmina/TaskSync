// Feature 2: explainable task allocation (generate, view, approve). Manual reassignment: POST /api/tasks/:id/allocate.
const router = require("express").Router();
const db = require("../config/db");
const asyncHandler = require("../utils/asyncHandler");
const { getAssignmentAccess } = require("../utils/access");
const { withCapacity, allocate, summarize } = require("../services/allocation");

async function loadMembers(teamId) {
  const [rows] = await db.execute(`
    SELECT u.id, u.name, tm.weekly_capacity_hours AS weeklyHours, tm.availability_set_at
    FROM team_members tm JOIN users u ON u.id=tm.user_id WHERE tm.team_id=? ORDER BY u.id`, [teamId]);
  return rows;
}
// Parent tasks with hours: the stored parent hours, or the sum of its subtasks if that is 0.
async function loadParents(assignmentId, database = db) {
  const [rows] = await database.execute(
    "SELECT id, parent_task_id, code, title, estimated_hours FROM tasks WHERE assignment_id=? ORDER BY id", [assignmentId]);
  const subHours = {};
  rows.filter((t) => t.parent_task_id).forEach((t) => { subHours[t.parent_task_id] = (subHours[t.parent_task_id] || 0) + t.estimated_hours; });
  const parents = rows.filter((t) => !t.parent_task_id).map((t) => ({
    id: t.id, code: t.code, title: t.title, estHours: +(t.estimated_hours || subHours[t.id] || 0).toFixed(2) }));
  return { parents, subtasks: rows.filter((t) => t.parent_task_id) };
}

router.post("/assignments/:assignmentId/generate", asyncHandler(async (req, res) => {
  const a = await getAssignmentAccess(req.params.assignmentId, req.user.id);
  if (!a) return res.status(404).json({ error: "Assignment not found" });
  if (a.role !== "leader") return res.status(403).json({ error: "Group leader permission required" });
  if (!a.deadline) return res.status(400).json({ error: "Set the submission deadline first" });
  if (new Date(a.deadline).getTime() <= Date.now()) {
    return res.status(409).json({
      error: "The submission deadline has passed. Update it before generating or replacing the allocation proposal."
    });
  }
  const members = await loadMembers(a.team_id);
  const missing = members.filter((m) => !m.availability_set_at).map((m) => m.name);
  if (missing.length) return res.status(400).json({ error: "Every member must submit availability first", missing });

  const { parents, subtasks } = await loadParents(a.id);
  if (!parents.length) return res.status(400).json({ error: "The plan has no tasks" });
  const membersWithCapacity = withCapacity(members, new Date(), a.deadline);
  if (!membersWithCapacity.some((member) => member.capacity > 0)) {
    return res.status(409).json({
      error: "No team members have available capacity before the assignment deadline. Ask at least one member to set weekly availability above zero, or update the deadline, before allocation can proceed."
    });
  }
  const result = allocate(parents, membersWithCapacity);

  const conn = await db.getConnection();
  let transactionStarted = false;
  const reject = async (status, body) => {
    await conn.rollback();
    transactionStarted = false;
    return res.status(status).json(body);
  };
  try {
    await conn.beginTransaction();
    transactionStarted = true;
    const [lockedAssignments] = await conn.execute(`
      SELECT a.id,a.stage,tm.role
      FROM assignments a JOIN team_members tm ON tm.team_id=a.team_id
      WHERE a.id=? AND tm.user_id=? FOR UPDATE
    `, [a.id, req.user.id]);
    if (!lockedAssignments.length) return await reject(404, { error: "Assignment not found" });
    const lockedAssignment = lockedAssignments[0];
    if (lockedAssignment.role !== "leader") {
      return await reject(403, { error: "Group leader permission required" });
    }
    if (!["plan_approved", "allocation_proposed"].includes(lockedAssignment.stage)) {
      return await reject(409, {
        error: `Allocation needs an approved plan and cannot be regenerated after approval (stage: ${lockedAssignment.stage})`
      });
    }
    await conn.execute("DELETE al FROM task_allocations al JOIN tasks t ON t.id=al.task_id WHERE t.assignment_id=?", [a.id]);
    const owner = {};
    for (const x of result.assignments) {
      owner[x.taskId] = x.memberId;
      await conn.execute(
        "INSERT INTO task_allocations (task_id,user_id,allocated_hours,allocated_by,explanation,approved) VALUES (?,?,?,?,?,0)",
        [x.taskId, x.memberId, x.estHours, req.user.id, x.explanation]);
    }
    for (const s of subtasks) { // FR-18: subtasks follow their parent
      if (!owner[s.parent_task_id]) continue;
      await conn.execute(
        "INSERT INTO task_allocations (task_id,user_id,allocated_hours,allocated_by,explanation,approved) VALUES (?,?,?,?,?,0)",
        [s.id, owner[s.parent_task_id], s.estimated_hours, req.user.id, "Follows its parent task (same member)."]);
    }
    await conn.execute("UPDATE assignments SET stage='allocation_proposed' WHERE id=?", [a.id]);
    await conn.commit();
    transactionStarted = false;
  } catch (e) {
    if (transactionStarted) await conn.rollback();
    throw e;
  }
  finally { conn.release(); }
  res.status(201).json({ stage: "allocation_proposed", ...result });
}));

router.get("/assignments/:assignmentId", asyncHandler(async (req, res) => {
  const a = await getAssignmentAccess(req.params.assignmentId, req.user.id);
  if (!a) return res.status(404).json({ error: "Assignment not found" });
  const [rows] = await db.execute(`
    SELECT t.id AS taskId, t.code, t.title, al.user_id AS memberId, u.name AS memberName,
           al.allocated_hours AS estHours, al.explanation, al.approved
    FROM tasks t JOIN task_allocations al ON al.task_id=t.id JOIN users u ON u.id=al.user_id
    WHERE t.assignment_id=? AND t.parent_task_id IS NULL ORDER BY t.id`, [a.id]);
  const members = withCapacity(await loadMembers(a.team_id), a.start_date || new Date(), a.deadline || new Date());
  const loads = {}; rows.forEach((r) => { loads[r.memberId] = (loads[r.memberId] || 0) + r.estHours; });
  const totalWork = +rows.reduce((s, r) => s + r.estHours, 0).toFixed(2);
  res.json({ stage: a.stage, assignments: rows, ...summarize(loads, members, totalWork) });
}));

router.post("/assignments/:assignmentId/approve", asyncHandler(async (req, res) => {
  const a = await getAssignmentAccess(req.params.assignmentId, req.user.id);
  if (!a) return res.status(404).json({ error: "Assignment not found" });
  if (a.role !== "leader") return res.status(403).json({ error: "Group leader permission required" });
  const conn = await db.getConnection();
  let transactionStarted = false;
  const reject = async (status, body) => {
    await conn.rollback();
    transactionStarted = false;
    return res.status(status).json(body);
  };
  try {
    await conn.beginTransaction();
    transactionStarted = true;
    const [lockedAssignments] = await conn.execute(`
      SELECT a.id,a.stage,tm.role
      FROM assignments a JOIN team_members tm ON tm.team_id=a.team_id
      WHERE a.id=? AND tm.user_id=? FOR UPDATE
    `, [a.id, req.user.id]);
    if (!lockedAssignments.length) return await reject(404, { error: "Assignment not found" });
    const lockedAssignment = lockedAssignments[0];
    if (lockedAssignment.role !== "leader") {
      return await reject(403, { error: "Group leader permission required" });
    }
    if (lockedAssignment.stage !== "allocation_proposed") {
      return await reject(409, { error: `Nothing to approve (stage: ${lockedAssignment.stage})` });
    }
    const { parents } = await loadParents(a.id, conn);
    const [assigned] = await conn.execute(
      "SELECT COUNT(*) AS n FROM task_allocations al JOIN tasks t ON t.id=al.task_id WHERE t.assignment_id=? AND t.parent_task_id IS NULL",
      [a.id]
    );
    if (Number(assigned[0].n) !== parents.length) {
      return await reject(400, { error: "Every parent task must be assigned before approval" });
    }
    await conn.execute("UPDATE task_allocations al JOIN tasks t ON t.id=al.task_id SET al.approved=1 WHERE t.assignment_id=?", [a.id]);
    await conn.execute("UPDATE assignments SET stage='allocation_approved', start_date=CURDATE() WHERE id=?", [a.id]);
    await conn.commit();
    transactionStarted = false;
  } catch (e) {
    if (transactionStarted) await conn.rollback();
    throw e;
  }
  finally { conn.release(); }
  res.json({ message: "Allocation approved", stage: "allocation_approved" });
}));
module.exports = router;
