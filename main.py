
from fastapi import FastAPI

app = FastAPI(title="管院空間管理系統")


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
