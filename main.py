
from fastapi import FastAPI
from database import test_database
from accounts import router as accounts_router
import os
from dotenv import load_dotenv
from starlette.middleware.sessions import SessionMiddleware
load_dotenv()

app = FastAPI(title="管院空間管理系統")

app.include_router(accounts_router)


app.add_middleware(
    SessionMiddleware,
    secret_key=os.getenv("SESSION_SECRET"),
    same_site="lax",
    https_only=False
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
