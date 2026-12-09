
const welcomeMessage = document.getElementById("welcomeMessage");
const logoutButton = document.getElementById("logoutButton");

// 確認目前登入者是否為管理員
async function checkAdmin() {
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

        // 不是管理員就不能進入此頁面
        if (data.role !== "admin") {
            if (data.role === "teacher") {
                location.href = "teacher.html";
            } else if (data.role === "user") {
                location.href = "user.html";
            } else {
                location.href = "login.html";
            }
            return;
        }

        welcomeMessage.textContent =
            `管理員您好，${data.username}`;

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

// 頁面載入時執行身分檢查
checkAdmin();
