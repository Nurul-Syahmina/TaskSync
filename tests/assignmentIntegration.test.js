const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const appSource = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");

function makeElement() {
  const classes = new Set();
  return {
    textContent: "", innerHTML: "", value: "", files: [], disabled: false,
    classList: {
      add(...names) { names.forEach(name => classes.add(name)); },
      remove(...names) { names.forEach(name => classes.delete(name)); },
      toggle(name, enabled) { enabled ? classes.add(name) : classes.delete(name); },
      contains(name) { return classes.has(name); }
    },
    focus() {},
    setAttribute() {},
    replaceChildren() { this.innerHTML = ""; this.textContent = ""; }
  };
}

class MockFormData {
  constructor() { this.entries = []; }
  append(name, value, filename) { this.entries.push({ name, value, filename }); }
}

function createHarness({ post, get, role = "leader", selectorResults = {} } = {}) {
  const elements = new Map();
  const calls = [];
  const document = {
    readyState: "loading",
    documentElement: { dataset: { theme: "light" }, style: {} },
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, makeElement());
      return elements.get(id);
    },
    querySelector() { return makeElement(); },
    querySelectorAll(selector) { return selectorResults[selector] || []; },
    addEventListener() {}
  };
  const sandbox = {
    document,
    console,
    alert() {},
    FormData: MockFormData,
    window: { scrollTo() {} },
    TaskSyncAuth: {
      isAuthenticated: true,
      isLeader: role === "leader",
      user: { id: 41, name: "Mina" },
      team: { id: 27, name: "Studio Team", role, inviteCode: "STUDIO7" }
    },
    TaskSyncAPI: {
      async post(url, body) { calls.push({ method: "POST", url, body }); return post(url, body); },
      async get(url) { calls.push({ method: "GET", url }); return get(url); },
      async patch(url, body) { calls.push({ method: "PATCH", url, body }); return { message: "Assignment updated" }; }
    }
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(appSource, sandbox, { filename: "app.js" });
  sandbox.navigateTo = id => { sandbox.lastScreen = id; };
  elements.set("newAssignmentTitle", Object.assign(makeElement(), { value: "Ethics Case Study" }));
  elements.set("newAssignmentDeadline", Object.assign(makeElement(), { value: "2026-11-18" }));
  elements.set("assignmentFile", Object.assign(makeElement(), {
    files: [{ name: "brief.pdf", type: "application/pdf", size: 1200 }]
  }));
  return { sandbox, elements, calls };
}

const savedDetail = {
  assignment: {
    id: 93, team_id: 27, title: "Ethics Case Study", stage: "created",
    deadline: "2026-11-18T15:59:59.000Z", requirements: ["At least three ethical values"], grading_criteria: []
  },
  tasks: [],
  dependencies: []
};

const plannedDetail = {
  assignment: {
    id: 93, team_id: 27, title: "Ethics Case Study", stage: "plan_generated",
    deadline: "2026-11-18T15:59:59.000Z", requirements: ["At least three ethical values"],
    grading_criteria: [{ name: "Ethical analysis", weight: 30 }]
  },
  tasks: [
    { id: 101, assignment_id: 93, parent_task_id: null, code: "T1", title: "Research", estimated_hours: 5 },
    { id: 102, assignment_id: 93, parent_task_id: 101, title: "Review the brief", estimated_hours: 2 },
    { id: 103, assignment_id: 93, parent_task_id: 101, title: "Find sources", estimated_hours: 3 }
  ],
  dependencies: []
};

const editedPlan = {
  deadline: "2026-11-20",
  requirements: ["At least three ethical values", "Use specific scenes"],
  gradingCriteria: [{ name: "Ethical analysis revised", weight: 35 }],
  parentTasks: [{
    code: "T1", title: "Research revised", dependsOn: [],
    subtasks: [{ title: "Review updated brief", estHours: 2.5 }, { title: "Find updated sources", estHours: 3 }]
  }]
};

function planEditorSelectors() {
  const subtaskRows = editedPlan.parentTasks[0].subtasks.map(item => ({
    querySelector(selector) {
      return selector === "[data-subtask-title]"
        ? { value: item.title }
        : selector === "[data-subtask-hours]" ? { value: String(item.estHours) } : null;
    }
  }));
  const parentRow = {
    querySelector(selector) {
      return selector === "[data-parent-title]"
        ? { value: editedPlan.parentTasks[0].title }
        : selector === "[data-parent-dependencies]" ? { value: "" } : null;
    },
    querySelectorAll(selector) { return selector === ".review-subtask" ? subtaskRows : []; }
  };
  const criterion = {
    querySelector(selector) {
      return selector === "[data-criterion-name]"
        ? { value: editedPlan.gradingCriteria[0].name }
        : selector === "[data-criterion-weight]" ? { value: String(editedPlan.gradingCriteria[0].weight) } : null;
    }
  };
  return {
    "#planEditorFields .review-criterion": [criterion],
    "#reviewTaskGrid .review-task": [parentRow]
  };
}

test("creates assignment, uploads PDF with field pdf to returned ID, and retrieves saved details", async () => {
  const harness = createHarness({
    post: async (url, body) => {
      if (url === "/assignments") return { assignment: { id: 93, teamId: 27, title: "Ethics Case Study", stage: "created", deadline: "2026-11-18" } };
      assert.equal(url, "/assignments/93/pdf");
      assert.equal(body instanceof MockFormData, true);
      assert.deepEqual(body.entries.map(entry => entry.name), ["pdf"]);
      assert.equal(body.entries[0].filename, "brief.pdf");
      return { message: "PDF uploaded successfully", assignment: { id: 93, pdfName: "brief.pdf", extractedTextLength: 850 } };
    },
    get: async url => url === "/assignments/93" ? savedDetail : { assignments: [] }
  });

  await harness.sandbox.uploadAssignment();

  assert.equal(harness.calls[0].url, "/assignments");
  assert.deepEqual(JSON.parse(JSON.stringify(harness.calls[0].body)), {
    teamId: 27, title: "Ethics Case Study", pdfName: "brief.pdf", deadline: "2026-11-18"
  });
  assert.equal(harness.calls[1].url, "/assignments/93/pdf");
  assert.equal(harness.calls[2].url, "/assignments/team/27");
  assert.equal(harness.calls[3].url, "/assignments/93");
  assert.equal(harness.elements.get("assignmentTitleDisplay").textContent, "Ethics Case Study");
  assert.match(harness.elements.get("assignmentUploadStatus").textContent, /850 characters of text extracted/);
  assert.equal(harness.sandbox.lastScreen, "assignmentScreen");
});

test("does not upload a PDF when assignment creation fails and shows backend error", async () => {
  const harness = createHarness({
    post: async () => { throw Object.assign(new Error("Only the group leader can create assignments"), { status: 403 }); },
    get: async () => ({ assignments: [] })
  });

  await harness.sandbox.uploadAssignment();

  assert.deepEqual(harness.calls.map(call => call.url), ["/assignments"]);
  assert.match(harness.elements.get("assignmentUploadStatus").textContent, /Only the group leader/);
  assert.equal(harness.elements.get("assignmentUploadStatus").classList.contains("is-error"), true);
});

test("retains created assignment ID after PDF API error and retries upload without creating another assignment", async () => {
  let failUpload = true;
  const harness = createHarness({
    post: async url => {
      if (url === "/assignments") return { assignment: { id: 94, teamId: 27, title: "Ethics Case Study", stage: "created" } };
      if (failUpload) throw Object.assign(new Error("The uploaded file is not a valid PDF."), { status: 415 });
      return { message: "PDF uploaded successfully", assignment: { id: 94, pdfName: "brief.pdf", extractedTextLength: 10 } };
    },
    get: async url => url === "/assignments/94" ? { ...savedDetail, assignment: { ...savedDetail.assignment, id: 94 } } : { assignments: [] }
  });

  await harness.sandbox.uploadAssignment();
  assert.match(harness.elements.get("assignmentUploadStatus").textContent, /not a valid PDF/);
  failUpload = false;
  await harness.sandbox.uploadAssignment();
  assert.equal(harness.calls.filter(call => call.url === "/assignments").length, 1);
  assert.equal(harness.calls.filter(call => call.url === "/assignments/94/pdf").length, 2);
});

test("validates title, PDF type and 10 MB limit before making API requests", async () => {
  const harness = createHarness({ post: async () => ({}), get: async () => ({ assignments: [] }) });
  harness.elements.get("newAssignmentTitle").value = "x";
  await harness.sandbox.uploadAssignment();
  assert.match(harness.elements.get("assignmentUploadStatus").textContent, /title between 2 and 180/);
  assert.equal(harness.calls.length, 0);

  harness.elements.get("newAssignmentTitle").value = "Valid title";
  harness.elements.get("assignmentFile").files = [{ name: "brief.txt", type: "text/plain", size: 50 }];
  await harness.sandbox.uploadAssignment();
  assert.match(harness.elements.get("assignmentUploadStatus").textContent, /Choose a PDF/);
  assert.equal(harness.calls.length, 0);

  harness.elements.get("assignmentFile").files = [{ name: "large.pdf", type: "application/pdf", size: 10 * 1024 * 1024 + 1 }];
  await harness.sandbox.uploadAssignment();
  assert.match(harness.elements.get("assignmentUploadStatus").textContent, /10 MB or smaller/);
  assert.equal(harness.calls.length, 0);
});

test("loads saved team assignments and retrieves assignment details by real ID", async () => {
  const harness = createHarness({
    post: async () => ({}),
    get: async url => url === "/assignments/team/27"
      ? { assignments: [{ id: 93, title: "Ethics Case Study", stage: "plan_generated", deadline: "2026-11-18" }] }
      : savedDetail
  });

  await harness.sandbox.openUploadScreen();
  await new Promise(resolve => setImmediate(resolve));
  assert.match(harness.elements.get("savedAssignmentsList").innerHTML, /Ethics Case Study/);
  assert.match(harness.elements.get("savedAssignmentsList").innerHTML, /viewAssignmentDetails\(93\)/);

  await harness.sandbox.viewAssignmentDetails(93);
  assert.equal(harness.calls[1].url, "/assignments/93");
  assert.equal(harness.elements.get("assignmentTitleDisplay").textContent, "Ethics Case Study");
  assert.match(harness.elements.get("assignmentRequirementsList").innerHTML, /At least three ethical values/);
});

test("blocks non-leaders before sending assignment creation requests", async () => {
  const harness = createHarness({ role: "member", post: async () => ({}), get: async () => ({ assignments: [] }) });
  await harness.sandbox.uploadAssignment();
  assert.equal(harness.calls.length, 0);
  assert.match(harness.elements.get("assignmentUploadStatus").textContent, /Only the team leader/);
});

test("shows assignment retrieval errors instead of displaying stale details", async () => {
  const harness = createHarness({
    post: async () => ({}),
    get: async () => { throw Object.assign(new Error("Assignment not found"), { status: 404 }); }
  });

  await harness.sandbox.viewAssignmentDetails(93);
  assert.equal(harness.calls[0].url, "/assignments/93");
  assert.match(harness.elements.get("assignmentUploadStatus").textContent, /Assignment not found/);
  assert.equal(harness.sandbox.lastScreen, undefined);
});

test("generates a plan using the actual assignment ID and reloads the saved plan", async () => {
  const generatedPlan = {
    deadline: "2026-11-18", requirements: ["At least three ethical values"],
    gradingCriteria: [{ name: "Ethical analysis", weight: 30 }],
    parentTasks: [{ code: "T1", title: "Research", dependsOn: [], subtasks: [{ title: "Review the brief", estHours: 2 }] }]
  };
  const harness = createHarness({
    post: async (url, body) => {
      assert.equal(url, "/assignments/93/plan/generate");
      assert.equal(body, undefined);
      return { message: "Plan generated and saved", stage: "plan_generated", parentTasks: 1, plan: generatedPlan };
    },
    get: async url => {
      assert.equal(url, "/assignments/93");
      return plannedDetail;
    }
  });
  harness.sandbox.renderAssignmentDetails(savedDetail);
  await harness.sandbox.generateAssignmentPlan();

  assert.deepEqual(harness.calls.map(call => call.url), ["/assignments/93/plan/generate", "/assignments/93"]);
  assert.equal(harness.elements.get("assignmentPlanStatus").textContent, "Saved plan");
  assert.equal(harness.elements.get("assignmentEffortDisplay").textContent, "5 Hours");
  assert.match(harness.elements.get("assignmentTaskGrid").innerHTML, /Review the brief — 2 hours/);
  assert.match(harness.elements.get("assignmentPlanFeedback").textContent, /generated and saved/i);
});

test("saves edited plan JSON through the supported endpoint and retrieves it again", async () => {
  const harness = createHarness({
    selectorResults: planEditorSelectors(),
    post: async (url, body) => {
      assert.equal(url, "/assignments/93/plan");
      assert.deepEqual(JSON.parse(JSON.stringify(body)), editedPlan);
      return { message: "Plan saved", stage: "plan_generated", parentTasks: 1 };
    },
    get: async url => {
      assert.equal(url, "/assignments/93");
      return plannedDetail;
    }
  });
  harness.sandbox.renderAssignmentDetails(plannedDetail);
  harness.sandbox.openPlanReview();
  harness.sandbox.document.getElementById("reviewPlanDeadline").value = editedPlan.deadline;
  harness.sandbox.document.getElementById("reviewPlanRequirements").value = editedPlan.requirements.join("\n");
  await harness.sandbox.savePlan();

  assert.deepEqual(harness.calls.map(call => call.method), ["POST", "PATCH", "GET"]);
  assert.deepEqual(JSON.parse(JSON.stringify(harness.calls[1].body)), { deadline: "2026-11-20" });
  assert.equal(harness.sandbox.lastScreen, "assignmentScreen");
  assert.match(harness.elements.get("assignmentPlanFeedback").textContent, /saved successfully/i);
});

test("approval saves current edits, calls leader approval endpoint, and reloads approved state", async () => {
  const approvedDetail = { ...plannedDetail, assignment: { ...plannedDetail.assignment, deadline: "2026-11-20T15:59:59.000Z", stage: "plan_approved" } };
  const harness = createHarness({
    selectorResults: planEditorSelectors(),
    post: async (url, body) => {
      if (url === "/assignments/93/plan") {
        assert.deepEqual(JSON.parse(JSON.stringify(body)), editedPlan);
        return { message: "Plan saved", stage: "plan_generated", parentTasks: 1 };
      }
      if (url === "/assignments/93/plan/approve") {
        assert.equal(body, undefined);
        return { message: "Plan approved", stage: "plan_approved" };
      }
      assert.fail(`Unexpected POST ${url}`);
    },
    get: async () => approvedDetail
  });
  harness.sandbox.renderAssignmentDetails(plannedDetail);
  harness.sandbox.openPlanReview();
  harness.sandbox.document.getElementById("reviewPlanDeadline").value = editedPlan.deadline;
  harness.sandbox.document.getElementById("reviewPlanRequirements").value = editedPlan.requirements.join("\n");
  await harness.sandbox.approvePlan();

  assert.deepEqual(harness.calls.map(call => call.url), ["/assignments/93/plan", "/assignments/93", "/assignments/93/plan/approve", "/assignments/93"]);
  assert.equal(harness.elements.get("assignmentPlanStatus").textContent, "Approved plan");
  assert.match(harness.elements.get("assignmentPlanFeedback").textContent, /saved and approved/i);
});

test("surfaces Gemini generation errors without changing the displayed saved plan", async () => {
  const harness = createHarness({
    post: async () => { throw Object.assign(new Error("Gemini is temporarily unavailable"), { status: 503 }); },
    get: async () => plannedDetail
  });
  harness.sandbox.renderAssignmentDetails(plannedDetail);
  await harness.sandbox.generateAssignmentPlan();
  assert.equal(harness.calls.length, 1);
  assert.match(harness.elements.get("assignmentPlanFeedback").textContent, /temporarily unavailable/);
  assert.equal(harness.elements.get("assignmentPlanFeedback").classList.contains("is-error"), true);
});
