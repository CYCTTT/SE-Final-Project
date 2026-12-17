
const welcomeMessage = document.getElementById("welcomeMessage");
const logoutButton = document.getElementById("logoutButton");
const backButton = document.getElementById("backButton");
const refreshButton = document.getElementById("refreshButton");
const userTableBody = document.getElementById("userTableBody");
const message = document.getElementById("message");

// API_URL 由 js/common.js 提供

// 確認登入者是否為管理員
async function checkAdmin() {
    const data = await requireAuth("admin");
    if (!data) {
        return false;
    }

    welcomeMessage.textContent = formatWelcomeText(currentUser);
    return true;
}

// 取得待審核帳號
async function loadPendingUsers() {
    message.textContent = "正在載入資料...";
    userTableBody.innerHTML = "";

    try {
        const response = await fetch(
            `${API_URL}/auth/admin/pending`,
            {
                credentials: "include"
            }
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.detail || "無法取得帳號資料");
        }

        if (data.length === 0) {
            message.textContent = "目前沒有等待審核的帳號。";
            return;
        }

        message.textContent = `目前共有 ${data.length} 筆待審核申請。`;

        data.forEach(user => {
            const row = document.createElement("tr");

            // 帳號
            const usernameCell = document.createElement("td");
            usernameCell.textContent = user.username;

            // 姓名
            const nameCell = document.createElement("td");
            nameCell.textContent = user.full_name;

            // 學號
            const studentIdCell = document.createElement("td");
            studentIdCell.textContent = user.student_id;

            // 身分
            const roleCell = document.createElement("td");
            roleCell.textContent = user.role === "teacher" ? "教師" : "學生";

            // 申請時間
            const dateCell = document.createElement("td");
            dateCell.textContent = user.created_at
                ? new Date(user.created_at).toLocaleString("zh-TW")
                : "—";

            // 操作按鈕
            const actionCell = document.createElement("td");

            const approveButton = document.createElement("button");
            approveButton.textContent = "核准";
            approveButton.className = "approve-button";
            approveButton.addEventListener("click", () => {
                reviewUser(user.id, "approve");
            });

            const rejectButton = document.createElement("button");
            rejectButton.textContent = "駁回";
            rejectButton.className = "reject-button";
            rejectButton.addEventListener("click", () => {
                reviewUser(user.id, "reject");
            });

            actionCell.append(approveButton, rejectButton);

            row.append(
                usernameCell,
                nameCell,
                studentIdCell,
                roleCell,
                dateCell,
                actionCell
            );

            userTableBody.appendChild(row);
        });

    } catch (error) {
        message.textContent = error.message;
        message.style.color = "red";
    }
}

// 核准或駁回帳號
async function reviewUser(userId, action) {
    const actionText = action === "approve" ? "核准" : "駁回";

    const confirmed = confirm(`確定要${actionText}這個帳號嗎？`);

    if (!confirmed) {
        return;
    }

    try {
        const response = await fetch(
            `${API_URL}/auth/admin/users/${userId}/${action}`,
            {
                method: "PATCH",
                credentials: "include"
            }
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.detail || `${actionText}失敗`);
        }

        alert(`${actionText}成功！`);

        // 重新載入待審核清單
        loadPendingUsers();

    } catch (error) {
        alert(error.message);
    }
}

// 重新整理
refreshButton.addEventListener("click", loadPendingUsers);

// 返回管理員首頁
backButton.addEventListener("click", () => {
    location.href = "admin.html";
});

// 登出
setupLogout(logoutButton);

// 頁面啟動
async function init() {
    const isAdmin = await checkAdmin();

    if (isAdmin) {
        loadPendingUsers();
    }
}

init();
