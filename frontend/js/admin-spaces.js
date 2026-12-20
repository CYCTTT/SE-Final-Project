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
// 列表精簡顯示設定（方案 A：只顯示重點欄位，長內容點「編輯」檢視）
// -------------------------
const PREFERRED_TABLE_FIELDS = [
    "space_code",
    "code",
    "room_code",
    "name",
    "room_name",
    "building",
    "floor",
    "capacity",
    "space_type",
    "type",
    "status",
    "is_borrowable"
];

function getVisibleTableFields() {
    const preferred = PREFERRED_TABLE_FIELDS.filter(name =>
        fieldNames.includes(name)
    );
    return preferred.length > 0 ? preferred : fieldNames;
}


// -------------------------
// 統一教室代碼自然排序（升冪：管112 → 管113 → 管212）
// -------------------------
function getSpaceSortKey(space) {
    const keyField = ["space_code", "code", "room_code", "name", "room_name"].find(
        f => space[f] !== undefined && space[f] !== null && String(space[f]).trim() !== ""
    );
    return keyField ? String(space[keyField]).trim() : String(space[primaryKey] ?? "");
}

function sortSpacesAscending(list) {
    return [...list].sort((a, b) =>
        getSpaceSortKey(a).localeCompare(getSpaceSortKey(b), "zh-Hant", {
            numeric: true,
            sensitivity: "base"
        })
    );
}


// -------------------------
// 預設下拉建議選項（可點選也可自行輸入，兩頁統一）
// -------------------------
const DEFAULT_OPTIONS = {
    building: ["管理學院一號館", "管理學院二號館", "管理學院", "人文學院", "科技學院", "教育學院"],
    floor: ["B1", "1F", "2F", "3F", "4F", "5F"],
    status: ["可用", "維修中", "停用", "僅限預約"],
    space_type: ["一般教室", "電腦教室", "階梯教室", "會議室", "研討室", "實驗室"],
    type: ["一般教室", "電腦教室", "階梯教室", "會議室", "研討室", "實驗室"],
    manager: ["管理學院辦公室", "資管系辦", "財金系辦", "國企系辦", "經濟系辦"]
};

const FIELD_PLACEHOLDERS = {
    space_code: "例：管212",
    code: "例：管212",
    room_code: "例：管212",
    name: "例：管院 212 教室",
    room_name: "例：管院 212 教室",
    building: "選擇或輸入大樓",
    floor: "選擇或輸入樓層，例：2F",
    capacity: "例：40",
    space_type: "選擇或輸入空間類型",
    type: "選擇或輸入空間類型",
    equipment: "例：投影機、麥克風、冷氣",
    status: "選擇或輸入狀態",
    manager: "選擇或輸入管理單位",
    usage_notes: "借用注意事項或限制說明",
    description: "空間特色與環境介紹",
    image_url: "圖片網址或路徑"
};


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
// 欄位名稱（中文化）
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
        space_type: "空間類型",
        equipment: "教室設備",
        is_borrowable: "開放借用",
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


function getCheckboxText(name) {
    const texts = {
        is_borrowable: "允許使用者預約借用"
    };
    return texts[name] || "啟用";
}


function getDatalistOptions(fieldName) {
    const key = fieldName.toLowerCase();
    const defaults = DEFAULT_OPTIONS[key];
    if (!defaults) return null;

    // 合併「預設選項」與「資料庫現有值」，並去除重複與空白
    const existing = spaces
        .map(s => (s[fieldName] ?? "").toString().trim())
        .filter(Boolean);

    return Array.from(new Set([...defaults, ...existing]));
}


function isSystemField(name) {
    return [
        "created_at",
        "updated_at",
        "modified_at",
        "deleted_at"
    ].includes(name.toLowerCase());
}

async function checkAdmin() {
    const userData = await apiRequest("/auth/me");
    const user = userData.user || userData;

    if (user.role !== "admin") {
        throw new Error("目前帳號不是管理員，無法使用此頁面。");
    }

    initGlobalHeader(user);
    welcomeMessage.textContent = formatWelcomeText(user);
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
// 載入教室資料（統一升冪排序）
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

        spaces = sortSpacesAscending(result);

        renderTable();
        renderForm();

    } catch (error) {
        showMessage(error.message, "error");

    } finally {
        loadingMessage.classList.add("hidden");
    }
}


// -------------------------
// 狀態與布林標籤樣式
// -------------------------
function createBadge(text, variant) {
    const span = document.createElement("span");
    span.className = `badge badge-${variant}`;
    span.textContent = text;
    return span;
}

function renderCellContent(td, field, value) {
    if (value === null || value === undefined || value === "") {
        td.textContent = "-";
        return;
    }

    if (typeof value === "boolean") {
        td.appendChild(
            createBadge(value ? "是" : "否", value ? "success" : "neutral")
        );
        return;
    }

    if (field.toLowerCase() === "status") {
        const str = String(value).trim();
        let variant = "neutral";
        if (str === "可用" || str === "開放" || str === "開放中") {
            variant = "success";
        } else if (str.includes("維修") || str.includes("僅限")) {
            variant = "warning";
        } else if (str.includes("停用") || str.includes("關閉")) {
            variant = "danger";
        }
        td.appendChild(createBadge(str, variant));
        return;
    }

    if (field.toLowerCase() === "capacity") {
        td.textContent = `${value} 人`;
        return;
    }

    td.textContent = String(value);
}


// -------------------------
// 顯示教室表格（精簡重點欄位，升冪排序）
// -------------------------
function renderTable() {
    spaceTableHead.innerHTML = "";
    spaceTableBody.innerHTML = "";

    const visibleFields = getVisibleTableFields();

    if (visibleFields.length === 0) {
        emptyMessage.textContent = "無法取得 spaces 資料表欄位。";
        emptyMessage.classList.remove("hidden");
        return;
    }

    const headerRow = document.createElement("tr");

    visibleFields.forEach(field => {
        const th = document.createElement("th");
        th.textContent = getFieldLabel(field);
        headerRow.appendChild(th);
    });

    const actionHeader = document.createElement("th");
    actionHeader.textContent = "操作";
    headerRow.appendChild(actionHeader);

    spaceTableHead.appendChild(headerRow);

    const keyword = searchInput.value.trim().toLowerCase();

    // 搜尋仍支援所有欄位（包含設備、備註、介紹等）
    const filteredSpaces = spaces.filter(space =>
        Object.values(space).some(value =>
            String(value ?? "").toLowerCase().includes(keyword)
        )
    );

    filteredSpaces.forEach(space => {
        const tr = document.createElement("tr");

        visibleFields.forEach(field => {
            const td = document.createElement("td");
            renderCellContent(td, field, space[field]);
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
        const fieldKey = field.name.toLowerCase();
        const isLongText =
            fieldKey.includes("description") ||
            fieldKey.includes("notes") ||
            fieldKey.includes("remark");

        const wrapper = document.createElement("div");
        wrapper.className = isLongText
            ? "form-field full-width"
            : "form-field";

        const inputId = `field-${field.name}`;
        const label = document.createElement("label");
        label.htmlFor = inputId;
        label.textContent = getFieldLabel(field.name);

        const currentValue = space ? space[field.name] : null;
        const dataType = (field.data_type || "").toLowerCase();
        const isRequired = field.nullable === false && dataType !== "boolean";

        if (isRequired) {
            const requiredMark = document.createElement("span");
            requiredMark.className = "required-mark";
            requiredMark.textContent = "*";
            label.appendChild(requiredMark);
        }

        let input;
        let controlElement;
        let datalistEl = null;

        if (dataType === "boolean") {
            input = document.createElement("input");
            input.type = "checkbox";
            input.id = inputId;
            input.checked = currentValue === true;
            input.dataset.type = "boolean";

            const checkboxWrap = document.createElement("label");
            checkboxWrap.className = "checkbox-wrapper";
            checkboxWrap.htmlFor = inputId;

            const textSpan = document.createElement("span");
            textSpan.textContent = getCheckboxText(fieldKey);

            checkboxWrap.append(input, textSpan);
            controlElement = checkboxWrap;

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
            input.id = inputId;
            input.value = currentValue ?? "";
            input.dataset.type = "number";
            controlElement = input;

        } else if (
            dataType.includes("date") ||
            dataType.includes("timestamp")
        ) {
            input = document.createElement("input");
            input.type = "text";
            input.id = inputId;
            input.placeholder = "請依資料庫格式輸入日期或時間";
            input.value = currentValue ?? "";
            input.dataset.type = "string";
            controlElement = input;

        } else if (isLongText) {
            input = document.createElement("textarea");
            input.id = inputId;
            input.value = currentValue ?? "";
            input.dataset.type = "string";
            controlElement = input;

        } else {
            input = document.createElement("input");
            input.type = "text";
            input.id = inputId;
            input.value = currentValue ?? "";
            input.dataset.type = "string";

            // 支援下拉選單＋自由輸入（datalist）
            const options = getDatalistOptions(field.name);
            if (options && options.length > 0) {
                const listId = `datalist-${field.name}`;
                input.setAttribute("list", listId);

                datalistEl = document.createElement("datalist");
                datalistEl.id = listId;
                options.forEach(optValue => {
                    const opt = document.createElement("option");
                    opt.value = optValue;
                    datalistEl.appendChild(opt);
                });
            }

            controlElement = input;
        }

        input.name = field.name;

        if (!input.placeholder && FIELD_PLACEHOLDERS[fieldKey]) {
            input.placeholder = isRequired
                ? FIELD_PLACEHOLDERS[fieldKey]
                : `選填：${FIELD_PLACEHOLDERS[fieldKey]}`;
        }

        if (isRequired) {
            input.required = true;
        }

        wrapper.append(label, controlElement);
        if (datalistEl) {
            wrapper.appendChild(datalistEl);
        }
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
        formDescription.textContent = "請填寫新教室資料（標示 * 為必填）。";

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

    const formPanel = document.getElementById("formPanel");
    if (window.innerWidth <= 1080) {
        formPanel.scrollIntoView({ behavior: "smooth" });
    } else {
        formPanel.scrollTop = 0;
    }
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
