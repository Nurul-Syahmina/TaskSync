const test = require("node:test");
const assert = require("node:assert/strict");
const { validatePlan, savePlan, generateAndSavePlan } = require("../src/services/planService");

const validPlan = {
  deadline: "2027-07-16",
  requirements: ["Build a web app"],
  gradingCriteria: [{ name: "Functionality", weight: 30 }],
  parentTasks: [
    { code: "T1", title: "Requirements", dependsOn: [], subtasks: [{ title: "Review brief", estHours: 2 }] },
    { code: "T2", title: "Design", dependsOn: ["T1"], subtasks: [{ title: "Draw design", estHours: 3 }] }
  ]
};

function fakeDatabase(failOn) {
  const calls = [];
  let nextId = 100;
  const connection = {
    beginTransaction: async () => calls.push("begin"),
    execute: async (sql, values) => {
      calls.push({ sql, values });
      if (failOn && sql.includes(failOn)) throw new Error("simulated database write failure");
      if (sql.startsWith("INSERT INTO tasks")) return [{ insertId: ++nextId }, []];
      return [{}, []];
    },
    commit: async () => calls.push("commit"),
    rollback: async () => calls.push("rollback"),
    release: () => calls.push("release")
  };
  return { calls, connection, getConnection: async () => connection };
}

test("validates plan shape and dependency ordering through the shared checks", () => {
  const parsed = validatePlan(validPlan);
  assert.equal(parsed.parentTasks.length, 2);
  assert.throws(() => validatePlan({ ...validPlan, parentTasks: [
    { ...validPlan.parentTasks[0], dependsOn: ["T2"] }, validPlan.parentTasks[1]
  ] }), /not an earlier task/);
  assert.throws(() => validatePlan({ ...validPlan, parentTasks: [] }), /required TaskSync format/);
});

test("saves requirements, criteria, tasks and dependencies in one transaction", async () => {
  const database = fakeDatabase();
  const plan = validatePlan(validPlan);
  const result = await savePlan({ assignmentId: 5, userId: 9, plan, database });
  assert.deepEqual(result, { stage: "plan_generated", parentTasks: 2 });
  assert.equal(database.calls[0], "begin");
  assert.equal(database.calls.at(-2), "commit");
  assert.equal(database.calls.at(-1), "release");
  assert.ok(database.calls.some((call) => typeof call === "object" && call.sql.startsWith("INSERT INTO task_dependencies")));
  const update = database.calls.find((call) => typeof call === "object" && call.sql.startsWith("UPDATE assignments"));
  assert.deepEqual(JSON.parse(update.values[0]), validPlan.requirements);
  assert.deepEqual(JSON.parse(update.values[1]), validPlan.gradingCriteria);
  assert.equal(update.values[2].toISOString(), "2027-07-16T15:59:59.000Z");
});

test("rolls back and releases the connection if a database write fails", async () => {
  const database = fakeDatabase("task_dependencies");
  await assert.rejects(savePlan({ assignmentId: 5, userId: 9, plan: validatePlan(validPlan), database }), /simulated database write failure/);
  assert.ok(database.calls.includes("rollback"));
  assert.ok(!database.calls.includes("commit"));
  assert.equal(database.calls.at(-1), "release");
});

test("does not open a database transaction when generation or validation fails", async () => {
  let databaseCalls = 0;
  const database = { getConnection: async () => { databaseCalls++; throw new Error("should not connect"); } };
  await assert.rejects(generateAndSavePlan({
    assignmentId: 5, userId: 9, briefText: "brief", database,
    generatePlan: async () => { throw new Error("Gemini unavailable"); }
  }), /Gemini unavailable/);
  await assert.rejects(generateAndSavePlan({
    assignmentId: 5, userId: 9, briefText: "brief", database,
    generatePlan: async () => ({ parentTasks: [] })
  }), /required TaskSync format/);
  assert.equal(databaseCalls, 0);
});

test("generates and validates before saving, then returns the generated plan", async () => {
  const database = fakeDatabase();
  const result = await generateAndSavePlan({
    assignmentId: 5, userId: 9, briefText: "brief", database,
    generatePlan: async () => validPlan
  });
  assert.equal(result.plan.parentTasks.length, 2);
  assert.equal(result.stage, "plan_generated");
  assert.ok(database.calls.includes("commit"));
});
