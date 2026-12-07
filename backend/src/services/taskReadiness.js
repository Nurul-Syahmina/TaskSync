const db = require("../config/db");

async function getBlockingPrerequisites(taskId, database = db) {
  const [rows] = await database.execute(`
    SELECT prerequisite.id, prerequisite.title, prerequisite.status,
      CASE WHEN prerequisite.parent_task_id IS NULL AND EXISTS (
        SELECT 1 FROM tasks subtask
        WHERE subtask.parent_task_id=prerequisite.id AND subtask.status <> 'done'
      ) THEN 1 ELSE 0 END AS has_incomplete_subtasks
    FROM task_dependencies dependency
    JOIN tasks prerequisite ON prerequisite.id=dependency.depends_on_task_id
    WHERE dependency.task_id=?
    ORDER BY prerequisite.id
  `, [taskId]);

  return rows
    .filter((task) => task.status !== "done" || Number(task.has_incomplete_subtasks) > 0)
    .map(({ id, title, status }) => ({ id: Number(id), title, status }));
}

async function getIncompleteSubtasks(parentTaskId, database = db) {
  const [rows] = await database.execute(`
    SELECT id, title, status FROM tasks
    WHERE parent_task_id=? AND status <> 'done'
    ORDER BY id
  `, [parentTaskId]);
  return rows.map(({ id, title, status }) => ({ id: Number(id), title, status }));
}

module.exports = { getBlockingPrerequisites, getIncompleteSubtasks };
