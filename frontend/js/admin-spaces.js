
// 使用 FastAPI 同源網址；若使用 Live Server，則連接 8000 port
const API_BASE =
    location.port === "5500"
        ? `http://${location.hostname}:8000`
        : "";

let spaces = [];
let fieldNames = [];
let fieldDefinitions = [];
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
            ...(options.body ? { "Content-Type": "application/json" } : {}),
            ...options.headers
        }
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(
            result.detail || result.message || `請求失敗：${response.status}`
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
// 欄位名稱
// -------------------------
function getFieldLabel(name) {
    const labels = {
        id: "資料編號",
        space_id: "空間編號",
        space_code: "教室代碼",
        code: "教室代碼",
        room_id: "教室編號",
        room_code: "教室代碼",
        name: "教室名稱",
        room_name: "教室名稱",
        floor: "樓層",
        type: "空間類型",
        capacity: "容納人數",
        manager: "管理單位",
        usage_notes: "使用備註",
        description: "空間介紹",
        location: "位置",
        building: "大樓",
        status: "狀態",
        image: "照片",
        image_url: "照片網址"
    };

    return labels[name] || name;
}


function isSystemField(name) {
    return [
        "created_at",
        "updated_at",
        "modified_at",
        "deleted_at"
    ].includes(name.toLowerCase());
}


// -------------------------
// 管理員身分檢查
// -------------------------
async function checkAdmin() {
    const userData = await apiRequest("/auth/me");

    const user = userData.user || userData;

    if (user.role !== "admin") {
        throw new Error("目前帳號不是管理員，無法使用此頁面。");
    }

    welcomeMessage.textContent =
        `管理員：${user.username || user.email || "管理員"}`;
}


// -------------------------
// 讀取資料表結構
// -------------------------
async function loadSchema() {
    const schema = await apiRequest("/spaces/schema");

    primaryKey = schema.primary_key;

    fieldDefinitions = schema.fields || [];

    fieldNames = fieldDefinitions.map(field => field.name);
}


// -------------------------
// 載入教室資料
// -------------------------
async function loadSpaces() {
    loadingMessage.classList.remove("hidden");
    spaceTable.classList.add("hidden");
    emptyMessage.classList.add("hidden");

    try {
        await loadSchema();

        const result = await apiRequest("/spaces");

        if (!Array.isArray(result)) {
            throw new Error("後端回傳的教室資料格式不正確");
        }

        spaces = result;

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

    if (fieldNames.length === 0) {
        emptyMessage.textContent = "無法取得 spaces 資料表欄位。";
        emptyMessage.classList.remove("hidden");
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
        editButton.type = "button";
        editButton.textContent = "編輯";
        editButton.className = "edit";

        editButton.addEventListener("click", () => {
            startEdit(space);
        });

        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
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
        emptyMessage.textContent =
            spaces.length === 0
                ? "目前沒有教室資料，可以直接新增。"
                : "找不到符合條件的教室。";

        emptyMessage.classList.remove("hidden");
    } else {
        emptyMessage.classList.add("hidden");
    }
}


// -------------------------
// 產生表單欄位
// -------------------------
function renderForm(space = null) {
    formFields.innerHTML = "";

    if (fieldDefinitions.length === 0) {
        formDescription.textContent =
            "目前無法取得資料表欄位，請確認 spaces 資料表。";

        submitButton.disabled = true;
        return;
    }

    const editableFields = fieldDefinitions.filter(field => {
        if (field.name === primaryKey) return false;
        if (isSystemField(field.name)) return false;
        if (field.identity === "YES") return false;
        if (field.generated !== "NEVER") return false;

        return true;
    });

    if (editableFields.length === 0) {
        formDescription.textContent = "目前沒有可編輯的欄位。";
        submitButton.disabled = true;
        return;
    }

    submitButton.disabled = false;

    editableFields.forEach(field => {
        const wrapper = document.createElement("div");
        wrapper.className = "form-field";

        const label = document.createElement("label");
        label.textContent = getFieldLabel(field.name);

        const currentValue = space ? space[field.name] : null;
        const dataType = (field.data_type || "").toLowerCase();

        let input;

        if (dataType === "boolean") {
            input = document.createElement("input");
            input.type = "checkbox";
            input.checked = currentValue === true;
            input.dataset.type = "boolean";

        } else if (
            [
                "smallint",
                "integer",
                "bigint",
                "numeric",
                "decimal",
                "real",
                "double precision"
            ].includes(dataType)
        ) {
            input = document.createElement("input");
            input.type = "number";
            input.step = "any";
            input.value = currentValue ?? "";
            input.dataset.type = "number";

        } else if (
            dataType.includes("date") ||
            dataType.includes("timestamp")
        ) {
            input = document.createElement("input");
            input.type = "text";
            input.placeholder = "請依資料庫格式輸入日期或時間";
            input.value = currentValue ?? "";
            input.dataset.type = "string";

        } else if (
            field.name.toLowerCase().includes("description") ||
            field.name.toLowerCase().includes("notes") ||
            field.name.toLowerCase().includes("remark")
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

        input.name = field.name;

        if (field.nullable === false && dataType !== "boolean") {
            input.required = true;
        }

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
        formDescription.textContent = "請填寫新教室資料。";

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
            data[input.name] =
                input.value.trim() === ""
                    ? null
                    : Number(input.value);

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
    submitButton.disabled = true;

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

    } finally {
        submitButton.disabled = false;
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
    submitButton.disabled = true;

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

    } finally {
        submitButton.disabled = false;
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

        showMessage(
            error.message || "管理員驗證失敗，請重新登入。",
            "error"
        );

        spaceForm.classList.add("hidden");

        setTimeout(() => {
            window.location.href = "login.html";
        }, 1800);
    }
}

init();
