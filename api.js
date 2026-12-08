(function attachTaskSyncApi(root) {
    "use strict";

    const API_BASE_URLS = Object.freeze({
        local: "http://localhost:4000/api",
        production: "https://tasksync-production-8388545b.up.railway.app/api"
    });
    const SESSION_STORAGE_KEY = "taskSyncAuthSession";
    const ALLOWED_METHODS = new Set(["GET", "POST", "PUT", "PATCH"]);

    class ApiError extends Error {
        constructor(message, status = null, payload = null) {
            super(message);
            this.name = "ApiError";
            this.status = status;
            this.payload = payload;
        }
    }

    function getStorage() {
        try {
            return root.localStorage || null;
        } catch (error) {
            return null;
        }
    }

    function readStoredSession() {
        try {
            const storage = getStorage();
            const raw = storage?.getItem(SESSION_STORAGE_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed.token === "string" && parsed.user && parsed.team) return parsed;
            storage?.removeItem(SESSION_STORAGE_KEY);
            return null;
        } catch (error) {
            try { getStorage()?.removeItem(SESSION_STORAGE_KEY); } catch (storageError) { /* ignore unavailable storage */ }
            return null;
        }
    }

    let session = readStoredSession();
    let restorationPromise = null;

    function apiBaseUrl() {
        const explicitOverride = root.TASKSYNC_API_BASE_URL;
        if (explicitOverride) return String(explicitOverride).replace(/\/+$/, "");

        const hostname = String(root.location?.hostname || "").toLowerCase();
        const isLocalDevelopment = ["localhost", "127.0.0.1", "::1"].includes(hostname);
        return (isLocalDevelopment ? API_BASE_URLS.local : API_BASE_URLS.production).replace(/\/+$/, "");
    }

    function isFormData(value) {
        return typeof root.FormData === "function" && value instanceof root.FormData;
    }

    async function request(path, options = {}) {
        const method = String(options.method || "GET").toUpperCase();
        if (!ALLOWED_METHODS.has(method)) {
            throw new ApiError(`Unsupported API method: ${method}`);
        }

        const normalizedPath = String(path || "").replace(/^\/+/, "");
        const url = `${apiBaseUrl()}/${normalizedPath}`;
        const headers = { Accept: "application/json", ...(options.headers || {}) };
        const formData = isFormData(options.body);
        let body;

        if (formData) {
            // The browser must add the multipart boundary itself.
            for (const key of Object.keys(headers)) {
                if (key.toLowerCase() === "content-type") delete headers[key];
            }
            body = options.body;
        } else if (options.body !== undefined) {
            headers["Content-Type"] = "application/json";
            body = JSON.stringify(options.body);
        }

        if (options.auth !== false && session?.token) {
            headers.Authorization = `Bearer ${session.token}`;
        }

        let response;
        try {
            if (typeof root.fetch !== "function") throw new Error("Fetch is unavailable");
            response = await root.fetch(url, { method, headers, ...(body === undefined ? {} : { body }) });
        } catch (error) {
            throw new ApiError(`Could not connect to the TaskSync API at ${apiBaseUrl()}. Check that the backend is running.`);
        }

        let payload = null;
        let responseText = "";
        try {
            responseText = await response.text();
        } catch (error) {
            throw new ApiError("The TaskSync server response could not be read.", response.status);
        }

        if (responseText) {
            try {
                payload = JSON.parse(responseText);
            } catch (error) {
                throw new ApiError(
                    response.ok
                        ? "The TaskSync server returned an invalid JSON response."
                        : `The TaskSync server returned an unexpected response (HTTP ${response.status}).`,
                    response.status
                );
            }
        }

        if (!response.ok) {
            throw new ApiError(
                typeof payload?.error === "string" && payload.error.trim()
                    ? payload.error
                    : `TaskSync request failed (HTTP ${response.status}).`,
                response.status,
                payload
            );
        }

        return payload;
    }

    const api = {
        request,
        get(path, options = {}) {
            return request(path, { ...options, method: "GET" });
        },
        post(path, body, options = {}) {
            return request(path, { ...options, method: "POST", body });
        },
        put(path, body, options = {}) {
            return request(path, { ...options, method: "PUT", body });
        },
        patch(path, body, options = {}) {
            return request(path, { ...options, method: "PATCH", body });
        },
        getBaseUrl: apiBaseUrl
    };

    function setSession(value) {
        if (!value || typeof value.token !== "string" || !value.token.trim()
            || !value.user || value.user.id == null
            || !value.team || value.team.id == null) {
            throw new ApiError("The server returned an incomplete authentication session.");
        }

        session = { token: value.token, user: value.user, team: value.team };
        restorationPromise = null;
        let persisted = false;
        try {
            const storage = getStorage();
            if (storage) {
                storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
                persisted = true;
            }
        } catch (error) {
            // The in-memory session still works until the page is closed.
        }
        return { persisted };
    }

    function clearSession() {
        session = null;
        try {
            getStorage()?.removeItem(SESSION_STORAGE_KEY);
        } catch (error) {
            // The in-memory session is cleared even if browser storage is unavailable.
        }
    }

    function hasSession() {
        return Boolean(session?.token && session?.user && session?.team);
    }

    function restoreSession() {
        if (restorationPromise) return restorationPromise;

        if (!session?.token) {
            restorationPromise = Promise.resolve({ authenticated: false, verified: false, reason: "no-session" });
            return restorationPromise;
        }

        restorationPromise = (async () => {
            try {
                const result = await api.get("/auth/me");
                if (!result?.user || result.user.id == null) {
                    throw new ApiError("The server returned an invalid session response.");
                }
                session = { ...session, user: result.user };
                try {
                    getStorage()?.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
                } catch (error) {
                    // Keep the verified session in memory for this page load.
                }
                return { authenticated: true, verified: true, user: session.user, team: session.team };
            } catch (error) {
                if (error.status === 401) {
                    clearSession();
                    return { authenticated: false, verified: false, expired: true };
                }
                // Do not discard a saved session just because the backend is temporarily unreachable.
                return {
                    authenticated: hasSession(),
                    verified: false,
                    error,
                    user: session?.user || null,
                    team: session?.team || null
                };
            }
        })();
        return restorationPromise;
    }

    const authState = Object.freeze({
        get token() { return session?.token || null; },
        get currentToken() { return session?.token || null; },
        get user() { return session?.user || null; },
        get currentUser() { return session?.user || null; },
        get team() { return session?.team || null; },
        get currentTeam() { return session?.team || null; },
        get authenticated() { return hasSession(); },
        get isAuthenticated() { return hasSession(); },
        // Informational UI state only; API permissions are enforced by the backend.
        get isLeader() { return hasSession() && session.team.role === "leader"; },
        setSession,
        clearSession,
        restoreSession
    });

    const exported = { api, auth: authState, ApiError, SESSION_STORAGE_KEY };
    if (typeof module !== "undefined" && module.exports) module.exports = exported;
    root.TaskSyncAPI = api;
    root.TaskSyncAuth = authState;
})(typeof window !== "undefined" ? window : globalThis);
