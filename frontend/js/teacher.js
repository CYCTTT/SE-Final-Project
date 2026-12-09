
const welcomeMessage = document.getElementById("welcomeMessage");
const logoutButton = document.getElementById("logoutButton");

const showCoursesButton = document.getElementById("showCoursesButton");
const courseList = document.getElementById("courseList");

const addCourseButton = document.getElementById("addCourseButton");
const courseFormSection = document.getElementById("courseFormSection");
const courseForm = document.getElementById("courseForm");

const recurrenceType = document.getElementById("recurrenceType");
const singleDateGroup = document.getElementById("singleDateGroup");
const weeklyDateGroup = document.getElementById("weeklyDateGroup");

const cancelCourseButton = document.getElementById("cancelCourseButton");

const courseId = document.getElementById("courseId");
const courseFormTitle = courseFormSection.querySelector("h2");
const submitCourseButton = courseForm.querySelector('button[type="submit"]');


// =========================
// 錯誤訊息處理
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


// =========================
// 確認教師登入身分
// =========================

async function checkTeacher() {
    try {
        const response = await fetch(
            "http://127.0.0.1:8000/auth/me",
            {
                method: "GET",
                credentials: "include"
            }
        );

        if (!response.ok) {
            location.href = "login.html";
            return;
        }

        const data = await response.json();

        if (data.role !== "teacher") {
            if (data.role === "admin") {
                location.href = "admin.html";
            } else {
                location.href = "user.html";
            }
            return;
        }

        welcomeMessage.textContent = `教師您好，${data.username}`;

    } catch (error) {
        alert("無法連接伺服器，請稍後再試。");
        location.href = "login.html";
    }
}


// =========================
// 登出功能
// =========================

logoutButton.addEventListener("click", async function () {
    try {
        await fetch(
            "http://127.0.0.1:8000/auth/logout",
            {
                method: "POST",
                credentials: "include"
            }
        );
    } finally {
        location.href = "login.html";
    }
});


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
}


// =========================
// 查詢教師自己的課程
// =========================

async function loadCourses() {
    courseList.textContent = "課程載入中...";

    try {
        const response = await fetch(
            "http://127.0.0.1:8000/courses/my",
            {
                method: "GET",
                credentials: "include"
            }
        );

        if (!response.ok) {
            throw new Error("無法取得課程資料");
        }

        const data = await response.json();

        courseList.innerHTML = "";

        if (data.courses.length === 0) {
            courseList.textContent = "目前沒有建立任何課程。";
            return;
        }

        data.courses.forEach(course => {
            const item = document.createElement("div");

            item.innerHTML = `
                <h3></h3>
                <p class="course-time"></p>
                <p class="course-room"></p>
                <button class="editCourseButton">修改</button>
                <button class="deleteCourseButton">刪除</button>
                <hr>
            `;

            item.querySelector("h3").textContent = course.course_name;

            item.querySelector(".course-time").textContent =
                `上課時間：${course.start_time.slice(0, 5)}～${course.end_time.slice(0, 5)}`;

            item.querySelector(".course-room").textContent =
                `教室：${course.preferred_room || "未指定"}`;

            item.querySelector(".editCourseButton").addEventListener("click", function () {
                editCourse(course);
            });

            item.querySelector(".deleteCourseButton").addEventListener("click", function () {
                deleteCourse(course.id);
            });

            courseList.appendChild(item);
        });

    } catch (error) {
        courseList.textContent = error.message;
    }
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

    courseFormTitle.textContent = "修改課程";
    submitCourseButton.textContent = "儲存修改";

    courseFormSection.hidden = false;
    courseFormSection.scrollIntoView({ behavior: "smooth" });
}


// =========================
// 刪除課程
// =========================

async function deleteCourse(id) {
    const confirmed = confirm("確定要刪除這門課程嗎？");

    if (!confirmed) {
        return;
    }

    try {
        const response = await fetch(
            `http://127.0.0.1:8000/courses/${id}`,
            {
                method: "DELETE",
                credentials: "include"
            }
        );

        const result = await response.json();

        if (!response.ok) {
            throw new Error(
                getErrorMessage(result.detail, "課程刪除失敗")
            );
        }

        alert("課程刪除成功！");
        await loadCourses();

    } catch (error) {
        alert(error.message);
    }
}


// =========================
// 新增課程按鈕
// =========================

addCourseButton.addEventListener("click", function () {
    resetCourseForm();

    courseFormSection.hidden = false;
    courseFormSection.scrollIntoView({
        behavior: "smooth"
    });
});


// =========================
// 查看課程按鈕
// =========================

showCoursesButton.addEventListener("click", loadCourses);


// =========================
// 切換單次 / 每週課程
// =========================

recurrenceType.addEventListener("change", function () {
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

cancelCourseButton.addEventListener("click", function () {
    resetCourseForm();
    courseFormSection.hidden = true;
});


// =========================
// 新增 / 修改課程
// =========================

courseForm.addEventListener("submit", async function (event) {
    event.preventDefault();

    const type = recurrenceType.value;
    const id = courseId.value;

    const startDate = document.getElementById("effectiveStartDate");
    const endDate = document.getElementById("effectiveEndDate");

    // 檢查每週固定課程日期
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

        course_date: type === "single"
            ? document.getElementById("courseDate").value || null
            : null,

        weekday: type === "weekly"
            ? Number(document.getElementById("weekday").value)
            : null,

        effective_start_date: type === "weekly"
            ? startDate.value || null
            : null,

        effective_end_date: type === "weekly"
            ? endDate.value || null
            : null,

        start_time: document.getElementById("startTime").value,
        end_time: document.getElementById("endTime").value,

        preferred_room: document.getElementById("preferredRoom").value.trim() || null
    };

    const isEditing = Boolean(id);

    const url = isEditing
        ? `http://127.0.0.1:8000/courses/${id}`
        : "http://127.0.0.1:8000/courses/";

    try {
        const response = await fetch(url, {
            method: isEditing ? "PUT" : "POST",
            headers: {
                "Content-Type": "application/json"
            },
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

        await loadCourses();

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
        const response = await fetch("http://127.0.0.1:8000/spaces", {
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

checkTeacher().then(() => {
    loadSpacesOptions();
});
