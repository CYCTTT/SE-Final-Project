// API_URL 由 js/common.js 提供

const STATUS_LABELS = {
    pending: "待審核",
    approved: "已核准（待領用）",
    borrowed: "已領用（借出中）",
    cancel_requested: "取消審核中",
    rejected: "已駁回",
    cancelled: "已取消",
    returned: "已歸還",
    active: "開放中",
    maintenance: "維護中",
    inactive: "已停用"
};

const welcomeMessage = document.getElementById("welcomeMessage");
const backButton = document.getElementById("backButton");
const logoutButton = document.getElementById("logoutButton");

const mainTabButtons = document.querySelectorAll(".main-tab-btn");
const tabPanels = {
    requests: document.getElementById("requestsTabPanel"),
    spaces: document.getElementById("spacesTabPanel"),
    items: document.getElementById("itemsTabPanel")
};
const pendingTabBadge = document.getElementById("pendingTabBadge");
const spacesTabCount = document.getElementById("spacesTabCount");
const itemsTabCount = document.getElementById("itemsTabCount");

const statusTabButtons = document.querySelectorAll(".status-tab-btn");
const typeFilter = document.getElementById("typeFilter");
const searchInput = document.getElementById("searchInput");
const dateFromFilter = document.getElementById("dateFromFilter");
const dateToFilter = document.getElementById("dateToFilter");
const resetFiltersButton = document.getElementById("resetFiltersButton");
const refreshRequestsButton = document.getElementById("refreshRequestsButton");
const requestsMessage = document.getElementById("requestsMessage");
const requestsTableBody = document.getElementById("requestsTableBody");

const refreshResourcesButton = document.getElementById("refreshResourcesButton");
const refreshItemsButton = document.getElementById("refreshItemsButton");
const createSpaceForm = document.getElementById("createSpaceForm");
const spacesTableBody = document.getElementById("spacesTableBody");
const createItemForm = document.getElementById("createItemForm");
const itemsTableBody = document.getElementById("itemsTableBody");

let allRequests = [];
let currentStatusFilter = "pending";

// =========================
// 分頁切換
// =========================
function switchMainTab(tabName) {
    mainTabButtons.forEach(btn => {
        btn.classList.toggle("is-active", btn.dataset.tab === tabName);
    });
    Object.entries(tabPanels).forEach(([key, panel]) => {
        panel.hidden = key !== tabName;
    });
}

mainTabButtons.forEach(btn => {
    btn.addEventListener("click", () => switchMainTab(btn.dataset.tab));
});

// =========================
// 驗證與共用工具
// =========================
async function checkAdmin() {
    const data = await requireAuth("admin");
    if (!data) {
        return false;
    }
    welcomeMessage.textContent = formatWelcomeText(currentUser);
    return true;
}

function createBadge(status) {
    const span = document.createElement("span");
    span.className = `badge badge-${status}`;
    span.textContent = STATUS_LABELS[status] || status;
    return span;
}

function updateStatusCounts() {
    const counts = {
        pending: 0,
        approved: 0,
        borrowed: 0,
        cancel_requested: 0,
        returned: 0,
        rejected: 0,
        cancelled: 0,
        all: allRequests.length
    };

    allRequests.forEach(req => {
        if (Object.prototype.hasOwnProperty.call(counts, req.status)) {
            counts[req.status] += 1;
        }
    });

    Object.entries(counts).forEach(([status, count]) => {
        const el = document.querySelector(`[data-count-for="${status}"]`);
        if (el) {
            el.textContent = String(count);
        }
    });

    const needActionCount = counts.pending + counts.cancel_requested;
    pendingTabBadge.textContent = String(needActionCount);
    pendingTabBadge.hidden = needActionCount === 0;
}

// =========================
// 載入與多條件篩選借用申請
// =========================
async function loadRequests() {
    requestsMessage.textContent = "正在載入借用申請...";
    requestsTableBody.innerHTML = "";

    try {
        const response = await fetch(`${API_URL}/borrow/admin/requests?status=all&target_type=all`, {
            credentials: "include"
        });
        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.detail || "無法取得借用申請");
        }

        allRequests = Array.isArray(data) ? data : [];
        updateStatusCounts();
        renderFilteredRequests();
    } catch (error) {
        requestsMessage.textContent = error.message;
    }
}

function renderFilteredRequests() {
    requestsTableBody.innerHTML = "";

    const selectedType = typeFilter.value;
    const keyword = searchInput.value.trim().toLowerCase();
    const dateFrom = dateFromFilter.value;
    const dateTo = dateToFilter.value;

    const filtered = allRequests.filter(req => {
        if (currentStatusFilter !== "all" && req.status !== currentStatusFilter) {
            return false;
        }
        if (selectedType !== "all" && req.target_type !== selectedType) {
            return false;
        }
        if (dateFrom && req.borrow_date < dateFrom) {
            return false;
        }
        if (dateTo && req.borrow_date > dateTo) {
            return false;
        }
        if (keyword) {
            const searchable = [
                `#${req.id}`,
                req.applicant_name,
                req.applicant_username,
                req.applicant_student_id,
                req.target_code,
                req.target_name,
                req.purpose,
                req.contact_phone,
                req.admin_note
            ].filter(Boolean).join(" ").toLowerCase();
            if (!searchable.includes(keyword)) {
                return false;
            }
        }
        return true;
    });

    if (filtered.length === 0) {
        requestsMessage.textContent = "目前沒有符合條件的借用申請。";
        return;
    }

    requestsMessage.textContent = `符合條件：共 ${filtered.length} 筆（總申請數 ${allRequests.length} 筆）`;

    filtered.forEach(req => {
        const tr = document.createElement("tr");

        const idTd = document.createElement("td");
        idTd.textContent = `#${req.id}`;

        const applicantTd = document.createElement("td");
        applicantTd.textContent = `${req.applicant_name} (${req.applicant_username} / ${req.applicant_student_id})`;

        const typeTd = document.createElement("td");
        typeTd.textContent = req.target_type === "space" ? "空間" : "物品";

        const itemTd = document.createElement("td");
        itemTd.textContent = `${req.target_code} ${req.target_name}`;

        const qtyTd = document.createElement("td");
        qtyTd.textContent = String(req.quantity);

        const timeTd = document.createElement("td");
        timeTd.textContent = `${req.borrow_date} ${req.start_time}-${req.end_time}`;

        const purposeTd = document.createElement("td");
        purposeTd.textContent = req.contact_phone
            ? `${req.purpose}（${req.contact_phone}）`
            : req.purpose;

        const statusTd = document.createElement("td");
        statusTd.appendChild(createBadge(req.status));

        const noteTd = document.createElement("td");
        noteTd.textContent = req.admin_note || "—";

        const actionTd = document.createElement("td");
        if (req.status === "pending") {
            const approveBtn = document.createElement("button");
            approveBtn.type = "button";
            approveBtn.className = "approve-button";
            approveBtn.textContent = "核准";
            approveBtn.addEventListener("click", () => openReviewModal(req, "approve"));

            const rejectBtn = document.createElement("button");
            rejectBtn.type = "button";
            rejectBtn.className = "reject-button";
            rejectBtn.textContent = "駁回";
            rejectBtn.addEventListener("click", () => openReviewModal(req, "reject"));

            actionTd.append(approveBtn, rejectBtn);
        } else if (req.status === "approved") {
            const checkoutBtn = document.createElement("button");
            checkoutBtn.type = "button";
            checkoutBtn.className = "checkout-button";
            checkoutBtn.textContent = "註記領用";
            checkoutBtn.addEventListener("click", () => openReviewModal(req, "checkout"));

            actionTd.appendChild(checkoutBtn);
        } else if (req.status === "borrowed") {
            const returnBtn = document.createElement("button");
            returnBtn.type = "button";
            returnBtn.className = "return-button";
            returnBtn.textContent = "登記歸還";
            returnBtn.addEventListener("click", () => openReviewModal(req, "return"));

            actionTd.appendChild(returnBtn);
        } else if (req.status === "cancel_requested") {
            const approveCancelBtn = document.createElement("button");
            approveCancelBtn.type = "button";
            approveCancelBtn.className = "approve-button";
            approveCancelBtn.textContent = "同意取消";
            approveCancelBtn.addEventListener("click", () => openReviewModal(req, "cancel-approve"));

            const rejectCancelBtn = document.createElement("button");
            rejectCancelBtn.type = "button";
            rejectCancelBtn.className = "reject-button";
            rejectCancelBtn.textContent = "拒絕取消";
            rejectCancelBtn.addEventListener("click", () => openReviewModal(req, "cancel-reject"));

            actionTd.append(approveCancelBtn, rejectCancelBtn);
        } else {
            actionTd.textContent = "—";
        }

        tr.append(idTd, applicantTd, typeTd, itemTd, qtyTd, timeTd, purposeTd, statusTd, noteTd, actionTd);
        requestsTableBody.appendChild(tr);
    });
}

statusTabButtons.forEach(btn => {
    btn.addEventListener("click", () => {
        currentStatusFilter = btn.dataset.status;
        statusTabButtons.forEach(b => b.classList.toggle("is-active", b === btn));
        renderFilteredRequests();
    });
});

typeFilter.addEventListener("change", renderFilteredRequests);
searchInput.addEventListener("input", renderFilteredRequests);
dateFromFilter.addEventListener("change", renderFilteredRequests);
dateToFilter.addEventListener("change", renderFilteredRequests);

resetFiltersButton.addEventListener("click", () => {
    typeFilter.value = "all";
    searchInput.value = "";
    dateFromFilter.value = "";
    dateToFilter.value = "";
    renderFilteredRequests();
});

// =========================
// 美化審核／領用／歸還彈窗
// =========================
const reviewModalBackdrop = document.getElementById("reviewModalBackdrop");
const reviewModalHeader = document.getElementById("reviewModalHeader");
const reviewModalTitle = document.getElementById("reviewModalTitle");
const reviewModalSummary = document.getElementById("reviewModalSummary");
const reviewNoteInput = document.getElementById("reviewNoteInput");
const closeReviewModalBtn = document.getElementById("closeReviewModalBtn");
const cancelReviewModalBtn = document.getElementById("cancelReviewModalBtn");
const confirmReviewModalBtn = document.getElementById("confirmReviewModalBtn");

let activeReviewContext = null;

function openReviewModal(req, action) {
    const configMap = {
        approve: { label: "核准借用申請", theme: "is-approve", btnClass: "approve-button" },
        reject: { label: "駁回借用申請", theme: "is-reject", btnClass: "reject-button" },
        checkout: { label: "註記領用（借出）", theme: "is-checkout", btnClass: "checkout-button" },
        return: { label: "登記借用歸還", theme: "is-return", btnClass: "return-button" },
        "cancel-approve": { label: "同意取消申請", theme: "is-approve", btnClass: "approve-button" },
        "cancel-reject": { label: "拒絕取消申請", theme: "is-reject", btnClass: "reject-button" }
    };
    const cfg = configMap[action];
    activeReviewContext = { req, action, label: cfg.label };

    reviewModalHeader.className = `modal-header ${cfg.theme}`;
    reviewModalTitle.textContent = `${cfg.label}（#${req.id}）`;
    confirmReviewModalBtn.className = cfg.btnClass;
    confirmReviewModalBtn.textContent = `確認${cfg.label.slice(0, 4)}`;
    confirmReviewModalBtn.disabled = false;

    const typeText = req.target_type === "space" ? "空間" : "物品";
    reviewModalSummary.innerHTML = "";
    const rows = [
        ["申請人", `${req.applicant_name}（${req.applicant_student_id || req.applicant_username}）`],
        ["借用項目", `[${typeText}] ${req.target_code} ${req.target_name} × ${req.quantity}`],
        ["借用時段", `${req.borrow_date} ${req.start_time} - ${req.end_time}`],
        ["申請事由", req.contact_phone ? `${req.purpose}（電話：${req.contact_phone}）` : req.purpose]
    ];
    rows.forEach(([label, value]) => {
        const div = document.createElement("div");
        const strong = document.createElement("strong");
        strong.textContent = `${label}：`;
        div.append(strong, document.createTextNode(value || "—"));
        reviewModalSummary.appendChild(div);
    });

    reviewNoteInput.value = "";
    reviewModalBackdrop.hidden = false;
    setTimeout(() => reviewNoteInput.focus(), 50);
}

function closeReviewModal() {
    reviewModalBackdrop.hidden = true;
    activeReviewContext = null;
}

closeReviewModalBtn.addEventListener("click", closeReviewModal);
cancelReviewModalBtn.addEventListener("click", closeReviewModal);
reviewModalBackdrop.addEventListener("click", event => {
    if (event.target === reviewModalBackdrop) {
        closeReviewModal();
    }
});
document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !reviewModalBackdrop.hidden) {
        closeReviewModal();
    }
});

confirmReviewModalBtn.addEventListener("click", async () => {
    if (!activeReviewContext) {
        return;
    }

    const { req, action, label } = activeReviewContext;
    const note = reviewNoteInput.value.trim();

    confirmReviewModalBtn.disabled = true;
    confirmReviewModalBtn.textContent = "處理中...";

    try {
        const response = await fetch(`${API_URL}/borrow/admin/requests/${req.id}/${action}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ admin_note: note })
        });
        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.detail || `${label}失敗`);
        }
        closeReviewModal();
        loadRequests();
    } catch (error) {
        alert(error.message);
        confirmReviewModalBtn.disabled = false;
        confirmReviewModalBtn.textContent = "確認送出";
    }
});

// =========================
// 可借用空間與物品管理
// =========================
async function loadResources() {
    try {
        const [spacesRes, itemsRes] = await Promise.all([
            fetch(`${API_URL}/borrow/spaces?include_inactive=true`, { credentials: "include" }),
            fetch(`${API_URL}/borrow/items?include_inactive=true`, { credentials: "include" })
        ]);
        const [spaces, items] = await Promise.all([spacesRes.json(), itemsRes.json()]);

        spacesTabCount.textContent = String(spaces.length);
        itemsTabCount.textContent = String(items.length);

        spacesTableBody.innerHTML = "";
        spaces.forEach(s => {
            const tr = document.createElement("tr");
            [s.code, s.name, `${s.building} ${s.floor}`, `${s.capacity} 人`, s.equipment || "—"].forEach(val => {
                const td = document.createElement("td");
                td.textContent = val;
                tr.appendChild(td);
            });

            const statusTd = document.createElement("td");
            statusTd.appendChild(createBadge(s.status));
            tr.appendChild(statusTd);

            const actionTd = document.createElement("td");
            const nextStatus = s.status === "active" ? "maintenance" : "active";
            const toggleBtn = document.createElement("button");
            toggleBtn.type = "button";
            toggleBtn.textContent = s.status === "active" ? "設為維護中" : "恢復開放";
            toggleBtn.addEventListener("click", () => toggleResourceStatus("spaces", s.id, nextStatus));
            actionTd.appendChild(toggleBtn);
            tr.appendChild(actionTd);

            spacesTableBody.appendChild(tr);
        });

        itemsTableBody.innerHTML = "";
        items.forEach(item => {
            const tr = document.createElement("tr");
            [item.code, item.name, item.category, String(item.total_quantity), item.location].forEach(val => {
                const td = document.createElement("td");
                td.textContent = val;
                tr.appendChild(td);
            });

            const statusTd = document.createElement("td");
            statusTd.appendChild(createBadge(item.status));
            tr.appendChild(statusTd);

            const actionTd = document.createElement("td");
            const nextStatus = item.status === "active" ? "maintenance" : "active";
            const toggleBtn = document.createElement("button");
            toggleBtn.type = "button";
            toggleBtn.textContent = item.status === "active" ? "設為維護中" : "恢復開放";
            toggleBtn.addEventListener("click", () => toggleResourceStatus("items", item.id, nextStatus));
            actionTd.appendChild(toggleBtn);
            tr.appendChild(actionTd);

            itemsTableBody.appendChild(tr);
        });
    } catch (error) {
        alert("載入空間與物品資料失敗");
    }
}

async function toggleResourceStatus(resourceType, id, nextStatus) {
    try {
        const response = await fetch(`${API_URL}/borrow/admin/${resourceType}/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ status: nextStatus })
        });
        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.detail || "更新狀態失敗");
        }
        loadResources();
    } catch (error) {
        alert(error.message);
    }
}

createSpaceForm.addEventListener("submit", async event => {
    event.preventDefault();
    const payload = {
        code: document.getElementById("spaceCode").value.trim(),
        name: document.getElementById("spaceName").value.trim(),
        building: document.getElementById("spaceBuilding").value.trim() || "管理學院一號館",
        floor: document.getElementById("spaceFloor").value.trim() || "1F",
        capacity: Number(document.getElementById("spaceCapacity").value),
        space_type: document.getElementById("spaceType").value.trim() || "研討室",
        equipment: document.getElementById("spaceEquipment").value.trim(),
        is_borrowable: true,
        status: "active"
    };

    try {
        const response = await fetch(`${API_URL}/borrow/admin/spaces`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify(payload)
        });
        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.detail || "新增空間失敗");
        }
        alert(data.message);
        createSpaceForm.reset();
        loadResources();
    } catch (error) {
        alert(error.message);
    }
});

createItemForm.addEventListener("submit", async event => {
    event.preventDefault();
    const payload = {
        code: document.getElementById("itemCode").value.trim(),
        name: document.getElementById("itemName").value.trim(),
        category: document.getElementById("itemCategory").value.trim() || "視聽設備",
        total_quantity: Number(document.getElementById("itemQuantity").value),
        location: document.getElementById("itemLocation").value.trim() || "管院院辦櫃台",
        description: document.getElementById("itemDescription").value.trim(),
        status: "active"
    };

    try {
        const response = await fetch(`${API_URL}/borrow/admin/items`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify(payload)
        });
        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.detail || "新增物品失敗");
        }
        alert(data.message);
        createItemForm.reset();
        loadResources();
    } catch (error) {
        alert(error.message);
    }
});

refreshRequestsButton.addEventListener("click", loadRequests);
refreshResourcesButton.addEventListener("click", loadResources);
refreshItemsButton.addEventListener("click", loadResources);

backButton.addEventListener("click", () => {
    location.href = "admin.html";
});

setupLogout(logoutButton);

async function init() {
    const isAdmin = await checkAdmin();
    if (isAdmin) {
        await Promise.all([loadRequests(), loadResources()]);
    }
}

init();