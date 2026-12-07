const test = require("node:test");
const assert = require("node:assert/strict");
const db = require("../src/config/db");
const allocationRoutes = require("../src/routes/allocation");
const toDeadline = require("../src/utils/deadline");

async function requestAllocation(assignment, members = [{
  id: 10,
  name: "Ada",
  weeklyHours: 10,
  availability_set_at: new Date()
}]) {
  const originalExecute = db.execute;
  const originalGetConnection = db.getConnection;
  const writes = [];
  const reads = [];
  let getConnectionCalls = 0;
  let stageSnapshot;

  db.execute = async (sql, values) => {
    reads.push({ sql, values });
    if (sql.includes("FROM assignments a JOIN team_members")) {
      return [[{ ...assignment }], []];
    }
    if (sql.includes("FROM team_members tm JOIN users")) {
      return [members, []];
    }
    if (sql.includes("FROM tasks WHERE assignment_id")) {
      return [[
        { id: 1, parent_task_id: null, code: "T1", title: "Research", estimated_hours: 2 },
        { id: 2, parent_task_id: 1, code: null, title: "Read sources", estimated_hours: 2 }
      ], []];
    }
    throw new Error(`Unexpected database read: ${sql}`);
  };

  db.getConnection = async () => {
    getConnectionCalls += 1;
    return {
      beginTransaction: async () => { writes.push("BEGIN"); stageSnapshot = assignment.stage; },
      execute: async (sql, values) => {
        writes.push({ sql, values });
        if (sql.includes("FROM assignments a JOIN team_members tm") && sql.includes("FOR UPDATE")) {
          return [[{ id: assignment.id, stage: assignment.stage, role: assignment.role }], []];
        }
        if (sql.startsWith("UPDATE assignments SET stage='allocation_proposed'")) {
          assignment.stage = "allocation_proposed";
        }
        return [{ insertId: writes.length, affectedRows: 1 }, []];
      },
      commit: async () => writes.push("COMMIT"),
      rollback: async () => { writes.push("ROLLBACK"); assignment.stage = stageSnapshot; },
      release: () => writes.push("RELEASE")
    };
  };

  try {
    const route = allocationRoutes.stack.find((layer) =>
      layer.route?.path === "/assignments/:assignmentId/generate"
    )?.route;
    assert.ok(route, "allocation generation route should exist");
    const handler = route.stack[0].handle;
    let statusCode = 200;
    let body;
    let routeError;
    const req = { params: { assignmentId: "1" }, user: { id: 7 } };
    const res = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(value) {
        body = value;
        return this;
      }
    };

    await handler(req, res, (error) => {
      routeError = error;
    });

    if (routeError) throw routeError;
    return {
      statusCode,
      body,
      writes,
      reads,
      getConnectionCalls,
      assignment
    };
  } finally {
    db.execute = originalExecute;
    db.getConnection = originalGetConnection;
  }
}

function makeAssignment(deadline) {
  return {
    id: 1,
    team_id: 2,
    role: "leader",
    stage: "plan_approved",
    deadline,
    start_date: null
  };
}

async function requestAllocationAt(assignment, now) {
  const originalNow = Date.now;
  Date.now = () => now;
  try {
    return await requestAllocation(assignment);
  } finally {
    Date.now = originalNow;
  }
}

test("past deadline rejects allocation before any database writes or stage changes", async () => {
  const assignment = makeAssignment(new Date(Date.now() - 60_000));
  const result = await requestAllocation(assignment);

  assert.equal(result.statusCode, 409);
  assert.match(result.body.error, /deadline has passed/i);
  assert.match(result.body.error, /update it/i);
  assert.deepEqual(result.writes, []);
  assert.equal(result.getConnectionCalls, 0);
  assert.equal(result.assignment.stage, "plan_approved");
});

test("future deadline permits allocation proposal creation", async () => {
  const assignment = makeAssignment(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
  const result = await requestAllocation(assignment);

  assert.equal(result.statusCode, 201);
  assert.equal(result.body.stage, "allocation_proposed");
  assert.ok(result.writes.some((write) => typeof write === "object" && write.sql.startsWith("DELETE al FROM task_allocations")));
  assert.ok(result.writes.some((write) => typeof write === "object" && write.sql.startsWith("UPDATE assignments SET stage='allocation_proposed'")));
  assert.equal(result.assignment.stage, "allocation_proposed");
  const beginIndex = result.writes.indexOf("BEGIN");
  const lockIndex = result.writes.findIndex((write) => typeof write === "object" && /FOR UPDATE/.test(write.sql));
  const replaceIndex = result.writes.findIndex((write) => typeof write === "object" && write.sql.startsWith("DELETE al FROM task_allocations"));
  assert.ok(lockIndex > beginIndex && replaceIndex > lockIndex);
});

test("regeneration after approval is rejected under a locked stage check without replacing allocations", async () => {
  const assignment = makeAssignment(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
  assignment.stage = "allocation_approved";
  const result = await requestAllocation(assignment);

  assert.equal(result.statusCode, 409);
  assert.match(result.body.error, /cannot be regenerated after approval/i);
  assert.ok(result.writes.includes("ROLLBACK"));
  assert.equal(result.writes.some((write) => typeof write === "object" && write.sql.startsWith("DELETE al FROM task_allocations")), false);
  assert.equal(assignment.stage, "allocation_approved");
});

test("all zero-capacity members cannot create an empty allocation proposal", async () => {
  const assignment = makeAssignment(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
  const members = [
    { id: 10, name: "Ada", weeklyHours: 0, availability_set_at: new Date() },
    { id: 11, name: "Bea", weeklyHours: 0, availability_set_at: new Date() }
  ];
  const result = await requestAllocation(assignment, members);

  assert.equal(result.statusCode, 409);
  assert.match(result.body.error, /set weekly availability above zero/i);
  assert.deepEqual(result.writes, []);
  assert.equal(result.getConnectionCalls, 0);
  assert.equal(assignment.stage, "plan_approved");
});

test("zero-capacity members are skipped when another member has capacity", async () => {
  const assignment = makeAssignment(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
  const members = [
    { id: 10, name: "Ada", weeklyHours: 0, availability_set_at: new Date() },
    { id: 11, name: "Bea", weeklyHours: 10, availability_set_at: new Date() }
  ];
  const result = await requestAllocation(assignment, members);

  assert.equal(result.statusCode, 201);
  assert.equal(result.body.stage, "allocation_proposed");
  assert.equal(result.body.assignments.length, 1);
  assert.equal(result.body.assignments[0].memberId, 11);
  assert.equal(result.body.summary.find((member) => member.memberId === 10).assignedHours, 0);
  assert.ok(result.writes.some((write) => typeof write === "object" && write.sql.startsWith("UPDATE assignments SET stage='allocation_proposed'")));
});

test("allocation succeeds when member capacity is sufficient", async () => {
  const assignment = makeAssignment(new Date(Date.now() + 14 * 24 * 60 * 60 * 1000));
  const result = await requestAllocation(assignment, [
    { id: 10, name: "Ada", weeklyHours: 5, availability_set_at: new Date() },
    { id: 11, name: "Bea", weeklyHours: 5, availability_set_at: new Date() }
  ]);

  assert.equal(result.statusCode, 201);
  assert.equal(result.body.assignments.length, 1);
  assert.equal(result.body.warnings.length, 0);
  assert.equal(result.assignment.stage, "allocation_proposed");
});

test("allocation deadline remains valid just before Malaysia end of day", async () => {
  const deadline = toDeadline("2030-05-15");
  const result = await requestAllocationAt(makeAssignment(deadline), deadline.getTime() - 1);

  assert.equal(result.statusCode, 201);
});

test("allocation deadline is rejected at and after Malaysia end of day", async () => {
  const deadline = toDeadline("2030-05-15");

  for (const now of [deadline.getTime(), deadline.getTime() + 1]) {
    const result = await requestAllocationAt(makeAssignment(deadline), now);
    assert.equal(result.statusCode, 409);
    assert.deepEqual(result.writes, []);
    assert.equal(result.getConnectionCalls, 0);
  }
});
