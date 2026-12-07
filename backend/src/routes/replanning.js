const router = require("express").Router();
const { z } = require("zod");
const db = require("../config/db");
const asyncHandler = require("../utils/asyncHandler");
const validate = require("../middleware/validation");
const { generateReplanningSchedule } = require("../services/replanningService");

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function isRealDateOnly(value) {
  if (!DATE_ONLY.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 1000) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

function toDateOnly(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
}

router.post("/assignments/:assignmentId/delay-reports", validate(z.object({
  params: z.object({ assignmentId: z.coerce.number().int().positive() }),
  body: z.object({
    taskId: z.number().int().positive(),
    newDueDate: z.string().refine(isRealDateOnly, "Expected a real calendar date in YYYY-MM-DD format"),
    reason: z.string().trim().min(1).max(500)
  }).strict()
})), asyncHandler(async (req, res) => {
  const { assignmentId } = req.validated.params;
  const { taskId, newDueDate, reason } = req.validated.body;
  const [tasks] = await db.execute(`
    SELECT t.id,t.parent_task_id,t.due_date
    FROM tasks t
    JOIN assignments a ON a.id=t.assignment_id
    JOIN team_members tm ON tm.team_id=a.team_id AND tm.user_id=?
    WHERE t.id=? AND a.id=?
  `, [req.user.id, taskId, assignmentId]);
  if (!tasks.length) return res.status(404).json({ error: "Task or assignment not found" });

  const task = tasks[0];
  if (task.parent_task_id !== null) {
    return res.status(400).json({ error: "Delay reports must target a parent task" });
  }

  const oldDueDate = toDateOnly(task.due_date);
  if (oldDueDate && newDueDate <= oldDueDate) {
    return res.status(409).json({ error: "The proposed due date must be later than the task's current due date" });
  }

  const [result] = await db.execute(`
    INSERT INTO delay_reports (task_id,reported_by,old_due_date,new_due_date,reason)
    VALUES (?,?,?,?,?)
  `, [taskId, req.user.id, oldDueDate, newDueDate, reason]);
  res.status(201).json({
    delayReport: {
      id: result.insertId,
      assignmentId,
      taskId,
      reportedBy: req.user.id,
      oldDueDate,
      newDueDate,
      reason
    }
  });
}));

router.post("/assignments/:assignmentId/proposals", validate(z.object({
  params: z.object({ assignmentId: z.coerce.number().int().positive() }),
  body: z.object({ delayReportId: z.number().int().positive() }).strict()
})), asyncHandler(async (req, res) => {
  const { assignmentId } = req.validated.params;
  const { delayReportId } = req.validated.body;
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

    // Lock the assignment row so simultaneous proposal requests serialize.
    const [access] = await conn.execute(`
      SELECT a.id,a.team_id,a.deadline,tm.role
      FROM assignments a JOIN team_members tm ON tm.team_id=a.team_id
      WHERE a.id=? AND tm.user_id=? FOR UPDATE
    `, [assignmentId, req.user.id]);
    if (!access.length) return await reject(404, { error: "Assignment not found" });
    const assignment = access[0];

    const [reports] = await conn.execute(`
      SELECT dr.id,dr.task_id,dr.reported_by,dr.old_due_date,dr.new_due_date,dr.reason,
        t.parent_task_id,t.status,t.due_date
      FROM delay_reports dr JOIN tasks t ON t.id=dr.task_id
      WHERE dr.id=? AND t.assignment_id=? FOR UPDATE
    `, [delayReportId, assignmentId]);
    if (!reports.length) return await reject(404, { error: "Delay report not found" });
    const delayReport = reports[0];
    if (delayReport.parent_task_id !== null) {
      return await reject(409, { error: "The delay report does not identify a valid parent task" });
    }
    if (delayReport.status === "done") {
      return await reject(409, { error: "A completed task cannot be re-planned" });
    }

    const currentDueDate = toDateOnly(delayReport.due_date);
    const reportOldDueDate = toDateOnly(delayReport.old_due_date);
    if (currentDueDate !== reportOldDueDate) {
      return await reject(409, { error: "This delay report is stale because the task due date has changed" });
    }
    const reportedDueDate = toDateOnly(delayReport.new_due_date);
    if (!reportedDueDate || (currentDueDate && reportedDueDate <= currentDueDate)) {
      return await reject(409, { error: "The delay report has an invalid proposed due date" });
    }

    const [proposals] = await conn.execute(
      "SELECT id,status,proposed_changes FROM replanning_proposals WHERE assignment_id=? ORDER BY id",
      [assignmentId]
    );
    if (proposals.some((proposal) => proposal.status === "pending")) {
      return await reject(409, { error: "A re-planning proposal is already pending leader review" });
    }
    const reportAlreadyReviewed = proposals.some((proposal) => {
      if (proposal.status === "pending") return false;
      let changes = proposal.proposed_changes;
      if (typeof changes === "string") {
        try { changes = JSON.parse(changes); } catch { return false; }
      }
      return Array.isArray(changes) && changes.some((change) => Number(change.delayReportId) === delayReportId);
    });
    if (reportAlreadyReviewed) {
      return await reject(409, { error: "This delay report has already been reviewed" });
    }

    if (!assignment.deadline) {
      return await reject(409, {
        error: "A revised schedule cannot be generated until the assignment deadline is set",
        code: "ASSIGNMENT_DEADLINE_REQUIRED"
      });
    }

    const [taskRows] = await conn.execute(`
      SELECT t.id,t.title,t.status,t.estimated_hours,t.start_date,t.due_date,
        tm.user_id AS assignee_id,tm.weekly_capacity_hours
      FROM tasks t JOIN assignments a ON a.id=t.assignment_id
      LEFT JOIN task_allocations al ON al.task_id=t.id
      LEFT JOIN team_members tm ON tm.team_id=a.team_id AND tm.user_id=al.user_id
      WHERE t.assignment_id=? AND t.parent_task_id IS NULL
      ORDER BY t.id
    `, [assignmentId]);
    const [progressRows] = await conn.execute(`
      SELECT latest.task_id,latest.progress_percent,latest.parent_task_id,
        latest.estimated_hours,latest.status FROM (
        SELECT p.task_id,p.progress_percent,
          t.parent_task_id,t.estimated_hours,t.status,
        ROW_NUMBER() OVER (PARTITION BY p.task_id ORDER BY p.reported_at DESC,p.id DESC) AS rn
        FROM progress_updates p JOIN tasks t ON t.id=p.task_id
        WHERE t.assignment_id=?
      ) latest WHERE latest.rn=1
    `, [assignmentId]);
    const [subtaskRows] = await conn.execute(`
      SELECT t.id,t.parent_task_id,t.estimated_hours,t.status
      FROM tasks t
      WHERE t.assignment_id=? AND t.parent_task_id IS NOT NULL
      ORDER BY t.parent_task_id,t.id
    `, [assignmentId]);
    const [dependencies] = await conn.execute(`
      SELECT d.task_id,d.depends_on_task_id
      FROM task_dependencies d JOIN tasks t ON t.id=d.task_id
      WHERE t.assignment_id=? AND t.parent_task_id IS NULL
    `, [assignmentId]);

    const latestProgressByTask = Object.fromEntries(progressRows.map((row) => [
      Number(row.task_id), Number(row.progress_percent)
    ]));
    const progressByTaskId = new Map(progressRows.map((row) => [Number(row.task_id), Number(row.progress_percent)]));
    const subtaskProgressByParent = {};
    for (const subtask of subtaskRows) {
      const parentId = Number(subtask.parent_task_id);
      const progressPercent = progressByTaskId.get(Number(subtask.id));
      (subtaskProgressByParent[parentId] ||= []).push({
        estimatedHours: Number(subtask.estimated_hours),
        status: subtask.status,
        progressPercent: progressPercent == null ? null : Number(progressPercent),
        hasProgressRecord: progressPercent != null
      });
    }
    for (const [parentId, subtasks] of Object.entries(subtaskProgressByParent)) {
      if (!subtasks.some((subtask) => subtask.hasProgressRecord)) delete subtaskProgressByParent[parentId];
      else for (const subtask of subtasks) delete subtask.hasProgressRecord;
    }
    const schedule = generateReplanningSchedule({
      assignmentDeadline: assignment.deadline,
      asOfDate: new Date(),
      delayReport: { taskId: Number(delayReport.task_id), proposedNewDueDate: reportedDueDate },
      tasks: taskRows.map((task) => ({
        id: Number(task.id),
        title: task.title,
        status: task.status,
        estimatedHours: task.estimated_hours == null ? null : Number(task.estimated_hours),
        startDate: task.start_date,
        dueDate: task.due_date,
        assigneeId: task.assignee_id == null ? null : Number(task.assignee_id),
        weeklyCapacityHours: task.weekly_capacity_hours == null ? null : Number(task.weekly_capacity_hours)
      })),
      latestProgressByTask,
      subtaskProgressByParent,
      dependencies
    });

    if (!schedule.feasible) {
      return await reject(409, {
        error: schedule.error?.message || "A reliable revised schedule cannot be generated",
        code: schedule.error?.code || "REPLANNING_INFEASIBLE",
        warnings: schedule.warnings
      });
    }

    const changes = schedule.changes.map((change) => ({ ...change, delayReportId }));
    const [result] = await conn.execute(`
      INSERT INTO replanning_proposals (assignment_id,requested_by,reason,proposed_changes)
      VALUES (?,?,?,?)
    `, [assignmentId, req.user.id, delayReport.reason || `Delay report ${delayReportId}`, JSON.stringify(changes)]);
    await conn.commit();
    transactionStarted = false;
    res.status(201).json({
      proposal: {
        id: result.insertId,
        status: "pending",
        delayReportId,
        changes,
        feasible: schedule.feasible,
        warnings: schedule.warnings
      }
    });
  } catch (error) {
    if (transactionStarted) await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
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
    const [rows] = await conn.execute(`
      SELECT p.*,a.team_id,tm.role FROM replanning_proposals p
      JOIN assignments a ON a.id=p.assignment_id
      JOIN team_members tm ON tm.team_id=a.team_id AND tm.user_id=?
      WHERE p.id=? FOR UPDATE
    `, [req.user.id, req.params.proposalId]);
    if (!rows.length) return await reject(404, { error: "Proposal not found" });
    const proposal = rows[0];
    if (proposal.role !== "leader") {
      return await reject(403, { error: "Only the team leader can review proposals" });
    }
    if (proposal.status !== "pending") {
      return await reject(409, { error: "Proposal has already been reviewed" });
    }

    if (decision === "approved") {
      const changes = typeof proposal.proposed_changes === "string"
        ? JSON.parse(proposal.proposed_changes) : proposal.proposed_changes;
      for (const change of changes) {
        const [taskRows] = await conn.execute(
          "SELECT id,status,due_date FROM tasks WHERE id=? AND assignment_id=? FOR UPDATE",
          [change.taskId, proposal.assignment_id]
        );
        if (!taskRows.length) {
          return await reject(409, { error: `Task ${change.taskId} changed since this proposal was generated. Generate a new proposal.` });
        }
        const currentTask = taskRows[0];
        if (currentTask.status === "done") {
          return await reject(409, { error: `Task ${change.taskId} is now completed. The proposal is stale; generate a new proposal.` });
        }
        if (toDateOnly(currentTask.due_date) !== toDateOnly(change.previousDueDate)) {
          return await reject(409, { error: `Task ${change.taskId}'s due date changed since this proposal was generated. Generate a new proposal.` });
        }
        const [updatedTask] = await conn.execute(
          "UPDATE tasks SET due_date=? WHERE id=? AND assignment_id=? AND status<>?",
          [change.proposedDueDate, change.taskId, proposal.assignment_id, "done"]
        );
        if (updatedTask.affectedRows !== 1) {
          return await reject(409, { error: `Task ${change.taskId} changed while the proposal was being approved. Generate a new proposal.` });
        }
      }
    }
    const [reviewResult] = await conn.execute(
      "UPDATE replanning_proposals SET status=?,reviewed_by=?,reviewed_at=NOW() WHERE id=? AND status=?",
      [decision, req.user.id, req.params.proposalId, "pending"]
    );
    if (reviewResult.affectedRows !== 1) {
      return await reject(409, { error: "Proposal has already been reviewed" });
    }
    await conn.commit();
    transactionStarted = false;
  } catch (e) {
    if (transactionStarted) await conn.rollback();
    throw e;
  }
  finally { conn.release(); }
  res.json({ message: `Proposal ${decision}`, status: decision });
}));
module.exports = router;
