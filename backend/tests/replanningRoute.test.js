const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const db = require("../src/config/db");
const authenticate = require("../src/middleware/auth");
const errorHandler = require("../src/middleware/errorHandler");
const replanningRoutes = require("../src/routes/replanning");

const JWT_TEST_SECRET = "route-test-secret-that-is-at-least-32-characters";

async function requestProposal({
  token = true,
  isMember = true,
  reportExists = true,
  reportAssignmentId = 4,
  reportStatus = "in_progress",
  reportParentTaskId = null,
  oldDueDate = "2027-01-05",
  newDueDate = "2027-01-10",
  deadline = "2027-02-28",
  existingProposals = [],
  body = { delayReportId: 6 },
  tasks = [
    { id: 23, title: "Research", status: "in_progress", estimated_hours: 14, start_date: "2027-01-01", due_date: "2027-01-05", assignee_id: 8, weekly_capacity_hours: 14 },
    { id: 24, title: "Writing", status: "todo", estimated_hours: 7, start_date: null, due_date: "2027-01-10", assignee_id: 9, weekly_capacity_hours: 7 }
  ],
  progress = [{ task_id: 23, progress_percent: 25 }],
  subtasks = [],
  dependencies = [{ task_id: 24, depends_on_task_id: 23 }],
  insertError = null
} = {}) {
  const originalExecute = db.execute;
  const originalGetConnection = db.getConnection;
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalConsoleError = console.error;
  const queries = [];
  const transactionEvents = [];
  let insertCount = 0;
  let insertValues;
  process.env.JWT_SECRET = JWT_TEST_SECRET;
  console.error = () => {};

  db.execute = async (sql, values) => {
    queries.push({ sql, values });
    if (sql.includes("FROM users WHERE id = ?")) {
      return [[{ id: 12, name: "Test Member", email: "member@example.test" }], []];
    }
    throw new Error(`Unexpected database query: ${sql}`);
  };
  db.getConnection = async () => ({
    beginTransaction: async () => transactionEvents.push("begin"),
    execute: async (sql, values) => {
      queries.push({ sql, values, source: "connection" });
      if (sql.includes("FROM assignments a JOIN team_members tm")) {
        return [isMember ? [{ id: 4, team_id: 2, deadline, role: "member" }] : [], []];
      }
      if (sql.includes("FROM delay_reports dr JOIN tasks t")) {
        const matches = reportExists && reportAssignmentId === Number(values[1]);
        return [matches ? [{
          id: Number(values[0]), task_id: 23, reported_by: 8,
          old_due_date: oldDueDate, new_due_date: newDueDate,
          reason: "Research needs more time", parent_task_id: reportParentTaskId,
          status: reportStatus, due_date: oldDueDate
        }] : [], []];
      }
      if (sql.includes("SELECT id,status,proposed_changes FROM replanning_proposals")) return [existingProposals, []];
      if (sql.includes("SELECT t.id,t.title,t.status,t.estimated_hours,t.start_date,t.due_date")) return [tasks, []];
      if (sql.includes("FROM progress_updates p JOIN tasks t")) return [progress, []];
      if (sql.includes("FROM tasks t") && sql.includes("parent_task_id IS NOT NULL")) return [subtasks, []];
      if (sql.includes("FROM task_dependencies d JOIN tasks t")) return [dependencies, []];
      if (sql.includes("INSERT INTO replanning_proposals")) {
        insertCount += 1;
        insertValues = values;
        if (insertError) throw insertError;
        return [{ insertId: 91, affectedRows: 1 }, []];
      }
      throw new Error(`Unexpected connection query: ${sql}`);
    },
    commit: async () => transactionEvents.push("commit"),
    rollback: async () => transactionEvents.push("rollback"),
    release: () => transactionEvents.push("release")
  });

  try {
    const route = replanningRoutes.stack.find((layer) =>
      layer.route?.path === "/assignments/:assignmentId/proposals" && layer.route.methods.post
    )?.route;
    assert.ok(route, "proposal creation route should exist");
    const [validation, handlerLayer] = route.stack;
    const req = {
      headers: {},
      params: { assignmentId: "4" },
      body
    };
    if (token) req.headers.authorization = `Bearer ${jwt.sign({ sub: 12 }, JWT_TEST_SECRET)}`;
    const res = {
      statusCode: 200,
      body: undefined,
      status(code) { this.statusCode = code; return this; },
      json(value) { this.body = value; return this; }
    };
    let handlerPromise;
    let routeError;
    const next = (error) => {
      if (error) {
        routeError = error;
        errorHandler(error, req, res, () => {});
      }
      else handlerPromise = handlerLayer.handle(req, res, next);
    };

    await authenticate(req, res, (error) => {
      if (error) return next(error);
      validation.handle(req, res, next);
    });
    if (handlerPromise) await handlerPromise;
    return { status: res.statusCode, body: res.body, queries, insertCount, insertValues, transactionEvents, routeError };
  } finally {
    db.execute = originalExecute;
    db.getConnection = originalGetConnection;
    console.error = originalConsoleError;
    if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalJwtSecret;
  }
}

async function requestDelayReport({
  token = true,
  isMember = true,
  pathAssignmentId = "4",
  taskAssignmentId = 4,
  parentTaskId = null,
  oldDueDate = "2026-11-18",
  body = {
    taskId: 23,
    newDueDate: "2026-11-20",
    reason: "The research task needs more time because two sources are unavailable."
  },
  insertError = null
} = {}) {
  const originalExecute = db.execute;
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalConsoleError = console.error;
  const queries = [];
  let insertCount = 0;
  process.env.JWT_SECRET = JWT_TEST_SECRET;
  console.error = () => {};

  db.execute = async (sql, values) => {
    queries.push({ sql, values });
    if (sql.includes("FROM users WHERE id = ?")) {
      return [[{ id: 12, name: "Test Member", email: "member@example.test" }], []];
    }
    if (sql.includes("FROM tasks t") && sql.includes("JOIN team_members tm")) {
      const matches = isMember && taskAssignmentId === Number(values[2]);
      return [matches ? [{ id: Number(values[1]), parent_task_id: parentTaskId, due_date: oldDueDate }] : [], []];
    }
    if (sql.includes("INSERT INTO delay_reports")) {
      insertCount += 1;
      if (insertError) throw insertError;
      return [{ insertId: 123, affectedRows: 1 }, []];
    }
    throw new Error(`Unexpected database query: ${sql}`);
  };

  try {
    const route = replanningRoutes.stack.find((layer) =>
      layer.route?.path === "/assignments/:assignmentId/delay-reports" && layer.route.methods.post
    )?.route;
    assert.ok(route, "delay report route should exist");
    const [validation, handlerLayer] = route.stack;
    const req = {
      headers: {},
      params: { assignmentId: pathAssignmentId },
      body
    };
    if (token) req.headers.authorization = `Bearer ${jwt.sign({ sub: 12 }, JWT_TEST_SECRET)}`;
    const res = {
      statusCode: 200,
      body: undefined,
      status(code) { this.statusCode = code; return this; },
      json(value) { this.body = value; return this; }
    };
    let handlerPromise;
    let routeError;
    const next = (error) => {
      if (error) {
        routeError = error;
        errorHandler(error, req, res, () => {});
      } else {
        handlerPromise = handlerLayer.handle(req, res, next);
      }
    };

    await authenticate(req, res, (error) => {
      if (error) return next(error);
      validation.handle(req, res, next);
    });
    if (handlerPromise) await handlerPromise;
    return { status: res.statusCode, body: res.body, queries, insertCount, routeError };
  } finally {
    db.execute = originalExecute;
    console.error = originalConsoleError;
    if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalJwtSecret;
  }
}

async function requestProposalReview(decision, options = {}) {
  const originalExecute = db.execute;
  const originalGetConnection = db.getConnection;
  const originalConsoleError = console.error;
  const writes = [];
  const changes = options.changes || [{ delayReportId: 6, taskId: 23, previousDueDate: "2027-01-05", proposedDueDate: "2027-01-10" }];
  const taskState = new Map((options.taskRows || changes.map((change) => ({
    id: change.taskId, status: "todo", due_date: change.previousDueDate
  }))).map((task) => [Number(task.id), { ...task }]));
  let proposalStatus = options.proposalStatus || "pending";
  let snapshot;
  console.error = () => {};
  db.getConnection = async () => ({
    beginTransaction: async () => writes.push("begin"),
    execute: async (sql, values) => {
      writes.push({ sql, values });
      if (sql.includes("FROM replanning_proposals p")) {
        return [[{
          id: 91, assignment_id: 4, status: proposalStatus,
          role: options.role || "leader", proposed_changes: changes
        }], []];
      }
      if (sql.startsWith("SELECT id,status,due_date FROM tasks")) {
        const task = taskState.get(Number(values[0]));
        return [task ? [{ ...task }] : [], []];
      }
      if (sql.startsWith("UPDATE tasks SET due_date=?")) {
        if (options.failTaskUpdateAt === values[1]) throw new Error("simulated task update failure");
        const task = taskState.get(Number(values[1]));
        if (!task || task.status === "done") return [{ affectedRows: 0 }, []];
        task.due_date = values[0];
        return [{ affectedRows: 1 }, []];
      }
      if (sql.startsWith("UPDATE replanning_proposals SET status=?")) {
        if (options.failProposalStatusUpdate) throw new Error("simulated proposal status update failure");
        if (options.loseProposalRace) return [{ affectedRows: 0 }, []];
        if (proposalStatus !== values[3]) return [{ affectedRows: 0 }, []];
        proposalStatus = values[0];
        return [{ affectedRows: 1 }, []];
      }
      throw new Error(`Unexpected connection query: ${sql}`);
    },
    commit: async () => { snapshot = null; writes.push("commit"); },
    rollback: async () => {
      if (snapshot) {
        for (const [id, task] of snapshot.tasks) taskState.set(id, { ...task });
        proposalStatus = snapshot.proposalStatus;
      }
      writes.push("rollback");
    },
    release: () => writes.push("release")
  });

  try {
    const route = replanningRoutes.stack.find((layer) =>
      layer.route?.path === "/proposals/:proposalId/review" && layer.route.methods.patch
    )?.route;
    assert.ok(route, "proposal review route should exist");
    const handler = route.stack[0].handle;
    const req = { params: { proposalId: "91" }, user: { id: 12 }, body: { decision } };
    const res = {
      statusCode: 200,
      body: undefined,
      status(code) { this.statusCode = code; return this; },
      json(value) { this.body = value; return this; }
    };
    let routeError;
    const connection = await db.getConnection();
    const originalBegin = connection.beginTransaction;
    connection.beginTransaction = async () => {
      snapshot = { tasks: [...taskState.entries()].map(([id, task]) => [id, { ...task }]), proposalStatus };
      await originalBegin();
    };
    db.getConnection = async () => connection;
    await handler(req, res, (error) => { routeError = error; errorHandler(error, req, res, () => {}); });
    return { status: res.statusCode, body: res.body, writes, routeError,
      taskState: Object.fromEntries(taskState), proposalStatus };
  } finally {
    db.execute = originalExecute;
    db.getConnection = originalGetConnection;
    console.error = originalConsoleError;
  }
}

test("a team member generates a dependency-aware proposal from a delay report", async () => {
  const result = await requestProposal();

  assert.equal(result.status, 201);
  assert.equal(result.body.proposal.id, 91);
  assert.equal(result.body.proposal.status, "pending");
  assert.equal(result.body.proposal.delayReportId, 6);
  assert.equal(result.body.proposal.feasible, true);
  assert.deepEqual(result.body.proposal.changes.map((change) => change.taskId), [23, 24]);
  assert.ok(result.body.proposal.changes.every((change) => change.delayReportId === 6));
  assert.equal(result.body.proposal.changes[0].previousDueDate, "2027-01-05");
  assert.equal(result.body.proposal.changes[0].proposedDueDate, "2027-01-10");
  assert.equal(result.body.proposal.changes[0].progressPercent, 25);
  assert.equal(result.body.proposal.changes[0].remainingHours, 10.5);
  assert.deepEqual(result.body.proposal.changes[1].affectedBy, [23]);
  assert.match(result.body.proposal.changes[1].reason, /Research/);
  assert.equal(result.insertCount, 1);
  const insert = result.queries.find(({ sql }) => sql.includes("INSERT INTO replanning_proposals"));
  const savedChanges = JSON.parse(result.insertValues[3]);
  assert.deepEqual(savedChanges, result.body.proposal.changes);
  assert.equal(result.insertValues[0], 4);
  assert.equal(result.insertValues[1], 12);
  assert.equal(result.insertValues[2], "Research needs more time");
  assert.ok(insert);
  assert.equal(result.queries.some(({ sql }) => sql.startsWith("UPDATE tasks")), false);
  assert.ok(result.transactionEvents.includes("commit"));
});

test("proposal generation uses subtask progress when deriving parent remaining work", async () => {
  const result = await requestProposal({
    tasks: [
      { id: 23, title: "Research", status: "in_progress", estimated_hours: 14, start_date: "2027-01-01", due_date: "2027-01-05", assignee_id: 8, weekly_capacity_hours: 14 }
    ],
    progress: [
      { task_id: 23, progress_percent: 25 },
      { task_id: 230, progress_percent: 100 }
    ],
    subtasks: [
      { id: 230, parent_task_id: 23, estimated_hours: 7, status: "done" },
      { id: 231, parent_task_id: 23, estimated_hours: 7, status: "todo" }
    ],
    dependencies: []
  });

  assert.equal(result.status, 201);
  assert.equal(result.body.proposal.changes[0].remainingHours, 7);
  assert.equal(result.body.proposal.changes[0].progressPercent, 50);
});

test("invalid or missing delay report IDs are rejected without inserting a proposal", async () => {
  const invalid = await requestProposal({ body: { delayReportId: 0 } });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.insertCount, 0);

  const missing = await requestProposal({ reportExists: false });
  assert.equal(missing.status, 404);
  assert.deepEqual(missing.body, { error: "Delay report not found" });
  assert.equal(missing.insertCount, 0);
});

test("a report from another assignment is not accessible", async () => {
  const result = await requestProposal({ reportExists: true, reportAssignmentId: 5 });

  assert.equal(result.status, 404);
  assert.equal(result.insertCount, 0);
});

test("a non-member cannot generate a proposal", async () => {
  const result = await requestProposal({ isMember: false });

  assert.equal(result.status, 404);
  assert.deepEqual(result.body, { error: "Assignment not found" });
  assert.equal(result.insertCount, 0);
});

test("an unauthenticated proposal request is rejected by the existing auth middleware", async () => {
  const result = await requestProposal({ token: false });

  assert.equal(result.status, 401);
  assert.deepEqual(result.body, { error: "Authentication required" });
  assert.equal(result.insertCount, 0);
  assert.equal(result.queries.length, 0);
});

test("a completed task cannot produce a proposal", async () => {
  const result = await requestProposal({ reportStatus: "done" });

  assert.equal(result.status, 409);
  assert.match(result.body.error, /completed task/i);
  assert.equal(result.insertCount, 0);
});

test("a second pending proposal for the assignment is rejected", async () => {
  const result = await requestProposal({
    existingProposals: [{ id: 40, status: "pending", proposed_changes: [] }]
  });

  assert.equal(result.status, 409);
  assert.match(result.body.error, /already pending/i);
  assert.equal(result.insertCount, 0);
});

test("a delay report included in an already-reviewed proposal cannot be reused", async () => {
  const result = await requestProposal({
    existingProposals: [{
      id: 40,
      status: "rejected",
      proposed_changes: [{ delayReportId: 6, taskId: 23, proposedDueDate: "2027-01-10" }]
    }]
  });

  assert.equal(result.status, 409);
  assert.match(result.body.error, /already been reviewed/i);
  assert.equal(result.insertCount, 0);
});

test("an infeasible schedule is returned clearly and is not saved", async () => {
  const result = await requestProposal({
    deadline: "2027-01-08",
    newDueDate: "2027-01-10"
  });

  assert.equal(result.status, 409);
  assert.equal(result.body.code, "REPLANNING_INFEASIBLE");
  assert.match(result.body.warnings.join(" "), /assignment deadline/i);
  assert.equal(result.insertCount, 0);
  assert.ok(result.transactionEvents.includes("rollback"));
});

test("proposal insertion failure rolls back and returns an internal error", async () => {
  const result = await requestProposal({ insertError: new Error("simulated proposal insert failure") });

  assert.equal(result.status, 500);
  assert.deepEqual(result.body, { error: "Internal server error" });
  assert.equal(result.insertCount, 1);
  assert.ok(result.transactionEvents.includes("rollback"));
  assert.match(result.routeError.message, /simulated proposal insert failure/);
});

test("a team member can report a delayed parent task", async () => {
  const result = await requestDelayReport();

  assert.equal(result.status, 201);
  assert.deepEqual(result.body.delayReport, {
    id: 123,
    assignmentId: 4,
    taskId: 23,
    reportedBy: 12,
    oldDueDate: "2026-11-18",
    newDueDate: "2026-11-20",
    reason: "The research task needs more time because two sources are unavailable."
  });
  const insert = result.queries.find(({ sql }) => sql.includes("INSERT INTO delay_reports"));
  assert.ok(insert.sql.includes("VALUES (?,?,?,?,?)"));
  assert.deepEqual(insert.values, [23, 12, "2026-11-18", "2026-11-20", "The research task needs more time because two sources are unavailable."]);
  assert.equal(result.queries.some(({ sql }) => sql.startsWith("UPDATE tasks")), false);
});

test("an unauthenticated delay report is rejected by the existing auth middleware", async () => {
  const result = await requestDelayReport({ token: false });

  assert.equal(result.status, 401);
  assert.deepEqual(result.body, { error: "Authentication required" });
  assert.equal(result.insertCount, 0);
  assert.equal(result.queries.length, 0);
});

test("a non-member cannot report a delay or insert a record", async () => {
  const result = await requestDelayReport({ isMember: false });

  assert.equal(result.status, 404);
  assert.deepEqual(result.body, { error: "Task or assignment not found" });
  assert.equal(result.insertCount, 0);
});

test("a task belonging to another assignment cannot be reported", async () => {
  const result = await requestDelayReport({ pathAssignmentId: "5", taskAssignmentId: 4 });

  assert.equal(result.status, 404);
  assert.equal(result.insertCount, 0);
  const lookup = result.queries.find(({ sql }) => sql.includes("FROM tasks t") && sql.includes("JOIN team_members tm"));
  assert.deepEqual(lookup.values, [12, 23, 5]);
});

test("a subtask cannot be reported as a delayed parent task", async () => {
  const result = await requestDelayReport({ parentTaskId: 22 });

  assert.equal(result.status, 400);
  assert.deepEqual(result.body, { error: "Delay reports must target a parent task" });
  assert.equal(result.insertCount, 0);
});

test("invalid assignment and task IDs are rejected before task lookup", async () => {
  for (const options of [
    { pathAssignmentId: "0" },
    { body: { taskId: 0, newDueDate: "2026-11-20", reason: "Task is delayed" } }
  ]) {
    const result = await requestDelayReport(options);
    assert.equal(result.status, 400);
    assert.equal(result.insertCount, 0);
    assert.equal(result.queries.some(({ sql }) => sql.includes("FROM tasks t")), false);
  }
});

test("invalid calendar dates are rejected", async () => {
  const result = await requestDelayReport({
    body: { taskId: 23, newDueDate: "2026-02-30", reason: "Task is delayed" }
  });

  assert.equal(result.status, 400);
  assert.equal(result.insertCount, 0);
  assert.equal(result.queries.some(({ sql }) => sql.includes("FROM tasks t")), false);
});

test("empty and excessively long delay reasons are rejected", async () => {
  for (const reason of ["   ", "r".repeat(501)]) {
    const result = await requestDelayReport({
      body: { taskId: 23, newDueDate: "2026-11-20", reason }
    });
    assert.equal(result.status, 400);
    assert.equal(result.insertCount, 0);
    assert.equal(result.queries.some(({ sql }) => sql.includes("FROM tasks t")), false);
  }
});

test("the proposed due date must be later than the current due date", async () => {
  const result = await requestDelayReport({
    body: { taskId: 23, newDueDate: "2026-11-18", reason: "Task is delayed" }
  });

  assert.equal(result.status, 409);
  assert.match(result.body.error, /must be later than the task's current due date/i);
  assert.equal(result.insertCount, 0);
});

test("a database insertion failure returns an error and no success response", async () => {
  const result = await requestDelayReport({ insertError: new Error("simulated insert failure") });

  assert.equal(result.status, 500);
  assert.deepEqual(result.body, { error: "Internal server error" });
  assert.equal(result.insertCount, 1);
  assert.match(result.routeError.message, /simulated insert failure/);
});

test("leader approval still applies proposed dates and accepts delay report metadata", async () => {
  const result = await requestProposalReview("approved");

  assert.equal(result.status, 200);
  assert.equal(result.body.status, "approved");
  assert.ok(result.writes.some((write) => typeof write === "object"
    && write.sql.startsWith("UPDATE tasks SET due_date=?")
    && write.values[0] === "2027-01-10"));
  assert.ok(result.writes.some((write) => typeof write === "object"
    && write.sql.startsWith("UPDATE replanning_proposals SET status=?")
    && write.values[0] === "approved"));
  assert.ok(result.writes.some((write) => typeof write === "object" && /FOR UPDATE/.test(write.sql)));
  assert.ok(result.writes.includes("commit"));
});

test("approval rejects a stale due date or task completed after proposal generation", async () => {
  for (const taskRows of [
    [{ id: 23, status: "todo", due_date: "2027-01-06" }],
    [{ id: 23, status: "done", due_date: "2027-01-05" }]
  ]) {
    const result = await requestProposalReview("approved", { taskRows });
    assert.equal(result.status, 409);
    assert.ok(result.writes.includes("rollback"));
    assert.equal(result.writes.some((write) => typeof write === "object" && write.sql.startsWith("UPDATE tasks SET due_date=?")), false);
  }

  const changes = [
    { taskId: 23, previousDueDate: "2027-01-05", proposedDueDate: "2027-01-10" },
    { taskId: 24, previousDueDate: "2027-01-10", proposedDueDate: "2027-01-15" }
  ];
  const staleLaterTask = await requestProposalReview("approved", {
    changes,
    taskRows: [
      { id: 23, status: "todo", due_date: "2027-01-05" },
      { id: 24, status: "todo", due_date: "2027-01-11" }
    ]
  });
  assert.equal(staleLaterTask.status, 409);
  assert.equal(staleLaterTask.taskState[23].due_date, "2027-01-05");
  assert.ok(staleLaterTask.writes.includes("rollback"));
});

test("a failed proposal status write rolls back prior task date updates", async () => {
  const changes = [
    { taskId: 23, previousDueDate: "2027-01-05", proposedDueDate: "2027-01-10" },
    { taskId: 24, previousDueDate: "2027-01-10", proposedDueDate: "2027-01-15" }
  ];
  const result = await requestProposalReview("approved", { changes, failProposalStatusUpdate: true });

  assert.equal(result.status, 500);
  assert.equal(result.taskState[23].due_date, "2027-01-05");
  assert.equal(result.taskState[24].due_date, "2027-01-10");
  assert.equal(result.proposalStatus, "pending");
  assert.ok(result.writes.some((write) => typeof write === "object" && write.sql.startsWith("UPDATE tasks SET due_date=?")));
  assert.ok(result.writes.includes("rollback"));
  assert.equal(result.writes.includes("commit"), false);
});

test("review locks and rechecks pending status, and conditional status update prevents a race", async () => {
  for (const decision of ["approved", "rejected"]) {
    const result = await requestProposalReview(decision, { loseProposalRace: true });
    assert.equal(result.status, 409);
    assert.deepEqual(result.body, { error: "Proposal has already been reviewed" });
    const beginIndex = result.writes.indexOf("begin");
    const selectIndex = result.writes.findIndex((write) => typeof write === "object" && write.sql.includes("FROM replanning_proposals p"));
    const statusUpdate = result.writes.find((write) => typeof write === "object" && write.sql.startsWith("UPDATE replanning_proposals SET status=?"));
    assert.ok(beginIndex >= 0 && selectIndex > beginIndex);
    assert.match(result.writes[selectIndex].sql, /FOR UPDATE/);
    assert.match(statusUpdate.sql, /status=\?/);
    assert.ok(result.writes.includes("rollback"));
    assert.equal(result.writes.includes("commit"), false);
  }
});

test("leader rejection still marks the proposal without changing task dates", async () => {
  const result = await requestProposalReview("rejected");

  assert.equal(result.status, 200);
  assert.equal(result.body.status, "rejected");
  assert.equal(result.writes.some((write) => typeof write === "object" && write.sql.startsWith("UPDATE tasks SET due_date=?")), false);
  assert.ok(result.writes.some((write) => typeof write === "object"
    && write.sql.startsWith("UPDATE replanning_proposals SET status=?")
    && write.values[0] === "rejected"));
  assert.ok(result.writes.includes("commit"));
});
