const test = require("node:test");
const assert = require("node:assert/strict");
const db = require("../src/config/db");
const taskRoutes = require("../src/routes/tasks");

async function callTaskRoute({ method, path, body, assignment, currentHours = 6, workloadRows, stage = "allocation_proposed" }) {
  const originalExecute = db.execute;
  const originalGetConnection = db.getConnection;
  const reads = [];
  const writes = [];

  db.execute = async (sql, values) => {
    reads.push({ sql, values });
    if (sql.includes("SELECT t.id, t.parent_task_id, t.estimated_hours")) {
      return [[{
        id: 30,
        parent_task_id: null,
        estimated_hours: 5,
        assignment_id: 4,
        stage,
        team_id: 2,
        deadline: assignment.deadline,
        actor_role: "leader",
        member_id: 8,
        weekly_capacity_hours: 10
      }], []];
    }
    if (sql.includes("SELECT id, estimated_hours FROM tasks WHERE parent_task_id=?")) {
      return [[{ id: 31, estimated_hours: 3 }, { id: 32, estimated_hours: 2 }], []];
    }
    if (sql.includes("a.team_id=? AND t.parent_task_id IS NULL AND t.id<>?")) {
      return [[{ hours: currentHours }], []];
    }
    if (sql.includes("SELECT a.team_id, a.deadline, a.start_date")) {
      return [[{ team_id: 2, deadline: assignment.deadline, start_date: null }], []];
    }
    if (sql.includes("SELECT u.id AS user_id,u.name,tm.weekly_capacity_hours")) {
      return [workloadRows, []];
    }
    throw new Error(`Unexpected database query: ${sql}`);
  };

  db.getConnection = async () => ({
    beginTransaction: async () => writes.push("BEGIN"),
    execute: async (sql, values) => {
      writes.push({ sql, values });
      if (/^\s*SELECT/i.test(sql)) reads.push({ sql, values });
      if (sql.includes("FROM assignments a") && sql.includes("FOR UPDATE")) {
        return [[{ id: 4, stage, actor_role: "leader", member_id: 8 }], []];
      }
      if (sql.includes("SELECT id, estimated_hours FROM tasks WHERE parent_task_id=?")) {
        return [[{ id: 31, estimated_hours: 3 }, { id: 32, estimated_hours: 2 }], []];
      }
      if (sql.includes("COALESCE(SUM(al.allocated_hours),0) AS hours")) {
        return [[{ hours: currentHours }], []];
      }
      if (sql === "SELECT estimated_hours FROM tasks WHERE id=?") {
        const taskId = values[0];
        return [[{ estimated_hours: taskId === 31 ? 3 : 2 }], []];
      }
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
    const req = {
      params: method === "get" ? { assignmentId: "4" } : { id: "30" },
      user: { id: 1 },
      body
    };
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

    await handler(req, res, (error) => { routeError = error; });
    if (routeError) throw routeError;
    return { statusCode, responseBody, reads, writes };
  } finally {
    db.execute = originalExecute;
    db.getConnection = originalGetConnection;
  }
}

function assignmentWithDeadline(daysFromNow) {
  return { deadline: new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000) };
}

test("manual reassignment excludes its existing parent allocation and counts parent hours once", async () => {
  const result = await callTaskRoute({
    method: "post",
    path: "/:id/allocate",
    body: { userId: 8, allocatedHours: 5 },
    assignment: assignmentWithDeadline(14),
    currentHours: 6
  });

  const workloadQuery = result.reads.find(({ sql }) => sql.includes("a.team_id=? AND t.parent_task_id IS NULL AND t.id<>?"));
  assert.ok(workloadQuery);
  assert.deepEqual(workloadQuery.values, [8, 2, "30"]);
  assert.equal(result.statusCode, 200);
  assert.equal(result.responseBody.allocation.currentHours, 6);
  assert.equal(result.responseBody.allocation.allocatedHours, 5);
  assert.equal(result.responseBody.allocation.capacityHours, 20);
  assert.equal(result.responseBody.allocation.projectedHours, 11);
  assert.equal(result.responseBody.warning, null);
  assert.ok(result.writes.includes("COMMIT"));
});

test("manual reassignment warns only when projected assignment workload exceeds deadline capacity", async () => {
  const result = await callTaskRoute({
    method: "post",
    path: "/:id/allocate",
    body: { userId: 8, allocatedHours: 5 },
    assignment: assignmentWithDeadline(7),
    currentHours: 6
  });

  assert.equal(result.responseBody.allocation.capacityHours, 10);
  assert.equal(result.responseBody.allocation.projectedHours, 11);
  assert.match(result.responseBody.warning, /capacity available before the assignment deadline/i);
});

test("manual allocation fallback uses the parent estimate instead of adding subtask estimates again", async () => {
  const result = await callTaskRoute({
    method: "post",
    path: "/:id/allocate",
    body: { userId: 8, allocatedHours: 0 },
    assignment: assignmentWithDeadline(14),
    currentHours: 0
  });

  assert.equal(result.responseBody.allocation.allocatedHours, 5);
  assert.equal(result.responseBody.allocation.projectedHours, 5);
});

test("manual reassignment is rejected after approval under the assignment lock", async () => {
  const result = await callTaskRoute({
    method: "post",
    path: "/:id/allocate",
    body: { userId: 8, allocatedHours: 5 },
    assignment: assignmentWithDeadline(14),
    stage: "allocation_approved"
  });

  assert.equal(result.statusCode, 409);
  const beginIndex = result.writes.indexOf("BEGIN");
  const lockIndex = result.writes.findIndex((write) => typeof write === "object" && /FOR UPDATE/.test(write.sql));
  assert.ok(lockIndex > beginIndex);
  assert.ok(result.writes.includes("ROLLBACK"));
  assert.equal(result.writes.some((write) => typeof write === "object" && write.sql.includes("INSERT INTO task_allocations")), false);
});

test("assignment workload is scoped to parent allocations in the requested assignment and uses deadline capacity", async () => {
  const result = await callTaskRoute({
    method: "get",
    path: "/assignment/:assignmentId/workload",
    assignment: assignmentWithDeadline(14),
    workloadRows: [
      { user_id: 8, name: "Mina", weekly_capacity_hours: 10, allocated_hours: 6 },
      { user_id: 9, name: "Ari", weekly_capacity_hours: 5, allocated_hours: 12 }
    ]
  });

  const workloadQuery = result.reads.find(({ sql }) => sql.includes("SELECT u.id AS user_id,u.name,tm.weekly_capacity_hours"));
  assert.ok(workloadQuery.sql.includes("t.assignment_id=? AND t.parent_task_id IS NULL"));
  assert.deepEqual(workloadQuery.values, ["4", 2]);
  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.responseBody.workload.map((member) => ({
    user_id: member.user_id,
    allocated_hours: member.allocated_hours,
    capacity_hours: member.capacity_hours,
    remaining_hours: member.remaining_hours
  })), [
    { user_id: 8, allocated_hours: 6, capacity_hours: 20, remaining_hours: 14 },
    { user_id: 9, allocated_hours: 12, capacity_hours: 10, remaining_hours: 0 }
  ]);
});
