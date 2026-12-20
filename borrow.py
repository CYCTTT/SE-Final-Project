import csv
import io
from datetime import date, datetime, time, timedelta, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
import psycopg

from accounts import get_current_user, require_admin
from database import get_connection

router = APIRouter(
    prefix="/borrow",
    tags=["空間與物品預約借用"]
)

TAIPEI_TZ = timezone(timedelta(hours=8))

TARGET_CONFIG = {
    "space": {
        "table": "spaces",
        "fk_col": "space_id",
        "label": "空間",
    },
    "item": {
        "table": "borrowable_items",
        "fk_col": "item_id",
        "label": "物品",
    },
}


# -------------------------
# Pydantic 資料格式
# -------------------------
class BorrowRequestCreate(BaseModel):
    target_type: Literal["space", "item"]
    target_id: int = Field(gt=0)
    quantity: int = Field(default=1, gt=0)
    borrow_date: date
    start_time: time
    end_time: time
    purpose: str = Field(min_length=2, max_length=255)
    contact_phone: str = Field(default="", max_length=30)


class BatchItemRequest(BaseModel):
    item_id: int = Field(gt=0)
    quantity: int = Field(default=1, gt=0)


class BorrowBatchCreate(BaseModel):
    """一次申請：可同時預約一間空間，並借用多項物品。"""
    space_id: Optional[int] = Field(default=None, gt=0)
    items: list[BatchItemRequest] = Field(default_factory=list, max_length=20)
    borrow_date: date
    start_time: time
    end_time: time
    purpose: str = Field(min_length=2, max_length=255)
    contact_phone: str = Field(default="", max_length=30)


class ReviewActionRequest(BaseModel):
    admin_note: str = Field(default="", max_length=500)


class SpaceCreate(BaseModel):
    code: str = Field(min_length=2, max_length=30)
    name: str = Field(min_length=2, max_length=100)
    building: str = Field(default="管理學院一號館", max_length=50)
    floor: str = Field(default="1F", max_length=20)
    capacity: int = Field(gt=0)
    space_type: str = Field(default="研討室", max_length=50)
    equipment: str = Field(default="", max_length=500)
    is_borrowable: bool = True
    status: Literal["active", "maintenance", "inactive"] = "active"


class SpaceUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    building: Optional[str] = Field(default=None, max_length=50)
    floor: Optional[str] = Field(default=None, max_length=20)
    capacity: Optional[int] = Field(default=None, gt=0)
    space_type: Optional[str] = Field(default=None, max_length=50)
    equipment: Optional[str] = Field(default=None, max_length=500)
    is_borrowable: Optional[bool] = None
    status: Optional[Literal["active", "maintenance", "inactive"]] = None


class ItemCreate(BaseModel):
    code: str = Field(min_length=2, max_length=30)
    name: str = Field(min_length=2, max_length=100)
    category: str = Field(default="視聽設備", max_length=50)
    total_quantity: int = Field(gt=0)
    location: str = Field(default="管院院辦櫃台", max_length=100)
    description: str = Field(default="", max_length=500)
    status: Literal["active", "maintenance", "inactive"] = "active"


class ItemUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    category: Optional[str] = Field(default=None, max_length=50)
    total_quantity: Optional[int] = Field(default=None, gt=0)
    location: Optional[str] = Field(default=None, max_length=100)
    description: Optional[str] = Field(default=None, max_length=500)
    status: Optional[Literal["active", "maintenance", "inactive"]] = None


# -------------------------
# 共用輔助函式
# -------------------------
def _format_time(value: time | str | None) -> str | None:
    if value is None:
        return None
    if isinstance(value, str):
        return value[:5]
    return value.strftime("%H:%M")


def _validate_time_window(borrow_date: date, start_time: time, end_time: time) -> None:
    """檢查預約日期與時段是否合理，避免過去時段或結束早於開始。"""
    if end_time <= start_time:
        raise HTTPException(status_code=400, detail="結束時間必須晚於開始時間")

    now = datetime.now(TAIPEI_TZ)
    today = now.date()
    if borrow_date < today:
        raise HTTPException(status_code=400, detail="借用日期不可早於今天")

    if borrow_date == today and end_time <= now.time().replace(tzinfo=None):
        raise HTTPException(status_code=400, detail="今日借用結束時間不可早於目前時間")


def _fetch_target(
    cur,
    target_type: Literal["space", "item"],
    target_id: int,
    for_update: bool = False,
) -> dict:
    """讀取空間或物品資訊，必要時加 FOR UPDATE 行鎖避免併發超借。"""
    lock_clause = " FOR UPDATE" if for_update else ""
    if target_type == "space":
        cur.execute(
            f"""
            SELECT id, code, name, status, is_borrowable, 1 AS total_quantity
            FROM spaces
            WHERE id = %s{lock_clause}
            """,
            (target_id,),
        )
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="找不到指定的空間")
        return {
            "id": row[0],
            "code": row[1],
            "name": row[2],
            "status": row[3],
            "is_borrowable": row[4],
            "total_quantity": row[5],
        }

    cur.execute(
        f"""
        SELECT id, code, name, status, TRUE AS is_borrowable, total_quantity
        FROM borrowable_items
        WHERE id = %s{lock_clause}
        """,
        (target_id,),
    )
    row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="找不到指定的借用物品")
    return {
        "id": row[0],
        "code": row[1],
        "name": row[2],
        "status": row[3],
        "is_borrowable": row[4],
        "total_quantity": row[5],
    }


def _ensure_target_available(target: dict, target_type: Literal["space", "item"]) -> None:
    label = TARGET_CONFIG[target_type]["label"]
    if target["status"] != "active":
        raise HTTPException(status_code=400, detail=f"此{label}目前狀態為「{target['status']}」，暫不開放借用")
    if target_type == "space" and not target["is_borrowable"]:
        raise HTTPException(status_code=400, detail="此空間目前未開放預約借用")


def _get_overlapping_quantity(
    cur,
    target_type: Literal["space", "item"],
    target_id: int,
    borrow_date: date,
    start_time: time,
    end_time: time,
    statuses: tuple[str, ...],
    exclude_request_id: int | None = None,
) -> int:
    """計算指定日期與時段內重疊預約的總佔用數量。"""
    fk_col = TARGET_CONFIG[target_type]["fk_col"]
    params: list = [target_type, target_id, borrow_date, list(statuses), end_time, start_time]
    exclude_sql = ""
    if exclude_request_id is not None:
        exclude_sql = " AND id <> %s"
        params.append(exclude_request_id)

    cur.execute(
        f"""
        SELECT COALESCE(SUM(quantity), 0)
        FROM borrow_requests
        WHERE target_type = %s
          AND {fk_col} = %s
          AND borrow_date = %s
          AND status = ANY(%s)
          AND start_time < %s
          AND end_time > %s
          {exclude_sql}
        """,
        tuple(params),
    )
    return int(cur.fetchone()[0] or 0)


def _find_overlapping_courses(
    cur,
    space_code: str,
    space_name: str,
    borrow_date: date,
    start_time: Optional[time] = None,
    end_time: Optional[time] = None,
) -> list[dict]:
    """查詢指定空間在借用日期（及選填時段）內重疊的排定課程。"""
    params: list = [space_code, space_name, borrow_date, borrow_date, borrow_date]
    time_sql = ""
    if start_time is not None and end_time is not None:
        time_sql = " AND c.start_time < %s AND c.end_time > %s"
        params.extend([end_time, start_time])

    cur.execute(
        f"""
        SELECT c.id, c.course_name, c.start_time, c.end_time,
               COALESCE(u.full_name, u.username) AS teacher_name
        FROM courses c
        JOIN users u ON c.teacher_id = u.id
        WHERE TRIM(COALESCE(c.preferred_room, '')) <> ''
          AND (
              LOWER(TRIM(c.preferred_room)) = LOWER(TRIM(%s))
              OR LOWER(TRIM(c.preferred_room)) = LOWER(TRIM(%s))
          )
          AND (
              (c.recurrence_type = 'single' AND c.course_date = %s)
              OR (
                  c.recurrence_type = 'weekly'
                  AND %s BETWEEN c.effective_start_date AND c.effective_end_date
                  AND EXTRACT(ISODOW FROM %s::date)::int - 1 = c.weekday
              )
          )
          {time_sql}
        ORDER BY c.start_time ASC
        """,
        tuple(params),
    )
    return [
        {
            "id": row[0],
            "course_name": row[1],
            "start_time": _format_time(row[2]),
            "end_time": _format_time(row[3]),
            "teacher_name": row[4],
        }
        for row in cur.fetchall()
    ]


def _find_courses_in_week(
    cur,
    space_code: str,
    space_name: str,
    monday: date,
    sunday: date,
) -> dict[date, list[dict]]:
    """一次查出指定空間在某一週內的排課，回傳 {日期: [課程...]}（避免每天各查一次）。"""
    cur.execute(
        """
        SELECT c.id, c.course_name, c.start_time, c.end_time,
               COALESCE(u.full_name, u.username) AS teacher_name,
               c.recurrence_type, c.course_date, c.weekday,
               c.effective_start_date, c.effective_end_date
        FROM courses c
        JOIN users u ON c.teacher_id = u.id
        WHERE TRIM(COALESCE(c.preferred_room, '')) <> ''
          AND (
              LOWER(TRIM(c.preferred_room)) = LOWER(TRIM(%s))
              OR LOWER(TRIM(c.preferred_room)) = LOWER(TRIM(%s))
          )
          AND (
              (c.recurrence_type = 'single' AND c.course_date BETWEEN %s AND %s)
              OR (
                  c.recurrence_type = 'weekly'
                  AND c.effective_start_date <= %s
                  AND c.effective_end_date >= %s
              )
          )
        ORDER BY c.start_time ASC
        """,
        (space_code, space_name, monday, sunday, sunday, monday),
    )
    result: dict[date, list[dict]] = {}
    for row in cur.fetchall():
        entry = {
            "id": row[0],
            "course_name": row[1],
            "start_time": _format_time(row[2]),
            "end_time": _format_time(row[3]),
            "teacher_name": row[4],
        }
        for offset in range(7):
            day = monday + timedelta(days=offset)
            if row[5] == "single":
                hit = row[6] == day
            else:
                hit = row[7] == offset and row[8] <= day <= row[9]
            if hit:
                result.setdefault(day, []).append(entry)
    return result


def _check_course_conflict_or_raise(
    cur,
    target: dict,
    borrow_date: date,
    start_time: time,
    end_time: time,
    conflict_prefix: str = "",
) -> None:
    courses = _find_overlapping_courses(
        cur,
        space_code=target["code"],
        space_name=target["name"],
        borrow_date=borrow_date,
        start_time=start_time,
        end_time=end_time,
    )
    if courses:
        c = courses[0]
        raise HTTPException(
            status_code=409,
            detail=(
                f"{conflict_prefix}該空間於此時段已有排定課程"
                f"「{c['course_name']}」（{c['start_time']}-{c['end_time']}），無法借用"
            ),
        )


def _check_capacity_or_raise(
    cur,
    target: dict,
    target_type: Literal["space", "item"],
    borrow_date: date,
    start_time: time,
    end_time: time,
    requested_qty: int,
    statuses: tuple[str, ...],
    exclude_request_id: int | None = None,
    conflict_prefix: str = "",
) -> None:
    used_qty = _get_overlapping_quantity(
        cur,
        target_type=target_type,
        target_id=target["id"],
        borrow_date=borrow_date,
        start_time=start_time,
        end_time=end_time,
        statuses=statuses,
        exclude_request_id=exclude_request_id,
    )
    total_qty = target["total_quantity"]
    if used_qty + requested_qty > total_qty:
        if target_type == "space":
            raise HTTPException(
                status_code=409,
                detail=f"{conflict_prefix}該空間於此時段已有預約或借出，請選擇其他時段",
            )
        remaining = max(0, total_qty - used_qty)
        raise HTTPException(
            status_code=409,
            detail=f"{conflict_prefix}該物品於此時段剩餘可借數量不足（總數 {total_qty}，剩餘 {remaining}，申請 {requested_qty}）",
        )


def _serialize_space(row) -> dict:
    return {
        "id": row[0],
        "code": row[1],
        "name": row[2],
        "building": row[3],
        "floor": row[4],
        "capacity": row[5],
        "space_type": row[6],
        "equipment": row[7],
        "is_borrowable": row[8],
        "status": row[9],
        "created_at": row[10],
    }


def _serialize_item(row) -> dict:
    return {
        "id": row[0],
        "code": row[1],
        "name": row[2],
        "category": row[3],
        "total_quantity": row[4],
        "location": row[5],
        "description": row[6],
        "status": row[7],
        "created_at": row[8],
    }


def _serialize_borrow_request(row, include_applicant: bool = False) -> dict:
    item = {
        "id": row[0],
        "user_id": row[1],
        "target_type": row[2],
        "space_id": row[3],
        "item_id": row[4],
        "target_code": row[5],
        "target_name": row[6],
        "quantity": row[7],
        "borrow_date": row[8].isoformat() if hasattr(row[8], "isoformat") else row[8],
        "start_time": _format_time(row[9]),
        "end_time": _format_time(row[10]),
        "purpose": row[11],
        "contact_phone": row[12],
        "status": row[13],
        "admin_note": row[14],
        "reviewed_by": row[15],
        "reviewed_at": row[16],
        "created_at": row[17],
    }
    try:
        now_tpe = datetime.now(TAIPEI_TZ)
        b_date = row[8]
        e_time = row[10]
        if isinstance(b_date, str):
            b_date = date.fromisoformat(b_date)
        if isinstance(e_time, str):
            e_time = time.fromisoformat(e_time[:5])
        end_dt = datetime.combine(b_date, e_time, tzinfo=TAIPEI_TZ)
        item["is_overdue"] = (row[13] == "borrowed" and end_dt < now_tpe)
    except Exception:
        item["is_overdue"] = False
    if include_applicant:
        item["applicant_username"] = row[18]
        item["applicant_name"] = row[19]
        item["applicant_student_id"] = row[20]
    return item


def _update_record_fields(
    table_name: str,
    record_id: int,
    updates: dict,
    not_found_detail: str,
) -> None:
    filtered = {k: v for k, v in updates.items() if v is not None}
    if not filtered:
        raise HTTPException(status_code=400, detail="未提供任何更新欄位")

    set_clauses = [f"{col} = %s" for col in filtered]
    values = list(filtered.values()) + [record_id]

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                f"UPDATE {table_name} SET {', '.join(set_clauses)} WHERE id = %s RETURNING id",
                tuple(values),
            )
            if not cur.fetchone():
                raise HTTPException(status_code=404, detail=not_found_detail)


# -------------------------
# 空間與物品查詢 API
# -------------------------
@router.get("/spaces")
def list_spaces(
    building: Optional[str] = Query(default=None),
    space_type: Optional[str] = Query(default=None),
    min_capacity: Optional[int] = Query(default=None, ge=1),
    keyword: Optional[str] = Query(default=None),
    include_inactive: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    conditions = []
    params: list = []

    if not (include_inactive and user.get("role") == "admin"):
        conditions.append("status = 'active'")
        conditions.append("is_borrowable = TRUE")

    if building:
        conditions.append("building = %s")
        params.append(building.strip())
    if space_type:
        conditions.append("space_type = %s")
        params.append(space_type.strip())
    if min_capacity is not None:
        conditions.append("capacity >= %s")
        params.append(min_capacity)
    if keyword and keyword.strip():
        kw = f"%{keyword.strip()}%"
        conditions.append("(code ILIKE %s OR name ILIKE %s OR equipment ILIKE %s)")
        params.extend([kw, kw, kw])

    where_sql = f"WHERE {' AND '.join(conditions)}" if conditions else ""

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                f"""
                SELECT id, code, name, building, floor, capacity, space_type,
                       equipment, is_borrowable, status, created_at
                FROM spaces
                {where_sql}
                ORDER BY code ASC
                """,
                tuple(params),
            )
            rows = cur.fetchall()

    return [_serialize_space(row) for row in rows]


# -------------------------
# 訪客公開查詢管院空間
# -------------------------
@router.get("/public/spaces")
def list_public_spaces(
    building: Optional[str] = Query(default=None),
    space_type: Optional[str] = Query(default=None),
    min_capacity: Optional[int] = Query(default=None, ge=1),
    keyword: Optional[str] = Query(default=None),
):
    conditions = ["status = 'active'"]
    params: list = []

    if building:
        conditions.append("building = %s")
        params.append(building.strip())

    if space_type:
        conditions.append("space_type = %s")
        params.append(space_type.strip())

    if min_capacity is not None:
        conditions.append("capacity >= %s")
        params.append(min_capacity)

    if keyword and keyword.strip():
        kw = f"%{keyword.strip()}%"
        conditions.append(
            "(code ILIKE %s OR name ILIKE %s OR equipment ILIKE %s)"
        )
        params.extend([kw, kw, kw])

    where_sql = f"WHERE {' AND '.join(conditions)}"

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                f"""
                SELECT id, code, name, building, floor, capacity,
                       space_type, equipment, is_borrowable, status, created_at
                FROM spaces
                {where_sql}
                ORDER BY code ASC
                """,
                tuple(params),
            )
            rows = cur.fetchall()

    return [_serialize_space(row) for row in rows]


@router.get("/items")
def list_items(
    category: Optional[str] = Query(default=None),
    keyword: Optional[str] = Query(default=None),
    include_inactive: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    conditions = []
    params: list = []

    if not (include_inactive and user.get("role") == "admin"):
        conditions.append("status = 'active'")

    if category:
        conditions.append("category = %s")
        params.append(category.strip())
    if keyword and keyword.strip():
        kw = f"%{keyword.strip()}%"
        conditions.append("(code ILIKE %s OR name ILIKE %s OR description ILIKE %s)")
        params.extend([kw, kw, kw])

    where_sql = f"WHERE {' AND '.join(conditions)}" if conditions else ""

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                f"""
                SELECT id, code, name, category, total_quantity, location,
                       description, status, created_at
                FROM borrowable_items
                {where_sql}
                ORDER BY code ASC
                """,
                tuple(params),
            )
            rows = cur.fetchall()

    return [_serialize_item(row) for row in rows]


@router.get("/availability")
def check_availability(
    target_type: Literal["space", "item"] = Query(...),
    target_id: int = Query(..., gt=0),
    borrow_date: date = Query(...),
    start_time: Optional[time] = Query(default=None),
    end_time: Optional[time] = Query(default=None),
    user: dict = Depends(get_current_user),
):
    if (start_time is None) != (end_time is None):
        raise HTTPException(status_code=400, detail="請同時提供開始時間與結束時間")
    if start_time is not None and end_time is not None and end_time <= start_time:
        raise HTTPException(status_code=400, detail="結束時間必須晚於開始時間")

    fk_col = TARGET_CONFIG[target_type]["fk_col"]
    occupying_statuses = ("pending", "approved", "borrowed", "cancel_requested")

    with get_connection() as conn:
        with conn.cursor() as cur:
            target = _fetch_target(cur, target_type, target_id, for_update=False)
            cur.execute(
                f"""
                SELECT id, start_time, end_time, quantity, status
                FROM borrow_requests
                WHERE target_type = %s
                  AND {fk_col} = %s
                  AND borrow_date = %s
                  AND status IN ('pending', 'approved', 'borrowed', 'cancel_requested')
                ORDER BY start_time ASC
                """,
                (target_type, target_id, borrow_date),
            )
            slot_rows = cur.fetchall()

            course_slots = []
            if target_type == "space":
                course_slots = _find_overlapping_courses(
                    cur,
                    space_code=target["code"],
                    space_name=target["name"],
                    borrow_date=borrow_date,
                )

            available_quantity = None
            is_available = None
            if start_time is not None and end_time is not None:
                used_qty = _get_overlapping_quantity(
                    cur,
                    target_type=target_type,
                    target_id=target_id,
                    borrow_date=borrow_date,
                    start_time=start_time,
                    end_time=end_time,
                    statuses=occupying_statuses,
                )
                available_quantity = max(0, target["total_quantity"] - used_qty)
                has_course_conflict = False
                if target_type == "space":
                    overlapping_courses = _find_overlapping_courses(
                        cur,
                        space_code=target["code"],
                        space_name=target["name"],
                        borrow_date=borrow_date,
                        start_time=start_time,
                        end_time=end_time,
                    )
                    if overlapping_courses:
                        has_course_conflict = True
                        available_quantity = 0
                target_active = target["status"] == "active" and (
                    target_type != "space" or target["is_borrowable"]
                )
                is_available = target_active and available_quantity >= 1 and not has_course_conflict

    return {
        "target_type": target_type,
        "target_id": target_id,
        "target_code": target["code"],
        "target_name": target["name"],
        "target_status": target["status"],
        "total_quantity": target["total_quantity"],
        "borrow_date": borrow_date.isoformat(),
        "booked_slots": [
            {
                "id": r[0],
                "start_time": _format_time(r[1]),
                "end_time": _format_time(r[2]),
                "quantity": r[3],
                "status": r[4],
            }
            for r in slot_rows
        ],
        "course_slots": course_slots,
        "available_quantity": available_quantity,
        "is_available": is_available,
    }


@router.get("/week")
def get_week_schedule(
    target_type: Literal["space", "item"] = Query(...),
    target_id: int = Query(..., gt=0),
    week_start: date = Query(...),
    user: dict = Depends(get_current_user),
):
    """以週為單位列出指定空間／物品的借用狀況（週一到週日），空間會一併列出排課。"""
    monday = week_start - timedelta(days=week_start.weekday())
    sunday = monday + timedelta(days=6)
    fk_col = TARGET_CONFIG[target_type]["fk_col"]

    with get_connection() as conn:
        with conn.cursor() as cur:
            target = _fetch_target(cur, target_type, target_id, for_update=False)
            cur.execute(
                f"""
                SELECT id, borrow_date, start_time, end_time, quantity, status
                FROM borrow_requests
                WHERE target_type = %s
                  AND {fk_col} = %s
                  AND borrow_date BETWEEN %s AND %s
                  AND status IN ('pending', 'approved', 'borrowed', 'cancel_requested')
                ORDER BY borrow_date ASC, start_time ASC
                """,
                (target_type, target_id, monday, sunday),
            )
            booked_rows = cur.fetchall()

            week_courses: dict[date, list[dict]] = {}
            if target_type == "space":
                week_courses = _find_courses_in_week(
                    cur, target["code"], target["name"], monday, sunday
                )

            days = []
            for offset in range(7):
                day = monday + timedelta(days=offset)
                course_slots = week_courses.get(day, [])
                days.append(
                    {
                        "date": day.isoformat(),
                        "weekday": offset,
                        "booked_slots": [
                            {
                                "id": r[0],
                                "start_time": _format_time(r[2]),
                                "end_time": _format_time(r[3]),
                                "quantity": r[4],
                                "status": r[5],
                            }
                            for r in booked_rows
                            if r[1] == day
                        ],
                        "course_slots": course_slots,
                    }
                )

    return {
        "target_type": target_type,
        "target_id": target_id,
        "target_code": target["code"],
        "target_name": target["name"],
        "total_quantity": target["total_quantity"],
        "week_start": monday.isoformat(),
        "week_end": sunday.isoformat(),
        "days": days,
    }


# -------------------------
# 使用者借用申請與紀錄 API
# -------------------------
def _insert_borrow_request(
    cur,
    user_id: int,
    target_type: Literal["space", "item"],
    target_id: int,
    quantity: int,
    borrow_date: date,
    start_time: time,
    end_time: time,
    purpose: str,
    contact_phone: str,
    label_errors: bool = False,
) -> dict:
    """在目前交易中檢查並寫入一筆借用申請；label_errors 時錯誤訊息會加上項目名稱。"""
    space_id = target_id if target_type == "space" else None
    item_id = target_id if target_type == "item" else None

    target = _fetch_target(cur, target_type, target_id, for_update=True)

    try:
        _ensure_target_available(target, target_type)

        if quantity > target["total_quantity"]:
            raise HTTPException(
                status_code=400,
                detail=f"借用數量不可超過總數（上限 {target['total_quantity']}）",
            )

        _check_capacity_or_raise(
            cur,
            target=target,
            target_type=target_type,
            borrow_date=borrow_date,
            start_time=start_time,
            end_time=end_time,
            requested_qty=quantity,
            statuses=("pending", "approved", "borrowed", "cancel_requested"),
        )
        if target_type == "space":
            _check_course_conflict_or_raise(
                cur,
                target=target,
                borrow_date=borrow_date,
                start_time=start_time,
                end_time=end_time,
            )
    except HTTPException as exc:
        if label_errors:
            raise HTTPException(
                status_code=exc.status_code,
                detail=f"【{target['name']}】{exc.detail}",
            ) from None
        raise

    cur.execute(
        """
        INSERT INTO borrow_requests (
            user_id, target_type, space_id, item_id, quantity,
            borrow_date, start_time, end_time, purpose, contact_phone
        )
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        RETURNING id, status, created_at
        """,
        (
            user_id,
            target_type,
            space_id,
            item_id,
            quantity,
            borrow_date,
            start_time,
            end_time,
            purpose,
            contact_phone,
        ),
    )
    created = cur.fetchone()
    return {
        "id": created[0],
        "status": created[1],
        "created_at": created[2],
        "target_type": target_type,
        "target_name": target["name"],
    }


@router.post("/requests", status_code=201)
def create_borrow_request(
    data: BorrowRequestCreate,
    user: dict = Depends(get_current_user),
):
    purpose = data.purpose.strip()
    contact_phone = data.contact_phone.strip()
    if not purpose:
        raise HTTPException(status_code=400, detail="借用事由不可為空")

    _validate_time_window(data.borrow_date, data.start_time, data.end_time)

    if data.target_type == "space" and data.quantity != 1:
        raise HTTPException(status_code=400, detail="空間預約數量固定為 1")

    with get_connection() as conn:
        with conn.cursor() as cur:
            created = _insert_borrow_request(
                cur,
                user_id=user["user_id"],
                target_type=data.target_type,
                target_id=data.target_id,
                quantity=data.quantity,
                borrow_date=data.borrow_date,
                start_time=data.start_time,
                end_time=data.end_time,
                purpose=purpose,
                contact_phone=contact_phone,
            )

    return {
        "message": "借用申請已送出，請等待管理員審核",
        "request_id": created["id"],
        "status": created["status"],
        "target_type": data.target_type,
        "target_name": created["target_name"],
        "created_at": created["created_at"],
    }


@router.post("/requests/batch", status_code=201)
def create_borrow_batch(
    data: BorrowBatchCreate,
    user: dict = Depends(get_current_user),
):
    """一次送出空間預約加多項物品借用；任何一項不通過，整批都不會建立。"""
    purpose = data.purpose.strip()
    contact_phone = data.contact_phone.strip()
    if not purpose:
        raise HTTPException(status_code=400, detail="借用事由不可為空")

    if data.space_id is None and not data.items:
        raise HTTPException(status_code=400, detail="請至少選擇一間空間或一項物品")

    item_ids = [item.item_id for item in data.items]
    if len(item_ids) != len(set(item_ids)):
        raise HTTPException(status_code=400, detail="同一項物品不可重複選擇")

    _validate_time_window(data.borrow_date, data.start_time, data.end_time)

    targets: list[tuple[str, int, int]] = []
    if data.space_id is not None:
        targets.append(("space", data.space_id, 1))
    for item in sorted(data.items, key=lambda i: i.item_id):
        targets.append(("item", item.item_id, item.quantity))

    created_list = []
    with get_connection() as conn:
        with conn.cursor() as cur:
            for target_type, target_id, quantity in targets:
                created_list.append(
                    _insert_borrow_request(
                        cur,
                        user_id=user["user_id"],
                        target_type=target_type,
                        target_id=target_id,
                        quantity=quantity,
                        borrow_date=data.borrow_date,
                        start_time=data.start_time,
                        end_time=data.end_time,
                        purpose=purpose,
                        contact_phone=contact_phone,
                        label_errors=True,
                    )
                )

    return {
        "message": f"已一次送出 {len(created_list)} 筆借用申請，請等待管理員審核",
        "request_ids": [c["id"] for c in created_list],
        "requests": [
            {
                "request_id": c["id"],
                "target_type": c["target_type"],
                "target_name": c["target_name"],
                "status": c["status"],
            }
            for c in created_list
        ],
    }


@router.get("/my-requests")
def get_my_requests(
    status: Optional[str] = Query(default=None),
    user: dict = Depends(get_current_user),
):
    conditions = ["br.user_id = %s"]
    params: list = [user["user_id"]]

    if status and status != "all":
        conditions.append("br.status = %s")
        params.append(status)

    where_sql = " AND ".join(conditions)

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                f"""
                SELECT
                    br.id, br.user_id, br.target_type, br.space_id, br.item_id,
                    COALESCE(s.code, i.code) AS target_code,
                    COALESCE(s.name, i.name) AS target_name,
                    br.quantity, br.borrow_date, br.start_time, br.end_time,
                    br.purpose, br.contact_phone, br.status, br.admin_note,
                    br.reviewed_by, br.reviewed_at, br.created_at
                FROM borrow_requests br
                LEFT JOIN spaces s ON br.space_id = s.id
                LEFT JOIN borrowable_items i ON br.item_id = i.id
                WHERE {where_sql}
                ORDER BY br.created_at DESC
                """,
                tuple(params),
            )
            rows = cur.fetchall()

    return [_serialize_borrow_request(row) for row in rows]


@router.patch("/requests/{request_id}/cancel")
def cancel_my_request(
    request_id: int,
    user: dict = Depends(get_current_user),
):
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE borrow_requests
                SET status = CASE
                    WHEN status = 'pending' THEN 'cancelled'
                    WHEN status = 'approved' THEN 'cancel_requested'
                    ELSE status
                END,
                    updated_at = NOW()
                WHERE id = %s
                  AND user_id = %s
                  AND status IN ('pending', 'approved')
                RETURNING id, status
                """,
                (request_id, user["user_id"]),
            )
            updated = cur.fetchone()

    if not updated:
        raise HTTPException(
            status_code=404,
            detail="找不到可取消的借用紀錄，或此申請已領用／提出取消需求",
        )

    if updated[1] == "cancelled":
        message = "已取消借用申請"
    else:
        message = "已提出取消需求，等待管理員審核"

    return {
        "message": message,
        "request_id": updated[0],
        "status": updated[1],
    }


# -------------------------
# 管理員借用審核與資源管理 API
# -------------------------
@router.get("/admin/requests")
def admin_list_requests(
    status: Optional[str] = Query(default="all"),
    target_type: Optional[str] = Query(default="all"),
    admin_id: int = Depends(require_admin),
):
    conditions = []
    params: list = []

    if status == "overdue":
        now_tpe = datetime.now(TAIPEI_TZ)
        conditions.append("br.status = 'borrowed'")
        conditions.append("(br.borrow_date < %s OR (br.borrow_date = %s AND br.end_time < %s))")
        params.extend([now_tpe.date(), now_tpe.date(), now_tpe.time().replace(tzinfo=None)])
    elif status and status != "all":
        conditions.append("br.status = %s")
        params.append(status)
    if target_type and target_type != "all":
        conditions.append("br.target_type = %s")
        params.append(target_type)

    where_sql = f"WHERE {' AND '.join(conditions)}" if conditions else ""

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                f"""
                SELECT
                    br.id, br.user_id, br.target_type, br.space_id, br.item_id,
                    COALESCE(s.code, i.code) AS target_code,
                    COALESCE(s.name, i.name) AS target_name,
                    br.quantity, br.borrow_date, br.start_time, br.end_time,
                    br.purpose, br.contact_phone, br.status, br.admin_note,
                    br.reviewed_by, br.reviewed_at, br.created_at,
                    u.username, u.full_name, u.student_id
                FROM borrow_requests br
                JOIN users u ON br.user_id = u.id
                LEFT JOIN spaces s ON br.space_id = s.id
                LEFT JOIN borrowable_items i ON br.item_id = i.id
                {where_sql}
                ORDER BY
                    CASE br.status
                        WHEN 'pending' THEN 0
                        WHEN 'cancel_requested' THEN 1
                        WHEN 'approved' THEN 2
                        WHEN 'borrowed' THEN 3
                        ELSE 4
                    END,
                    br.borrow_date ASC,
                    br.start_time ASC,
                    br.created_at DESC
                """,
                tuple(params),
            )
            rows = cur.fetchall()

    return [_serialize_borrow_request(row, include_applicant=True) for row in rows]


def _review_request_status(
    request_id: int,
    admin_id: int,
    new_status: str,
    allowed_from_statuses: tuple[str, ...],
    admin_note: str,
    verify_conflict: bool = False,
) -> dict:
    with get_connection() as conn:
        with conn.cursor() as cur:
            return _review_request_with_cursor(
                cur, request_id, admin_id, new_status,
                allowed_from_statuses, admin_note, verify_conflict,
            )


def _review_request_with_cursor(
    cur,
    request_id: int,
    admin_id: int,
    new_status: str,
    allowed_from_statuses: tuple[str, ...],
    admin_note: str,
    verify_conflict: bool = False,
) -> dict:
    note = admin_note.strip()
    if True:
        if True:
            cur.execute(
                """
                SELECT id, target_type, space_id, item_id, quantity,
                       borrow_date, start_time, end_time, status
                FROM borrow_requests
                WHERE id = %s
                FOR UPDATE
                """,
                (request_id,),
            )
            req = cur.fetchone()
            if not req:
                raise HTTPException(status_code=404, detail="找不到該筆借用申請")

            _, target_type, space_id, item_id, qty, b_date, s_time, e_time, cur_status = req
            if cur_status not in allowed_from_statuses:
                raise HTTPException(
                    status_code=400,
                    detail=f"目前申請狀態為「{cur_status}」，無法執行此操作",
                )

            if verify_conflict:
                target_id = space_id if target_type == "space" else item_id
                target = _fetch_target(cur, target_type, target_id, for_update=True)
                _ensure_target_available(target, target_type)
                _check_capacity_or_raise(
                    cur,
                    target=target,
                    target_type=target_type,
                    borrow_date=b_date,
                    start_time=s_time,
                    end_time=e_time,
                    requested_qty=qty,
                    statuses=("approved", "borrowed", "cancel_requested"),
                    exclude_request_id=request_id,
                    conflict_prefix="無法核准：",
                )
                if target_type == "space":
                    _check_course_conflict_or_raise(
                        cur,
                        target=target,
                        borrow_date=b_date,
                        start_time=s_time,
                        end_time=e_time,
                        conflict_prefix="無法核准：",
                    )

            cur.execute(
                """
                UPDATE borrow_requests
                SET status = %s,
                    admin_note = CASE WHEN %s <> '' THEN %s ELSE admin_note END,
                    reviewed_by = %s,
                    reviewed_at = NOW(),
                    updated_at = NOW()
                WHERE id = %s
                RETURNING id, status, admin_note, reviewed_at
                """,
                (new_status, note, note, admin_id, request_id),
            )
            updated = cur.fetchone()

    return {
        "request_id": updated[0],
        "status": updated[1],
        "admin_note": updated[2],
        "reviewed_at": updated[3],
    }


@router.patch("/admin/requests/{request_id}/approve")
def admin_approve_request(
    request_id: int,
    payload: Optional[ReviewActionRequest] = Body(default=None),
    admin_id: int = Depends(require_admin),
):
    result = _review_request_status(
        request_id=request_id,
        admin_id=admin_id,
        new_status="approved",
        allowed_from_statuses=("pending",),
        admin_note=payload.admin_note if payload else "",
        verify_conflict=True,
    )
    return {"message": "借用申請已核准，等待領用", **result}


@router.patch("/admin/requests/{request_id}/reject")
def admin_reject_request(
    request_id: int,
    payload: Optional[ReviewActionRequest] = Body(default=None),
    admin_id: int = Depends(require_admin),
):
    result = _review_request_status(
        request_id=request_id,
        admin_id=admin_id,
        new_status="rejected",
        allowed_from_statuses=("pending",),
        admin_note=payload.admin_note if payload else "",
        verify_conflict=False,
    )
    return {"message": "已駁回借用申請", **result}


@router.patch("/admin/requests/{request_id}/checkout")
def admin_mark_checked_out(
    request_id: int,
    payload: Optional[ReviewActionRequest] = Body(default=None),
    admin_id: int = Depends(require_admin),
):
    result = _review_request_status(
        request_id=request_id,
        admin_id=admin_id,
        new_status="borrowed",
        allowed_from_statuses=("approved",),
        admin_note=payload.admin_note if payload else "",
        verify_conflict=False,
    )
    return {"message": "已註記領用（借出中）", **result}


@router.patch("/admin/requests/{request_id}/return")
def admin_mark_returned(
    request_id: int,
    payload: Optional[ReviewActionRequest] = Body(default=None),
    admin_id: int = Depends(require_admin),
):
    result = _review_request_status(
        request_id=request_id,
        admin_id=admin_id,
        new_status="returned",
        allowed_from_statuses=("borrowed", "approved"),
        admin_note=payload.admin_note if payload else "",
        verify_conflict=False,
    )
    return {"message": "已登記歸還完成", **result}


class BatchReviewRequest(BaseModel):
    request_ids: list[int] = Field(min_length=1, max_length=50)
    admin_note: str = Field(default="", max_length=255)


BATCH_REVIEW_ACTIONS = {
    "approve": ("approved", ("pending",), True, "核准"),
    "reject": ("rejected", ("pending",), False, "駁回"),
    "checkout": ("borrowed", ("approved",), False, "註記領用"),
    "return": ("returned", ("borrowed", "approved"), False, "登記歸還"),
}


@router.post("/admin/request-batches/{action}")
def admin_review_batch(
    action: str,
    payload: BatchReviewRequest,
    admin_id: int = Depends(require_admin),
):
    """同一次申請（多項借用）一次審核。全部成功才會寫入，任一筆失敗整批回復。"""
    if action not in BATCH_REVIEW_ACTIONS:
        raise HTTPException(status_code=404, detail="不支援的批次操作")
    new_status, allowed, verify, label = BATCH_REVIEW_ACTIONS[action]

    ids = sorted(set(payload.request_ids))
    done = []
    with get_connection() as conn:
        with conn.cursor() as cur:
            for rid in ids:
                try:
                    done.append(
                        _review_request_with_cursor(
                            cur, rid, admin_id, new_status, allowed,
                            payload.admin_note, verify,
                        )
                    )
                except HTTPException as exc:
                    raise HTTPException(
                        status_code=exc.status_code,
                        detail=f"申請 #{rid}：{exc.detail}（整批未執行）",
                    )
    return {"message": f"已整批{label}，共 {len(done)} 筆", "count": len(done), "results": done}


@router.patch("/admin/requests/{request_id}/cancel-approve")
def admin_approve_cancel_request(
    request_id: int,
    payload: Optional[ReviewActionRequest] = Body(default=None),
    admin_id: int = Depends(require_admin),
):
    result = _review_request_status(
        request_id=request_id,
        admin_id=admin_id,
        new_status="cancelled",
        allowed_from_statuses=("cancel_requested",),
        admin_note=payload.admin_note if payload else "",
        verify_conflict=False,
    )
    return {"message": "已同意取消借用申請", **result}


@router.patch("/admin/requests/{request_id}/cancel-reject")
def admin_reject_cancel_request(
    request_id: int,
    payload: Optional[ReviewActionRequest] = Body(default=None),
    admin_id: int = Depends(require_admin),
):
    result = _review_request_status(
        request_id=request_id,
        admin_id=admin_id,
        new_status="approved",
        allowed_from_statuses=("cancel_requested",),
        admin_note=payload.admin_note if payload else "",
        verify_conflict=False,
    )
    return {"message": "已拒絕取消申請，維持核准狀態", **result}


@router.post("/admin/spaces", status_code=201)
def admin_create_space(
    data: SpaceCreate,
    admin_id: int = Depends(require_admin),
):
    code = data.code.strip().upper()
    name = data.name.strip()
    if not code or not name:
        raise HTTPException(status_code=400, detail="空間代碼與名稱不可為空")

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO spaces (
                        code, name, building, floor, capacity,
                        space_type, equipment, is_borrowable, status
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                    RETURNING id, code, name, building, floor, capacity,
                              space_type, equipment, is_borrowable, status, created_at
                    """,
                    (
                        code,
                        name,
                        data.building.strip(),
                        data.floor.strip(),
                        data.capacity,
                        data.space_type.strip(),
                        data.equipment.strip(),
                        data.is_borrowable,
                        data.status,
                    ),
                )
                row = cur.fetchone()
    except psycopg.errors.UniqueViolation:
        raise HTTPException(status_code=409, detail="空間代碼已存在")

    return {"message": "空間新增成功", "space": _serialize_space(row)}


@router.patch("/admin/spaces/{space_id}")
def admin_update_space(
    space_id: int,
    data: SpaceUpdate,
    admin_id: int = Depends(require_admin),
):
    _update_record_fields("spaces", space_id, data.model_dump(), "找不到指定的空間")
    return {"message": "空間資料已更新", "space_id": space_id}


@router.post("/admin/items", status_code=201)
def admin_create_item(
    data: ItemCreate,
    admin_id: int = Depends(require_admin),
):
    code = data.code.strip().upper()
    name = data.name.strip()
    if not code or not name:
        raise HTTPException(status_code=400, detail="物品代碼與名稱不可為空")

    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO borrowable_items (
                        code, name, category, total_quantity, location, description, status
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s)
                    RETURNING id, code, name, category, total_quantity,
                              location, description, status, created_at
                    """,
                    (
                        code,
                        name,
                        data.category.strip(),
                        data.total_quantity,
                        data.location.strip(),
                        data.description.strip(),
                        data.status,
                    ),
                )
                row = cur.fetchone()
    except psycopg.errors.UniqueViolation:
        raise HTTPException(status_code=409, detail="物品代碼已存在")

    return {"message": "物品新增成功", "item": _serialize_item(row)}


@router.patch("/admin/items/{item_id}")
def admin_update_item(
    item_id: int,
    data: ItemUpdate,
    admin_id: int = Depends(require_admin),
):
    updates = data.model_dump()
    new_qty = updates.get("total_quantity")
    if new_qty is not None:
        today_tpe = datetime.now(TAIPEI_TZ).date()
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT id FROM borrowable_items WHERE id = %s FOR UPDATE
                    """,
                    (item_id,),
                )
                if not cur.fetchone():
                    raise HTTPException(status_code=404, detail="找不到指定的物品")

                cur.execute(
                    """
                    SELECT COALESCE(MAX(used_qty), 0)
                    FROM (
                        SELECT borrow_date, SUM(quantity) AS used_qty
                        FROM borrow_requests
                        WHERE target_type = 'item'
                          AND item_id = %s
                          AND borrow_date >= %s
                          AND status IN ('approved', 'borrowed', 'cancel_requested')
                        GROUP BY borrow_date
                    ) t
                    """,
                    (item_id, today_tpe),
                )
                max_committed = int(cur.fetchone()[0] or 0)
                if new_qty < max_committed:
                    raise HTTPException(
                        status_code=409,
                        detail=f"無法將總數調降至 {new_qty}：未來或目前仍有最多 {max_committed} 件已核准／借出中",
                    )

    _update_record_fields("borrowable_items", item_id, updates, "找不到指定的物品")
    return {"message": "物品資料已更新", "item_id": item_id}


@router.delete("/admin/items/{item_id}")
def admin_delete_item(
    item_id: int,
    admin_id: int = Depends(require_admin),
):
    try:
        with get_connection() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "DELETE FROM borrowable_items WHERE id = %s RETURNING id",
                    (item_id,),
                )
                if not cur.fetchone():
                    raise HTTPException(status_code=404, detail="找不到指定的物品")
    except psycopg.errors.ForeignKeyViolation:
        raise HTTPException(
            status_code=409,
            detail="此物品已有相關借用紀錄，無法刪除；建議改為停用（inactive）",
        )
    return {"message": "物品刪除成功", "item_id": item_id}


@router.get("/admin/requests/export")
def admin_export_requests_csv(
    status: Optional[str] = Query(default="all"),
    target_type: Optional[str] = Query(default="all"),
    admin_id: int = Depends(require_admin),
):
    rows = admin_list_requests(status=status, target_type=target_type, admin_id=admin_id)
    output = io.StringIO()
    output.write("\ufeff")
    writer = csv.writer(output)
    writer.writerow([
        "申請編號", "類型", "代碼", "名稱", "數量",
        "借用日期", "開始時間", "結束時間", "狀態", "是否逾期",
        "申請人", "學號", "聯絡電話", "借用事由", "管理員備註", "建立時間"
    ])
    for r in rows:
        writer.writerow([
            r["id"], r["target_type"], r["target_code"], r["target_name"], r["quantity"],
            r["borrow_date"], r["start_time"], r["end_time"], r["status"],
            "是" if r.get("is_overdue") else "否",
            r.get("applicant_name") or r.get("applicant_username") or "",
            r.get("applicant_student_id") or "",
            r["contact_phone"], r["purpose"], r["admin_note"] or "", r["created_at"],
        ])
    output.seek(0)
    filename = f"borrow_requests_{datetime.now(TAIPEI_TZ).strftime('%Y%m%d_%H%M')}.csv"
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )