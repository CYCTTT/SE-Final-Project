
from fastapi import APIRouter, HTTPException, Request
from psycopg import sql
import psycopg

from database import get_connection
from accounts import require_admin


# -------------------------
# 空間管理 API
# -------------------------
router = APIRouter(
    prefix="/spaces",
    tags=["管院空間管理"]
)


# -------------------------
# 取得 spaces 資料表欄位
# -------------------------
def get_space_columns(cur):
    cur.execute(
        """
        SELECT
            column_name,
            is_identity,
            is_generated
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'spaces'
        ORDER BY ordinal_position
        """
    )

    columns = cur.fetchall()

    if not columns:
        raise HTTPException(
            status_code=500,
            detail="找不到 spaces 資料表，請確認資料庫連線"
        )

    return {
        row[0]: {
            "is_identity": row[1],
            "is_generated": row[2]
        }
        for row in columns
    }


# -------------------------
# 取得主鍵欄位
# -------------------------
def get_primary_key(cur):
    cur.execute(
        """
        SELECT kcu.column_name
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage kcu
          ON tc.constraint_name = kcu.constraint_name
         AND tc.table_schema = kcu.table_schema
         AND tc.table_name = kcu.table_name
        WHERE tc.table_schema = 'public'
          AND tc.table_name = 'spaces'
          AND tc.constraint_type = 'PRIMARY KEY'
        ORDER BY kcu.ordinal_position
        """
    )

    keys = [row[0] for row in cur.fetchall()]

    if len(keys) != 1:
        raise HTTPException(
            status_code=500,
            detail="spaces 資料表必須具有單一主鍵，才能使用目前的管理 API"
        )

    return keys[0]


# -------------------------
# 將資料庫結果轉成字典
# -------------------------
def row_to_dict(cur, row):
    return {
        description.name: value
        for description, value in zip(cur.description, row)
    }



# -------------------------
# 查詢 spaces 資料表結構
# 不需要登入，也不會修改資料
# -------------------------
@router.get("/schema")
def get_spaces_schema():

    with get_connection() as conn:
        with conn.cursor() as cur:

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

            columns = cur.fetchall()

            if not columns:
                raise HTTPException(
                    status_code=500,
                    detail="找不到 spaces 資料表"
                )

            cur.execute("""
                SELECT kcu.column_name
                FROM information_schema.table_constraints tc
                JOIN information_schema.key_column_usage kcu
                  ON tc.constraint_name = kcu.constraint_name
                 AND tc.table_schema = kcu.table_schema
                 AND tc.table_name = kcu.table_name
                WHERE tc.table_schema = 'public'
                  AND tc.table_name = 'spaces'
                  AND tc.constraint_type = 'PRIMARY KEY'
                ORDER BY kcu.ordinal_position
            """)

            primary_keys = [
                row[0] for row in cur.fetchall()
            ]

    return {
        "table": "spaces",
        "columns": [
            {
                "name": row[0],
                "data_type": row[1],
                "nullable": row[2] == "YES",
                "default": row[3],
                "is_identity": row[4] == "YES",
                "is_generated": row[5] != "NEVER"
            }
            for row in columns
        ],
        "primary_keys": primary_keys
    }


# -------------------------
# 公開查詢：取得所有空間
# 不需要登入
# -------------------------
@router.get("")
def get_spaces():

    with get_connection() as conn:
        with conn.cursor() as cur:

            cur.execute(
                """
                SELECT *
                FROM public.spaces
                ORDER BY 1
                """
            )

            rows = cur.fetchall()

            return [
                row_to_dict(cur, row)
                for row in rows
            ]


# -------------------------
# 公開查詢：取得單一空間
# 不需要登入
# -------------------------
@router.get("/{space_id}")
def get_space(space_id: str):

    with get_connection() as conn:
        with conn.cursor() as cur:

            columns = get_space_columns(cur)
            primary_key = get_primary_key(cur)

            if primary_key not in columns:
                raise HTTPException(
                    status_code=500,
                    detail="找不到空間主鍵"
                )

            cur.execute(
                sql.SQL(
                    "SELECT * FROM public.spaces WHERE {} = %s"
                ).format(sql.Identifier(primary_key)),
                (space_id,)
            )

            row = cur.fetchone()

            if not row:
                raise HTTPException(
                    status_code=404,
                    detail="找不到這筆空間資料"
                )

            return row_to_dict(cur, row)


# -------------------------
# 管理員：新增空間
# -------------------------
@router.post("")
def create_space(data: dict, request: Request):

    require_admin(request)

    if not data:
        raise HTTPException(
            status_code=400,
            detail="請提供空間資料"
        )

    with get_connection() as conn:
        with conn.cursor() as cur:

            columns = get_space_columns(cur)

            unknown_fields = set(data.keys()) - set(columns.keys())

            if unknown_fields:
                raise HTTPException(
                    status_code=400,
                    detail=f"不存在的欄位：{', '.join(sorted(unknown_fields))}"
                )

            writable_fields = [
                field for field in data
                if columns[field]["is_identity"] == "NO"
                and columns[field]["is_generated"] == "NEVER"
            ]

            if not writable_fields:
                raise HTTPException(
                    status_code=400,
                    detail="沒有可新增的欄位"
                )

            query = sql.SQL(
                "INSERT INTO public.spaces ({}) VALUES ({}) RETURNING *"
            ).format(
                sql.SQL(", ").join(
                    sql.Identifier(field)
                    for field in writable_fields
                ),
                sql.SQL(", ").join(
                    sql.Placeholder()
                    for _ in writable_fields
                )
            )

            try:
                cur.execute(
                    query,
                    tuple(data[field] for field in writable_fields)
                )

                row = cur.fetchone()

                return {
                    "message": "空間新增成功",
                    "space": row_to_dict(cur, row)
                }

            except psycopg.errors.UniqueViolation:
                raise HTTPException(
                    status_code=409,
                    detail="空間資料重複，請檢查代碼或其他唯一欄位"
                )

            except psycopg.errors.ForeignKeyViolation:
                raise HTTPException(
                    status_code=400,
                    detail="資料不符合外鍵限制"
                )


# -------------------------
# 管理員：修改空間
# -------------------------
@router.put("/{space_id}")
def update_space(
    space_id: str,
    data: dict,
    request: Request
):

    require_admin(request)

    if not data:
        raise HTTPException(
            status_code=400,
            detail="請提供要修改的資料"
        )

    with get_connection() as conn:
        with conn.cursor() as cur:

            columns = get_space_columns(cur)
            primary_key = get_primary_key(cur)

            unknown_fields = set(data.keys()) - set(columns.keys())

            if unknown_fields:
                raise HTTPException(
                    status_code=400,
                    detail=f"不存在的欄位：{', '.join(sorted(unknown_fields))}"
                )

            if primary_key in data:
                raise HTTPException(
                    status_code=400,
                    detail="不可修改空間主鍵"
                )

            writable_fields = [
                field for field in data
                if columns[field]["is_identity"] == "NO"
                and columns[field]["is_generated"] == "NEVER"
            ]

            if not writable_fields:
                raise HTTPException(
                    status_code=400,
                    detail="沒有可修改的欄位"
                )

            set_clause = sql.SQL(", ").join(
                sql.SQL("{} = %s").format(sql.Identifier(field))
                for field in writable_fields
            )

            query = sql.SQL(
                """
                UPDATE public.spaces
                SET {}
                WHERE {} = %s
                RETURNING *
                """
            ).format(
                set_clause,
                sql.Identifier(primary_key)
            )

            try:
                cur.execute(
                    query,
                    tuple(data[field] for field in writable_fields)
                    + (space_id,)
                )

                row = cur.fetchone()

                if not row:
                    raise HTTPException(
                        status_code=404,
                        detail="找不到要修改的空間"
                    )

                return {
                    "message": "空間修改成功",
                    "space": row_to_dict(cur, row)
                }

            except psycopg.errors.UniqueViolation:
                raise HTTPException(
                    status_code=409,
                    detail="修改後的資料與其他空間重複"
                )

            except psycopg.errors.ForeignKeyViolation:
                raise HTTPException(
                    status_code=400,
                    detail="資料不符合外鍵限制"
                )


# -------------------------
# 管理員：刪除空間
# -------------------------
@router.delete("/{space_id}")
def delete_space(
    space_id: str,
    request: Request
):

    require_admin(request)

    with get_connection() as conn:
        with conn.cursor() as cur:

            primary_key = get_primary_key(cur)

            try:
                cur.execute(
                    sql.SQL(
                        """
                        DELETE FROM public.spaces
                        WHERE {} = %s
                        RETURNING *
                        """
                    ).format(sql.Identifier(primary_key)),
                    (space_id,)
                )

                row = cur.fetchone()

                if not row:
                    raise HTTPException(
                        status_code=404,
                        detail="找不到要刪除的空間"
                    )

                return {
                    "message": "空間刪除成功",
                    "space": row_to_dict(cur, row)
                }

            except psycopg.errors.ForeignKeyViolation:
                raise HTTPException(
                    status_code=409,
                    detail="此空間仍有其他資料關聯，無法刪除"
                )
