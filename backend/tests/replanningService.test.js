const test = require("node:test");
const assert = require("node:assert/strict");
const { generateReplanningSchedule } = require("../src/services/replanningService");

function task(id, overrides = {}) {
  return {
    id,
    title: `Task ${id}`,
    status: "todo",
    estimatedHours: 7,
    startDate: null,
    dueDate: "2027-01-05",
    assigneeId: 10,
    weeklyCapacityHours: 7,
    ...overrides
  };
}

function schedule(overrides = {}) {
  return generateReplanningSchedule({
    assignmentDeadline: "2027-02-28",
    asOfDate: "2027-01-01",
    delayReport: { taskId: 1, proposedNewDueDate: "2027-01-10" },
    tasks: [task(1)],
    latestProgressByTask: {},
    dependencies: [],
    ...overrides
  });
}

function changeFor(result, taskId) {
  return result.changes.find((change) => change.taskId === taskId);
}

test("reported task uses the proposed date unless remaining work requires a later finish", () => {
  const result = schedule({
    tasks: [task(1, { estimatedHours: 14, weeklyCapacityHours: 7 })]
  });

  assert.equal(result.feasible, true);
  assert.equal(changeFor(result, 1).proposedDueDate, "2027-01-14");
  assert.match(changeFor(result, 1).reason, /remaining work requires a later finish/i);
});

test("a chain of dependent tasks is scheduled after each prerequisite", () => {
  const result = schedule({
    tasks: [task(1), task(2), task(3, { estimatedHours: 3.5 })],
    dependencies: [
      { task_id: 2, depends_on_task_id: 1 },
      { task_id: 3, depends_on_task_id: 2 }
    ]
  });

  assert.deepEqual(result.changes.map(({ taskId, proposedDueDate }) => [taskId, proposedDueDate]), [
    [1, "2027-01-10"],
    [2, "2027-01-17"],
    [3, "2027-01-21"]
  ]);
  assert.deepEqual(changeFor(result, 3).affectedBy, [2]);
  assert.match(changeFor(result, 3).reason, /Task 2 \(#2\) on 2027-01-17; this task starts no earlier than 2027-01-18/);
});

test("a task with multiple prerequisites starts after the latest prerequisite", () => {
  const result = schedule({
    tasks: [
      task(1, { assigneeId: 11 }),
      task(2, { assigneeId: 12 }),
      task(3, { estimatedHours: 14, assigneeId: 13 }),
      task(4, { estimatedHours: 7, dueDate: "2027-01-20", assigneeId: 14, weeklyCapacityHours: 14 })
    ],
    dependencies: [
      { task_id: 2, depends_on_task_id: 1 },
      { task_id: 3, depends_on_task_id: 1 },
      { task_id: 4, depends_on_task_id: 2 },
      { task_id: 4, depends_on_task_id: 3 }
    ]
  });

  assert.equal(changeFor(result, 2).proposedDueDate, "2027-01-17");
  assert.equal(changeFor(result, 3).proposedDueDate, "2027-01-24");
  assert.equal(changeFor(result, 4).proposedDueDate, "2027-01-28");
  assert.deepEqual(changeFor(result, 4).affectedBy, [2, 3]);
});

test("completed tasks and tasks beyond a completed downstream task remain unchanged", () => {
  const tasks = [
    task(1),
    task(2, { status: "done", dueDate: "2027-01-07" }),
    task(3, { dueDate: "2027-01-20" })
  ];
  const result = schedule({
    tasks,
    dependencies: [
      { task_id: 2, depends_on_task_id: 1 },
      { task_id: 3, depends_on_task_id: 2 }
    ]
  });

  assert.deepEqual(result.changes.map((change) => change.taskId), [1]);
  assert.equal(tasks[1].dueDate, "2027-01-07");
  assert.equal(tasks[2].dueDate, "2027-01-20");
});

test("in-progress tasks preserve their existing start date", () => {
  const inProgress = task(1, {
    status: "in_progress",
    startDate: "2026-12-20",
    estimatedHours: 14,
    weeklyCapacityHours: 7
  });
  const result = schedule({ tasks: [inProgress], asOfDate: "2027-01-05" });

  assert.equal(changeFor(result, 1).proposedDueDate, "2027-01-18");
  assert.equal(inProgress.startDate, "2026-12-20");
  assert.equal(Object.hasOwn(changeFor(result, 1), "startDate"), false);
});

test("remaining hours are adjusted using the latest progress percentage", () => {
  const result = schedule({
    tasks: [task(1, { estimatedHours: 20, weeklyCapacityHours: 10 })],
    latestProgressByTask: { 1: 50 },
    delayReport: { taskId: 1, proposedNewDueDate: "2027-01-03" }
  });

  assert.equal(changeFor(result, 1).remainingHours, 10);
  assert.equal(changeFor(result, 1).proposedDueDate, "2027-01-07");
});

test("different assigned member capacities produce different task durations", () => {
  const result = schedule({
    tasks: [
      task(1, { weeklyCapacityHours: 14 }),
      task(2, { estimatedHours: 14, weeklyCapacityHours: 14, assigneeId: 11 }),
      task(3, { estimatedHours: 14, weeklyCapacityHours: 7, assigneeId: 12 })
    ],
    dependencies: [
      { task_id: 2, depends_on_task_id: 1 },
      { task_id: 3, depends_on_task_id: 1 }
    ]
  });

  assert.equal(changeFor(result, 2).proposedDueDate, "2027-01-17");
  assert.equal(changeFor(result, 3).proposedDueDate, "2027-01-24");
});

test("parallel work for one member is leveled instead of using capacity twice", () => {
  const result = schedule({
    assignmentDeadline: "2027-01-31",
    tasks: [
      task(1, { estimatedHours: 14, weeklyCapacityHours: 14 }),
      task(2, { estimatedHours: 14, weeklyCapacityHours: 14 })
    ]
  });

  assert.equal(result.feasible, true);
  assert.equal(changeFor(result, 1).proposedDueDate, "2027-01-10");
  assert.equal(changeFor(result, 2).proposedDueDate, "2027-01-17");
});

test("two parallel 14-hour tasks cannot both fit within one week of a 14-hour member", () => {
  const result = schedule({
    assignmentDeadline: "2027-01-14",
    tasks: [
      task(1, { estimatedHours: 14, weeklyCapacityHours: 14 }),
      task(2, { estimatedHours: 14, weeklyCapacityHours: 14 })
    ]
  });

  assert.equal(result.feasible, false);
  assert.equal(changeFor(result, 2).proposedDueDate, "2027-01-17");
  assert.match(result.warnings.join(" "), /after the assignment deadline 2027-01-14/);
});

test("subtask-only progress determines the parent's remaining work", () => {
  const result = schedule({
    tasks: [task(1, { estimatedHours: 20, weeklyCapacityHours: 10 })],
    subtaskProgressByParent: { 1: [
      { estimatedHours: 10, progressPercent: 100, status: "done" },
      { estimatedHours: 10, progressPercent: null, status: "todo" }
    ] },
    latestProgressByTask: {}
  });

  assert.equal(changeFor(result, 1).remainingHours, 10);
});

test("subtask progress takes precedence over parent progress without double-counting", () => {
  const result = schedule({
    tasks: [task(1, { estimatedHours: 20, weeklyCapacityHours: 10 })],
    latestProgressByTask: { 1: 80 },
    subtaskProgressByParent: { 1: [
      { estimatedHours: 10, progressPercent: 50, status: "in_progress" },
      { estimatedHours: 10, progressPercent: null, status: "todo" }
    ] }
  });

  assert.equal(changeFor(result, 1).remainingHours, 15);
  assert.equal(changeFor(result, 1).progressPercent, 25);
});

test("missing estimate, missing assignee, and zero capacity make the result infeasible", () => {
  const cases = [
    { input: { estimatedHours: null }, expected: /estimated hours/i },
    { input: { assigneeId: null }, expected: /no assigned member/i },
    { input: { weeklyCapacityHours: 0 }, expected: /zero or missing weekly capacity/i }
  ];

  for (const { input, expected } of cases) {
    const result = schedule({ tasks: [task(1, input)] });
    assert.equal(result.feasible, false);
    assert.equal(result.status, "infeasible");
    assert.deepEqual(result.changes, []);
    assert.match(result.warnings.join(" "), expected);
  }
});

test("a projected finish after the assignment deadline is infeasible and reports both dates", () => {
  const result = schedule({
    assignmentDeadline: "2027-01-15",
    delayReport: { taskId: 1, proposedNewDueDate: "2027-01-20" }
  });

  assert.equal(result.feasible, false);
  assert.equal(changeFor(result, 1).proposedDueDate, "2027-01-20");
  assert.match(result.warnings[0], /2027-01-20.*2027-01-15/);
});

test("dependency cycles return a clear conflict result", () => {
  const result = schedule({
    tasks: [task(1), task(2)],
    dependencies: [
      { task_id: 2, depends_on_task_id: 1 },
      { task_id: 1, depends_on_task_id: 2 }
    ]
  });

  assert.equal(result.feasible, false);
  assert.equal(result.error.code, "DEPENDENCY_CYCLE");
  assert.match(result.error.message, /cycle/i);
  assert.deepEqual(result.changes, []);
});

test("the same input always returns stable ordered output", () => {
  const input = {
    tasks: [task(3), task(1), task(2)],
    dependencies: [
      { task_id: 3, depends_on_task_id: 1 },
      { task_id: 2, depends_on_task_id: 1 }
    ]
  };

  assert.deepEqual(schedule(input), schedule(input));
  assert.deepEqual(schedule(input).changes.map((change) => change.taskId), [1, 2, 3]);
});

test("a downstream task is not moved earlier than its existing due date", () => {
  const result = schedule({
    tasks: [task(1), task(2, { dueDate: "2027-01-30" })],
    dependencies: [{ task_id: 2, depends_on_task_id: 1 }]
  });

  assert.equal(changeFor(result, 2), undefined);
  assert.deepEqual(result.changes.map((change) => change.taskId), [1]);
});
