
// API_URL 由 js/common.js 提供

// =========================
// 取得 HTML 元素
// =========================
const welcomeMessage = document.getElementById("welcomeMessage");
const logoutButton = document.getElementById("logoutButton");

const teacherId = document.getElementById("teacherId");
const courseList = document.getElementById("courseList");

const courseSection = document.getElementById("courseSection");
const courseFormSection = document.getElementById("courseFormSection");
const conflictSection = document.getElementById("conflictSection");
const calendarSection = document.getElementById("calendarSection");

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

const singleDateGroup = document.getElementById("singleDateGroup");
const weeklyDateGroup = document.getElementById("weeklyDateGroup");


// =========================
// 管理員登入驗證
// =========================
async function checkAdmin() {
    const data = await requireAuth("admin");
    if (!data) {
        return false;
    }

    welcomeMessage.textContent = `管理員您好，${data.username}`;
    return true;
}


// =========================
// 登出
// =========================
setupLogout(logoutButton);


// =========================
// 切換顯示區域
// =========================
function showSection(section) {
    courseSection.hidden = true;
    courseFormSection.hidden = true;
    conflictSection.hidden = true;
    calendarSection.hidden = true;

    section.hidden = false;
}


// =========================
// 載入已核准教師名單
// =========================
async function loadTeachers() {
    try {
        const response = await fetch(
            `${API_URL}/auth/admin/teachers`,
            {
                credentials: "include"
            }
        );

        if (!response.ok) {
            throw new Error("無法取得教師名單");
        }

        const teachers = await response.json();

        teacherId.innerHTML = '<option value="">請選擇老師</option>';

        teachers.forEach(teacher => {
            const option = document.createElement("option");

            option.value = teacher.id;
            option.textContent =
                `${teacher.full_name}（${teacher.username}）`;

            teacherId.appendChild(option);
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
        return `單次課程：${course.course_date}`;
    }

    const weekdays = [
        "星期一", "星期二", "星期三",
        "星期四", "星期五", "星期六", "星期日"
    ];

    return `每週${weekdays[course.weekday]}（${course.effective_start_date} ～ ${course.effective_end_date}）`;
}


// =========================
// 載入所有課程
// =========================
async function loadAllCourses() {
    try {
        const response = await fetch(
            `${API_URL}/courses/admin/all`,
            {
                credentials: "include"
            }
        );

        if (!response.ok) {
            throw new Error("無法取得課程資料");
        }

        const data = await response.json();

        courseList.innerHTML = "";

        if (data.courses.length === 0) {
            courseList.textContent = "目前沒有任何課程資料。";
            return;
        }

        const table = document.createElement("table");
        table.className = "course-table";

        const headers = [
            "課程名稱",
            "授課老師",
            "課程日期",
            "開始時間",
            "結束時間",
            "希望教室",
            "操作"
        ];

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

        data.courses.forEach(course => {
            const row = document.createElement("tr");

            const values = [
                course.course_name,
                course.teacher_name || course.teacher_username,
                formatCourseDate(course),
                String(course.start_time).slice(0, 5),
                String(course.end_time).slice(0, 5),
                course.preferred_room || "未指定"
            ];

            values.forEach(value => {
                const td = document.createElement("td");
                td.textContent = value ?? "";
                row.appendChild(td);
            });

            // 編輯按鈕
            const actionCell = document.createElement("td");

            const editButton = document.createElement("button");
            editButton.textContent = "編輯";
            editButton.type = "button";

            editButton.addEventListener("click", function () {
                editCourse(course);
            });

            // 刪除按鈕
            const deleteButton = document.createElement("button");
            deleteButton.textContent = "刪除";
            deleteButton.type = "button";

            deleteButton.addEventListener("click", function () {
                deleteCourse(course.id, course.course_name);
            });

            actionCell.appendChild(editButton);
            actionCell.appendChild(deleteButton);

            row.appendChild(actionCell);
            tbody.appendChild(row);
        });

        table.appendChild(tbody);
        courseList.appendChild(table);

    } catch (error) {
        console.error(error);
        courseList.textContent = "載入課程失敗，請稍後再試。";
    }
}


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


// =========================
// 清空課程表單
// =========================
function resetCourseForm() {
    courseForm.reset();

    courseId.value = "";
    formTitle.textContent = "新增課程";

    recurrenceType.value = "single";
    updateDateFields();
}


// =========================
// 顯示新增課程表單
// =========================
document.getElementById("addCourseButton")
    .addEventListener("click", function () {

        resetCourseForm();
        showSection(courseFormSection);
    });


// =========================
// 編輯課程
// =========================
function editCourse(course) {
    resetCourseForm();

    courseId.value = course.id;
    teacherId.value = course.teacher_id;

    courseName.value = course.course_name;
    recurrenceType.value = course.recurrence_type;

    courseDate.value = course.course_date || "";

    weekday.value = course.weekday ?? 0;

    effectiveStartDate.value =
        course.effective_start_date || "";

    effectiveEndDate.value =
        course.effective_end_date || "";

    startTime.value = String(course.start_time).slice(0, 5);
    endTime.value = String(course.end_time).slice(0, 5);

    preferredRoom.value = course.preferred_room || "";

    formTitle.textContent = "修改課程";

    updateDateFields();
    showSection(courseFormSection);
}


// =========================
// 新增／修改課程
// =========================
courseForm.addEventListener("submit", async function (event) {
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

        course_date: recurrenceType.value === "single"
            ? courseDate.value
            : null,

        weekday: recurrenceType.value === "weekly"
            ? Number(weekday.value)
            : null,

        effective_start_date: recurrenceType.value === "weekly"
            ? effectiveStartDate.value
            : null,

        effective_end_date: recurrenceType.value === "weekly"
            ? effectiveEndDate.value
            : null,

        start_time: startTime.value,
        end_time: endTime.value,

        preferred_room: preferredRoom.value.trim() || null
    };

    const id = courseId.value;

    const url = id
        ? `${API_URL}/courses/admin/${id}`
        : `${API_URL}/courses/admin/create`;

    const method = id ? "PUT" : "POST";

    try {
        const response = await fetch(url, {
            method: method,
            headers: {
                "Content-Type": "application/json"
            },
            credentials: "include",
            body: JSON.stringify(data)
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.detail || "課程儲存失敗");
        }

        alert(result.message || "課程儲存成功！");

        resetCourseForm();
        showSection(courseSection);

        await loadAllCourses();

    } catch (error) {
        console.error(error);
        alert(error.message);
    }
});


// =========================
// 刪除課程
// =========================
async function deleteCourse(id, name) {

    const confirmed = confirm(
        `確定要刪除課程「${name}」嗎？\n此操作無法復原。`
    );

    if (!confirmed) {
        return;
    }

    try {
        const response = await fetch(
            `${API_URL}/courses/admin/${id}`,
            {
                method: "DELETE",
                credentials: "include"
            }
        );

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.detail || "刪除課程失敗");
        }

        alert(result.message || "課程刪除成功！");

        await loadAllCourses();

    } catch (error) {
        console.error(error);
        alert(error.message);
    }
}


// =========================
// 取消表單
// =========================
document.getElementById("cancelCourseButton")
    .addEventListener("click", function () {

        resetCourseForm();
        showSection(courseSection);
    });


// =========================
// 顯示所有課程
// =========================
document.getElementById("showCoursesButton")
    .addEventListener("click", async function () {

        showSection(courseSection);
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

                row.appendChild(teacherCell);
                row.appendChild(c1Cell);
                row.appendChild(c2Cell);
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

                row.appendChild(roomCell);
                row.appendChild(c1Cell);
                row.appendChild(c2Cell);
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

document.getElementById("showConflictsButton")
    .addEventListener("click", async function () {
        showSection(conflictSection);
        await loadCourseConflicts();
    });


// =========================
// 每週課程行事曆
// =========================
function getMondayOfWeek(dateStr) {
    const base = dateStr ? new Date(`${dateStr}T00:00:00`) : new Date();
    const day = base.getDay(); // 0=Sun .. 6=Sat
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

function timeToMinutes(timeStr) {
    const [hh, mm] = String(timeStr).slice(0, 5).split(":").map(Number);
    return hh * 60 + mm;
}

function minutesToTimeStr(totalMinutes) {
    const hh = String(Math.floor(totalMinutes / 60)).padStart(2, "0");
    const mm = String(totalMinutes % 60).padStart(2, "0");
    return `${hh}:${mm}`;
}

function showCalendarStatus(message, isError = false) {
    const statusBox = document.getElementById("calendarStatus");
    if (!statusBox) {
        return;
    }
    statusBox.hidden = false;
    statusBox.className = isError ? "calendar-status is-error" : "calendar-status";
    statusBox.textContent = message;
}

async function moveCourseByDrag(course, targetDate, targetDayIdx, targetHour, anchorDateStr) {
    const oldStartMins = timeToMinutes(course.start_time);
    const oldEndMins = timeToMinutes(course.end_time);
    const duration = Math.max(30, oldEndMins - oldStartMins);

    const newStartMins = targetHour * 60;
    const newEndMins = newStartMins + duration;

    if (newEndMins > 23 * 60 + 59) {
        showCalendarStatus("移動後結束時間超過當日 23:59，請改拖曳至較早時段。", true);
        return;
    }

    const isSameDay = course.recurrence_type === "single"
        ? course.course_date === targetDate
        : course.weekday === targetDayIdx;

    if (isSameDay && oldStartMins === newStartMins) {
        return;
    }

    const newStartTime = minutesToTimeStr(newStartMins);
    const newEndTime = minutesToTimeStr(newEndMins);

    const payload = {
        teacher_id: Number(course.teacher_id),
        course_name: course.course_name,
        recurrence_type: course.recurrence_type,
        course_date: course.recurrence_type === "single" ? targetDate : null,
        weekday: course.recurrence_type === "weekly" ? targetDayIdx : null,
        effective_start_date: course.recurrence_type === "weekly" ? course.effective_start_date : null,
        effective_end_date: course.recurrence_type === "weekly" ? course.effective_end_date : null,
        start_time: newStartTime,
        end_time: newEndTime,
        preferred_room: course.preferred_room || null
    };

    try {
        const response = await fetch(`${API_URL}/courses/admin/${course.id}`, {
            method: "PUT",
            headers: {
                "Content-Type": "application/json"
            },
            credentials: "include",
            body: JSON.stringify(payload)
        });

        const result = await response.json();
        if (!response.ok) {
            throw new Error(result.detail || "更新課程日期時間失敗");
        }

        const weekdayLabels = ["星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"];
        const targetLabel = course.recurrence_type === "single"
            ? `${targetDate}`
            : `每週${weekdayLabels[targetDayIdx]}`;

        await loadWeeklyCalendar(anchorDateStr);
        showCalendarStatus(
            `已將「${course.course_name}」調整至 ${targetLabel} ${newStartTime} - ${newEndTime}`
        );
    } catch (error) {
        console.error(error);
        showCalendarStatus(error.message || "拖曳調整課程失敗，請稍後再試。", true);
    }
}

function renderCalendarGrid(courses, anchorDateStr) {
    const calendarContainer = document.getElementById("calendarContainer");
    calendarContainer.innerHTML = "";

    const monday = getMondayOfWeek(anchorDateStr);
    const weekDates = [];
    for (let i = 0; i < 7; i++) {
        const d = new Date(monday);
        d.setDate(monday.getDate() + i);
        weekDates.push(toIsoDate(d));
    }

    const weekStart = weekDates[0];
    const weekEnd = weekDates[6];

    const controls = document.createElement("div");
    controls.className = "calendar-controls";

    const label = document.createElement("label");
    label.htmlFor = "calendarWeekDate";
    label.textContent = "選擇週次基準日期：";

    const dateInput = document.createElement("input");
    dateInput.type = "date";
    dateInput.id = "calendarWeekDate";
    dateInput.value = anchorDateStr || toIsoDate(new Date());
    dateInput.addEventListener("change", () => {
        renderCalendarGrid(courses, dateInput.value);
    });

    const rangeSpan = document.createElement("span");
    rangeSpan.className = "calendar-range-label";
    rangeSpan.textContent = `顯示區間：${weekStart} ～ ${weekEnd}`;

    controls.appendChild(label);
    controls.appendChild(dateInput);
    controls.appendChild(rangeSpan);
    calendarContainer.appendChild(controls);

    const hint = document.createElement("p");
    hint.className = "calendar-hint";
    hint.textContent = "提示：可直接以滑鼠拖曳課程卡片至其他日期或時段修改時間，或點擊卡片開啟完整編輯表單。";
    calendarContainer.appendChild(hint);

    const statusBox = document.createElement("div");
    statusBox.id = "calendarStatus";
    statusBox.className = "calendar-status";
    statusBox.hidden = true;
    calendarContainer.appendChild(statusBox);

    const weekdayLabels = ["星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"];
    const coursesById = new Map(courses.map(c => [String(c.id), c]));

    // 計算當週所有顯示課程與小時範圍
    const dayCoursesList = [];
    let minHour = 8;
    let maxHour = 21;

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
            const startH = Math.floor(timeToMinutes(c.start_time) / 60);
            if (startH < minHour) minHour = startH;
            if (startH > maxHour) maxHour = startH;
        });

        dayCoursesList.push(dayCourses);
    }

    const wrapper = document.createElement("div");
    wrapper.className = "calendar-timetable-wrapper";

    const table = document.createElement("table");
    table.className = "calendar-timetable";

    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");

    const timeHead = document.createElement("th");
    timeHead.className = "calendar-time-col";
    timeHead.textContent = "時段";
    headRow.appendChild(timeHead);

    for (let dayIdx = 0; dayIdx < 7; dayIdx++) {
        const th = document.createElement("th");
        th.innerHTML = `${weekdayLabels[dayIdx]}<span>${weekDates[dayIdx]}</span>`;
        headRow.appendChild(th);
    }

    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");

    for (let hour = minHour; hour <= maxHour; hour++) {
        const tr = document.createElement("tr");

        const timeTd = document.createElement("td");
        timeTd.className = "calendar-time-col";
        timeTd.textContent = `${String(hour).padStart(2, "0")}:00`;
        tr.appendChild(timeTd);

        for (let dayIdx = 0; dayIdx < 7; dayIdx++) {
            const colDate = weekDates[dayIdx];
            const td = document.createElement("td");
            td.className = "calendar-cell";
            td.dataset.date = colDate;
            td.dataset.dayIdx = String(dayIdx);
            td.dataset.hour = String(hour);

            td.addEventListener("dragover", event => {
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                td.classList.add("drag-over");
            });

            td.addEventListener("dragleave", () => {
                td.classList.remove("drag-over");
            });

            td.addEventListener("drop", async event => {
                event.preventDefault();
                td.classList.remove("drag-over");
                const draggedId = event.dataTransfer.getData("text/plain");
                const draggedCourse = coursesById.get(draggedId);
                if (!draggedCourse) {
                    return;
                }
                await moveCourseByDrag(
                    draggedCourse,
                    colDate,
                    dayIdx,
                    hour,
                    dateInput.value
                );
            });

            const slotCourses = dayCoursesList[dayIdx].filter(c => {
                const startH = Math.floor(timeToMinutes(c.start_time) / 60);
                return startH === hour;
            });

            if (slotCourses.length > 0) {
                const cellCards = document.createElement("div");
                cellCards.className = "calendar-cell-cards";

                slotCourses.forEach(course => {
                    const card = document.createElement("div");
                    card.className = `calendar-card ${course.recurrence_type === "single" ? "is-single" : ""}`;
                    card.draggable = true;
                    card.title = "拖曳可移動日期／時段，點擊可完整編輯";

                    card.addEventListener("dragstart", event => {
                        event.dataTransfer.setData("text/plain", String(course.id));
                        event.dataTransfer.effectAllowed = "move";
                        card.classList.add("dragging");
                    });

                    card.addEventListener("dragend", () => {
                        card.classList.remove("dragging");
                        document.querySelectorAll(".calendar-cell.drag-over")
                            .forEach(el => el.classList.remove("drag-over"));
                    });

                    card.addEventListener("click", () => editCourse(course));

                    const timeDiv = document.createElement("div");
                    timeDiv.className = "calendar-card-time";
                    timeDiv.textContent = `${String(course.start_time).slice(0, 5)} - ${String(course.end_time).slice(0, 5)}`;

                    const titleDiv = document.createElement("div");
                    titleDiv.className = "calendar-card-title";
                    titleDiv.textContent = course.course_name;

                    const metaDiv = document.createElement("div");
                    metaDiv.className = "calendar-card-meta";
                    const teacherLabel = course.teacher_name || course.teacher_username;
                    const roomLabel = course.preferred_room || "未指定教室";
                    metaDiv.textContent = `${teacherLabel}｜${roomLabel}`;

                    const badge = document.createElement("span");
                    badge.className = "calendar-badge";
                    badge.textContent = course.recurrence_type === "single" ? "單次" : "每週";

                    card.appendChild(timeDiv);
                    card.appendChild(titleDiv);
                    card.appendChild(metaDiv);
                    card.appendChild(badge);
                    cellCards.appendChild(card);
                });

                td.appendChild(cellCards);
            }

            tr.appendChild(td);
        }

        tbody.appendChild(tr);
    }

    table.appendChild(tbody);
    wrapper.appendChild(table);
    calendarContainer.appendChild(wrapper);
}

async function loadWeeklyCalendar(anchorDateStr = null) {
    const calendarContainer = document.getElementById("calendarContainer");
    calendarContainer.textContent = "載入行事曆中...";

    try {
        const response = await fetch(`${API_URL}/courses/admin/all`, {
            credentials: "include"
        });
        if (!response.ok) {
            throw new Error("無法取得課程資料");
        }
        const data = await response.json();
        renderCalendarGrid(data.courses || [], anchorDateStr || toIsoDate(new Date()));
    } catch (error) {
        console.error(error);
        calendarContainer.textContent = "載入週行事曆失敗，請稍後再試。";
    }
}

document.getElementById("showCalendarButton")
    .addEventListener("click", async function () {
        showSection(calendarSection);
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

    await Promise.all([loadTeachers(), loadSpacesOptions()]);
    await loadAllCourses();
}

initializePage();
