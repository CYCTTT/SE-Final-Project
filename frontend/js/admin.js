
const welcomeMessage = document.getElementById("welcomeMessage");
const logoutButton = document.getElementById("logoutButton");

// 確認目前登入者是否為管理員
async function checkAdmin() {
    const data = await requireAuth("admin");
    if (!data) {
        return;
    }

    welcomeMessage.textContent = formatWelcomeText(currentUser);
}

setupLogout(logoutButton);

// 頁面載入時執行身分檢查
checkAdmin();
