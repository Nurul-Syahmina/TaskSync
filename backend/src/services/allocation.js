// Feature 2 logic. Pure functions with no database access, so they are easy to test.
// FR-16 capacity, FR-17 allocate parent tasks, FR-18 subtasks follow their parent, FR-19 explanation, FR-20 warning.
const DAY = 86400000;
const MAX_EXPLANATION_LENGTH = 500;

function formatHours(hours) {
  return Number(hours.toFixed(2)).toString();
}

function formatUtilisation(ratio) {
  return `${(ratio * 100).toFixed(1)}%`;
}

function comparisonName(member) {
  const name = String(member.name);
  return name.length <= 24 ? name : `${name.slice(0, 19)}… (#${member.id})`;
}

function makeExplanation({ member, beforeHours, taskHours, afterHours, capacity, utilisation, fits, comparisons }) {
  const reason = fits
    ? "the lowest projected utilisation among eligible members"
    : "the lowest projected utilisation among eligible members, but the projected workload exceeds capacity";
  const base = `Selected ${member.name} because they had ${reason}: ${formatHours(beforeHours)} h before + ${formatHours(taskHours)} h task = ${formatHours(afterHours)} h of ${formatHours(capacity)} h capacity (${formatUtilisation(utilisation)} projected).`;
  const alternatives = comparisons
    .filter((candidate) => candidate.member.id !== member.id)
    .map((candidate) => `${comparisonName(candidate.member)} ${formatUtilisation(candidate.utilisation)}`);

  if (!alternatives.length) {
    const noAlternativeText = `${base} No other eligible members.`;
    return noAlternativeText.length <= MAX_EXPLANATION_LENGTH
      ? noAlternativeText
      : `${noAlternativeText.slice(0, MAX_EXPLANATION_LENGTH - 1)}…`;
  }

  const prefix = " Other eligible projected utilisation (same or higher): ";
  const shown = [];
  let omitted = alternatives.length;
  for (const alternative of alternatives) {
    const next = [...shown, alternative];
    const nextOmitted = alternatives.length - next.length;
    const suffix = nextOmitted ? `; ${nextOmitted} more` : "";
    if ((base + prefix + next.join(", ") + suffix).length > MAX_EXPLANATION_LENGTH) break;
    shown.push(alternative);
    omitted = nextOmitted;
  }

  let suffix = omitted ? `; ${omitted} more eligible members had equal or higher utilisation` : "";
  while ((base + prefix + shown.join(", ") + suffix).length > MAX_EXPLANATION_LENGTH && shown.length) {
    shown.pop();
    omitted += 1;
    suffix = `; ${omitted} more eligible members had equal or higher utilisation`;
  }

  const explanation = `${base}${prefix}${shown.length ? shown.join(", ") : "none listed"}${suffix}`;
  return explanation.length <= MAX_EXPLANATION_LENGTH
    ? explanation
    : `${base} Other eligible members had equal or higher projected utilisation.`;
}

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
    const beforeHours = load[m.id];
    const afterHours = beforeHours + t.estHours;
    const fits = load[m.id] + t.estHours <= m.capacity;
    const comparisons = usable.map((member) => ({ member, utilisation: util(member) }));
    const explanation = makeExplanation({
      member: m,
      beforeHours,
      taskHours: t.estHours,
      afterHours,
      capacity: m.capacity,
      utilisation: util(m),
      fits,
      comparisons
    });
    load[m.id] += t.estHours;
    assignments.push({ taskId: t.id, code: t.code, title: t.title, memberId: m.id, memberName: m.name, estHours: t.estHours,
      explanation });
  }
  assignments.sort((a, b) => a.taskId - b.taskId);
  const totalWork = +parentTasks.reduce((a, t) => a + t.estHours, 0).toFixed(2);
  const result = summarize(load, members, totalWork);
  result.warnings.push(...extra);
  return { assignments, ...result };
}
module.exports = { weeksUntil, withCapacity, summarize, allocate };
