from database import get_connection

with get_connection() as conn:
    with conn.cursor() as cur:
        cur.execute("""
            ALTER TABLE spaces
            ADD COLUMN IF NOT EXISTS manager VARCHAR(100) NOT NULL DEFAULT '',
            ADD COLUMN IF NOT EXISTS usage_notes TEXT NOT NULL DEFAULT '';
        """)

        cur.execute("""
            SELECT column_name
            FROM information_schema.columns
            WHERE table_name = 'spaces'
            ORDER BY ordinal_position;
        """)

        for row in cur.fetchall():
            print(row[0])

        cur.execute("""
            ALTER TABLE spaces
            ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';
        """)
print("空間資料表欄位檢查完成")