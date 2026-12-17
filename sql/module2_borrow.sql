-- =========================================================
-- 模組二：空間與物品預約借用 — Neon PostgreSQL 建表 SQL
-- 注意：本檔案不會修改或刪除既有的 users 資料表
-- =========================================================

-- 1. 管院空間資料表（若模組一尚未建立則建立；不覆蓋既有表）
CREATE TABLE IF NOT EXISTS spaces (
    id SERIAL PRIMARY KEY,
    code VARCHAR(30) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    building VARCHAR(50) NOT NULL DEFAULT '管理學院一號館',
    floor VARCHAR(20) NOT NULL DEFAULT '1F',
    capacity INTEGER NOT NULL CHECK (capacity > 0),
    space_type VARCHAR(50) NOT NULL DEFAULT '研討室',
    equipment TEXT NOT NULL DEFAULT '',
    is_borrowable BOOLEAN NOT NULL DEFAULT TRUE,
    status VARCHAR(20) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'maintenance', 'inactive')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. 可借用物品資料表
CREATE TABLE IF NOT EXISTS borrowable_items (
    id SERIAL PRIMARY KEY,
    code VARCHAR(30) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    category VARCHAR(50) NOT NULL DEFAULT '視聽設備',
    total_quantity INTEGER NOT NULL CHECK (total_quantity > 0),
    location VARCHAR(100) NOT NULL DEFAULT '管院院辦櫃台',
    description TEXT NOT NULL DEFAULT '',
    status VARCHAR(20) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'maintenance', 'inactive')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. 空間與物品預約借用申請表
CREATE TABLE IF NOT EXISTS borrow_requests (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_type VARCHAR(20) NOT NULL
        CHECK (target_type IN ('space', 'item')),
    space_id INTEGER REFERENCES spaces(id) ON DELETE RESTRICT,
    item_id INTEGER REFERENCES borrowable_items(id) ON DELETE RESTRICT,
    quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
    borrow_date DATE NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    purpose VARCHAR(255) NOT NULL,
    contact_phone VARCHAR(30) NOT NULL DEFAULT '',
    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'borrowed', 'cancel_requested', 'rejected', 'cancelled', 'returned')),
    admin_note TEXT NOT NULL DEFAULT '',
    reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_borrow_time_range CHECK (end_time > start_time),
    CONSTRAINT chk_borrow_target_ref CHECK (
        (target_type = 'space' AND space_id IS NOT NULL AND item_id IS NULL AND quantity = 1)
        OR
        (target_type = 'item' AND item_id IS NOT NULL AND space_id IS NULL)
    )
);

-- 常用查詢與衝突檢查索引
CREATE INDEX IF NOT EXISTS idx_borrow_requests_user_id
    ON borrow_requests (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_borrow_requests_space_slot
    ON borrow_requests (space_id, borrow_date, status)
    WHERE target_type = 'space';

CREATE INDEX IF NOT EXISTS idx_borrow_requests_item_slot
    ON borrow_requests (item_id, borrow_date, status)
    WHERE target_type = 'item';

-- =========================================================
-- 預設測試資料（可重複執行，不重複寫入）
-- =========================================================
INSERT INTO spaces (code, name, building, floor, capacity, space_type, equipment, is_borrowable, status)
VALUES
    ('CM-101', '管一 101 研討室', '管理學院一號館', '1F', 12, '研討室', '白板、65吋電視、HDMI線', TRUE, 'active'),
    ('CM-102', '管一 102 小組討論室', '管理學院一號館', '1F', 8, '研討室', '白板、螢幕投影設備', TRUE, 'active'),
    ('CM-203', '管一 203 個案教室', '管理學院一號館', '2F', 45, '個案教室', '雙投影機、無線麥克風、講桌電腦', TRUE, 'active'),
    ('CM-305', '管二 305 電腦教室', '管理學院二號館', '3F', 50, '電腦教室', '50台PC、廣播教學系統、投影機', TRUE, 'active'),
    ('CM-401', '管一 401 會議室', '管理學院一號館', '4F', 20, '會議室', '視訊會議攝影機、會議麥克風、投影幕', TRUE, 'active')
ON CONFLICT (code) DO NOTHING;

INSERT INTO borrowable_items (code, name, category, total_quantity, location, description, status)
VALUES
    ('ITEM-PTR-01', '羅技無線簡報筆', '簡報設備', 6, '管院院辦櫃台', '含USB接收器與雷射筆功能，請於歸還時確認接收器完整。', 'active'),
    ('ITEM-PRJ-01', '可攜式高流明投影機', '視聽設備', 2, '管院院辦櫃台', '附電源線與HDMI線，適合小型會議室臨時投影。', 'active'),
    ('ITEM-MIC-01', '無線手持麥克風組', '音響設備', 3, '管院地下室器材室', '一對二無線麥克風接收器，附3號電池兩顆。', 'active'),
    ('ITEM-EXT-01', '10公尺動力延長線', '電源配件', 5, '管院院辦櫃台', '多孔防過載延長線，活動與擺攤適用。', 'active'),
    ('ITEM-CAM-01', '視訊會議廣角攝影機', '視聽設備', 2, '管院院辦櫃台', 'USB隨插即用，支援Zoom/Teams線上會議。', 'active')
ON CONFLICT (code) DO NOTHING;
