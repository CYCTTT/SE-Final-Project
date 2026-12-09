
const API_URL = "http://127.0.0.1:8000";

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
    try {
        const response = await fetch(`${API_URL}/auth/me`, {
            credentials: "include"
        });

        if (!response.ok) {
            location.href = "login.html";
            return false;
        }

        const data = await response.json();

        if (data.role !== "admin") {
            location.href = "user.html";
            return false;
        }

        welcomeMessage.textContent = `管理員您好，${data.username}`;
        return true;

    } catch (error) {
        alert("無法連接伺服器，請稍後再試。");
        location.href = "login.html";
        return false;
    }
}


// =========================
// 登出
// =========================
logoutButton.addEventListener("click", async function () {
    try {
        await fetch(`${API_URL}/auth/logout`, {
            method: "POST",
            credentials: "include"
        });
    } finally {
        location.href = "login.html";
    }
});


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
// 頁面初始化
// =========================
async function initializePage() {
    const isAdmin = await checkAdmin();

    if (!isAdmin) {
        return;
    }

    updateDateFields();

    await loadTeachers();
    await loadAllCourses();
}

initializePage();
