const router = require("express").Router();
const { z } = require("zod");
const db = require("../config/db");
const asyncHandler = require("../utils/asyncHandler");
const validate = require("../middleware/validation");
const { getBlockingPrerequisites, getIncompleteSubtasks } = require("../services/taskReadiness");
const { withCapacity } = require("../services/allocation");

async function getAssignmentAccess(assignmentId, userId) {
  const [rows] = await db.execute(`
    SELECT a.id, a.team_id, tm.role FROM assignments a
    JOIN team_members tm ON tm.team_id=a.team_id
    WHERE a.id=? AND tm.user_id=?
  `, [assignmentId, userId]);
  return rows[0];
}

router.post("/", validate(z.object({ body: z.object({
  assignmentId: z.number().int().positive(),
  parentTaskId: z.number().int().positive().nullable().optional(),
  title: z.string().trim().min(2).max(180),
  description: z.string().max(10000).optional(),
  estimatedHours: z.number().min(0).max(10000).default(0),
  startDate: z.string().date().optional(),
  dueDate: z.string().date().optional(),
  priority: z.enum(["low","medium","high","urgent"]).default("medium")
})})), asyncHandler(async (req, res) => {
  const b = req.validated.body;
  const access = await getAssignmentAccess(b.assignmentId, req.user.id);
  if (!access || access.role !== "leader") return res.status(403).json({ error: "Team leader permission required" });
  if (b.parentTaskId) {
    const [parent] = await db.execute(
      "SELECT id FROM tasks WHERE id=? AND assignment_id=?",
      [b.parentTaskId, b.assignmentId]
    );
    if (!parent.length) return res.status(400).json({ error: "Parent task must belong to the same assignment" });
  }
  const [result] = await db.execute(`
    INSERT INTO tasks (assignment_id,parent_task_id,title,description,estimated_hours,start_date,due_date,priority,created_by)
    VALUES (?,?,?,?,?,?,?,?,?)
  `, [b.assignmentId, b.parentTaskId || null, b.title, b.description || null, b.estimatedHours,
      b.startDate || null, b.dueDate || null, b.priority, req.user.id]);
  res.status(201).json({ task: { id: result.insertId, ...b } });
}));

router.patch("/:id", asyncHandler(async (req, res) => {
  const allowed = z.object({
    title: z.string().trim().min(2).max(180).optional(),
    description: z.string().max(10000).nullable().optional(),
    estimatedHours: z.number().min(0).max(10000).optional(),
    startDate: z.string().date().nullable().optional(),
    dueDate: z.string().date().nullable().optional(),
    status: z.enum(["todo","in_progress","blocked","done"]).optional(),
    priority: z.enum(["low","medium","high","urgent"]).optional()
  }).strict();
  const b = allowed.parse(req.body);
  if (!Object.keys(b).length) return res.status(400).json({ error: "No task fields supplied" });
  const [rows] = await db.execute(`
    SELECT t.id, t.status, a.team_id, tm.role, al.user_id
    FROM tasks t JOIN assignments a ON a.id=t.assignment_id
    JOIN team_members tm ON tm.team_id=a.team_id AND tm.user_id=?
    LEFT JOIN task_allocations al ON al.task_id=t.id
    WHERE t.id=?
  `, [req.user.id, req.params.id]);
  if (!rows.length) return res.status(404).json({ error: "Task not found" });
  const task = rows[0];
  if (task.role !== "leader" && Number(task.user_id) !== Number(req.user.id)) {
    return res.status(403).json({ error: "You cannot update this task" });
  }
  if (b.status === "done") {
    const incompleteSubtasks = await getIncompleteSubtasks(req.params.id);
    if (incompleteSubtasks.length) {
      return res.status(409).json({
        error: "A parent task cannot be marked done until all its subtasks are completed.",
        incompleteSubtasks
      });
    }
  }
  if (b.status === "in_progress" && task.status !== "in_progress") {
    const blockingPrerequisites = await getBlockingPrerequisites(req.params.id);
    if (blockingPrerequisites.length) {
      return res.status(409).json({
        error: "This task cannot start until all prerequisite tasks are completed.",
        blockingPrerequisites
      });
    }
  }
  const columns = { title:"title", description:"description", estimatedHours:"estimated_hours",
    startDate:"start_date", dueDate:"due_date", status:"status", priority:"priority" };
  const sets = Object.keys(b).map(k => `${columns[k]}=?`);
  const values = Object.keys(b).map(k => b[k] === "" ? null : b[k]);
  await db.execute(`UPDATE tasks SET ${sets.join(",")} WHERE id=?`, [...values, req.params.id]);
  res.json({ message: "Task updated" });
}));

router.post("/:id/dependencies", asyncHandler(async (req, res) => {
  const { dependsOnTaskId } = z.object({ dependsOnTaskId: z.number().int().positive() }).parse(req.body);
  const [taskRows] = await db.execute(`
    SELECT t.assignment_id, tm.role FROM tasks t
    JOIN assignments a ON a.id=t.assignment_id
    JOIN team_members tm ON tm.team_id=a.team_id AND tm.user_id=?
    WHERE t.id=?
  `, [req.user.id, req.params.id]);
  if (!taskRows.length || taskRows[0].role !== "leader") return res.status(403).json({ error: "Team leader permission required" });
  const [depRows] = await db.execute("SELECT assignment_id FROM tasks WHERE id=?", [dependsOnTaskId]);
  if (!depRows.length || Number(depRows[0].assignment_id) !== Number(taskRows[0].assignment_id)) {
    return res.status(400).json({ error: "Dependency must be in the same assignment" });
  }
  if (Number(dependsOnTaskId) === Number(req.params.id)) return res.status(400).json({ error: "A task cannot depend on itself" });
  await db.execute("INSERT INTO task_dependencies (task_id,depends_on_task_id) VALUES (?,?)", [req.params.id, dependsOnTaskId]);
  res.status(201).json({ message: "Dependency added" });
}));

router.post("/:id/allocate", asyncHandler(async (req, res) => {
  const { userId, allocatedHours } = z.object({
    userId: z.number().int().positive(),
    allocatedHours: z.number().min(0).max(10000)
  }).parse(req.body);
  const [rows] = await db.execute(`
    SELECT t.id, t.parent_task_id, t.estimated_hours, a.id AS assignment_id, a.stage, a.team_id,
           a.deadline, tm.role AS actor_role,
           member.user_id AS member_id, member.weekly_capacity_hours
    FROM tasks t JOIN assignments a ON a.id=t.assignment_id
    JOIN team_members tm ON tm.team_id=a.team_id AND tm.user_id=?
    JOIN team_members member ON member.team_id=a.team_id AND member.user_id=?
    WHERE t.id=?
  `, [req.user.id, userId, req.params.id]);
  if (!rows.length || rows[0].actor_role !== "leader") return res.status(403).json({ error: "Leader and team-member access required" });
  if (rows[0].parent_task_id) return res.status(400).json({ error: "Allocate the parent task; its subtasks stay with the same member" });
  const conn = await db.getConnection();
  let transactionStarted = false;
  let current;
  let total;
  let weeklyCapacityHours;
  let capacity;
  let projectedHours;
  let warning;
  const reject = async (status, body) => {
    await conn.rollback();
    transactionStarted = false;
    return res.status(status).json(body);
  };
  try {
    await conn.beginTransaction();
    transactionStarted = true;
    const [lockedAssignments] = await conn.execute(`
      SELECT a.id,a.stage,actor.role AS actor_role,member.user_id AS member_id
      FROM assignments a
      JOIN tasks t ON t.assignment_id=a.id
      JOIN team_members actor ON actor.team_id=a.team_id AND actor.user_id=?
      JOIN team_members member ON member.team_id=a.team_id AND member.user_id=?
      WHERE a.id=? AND t.id=? FOR UPDATE
    `, [req.user.id, userId, rows[0].assignment_id, req.params.id]);
    if (!lockedAssignments.length || lockedAssignments[0].actor_role !== "leader") {
      return await reject(403, { error: "Leader and team-member access required" });
    }
    if (!["plan_approved", "allocation_proposed"].includes(lockedAssignments[0].stage)) {
      return await reject(409, {
        error: `Manual reassignment is only allowed before the allocation is approved (stage: ${lockedAssignments[0].stage})`
      });
    }

    const [subtasks] = await conn.execute(
      "SELECT id, estimated_hours FROM tasks WHERE parent_task_id=?",
      [req.params.id]
    );
    const taskIds = [Number(req.params.id), ...subtasks.map(t => Number(t.id))];
    const [workloadRows] = await conn.execute(`
      SELECT COALESCE(SUM(al.allocated_hours),0) AS hours
      FROM task_allocations al JOIN tasks t ON t.id=al.task_id
      JOIN assignments a ON a.id=t.assignment_id
      WHERE al.user_id=? AND a.team_id=? AND t.parent_task_id IS NULL AND t.id<>?
    `, [userId, rows[0].team_id, req.params.id]);
    current = Number(workloadRows[0].hours || 0);
    const subtaskHours = subtasks.reduce((sum, task) => sum + Number(task.estimated_hours || 0), 0);
    const taskHours = Number(rows[0].estimated_hours) || subtaskHours;
    total = allocatedHours || taskHours;
    weeklyCapacityHours = Number(rows[0].weekly_capacity_hours);
    capacity = withCapacity(
      [{ id: userId, weeklyHours: weeklyCapacityHours }],
      new Date(),
      rows[0].deadline || new Date()
    )[0].capacity;
    projectedHours = current + total;
    warning = projectedHours > capacity;

    for (const taskId of taskIds) {
      const [h] = await conn.execute("SELECT estimated_hours FROM tasks WHERE id=?", [taskId]);
      await conn.execute(`
        INSERT INTO task_allocations (task_id,user_id,allocated_hours,allocated_by,explanation,approved)
        VALUES (?,?,?,?,?,0)
        ON DUPLICATE KEY UPDATE user_id=VALUES(user_id), allocated_hours=VALUES(allocated_hours), allocated_by=VALUES(allocated_by),
          explanation=VALUES(explanation), approved=0
      `, [taskId, userId, taskId === Number(req.params.id) ? total : Number(h[0].estimated_hours), req.user.id,
          taskId === Number(req.params.id) ? "Assigned by the group leader." : "Follows its parent task (same member)."]);
    }
    await conn.execute("UPDATE assignments SET stage='allocation_proposed' WHERE id=?", [rows[0].assignment_id]);
    await conn.commit();
    transactionStarted = false;
  } catch (e) {
    if (transactionStarted) await conn.rollback();
    throw e;
  }
  finally { conn.release(); }
  res.json({
    message: "Task and subtasks allocated",
    allocation: {
      userId,
      allocatedHours: total,
      currentHours: current,
      weeklyCapacityHours,
      capacityHours: capacity,
      projectedHours
    },
    warning: warning
      ? "This allocation exceeds the member's capacity available before the assignment deadline. Leader review is recommended."
      : null
  });
}));

router.get("/assignment/:assignmentId/workload", asyncHandler(async (req, res) => {
  const [assignmentRows] = await db.execute(`
    SELECT a.team_id, a.deadline, a.start_date FROM assignments a JOIN team_members tm ON tm.team_id=a.team_id
    WHERE a.id=? AND tm.user_id=?
  `, [req.params.assignmentId, req.user.id]);
  if (!assignmentRows.length) return res.status(404).json({ error: "Assignment not found" });
  const assignment = assignmentRows[0];
  const [rows] = await db.execute(`
    SELECT u.id AS user_id,u.name,tm.weekly_capacity_hours,
      COALESCE((
        SELECT SUM(al.allocated_hours)
        FROM task_allocations al JOIN tasks t ON t.id=al.task_id
        WHERE al.user_id=u.id AND t.assignment_id=? AND t.parent_task_id IS NULL
      ),0) AS allocated_hours
    FROM team_members tm JOIN users u ON u.id=tm.user_id
    WHERE tm.team_id=?
    GROUP BY u.id,u.name,tm.weekly_capacity_hours
    ORDER BY allocated_hours ASC
  `, [req.params.assignmentId, assignment.team_id]);
  const members = withCapacity(rows.map((row) => ({
    id: row.user_id,
    weeklyHours: Number(row.weekly_capacity_hours)
  })), new Date(), assignment.deadline || new Date());
  res.json({ workload: rows.map((row, index) => {
    const allocatedHours = Number(row.allocated_hours || 0);
    const capacityHours = members[index].capacity;
    return {
      ...row,
      weekly_capacity_hours: Number(row.weekly_capacity_hours),
      allocated_hours: allocatedHours,
      capacity_hours: capacityHours,
      remaining_hours: Math.max(0, capacityHours - allocatedHours)
    };
  }) });
}));

router.post("/:id/progress", asyncHandler(async (req, res) => {
  const { progressPercent, note } = z.object({
    progressPercent: z.number().int().min(0).max(100),
    note: z.string().max(1000).optional()
  }).parse(req.body);
  const [rows] = await db.execute(`
    SELECT t.id, t.status, al.user_id, tm.role FROM tasks t
    JOIN assignments a ON a.id=t.assignment_id
    JOIN team_members tm ON tm.team_id=a.team_id AND tm.user_id=?
    LEFT JOIN task_allocations al ON al.task_id=t.id
    WHERE t.id=?
  `, [req.user.id, req.params.id]);
  if (!rows.length) return res.status(404).json({ error: "Task not found" });
  if (rows[0].role !== "leader" && Number(rows[0].user_id) !== Number(req.user.id)) {
    return res.status(403).json({ error: "Only the assigned member or team leader can report progress" });
  }
  if (progressPercent === 100) {
    const incompleteSubtasks = await getIncompleteSubtasks(req.params.id);
    if (incompleteSubtasks.length) {
      return res.status(409).json({
        error: "A parent task cannot be marked done until all its subtasks are completed.",
        incompleteSubtasks
      });
    }
  }
  if (progressPercent > 0 && progressPercent < 100 && rows[0].status !== "in_progress") {
    const blockingPrerequisites = await getBlockingPrerequisites(req.params.id);
    if (blockingPrerequisites.length) {
      return res.status(409).json({
        error: "This task cannot start until all prerequisite tasks are completed.",
        blockingPrerequisites
      });
    }
  }
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute(
      "INSERT INTO progress_updates (task_id,user_id,progress_percent,note) VALUES (?,?,?,?)",
      [req.params.id, req.user.id, progressPercent, note || null]
    );
    const status = progressPercent === 100 ? "done" : progressPercent > 0 ? "in_progress" : "todo";
    await conn.execute("UPDATE tasks SET status=? WHERE id=?", [status, req.params.id]);
    await conn.commit();
  } catch (e) { await conn.rollback(); throw e; }
  finally { conn.release(); }
  res.status(201).json({ message: "Progress recorded" });
}));
module.exports = router;
