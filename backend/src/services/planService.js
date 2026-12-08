const db = require("../config/db");
const planSchema = require("./planSchema");
const checkPlan = require("./planValidation");
const geminiService = require("./geminiService");
const toDeadline = require("../utils/deadline");

class PlanValidationError extends Error {
  constructor(message, status = 400, code = "PLAN_INVALID") {
    super(message);
    this.name = "PlanValidationError";
    this.status = status;
    this.code = code;
  }
}

function validatePlan(input, status = 400) {
  const result = planSchema.safeParse(input);
  if (!result.success) {
    throw new PlanValidationError("The plan does not match the required TaskSync format.", status, "PLAN_SCHEMA_INVALID");
  }
  const dependencyError = checkPlan(result.data.parentTasks);
  if (dependencyError) throw new PlanValidationError(dependencyError, status, "PLAN_DEPENDENCY_INVALID");
  return result.data;
}

async function savePlan({ assignmentId, userId, plan, database = db }) {
  const conn = await database.getConnection();
  let transactionStarted = false;
  try {
    await conn.beginTransaction();
    transactionStarted = true;
    await conn.execute("DELETE FROM tasks WHERE assignment_id=?", [assignmentId]);
    const ids = {};
    for (const [i, parent] of plan.parentTasks.entries()) {
      const hours = +parent.subtasks.reduce((sum, subtask) => sum + subtask.estHours, 0).toFixed(2);
      const [parentResult] = await conn.execute(
        "INSERT INTO tasks (assignment_id,parent_task_id,code,title,estimated_hours,position,created_by) VALUES (?,?,?,?,?,?,?)",
        [assignmentId, null, parent.code, parent.title, hours, i, userId]
      );
      ids[parent.code] = parentResult.insertId;
      for (const [j, subtask] of parent.subtasks.entries()) {
        await conn.execute(
          "INSERT INTO tasks (assignment_id,parent_task_id,title,estimated_hours,position,created_by) VALUES (?,?,?,?,?,?)",
          [assignmentId, parentResult.insertId, subtask.title, subtask.estHours, j, userId]
        );
      }
    }
    for (const parent of plan.parentTasks) {
      for (const dependencyCode of parent.dependsOn) {
        await conn.execute(
          "INSERT INTO task_dependencies (task_id, depends_on_task_id) VALUES (?,?)",
          [ids[parent.code], ids[dependencyCode]]
        );
      }
    }
    await conn.execute(
      "UPDATE assignments SET requirements=?, grading_criteria=?, deadline=COALESCE(deadline, ?), stage='plan_generated' WHERE id=?",
      [JSON.stringify(plan.requirements), JSON.stringify(plan.gradingCriteria), toDeadline(plan.deadline), assignmentId]
    );
    await conn.commit();
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
  return { stage: "plan_generated", parentTasks: plan.parentTasks.length };
}

async function generateAndSavePlan({ assignmentId, userId, briefText, generatePlan = geminiService.generatePlan, database = db }) {
  // Generate and validate fully before opening the database transaction. An
  // AI or validation failure therefore leaves any existing plan untouched.
  const rawPlan = await generatePlan(briefText);
  const plan = validatePlan(rawPlan, 502);
  const saved = await savePlan({ assignmentId, userId, plan, database });
  return { plan, ...saved };
}

module.exports = { validatePlan, savePlan, generateAndSavePlan, PlanValidationError };
