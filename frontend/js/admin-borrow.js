// API_URL 由 js/common.js 提供

const STATUS_LABELS = {
    pending: "待審核",
    approved: "已核准",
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

const statusFilter = document.getElementById("statusFilter");
const typeFilter = document.getElementById("typeFilter");
const refreshRequestsButton = document.getElementById("refreshRequestsButton");
const requestsMessage = document.getElementById("requestsMessage");
const requestsTableBody = document.getElementById("requestsTableBody");

const refreshResourcesButton = document.getElementById("refreshResourcesButton");
const createSpaceForm = document.getElementById("createSpaceForm");
const spacesTableBody = document.getElementById("spacesTableBody");
const createItemForm = document.getElementById("createItemForm");
const itemsTableBody = document.getElementById("itemsTableBody");

async function checkAdmin() {
    const data = await requireAuth("admin");
    if (!data) {
        return false;
    }
    welcomeMessage.textContent = `管理員您好，${data.username}`;
    return true;
}

function createBadge(status) {
    const span = document.createElement("span");
    span.className = `badge badge-${status}`;
    span.textContent = STATUS_LABELS[status] || status;
    return span;
}

async function loadRequests() {
    requestsMessage.textContent = "正在載入借用申請...";
    requestsTableBody.innerHTML = "";

    const params = new URLSearchParams({
        status: statusFilter.value,
        target_type: typeFilter.value
    });

    try {
        const response = await fetch(`${API_URL}/borrow/admin/requests?${params.toString()}`, {
            credentials: "include"
        });
        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.detail || "無法取得借用申請");
        }

        if (data.length === 0) {
            requestsMessage.textContent = "目前沒有符合條件的借用申請。";
            return;
        }

        requestsMessage.textContent = `共顯示 ${data.length} 筆借用申請。`;

        data.forEach(req => {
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
                approveBtn.addEventListener("click", () => handleReview(req.id, "approve"));

                const rejectBtn = document.createElement("button");
                rejectBtn.type = "button";
                rejectBtn.className = "reject-button";
                rejectBtn.textContent = "駁回";
                rejectBtn.addEventListener("click", () => handleReview(req.id, "reject"));

                actionTd.append(approveBtn, rejectBtn);
            } else if (req.status === "cancel_requested") {
                const approveCancelBtn = document.createElement("button");
                approveCancelBtn.type = "button";
                approveCancelBtn.className = "approve-button";
                approveCancelBtn.textContent = "同意取消";
                approveCancelBtn.addEventListener("click", () => {
                    handleReview(req.id, "cancel-approve");
                });

                const rejectCancelBtn = document.createElement("button");
                rejectCancelBtn.type = "button";
                rejectCancelBtn.className = "reject-button";
                rejectCancelBtn.textContent = "拒絕取消";
                rejectCancelBtn.addEventListener("click", () => {
                    handleReview(req.id, "cancel-reject");
                });

                actionTd.append(approveCancelBtn, rejectCancelBtn);
            } else if (req.status === "approved") {
                const returnBtn = document.createElement("button");
                returnBtn.type = "button";
                returnBtn.className = "return-button";
                returnBtn.textContent = "登記歸還";
                returnBtn.addEventListener("click", () => handleReview(req.id, "return"));
                actionTd.appendChild(returnBtn);
            } else {
                actionTd.textContent = "—";
            }

            tr.append(idTd, applicantTd, typeTd, itemTd, qtyTd, timeTd, purposeTd, statusTd, noteTd, actionTd);
            requestsTableBody.appendChild(tr);
        });
    } catch (error) {
        requestsMessage.textContent = error.message;
    }
}

async function handleReview(requestId, action) {
    const labelMap = {
        approve: "核准",
        reject: "駁回",
        return: "登記歸還",
        "cancel-approve": "同意取消",
        "cancel-reject": "拒絕取消"
    };
    const actionLabel = labelMap[action];
    const note = prompt(`確定要「${actionLabel}」申請 #${requestId} 嗎？\n可輸入審核/歸還備註（可留白）：`, "");
    if (note === null) {
        return;
    }

    try {
        const response = await fetch(`${API_URL}/borrow/admin/requests/${requestId}/${action}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ admin_note: note })
        });
        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.detail || `${actionLabel}失敗`);
        }
        alert(data.message);
        loadRequests();
    } catch (error) {
        alert(error.message);
    }
}

async function loadResources() {
    try {
        const [spacesRes, itemsRes] = await Promise.all([
            fetch(`${API_URL}/borrow/spaces?include_inactive=true`, { credentials: "include" }),
            fetch(`${API_URL}/borrow/items?include_inactive=true`, { credentials: "include" })
        ]);
        const [spaces, items] = await Promise.all([spacesRes.json(), itemsRes.json()]);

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

statusFilter.addEventListener("change", loadRequests);
typeFilter.addEventListener("change", loadRequests);
refreshRequestsButton.addEventListener("click", loadRequests);
refreshResourcesButton.addEventListener("click", loadResources);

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
