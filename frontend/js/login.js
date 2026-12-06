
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
            "http://127.0.0.1:8000/auth/login",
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

        if (data.role === "admin") {
            location.href = "admin.html";
        } else if (data.role === "user") {
            location.href = "user.html";
        } else if (data.role === "teacher") {
            location.href = "teacher.html";
        } else {
            message.textContent = "無法辨識使用者身分。";
            message.style.color = "red";
        }
        // 暫時保留在登入頁，下一階段再導向不同身分的首頁

    } catch (error) {
        message.textContent = error.message;
        message.style.color = "red";

    } finally {
        loginButton.disabled = false;
    }
});
