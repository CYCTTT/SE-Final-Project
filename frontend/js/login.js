
const loginForm = document.getElementById("loginForm");
const message = document.getElementById("message");
const loginButton = document.getElementById("loginButton");

loginForm.addEventListener("submit", async function (event) {
    event.preventDefault();

    const username = document.getElementById("username").value.trim();
    const password = document.getElementById("password").value;

    message.textContent = "登入中...";
    loginButton.disabled = true;

    try {
        const response = await fetch(
            `${API_URL}/auth/login`,
            {
                method: "POST",
                credentials: "include",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    username: username,
                    password: password
                })
            }
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.detail || "登入失敗");
        }

        message.textContent =
            `登入成功！歡迎 ${data.username}。`;

        message.style.color = "green";

        // 根據使用者身分跳轉
        if (["admin", "user", "teacher"].includes(data.role)) {
            redirectByRole(data.role);
        } else {
            message.textContent = "無法辨識使用者身分。";
            message.style.color = "red";
        }

    } catch (error) {
        message.textContent = error.message;
        message.style.color = "red";

    } finally {
        loginButton.disabled = false;
    }
});
