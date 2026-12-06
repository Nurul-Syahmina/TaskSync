// Feature 2 logic. Pure functions with no database access, so they are easy to test.
// FR-16 capacity, FR-17 allocate parent tasks, FR-18 subtasks follow their parent, FR-19 explanation, FR-20 warning.
const DAY = 86400000;

function weeksUntil(start, deadline) {
  return Math.max(0, (new Date(deadline) - new Date(start)) / DAY / 7);
}

// members: [{id, name, weeklyHours}] -> adds weeks and capacity (weekly hours x weeks left).
function withCapacity(members, start, deadline) {
  const weeks = weeksUntil(start, deadline);
  return members.map((m) => ({ ...m, weeks: +weeks.toFixed(2), capacity: +(m.weeklyHours * weeks).toFixed(1) }));
}

function summarize(loads, members, totalWork) {
  const warnings = [];
  const summary = members.map((m) => {
    const assignedHours = +(loads[m.id] || 0).toFixed(2);
    if (assignedHours > m.capacity) warnings.push(`${m.name} is over capacity (${assignedHours} h of ${m.capacity} h). Review the allocation.`);
    return { memberId: m.id, name: m.name, weeklyHours: m.weeklyHours, capacity: m.capacity, assignedHours,
      utilisation: m.capacity ? +(assignedHours / m.capacity).toFixed(2) : null };
  });
  const totalCap = +members.reduce((a, m) => a + m.capacity, 0).toFixed(1);
  if (totalWork > totalCap) warnings.unshift(`Insufficient group capacity: ${totalWork} h of work, ${totalCap} h available before the deadline.`);
  return { summary, warnings, totalWork, totalCap };
}

// parentTasks: [{id, code, title, estHours}], membersWithCapacity: output of withCapacity.
function allocate(parentTasks, members) {
  const load = Object.fromEntries(members.map((m) => [m.id, 0]));
  const assignments = [], extra = [];
  const label = (t) => t.code || t.title;
  const ordered = [...parentTasks].sort((a, b) => b.estHours - a.estHours || a.id - b.id); // biggest first
  for (const t of ordered) {
    const usable = members.filter((m) => m.capacity > 0);
    if (!usable.length) { extra.push(`No member has capacity before the deadline for ${label(t)}.`); continue; }
    const util = (m) => (load[m.id] + t.estHours) / m.capacity;
    const m = usable.reduce((a, b) => (util(b) < util(a) ? b : a)); // lowest workload relative to capacity
    const fits = load[m.id] + t.estHours <= m.capacity;
    load[m.id] += t.estHours;
    const pct = Math.round((100 * load[m.id]) / m.capacity);
    assignments.push({ taskId: t.id, code: t.code, title: t.title, memberId: m.id, memberName: m.name, estHours: t.estHours,
      explanation: fits
        ? `Assigned to ${m.name} because this ${t.estHours} h task keeps their workload at ${pct}% of capacity (${load[m.id]} h of ${m.capacity} h), the lowest of all members.`
        : `Assigned to ${m.name} as the member with the most room, but it exceeds their capacity (${load[m.id]} h of ${m.capacity} h).` });
  }
  assignments.sort((a, b) => a.taskId - b.taskId);
  const totalWork = +parentTasks.reduce((a, t) => a + t.estHours, 0).toFixed(2);
  const result = summarize(load, members, totalWork);
  result.warnings.push(...extra);
  return { assignments, ...result };
}
module.exports = { weeksUntil, withCapacity, summarize, allocate };
