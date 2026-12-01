
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from pwdlib import PasswordHash
import psycopg

from database import get_connection


# 建立帳號系統路由
router = APIRouter(
    prefix="/auth",
    tags=["帳號系統"]
)

password_hash = PasswordHash.recommended()


# -------------------------
# 註冊資料格式
# -------------------------
class RegisterRequest(BaseModel):
    username: str = Field(min_length=3, max_length=50)
    password: str = Field(min_length=8, max_length=128)
    full_name: str = Field(min_length=1, max_length=100)
    student_id: str = Field(min_length=1, max_length=20)


# -------------------------
# 登入資料格式
# -------------------------
class LoginRequest(BaseModel):
    username: str
    password: str


# -------------------------
# 使用者註冊
# -------------------------
@router.post("/register")
def register(data: RegisterRequest):

    username = data.username.strip().lower()
    full_name = data.full_name.strip()
    student_id = data.student_id.strip()

    if not username or not full_name or not student_id:
        raise HTTPException(
            status_code=400,
            detail="資料不可為空"
        )

    hashed_password = password_hash.hash(data.password)

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO users
                    (username, password_hash, full_name, student_id)
                    VALUES (%s, %s, %s, %s)
                    RETURNING id, status;
                    """,
                    (
                        username,
                        hashed_password,
                        full_name,
                        student_id
                    )
                )

                user = cur.fetchone()

        return {
            "message": "註冊成功，請等待管理員審核",
            "user_id": user[0],
            "status": user[1]
        }

    except psycopg.errors.UniqueViolation:
        raise HTTPException(
            status_code=409,
            detail="帳號或學號已經註冊"
        )


# -------------------------
# 使用者登入
# -------------------------
@router.post("/login")
def login(data: LoginRequest, request: Request):

    username = data.username.strip().lower()

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, username, password_hash, role, status
                FROM users
                WHERE username = %s
                """,
                (username,)
            )

            user = cur.fetchone()

    if not user:
        raise HTTPException(
            status_code=401,
            detail="帳號或密碼錯誤"
        )

    user_id, username, hashed_password, role, status = user

    if not password_hash.verify(data.password, hashed_password):
        raise HTTPException(
            status_code=401,
            detail="帳號或密碼錯誤"
        )

    if status != "approved":
        raise HTTPException(
            status_code=403,
            detail="帳號尚未通過審核或已被拒絕"
        )

    request.session.clear()
    request.session["user_id"] = user_id
    request.session["username"] = username
    request.session["role"] = role

    return {
        "message": "登入成功",
        "username": username,
        "role": role
    }


# -------------------------
# 使用者登出
# -------------------------
@router.post("/logout")
def logout(request: Request):

    request.session.clear()

    return {
        "message": "登出成功"
    }


# -------------------------
# 查詢目前登入者
# -------------------------
@router.get("/me")
def get_current_user(request: Request):

    user_id = request.session.get("user_id")

    if not user_id:
        raise HTTPException(
            status_code=401,
            detail="尚未登入"
        )

    return {
        "user_id": user_id,
        "username": request.session.get("username"),
        "role": request.session.get("role")
    }
