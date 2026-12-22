const welcomeMessage = document.getElementById("welcomeMessage");
const logoutButton = document.getElementById("logoutButton");

const showCoursesButton = document.getElementById("showCoursesButton");
const courseSection = document.getElementById("courseSection");
const courseList = document.getElementById("courseList");
const teacherCalendarContainer = document.getElementById("teacherCalendarContainer");

const timetableViewBtn = document.getElementById("timetableViewBtn");
const listViewBtn = document.getElementById("listViewBtn");

const addCourseButton = document.getElementById("addCourseButton");
const courseFormSection = document.getElementById("courseFormSection");
const courseForm = document.getElementById("courseForm");

const recurrenceType = document.getElementById("recurrenceType");
const singleDateGroup = document.getElementById("singleDateGroup");
const weeklyDateGroup = document.getElementById("weeklyDateGroup");

const cancelCourseButton = document.getElementById("cancelCourseButton");
const deleteEditingCourseButton = document.getElementById("deleteEditingCourseButton");

const courseId = document.getElementById("courseId");
const courseFormTitle = courseFormSection.querySelector("h2");
const submitCourseButton = courseForm.querySelector('button[type="submit"]');

const SLOT_MINUTES = 30;
const SLOT_HEIGHT_PX = 26;

let myCoursesCache = [];
const pendingCalendarChanges = new Map();
let currentViewMode = "timetable"; // "timetable" | "list"
let currentAnchorDate = toIsoDate(new Date());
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
// 離開頁面防呆
// =========================

window.addEventListener("beforeunload", event => {
    if (pendingCalendarChanges.size > 0) {
        event.preventDefault();
        event.returnValue = "";
    }
});

function confirmLeaveUnsavedCalendar() {
    if (pendingCalendarChanges.size === 0) {
        return true;
    }
    const ok = confirm("週課表尚有未儲存的課程移動變更，確定要離開並放棄這些變更嗎？");
    if (ok) {
        pendingCalendarChanges.clear();
    }
    return ok;
}


// =========================
// 錯誤訊息與日期時間工具
// =========================

function getErrorMessage(detail, defaultMessage) {
    if (Array.isArray(detail)) {
        return detail.map(item => {
            if (typeof item === "object" && item !== null) {
                return item.msg || JSON.stringify(item);
            }
            return String(item);
        }).join("\n");
    }

    if (typeof detail === "object" && detail !== null) {
        return detail.msg || JSON.stringify(detail);
    }

    return detail || defaultMessage;
}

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

function getPyWeekdayFromIso(isoDate) {
    const d = new Date(`${isoDate}T00:00:00`);
    return (d.getDay() + 6) % 7;
}


// =========================
// 確認教師登入身分
// =========================

async function checkTeacher() {
    const data = await requireAuth("teacher");
    if (!data) {
        return false;
    }

    welcomeMessage.textContent = formatWelcomeText(data);
    return true;
}

setupLogout(logoutButton);


// =========================
// 檢視模式切換（週課表 / 清單檢視）
// =========================

function setCourseViewMode(mode) {
    if (mode === "list" && currentViewMode === "timetable") {
        if (!confirmLeaveUnsavedCalendar()) {
            return;
        }
    }

    currentViewMode = mode;
    const isTimetable = mode === "timetable";

    timetableViewBtn.classList.toggle("is-active", isTimetable);
    listViewBtn.classList.toggle("is-active", !isTimetable);

    teacherCalendarContainer.hidden = !isTimetable;
    courseList.hidden = isTimetable;

    if (isTimetable) {
        renderTeacherTimetable(currentAnchorDate);
    } else {
        renderCourseListView();
    }
}

timetableViewBtn.addEventListener("click", () => setCourseViewMode("timetable"));
listViewBtn.addEventListener("click", () => setCourseViewMode("list"));


// =========================
// 重設課程表單
// =========================

function resetCourseForm() {
    courseForm.reset();

    courseId.value = "";
    recurrenceType.value = "single";

    singleDateGroup.hidden = false;
    weeklyDateGroup.hidden = true;

    courseFormTitle.textContent = "新增課程";
    submitCourseButton.textContent = "送出課程";
    deleteEditingCourseButton.hidden = true;
}


// =========================
// 查詢教師自己的課程
// =========================

function formatCourseDate(course) {
    if (course.recurrence_type === "single") {
        return `單次課程：${course.course_date}`;
    }

    const weekdays = [
        "星期一", "星期二", "星期三",
        "星期四", "星期五", "星期六", "星期日"
    ];

    return `每週${weekdays[course.weekday]}（${course.effective_start_date} ～ ${course.effective_end_date}）`;
}

async function loadCourses(clearPending = true) {
    teacherCalendarContainer.textContent = "課程載入中...";
    courseList.textContent = "課程載入中...";

    if (clearPending) {
        pendingCalendarChanges.clear();
    }

    try {
        const response = await fetch(`${API_URL}/courses/my`, {
            method: "GET",
            credentials: "include"
        });

        if (!response.ok) {
            throw new Error("無法取得課程資料");
        }

        const data = await response.json();
        myCoursesCache = Array.isArray(data.courses) ? data.courses : [];

        renderTeacherTimetable(currentAnchorDate);
        renderCourseListView();
    } catch (error) {
        teacherCalendarContainer.textContent = error.message;
        courseList.textContent = error.message;
    }
}


// =========================
// 渲染清單檢視
// =========================

function renderCourseListView() {
    courseList.innerHTML = "";

    if (myCoursesCache.length === 0) {
        courseList.textContent = "目前沒有建立任何課程。";
        return;
    }

    myCoursesCache.forEach(course => {
        const item = document.createElement("div");

        item.innerHTML = `
            <h3></h3>
            <p class="course-date"></p>
            <p class="course-time"></p>
            <p class="course-room"></p>
            <button type="button" class="editCourseButton">修改</button>
            <button type="button" class="deleteCourseButton">刪除</button>
            <hr>
        `;

        item.querySelector("h3").textContent = course.course_name;

        item.querySelector(".course-date").textContent =
            `上課日期：${formatCourseDate(course)}`;

        item.querySelector(".course-time").textContent =
            `上課時間：${course.start_time.slice(0, 5)}～${course.end_time.slice(0, 5)}`;

        item.querySelector(".course-room").textContent =
            `教室：${formatRoomPreferences(course)}`;

        item.querySelector(".editCourseButton").addEventListener("click", () => {
            editCourse(course);
        });

        item.querySelector(".deleteCourseButton").addEventListener("click", () => {
            deleteCourse(course.id);
        });

        courseList.appendChild(item);
    });
}


// =========================
// 拖曳暫存、衝堂比對與批次儲存
// =========================

function getEffectiveTeacherCourses() {
    return myCoursesCache.map(course => {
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

function computeSelfConflicts(courses) {
    const conflictIds = new Set();

    for (let i = 0; i < courses.length; i++) {
        for (let j = i + 1; j < courses.length; j++) {
            const a = courses[i];
            const b = courses[j];

            if (!coursesOverlapInDate(a, b)) continue;

            const aStart = timeToMinutes(a.start_time);
            const aEnd = timeToMinutes(a.end_time);
            const bStart = timeToMinutes(b.start_time);
            const bEnd = timeToMinutes(b.end_time);

            if (aStart < bEnd && bStart < aEnd) {
                conflictIds.add(String(a.id));
                conflictIds.add(String(b.id));
            }
        }
    }

    return conflictIds;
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
    const baseCourse = myCoursesCache.find(c => String(c.id) === String(course.id)) || course;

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

    renderTeacherTimetable(anchorDateStr);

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

    const conflictIds = computeSelfConflicts(getEffectiveTeacherCourses());
    const movedConflicts = Array.from(pendingCalendarChanges.values()).filter(item =>
        conflictIds.has(String(item.courseId))
    );
    if (movedConflicts.length > 0) {
        const names = movedConflicts.map(item => `• 「${item.course_name}」`).join("\n");
        const ok = confirm(
            `⚠ 偵測到以下異動後的課程與您的其他課程時段重疊：\n${names}\n\n確定仍要儲存這些變更嗎？`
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
            const response = await fetch(`${API_URL}/courses/${item.courseId}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                body: JSON.stringify(payload)
            });
            const result = await response.json();
            if (!response.ok) {
                throw new Error(getErrorMessage(result.detail, "更新失敗"));
            }
            pendingCalendarChanges.delete(idKey);
            successCount += 1;
        } catch (err) {
            errors.push(`「${item.course_name}」：${err.message}`);
        }
    }

    currentAnchorDate = anchorDateStr || currentAnchorDate;
    await loadCourses(false);

    if (errors.length === 0) {
        showCalendarStatus(`已成功儲存 ${successCount} 筆課程異動！`);
    } else {
        showCalendarStatus(
            `成功儲存 ${successCount} 筆，另有 ${errors.length} 筆失敗：${errors.join("；")}`,
            true
        );
    }
}

// =========================
// 同日重疊課程並排欄位計算
// =========================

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


// =========================
// 渲染 30 分鐘刻度比例週課表
// =========================

function openQuickAddAtSlot(colDate, dayIdx, startMins) {
    resetCourseForm();

    recurrenceType.value = "weekly";
    singleDateGroup.hidden = true;
    weeklyDateGroup.hidden = false;

    document.getElementById("weekday").value = String(dayIdx);
    document.getElementById("courseDate").value = colDate;

    const endMins = Math.min(startMins + 120, 23 * 60 + 30);
    document.getElementById("startTime").value = minutesToTimeStr(startMins);
    document.getElementById("endTime").value = minutesToTimeStr(endMins);

    courseFormSection.hidden = false;
    courseFormSection.scrollIntoView({ behavior: "smooth" });
    document.getElementById("courseName").focus();
}

function renderTeacherTimetable(anchorDateStr) {
    currentAnchorDate = anchorDateStr || toIsoDate(new Date());
    teacherCalendarContainer.innerHTML = "";

    const effectiveCourses = getEffectiveTeacherCourses();

    const monday = getMondayOfWeek(currentAnchorDate);
    const weekDates = [];
    for (let i = 0; i < 7; i++) {
        const d = new Date(monday);
        d.setDate(monday.getDate() + i);
        weekDates.push(toIsoDate(d));
    }

    const weekStart = weekDates[0];
    const weekEnd = weekDates[6];
    const conflictIds = computeSelfConflicts(effectiveCourses);

    // 週次切換控制列
    const controls = document.createElement("div");
    controls.className = "calendar-controls";

    const prevWeekBtn = document.createElement("button");
    prevWeekBtn.type = "button";
    prevWeekBtn.className = "calendar-nav-btn";
    prevWeekBtn.textContent = "← 上一週";
    prevWeekBtn.addEventListener("click", () => {
        renderTeacherTimetable(shiftIsoDate(currentAnchorDate, -7));
    });

    const todayBtn = document.createElement("button");
    todayBtn.type = "button";
    todayBtn.className = "calendar-nav-btn";
    todayBtn.textContent = "本週";
    todayBtn.addEventListener("click", () => {
        renderTeacherTimetable(toIsoDate(new Date()));
    });

    const nextWeekBtn = document.createElement("button");
    nextWeekBtn.type = "button";
    nextWeekBtn.className = "calendar-nav-btn";
    nextWeekBtn.textContent = "下一週 →";
    nextWeekBtn.addEventListener("click", () => {
        renderTeacherTimetable(shiftIsoDate(currentAnchorDate, 7));
    });

    const label = document.createElement("label");
    label.htmlFor = "teacherWeekDate";
    label.textContent = "選擇日期：";
    label.style.margin = "0";

    const dateInput = document.createElement("input");
    dateInput.type = "date";
    dateInput.id = "teacherWeekDate";
    dateInput.value = currentAnchorDate;
    dateInput.addEventListener("change", () => {
        renderTeacherTimetable(dateInput.value);
    });

    const rangeSpan = document.createElement("span");
    rangeSpan.className = "calendar-range-label";
    rangeSpan.textContent = `顯示區間：${weekStart} ～ ${weekEnd}`;

    controls.append(prevWeekBtn, todayBtn, nextWeekBtn, label, dateInput, rangeSpan);
    teacherCalendarContainer.appendChild(controls);

    const hint = document.createElement("p");
    hint.className = "calendar-hint";
    hint.textContent = "提示：支援整點與半點（:30）刻度！拖曳課程卡片時可同步使用滾輪捲動頁面，點擊卡片可完整編輯／刪除，點擊空白格子可快速新增課程。";
    teacherCalendarContainer.appendChild(hint);

    // 右下角懸浮操作與狀態區（不佔據文件高度，避免週課表上下晃動）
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
            renderTeacherTimetable(dateInput.value);
            showCalendarStatus("已取消未儲存的課程異動，恢復為目前資料庫排課。");
        });

        saveActions.append(saveBtn, discardBtn);
        saveBar.append(saveInfo, saveActions);
        floatingDock.appendChild(saveBar);
    }

    teacherCalendarContainer.appendChild(floatingDock);

    const weekdayLabels = ["星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"];
    const dayCoursesList = [];
    let minMins = 8 * 60;
    let maxMins = 22 * 60;
    let visibleConflictCount = 0;

    for (let dayIdx = 0; dayIdx < 7; dayIdx++) {
        const colDate = weekDates[dayIdx];
        const dayCourses = effectiveCourses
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
            if (conflictIds.has(String(c.id))) {
                visibleConflictCount += 1;
            }
        });

        dayCoursesList.push(dayCourses);
    }

    if (visibleConflictCount > 0) {
        const conflictBanner = document.createElement("div");
        conflictBanner.className = "calendar-conflict-banner";
        conflictBanner.textContent = `⚠ 本週課表中有 ${visibleConflictCount} 堂課程時段重疊（已用紅框標示），建議拖曳調整後再點擊儲存。`;
        teacherCalendarContainer.appendChild(conflictBanner);
    }

    const totalSlots = Math.max(1, (maxMins - minMins) / SLOT_MINUTES);
    const totalHeightPx = totalSlots * SLOT_HEIGHT_PX;

    const wrapper = document.createElement("div");
    wrapper.className = "timeline-wrapper";

    const grid = document.createElement("div");
    grid.className = "timeline-grid";

    // 表頭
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

    // 主體（左側時間軸 ＋ 七天欄位）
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
                openQuickAddAtSlot(colDate, dayIdx, slotMins);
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
            const isSingle = course.recurrence_type === "single";
            const isPending = course._isPendingMove;
            const isConflict = conflictIds.has(String(course.id));
            card.className = `timeline-event ${isSingle ? "is-single" : ""} ${isPending ? "is-pending-move" : ""} ${isConflict ? "is-conflict" : ""}`.trim();
            card.style.top = `${topPx}px`;
            card.style.height = `${heightPx}px`;
            card.style.left = `calc(${leftPct}% + 2px)`;
            card.style.width = `calc(${widthPct}% - 4px)`;
            card.draggable = false;
            card.style.touchAction = "none";
            card.title = `${course.course_name}（${String(course.start_time).slice(0, 5)} - ${String(course.end_time).slice(0, 5)}）\n教室：${course.preferred_room || "未指定"}\n拖曳可移動時段，點擊可編輯`;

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

            // 第一行：時間 ＋ 標籤並排，節省垂直高度不裁切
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
            badge.textContent = isSingle ? "單次" : "每週";
            badgesDiv.appendChild(badge);

            if (isPending) {
                const pendingBadge = document.createElement("span");
                pendingBadge.className = "calendar-pending-badge";
                pendingBadge.textContent = "未儲存";
                badgesDiv.appendChild(pendingBadge);
            }

            if (isConflict) {
                const conflictBadge = document.createElement("span");
                conflictBadge.className = "calendar-conflict-badge";
                conflictBadge.textContent = "重疊";
                badgesDiv.appendChild(conflictBadge);
            }

            topRow.appendChild(badgesDiv);
            card.appendChild(topRow);

            // 第二行：課程名稱
            const titleDiv = document.createElement("div");
            titleDiv.className = "timeline-event-title";
            titleDiv.textContent = course.course_name;
            card.appendChild(titleDiv);

            // 第三行：教室資訊（1 小時以上卡片皆可完整顯示）
            if (heightPx >= 54) {
                const metaDiv = document.createElement("div");
                metaDiv.className = "timeline-event-meta";
                metaDiv.textContent = `教室：${formatRoomPreferences(course)}`;
                card.appendChild(metaDiv);
            }

            dayCol.appendChild(card);
        });

        bodyRow.appendChild(dayCol);
    }

    grid.appendChild(bodyRow);
    wrapper.appendChild(grid);
    teacherCalendarContainer.appendChild(wrapper);
}


// =========================
// 編輯課程
// =========================

function editCourse(course) {
    courseId.value = course.id;

    document.getElementById("courseName").value = course.course_name;
    recurrenceType.value = course.recurrence_type;

    if (course.recurrence_type === "single") {
        singleDateGroup.hidden = false;
        weeklyDateGroup.hidden = true;

        document.getElementById("courseDate").value =
            course.course_date ? course.course_date.slice(0, 10) : "";
    } else {
        singleDateGroup.hidden = true;
        weeklyDateGroup.hidden = false;

        document.getElementById("weekday").value = String(course.weekday);

        document.getElementById("effectiveStartDate").value =
            course.effective_start_date.slice(0, 10);

        document.getElementById("effectiveEndDate").value =
            course.effective_end_date.slice(0, 10);
    }

    document.getElementById("startTime").value = course.start_time.slice(0, 5);
    document.getElementById("endTime").value = course.end_time.slice(0, 5);

    document.getElementById("preferredRoom").value =
        course.preferred_room || "";
    document.getElementById("preferredRoom2").value = course.preferred_room_2 || "";
    document.getElementById("preferredRoom3").value = course.preferred_room_3 || "";

    courseFormTitle.textContent = "修改課程";
    submitCourseButton.textContent = "儲存修改";
    deleteEditingCourseButton.hidden = false;

    courseFormSection.hidden = false;
    courseFormSection.scrollIntoView({ behavior: "smooth" });
}

deleteEditingCourseButton.addEventListener("click", async () => {
    const id = courseId.value;
    if (!id) return;
    await deleteCourse(id);
});


// =========================
// 刪除課程
// =========================

async function deleteCourse(id) {
    const confirmed = confirm("確定要刪除這門課程嗎？");

    if (!confirmed) {
        return;
    }

    try {
        const response = await fetch(`${API_URL}/courses/${id}`, {
            method: "DELETE",
            credentials: "include"
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(
                getErrorMessage(result.detail, "課程刪除失敗")
            );
        }

        alert("課程刪除成功！");
        pendingCalendarChanges.delete(String(id));
        if (String(courseId.value) === String(id)) {
            resetCourseForm();
            courseFormSection.hidden = true;
        }
        await loadCourses(false);
    } catch (error) {
        alert(error.message);
    }
}


// =========================
// 新增課程按鈕 & 查看課程按鈕
// =========================

addCourseButton.addEventListener("click", () => {
    resetCourseForm();
    courseFormSection.hidden = false;
    courseFormSection.scrollIntoView({ behavior: "smooth" });
});

showCoursesButton.addEventListener("click", async () => {
    if (!confirmLeaveUnsavedCalendar()) {
        return;
    }
    courseFormSection.hidden = true;
    await loadCourses();
    courseSection.scrollIntoView({ behavior: "smooth" });
});


// =========================
// 切換單次 / 每週課程
// =========================

recurrenceType.addEventListener("change", () => {
    if (recurrenceType.value === "single") {
        singleDateGroup.hidden = false;
        weeklyDateGroup.hidden = true;
    } else {
        singleDateGroup.hidden = true;
        weeklyDateGroup.hidden = false;
    }
});


// =========================
// 取消課程表單
// =========================

cancelCourseButton.addEventListener("click", () => {
    resetCourseForm();
    courseFormSection.hidden = true;
});


// =========================
// 新增 / 修改課程送出
// =========================

courseForm.addEventListener("submit", async event => {
    event.preventDefault();

    const type = recurrenceType.value;
    const id = courseId.value;

    const startDate = document.getElementById("effectiveStartDate");
    const endDate = document.getElementById("effectiveEndDate");
    const singleDate = document.getElementById("courseDate");
    const startTimeVal = document.getElementById("startTime").value;
    const endTimeVal = document.getElementById("endTime").value;

    if (startTimeVal >= endTimeVal) {
        alert("課程結束時間必須晚於開始時間。");
        return;
    }

    if (type === "single" && !singleDate.value) {
        alert("請填寫單次課程的上課日期。");
        return;
    }

    if (type === "weekly") {
        if (!startDate.value || !endDate.value) {
            alert("請填寫課程開始日期及結束日期。");
            return;
        }

        if (startDate.value > endDate.value) {
            alert("課程結束日期不可早於開始日期。");
            return;
        }

        if (!startDate.checkValidity() || !endDate.checkValidity()) {
            alert("請輸入有效的課程日期，年份範圍為 0001～9999。");
            return;
        }
    }

    const courseData = {
        course_name: document.getElementById("courseName").value.trim(),
        recurrence_type: type,
        course_date: type === "single" ? singleDate.value || null : null,
        weekday: type === "weekly" ? Number(document.getElementById("weekday").value) : null,
        effective_start_date: type === "weekly" ? startDate.value || null : null,
        effective_end_date: type === "weekly" ? endDate.value || null : null,
        start_time: startTimeVal,
        end_time: endTimeVal,
        preferred_room: document.getElementById("preferredRoom").value.trim() || null,
        preferred_room_2: document.getElementById("preferredRoom2").value.trim() || null,
        preferred_room_3: document.getElementById("preferredRoom3").value.trim() || null
    };

    const isEditing = Boolean(id);
    const url = isEditing ? `${API_URL}/courses/${id}` : `${API_URL}/courses/`;

    try {
        const response = await fetch(url, {
            method: isEditing ? "PUT" : "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify(courseData)
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(
                getErrorMessage(
                    result.detail,
                    isEditing ? "課程修改失敗" : "課程新增失敗"
                )
            );
        }

        alert(isEditing ? "課程修改成功！" : "課程新增成功！");

        resetCourseForm();
        courseFormSection.hidden = true;

        await loadCourses(false);
    } catch (error) {
        alert(error.message);
    }
});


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
// 頁面載入時執行
// =========================

checkTeacher().then(async ok => {
    if (!ok) return;
    await Promise.all([loadSpacesOptions(), loadCourses()]);

    const params = new URLSearchParams(window.location.search);
    if (params.get("action") === "add") {
        resetCourseForm();
        courseFormSection.hidden = false;
        courseFormSection.scrollIntoView({ behavior: "smooth" });
    }
});
