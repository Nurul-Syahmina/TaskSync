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
    className: "", dataset: {}, style: {},
    classList: {
      add(...names) { names.forEach(name => classes.add(name)); },
      remove(...names) { names.forEach(name => classes.delete(name)); },
      toggle(name, enabled) { enabled ? classes.add(name) : classes.delete(name); },
      contains(name) { return classes.has(name); }
    },
    setAttribute(name, value) { this.attributes[name] = String(value); },
    focus() {}
  };
}

const assignmentList = [{ id: 73, title: "Ethics Case Study", stage: "plan_approved", deadline: "2026-11-18" }];
const assignmentDetail = {
  assignment: { id: 73, team_id: 27, title: "Ethics Case Study", stage: "plan_approved", deadline: "2026-11-18" },
  tasks: [
    { id: 23, parent_task_id: null, code: "T1", title: "Requirements Analysis", estimated_hours: 5 },
    { id: 24, parent_task_id: 23, title: "Review the brief", estimated_hours: 2 }
  ],
  dependencies: []
};
const members = [
  { id: 41, name: "Mina", role: "leader", weekly_capacity_hours: 10, availability_set_at: "2026-10-01" },
  { id: 52, name: "Arif", role: "member", weekly_capacity_hours: 8, availability_set_at: "2026-10-01" }
];

function createHarness({ role = "leader", assignmentStage = "plan_approved", detail = assignmentDetail, allocation, post, failGet } = {}) {
  const elements = new Map();
  const values = new Map();
  const localStorage = {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); }
  };
  const calls = [];
  const detailRecord = JSON.parse(JSON.stringify(detail));
  detailRecord.assignment.stage = assignmentStage;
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
  const initialAllocation = allocation || {
    stage: "plan_approved", assignments: [], summary: [], warnings: [], totalWork: 0, totalCap: 0
  };
  const sandbox = {
    document, localStorage, console,
    alert() {},
    window: {
      scrollTo() {}, confirm() { return true; },
      requestAnimationFrame(callback) { callback(); },
      setTimeout(callback) { callback(); return 1; },
      clearTimeout() {}
    },
    TaskSyncAuth: {
      isAuthenticated: true,
      isLeader: role === "leader",
      user: { id: role === "leader" ? 41 : 52, name: role === "leader" ? "Mina" : "Arif" },
      team: { id: 27, name: "Studio Team", role, inviteCode: "STUDIO7" }
    },
    TaskSyncAPI: {
      async get(url) {
        calls.push({ method: "GET", url });
        if (failGet) {
          const override = await failGet(url);
          if (override !== undefined) return override;
        }
        if (url === "/assignments/team/27") return { assignments: assignmentList };
        if (url === "/assignments/73") return detailRecord;
        if (url === "/allocation/assignments/73") return typeof allocation === "function" ? allocation() : initialAllocation;
        if (url === "/tasks/assignment/73/workload") return { workload: [
          { user_id: 41, name: "Mina", weekly_capacity_hours: 10, allocated_hours: 5, capacity_hours: 20, remaining_hours: 15 },
          { user_id: 52, name: "Arif", weekly_capacity_hours: 8, allocated_hours: 0, capacity_hours: 16, remaining_hours: 16 }
        ] };
        if (url === "/teams/27/members") return { members };
        throw new Error(`Unexpected GET ${url}`);
      },
      async post(url, body) {
        calls.push({ method: "POST", url, body });
        const result = post ? await post(url, body) : { message: "Saved", stage: "allocation_approved" };
        if (url.endsWith("/generate") || url === "/tasks/23/allocate") detailRecord.assignment.stage = "allocation_proposed";
        if (url.endsWith("/approve")) detailRecord.assignment.stage = "allocation_approved";
        return result;
      }
    }
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(appSource, sandbox, { filename: "app.js" });
  sandbox.navigateTo = id => { sandbox.lastScreen = id; };
  return { sandbox, elements, calls, values };
}

function savedProposal(stage = "allocation_proposed") {
  return {
    stage,
    assignments: [{
      taskId: 23, code: "T1", title: "Requirements Analysis", memberId: 41, memberName: "Mina",
      estHours: 5, explanation: "Selected Mina because ...", approved: stage === "allocation_approved"
    }],
    summary: [{ memberId: 41, name: "Mina", weeklyHours: 10, capacity: 20, assignedHours: 5, utilisation: 0.25 }],
    warnings: [], totalWork: 5, totalCap: 36
  };
}

test("allocation generation uses the selected backend assignment and renders the saved server proposal", async () => {
  let generated = false;
  const harness = createHarness({
    allocation: () => generated ? savedProposal() : { stage: "plan_approved", assignments: [], summary: [], warnings: [] },
    post: async url => {
      assert.equal(url, "/allocation/assignments/73/generate");
      generated = true;
      return savedProposal();
    }
  });

  await harness.sandbox.openAllocation();
  await harness.sandbox.generateAllocation();

  assert.ok(harness.calls.some(call => call.url === "/allocation/assignments/73/generate"));
  assert.ok(harness.calls.some(call => call.url === "/allocation/assignments/73"));
  assert.match(harness.elements.get("allocationTaskGrid").innerHTML, /data-task-id="23"/);
  assert.match(harness.elements.get("allocationTaskGrid").innerHTML, /Selected Mina/);
  assert.match(harness.elements.get("allocationWorkloadGrid").innerHTML, /Allocated here/);
  assert.match(harness.elements.get("allocationFeedback").textContent, /generated and loaded from the server/i);
});

test("opening allocation retrieves saved proposal and assignment workload for refresh restoration", async () => {
  const harness = createHarness({ assignmentStage: "allocation_proposed", allocation: savedProposal() });
  await harness.sandbox.openAllocation();

  assert.ok(harness.calls.some(call => call.url === "/allocation/assignments/73"));
  assert.ok(harness.calls.some(call => call.url === "/tasks/assignment/73/workload"));
  assert.match(harness.elements.get("allocationTaskGrid").innerHTML, /Mina/);
  assert.match(harness.elements.get("allocationWorkloadGrid").innerHTML, /20 h/);
  assert.equal(harness.elements.get("allocationDeadline").value, "2026-11-18");
});

test("allocation generation surfaces backend availability validation details", async () => {
  const harness = createHarness({
    post: async () => {
      const error = new Error("Every member must submit availability first");
      error.payload = { missing: ["Arif"] };
      throw error;
    }
  });
  await harness.sandbox.openAllocation();
  await harness.sandbox.generateAllocation();

  assert.match(harness.elements.get("allocationFeedback").textContent, /Every member must submit availability first/);
  assert.match(harness.elements.get("allocationFeedback").textContent, /Arif/);
});

test("leader reassignment posts real task and member IDs, then refreshes saved allocation and workload", async () => {
  const harness = createHarness({
    assignmentStage: "allocation_proposed",
    allocation: savedProposal(),
    post: async (url, body) => {
      assert.equal(url, "/tasks/23/allocate");
      assert.deepEqual(JSON.parse(JSON.stringify(body)), { userId: 52, allocatedHours: 5 });
      return { message: "Task and subtasks allocated", allocation: { userId: 52 }, warning: null };
    }
  });
  await harness.sandbox.openAllocation();
  await harness.sandbox.updateAllocation(0, "52");

  assert.ok(harness.calls.filter(call => call.url === "/tasks/assignment/73/workload").length >= 2);
  assert.match(harness.elements.get("allocationFeedback").textContent, /Task and subtasks allocated/);
});

test("each task explanation expands and collapses independently without changing backend text", async () => {
  const detail = JSON.parse(JSON.stringify(assignmentDetail));
  detail.tasks.push({ id: 25, parent_task_id: null, code: "T2", title: "Ethical Analysis", estimated_hours: 4 });
  const proposal = savedProposal();
  proposal.assignments.push({
    taskId: 25, code: "T2", title: "Ethical Analysis", memberId: 52, memberName: "Arif",
    estHours: 4, explanation: "Selected Arif because projected utilisation was lowest.", approved: false
  });
  const harness = createHarness({ assignmentStage: "allocation_proposed", detail, allocation: proposal });
  await harness.sandbox.openAllocation();

  const rendered = harness.elements.get("allocationTaskGrid").innerHTML;
  assert.match(rendered, /Why this member\?/);
  assert.match(rendered, /allocationExplanation23/);
  assert.match(rendered, /Selected Arif because projected utilisation was lowest\./);

  const firstPanel = harness.sandbox.document.getElementById("allocationExplanation23");
  const secondPanel = harness.sandbox.document.getElementById("allocationExplanation25");
  const firstToggle = harness.sandbox.document.getElementById("allocationExplanationToggle23");
  const secondToggle = harness.sandbox.document.getElementById("allocationExplanationToggle25");
  firstPanel.hidden = true;
  secondPanel.hidden = true;
  harness.sandbox.toggleAllocationExplanation(23);
  harness.sandbox.toggleAllocationExplanation(25);
  assert.equal(firstPanel.hidden, false);
  assert.equal(secondPanel.hidden, false);
  assert.equal(firstToggle.attributes["aria-expanded"], "true");
  assert.equal(secondToggle.attributes["aria-expanded"], "true");

  harness.sandbox.toggleAllocationExplanation(23);
  assert.equal(firstPanel.hidden, true);
  assert.equal(secondPanel.hidden, false);
  assert.equal(firstToggle.attributes["aria-expanded"], "false");
  assert.equal(secondToggle.attributes["aria-expanded"], "true");
});

test("leader approval posts to the backend and displays the returned approved stage", async () => {
  let stage = "allocation_proposed";
  const harness = createHarness({
    assignmentStage: "allocation_proposed",
    allocation: () => savedProposal(stage),
    post: async url => {
      assert.equal(url, "/allocation/assignments/73/approve");
      stage = "allocation_approved";
      return { message: "Allocation approved", stage };
    }
  });
  await harness.sandbox.openAllocation();
  await harness.sandbox.approveAllocation();

  assert.equal(harness.elements.get("approveAllocationButton").textContent, "Allocation Approved");
  assert.match(harness.elements.get("allocationApprovalMessage").textContent, /backend confirms.*approved/i);
  assert.match(harness.elements.get("allocationFeedback").textContent, /Status: allocation_approved/);
});

test("team members can view allocations but cannot generate, reassign, or approve", async () => {
  const harness = createHarness({ role: "member", assignmentStage: "allocation_proposed", allocation: savedProposal() });
  await harness.sandbox.openAllocation();
  await harness.sandbox.generateAllocation();
  await harness.sandbox.updateAllocation(0, "41");
  await harness.sandbox.approveAllocation();

  assert.equal(harness.elements.get("generateAllocationButton").hidden, true);
  assert.equal(harness.elements.get("approveAllocationButton").hidden, true);
  assert.doesNotMatch(harness.elements.get("allocationTaskGrid").innerHTML, /<select/);
  assert.equal(harness.calls.filter(call => call.method === "POST").length, 0);
  assert.ok(harness.calls.some(call => call.url === "/allocation/assignments/73"));
});

test("allocation retrieval errors are shown instead of local or mock suggestions", async () => {
  const harness = createHarness({ failGet: async url => {
    if (url === "/allocation/assignments/73") throw new Error("Proposal unavailable");
    return undefined;
  } });
  await harness.sandbox.openAllocation();

  assert.match(harness.elements.get("allocationFeedback").textContent, /Proposal unavailable/);
  assert.match(harness.elements.get("allocationTaskGrid").innerHTML, /could not be loaded/i);
});
