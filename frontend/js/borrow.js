// API_URL 由 js/common.js 提供

const STATUS_LABELS = {
    pending: "審核中",
    approved: "已核准",
    borrowed: "已領用（借出中）",
    cancel_requested: "取消審核中",
    rejected: "已駁回",
    cancelled: "已取消",
    returned: "已歸還"
};

let currentUser = null;
let currentTargetType = "space";
let currentCatalogType = "space";
let spacesCache = [];
let itemsCache = [];

const welcomeMessage = document.getElementById("welcomeMessage");
const backButton = document.getElementById("backButton");
const logoutButton = document.getElementById("logoutButton");

const mainTabButtons = document.querySelectorAll(".main-tab-btn");
const applyViewPanel = document.getElementById("applyViewPanel");
const historyViewPanel = document.getElementById("historyViewPanel");
const applyFormTitle = document.getElementById("applyFormTitle");
const catalogTitle = document.getElementById("catalogTitle");
const spacesCountBadge = document.getElementById("spacesCountBadge");
const itemsCountBadge = document.getElementById("itemsCountBadge");
const historyCountBadge = document.getElementById("historyCountBadge");

const targetLabel = document.getElementById("targetLabel");
const targetSelect = document.getElementById("targetSelect");
const quantityFormGroup = document.getElementById("quantityFormGroup");
const quantityInput = document.getElementById("quantityInput");
const borrowDateInput = document.getElementById("borrowDateInput");
const startTimeInput = document.getElementById("startTimeInput");
const endTimeInput = document.getElementById("endTimeInput");
const contactPhoneInput = document.getElementById("contactPhoneInput");
const purposeInput = document.getElementById("purposeInput");
const targetDetailBox = document.getElementById("targetDetailBox");
const checkAvailabilityButton = document.getElementById("checkAvailabilityButton");
const availabilityResult = document.getElementById("availabilityResult");
const bookedSlotsList = document.getElementById("bookedSlotsList");
const borrowForm = document.getElementById("borrowForm");
const submitBorrowButton = document.getElementById("submitBorrowButton");
const formMessage = document.getElementById("formMessage");

const catalogKeyword = document.getElementById("catalogKeyword");
const searchCatalogButton = document.getElementById("searchCatalogButton");
const catalogTableHead = document.getElementById("catalogTableHead");
const catalogTableBody = document.getElementById("catalogTableBody");

const myStatusFilter = document.getElementById("myStatusFilter");
const refreshHistoryButton = document.getElementById("refreshHistoryButton");
const historyMessage = document.getElementById("historyMessage");
const myRequestsBody = document.getElementById("myRequestsBody");

function getTodayDateString() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function formatOptionName(code, name) {
    const safeCode = (code || "").trim();
    const safeName = (name || "").trim();
    if (!safeCode) return safeName;
    if (safeName.startsWith(safeCode)) return safeName;
    return `${safeCode} - ${safeName}`;
}

async function checkLogin() {
    const user = await requireAuth();
    if (!user) {
        return false;
    }
    currentUser = user;
    welcomeMessage.textContent = formatWelcomeText(currentUser);
    return true;
}

function createStatusBadge(status) {
    const span = document.createElement("span");
    span.className = `badge badge-${status}`;
    span.textContent = STATUS_LABELS[status] || status;
    return span;
}

async function loadSpacesAndItems(keyword = "") {
    const query = keyword ? `?keyword=${encodeURIComponent(keyword)}` : "";
    const [spacesRes, itemsRes] = await Promise.all([
        fetch(`${API_URL}/borrow/spaces${query}`, { credentials: "include" }),
        fetch(`${API_URL}/borrow/items${query}`, { credentials: "include" })
    ]);

    if (!spacesRes.ok || !itemsRes.ok) {
        throw new Error("無法取得可借用空間與物品資料");
    }

    spacesCache = await spacesRes.json();
    itemsCache = await itemsRes.json();

    if (spacesCountBadge) spacesCountBadge.textContent = String(spacesCache.length);
    if (itemsCountBadge) itemsCountBadge.textContent = String(itemsCache.length);
}

function renderTargetOptions() {
    const list = currentTargetType === "space" ? spacesCache : itemsCache;
    targetLabel.textContent = currentTargetType === "space" ? "選擇空間" : "選擇物品";

    // 借用空間時隱藏「借用數量」，避免使用者困惑
    if (quantityFormGroup) {
        quantityFormGroup.hidden = currentTargetType === "space";
    }

    targetSelect.innerHTML = "";
    if (list.length === 0) {
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent = "目前無可借用項目";
        targetSelect.appendChild(opt);
        targetDetailBox.textContent = "目前沒有符合條件的項目。";
        quantityInput.value = 1;
        quantityInput.disabled = true;
        return;
    }

    list.forEach(item => {
        const opt = document.createElement("option");
        opt.value = String(item.id);
        const label = formatOptionName(item.code, item.name);
        opt.textContent = currentTargetType === "space"
            ? `${label}（容納 ${item.capacity} 人）`
            : `${label}（總數 ${item.total_quantity}）`;
        targetSelect.appendChild(opt);
    });

    updateSelectedTargetInfo();
}

function updateSelectedTargetInfo() {
    const selectedId = Number(targetSelect.value);
    const list = currentTargetType === "space" ? spacesCache : itemsCache;
    const selected = list.find(entry => entry.id === selectedId);

    if (!selected) {
        targetDetailBox.textContent = "請選擇要借用的項目。";
        return;
    }

    if (currentTargetType === "space") {
        quantityInput.value = 1;
        quantityInput.max = 1;
        quantityInput.disabled = true;
        targetDetailBox.textContent =
            `空間代碼：${selected.code}｜棟別樓層：${selected.building} ${selected.floor}｜類型：${selected.space_type}｜容納人數：${selected.capacity} 人｜設備：${selected.equipment || "無"}`;
    } else {
        quantityInput.disabled = false;
        quantityInput.max = selected.total_quantity;
        if (Number(quantityInput.value) > selected.total_quantity || Number(quantityInput.value) < 1) {
            quantityInput.value = 1;
        }
        targetDetailBox.textContent =
            `物品代碼：${selected.code}｜分類：${selected.category}｜總庫存數量：${selected.total_quantity}｜領取地點：${selected.location}｜說明：${selected.description || "無"}`;
    }
}

async function checkSlotAvailability() {
    const targetId = Number(targetSelect.value);
    const borrowDate = borrowDateInput.value;
    const startTime = startTimeInput.value;
    const endTime = endTimeInput.value;

    bookedSlotsList.innerHTML = "";
    availabilityResult.className = "availability-status";

    if (!targetId || !borrowDate) {
        availabilityResult.textContent = "請先選擇項目與日期。";
        return;
    }

    const params = new URLSearchParams({
        target_type: currentTargetType,
        target_id: String(targetId),
        borrow_date: borrowDate
    });

    if (startTime && endTime) {
        params.set("start_time", startTime);
        params.set("end_time", endTime);
    }

    try {
        const response = await fetch(`${API_URL}/borrow/availability?${params.toString()}`, {
            credentials: "include"
        });
        const data = await response.json();

        if (!response.ok) {
            availabilityResult.className = "availability-status conflict";
            availabilityResult.textContent = data.detail || "無法檢查時段";
            return;
        }

        const courseSlots = Array.isArray(data.course_slots) ? data.course_slots : [];
        const combinedSlots = [
            ...data.booked_slots.map(slot => ({
                start_time: slot.start_time,
                end_time: slot.end_time,
                text: `${slot.start_time} - ${slot.end_time}（${STATUS_LABELS[slot.status] || slot.status}${currentTargetType === "item" ? `，數量 ${slot.quantity}` : ""}）`
            })),
            ...courseSlots.map(course => ({
                start_time: course.start_time,
                end_time: course.end_time,
                text: `${course.start_time} - ${course.end_time}（已排課：${course.course_name} / ${course.teacher_name}）`
            }))
        ].sort((a, b) => a.start_time.localeCompare(b.start_time));

        if (combinedSlots.length === 0) {
            const li = document.createElement("li");
            li.textContent = "該日目前尚無任何預約、借用或排課紀錄。";
            bookedSlotsList.appendChild(li);
        } else {
            combinedSlots.forEach(item => {
                const li = document.createElement("li");
                li.textContent = item.text;
                bookedSlotsList.appendChild(li);
            });
        }

        if (data.is_available === true) {
            const requestedQty = Number(quantityInput.value) || 1;
            if (requestedQty <= data.available_quantity) {
                availabilityResult.className = "availability-status ok";
                availabilityResult.textContent = currentTargetType === "space"
                    ? "該時段目前可預約！"
                    : `該時段可借用！剩餘可用數量：${data.available_quantity}`;
            } else {
                availabilityResult.className = "availability-status conflict";
                availabilityResult.textContent = `剩餘可用數量僅 ${data.available_quantity}，不足您填寫的 ${requestedQty}。`;
            }
        } else if (data.is_available === false) {
            const hitCourse = courseSlots.find(c =>
                startTime && endTime && c.start_time < endTime && c.end_time > startTime
            );
            availabilityResult.className = "availability-status conflict";
            availabilityResult.textContent = hitCourse
                ? `該時段與已排定課程「${hitCourse.course_name}」（${hitCourse.start_time}-${hitCourse.end_time}）衝突，無法借用。`
                : "該時段已被佔用或項目目前未開放，請改選其他時段。";
        }
    } catch (error) {
        availabilityResult.className = "availability-status conflict";
        availabilityResult.textContent = "檢查時段失敗，請稍後再試。";
    }
}

function renderCatalogTable() {
    catalogTableHead.innerHTML = "";
    catalogTableBody.innerHTML = "";

    const headRow = document.createElement("tr");
    const headers = currentCatalogType === "space"
        ? ["代碼", "名稱", "位置", "類型", "容納人數", "設備", "操作"]
        : ["代碼", "名稱", "分類", "總數量", "領取地點", "說明", "操作"];

    headers.forEach(text => {
        const th = document.createElement("th");
        th.textContent = text;
        headRow.appendChild(th);
    });
    catalogTableHead.appendChild(headRow);

    const list = currentCatalogType === "space" ? spacesCache : itemsCache;
    if (list.length === 0) {
        const tr = document.createElement("tr");
        const td = document.createElement("td");
        td.colSpan = headers.length;
        td.textContent = "查無符合條件的資料。";
        tr.appendChild(td);
        catalogTableBody.appendChild(tr);
        return;
    }

    list.forEach(entry => {
        const tr = document.createElement("tr");
        const cells = currentCatalogType === "space"
            ? [
                entry.code,
                entry.name,
                `${entry.building} ${entry.floor}`,
                entry.space_type,
                `${entry.capacity} 人`,
                entry.equipment || "—"
            ]
            : [
                entry.code,
                entry.name,
                entry.category,
                String(entry.total_quantity),
                entry.location,
                entry.description || "—"
            ];

        cells.forEach(val => {
            const td = document.createElement("td");
            td.textContent = val;
            tr.appendChild(td);
        });

        const actionTd = document.createElement("td");
        const selectBtn = document.createElement("button");
        selectBtn.type = "button";
        selectBtn.textContent = "選擇預約";
        selectBtn.addEventListener("click", () => {
            switchMainTab(currentCatalogType);
            targetSelect.value = String(entry.id);
            updateSelectedTargetInfo();
            checkSlotAvailability();
            window.scrollTo({ top: 0, behavior: "smooth" });
        });
        actionTd.appendChild(selectBtn);
        tr.appendChild(actionTd);

        catalogTableBody.appendChild(tr);
    });
}

function setTargetType(type) {
    currentTargetType = type;
    currentCatalogType = type;
    if (applyFormTitle) {
        applyFormTitle.textContent = type === "space" ? "提出空間預約申請" : "提出物品借用申請";
    }
    if (catalogTitle) {
        catalogTitle.textContent = type === "space" ? "可借用空間列表" : "可借用物品列表";
    }
    renderTargetOptions();
    renderCatalogTable();
}

function switchMainTab(tabName) {
    mainTabButtons.forEach(btn => {
        btn.classList.toggle("is-active", btn.dataset.mainTab === tabName);
    });

    if (tabName === "history") {
        applyViewPanel.hidden = true;
        historyViewPanel.hidden = false;
        loadMyRequests();
    } else {
        applyViewPanel.hidden = false;
        historyViewPanel.hidden = true;
        setTargetType(tabName);
        checkSlotAvailability();
    }
}

async function loadMyRequests() {
    historyMessage.textContent = "正在載入個人借用紀錄...";
    myRequestsBody.innerHTML = "";

    const status = myStatusFilter.value;
    const query = status && status !== "all" ? `?status=${encodeURIComponent(status)}` : "";

    try {
        const response = await fetch(`${API_URL}/borrow/my-requests${query}`, {
            credentials: "include"
        });
        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.detail || "無法取得個人借用紀錄");
        }

        if (status === "all" && historyCountBadge) {
            historyCountBadge.textContent = String(data.length);
        }

        if (data.length === 0) {
            historyMessage.textContent = "目前沒有符合條件的借用紀錄。";
            return;
        }

        historyMessage.textContent = `共找到 ${data.length} 筆借用紀錄。`;

        data.forEach(req => {
            const tr = document.createElement("tr");

            const idTd = document.createElement("td");
            idTd.textContent = `#${req.id}`;

            const typeTd = document.createElement("td");
            typeTd.textContent = req.target_type === "space" ? "空間" : "物品";

            const nameTd = document.createElement("td");
            nameTd.textContent = formatOptionName(req.target_code, req.target_name);

            const qtyTd = document.createElement("td");
            qtyTd.textContent = String(req.quantity);

            const timeTd = document.createElement("td");
            timeTd.textContent = `${req.borrow_date} ${req.start_time}-${req.end_time}`;

            const purposeTd = document.createElement("td");
            purposeTd.textContent = req.purpose;

            const statusTd = document.createElement("td");
            statusTd.appendChild(createStatusBadge(req.status));

            const noteTd = document.createElement("td");
            noteTd.textContent = req.admin_note || "—";

            const actionTd = document.createElement("td");
            if (req.status === "pending" || req.status === "approved") {
                const cancelBtn = document.createElement("button");
                cancelBtn.type = "button";
                cancelBtn.className = "danger-btn";
                cancelBtn.textContent = req.status === "pending" ? "取消申請" : "申請取消";
                cancelBtn.addEventListener("click", () => {
                    cancelRequest(req.id, req.status);
                });
                actionTd.appendChild(cancelBtn);
            } else {
                actionTd.textContent = "—";
            }

            tr.append(idTd, typeTd, nameTd, qtyTd, timeTd, purposeTd, statusTd, noteTd, actionTd);
            myRequestsBody.appendChild(tr);
        });
    } catch (error) {
        historyMessage.textContent = error.message;
    }
}

async function cancelRequest(requestId, status) {
    const confirmMessage = status === "pending"
        ? `確定要直接取消編號 #${requestId} 的借用申請嗎？`
        : `編號 #${requestId} 已核准，送出後會進入管理員取消審核，確定要繼續嗎？`;

    if (!confirm(confirmMessage)) {
        return;
    }

    try {
        const response = await fetch(`${API_URL}/borrow/requests/${requestId}/cancel`, {
            method: "PATCH",
            credentials: "include"
        });
        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.detail || "操作失敗");
        }

        alert(data.message);
        await Promise.all([loadMyRequests(), checkSlotAvailability()]);
    } catch (error) {
        alert(error.message);
    }
}

borrowForm.addEventListener("submit", async event => {
    event.preventDefault();
    formMessage.className = "form-message";
    formMessage.textContent = "送出中...";
    submitBorrowButton.disabled = true;

    const payload = {
        target_type: currentTargetType,
        target_id: Number(targetSelect.value),
        quantity: currentTargetType === "space" ? 1 : (Number(quantityInput.value) || 1),
        borrow_date: borrowDateInput.value,
        start_time: startTimeInput.value,
        end_time: endTimeInput.value,
        purpose: purposeInput.value.trim(),
        contact_phone: contactPhoneInput.value.trim()
    };

    try {
        const response = await fetch(`${API_URL}/borrow/requests`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify(payload)
        });
        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.detail || "預約申請失敗");
        }

        formMessage.className = "form-message success";
        formMessage.textContent = `${data.message}（申請編號 #${data.request_id}）`;
        purposeInput.value = "";
        await Promise.all([loadMyRequests(), checkSlotAvailability()]);
    } catch (error) {
        formMessage.className = "form-message error";
        formMessage.textContent = error.message;
    } finally {
        submitBorrowButton.disabled = false;
    }
});

mainTabButtons.forEach(btn => {
    btn.addEventListener("click", () => {
        switchMainTab(btn.dataset.mainTab);
    });
});

targetSelect.addEventListener("change", () => {
    updateSelectedTargetInfo();
    checkSlotAvailability();
});

borrowDateInput.addEventListener("change", checkSlotAvailability);
startTimeInput.addEventListener("change", checkSlotAvailability);
endTimeInput.addEventListener("change", checkSlotAvailability);
quantityInput.addEventListener("change", checkSlotAvailability);
checkAvailabilityButton.addEventListener("click", checkSlotAvailability);

searchCatalogButton.addEventListener("click", async () => {
    try {
        await loadSpacesAndItems(catalogKeyword.value.trim());
        renderCatalogTable();
    } catch (error) {
        alert(error.message);
    }
});

myStatusFilter.addEventListener("change", loadMyRequests);
refreshHistoryButton.addEventListener("click", loadMyRequests);

backButton.addEventListener("click", () => {
    redirectByRole(currentUser ? currentUser.role : null);
});

setupLogout(logoutButton);

async function init() {
    const ok = await checkLogin();
    if (!ok) {
        return;
    }

    const today = getTodayDateString();
    borrowDateInput.value = today;
    borrowDateInput.min = today;

    try {
        await loadSpacesAndItems();
        setTargetType("space");

        const urlParams = new URLSearchParams(window.location.search);
        const requestedCode = urlParams.get("space_code");
        if (requestedCode) {
            const matchedSpace = spacesCache.find(
                s => s.code && s.code.toLowerCase() === requestedCode.trim().toLowerCase()
            );
            if (matchedSpace) {
                targetSelect.value = String(matchedSpace.id);
                updateSelectedTargetInfo();
            }
        }

        await Promise.all([checkSlotAvailability(), loadMyRequests()]);
    } catch (error) {
        formMessage.className = "form-message error";
        formMessage.textContent = error.message;
    }
}

init();
