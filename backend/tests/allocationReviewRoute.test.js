const test = require("node:test");
const assert = require("node:assert/strict");
const db = require("../src/config/db");
const allocationRoutes = require("../src/routes/allocation");
const taskRoutes = require("../src/routes/tasks");

function findHandler(router, path, method) {
  const route = router.stack.find((layer) =>
    layer.route?.path === path && layer.route.methods[method]
  )?.route;
  assert.ok(route, `${method.toUpperCase()} ${path} route should exist`);
  return route.stack[0].handle;
}

async function callHandler(handler, { params = {}, body = {}, userId = 7 } = {}) {
  let statusCode = 200;
  let responseBody;
  let routeError;
  const req = { params, body, user: { id: userId } };
  const res = {
    status(code) { statusCode = code; return this; },
    json(value) { responseBody = value; return this; }
  };
  await handler(req, res, (error) => { routeError = error; });
  return { statusCode, responseBody, routeError };
}

function assignmentFixture({ stage = "allocation_proposed", role = "leader" } = {}) {
  return { id: 4, team_id: 2, stage, deadline: new Date(Date.now() + 7 * 86400000), role };
}

function installDb({ assignment = assignmentFixture(), parents = [
  { id: 23, parent_task_id: null, estimated_hours: 4 },
  { id: 24, parent_task_id: 23, estimated_hours: 2 },
  { id: 25, parent_task_id: null, estimated_hours: 3 }
], assignedCount = 2, memberExists = true, failStageUpdate = false } = {}) {
  const originalExecute = db.execute;
  const originalGetConnection = db.getConnection;
  const reads = [];
  const writes = [];
  const state = { approved: false, stage: assignment.stage };
  let snapshot;
  let connectionCalls = 0;

  db.execute = async (sql, values) => {
    reads.push({ sql, values });
    if (sql.includes("FROM assignments a JOIN team_members")) {
      return [[memberExists ? { ...assignment } : undefined].filter(Boolean), []];
    }
    if (sql.includes("FROM tasks WHERE assignment_id=?")) return [parents, []];
    if (sql.includes("SELECT COUNT(*) AS n FROM task_allocations")) return [[{ n: assignedCount }], []];
    if (sql.includes("FROM tasks t JOIN assignments a")) {
      return [[{
        id: 23, parent_task_id: null, estimated_hours: 4, assignment_id: 4,
        stage: assignment.stage, team_id: 2, deadline: assignment.deadline,
        actor_role: assignment.role, member_id: 8, weekly_capacity_hours: 10
      }], []];
    }
    if (sql.includes("SELECT id, estimated_hours FROM tasks WHERE parent_task_id=?")) {
      return [[{ id: 24, estimated_hours: 2 }, { id: 26, estimated_hours: 1 }], []];
    }
    if (sql.includes("SELECT COALESCE(SUM(al.allocated_hours),0) AS hours")) return [[{ hours: 0 }], []];
    if (sql.includes("SELECT t.id AS taskId")) return [[{
      taskId: 23, code: "T1", title: "Research", memberId: 8,
      memberName: "Mina", estHours: 4, explanation: "Leader proposal", approved: 0
    }], []];
    if (sql.includes("FROM team_members tm JOIN users")) {
      return [[{ id: 8, name: "Mina", weeklyHours: 10, availability_set_at: new Date() }], []];
    }
    throw new Error(`Unexpected database read: ${sql}`);
  };

  db.getConnection = async () => {
    connectionCalls += 1;
    return {
      beginTransaction: async () => {
        writes.push({ kind: "begin" });
        snapshot = { ...state };
      },
      execute: async (sql, values) => {
        writes.push({ kind: "query", sql, values });
        if (sql.startsWith("SELECT estimated_hours FROM tasks WHERE id=?")) {
          const id = Number(values[0]);
          return [[{ estimated_hours: id === 23 ? 4 : 2 }], []];
        }
        if (sql.startsWith("UPDATE task_allocations")) state.approved = true;
        if (sql.startsWith("UPDATE assignments SET stage='allocation_proposed'")) state.stage = "allocation_proposed";
        if (sql.startsWith("UPDATE assignments SET stage='allocation_approved'") && failStageUpdate) {
          throw new Error("simulated assignment stage write failure");
        }
        if (sql.startsWith("UPDATE assignments SET stage='allocation_approved'")) state.stage = "allocation_approved";
        return [{ affectedRows: 1 }, []];
      },
      commit: async () => writes.push({ kind: "commit" }),
      rollback: async () => {
        writes.push({ kind: "rollback" });
        Object.assign(state, snapshot);
      },
      release: () => writes.push({ kind: "release" })
    };
  };

  return {
    reads, writes, state,
    get connectionCalls() { return connectionCalls; },
    restore() { db.execute = originalExecute; db.getConnection = originalGetConnection; }
  };
}

test("authenticated team members can view a proposal, while non-team members cannot", async () => {
  const dbMock = installDb();
  try {
    const view = findHandler(allocationRoutes, "/assignments/:assignmentId", "get");
    const memberResult = await callHandler(view, { params: { assignmentId: "4" }, userId: 9 });
    assert.equal(memberResult.statusCode, 200);
    assert.equal(memberResult.responseBody.stage, "allocation_proposed");

    dbMock.restore();
    const noAccess = installDb({ memberExists: false });
    try {
      const outsiderResult = await callHandler(view, { params: { assignmentId: "4" }, userId: 99 });
      assert.equal(outsiderResult.statusCode, 404);
      assert.deepEqual(outsiderResult.responseBody, { error: "Assignment not found" });
    } finally {
      noAccess.restore();
    }
  } finally {
    // restore is safe when already restored above
    dbMock.restore();
  }
});

test("normal member cannot manually reassign a task", async () => {
  const dbMock = installDb({ assignment: assignmentFixture({ role: "member" }) });
  try {
    const result = await callHandler(findHandler(taskRoutes, "/:id/allocate", "post"), {
      params: { id: "23" }, body: { userId: 8, allocatedHours: 4 }
    });
    assert.equal(result.statusCode, 403);
    assert.equal(dbMock.connectionCalls, 0);
  } finally { dbMock.restore(); }
});

test("leader can reassign a parent and every direct subtask to the same member before approval", async () => {
  const dbMock = installDb();
  try {
    const result = await callHandler(findHandler(taskRoutes, "/:id/allocate", "post"), {
      params: { id: "23" }, body: { userId: 8, allocatedHours: 4 }
    });
    assert.equal(result.statusCode, 200);
    const allocationWrites = dbMock.writes.filter((write) =>
      write.kind === "query" && write.sql.includes("INSERT INTO task_allocations")
    );
    assert.deepEqual(allocationWrites.map(({ values }) => [values[0], values[1]]), [[23, 8], [24, 8], [26, 8]]);
    assert.ok(dbMock.writes.some(({ sql = "" }) => sql.startsWith("UPDATE assignments SET stage='allocation_proposed'")));
  } finally { dbMock.restore(); }
});

for (const stage of ["allocation_approved", "created"]) {
  test(`manual reassignment is rejected in ${stage} stage without writes`, async () => {
    const dbMock = installDb({ assignment: assignmentFixture({ stage }) });
    try {
      const result = await callHandler(findHandler(taskRoutes, "/:id/allocate", "post"), {
        params: { id: "23" }, body: { userId: 8, allocatedHours: 4 }
      });
      assert.equal(result.statusCode, 409);
      assert.equal(dbMock.connectionCalls, 0);
      assert.equal(dbMock.writes.length, 0);
    } finally { dbMock.restore(); }
  });
}

test("allocation approval rejects a normal team member", async () => {
  const dbMock = installDb({ assignment: assignmentFixture({ role: "member" }) });
  try {
    const result = await callHandler(findHandler(allocationRoutes, "/assignments/:assignmentId/approve", "post"), {
      params: { assignmentId: "4" }
    });
    assert.equal(result.statusCode, 403);
    assert.equal(dbMock.connectionCalls, 0);
  } finally { dbMock.restore(); }
});

test("allocation approval rejects an invalid assignment stage", async () => {
  const dbMock = installDb({ assignment: assignmentFixture({ stage: "plan_approved" }) });
  try {
    const result = await callHandler(findHandler(allocationRoutes, "/assignments/:assignmentId/approve", "post"), {
      params: { assignmentId: "4" }
    });
    assert.equal(result.statusCode, 409);
    assert.equal(dbMock.connectionCalls, 0);
  } finally { dbMock.restore(); }
});

test("approval fails without writing if any parent task is unassigned", async () => {
  const dbMock = installDb({ assignedCount: 1 });
  try {
    const result = await callHandler(findHandler(allocationRoutes, "/assignments/:assignmentId/approve", "post"), {
      params: { assignmentId: "4" }
    });
    assert.equal(result.statusCode, 400);
    assert.match(result.responseBody.error, /every parent task must be assigned/i);
    assert.equal(dbMock.connectionCalls, 0);
  } finally { dbMock.restore(); }
});

test("successful approval marks allocations approved and advances assignment stage", async () => {
  const dbMock = installDb();
  try {
    const result = await callHandler(findHandler(allocationRoutes, "/assignments/:assignmentId/approve", "post"), {
      params: { assignmentId: "4" }
    });
    assert.equal(result.statusCode, 200);
    assert.equal(result.responseBody.stage, "allocation_approved");
    assert.equal(dbMock.state.approved, true);
    assert.equal(dbMock.state.stage, "allocation_approved");
    assert.ok(dbMock.writes.some(({ sql = "" }) => sql.startsWith("UPDATE task_allocations") && sql.includes("SET al.approved=1")));
    assert.ok(dbMock.writes.some(({ sql = "" }) => sql.startsWith("UPDATE assignments SET stage='allocation_approved'")));
    assert.ok(dbMock.writes.some(({ kind }) => kind === "commit"));
  } finally { dbMock.restore(); }
});

test("approval rolls back allocation approval if the assignment stage update fails", async () => {
  const dbMock = installDb({ failStageUpdate: true });
  try {
    const result = await callHandler(findHandler(allocationRoutes, "/assignments/:assignmentId/approve", "post"), {
      params: { assignmentId: "4" }
    });
    assert.ok(result.routeError);
    assert.match(result.routeError.message, /simulated assignment stage write failure/);
    assert.equal(dbMock.state.approved, false);
    assert.equal(dbMock.state.stage, "allocation_proposed");
    assert.ok(dbMock.writes.some(({ kind }) => kind === "rollback"));
    assert.equal(dbMock.writes.some(({ kind }) => kind === "commit"), false);
  } finally { dbMock.restore(); }
});

test("allocation regeneration is rejected after approval", async () => {
  const dbMock = installDb({ assignment: assignmentFixture({ stage: "allocation_approved" }) });
  try {
    const result = await callHandler(findHandler(allocationRoutes, "/assignments/:assignmentId/generate", "post"), {
      params: { assignmentId: "4" }
    });
    assert.equal(result.statusCode, 409);
    assert.equal(dbMock.connectionCalls, 0);
    assert.equal(dbMock.writes.length, 0);
  } finally { dbMock.restore(); }
});
