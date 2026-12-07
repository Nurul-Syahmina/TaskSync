
function showForm(type) {
    document.querySelector(".welcome").classList.remove("hidden");

    document.getElementById("createForm").classList.add("hidden");
    document.getElementById("joinForm").classList.add("hidden");
    document.getElementById("result").classList.add("hidden");
    document.getElementById("availabilityForm").classList.add("hidden");
    document.getElementById("availabilityResult").classList.add("hidden");

    if (type === "create") {
        document.getElementById("createForm").classList.remove("hidden");
    } 
    else if (type === "join") {
        document.getElementById("joinForm").classList.remove("hidden");
    }
}

function backToJoinSuccess() {
    document.getElementById("availabilityForm").classList.add("hidden");
    document.getElementById("result").classList.remove("hidden");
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

    result.innerHTML = `
        <h3>Group Created Successfully!</h3>
        <p>Your group name: <strong>${groupName}</strong></p>
        <p>Share this invitation code with your members:</p>
        <span class="code">${code}</span>
        <p>Members can use this code to join your group.</p>
    `;

    result.classList.remove("hidden");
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

    // Hide Join Form and Welcome Screen
    document.querySelector(".welcome").classList.add("hidden");
    document.getElementById("joinForm").classList.add("hidden");
    document.getElementById("createForm").classList.add("hidden");

    // Show success screen only
    const result = document.getElementById("result");

    result.innerHTML = `
        <h3>Welcome to TaskSync!</h3>
        <p>Hello, <strong>${memberName}</strong>!</p>
        <p>You have successfully joined:</p>
        <strong>${savedGroup.name}</strong>
        <p>Your next step is to submit your weekly availability.</p>

        <button class="primary-btn full-btn" onclick="openAvailability()">
            Continue
        </button>
    `;

    result.classList.remove("hidden");
}

function openAvailability() {
    document.getElementById("joinForm").classList.add("hidden");
    document.getElementById("result").classList.add("hidden");

    document.getElementById("availabilityForm").classList.remove("hidden");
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

    document.getElementById("availabilityForm").classList.add("hidden");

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

    result.classList.remove("hidden");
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

    // Hide previous screens
    document.querySelector(".welcome").classList.add("hidden");
    document.getElementById("formSection").classList.add("hidden");

    // Activate dashboard layout
    document.querySelector(".container").classList.add("dashboard-active");

    // Show dashboard
    document.getElementById("dashboardScreen").classList.remove("hidden");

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
    document.getElementById("dashboardScreen").classList.add("hidden");
    document.getElementById("assignmentScreen").classList.remove("hidden");
}

function backFromAssignment() {
    document.getElementById("assignmentScreen").classList.add("hidden");
    document.getElementById("dashboardScreen").classList.remove("hidden");
}

function showComingSoon(feature) {
    alert(feature + " screen will be developed soon.");
}

function openUploadScreen() {
    document.getElementById("dashboardScreen").classList.add("hidden");

    document.getElementById("uploadScreen").classList.remove("hidden");
}

function backToDashboard() {
    document.getElementById("uploadScreen").classList.add("hidden");

    document.getElementById("dashboardScreen").classList.remove("hidden");
}

function showFileName() {
    const file = document.getElementById("assignmentFile").files[0];

    if (file) {
        document.getElementById("fileName").textContent = file.name;
    }
}

function uploadAssignment() {
    const file = document.getElementById("assignmentFile").files[0];

    if (!file) {
        alert("Please select an assignment PDF first.");
        return;
    }

    if (file.type !== "application/pdf") {
        alert("Please upload a PDF file only.");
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
    document.getElementById("assignmentScreen").classList.add("hidden");
    document.getElementById("planReviewScreen").classList.remove("hidden");
}

function backToAssignment() {
    document.getElementById("planReviewScreen").classList.add("hidden");
    document.getElementById("assignmentScreen").classList.remove("hidden");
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

    alert("Your weekly availability has been submitted!");
}

function openAllocation() {
    document.getElementById("dashboardScreen").classList.add("hidden");

    document.getElementById("allocationScreen").classList.remove("hidden");
}

function approveAllocation() {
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
    document.getElementById("dashboardScreen").classList.add("hidden");
    document.getElementById("scheduleScreen").classList.remove("hidden");
}

function backFromSchedule() {
    document.getElementById("scheduleScreen").classList.add("hidden");
    document.getElementById("dashboardScreen").classList.remove("hidden");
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
    document.getElementById("dashboardScreen").classList.add("hidden");
    document.getElementById("assignmentScreen").classList.add("hidden");
    document.getElementById("scheduleScreen").classList.add("hidden");

    document.getElementById("reportDelayScreen").classList.remove("hidden");

    window.scrollTo(0, 0);
}

function backToSchedule() {
    document.getElementById("reportDelayScreen").classList.add("hidden");
    document.getElementById("scheduleScreen").classList.remove("hidden");
}

function submitDelayReport() {
    const task = document.getElementById("delayTask").value;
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
        status: "Pending Leader Review"
    };

    localStorage.setItem("taskSyncDelayReport", JSON.stringify(report));

    alert("Delay report submitted successfully!");

    document.getElementById("delayTask").value = "";
    document.getElementById("newCompletionDate").value = "";
    document.getElementById("delayReason").value = "";

    backToSchedule();
}
