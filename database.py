
import os
import psycopg
from dotenv import load_dotenv

# 讀取 .env
load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL")


def get_connection():
    if not DATABASE_URL:
        raise ValueError("找不到 DATABASE_URL，請檢查 .env")

    return psycopg.connect(DATABASE_URL)


def test_database():
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT current_database();")
            database_name = cur.fetchone()[0]

            cur.execute("""
                SELECT EXISTS (
                    SELECT 1
                    FROM information_schema.tables
                    WHERE table_name = 'users'
                );
            """)
            users_exists = cur.fetchone()[0]

    return {
        "database": database_name,
        "users_table_exists": users_exists
    }
