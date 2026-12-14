
import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from database import test_database
from accounts import router as accounts_router
from courses import router as courses_router
from borrow import router as borrow_router
from spaces import router as spaces_router
from dotenv import load_dotenv
from starlette.middleware.sessions import SessionMiddleware

load_dotenv()

SESSION_SECRET = os.getenv("SESSION_SECRET")

if not SESSION_SECRET:
    raise RuntimeError("找不到 SESSION_SECRET，請檢查 .env 檔案")


app = FastAPI(title="管院空間管理系統",version="0.2.0")
app.mount("/frontend", StaticFiles(directory="frontend"), name="frontend")

# 註冊帳號系統路由
app.include_router(accounts_router)
# 註冊模組二：空間與物品預約借用路由
app.include_router(borrow_router)
app.include_router(spaces_router)

# 註冊志願排課系統路由
app.include_router(courses_router)

# Session 登入狀態管理
app.add_middleware(
    SessionMiddleware,
    secret_key=SESSION_SECRET,
    same_site="lax",
    https_only=False
)

# 允許前端呼叫後端 API，並攜帶 Session Cookie（置於 SessionMiddleware 之後作為最外層）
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


@app.get("/test")
def test():
    return {"status": "success"}


@app.get("/db-test")
def db_test():
    try:
        result = test_database()
        return {
            "status": "success",
            "message": "資料庫連線成功！",
            "database_info": result
        }
    except Exception as e:
        return {
            "status": "error",
            "message": str(e)
        }
