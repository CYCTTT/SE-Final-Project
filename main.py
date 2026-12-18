
import os

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from starlette.middleware.sessions import SessionMiddleware

from database import test_database
from accounts import router as accounts_router
from courses import router as courses_router
from borrow import router as borrow_router
from spaces import router as spaces_router


load_dotenv()

SESSION_SECRET = os.getenv("SESSION_SECRET")
HTTPS_ONLY = os.getenv("HTTPS_ONLY", "false").strip().lower() in ("1", "true", "yes")
SHOW_DB_ERROR = os.getenv("SHOW_DB_ERROR", "false").strip().lower() in ("1", "true", "yes")

if not SESSION_SECRET:
    raise RuntimeError(
        "找不到 SESSION_SECRET，請檢查 .env 檔案"
    )


app = FastAPI(
    title="管院空間管理系統",
    version="0.2.0"
)


# 前端靜態檔案
app.mount(
    "/frontend",
    StaticFiles(directory="frontend"),
    name="frontend"
)


# API 路由
app.include_router(accounts_router)
app.include_router(borrow_router)
app.include_router(spaces_router)

# 註冊志願排課系統路由
app.include_router(courses_router)

# Session 登入狀態管理
app.add_middleware(
    SessionMiddleware,
    secret_key=SESSION_SECRET,
    same_site="lax",
    https_only=HTTPS_ONLY
)

# 允許前端呼叫後端 API，並攜帶 Session Cookie
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:5500",
        "http://localhost:5500",
        "http://127.0.0.1:8000",
        "http://localhost:8000"
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"]
)


# -------------------------
# 系統首頁
# -------------------------
@app.get("/")
def home():
    return {
        "message": "管院空間管理系統啟動成功！",
        "modules": [
            "管院空間查詢",
            "空間與物品預約借用",
            "志願排課"
        ]
    }

# -------------------------
# API 測試
# -------------------------
@app.get("/test")
def test():
    return {
        "status": "success",
        "message": "管院空間管理系統 API 正常運作"
    }


# -------------------------
# 資料庫連線測試
# -------------------------
@app.get("/db-test")
def db_test():
    try:
        result = test_database()

        return {
            "status": "success",
            "message": "資料庫連線成功！",
            "database_info": result
        }

    except Exception as error:
        return {
            "status": "error",
            "message": str(error) if SHOW_DB_ERROR else "資料庫連線異常，請檢查伺服器日誌"
        }
