
from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field
from pwdlib import PasswordHash
import psycopg
from typing import Literal, Optional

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
    role: Literal["user", "teacher"]


# -------------------------
# 登入資料格式
# -------------------------
class LoginRequest(BaseModel):
    username: str
    password: str


# -------------------------
# 修改密碼資料格式
# -------------------------
class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


# -------------------------
# 管理員修改角色資料格式
# -------------------------
class UpdateRoleRequest(BaseModel):
    role: Literal["user", "teacher", "admin"]


# -------------------------
# 使用者註冊
# -------------------------
@router.post("/register")
def register(data: RegisterRequest):

    username = data.username.strip().lower()
    full_name = data.full_name.strip()
    student_id = data.student_id.strip()
    role = data.role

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
                    (username, password_hash, full_name, student_id, role)
                    VALUES (%s, %s, %s, %s, %s)
                    RETURNING id, status;
                    """,
                    (
                        username,
                        hashed_password,
                        full_name,
                        student_id,
                        role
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

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT username, role, status
                FROM users
                WHERE id = %s
                """,
                (user_id,)
            )
            row = cur.fetchone()

    if not row:
        request.session.clear()
        raise HTTPException(
            status_code=401,
            detail="找不到使用者"
        )

    username, role, status = row
    if status != "approved":
        request.session.clear()
        raise HTTPException(
            status_code=403,
            detail="帳號目前非啟用狀態，請重新確認或聯繫管理員"
        )

    # 同步更新 Session 中的角色
    request.session["username"] = username
    request.session["role"] = role

    return {
        "user_id": user_id,
        "username": username,
        "role": role,
        "status": status
    }


# -------------------------
# 管理員身分驗證
# -------------------------
def require_admin(request: Request):

    user_id = request.session.get("user_id")

    if not user_id:
        raise HTTPException(
            status_code=401,
            detail="請先登入"
        )

    # 從資料庫重新確認管理員身分
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT role, status
                FROM users
                WHERE id = %s
                """,
                (user_id,)
            )

            user = cur.fetchone()

    if not user:
        raise HTTPException(
            status_code=401,
            detail="找不到使用者"
        )

    role, status = user

    if role != "admin" or status != "approved":
        raise HTTPException(
            status_code=403,
            detail="沒有管理員權限"
        )

    return user_id

# -------------------------
# 老師身分驗證
# -------------------------
def require_teacher(request: Request):

    user_id = request.session.get("user_id")

    if not user_id:
        raise HTTPException(
            status_code=401,
            detail="請先登入"
        )

    # 從資料庫重新確認老師身分
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT role, status
                FROM users
                WHERE id = %s
                """,
                (user_id,)
            )

            user = cur.fetchone()

    if not user:
        raise HTTPException(
            status_code=401,
            detail="找不到使用者"
        )

    role, status = user

    if role != "teacher" or status != "approved":
        raise HTTPException(
            status_code=403,
            detail="沒有老師權限"
        )

    return user_id

# -------------------------
# 查詢待審核帳號
# -------------------------
@router.get("/admin/pending")
def get_pending_users(request: Request):

    require_admin(request)

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    id,
                    username,
                    full_name,
                    student_id,
                    role,
                    created_at
                FROM users
                WHERE status = 'pending'
                ORDER BY created_at ASC
                """
            )

            users = cur.fetchall()

    return [
        {
            "id": user[0],
            "username": user[1],
            "full_name": user[2],
            "student_id": user[3],
            "role": user[4],
            "created_at": user[5]
        }
        for user in users
    ]


# -------------------------
# 管理員查詢已核准教師名單
# -------------------------
@router.get("/admin/teachers")
def get_approved_teachers(request: Request):

    # 確認目前登入者是管理員
    require_admin(request)

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    id,
                    username,
                    full_name,
                    student_id
                FROM users
                WHERE role = 'teacher'
                  AND status = 'approved'
                ORDER BY full_name ASC
                """
            )

            teachers = cur.fetchall()

    return [
        {
            "id": teacher[0],
            "username": teacher[1],
            "full_name": teacher[2],
            "student_id": teacher[3]
        }
        for teacher in teachers
    ]

# -------------------------
# 核准帳號
# -------------------------
@router.patch("/admin/users/{user_id}/approve")
def approve_user(user_id: int, request: Request):

    admin_id = require_admin(request)

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE users
                SET
                    status = 'approved',
                    reviewed_at = NOW(),
                    reviewed_by = %s
                WHERE id = %s
                  AND status = 'pending'
                RETURNING id, username, status
                """,
                (admin_id, user_id)
            )

            user = cur.fetchone()

    if not user:
        raise HTTPException(
            status_code=404,
            detail="找不到待審核帳號，或帳號已經審核"
        )

    return {
        "message": "帳號核准成功",
        "user_id": user[0],
        "username": user[1],
        "status": user[2]
    }


# -------------------------
# 拒絕帳號
# -------------------------
@router.patch("/admin/users/{user_id}/reject")
def reject_user(user_id: int, request: Request):

    admin_id = require_admin(request)

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE users
                SET
                    status = 'rejected',
                    reviewed_at = NOW(),
                    reviewed_by = %s
                WHERE id = %s
                  AND status = 'pending'
                RETURNING id, username, status
                """,
                (admin_id, user_id)
            )

            user = cur.fetchone()

    if not user:
        raise HTTPException(
            status_code=404,
            detail="找不到待審核帳號，或帳號已經審核"
        )

    return {
        "message": "帳號拒絕成功",
        "user_id": user[0],
        "username": user[1],
        "status": user[2]
    }


# -------------------------
# 使用者自行修改密碼
# -------------------------
@router.patch("/change-password")
def change_password(data: ChangePasswordRequest, request: Request):

    user = get_current_user(request)
    user_id = user["user_id"]

    if data.current_password == data.new_password:
        raise HTTPException(
            status_code=400,
            detail="新密碼不可與目前密碼相同"
        )

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT password_hash
                FROM users
                WHERE id = %s
                """,
                (user_id,)
            )
            row = cur.fetchone()

            if not row or not password_hash.verify(data.current_password, row[0]):
                raise HTTPException(
                    status_code=400,
                    detail="目前密碼錯誤"
                )

            new_hashed = password_hash.hash(data.new_password)
            cur.execute(
                """
                UPDATE users
                SET password_hash = %s
                WHERE id = %s
                """,
                (new_hashed, user_id)
            )

    return {
        "message": "密碼修改成功"
    }


# -------------------------
# 管理員查詢所有帳號
# -------------------------
@router.get("/admin/users")
def get_all_users(
    request: Request,
    status: Optional[str] = Query(default=None),
    role: Optional[str] = Query(default=None),
    keyword: Optional[str] = Query(default=None),
):

    require_admin(request)

    conditions = []
    params = []

    if status and status != "all":
        conditions.append("status = %s")
        params.append(status)

    if role and role != "all":
        conditions.append("role = %s")
        params.append(role)

    if keyword and keyword.strip():
        kw = f"%{keyword.strip()}%"
        conditions.append("(username ILIKE %s OR full_name ILIKE %s OR student_id ILIKE %s)")
        params.extend([kw, kw, kw])

    where_sql = f"WHERE {' AND '.join(conditions)}" if conditions else ""

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                f"""
                SELECT
                    id,
                    username,
                    full_name,
                    student_id,
                    role,
                    status,
                    created_at,
                    reviewed_at
                FROM users
                {where_sql}
                ORDER BY created_at DESC
                """,
                tuple(params)
            )
            rows = cur.fetchall()

    return [
        {
            "id": row[0],
            "username": row[1],
            "full_name": row[2],
            "student_id": row[3],
            "role": row[4],
            "status": row[5],
            "created_at": row[6],
            "reviewed_at": row[7]
        }
        for row in rows
    ]


# -------------------------
# 管理員停用帳號
# -------------------------
@router.patch("/admin/users/{user_id}/disable")
def disable_user(user_id: int, request: Request):

    admin_id = require_admin(request)

    if user_id == admin_id:
        raise HTTPException(
            status_code=400,
            detail="無法停用目前登入中的管理員帳號"
        )

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE users
                SET
                    status = 'disabled',
                    reviewed_at = NOW(),
                    reviewed_by = %s
                WHERE id = %s
                  AND status = 'approved'
                RETURNING id, username, status
                """,
                (admin_id, user_id)
            )
            user = cur.fetchone()

    if not user:
        raise HTTPException(
            status_code=404,
            detail="找不到可停用的已核准帳號"
        )

    return {
        "message": "帳號已停用",
        "user_id": user[0],
        "username": user[1],
        "status": user[2]
    }


# -------------------------
# 管理員復原已停用／已拒絕帳號
# -------------------------
@router.patch("/admin/users/{user_id}/restore")
def restore_user(user_id: int, request: Request):

    admin_id = require_admin(request)

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE users
                SET
                    status = 'approved',
                    reviewed_at = NOW(),
                    reviewed_by = %s
                WHERE id = %s
                  AND status IN ('disabled', 'rejected')
                RETURNING id, username, status
                """,
                (admin_id, user_id)
            )
            user = cur.fetchone()

    if not user:
        raise HTTPException(
            status_code=404,
            detail="找不到可復原的帳號"
        )

    return {
        "message": "帳號已復原為啟用狀態",
        "user_id": user[0],
        "username": user[1],
        "status": user[2]
    }


# -------------------------
# 管理員修改使用者角色
# -------------------------
@router.patch("/admin/users/{user_id}/role")
def update_user_role(user_id: int, data: UpdateRoleRequest, request: Request):

    admin_id = require_admin(request)

    if user_id == admin_id and data.role != "admin":
        raise HTTPException(
            status_code=400,
            detail="無法移除目前登入管理員自身的管理權限"
        )

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE users
                SET
                    role = %s,
                    reviewed_at = NOW(),
                    reviewed_by = %s
                WHERE id = %s
                RETURNING id, username, role
                """,
                (data.role, admin_id, user_id)
            )
            user = cur.fetchone()

    if not user:
        raise HTTPException(
            status_code=404,
            detail="找不到指定的使用者帳號"
        )

    return {
        "message": "角色修改成功",
        "user_id": user[0],
        "username": user[1],
        "role": user[2]
    }
