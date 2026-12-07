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

function createHarness({ post, get, role = "leader" } = {}) {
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
    querySelectorAll() { return []; },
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
      async get(url) { calls.push({ method: "GET", url }); return get(url); }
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
