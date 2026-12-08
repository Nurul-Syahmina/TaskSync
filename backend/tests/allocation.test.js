const test = require("node:test"), assert = require("node:assert");
const { withCapacity, allocate, summarize } = require("../src/services/allocation");

const tasks = [["T1", 6], ["T2", 8], ["T3", 20], ["T4", 6], ["T5", 4]].map(([code, h], i) => ({ id: i + 1, code, title: code, estHours: h }));
const members = [["Ainin", 12], ["Nurul", 12], ["Azuah", 12], ["Amira", 8], ["Dania", 12]].map(([name, weeklyHours], i) => ({ id: i + 1, name, weeklyHours }));

test("capacity = weekly hours x weeks left", () => {
  const cap = withCapacity(members, "2027-06-04", "2027-07-16"); // 6 weeks
  assert.strictEqual(cap[0].capacity, 72);
  assert.strictEqual(cap[3].capacity, 48);
});
test("every parent task is assigned once, nobody is over capacity, each has an explanation", () => {
  const r = allocate(tasks, withCapacity(members, "2027-06-04", "2027-07-16"));
  assert.strictEqual(r.assignments.length, 5);
  assert.strictEqual(r.warnings.length, 0);
  assert.ok(r.summary.every((s) => s.assignedHours <= s.capacity));
  assert.ok(r.assignments.every((a) => a.explanation.length > 10));
});
test("warns when the group does not have enough capacity (FR-20)", () => {
  const r = allocate(tasks, withCapacity(members, "2027-07-13", "2027-07-16"));
  assert.ok(r.warnings[0].startsWith("Insufficient group capacity"));
});
test("deadline already passed gives zero capacity and no crash", () => {
  const r = allocate(tasks, withCapacity(members, "2027-07-20", "2027-07-16"));
  assert.strictEqual(r.assignments.length, 0);
  assert.ok(r.warnings.length > 0);
});
test("summarize flags a member over capacity after a manual reassignment", () => {
  const cap = withCapacity(members, "2027-06-04", "2027-07-16");
  const r = summarize({ 4: 60 }, cap, 60); // Amira has 48 h
  assert.ok(r.warnings.some((w) => w.includes("Amira is over capacity")));
});

test("explanations show workload before and after each task with candidate comparisons", () => {
  const result = allocate(
    [
      { id: 1, code: "T1", title: "First task", estHours: 4 },
      { id: 2, code: "T2", title: "Later task", estHours: 4 }
    ],
    [
      { id: 1, name: "Alice", capacity: 20 },
      { id: 2, name: "Bob", capacity: 10 }
    ]
  );

  const firstTask = result.assignments.find((assignment) => assignment.taskId === 1);
  const laterTask = result.assignments.find((assignment) => assignment.taskId === 2);
  assert.equal(firstTask.memberName, "Alice");
  assert.match(firstTask.explanation, /0 h before \+ 4 h task = 4 h of 20 h capacity \(20\.0% projected\)/);
  assert.match(firstTask.explanation, /lowest projected utilisation among eligible members/i);
  assert.match(firstTask.explanation, /Bob 40\.0%/);
  assert.match(laterTask.explanation, /4 h before \+ 4 h task = 8 h of 20 h capacity \(40\.0% projected\)/);
  assert.equal(result.summary.find((member) => member.memberId === 1).utilisation, 0.4);
});

test("candidate comparisons exclude zero-capacity members", () => {
  const result = allocate(
    [{ id: 1, code: "T1", title: "Research", estHours: 5 }],
    [
      { id: 1, name: "Unavailable", capacity: 0 },
      { id: 2, name: "Alice", capacity: 10 },
      { id: 3, name: "Bob", capacity: 20 }
    ]
  );

  assert.equal(result.assignments[0].memberName, "Bob");
  assert.match(result.assignments[0].explanation, /Alice 50\.0%/);
  assert.doesNotMatch(result.assignments[0].explanation, /Unavailable/);
});

test("over-capacity explanation identifies the lowest projected utilisation without claiming most room", () => {
  const result = allocate(
    [{ id: 1, code: "T1", title: "Large task", estHours: 30 }],
    [
      { id: 1, name: "Alice", capacity: 10 },
      { id: 2, name: "Bob", capacity: 20 }
    ]
  );

  const explanation = result.assignments[0].explanation;
  assert.equal(result.assignments[0].memberName, "Bob");
  assert.match(explanation, /0 h before \+ 30 h task = 30 h of 20 h capacity \(150\.0% projected\)/);
  assert.match(explanation, /lowest projected utilisation among eligible members/i);
  assert.match(explanation, /projected workload exceeds capacity/i);
  assert.match(explanation, /Alice 300\.0%/);
  assert.doesNotMatch(explanation, /most room/i);
});

test("explanations stay within the database's 500-character column limit", () => {
  const manyMembers = Array.from({ length: 25 }, (_, index) => ({
    id: index + 1,
    name: `${String(index + 1).padStart(2, "0")}-${"Long member name ".repeat(5)}`,
    capacity: 20
  }));
  const result = allocate(
    [{ id: 1, code: "T1", title: "Research", estHours: 4 }],
    manyMembers
  );

  assert.ok(result.assignments[0].explanation.length <= 500);
  assert.match(result.assignments[0].explanation, /eligible members had equal or higher utilisation/);
});
