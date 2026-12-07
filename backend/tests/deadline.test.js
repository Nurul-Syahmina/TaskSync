const test = require("node:test");
const assert = require("node:assert/strict");
const toDeadline = require("../src/utils/deadline");

test("date-only deadlines resolve to 11:59:59 PM Malaysia time as a UTC instant", () => {
  assert.equal(toDeadline("2026-11-18").toISOString(), "2026-11-18T15:59:59.000Z");
});

test("ISO date-times with explicit offsets preserve their intended instant", () => {
  assert.equal(
    toDeadline("2026-11-18T17:30:00+08:00").toISOString(),
    "2026-11-18T09:30:00.000Z"
  );
  assert.equal(
    toDeadline("2026-11-18T09:30:00Z").toISOString(),
    "2026-11-18T09:30:00.000Z"
  );
});

test("an empty deadline remains null", () => {
  assert.equal(toDeadline(null), null);
});
