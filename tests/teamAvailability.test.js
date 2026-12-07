const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const appSource = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");

function makeElement() {
  const classes = new Set();
  return {
    textContent: "",
    innerHTML: "",
    value: "",
    hidden: false,
    disabled: false,
    attributes: {},
    style: {},
    classList: {
      add(...names) { names.forEach(name => classes.add(name)); },
      remove(...names) { names.forEach(name => classes.delete(name)); },
      toggle(name, enabled) {
        if (enabled) classes.add(name);
        else classes.delete(name);
      },
      contains(name) { return classes.has(name); }
    },
    setAttribute(name, value) { this.attributes[name] = String(value); },
    replaceChildren() { this.innerHTML = ""; this.textContent = ""; }
  };
}

function createAppHarness({ get, put } = {}) {
  const elements = new Map();
  const localValues = new Map();
  const localStorage = {
    getItem(key) { return localValues.get(key) ?? null; },
    setItem(key, value) { localValues.set(key, String(value)); },
    removeItem(key) { localValues.delete(key); }
  };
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
  const calls = [];
  const sandbox = {
    document,
    localStorage,
    console,
    alert() {},
    window: { scrollTo() {} },
    TaskSyncAuth: {
      isAuthenticated: true,
      user: { id: 11, name: "Mina" },
      team: { id: 27, name: "Studio Team", role: "leader", inviteCode: "STUDIO7" }
    },
    TaskSyncAPI: {
      async get(url) { calls.push({ method: "GET", url }); return get(url); },
      async put(url, body) { calls.push({ method: "PUT", url, body }); return put(url, body); }
    }
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(appSource, sandbox, { filename: "app.js" });
  sandbox.navigateTo = id => { sandbox.lastScreen = id; };
  return { sandbox, elements, calls, localValues };
}

test("weekly availability saves only the server-supported capacity using the authenticated team ID", async () => {
  const harness = createAppHarness({
    get: async () => ({ teams: [] }),
    put: async (_url, body) => ({ message: "Availability saved", weeklyCapacityHours: body.weeklyCapacityHours })
  });
  harness.elements.set("availableHours", Object.assign(makeElement(), { value: "12" }));

  await harness.sandbox.submitAvailability();

  assert.equal(harness.calls[0].method, "PUT");
  assert.equal(harness.calls[0].url, "/teams/27/availability");
  assert.equal(harness.calls[0].body.weeklyCapacityHours, 12);
  assert.equal(harness.sandbox.lastScreen, "availabilityResult");
  assert.match(harness.elements.get("availabilityResult").innerHTML, /12/);
  assert.match(harness.elements.get("availabilityResult").innerHTML, /day selections and optional notes .*not saved/i);
  assert.equal(harness.localValues.has("taskSyncAvailability"), false);
});

test("group member screen renders backend IDs, roles, availability and the real invitation code", async () => {
  const members = [
    { id: 11, name: "Mina", role: "leader", weekly_capacity_hours: 12, availability_set_at: "2026-12-08 10:00:00" },
    { id: 19, name: "Arif", role: "member", weekly_capacity_hours: null, availability_set_at: null }
  ];
  const harness = createAppHarness({
    get: async url => url === "/teams/27/members"
      ? { members }
      : { teams: [{ id: 27, name: "Studio Team", invite_code: "REAL927", role: "leader", member_count: 2 }] },
    put: async () => ({})
  });

  await harness.sandbox.openGroupMembers();

  assert.deepEqual(harness.calls.map(call => call.url).sort(), ["/teams", "/teams/27/members"]);
  assert.equal(harness.elements.get("memberGroupName").textContent, "Studio Team");
  assert.equal(harness.elements.get("memberGroupCode").textContent, "REAL927");
  assert.match(harness.elements.get("teamLeaderCard").innerHTML, /data-user-id="11"/);
  assert.match(harness.elements.get("teamLeaderCard").innerHTML, /Mina \(You\)/);
  assert.match(harness.elements.get("teamLeaderCard").innerHTML, /12 hours\/week/);
  assert.match(harness.elements.get("teamMembersList").innerHTML, /data-user-id="19"/);
  assert.match(harness.elements.get("teamMembersList").innerHTML, /Weekly availability not submitted/);
});

test("dashboard displays membership count and saved availability from the team response", async () => {
  const harness = createAppHarness({
    get: async url => url === "/teams/27/members"
      ? { members: [
        { id: 11, name: "Mina", role: "leader", weekly_capacity_hours: 12, availability_set_at: "2026-12-08 10:00:00" },
        { id: 19, name: "Arif", role: "member", weekly_capacity_hours: null, availability_set_at: null }
      ] }
      : { teams: [{ id: 27, invite_code: "REAL927" }] },
    put: async () => ({})
  });

  await harness.sandbox.loadDashboardTeamData(27, 11, harness.sandbox.TaskSyncAuth.team);

  assert.equal(harness.elements.get("dashboardMemberCount").textContent, "2");
  assert.equal(harness.elements.get("availabilityHours").textContent, "12h/week");
  assert.equal(harness.elements.get("groupCodeDisplay").textContent, "Group Code: REAL927");
});

test("member availability screen loads the signed-in member and submits through the team API", async () => {
  const harness = createAppHarness({
    get: async url => url === "/teams/27/members"
      ? { members: [{ id: 11, name: "Mina", role: "leader", weekly_capacity_hours: 9, availability_set_at: "2026-12-08 10:00:00" }] }
      : { teams: [] },
    put: async (_url, body) => ({ message: "Availability saved", weeklyCapacityHours: body.weeklyCapacityHours })
  });

  await harness.sandbox.openMemberAvailability();
  assert.equal(harness.elements.get("weeklyHours").value, "9");
  assert.match(harness.elements.get("memberAvailabilityFeedback").textContent, /Saved on the server/);

  harness.elements.get("weeklyHours").value = "14";
  await harness.sandbox.saveMemberAvailability();
  const request = harness.calls.find(call => call.method === "PUT");
  assert.equal(request.url, "/teams/27/availability");
  assert.equal(request.body.weeklyCapacityHours, 14);
  assert.match(harness.elements.get("memberAvailabilityFeedback").textContent, /14 hours\/week/);
  assert.equal(harness.localValues.has("taskSyncMember3Availability"), false);
});
