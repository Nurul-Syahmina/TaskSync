
let pendingAssignmentUpload = null;
let currentAssignmentDetail = null;
let currentPlanData = null;
let taskSyncFeature3 = {
    assignments: [],
    assignmentId: null,
    detail: null,
    progressValues: new Map(),
    expandedParentTaskIds: new Set(),
    delayReport: null,
    proposals: []
};

function navigateTo(screenId) {
    const nextScreen = document.getElementById(screenId);
    if (!nextScreen || !nextScreen.classList.contains("screen")) {
        console.error(`Cannot navigate to unknown screen: ${screenId}`);
        return;
    }

    document.querySelectorAll(".screen").forEach(screen => {
        screen.classList.add("hidden");
    });
    nextScreen.classList.remove("hidden");

    const formSection = document.getElementById("formSection");
    const isFormScreen = nextScreen.closest("#formSection") !== null;
    if (formSection) {
        formSection.classList.toggle("hidden", !isFormScreen);
    }

    const container = document.querySelector(".container");
    if (container) {
        container.classList.toggle("dashboard-active", screenId === "dashboardScreen");
        container.classList.toggle("form-active", isFormScreen);
    }

    window.scrollTo(0, 0);
}

function showForm(type) {
    const screenId = type === "create"
        ? "createForm"
        : type === "join"
            ? "joinForm"
            : "welcomeScreen";
    navigateTo(screenId);
}

function backToJoinSuccess() {
    navigateTo("result");
}

function saveAuthenticatedGroupData(session, inviteCode = "") {
    const { user, team } = session;
    const code = team.inviteCode || inviteCode;
    const group = {
        id: team.id,
        name: team.name,
        leader: team.role === "leader" ? user.name : "",
        code
    };

    try {
        localStorage.setItem("taskSyncGroup", JSON.stringify(group));
        localStorage.setItem("taskSyncMember", user.name);
        localStorage.setItem("taskSyncMembers", JSON.stringify([{
            id: user.id,
            name: user.name,
            role: team.role,
            teamId: team.id,
            groupCode: code,
            days: [],
            hoursPerWeek: null
        }]));
        return true;
    } catch (error) {
        return false;
    }
}

async function createGroup() {
    const groupName = document.getElementById("groupName").value.trim();
    const leaderName = document.getElementById("leaderName").value.trim();

    if (groupName === "" || leaderName === "") {
        alert("Please fill in all fields.");
        return;
    }

    const submitButton = document.querySelector("#createForm .create-group-submit");
    if (submitButton) submitButton.disabled = true;

    let createdSession;
    let storageResult = { persisted: false };
    let identityPersisted = false;
    try {
        createdSession = await TaskSyncAPI.post("/auth/start-group", {
            name: leaderName,
            groupName
        }, { auth: false });
        storageResult = TaskSyncAuth.setSession(createdSession);
        identityPersisted = saveAuthenticatedGroupData(createdSession);
        try {
            localStorage.removeItem("taskSyncAvailability");
            localStorage.removeItem("taskSyncMember3Availability");
            localStorage.removeItem("weeklyAvailability");
        } catch (error) {
            // Session data is still kept in memory when browser storage is restricted.
        }
    } catch (error) {
        alert(error.message || "Could not create the group. Please try again.");
        return;
    } finally {
        if (submitButton) submitButton.disabled = false;
    }

    const group = {
        name: createdSession.team.name,
        leader: createdSession.user.name,
        code: createdSession.team.inviteCode
    };

    const result = document.getElementById("result");
    result.classList.remove("join-success-result");
    result.classList.add("group-created-result");

    result.innerHTML = `
        <button class="back-btn" type="button" onclick="showForm('home')">Back</button>
        <article class="group-created-card">
            <div class="group-created-icon" aria-hidden="true">✓</div>
            <p class="group-created-kicker">GROUP READY</p>
            <h3>Group Created Successfully!</h3>
            <p class="group-created-name">${escapeGroupText(group.name)}</p>
            <p class="group-created-instruction">Share this invitation code with your group members to let them join.</p>
            <div class="group-created-code-row">
                <span class="group-created-code" id="groupInviteCode">${escapeGroupText(group.code)}</span>
                <button class="primary-btn group-copy-button" type="button" onclick="copyGroupInviteCode()">Copy Code</button>
            </div>
            <p class="group-copy-feedback" id="groupCopyFeedback" role="status" aria-live="polite"></p>
            <p class="group-created-note">Members can use this code to join your group.</p>
            <button class="primary-btn full-btn" type="button" onclick="openAvailability()">Set Weekly Availability</button>
        </article>
    `;
    navigateTo("result");
    if (!storageResult.persisted || !identityPersisted) {
        alert("Your group was created, but this browser could not save the session. Keep this page open while you continue.");
    }
}

function escapeGroupText(value) {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
}

async function copyGroupInviteCode() {
    const code = document.getElementById("groupInviteCode")?.textContent?.trim();
    const feedback = document.getElementById("groupCopyFeedback");
    if (!code || !feedback) return;
    feedback.classList.remove("is-error");

    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(code);
        } else {
            const temporaryInput = document.createElement("textarea");
            temporaryInput.value = code;
            temporaryInput.setAttribute("readonly", "");
            temporaryInput.style.position = "fixed";
            temporaryInput.style.opacity = "0";
            document.body.appendChild(temporaryInput);
            temporaryInput.select();
            const copied = document.execCommand("copy");
            temporaryInput.remove();
            if (!copied) throw new Error("Copy command failed");
        }
        feedback.textContent = "Code copied!";
        feedback.classList.add("is-visible");
    } catch (error) {
        feedback.textContent = "Copy unavailable. Please select and copy the code.";
        feedback.classList.add("is-visible", "is-error");
    }
}


async function joinGroup() {
    const memberName = document.getElementById("memberName").value.trim();
    const enteredCode = document.getElementById("groupCode").value.trim().toUpperCase();

    if (!memberName || !enteredCode) {
        alert("Please fill in all fields.");
        return;
    }

    const submitButton = document.querySelector("#joinForm button.primary-btn.full-btn");
    if (submitButton) submitButton.disabled = true;

    let joinedSession;
    let storageResult;
    let identityPersisted = false;
    try {
        joinedSession = await TaskSyncAPI.post("/auth/join", {
            inviteCode: enteredCode,
            name: memberName
        }, { auth: false });
        storageResult = TaskSyncAuth.setSession(joinedSession);
        identityPersisted = saveAuthenticatedGroupData(joinedSession, enteredCode);
    } catch (error) {
        alert(error.message || "Could not join the group. Please check the invitation code and try again.");
        return;
    } finally {
        if (submitButton) submitButton.disabled = false;
    }

    const actualMemberName = joinedSession.user.name;
    const actualGroupName = joinedSession.team.name;

    const result = document.getElementById("result");
    result.classList.add("join-success-result");
    result.classList.remove("group-created-result");

    result.innerHTML = `
        <button class="back-btn" type="button" onclick="showForm('join')">Back</button>
        <div class="join-success-heading">
            <span class="join-success-check" aria-hidden="true">✓</span>
            <div>
                <span class="join-success-kicker">GROUP JOINED</span>
            <h3>Welcome to TaskSync, ${escapeGroupText(actualMemberName)}!</h3>
                <p>You are now part of your academic team workspace.</p>
            </div>
        </div>
        <div class="join-success-details">
            <span class="join-success-label">YOUR GROUP</span>
            <strong>${escapeGroupText(actualGroupName)}</strong>
            <p>Your group is ready. Add your weekly availability so the leader can plan the work.</p>
        </div>
        <div class="join-success-next">
            <span class="join-next-number">1</span>
            <div><strong>Next step: Weekly availability</strong><p>Choose the days and hours you can work.</p></div>
        </div>
        <button class="primary-btn full-btn join-success-continue" onclick="openAvailability()">
            Set Up Availability
        </button>
    `;

    navigateTo("result");
    if (!storageResult.persisted || !identityPersisted) {
        alert("You joined the group, but this browser could not save the session. Keep this page open while you continue.");
    }
}

async function openAvailability() {
    navigateTo("availabilityForm");
    const hoursInput = document.getElementById("availableHours");
    if (hoursInput) hoursInput.value = "";
    setAvailabilityFeedback("Loading your saved weekly capacity…");
    try {
        const members = await fetchTeamMembers(TaskSyncAuth?.team?.id);
        const currentMember = members.find(member => String(member.id) === String(TaskSyncAuth?.user?.id));
        if (hoursInput && currentMember?.availability_set_at && currentMember.weekly_capacity_hours != null) {
            hoursInput.value = String(currentMember.weekly_capacity_hours);
        }
        setAvailabilityFeedback(
            currentMember?.availability_set_at
                ? `Saved on the server: ${memberAvailabilityLabel(currentMember)}.`
                : "No weekly capacity has been saved for your account yet.",
            false
        );
    } catch (error) {
        setAvailabilityFeedback(error.message || "Could not load your saved availability.", true);
    }
}


async function submitAvailability() {
    const hours = Number(
        document.getElementById("availableHours").value
    );
    if (!Number.isInteger(hours) || hours < 1 || hours > 168) {
        setAvailabilityFeedback("Please enter a whole number of hours from 1 to 168.", true);
        return;
    }

    const teamId = TaskSyncAuth?.team?.id;
    const user = TaskSyncAuth?.user;
    if (!TaskSyncAuth?.isAuthenticated || teamId == null || !user) {
        setAvailabilityFeedback("Your team session is missing. Please return to the welcome screen and join your group again.", true);
        return;
    }

    const submitButton = document.querySelector("#availabilityForm .availability-submit");
    if (submitButton) submitButton.disabled = true;
    setAvailabilityFeedback("Saving your weekly capacity…");

    let savedAvailability;
    try {
        savedAvailability = await TaskSyncAPI.put(
            `/teams/${encodeURIComponent(teamId)}/availability`,
            { weeklyCapacityHours: hours }
        );
    } catch (error) {
        setAvailabilityFeedback(error.message || "Could not save your availability. Please try again.", true);
        if (submitButton) submitButton.disabled = false;
        return;
    }

    if (submitButton) submitButton.disabled = false;
    const savedHours = Number(savedAvailability?.weeklyCapacityHours);
    const confirmedHours = Number.isFinite(savedHours) ? savedHours : hours;

    const result = document.getElementById("availabilityResult");
    result.classList.add("availability-success-result");

    result.innerHTML = `
        <button class="back-btn" type="button" onclick="openAvailability()">Back</button>
        <div class="availability-success-heading">
            <span class="availability-success-check" aria-hidden="true">✓</span>
            <div>
                <span class="availability-success-kicker">AVAILABILITY SAVED</span>
                <h3>You're all set, ${escapeGroupText(user.name)}.</h3>
                <p>${escapeGroupText(savedAvailability?.message || "Your weekly capacity is saved to your team profile.")}</p>
            </div>
        </div>
        <div class="availability-success-summary">
            <div><span>SAVED WEEKLY CAPACITY</span><strong>${confirmedHours} <small>hours / week</small></strong></div>
            <div><span>TEAM DATA</span><strong>Saved on the server</strong></div>
        </div>
        <p class="availability-success-note">The backend stores your weekly hours. The day selections and optional notes on the form are not saved.</p>
        <button class="primary-btn full-btn availability-success-continue" onclick="goToDashboard()">
            Go to Dashboard
        </button>
    `;

    navigateTo("availabilityResult");
}

function setAvailabilityFeedback(message, isError = false, feedbackId = "availabilityFormFeedback") {
    const feedback = document.getElementById(feedbackId);
    if (!feedback) return;
    feedback.textContent = message;
    feedback.classList.toggle("is-error", isError);
    feedback.hidden = !message;
    feedback.setAttribute("role", isError ? "alert" : "status");
}

async function fetchTeamMembers(teamId) {
    if (teamId == null || !TaskSyncAuth?.isAuthenticated) {
        throw new Error("A signed-in team session is required to load members.");
    }
    const response = await TaskSyncAPI.get(`/teams/${encodeURIComponent(teamId)}/members`);
    if (!Array.isArray(response?.members)) {
        throw new Error("The server returned an invalid team member list.");
    }
    return response.members;
}

function memberAvailabilityLabel(member) {
    const hours = member.weekly_capacity_hours;
    if (member.availability_set_at && hours !== null && hours !== undefined && Number.isFinite(Number(hours))) {
        return `Weekly availability: ${formatCapacity(Number(hours))} hours/week`;
    }
    return "Weekly availability not submitted";
}

function renderTeamMemberCard(member) {
    const isCurrentUser = String(member.id) === String(TaskSyncAuth?.user?.id);
    const isLeader = String(member.role).toLowerCase() === "leader";
    const hasAvailability = Boolean(member.availability_set_at)
        && member.weekly_capacity_hours !== null
        && member.weekly_capacity_hours !== undefined;
    const displayName = String(member.name || "Unnamed member");
    const statusClass = hasAvailability ? "availability-status" : "pending-status";
    const statusText = hasAvailability ? "Submitted" : "Pending";
    const roleText = isLeader ? "Team leader" : "Team member";
    return `<article class="member-card" data-user-id="${escapeGroupText(member.id)}">
        <div class="member-avatar" aria-hidden="true">${escapeGroupText(displayName.charAt(0).toUpperCase())}</div>
        <div class="member-details">
            <h4>${escapeGroupText(displayName)}${isCurrentUser ? " (You)" : ""}</h4>
            <p>${roleText} · ${escapeGroupText(memberAvailabilityLabel(member))}</p>
        </div>
        <span class="${statusClass}">${statusText}</span>
    </article>`;
}

function renderTeamMembers(members) {
    const leaderCard = document.getElementById("teamLeaderCard");
    const membersList = document.getElementById("teamMembersList");
    const state = document.getElementById("teamMembersState");
    if (!leaderCard || !membersList || !state) return;

    if (!members.length) {
        leaderCard.replaceChildren();
        membersList.replaceChildren();
        state.textContent = "No team members were returned for this group.";
        state.hidden = false;
        return;
    }

    const leader = members.find(member => String(member.role).toLowerCase() === "leader");
    const teammates = members.filter(member => member !== leader);
    leaderCard.innerHTML = leader ? renderTeamMemberCard(leader) : "<p class=\"team-roster-state\">No leader was returned.</p>";
    membersList.innerHTML = teammates.length
        ? teammates.map(renderTeamMemberCard).join("")
        : "<p class=\"team-roster-state\">No other members have joined yet.</p>";
    state.hidden = true;
}

async function openGroupMembers() {
    navigateTo("groupMembersScreen");
    const team = TaskSyncAuth?.team;
    const teamId = team?.id;
    const leaderCard = document.getElementById("teamLeaderCard");
    const membersList = document.getElementById("teamMembersList");
    const state = document.getElementById("teamMembersState");
    document.getElementById("memberGroupName").textContent = team?.name || "Your group";
    document.getElementById("memberGroupCode").textContent = team?.inviteCode || "Loading…";
    if (leaderCard) leaderCard.innerHTML = "<p class=\"team-roster-state\">Loading team members…</p>";
    if (membersList) membersList.replaceChildren();
    if (state) {
        state.hidden = true;
        state.classList.remove("is-error");
    }

    try {
        const [membersResult, teamsResult] = await Promise.allSettled([
            fetchTeamMembers(teamId),
            TaskSyncAPI.get("/teams")
        ]);
        if (membersResult.status === "rejected") throw membersResult.reason;
        const members = membersResult.value;
        const teamResponse = teamsResult.status === "fulfilled" ? teamsResult.value : null;
        const teamRecord = (Array.isArray(teamResponse?.teams) ? teamResponse.teams : [])
            .find(item => String(item.id) === String(teamId));
        document.getElementById("memberGroupName").textContent = teamRecord?.name || team?.name || "Your group";
        document.getElementById("memberGroupCode").textContent = teamRecord?.invite_code || team?.inviteCode || "Unavailable";
        renderTeamMembers(members);
        if (teamsResult.status === "rejected" && state) {
            state.textContent = "Member details loaded, but the invitation code could not be refreshed.";
            state.hidden = false;
        }
    } catch (error) {
        if (leaderCard) leaderCard.replaceChildren();
        if (membersList) membersList.replaceChildren();
        if (state) {
            state.textContent = error.message || "Could not load team members. Please try again.";
            state.hidden = false;
            state.classList.add("is-error");
        }
    }
}

async function copyGroupCode() {
    const code = document.getElementById("memberGroupCode")?.textContent?.trim();
    if (!code || code === "—" || code === "Loading…" || code === "Unavailable") return;
    try {
        await navigator.clipboard.writeText(code);
        alert("Group invitation code copied.");
    } catch (error) {
        alert(`Copy is unavailable. Select and copy this invitation code: ${code}`);
    }
}

async function loadDashboardTeamData(teamId, userId, sessionTeam) {
    const memberCount = document.getElementById("dashboardMemberCount");
    const availability = document.getElementById("availabilityHours");
    const groupCode = document.getElementById("groupCodeDisplay");
    const status = document.getElementById("dashboardTeamDataStatus");
    if (memberCount) memberCount.textContent = "…";
    if (availability) availability.textContent = "…";
    if (status) {
        status.textContent = "Loading saved team availability…";
        status.hidden = false;
        status.classList.remove("is-error");
    }

    try {
        const [membersResult, teamsResult] = await Promise.allSettled([
            fetchTeamMembers(teamId),
            TaskSyncAPI.get("/teams")
        ]);
        if (membersResult.status === "rejected") throw membersResult.reason;
        const members = membersResult.value;
        const teamResponse = teamsResult.status === "fulfilled" ? teamsResult.value : null;
        const currentMember = members.find(member => String(member.id) === String(userId));
        const teamRecord = (Array.isArray(teamResponse?.teams) ? teamResponse.teams : [])
            .find(item => String(item.id) === String(teamId));
        if (memberCount) memberCount.textContent = String(members.length);
        if (availability) {
            const hours = currentMember?.weekly_capacity_hours;
            availability.textContent = currentMember?.availability_set_at && hours != null && Number.isFinite(Number(hours))
                ? `${formatCapacity(Number(hours))}h/week`
                : "Not set";
        }
        if (groupCode) groupCode.textContent = `Group Code: ${teamRecord?.invite_code || sessionTeam?.inviteCode || "—"}`;
        if (status) {
            status.hidden = teamsResult.status === "fulfilled" ? true : false;
            if (teamsResult.status === "rejected") status.textContent = "Saved member data loaded, but the group invitation code could not be refreshed.";
        }
    } catch (error) {
        if (memberCount) memberCount.textContent = "—";
        if (availability) availability.textContent = "Unavailable";
        if (status) {
            status.textContent = error.message || "Team information could not be loaded.";
            status.hidden = false;
            status.classList.add("is-error");
        }
    }
}



function goToDashboard() {
    const auth = TaskSyncAuth;
    const authenticatedUser = auth?.user;
    const authenticatedTeam = auth?.team;
    if (auth?.isAuthenticated && authenticatedUser && authenticatedTeam) {
        navigateTo("dashboardScreen");
        document.getElementById("dashboardGroupName").textContent = authenticatedTeam.name;
        document.getElementById("dashboardMemberName").textContent = authenticatedUser.name;
        document.getElementById("profileIcon").textContent = authenticatedUser.name.charAt(0).toUpperCase();
        document.getElementById("dashboardMemberRole").textContent = authenticatedTeam.role === "leader" ? " · Team leader" : " · Team member";
        void loadDashboardTeamData(authenticatedTeam.id, authenticatedUser.id, authenticatedTeam);
        return;
    }

    navigateTo("welcomeScreen");
    alert("Please create or join a group before opening the dashboard.");
}

async function initializeTaskSyncSession() {
    const result = await TaskSyncAuth.restoreSession();
    if (result.authenticated) {
        if (!result.verified && result.error) {
            console.warn("TaskSync could not verify the saved session because the API is unavailable; the saved session was retained.", result.error);
        }
        goToDashboard();
        return;
    }

    navigateTo("welcomeScreen");
    if (result.expired) {
        for (const key of ["taskSyncGroup", "taskSyncMember", "taskSyncMembers", "taskSyncAvailability"]) {
            try { localStorage.removeItem(key); } catch (error) { /* ignore unavailable storage */ }
        }
        alert("Your saved session is no longer valid. Please return to the welcome screen and join your group again.");
    }
}

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializeTaskSyncSession, { once: true });
} else {
    void initializeTaskSyncSession();
}

async function openAssignment() {
    const teamId = TaskSyncAuth?.team?.id;
    if (!TaskSyncAuth?.isAuthenticated || teamId == null) {
        navigateTo("welcomeScreen");
        return;
    }
    try {
        const result = await TaskSyncAPI.get(`/assignments/team/${encodeURIComponent(teamId)}`);
        const assignments = Array.isArray(result?.assignments) ? result.assignments : [];
        if (assignments.length === 1) {
            await viewAssignmentDetails(assignments[0].id);
            return;
        }
        navigateTo("uploadScreen");
        renderSavedAssignments(assignments);
        setAssignmentUploadStatus(assignments.length ? "Choose an assignment to view its saved details." : "Create an assignment to get started.");
    } catch (error) {
        navigateTo("uploadScreen");
        setAssignmentUploadStatus(error.message || "Could not load team assignments.", true);
        await loadTeamAssignments();
    }
}

function backFromAssignment() {
    navigateTo("dashboardScreen");
}

function showComingSoon(feature) {
    alert(feature + " screen will be developed soon.");
}

function openUploadScreen() {
    navigateTo("uploadScreen");
    void loadTeamAssignments();
}

function backToDashboard() {
    navigateTo("dashboardScreen");
}

function showFileName() {
    const input = document.getElementById("assignmentFile");
    const fileName = document.getElementById("fileName");
    const continueButton = document.getElementById("continueAssignmentButton");
    const removeButton = document.getElementById("removeAssignmentFileButton");
    const file = input.files[0];

    fileName.classList.remove("file-name-error", "file-name-selected");
    if (!file) {
        fileName.textContent = "No file selected";
        continueButton.disabled = true;
        removeButton.classList.add("hidden");
        return;
    }

    if (!isPdfFile(file)) {
        input.value = "";
        fileName.textContent = "Please choose a PDF file.";
        fileName.classList.add("file-name-error");
        continueButton.disabled = true;
        removeButton.classList.add("hidden");
        return;
    }

    if (file.size > 10 * 1024 * 1024) {
        input.value = "";
        fileName.textContent = "PDF files must be 10 MB or smaller.";
        fileName.classList.add("file-name-error");
        continueButton.disabled = true;
        removeButton.classList.add("hidden");
        return;
    }

    fileName.textContent = file.name;
    fileName.classList.add("file-name-selected");
    continueButton.disabled = false;
    removeButton.classList.remove("hidden");
}

function removeSelectedAssignmentFile() {
    document.getElementById("assignmentFile").value = "";
    showFileName();
}

function isPdfFile(file) {
    if (!file || !/\.pdf$/i.test(file.name)) return false;
    const type = (file.type || "").toLowerCase();
    return type === "" || type === "application/pdf" || type === "application/x-pdf";
}

function handleUploadDragOver(event) {
    event.preventDefault();
    event.currentTarget.classList.add("drag-over");
}

function handleUploadDragLeave(event) {
    if (!event.currentTarget.contains(event.relatedTarget)) {
        event.currentTarget.classList.remove("drag-over");
    }
}

function handleUploadDrop(event) {
    event.preventDefault();
    const dropzone = document.getElementById("assignmentDropzone");
    dropzone.classList.remove("drag-over");
    const file = event.dataTransfer.files[0];
    const input = document.getElementById("assignmentFile");

    if (!file) return;
    if (!isPdfFile(file) || file.size > 10 * 1024 * 1024) {
        input.value = "";
        const fileName = document.getElementById("fileName");
        fileName.textContent = file.size > 10 * 1024 * 1024
            ? "PDF files must be 10 MB or smaller."
            : "Please drop a PDF file.";
        fileName.classList.remove("file-name-selected");
        fileName.classList.add("file-name-error");
        document.getElementById("continueAssignmentButton").disabled = true;
        document.getElementById("removeAssignmentFileButton").classList.add("hidden");
        return;
    }

    if (typeof DataTransfer === "undefined") {
        document.getElementById("fileName").textContent = "Use Browse Files to select this PDF.";
        return;
    }

    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    showFileName();
}

function setAssignmentUploadStatus(message, isError = false) {
    const status = document.getElementById("assignmentUploadStatus");
    if (!status) return;
    status.textContent = message;
    status.classList.toggle("is-error", isError);
    status.classList.toggle("is-success", Boolean(message) && !isError);
}

function renderSavedAssignments(assignments) {
    const list = document.getElementById("savedAssignmentsList");
    if (!list) return;
    if (!assignments.length) {
        list.innerHTML = '<p class="saved-assignments-state">No assignments have been created for this team yet.</p>';
        return;
    }
    list.innerHTML = assignments.map(assignment => {
        const id = Number(assignment.id);
        const title = escapeGroupText(assignment.title || `Assignment ${id}`);
        const stage = escapeGroupText(assignment.stage || "created");
        const deadline = assignment.deadline ? ` · Due ${escapeGroupText(String(assignment.deadline).slice(0, 10))}` : "";
        return `<button class="saved-assignment-item" type="button" onclick="viewAssignmentDetails(${id})">
            <span><strong>${title}</strong><small>${stage}${deadline}</small></span><span aria-hidden="true">View →</span>
        </button>`;
    }).join("");
}

async function loadTeamAssignments() {
    const list = document.getElementById("savedAssignmentsList");
    const teamId = TaskSyncAuth?.team?.id;
    if (!list) return;
    if (!TaskSyncAuth?.isAuthenticated || teamId == null) {
        list.innerHTML = '<p class="saved-assignments-state">Sign in to view team assignments.</p>';
        return;
    }
    list.innerHTML = '<p class="saved-assignments-state">Loading saved assignments…</p>';
    try {
        const result = await TaskSyncAPI.get(`/assignments/team/${encodeURIComponent(teamId)}`);
        renderSavedAssignments(Array.isArray(result?.assignments) ? result.assignments : []);
    } catch (error) {
        list.innerHTML = `<p class="saved-assignments-state is-error">${escapeGroupText(error.message || "Could not load team assignments.")}</p>`;
    }
}

function formatAssignmentDeadline(value) {
    if (!value) return "To be confirmed";
    const dateOnly = String(value).slice(0, 10);
    const date = new Date(`${dateOnly}T00:00:00`);
    return Number.isNaN(date.getTime()) ? "To be confirmed" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

function renderAssignmentDetails(detail) {
    const assignment = detail?.assignment;
    if (!assignment) throw new Error("The server did not return assignment details.");
    currentAssignmentDetail = detail;
    document.getElementById("assignmentTitleDisplay").textContent = assignment.title || "Untitled assignment";
    document.getElementById("assignmentDeadlineDisplay").textContent = formatAssignmentDeadline(assignment.deadline);

    const tasks = Array.isArray(detail.tasks) ? detail.tasks : [];
    const parents = tasks.filter(task => task.parent_task_id == null);
    const subtasksByParent = new Map();
    tasks.filter(task => task.parent_task_id != null).forEach(task => {
        const key = String(task.parent_task_id);
        if (!subtasksByParent.has(key)) subtasksByParent.set(key, []);
        subtasksByParent.get(key).push(task);
    });
    const dependencyNames = new Map(parents.map(task => [String(task.id), []]));
    const taskTitles = new Map(parents.map(task => [String(task.id), task.title]));
    (Array.isArray(detail.dependencies) ? detail.dependencies : []).forEach(link => {
        dependencyNames.get(String(link.task_id))?.push(taskTitles.get(String(link.depends_on_task_id)) || `Task ${link.depends_on_task_id}`);
    });

    const taskGrid = document.getElementById("assignmentTaskGrid");
    const effort = parents.reduce((total, task) => total + (Number(task.estimated_hours) || 0), 0);
    document.getElementById("assignmentEffortDisplay").textContent = parents.length ? `${effort.toFixed(2).replace(/\.00$/, "")} Hours` : "Not generated";
    const hasPlan = parents.length > 0 || ["plan_generated", "plan_approved", "allocation_proposed", "allocation_approved", "schedule_active"].includes(assignment.stage);
    document.getElementById("assignmentPlanStatus").textContent = ["plan_approved", "allocation_proposed", "allocation_approved", "schedule_active"].includes(assignment.stage)
        ? "Approved plan"
        : hasPlan ? "Saved plan" : "No saved plan";
    renderAssignmentPlanActions(assignment, hasPlan);

    if (!parents.length) {
        taskGrid.innerHTML = '<p class="assignment-data-state">No saved task plan is available for this assignment yet.</p>';
    } else {
        taskGrid.innerHTML = parents.map((task, index) => {
            const children = subtasksByParent.get(String(task.id)) || [];
            const subtaskList = children.length
                ? `<ul>${children.map(child => `<li>${escapeGroupText(child.title)} — ${Number(child.estimated_hours) || 0} hours</li>`).join("")}</ul>`
                : "";
            const deps = dependencyNames.get(String(task.id)) || [];
            return `<article class="assignment-task">
                <div class="assignment-task-heading">
                    <span class="assignment-task-number">${String(index + 1).padStart(2, "0")}</span>
                    <h3>${escapeGroupText(task.title)}</h3>
                    <span class="assignment-task-estimate">${Number(task.estimated_hours) || 0} h</span>
                </div>
                ${children.length ? `<div class="assignment-subtask-section"><h4>Subtasks</h4>${subtaskList}</div>` : ""}
                <div class="assignment-task-dependencies"><span class="assignment-dependency-label">Depends on</span>
                    <div class="assignment-dependency-chips">${deps.length
                        ? deps.map(name => `<span class="assignment-dependency-chip">${escapeGroupText(name)}</span>`).join("")
                        : '<span class="assignment-dependency-chip">None</span>'}</div>
                </div>
            </article>`;
        }).join("");
    }

    const criteria = Array.isArray(assignment.grading_criteria) ? assignment.grading_criteria : [];
    const criteriaList = document.getElementById("assignmentCriteriaList");
    criteriaList.innerHTML = criteria.length
        ? criteria.map(item => `<div class="criteria-item"><span>${escapeGroupText(item.name)}</span><strong>${item.weight == null ? "Weight not specified" : `${escapeGroupText(item.weight)}%`}</strong></div>`).join("")
        : '<p class="assignment-data-state">No grading criteria have been saved for this assignment.</p>';

    const requirements = Array.isArray(assignment.requirements) ? assignment.requirements : [];
    const requirementsList = document.getElementById("assignmentRequirementsList");
    requirementsList.innerHTML = requirements.length
        ? `<ul>${requirements.map(item => `<li>${escapeGroupText(item)}</li>`).join("")}</ul>`
        : '<p class="assignment-data-state">No requirements have been saved for this assignment.</p>';

    navigateTo("assignmentScreen");
}

function renderAssignmentPlanActions(assignment, hasPlan) {
    const leader = Boolean(TaskSyncAuth?.isLeader);
    const stage = assignment?.stage;
    const canGenerate = leader && ["created", "plan_generated"].includes(stage);
    const canEdit = leader && stage === "plan_generated";
    const canApprove = leader && stage === "plan_generated";
    const generateButton = document.getElementById("generateAssignmentPlanButton");
    const reviewButton = document.getElementById("reviewAssignmentPlanButton");
    const approveButton = document.getElementById("approveAssignmentPlanButton");
    if (generateButton) {
        generateButton.hidden = !canGenerate;
        generateButton.classList.toggle("hidden", !canGenerate);
        generateButton.classList.toggle("secondary-btn", stage === "plan_generated");
        generateButton.classList.toggle("primary-btn", stage !== "plan_generated");
        generateButton.textContent = stage === "plan_generated" ? "Regenerate Task Plan" : "Generate Task Plan";
    }
    if (reviewButton) {
        reviewButton.classList.toggle("hidden", !canEdit);
    }
    if (approveButton) {
        approveButton.hidden = !canApprove;
        approveButton.classList.toggle("hidden", !canApprove);
    }
    const feedback = document.getElementById("assignmentPlanFeedback");
    if (feedback) {
        feedback.textContent = stage === "plan_approved"
            ? "This task plan has been approved."
            : hasPlan
                ? "Review the saved plan and approve it when your group is ready."
                : leader
                    ? "Generate a plan from the uploaded assignment PDF."
                    : "Only the team leader can generate, edit, or approve the task plan.";
    }
}

async function viewAssignmentDetails(assignmentId) {
    const numericId = Number(assignmentId);
    if (!Number.isSafeInteger(numericId) || numericId <= 0) {
        setAssignmentUploadStatus("The assignment ID is invalid.", true);
        return;
    }
    setAssignmentUploadStatus("Loading assignment details…");
    try {
        const detail = await TaskSyncAPI.get(`/assignments/${numericId}`);
        renderAssignmentDetails(detail);
        setAssignmentUploadStatus("");
    } catch (error) {
        setAssignmentUploadStatus(error.message || "Could not load assignment details.", true);
    }
}

async function uploadAssignment() {
    const file = document.getElementById("assignmentFile").files[0];
    const titleInput = document.getElementById("newAssignmentTitle");
    const title = titleInput?.value?.trim() || "";
    const deadline = document.getElementById("newAssignmentDeadline")?.value || "";
    const button = document.getElementById("continueAssignmentButton");
    const team = TaskSyncAuth?.team;

    if (!TaskSyncAuth?.isAuthenticated || !team?.id) {
        setAssignmentUploadStatus("Sign in to a team before creating an assignment.", true);
        return;
    }
    if (!TaskSyncAuth.isLeader) {
        setAssignmentUploadStatus("Only the team leader can create an assignment and upload its PDF.", true);
        return;
    }
    if (title.length < 2 || title.length > 180) {
        setAssignmentUploadStatus("Enter an assignment title between 2 and 180 characters.", true);
        titleInput?.focus();
        return;
    }
    if (!file || !isPdfFile(file)) {
        setAssignmentUploadStatus("Choose a PDF file before continuing.", true);
        return;
    }
    if (file.size > 10 * 1024 * 1024) {
        setAssignmentUploadStatus("PDF files must be 10 MB or smaller.", true);
        return;
    }

    if (button) button.disabled = true;
    try {
        if (!pendingAssignmentUpload) {
            setAssignmentUploadStatus("Creating assignment…");
            const body = { teamId: Number(team.id), title, pdfName: file.name };
            if (deadline) body.deadline = deadline;
            const created = await TaskSyncAPI.post("/assignments", body);
            const saved = created?.assignment;
            if (!saved || !Number.isSafeInteger(Number(saved.id)) || Number(saved.id) <= 0) {
                throw new Error("The server did not return the saved assignment ID.");
            }
            pendingAssignmentUpload = { id: Number(saved.id), assignment: saved };
        }

        setAssignmentUploadStatus(`Uploading PDF to assignment ${pendingAssignmentUpload.id}…`);
        const formData = new FormData();
        formData.append("pdf", file, file.name);
        const uploaded = await TaskSyncAPI.post(`/assignments/${pendingAssignmentUpload.id}/pdf`, formData);
        const uploadedId = Number(uploaded?.assignment?.id);
        if (uploadedId !== pendingAssignmentUpload.id) {
            throw new Error("The server response did not match the assignment being uploaded.");
        }

        const assignmentId = pendingAssignmentUpload.id;
        pendingAssignmentUpload = null;
        setAssignmentUploadStatus(`PDF uploaded successfully (${Number(uploaded.assignment.extractedTextLength) || 0} characters of text extracted).`);
        await loadTeamAssignments();
        try {
            const detail = await TaskSyncAPI.get(`/assignments/${assignmentId}`);
            renderAssignmentDetails(detail);
        } catch (detailError) {
            setAssignmentUploadStatus(`PDF uploaded successfully, but assignment details could not be refreshed: ${detailError.message || "request failed"}`, true);
        }
    } catch (error) {
        setAssignmentUploadStatus(error.message || "Assignment upload failed. Please try again.", true);
    } finally {
        if (button) button.disabled = !document.getElementById("assignmentFile").files[0];
    }
}

function planFromAssignmentDetail(detail) {
    const assignment = detail?.assignment;
    const tasks = Array.isArray(detail?.tasks) ? detail.tasks : [];
    const parents = tasks.filter(task => task.parent_task_id == null);
    const children = new Map();
    tasks.filter(task => task.parent_task_id != null).forEach(task => {
        const key = String(task.parent_task_id);
        if (!children.has(key)) children.set(key, []);
        children.get(key).push(task);
    });
    const dependsOn = new Map(parents.map(task => [String(task.id), []]));
    (Array.isArray(detail?.dependencies) ? detail.dependencies : []).forEach(link => {
        dependsOn.get(String(link.task_id))?.push(String(parents.find(task => String(task.id) === String(link.depends_on_task_id))?.code || ""));
    });
    return {
        deadline: assignment?.deadline ? String(assignment.deadline).slice(0, 10) : null,
        requirements: Array.isArray(assignment?.requirements) ? assignment.requirements : [],
        gradingCriteria: Array.isArray(assignment?.grading_criteria) ? assignment.grading_criteria : [],
        parentTasks: parents.map(task => ({
            code: task.code,
            title: task.title,
            dependsOn: dependsOn.get(String(task.id)) || [],
            subtasks: (children.get(String(task.id)) || []).map(child => ({
                title: child.title,
                estHours: Number(child.estimated_hours)
            }))
        }))
    };
}

function setPlanReviewFeedback(message, isError = false) {
    const feedback = document.getElementById("planReviewFeedback");
    if (!feedback) return;
    feedback.textContent = message;
    feedback.classList.toggle("is-error", isError);
    feedback.classList.toggle("is-success", Boolean(message) && !isError);
}

function setAssignmentPlanFeedback(message, isError = false) {
    const feedback = document.getElementById("assignmentPlanFeedback");
    if (!feedback) return;
    feedback.textContent = message;
    feedback.classList.toggle("is-error", isError);
    feedback.classList.toggle("is-success", Boolean(message) && !isError);
}

function renderPlanEditor(plan) {
    currentPlanData = JSON.parse(JSON.stringify(plan));
    const assignment = currentAssignmentDetail?.assignment;
    const info = document.getElementById("planReviewInfo");
    const editor = document.getElementById("planEditorFields");
    const taskGrid = document.getElementById("reviewTaskGrid");
    const editable = TaskSyncAuth?.isLeader && assignment?.stage === "plan_generated";
    const disabled = editable ? "" : " disabled";

    if (info) {
        const totalHours = plan.parentTasks.reduce((sum, parent) => sum + parent.subtasks.reduce((subtaskSum, subtask) => subtaskSum + Number(subtask.estHours || 0), 0), 0);
        info.innerHTML = `<p><strong>Assignment:</strong> ${escapeGroupText(assignment?.title || "Assignment")}</p>
            <p><strong>Total estimated effort:</strong> ${totalHours} hours</p>
            <p><strong>Status:</strong> ${escapeGroupText(assignment?.stage || "plan_generated")}</p>`;
    }

    if (editor) {
        const requirementText = plan.requirements.join("\n");
        editor.innerHTML = `<label for="reviewPlanDeadline">Deadline</label>
            <input id="reviewPlanDeadline" type="date" value="${escapeGroupText(plan.deadline || "")}"${disabled}>
            <label for="reviewPlanRequirements">Requirements (one per line)</label>
            <textarea id="reviewPlanRequirements" rows="4" maxlength="50049"${disabled}>${escapeGroupText(requirementText)}</textarea>
            <h3>Grading criteria</h3>
            <div class="review-criteria-grid">${plan.gradingCriteria.map((item, index) => `<div class="review-criterion" data-criterion-index="${index}">
                <label for="reviewCriterionName${index}">Criterion</label>
                <input id="reviewCriterionName${index}" data-criterion-name value="${escapeGroupText(item.name)}" maxlength="200"${disabled}>
                <label for="reviewCriterionWeight${index}">Weight (%)</label>
                <input id="reviewCriterionWeight${index}" data-criterion-weight type="number" min="0" max="100" step="any" value="${item.weight == null ? "" : escapeGroupText(item.weight)}"${disabled}>
            </div>`).join("") || '<p class="plan-review-feedback">No grading criteria were found in the brief.</p>'}</div>`;
    }

    if (taskGrid) {
        taskGrid.innerHTML = plan.parentTasks.map((parent, parentIndex) => `<article class="review-task" data-parent-index="${parentIndex}">
            <h4>${escapeGroupText(parent.code)} · Parent task</h4>
            <label for="reviewParentTitle${parentIndex}">Task title</label>
            <input id="reviewParentTitle${parentIndex}" data-parent-title value="${escapeGroupText(parent.title)}" maxlength="180"${disabled}>
            <label for="reviewParentDependencies${parentIndex}">Depends on (task codes, comma separated)</label>
            <input id="reviewParentDependencies${parentIndex}" data-parent-dependencies value="${escapeGroupText(parent.dependsOn.join(", "))}" placeholder="e.g. T1, T2"${disabled}>
            <p>Subtasks and estimates</p>
            <div class="review-subtasks">${parent.subtasks.map((subtask, subtaskIndex) => `<div class="review-subtask" data-subtask-index="${subtaskIndex}">
                <label for="reviewSubtaskTitle${parentIndex}_${subtaskIndex}">Subtask</label>
                <input id="reviewSubtaskTitle${parentIndex}_${subtaskIndex}" data-subtask-title value="${escapeGroupText(subtask.title)}" maxlength="180"${disabled}>
                <label for="reviewSubtaskHours${parentIndex}_${subtaskIndex}">Estimated hours</label>
                <input id="reviewSubtaskHours${parentIndex}_${subtaskIndex}" data-subtask-hours type="number" min="0.01" max="500" step="any" value="${escapeGroupText(subtask.estHours)}"${disabled}>
            </div>`).join("")}</div>
        </article>`).join("");
    }

    for (const id of ["saveAssignmentPlanButton", "approveReviewedPlanButton"]) {
        const button = document.getElementById(id);
        if (button) {
            button.hidden = !editable;
            button.classList.toggle("hidden", !editable);
        }
    }
}

function openPlanReview() {
    if (!currentAssignmentDetail?.assignment) {
        setAssignmentUploadStatus("Select an assignment before opening plan review.", true);
        navigateTo("uploadScreen");
        return;
    }
    if (!TaskSyncAuth?.isLeader) {
        document.getElementById("assignmentPlanFeedback").textContent = "Only the team leader can edit or approve the task plan.";
        return;
    }
    if (!Array.isArray(currentAssignmentDetail.tasks) || !currentAssignmentDetail.tasks.some(task => task.parent_task_id == null)) {
        setAssignmentPlanFeedback("Generate a plan before opening plan review.", true);
        return;
    }
    renderPlanEditor(planFromAssignmentDetail(currentAssignmentDetail));
    setPlanReviewFeedback("");
    navigateTo("planReviewScreen");
}

function backToAssignment() {
    navigateTo("assignmentScreen");
}

function collectEditedPlan() {
    if (!currentPlanData || !currentAssignmentDetail?.assignment) throw new Error("No saved plan is loaded for editing.");
    const deadline = document.getElementById("reviewPlanDeadline")?.value || null;
    const requirements = (document.getElementById("reviewPlanRequirements")?.value || "")
        .split(/\r?\n/).map(item => item.trim()).filter(Boolean);
    const gradingCriteria = Array.from(document.querySelectorAll("#planEditorFields .review-criterion"), row => {
        const name = row.querySelector("[data-criterion-name]")?.value.trim() || "";
        const weightText = row.querySelector("[data-criterion-weight]")?.value.trim() || "";
        return { name, ...(weightText ? { weight: Number(weightText) } : {}) };
    });
    const parentTasks = Array.from(document.querySelectorAll("#reviewTaskGrid .review-task"), (card, index) => {
        const original = currentPlanData.parentTasks[index];
        return {
            code: original.code,
            title: card.querySelector("[data-parent-title]")?.value.trim() || "",
            dependsOn: (card.querySelector("[data-parent-dependencies]")?.value || "").split(",").map(code => code.trim()).filter(Boolean),
            subtasks: Array.from(card.querySelectorAll(".review-subtask"), subtask => ({
                title: subtask.querySelector("[data-subtask-title]")?.value.trim() || "",
                estHours: Number(subtask.querySelector("[data-subtask-hours]")?.value)
            }))
        };
    });
    return { deadline, requirements, gradingCriteria, parentTasks };
}

async function refreshCurrentAssignment() {
    const id = Number(currentAssignmentDetail?.assignment?.id);
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("The assignment ID is unavailable. Reload the assignment and try again.");
    const detail = await TaskSyncAPI.get(`/assignments/${id}`);
    renderAssignmentDetails(detail);
    return detail;
}

async function savePlanToBackend(assignmentId, plan) {
    await TaskSyncAPI.post(`/assignments/${assignmentId}/plan`, plan);
    const currentDeadline = currentAssignmentDetail?.assignment?.deadline
        ? String(currentAssignmentDetail.assignment.deadline).slice(0, 10)
        : "";
    // Saving a plan fills a missing assignment deadline via COALESCE. PATCH is
    // needed only to replace an already saved deadline.
    if (currentDeadline && plan.deadline && plan.deadline !== currentDeadline) {
        try {
            await TaskSyncAPI.patch(`/assignments/${assignmentId}`, { deadline: plan.deadline });
        } catch (error) {
            throw new Error(`Plan changes were saved, but the assignment deadline could not be updated: ${error.message || "request failed"}`);
        }
    }
}

async function generateAssignmentPlan() {
    const assignment = currentAssignmentDetail?.assignment;
    if (!assignment?.id) {
        setAssignmentUploadStatus("Select a saved assignment before generating its plan.", true);
        navigateTo("uploadScreen");
        return;
    }
    if (!TaskSyncAuth?.isLeader) {
        setAssignmentPlanFeedback("Only the team leader can generate the task plan.", true);
        return;
    }
    const button = document.getElementById("generateAssignmentPlanButton");
    if (button) button.disabled = true;
    setAssignmentPlanFeedback("Generating and saving the task plan from the uploaded brief…");
    try {
        const result = await TaskSyncAPI.post(`/assignments/${Number(assignment.id)}/plan/generate`);
        if (!result?.plan || !Array.isArray(result.plan.parentTasks)) throw new Error("The server returned an invalid generated plan response.");
        try {
            await refreshCurrentAssignment();
            setAssignmentPlanFeedback("Task plan generated and saved. Review it before approval.");
        } catch (refreshError) {
            setAssignmentPlanFeedback(`Task plan was generated and saved, but details could not be refreshed: ${refreshError.message || "request failed"}`, true);
        }
    } catch (error) {
        setAssignmentPlanFeedback(error.message || "Task plan generation failed.", true);
    } finally {
        if (button) button.disabled = false;
    }
}

async function savePlan() {
    if (!TaskSyncAuth?.isLeader) {
        setPlanReviewFeedback("Only the team leader can save plan changes.", true);
        return;
    }
    const assignmentId = Number(currentAssignmentDetail?.assignment?.id);
    if (!Number.isSafeInteger(assignmentId) || assignmentId <= 0) {
        setPlanReviewFeedback("The assignment ID is unavailable. Reload the assignment and try again.", true);
        return;
    }
    const button = document.getElementById("saveAssignmentPlanButton");
    if (button) button.disabled = true;
    setPlanReviewFeedback("Saving plan changes…");
    try {
        const plan = collectEditedPlan();
        await savePlanToBackend(assignmentId, plan);
        try {
            await refreshCurrentAssignment();
            setAssignmentPlanFeedback("Plan changes saved successfully.");
            setPlanReviewFeedback("Plan changes saved successfully.");
        } catch (refreshError) {
            setPlanReviewFeedback(`Plan changes were saved, but details could not be refreshed: ${refreshError.message || "request failed"}`, true);
        }
    } catch (error) {
        setPlanReviewFeedback(error.message || "Could not save plan changes.", true);
    } finally {
        if (button) button.disabled = false;
    }
}

async function approveAssignmentPlan() {
    if (!TaskSyncAuth?.isLeader) {
        setAssignmentPlanFeedback("Only the team leader can approve the task plan.", true);
        return;
    }
    const assignmentId = Number(currentAssignmentDetail?.assignment?.id);
    if (!Number.isSafeInteger(assignmentId) || assignmentId <= 0) {
        setAssignmentPlanFeedback("The assignment ID is unavailable. Reload the assignment and try again.", true);
        return;
    }
    const button = document.getElementById("approveAssignmentPlanButton");
    if (button) button.disabled = true;
    setAssignmentPlanFeedback("Approving the saved plan…");
    try {
        const result = await TaskSyncAPI.post(`/assignments/${assignmentId}/plan/approve`);
        currentAssignmentDetail.assignment.stage = result?.stage || "plan_approved";
        try {
            await refreshCurrentAssignment();
            setAssignmentPlanFeedback(result?.message || "Plan approved.");
        } catch (refreshError) {
            renderAssignmentDetails(currentAssignmentDetail);
            setAssignmentPlanFeedback(`Plan approved, but details could not be refreshed: ${refreshError.message || "request failed"}`, true);
        }
    } catch (error) {
        setAssignmentPlanFeedback(error.message || "Could not approve the task plan.", true);
    } finally {
        if (button) button.disabled = false;
    }
}

async function approvePlan() {
    if (!TaskSyncAuth?.isLeader) {
        setPlanReviewFeedback("Only the team leader can approve the task plan.", true);
        return;
    }
    const saveButton = document.getElementById("saveAssignmentPlanButton");
    const approveButton = document.getElementById("approveReviewedPlanButton");
    if (saveButton) saveButton.disabled = true;
    if (approveButton) approveButton.disabled = true;
    setPlanReviewFeedback("Saving your edits before approval…");
    let planSaved = false;
    try {
        const assignmentId = Number(currentAssignmentDetail?.assignment?.id);
        const plan = collectEditedPlan();
        await savePlanToBackend(assignmentId, plan);
        planSaved = true;
        const result = await TaskSyncAPI.post(`/assignments/${assignmentId}/plan/approve`);
        currentAssignmentDetail.assignment.stage = result?.stage || "plan_approved";
        try {
            const detail = await TaskSyncAPI.get(`/assignments/${assignmentId}`);
            renderAssignmentDetails(detail);
            setAssignmentPlanFeedback("Plan changes saved and approved.");
        } catch (refreshError) {
            renderAssignmentDetails(currentAssignmentDetail);
            setAssignmentPlanFeedback(`Plan approved, but details could not be refreshed: ${refreshError.message || "request failed"}`, true);
        }
    } catch (error) {
        const message = planSaved
            ? `Plan changes were saved, but approval failed: ${error.message || "request failed"}`
            : error.message || "Could not save and approve the plan.";
        setPlanReviewFeedback(message, true);
    } finally {
        if (saveButton) saveButton.disabled = false;
        if (approveButton) approveButton.disabled = false;
    }
}

async function saveMemberAvailability() {
    const hours = Number(document.getElementById("weeklyHours").value);
    if (!Number.isInteger(hours) || hours < 1 || hours > 168) {
        setAvailabilityFeedback("Please enter a whole number of hours from 1 to 168.", true, "memberAvailabilityFeedback");
        return;
    }

    const teamId = TaskSyncAuth?.team?.id;
    if (!TaskSyncAuth?.isAuthenticated || teamId == null) {
        setAvailabilityFeedback("Your team session is missing. Please rejoin your group.", true, "memberAvailabilityFeedback");
        return;
    }
    const button = document.querySelector("#memberAvailabilityScreen button.primary-btn");
    if (button) button.disabled = true;
    setAvailabilityFeedback("Saving your weekly capacity…", false, "memberAvailabilityFeedback");
    try {
        const result = await TaskSyncAPI.put(
            `/teams/${encodeURIComponent(teamId)}/availability`,
            { weeklyCapacityHours: hours }
        );
        setAvailabilityFeedback(
            `${result?.message || "Availability saved"}: ${Number(result?.weeklyCapacityHours ?? hours)} hours/week. The optional note is not saved.`,
            false,
            "memberAvailabilityFeedback"
        );
        void loadDashboardTeamData(teamId, TaskSyncAuth.user?.id, TaskSyncAuth.team);
    } catch (error) {
        setAvailabilityFeedback(error.message || "Could not save availability. Please try again.", true, "memberAvailabilityFeedback");
    } finally {
        if (button) button.disabled = false;
    }
}

let currentAllocationReview = null;

function readTaskSyncJSON(key, fallback = null) {
    try {
        const value = localStorage.getItem(key);
        return value === null ? fallback : JSON.parse(value);
    } catch (error) {
        console.warn(`Ignoring invalid TaskSync data in ${key}.`, error);
        return fallback;
    }
}

function escapeAllocationText(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
    })[character]);
}

function formatCapacity(hours) {
    const value = Number(hours);
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function getApprovedTaskAllocation() {
    const groupCode = readTaskSyncJSON("taskSyncGroup", null)?.code;
    return [
        readTaskSyncJSON("taskSyncApprovedAllocation", null),
        readTaskSyncJSON("taskSyncAllocation", null)
    ].find(allocation => allocation?.status === "Approved"
        && Array.isArray(allocation.assignments)
        && (!allocation.groupCode || !groupCode || allocation.groupCode === groupCode)) || null;
}

async function openMemberAvailability() {
    navigateTo("memberAvailabilityScreen");
    const hoursInput = document.getElementById("weeklyHours");
    if (hoursInput) hoursInput.value = "";
    setAvailabilityFeedback("Loading your saved weekly capacity…", false, "memberAvailabilityFeedback");
    try {
        const members = await fetchTeamMembers(TaskSyncAuth?.team?.id);
        const currentMember = members.find(member => String(member.id) === String(TaskSyncAuth?.user?.id));
        if (hoursInput && currentMember?.availability_set_at && currentMember.weekly_capacity_hours != null) {
            hoursInput.value = String(currentMember.weekly_capacity_hours);
        }
        setAvailabilityFeedback(
            currentMember?.availability_set_at
                ? `Saved on the server: ${memberAvailabilityLabel(currentMember)}.`
                : "No weekly capacity has been saved for your account yet.",
            false,
            "memberAvailabilityFeedback"
        );
    } catch (error) {
        setAvailabilityFeedback(error.message || "Could not load your saved availability.", true, "memberAvailabilityFeedback");
    }
}

function backToAllocation() {
    openAllocation();
}

function getAllocationMetrics() {
    const state = currentAllocationReview;
    const workloads = new Map(state.members.map(member => [member.id, 0]));
    state.assignments.forEach(assignment => {
        if (assignment.memberId && workloads.has(assignment.memberId)) {
            workloads.set(assignment.memberId, workloads.get(assignment.memberId) + assignment.hours);
        }
    });
    return state.members.map(member => {
        const assignedHours = workloads.get(member.id) || 0;
        const remaining = member.capacityHours === null
            ? null
            : member.capacityHours - member.existingWorkload - assignedHours;
        let status = "Available";
        if (member.pending) status = "Pending Availability";
        else if (member.capacityUnknown) status = "Deadline Required";
        else if (member.capacityHours <= member.existingWorkload || remaining < 0) status = "Insufficient Availability";
        else if (remaining <= Math.max(1, member.capacityHours * 0.2)) status = "Limited Capacity";
        return { ...member, assignedHours, remaining, status };
    });
}

function getAllocationIssues(metrics = getAllocationMetrics()) {
    const state = currentAllocationReview;
    const issues = [];
    const unassigned = state.assignments.filter(assignment => !assignment.memberId);
    const assignedPending = state.assignments.filter(assignment => {
        const member = state.members.find(item => item.id === assignment.memberId);
        return member?.pending;
    });
    const overloaded = metrics.filter(member => !member.pending && member.remaining < -0.01);
    const totalTaskHours = state.tasks.reduce((sum, task) => sum + task.hours, 0);
    const knownCapacity = metrics.reduce((sum, member) => sum + (member.capacityHours === null ? 0 : Math.max(0, member.capacityHours - member.existingWorkload)), 0);
    if (!state.members.length) issues.push("No group members are available in the saved roster. Add members and submit availability before allocating tasks.");
    if (state.deadlineDays === null) issues.push("Set the assignment deadline to calculate capacity and generate a safe allocation.");
    if (state.deadlineDays === 0) issues.push("The assignment deadline has passed. Set a future deadline before approving this allocation.");
    if (!state.planApproved) issues.push("Approve the assignment task plan before approving this allocation.");
    if (unassigned.length) issues.push(`${unassigned.length} task${unassigned.length === 1 ? " is" : "s are"} unassigned because no member has enough remaining capacity.`);
    if (assignedPending.length) issues.push(`${assignedPending.length} task${assignedPending.length === 1 ? " is" : "s are"} assigned to members with pending availability.`);
    if (overloaded.length) issues.push(`${overloaded.map(member => member.name).join(", ")} exceed${overloaded.length === 1 ? "s" : ""} their estimated capacity.`);
    if (state.deadlineDays !== null && state.deadlineDays > 0 && totalTaskHours > knownCapacity + 0.01) issues.push(`Group capacity is insufficient: ${formatCapacity(totalTaskHours)} task hours vs ${formatCapacity(knownCapacity)} available hours until the deadline.`);
    return { issues, unassigned, assignedPending, overloaded, totalTaskHours, knownCapacity };
}

function renderAllocationReview() {
    if (!currentAllocationReview) return;
    const state = currentAllocationReview;
    const metrics = getAllocationMetrics();
    const issueState = getAllocationIssues(metrics);
    const memberGrid = document.getElementById("memberAvailabilityGrid");
    const taskGrid = document.getElementById("allocationTaskGrid");
    const workloadGrid = document.getElementById("allocationWorkloadGrid");
    const summary = document.getElementById("allocationAvailabilitySummary");
    const deadlineNote = document.getElementById("allocationDeadlineNote");
    const warning = document.getElementById("allocationCapacityWarning");
    const message = document.getElementById("allocationApprovalMessage");
    const approveButton = document.getElementById("approveAllocationButton");
    const deadlineInput = document.getElementById("allocationDeadline");

    if (!memberGrid || !taskGrid || !workloadGrid || !approveButton) return;
    if (deadlineInput) deadlineInput.value = localStorage.getItem("taskSyncDeadline") || localStorage.getItem("taskSyncAssignmentDeadline") || readTaskSyncJSON("taskSyncSchedule", {})?.deadline || "";
    if (deadlineInput) {
        const today = new Date();
        today.setMinutes(today.getMinutes() - today.getTimezoneOffset());
        deadlineInput.min = today.toISOString().slice(0, 10);
    }
    if (deadlineNote) deadlineNote.textContent = state.deadlineDays === null
        ? "Set an assignment deadline to calculate capacity accurately"
        : state.deadlineDays === 0
            ? "The assignment deadline has passed"
            : `Capacity estimated across ${state.deadlineDays} remaining day${state.deadlineDays === 1 ? "" : "s"}`;
    const pendingCount = metrics.filter(member => member.pending).length;
    summary.textContent = state.deadlineDays === null ? "Deadline required" : pendingCount ? `${pendingCount} pending availability` : `${metrics.length} member${metrics.length === 1 ? "" : "s"} listed`;
    summary.className = `allocation-summary-badge ${state.deadlineDays === null || pendingCount ? "allocation-pending-badge" : "allocation-ready-badge"}`;

    memberGrid.innerHTML = metrics.map(member => {
        const statusClass = member.status === "Available" ? "member-status-available"
            : member.status === "Limited Capacity" ? "member-status-limited"
                : member.status === "Pending Availability" || member.status === "Deadline Required" ? "member-status-pending" : "member-status-insufficient";
        const availability = member.pending ? "Not submitted" : `${formatCapacity(member.hoursPerWeek)} h / week`;
        const capacityText = member.pending ? "availability pending" : member.capacityHours === null ? "set deadline to calculate" : `${formatCapacity(member.capacityHours)} h to deadline`;
        return `<article class="member-availability-card ${member.pending ? "pending-member-card" : ""}">
            <span class="member-initial">${escapeAllocationText(member.name.split(/\s+/).map(part => part[0]).join("").slice(0, 2).toUpperCase())}</span>
            <div class="member-availability-details"><h4>${escapeAllocationText(member.name)}</h4><p>${availability} <span>· ${escapeAllocationText(capacityText)}</span></p></div>
            <span class="availability-badge ${statusClass}">${escapeAllocationText(member.status)}</span>
            ${member.pending && String(member.id) === String(TaskSyncAuth?.user?.id) ? `<button class="member-availability-link" type="button" onclick="openMemberAvailability()">Set my availability</button>` : ""}
        </article>`;
    }).join("");
    if (!metrics.length) {
        memberGrid.innerHTML = `<p class="allocation-empty-state">No group member records are saved in this browser yet. Members need to join this group and submit weekly availability before tasks can be allocated.</p>`;
    }

    taskGrid.innerHTML = state.tasks.map((task, index) => {
        const assignment = state.assignments[index];
        const options = state.members.map(member => `<option value="${escapeAllocationText(member.id)}" ${assignment.memberId === member.id ? "selected" : ""}>${escapeAllocationText(member.name)}${member.pending ? " · pending" : member.capacityUnknown ? " · deadline needed" : ""}</option>`).join("");
        const subtasks = task.subtasks.length ? `<ul>${task.subtasks.map(subtask => `<li>${escapeAllocationText(subtask)}</li>`).join("")}</ul>` : "";
        return `<article class="allocation-task-card" data-task-index="${index}">
            <div class="allocation-task-title"><span class="allocation-task-number">${String(index + 1).padStart(2, "0")}</span><h4>${escapeAllocationText(task.name)}</h4><span class="allocation-hours">${formatCapacity(task.hours)} h</span></div>
            ${task.description ? `<p class="allocation-task-description">${escapeAllocationText(task.description)}</p>` : ""}
            ${subtasks}
            <p class="allocation-dependency"><strong>Depends on:</strong> ${escapeAllocationText(task.dependency || "None")}</p>
            <div class="allocation-assignment-control"><label for="allocation${index + 1}">Assigned member</label><select id="allocation${index + 1}" onchange="updateAllocation(${index}, this.value)"><option value="" ${assignment.memberId ? "" : "selected"}>Unassigned</option>${options}</select></div>
            <p class="allocation-explanation">${escapeAllocationText(assignment.explanation || "No member currently has enough remaining capacity for this task.")}</p>
        </article>`;
    }).join("");

    workloadGrid.innerHTML = metrics.map(member => `<article class="allocation-workload-card">
        <div class="allocation-workload-heading"><strong>${escapeAllocationText(member.name)}</strong><span class="workload-status ${member.status === "Available" ? "member-status-available" : member.status === "Limited Capacity" ? "member-status-limited" : member.status === "Pending Availability" || member.status === "Deadline Required" ? "member-status-pending" : "member-status-insufficient"}">${escapeAllocationText(member.status)}</span></div>
        <div class="allocation-workload-metrics"><span>Capacity<strong>${member.capacityHours === null ? "—" : `${formatCapacity(member.capacityHours)} h`}</strong></span><span>Existing<strong>${formatCapacity(member.existingWorkload)} h</strong></span><span>Tasks<strong>${formatCapacity(member.assignedHours)} h</strong></span><span>Remaining<strong class="${member.remaining !== null && member.remaining < 0 ? "capacity-over" : ""}">${member.remaining === null ? "—" : `${formatCapacity(member.remaining)} h`}</strong></span></div>
    </article>`).join("");

    if (warning) {
        warning.hidden = !issueState.issues.length && !pendingCount;
        warning.className = `allocation-capacity-warning ${issueState.issues.length ? "warning-error" : "warning-info"}`;
        const messages = [...issueState.issues];
        if (!issueState.issues.length && pendingCount) messages.push(`${pendingCount} member${pendingCount === 1 ? " has" : "s have"} pending availability and will not receive tasks until capacity is submitted.`);
        warning.innerHTML = `${escapeAllocationText(messages.join(" "))}${!state.planApproved ? ` <button class="allocation-warning-action" type="button" onclick="openPlanReview()">Review task plan</button>` : ""}`;
    }
    const canApprove = state.deadlineDays !== null && state.deadlineDays > 0 && state.planApproved && !issueState.unassigned.length && !issueState.assignedPending.length && !issueState.overloaded.length
        && state.tasks.length > 0 && state.tasks.every(task => task.hours > 0);
    approveButton.disabled = !canApprove;
    message.textContent = canApprove
        ? "All tasks fit within member capacity. Review and approve to send assignments to the Project Schedule."
        : issueState.issues[0] || "Complete the task plan and resolve capacity warnings before approval.";
    message.className = `allocation-approval-message ${canApprove ? "approval-ready-message" : ""}`;
}

function updateAllocation(taskIndex, memberId) {
    if (!currentAllocationReview?.assignments[taskIndex]) return;
    const assignment = currentAllocationReview.assignments[taskIndex];
    assignment.memberId = memberId || "";
    const member = currentAllocationReview.members.find(item => item.id === memberId);
    if (member) {
        const metrics = getAllocationMetrics();
        const current = metrics.find(item => item.id === member.id);
        assignment.explanation = member.pending
            ? "Manual assignment selected, but this member has not submitted availability."
            : member.capacityUnknown
                ? "Set the assignment deadline before this member's capacity can be calculated."
            : current?.remaining < 0
                ? "Manual assignment exceeds this member's estimated remaining capacity. Reassign work to clear the warning."
                : "Manually assigned by the group leader. Workload and remaining capacity have been recalculated.";
    } else {
        assignment.explanation = "No member currently has enough remaining capacity for this task.";
    }
    renderAllocationReview();
    document.getElementById(`allocation${taskIndex + 1}`)?.focus();
}

function refreshAllocationAvailability() {
    if (currentAllocationReview) renderAllocationReview();
    else openAllocation();
}

function approveAllocation() {
    if (!currentAllocationReview) openAllocation();
    const metrics = getAllocationMetrics();
    const issueState = getAllocationIssues(metrics);
    if (currentAllocationReview.deadlineDays === null || currentAllocationReview.deadlineDays <= 0) {
        alert("Set a valid future assignment deadline before approving this allocation.");
        return;
    }
    if (!currentAllocationReview.planApproved) {
        alert("Approve the assignment task plan before approving this allocation.");
        return;
    }
    if (issueState.unassigned.length || issueState.assignedPending.length || issueState.overloaded.length || currentAllocationReview.tasks.some(task => task.hours <= 0)) {
        renderAllocationReview();
        alert(issueState.issues.join(" ") || "Assign every task and enter a valid estimate for each task before approval.");
        return;
    }
    const confirmation = window.confirm("Approve these task assignments and use them in the Project Schedule?");
    if (!confirmation) return;

    const allocation = {
        status: "Approved",
        approvedAt: new Date().toISOString(),
        groupCode: readTaskSyncJSON("taskSyncGroup", null)?.code || "",
        deadline: localStorage.getItem("taskSyncDeadline") || "",
        deadlineDays: currentAllocationReview.deadlineDays,
        tasks: currentAllocationReview.tasks,
        members: metrics.map(member => ({
            id: member.id,
            name: member.name,
            hoursPerWeek: member.hoursPerWeek,
            capacityHours: member.capacityHours,
            existingWorkload: member.existingWorkload,
            allocatedHours: member.assignedHours,
            remainingCapacity: member.remaining
        })),
        assignments: currentAllocationReview.assignments.map((assignment, index) => {
            const member = currentAllocationReview.members.find(item => item.id === assignment.memberId);
            return {
                ...assignment,
                taskName: currentAllocationReview.tasks[index].name,
                hours: currentAllocationReview.tasks[index].hours,
                memberName: member?.name || "",
                subtasks: currentAllocationReview.tasks[index].subtasks,
                dependency: currentAllocationReview.tasks[index].dependency
            };
        })
    };
    localStorage.setItem("taskSyncAllocation", JSON.stringify(allocation));
    localStorage.setItem("taskSyncApprovedAllocation", JSON.stringify(allocation));
    localStorage.setItem("taskSyncAllocationStatus", "Approved");
    alert("Task allocation approved successfully.");
    openSchedule();
}

function setAllocationFeedback(message, isError = false) {
    const feedback = document.getElementById("allocationFeedback");
    if (!feedback) return;
    feedback.textContent = message;
    feedback.hidden = !message;
    feedback.classList.toggle("is-error", isError);
    feedback.setAttribute("role", isError ? "alert" : "status");
}

function allocationCanBeChanged() {
    return Boolean(TaskSyncAuth?.isLeader
        && currentAllocationReview?.assignment
        && ["plan_approved", "allocation_proposed"].includes(currentAllocationReview.assignment.stage));
}

function allocationCanBeGenerated() {
    return allocationCanBeChanged();
}

async function openAllocation() {
    navigateTo("allocationScreen");
    currentAllocationReview = null;
    const selector = document.getElementById("allocationAssignmentSelect");
    const memberGrid = document.getElementById("memberAvailabilityGrid");
    const taskGrid = document.getElementById("allocationTaskGrid");
    const workloadGrid = document.getElementById("allocationWorkloadGrid");
    if (selector) selector.innerHTML = '<option value="">Loading assignments…</option>';
    if (memberGrid) memberGrid.innerHTML = '<p class="allocation-empty-state">Loading team availability…</p>';
    if (taskGrid) taskGrid.innerHTML = '<p class="allocation-empty-state">Loading saved assignments…</p>';
    if (workloadGrid) workloadGrid.innerHTML = '<p class="allocation-empty-state">Loading workload…</p>';
    setAllocationFeedback("Loading team assignments…");

    const teamId = TaskSyncAuth?.team?.id;
    if (!TaskSyncAuth?.isAuthenticated || teamId == null) {
        setAllocationFeedback("Sign in to view team allocations.", true);
        if (selector) selector.innerHTML = '<option value="">Sign in required</option>';
        return;
    }

    try {
        const result = await TaskSyncAPI.get(`/assignments/team/${encodeURIComponent(teamId)}`);
        const assignments = Array.isArray(result?.assignments) ? result.assignments : [];
        currentAllocationReview = { assignmentOptions: assignments };
        if (selector) {
            selector.innerHTML = assignments.length
                ? `<option value="">Choose an assignment</option>${assignments.map(item => `<option value="${escapeAllocationText(item.id)}">${escapeAllocationText(item.title || `Assignment ${item.id}`)} · ${escapeAllocationText(item.stage || "created")}</option>`).join("")}`
                : '<option value="">No assignments available</option>';
        }
        if (!assignments.length) {
            if (memberGrid) memberGrid.innerHTML = '<p class="allocation-empty-state">No team assignments have been created yet.</p>';
            if (taskGrid) taskGrid.innerHTML = '<p class="allocation-empty-state">Create an assignment and approve its task plan before generating allocation.</p>';
            if (workloadGrid) workloadGrid.innerHTML = '<p class="allocation-empty-state">No saved workload is available.</p>';
            setAllocationFeedback("");
            return;
        }

        const requestedId = Number(currentAssignmentDetail?.assignment?.id)
            || Number(localStorage.getItem("taskSyncSelectedAllocationAssignmentId"));
        const requested = assignments.find(item => Number(item.id) === requestedId);
        if (requested && selector) selector.value = String(requested.id);
        else if (assignments.length === 1 && selector) selector.value = String(assignments[0].id);
        else {
            setAllocationFeedback("Choose an assignment to load its saved proposal and workload.");
            if (memberGrid) memberGrid.innerHTML = '<p class="allocation-empty-state">Select an assignment to view member availability.</p>';
            if (taskGrid) taskGrid.innerHTML = '<p class="allocation-empty-state">Select an assignment to view or generate its allocation.</p>';
            if (workloadGrid) workloadGrid.innerHTML = '<p class="allocation-empty-state">Select an assignment to view saved workload.</p>';
            return;
        }
        await selectAllocationAssignment(selector.value);
    } catch (error) {
        if (selector) selector.innerHTML = '<option value="">Could not load assignments</option>';
        if (memberGrid) memberGrid.innerHTML = '<p class="allocation-empty-state">Team availability could not be loaded.</p>';
        if (taskGrid) taskGrid.innerHTML = '<p class="allocation-empty-state">Allocation data could not be loaded.</p>';
        if (workloadGrid) workloadGrid.innerHTML = '<p class="allocation-empty-state">Workload data could not be loaded.</p>';
        setAllocationFeedback(error.message || "Could not load team assignments.", true);
    }
}

async function selectAllocationAssignment(value) {
    const assignmentId = Number(value);
    if (!Number.isSafeInteger(assignmentId) || assignmentId <= 0) return;
    const option = currentAllocationReview?.assignmentOptions?.find(item => Number(item.id) === assignmentId);
    if (!option) {
        setAllocationFeedback("Choose an assignment returned by the server.", true);
        return;
    }
    try { localStorage.setItem("taskSyncSelectedAllocationAssignmentId", String(assignmentId)); } catch (error) { /* selection is optional */ }
    setAllocationFeedback("Loading saved allocation and workload…");
    const taskGrid = document.getElementById("allocationTaskGrid");
    const workloadGrid = document.getElementById("allocationWorkloadGrid");
    if (taskGrid) taskGrid.innerHTML = '<p class="allocation-empty-state">Loading task allocation…</p>';
    if (workloadGrid) workloadGrid.innerHTML = '<p class="allocation-empty-state">Loading workload…</p>';

    try {
        await loadAllocationAssignment(assignmentId);
        setAllocationFeedback("");
    } catch (error) {
        setAllocationFeedback(error.message || "Could not load this assignment's allocation.", true);
        if (taskGrid) taskGrid.innerHTML = '<p class="allocation-empty-state">Allocation data could not be loaded.</p>';
        if (workloadGrid) workloadGrid.innerHTML = '<p class="allocation-empty-state">Workload data could not be loaded.</p>';
    }
}

async function loadAllocationAssignment(assignmentId) {
    const teamId = TaskSyncAuth?.team?.id;
    const [detail, allocation, workloadResult, members] = await Promise.all([
        TaskSyncAPI.get(`/assignments/${encodeURIComponent(assignmentId)}`),
        TaskSyncAPI.get(`/allocation/assignments/${encodeURIComponent(assignmentId)}`),
        TaskSyncAPI.get(`/tasks/assignment/${encodeURIComponent(assignmentId)}/workload`),
        fetchTeamMembers(teamId)
    ]);
    if (!detail?.assignment || Number(detail.assignment.id) !== assignmentId) {
        throw new Error("The server returned details for a different assignment.");
    }
    const parentTasks = (Array.isArray(detail.tasks) ? detail.tasks : []).filter(task => task.parent_task_id == null);
    const children = new Map();
    (Array.isArray(detail.tasks) ? detail.tasks : []).filter(task => task.parent_task_id != null).forEach(task => {
        const key = String(task.parent_task_id);
        if (!children.has(key)) children.set(key, []);
        children.get(key).push(task);
    });
    const dependencyNames = new Map(parentTasks.map(task => [String(task.id), []]));
    const titles = new Map(parentTasks.map(task => [String(task.id), task.title]));
    (Array.isArray(detail.dependencies) ? detail.dependencies : []).forEach(link => {
        dependencyNames.get(String(link.task_id))?.push(titles.get(String(link.depends_on_task_id)) || `Task ${link.depends_on_task_id}`);
    });
    const savedAssignments = Array.isArray(allocation?.assignments) ? allocation.assignments : [];
    const savedByTask = new Map(savedAssignments.map(item => [String(item.taskId), item]));
    const tasks = parentTasks.map(task => {
        const childTasks = children.get(String(task.id)) || [];
        const saved = savedByTask.get(String(task.id));
        const estimated = Number(task.estimated_hours) || childTasks.reduce((sum, child) => sum + (Number(child.estimated_hours) || 0), 0);
        return {
            id: Number(task.id),
            code: task.code || "",
            title: task.title || `Task ${task.id}`,
            hours: Number(saved?.estHours ?? estimated) || 0,
            subtasks: childTasks.map(child => child.title),
            dependencies: dependencyNames.get(String(task.id)) || [],
            assignment: saved || null
        };
    });
    currentAllocationReview = {
        assignmentOptions: currentAllocationReview?.assignmentOptions || [],
        assignmentId,
        assignment: detail.assignment,
        tasks,
        members,
        assignments: tasks.map(task => ({
            taskId: task.id,
            memberId: task.assignment?.memberId == null ? "" : String(task.assignment.memberId),
            memberName: task.assignment?.memberName || "",
            estHours: task.hours,
            explanation: task.assignment?.explanation || "Not assigned yet.",
            approved: Boolean(task.assignment?.approved)
        })),
        allocation: allocation || { stage: detail.assignment.stage, assignments: [], summary: [], warnings: [] },
        workload: Array.isArray(workloadResult?.workload) ? workloadResult.workload : []
    };
    currentAssignmentDetail = detail;
    renderAllocationReview();
}

async function generateAllocation() {
    const state = currentAllocationReview;
    if (!TaskSyncAuth?.isLeader) {
        setAllocationFeedback("Only the team leader can generate an allocation.", true);
        return;
    }
    if (!state?.assignmentId || !allocationCanBeGenerated()) {
        setAllocationFeedback("Approve the task plan before generating or replacing an allocation.", true);
        return;
    }
    const button = document.getElementById("generateAllocationButton");
    if (button) button.disabled = true;
    setAllocationFeedback("Generating an allocation from saved tasks and availability…");
    try {
        const result = await TaskSyncAPI.post(`/allocation/assignments/${state.assignmentId}/generate`);
        state.allocation = result;
        state.assignments = (Array.isArray(result?.assignments) ? result.assignments : []).map(item => ({
            taskId: Number(item.taskId), memberId: String(item.memberId), memberName: item.memberName,
            estHours: Number(item.estHours) || 0, explanation: item.explanation || "", approved: false
        }));
        renderAllocationReview();
        try {
            await loadAllocationAssignment(state.assignmentId);
            setAllocationFeedback("Allocation proposal generated and loaded from the server.");
        } catch (refreshError) {
            renderAllocationReview();
            setAllocationFeedback(`Allocation was generated, but saved details could not be refreshed: ${refreshError.message || "request failed"}`, true);
        }
    } catch (error) {
        const missing = Array.isArray(error.payload?.missing) && error.payload.missing.length
            ? ` Missing availability: ${error.payload.missing.join(", ")}.`
            : "";
        setAllocationFeedback(`${error.message || "Could not generate an allocation."}${missing}`, true);
    } finally {
        if (button) button.disabled = !allocationCanBeGenerated();
    }
}

function refreshAllocationAvailability() {
    const id = currentAllocationReview?.assignmentId;
    if (id) void selectAllocationAssignment(String(id));
    else void openAllocation();
}

function renderAllocationReview() {
    const state = currentAllocationReview;
    if (!state?.assignment) return;
    const memberGrid = document.getElementById("memberAvailabilityGrid");
    const taskGrid = document.getElementById("allocationTaskGrid");
    const workloadGrid = document.getElementById("allocationWorkloadGrid");
    const summary = document.getElementById("allocationAvailabilitySummary");
    const deadlineNote = document.getElementById("allocationDeadlineNote");
    const warning = document.getElementById("allocationCapacityWarning");
    const message = document.getElementById("allocationApprovalMessage");
    const approveButton = document.getElementById("approveAllocationButton");
    const deadlineInput = document.getElementById("allocationDeadline");
    const generateButton = document.getElementById("generateAllocationButton");
    const stageDescription = document.getElementById("allocationStageDescription");
    if (!memberGrid || !taskGrid || !workloadGrid || !approveButton) return;

    const stage = state.assignment.stage || state.allocation?.stage || "created";
    const members = state.members || [];
    const workloadByUser = new Map(state.workload.map(item => [String(item.user_id), item]));
    const isLeader = Boolean(TaskSyncAuth?.isLeader);
    const canChange = allocationCanBeChanged();
    const canGenerate = allocationCanBeGenerated();
    const deadline = state.assignment.deadline ? String(state.assignment.deadline).slice(0, 10) : "";
    if (deadlineInput) deadlineInput.value = deadline;
    if (deadlineNote) deadlineNote.textContent = deadline ? `Capacity is calculated through ${formatAssignmentDeadline(deadline)}.` : "This assignment has no saved deadline.";
    if (summary) {
        const withAvailability = members.filter(member => member.availability_set_at && member.weekly_capacity_hours != null).length;
        summary.textContent = `${withAvailability} of ${members.length} members submitted availability`;
        summary.className = `allocation-summary-badge ${withAvailability === members.length && members.length ? "allocation-ready-badge" : "allocation-pending-badge"}`;
    }
    if (stageDescription) {
        stageDescription.textContent = stage === "allocation_approved"
            ? "Approved allocation saved by the group leader."
            : stage === "allocation_proposed"
                ? "Saved allocation proposal. The leader can review or reassign before approval."
                : stage === "plan_approved"
                    ? "The task plan is approved. The leader can generate a proposal or assign a parent task."
                    : "Approve the assignment task plan before generating allocation.";
    }
    if (generateButton) {
        generateButton.hidden = !isLeader;
        generateButton.disabled = !canGenerate;
        generateButton.textContent = stage === "allocation_proposed" ? "Regenerate Allocation" : "Generate Allocation";
    }

    memberGrid.innerHTML = members.length ? members.map(member => {
        const hasAvailability = Boolean(member.availability_set_at && member.weekly_capacity_hours != null);
        const workload = workloadByUser.get(String(member.id));
        const label = hasAvailability ? `${formatCapacity(Number(member.weekly_capacity_hours))} h / week` : "Availability not submitted";
        const initials = String(member.name || "?").split(/\s+/).map(part => part[0]).join("").slice(0, 2).toUpperCase();
        return `<article class="member-availability-card ${hasAvailability ? "" : "pending-member-card"}">
            <span class="member-initial">${escapeAllocationText(initials)}</span>
            <div class="member-availability-details"><h4>${escapeAllocationText(member.name)}</h4><p>${escapeAllocationText(label)}${workload ? ` <span>· ${formatCapacity(Number(workload.capacity_hours) || 0)} h to deadline</span>` : ""}</p></div>
            <span class="availability-badge ${hasAvailability ? "member-status-available" : "member-status-pending"}">${hasAvailability ? "Submitted" : "Pending"}</span>
        </article>`;
    }).join("") : '<p class="allocation-empty-state">No team members were returned by the server.</p>';

    const hasProposal = Array.isArray(state.allocation?.assignments) && state.allocation.assignments.length > 0;
    taskGrid.innerHTML = state.tasks.length ? state.tasks.map((task, index) => {
        const assignment = state.assignments[index] || {};
        const options = members.map(member => `<option value="${escapeAllocationText(member.id)}" ${String(assignment.memberId) === String(member.id) ? "selected" : ""}>${escapeAllocationText(member.name)}${member.availability_set_at ? "" : " · availability pending"}</option>`).join("");
        const controls = isLeader && canChange
            ? `<div class="allocation-assignment-control"><label for="allocation${index + 1}">Assigned member</label><select id="allocation${index + 1}" onchange="updateAllocation(${index}, this.value)"><option value="">${assignment.memberName ? "Choose a member" : "Unassigned"}</option>${options}</select></div>`
            : `<p class="allocation-assignment-control"><strong>Assigned member:</strong> ${escapeAllocationText(assignment.memberName || "Not assigned")}</p>`;
        const hours = Number(task.hours) || 0;
        const hoursHint = hours > 0 ? `${formatCapacity(hours)} h` : "Estimate needed";
        return `<article class="allocation-task-card" data-task-id="${escapeAllocationText(task.id)}">
            <div class="allocation-task-title"><span class="allocation-task-number">${String(index + 1).padStart(2, "0")}</span><h4>${escapeAllocationText(task.title)}</h4><span class="allocation-hours">${hoursHint}</span></div>
            ${task.subtasks.length ? `<ul>${task.subtasks.map(title => `<li>${escapeAllocationText(title)}</li>`).join("")}</ul>` : ""}
            <p class="allocation-dependency"><strong>Depends on:</strong> ${escapeAllocationText(task.dependencies.length ? task.dependencies.join(", ") : "None")}</p>
            ${controls}
            ${hasProposal && assignment.explanation ? `<div class="allocation-reason">
                <button id="allocationExplanationToggle${task.id}" class="allocation-reason-toggle" type="button" aria-expanded="false" aria-controls="allocationExplanation${task.id}" onclick="toggleAllocationExplanation(${Number(task.id)})">
                    <span>Why this member?</span>
                    <svg class="allocation-reason-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"></path></svg>
                </button>
                <div id="allocationExplanation${task.id}" class="allocation-reason-panel" hidden><div class="allocation-reason-panel-inner"><p>${escapeAllocationText(assignment.explanation)}</p></div></div>
            </div>` : ""}
        </article>`;
    }).join("") : '<p class="allocation-empty-state">No parent tasks are saved for this assignment. Approve a task plan first.</p>';

    workloadGrid.innerHTML = state.workload.length ? state.workload.map(item => {
        const weekly = Number(item.weekly_capacity_hours);
        const allocated = Number(item.allocated_hours) || 0;
        const capacity = Number(item.capacity_hours) || 0;
        const remaining = Number(item.remaining_hours) || 0;
        return `<article class="allocation-workload-card">
            <div class="allocation-workload-heading"><strong>${escapeAllocationText(item.name)}</strong><span class="workload-status">${formatCapacity(weekly)} h / week</span></div>
            <div class="allocation-workload-metrics"><span>Capacity to deadline<strong>${formatCapacity(capacity)} h</strong></span><span>Allocated here<strong>${formatCapacity(allocated)} h</strong></span><span>Remaining<strong>${formatCapacity(remaining)} h</strong></span></div>
        </article>`;
    }).join("") : '<p class="allocation-empty-state">No workload data was returned for this assignment.</p>';

    const warnings = Array.isArray(state.allocation?.warnings) ? state.allocation.warnings : [];
    if (warning) {
        warning.hidden = !warnings.length;
        warning.className = `allocation-capacity-warning ${warnings.length ? "warning-info" : ""}`;
        warning.textContent = warnings.join(" ");
    }
    approveButton.hidden = !isLeader;
    approveButton.disabled = !isLeader || stage !== "allocation_proposed";
    approveButton.textContent = stage === "allocation_approved" ? "Allocation Approved" : "Approve Allocation →";
    if (message) {
        message.textContent = stage === "allocation_approved"
            ? "The backend confirms this allocation is approved."
            : stage === "allocation_proposed"
                ? "Review the saved proposal and approve it when ready. The backend checks that every parent task is assigned."
                : stage === "plan_approved"
                    ? "Generate an allocation proposal or manually assign parent tasks."
                    : "Approve the assignment task plan before allocation can be generated.";
        message.className = `allocation-approval-message ${stage === "allocation_approved" ? "approval-ready-message" : ""}`;
    }
}

function toggleAllocationExplanation(taskId) {
    const panel = document.getElementById(`allocationExplanation${taskId}`);
    const button = document.getElementById(`allocationExplanationToggle${taskId}`);
    if (!panel || !button) return;

    if (panel.hidden) {
        if (panel._hideTimer) window.clearTimeout(panel._hideTimer);
        panel.hidden = false;
        panel.dataset.open = "true";
        button.setAttribute("aria-expanded", "true");
        button.classList.add("is-expanded");
        const animateOpen = () => panel.classList.add("is-open");
        if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(animateOpen);
        else animateOpen();
        return;
    }

    panel.dataset.open = "false";
    panel.classList.remove("is-open");
    button.setAttribute("aria-expanded", "false");
    button.classList.remove("is-expanded");
    panel._hideTimer = window.setTimeout(() => {
        if (panel.dataset.open !== "true") panel.hidden = true;
    }, 180);
}

async function updateAllocation(taskIndex, memberId) {
    const state = currentAllocationReview;
    const task = state?.tasks?.[taskIndex];
    if (!task || !allocationCanBeChanged()) return;
    if (!TaskSyncAuth?.isLeader) {
        setAllocationFeedback("Only the team leader can reassign tasks.", true);
        return;
    }
    const userId = Number(memberId);
    if (!Number.isSafeInteger(userId) || userId <= 0) {
        setAllocationFeedback("Select a real team member returned by the server.", true);
        return;
    }
    if (!Number.isFinite(task.hours) || task.hours <= 0 || task.hours > 10000) {
        setAllocationFeedback("This task needs a valid estimate above 0 and no greater than 10,000 hours before it can be assigned.", true);
        renderAllocationReview();
        return;
    }
    const select = document.getElementById(`allocation${taskIndex + 1}`);
    if (select) select.disabled = true;
    setAllocationFeedback(`Assigning “${task.title}” and its subtasks…`);
    try {
        const result = await TaskSyncAPI.post(`/tasks/${task.id}/allocate`, { userId, allocatedHours: task.hours });
        await loadAllocationAssignment(state.assignmentId);
        const warning = result?.warning ? ` ${result.warning}` : "";
        setAllocationFeedback(`${result?.message || "Task reassigned."}${warning}`);
    } catch (error) {
        setAllocationFeedback(error.message || "Could not reassign this task.", true);
        renderAllocationReview();
    }
}

async function approveAllocation() {
    const state = currentAllocationReview;
    if (!TaskSyncAuth?.isLeader) {
        setAllocationFeedback("Only the team leader can approve an allocation.", true);
        return;
    }
    if (!state?.assignmentId || state.assignment.stage !== "allocation_proposed") {
        setAllocationFeedback("There is no pending allocation proposal to approve.", true);
        return;
    }
    if (!window.confirm("Approve this saved allocation for the assignment?")) return;
    const button = document.getElementById("approveAllocationButton");
    if (button) button.disabled = true;
    setAllocationFeedback("Approving the saved allocation…");
    try {
        const result = await TaskSyncAPI.post(`/allocation/assignments/${state.assignmentId}/approve`);
        await loadAllocationAssignment(state.assignmentId);
        setAllocationFeedback(`${result?.message || "Allocation approved."} Status: ${result?.stage || currentAllocationReview.assignment.stage}.`);
    } catch (error) {
        setAllocationFeedback(error.message || "Could not approve this allocation.", true);
        renderAllocationReview();
    } finally {
        if (button) button.disabled = !TaskSyncAuth?.isLeader || currentAllocationReview?.assignment?.stage !== "allocation_proposed";
    }
}

function setFeature3Feedback(elementId, message, isError = false) {
    const element = document.getElementById(elementId);
    if (!element) return;
    element.textContent = message || "";
    element.hidden = !message;
    element.classList.toggle("is-error", isError);
    element.setAttribute("role", isError ? "alert" : "status");
}

function feature3ErrorMessage(error, fallback) {
    const message = error?.message || fallback;
    const blockers = [
        ...(Array.isArray(error?.payload?.blockingPrerequisites) ? error.payload.blockingPrerequisites : []),
        ...(Array.isArray(error?.payload?.incompleteSubtasks) ? error.payload.incompleteSubtasks : [])
    ];
    const blockerText = blockers.length
        ? ` Blocking tasks: ${blockers.map(item => item.title || `Task ${item.id}`).join(", ")}.`
        : "";
    const warnings = Array.isArray(error?.payload?.warnings) ? error.payload.warnings.filter(Boolean) : [];
    const warningText = warnings.length ? ` ${warnings.join(" ")}` : "";
    return `${message}${blockerText}${warningText}`;
}

function isFeature3DateOnly(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return false;
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return year >= 1000 && date.getUTCFullYear() === year
        && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function feature3ParseChanges(value) {
    if (Array.isArray(value)) return value;
    if (typeof value !== "string") return [];
    try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
        return [];
    }
}

function feature3NormalizeProposal(proposal) {
    if (!proposal) return null;
    return {
        ...proposal,
        proposed_changes: proposal.proposed_changes ?? proposal.changes ?? []
    };
}

function feature3StatusLabel(status) {
    return ({ todo: "Not started", in_progress: "In progress", blocked: "Blocked", done: "Completed" })[status] || status || "Unknown";
}

async function openSchedule() {
    navigateTo("scheduleScreen");
    const selector = document.getElementById("scheduleAssignmentSelect");
    const taskGrid = document.getElementById("scheduleTaskGrid");
    if (selector) selector.innerHTML = '<option value="">Loading assignments…</option>';
    if (taskGrid) taskGrid.innerHTML = '<p class="schedule-empty-state">Loading saved tasks…</p>';
    setFeature3Feedback("scheduleFeedback", "Loading your team assignments…");

    const teamId = TaskSyncAuth?.team?.id;
    if (!TaskSyncAuth?.isAuthenticated || teamId == null) {
        setFeature3Feedback("scheduleFeedback", "Sign in to view assignment progress.", true);
        if (selector) selector.innerHTML = '<option value="">Sign in required</option>';
        return;
    }

    try {
        const result = await TaskSyncAPI.get(`/assignments/team/${encodeURIComponent(teamId)}`);
        taskSyncFeature3.assignments = Array.isArray(result?.assignments) ? result.assignments : [];
        if (selector) {
            selector.innerHTML = taskSyncFeature3.assignments.length
                ? `<option value="">Choose an assignment</option>${taskSyncFeature3.assignments.map(item => `<option value="${escapeGroupText(item.id)}">${escapeGroupText(item.title || `Assignment ${item.id}`)} · ${escapeGroupText(item.stage || "created")}</option>`).join("")}`
                : '<option value="">No assignments available</option>';
        }
        if (!taskSyncFeature3.assignments.length) {
            if (taskGrid) taskGrid.innerHTML = '<p class="schedule-empty-state">Create an assignment before tracking task progress.</p>';
            setFeature3Feedback("scheduleFeedback", "No assignments have been saved for this team.");
            return;
        }
        const remembered = Number(currentAssignmentDetail?.assignment?.id)
            || Number(localStorage.getItem("taskSyncFeature3AssignmentId"))
            || Number(taskSyncFeature3.assignmentId);
        const selected = taskSyncFeature3.assignments.find(item => Number(item.id) === remembered)
            || (taskSyncFeature3.assignments.length === 1 ? taskSyncFeature3.assignments[0] : null);
        if (selected && selector) {
            selector.value = String(selected.id);
            await selectFeature3Assignment(String(selected.id));
        } else {
            if (taskGrid) taskGrid.innerHTML = '<p class="schedule-empty-state">Choose an assignment to load its saved tasks.</p>';
            setFeature3Feedback("Choose an assignment to view tasks, progress, and proposals.");
        }
    } catch (error) {
        if (selector) selector.innerHTML = '<option value="">Could not load assignments</option>';
        if (taskGrid) taskGrid.innerHTML = '<p class="schedule-empty-state">Saved tasks could not be loaded.</p>';
        setFeature3Feedback("scheduleFeedback", error.message || "Could not load team assignments.", true);
    }
}

async function selectFeature3Assignment(value) {
    const assignmentId = Number(value);
    if (!Number.isSafeInteger(assignmentId) || assignmentId <= 0) return;
    const selected = taskSyncFeature3.assignments.find(item => Number(item.id) === assignmentId);
    if (!selected) {
        setFeature3Feedback("scheduleFeedback", "Choose an assignment returned by the server.", true);
        return;
    }
    try { localStorage.setItem("taskSyncFeature3AssignmentId", String(assignmentId)); } catch (error) { /* selection is optional */ }
    setFeature3Feedback("scheduleFeedback", "Loading saved task and proposal information…");
    try {
        await loadFeature3Assignment(assignmentId);
        setFeature3Feedback("scheduleFeedback", "");
    } catch (error) {
        setFeature3Feedback("scheduleFeedback", error.message || "Could not load this assignment.", true);
    }
}

async function loadFeature3Assignment(assignmentId) {
    const previousId = taskSyncFeature3.assignmentId;
    const detail = await TaskSyncAPI.get(`/assignments/${encodeURIComponent(assignmentId)}`);
    if (!detail?.assignment || Number(detail.assignment.id) !== Number(assignmentId)) {
        throw new Error("The server returned details for a different assignment.");
    }
    if (previousId !== Number(assignmentId)) {
        taskSyncFeature3.progressValues = new Map();
        taskSyncFeature3.expandedParentTaskIds = new Set();
        taskSyncFeature3.delayReport = null;
        taskSyncFeature3.proposals = [];
    }
    taskSyncFeature3.assignmentId = Number(assignmentId);
    taskSyncFeature3.detail = detail;
    currentAssignmentDetail = detail;
    renderScheduleTasks();
    renderDelayTaskOptions();
    return detail;
}

function renderScheduleTasks() {
    const detail = taskSyncFeature3.detail;
    const assignment = detail?.assignment;
    const grid = document.getElementById("scheduleTaskGrid");
    if (!assignment || !grid) return;
    const title = document.getElementById("scheduleAssignmentTitle");
    const deadline = document.getElementById("scheduleDeadline");
    const stage = document.getElementById("scheduleType");
    if (title) title.textContent = assignment.title || "Untitled assignment";
    if (deadline) deadline.textContent = formatAssignmentDeadline(assignment.deadline);
    if (stage) stage.textContent = assignment.stage || "—";

    const tasks = Array.isArray(detail.tasks) ? detail.tasks : [];
    const parents = tasks.filter(task => task.parent_task_id == null);
    const childrenByParent = new Map();
    tasks.filter(task => task.parent_task_id != null).forEach(task => {
        const parentId = String(task.parent_task_id);
        if (!childrenByParent.has(parentId)) childrenByParent.set(parentId, []);
        childrenByParent.get(parentId).push(task);
    });
    const renderTaskCard = (task, { isSubtask = false, taskNumber = "" } = {}) => {
        const id = Number(task.id);
        const status = String(task.status || "todo").toLowerCase();
        const hasRecentValue = taskSyncFeature3.progressValues.has(id);
        const value = hasRecentValue ? taskSyncFeature3.progressValues.get(id)
            : status === "done" ? 100 : status === "todo" ? 0 : "";
        const canReport = Boolean(TaskSyncAuth?.isLeader
            || String(task.assigned_user_id) === String(TaskSyncAuth?.user?.id));
        const dueDate = task.due_date ? formatAssignmentDeadline(task.due_date) : "Not set";
        const assignee = task.assigned_user_name || "Unassigned";
        const progressHint = hasRecentValue
            ? "Last submitted percentage (this session)"
            : status === "in_progress"
                ? "Saved status is in progress; the API does not return the saved percentage."
                : status === "done"
                    ? "Completed status returned by the backend."
                    : "Not started status returned by the backend.";
        const taskKind = isSubtask ? "SUBTASK" : "PARENT TASK";
        const recentProgressSummary = hasRecentValue
            ? `<p class="schedule-progress-summary">Progress submitted this session: <strong>${value}%</strong></p>`
            : "";
        return `<article class="assignment-task schedule-task ${isSubtask ? "schedule-subtask-card" : "schedule-parent-card"}" data-task-id="${id}">
            <div class="schedule-task-heading">
                <div class="schedule-task-title-group">
                    <span class="schedule-task-kind">${taskKind}</span>
                    <div class="schedule-task-title-line"><span class="schedule-task-number">${taskNumber}</span><h3>${escapeGroupText(task.title || `Task ${id}`)}</h3></div>
                </div>
                <span class="schedule-task-status">${escapeGroupText(feature3StatusLabel(status))}</span>
            </div>
            <p>Assigned member: <span>${escapeGroupText(assignee)}</span></p>
            <p>Estimated effort: <span>${task.estimated_hours == null ? "Not estimated" : `${escapeGroupText(task.estimated_hours)} h`}</span> · Deadline: <span>${escapeGroupText(dueDate)}</span></p>
            ${recentProgressSummary}
            <div class="schedule-progress-control">
                <div class="schedule-progress-field">
                    <label for="progressPercent${id}">Progress (%)</label>
                    <input id="progressPercent${id}" type="number" min="0" max="100" step="1" inputmode="numeric" value="${value}" placeholder="${status === "in_progress" && !hasRecentValue ? "Not returned" : "0–100"}" ${canReport ? "" : "disabled"}>
                    <small>${progressHint}</small>
                </div>
                <div class="schedule-progress-field">
                    <label for="progressNote${id}">Progress note <span>(optional)</span></label>
                    <textarea id="progressNote${id}" rows="2" maxlength="1000" placeholder="Add a short progress note" ${canReport ? "" : "disabled"}></textarea>
                </div>
                ${canReport ? "" : '<small class="schedule-permission-hint">Only the assigned member or team leader can report progress.</small>'}
                <button class="primary-btn" type="button" onclick="saveScheduleProgress(${id})" ${canReport ? "" : "disabled"}>Save Progress</button>
            </div>
        </article>`;
    };
    const renderedParentIds = new Set(parents.map(task => String(task.id)));
    const parentCards = parents.map((task, parentIndex) => {
        const parentNumber = String(parentIndex + 1).padStart(2, "0");
        const children = childrenByParent.get(String(task.id)) || [];
        const expanded = taskSyncFeature3.expandedParentTaskIds.has(Number(task.id));
        const disclosureId = `scheduleSubtasks${Number(task.id)}`;
        const subtaskDisclosure = children.length ? `<div class="schedule-subtask-disclosure">
            <button class="schedule-subtask-toggle" type="button" aria-expanded="${expanded}" aria-controls="${disclosureId}" onclick="toggleScheduleSubtasks(${Number(task.id)})">
                <span>${children.length} subtask${children.length === 1 ? "" : "s"}</span><span class="schedule-subtask-chevron" aria-hidden="true"></span>
            </button>
            <div id="${disclosureId}" class="schedule-subtask-panel ${expanded ? "is-expanded" : ""}" aria-hidden="${!expanded}" ${expanded ? "" : "inert"}>
                <div class="schedule-subtask-panel-inner"><div class="schedule-subtask-list" aria-label="Subtasks for ${escapeGroupText(task.title || `Task ${task.id}`)}">
                    ${children.map((child, childIndex) => renderTaskCard(child, { isSubtask: true, taskNumber: `${parentNumber}.${childIndex + 1}` })).join("")}
                </div></div>
            </div>
        </div>` : '<div class="schedule-subtask-disclosure"><span class="schedule-subtask-count">0 subtasks</span></div>';
        return `<section class="schedule-task-group">${renderTaskCard(task, { taskNumber: parentNumber })}${subtaskDisclosure}</section>`;
    });
    // Keep every backend row visible if a malformed/incomplete response references a parent
    // that was not included. Do not silently drop or re-parent those task records.
    const ungroupedTasks = tasks.filter(task => task.parent_task_id != null && !renderedParentIds.has(String(task.parent_task_id)));
    grid.innerHTML = tasks.length
        ? `${parentCards.join("")}${ungroupedTasks.map((task, index) => `<section class="schedule-task-group schedule-unlinked-task"><p class="schedule-unlinked-note">Parent task is not included in the assignment response.</p>${renderTaskCard(task, { isSubtask: true, taskNumber: `?.${index + 1}` })}</section>`).join("")}`
        : '<p class="schedule-empty-state">No saved tasks are available for this assignment.</p>';
}

function toggleScheduleSubtasks(parentTaskId) {
    const parentId = Number(parentTaskId);
    const tasks = Array.isArray(taskSyncFeature3.detail?.tasks) ? taskSyncFeature3.detail.tasks : [];
    const hasSubtasks = tasks.some(task => Number(task.parent_task_id) === parentId);
    if (!Number.isSafeInteger(parentId) || parentId <= 0 || !hasSubtasks) return;
    if (taskSyncFeature3.expandedParentTaskIds.has(parentId)) {
        taskSyncFeature3.expandedParentTaskIds.delete(parentId);
    } else {
        taskSyncFeature3.expandedParentTaskIds.add(parentId);
    }
    renderScheduleTasks();
}

function renderDelayTaskOptions() {
    const select = document.getElementById("delayTask");
    if (!select) return;
    const parents = (Array.isArray(taskSyncFeature3.detail?.tasks) ? taskSyncFeature3.detail.tasks : [])
        .filter(task => task.parent_task_id == null);
    select.innerHTML = parents.length
        ? `<option value="">Choose a parent task</option>${parents.map(task => `<option value="${escapeGroupText(task.id)}">${escapeGroupText(task.title || `Task ${task.id}`)}</option>`).join("")}`
        : '<option value="">No parent tasks available</option>';
    select.disabled = !parents.length;
}

async function saveScheduleProgress(taskId) {
    const id = Number(taskId);
    const task = taskSyncFeature3.detail?.tasks?.find(item => Number(item.id) === id);
    if (!task || !Number.isSafeInteger(id) || id <= 0) {
        setFeature3Feedback("scheduleFeedback", "Choose a saved task before updating progress.", true);
        return;
    }
    const input = document.getElementById(`progressPercent${id}`);
    const noteInput = document.getElementById(`progressNote${id}`);
    const rawPercent = String(input?.value ?? "").trim();
    const progressPercent = Number(rawPercent);
    const note = String(noteInput?.value ?? "").trim();
    if (!rawPercent || !Number.isInteger(progressPercent) || progressPercent < 0 || progressPercent > 100) {
        setFeature3Feedback("scheduleFeedback", "Progress must be a whole number from 0 to 100.", true);
        return;
    }
    if (note.length > 1000) {
        setFeature3Feedback("scheduleFeedback", "Progress notes must be 1,000 characters or fewer.", true);
        return;
    }
    const button = document.querySelector(`[onclick="saveScheduleProgress(${id})"]`);
    if (button) button.disabled = true;
    setFeature3Feedback("scheduleFeedback", "Saving progress…");
    try {
        const result = await TaskSyncAPI.post(`/tasks/${id}/progress`, { progressPercent, ...(note ? { note } : {}) });
        taskSyncFeature3.progressValues.set(id, progressPercent);
        try {
            await loadFeature3Assignment(taskSyncFeature3.assignmentId);
            setFeature3Feedback("scheduleFeedback", `${result?.message || "Progress recorded"}: ${progressPercent}% saved for ${task.title}.`);
        } catch (error) {
            renderScheduleTasks();
            setFeature3Feedback("scheduleFeedback", `Progress was saved, but task details could not be refreshed: ${error.message || "request failed"}`, true);
        }
    } catch (error) {
        setFeature3Feedback("scheduleFeedback", feature3ErrorMessage(error, "Could not save task progress."), true);
    } finally {
        if (button) button.disabled = false;
    }
}

function openReportDelay() {
    if (!taskSyncFeature3.assignmentId || !taskSyncFeature3.detail) {
        openSchedule();
        setFeature3Feedback("scheduleFeedback", "Choose an assignment before reporting a delay.");
        return;
    }
    const panel = document.getElementById("delaySavedReportPanel");
    const summary = document.getElementById("delaySavedReportSummary");
    const generateButton = document.getElementById("generateReplanningProposalButton");
    const report = taskSyncFeature3.delayReport;
    const parentTask = report && taskSyncFeature3.detail.tasks.find(task => Number(task.id) === Number(report.taskId));
    if (panel) panel.hidden = !report;
    if (summary && report) summary.textContent = `Report #${report.id}: ${parentTask?.title || `Task ${report.taskId}`} — ${formatAssignmentDeadline(report.newDueDate)}.`;
    if (generateButton) generateButton.disabled = !report;
    renderDelayTaskOptions();
    navigateTo("reportDelayScreen");
    setFeature3Feedback("delayReportFeedback", "");
}

function backToSchedule() {
    if (taskSyncFeature3.detail) renderScheduleTasks();
    navigateTo("scheduleScreen");
}

function backFromSchedule() {
    backToDashboard();
}

async function submitDelayReport() {
    const assignmentId = Number(taskSyncFeature3.assignmentId);
    const taskId = Number(document.getElementById("delayTask")?.value);
    const newDueDate = String(document.getElementById("newCompletionDate")?.value || "").trim();
    const reason = String(document.getElementById("delayReason")?.value || "").trim();
    const parentTask = taskSyncFeature3.detail?.tasks?.find(task =>
        Number(task.id) === taskId && task.parent_task_id == null);

    if (!Number.isSafeInteger(assignmentId) || assignmentId <= 0 || !parentTask) {
        setFeature3Feedback("delayReportFeedback", "Choose a saved parent task from the selected assignment.", true);
        return;
    }
    if (!isFeature3DateOnly(newDueDate)) {
        setFeature3Feedback("delayReportFeedback", "Enter a valid calendar date in YYYY-MM-DD format.", true);
        return;
    }
    if (!reason) {
        setFeature3Feedback("delayReportFeedback", "Enter a reason for the delay.", true);
        return;
    }
    if (reason.length > 500) {
        setFeature3Feedback("delayReportFeedback", "The delay reason must be 500 characters or fewer.", true);
        return;
    }
    const oldDueDate = parentTask.due_date ? String(parentTask.due_date).slice(0, 10) : "";
    if (oldDueDate && newDueDate <= oldDueDate) {
        setFeature3Feedback("delayReportFeedback", "The proposed due date must be later than the task's current due date.", true);
        return;
    }
    const button = document.querySelector(".delay-submit-btn");
    if (button) button.disabled = true;
    setFeature3Feedback("delayReportFeedback", "Saving delay report…");
    try {
        const result = await TaskSyncAPI.post(
            `/replanning/assignments/${assignmentId}/delay-reports`,
            { taskId, newDueDate, reason }
        );
        const report = result?.delayReport;
        if (!report || !Number.isSafeInteger(Number(report.id)) || Number(report.id) <= 0) {
            throw new Error("The backend did not return the saved delay report ID.");
        }
        taskSyncFeature3.delayReport = report;
        const panel = document.getElementById("delaySavedReportPanel");
        const summary = document.getElementById("delaySavedReportSummary");
        const generateButton = document.getElementById("generateReplanningProposalButton");
        if (panel) panel.hidden = false;
        if (summary) summary.textContent = `Report #${report.id}: ${parentTask.title} — ${formatAssignmentDeadline(report.newDueDate)}.`;
        if (generateButton) generateButton.disabled = false;
        setFeature3Feedback("delayReportFeedback", `Delay report #${report.id} was saved. You can now generate a proposal from this returned report ID.`);
    } catch (error) {
        setFeature3Feedback("delayReportFeedback", error.message || "Could not save the delay report.", true);
    } finally {
        if (button) button.disabled = false;
    }
}

async function generateReplanningProposal() {
    const assignmentId = Number(taskSyncFeature3.assignmentId);
    const report = taskSyncFeature3.delayReport;
    if (!Number.isSafeInteger(assignmentId) || assignmentId <= 0
        || !report || Number(report.assignmentId) !== assignmentId
        || !Number.isSafeInteger(Number(report.id)) || Number(report.id) <= 0) {
        setFeature3Feedback("delayReportFeedback", "Submit a delay report and use its returned backend ID before generating a proposal.", true);
        return;
    }
    const button = document.getElementById("generateReplanningProposalButton");
    if (button) button.disabled = true;
    setFeature3Feedback("delayReportFeedback", "Generating a dependency-aware proposal…");
    try {
        const result = await TaskSyncAPI.post(
            `/replanning/assignments/${assignmentId}/proposals`,
            { delayReportId: Number(report.id) }
        );
        if (!result?.proposal || !Number.isSafeInteger(Number(result.proposal.id))) {
            throw new Error("The backend did not return the saved proposal.");
        }
        taskSyncFeature3.latestGeneratedProposalId = Number(result.proposal.id);
        const retrieved = await openReplanningScreen();
        if (!retrieved) {
            taskSyncFeature3.proposals = [
                feature3NormalizeProposal({ ...result.proposal, reason: report.reason }),
                ...(taskSyncFeature3.proposals || []).filter(item => Number(item.id) !== Number(result.proposal.id))
            ];
            renderReplanningProposals();
            setFeature3Feedback("replanningFeedback", `Proposal #${result.proposal.id} was saved. The proposal list could not be refreshed, so the generated response is shown.`, true);
        } else {
            setFeature3Feedback("replanningFeedback", `Proposal #${result.proposal.id} was generated and retrieved from the backend.`);
        }
    } catch (error) {
        setFeature3Feedback("delayReportFeedback", feature3ErrorMessage(error, "Could not generate a re-planning proposal."), true);
        if (button) button.disabled = false;
    }
}

async function openReplanningScreen() {
    navigateTo("replanningScreen");
    const list = document.getElementById("replanningProposalList");
    if (list) list.innerHTML = '<p class="schedule-empty-state">Loading saved proposals…</p>';
    const assignmentId = Number(taskSyncFeature3.assignmentId);
    if (!Number.isSafeInteger(assignmentId) || assignmentId <= 0) {
        if (list) list.innerHTML = '<p class="schedule-empty-state">Choose an assignment on the Project Schedule first.</p>';
        setFeature3Feedback("replanningFeedback", "No assignment is selected. Open the Project Schedule and choose one first.", true);
        return false;
    }
    const assignmentTitle = document.getElementById("replanningAssignmentTitle");
    if (assignmentTitle) assignmentTitle.textContent = taskSyncFeature3.detail?.assignment?.title || `Assignment ${assignmentId}`;
    setFeature3Feedback("replanningFeedback", "Loading saved proposals…");
    try {
        const result = await TaskSyncAPI.get(`/replanning/assignments/${assignmentId}/proposals`);
        taskSyncFeature3.proposals = Array.isArray(result?.proposals) ? result.proposals : [];
        renderReplanningProposals();
        setFeature3Feedback("replanningFeedback", taskSyncFeature3.proposals.length
            ? `${taskSyncFeature3.proposals.length} saved proposal(s) loaded.`
            : "No saved proposals exist for this assignment yet.");
        return true;
    } catch (error) {
        if (list) list.innerHTML = '<p class="schedule-empty-state">Saved proposals could not be loaded.</p>';
        setFeature3Feedback("replanningFeedback", error.message || "Could not load saved proposals.", true);
        return false;
    }
}

function renderReplanningProposals() {
    const list = document.getElementById("replanningProposalList");
    if (!list) return;
    const proposals = taskSyncFeature3.proposals || [];
    if (!proposals.length) {
        list.innerHTML = '<p class="schedule-empty-state">No re-planning proposals have been saved for this assignment.</p>';
        return;
    }
    list.innerHTML = proposals.map(proposal => {
        const changes = feature3ParseChanges(proposal.proposed_changes);
        const proposalId = Number(proposal.id);
        const status = String(proposal.status || "unknown").toLowerCase();
        const changeMarkup = changes.length ? changes.map(change => {
            const previousDate = change.previousDueDate ? formatAssignmentDeadline(change.previousDueDate) : "Not set";
            const proposedDate = change.proposedDueDate ? formatAssignmentDeadline(change.proposedDueDate) : "Not set";
            const evidence = [
                `Progress: ${change.progressPercent == null ? "Not reported" : `${change.progressPercent}%`}`,
                `Remaining: ${change.remainingHours == null ? "Not available" : `${change.remainingHours} h`}`,
                Array.isArray(change.affectedBy) && change.affectedBy.length
                    ? `Affected by task(s): ${change.affectedBy.join(", ")}`
                    : "No upstream task listed"
            ].join(" · ");
            return `<article class="replanning-change-card">
                <div class="replanning-change-title"><h4>${escapeGroupText(change.title || `Task ${change.taskId}`)}</h4><span>${escapeGroupText(previousDate)} → ${escapeGroupText(proposedDate)}</span></div>
                <p>${escapeGroupText(change.reason || "")}</p>
                <small>${escapeGroupText(evidence)}</small>
            </article>`;
        }).join("") : '<p class="schedule-empty-state">This saved proposal contains no date changes.</p>';
        const reviewActions = TaskSyncAuth?.isLeader && status === "pending"
            ? `<div class="proposal-actions"><button class="primary-btn" type="button" onclick="reviewReplanningProposal(${proposalId}, 'approved')">Approve Changes</button><button class="reject-btn" type="button" onclick="reviewReplanningProposal(${proposalId}, 'rejected')">Reject Changes</button></div>`
            : "";
        return `<section class="saved-replanning-proposal" data-proposal-id="${proposalId}">
            <div class="saved-proposal-header"><div><h3>Proposal #${proposalId}</h3><p>${escapeGroupText(proposal.reason || "No proposal reason provided")}</p></div><span class="proposal-status-badge proposal-status-${escapeGroupText(status)}">${escapeGroupText(status)}</span></div>
            <div class="replanning-change-list">${changeMarkup}</div>
            ${reviewActions}
        </section>`;
    }).join("");
}

async function reviewReplanningProposal(proposalId, decision) {
    const id = Number(proposalId);
    const proposal = taskSyncFeature3.proposals.find(item => Number(item.id) === id);
    if (!TaskSyncAuth?.isLeader) {
        setFeature3Feedback("replanningFeedback", "Only the team leader can review proposals.", true);
        return;
    }
    if (!proposal || String(proposal.status).toLowerCase() !== "pending"
        || !["approved", "rejected"].includes(decision)) {
        setFeature3Feedback("replanningFeedback", "Choose a saved pending proposal and a valid review decision.", true);
        return;
    }
    const prompt = decision === "approved"
        ? "Approve this proposal and apply its due-date changes?"
        : "Reject this proposal? The task due dates will remain unchanged.";
    if (!window.confirm(prompt)) return;

    setFeature3Feedback("replanningFeedback", `${decision === "approved" ? "Approving" : "Rejecting"} proposal #${id}…`);
    let result;
    try {
        result = await TaskSyncAPI.patch(`/replanning/proposals/${id}/review`, { decision });
    } catch (error) {
        setFeature3Feedback("replanningFeedback", error.message || `Could not ${decision} the proposal.`, true);
        return;
    }

    const assignmentId = taskSyncFeature3.assignmentId;
    let taskRefreshError = null;
    if (assignmentId) {
        try { await loadFeature3Assignment(assignmentId); }
        catch (error) { taskRefreshError = error; }
    }
    const listRefreshed = await openReplanningScreen();
    const reviewed = taskSyncFeature3.proposals.find(item => Number(item.id) === id)
        || feature3NormalizeProposal({ ...proposal, status: result?.status || decision });
    const actualStatus = result?.status || reviewed.status || decision;
    if (decision === "approved") {
        renderApprovedSchedule(reviewed, actualStatus);
        navigateTo("approvedScheduleScreen");
        if (taskRefreshError) {
            setFeature3Feedback("approvedScheduleFeedback", `Proposal ${actualStatus}; task detail refresh failed: ${taskRefreshError.message || "request failed"}`, true);
        }
    } else if (!listRefreshed) {
        setFeature3Feedback("replanningFeedback", `Proposal ${actualStatus}. The backend review succeeded, but the saved proposal list could not be refreshed.`, true);
    } else {
        setFeature3Feedback("replanningFeedback", `Proposal #${id} status: ${actualStatus}.`);
    }
}

function renderApprovedSchedule(proposal, status = "approved") {
    const changes = feature3ParseChanges(proposal?.proposed_changes);
    const decision = document.getElementById("approvedScheduleDecision");
    const badge = document.getElementById("approvedScheduleStatus");
    const deadline = document.getElementById("approvedScheduleDeadline");
    const latest = document.getElementById("approvedScheduleExpectedFinish");
    const list = document.getElementById("approvedTaskGrid");
    const feedback = document.getElementById("approvedScheduleFeedback");
    if (decision) decision.textContent = status;
    if (badge) badge.textContent = status.toUpperCase();
    if (deadline) deadline.textContent = formatAssignmentDeadline(taskSyncFeature3.detail?.assignment?.deadline);
    const dates = changes.map(change => String(change.proposedDueDate || "")).filter(Boolean).sort();
    if (latest) latest.textContent = dates.length ? formatAssignmentDeadline(dates[dates.length - 1]) : "No changed date";
    if (list) list.innerHTML = changes.length ? changes.map(change => `<article class="approved-task-card approved-task-changed">
        <span class="approved-task-number">↗</span>
        <div><h4>${escapeGroupText(change.title || `Task ${change.taskId}`)}</h4>
        <p>${escapeGroupText(change.previousDueDate ? formatAssignmentDeadline(change.previousDueDate) : "No previous date")} → ${escapeGroupText(change.proposedDueDate ? formatAssignmentDeadline(change.proposedDueDate) : "No proposed date")}</p>
        <small>${escapeGroupText(change.reason || "")}</small></div>
    </article>`).join("") : '<p class="schedule-empty-state">This proposal contains no changed task dates.</p>';
    if (feedback) feedback.textContent = `Proposal #${proposal?.id} status: ${status}.`;
}

function applyTaskSyncTheme(theme, persist = false) {
    const activeTheme = theme === "dark" ? "dark" : "light";
    document.documentElement.dataset.theme = activeTheme;
    document.documentElement.style.colorScheme = activeTheme;

    const toggle = document.getElementById("themeToggle");
    const sunIcon = document.getElementById("themeSunIcon");
    const moonIcon = document.getElementById("themeMoonIcon");
    const toggleText = document.getElementById("themeToggleText");
    if (sunIcon) sunIcon.hidden = activeTheme !== "light";
    if (moonIcon) moonIcon.hidden = activeTheme !== "dark";
    if (toggleText) toggleText.textContent = activeTheme === "dark" ? "Dark Mode" : "Light Mode";
    if (toggle) {
        toggle.setAttribute("aria-pressed", String(activeTheme === "dark"));
        toggle.setAttribute("aria-label", `Current theme: ${activeTheme === "dark" ? "Dark" : "Light"} Mode. Activate to switch themes.`);
        toggle.title = `Switch to ${activeTheme === "dark" ? "light" : "dark"} mode`;
    }

    if (persist) {
        try {
            localStorage.setItem("taskSyncTheme", activeTheme);
        } catch (error) {
            console.warn("Could not save the TaskSync theme preference.", error);
        }
    }
}

function toggleTheme() {
    const currentTheme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
    applyTaskSyncTheme(currentTheme === "dark" ? "light" : "dark", true);
}

applyTaskSyncTheme(document.documentElement.dataset.theme || "light");
