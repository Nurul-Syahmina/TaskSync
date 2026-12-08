const test = require("node:test");
const assert = require("node:assert/strict");
const db = require("../src/config/db");
const taskRoutes = require("../src/routes/tasks");

async function callTaskRoute({ method, path, body, prerequisites = [], incompleteSubtasks = [], currentStatus = "todo" }) {
  const originalExecute = db.execute;
  const originalGetConnection = db.getConnection;
  const writes = [];

  db.execute = async (sql, values) => {
    if (sql.includes("FROM task_dependencies")) return [prerequisites, []];
    if (sql.includes("WHERE parent_task_id=? AND status <> 'done'")) return [incompleteSubtasks, []];
    if (sql.includes("LEFT JOIN task_allocations al") && sql.includes("WHERE t.id=?")) {
      return [[{ id: 20, status: currentStatus, team_id: 3, role: "member", user_id: 7 }], []];
    }
    if (sql.includes("SELECT t.id, al.user_id, tm.role FROM tasks t")) {
      return [[{ id: 20, status: currentStatus, user_id: 7, role: "member" }], []];
    }
    writes.push({ sql, values });
    return [{ affectedRows: 1 }, []];
  };

  db.getConnection = async () => ({
    beginTransaction: async () => writes.push("BEGIN"),
    execute: async (sql, values) => {
      writes.push({ sql, values });
      return [{ affectedRows: 1 }, []];
    },
    commit: async () => writes.push("COMMIT"),
    rollback: async () => writes.push("ROLLBACK"),
    release: () => writes.push("RELEASE")
  });

  try {
    const route = taskRoutes.stack.find((layer) =>
      layer.route?.path === path && layer.route.methods[method]
    )?.route;
    assert.ok(route, `${method.toUpperCase()} ${path} route should exist`);
    const handler = route.stack[0].handle;
    let statusCode = 200;
    let responseBody;
    let routeError;
    const req = { params: { id: "20" }, user: { id: 7 }, body };
    const res = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(value) {
        responseBody = value;
        return this;
      }
    };

    await handler(req, res, (error) => {
      routeError = error;
    });
    if (routeError) throw routeError;
    return { statusCode, responseBody, writes };
  } finally {
    db.execute = originalExecute;
    db.getConnection = originalGetConnection;
  }
}

const completedPrerequisite = { id: 10, title: "Requirements Analysis", status: "done", has_incomplete_subtasks: 0 };

test("PATCH allows starting a task when all prerequisites are complete", async () => {
  const result = await callTaskRoute({
    method: "patch",
    path: "/:id",
    body: { status: "in_progress" },
    prerequisites: [completedPrerequisite]
  });

  assert.equal(result.statusCode, 200);
  assert.ok(result.writes.some((write) => typeof write === "object" && write.sql.startsWith("UPDATE tasks SET status=?")));
});

test("PATCH rejects starting a task and identifies its incomplete prerequisite", async () => {
  const result = await callTaskRoute({
    method: "patch",
    path: "/:id",
    body: { status: "in_progress" },
    prerequisites: [{ id: 11, title: "Requirements Analysis", status: "in_progress", has_incomplete_subtasks: 0 }]
  });

  assert.equal(result.statusCode, 409);
  assert.match(result.responseBody.error, /prerequisite tasks are completed/i);
  assert.deepEqual(result.responseBody.blockingPrerequisites, [
    { id: 11, title: "Requirements Analysis", status: "in_progress" }
  ]);
  assert.deepEqual(result.writes, []);
});

test("progress route rejects starting when one of multiple prerequisites is incomplete", async () => {
  const result = await callTaskRoute({
    method: "post",
    path: "/:id/progress",
    body: { progressPercent: 25 },
    prerequisites: [
      completedPrerequisite,
      { id: 12, title: "Database Design", status: "todo", has_incomplete_subtasks: 0 }
    ]
  });

  assert.equal(result.statusCode, 409);
  assert.deepEqual(result.responseBody.blockingPrerequisites, [
    { id: 12, title: "Database Design", status: "todo" }
  ]);
  assert.deepEqual(result.writes, []);
});

test("progress route allows starting when all prerequisites are complete", async () => {
  const result = await callTaskRoute({
    method: "post",
    path: "/:id/progress",
    body: { progressPercent: 25 },
    prerequisites: [completedPrerequisite]
  });

  assert.equal(result.statusCode, 201);
  assert.ok(result.writes.includes("BEGIN"));
  assert.ok(result.writes.some((write) => typeof write === "object" && write.sql.startsWith("UPDATE tasks SET status=?")));
  assert.ok(result.writes.includes("COMMIT"));
});

test("an already-started task can continue after a prerequisite is reopened", async () => {
  const result = await callTaskRoute({
    method: "post",
    path: "/:id/progress",
    body: { progressPercent: 60 },
    currentStatus: "in_progress",
    prerequisites: [{ id: 11, title: "Requirements Analysis", status: "todo", has_incomplete_subtasks: 0 }]
  });

  assert.equal(result.statusCode, 201);
  assert.ok(result.writes.includes("COMMIT"));
});

test("an already-started task can be completed after a prerequisite is reopened", async () => {
  const result = await callTaskRoute({
    method: "post",
    path: "/:id/progress",
    body: { progressPercent: 100 },
    currentStatus: "in_progress",
    prerequisites: [{ id: 11, title: "Requirements Analysis", status: "todo", has_incomplete_subtasks: 0 }]
  });

  assert.equal(result.statusCode, 201);
  assert.ok(result.writes.includes("COMMIT"));
});

test("PATCH allows an already-started task to be completed after a prerequisite is reopened", async () => {
  const result = await callTaskRoute({
    method: "patch",
    path: "/:id",
    body: { status: "done" },
    currentStatus: "in_progress",
    prerequisites: [{ id: 11, title: "Requirements Analysis", status: "todo", has_incomplete_subtasks: 0 }]
  });

  assert.equal(result.statusCode, 200);
  assert.ok(result.writes.some((write) => typeof write === "object" && write.sql.startsWith("UPDATE tasks SET status=?")));
});

test("0% progress resets a task without checking prerequisites", async () => {
  const result = await callTaskRoute({
    method: "post",
    path: "/:id/progress",
    body: { progressPercent: 0 },
    prerequisites: [{ id: 11, title: "Requirements Analysis", status: "todo", has_incomplete_subtasks: 0 }]
  });

  assert.equal(result.statusCode, 201);
  assert.ok(result.writes.includes("COMMIT"));
  assert.ok(!result.writes.some((write) => typeof write === "object" && write.sql.includes("task_dependencies")));
});

test("a description update remains allowed when prerequisites are incomplete", async () => {
  const result = await callTaskRoute({
    method: "patch",
    path: "/:id",
    body: { description: "Clarify the research scope" },
    prerequisites: [{ id: 11, title: "Requirements Analysis", status: "todo", has_incomplete_subtasks: 0 }]
  });

  assert.equal(result.statusCode, 200);
  assert.ok(result.writes.some((write) => typeof write === "object" && write.sql.startsWith("UPDATE tasks SET description=?")));
  assert.ok(!result.writes.some((write) => typeof write === "object" && write.sql.includes("task_dependencies")));
});

test("PATCH does not mark a parent done while any subtask is incomplete", async () => {
  const result = await callTaskRoute({
    method: "patch",
    path: "/:id",
    body: { status: "done" },
    incompleteSubtasks: [{ id: 21, title: "Implement schema", status: "todo" }]
  });

  assert.equal(result.statusCode, 409);
  assert.match(result.responseBody.error, /all its subtasks are completed/i);
  assert.deepEqual(result.responseBody.incompleteSubtasks, [
    { id: 21, title: "Implement schema", status: "todo" }
  ]);
  assert.deepEqual(result.writes, []);
});

test("progress route does not mark a parent done while any subtask is incomplete", async () => {
  const result = await callTaskRoute({
    method: "post",
    path: "/:id/progress",
    body: { progressPercent: 100 },
    incompleteSubtasks: [{ id: 22, title: "Build interface", status: "in_progress" }]
  });

  assert.equal(result.statusCode, 409);
  assert.deepEqual(result.responseBody.incompleteSubtasks, [
    { id: 22, title: "Build interface", status: "in_progress" }
  ]);
  assert.deepEqual(result.writes, []);
});

test("a parent marked done but with incomplete subtasks still blocks dependent work", async () => {
  const result = await callTaskRoute({
    method: "patch",
    path: "/:id",
    body: { status: "in_progress" },
    prerequisites: [{ id: 13, title: "Requirements Analysis", status: "done", has_incomplete_subtasks: 1 }]
  });

  assert.equal(result.statusCode, 409);
  assert.deepEqual(result.responseBody.blockingPrerequisites, [
    { id: 13, title: "Requirements Analysis", status: "done" }
  ]);
  assert.deepEqual(result.writes, []);
});
