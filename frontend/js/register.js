
const registerForm = document.getElementById("registerForm");
const message = document.getElementById("message");
const registerButton = document.getElementById("registerButton");

registerForm.addEventListener("submit", async function (event) {
    event.preventDefault();

    // 取得使用者輸入的資料
    const username = document.getElementById("username").value.trim();
    const full_name = document.getElementById("full_name").value.trim();
    const student_id = document.getElementById("student_id").value.trim();
    const password = document.getElementById("password").value;
    const role = document.getElementById("role").value;
    const confirmPassword = document.getElementById("confirmPassword").value;

    // 檢查兩次密碼是否一致
    if (password !== confirmPassword) {
        message.textContent = "兩次輸入的密碼不一致！";
        message.style.color = "red";
        return;
    }

    // 顯示註冊中
    message.textContent = "註冊中，請稍候...";
    message.style.color = "#555";
    registerButton.disabled = true;

    try {
        const response = await fetch(
            `${API_URL}/auth/register`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    username: username,
                    full_name: full_name,
                    student_id: student_id,
                    password: password,
                    role: role
                })
            }
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.detail || "註冊失敗");
        }

        message.textContent =
            "註冊成功！請等待管理員審核，審核通過後即可登入。";

        message.style.color = "green";

        // 清空表單
        registerForm.reset();

    } catch (error) {
        message.textContent = error.message;
        message.style.color = "red";

    } finally {
        registerButton.disabled = false;
    }
});
