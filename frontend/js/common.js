// 共用前端設定與身分驗證工具

const API_URL = (
    window.location.protocol.startsWith("http") &&
    window.location.port === "8000"
)
    ? window.location.origin
    : `http://${window.location.hostname || "127.0.0.1"}:8000`;

function getHomeByRole(role) {
    if (role === "admin") {
        return "admin.html";
    }
    if (role === "teacher") {
        return "teacher.html";
    }
    if (role === "user") {
        return "user.html";
    }
    return "login.html";
}

function redirectByRole(role) {
    location.href = getHomeByRole(role);
}

async function requireAuth(expectedRole = null) {
    try {
        const response = await fetch(`${API_URL}/auth/me`, {
            method: "GET",
            credentials: "include"
        });

        if (!response.ok) {
            location.href = "login.html";
            return null;
        }

        const user = await response.json();

        if (expectedRole) {
            const allowed = Array.isArray(expectedRole)
                ? expectedRole.includes(user.role)
                : user.role === expectedRole;

            if (!allowed) {
                redirectByRole(user.role);
                return null;
            }
        }

        return user;
    } catch (error) {
        alert("無法連接伺服器，請稍後再試。");
        location.href = "login.html";
        return null;
    }
}

function setupLogout(buttonElement) {
    if (!buttonElement) {
        return;
    }

    buttonElement.addEventListener("click", async () => {
        try {
            await fetch(`${API_URL}/auth/logout`, {
                method: "POST",
                credentials: "include"
            });
        } finally {
            location.href = "login.html";
        }
    });
}
