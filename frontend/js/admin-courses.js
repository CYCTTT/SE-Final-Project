// API_URL 由 js/common.js 提供

// =========================
// 取得 HTML 元素
// =========================
const welcomeMessage = document.getElementById("welcomeMessage");
const logoutButton = document.getElementById("logoutButton");

const teacherId = document.getElementById("teacherId");
const courseList = document.getElementById("courseList");
const courseTeacherFilter = document.getElementById("courseTeacherFilter");
const courseSearchInput = document.getElementById("courseSearchInput");

const courseWorkspace = document.getElementById("courseWorkspace");
const courseSection = document.getElementById("courseSection");
const courseFormSection = document.getElementById("courseFormSection");
const courseFormDialog = document.getElementById("courseFormDialog");
const conflictSection = document.getElementById("conflictSection");
const calendarSection = document.getElementById("calendarSection");

const showCoursesButton = document.getElementById("showCoursesButton");
const showConflictsButton = document.getElementById("showConflictsButton");
const showCalendarButton = document.getElementById("showCalendarButton");
const addCourseButton = document.getElementById("addCourseButton");
const calendarAddCourseBtn = document.getElementById("calendarAddCourseBtn");
const closeFormPanelButton = document.getElementById("closeFormPanelButton");
const deleteEditingCourseButton = document.getElementById("deleteEditingCourseButton");

const courseForm = document.getElementById("courseForm");
const courseId = document.getElementById("courseId");
const formTitle = document.getElementById("formTitle");

const courseName = document.getElementById("courseName");
const recurrenceType = document.getElementById("recurrenceType");
const courseDate = document.getElementById("courseDate");
const weekday = document.getElementById("weekday");
const effectiveStartDate = document.getElementById("effectiveStartDate");
const effectiveEndDate = document.getElementById("effectiveEndDate");
const startTime = document.getElementById("startTime");
const endTime = document.getElementById("endTime");
const preferredRoom = document.getElementById("preferredRoom");
const preferredRoom2 = document.getElementById("preferredRoom2");
const preferredRoom3 = document.getElementById("preferredRoom3");

const singleDateGroup = document.getElementById("singleDateGroup");
const weeklyDateGroup = document.getElementById("weeklyDateGroup");

const SLOT_MINUTES = 30;
const SLOT_HEIGHT_PX = 26;

let allCoursesCache = [];
let editingCourseId = null;
let currentCalendarAnchorDate = toIsoDate(new Date());
let statusHideTimer = null;

// =========================
// Pointer 拖曳狀態與事件（支援拖曳時同時使用滾輪捲動頁面）
// =========================
let activeDrag = null;

function clearDragHighlights() {
    document.querySelectorAll(".timeline-slot.drag-over")
        .forEach(el => el.classList.remove("drag-over"));
}

function updateDragPosition(clientX, clientY) {
    if (!activeDrag) return;
    const { ghostEl, offsetX, offsetY } = activeDrag;
    activeDrag.lastClientX = clientX;
    activeDrag.lastClientY = clientY;
    ghostEl.style.left = `${clientX - offsetX}px`;
    ghostEl.style.top = `${clientY - offsetY}px`;

    ghostEl.style.pointerEvents = "none";
    const elUnder = document.elementFromPoint(clientX, clientY);
    const slot = elUnder ? elUnder.closest(".timeline-slot") : null;

    if (activeDrag.hoveredSlot && activeDrag.hoveredSlot !== slot) {
        activeDrag.hoveredSlot.classList.remove("drag-over");
    }
    if (slot) {
        slot.classList.add("drag-over");
    }
    activeDrag.hoveredSlot = slot;
}

window.addEventListener("pointermove", event => {
    if (!activeDrag || event.pointerId !== activeDrag.pointerId) return;
    const dist = Math.hypot(event.clientX - activeDrag.startX, event.clientY - activeDrag.startY);
    if (!activeDrag.moved && dist < 5) return;

    if (!activeDrag.moved) {
        activeDrag.moved = true;
        activeDrag.card.classList.add("dragging");
        activeDrag.grid.classList.add("is-dragging-active");
        document.body.appendChild(activeDrag.ghostEl);
    }
    updateDragPosition(event.clientX, event.clientY);
});

window.addEventListener("pointerup", event => {
    if (!activeDrag || event.pointerId !== activeDrag.pointerId) return;
    const drag = activeDrag;
    activeDrag = null;

    drag.card.classList.remove("dragging");
    drag.grid.classList.remove("is-dragging-active");
    clearDragHighlights();

    if (drag.ghostEl.parentNode) {
        drag.ghostEl.remove();
    }

    if (!drag.moved) {
        editCourse(drag.course);
        return;
    }

    if (drag.hoveredSlot) {
        const targetDate = drag.hoveredSlot.dataset.date;
        const targetDayIdx = Number(drag.hoveredSlot.dataset.dayIdx);
        const startMins = Number(drag.hoveredSlot.dataset.mins);
        stageCourseMove(drag.course, targetDate, targetDayIdx, startMins, drag.anchorDate);
    }
});

window.addEventListener("pointercancel", () => {
    if (!activeDrag) return;
    activeDrag.card.classList.remove("dragging");
    activeDrag.grid.classList.remove("is-dragging-active");
    clearDragHighlights();
    if (activeDrag.ghostEl.parentNode) {
        activeDrag.ghostEl.remove();
    }
    activeDrag = null;
});

window.addEventListener("wheel", () => {
    if (!activeDrag || !activeDrag.moved) return;
    requestAnimationFrame(() => {
        if (activeDrag) {
            updateDragPosition(activeDrag.lastClientX, activeDrag.lastClientY);
        }
    });
}, { passive: true });

// =========================
// 管理員登入驗證 & 登出
// =========================
async function checkAdmin() {
    const data = await requireAuth("admin");
    if (!data) {
        return false;
    }

    welcomeMessage.textContent = formatWelcomeText(data);
    return true;
}

setupLogout(logoutButton);

// =========================
// 切換主要檢視區塊與表單（清單側邊欄／週表彈窗雙模式）
// =========================
function setActiveToolbarButton(activeBtn) {
    [showCoursesButton, showConflictsButton, showCalendarButton].forEach(btn => {
        btn.classList.toggle("is-active", btn === activeBtn);
    });
}

function confirmLeaveUnsavedCalendar() {
    if (pendingCalendarChanges.size === 0) {
        return true;
    }
    const ok = confirm("週行事曆尚有未儲存的課程移動變更，確定要離開並放棄這些變更嗎？");
    if (ok) {
        pendingCalendarChanges.clear();
    }
    return ok;
}

function mountFormAsSidePanel() {
    courseFormSection.className = "workspace-form";
    courseFormDialog.className = "";
    if (courseFormSection.parentElement !== courseWorkspace) {
        courseWorkspace.appendChild(courseFormSection);
    }
}

function mountFormAsModal() {
    courseFormSection.className = "cal-modal-backdrop";
    courseFormDialog.className = "cal-modal-dialog";
    if (courseFormSection.parentElement !== document.body) {
        document.body.appendChild(courseFormSection);
    }
}

function showMainView(viewName) {
    courseWorkspace.hidden = viewName !== "courses";
    conflictSection.hidden = viewName !== "conflicts";
    calendarSection.hidden = viewName !== "calendar";

    if (viewName === "courses") {
        mountFormAsSidePanel();
        setActiveToolbarButton(showCoursesButton);
    } else if (viewName === "conflicts") {
        setActiveToolbarButton(showConflictsButton);
    } else if (viewName === "calendar") {
        mountFormAsModal();
        setActiveToolbarButton(showCalendarButton);
    }
}

function syncAddButtonUI() {
    const isOpen = !courseFormSection.hidden;
    addCourseButton.classList.toggle("is-open", isOpen && !courseId.value);
    addCourseButton.textContent = isOpen && !courseId.value ? "收合新增表單" : "＋ 新增課程";
}

function openFormPanel(keepCurrentView = false) {
    if (!keepCurrentView && calendarSection.hidden) {
        showMainView("courses");
    } else if (!calendarSection.hidden) {
        mountFormAsModal();
    } else {
        mountFormAsSidePanel();
    }

    courseFormSection.hidden = false;
    if (!courseWorkspace.hidden) {
        courseWorkspace.classList.add("is-form-open");
    }
    syncAddButtonUI();
}

function closeFormPanel() {
    courseFormSection.hidden = true;
    courseWorkspace.classList.remove("is-form-open");
    editingCourseId = null;
    resetCourseForm();
    renderCourseTable();
    syncAddButtonUI();
}

courseFormSection.addEventListener("click", event => {
    if (
        courseFormSection.classList.contains("cal-modal-backdrop") &&
        event.target === courseFormSection
    ) {
        closeFormPanel();
    }
});

document.addEventListener("keydown", event => {
    if (
        event.key === "Escape" &&
        !courseFormSection.hidden &&
        courseFormSection.classList.contains("cal-modal-backdrop")
    ) {
        closeFormPanel();
    }
});

// =========================
// 載入已核准教師名單
// =========================
async function loadTeachers() {
    try {
        const response = await fetch(`${API_URL}/auth/admin/teachers`, {
            credentials: "include"
        });

        if (!response.ok) {
            throw new Error("無法取得教師名單");
        }

        const teachers = await response.json();

        teacherId.innerHTML = '<option value="">請選擇老師</option>';
        courseTeacherFilter.innerHTML = '<option value="all">全部老師</option>';

        teachers.forEach(teacher => {
            const label = `${teacher.full_name}（${teacher.username}）`;

            const opt1 = document.createElement("option");
            opt1.value = teacher.id;
            opt1.textContent = label;
            teacherId.appendChild(opt1);

            const opt2 = document.createElement("option");
            opt2.value = String(teacher.id);
            opt2.textContent = label;
            courseTeacherFilter.appendChild(opt2);
        });
    } catch (error) {
        console.error(error);
        alert("載入教師名單失敗。");
    }
}

// =========================
// 載入教室清單（供希望教室自動完成）
// =========================
async function loadSpacesOptions() {
    const datalist = document.getElementById("spacesDatalist");
    if (!datalist) {
        return;
    }

    try {
        const response = await fetch(`${API_URL}/spaces`, {
            credentials: "include"
        });
        if (!response.ok) {
            return;
        }

        const spaces = await response.json();
        datalist.innerHTML = "";

        spaces.forEach(space => {
            const option = document.createElement("option");
            option.value = space.code || space.name || "";
            const labelParts = [space.code, space.name].filter(Boolean);
            if (space.capacity) {
                labelParts.push(`容納 ${space.capacity} 人`);
            }
            option.label = labelParts.join("｜");
            datalist.appendChild(option);
        });
    } catch (error) {
        console.error("載入教室清單失敗：", error);
    }
}

// =========================
// 日期格式整理
// =========================
function formatCourseDate(course) {
    if (course.recurrence_type === "single") {
        return `單次：${course.course_date}`;
    }

    const weekdays = ["星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"];
    return `每週${weekdays[course.weekday]}（${course.effective_start_date} ～ ${course.effective_end_date}）`;
}

// =========================
// 載入與渲染所有課程（左側）
// =========================
async function loadAllCourses() {
    try {
        const response = await fetch(`${API_URL}/courses/admin/all`, {
            credentials: "include"
        });

        if (!response.ok) {
            throw new Error("無法取得課程資料");
        }

        const data = await response.json();
        allCoursesCache = data.courses || [];
        renderCourseTable();
    } catch (error) {
        console.error(error);
        courseList.textContent = "載入課程失敗，請稍後再試。";
    }
}

function renderCourseTable() {
    courseList.innerHTML = "";

    const selectedTeacher = courseTeacherFilter.value;
    const keyword = courseSearchInput.value.trim().toLowerCase();

    const filtered = allCoursesCache.filter(course => {
        if (selectedTeacher !== "all" && String(course.teacher_id) !== selectedTeacher) {
            return false;
        }
        if (keyword) {
            const haystack = [
                course.course_name,
                course.teacher_name,
                course.teacher_username,
                course.preferred_room,
                formatCourseDate(course)
            ].filter(Boolean).join(" ").toLowerCase();
            if (!haystack.includes(keyword)) {
                return false;
            }
        }
        return true;
    });

    if (filtered.length === 0) {
        courseList.textContent = allCoursesCache.length === 0
            ? "目前沒有任何課程資料。"
            : "找不到符合篩選條件的課程。";
        return;
    }

    const wrapper = document.createElement("div");
    wrapper.className = "course-table-wrapper";

    const table = document.createElement("table");
    table.className = "course-table";

    const headers = ["課程名稱", "授課老師", "課程日期", "時段", "希望教室", "操作"];

    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");
    headers.forEach(title => {
        const th = document.createElement("th");
        th.textContent = title;
        headerRow.appendChild(th);
    });
    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");

    filtered.forEach(course => {
        const row = document.createElement("tr");
        if (editingCourseId && String(editingCourseId) === String(course.id)) {
            row.classList.add("is-editing");
        }

        const timeRange = `${String(course.start_time).slice(0, 5)} - ${String(course.end_time).slice(0, 5)}`;
        const values = [
            course.course_name,
            course.teacher_name || course.teacher_username,
            formatCourseDate(course),
            timeRange,
            formatRoomPreferences(course)
        ];

        values.forEach(value => {
            const td = document.createElement("td");
            td.textContent = value ?? "";
            row.appendChild(td);
        });

        const actionCell = document.createElement("td");
        actionCell.className = "action-cell";

        const editButton = document.createElement("button");
        editButton.textContent = "編輯";
        editButton.type = "button";
        editButton.addEventListener("click", () => editCourse(course));

        const deleteButton = document.createElement("button");
        deleteButton.textContent = "刪除";
        deleteButton.type = "button";
        deleteButton.className = "delete-course-btn";
        deleteButton.addEventListener("click", () => deleteCourse(course.id, course.course_name));

        actionCell.append(editButton, deleteButton);
        row.appendChild(actionCell);
        tbody.appendChild(row);
    });

    table.appendChild(tbody);
    wrapper.appendChild(table);
    courseList.appendChild(wrapper);
}

courseTeacherFilter.addEventListener("change", renderCourseTable);
courseSearchInput.addEventListener("input", renderCourseTable);

// =========================
// 切換單次／每週課程欄位
// =========================
function updateDateFields() {
    const isSingle = recurrenceType.value === "single";

    singleDateGroup.hidden = !isSingle;
    weeklyDateGroup.hidden = isSingle;

    courseDate.required = isSingle;
    weekday.required = !isSingle;
    effectiveStartDate.required = !isSingle;
    effectiveEndDate.required = !isSingle;
}

recurrenceType.addEventListener("change", updateDateFields);

function resetCourseForm() {
    courseForm.reset();
    courseId.value = "";
    formTitle.textContent = "新增課程";
    recurrenceType.value = "single";
    deleteEditingCourseButton.hidden = true;
    updateDateFields();
}

// =========================
// 工具列 & 週表「新增課程」按鈕
// =========================
function openNewCourseFormInCurrentView() {
    const isAlreadyAdding = !courseFormSection.hidden && !courseId.value;
    if (isAlreadyAdding) {
        closeFormPanel();
        return;
    }

    editingCourseId = null;
    resetCourseForm();
    if (!calendarSection.hidden) {
        if (calendarTeacherFilterValue !== "all") {
            teacherId.value = calendarTeacherFilterValue;
        }
        if (calendarRoomFilterValue !== "all" && calendarRoomFilterValue !== "__unassigned__") {
            preferredRoom.value = calendarRoomFilterValue;
        }
    }
    renderCourseTable();
    openFormPanel(true);
}

function openQuickAddAtCalendarSlot(colDate, dayIdx, startMins) {
    editingCourseId = null;
    resetCourseForm();

    recurrenceType.value = "weekly";
    updateDateFields();

    weekday.value = String(dayIdx);
    courseDate.value = colDate;

    const endMins = Math.min(startMins + 120, 23 * 60 + 30);
    startTime.value = minutesToTimeStr(startMins);
    endTime.value = minutesToTimeStr(endMins);

    if (calendarTeacherFilterValue !== "all") {
        teacherId.value = calendarTeacherFilterValue;
    }
    if (calendarRoomFilterValue !== "all" && calendarRoomFilterValue !== "__unassigned__") {
        preferredRoom.value = calendarRoomFilterValue;
    }

    openFormPanel(true);
    courseName.focus();
}

addCourseButton.addEventListener("click", () => {
    if (!conflictSection.hidden) {
        showMainView("courses");
    }
    openNewCourseFormInCurrentView();
});

calendarAddCourseBtn.addEventListener("click", openNewCourseFormInCurrentView);

closeFormPanelButton.addEventListener("click", closeFormPanel);
document.getElementById("cancelCourseButton").addEventListener("click", closeFormPanel);

deleteEditingCourseButton.addEventListener("click", async () => {
    const id = courseId.value;
    const name = courseName.value.trim() || "此課程";
    if (!id) {
        return;
    }
    await deleteCourse(id, name);
});

// =========================
// 編輯課程（支援清單側邊欄或週表彈窗）
// =========================
function editCourse(course) {
    resetCourseForm();

    editingCourseId = course.id;
    courseId.value = course.id;
    teacherId.value = course.teacher_id;
    courseName.value = course.course_name;
    recurrenceType.value = course.recurrence_type;
    courseDate.value = course.course_date || "";
    weekday.value = course.weekday ?? 0;
    effectiveStartDate.value = course.effective_start_date || "";
    effectiveEndDate.value = course.effective_end_date || "";
    startTime.value = String(course.start_time).slice(0, 5);
    endTime.value = String(course.end_time).slice(0, 5);
    preferredRoom.value = course.preferred_room || "";
    preferredRoom2.value = course.preferred_room_2 || "";
    preferredRoom3.value = course.preferred_room_3 || "";

    formTitle.textContent = "修改課程";
    deleteEditingCourseButton.hidden = false;

    updateDateFields();
    renderCourseTable();
    openFormPanel(true);
}

// =========================
// 新增／修改課程送出
// =========================
courseForm.addEventListener("submit", async event => {
    event.preventDefault();

    if (!courseForm.reportValidity()) {
        return;
    }

    if (startTime.value >= endTime.value) {
        alert("課程結束時間必須晚於開始時間。");
        return;
    }

    if (
        recurrenceType.value === "weekly" &&
        effectiveStartDate.value > effectiveEndDate.value
    ) {
        alert("課程開始日期不能晚於結束日期。");
        return;
    }

    const data = {
        teacher_id: Number(teacherId.value),
        course_name: courseName.value.trim(),
        recurrence_type: recurrenceType.value,
        course_date: recurrenceType.value === "single" ? courseDate.value : null,
        weekday: recurrenceType.value === "weekly" ? Number(weekday.value) : null,
        effective_start_date: recurrenceType.value === "weekly" ? effectiveStartDate.value : null,
        effective_end_date: recurrenceType.value === "weekly" ? effectiveEndDate.value : null,
        start_time: startTime.value,
        end_time: endTime.value,
        preferred_room: preferredRoom.value.trim() || null,
        preferred_room_2: preferredRoom2.value.trim() || null,
        preferred_room_3: preferredRoom3.value.trim() || null
    };

    const id = courseId.value;
    const url = id ? `${API_URL}/courses/admin/${id}` : `${API_URL}/courses/admin/create`;
    const method = id ? "PUT" : "POST";

    try {
        const response = await fetch(url, {
            method,
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify(data)
        });

        const result = await response.json();
        if (!response.ok) {
            throw new Error(result.detail || "課程儲存失敗");
        }

        alert(result.message || "課程儲存成功！");

        const wasInCalendar = !calendarSection.hidden;
        editingCourseId = null;
        resetCourseForm();

        if (wasInCalendar) {
            courseFormSection.hidden = true;
            await loadWeeklyCalendar(currentCalendarAnchorDate, false);
        } else {
            await loadAllCourses();
        }
        syncAddButtonUI();
    } catch (error) {
        console.error(error);
        alert(error.message);
    }
});

// =========================
// 刪除課程（支援列表與週行事曆彈窗）
// =========================
async function deleteCourse(id, name) {
    const confirmed = confirm(`確定要刪除課程「${name}」嗎？\n此操作無法復原。`);
    if (!confirmed) {
        return;
    }

    try {
        const response = await fetch(`${API_URL}/courses/admin/${id}`, {
            method: "DELETE",
            credentials: "include"
        });

        const result = await response.json();
        if (!response.ok) {
            throw new Error(result.detail || "刪除課程失敗");
        }

        alert(result.message || "課程刪除成功！");
        pendingCalendarChanges.delete(String(id));

        if (String(editingCourseId) === String(id)) {
            closeFormPanel();
        }

        if (!calendarSection.hidden) {
            await loadWeeklyCalendar(currentCalendarAnchorDate, false);
        } else {
            await loadAllCourses();
        }
    } catch (error) {
        console.error(error);
        alert(error.message);
    }
}

// =========================
// 顯示所有課程
// =========================
showCoursesButton.addEventListener("click", async () => {
    if (!calendarSection.hidden && !confirmLeaveUnsavedCalendar()) {
        return;
    }
    courseFormSection.hidden = true;
    showMainView("courses");
    syncAddButtonUI();
    await loadAllCourses();
});

// =========================
// 課程衝堂檢查
// =========================
function formatConflictCourseDetail(course) {
    const timeRange = `${String(course.start_time).slice(0, 5)} ~ ${String(course.end_time).slice(0, 5)}`;
    const room = course.preferred_room ? `教室：${course.preferred_room}` : "教室：未指定";
    return `${course.course_name}\n${formatCourseDate(course)}\n${timeRange}｜${room}`;
}

async function loadCourseConflicts() {
    const conflictList = document.getElementById("conflictList");
    conflictList.innerHTML = "檢查中...";

    try {
        const response = await fetch(`${API_URL}/courses/admin/conflicts`, {
            credentials: "include"
        });

        if (!response.ok) {
            throw new Error("無法取得課程衝堂資料");
        }

        const data = await response.json();
        conflictList.innerHTML = "";

        const roomConflicts = Array.isArray(data.room_conflicts) ? data.room_conflicts : [];

        if (data.total === 0 && roomConflicts.length === 0) {
            const emptyBox = document.createElement("div");
            emptyBox.className = "conflict-empty";
            emptyBox.textContent = "目前沒有任何教師或教室課程衝堂。";
            conflictList.appendChild(emptyBox);
            return;
        }

        if (data.total > 0) {
            const summary = document.createElement("div");
            summary.className = "conflict-summary";
            summary.textContent = `共發現 ${data.total} 組同一位教師的課程時段重疊，請協調調整：`;
            conflictList.appendChild(summary);

            const table = document.createElement("table");
            table.className = "course-table";

            const thead = document.createElement("thead");
            const headerRow = document.createElement("tr");
            ["授課老師", "衝堂課程 A", "衝堂課程 B"].forEach(title => {
                const th = document.createElement("th");
                th.textContent = title;
                headerRow.appendChild(th);
            });
            thead.appendChild(headerRow);
            table.appendChild(thead);

            const tbody = document.createElement("tbody");
            data.conflicts.forEach(item => {
                const row = document.createElement("tr");

                const teacherCell = document.createElement("td");
                teacherCell.textContent = item.teacher_name
                    ? `${item.teacher_name}（${item.teacher_username}）`
                    : item.teacher_username;

                const c1Cell = document.createElement("td");
                c1Cell.style.whiteSpace = "pre-line";
                c1Cell.textContent = formatConflictCourseDetail(item.course_1);

                const c2Cell = document.createElement("td");
                c2Cell.style.whiteSpace = "pre-line";
                c2Cell.textContent = formatConflictCourseDetail(item.course_2);

                row.append(teacherCell, c1Cell, c2Cell);
                tbody.appendChild(row);
            });

            table.appendChild(tbody);
            conflictList.appendChild(table);
        }

        if (roomConflicts.length > 0) {
            const roomSummary = document.createElement("div");
            roomSummary.className = "conflict-summary";
            roomSummary.style.marginTop = "20px";
            roomSummary.textContent = `共發現 ${roomConflicts.length} 組相同希望教室的課程時段重疊：`;
            conflictList.appendChild(roomSummary);

            const roomTable = document.createElement("table");
            roomTable.className = "course-table";

            const rHead = document.createElement("thead");
            const rHeadRow = document.createElement("tr");
            ["希望教室", "課程 A（授課老師）", "課程 B（授課老師）"].forEach(title => {
                const th = document.createElement("th");
                th.textContent = title;
                rHeadRow.appendChild(th);
            });
            rHead.appendChild(rHeadRow);
            roomTable.appendChild(rHead);

            const rBody = document.createElement("tbody");
            roomConflicts.forEach(item => {
                const row = document.createElement("tr");

                const roomCell = document.createElement("td");
                roomCell.textContent = item.room;

                const c1Teacher = item.course_1.teacher_name || item.course_1.teacher_username;
                const c1Cell = document.createElement("td");
                c1Cell.style.whiteSpace = "pre-line";
                c1Cell.textContent = `${c1Teacher}\n${formatConflictCourseDetail(item.course_1)}`;

                const c2Teacher = item.course_2.teacher_name || item.course_2.teacher_username;
                const c2Cell = document.createElement("td");
                c2Cell.style.whiteSpace = "pre-line";
                c2Cell.textContent = `${c2Teacher}\n${formatConflictCourseDetail(item.course_2)}`;

                row.append(roomCell, c1Cell, c2Cell);
                rBody.appendChild(row);
            });

            roomTable.appendChild(rBody);
            conflictList.appendChild(roomTable);
        }
    } catch (error) {
        console.error(error);
        conflictList.textContent = "載入課程衝堂失敗，請稍後再試。";
    }
}

showConflictsButton.addEventListener("click", async () => {
    if (!calendarSection.hidden && !confirmLeaveUnsavedCalendar()) {
        return;
    }
    courseFormSection.hidden = true;
    showMainView("conflicts");
    syncAddButtonUI();
    await loadCourseConflicts();
});

// =========================
// 每週課程行事曆（30 分鐘比例時間軸＋Pointer 拖曳暫存＋直接新增）
// =========================
function getMondayOfWeek(dateStr) {
    const base = dateStr ? new Date(`${dateStr}T00:00:00`) : new Date();
    const day = base.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    base.setDate(base.getDate() + diff);
    return base;
}

function toIsoDate(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, "0");
    const d = String(dateObj.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

function shiftIsoDate(dateStr, days) {
    const d = new Date(`${dateStr}T00:00:00`);
    d.setDate(d.getDate() + days);
    return toIsoDate(d);
}

function timeToMinutes(timeStr) {
    const [hh, mm] = String(timeStr).slice(0, 5).split(":").map(Number);
    return hh * 60 + mm;
}

function minutesToTimeStr(totalMinutes) {
    const hh = String(Math.floor(totalMinutes / 60)).padStart(2, "0");
    const mm = String(totalMinutes % 60).padStart(2, "0");
    return `${hh}:${mm}`;
}

let calendarBaseCourses = [];
const pendingCalendarChanges = new Map();
let calendarTeacherFilterValue = "all";
let calendarRoomFilterValue = "all";

window.addEventListener("beforeunload", event => {
    if (pendingCalendarChanges.size > 0) {
        event.preventDefault();
        event.returnValue = "";
    }
});

function getEffectiveCalendarCourses() {
    return calendarBaseCourses.map(course => {
        const pending = pendingCalendarChanges.get(String(course.id));
        if (!pending) {
            return { ...course, _isPendingMove: false };
        }
        return {
            ...course,
            course_date: pending.course_date,
            weekday: pending.weekday,
            start_time: pending.start_time,
            end_time: pending.end_time,
            _isPendingMove: true
        };
    });
}

function getPyWeekdayFromIso(isoDate) {
    const d = new Date(`${isoDate}T00:00:00`);
    return (d.getDay() + 6) % 7;
}

function coursesOverlapInDate(a, b) {
    if (a.recurrence_type === "single" && b.recurrence_type === "single") {
        return a.course_date === b.course_date;
    }
    if (a.recurrence_type === "weekly" && b.recurrence_type === "weekly") {
        return (
            a.weekday === b.weekday &&
            a.effective_start_date <= b.effective_end_date &&
            b.effective_start_date <= a.effective_end_date
        );
    }
    const single = a.recurrence_type === "single" ? a : b;
    const weekly = a.recurrence_type === "weekly" ? a : b;
    if (!single.course_date || !weekly.effective_start_date || !weekly.effective_end_date) {
        return false;
    }
    return (
        single.course_date >= weekly.effective_start_date &&
        single.course_date <= weekly.effective_end_date &&
        getPyWeekdayFromIso(single.course_date) === weekly.weekday
    );
}

function computeCalendarConflicts(courses) {
    const conflictMap = new Map();

    const markConflict = (id, type) => {
        const key = String(id);
        if (!conflictMap.has(key)) {
            conflictMap.set(key, new Set());
        }
        conflictMap.get(key).add(type);
    };

    for (let i = 0; i < courses.length; i++) {
        for (let j = i + 1; j < courses.length; j++) {
            const a = courses[i];
            const b = courses[j];

            if (!coursesOverlapInDate(a, b)) {
                continue;
            }

            const aStart = timeToMinutes(a.start_time);
            const aEnd = timeToMinutes(a.end_time);
            const bStart = timeToMinutes(b.start_time);
            const bEnd = timeToMinutes(b.end_time);
            if (!(aStart < bEnd && bStart < aEnd)) {
                continue;
            }

            if (String(a.teacher_id) === String(b.teacher_id)) {
                markConflict(a.id, "teacher");
                markConflict(b.id, "teacher");
            }

            const roomA = (a.preferred_room || "").trim();
            const roomB = (b.preferred_room || "").trim();
            if (roomA && roomB && roomA === roomB) {
                markConflict(a.id, "room");
                markConflict(b.id, "room");
            }
        }
    }

    return conflictMap;
}

function showCalendarStatus(message, isError = false) {
    const statusBox = document.getElementById("calendarStatus");
    if (!statusBox) {
        return;
    }
    if (statusHideTimer) {
        clearTimeout(statusHideTimer);
    }
    statusBox.hidden = false;
    statusBox.className = isError ? "calendar-status is-error" : "calendar-status";
    statusBox.textContent = message;

    statusHideTimer = setTimeout(() => {
        if (statusBox) {
            statusBox.hidden = true;
        }
    }, 3500);
}

function stageCourseMove(course, targetDate, targetDayIdx, newStartMins, anchorDateStr) {
    const baseCourse = calendarBaseCourses.find(c => String(c.id) === String(course.id)) || course;

    const oldStartMins = timeToMinutes(course.start_time);
    const oldEndMins = timeToMinutes(course.end_time);
    const duration = Math.max(30, oldEndMins - oldStartMins);
    const newEndMins = newStartMins + duration;

    if (newEndMins > 23 * 60 + 59) {
        showCalendarStatus("移動後結束時間超過當日 23:59，請改拖曳至較早時段。", true);
        return;
    }

    const isSameAsCurrent = (
        course.recurrence_type === "single"
            ? course.course_date === targetDate
            : course.weekday === targetDayIdx
    ) && oldStartMins === newStartMins;

    if (isSameAsCurrent) {
        return;
    }

    const newStartTime = minutesToTimeStr(newStartMins);
    const newEndTime = minutesToTimeStr(newEndMins);

    const isBackToOriginal = (
        baseCourse.recurrence_type === "single"
            ? baseCourse.course_date === targetDate
            : baseCourse.weekday === targetDayIdx
    ) && timeToMinutes(baseCourse.start_time) === newStartMins;

    if (isBackToOriginal) {
        pendingCalendarChanges.delete(String(course.id));
    } else {
        pendingCalendarChanges.set(String(course.id), {
            courseId: course.id,
            teacher_id: Number(baseCourse.teacher_id),
            course_name: baseCourse.course_name,
            recurrence_type: baseCourse.recurrence_type,
            course_date: baseCourse.recurrence_type === "single" ? targetDate : null,
            weekday: baseCourse.recurrence_type === "weekly" ? targetDayIdx : null,
            effective_start_date: baseCourse.recurrence_type === "weekly" ? baseCourse.effective_start_date : null,
            effective_end_date: baseCourse.recurrence_type === "weekly" ? baseCourse.effective_end_date : null,
            start_time: newStartTime,
            end_time: newEndTime,
            preferred_room: baseCourse.preferred_room || null
        });
    }

    renderCalendarGrid(getEffectiveCalendarCourses(), anchorDateStr);

    const weekdayLabels = ["星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"];
    const targetLabel = course.recurrence_type === "single"
        ? `${targetDate}`
        : `每週${weekdayLabels[targetDayIdx]}`;

    if (pendingCalendarChanges.size > 0) {
        showCalendarStatus(
            `已暫存「${course.course_name}」移至 ${targetLabel} ${newStartTime} - ${newEndTime}`
        );
    } else {
        showCalendarStatus("課程已移回原本時段，目前無未儲存的異動。");
    }
}

async function saveAllCalendarChanges(anchorDateStr) {
    if (pendingCalendarChanges.size === 0) {
        return;
    }

    const conflictMap = computeCalendarConflicts(getEffectiveCalendarCourses());
    const movedConflicts = Array.from(pendingCalendarChanges.values()).filter(item =>
        conflictMap.has(String(item.courseId))
    );
    if (movedConflicts.length > 0) {
        const detailLines = movedConflicts.map(item => {
            const reasons = conflictMap.get(String(item.courseId));
            const reasonList = [];
            if (reasons.has("teacher")) reasonList.push("教師時段重疊");
            if (reasons.has("room")) reasonList.push("教室時段重疊");
            return `• 「${item.course_name}」（${reasonList.join("、")}）`;
        }).join("\n");

        const ok = confirm(
            `⚠ 偵測到以下異動後的課程仍存在衝堂：\n${detailLines}\n\n確定仍要儲存這些變更嗎？`
        );
        if (!ok) {
            return;
        }
    }

    const saveBtn = document.getElementById("saveCalendarChangesBtn");
    const discardBtn = document.getElementById("discardCalendarChangesBtn");
    if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = "儲存中...";
    }
    if (discardBtn) {
        discardBtn.disabled = true;
    }

    let successCount = 0;
    const errors = [];

    for (const [idKey, item] of Array.from(pendingCalendarChanges.entries())) {
        const payload = {
            teacher_id: item.teacher_id,
            course_name: item.course_name,
            recurrence_type: item.recurrence_type,
            course_date: item.course_date,
            weekday: item.weekday,
            effective_start_date: item.effective_start_date,
            effective_end_date: item.effective_end_date,
            start_time: item.start_time,
            end_time: item.end_time,
            preferred_room: item.preferred_room
        };

        try {
            const response = await fetch(`${API_URL}/courses/admin/${item.courseId}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                body: JSON.stringify(payload)
            });
            const result = await response.json();
            if (!response.ok) {
                throw new Error(result.detail || "更新失敗");
            }
            pendingCalendarChanges.delete(idKey);
            successCount += 1;
        } catch (err) {
            errors.push(`「${item.course_name}」：${err.message}`);
        }
    }

    await loadWeeklyCalendar(anchorDateStr, false);

    if (errors.length === 0) {
        showCalendarStatus(`已成功儲存 ${successCount} 筆課程異動！`);
    } else {
        showCalendarStatus(
            `成功儲存 ${successCount} 筆，另有 ${errors.length} 筆失敗：${errors.join("；")}`,
            true
        );
    }
}

function layoutDayEvents(dayCourses) {
    const items = dayCourses.map(c => {
        const startMins = timeToMinutes(c.start_time);
        const endMins = Math.max(startMins + 30, timeToMinutes(c.end_time));
        return { course: c, startMins, endMins, col: 0, totalCols: 1 };
    }).sort((a, b) => (a.startMins - b.startMins) || (a.endMins - b.endMins));

    const clusters = [];
    let currentCluster = [];
    let clusterMaxEnd = -1;

    items.forEach(item => {
        if (currentCluster.length === 0 || item.startMins < clusterMaxEnd) {
            currentCluster.push(item);
            clusterMaxEnd = Math.max(clusterMaxEnd, item.endMins);
        } else {
            clusters.push(currentCluster);
            currentCluster = [item];
            clusterMaxEnd = item.endMins;
        }
    });
    if (currentCluster.length > 0) {
        clusters.push(currentCluster);
    }

    clusters.forEach(cluster => {
        const colEndTimes = [];
        cluster.forEach(item => {
            let assignedCol = colEndTimes.findIndex(endT => endT <= item.startMins);
            if (assignedCol === -1) {
                assignedCol = colEndTimes.length;
                colEndTimes.push(item.endMins);
            } else {
                colEndTimes[assignedCol] = item.endMins;
            }
            item.col = assignedCol;
        });
        const total = colEndTimes.length;
        cluster.forEach(item => {
            item.totalCols = total;
        });
    });

    return items;
}

function renderCalendarGrid(allEffectiveCourses, anchorDateStr) {
    const calendarContainer = document.getElementById("calendarContainer");
    calendarContainer.innerHTML = "";

    const currentAnchor = anchorDateStr || toIsoDate(new Date());
    currentCalendarAnchorDate = currentAnchor;

    const monday = getMondayOfWeek(currentAnchor);
    const weekDates = [];
    for (let i = 0; i < 7; i++) {
        const d = new Date(monday);
        d.setDate(monday.getDate() + i);
        weekDates.push(toIsoDate(d));
    }

    const weekStart = weekDates[0];
    const weekEnd = weekDates[6];

    const conflictMap = computeCalendarConflicts(allEffectiveCourses);

    // 週次切換控制列
    const controls = document.createElement("div");
    controls.className = "calendar-controls";

    const prevWeekBtn = document.createElement("button");
    prevWeekBtn.type = "button";
    prevWeekBtn.className = "calendar-nav-btn";
    prevWeekBtn.textContent = "← 上一週";
    prevWeekBtn.addEventListener("click", () => {
        renderCalendarGrid(getEffectiveCalendarCourses(), shiftIsoDate(currentAnchor, -7));
    });

    const todayBtn = document.createElement("button");
    todayBtn.type = "button";
    todayBtn.className = "calendar-nav-btn";
    todayBtn.textContent = "本週";
    todayBtn.addEventListener("click", () => {
        renderCalendarGrid(getEffectiveCalendarCourses(), toIsoDate(new Date()));
    });

    const nextWeekBtn = document.createElement("button");
    nextWeekBtn.type = "button";
    nextWeekBtn.className = "calendar-nav-btn";
    nextWeekBtn.textContent = "下一週 →";
    nextWeekBtn.addEventListener("click", () => {
        renderCalendarGrid(getEffectiveCalendarCourses(), shiftIsoDate(currentAnchor, 7));
    });

    const label = document.createElement("label");
    label.htmlFor = "calendarWeekDate";
    label.textContent = "選擇日期：";

    const dateInput = document.createElement("input");
    dateInput.type = "date";
    dateInput.id = "calendarWeekDate";
    dateInput.value = currentAnchor;
    dateInput.addEventListener("change", () => {
        renderCalendarGrid(getEffectiveCalendarCourses(), dateInput.value);
    });

    const rangeSpan = document.createElement("span");
    rangeSpan.className = "calendar-range-label";
    rangeSpan.textContent = `顯示區間：${weekStart} ～ ${weekEnd}`;

    controls.append(prevWeekBtn, todayBtn, nextWeekBtn, label, dateInput, rangeSpan);
    calendarContainer.appendChild(controls);

    // 老師／教室篩選列
    const filterBar = document.createElement("div");
    filterBar.className = "calendar-filter-bar";

    const teacherMap = new Map();
    const roomSet = new Set();
    let hasUnassignedRoom = false;

    allEffectiveCourses.forEach(c => {
        const tKey = String(c.teacher_id);
        if (!teacherMap.has(tKey)) {
            teacherMap.set(tKey, c.teacher_name || c.teacher_username || `教師 #${tKey}`);
        }
        const room = (c.preferred_room || "").trim();
        if (room) {
            roomSet.add(room);
        } else {
            hasUnassignedRoom = true;
        }
    });

    const tLabel = document.createElement("label");
    tLabel.htmlFor = "calendarTeacherSelect";
    tLabel.textContent = "篩選老師：";

    const tSelect = document.createElement("select");
    tSelect.id = "calendarTeacherSelect";
    tSelect.innerHTML = '<option value="all">全部老師</option>';
    teacherMap.forEach((name, id) => {
        const opt = document.createElement("option");
        opt.value = id;
        opt.textContent = name;
        tSelect.appendChild(opt);
    });
    tSelect.value = teacherMap.has(calendarTeacherFilterValue) ? calendarTeacherFilterValue : "all";
    calendarTeacherFilterValue = tSelect.value;
    tSelect.addEventListener("change", () => {
        calendarTeacherFilterValue = tSelect.value;
        renderCalendarGrid(getEffectiveCalendarCourses(), dateInput.value);
    });

    const rLabel = document.createElement("label");
    rLabel.htmlFor = "calendarRoomSelect";
    rLabel.textContent = "篩選教室：";

    const rSelect = document.createElement("select");
    rSelect.id = "calendarRoomSelect";
    rSelect.innerHTML = '<option value="all">全部教室</option>';
    Array.from(roomSet).sort().forEach(room => {
        const opt = document.createElement("option");
        opt.value = room;
        opt.textContent = room;
        rSelect.appendChild(opt);
    });
    if (hasUnassignedRoom) {
        const opt = document.createElement("option");
        opt.value = "__unassigned__";
        opt.textContent = "未指定教室";
        rSelect.appendChild(opt);
    }
    if (
        calendarRoomFilterValue !== "all" &&
        calendarRoomFilterValue !== "__unassigned__" &&
        !roomSet.has(calendarRoomFilterValue)
    ) {
        calendarRoomFilterValue = "all";
    }
    rSelect.value = calendarRoomFilterValue;
    rSelect.addEventListener("change", () => {
        calendarRoomFilterValue = rSelect.value;
        renderCalendarGrid(getEffectiveCalendarCourses(), dateInput.value);
    });

    const resetCalFilterBtn = document.createElement("button");
    resetCalFilterBtn.type = "button";
    resetCalFilterBtn.className = "calendar-nav-btn";
    resetCalFilterBtn.textContent = "重設篩選";
    resetCalFilterBtn.addEventListener("click", () => {
        calendarTeacherFilterValue = "all";
        calendarRoomFilterValue = "all";
        renderCalendarGrid(getEffectiveCalendarCourses(), dateInput.value);
    });

    filterBar.append(tLabel, tSelect, rLabel, rSelect, resetCalFilterBtn);
    calendarContainer.appendChild(filterBar);

    const hint = document.createElement("p");
    hint.className = "calendar-hint";
    hint.textContent = "提示：支援整點與半點（:30）刻度！點擊空白格子可直接在該時段排課，拖曳卡片時可同步使用滾輪捲動頁面，點擊卡片可完整編輯或刪除。";
    calendarContainer.appendChild(hint);

    const courses = allEffectiveCourses.filter(c => {
        if (calendarTeacherFilterValue !== "all" && String(c.teacher_id) !== calendarTeacherFilterValue) {
            return false;
        }
        const room = (c.preferred_room || "").trim();
        if (calendarRoomFilterValue === "__unassigned__" && room !== "") {
            return false;
        }
        if (
            calendarRoomFilterValue !== "all" &&
            calendarRoomFilterValue !== "__unassigned__" &&
            room !== calendarRoomFilterValue
        ) {
            return false;
        }
        return true;
    });

    // 右下角懸浮操作與狀態區
    const floatingDock = document.createElement("div");
    floatingDock.className = "calendar-floating-dock";

    const statusBox = document.createElement("div");
    statusBox.id = "calendarStatus";
    statusBox.className = "calendar-status";
    statusBox.hidden = true;
    floatingDock.appendChild(statusBox);

    if (pendingCalendarChanges.size > 0) {
        const saveBar = document.createElement("div");
        saveBar.id = "calendarSaveBar";
        saveBar.className = "calendar-save-bar";

        const saveInfo = document.createElement("span");
        saveInfo.textContent = `尚有 ${pendingCalendarChanges.size} 筆未儲存異動`;

        const saveActions = document.createElement("div");
        saveActions.className = "calendar-save-actions";

        const saveBtn = document.createElement("button");
        saveBtn.type = "button";
        saveBtn.id = "saveCalendarChangesBtn";
        saveBtn.textContent = "儲存變更";
        saveBtn.addEventListener("click", () => saveAllCalendarChanges(dateInput.value));

        const discardBtn = document.createElement("button");
        discardBtn.type = "button";
        discardBtn.id = "discardCalendarChangesBtn";
        discardBtn.textContent = "取消重設";
        discardBtn.addEventListener("click", () => {
            pendingCalendarChanges.clear();
            renderCalendarGrid(getEffectiveCalendarCourses(), dateInput.value);
            showCalendarStatus("已取消未儲存的課程異動，恢復為目前資料庫排課。");
        });

        saveActions.append(saveBtn, discardBtn);
        saveBar.append(saveInfo, saveActions);
        floatingDock.appendChild(saveBar);
    }

    calendarContainer.appendChild(floatingDock);

    const weekdayLabels = ["星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"];

    const dayCoursesList = [];
    let minMins = 8 * 60;
    let maxMins = 22 * 60;
    let visibleConflictCount = 0;

    for (let dayIdx = 0; dayIdx < 7; dayIdx++) {
        const colDate = weekDates[dayIdx];
        const dayCourses = courses
            .filter(c => {
                if (c.recurrence_type === "single") {
                    return c.course_date === colDate;
                }
                return (
                    c.weekday === dayIdx &&
                    c.effective_start_date <= colDate &&
                    colDate <= c.effective_end_date
                );
            })
            .sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)));

        dayCourses.forEach(c => {
            const s = timeToMinutes(c.start_time);
            const e = timeToMinutes(c.end_time);
            if (s < minMins) minMins = Math.floor(s / 30) * 30;
            if (e > maxMins) maxMins = Math.ceil(e / 30) * 30;
            if (conflictMap.has(String(c.id))) {
                visibleConflictCount += 1;
            }
        });

        dayCoursesList.push(dayCourses);
    }

    if (visibleConflictCount > 0) {
        const conflictBanner = document.createElement("div");
        conflictBanner.className = "calendar-conflict-banner";
        conflictBanner.textContent = `⚠ 本週畫面中有 ${visibleConflictCount} 堂課程存在時段衝突（已用紅框標示），建議拖曳調整後再點擊儲存。`;
        calendarContainer.appendChild(conflictBanner);
    }

    const totalSlots = Math.max(1, (maxMins - minMins) / SLOT_MINUTES);
    const totalHeightPx = totalSlots * SLOT_HEIGHT_PX;

    const wrapper = document.createElement("div");
    wrapper.className = "timeline-wrapper";

    const grid = document.createElement("div");
    grid.className = "timeline-grid";

    // 表頭（sticky 固定於頂端）
    const headerRow = document.createElement("div");
    headerRow.className = "timeline-header";

    const timeHead = document.createElement("div");
    timeHead.className = "timeline-header-time";
    timeHead.textContent = "時段";
    headerRow.appendChild(timeHead);

    for (let dayIdx = 0; dayIdx < 7; dayIdx++) {
        const dayHead = document.createElement("div");
        dayHead.className = "timeline-header-day";
        dayHead.innerHTML = `${weekdayLabels[dayIdx]}<span>${weekDates[dayIdx]}</span>`;
        headerRow.appendChild(dayHead);
    }
    grid.appendChild(headerRow);

    // 主體
    const bodyRow = document.createElement("div");
    bodyRow.className = "timeline-body";

    const timeAxis = document.createElement("div");
    timeAxis.className = "timeline-time-axis";
    timeAxis.style.height = `${totalHeightPx}px`;

    for (let s = 0; s < totalSlots; s++) {
        const slotMins = minMins + s * SLOT_MINUTES;
        const isHour = slotMins % 60 === 0;
        const labelDiv = document.createElement("div");
        labelDiv.className = `timeline-time-label ${isHour ? "is-hour" : "is-half"}`;
        labelDiv.textContent = isHour ? minutesToTimeStr(slotMins) : ":30";
        timeAxis.appendChild(labelDiv);
    }
    bodyRow.appendChild(timeAxis);

    for (let dayIdx = 0; dayIdx < 7; dayIdx++) {
        const colDate = weekDates[dayIdx];
        const dayCol = document.createElement("div");
        dayCol.className = "timeline-day-col";
        dayCol.style.height = `${totalHeightPx}px`;

        // 30 分鐘背景感應格
        for (let s = 0; s < totalSlots; s++) {
            const slotMins = minMins + s * SLOT_MINUTES;
            const slotTimeStr = minutesToTimeStr(slotMins);
            const isHourEnd = (slotMins + SLOT_MINUTES) % 60 === 0;

            const slotDiv = document.createElement("div");
            slotDiv.className = `timeline-slot ${isHourEnd ? "is-hour-end" : ""}`.trim();
            slotDiv.dataset.time = slotTimeStr;
            slotDiv.dataset.date = colDate;
            slotDiv.dataset.dayIdx = String(dayIdx);
            slotDiv.dataset.mins = String(slotMins);
            slotDiv.title = `點擊可於 ${colDate} ${slotTimeStr} 新增課程`;

            slotDiv.addEventListener("click", () => {
                openQuickAddAtCalendarSlot(colDate, dayIdx, slotMins);
            });

            dayCol.appendChild(slotDiv);
        }

        // 依起訖時間比例定位課程卡片
        const layoutItems = layoutDayEvents(dayCoursesList[dayIdx]);
        layoutItems.forEach(({ course, startMins, endMins, col, totalCols }) => {
            const topPx = ((startMins - minMins) / SLOT_MINUTES) * SLOT_HEIGHT_PX + 1;
            const heightPx = Math.max(32, ((endMins - startMins) / SLOT_MINUTES) * SLOT_HEIGHT_PX - 2);
            const widthPct = 100 / totalCols;
            const leftPct = col * widthPct;

            const card = document.createElement("div");
            const conflictReasons = conflictMap.get(String(course.id));
            const singleClass = course.recurrence_type === "single" ? "is-single" : "";
            const pendingClass = course._isPendingMove ? "is-pending-move" : "";
            const conflictClass = conflictReasons ? "is-conflict" : "";
            card.className = `timeline-event ${singleClass} ${pendingClass} ${conflictClass}`.trim();
            card.style.top = `${topPx}px`;
            card.style.height = `${heightPx}px`;
            card.style.left = `calc(${leftPct}% + 2px)`;
            card.style.width = `calc(${widthPct}% - 4px)`;
            card.draggable = false;
            card.style.touchAction = "none";

            const teacherLabel = course.teacher_name || course.teacher_username;
            const roomLabel = course.preferred_room || "未指定教室";
            card.title = `${course.course_name}（${String(course.start_time).slice(0, 5)} - ${String(course.end_time).slice(0, 5)}）\n${teacherLabel}｜${roomLabel}\n拖曳可移動時段，點擊可編輯或刪除`;

            card.addEventListener("pointerdown", event => {
                if (event.button !== 0) return;
                event.stopPropagation();

                const rect = card.getBoundingClientRect();
                const ghostEl = card.cloneNode(true);
                ghostEl.style.position = "fixed";
                ghostEl.style.width = `${rect.width}px`;
                ghostEl.style.height = `${rect.height}px`;
                ghostEl.style.left = `${rect.left}px`;
                ghostEl.style.top = `${rect.top}px`;
                ghostEl.style.zIndex = "2000";
                ghostEl.style.opacity = "0.85";
                ghostEl.style.pointerEvents = "none";
                ghostEl.style.boxShadow = "0 12px 28px rgba(15, 23, 42, 0.3)";

                activeDrag = {
                    course,
                    card,
                    grid,
                    ghostEl,
                    pointerId: event.pointerId,
                    offsetX: event.clientX - rect.left,
                    offsetY: event.clientY - rect.top,
                    startX: event.clientX,
                    startY: event.clientY,
                    lastClientX: event.clientX,
                    lastClientY: event.clientY,
                    anchorDate: dateInput.value,
                    hoveredSlot: null,
                    moved: false
                };
            });

            const topRow = document.createElement("div");
            topRow.className = "timeline-event-top";

            const timeDiv = document.createElement("div");
            timeDiv.className = "timeline-event-time";
            timeDiv.textContent = `${String(course.start_time).slice(0, 5)} - ${String(course.end_time).slice(0, 5)}`;
            topRow.appendChild(timeDiv);

            const badgesDiv = document.createElement("div");
            badgesDiv.className = "timeline-event-badges";

            const badge = document.createElement("span");
            badge.className = "calendar-badge";
            badge.textContent = course.recurrence_type === "single" ? "單次" : "每週";
            badgesDiv.appendChild(badge);

            if (course._isPendingMove) {
                const pendingBadge = document.createElement("span");
                pendingBadge.className = "calendar-pending-badge";
                pendingBadge.textContent = "未儲存";
                badgesDiv.appendChild(pendingBadge);
            }

            if (conflictReasons) {
                const conflictBadge = document.createElement("span");
                conflictBadge.className = "calendar-conflict-badge";
                if (conflictReasons.has("teacher") && conflictReasons.has("room")) {
                    conflictBadge.textContent = "師室衝堂";
                } else if (conflictReasons.has("teacher")) {
                    conflictBadge.textContent = "師衝堂";
                } else {
                    conflictBadge.textContent = "室衝堂";
                }
                badgesDiv.appendChild(conflictBadge);
            }

            topRow.appendChild(badgesDiv);
            card.appendChild(topRow);

            const titleDiv = document.createElement("div");
            titleDiv.className = "timeline-event-title";
            titleDiv.textContent = course.course_name;
            card.appendChild(titleDiv);

            if (heightPx >= 54) {
                const metaDiv = document.createElement("div");
                metaDiv.className = "timeline-event-meta";
                metaDiv.textContent = `${teacherLabel}｜${roomLabel}`;
                card.appendChild(metaDiv);
            }

            dayCol.appendChild(card);
        });

        bodyRow.appendChild(dayCol);
    }

    grid.appendChild(bodyRow);
    wrapper.appendChild(grid);
    calendarContainer.appendChild(wrapper);
}

async function loadWeeklyCalendar(anchorDateStr = null, clearPending = true) {
    const calendarContainer = document.getElementById("calendarContainer");
    calendarContainer.textContent = "載入行事曆中...";

    if (clearPending) {
        pendingCalendarChanges.clear();
    }

    try {
        const response = await fetch(`${API_URL}/courses/admin/all`, {
            credentials: "include"
        });
        if (!response.ok) {
            throw new Error("無法取得課程資料");
        }
        const data = await response.json();
        calendarBaseCourses = data.courses || [];
        renderCalendarGrid(getEffectiveCalendarCourses(), anchorDateStr || currentCalendarAnchorDate || toIsoDate(new Date()));
    } catch (error) {
        console.error(error);
        calendarContainer.textContent = "載入週行事曆失敗，請稍後再試。";
    }
}

showCalendarButton.addEventListener("click", async () => {
    if (!calendarSection.hidden && !confirmLeaveUnsavedCalendar()) {
        return;
    }
    courseFormSection.hidden = true;
    showMainView("calendar");
    syncAddButtonUI();
    await loadWeeklyCalendar();
});

// =========================
// 頁面初始化
// =========================
async function initializePage() {
    const isAdmin = await checkAdmin();
    if (!isAdmin) {
        return;
    }

    updateDateFields();
    syncAddButtonUI();
    await Promise.all([loadTeachers(), loadSpacesOptions()]);
    await loadAllCourses();
}

initializePage();
