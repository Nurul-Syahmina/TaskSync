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
