const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const MALAYSIA_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kuala_Lumpur",
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
});

function isRealDateOnly(value) {
  if (!DATE_ONLY.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 1000) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

function dateOnly(value, fieldName, { required = false } = {}) {
  if (value == null || value === "") {
    if (required) throw new TypeError(`${fieldName} is required`);
    return null;
  }

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw new TypeError(`${fieldName} must be a valid date`);
    const parts = Object.fromEntries(MALAYSIA_DATE_FORMATTER.formatToParts(value)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  }

  const input = String(value);
  if (DATE_ONLY.test(input)) {
    if (!isRealDateOnly(input)) throw new TypeError(`${fieldName} must be a real YYYY-MM-DD date`);
    return input;
  }

  const parsed = new Date(input);
  if (Number.isNaN(parsed.getTime())) throw new TypeError(`${fieldName} must be a valid date`);
  const parts = Object.fromEntries(MALAYSIA_DATE_FORMATTER.formatToParts(parsed)
    .filter((part) => part.type !== "literal")
    .map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function addDays(value, days) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function maxDate(values) {
  return values.filter(Boolean).sort().at(-1) || null;
}

function normalizeStatus(status) {
  return String(status || "todo").toLowerCase();
}

function infeasible(warnings, extra = {}) {
  return { status: "infeasible", feasible: false, changes: [], warnings, ...extra };
}

/**
 * Build a deterministic dependency-aware due-date proposal without database access.
 *
 * Date-only task values use YYYY-MM-DD. assignmentDeadline and asOfDate may also
 * be Date/ISO values; timestamps are converted to their Asia/Kuala_Lumpur date.
 * Each task must include id, title, status, estimatedHours, startDate, dueDate,
 * assigneeId, and weeklyCapacityHours. latestProgressByTask maps task IDs to the
 * latest progress percentage. Dependencies use task_id / depends_on_task_id.
 */
function generateReplanningSchedule({
  assignmentDeadline,
  asOfDate,
  delayReport,
  tasks,
  latestProgressByTask = {},
  subtaskProgressByParent = {},
  dependencies = []
}) {
  if (!delayReport || !Number.isInteger(Number(delayReport.taskId)) || Number(delayReport.taskId) <= 0) {
    throw new TypeError("delayReport.taskId must be a positive integer");
  }
  if (!Array.isArray(tasks) || !Array.isArray(dependencies)) {
    throw new TypeError("tasks and dependencies must be arrays");
  }

  const deadline = dateOnly(assignmentDeadline, "assignmentDeadline", { required: true });
  const scheduleDate = dateOnly(asOfDate, "asOfDate", { required: true });
  const requestedDueDate = dateOnly(delayReport.proposedNewDueDate, "delayReport.proposedNewDueDate", { required: true });
  const reportTaskId = Number(delayReport.taskId);
  const taskById = new Map();

  for (const source of tasks) {
    const id = Number(source.id);
    if (!Number.isInteger(id) || id <= 0) throw new TypeError("Each task must have a positive integer id");
    if (taskById.has(id)) throw new TypeError(`Duplicate task id ${id}`);
    taskById.set(id, {
      ...source,
      id,
      status: normalizeStatus(source.status),
      startDate: dateOnly(source.startDate, `tasks[${id}].startDate`),
      dueDate: dateOnly(source.dueDate, `tasks[${id}].dueDate`)
    });
  }

  const reportedTask = taskById.get(reportTaskId);
  if (!reportedTask) {
    return infeasible([`Delay report task ${reportTaskId} is not present in the assignment task list.`]);
  }
  if (reportedTask.status === "done") {
    return infeasible([`Completed task ${reportTaskId} cannot be rescheduled.`]);
  }

  const prerequisiteIds = new Map([...taskById.keys()].map((id) => [id, new Set()]));
  const dependentIds = new Map([...taskById.keys()].map((id) => [id, new Set()]));
  for (const dependency of dependencies) {
    const taskId = Number(dependency.task_id);
    const prerequisiteId = Number(dependency.depends_on_task_id);
    if (!taskById.has(taskId) || !taskById.has(prerequisiteId)) {
      return infeasible([`Dependency ${taskId} → ${prerequisiteId} references a task outside the assignment task list.`]);
    }
    prerequisiteIds.get(taskId).add(prerequisiteId);
    dependentIds.get(prerequisiteId).add(taskId);
  }

  // A completed task is a stop in the downstream impact walk: its work is finished,
  // so a delay before it no longer moves tasks beyond it.
  const affected = new Set([reportTaskId]);
  const pending = [reportTaskId];
  while (pending.length) {
    const currentId = pending.shift();
    const downstreamIds = [...dependentIds.get(currentId)].sort((a, b) => a - b);
    for (const downstreamId of downstreamIds) {
      if (affected.has(downstreamId) || taskById.get(downstreamId).status === "done") continue;
      affected.add(downstreamId);
      pending.push(downstreamId);
    }
  }

  // A delay consumes capacity from the same assignee's schedule. Include that
  // member's other unfinished work so parallel tasks cannot each claim the full
  // weekly capacity independently. Continue through dependents of newly included
  // work until both workload and dependency impacts have reached a fixed point.
  let workloadExpanded = true;
  while (workloadExpanded) {
    workloadExpanded = false;
    const impactedAssignees = new Set([...affected]
      .map((id) => taskById.get(id).assigneeId)
      .filter((id) => id != null)
      .map(Number));
    for (const task of taskById.values()) {
      if (task.status !== "done" && !affected.has(task.id)
        && task.assigneeId != null && impactedAssignees.has(Number(task.assigneeId))) {
        affected.add(task.id);
        pending.push(task.id);
        workloadExpanded = true;
      }
    }
    while (pending.length) {
      const currentId = pending.shift();
      for (const downstreamId of [...dependentIds.get(currentId)].sort((a, b) => a - b)) {
        if (affected.has(downstreamId) || taskById.get(downstreamId).status === "done") continue;
        affected.add(downstreamId);
        pending.push(downstreamId);
        workloadExpanded = true;
      }
    }
  }

  const inDegree = new Map([...affected].map((id) => [id,
    [...prerequisiteIds.get(id)].filter((prerequisiteId) => affected.has(prerequisiteId)).length
  ]));
  const ready = [...affected].filter((id) => inDegree.get(id) === 0).sort((a, b) => a - b);
  const orderedIds = [];
  while (ready.length) {
    const currentId = ready.shift();
    orderedIds.push(currentId);
    for (const downstreamId of [...dependentIds.get(currentId)].sort((a, b) => a - b)) {
      if (!affected.has(downstreamId)) continue;
      inDegree.set(downstreamId, inDegree.get(downstreamId) - 1);
      if (inDegree.get(downstreamId) === 0) {
        ready.push(downstreamId);
        ready.sort((a, b) => a - b);
      }
    }
  }

  if (orderedIds.length !== affected.size) {
    const cyclicIds = [...affected].filter((id) => !orderedIds.includes(id)).sort((a, b) => a - b);
    return infeasible([`Dependency cycle detected among affected tasks: ${cyclicIds.join(", ")}.`], {
      error: {
        code: "DEPENDENCY_CYCLE",
        message: "A dependency cycle prevents a valid re-planning schedule."
      }
    });
  }

  const warnings = [];
  for (const taskId of orderedIds) {
    const task = taskById.get(taskId);
    if (!Number.isFinite(Number(task.estimatedHours)) || Number(task.estimatedHours) <= 0) {
      warnings.push(`Task ${task.id} (${task.title}) has no positive estimated hours, so its duration cannot be calculated.`);
    }
    if (task.assigneeId == null || task.assigneeId === "" || !Number.isFinite(Number(task.assigneeId)) || Number(task.assigneeId) <= 0) {
      warnings.push(`Task ${task.id} (${task.title}) has no assigned member, so its weekly capacity is unknown.`);
    } else if (!Number.isFinite(Number(task.weeklyCapacityHours)) || Number(task.weeklyCapacityHours) <= 0) {
      warnings.push(`Task ${task.id} (${task.title}) has zero or missing weekly capacity for its assigned member.`);
    }
    for (const prerequisiteId of prerequisiteIds.get(taskId)) {
      const prerequisite = taskById.get(prerequisiteId);
      if (prerequisite.status !== "done" && !affected.has(prerequisiteId) && !prerequisite.dueDate) {
        warnings.push(`Task ${task.id} (${task.title}) depends on unfinished task ${prerequisiteId}, which has no due date.`);
      }
    }
  }
  if (warnings.length) return infeasible(warnings);

  const projectedDueDate = new Map();
  for (const task of taskById.values()) {
    if (task.status === "done") projectedDueDate.set(task.id, task.dueDate);
    else if (!affected.has(task.id)) projectedDueDate.set(task.id, task.dueDate);
  }

  const changes = [];
  const deadlineWarnings = [];
  const memberScheduledUntil = new Map();
  for (const taskId of orderedIds) {
    const task = taskById.get(taskId);
    const progressValue = latestProgressByTask[taskId] ?? latestProgressByTask[String(taskId)] ?? 0;
    let progressPercent = Number(progressValue);
    if (!Number.isFinite(progressPercent) || progressPercent < 0 || progressPercent > 100) {
      throw new TypeError(`Progress for task ${taskId} must be between 0 and 100`);
    }
    const estimatedHours = Number(task.estimatedHours);
    const subtaskProgress = subtaskProgressByParent[taskId] ?? subtaskProgressByParent[String(taskId)];
    const hasSubtaskProgress = Array.isArray(subtaskProgress) && subtaskProgress.length > 0;
    const remainingHours = hasSubtaskProgress
      ? +subtaskProgress.reduce((total, subtask) => {
        const subtaskHours = Number(subtask.estimatedHours);
        const subtaskPercent = Number(subtask.status === "done" ? 100 : (subtask.progressPercent ?? 0));
        if (!Number.isFinite(subtaskHours) || subtaskHours < 0
          || !Number.isFinite(subtaskPercent) || subtaskPercent < 0 || subtaskPercent > 100) {
          throw new TypeError(`Subtask progress and estimated hours for task ${taskId} must be valid`);
        }
        return total + (subtaskHours * (100 - subtaskPercent)) / 100;
      }, 0).toFixed(2)
      : +((estimatedHours * (100 - progressPercent)) / 100).toFixed(2);
    if (hasSubtaskProgress && estimatedHours > 0) {
      progressPercent = +Math.max(0, Math.min(100, (1 - remainingHours / estimatedHours) * 100)).toFixed(2);
    }
    // When child progress exists, it is the source of truth for parent remaining
    // work. Parent progress is intentionally ignored to avoid counting the same
    // completed work twice. With no child progress, retain parent-level progress.
    const weeklyCapacity = Number(task.weeklyCapacityHours);
    const durationDays = Math.ceil((remainingHours / weeklyCapacity) * 7);

    const prerequisiteFinishDates = [];
    const prerequisiteConstraints = [];
    for (const prerequisiteId of prerequisiteIds.get(taskId)) {
      const prerequisite = taskById.get(prerequisiteId);
      if (prerequisite.status === "done") continue;
      const prerequisiteDueDate = projectedDueDate.get(prerequisiteId) || prerequisite.dueDate;
      if (prerequisiteDueDate) {
        const nextStartDate = addDays(prerequisiteDueDate, 1);
        prerequisiteFinishDates.push(nextStartDate);
        prerequisiteConstraints.push({ task: prerequisite, dueDate: prerequisiteDueDate, nextStartDate });
      }
    }
    const latestPrerequisiteStart = maxDate(prerequisiteFinishDates);
    const latestPrerequisites = prerequisiteConstraints
      .filter((prerequisite) => prerequisite.nextStartDate === latestPrerequisiteStart);

    const memberAvailableDate = task.assigneeId == null
      ? null
      : memberScheduledUntil.has(Number(task.assigneeId))
        ? addDays(memberScheduledUntil.get(Number(task.assigneeId)), 1)
        : null;
    const earliestStart = maxDate([scheduleDate, task.startDate, memberAvailableDate, ...prerequisiteFinishDates]);
    const workFinishDate = addDays(earliestStart, Math.max(0, durationDays - 1));
    const isReportedTask = taskId === reportTaskId;
    const proposedDueDate = maxDate([
      task.dueDate,
      workFinishDate,
      ...(isReportedTask ? [requestedDueDate] : [])
    ]);
    projectedDueDate.set(taskId, proposedDueDate);
    if (task.assigneeId != null) {
      const memberId = Number(task.assigneeId);
      memberScheduledUntil.set(memberId, maxDate([memberScheduledUntil.get(memberId), proposedDueDate]));
    }

    if (proposedDueDate > deadline) {
      deadlineWarnings.push(`Task ${task.id} (${task.title}) is projected to finish ${proposedDueDate}, after the assignment deadline ${deadline}.`);
    }

    if (proposedDueDate !== task.dueDate) {
      const affectedBy = [...prerequisiteIds.get(taskId)]
        .filter((prerequisiteId) => affected.has(prerequisiteId))
        .sort((a, b) => a - b);
      const prerequisiteReason = latestPrerequisites.length
        ? ` Latest prerequisite finish: ${latestPrerequisites.map(({ task: prerequisite, dueDate }) => `${prerequisite.title} (#${prerequisite.id}) on ${dueDate}`).join(", ")}; this task starts no earlier than ${latestPrerequisiteStart}.`
        : "";
      let reason;
      if (isReportedTask) {
        reason = proposedDueDate === requestedDueDate
          ? `Uses the delay report's proposed due date ${requestedDueDate}; ${remainingHours} hours remain.${prerequisiteReason}`
          : `Moved to ${proposedDueDate} because remaining work requires a later finish (${remainingHours} hours over ${durationDays} calendar days).${prerequisiteReason}`;
      } else {
        const waitReason = latestPrerequisites.length
          ? `Moved to respect prerequisite order.${prerequisiteReason}`
          : "Its remaining work requires more time than its current due date allows.";
        reason = `${waitReason} Estimated remaining work is ${remainingHours} hours over ${durationDays} calendar days.`;
      }
      changes.push({
        taskId: task.id,
        title: task.title,
        previousDueDate: task.dueDate,
        proposedDueDate,
        progressPercent,
        remainingHours,
        affectedBy,
        reason
      });
    }
  }

  warnings.push(...deadlineWarnings);
  return {
    status: deadlineWarnings.length ? "infeasible" : "feasible",
    feasible: deadlineWarnings.length === 0,
    changes,
    warnings
  };
}

module.exports = { generateReplanningSchedule };
