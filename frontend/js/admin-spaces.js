
const API_BASE = "http://127.0.0.1:8000";

let spaces = [];
let fieldNames = [];
let primaryKey = null;
let editingId = null;

const message = document.getElementById("message");
const welcomeMessage = document.getElementById("welcomeMessage");

const spaceTable = document.getElementById("spaceTable");
const spaceTableHead = document.getElementById("spaceTableHead");
const spaceTableBody = document.getElementById("spaceTableBody");

const loadingMessage = document.getElementById("loadingMessage");
const emptyMessage = document.getElementById("emptyMessage");

const spaceForm = document.getElementById("spaceForm");
const formFields = document.getElementById("formFields");
const formTitle = document.getElementById("formTitle");
const formDescription = document.getElementById("formDescription");

const submitButton = document.getElementById("submitButton");
const cancelButton = document.getElementById("cancelButton");

const searchInput = document.getElementById("searchInput");


// -------------------------
// API 請求
// -------------------------
async function apiRequest(path, options = {}) {
    const response = await fetch(`${API_BASE}${path}`, {
        ...options,
        credentials: "include",
        headers: {
            "Content-Type": "application/json",
            ...options.headers
        }
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(
            result.detail || `請求失敗：${response.status}`
        );
    }

    return result;
}


// -------------------------
// 顯示訊息
// -------------------------
function showMessage(text, type = "success") {
    message.textContent = text;
    message.className = `message ${type}`;

    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });
}


// -------------------------
// 判斷主鍵欄位
// -------------------------
function detectPrimaryKey(row) {
    const candidates = [
        "id",
        "space_id",
        "space_code",
        "code",
        "room_id",
        "room_code"
    ];

    return candidates.find(key =>
        Object.prototype.hasOwnProperty.call(row, key)
    ) || Object.keys(row)[0];
}


// -------------------------
// 判斷是否為系統時間欄位
// -------------------------
function isSystemField(name) {
    return [
        "created_at",
        "updated_at",
        "modified_at",
        "deleted_at"
    ].includes(name.toLowerCase());
}


// -------------------------
// 欄位顯示名稱
// -------------------------
function getFieldLabel(name) {
    const labels = {
        id: "資料編號",
        space_id: "空間編號",
        space_code: "教室代碼",
        code: "教室代碼",
        room_code: "教室代碼",
        name: "教室名稱",
        room_name: "教室名稱",
        floor: "樓層",
        type: "空間類型",
        capacity: "容納人數",
        manager: "管理單位",
        usage_notes: "使用備註",
        description: "空間介紹",
        location: "位置"
    };

    return labels[name] || name;
}


// -------------------------
// 管理員身分檢查
// -------------------------
async function checkAdmin() {
    try {
        const user = await apiRequest("/auth/me");

        if (user.role !== "admin") {
            throw new Error("目前帳號不是管理員，無法使用此頁面。");
        }

        welcomeMessage.textContent =
            `管理員：${user.username}`;

    } catch (error) {
        showMessage(error.message || "請先登入管理員帳號", "error");

        spaceForm.classList.add("hidden");

        setTimeout(() => {
            window.location.href = "login.html";
        }, 1800);

        throw error;
    }
}


// -------------------------
// 載入教室資料
// -------------------------
async function loadSpaces() {
    loadingMessage.classList.remove("hidden");
    spaceTable.classList.add("hidden");
    emptyMessage.classList.add("hidden");

    try {
        spaces = await apiRequest("/spaces");

        if (!Array.isArray(spaces)) {
            throw new Error("後端回傳的教室資料格式不正確");
        }

        if (spaces.length > 0) {
            fieldNames = Object.keys(spaces[0]);
            primaryKey = detectPrimaryKey(spaces[0]);
        } else {
            fieldNames = [];
            primaryKey = null;
        }

        renderTable();
        renderForm();

    } catch (error) {
        showMessage(error.message, "error");
    } finally {
        loadingMessage.classList.add("hidden");
    }
}


// -------------------------
// 顯示教室表格
// -------------------------
function renderTable() {
    spaceTableHead.innerHTML = "";
    spaceTableBody.innerHTML = "";

    if (spaces.length === 0) {
        emptyMessage.textContent =
            "目前沒有教室資料，或無法從資料中判斷欄位。";

        emptyMessage.classList.remove("hidden");
        spaceTable.classList.add("hidden");
        return;
    }

    const headerRow = document.createElement("tr");

    fieldNames.forEach(field => {
        const th = document.createElement("th");
        th.textContent = getFieldLabel(field);
        headerRow.appendChild(th);
    });

    const actionHeader = document.createElement("th");
    actionHeader.textContent = "操作";
    headerRow.appendChild(actionHeader);

    spaceTableHead.appendChild(headerRow);

    const keyword = searchInput.value.trim().toLowerCase();

    const filteredSpaces = spaces.filter(space =>
        Object.values(space).some(value =>
            String(value ?? "").toLowerCase().includes(keyword)
        )
    );

    filteredSpaces.forEach(space => {
        const tr = document.createElement("tr");

        fieldNames.forEach(field => {
            const td = document.createElement("td");
            const value = space[field];

            td.textContent =
                value === null || value === undefined
                    ? "-"
                    : String(value);

            tr.appendChild(td);
        });

        const actionCell = document.createElement("td");
        actionCell.className = "actions";

        const editButton = document.createElement("button");
        editButton.textContent = "編輯";
        editButton.className = "edit";

        editButton.addEventListener("click", () => {
            startEdit(space);
        });

        const deleteButton = document.createElement("button");
        deleteButton.textContent = "刪除";
        deleteButton.className = "danger";

        deleteButton.addEventListener("click", () => {
            deleteSpace(space);
        });

        actionCell.append(editButton, deleteButton);
        tr.appendChild(actionCell);

        spaceTableBody.appendChild(tr);
    });

    spaceTable.classList.remove("hidden");

    if (filteredSpaces.length === 0) {
        emptyMessage.textContent = "找不到符合條件的教室。";
        emptyMessage.classList.remove("hidden");
    }
}


// -------------------------
// 產生表單欄位
// -------------------------
function renderForm(space = null) {
    formFields.innerHTML = "";

    if (fieldNames.length === 0) {
        formDescription.textContent =
            "目前無法取得資料表欄位。請先確認 spaces 資料表是否有資料。";
        submitButton.disabled = true;
        return;
    }

    submitButton.disabled = false;

    const sample = space || spaces[0];

    const editableFields = fieldNames.filter(field => {
        if (field === primaryKey) return false;
        if (isSystemField(field)) return false;
        return true;
    });

    editableFields.forEach(field => {
        const wrapper = document.createElement("div");
        wrapper.className = "form-field";

        const label = document.createElement("label");
        label.textContent = getFieldLabel(field);

        const currentValue = space
            ? space[field]
            : "";

        const sampleValue = sample[field];

        let input;

        if (
            typeof sampleValue === "boolean" ||
            typeof currentValue === "boolean"
        ) {
            input = document.createElement("input");
            input.type = "checkbox";
            input.checked = Boolean(currentValue);
            input.dataset.type = "boolean";

        } else if (
            typeof sampleValue === "number" ||
            typeof currentValue === "number"
        ) {
            input = document.createElement("input");
            input.type = "number";
            input.step = "any";
            input.value = currentValue ?? "";
            input.dataset.type = "number";

        } else if (
            field.toLowerCase().includes("description") ||
            field.toLowerCase().includes("notes")
        ) {
            input = document.createElement("textarea");
            input.value = currentValue ?? "";
            input.dataset.type = "string";

        } else {
            input = document.createElement("input");
            input.type = "text";
            input.value = currentValue ?? "";
            input.dataset.type = "string";
        }

        input.name = field;

        wrapper.append(label, input);
        formFields.appendChild(wrapper);
    });

    if (space) {
        formTitle.textContent = "編輯教室";
        formDescription.textContent =
            `正在修改資料：${space[primaryKey]}`;
        submitButton.textContent = "儲存修改";
        cancelButton.classList.remove("hidden");
    } else {
        formTitle.textContent = "新增教室";
        formDescription.textContent =
            "請填寫新教室資料。";
        submitButton.textContent = "新增教室";
        cancelButton.classList.add("hidden");
    }
}


// -------------------------
// 取得表單資料
// -------------------------
function getFormData() {
    const data = {};

    const inputs = formFields.querySelectorAll("input, textarea");

    inputs.forEach(input => {
        if (input.dataset.type === "boolean") {
            data[input.name] = input.checked;

        } else if (input.dataset.type === "number") {
            if (input.value.trim() !== "") {
                data[input.name] = Number(input.value);
            } else {
                data[input.name] = null;
            }

        } else {
            data[input.name] = input.value.trim();
        }
    });

    return data;
}


// -------------------------
// 新增教室
// -------------------------
async function createSpace(data) {
    try {
        await apiRequest("/spaces", {
            method: "POST",
            body: JSON.stringify(data)
        });

        showMessage("教室新增成功！");
        resetForm();
        await loadSpaces();

    } catch (error) {
        showMessage(error.message, "error");
    }
}


// -------------------------
// 開始編輯
// -------------------------
function startEdit(space) {
    editingId = space[primaryKey];

    renderForm(space);

    document.getElementById("formPanel").scrollIntoView({
        behavior: "smooth"
    });
}


// -------------------------
// 修改教室
// -------------------------
async function updateSpace(data) {
    try {
        const id = encodeURIComponent(editingId);

        await apiRequest(`/spaces/${id}`, {
            method: "PUT",
            body: JSON.stringify(data)
        });

        showMessage("教室修改成功！");
        resetForm();
        await loadSpaces();

    } catch (error) {
        showMessage(error.message, "error");
    }
}


// -------------------------
// 刪除教室
// -------------------------
async function deleteSpace(space) {
    const id = space[primaryKey];

    const confirmed = confirm(
        `確定要刪除「${id}」這筆教室資料嗎？\n此操作無法直接復原。`
    );

    if (!confirmed) return;

    try {
        await apiRequest(
            `/spaces/${encodeURIComponent(id)}`,
            { method: "DELETE" }
        );

        showMessage("教室刪除成功！");
        await loadSpaces();

    } catch (error) {
        showMessage(error.message, "error");
    }
}


// -------------------------
// 重設表單
// -------------------------
function resetForm() {
    editingId = null;
    spaceForm.reset();
    renderForm();
}


// -------------------------
// 表單送出
// -------------------------
spaceForm.addEventListener("submit", async event => {
    event.preventDefault();

    const data = getFormData();

    if (editingId !== null) {
        await updateSpace(data);
    } else {
        await createSpace(data);
    }
});


// -------------------------
// 按鈕事件
// -------------------------
cancelButton.addEventListener("click", resetForm);

document.getElementById("refreshButton")
    .addEventListener("click", loadSpaces);

searchInput.addEventListener("input", renderTable);

document.getElementById("backButton")
    .addEventListener("click", () => {
        window.location.href = "admin.html";
    });

document.getElementById("logoutButton")
    .addEventListener("click", async () => {
        try {
            await apiRequest("/auth/logout", {
                method: "POST"
            });

            window.location.href = "login.html";

        } catch (error) {
            showMessage(error.message, "error");
        }
    });


// -------------------------
// 初始化
// -------------------------
async function init() {
    try {
        await checkAdmin();
        await loadSpaces();
    } catch (error) {
        console.error(error);
    }
}

init();
