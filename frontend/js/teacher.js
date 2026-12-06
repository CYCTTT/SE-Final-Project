
const welcomeMessage = document.getElementById("welcomeMessage");
const logoutButton = document.getElementById("logoutButton");

// 確認目前登入者是否為教師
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

        // 確認教師身分
        if (data.role !== "teacher") {
            if (data.role === "admin") {
                location.href = "admin.html";
            } else {
                location.href = "user.html";
            }
            return;
        }

        welcomeMessage.textContent =
            `教師您好，${data.username}`;

    } catch (error) {
        alert("無法連接伺服器，請稍後再試。");
        location.href = "login.html";
    }
}

// 登出功能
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


const showCoursesButton = document.getElementById("showCoursesButton");
const courseList = document.getElementById("courseList");

// 查詢教師自己的課程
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

        if (data.courses.length === 0) {
            courseList.textContent = "目前沒有建立任何課程。";
            return;
        }

        courseList.innerHTML = "";

        data.courses.forEach(course => {
            const item = document.createElement("div");

            item.innerHTML = `
                <h3>${course.course_name}</h3>
                <p>上課時間：${course.start_time.slice(0, 5)}～${course.end_time.slice(0, 5)}</p>
                <p>教室：${course.preferred_room || "未指定"}</p>
                <hr>
            `;

            courseList.appendChild(item);
        });

    } catch (error) {
        courseList.textContent = error.message;
    }
}

// 點擊查看課程
showCoursesButton.addEventListener("click", loadCourses);

// 頁面載入時執行身分檢查
checkTeacher();
