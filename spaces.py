
from fastapi import APIRouter, HTTPException, Request
from psycopg import sql
from psycopg.errors import ForeignKeyViolation, UniqueViolation

from database import get_connection
from accounts import require_admin


router = APIRouter(
    prefix="/spaces",
    tags=["管院空間管理"]
)


# -------------------------
# 查詢資料表欄位
# -------------------------
def get_space_columns(cur):
    cur.execute("""
        SELECT
            column_name,
            data_type,
            is_nullable,
            column_default,
            is_identity,
            is_generated
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'spaces'
        ORDER BY ordinal_position
    """)

    return cur.fetchall()


# -------------------------
# 查詢主鍵
# -------------------------
def get_primary_key(cur):
    cur.execute("""
        SELECT kcu.column_name
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage kcu
          ON tc.constraint_name = kcu.constraint_name
         AND tc.table_schema = kcu.table_schema
        WHERE tc.table_schema = 'public'
          AND tc.table_name = 'spaces'
          AND tc.constraint_type = 'PRIMARY KEY'
        ORDER BY kcu.ordinal_position
    """)

    rows = cur.fetchall()

    if not rows:
        raise HTTPException(
            status_code=500,
            detail="spaces 資料表沒有設定主鍵"
        )

    if len(rows) > 1:
        raise HTTPException(
            status_code=500,
            detail="spaces 資料表使用複合主鍵，目前不支援"
        )

    return rows[0][0]


# -------------------------
# 將資料列轉成字典
# -------------------------
def row_to_dict(cur, row):
    columns = [description.name for description in cur.description]
    return dict(zip(columns, row))


# -------------------------
# 取得可以新增、修改的欄位
# -------------------------
def get_editable_columns(columns, primary_key):
    return [
        column[0]
        for column in columns
        if column[0] != primary_key
        and column[4] != "YES"
        and column[5] == "NEVER"
        and column[0].lower() not in (
            "created_at",
            "updated_at",
            "modified_at",
            "deleted_at"
        )
    ]


# -------------------------
# 主鍵條件
# -------------------------
def primary_key_condition(primary_key):
    return sql.SQL("{}::text = %s").format(
        sql.Identifier(primary_key)
    )


# =====================================================
# 以下三個 GET 路由開放所有人使用，不需要登入
# =====================================================

# -------------------------
# 查詢資料表結構
# -------------------------
@router.get("/schema")
def get_schema():
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                columns = get_space_columns(cur)
                primary_key = get_primary_key(cur)

        return {
            "primary_key": primary_key,
            "fields": [
                {
                    "name": column[0],
                    "data_type": column[1],
                    "nullable": column[2] == "YES",
                    "default": column[3],
                    "identity": column[4],
                    "generated": column[5]
                }
                for column in columns
            ]
        }

    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail=f"讀取資料表結構失敗：{error}"
        )


# -------------------------
# 查詢全部空間
# 不需要登入
# -------------------------
@router.get("")
def get_spaces(request: Request, include_inactive: bool = False):
    try:
        is_admin = False
        if include_inactive and request.session.get("user_id"):
            try:
                require_admin(request)
                is_admin = True
            except HTTPException:
                is_admin = False

        with get_connection() as conn:
            with conn.cursor() as cur:
                primary_key = get_primary_key(cur)
                columns = [col[0].lower() for col in get_space_columns(cur)]

                if not is_admin and "status" in columns:
                    query = sql.SQL(
                        "SELECT * FROM public.spaces WHERE status = 'active' ORDER BY {}"
                    ).format(
                        sql.Identifier(primary_key)
                    )
                else:
                    query = sql.SQL(
                        "SELECT * FROM public.spaces ORDER BY {}"
                    ).format(
                        sql.Identifier(primary_key)
                    )

                cur.execute(query)

                rows = cur.fetchall()

                return [
                    row_to_dict(cur, row)
                    for row in rows
                ]

    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail=f"讀取空間資料失敗：{error}"
        )


# -------------------------
# 查詢單一空間
# 不需要登入
# -------------------------
@router.get("/{space_id}")
def get_space(space_id: str):
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                primary_key = get_primary_key(cur)

                query = (
                    sql.SQL(
                        "SELECT * FROM public.spaces WHERE "
                    )
                    + primary_key_condition(primary_key)
                )

                cur.execute(query, (space_id,))
                row = cur.fetchone()

                if row is None:
                    raise HTTPException(
                        status_code=404,
                        detail="找不到此空間資料"
                    )

                return row_to_dict(cur, row)

    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail=f"查詢空間失敗：{error}"
        )


# =====================================================
# 以下三個管理路由必須通過管理員驗證
# =====================================================

# -------------------------
# 新增空間
# 僅限管理員
# -------------------------
@router.post("")
def create_space(data: dict, request: Request):

    require_admin(request)

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                columns = get_space_columns(cur)
                primary_key = get_primary_key(cur)

                editable = get_editable_columns(
                    columns,
                    primary_key
                )

                insert_data = {
                    key: value
                    for key, value in data.items()
                    if key in editable
                }

                if not insert_data:
                    raise HTTPException(
                        status_code=400,
                        detail="沒有可新增的欄位資料"
                    )

                names = list(insert_data.keys())
                values = list(insert_data.values())

                query = sql.SQL(
                    "INSERT INTO public.spaces ({}) "
                    "VALUES ({}) RETURNING *"
                ).format(
                    sql.SQL(", ").join(
                        sql.Identifier(name)
                        for name in names
                    ),
                    sql.SQL(", ").join(
                        sql.Placeholder()
                        for _ in names
                    )
                )

                cur.execute(query, values)

                row = cur.fetchone()
                result = row_to_dict(cur, row)

        return {
            "message": "新增成功",
            "space": result
        }

    except HTTPException:
        raise
    except UniqueViolation:
        raise HTTPException(
            status_code=409,
            detail="資料重複，請檢查空間編號"
        )
    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail=f"新增空間失敗：{error}"
        )


# -------------------------
# 修改空間
# 僅限管理員
# -------------------------
@router.put("/{space_id}")
def update_space(
    space_id: str,
    data: dict,
    request: Request
):

    require_admin(request)

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                columns = get_space_columns(cur)
                primary_key = get_primary_key(cur)

                editable = get_editable_columns(
                    columns,
                    primary_key
                )

                update_data = {
                    key: value
                    for key, value in data.items()
                    if key in editable
                }

                if not update_data:
                    raise HTTPException(
                        status_code=400,
                        detail="沒有可修改的欄位"
                    )

                assignments = sql.SQL(", ").join(
                    sql.SQL("{} = %s").format(
                        sql.Identifier(name)
                    )
                    for name in update_data
                )

                query = (
                    sql.SQL("UPDATE public.spaces SET ")
                    + assignments
                    + sql.SQL(" WHERE ")
                    + primary_key_condition(primary_key)
                    + sql.SQL(" RETURNING *")
                )

                cur.execute(
                    query,
                    list(update_data.values()) + [space_id]
                )

                row = cur.fetchone()

                if row is None:
                    raise HTTPException(
                        status_code=404,
                        detail="找不到要修改的空間"
                    )

                result = row_to_dict(cur, row)

        return {
            "message": "修改成功",
            "space": result
        }

    except HTTPException:
        raise
    except UniqueViolation:
        raise HTTPException(
            status_code=409,
            detail="資料重複，無法修改"
        )
    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail=f"修改空間失敗：{error}"
        )


# -------------------------
# 刪除空間
# 僅限管理員
# -------------------------
@router.delete("/{space_id}")
def delete_space(
    space_id: str,
    request: Request
):

    require_admin(request)

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                primary_key = get_primary_key(cur)

                query = (
                    sql.SQL(
                        "DELETE FROM public.spaces WHERE "
                    )
                    + primary_key_condition(primary_key)
                    + sql.SQL(" RETURNING *")
                )

                cur.execute(query, (space_id,))
                row = cur.fetchone()

                if row is None:
                    raise HTTPException(
                        status_code=404,
                        detail="找不到要刪除的空間"
                    )

                result = row_to_dict(cur, row)

        return {
            "message": "刪除成功",
            "space": result
        }

    except HTTPException:
        raise
    except ForeignKeyViolation:
        raise HTTPException(
            status_code=409,
            detail="此空間仍有相關借用或其他資料，無法刪除"
        )
    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail=f"刪除空間失敗：{error}"
        )
