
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

    const result = document.getElementById("result");
    result.classList.remove("join-success-result");

    result.innerHTML = `
        <h3>Group Created Successfully!</h3>
        <p>Your group name: <strong>${groupName}</strong></p>
        <p>Share this invitation code with your members:</p>
        <span class="code">${code}</span>
        <p>Members can use this code to join your group.</p>
    `;
    navigateTo("result");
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

    const result = document.getElementById("result");
    result.classList.add("join-success-result");

    result.innerHTML = `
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
            Set Up Availability <span aria-hidden="true">→</span>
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
        hoursPerWeek: hours
    };

    localStorage.setItem(
        "taskSyncAvailability",
        JSON.stringify(availability)
    );

    const result = document.getElementById("availabilityResult");

    result.innerHTML = `
        <h3>Availability Submitted Successfully!</h3>
        <p>Member: <strong>${availability.member}</strong></p>
        <p>Available Days: ${selectedDays.join(", ")}</p>
        <p>Available Hours: <strong>${hours} hours per week</strong></p>
        <p>Your availability has been saved.</p>

        <button class="primary-btn full-btn" onclick="goToDashboard()">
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
}


function openPlanReview() {
    navigateTo("planReviewScreen");
}

function backToAssignment() {
    navigateTo("assignmentScreen");
}

function savePlan() {
    const tasks = {
        research: document.getElementById("task1").value,
        design: document.getElementById("task2").value,
        development: document.getElementById("task3").value,
        testing: document.getElementById("task4").value
    };

    localStorage.setItem("taskSyncReviewedPlan", JSON.stringify(tasks));

    alert("Changes saved successfully!");
}

function approvePlan() {
    savePlan();

    localStorage.setItem("taskSyncPlanApproved", "true");

    alert("Assignment plan approved successfully!");
}

function saveMemberAvailability() {
    const hours = Number(document.getElementById("weeklyHours").value);
    const notes = document.getElementById("availabilityNotes").value;

    if (!hours || hours < 1 || hours > 168) {
        alert("Please enter a valid number of hours (1–168).");
        return;
    }

    // Temporary storage for frontend testing
    localStorage.setItem("weeklyAvailability", hours);
    localStorage.setItem("availabilityNotes", notes);
    localStorage.setItem("taskSyncMember3Availability", hours);

    alert("Your weekly availability has been submitted!");
    openAllocation();
}

function openAllocation() {
    navigateTo("allocationScreen");
    refreshAllocationAvailability();
}

function openMemberAvailability() {
    navigateTo("memberAvailabilityScreen");
}

function backToAllocation() {
    openAllocation();
}

function isMember3AvailabilitySubmitted() {
    const savedHours = localStorage.getItem("taskSyncMember3Availability")
        ?? localStorage.getItem("weeklyAvailability");
    const hours = Number(savedHours);
    return savedHours !== null && Number.isInteger(hours) && hours >= 1 && hours <= 168;
}

function refreshAllocationAvailability() {
    const submitted = isMember3AvailabilitySubmitted();
    const savedHours = localStorage.getItem("taskSyncMember3Availability")
        ?? localStorage.getItem("weeklyAvailability");
    const hoursLabel = document.getElementById("member3AvailabilityHours");
    const statusBadge = document.getElementById("member3AvailabilityStatus");
    const memberCard = document.getElementById("member3AvailabilityCard");
    const summaryBadge = document.getElementById("allocationAvailabilitySummary");
    const approvalButton = document.getElementById("approveAllocationButton");
    const approvalMessage = document.getElementById("allocationApprovalMessage");
    const submitHoursButton = document.getElementById("openMemberAvailabilityButton");

    approvalButton.disabled = !submitted;
    if (submitted) {
        hoursLabel.textContent = `${Number(savedHours)} hours / week`;
        statusBadge.textContent = "Submitted";
        statusBadge.className = "availability-badge submitted-badge";
        memberCard.classList.remove("pending-member-card");
        summaryBadge.textContent = "All members submitted";
        summaryBadge.className = "allocation-summary-badge allocation-ready-badge";
        approvalMessage.textContent = "All required availability is submitted. Allocation is ready to approve.";
        approvalMessage.className = "allocation-approval-message approval-ready-message";
        submitHoursButton.classList.add("hidden");
    } else {
        hoursLabel.textContent = "Not submitted";
        statusBadge.textContent = "Pending";
        statusBadge.className = "availability-badge pending-badge";
        memberCard.classList.add("pending-member-card");
        summaryBadge.textContent = "1 member pending";
        summaryBadge.className = "allocation-summary-badge allocation-pending-badge";
        approvalMessage.textContent = "Submit Member 3's availability before approving this allocation.";
        approvalMessage.className = "allocation-approval-message";
        submitHoursButton.classList.remove("hidden");
    }
}

function approveAllocation() {
    if (!isMember3AvailabilitySubmitted()) {
        refreshAllocationAvailability();
        alert("Submit all required member availability before approving allocation.");
        return;
    }

    const allocation = {
        research: document.getElementById("allocation1").value,
        design: document.getElementById("allocation2").value,
        development: document.getElementById("allocation3").value
    };

    localStorage.setItem(
        "taskSyncAllocation",
        JSON.stringify(allocation)
    );

    alert("Task allocation approved successfully!");
}

function openSchedule() {
    navigateTo("scheduleScreen");

    const savedSchedule = JSON.parse(localStorage.getItem("taskSyncSchedule") || "null");
    if (savedSchedule && savedSchedule.status === "Revised Schedule") {
        document.getElementById("scheduleType").textContent = savedSchedule.status;
        document.getElementById("developmentDuration").textContent = savedSchedule.development;
        document.getElementById("testingDuration").textContent = savedSchedule.testing;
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
