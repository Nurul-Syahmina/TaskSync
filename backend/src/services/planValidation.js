// Checks the plan returned by Gemini (Member 3) before it is saved. Returns an error message, or null if valid.
module.exports = function checkPlan(parentTasks) {
  const seen = new Set();
  for (const t of parentTasks) {
    if (seen.has(t.code)) return `Duplicate task code ${t.code}`;
    for (const dep of t.dependsOn || []) {
      if (dep === t.code) return `${t.code} cannot depend on itself`;
      if (!seen.has(dep)) return `${t.code} depends on ${dep}, which is not an earlier task`; // earlier-only also rules out loops
    }
    seen.add(t.code);
  }
  return null;
};
