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
        if (sql.includes("FROM assignments a") && sql.includes("FOR UPDATE")) {
          if (sql.includes("actor.role AS actor_role")) {
            return [[{ id: assignment.id, stage: state.stage, actor_role: assignment.role, member_id: 8 }], []];
          }
          return [[{ id: assignment.id, stage: state.stage, role: assignment.role }], []];
        }
        if (sql.includes("FROM tasks WHERE assignment_id=?")) return [parents, []];
        if (sql.includes("SELECT COUNT(*) AS n FROM task_allocations")) return [[{ n: assignedCount }], []];
        if (sql.includes("SELECT id, estimated_hours FROM tasks WHERE parent_task_id=?")) {
          return [[{ id: 24, estimated_hours: 2 }, { id: 26, estimated_hours: 1 }], []];
        }
        if (sql.includes("COALESCE(SUM(al.allocated_hours),0) AS hours")) return [[{ hours: 0 }], []];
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
      assert.equal(dbMock.connectionCalls, 1);
      assert.ok(dbMock.writes.some(({ sql = "" }) => sql.includes("FOR UPDATE")));
      assert.ok(dbMock.writes.some(({ kind }) => kind === "rollback"));
      assert.equal(dbMock.writes.some(({ sql = "" }) =>
        sql.startsWith("INSERT INTO task_allocations") || sql.startsWith("UPDATE assignments")
      ), false);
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

test("allocation approval rejects an invalid assignment stage after locking inside the transaction", async () => {
  const dbMock = installDb({ assignment: assignmentFixture({ stage: "plan_approved" }) });
  try {
    const result = await callHandler(findHandler(allocationRoutes, "/assignments/:assignmentId/approve", "post"), {
      params: { assignmentId: "4" }
    });
    assert.equal(result.statusCode, 409);
    assert.equal(dbMock.connectionCalls, 1);
    const beginIndex = dbMock.writes.findIndex(({ kind }) => kind === "begin");
    const lockIndex = dbMock.writes.findIndex(({ sql = "" }) => sql.includes("FOR UPDATE"));
    assert.ok(lockIndex > beginIndex);
    assert.ok(dbMock.writes.some(({ kind }) => kind === "rollback"));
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
    assert.equal(dbMock.connectionCalls, 1);
    assert.ok(dbMock.writes.some(({ kind }) => kind === "rollback"));
    assert.equal(dbMock.writes.some(({ sql = "" }) => sql.startsWith("UPDATE task_allocations")), false);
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
    const beginIndex = dbMock.writes.findIndex(({ kind }) => kind === "begin");
    const lockIndex = dbMock.writes.findIndex(({ sql = "" }) => sql.includes("FOR UPDATE"));
    assert.ok(lockIndex > beginIndex);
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

test("allocation regeneration is rejected after approval under the assignment lock", async () => {
  const dbMock = installDb({ assignment: assignmentFixture({ stage: "allocation_approved" }) });
  try {
    const result = await callHandler(findHandler(allocationRoutes, "/assignments/:assignmentId/generate", "post"), {
      params: { assignmentId: "4" }
    });
    assert.equal(result.statusCode, 409);
    assert.equal(dbMock.connectionCalls, 1);
    assert.ok(dbMock.writes.some(({ sql = "" }) => sql.includes("FOR UPDATE")));
    assert.ok(dbMock.writes.some(({ kind }) => kind === "rollback"));
    assert.equal(dbMock.writes.some(({ sql = "" }) => sql.startsWith("DELETE al FROM task_allocations")), false);
  } finally { dbMock.restore(); }
});

test("a regeneration that started before approval cannot overwrite the approved state", async () => {
  const originalExecute = db.execute;
  const originalGetConnection = db.getConnection;
  const state = {
    stage: "allocation_proposed",
    allocations: [{ taskId: 23, approved: false }]
  };
  const events = [];
  let signalGenerateConnection;
  const generateConnectionReady = new Promise((resolve) => { signalGenerateConnection = resolve; });
  let releaseGenerateTransaction;
  const generateTransactionGate = new Promise((resolve) => { releaseGenerateTransaction = resolve; });
  let connectionCount = 0;
  const parentRows = [{ id: 23, parent_task_id: null, code: "T1", title: "Research", estimated_hours: 2 }];
  const memberRows = [{ id: 8, name: "Mina", weeklyHours: 10, availability_set_at: new Date() }];
  const deadline = new Date(Date.now() + 7 * 86400000);

  db.execute = async (sql) => {
    if (sql.includes("FROM assignments a JOIN team_members tm")) {
      return [[{ id: 4, team_id: 2, stage: state.stage, deadline, start_date: null, role: "leader" }], []];
    }
    if (sql.includes("FROM team_members tm JOIN users")) return [memberRows, []];
    if (sql.includes("FROM tasks WHERE assignment_id=?")) return [parentRows, []];
    throw new Error(`Unexpected concurrent test query: ${sql}`);
  };

  db.getConnection = async () => {
    connectionCount += 1;
    const kind = connectionCount === 1 ? "generate" : "approve";
    if (kind === "generate") signalGenerateConnection();
    return {
      beginTransaction: async () => {
        events.push(`${kind}:begin`);
        if (kind === "generate") await generateTransactionGate;
      },
      execute: async (sql, values) => {
        events.push({ kind, sql, values });
        if (sql.includes("FROM assignments a JOIN team_members tm") && sql.includes("FOR UPDATE")) {
          return [[{ id: 4, stage: state.stage, role: "leader" }], []];
        }
        if (sql.includes("FROM tasks WHERE assignment_id=?")) return [parentRows, []];
        if (sql.includes("SELECT COUNT(*) AS n FROM task_allocations")) return [[{ n: state.allocations.length }], []];
        if (sql.startsWith("DELETE al FROM task_allocations")) state.allocations = [];
        if (sql.startsWith("INSERT INTO task_allocations")) state.allocations.push({ taskId: values[0], approved: false });
        if (sql.startsWith("UPDATE task_allocations")) state.allocations = state.allocations.map((item) => ({ ...item, approved: true }));
        if (sql.startsWith("UPDATE assignments SET stage='allocation_proposed'")) state.stage = "allocation_proposed";
        if (sql.startsWith("UPDATE assignments SET stage='allocation_approved'")) state.stage = "allocation_approved";
        return [{ affectedRows: 1 }, []];
      },
      commit: async () => events.push(`${kind}:commit`),
      rollback: async () => events.push(`${kind}:rollback`),
      release: () => events.push(`${kind}:release`)
    };
  };

  function startRequest(handler, body = {}) {
    const response = { statusCode: 200, body: undefined, error: undefined };
    const req = { params: { assignmentId: "4" }, body, user: { id: 7 } };
    const res = {
      status(code) { response.statusCode = code; return this; },
      json(value) { response.body = value; return this; }
    };
    response.promise = handler(req, res, (error) => { response.error = error; });
    return response;
  }

  try {
    const generate = findHandler(allocationRoutes, "/assignments/:assignmentId/generate", "post");
    const approve = findHandler(allocationRoutes, "/assignments/:assignmentId/approve", "post");
    const generationResponse = startRequest(generate);
    await generateConnectionReady;

    const approvalResponse = startRequest(approve);
    await approvalResponse.promise;
    assert.equal(approvalResponse.statusCode, 200);
    assert.equal(state.stage, "allocation_approved");
    assert.ok(state.allocations.every((item) => item.approved));

    releaseGenerateTransaction();
    await generationResponse.promise;
    assert.equal(generationResponse.statusCode, 409);
    assert.match(generationResponse.body.error, /cannot be regenerated after approval/i);
    assert.equal(state.stage, "allocation_approved");
    assert.ok(state.allocations.every((item) => item.approved));
    assert.ok(events.some((event) => typeof event === "object" && event.sql.includes("FOR UPDATE")));
    assert.equal(events.some((event) => typeof event === "object" && event.sql.startsWith("DELETE al FROM task_allocations")), false);
  } finally {
    db.execute = originalExecute;
    db.getConnection = originalGetConnection;
  }
});
