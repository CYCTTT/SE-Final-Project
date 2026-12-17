
const welcomeMessage = document.getElementById("welcomeMessage");
const logoutButton = document.getElementById("logoutButton");

// 確認目前登入者是否為一般使用者
async function checkUser() {
    const data = await requireAuth("user");
    if (!data) {
        return;
    }

    welcomeMessage.textContent = formatWelcomeText(data);
}

setupLogout(logoutButton);

// 頁面載入時執行身分檢查
checkUser();
