const test = require("node:test"), assert = require("node:assert");
const checkPlan = require("../src/services/planValidation");

test("accepts dependencies on earlier tasks", () => {
  assert.strictEqual(checkPlan([{ code: "T1", dependsOn: [] }, { code: "T2", dependsOn: ["T1"] }]), null);
});
test("rejects unknown, forward, self and duplicate references", () => {
  assert.ok(checkPlan([{ code: "T1", dependsOn: ["T9"] }]));
  assert.ok(checkPlan([{ code: "T1", dependsOn: ["T2"] }, { code: "T2", dependsOn: [] }]));
  assert.ok(checkPlan([{ code: "T1", dependsOn: ["T1"] }]));
  assert.ok(checkPlan([{ code: "T1" }, { code: "T1" }]));
});
