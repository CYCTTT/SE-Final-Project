// 共用前端設定與身分驗證工具

// 本機 Live Server（5500）或直接開 html 檔時連本機 8000；其餘（含 Vercel 線上環境）走同源網址
const API_URL = (
    window.location.protocol === "file:" ||
    ((window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") &&
        window.location.port !== "8000")
)
    ? "http://127.0.0.1:8000"
    : window.location.origin;

function getHomeByRole(role) {
    if (role === "admin") return "admin.html";
    if (role === "teacher") return "teacher.html";
    if (role === "user") return "user.html";
    return "login.html";
}

function redirectByRole(role) {
    location.href = getHomeByRole(role);
}

function getRoleLabel(role) {
    if (role === "admin") return "管理員";
    if (role === "teacher") return "授課教師";
    if (role === "user") return "一般使用者";
    return "訪客模式";
}

// 教室志願顯示：「管457（備選：管312、管331）」；未填寫為「未指定」
function formatRoomPreferences(course) {
    const first = (course.preferred_room || "").trim();
    if (!first) return "未指定";
    const backups = [course.preferred_room_2, course.preferred_room_3]
        .map(room => (room || "").trim())
        .filter(Boolean);
    return backups.length ? `${first}（備選：${backups.join("、")}）` : first;
}

function formatWelcomeText(user) {
    if (!user) return "訪客模式";
    const roleMap = {
        admin: "管理員",
        teacher: "教師",
        user: "使用者"
    };
    const title = roleMap[user.role] || "使用者";
    return `${title}您好，${user.username}`;
}

function getNavItemsByRole(role) {
    if (role === "admin") {
        return [
            { label: "管理員首頁", href: "admin.html", icon: "🏠" },
            { label: "帳號審核", href: "admin-users.html", icon: "👤" },
            { label: "教室資料管理", href: "admin-spaces.html", icon: "🏫" },
            { label: "管院空間查詢", href: "spaces.html", icon: "🗺️" },
            { label: "借用審核管理", href: "admin-borrow.html", icon: "📋" },
            { label: "志願排課管理", href: "admin-courses.html", icon: "📅" }
        ];
    }
    if (role === "teacher") {
        return [
            { label: "教師首頁／我的課程", href: "teacher.html", icon: "🏠" },
            { label: "新增課程", href: "teacher.html?action=add", icon: "➕" },
            { label: "管院空間查詢", href: "spaces.html", icon: "🗺️" },
            { label: "空間與物品預約借用", href: "borrow.html", icon: "📦" }
        ];
    }
    if (role === "user") {
        return [
            { label: "使用者首頁", href: "user.html", icon: "🏠" },
            { label: "管院空間查詢", href: "spaces.html", icon: "🗺️" },
            { label: "空間與物品預約借用", href: "borrow.html", icon: "📦" }
        ];
    }
    return [
        { label: "系統首頁", href: "index.html", icon: "🏠" },
        { label: "管院空間查詢", href: "spaces.html", icon: "🗺️" },
        { label: "登入系統", href: "login.html", icon: "🔑" },
        { label: "註冊帳號", href: "register.html", icon: "📝" }
    ];
}

function injectGlobalNavStyles() {
    if (document.getElementById("globalNavStyles")) return;

    const style = document.createElement("style");
    style.id = "globalNavStyles";
    style.textContent = `
        header {
            position: sticky;
            top: 0;
            z-index: 1000;
            box-shadow: 0 2px 8px rgba(0, 0, 0, 0.14);
        }

        .system-title-link {
            display: inline-block;
            color: inherit;
            text-decoration: none !important;
            cursor: pointer;
            transform-origin: left center;
            transition: transform 0.18s ease;
        }

        .system-title-link:hover {
            transform: scale(1.08);
            text-decoration: none !important;
        }

        .side-nav-trigger {
            position: fixed;
            left: 0;
            top: 96px;
            z-index: 1100;
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 11px 13px 11px 10px;
            background-color: #17365d;
            color: #ffffff;
            border: 1px solid rgba(255, 255, 255, 0.22);
            border-left: none;
            border-radius: 0 10px 10px 0;
            box-shadow: 2px 4px 14px rgba(15, 23, 42, 0.24);
            font-size: 14px;
            font-weight: bold;
            cursor: pointer;
            transition: background-color 0.18s ease, padding-left 0.18s ease, box-shadow 0.18s ease;
        }

        .side-nav-trigger:hover {
            background-color: #254e82;
            padding-left: 14px;
            box-shadow: 3px 6px 18px rgba(15, 23, 42, 0.3);
        }

        .side-nav-trigger-icon {
            font-size: 18px;
            line-height: 1;
        }

        .side-nav-backdrop {
            position: fixed;
            inset: 0;
            background-color: rgba(15, 23, 42, 0.42);
            z-index: 1290;
            opacity: 0;
            pointer-events: none;
            transition: opacity 0.22s ease;
        }

        .side-nav-backdrop.is-open {
            opacity: 1;
            pointer-events: auto;
        }

        .side-nav-drawer {
            position: fixed;
            top: 0;
            left: 0;
            bottom: 0;
            width: 270px;
            max-width: 82vw;
            background-color: #ffffff;
            box-shadow: 6px 0 28px rgba(15, 23, 42, 0.24);
            z-index: 1300;
            display: flex;
            flex-direction: column;
            transform: translateX(-100%);
            transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1);
        }

        .side-nav-drawer.is-open {
            transform: translateX(0);
        }

        .side-nav-header {
            background-color: #17365d;
            color: #ffffff;
            padding: 18px 16px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 10px;
        }

        .side-nav-title-group {
            display: flex;
            flex-direction: column;
            gap: 4px;
        }

        .side-nav-brand {
            font-size: 16px;
            font-weight: bold;
            letter-spacing: 0.5px;
        }

        .side-nav-role {
            display: inline-block;
            width: fit-content;
            padding: 2px 8px;
            border-radius: 999px;
            background-color: rgba(255, 255, 255, 0.18);
            font-size: 11px;
        }

        .side-nav-close {
            background-color: rgba(255, 255, 255, 0.16);
            color: #ffffff;
            border: none;
            border-radius: 6px;
            width: 32px;
            height: 32px;
            padding: 0;
            font-size: 16px;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            justify-content: center;
        }

        .side-nav-close:hover {
            background-color: rgba(255, 255, 255, 0.28);
        }

        .side-nav-list {
            flex: 1;
            overflow-y: auto;
            padding: 12px 10px;
            display: flex;
            flex-direction: column;
            gap: 6px;
        }

        .side-nav-item {
            display: flex;
            align-items: center;
            gap: 10px;
            padding: 11px 14px;
            border-radius: 8px;
            color: #263b5e;
            text-decoration: none;
            font-size: 14px;
            font-weight: 500;
            transition: background-color 0.15s ease, transform 0.15s ease;
        }

        .side-nav-item:hover {
            background-color: #eef4fc;
            transform: translateX(3px);
        }

        .side-nav-item.is-current {
            background-color: #dce9f9;
            color: #122d4d;
            font-weight: bold;
            border-left: 4px solid #17365d;
        }

        .side-nav-item-icon {
            font-size: 16px;
            width: 22px;
            text-align: center;
        }

        .side-nav-footer {
            padding: 12px 16px;
            border-top: 1px solid #e5ecf4;
            font-size: 12px;
            color: #64748b;
            text-align: center;
        }

        @media (max-width: 640px) {
            .side-nav-trigger {
                top: auto;
                bottom: 20px;
                padding: 11px 14px;
            }
        }
    `;
    document.head.appendChild(style);
}

function initGlobalHeader(user = null) {
    const currentFile = (location.pathname.split("/").pop() || "index.html").toLowerCase();
    if (currentFile === "login.html" || currentFile === "register.html") {
        return;
    }

    const header = document.querySelector("header");
    if (!header) return;

    injectGlobalNavStyles();

    const homeHref = user && user.role ? getHomeByRole(user.role) : "index.html";
    const titleEl = header.querySelector("h1");
    if (titleEl && !titleEl.dataset.homeBound) {
        titleEl.dataset.homeBound = "true";
        const link = document.createElement("a");
        link.href = homeHref;
        link.className = "system-title-link";
        link.title = "點擊回到首頁";
        link.textContent = titleEl.textContent;
        titleEl.textContent = "";
        titleEl.appendChild(link);
    } else if (titleEl) {
        const existingLink = titleEl.querySelector("a.system-title-link");
        if (existingLink) {
            existingLink.href = homeHref;
        }
    }

    header.querySelectorAll(".nav-dropdown-wrapper").forEach(el => el.remove());
    document.querySelectorAll(".side-nav-trigger, .side-nav-backdrop, .side-nav-drawer")
        .forEach(el => el.remove());

    const triggerBtn = document.createElement("button");
    triggerBtn.type = "button";
    triggerBtn.className = "side-nav-trigger";
    triggerBtn.setAttribute("aria-label", "開啟功能選單");
    triggerBtn.setAttribute("aria-expanded", "false");
    triggerBtn.innerHTML = `<span class="side-nav-trigger-icon">☰</span><span>選單</span>`;

    const backdrop = document.createElement("div");
    backdrop.className = "side-nav-backdrop";

    const drawer = document.createElement("aside");
    drawer.className = "side-nav-drawer";
    drawer.setAttribute("aria-label", "系統功能選單");

    const drawerHeader = document.createElement("div");
    drawerHeader.className = "side-nav-header";

    const titleGroup = document.createElement("div");
    titleGroup.className = "side-nav-title-group";

    const brandSpan = document.createElement("span");
    brandSpan.className = "side-nav-brand";
    brandSpan.textContent = "功能導覽";

    const roleSpan = document.createElement("span");
    roleSpan.className = "side-nav-role";
    roleSpan.textContent = user && user.username
        ? `${getRoleLabel(user.role)}｜${user.username}`
        : getRoleLabel(user ? user.role : null);

    titleGroup.append(brandSpan, roleSpan);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "side-nav-close";
    closeBtn.setAttribute("aria-label", "關閉選單");
    closeBtn.textContent = "✕";

    drawerHeader.append(titleGroup, closeBtn);

    const navList = document.createElement("nav");
    navList.className = "side-nav-list";

    const currentFull = (location.pathname.split("/").pop() || "index.html") + location.search;
    const items = getNavItemsByRole(user ? user.role : null);
    items.forEach(item => {
        const a = document.createElement("a");
        a.href = item.href;
        a.className = "side-nav-item";
        if (item.href.toLowerCase() === currentFull.toLowerCase()) {
            a.classList.add("is-current");
        }
        a.innerHTML = `<span class="side-nav-item-icon">${item.icon}</span><span>${item.label}</span>`;
        navList.appendChild(a);
    });

    const drawerFooter = document.createElement("div");
    drawerFooter.className = "side-nav-footer";
    drawerFooter.textContent = "管院空間管理系統";

    drawer.append(drawerHeader, navList, drawerFooter);
    document.body.append(triggerBtn, backdrop, drawer);

    function openDrawer() {
        drawer.classList.add("is-open");
        backdrop.classList.add("is-open");
        triggerBtn.setAttribute("aria-expanded", "true");
    }

    function closeDrawer() {
        drawer.classList.remove("is-open");
        backdrop.classList.remove("is-open");
        triggerBtn.setAttribute("aria-expanded", "false");
    }

    triggerBtn.addEventListener("click", () => {
        if (drawer.classList.contains("is-open")) {
            closeDrawer();
        } else {
            openDrawer();
        }
    });

    closeBtn.addEventListener("click", closeDrawer);
    backdrop.addEventListener("click", closeDrawer);

    if (!document.body.dataset.sideNavKeyBound) {
        document.body.dataset.sideNavKeyBound = "true";
        document.addEventListener("keydown", event => {
            if (event.key === "Escape") {
                document.querySelectorAll(".side-nav-drawer.is-open")
                    .forEach(el => el.classList.remove("is-open"));
                document.querySelectorAll(".side-nav-backdrop.is-open")
                    .forEach(el => el.classList.remove("is-open"));
                document.querySelectorAll(".side-nav-trigger")
                    .forEach(btn => btn.setAttribute("aria-expanded", "false"));
            }
        });
    }
}

async function initPublicHeader() {
    initGlobalHeader(null);
    try {
        const response = await fetch(`${API_URL}/auth/me`, {
            method: "GET",
            credentials: "include"
        });
        if (response.ok) {
            const user = await response.json();
            initGlobalHeader(user);
        }
    } catch {
        // 訪客狀態或離線時維持訪客選單
    }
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

        initGlobalHeader(user);
        return user;
    } catch (error) {
        alert("無法連接伺服器，請稍後再試。");
        location.href = "login.html";
        return null;
    }
}

function setupLogout(buttonElement) {
    if (!buttonElement) return;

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
