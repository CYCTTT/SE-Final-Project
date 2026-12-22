# 管院空間管理系統

軟體工程期末專題，提供管院空間查詢、空間與物品預約借用，以及教師志願排課等功能。

## 線上展示網址

- 系統首頁：https://se-final-project-uj94-lilac.vercel.app/
- API 文件：https://se-final-project-uj94-lilac.vercel.app/docs

## 資料庫設定

本專案使用 PostgreSQL（託管於 Neon），完整資料表結構與索引定義放置於 `database/schema.sql`。
若需於新環境建立資料庫，請於 PostgreSQL 或 Neon SQL Editor 執行 `database/schema.sql`，並可視需要執行 `seed_spaces.py` 與 `sql/module2_borrow.sql` 匯入預設空間與可借用物品測試資料。

## 組員資料與分工

| 學號 | 姓名 | GitHub Username | 負責工作與分工 |
| --- | --- | --- | --- |
| 113213070 | 吳芳慈 | s113213070-crypto | 管院空間查詢模組、導覽介面 |
| 113213032 | 王奕惟 | wei81014 | 空間與物品預約借用模組 |
| 113213014 | 邱郁傑 | CYCTTT | 志願排課模組、共用帳號機制、三大模組與資料庫整合 |

## 預設測試帳號

| 角色 | 帳號 | 密碼 | 權限說明 |
| --- | --- | --- | --- |
| 管理員 | admin01 | Test123456 | 帳號審核、教室管理、借用審核、排課與衝堂管理 |
| 教師 | teacher01 | Test123456 | 新增／修改／刪除自己的排課需求、空間與物品借用 |
| 學生／一般使用者 | student01 | Test123456 | 空間查詢、空間與物品預約借用 |

## 專案功能

### 1. 管院空間查詢
- 免登入即可查詢管理學院各空間資訊、設備與容納人數。
- 依樓層切換管院平面圖（B1–4F），點擊教室標記檢視詳細資料。
- 支援教室照片縮放／拖曳，以及 **Pannellum 360° 全景瀏覽**。
- 與借用模組整合：可即時查看該空間當日借用／排課時段，並一鍵跳轉至預約頁面。
- 管理員可新增、修改與刪除教室資料，查詢頁面同步更新。

### 2. 空間與物品預約借用
- 以**週為單位**的課表檢視教室或物品的借用與已排課佔用狀況，並支援即時時段衝突檢查。
- 預約空間時可**同時勾選多項借用物品**（簡報筆、投影機、麥克風、延長線、攝影機等），並依庫存控管可借數量。
- 使用者可瀏覽個人借用紀錄、申請取消或追蹤審核進度。
- 管理員支援**單筆／整批審核通過或駁回**（可加註審核意見），並完整記錄**領用借出**與**確認歸還**狀態。

### 3. 志願排課
- 教師可新增、修改與刪除自己的排課需求（支援單次課程與每週固定課程，選擇課程、日期、時段與希望教室），並以清單或週表檢視個人課程。
- 管理員可新增、編輯、刪除所有課程並指派授課教師。
- 管理員**週行事曆支援滑鼠 Drag & Drop 拖曳調整課程日期與時段**，暫存異動後點擊「**儲存變更**」才寫入資料庫。
- 支援**同位教師**與**同一希望教室**的時間衝突（衝堂）檢查清單。

### 4. 共用帳號系統與跨模組整合
- 支援學生及教師註冊，新註冊帳號須經管理員審核（核准／駁回）後方可登入。
- 提供統一登入、登出及 Session 權限控管，三大模組共用同一套帳號與 PostgreSQL（Neon）資料庫。
- 全站整合常駐頂部導覽列與角色專屬功能下拉選單，點擊系統名稱即可返回對應身分首頁。
- **排課與空間借用雙向整合**：排課時會檢查該希望教室是否已被預約借用；借用空間時亦會阻擋與已排定課程重疊的時段。

## 使用技術

- Python
- FastAPI
- HTML / CSS / JavaScript
- PostgreSQL（Neon）
- Vercel
- Git / GitHub

## 環境設定與執行方式

### 1. 複製專案

```bash
git clone https://github.com/CYCTTT/SE-Final-Project.git
cd SE-Final-Project
```

### 2. 建立虛擬環境

```bash
python -m venv .venv
```

Windows PowerShell：

```powershell
.\.venv\Scripts\Activate.ps1
```

### 3. 安裝套件

```bash
pip install -r requirements.txt
```

### 4. 設定環境變數

參考 `.env.example`，在專案根目錄建立自己的 `.env`，並設定資料庫連線資訊及 Session Secret。

請勿將 `.env` 或真實密碼提交至 GitHub。

### 5. 啟動後端伺服器

```bash
uvicorn main:app --reload
```

### 6. 開啟前端

使用 Live Server 開啟 `frontend` 中的 HTML 頁面。

後端預設網址：

- 系統 API：http://127.0.0.1:8000/
- API 文件：http://127.0.0.1:8000/docs

## GitHub Repository

https://github.com/CYCTTT/SE-Final-Project
