const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const appSource = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");

function makeElement() {
  const classes = new Set();
  return {
    textContent: "", innerHTML: "", value: "", hidden: false, disabled: false, attributes: {},
    classList: {
      add(...names) { names.forEach(name => classes.add(name)); },
      remove(...names) { names.forEach(name => classes.delete(name)); },
      toggle(name, enabled) { enabled ? classes.add(name) : classes.delete(name); },
      contains(name) { return classes.has(name); }
    },
    setAttribute(name, value) { this.attributes[name] = String(value); }
  };
}

function createHarness({ role = "leader", userId = role === "leader" ? 41 : 52, failures = {} } = {}) {
  const elements = new Map();
  const values = new Map();
  const calls = [];
  const detail = {
    assignment: { id: 73, team_id: 27, title: "Ethics Case Study", stage: "schedule_active", deadline: "2026-12-20" },
    tasks: [
      { id: 23, assignment_id: 73, parent_task_id: null, title: "Requirements Analysis", estimated_hours: 5, status: "in_progress", due_date: "2026-12-12", assigned_user_id: 52, assigned_user_name: "Arif" },
      { id: 24, assignment_id: 73, parent_task_id: 23, title: "Review the brief", estimated_hours: 2, status: "todo", due_date: "2026-12-10", assigned_user_id: 52, assigned_user_name: "Arif" },
      { id: 25, assignment_id: 73, parent_task_id: null, title: "Ethical Analysis", estimated_hours: 4, status: "todo", due_date: "2026-12-15", assigned_user_id: 41, assigned_user_name: "Mina" },
      { id: 26, assignment_id: 73, parent_task_id: 25, title: "Connect a scene to a real case", estimated_hours: 3, status: "todo", due_date: "2026-12-16", assigned_user_id: 41, assigned_user_name: "Mina" }
    ],
    dependencies: [{ task_id: 25, depends_on_task_id: 23 }]
  };
  const proposals = [];
  const savedReport = {
    id: 9001, assignmentId: 73, taskId: 23, reportedBy: userId,
    oldDueDate: "2026-12-12", newDueDate: "2026-12-16", reason: "The research task needs two extra days."
  };
  const proposalChanges = [{
    taskId: 23, title: "Requirements Analysis", delayReportId: 9001,
    previousDueDate: "2026-12-12", proposedDueDate: "2026-12-16",
    progressPercent: 40, remainingHours: 3, affectedBy: [],
    reason: "Uses the delay report's proposed date; 3 hours remain."
  }, {
    taskId: 25, title: "Ethical Analysis", delayReportId: 9001,
    previousDueDate: "2026-12-15", proposedDueDate: "2026-12-17",
    progressPercent: 0, remainingHours: 4, affectedBy: [23],
    reason: "Starts after its prerequisite is projected to finish."
  }];

  function createProposalRow(status = "pending") {
    return {
      id: 501, assignment_id: 73, status, requested_by: userId,
      reason: savedReport.reason, proposed_changes: JSON.stringify(proposalChanges),
      created_at: "2026-12-08T10:00:00.000Z"
    };
  }

  const document = {
    readyState: "loading",
    documentElement: { dataset: { theme: "light" }, style: {} },
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, makeElement());
      return elements.get(id);
    },
    querySelector() { return makeElement(); },
    querySelectorAll() { return []; },
    addEventListener() {}
  };
  [
    "scheduleAssignmentSelect", "scheduleTaskGrid", "scheduleFeedback", "scheduleAssignmentTitle", "scheduleDeadline", "scheduleType",
    "delayTask", "newCompletionDate", "delayReason", "delayReportFeedback", "delaySavedReportPanel",
    "delaySavedReportSummary", "generateReplanningProposalButton", "replanningProposalList", "replanningFeedback",
    "replanningAssignmentTitle", "approvedScheduleDecision", "approvedScheduleStatus", "approvedScheduleDeadline",
    "approvedScheduleExpectedFinish", "approvedTaskGrid", "approvedScheduleFeedback",
    "progressPercent23", "progressNote23", "progressPercent24", "progressNote24", "progressPercent25", "progressNote25",
    "progressPercent26", "progressNote26"
  ].forEach(id => elements.set(id, makeElement()));
  const localStorage = {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); }
  };
  const sandbox = {
    document, localStorage, console, alert() {},
    window: { scrollTo() {}, confirm() { return true; } },
    TaskSyncAuth: {
      isAuthenticated: true, isLeader: role === "leader",
      user: { id: userId, name: userId === 41 ? "Mina" : "Arif" },
      team: { id: 27, name: "Studio Team", role, inviteCode: "STUDIO7" }
    },
    TaskSyncAPI: {
      async get(url) {
        calls.push({ method: "GET", url });
        if (failures[url]) throw failures[url];
        if (url === "/assignments/team/27") return { assignments: [{ id: 73, team_id: 27, title: "Ethics Case Study", stage: "schedule_active", deadline: "2026-12-20" }] };
        if (url === "/assignments/73") return detail;
        if (url === "/replanning/assignments/73/proposals") return { proposals };
        throw new Error(`Unexpected GET ${url}`);
      },
      async post(url, body) {
        calls.push({ method: "POST", url, body });
        if (failures[url]) throw failures[url];
        const progressMatch = url.match(/^\/tasks\/(\d+)\/progress$/);
        if (progressMatch) {
          const task = detail.tasks.find(item => item.id === Number(progressMatch[1]));
          task.status = body.progressPercent === 100 ? "done" : body.progressPercent > 0 ? "in_progress" : "todo";
          return { message: "Progress recorded" };
        }
        if (url === "/replanning/assignments/73/delay-reports") return { delayReport: savedReport };
        if (url === "/replanning/assignments/73/proposals") {
          proposals.unshift(createProposalRow());
          return { proposal: { id: 501, status: "pending", delayReportId: body.delayReportId, changes: proposalChanges, feasible: true, warnings: [] } };
        }
        throw new Error(`Unexpected POST ${url}`);
      },
      async patch(url, body) {
        calls.push({ method: "PATCH", url, body });
        if (failures[url]) throw failures[url];
        const proposal = proposals.find(item => String(item.id) === url.split("/")[3]);
        if (!proposal) throw new Error("Proposal not found");
        proposal.status = body.decision;
        if (body.decision === "approved") {
          proposalChanges.forEach(change => {
            const task = detail.tasks.find(item => item.id === change.taskId);
            if (task) task.due_date = change.proposedDueDate;
          });
        }
        return { message: `Proposal ${body.decision}`, status: body.decision };
      }
    }
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(appSource, sandbox, { filename: "app.js" });
  sandbox.navigateTo = id => { sandbox.lastScreen = id; };
  return { sandbox, elements, calls, detail, proposals, savedReport, proposalChanges };
}

async function openSelectedSchedule(harness) {
  await harness.sandbox.openSchedule();
  assert.equal(harness.sandbox.lastScreen, "scheduleScreen");
}

test("progress updates use real task IDs, send percent and optional note, and refresh task details", async () => {
  const harness = createHarness();
  await openSelectedSchedule(harness);
  harness.elements.get("progressPercent23").value = "55";
  harness.elements.get("progressNote23").value = "Two sources reviewed";

  await harness.sandbox.saveScheduleProgress(23);

  const request = harness.calls.find(call => call.url === "/tasks/23/progress");
  assert.deepEqual(JSON.parse(JSON.stringify(request.body)), { progressPercent: 55, note: "Two sources reviewed" });
  assert.ok(harness.calls.filter(call => call.url === "/assignments/73").length >= 2);
  assert.match(harness.elements.get("scheduleFeedback").textContent, /55% saved/);
  assert.match(harness.elements.get("scheduleTaskGrid").innerHTML, /Last submitted percentage \(this session\)/);
});

test("failed progress request shows the backend error and does not claim success", async () => {
  const progressError = new Error("This task cannot start until all prerequisite tasks are completed.");
  progressError.payload = { blockingPrerequisites: [{ id: 25, title: "Ethical Analysis", status: "todo" }] };
  const harness = createHarness({ failures: { "/tasks/23/progress": progressError } });
  await openSelectedSchedule(harness);
  harness.elements.get("progressPercent23").value = "35";

  await harness.sandbox.saveScheduleProgress(23);

  assert.match(harness.elements.get("scheduleFeedback").textContent, /cannot start until all prerequisite tasks/);
  assert.match(harness.elements.get("scheduleFeedback").textContent, /Ethical Analysis/);
  assert.doesNotMatch(harness.elements.get("scheduleFeedback").textContent, /saved for/);
});

test("members can update progress only for tasks assigned to their real user ID", async () => {
  const harness = createHarness({ role: "member", userId: 52 });
  await openSelectedSchedule(harness);

  const taskGrid = harness.elements.get("scheduleTaskGrid").innerHTML;
  assert.match(taskGrid, /id="progressPercent23"[^>]*>/);
  assert.match(taskGrid, /id="progressPercent24"[^>]*>/);
  assert.match(taskGrid, /id="progressPercent25"[^>]*disabled/);
  assert.match(taskGrid, /Only the assigned member or team leader/);

  harness.elements.get("progressPercent24").value = "62";
  harness.elements.get("progressNote24").value = "Reviewed the brief";
  await harness.sandbox.saveScheduleProgress(24);
  const request = harness.calls.find(call => call.url === "/tasks/24/progress");
  assert.deepEqual(JSON.parse(JSON.stringify(request.body)), { progressPercent: 62, note: "Reviewed the brief" });
  assert.match(harness.elements.get("scheduleFeedback").textContent, /62% saved for Review the brief/);
});

test("schedule renders each backend task once, nested under its parent, with independent controls", async () => {
  const harness = createHarness();
  await openSelectedSchedule(harness);
  const markup = harness.elements.get("scheduleTaskGrid").innerHTML;

  for (const id of [23, 24, 25, 26]) {
    assert.equal((markup.match(new RegExp(`data-task-id="${id}"`, "g")) || []).length, 1);
    assert.match(markup, new RegExp(`id="progressPercent${id}"`));
    assert.match(markup, new RegExp(`id="progressNote${id}"`));
  }
  const parentStart = markup.indexOf('data-task-id="23"');
  const subtaskStart = markup.indexOf('data-task-id="24"');
  const nextParentStart = markup.indexOf('data-task-id="25"');
  assert.ok(parentStart >= 0 && subtaskStart > parentStart && nextParentStart > subtaskStart);
  assert.ok(markup.lastIndexOf("schedule-subtask-list", subtaskStart) > parentStart);
  assert.match(markup, /PARENT TASK[\s\S]*?<span class="schedule-task-number">01<\/span>/);
  assert.match(markup, /SUBTASK[\s\S]*?<span class="schedule-task-number">01\.1<\/span>/);
  assert.match(markup, /PARENT TASK[\s\S]*?<span class="schedule-task-number">02<\/span>/);
  assert.match(markup, /SUBTASK[\s\S]*?<span class="schedule-task-number">02\.1<\/span>/);
  const childCard = markup.slice(subtaskStart, markup.indexOf("</article>", subtaskStart));
  assert.match(childCard, /id="progressPercent24"/);
  assert.match(childCard, /id="progressNote24"/);
  assert.doesNotMatch(childCard, /progressPercent23|progressNote23/);
  assert.equal((markup.match(/>Progress \(%\)</g) || []).length, 4);
  assert.equal((markup.match(/>Progress note /g) || []).length, 4);
});

test("subtask groups start collapsed, expand independently, and collapse without affecting other parents", async () => {
  const harness = createHarness();
  await openSelectedSchedule(harness);
  let markup = harness.elements.get("scheduleTaskGrid").innerHTML;
  assert.match(markup, /aria-expanded="false" aria-controls="scheduleSubtasks23"/);
  assert.match(markup, /id="scheduleSubtasks23" class="schedule-subtask-panel " aria-hidden="true" inert/);
  assert.match(markup, /1 subtask/);

  harness.sandbox.toggleScheduleSubtasks(23);
  markup = harness.elements.get("scheduleTaskGrid").innerHTML;
  assert.match(markup, /aria-expanded="true" aria-controls="scheduleSubtasks23"/);
  assert.match(markup, /id="scheduleSubtasks23" class="schedule-subtask-panel is-expanded" aria-hidden="false"/);
  const firstParentGroup = markup.slice(markup.indexOf('data-task-id="23"'), markup.indexOf('data-task-id="25"'));
  assert.match(firstParentGroup, /data-task-id="24"/);
  assert.doesNotMatch(firstParentGroup, /data-task-id="26"/);
  assert.match(markup, /aria-expanded="false" aria-controls="scheduleSubtasks25"/);

  harness.sandbox.toggleScheduleSubtasks(25);
  markup = harness.elements.get("scheduleTaskGrid").innerHTML;
  assert.match(markup, /aria-expanded="true" aria-controls="scheduleSubtasks23"/);
  assert.match(markup, /aria-expanded="true" aria-controls="scheduleSubtasks25"/);
  assert.match(markup, /id="scheduleSubtasks25" class="schedule-subtask-panel is-expanded" aria-hidden="false"/);

  harness.sandbox.toggleScheduleSubtasks(23);
  markup = harness.elements.get("scheduleTaskGrid").innerHTML;
  assert.match(markup, /aria-expanded="false" aria-controls="scheduleSubtasks23"/);
  assert.match(markup, /aria-expanded="true" aria-controls="scheduleSubtasks25"/);
});

test("task with a missing parent reference remains visible with a warning", async () => {
  const harness = createHarness();
  harness.detail.tasks.push({
    id: 27, assignment_id: 73, parent_task_id: 999, title: "Unlinked saved task",
    estimated_hours: 1, status: "todo", assigned_user_id: 52, assigned_user_name: "Arif"
  });
  await openSelectedSchedule(harness);
  const markup = harness.elements.get("scheduleTaskGrid").innerHTML;
  assert.equal((markup.match(/data-task-id="27"/g) || []).length, 1);
  assert.match(markup, /Parent task is not included in the assignment response/);
  assert.match(markup, /id="progressPercent27"/);
});

test("leader can submit progress for a task in the other schedule column using its saved ID", async () => {
  const harness = createHarness();
  await openSelectedSchedule(harness);
  harness.elements.get("progressPercent25").value = "40";
  await harness.sandbox.saveScheduleProgress(25);

  const request = harness.calls.find(call => call.url === "/tasks/25/progress");
  assert.deepEqual(JSON.parse(JSON.stringify(request.body)), { progressPercent: 40 });
  assert.match(harness.elements.get("scheduleFeedback").textContent, /40% saved for Ethical Analysis/);
});

test("delay submission sends selected assignment and parent task IDs and keeps returned report ID", async () => {
  const harness = createHarness();
  await openSelectedSchedule(harness);
  harness.sandbox.openReportDelay();
  harness.elements.get("delayTask").value = "23";
  harness.elements.get("newCompletionDate").value = "2026-12-16";
  harness.elements.get("delayReason").value = "The research task needs two extra days.";

  await harness.sandbox.submitDelayReport();

  const request = harness.calls.find(call => call.url === "/replanning/assignments/73/delay-reports");
  assert.ok(request, harness.elements.get("delayReportFeedback").textContent);
  assert.deepEqual(JSON.parse(JSON.stringify(request.body)), {
    taskId: 23, newDueDate: "2026-12-16", reason: "The research task needs two extra days."
  });
  assert.equal(harness.elements.get("delaySavedReportPanel").hidden, false);
  assert.equal(harness.elements.get("generateReplanningProposalButton").disabled, false);
  assert.match(harness.elements.get("delaySavedReportSummary").textContent, /Report #9001/);
});

test("delay form rejects invalid date or missing fields without an API write", async () => {
  const harness = createHarness();
  await openSelectedSchedule(harness);
  harness.sandbox.openReportDelay();
  harness.elements.get("delayTask").value = "23";
  harness.elements.get("newCompletionDate").value = "2026-02-30";
  harness.elements.get("delayReason").value = "blocked";

  await harness.sandbox.submitDelayReport();

  assert.equal(harness.calls.some(call => call.url.includes("delay-reports")), false);
  assert.match(harness.elements.get("delayReportFeedback").textContent, /valid calendar date/);
});

test("proposal generation uses only the report ID returned from the successful backend submission", async () => {
  const harness = createHarness();
  await openSelectedSchedule(harness);
  harness.sandbox.openReportDelay();
  harness.elements.get("delayTask").value = "23";
  harness.elements.get("newCompletionDate").value = "2026-12-16";
  harness.elements.get("delayReason").value = "The research task needs two extra days.";
  await harness.sandbox.submitDelayReport();
  await harness.sandbox.generateReplanningProposal();

  const request = harness.calls.find(call => call.url === "/replanning/assignments/73/proposals");
  assert.ok(request, harness.elements.get("delayReportFeedback").textContent);
  assert.deepEqual(JSON.parse(JSON.stringify(request.body)), { delayReportId: 9001 });
  assert.ok(harness.calls.some(call => call.url === "/replanning/assignments/73/proposals" && call.method === "GET"));
  assert.equal(harness.sandbox.lastScreen, "replanningScreen");
  assert.match(harness.elements.get("replanningProposalList").innerHTML, /Requirements Analysis/);
  assert.match(harness.elements.get("replanningProposalList").innerHTML, /2026/);
});

test("saved proposals load after refresh and show backend status and task-specific changes", async () => {
  const harness = createHarness();
  harness.proposals.push({
    id: 501, assignment_id: 73, status: "pending", reason: "The research task needs two extra days.",
    proposed_changes: JSON.stringify(harness.proposalChanges)
  });
  await openSelectedSchedule(harness);
  await harness.sandbox.openReplanningScreen();

  assert.ok(harness.calls.some(call => call.url === "/replanning/assignments/73/proposals" && call.method === "GET"));
  assert.match(harness.elements.get("replanningProposalList").innerHTML, /pending/);
  assert.match(harness.elements.get("replanningProposalList").innerHTML, /Affected by task\(s\): 23/);
  assert.match(harness.elements.get("replanningProposalList").innerHTML, /Starts after its prerequisite/);
});

test("leader approval refreshes proposal status and renders approved date changes", async () => {
  const harness = createHarness();
  harness.proposals.push({
    id: 501, assignment_id: 73, status: "pending", reason: "Delay report reason",
    proposed_changes: JSON.stringify(harness.proposalChanges)
  });
  await openSelectedSchedule(harness);
  await harness.sandbox.openReplanningScreen();
  await harness.sandbox.reviewReplanningProposal(501, "approved");

  const request = harness.calls.find(call => call.method === "PATCH");
  assert.equal(request.url, "/replanning/proposals/501/review");
  assert.deepEqual(JSON.parse(JSON.stringify(request.body)), { decision: "approved" });
  assert.equal(harness.sandbox.lastScreen, "approvedScheduleScreen");
  assert.equal(harness.elements.get("approvedScheduleDecision").textContent, "approved");
  assert.match(harness.elements.get("approvedTaskGrid").innerHTML, /2026/);
  assert.equal(harness.detail.tasks.find(task => task.id === 23).due_date, "2026-12-16");
});

test("leader rejection refreshes status and does not change saved task dates", async () => {
  const harness = createHarness();
  harness.proposals.push({
    id: 501, assignment_id: 73, status: "pending", reason: "Delay report reason",
    proposed_changes: JSON.stringify(harness.proposalChanges)
  });
  await openSelectedSchedule(harness);
  await harness.sandbox.openReplanningScreen();
  await harness.sandbox.reviewReplanningProposal(501, "rejected");

  assert.equal(harness.calls.find(call => call.method === "PATCH").body.decision, "rejected");
  assert.equal(harness.proposals[0].status, "rejected");
  assert.equal(harness.detail.tasks.find(task => task.id === 23).due_date, "2026-12-12");
  assert.match(harness.elements.get("replanningProposalList").innerHTML, /rejected/);
});

test("members can view saved proposals but cannot review them", async () => {
  const harness = createHarness({ role: "member" });
  harness.proposals.push({
    id: 501, assignment_id: 73, status: "pending", reason: "Delay report reason",
    proposed_changes: JSON.stringify(harness.proposalChanges)
  });
  await openSelectedSchedule(harness);
  await harness.sandbox.openReplanningScreen();

  assert.match(harness.elements.get("replanningProposalList").innerHTML, /Requirements Analysis/);
  assert.doesNotMatch(harness.elements.get("replanningProposalList").innerHTML, /Approve Changes|Reject Changes/);
  await harness.sandbox.reviewReplanningProposal(501, "approved");
  assert.equal(harness.calls.some(call => call.method === "PATCH"), false);
  assert.match(harness.elements.get("replanningFeedback").textContent, /Only the team leader/);
});

test("proposal generation and retrieval failures are shown without claiming success", async () => {
  const infeasibleError = new Error("Schedule is infeasible");
  infeasibleError.payload = { warnings: ["The projected finish exceeds the assignment deadline."] };
  const proposalFailure = createHarness({ failures: { "/replanning/assignments/73/proposals": infeasibleError } });
  await openSelectedSchedule(proposalFailure);
  proposalFailure.sandbox.openReportDelay();
  proposalFailure.elements.get("delayTask").value = "23";
  proposalFailure.elements.get("newCompletionDate").value = "2026-12-16";
  proposalFailure.elements.get("delayReason").value = "Need additional time";
  await proposalFailure.sandbox.submitDelayReport();
  await proposalFailure.sandbox.generateReplanningProposal();
  assert.match(proposalFailure.elements.get("delayReportFeedback").textContent, /Schedule is infeasible.*exceeds the assignment deadline/);

  const retrievalFailure = createHarness({ failures: { "/replanning/assignments/73/proposals": new Error("Proposal list unavailable") } });
  await openSelectedSchedule(retrievalFailure);
  await retrievalFailure.sandbox.openReplanningScreen();
  assert.match(retrievalFailure.elements.get("replanningFeedback").textContent, /Proposal list unavailable/);
});

test("proposal review failure is surfaced and does not claim that task dates changed", async () => {
  const harness = createHarness({ failures: { "/replanning/proposals/501/review": new Error("Proposal has already been reviewed") } });
  harness.proposals.push({
    id: 501, assignment_id: 73, status: "pending", reason: "Delay report reason",
    proposed_changes: JSON.stringify(harness.proposalChanges)
  });
  await openSelectedSchedule(harness);
  await harness.sandbox.openReplanningScreen();
  await harness.sandbox.reviewReplanningProposal(501, "approved");

  assert.match(harness.elements.get("replanningFeedback").textContent, /already been reviewed/);
  assert.equal(harness.detail.tasks.find(task => task.id === 23).due_date, "2026-12-12");
});
