# 管院空間管理系統

軟體工程期末專題，提供管院空間查詢、空間與物品預約借用，以及教師志願排課等功能。

## 線上展示網址

- 系統首頁：https://se-final-project-uj94-lilac.vercel.app/
- API 文件：https://se-final-project-uj94-lilac.vercel.app/docs

## 資料庫設定

本專案使用 PostgreSQL（託管於 Neon），資料表結構與初始化 SQL 檔放置於 `database/schema.sql`。
若需於新環境建立資料庫，請於 PostgreSQL 或 Neon SQL Editor 執行 `database/schema.sql` 即可。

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
- 查詢管理學院各空間資訊。
- 瀏覽教室基本資料及相關設備。
- 查看空間位置與平面圖。

### 2. 空間與物品預約借用
- 使用者可提出空間或物品借用申請。
- 管理員可審核借用申請。
- 管理借用、取消及歸還流程。
- 查詢借用紀錄。

### 3. 志願排課
- 教師可新增、修改及刪除自己的排課需求。
- 教師可選擇課程、日期、時間及希望使用的教室。
- 管理員可管理教師排課需求及檢視課程衝突。

### 4. 共用帳號系統
- 支援學生及教師註冊。
- 新註冊帳號須經管理員審核。
- 管理員可核准或拒絕帳號申請。
- 提供統一登入及登出功能。
- 三個模組共用帳號資訊。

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
