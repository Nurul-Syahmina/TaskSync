const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const apiSource = fs.readFileSync(path.join(__dirname, "..", "api.js"), "utf8");

function createHarness({ fetch = async () => response({}), initialStorage = {}, FormDataClass, location = { hostname: "localhost" }, apiBaseOverride } = {}) {
  const values = new Map(Object.entries(initialStorage));
  const localStorage = {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); }
  };
  const sandbox = {
    localStorage,
    fetch,
    console,
    location,
    ...(apiBaseOverride ? { TASKSYNC_API_BASE_URL: apiBaseOverride } : {}),
    ...(FormDataClass ? { FormData: FormDataClass } : {})
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.module = { exports: {} };
  vm.runInNewContext(apiSource, sandbox, { filename: "api.js" });
  return { ...sandbox.module.exports, storage: values, sandbox };
}

function response(payload, { status = 200, text } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return text === undefined ? JSON.stringify(payload) : text;
    }
  };
}

const session = {
  token: "test.jwt.token",
  user: { id: 17, name: "Mina" },
  team: { id: 9, name: "Design Team", role: "leader", inviteCode: "ABC234" }
};

test("local development requests use the local API URL and do not attach a token", async () => {
  let captured;
  const harness = createHarness({ fetch: async (url, options) => {
    captured = { url, options };
    return response(session);
  } });

  const result = await harness.api.post("/auth/start-group", { name: "Mina", groupName: "Design Team" }, { auth: false });
  assert.equal(captured.url, "http://localhost:4000/api/auth/start-group");
  assert.equal(captured.options.method, "POST");
  assert.equal(captured.options.headers["Content-Type"], "application/json");
  assert.equal(captured.options.headers.Authorization, undefined);
  assert.deepEqual(JSON.parse(captured.options.body), { name: "Mina", groupName: "Design Team" });
  assert.equal(result.team.id, 9);
});

test("deployed frontend requests use the centralized Railway API URL", async () => {
  let capturedUrl;
  const harness = createHarness({
    location: { hostname: "tasksync-demo.example" },
    fetch: async (url) => { capturedUrl = url; return response({ status: "ok" }); }
  });

  await harness.api.get("/health", { auth: false });
  assert.equal(capturedUrl, "https://tasksync-production-8388545b.up.railway.app/api/health");
  assert.equal(harness.api.getBaseUrl(), "https://tasksync-production-8388545b.up.railway.app/api");
});

test("explicit API URL override remains available for local or preview environments", async () => {
  const harness = createHarness({ apiBaseOverride: "https://preview-api.example/api/" });
  assert.equal(harness.api.getBaseUrl(), "https://preview-api.example/api");
});

test("protected requests attach the stored bearer token and session state exposes leader status", async () => {
  const harness = createHarness({ fetch: async (_url, options) => {
    assert.equal(options.headers.Authorization, "Bearer test.jwt.token");
    return response({ user: session.user });
  } });
  harness.auth.setSession(session);

  await harness.api.get("/auth/me");
  assert.equal(harness.auth.token, session.token);
  assert.deepEqual(JSON.parse(JSON.stringify(harness.auth.user)), session.user);
  assert.deepEqual(JSON.parse(JSON.stringify(harness.auth.team)), session.team);
  assert.equal(harness.auth.isAuthenticated, true);
  assert.equal(harness.auth.isLeader, true);
});

test("PUT and PATCH requests send JSON and use the bearer token", async () => {
  const captured = [];
  const harness = createHarness({ fetch: async (_url, options) => {
    captured.push(options);
    return response({ ok: true });
  } });
  harness.auth.setSession(session);

  await harness.api.put("/teams/9/availability", { weeklyCapacityHours: 8 });
  await harness.api.patch("/assignments/4", { title: "Updated title" });
  assert.equal(captured[0].method, "PUT");
  assert.equal(captured[1].method, "PATCH");
  assert.ok(captured.every((options) => options.headers.Authorization === "Bearer test.jwt.token"));
  assert.deepEqual(JSON.parse(captured[0].body), { weeklyCapacityHours: 8 });
  assert.deepEqual(JSON.parse(captured[1].body), { title: "Updated title" });
});

test("FormData requests leave Content-Type unset for the browser boundary", async () => {
  class TestFormData {}
  let captured;
  const harness = createHarness({
    FormDataClass: TestFormData,
    fetch: async (_url, options) => { captured = options; return response({ ok: true }); }
  });
  await harness.api.post("/assignments/3/pdf", new TestFormData(), { headers: { "Content-Type": "multipart/form-data" } });
  assert.equal(captured.headers["Content-Type"], undefined);
  assert.ok(captured.body instanceof TestFormData);
});

test("backend JSON errors preserve their message and status", async () => {
  const harness = createHarness({ fetch: async () => response({ error: "Invalid invitation code" }, { status: 404 }) });
  await assert.rejects(harness.api.post("/auth/join", {}, { auth: false }), (error) => {
    assert.equal(error.message, "Invalid invitation code");
    assert.equal(error.status, 404);
    return true;
  });
});

test("join duplicate-name and invalid-login responses are surfaced", async () => {
  const duplicateHarness = createHarness({ fetch: async () => response({
    error: "That name is already used in this group. Add a surname or initial."
  }, { status: 409 }) });
  await assert.rejects(duplicateHarness.api.post("/auth/join", {}, { auth: false }), (error) => {
    assert.equal(error.status, 409);
    assert.match(error.message, /name is already used/i);
    return true;
  });

  const loginHarness = createHarness({ fetch: async () => response({ error: "Invalid email or password" }, { status: 401 }) });
  await assert.rejects(loginHarness.api.post("/auth/login", {}, { auth: false }), (error) => {
    assert.equal(error.status, 401);
    assert.equal(error.message, "Invalid email or password");
    return true;
  });
});

test("network and invalid JSON errors are clear", async () => {
  const networkHarness = createHarness({ fetch: async () => { throw new Error("offline"); } });
  await assert.rejects(networkHarness.api.get("/auth/me"), /Could not connect to the TaskSync API/);

  const jsonHarness = createHarness({ fetch: async () => response(null, { text: "not-json" }) });
  await assert.rejects(jsonHarness.api.get("/auth/me"), /invalid JSON response/);
});

test("session restoration calls /auth/me once and clears a rejected token", async () => {
  let requests = 0;
  const stored = { taskSyncAuthSession: JSON.stringify(session) };
  const harness = createHarness({
    initialStorage: stored,
    fetch: async (url, options) => {
      requests += 1;
      assert.equal(url, "http://localhost:4000/api/auth/me");
      assert.equal(options.headers.Authorization, "Bearer test.jwt.token");
      return response({ error: "Invalid or expired token" }, { status: 401 });
    }
  });

  const first = await harness.auth.restoreSession();
  const second = await harness.auth.restoreSession();
  assert.equal(requests, 1);
  assert.equal(first.authenticated, false);
  assert.equal(first.expired, true);
  assert.deepEqual(second, first);
  assert.equal(harness.auth.isAuthenticated, false);
  assert.equal(harness.storage.has("taskSyncAuthSession"), false);
});

test("session restoration retains cached state when the API is unavailable", async () => {
  const harness = createHarness({
    initialStorage: { taskSyncAuthSession: JSON.stringify(session) },
    fetch: async () => { throw new Error("offline"); }
  });
  const result = await harness.auth.restoreSession();
  assert.equal(result.authenticated, true);
  assert.equal(result.verified, false);
  assert.equal(harness.auth.token, session.token);
  assert.equal(harness.storage.has("taskSyncAuthSession"), true);
});

test("successful session restoration refreshes the user and is not repeated", async () => {
  let requests = 0;
  const refreshedUser = { id: 17, name: "Mina Updated" };
  const harness = createHarness({
    initialStorage: { taskSyncAuthSession: JSON.stringify(session) },
    fetch: async () => {
      requests += 1;
      return response({ user: refreshedUser });
    }
  });

  const first = await harness.auth.restoreSession();
  const second = await harness.auth.restoreSession();
  assert.equal(requests, 1);
  assert.equal(first.verified, true);
  assert.deepEqual(JSON.parse(JSON.stringify(harness.auth.user)), refreshedUser);
  assert.deepEqual(second, first);
});
