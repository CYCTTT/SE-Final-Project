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
const extraSelections = new Map(); // item_id -> quantity（同時借用的其他物品）
let weekStartStr = null;           // 目前顯示週的星期一 (YYYY-MM-DD)
let weekCacheKey = null;

const WEEK_FIRST_HOUR = 7;
const WEEK_LAST_HOUR = 22;
const WEEK_HOUR_PX = 40;

const extraItemsPanel = document.getElementById("extraItemsPanel");
const extraItemsTitle = document.getElementById("extraItemsTitle");
const extraItemsList = document.getElementById("extraItemsList");
const weekCalendar = document.getElementById("weekCalendar");
const weekRangeLabel = document.getElementById("weekRangeLabel");
const weekViewTitle = document.getElementById("weekViewTitle");
const weekPrevButton = document.getElementById("weekPrevButton");
const weekNextButton = document.getElementById("weekNextButton");
const weekTodayButton = document.getElementById("weekTodayButton");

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

function dateToStr(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function mondayOf(dateStr) {
    const d = new Date(`${dateStr}T00:00:00`);
    const diff = d.getDay() === 0 ? -6 : 1 - d.getDay();
    d.setDate(d.getDate() + diff);
    return dateToStr(d);
}

function addDays(dateStr, days) {
    const d = new Date(`${dateStr}T00:00:00`);
    d.setDate(d.getDate() + days);
    return dateToStr(d);
}

function toMinutes(hhmm) {
    const [h, m] = String(hhmm).slice(0, 5).split(":").map(Number);
    return h * 60 + m;
}

// ===== 同時借用多項物品 =====
function renderExtraItems() {
    if (!extraItemsList) return;

    const primaryItemId = currentTargetType === "item" ? Number(targetSelect.value) : null;
    const candidates = itemsCache.filter(item => item.id !== primaryItemId);

    // 已不在清單中的選擇一併移除
    [...extraSelections.keys()].forEach(id => {
        if (!candidates.some(item => item.id === id)) extraSelections.delete(id);
    });

    extraItemsTitle.textContent = currentTargetType === "space"
        ? "同時借用物品（可多選，例如鑰匙、投影筆、筆電）"
        : "再加借其他物品（可多選）";

    extraItemsList.innerHTML = "";
    if (candidates.length === 0) {
        const p = document.createElement("p");
        p.className = "muted-text";
        p.textContent = "目前沒有其他可借用的物品。";
        extraItemsList.appendChild(p);
        return;
    }

    candidates.forEach(item => {
        const checked = extraSelections.has(item.id);
        const row = document.createElement("div");
        row.className = "extra-item-row" + (checked ? " is-checked" : "");

        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.id = `extraItem${item.id}`;
        checkbox.checked = checked;

        const label = document.createElement("label");
        label.htmlFor = checkbox.id;
        label.textContent = formatOptionName(item.code, item.name);
        const small = document.createElement("small");
        small.textContent = `${item.category || "物品"}｜庫存 ${item.total_quantity}`;
        label.appendChild(small);

        const qty = document.createElement("input");
        qty.type = "number";
        qty.min = "1";
        qty.max = String(item.total_quantity);
        qty.value = String(extraSelections.get(item.id) || 1);
        qty.disabled = !checked;
        qty.setAttribute("aria-label", `${item.name} 數量`);

        checkbox.addEventListener("change", () => {
            if (checkbox.checked) {
                extraSelections.set(item.id, Math.max(1, Number(qty.value) || 1));
            } else {
                extraSelections.delete(item.id);
            }
            qty.disabled = !checkbox.checked;
            row.classList.toggle("is-checked", checkbox.checked);
        });
        qty.addEventListener("change", () => {
            const value = Math.min(item.total_quantity, Math.max(1, Number(qty.value) || 1));
            qty.value = String(value);
            if (extraSelections.has(item.id)) extraSelections.set(item.id, value);
        });

        row.append(checkbox, label, qty);
        extraItemsList.appendChild(row);
    });
}

// ===== 週檢視 =====
function weekBlockText(slot, targetType) {
    const base = `${slot.start_time}-${slot.end_time}`;
    if (slot.kind === "course") {
        return `${base} 排課：${slot.course_name}`;
    }
    const qty = targetType === "item" ? ` ×${slot.quantity}` : "";
    return `${base} ${STATUS_LABELS[slot.status] || slot.status}${qty}`;
}

function renderWeekCalendar(data) {
    const targetType = data.target_type;
    const totalHeight = (WEEK_LAST_HOUR - WEEK_FIRST_HOUR) * WEEK_HOUR_PX;
    const dayNames = ["週一", "週二", "週三", "週四", "週五", "週六", "週日"];
    const todayStr = getTodayDateString();
    const selectedDate = borrowDateInput.value;
    const selStart = startTimeInput.value;
    const selEnd = endTimeInput.value;

    weekCalendar.innerHTML = "";
    const grid = document.createElement("div");
    grid.className = "week-calendar";

    const corner = document.createElement("div");
    corner.className = "week-head";
    corner.textContent = "時間";
    grid.appendChild(corner);

    data.days.forEach(day => {
        const head = document.createElement("button");
        head.type = "button";
        head.className = "week-head";
        if (day.date === todayStr) head.classList.add("is-today");
        if (day.date === selectedDate) head.classList.add("is-selected");
        head.innerHTML = `${dayNames[day.weekday]}<small>${day.date.slice(5).replace("-", "/")}</small>`;
        head.title = "點選即可把借用日期設為這一天";
        head.addEventListener("click", () => {
            borrowDateInput.value = day.date;
            borrowDateInput.dispatchEvent(new Event("change"));
        });
        grid.appendChild(head);
    });

    const timeCol = document.createElement("div");
    timeCol.className = "week-time-col";
    timeCol.style.height = `${totalHeight}px`;
    for (let h = WEEK_FIRST_HOUR; h <= WEEK_LAST_HOUR; h++) {
        const label = document.createElement("span");
        label.className = "week-time-label";
        label.style.top = `${(h - WEEK_FIRST_HOUR) * WEEK_HOUR_PX}px`;
        label.textContent = `${String(h).padStart(2, "0")}:00`;
        timeCol.appendChild(label);
    }
    grid.appendChild(timeCol);

    const place = (el, start, end) => {
        const startMin = Math.max(toMinutes(start), WEEK_FIRST_HOUR * 60);
        const endMin = Math.min(toMinutes(end), WEEK_LAST_HOUR * 60);
        if (endMin <= startMin) return false;
        el.style.top = `${((startMin - WEEK_FIRST_HOUR * 60) / 60) * WEEK_HOUR_PX}px`;
        el.style.height = `${Math.max(((endMin - startMin) / 60) * WEEK_HOUR_PX, 18)}px`;
        return true;
    };

    data.days.forEach(day => {
        const col = document.createElement("div");
        col.className = "week-day-col" + (day.date === selectedDate ? " is-selected" : "");
        col.style.height = `${totalHeight}px`;

        const slots = [
            ...day.booked_slots.map(s => ({ ...s, kind: "booking" })),
            ...day.course_slots.map(c => ({ ...c, kind: "course" }))
        ];
        slots.forEach(slot => {
            const block = document.createElement("div");
            block.className = `week-block ${slot.kind === "course" ? "is-course" : `is-${slot.status}`}`;
            block.textContent = weekBlockText(slot, targetType);
            block.title = block.textContent;
            if (place(block, slot.start_time, slot.end_time)) col.appendChild(block);
        });

        if (day.date === selectedDate && selStart && selEnd && selEnd > selStart) {
            const mark = document.createElement("div");
            mark.className = "week-block-selected";
            if (place(mark, selStart, selEnd)) col.appendChild(mark);
        }

        grid.appendChild(col);
    });

    weekCalendar.appendChild(grid);
}

async function refreshWeekView(force = false) {
    if (!weekCalendar) return;

    const targetId = Number(targetSelect.value);
    if (!targetId) {
        weekCalendar.innerHTML = '<p class="week-empty-note">請先選擇要查看的空間或物品。</p>';
        weekRangeLabel.textContent = "";
        return;
    }

    if (!weekStartStr) {
        weekStartStr = mondayOf(borrowDateInput.value || getTodayDateString());
    }

    const key = `${currentTargetType}:${targetId}:${weekStartStr}`;
    if (!force && key === weekCacheKey && weekCalendar.firstChild) {
        // 同一週同一項目：只重繪（更新目前選取的日期與時段標示）
        if (weekCalendar._lastData) renderWeekCalendar(weekCalendar._lastData);
        return;
    }

    try {
        const params = new URLSearchParams({
            target_type: currentTargetType,
            target_id: String(targetId),
            week_start: weekStartStr
        });
        const response = await fetch(`${API_URL}/borrow/week?${params.toString()}`, {
            credentials: "include"
        });
        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.detail || "無法取得週借用狀況");
        }

        weekCacheKey = key;
        weekCalendar._lastData = data;
        weekViewTitle.textContent = `${formatOptionName(data.target_code, data.target_name)} 的週借用狀況`;
        weekRangeLabel.textContent = `${data.week_start} ～ ${data.week_end}（週一至週日）`;
        renderWeekCalendar(data);
    } catch (error) {
        weekCalendar.innerHTML = "";
        const p = document.createElement("p");
        p.className = "week-empty-note";
        p.textContent = error.message;
        weekCalendar.appendChild(p);
    }
}

function shiftWeek(days) {
    weekStartStr = addDays(weekStartStr || mondayOf(getTodayDateString()), days);
    refreshWeekView();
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
    refreshWeekView();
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
    renderExtraItems();
    weekCacheKey = null;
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

        const batchCounts = {};
        data.forEach(req => {
            batchCounts[req.created_at] = (batchCounts[req.created_at] || 0) + 1;
        });

        data.forEach(req => {
            const tr = document.createElement("tr");

            const idTd = document.createElement("td");
            idTd.textContent = `#${req.id}`;

            const typeTd = document.createElement("td");
            typeTd.textContent = req.target_type === "space" ? "空間" : "物品";

            const nameTd = document.createElement("td");
            nameTd.textContent = formatOptionName(req.target_code, req.target_name);
            if (batchCounts[req.created_at] > 1) {
                nameTd.textContent += `（同一次申請共 ${batchCounts[req.created_at]} 項）`;
            }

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
        weekCacheKey = null;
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

    const common = {
        borrow_date: borrowDateInput.value,
        start_time: startTimeInput.value,
        end_time: endTimeInput.value,
        purpose: purposeInput.value.trim(),
        contact_phone: contactPhoneInput.value.trim()
    };
    const extras = [...extraSelections.entries()].map(([item_id, quantity]) => ({ item_id, quantity }));
    const useBatch = extras.length > 0;

    let url = `${API_URL}/borrow/requests`;
    let payload;
    if (useBatch) {
        url = `${API_URL}/borrow/requests/batch`;
        const items = [...extras];
        if (currentTargetType === "item") {
            items.unshift({
                item_id: Number(targetSelect.value),
                quantity: Number(quantityInput.value) || 1
            });
        }
        payload = {
            space_id: currentTargetType === "space" ? Number(targetSelect.value) : null,
            items,
            ...common
        };
    } else {
        payload = {
            target_type: currentTargetType,
            target_id: Number(targetSelect.value),
            quantity: currentTargetType === "space" ? 1 : (Number(quantityInput.value) || 1),
            ...common
        };
    }

    try {
        const response = await fetch(url, {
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
        formMessage.textContent = useBatch
            ? `${data.message}（申請編號 ${data.request_ids.map(id => `#${id}`).join("、")}）`
            : `${data.message}（申請編號 #${data.request_id}）`;
        purposeInput.value = "";
        extraSelections.clear();
        renderExtraItems();
        weekCacheKey = null;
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
    renderExtraItems();
    checkSlotAvailability();
});

borrowDateInput.addEventListener("change", () => {
    if (borrowDateInput.value) {
        weekStartStr = mondayOf(borrowDateInput.value);
    }
    checkSlotAvailability();
});
weekPrevButton.addEventListener("click", () => shiftWeek(-7));
weekNextButton.addEventListener("click", () => shiftWeek(7));
weekTodayButton.addEventListener("click", () => {
    weekStartStr = mondayOf(getTodayDateString());
    refreshWeekView();
});
startTimeInput.addEventListener("change", checkSlotAvailability);
endTimeInput.addEventListener("change", checkSlotAvailability);
quantityInput.addEventListener("change", checkSlotAvailability);
checkAvailabilityButton.addEventListener("click", checkSlotAvailability);

searchCatalogButton.addEventListener("click", async () => {
    try {
        await loadSpacesAndItems(catalogKeyword.value.trim());
        renderCatalogTable();
        renderExtraItems();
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
