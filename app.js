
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
        container.classList.toggle("auth-active", screenId === "authScreen");
    }

    window.scrollTo(0, 0);
}

function showForm(type) {
    const screenId = type === "create"
        ? "createForm"
        : type === "join"
            ? "joinForm"
            : type === "auth"
                ? "authScreen"
                : "welcomeScreen";

    if (type === "auth") {
        setAuthMode("login");
        const savedEmail = localStorage.getItem("taskSyncRememberEmail");
        const emailInput = document.getElementById("loginEmail");
        const rememberToggle = document.getElementById("rememberMe");
        if (emailInput && savedEmail) emailInput.value = savedEmail;
        if (rememberToggle) rememberToggle.checked = Boolean(savedEmail);
    }

    if (type === "home") {
        document.getElementById("welcomeEntryActions")?.classList.remove("hidden");
        document.getElementById("welcomeChoices")?.classList.add("hidden");
        const message = document.getElementById("welcomeAuthMessage");
        if (message) message.textContent = "";
    }
    if (type === "create" || type === "join") {
        const savedName = localStorage.getItem("taskSyncUserName");
        const nameField = document.getElementById(type === "create" ? "leaderName" : "memberName");
        if (nameField && savedName && !nameField.value) nameField.value = savedName;
    }
    navigateTo(screenId);
}

const DEMO_ACCOUNT_STORAGE_KEY = "taskSyncDemoAccounts";

function getDemoAccounts() {
    try {
        const saved = JSON.parse(localStorage.getItem(DEMO_ACCOUNT_STORAGE_KEY) || "[]");
        return Array.isArray(saved) ? saved : [];
    } catch (error) {
        return [];
    }
}

function setAuthMode(mode) {
    const signupMode = mode === "signup";
    document.getElementById("loginForm").classList.toggle("hidden", signupMode);
    document.getElementById("signupForm").classList.toggle("hidden", !signupMode);
    document.getElementById("loginTab").classList.toggle("is-active", !signupMode);
    document.getElementById("signupTab").classList.toggle("is-active", signupMode);
    document.getElementById("loginTab").setAttribute("aria-selected", String(!signupMode));
    document.getElementById("signupTab").setAttribute("aria-selected", String(signupMode));
    setAuthMessage("");
}

function setAuthMessage(message, type = "error") {
    const output = document.getElementById("authMessage");
    if (!output) return;
    output.textContent = message;
    output.classList.toggle("is-error", Boolean(message) && type === "error");
    output.classList.toggle("is-success", Boolean(message) && type === "success");
    output.classList.toggle("is-info", Boolean(message) && type === "info");
}

function isValidAuthEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function finishAuthentication(user) {
    const currentUser = { name: user.name, email: user.email };
    localStorage.setItem("taskSyncCurrentUser", JSON.stringify(currentUser));
    localStorage.setItem("taskSyncUserName", currentUser.name);
    localStorage.setItem("taskSyncUserEmail", currentUser.email);

    if (document.getElementById("rememberMe")?.checked) {
        localStorage.setItem("taskSyncRememberEmail", currentUser.email);
    } else {
        localStorage.removeItem("taskSyncRememberEmail");
    }

    const message = document.getElementById("welcomeAuthMessage");
    if (message) message.textContent = `Welcome, ${currentUser.name}. Choose Create a Group or Join a Group to continue.`;
    document.getElementById("welcomeEntryActions")?.classList.add("hidden");
    const choices = document.getElementById("welcomeChoices");
    choices?.classList.remove("hidden");
    navigateTo("welcomeScreen");
}

function handleLogin(event) {
    event.preventDefault();
    const email = document.getElementById("loginEmail").value.trim().toLowerCase();
    const password = document.getElementById("loginPassword").value;
    if (!email || !password) return setAuthMessage("Enter your email address and password."), false;
    if (!isValidAuthEmail(email)) return setAuthMessage("Enter a valid email address."), false;

    const accounts = getDemoAccounts();
    const account = accounts.find(item => item.email === email && item.password === password);
    if (!account) {
        const emailExists = accounts.some(item => item.email === email);
        setAuthMessage(emailExists ? "That password is incorrect. Please try again." : "No account is registered with this email. Please Sign Up first.");
        return false;
    }
    finishAuthentication(account);
    return false;
}

function handleSignup(event) {
    event.preventDefault();
    const name = document.getElementById("signupName").value.trim();
    const email = document.getElementById("signupEmail").value.trim().toLowerCase();
    const password = document.getElementById("signupPassword").value;
    const confirmPassword = document.getElementById("confirmPassword").value;

    if (!name || !email || !password || !confirmPassword) return setAuthMessage("Complete all fields to create your account."), false;
    if (!isValidAuthEmail(email)) return setAuthMessage("Enter a valid email address."), false;
    if (password.length < 8) return setAuthMessage("Your password must be at least 8 characters long."), false;
    if (password !== confirmPassword) return setAuthMessage("The passwords do not match. Please try again."), false;
    if (!document.getElementById("acceptTerms").checked) return setAuthMessage("Please agree to the Terms and Conditions to continue."), false;

    const accounts = getDemoAccounts();
    if (accounts.some(account => account.email === email)) return setAuthMessage("An account already exists with this email. Log in instead."), false;
    const account = { name, email, password, createdAt: new Date().toISOString() };
    accounts.push(account);
    localStorage.setItem(DEMO_ACCOUNT_STORAGE_KEY, JSON.stringify(accounts));
    finishAuthentication(account);
    return false;
}

function togglePasswordVisibility(inputId, button) {
    const input = document.getElementById(inputId);
    if (!input) return;
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    button.setAttribute("aria-label", `${show ? "Hide" : "Show"} password`);
    button.title = `${show ? "Hide" : "Show"} password`;
    button.classList.toggle("is-visible", show);
    button.innerHTML = show
        ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.7"/><path d="m4 4 16 16"/></svg>'
        : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.7"/></svg>';
}

function showForgotPassword(event) {
    event.preventDefault();
    setAuthMessage("Password reset is not available for local demo accounts. Use the password registered in this browser.", "info");
}

function showTermsNotice(event) {
    event.preventDefault();
    setAuthMessage("Terms are for this local prototype demonstration only. No external service is used.", "info");
}

function backToJoinSuccess() {
    navigateTo("result");
}

function createGroup() {
    const groupName = document.getElementById("groupName").value.trim();
    const leaderName = document.getElementById("leaderName").value.trim();

    if (groupName === "" || leaderName === "") {
        alert("Please fill in all fields.");
        return;
    }

    const code = "TS" + Math.floor(1000 + Math.random() * 9000);

    const group = {
        name: groupName,
        leader: leaderName,
        code: code
    };

    localStorage.setItem("taskSyncGroup", JSON.stringify(group));
    localStorage.setItem("taskSyncMembers", JSON.stringify([{
        id: `leader-${code}`,
        name: leaderName,
        role: "Leader",
        groupCode: code,
        days: [],
        hoursPerWeek: null
    }]));
    localStorage.removeItem("taskSyncAvailability");
    localStorage.removeItem("taskSyncMember3Availability");
    localStorage.removeItem("weeklyAvailability");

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
        </article>
    `;
    navigateTo("result");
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


function joinGroup() {
    const memberName = document.getElementById("memberName").value.trim();
    const enteredCode = document.getElementById("groupCode").value.trim().toUpperCase();

    if (!memberName || !enteredCode) {
        alert("Please fill in all fields.");
        return;
    }

    const savedGroup = JSON.parse(localStorage.getItem("taskSyncGroup"));

    if (!savedGroup || enteredCode !== savedGroup.code) {
        alert("Invalid group code. Please try again.");
        return;
    }

    localStorage.setItem("taskSyncMember", memberName);
    upsertTaskSyncMember(memberName, {
        role: memberName === savedGroup.leader ? "Leader" : "Member",
        groupCode: savedGroup.code
    });

    const result = document.getElementById("result");
    result.classList.add("join-success-result");
    result.classList.remove("group-created-result");

    result.innerHTML = `
        <button class="back-btn" type="button" onclick="showForm('join')">Back</button>
        <div class="join-success-heading">
            <span class="join-success-check" aria-hidden="true">✓</span>
            <div>
                <span class="join-success-kicker">GROUP JOINED</span>
                <h3>Welcome to TaskSync, ${memberName}!</h3>
                <p>You are now part of your academic team workspace.</p>
            </div>
        </div>
        <div class="join-success-details">
            <span class="join-success-label">YOUR GROUP</span>
            <strong>${savedGroup.name}</strong>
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
}

function openAvailability() {
    navigateTo("availabilityForm");
}


function submitAvailability() {
    const selectedDays = Array.from(
        document.querySelectorAll('input[name="availableDay"]:checked')
    ).map(day => day.value);

    const hours = Number(
        document.getElementById("availableHours").value
    );

    if (selectedDays.length === 0) {
        alert("Please select at least one available day.");
        return;
    }

    if (!Number.isInteger(hours) || hours < 1 || hours > 168) {
        alert("Please enter valid available hours (1–168).");
        return;
    }

    const availability = {
        member: localStorage.getItem("taskSyncMember"),
        days: selectedDays,
        hoursPerWeek: hours,
        groupCode: readTaskSyncJSON("taskSyncGroup", {})?.code || ""
    };

    localStorage.setItem(
        "taskSyncAvailability",
        JSON.stringify(availability)
    );
    upsertTaskSyncMember(availability.member, {
        role: availability.member === readTaskSyncJSON("taskSyncGroup", {})?.leader ? "Leader" : "Member",
        groupCode: availability.groupCode,
        days: selectedDays,
        hoursPerWeek: hours,
        availabilitySubmittedAt: new Date().toISOString()
    });

    const result = document.getElementById("availabilityResult");
    result.classList.add("availability-success-result");

    result.innerHTML = `
        <button class="back-btn" type="button" onclick="openAvailability()">Back</button>
        <div class="availability-success-heading">
            <span class="availability-success-check" aria-hidden="true">✓</span>
            <div>
                <span class="availability-success-kicker">AVAILABILITY SAVED</span>
                <h3>You're all set, ${availability.member}.</h3>
                <p>Your weekly availability is ready for your group leader to use in planning.</p>
            </div>
        </div>
        <div class="availability-success-summary">
            <div><span>AVAILABLE DAYS</span><strong>${selectedDays.join(", ")}</strong></div>
            <div><span>WEEKLY CAPACITY</span><strong>${hours} <small>hours / week</small></strong></div>
        </div>
        <p class="availability-success-note">You can update these details later if your schedule changes.</p>
        <button class="primary-btn full-btn availability-success-continue" onclick="goToDashboard()">
            Go to Dashboard
        </button>
    `;

    navigateTo("availabilityResult");
}



function goToDashboard() {
    const group = JSON.parse(
        localStorage.getItem("taskSyncGroup")
    );

    const availability = JSON.parse(
        localStorage.getItem("taskSyncAvailability")
    );

    const memberName = localStorage.getItem("taskSyncMember");

    if (!group || !availability || !memberName) {
        alert("Please complete your group and availability information first.");
        return;
    }

    navigateTo("dashboardScreen");

    // Display group information
    document.getElementById("dashboardGroupName").textContent = group.name;

    document.getElementById("dashboardMemberName").textContent = memberName;

    document.getElementById("profileIcon").textContent =
        memberName.charAt(0).toUpperCase();

    document.getElementById("groupCodeDisplay").textContent =
        "Group Code: " + group.code;

    document.getElementById("availabilityDisplay").textContent =
        availability.days.join(", ") +
        " | " + availability.hoursPerWeek + " hours/week";
}

function openAssignment() {
    navigateTo("assignmentScreen");
}

function backFromAssignment() {
    navigateTo("dashboardScreen");
}

function showComingSoon(feature) {
    alert(feature + " screen will be developed soon.");
}

function openUploadScreen() {
    navigateTo("uploadScreen");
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
    if (!isPdfFile(file)) {
        input.value = "";
        const fileName = document.getElementById("fileName");
        fileName.textContent = "Please drop a PDF file.";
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

function uploadAssignment() {
    const file = document.getElementById("assignmentFile").files[0];

    if (!file) {
        alert("Please select an assignment PDF first.");
        return;
    }

    if (!isPdfFile(file)) {
        alert("Please select a valid PDF file.");
        return;
    }

    localStorage.setItem("taskSyncAssignmentName", file.name);

    alert("PDF selected successfully! AI Analysis screen will be developed next.");
}

function approveAssignmentPlan() {
    localStorage.setItem("taskSyncPlanApproved", "true");

    alert("Assignment task plan approved successfully!");
    openAllocation();
}


function openPlanReview() {
    navigateTo("planReviewScreen");
}

function backToAssignment() {
    navigateTo("assignmentScreen");
}

function savePlan(silent = false) {
    const tasks = {
        research: document.getElementById("task1").value,
        design: document.getElementById("task2").value,
        development: document.getElementById("task3").value,
        testing: document.getElementById("task4").value
    };

    localStorage.setItem("taskSyncReviewedPlan", JSON.stringify(tasks));

    const reviewedTasks = Array.from(document.querySelectorAll("#planReviewScreen .review-task"))
        .map((card, index) => {
            const name = card.querySelector("h4")?.textContent.replace(/^\s*\d+\.\s*/, "").trim()
                || ["Research", "UI/UX Design", "Development", "Testing"][index]
                || `Task ${index + 1}`;
            const description = card.querySelector(`#task${index + 1}`)?.value.trim() || "";
            const hours = Number(card.querySelector(`#hours${index + 1}`)?.value);
            const subtasks = Array.from(card.querySelectorAll("li"), item => item.textContent.trim());
            const breakdownCard = document.querySelectorAll("#assignmentScreen .assignment-task")[index];
            const dependency = breakdownCard?.querySelector("small")?.textContent.replace(/^Dependency:\s*/i, "").trim() || "None";
            return { id: `task-${index + 1}`, name, description, hours, subtasks, dependency };
        });
    localStorage.setItem("taskSyncReviewedTasks", JSON.stringify(reviewedTasks));

    if (!silent) alert("Changes saved successfully!");
}

function approvePlan() {
    savePlan(true);

    localStorage.setItem("taskSyncPlanApproved", "true");

    alert("Assignment plan approved successfully. Review the task allocation next.");
    openAllocation();
}

function saveMemberAvailability() {
    const hours = Number(document.getElementById("weeklyHours").value);
    const notes = document.getElementById("availabilityNotes").value;

    if (!hours || hours < 1 || hours > 168) {
        alert("Please enter a valid number of hours (1–168).");
        return;
    }

    // Keep the current prototype keys in sync with the multi-member roster.
    localStorage.setItem("weeklyAvailability", hours);
    localStorage.setItem("availabilityNotes", notes);
    localStorage.setItem("taskSyncMember3Availability", hours);
    upsertTaskSyncMember("Member 3", {
        role: "Member",
        hoursPerWeek: hours,
        days: [],
        availabilityNotes: notes,
        availabilitySubmittedAt: new Date().toISOString()
    });

    alert("Your weekly availability has been submitted!");
    openAllocation();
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

function upsertTaskSyncMember(name, updates = {}) {
    const cleanName = String(name || "").trim();
    if (!cleanName) return null;
    const group = readTaskSyncJSON("taskSyncGroup", null);
    const groupCode = updates.groupCode || group?.code || "";
    const stored = readTaskSyncJSON("taskSyncMembers", []);
    const roster = Array.isArray(stored) ? stored.slice() : Array.isArray(stored?.members) ? stored.members.slice() : [];
    const matchingRoster = groupCode
        ? roster.filter(member => !member.groupCode || member.groupCode === groupCode)
        : roster;
    const existingIndex = matchingRoster.findIndex(member => String(member.name || member.memberName || "").toLowerCase() === cleanName.toLowerCase());
    const existing = existingIndex >= 0 ? matchingRoster[existingIndex] : null;
    const member = {
        ...(existing || {}),
        ...updates,
        id: existing?.id || `member-${Date.now()}-${matchingRoster.length + 1}`,
        name: cleanName,
        groupCode
    };
    if (existingIndex >= 0) matchingRoster[existingIndex] = member;
    else matchingRoster.push(member);
    localStorage.setItem("taskSyncMembers", JSON.stringify(matchingRoster));
    return member;
}

function escapeAllocationText(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
    })[character]);
}

function formatCapacity(hours) {
    return Number.isInteger(hours) ? String(hours) : hours.toFixed(1);
}

function getAllocationDeadlineDays() {
    const schedule = readTaskSyncJSON("taskSyncSchedule", {});
    const storedDeadline = localStorage.getItem("taskSyncDeadline")
        || localStorage.getItem("taskSyncAssignmentDeadline")
        || schedule?.deadline
        || "";
    if (!storedDeadline) return null;
    const deadline = new Date(`${String(storedDeadline).slice(0, 10)}T00:00:00`);
    if (Number.isNaN(deadline.getTime())) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const days = Math.ceil((deadline.getTime() - today.getTime()) / 86400000);
    return days < 0 ? 0 : Math.max(1, days);
}

function getExistingWorkload(name, id, source = {}) {
    const saved = readTaskSyncJSON("taskSyncExistingWorkload", {});
    const entry = Array.isArray(saved)
        ? saved.find(item => item.name === name || item.memberId === id)
        : saved?.[name] ?? saved?.[id];
    const sourceHours = source.currentWorkloadHours ?? source.currentWorkload ?? source.assignedHours ?? source.workloadHours;
    const value = typeof entry === "object" && entry !== null
        ? entry.hours ?? entry.workloadHours ?? entry.currentWorkloadHours
        : entry ?? sourceHours ?? 0;
    const hours = Number(value);
    return Number.isFinite(hours) && hours > 0 ? hours : 0;
}

function getAllocationMembers(deadlineDays) {
    const group = readTaskSyncJSON("taskSyncGroup", null);
    const groupCode = group?.code || "";
    const storedRoster = readTaskSyncJSON("taskSyncMembers", null);
    const savedRoster = Array.isArray(storedRoster)
        ? storedRoster
        : Array.isArray(storedRoster?.members)
            ? storedRoster.members
            : storedRoster && typeof storedRoster === "object"
                ? Object.entries(storedRoster).map(([name, member]) => ({ ...(member || {}), name: member?.name || name }))
                : null;
    const roster = savedRoster?.filter(source => !source?.groupCode || !groupCode || source.groupCode === groupCode) || null;
    const members = [];
    const upsert = (source, fallbackName = "") => {
        const name = String(source?.name ?? source?.memberName ?? source?.displayName ?? fallbackName).trim();
        if (!name) return;
        const availability = source?.availability && typeof source.availability === "object" ? source.availability : {};
        const rawHours = source?.hoursPerWeek ?? source?.weeklyHours ?? source?.availableHoursPerWeek ?? source?.availableHours
            ?? availability.hoursPerWeek ?? availability.weeklyHours ?? availability.availableHours ?? availability.hours;
        const parsedHours = rawHours === "" || rawHours == null ? null : Number(rawHours);
        const hoursPerWeek = Number.isFinite(parsedHours) && parsedHours >= 0 && parsedHours <= 168 ? parsedHours : null;
        const existing = members.find(member => member.name.toLowerCase() === name.toLowerCase());
        const member = existing || { id: String(source?.id || `member-${members.length + 1}`), name };
        member.name = name;
        if (hoursPerWeek !== null) member.hoursPerWeek = hoursPerWeek;
        else if (member.hoursPerWeek === undefined) member.hoursPerWeek = null;
        member.availableDays = source?.days ?? availability.days ?? member.availableDays ?? [];
        member.pending = member.hoursPerWeek === null;
        member.existingWorkload = getExistingWorkload(name, member.id, source || {});
        member.capacityHours = member.hoursPerWeek === null ? 0 : member.hoursPerWeek * deadlineDays / 7;
        member.baseRemaining = Math.max(0, member.capacityHours - member.existingWorkload);
        if (!existing) members.push(member);
    };

    if (roster?.length) roster.forEach(source => upsert(source));

    if (group?.leader) upsert({ name: group.leader, role: "Leader", groupCode: group.code });

    const joinedAvailability = readTaskSyncJSON("taskSyncAvailability", null);
    const joinedRecords = Array.isArray(joinedAvailability)
        ? joinedAvailability
        : Array.isArray(joinedAvailability?.members)
            ? joinedAvailability.members
            : [joinedAvailability];
    joinedRecords.forEach(record => {
        if (record?.member && record.hoursPerWeek
            && (!record.groupCode || !group?.code || record.groupCode === group.code)) {
            upsert(record, record.member);
        }
    });

    const member3Hours = localStorage.getItem("taskSyncMember3Availability")
        ?? localStorage.getItem("weeklyAvailability");
    const hasMember3Record = members.some(member => member.name.toLowerCase() === "member 3");
    if (!hasMember3Record && member3Hours !== null && Number(member3Hours) > 0) {
        upsert({ name: "Member 3", hoursPerWeek: Number(member3Hours) });
    }

    return members.map(member => {
        const capacityKnown = deadlineDays !== null && !member.pending;
        member.capacityHours = capacityKnown ? member.hoursPerWeek * deadlineDays / 7 : null;
        member.baseRemaining = capacityKnown ? Math.max(0, member.capacityHours - member.existingWorkload) : 0;
        member.capacityUnknown = deadlineDays === null && !member.pending;
        return member;
    });
}

function getAllocationTasks() {
    const savedTasks = readTaskSyncJSON("taskSyncReviewedTasks", null);
    const reviewedDescriptions = readTaskSyncJSON("taskSyncReviewedPlan", {});
    const sourceCards = Array.from(document.querySelectorAll("#assignmentScreen .assignment-task"));

    if (Array.isArray(savedTasks) && savedTasks.length) {
        return savedTasks.map((task, index) => ({
            id: String(task.id || `task-${index + 1}`),
            name: String(task.name || `Task ${index + 1}`),
            description: String(task.description || ""),
            hours: Number(task.hours) || 0,
            subtasks: Array.isArray(task.subtasks) ? task.subtasks.map(String) : [],
            dependency: String(task.dependency || "None")
        }));
    }

    return sourceCards.map((card, index) => {
        const id = `task-${index + 1}`;
        const title = card.querySelector(".task-heading h3")?.textContent.trim() || `Task ${index + 1}`;
        const name = title.replace(/^\s*\d+\.\s*/, "");
        const hourText = card.querySelector(".task-heading span")?.textContent || "";
        const description = reviewedDescriptions?.[name.toLowerCase().replace(/[^a-z]/g, "")]
            ?? reviewedDescriptions?.[["research", "design", "development", "testing"][index]]
            ?? card.querySelector("p")?.textContent.trim() ?? "";
        const dependencyText = card.querySelector("small")?.textContent || "Dependency: None";
        return {
            id,
            name,
            description,
            hours: Number(hourText.match(/[\d.]+/)?.[0]) || 0,
            subtasks: Array.from(card.querySelectorAll("li"), item => item.textContent.trim()),
            dependency: dependencyText.replace(/^Dependency:\s*/i, "").trim() || "None"
        };
    });
}

function updateAllocationDeadline(deadlineValue) {
    const schedule = readTaskSyncJSON("taskSyncSchedule", {}) || {};
    if (deadlineValue) {
        localStorage.setItem("taskSyncDeadline", deadlineValue);
        schedule.deadline = deadlineValue;
    } else {
        localStorage.removeItem("taskSyncDeadline");
        delete schedule.deadline;
    }
    localStorage.setItem("taskSyncSchedule", JSON.stringify(schedule));
    openAllocation();
}

function createAllocationSuggestions(tasks, members, previous = null) {
    const oldAssignments = new Map((previous?.assignments || []).map(item => [item.taskId, item.memberId]));
    const assignedHours = new Map(members.map(member => [member.id, 0]));
    const assignments = tasks.map(task => ({
        taskId: task.id,
        taskName: task.name,
        hours: task.hours,
        memberId: "",
        explanation: ""
    }));
    const order = tasks.map((task, index) => index).sort((a, b) => tasks[b].hours - tasks[a].hours || a - b);

    // Keep a previously approved review when reopening; otherwise greedily balance the largest tasks first.
    let preservedPrevious = false;
    if (oldAssignments.size) {
        const previousAllocationHours = new Map(members.map(member => [member.id, 0]));
        assignments.forEach(assignment => {
            const memberId = oldAssignments.get(assignment.taskId);
            const member = members.find(item => item.id === memberId || item.name === previous.assignments.find(old => old.taskId === assignment.taskId)?.memberName);
            if (member && !member.pending && member.capacityHours !== null) {
                assignment.memberId = member.id;
                previousAllocationHours.set(member.id, previousAllocationHours.get(member.id) + assignment.hours);
                assignment.explanation = "Previously approved assignment; review the updated capacity before approving again.";
            }
        });
        preservedPrevious = assignments.every(assignment => assignment.memberId)
            && members.every(member => previousAllocationHours.get(member.id) <= member.baseRemaining + 0.01);
        if (preservedPrevious) {
            previousAllocationHours.forEach((hours, memberId) => assignedHours.set(memberId, hours));
        } else {
            assignments.forEach(assignment => {
                assignment.memberId = "";
                assignment.explanation = "";
            });
        }
    }
    if (!preservedPrevious) {
        order.forEach(taskIndex => {
            const task = tasks[taskIndex];
            const candidates = members.filter(member => !member.pending && member.capacityHours !== null
                && member.baseRemaining - (assignedHours.get(member.id) || 0) >= task.hours);
            candidates.sort((a, b) => {
                const aLoad = (a.existingWorkload + assignedHours.get(a.id) + task.hours) / Math.max(1, a.capacityHours);
                const bLoad = (b.existingWorkload + assignedHours.get(b.id) + task.hours) / Math.max(1, b.capacityHours);
                return aLoad - bLoad || (b.baseRemaining - assignedHours.get(b.id)) - (a.baseRemaining - assignedHours.get(a.id));
            });
            const chosen = candidates[0];
            if (!chosen) return;
            const assignment = assignments[taskIndex];
            assignment.memberId = chosen.id;
            assignedHours.set(chosen.id, assignedHours.get(chosen.id) + task.hours);
            assignment.explanation = `${chosen.name} has enough capacity through the deadline and the lowest projected workload ratio for this task.`;
        });
    }

    return assignments;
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

function openAllocation() {
    navigateTo("allocationScreen");
    const deadlineDays = getAllocationDeadlineDays();
    const members = getAllocationMembers(deadlineDays);
    const tasks = getAllocationTasks();
    const previous = getApprovedTaskAllocation();
    const isPreviouslyApproved = previous?.status === "Approved" && Array.isArray(previous.assignments);
    currentAllocationReview = {
        deadlineDays,
        members,
        tasks,
        planApproved: localStorage.getItem("taskSyncPlanApproved") === "true",
        assignments: createAllocationSuggestions(tasks, members, isPreviouslyApproved ? previous : null)
    };
    renderAllocationReview();
}

function openMemberAvailability() {
    navigateTo("memberAvailabilityScreen");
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
            ${member.pending && member.name.toLowerCase() === "member 3" ? `<button class="member-availability-link" type="button" onclick="openMemberAvailability()">Submit hours</button>` : ""}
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

function openSchedule() {
    navigateTo("scheduleScreen");

    const savedSchedule = JSON.parse(localStorage.getItem("taskSyncSchedule") || "null");
    if (savedSchedule && savedSchedule.status === "Revised Schedule") {
        document.getElementById("scheduleType").textContent = savedSchedule.status;
        document.getElementById("developmentDuration").textContent = savedSchedule.development;
        document.getElementById("testingDuration").textContent = savedSchedule.testing;
    }

    const deadlineText = localStorage.getItem("taskSyncDeadline")
        || localStorage.getItem("taskSyncAssignmentDeadline")
        || savedSchedule?.deadline;
    const deadlineElement = document.getElementById("scheduleDeadline");
    if (deadlineElement) {
        const deadlineDate = deadlineText ? new Date(`${String(deadlineText).slice(0, 10)}T00:00:00`) : null;
        deadlineElement.textContent = deadlineDate && !Number.isNaN(deadlineDate.getTime())
            ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(deadlineDate)
            : "To be confirmed";
    }

    const allocation = getApprovedTaskAllocation();
    const approved = Boolean(allocation);
    for (let index = 0; index < 4; index += 1) {
        const assignee = document.getElementById(`scheduleAssignee${index + 1}`);
        if (!assignee) continue;
        const assignment = approved ? allocation.assignments[index] : null;
        assignee.textContent = assignment?.memberName || "Awaiting approved allocation";
    }
}

function backFromSchedule() {
    navigateTo("dashboardScreen");
}

function saveScheduleProgress() {
    const progress = {
        research: document.getElementById("status1").value,
        design: document.getElementById("status2").value,
        development: document.getElementById("status3").value,
        testing: document.getElementById("status4").value
    };

    localStorage.setItem(
        "taskSyncProgress",
        JSON.stringify(progress)
    );

    alert("Task progress updated successfully!");
}


function openReportDelay() {
    navigateTo("reportDelayScreen");
}

function backToSchedule() {
    navigateTo("scheduleScreen");
}

function submitDelayReport() {
    const task = document.getElementById("delayTask").value.trim();
    const date = document.getElementById("newCompletionDate").value;
    const reason = document.getElementById("delayReason").value.trim();

    if (!task || !date || !reason) {
        alert("Please complete all fields.");
        return;
    }

    const report = {
        task: task,
        newCompletionDate: date,
        reason: reason,
        status: "Pending Leader Review",
        submittedAt: new Date().toISOString()
    };

    localStorage.setItem("taskSyncDelayReport", JSON.stringify(report));
    openReplanningScreen();
}

function openReplanningScreen() {
    const report = JSON.parse(localStorage.getItem("taskSyncDelayReport") || "null");
    if (!report) {
        alert("Submit a delay report before reviewing a proposal.");
        return;
    }

    document.getElementById("proposalTask").textContent = report.task;
    document.getElementById("proposalReason").textContent = report.reason;

    const date = new Date(`${report.newCompletionDate}T00:00:00`);
    document.getElementById("proposalDate").textContent = Number.isNaN(date.getTime())
        ? report.newCompletionDate
        : new Intl.DateTimeFormat(undefined, { dateStyle: "long" }).format(date);

    const revisedFinishDay = 12;
    const demoDeadlineDay = 14;
    const daysBeforeDeadline = demoDeadlineDay - revisedFinishDay;
    const risk = daysBeforeDeadline > 1
        ? { label: "On Track", className: "risk-on-track" }
        : daysBeforeDeadline >= 0
            ? { label: "Tight", className: "risk-tight" }
            : { label: "At Risk", className: "risk-at-risk" };
    const riskElement = document.getElementById("scheduleRisk");
    riskElement.textContent = risk.label;
    riskElement.className = `risk-status ${risk.className}`;

    navigateTo("replanningScreen");
}

function approveRevisedSchedule() {
    const schedule = {
        status: "Revised Schedule",
        development: "Day 5 – Day 10",
        testing: "Day 11 – Day 12",
        approvedAt: new Date().toISOString()
    };
    localStorage.setItem("taskSyncSchedule", JSON.stringify(schedule));
    localStorage.setItem("taskSyncDelayReport", JSON.stringify({
        ...JSON.parse(localStorage.getItem("taskSyncDelayReport") || "{}"),
        status: "Approved"
    }));
    localStorage.setItem("taskSyncDelayReportStatus", "Approved");
    document.getElementById("scheduleType").textContent = schedule.status;
    document.getElementById("developmentDuration").textContent = schedule.development;
    document.getElementById("testingDuration").textContent = schedule.testing;
    alert("Revised schedule approved successfully.");
    navigateTo("approvedScheduleScreen");
}

function rejectRevisedSchedule() {
    localStorage.setItem("taskSyncDelayReportStatus", "Rejected");
    alert("Re-planning changes rejected. The original schedule remains unchanged.");
    backToSchedule();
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
