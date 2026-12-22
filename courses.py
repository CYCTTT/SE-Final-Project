
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, model_validator
from datetime import date, time
from typing import Optional

from database import get_connection
from accounts import require_teacher, require_admin


router = APIRouter(prefix="/courses", tags=["志願排課"])


def _check_course_borrow_conflict(
    cur,
    preferred_room: Optional[str],
    recurrence_type: str,
    course_date: Optional[date],
    weekday: Optional[int],
    effective_start_date: Optional[date],
    effective_end_date: Optional[date],
    start_time: time,
    end_time: time,
) -> None:
    """檢查排課希望教室是否與空間預約借用時段衝突。"""
    room = (preferred_room or "").strip()
    if not room:
        return

    if recurrence_type == "single":
        cur.execute(
            """
            SELECT br.id, s.code, s.name, br.borrow_date, br.start_time, br.end_time, br.status
            FROM borrow_requests br
            JOIN spaces s ON br.space_id = s.id
            WHERE br.target_type = 'space'
              AND br.status IN ('pending', 'approved', 'borrowed', 'cancel_requested')
              AND (LOWER(TRIM(s.code)) = LOWER(%s) OR LOWER(TRIM(s.name)) = LOWER(%s))
              AND br.borrow_date = %s
              AND br.start_time < %s
              AND br.end_time > %s
            ORDER BY br.borrow_date ASC, br.start_time ASC
            LIMIT 1
            """,
            (room, room, course_date, end_time, start_time),
        )
    else:
        cur.execute(
            """
            SELECT br.id, s.code, s.name, br.borrow_date, br.start_time, br.end_time, br.status
            FROM borrow_requests br
            JOIN spaces s ON br.space_id = s.id
            WHERE br.target_type = 'space'
              AND br.status IN ('pending', 'approved', 'borrowed', 'cancel_requested')
              AND (LOWER(TRIM(s.code)) = LOWER(%s) OR LOWER(TRIM(s.name)) = LOWER(%s))
              AND br.borrow_date BETWEEN %s AND %s
              AND EXTRACT(ISODOW FROM br.borrow_date)::int - 1 = %s
              AND br.start_time < %s
              AND br.end_time > %s
            ORDER BY br.borrow_date ASC, br.start_time ASC
            LIMIT 1
            """,
            (room, room, effective_start_date, effective_end_date, weekday, end_time, start_time),
        )

    conflict = cur.fetchone()
    if conflict:
        _, s_code, s_name, b_date, b_start, b_end, b_status = conflict
        status_label = "已核准借用" if b_status == "approved" else "審核中借用申請"
        raise HTTPException(
            status_code=409,
            detail=(
                f"教室「{s_code} {s_name}」於 {b_date} "
                f"{str(b_start)[:5]}-{str(b_end)[:5]} 已有{status_label}，無法排課"
            ),
        )


def _validate_course_schedule(data) -> None:
    """共用驗證課程時間與單次／每週日期欄位。"""
    if data.start_time >= data.end_time:
        raise HTTPException(
            status_code=400,
            detail="課程結束時間必須晚於開始時間"
        )

    if data.recurrence_type == "single":
        if data.course_date is None:
            raise HTTPException(
                status_code=400,
                detail="單次課程必須設定上課日期"
            )
        if (
            data.weekday is not None
            or data.effective_start_date is not None
            or data.effective_end_date is not None
        ):
            raise HTTPException(
                status_code=400,
                detail="單次課程不需要設定每週日期"
            )
    elif data.recurrence_type == "weekly":
        if (
            data.weekday is None
            or data.effective_start_date is None
            or data.effective_end_date is None
        ):
            raise HTTPException(
                status_code=400,
                detail="每週課程必須設定星期與起訖日期"
            )
        if data.effective_start_date > data.effective_end_date:
            raise HTTPException(
                status_code=400,
                detail="課程開始日期不能晚於結束日期"
            )
        if data.course_date is not None:
            raise HTTPException(
                status_code=400,
                detail="每週課程不需要設定單次日期"
            )
    else:
        raise HTTPException(
            status_code=400,
            detail="課程類型只能是 single 或 weekly"
        )


def _check_teacher_time_conflicts(*args, **kwargs) -> None:
    """教師端：只檢查老師自己的時間重疊，不檢查教室衝堂（志願交給管理員調整）。"""
    kwargs["check_room"] = False
    _check_course_self_conflicts(*args, **kwargs)


def _room_pref_update_args(data) -> tuple:
    """修改課程時，未傳入第 2、3 志願就保留原值。"""
    fields = data.model_fields_set
    return (
        "preferred_room_2" in fields, data.preferred_room_2,
        "preferred_room_3" in fields, data.preferred_room_3,
    )


def _check_course_self_conflicts(
    cur,
    teacher_id: int,
    preferred_room: Optional[str],
    recurrence_type: str,
    course_date: Optional[date],
    weekday: Optional[int],
    effective_start_date: Optional[date],
    effective_end_date: Optional[date],
    start_time: time,
    end_time: time,
    exclude_course_id: Optional[int] = None,
    check_room: bool = True,
) -> None:
    """儲存前阻擋同一老師（及，管理員端的）同一教室的課程衝堂。

    志願排課不是先搶先贏：教師端 check_room=False，教室衝堂留給管理員統一調整。
    """
    exclude_sql = " AND c.id <> %s" if exclude_course_id is not None else ""
    extra_params = (exclude_course_id,) if exclude_course_id is not None else ()

    if recurrence_type == "single":
        date_overlap_sql = """
            (
                (c.recurrence_type = 'single' AND c.course_date = %s)
                OR (
                    c.recurrence_type = 'weekly'
                    AND %s BETWEEN c.effective_start_date AND c.effective_end_date
                    AND EXTRACT(ISODOW FROM %s::date)::int - 1 = c.weekday
                )
            )
        """
        date_params = (course_date, course_date, course_date)
    else:
        date_overlap_sql = """
            (
                (
                    c.recurrence_type = 'weekly'
                    AND c.weekday = %s
                    AND c.effective_start_date <= %s
                    AND c.effective_end_date >= %s
                )
                OR (
                    c.recurrence_type = 'single'
                    AND c.course_date BETWEEN %s AND %s
                    AND EXTRACT(ISODOW FROM c.course_date)::int - 1 = %s
                )
            )
        """
        date_params = (
            weekday, effective_end_date, effective_start_date,
            effective_start_date, effective_end_date, weekday,
        )

    # 1. 檢查同一老師是否衝堂
    cur.execute(
        f"""
        SELECT c.id, c.course_name, c.start_time, c.end_time
        FROM courses c
        WHERE c.teacher_id = %s
          AND c.start_time < %s
          AND c.end_time > %s
          AND {date_overlap_sql}
          {exclude_sql}
        LIMIT 1
        """,
        (teacher_id, end_time, start_time) + date_params + extra_params,
    )
    t_conflict = cur.fetchone()
    if t_conflict:
        _, c_name, c_start, c_end = t_conflict
        raise HTTPException(
            status_code=409,
            detail=f"授課老師此時段已有其他課程「{c_name}」（{str(c_start)[:5]}-{str(c_end)[:5]}），發生衝堂",
        )

    # 2. 檢查同一教室是否衝堂
    room = (preferred_room or "").strip()
    if room and check_room:
        cur.execute(
            f"""
            SELECT c.id, c.course_name, c.start_time, c.end_time, COALESCE(u.full_name, u.username)
            FROM courses c
            JOIN users u ON c.teacher_id = u.id
            WHERE TRIM(COALESCE(c.preferred_room, '')) <> ''
              AND LOWER(TRIM(c.preferred_room)) = LOWER(%s)
              AND c.start_time < %s
              AND c.end_time > %s
              AND {date_overlap_sql}
              {exclude_sql}
            LIMIT 1
            """,
            (room, end_time, start_time) + date_params + extra_params,
        )
        r_conflict = cur.fetchone()
        if r_conflict:
            _, c_name, c_start, c_end, t_name = r_conflict
            raise HTTPException(
                status_code=409,
                detail=(
                    f"教室「{room}」此時段已有 {t_name} 老師的課程"
                    f"「{c_name}」（{str(c_start)[:5]}-{str(c_end)[:5]}），發生衝堂"
                ),
            )


# -------------------------
# 新增課程資料格式
# -------------------------
class CourseCreate(BaseModel):
    course_name: str = Field(min_length=1, max_length=200)

    recurrence_type: str

    # 單次課程使用
    course_date: Optional[date] = None

    # 每週固定課程使用，0=星期一，6=星期日
    weekday: Optional[int] = Field(default=None, ge=0, le=6)
    effective_start_date: Optional[date] = None
    effective_end_date: Optional[date] = None

    start_time: time
    end_time: time

    preferred_room: Optional[str] = Field(default=None, max_length=100)
    # 第 2、3 志願教室（選填）；未傳入時修改課程會保留原值
    preferred_room_2: Optional[str] = Field(default=None, max_length=100)
    preferred_room_3: Optional[str] = Field(default=None, max_length=100)

    @model_validator(mode="after")
    def _normalize_room_preferences(self):
        for name in ("preferred_room", "preferred_room_2", "preferred_room_3"):
            current = getattr(self, name)
            value = (current or "").strip() or None
            if value != current:  # 沒變就不要 setattr，以免未傳入的欄位被視為「已傳入」
                setattr(self, name, value)
        if self.preferred_room_2 and not self.preferred_room:
            raise ValueError("請先填寫第 1 志願教室，再填第 2 志願")
        if self.preferred_room_3 and not self.preferred_room_2:
            raise ValueError("請先填寫第 2 志願教室，再填第 3 志願")
        rooms = [r.lower() for r in (self.preferred_room, self.preferred_room_2, self.preferred_room_3) if r]
        if len(rooms) != len(set(rooms)):
            raise ValueError("各志願教室不可重複")
        return self

# -------------------------
# 管理員新增／修改課程資料格式
# -------------------------
class AdminCourseCreate(BaseModel):
    teacher_id: int

    course_name: str = Field(min_length=1, max_length=200)

    recurrence_type: str

    # 單次課程使用
    course_date: Optional[date] = None

    # 每週固定課程使用，0=星期一，6=星期日
    weekday: Optional[int] = Field(default=None, ge=0, le=6)
    effective_start_date: Optional[date] = None
    effective_end_date: Optional[date] = None

    start_time: time
    end_time: time

    preferred_room: Optional[str] = Field(default=None, max_length=100)
    # 第 2、3 志願教室（選填）；未傳入時修改課程會保留原值
    preferred_room_2: Optional[str] = Field(default=None, max_length=100)
    preferred_room_3: Optional[str] = Field(default=None, max_length=100)

    @model_validator(mode="after")
    def _normalize_room_preferences(self):
        for name in ("preferred_room", "preferred_room_2", "preferred_room_3"):
            current = getattr(self, name)
            value = (current or "").strip() or None
            if value != current:  # 沒變就不要 setattr，以免未傳入的欄位被視為「已傳入」
                setattr(self, name, value)
        if self.preferred_room_2 and not self.preferred_room:
            raise ValueError("請先填寫第 1 志願教室，再填第 2 志願")
        if self.preferred_room_3 and not self.preferred_room_2:
            raise ValueError("請先填寫第 2 志願教室，再填第 3 志願")
        rooms = [r.lower() for r in (self.preferred_room, self.preferred_room_2, self.preferred_room_3) if r]
        if len(rooms) != len(set(rooms)):
            raise ValueError("各志願教室不可重複")
        return self

# -------------------------
# 老師新增課程
# -------------------------
@router.post("/")
def create_course(data: CourseCreate, request: Request):

    # 確認目前登入者是已核准的老師
    user_id = require_teacher(request)

    # 確認時間是否合理
    if data.start_time >= data.end_time:
        raise HTTPException(
            status_code=400,
            detail="課程結束時間必須晚於開始時間"
        )

    # 確認課程類型與日期資料
    if data.recurrence_type == "single":

        if data.course_date is None:
            raise HTTPException(
                status_code=400,
                detail="單次課程必須設定上課日期"
            )

        if (
            data.weekday is not None
            or data.effective_start_date is not None
            or data.effective_end_date is not None
        ):
            raise HTTPException(
                status_code=400,
                detail="單次課程不需要設定每週日期"
            )

    elif data.recurrence_type == "weekly":

        if (
            data.weekday is None
            or data.effective_start_date is None
            or data.effective_end_date is None
        ):
            raise HTTPException(
                status_code=400,
                detail="每週課程必須設定星期與起訖日期"
            )

        if data.effective_start_date > data.effective_end_date:
            raise HTTPException(
                status_code=400,
                detail="課程開始日期不能晚於結束日期"
            )

        if data.course_date is not None:
            raise HTTPException(
                status_code=400,
                detail="每週課程不需要設定單次日期"
            )

    else:
        raise HTTPException(
            status_code=400,
            detail="課程類型只能是 single 或 weekly"
        )

    # 寫入資料庫
    with get_connection() as conn:
        with conn.cursor() as cur:
            _check_teacher_time_conflicts(
                cur,
                user_id,
                data.preferred_room,
                data.recurrence_type,
                data.course_date,
                data.weekday,
                data.effective_start_date,
                data.effective_end_date,
                data.start_time,
                data.end_time,
            )
            _check_course_borrow_conflict(
                cur,
                data.preferred_room,
                data.recurrence_type,
                data.course_date,
                data.weekday,
                data.effective_start_date,
                data.effective_end_date,
                data.start_time,
                data.end_time,
            )
            cur.execute(
                """
                INSERT INTO courses (
                    course_name,
                    teacher_id,
                    recurrence_type,
                    course_date,
                    weekday,
                    effective_start_date,
                    effective_end_date,
                    start_time,
                    end_time,
                    preferred_room,
                    preferred_room_2,
                    preferred_room_3,
                    created_by
                )
                VALUES (
                    %s, %s, %s, %s, %s,
                    %s, %s, %s, %s, %s, %s, %s, %s
                )
                RETURNING id
                """,
                (
                    data.course_name,
                    user_id,
                    data.recurrence_type,
                    data.course_date,
                    data.weekday,
                    data.effective_start_date,
                    data.effective_end_date,
                    data.start_time,
                    data.end_time,
                    data.preferred_room,
                    data.preferred_room_2,
                    data.preferred_room_3,
                    user_id
                )
            )

            course_id = cur.fetchone()[0]

    return {
        "message": "課程新增成功",
        "course_id": course_id
    }

# -------------------------
# 老師查詢自己的課程
# -------------------------
@router.get("/my")
def get_my_courses(request: Request):

    # 確認目前登入者是已核准的老師
    user_id = require_teacher(request)

    # 查詢這位老師自己的課程
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    id,
                    course_name,
                    recurrence_type,
                    course_date,
                    weekday,
                    effective_start_date,
                    effective_end_date,
                    start_time,
                    end_time,
                    preferred_room,
                    preferred_room_2,
                    preferred_room_3
                FROM courses
                WHERE teacher_id = %s
                ORDER BY
                    COALESCE(course_date, effective_start_date),
                    start_time
                """,
                (user_id,)
            )

            rows = cur.fetchall()

    # 整理查詢結果
    courses = []

    for row in rows:
        courses.append({
            "id": row[0],
            "course_name": row[1],
            "recurrence_type": row[2],
            "course_date": row[3],
            "weekday": row[4],
            "effective_start_date": row[5],
            "effective_end_date": row[6],
            "start_time": row[7],
            "end_time": row[8],
            "preferred_room": row[9],
            "preferred_room_2": row[10],
            "preferred_room_3": row[11]
        })

    return {
        "total": len(courses),
        "courses": courses
    }


# -------------------------
# 老師修改自己的課程
# -------------------------
@router.put("/{course_id}")
def update_course(
    course_id: int,
    data: CourseCreate,
    request: Request
):

    # 確認目前登入者是已核准的老師
    user_id = require_teacher(request)

    # 確認時間是否合理
    if data.start_time >= data.end_time:
        raise HTTPException(
            status_code=400,
            detail="課程結束時間必須晚於開始時間"
        )

    # 確認課程類型與日期資料
    if data.recurrence_type == "single":

        if data.course_date is None:
            raise HTTPException(
                status_code=400,
                detail="單次課程必須設定上課日期"
            )

        if (
            data.weekday is not None
            or data.effective_start_date is not None
            or data.effective_end_date is not None
        ):
            raise HTTPException(
                status_code=400,
                detail="單次課程不需要設定每週日期"
            )

    elif data.recurrence_type == "weekly":

        if (
            data.weekday is None
            or data.effective_start_date is None
            or data.effective_end_date is None
        ):
            raise HTTPException(
                status_code=400,
                detail="每週課程必須設定星期與起訖日期"
            )

        if data.effective_start_date > data.effective_end_date:
            raise HTTPException(
                status_code=400,
                detail="課程開始日期不能晚於結束日期"
            )

        if data.course_date is not None:
            raise HTTPException(
                status_code=400,
                detail="每週課程不需要設定單次日期"
            )

    else:
        raise HTTPException(
            status_code=400,
            detail="課程類型只能是 single 或 weekly"
        )

    # 更新資料庫，只允許修改自己的課程
    with get_connection() as conn:
        with conn.cursor() as cur:
            _check_teacher_time_conflicts(
                cur,
                user_id,
                data.preferred_room,
                data.recurrence_type,
                data.course_date,
                data.weekday,
                data.effective_start_date,
                data.effective_end_date,
                data.start_time,
                data.end_time,
                exclude_course_id=course_id,
            )
            _check_course_borrow_conflict(
                cur,
                data.preferred_room,
                data.recurrence_type,
                data.course_date,
                data.weekday,
                data.effective_start_date,
                data.effective_end_date,
                data.start_time,
                data.end_time,
            )
            cur.execute(
                """
                UPDATE courses
                SET
                    course_name = %s,
                    recurrence_type = %s,
                    course_date = %s,
                    weekday = %s,
                    effective_start_date = %s,
                    effective_end_date = %s,
                    start_time = %s,
                    end_time = %s,
                    preferred_room = %s,
                    preferred_room_2 = CASE WHEN %s THEN %s ELSE preferred_room_2 END,
                    preferred_room_3 = CASE WHEN %s THEN %s ELSE preferred_room_3 END,
                    updated_at = NOW()
                WHERE id = %s
                  AND teacher_id = %s
                RETURNING id
                """,
                (
                    data.course_name,
                    data.recurrence_type,
                    data.course_date,
                    data.weekday,
                    data.effective_start_date,
                    data.effective_end_date,
                    data.start_time,
                    data.end_time,
                    data.preferred_room,
                    *_room_pref_update_args(data),
                    course_id,
                    user_id
                )
            )

            result = cur.fetchone()

    if not result:
        raise HTTPException(
            status_code=404,
            detail="找不到課程或沒有修改權限"
        )

    return {
        "message": "課程修改成功",
        "course_id": result[0]
    }


# -------------------------
# 老師刪除自己的課程
# -------------------------
@router.delete("/{course_id}")
def delete_course(course_id: int, request: Request):

    # 確認目前登入者是已核准的老師
    user_id = require_teacher(request)

    # 只允許刪除自己的課程
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                DELETE FROM courses
                WHERE id = %s
                  AND teacher_id = %s
                RETURNING id
                """,
                (course_id, user_id)
            )

            result = cur.fetchone()

    if not result:
        raise HTTPException(
            status_code=404,
            detail="找不到課程或沒有刪除權限"
        )

    return {
        "message": "課程刪除成功",
        "course_id": result[0]
    }


# -------------------------
# 管理員查看所有課程
# -------------------------
@router.get("/admin/all")
def get_all_courses(request: Request):

    # 確認目前登入者是已核准的管理員
    admin_id = require_admin(request)

    # 查詢所有課程及對應老師資料
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    c.id,
                    c.course_name,
                    c.teacher_id,
                    u.username,
                    u.full_name,
                    c.recurrence_type,
                    c.course_date,
                    c.weekday,
                    c.effective_start_date,
                    c.effective_end_date,
                    c.start_time,
                    c.end_time,
                    c.preferred_room,
                    c.preferred_room_2,
                    c.preferred_room_3
                FROM courses c
                JOIN users u ON c.teacher_id = u.id
                ORDER BY
                    u.id,
                    COALESCE(c.course_date, c.effective_start_date),
                    c.start_time
                """
            )

            rows = cur.fetchall()

    courses = []

    for row in rows:
        courses.append({
            "id": row[0],
            "course_name": row[1],
            "teacher_id": row[2],
            "teacher_username": row[3],
            "teacher_name": row[4],
            "recurrence_type": row[5],
            "course_date": row[6],
            "weekday": row[7],
            "effective_start_date": row[8],
            "effective_end_date": row[9],
            "start_time": row[10],
            "end_time": row[11],
            "preferred_room": row[12],
            "preferred_room_2": row[13],
            "preferred_room_3": row[14]
        })

    return {
        "total": len(courses),
        "courses": courses
    }


# -------------------------
# 管理員檢查老師課程衝堂
# -------------------------
@router.get("/admin/conflicts")
def check_course_conflicts(request: Request):

    # 確認目前登入者是已核准的管理員
    admin_id = require_admin(request)

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    u.username,
                    u.full_name,

                    c1.id,
                    c1.course_name,
                    c1.recurrence_type,
                    c1.course_date,
                    c1.weekday,
                    c1.effective_start_date,
                    c1.effective_end_date,
                    c1.start_time,
                    c1.end_time,
                    c1.preferred_room,

                    c2.id,
                    c2.course_name,
                    c2.recurrence_type,
                    c2.course_date,
                    c2.weekday,
                    c2.effective_start_date,
                    c2.effective_end_date,
                    c2.start_time,
                    c2.end_time,
                    c2.preferred_room

                FROM courses c1

                JOIN courses c2
                    ON c1.teacher_id = c2.teacher_id
                    AND c1.id < c2.id

                JOIN users u
                    ON c1.teacher_id = u.id

                WHERE
                    -- 兩堂課的時間有重疊
                    c1.start_time < c2.end_time
                    AND c2.start_time < c1.end_time

                    AND (

                        -- 單次課程與單次課程
                        (
                            c1.recurrence_type = 'single'
                            AND c2.recurrence_type = 'single'
                            AND c1.course_date = c2.course_date
                        )

                        OR

                        -- 每週課程與每週課程
                        (
                            c1.recurrence_type = 'weekly'
                            AND c2.recurrence_type = 'weekly'
                            AND c1.weekday = c2.weekday
                            AND c1.effective_start_date <= c2.effective_end_date
                            AND c2.effective_start_date <= c1.effective_end_date
                        )

                        OR

                        -- 單次課程與每週課程
                        (
                            c1.recurrence_type = 'single'
                            AND c2.recurrence_type = 'weekly'
                            AND c1.course_date
                                BETWEEN c2.effective_start_date
                                AND c2.effective_end_date
                            AND EXTRACT(ISODOW FROM c1.course_date)::int - 1
                                = c2.weekday
                        )

                        OR

                        -- 每週課程與單次課程
                        (
                            c1.recurrence_type = 'weekly'
                            AND c2.recurrence_type = 'single'
                            AND c2.course_date
                                BETWEEN c1.effective_start_date
                                AND c1.effective_end_date
                            AND EXTRACT(ISODOW FROM c2.course_date)::int - 1
                                = c1.weekday
                        )
                    )

                ORDER BY u.username, c1.start_time
                """
            )

            rows = cur.fetchall()

            cur.execute(
                """
                SELECT
                    TRIM(c1.preferred_room) AS room_name,
                    u1.username,
                    u1.full_name,
                    c1.id,
                    c1.course_name,
                    c1.recurrence_type,
                    c1.course_date,
                    c1.weekday,
                    c1.effective_start_date,
                    c1.effective_end_date,
                    c1.start_time,
                    c1.end_time,
                    c1.preferred_room,

                    u2.username,
                    u2.full_name,
                    c2.id,
                    c2.course_name,
                    c2.recurrence_type,
                    c2.course_date,
                    c2.weekday,
                    c2.effective_start_date,
                    c2.effective_end_date,
                    c2.start_time,
                    c2.end_time,
                    c2.preferred_room
                FROM courses c1
                JOIN courses c2
                    ON c1.id < c2.id
                    AND TRIM(COALESCE(c1.preferred_room, '')) <> ''
                    AND LOWER(TRIM(c1.preferred_room)) = LOWER(TRIM(c2.preferred_room))
                JOIN users u1 ON c1.teacher_id = u1.id
                JOIN users u2 ON c2.teacher_id = u2.id
                WHERE
                    c1.start_time < c2.end_time
                    AND c2.start_time < c1.end_time
                    AND (
                        (
                            c1.recurrence_type = 'single'
                            AND c2.recurrence_type = 'single'
                            AND c1.course_date = c2.course_date
                        )
                        OR (
                            c1.recurrence_type = 'weekly'
                            AND c2.recurrence_type = 'weekly'
                            AND c1.weekday = c2.weekday
                            AND c1.effective_start_date <= c2.effective_end_date
                            AND c2.effective_start_date <= c1.effective_end_date
                        )
                        OR (
                            c1.recurrence_type = 'single'
                            AND c2.recurrence_type = 'weekly'
                            AND c1.course_date BETWEEN c2.effective_start_date AND c2.effective_end_date
                            AND EXTRACT(ISODOW FROM c1.course_date)::int - 1 = c2.weekday
                        )
                        OR (
                            c1.recurrence_type = 'weekly'
                            AND c2.recurrence_type = 'single'
                            AND c2.course_date BETWEEN c1.effective_start_date AND c1.effective_end_date
                            AND EXTRACT(ISODOW FROM c2.course_date)::int - 1 = c1.weekday
                        )
                    )
                ORDER BY room_name, c1.start_time
                """
            )
            room_rows = cur.fetchall()

    conflicts = []

    for row in rows:
        conflicts.append({
            "teacher_username": row[0],
            "teacher_name": row[1],

            "course_1": {
                "id": row[2],
                "course_name": row[3],
                "recurrence_type": row[4],
                "course_date": row[5],
                "weekday": row[6],
                "effective_start_date": row[7],
                "effective_end_date": row[8],
                "start_time": row[9],
                "end_time": row[10],
                "preferred_room": row[11]
            },

            "course_2": {
                "id": row[12],
                "course_name": row[13],
                "recurrence_type": row[14],
                "course_date": row[15],
                "weekday": row[16],
                "effective_start_date": row[17],
                "effective_end_date": row[18],
                "start_time": row[19],
                "end_time": row[20],
                "preferred_room": row[21]
            }
        })

    room_conflicts = [
        {
            "room": r[0],
            "course_1": {
                "teacher_username": r[1],
                "teacher_name": r[2],
                "id": r[3],
                "course_name": r[4],
                "recurrence_type": r[5],
                "course_date": r[6],
                "weekday": r[7],
                "effective_start_date": r[8],
                "effective_end_date": r[9],
                "start_time": r[10],
                "end_time": r[11],
                "preferred_room": r[12],
            },
            "course_2": {
                "teacher_username": r[13],
                "teacher_name": r[14],
                "id": r[15],
                "course_name": r[16],
                "recurrence_type": r[17],
                "course_date": r[18],
                "weekday": r[19],
                "effective_start_date": r[20],
                "effective_end_date": r[21],
                "start_time": r[22],
                "end_time": r[23],
                "preferred_room": r[24],
            },
        }
        for r in room_rows
    ]

    return {
        "total": len(conflicts),
        "conflicts": conflicts,
        "room_total": len(room_conflicts),
        "room_conflicts": room_conflicts,
    }
# -------------------------
# 管理員新增課程
# -------------------------
@router.post("/admin/create")
def admin_create_course(data: AdminCourseCreate, request: Request):

    # 確認目前登入者是管理員
    admin_id = require_admin(request)

    # 確認老師帳號存在且已核准
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id
                FROM users
                WHERE id = %s
                  AND role = 'teacher'
                  AND status = 'approved'
                """,
                (data.teacher_id,)
            )

            teacher = cur.fetchone()

    if not teacher:
        raise HTTPException(
            status_code=404,
            detail="找不到老師，或老師帳號尚未核准"
        )

    # 確認課程時間
    if data.start_time >= data.end_time:
        raise HTTPException(
            status_code=400,
            detail="課程結束時間必須晚於開始時間"
        )

    # 確認課程類型與日期資料
    if data.recurrence_type == "single":

        if data.course_date is None:
            raise HTTPException(
                status_code=400,
                detail="單次課程必須設定上課日期"
            )

        if (
            data.weekday is not None
            or data.effective_start_date is not None
            or data.effective_end_date is not None
        ):
            raise HTTPException(
                status_code=400,
                detail="單次課程不需要設定每週日期"
            )

    elif data.recurrence_type == "weekly":

        if (
            data.weekday is None
            or data.effective_start_date is None
            or data.effective_end_date is None
        ):
            raise HTTPException(
                status_code=400,
                detail="每週課程必須設定星期與起訖日期"
            )

        if data.effective_start_date > data.effective_end_date:
            raise HTTPException(
                status_code=400,
                detail="課程開始日期不能晚於結束日期"
            )

        if data.course_date is not None:
            raise HTTPException(
                status_code=400,
                detail="每週課程不需要設定單次日期"
            )

    else:
        raise HTTPException(
            status_code=400,
            detail="課程類型只能是 single 或 weekly"
        )

    # 寫入資料庫
    with get_connection() as conn:
        with conn.cursor() as cur:
            _check_course_self_conflicts(
                cur,
                data.teacher_id,
                data.preferred_room,
                data.recurrence_type,
                data.course_date,
                data.weekday,
                data.effective_start_date,
                data.effective_end_date,
                data.start_time,
                data.end_time,
            )
            _check_course_borrow_conflict(
                cur,
                data.preferred_room,
                data.recurrence_type,
                data.course_date,
                data.weekday,
                data.effective_start_date,
                data.effective_end_date,
                data.start_time,
                data.end_time,
            )
            cur.execute(
                """
                INSERT INTO courses (
                    course_name,
                    teacher_id,
                    recurrence_type,
                    course_date,
                    weekday,
                    effective_start_date,
                    effective_end_date,
                    start_time,
                    end_time,
                    preferred_room,
                    preferred_room_2,
                    preferred_room_3,
                    created_by
                )
                VALUES (
                    %s, %s, %s, %s, %s,
                    %s, %s, %s, %s, %s, %s, %s, %s
                )
                RETURNING id
                """,
                (
                    data.course_name,
                    data.teacher_id,
                    data.recurrence_type,
                    data.course_date,
                    data.weekday,
                    data.effective_start_date,
                    data.effective_end_date,
                    data.start_time,
                    data.end_time,
                    data.preferred_room,
                    data.preferred_room_2,
                    data.preferred_room_3,
                    admin_id
                )
            )

            course_id = cur.fetchone()[0]

    return {
        "message": "管理員新增課程成功",
        "course_id": course_id
    }
# -------------------------
# 管理員修改課程
# -------------------------
@router.put("/admin/{course_id}")
def admin_update_course(
    course_id: int,
    data: AdminCourseCreate,
    request: Request
):

    # 確認目前登入者是管理員
    admin_id = require_admin(request)

    # 確認指定老師存在且已核准
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id
                FROM users
                WHERE id = %s
                  AND role = 'teacher'
                  AND status = 'approved'
                """,
                (data.teacher_id,)
            )
            teacher = cur.fetchone()

    if not teacher:
        raise HTTPException(
            status_code=404,
            detail="找不到老師，或老師帳號尚未核准"
        )

    # 確認課程時間
    if data.start_time >= data.end_time:
        raise HTTPException(
            status_code=400,
            detail="課程結束時間必須晚於開始時間"
        )

    # 確認課程類型與日期資料
    if data.recurrence_type == "single":

        if data.course_date is None:
            raise HTTPException(
                status_code=400,
                detail="單次課程必須設定上課日期"
            )

        if (
            data.weekday is not None
            or data.effective_start_date is not None
            or data.effective_end_date is not None
        ):
            raise HTTPException(
                status_code=400,
                detail="單次課程不需要設定每週日期"
            )

    elif data.recurrence_type == "weekly":

        if (
            data.weekday is None
            or data.effective_start_date is None
            or data.effective_end_date is None
        ):
            raise HTTPException(
                status_code=400,
                detail="每週課程必須設定星期與起訖日期"
            )

        if data.effective_start_date > data.effective_end_date:
            raise HTTPException(
                status_code=400,
                detail="課程開始日期不能晚於結束日期"
            )

        if data.course_date is not None:
            raise HTTPException(
                status_code=400,
                detail="每週課程不需要設定單次日期"
            )

    else:
        raise HTTPException(
            status_code=400,
            detail="課程類型只能是 single 或 weekly"
        )

    # 更新課程資料
    with get_connection() as conn:
        with conn.cursor() as cur:
            _check_course_self_conflicts(
                cur,
                data.teacher_id,
                data.preferred_room,
                data.recurrence_type,
                data.course_date,
                data.weekday,
                data.effective_start_date,
                data.effective_end_date,
                data.start_time,
                data.end_time,
                exclude_course_id=course_id,
            )
            _check_course_borrow_conflict(
                cur,
                data.preferred_room,
                data.recurrence_type,
                data.course_date,
                data.weekday,
                data.effective_start_date,
                data.effective_end_date,
                data.start_time,
                data.end_time,
            )
            cur.execute(
                """
                UPDATE courses
                SET
                    course_name = %s,
                    teacher_id = %s,
                    recurrence_type = %s,
                    course_date = %s,
                    weekday = %s,
                    effective_start_date = %s,
                    effective_end_date = %s,
                    start_time = %s,
                    end_time = %s,
                    preferred_room = %s,
                    preferred_room_2 = CASE WHEN %s THEN %s ELSE preferred_room_2 END,
                    preferred_room_3 = CASE WHEN %s THEN %s ELSE preferred_room_3 END,
                    updated_at = NOW()
                WHERE id = %s
                RETURNING id
                """,
                (
                    data.course_name,
                    data.teacher_id,
                    data.recurrence_type,
                    data.course_date,
                    data.weekday,
                    data.effective_start_date,
                    data.effective_end_date,
                    data.start_time,
                    data.end_time,
                    data.preferred_room,
                    *_room_pref_update_args(data),
                    course_id
                )
            )

            result = cur.fetchone()

    if not result:
        raise HTTPException(
            status_code=404,
            detail="找不到指定課程"
        )

    return {
        "message": "管理員修改課程成功",
        "course_id": result[0]
    }
# -------------------------
# 管理員刪除課程
# -------------------------
@router.delete("/admin/{course_id}")
def admin_delete_course(course_id: int, request: Request):

    # 確認目前登入者是管理員
    admin_id = require_admin(request)

    # 刪除指定課程，不限制授課老師
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                DELETE FROM courses
                WHERE id = %s
                RETURNING id
                """,
                (course_id,)
            )

            result = cur.fetchone()

    if not result:
        raise HTTPException(
            status_code=404,
            detail="找不到指定課程"
        )

    return {
        "message": "管理員刪除課程成功",
        "course_id": result[0]
    }