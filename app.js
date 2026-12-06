
function showForm(type) {
    document.getElementById("createForm").classList.add("hidden");
    document.getElementById("joinForm").classList.add("hidden");
    document.getElementById("result").classList.add("hidden");

    if (type === "create") {
        document.getElementById("createForm").classList.remove("hidden");
    } else {
        document.getElementById("joinForm").classList.remove("hidden");
    }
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

    if (memberName === "" || enteredCode === "") {
        alert("Please fill in all fields.");
        return;
    }

    const savedGroup = JSON.parse(localStorage.getItem("taskSyncGroup"));

    if (!savedGroup || enteredCode !== savedGroup.code) {
        alert("Invalid group code. Please check and try again.");
        return;
    }

    const result = document.getElementById("result");

    result.innerHTML = `
        <h3>Welcome to TaskSync!</h3>
        <p>Hello, <strong>${memberName}</strong>!</p>
        <p>You have successfully joined:</p>
        <strong>${savedGroup.name}</strong>
        <p>Your next step is to submit your weekly availability.</p>
    `;

    result.classList.remove("hidden");
}
