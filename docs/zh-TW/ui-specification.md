# 聊天機器人 UI 規格
**🌐 Language:** [日本語](../ui-specification.md) | [English](../en/ui-specification.md) | [한국어](../ko/ui-specification.md) | [简体中文](../zh-CN/ui-specification.md) | **繁體中文** | [Français](../fr/ui-specification.md) | [Deutsch](../de/ui-specification.md) | [Español](../es/ui-specification.md)
**建立日期**: 2026-03-26  
**對象**: 開發人員、維運人員  
**應用程式**: Permission-aware RAG Chatbot
---
## 概述
本文件說明 RAG 聊天機器人各 UI 元素的規格，以及與後端的整合方式。
---
## 1. 側邊欄：使用者資訊區段
### 顯示內容
| 項目 | 資料來源 | 說明 |
|------|------------|------|
| 使用者名稱 | Cognito JWT | 登入時使用的電子郵件地址 |
| 角色 | Cognito JWT | `admin` 或 `user` |
### 存取權限顯示
| 項目 | 資料來源 | 說明 |
|------|------------|------|
| 目錄 | `/api/fsx/directories` | 依 SID 判定的可存取目錄 |
| 讀取 | 同上 | 存在 SID 資料時顯示 `✅` |
| 寫入 | 同上 | 僅在持有 Domain Admins SID 時顯示 `✅` |
### 可存取目錄的運作方式
Introduction Message 會顯示 3 種目錄資訊。
| 項目 | 圖示 | 資料來源 | 說明 |
|------|---------|------------|------|
| FSx 可存取目錄 | 📁 | DynamoDB SID → SID_DIRECTORY_MAP | 在 Amazon FSx for NetApp ONTAP 上，可在檔案層級存取的目錄 |
| RAG 可搜尋目錄 | 🔍 | 比對 S3 `.metadata.json` 的 SID | KB 搜尋時 SID 相符的文件所在目錄 |
| Embedding 對象目錄 | 📚 | S3 儲存貯體內所有 `.metadata.json` | 已在 KB 建立索引的所有目錄 |
#### 依使用者的顯示範例
| 使用者 | FSx 存取 | RAG 搜尋 | Embedding 對象 |
|---------|-----------|---------|-------------|
| admin@example.com | `public/`, `confidential/`, `restricted/` | `public/`, `confidential/`, `restricted/` | `public/`, `confidential/`, `restricted/`（顯示） |
| user@example.com | `public/` | `public/` | 不顯示（基於安全考量，隱藏無法存取的目錄的存在） |
一般使用者不會看到 Embedding 對象目錄（避免讓使用者得知無法存取的目錄的存在）。只有像管理員這樣，RAG 可搜尋目錄與 Embedding 對象目錄相同時，才會顯示 📚 Embedding 對象目錄。
#### 資料取得流程
```
/api/fsx/directories?username={email}
  ↓
1. DynamoDB user-access → 取得使用者 SID
  ↓
2. FSx 目錄: 以 SID → SID_DIRECTORY_MAP 計算
  ↓
3. RAG/Embedding 目錄: 掃描 S3 儲存貯體的 .metadata.json
   - 將各檔案的 allowed_group_sids 與使用者 SID 比對
   - 相符 → 可進行 RAG 存取
   - 全部目錄 → Embedding 對象
  ↓
4. 回傳 3 種目錄資訊
```
#### SID 與目錄的對應
| SID | 名稱 | 可存取目錄 |
|-----|------|----------------------|
| `S-1-1-0` | Everyone | `public/` |
| `S-1-5-21-...-512` | Domain Admins | `confidential/`, `restricted/` |
| `S-1-5-21-...-1100` | Engineering | `restricted/` |
#### 依使用者的顯示範例
| 使用者 | 持有的 SID | 顯示的目錄 |
|---------|--------|---------------------|
| admin@example.com | Everyone + Domain Admins | `public/`, `confidential/`, `restricted/` |
| user@example.com | 僅 Everyone | `public/` |
#### 環境類型顯示
| directoryType | 顯示 | 條件 |
|--------------|------|------|
| `sid-based` | 🔐 依 SID 的存取權限 | 已從 DynamoDB 的 SID 資料正常取得 |
| `actual` | 🟢 FSx for ONTAP 正式環境 | 直接從 FSx API 取得（未來支援） |
| `fallback` | ⚠ 模擬環境 | DynamoDB 發生錯誤時 |
| `no-table` | ⚠ 模擬環境 | 未設定 USER_ACCESS_TABLE_NAME |
### 新增目錄的步驟
1. 將文件與 `.metadata.json` 上傳至 S3
2. 在 `.metadata.json` 的 `allowed_group_sids` 設定適當的 SID
3. 同步 Bedrock KB 資料來源
4. 在 `/api/fsx/directories` 的 `SID_DIRECTORY_MAP` 新增對應
```typescript
// docker/nextjs/src/app/api/fsx/directories/route.ts
const SID_DIRECTORY_MAP: Record<string, string[]> = {
  'S-1-1-0': ['public/'],
  'S-1-5-21-...-512': ['confidential/', 'restricted/'],
  'S-1-5-21-...-1100': ['restricted/'],
  // 新增目錄:
  'S-1-5-21-...-1200': ['engineering-docs/'],
};
```
---
## 2. 側邊欄：Bedrock 區域區段
### 顯示內容
| 項目 | 資料來源 | 說明 |
|------|------------|------|
| 區域名稱 | `RegionConfigManager` | 所選區域的日文名稱 |
| 區域 ID | `regionStore` | `ap-northeast-1` 等 |
| 模型數 | `/api/bedrock/region-info` | 所選區域可用的模型數 |
### 區域變更流程
```
使用者選擇區域
  ↓
RegionSelector → /api/bedrock/change-region (POST)
  ↓
更新 Cookie bedrock_region
  ↓
重新載入頁面
  ↓
/api/bedrock/region-info → 取得新區域的模型清單
  ↓
/api/bedrock/models → 更新模型選擇器
```
### 模型清單的取得來源
模型清單、各模型的呼叫方式（區域內的隨需（on-demand）或推論設定檔）以及是否可用，會在呼叫 `/api/bedrock/region-info` 時，由該區域的 Bedrock API（`ListFoundationModels`、`ListInferenceProfiles`、`GetFoundationModelAvailability`）求得，並快取 1 小時（`docker/nextjs/src/lib/model-catalog`）。模型數只針對顯示中的區域計算。沒有需要手動更新的表格或數量。
- 清單只列出 ACTIVE 的模型，並依新到舊排序（`modelLifecycle.startOfLifeTime`）
- 尚未完成使用申請的模型顯示為「需要申請」，無法選取
- 以 `global` 推論設定檔呼叫的模型會加上 `global` 標記。可能會在日本以外的區域處理
---
## 3. AI 模型選擇區段
### 取得模型清單
```
/api/bedrock/models (GET)
  ↓
ListFoundationModels API (byOutputModality=TEXT)
  ↓
以 provider-patterns.ts 自動偵測提供者
  ↓
回傳全部模型（包含 Unknown 提供者）
```
### 支援的提供者（13 家）
amazon, anthropic, cohere, deepseek, google, minimax, mistral, moonshot, nvidia, openai, qwen, twelvelabs, zai
### 選擇模型時的處理
在 KB Retrieve API 中，Converse API 的呼叫方式會依所選的模型 ID 而改變。
| 模型 ID 模式 | 處理 |
|----------------|------|
| `apac.xxx` / `us.xxx` / `eu.xxx` | 直接作為 inference profile 使用 |
| `anthropic.xxx` | 以 on-demand 直接呼叫 |
| `google.xxx`, `qwen.xxx`, `deepseek.xxx` 等 | 以 on-demand 直接呼叫 |
| `amazon.nova-2-lite-v1:0` 等（無前綴） | 後備至 Claude Haiku |
| Legacy 模型 | 自動後備（Nova 2 Lite → Claude Haiku） |
### 後備鏈
```
選擇的模型 → (失敗) → jp.amazon.nova-2-lite-v1:0 → (失敗) → anthropic.claude-haiku-4-5-20251001-v1:0
```
發生 Legacy 模型錯誤、無法 on-demand 的錯誤或 ValidationException 時，會自動嘗試下一個模型。
---
## 4. 聊天區域：Introduction Message
### 顯示內容
登入後自動產生的初始訊息。
| 區段 | 內容 |
|-----------|------|
| 問候 | 包含使用者名稱的歡迎訊息 |
| 存取權限 | 使用者名稱、角色、可存取目錄 |
| 環境類型 | 依 SID / FSx 正式 / 模擬 |
| 權限詳細 | 讀取 / 寫入 / 執行 的可否 |
| 可用功能 | 文件搜尋與問答、依權限的存取控制 |
### 多語言支援
支援 8 種語言（ja, en, de, es, fr, ko, zh-CN, zh-TW）。翻譯鍵定義於 `docker/nextjs/src/messages/{locale}.json` 的 `introduction` 區段。
---
## 5. 聊天區域：RAG 搜尋流程
### 兩階段方式（Retrieve + Converse）
```
使用者提問
  ↓
/api/bedrock/kb/retrieve (POST)
  ↓
Step 1: DynamoDB user-access → 取得使用者 SID
  ↓
Step 2: Bedrock KB Retrieve API → 向量搜尋（附中繼資料）
  ↓
Step 3: SID 篩選
  - 將文件的 allowed_group_sids 與使用者 SID 比對
  - 相符 → ALLOW，不符 → DENY
  ↓
Step 4: Converse API → 僅以允許的文件產生回答
  ↓
回傳 回答 + Citation + filterLog
```
### 不使用 RetrieveAndGenerate API 的原因
RetrieveAndGenerate API 不會在 citation 的 `metadata` 欄位中包含 `.metadata.json` 的 `allowed_group_sids`。Retrieve API 會正確回傳中繼資料，因此採用兩階段方式。
### 前端的後備
KB Retrieve API 回傳 500 錯誤時，前端會後備至一般的 Bedrock Chat API（`/api/bedrock/chat`）。此時回傳的是不參照 KB 文件的一般 AI 回答。
---
## 6. API 清單
| 端點 | 方法 | 說明 |
|--------------|---------|------|
| `/api/bedrock/kb/retrieve` | POST | RAG 搜尋 + SID 篩選 + 產生回答 |
| `/api/bedrock/chat` | POST | 一般聊天（不使用 KB，後備用） |
| `/api/bedrock/models` | GET | 可用模型清單 |
| `/api/bedrock/region-info` | GET | 區域資訊 + 模型數 |
| `/api/bedrock/change-region` | POST | 變更區域（更新 Cookie） |
| `/api/fsx/directories` | GET | 使用者可存取的目錄（依 SID） |
| `/api/auth/signin` | POST | Cognito 驗證 |
| `/api/auth/session` | GET | 工作階段資訊 |
| `/api/auth/signout` | POST | 登出 |
| `/api/health` | GET | 健全狀態檢查 |
---
## 7. 環境變數
設定於 Lambda 函數的環境變數。
| 變數名稱 | 說明 | 範例 |
|--------|------|-----|
| `DATA_BUCKET_NAME` | KB 資料來源 S3 儲存貯體名稱 | `perm-rag-demo-demo-kb-data-${ACCOUNT_ID}` |
| `BEDROCK_KB_ID` | Knowledge Base ID | `3ZZMK6YA0Q` |
| `BEDROCK_REGION` | Bedrock 區域 | `ap-northeast-1` |
| `USER_ACCESS_TABLE_NAME` | DynamoDB user-access 資料表名稱 | `perm-rag-demo-demo-user-access` |
| `COGNITO_USER_POOL_ID` | Cognito User Pool ID | `ap-northeast-1_xxxxx` |
| `COGNITO_CLIENT_ID` | Cognito Client ID | `xxxxx` |
| `ENABLE_PERMISSION_CHECK` | 啟用權限檢查 | `true` |
---
## 8. 疑難排解
### 聊天未回傳文件資訊
| 症狀 | 原因 | 處理 |
|------|------|------|
| 所有使用者都沒有回傳資訊 | KB 未同步，或未設定 BEDROCK_KB_ID | 執行 `sync-kb-datasource.sh`，確認環境變數 |
| 即使是 admin 也沒有回傳機密資訊 | 未登錄 SID 資料 | 執行 `setup-user-access.sh` |
| 有回答但沒有 Citation | 使用了後備的 Chat API | 在 Lambda 日誌確認 500 錯誤 |
| 「找不到有存取權限的文件」 | 沒有 SID 相符 | 確認 DynamoDB 的 SID 資料與中繼資料的 SID |
### 選擇模型時發生 500 錯誤
| 症狀 | 原因 | 處理 |
|------|------|------|
| 特定模型發生 500 | Legacy 模型，或無法 on-demand | 已由自動後備處理 |
| 所有模型都發生 500 | Lambda 逾時 | 將 Lambda 逾時設為 30 秒以上 |
### 目錄顯示為「❓ 不明環境」
| 症狀 | 原因 | 處理 |
|------|------|------|
| 顯示不明環境 | `directoryType` 為未支援的值 | 確認 `page.tsx` 的 switch 分支 |
| 目錄為空 | 未登錄 SID 資料 | 執行 `setup-user-access.sh` |
---
## 8. KB/Agent 模式切換
### 概述
在標頭配置 KB/Agent 模式切換開關，可順暢地切換兩種模式。
```
┌─────────────────────────────────────────────────────────┐
│ ≡  RAG System  [📚 KB] [🤖 Agent]  ➕  Nova Pro  🇯🇵  │
│                                                         │
│    📚 Knowledge Base  ← 隨模式動態變化                  │
│    🤖 Agent                                             │
└─────────────────────────────────────────────────────────┘
```
### 模式切換的運作方式
| 項目 | 說明 |
|------|------|
| 開關位置 | 標頭標題的右側 |
| 狀態管理 | `useState` + URL 參數（`?mode=agent`） |
| 持久化 | 以 URL 參數持久化（可加入書籤） |
| 預設 | KB 模式（沒有 `?mode` 參數） |
### 各模式的行為
| 功能 | KB 模式 | Agent 模式 |
|------|---------|------------|
| 側邊欄 | KBModeSidebar（內嵌） | AgentModeSidebar（元件） |
| 模型清單 | `/api/bedrock/region-info`（全部模型） | `/api/bedrock/agent-models`（僅支援 Agent 的模型） |
| 模型取得方式 | 靜態設定 + API | Bedrock `ListFoundationModels` API（`ON_DEMAND` + `TEXT` 篩選） |
| 聊天 API | `/api/bedrock/kb/retrieve` | `/api/bedrock/kb/retrieve`（附 `agentMode=true` 旗標） |
| SID 篩選 | ✅ 有 | ✅ 有（混合方式） |
| 標頭徽章 | 📚 Knowledge Base（藍） | 🤖 Agent（紫） |
| 運作模式顯示 | 📚 Knowledge Base | 🤖 Agent |
### Agent 模式的混合方式
Agent 模式為了實現 Permission-aware 的 RAG，採用混合方式。
```
使用者提問
  │
  ▼
KB Retrieve API（向量搜尋）
  │
  ▼
SID 篩選（與 KB 模式相同的管線）
  │ 使用者 SID ∩ 文件 SID → 允許/拒絕
  ▼
僅以允許的文件作為脈絡
  │
  ▼
Converse API（附 Agent 用系統提示詞）
  │ 「以 AI Agent 的身分，運用多階段推論與文件搜尋來回答」
  ▼
顯示 回答 + Citation
```
採用混合方式的理由如下。
- Bedrock Agent 的 InvokeAgent API 在應用程式端沒有進行 SID 篩選的空間
- KB Retrieve API 會回傳中繼資料（`allowed_group_sids`），因此可以進行 SID 篩選
- 可以直接重複使用既有的 SID 篩選管線
### 動態取得支援 Agent 的模型
支援 Agent 的模型不寫死，而是從 Bedrock API 動態取得。
```
/api/bedrock/agent-models?region=ap-northeast-1
  │
  ▼
BedrockClient.ListFoundationModels({
  byOutputModality: 'TEXT',
  byInferenceType: 'ON_DEMAND',
})
  │
  ▼
篩選:
  - TEXT 輸入 + TEXT 輸出
  - 支援 ON_DEMAND 推論
  - 排除 Embedding 模型
  │
  ▼
支援 Agent 的模型清單（無需維護）
```
### AgentModeSidebar 的組成
工作流選擇已整合到中央的卡片格線，因此已從側邊欄移除。側邊欄由 Agent 資訊顯示，以及可摺疊的系統管理區段組成。
```
┌─────────────────────────┐
│ 工作流資訊               │
│  [選擇 Agent ▼]         │
│  Agent ID: 1YZW9MRRSA   │
│  Agent 名稱: presentation..│
│  狀態: ✅ PREPARED       │
│  說明: 根據公司內部資料..│
│  [🚀 新建] [🗑 刪除]    │
├─────────────────────────┤
│ ▶ ⚙ 系統管理           │  ← CollapsiblePanel（預設摺疊）
│   區域設定               │
│   AI 模型選擇            │
│   功能                   │
│   聊天歷史               │
└─────────────────────────┘
```
![Agent 模式側邊欄](../screenshots/agent-mode-sidebar.png)
### 工作流選擇
工作流選擇已整合到中央的卡片格線（參閱第 9 節）。點擊卡片時，會自動搜尋或動態建立對應類別的 Bedrock Agent，並將提示詞自動設定到聊天輸入欄（`agent-workflow-selected` 自訂事件）。
### Agent 呼叫流程（正式實作）
```
使用者提問 or 選擇工作流
  │
  ▼
InvokeAgent API（Bedrock Agent Runtime）
  │ Agent ID + Alias ID + Session ID
  │ 串流回應
  ▼
Agent 多階段推論
  ├── KB 搜尋（Agent 內部）
  ├── Action Group 呼叫（已設定時）
  └── 產生回答
  │
  ▼
成功 → Agent 回應 + Citation（從 trace 擷取）
  │
  ▼ 失敗時的後備
KB Retrieve API → SID 篩選 → Converse API
  │ （混合方式，保證 Permission-aware）
  ▼
顯示 回答 + Citation
```
### 相關檔案
| 檔案 | 角色 |
|---------|------|
| `docker/nextjs/src/app/[locale]/genai/page.tsx` | 模式切換開關、依條件轉譯側邊欄 |
| `docker/nextjs/src/components/bedrock/AgentModeSidebar.tsx` | Agent 模式側邊欄 |
| `docker/nextjs/src/components/bedrock/AgentInfoSection.tsx` | Agent 選擇與資訊顯示 |
| `docker/nextjs/src/components/bedrock/ModelSelector.tsx` | 模型選擇（以 `mode` 屬性切換 KB/Agent） |
| `docker/nextjs/src/app/api/bedrock/agent-models/route.ts` | 支援 Agent 的模型 API（動態取得） |
| `docker/nextjs/src/app/api/bedrock/agent/route.ts` | Agent API（invoke, create, delete, list） |
| `docker/nextjs/src/hooks/useAgentMode.ts` | 模式切換邏輯 |
| `docker/nextjs/src/hooks/useAgentsList.ts` | 取得 Agent 清單 |
| `docker/nextjs/src/store/useAgentStore.ts` | Agent 狀態管理（Zustand） |
---
## 9. 以卡片為基礎的任務導向 UI
### 概述
在聊天區域的初始狀態（不存在使用者訊息時）顯示卡片格線的功能。KB 模式提供依目的分類的卡片（文件搜尋、摘要建立等）14 張，以及以卡片清單上方的「產業」選單切換的產業別卡片（21 個產業 × 3 張，`INDUSTRY_CARDS`）；Agent 模式提供工作流卡片（財務分析、專案管理、簡報製作等）14 張，使用者只需點擊一下即可輸入提示詞。
![KB 模式卡片格線](../screenshots/kb-mode-cards-full.png)
選擇產業後，卡片會切換為該產業的 3 張（尋找、草擬、確認）。下列圖片是在本機開發伺服器（`next dev`）上模擬驗證後擷取的，並非已部署的環境，可存取的目錄顯示為 0 筆。
![產業選單（通用）](../screenshots/industry-selector-general-ja.png)
![產業別卡片（法務，日文）](../screenshots/industry-cards-legal-ja.png)
![產業別卡片（製造，英文）](../screenshots/industry-cards-manufacturing-en.png)
下列畫面是在已部署的環境（ap-northeast-1、2026-11-14）中，使用以 `demo-data/scripts/load-industry-pack.sh` 載入的法務資料包擷取的。法務部的示範使用者從「契約條款擷取」卡片詢問 NDA 範本時，僅限法務部與 Domain Admins 的 `nda-template-standard.md` 會附上「受限」徽章被引用。
![產業別卡片（法務，已部署的環境）](../screenshots/industry-live-legal-cards-ja.png)
![法務部使用者的回答與引用](../screenshots/industry-live-legal-allowed-ja.png)
同一個問題由開發部的示範使用者提出時，引用只剩下對所有人公開的 `contract-review-guidelines.md`，回答是找不到 NDA 範本。
![開發部使用者的回答與引用](../screenshots/industry-live-legal-denied-ja.png)
```
┌─────────────────────────────────────────────────────────────┐
│ ≡  RAG System  [📚 KB] [🤖 Agent]  ➕  Nova Pro  🇯🇵      │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  ┌─ InfoBanner ──────────────────────────────────────────┐  │
│  │ admin@example.com | admin | 📁 3 個目錄  ▼            │  │
│  └───────────────────────────────────────────────────────┘  │
│                                                             │
│  [全部] [搜尋] [摘要] [學習] [分析]  ← CategoryFilter       │
│                                                             │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐                    │
│  │ 🔍       │ │ 📝       │ │ 📚       │                    │
│  │ 文件搜尋  │ │ 建立摘要  │ │ 學習題目  │  ← TaskCard     │
│  │ 關鍵字    │ │ 摘要文件  │ │ 建立題目  │                    │
│  └──────────┘ └──────────┘ └──────────┘                    │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐                    │
│  │ ⚖       │ │ 🏷       │ │ 📊       │                    │
│  │ 比較分析  │ │ 關鍵字    │ │ 報告      │                    │
│  │ 比較文件  │ │ 搜尋     │ │ 摘要      │                    │
│  └──────────┘ └──────────┘ └──────────┘                    │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```
### 元件組成
| 元件 | 檔案路徑 | 角色 |
|--------------|------------|------|
| CardGrid | `docker/nextjs/src/components/cards/CardGrid.tsx` | 主容器。整合 InfoBanner、CategoryFilter、TaskCard，負責依模式顯示卡片、篩選、依收藏排序 |
| TaskCard | `docker/nextjs/src/components/cards/TaskCard.tsx` | 個別卡片元件（KB/Agent 共用）。顯示圖示、標題、說明文字、收藏切換 |
| InfoBanner | `docker/nextjs/src/components/cards/InfoBanner.tsx` | 權限資訊橫幅。將既有 Introduction Text 的資訊精簡地摺疊/展開顯示 |
| CategoryFilter | `docker/nextjs/src/components/cards/CategoryFilter.tsx` | 類別篩選標籤。以各模式的類別縮小卡片範圍 |
#### 元件階層
```
CardGrid
├── InfoBanner          # 權限資訊橫幅（摺疊/展開）
├── CategoryFilter      # 類別篩選標籤
└── TaskCard × N        # 個別卡片（格線顯示）
    └── 收藏按鈕         # ★/☆ 切換
```
#### CardGrid Props
```typescript
interface CardGridProps {
  mode: 'kb' | 'agent';
  locale: string;
  onCardClick: (promptTemplate: string, label: string) => void;
  username: string;
  role: string;
  userDirectories: any | null;
}
```
#### TaskCard Props
```typescript
interface TaskCardProps {
  card: CardData;
  isFavorite: boolean;
  onFavoriteToggle: (cardId: string) => void;
  onClick: (promptTemplate: string, label: string) => void;
  locale: string;
}
```
### 卡片資料
卡片資料集中於 `docker/nextjs/src/constants/card-constants.ts` 管理。
#### CardData 型別定義
```typescript
interface CardData {
  id: string;                // 唯一識別碼 (例: 'kb-doc-search')
  icon: string;              // emoji (例: '🔍')
  titleKey: string;          // 翻譯鍵 (例: 'cards.kb.docSearch.title')
  descriptionKey: string;    // 翻譯鍵 (例: 'cards.kb.docSearch.description')
  promptTemplateKey: string; // 翻譯鍵 (例: 'cards.kb.docSearch.prompt')
  category: string;          // 類別 ID (例: 'search')
  mode: 'kb' | 'agent';     // 顯示模式
}
```
#### KB 模式卡片清單（14 張）
##### 調查類（8 張）
| ID | 圖示 | 類別 | 用途 |
|----|---------|---------|------|
| `kb-doc-search` | 🔍 | search | 文件搜尋 |
| `kb-doc-summary` | 📝 | summary | 建立摘要 |
| `kb-quiz-gen` | 📚 | learning | 建立學習題目 |
| `kb-compare` | ⚖ | analysis | 比較分析 |
| `kb-keyword-search` | 🏷 | search | 關鍵字搜尋 |
| `kb-report-summary` | 📊 | summary | 報告摘要 |
| `kb-qa-gen` | ❓ | learning | 產生 Q&A |
| `kb-trend-analysis` | 📈 | analysis | 趨勢分析 |
##### 產出類（6 張）
| ID | 圖示 | 類別 | 用途 |
|----|---------|---------|------|
| `kb-presentation` | 🎬 | output | 製作簡報 |
| `kb-approval` | 📋 | output | 製作簽呈 |
| `kb-minutes` | 🗒 | output | 製作會議記錄 |
| `kb-report-gen` | 📑 | output | 自動產生報告 |
| `kb-contract` | 📄 | output | 契約審閱 |
| `kb-onboarding` | 🎓 | output | 新進人員培訓資料 |
#### Agent 模式卡片清單（14 張）
##### 研究類（8 張）
| ID | 圖示 | 類別 | 用途 |
|----|---------|---------|------|
| `agent-financial` | 📊 | financial | 財務報告分析 |
| `agent-project` | 📝 | project | 確認專案進度 |
| `agent-cross-search` | 🔍 | search | 跨文件搜尋 |
| `agent-hr` | 📋 | hr | 確認人事政策 |
| `agent-risk` | ⚠ | financial | 風險分析 |
| `agent-milestone` | 🎯 | project | 里程碑管理 |
| `agent-compliance` | 🔐 | hr | 合規確認 |
| `agent-data-analysis` | 📉 | search | 資料分析 |
##### 產出類（6 張）
| ID | 圖示 | 類別 | 用途 |
|----|---------|---------|------|
| `agent-presentation` | 📊 | presentation | 製作簡報 |
| `agent-approval` | 📋 | approval | 製作簽呈 |
| `agent-minutes` | 📝 | minutes | 製作會議記錄 |
| `agent-report` | 📈 | report | 製作報告 |
| `agent-contract` | 📄 | contract | 契約審閱 |
| `agent-onboarding` | 🎓 | onboarding | 製作新進人員培訓資料 |
![Agent 模式卡片格線](../screenshots/agent-mode-card-grid.png)
### 顯示條件
CardGrid 的顯示依使用者訊息的有無控制。
| 條件 | 顯示內容 |
|------|---------|
| 沒有使用者訊息（`messages` 中 `role === 'user'` 為 0 筆） | 顯示 CardGrid |
| 有使用者訊息（`role === 'user'` 為 1 筆以上） | 顯示一般訊息清單 + 「🔄 返回工作流選擇」按鈕 |
| 點擊「新聊天」按鈕 | 建立新工作階段 → 重新顯示 CardGrid |
| 點擊「🔄 返回工作流選擇」按鈕 | 建立新工作階段 → 重新顯示 CardGrid |
```typescript
// page.tsx 中的顯示切換邏輯
const hasUserMessages = currentSession?.messages?.some(m => m.role === 'user') ?? false;

{!hasUserMessages ? (
  <CardGrid
    mode={agentMode ? 'agent' : 'kb'}
    locale={memoizedLocale}
    onCardClick={(prompt, label) => {
      setInputText(prompt);
      if (agentMode) {
        window.dispatchEvent(new CustomEvent('agent-workflow-selected', {
          detail: { prompt, label }
        }));
      }
    }}
    username={user?.email || ''}
    role={user?.role || ''}
    userDirectories={userDirectories}
  />
) : (
  // 既有的訊息清單顯示
  currentSession?.messages?.map(...)
)}
```
### 「返回工作流選擇」按鈕
聊天中（存在 1 筆以上使用者訊息時），聊天輸入欄上方會顯示「🔄 返回工作流選擇」按鈕。點擊後會建立新的工作階段，並返回卡片格線。
![聊天回應 + Citation + 返回按鈕](../screenshots/kb-mode-chat-citation.png)
| 項目 | 說明 |
|------|------|
| 顯示條件 | `currentSession.messages` 中 `role === 'user'` 為 1 筆以上 |
| 位置 | 聊天輸入欄上方 |
| 行為 | 建立新的 ChatSession，並以 `setCurrentSession` 設定。卡片格線會重新顯示 |
| 樣式 | 文字連結風格（`text-blue-600`），附 🔄 圖示 |
### 收藏管理
#### Zustand Store
**檔案**: `docker/nextjs/src/store/useFavoritesStore.ts`
```typescript
interface FavoritesStore {
  favorites: string[];                        // 收藏的卡片 ID 清單
  toggleFavorite: (cardId: string) => void;   // 切換收藏（新增/移除）
  isFavorite: (cardId: string) => boolean;    // 判斷是否已收藏
}
```
| 項目 | 說明 |
|------|------|
| 持久化方式 | Zustand `persist` middleware + localStorage |
| localStorage 鍵 | `card-favorites-storage` |
| 後備 | 不支援 localStorage 時僅存於記憶體（工作階段中保留） |
| 排序行為 | 收藏的卡片顯示在格線最前面。各群組內的相對順序維持不變 |
#### 排序邏輯
```typescript
// card-constants.ts
function sortCardsByFavorites(cards: CardData[], favorites: string[]): CardData[] {
  const favoriteSet = new Set(favorites);
  const favoriteCards = cards.filter((card) => favoriteSet.has(card.id));
  const nonFavoriteCards = cards.filter((card) => !favoriteSet.has(card.id));
  return [...favoriteCards, ...nonFavoriteCards];
}
```
### 類別篩選
#### KB 模式類別
<!-- allow:source-language:start -->
| 類別 ID | 翻譯鍵 | 顯示名稱（ja） |
|-----------|---------|------------|
| `all` | `cards.categories.all` | すべて |
| `search` | `cards.categories.search` | 検索 |
| `summary` | `cards.categories.summary` | 要約 |
| `learning` | `cards.categories.learning` | 学習 |
| `analysis` | `cards.categories.analysis` | 分析 |
| `output` | `cards.categories.output` | 資料作成 |
<!-- allow:source-language:end -->
#### Agent 模式類別
<!-- allow:source-language:start -->
| 類別 ID | 翻譯鍵 | 顯示名稱（ja） |
|-----------|---------|------------|
| `all` | `cards.categories.all` | すべて |
| `financial` | `cards.categories.financial` | 財務 |
| `project` | `cards.categories.project` | プロジェクト |
| `hr` | `cards.categories.hr` | 人事 |
| `search` | `cards.categories.search` | 検索 |
| `presentation` | `cards.categories.presentation` | 資料作成 |
| `approval` | `cards.categories.approval` | 申請・稟議 |
| `minutes` | `cards.categories.minutes` | 議事録 |
| `report` | `cards.categories.report` | レポート |
| `contract` | `cards.categories.contract` | 契約 |
| `onboarding` | `cards.categories.onboarding` | オンボーディング |
<!-- allow:source-language:end -->
#### 篩選行為
| 操作 | 行為 |
|------|------|
| 選擇類別 | 僅顯示符合所選類別的卡片 |
| 選擇「全部」 | 顯示目前模式的所有卡片 |
| 切換模式（KB↔Agent） | 將類別選擇重設為「全部」 |
### InfoBanner
將既有 Introduction Text 的資訊彙整成精簡的橫幅。
#### 摺疊狀態（預設）
單行顯示: `使用者名稱 | 角色 | 📁 可存取 N 個目錄`
#### 展開狀態
| 顯示項目 | 說明 |
|---------|------|
| 使用者名稱 | Cognito JWT 的電子郵件地址 |
| 角色 | `admin` 或 `user` |
| SID | 使用者的安全性識別碼 |
| 目錄清單 | FSx / RAG / Embedding 3 種 |
| 權限詳細 | 讀取 ✅/❌、寫入 ✅/❌、執行 ✅/❌ |
既有 Introduction Text 所含的全部資訊（使用者名稱、角色、SID、目錄清單、權限詳細）均予保留。
#### InfoBanner Props
```typescript
interface InfoBannerProps {
  username: string;
  role: string;
  userDirectories: any | null;
  locale: string;
  isExpanded: boolean;
  onToggleExpand: () => void;
}
```
### 翻譯
支援全部 8 種語言。翻譯鍵定義於各語言 `messages/{locale}.json` 內的 `cards` 命名空間。
| 語言 | 地區設定 | 翻譯檔 |
|------|---------|------------|
| 日文 | `ja` | `docker/nextjs/src/messages/ja.json` |
| 英文 | `en` | `docker/nextjs/src/messages/en.json` |
| 中文（簡體） | `zh-CN` | `docker/nextjs/src/messages/zh-CN.json` |
| 中文（繁體） | `zh-TW` | `docker/nextjs/src/messages/zh-TW.json` |
| 韓文 | `ko` | `docker/nextjs/src/messages/ko.json` |
| 法文 | `fr` | `docker/nextjs/src/messages/fr.json` |
| 德文 | `de` | `docker/nextjs/src/messages/de.json` |
| 西班牙文 | `es` | `docker/nextjs/src/messages/es.json` |
#### 翻譯鍵結構
```json
{
  "cards": {
    "categories": {
      "all": "All",
      "search": "検索",
      "summary": "要約",
      "learning": "学習",
      "analysis": "分析",
      "output": "資料作成",
      "financial": "財務",
      "project": "Project",
      "hr": "人事",
      "presentation": "資料作成",
      "approval": "申請・稟議",
      "minutes": "議事録",
      "report": "Report",
      "contract": "契約",
      "onboarding": "Onboarding"
    },
    "kb": {
      "docSearch": { "title": "...", "description": "...", "prompt": "..." },
      "docSummary": { "title": "...", "description": "...", "prompt": "..." },
      "quizGen": { "title": "...", "description": "...", "prompt": "..." },
      "compare": { "title": "...", "description": "...", "prompt": "..." },
      "keywordSearch": { "title": "...", "description": "...", "prompt": "..." },
      "reportSummary": { "title": "...", "description": "...", "prompt": "..." },
      "qaGen": { "title": "...", "description": "...", "prompt": "..." },
      "trendAnalysis": { "title": "...", "description": "...", "prompt": "..." },
      "presentation": { "title": "...", "description": "...", "prompt": "..." },
      "approval": { "title": "...", "description": "...", "prompt": "..." },
      "minutes": { "title": "...", "description": "...", "prompt": "..." },
      "reportGen": { "title": "...", "description": "...", "prompt": "..." },
      "contract": { "title": "...", "description": "...", "prompt": "..." },
      "onboarding": { "title": "...", "description": "...", "prompt": "..." }
    },
    "agent": {
      "financial": { "title": "...", "description": "...", "prompt": "..." },
      "project": { "title": "...", "description": "...", "prompt": "..." },
      "crossSearch": { "title": "...", "description": "...", "prompt": "..." },
      "hr": { "title": "...", "description": "...", "prompt": "..." },
      "risk": { "title": "...", "description": "...", "prompt": "..." },
      "milestone": { "title": "...", "description": "...", "prompt": "..." },
      "compliance": { "title": "...", "description": "...", "prompt": "..." },
      "dataAnalysis": { "title": "...", "description": "...", "prompt": "..." },
      "presentation": { "title": "...", "description": "...", "prompt": "..." },
      "approval": { "title": "...", "description": "...", "prompt": "..." },
      "minutes": { "title": "...", "description": "...", "prompt": "..." },
      "report": { "title": "...", "description": "...", "prompt": "..." },
      "contract": { "title": "...", "description": "...", "prompt": "..." },
      "onboarding": { "title": "...", "description": "...", "prompt": "..." }
    },
    "infoBanner": {
      "directoriesCount": "Access to {count} directories",
      "showDetails": "Show details",
      "hideDetails": "Hide details",
      "user": "User",
      "role": "Role",
      "sid": "SID",
      "directories": "Directories",
      "permissions": "権限",
      "read": "Read",
      "write": "Write",
      "execute": "実行",
      "available": "可能",
      "unavailable": "不可"
    },
    "favorites": {
      "addToFavorites": "Add to favorites",
      "removeFromFavorites": "Remove from favorites"
    }
  }
}
```
### 相關檔案
| 檔案 | 角色 |
|---------|------|
| `docker/nextjs/src/components/cards/CardGrid.tsx` | 卡片格線主容器 |
| `docker/nextjs/src/components/cards/TaskCard.tsx` | 個別卡片元件（KB/Agent 共用） |
| `docker/nextjs/src/components/cards/InfoBanner.tsx` | 權限資訊橫幅（摺疊/展開） |
| `docker/nextjs/src/components/cards/CategoryFilter.tsx` | 類別篩選標籤 |
| `docker/nextjs/src/constants/card-constants.ts` | 卡片資料定義、輔助函式、AGENT_CATEGORY_MAP |
| `docker/nextjs/src/store/useFavoritesStore.ts` | 收藏管理的 Zustand Store |
| `docker/nextjs/src/services/cardAgentBindingService.ts` | Agent 搜尋、動態建立、卡片綁定服務 |
| `docker/nextjs/src/store/useCardAgentMappingStore.ts` | 卡片與 Agent 對應的持久化 |
| `docker/nextjs/src/messages/{locale}.json` | 翻譯檔（`cards` 命名空間） |
| `docker/nextjs/src/app/[locale]/genai/page.tsx` | 整合 CardGrid、控制顯示條件、返回按鈕 |
---
## 10. 側邊欄版面改版
### 概述
重新設計 Agent 模式的側邊欄，讓 System Settings（區域、模型選擇等）可摺疊，並將工作流區段配置在側邊欄上方。
### 版面組成
KB 模式與 Agent 模式都可以摺疊系統管理區段（區域、模型選擇等）。
#### KB 模式
```
┌─────────────────────────┐
│ 使用者資訊               │
│  admin@example.com       │
│  (administrator)         │
├─────────────────────────┤
│ 存取權限                 │
│  📁 目錄 ✅ 讀取         │
├─────────────────────────┤
│ ▶ ⚙ 系統管理           │  ← CollapsiblePanel（可摺疊）
│   Bedrock 區域          │
│   AI 模型選擇           │
│   聊天歷史              │
│   KB 功能               │
└─────────────────────────┘
```
#### Agent 模式
```
┌─────────────────────────┐
│ 工作流資訊               │
│  [選擇 Agent ▼]         │
│  Agent ID / Agent 名稱  │
│  狀態 / 說明            │
│  [🚀 新建] [🗑 刪除]    │
├─────────────────────────┤
│ ▶ ⚙ 系統管理           │  ← CollapsiblePanel（預設摺疊）
│   區域設定               │
│   AI 模型選擇            │
│   功能                   │
│   聊天歷史               │
└─────────────────────────┘
```
### 新增元件
| 元件 | 檔案路徑 | 角色 |
|--------------|------------|------|
| CollapsiblePanel | `docker/nextjs/src/components/ui/CollapsiblePanel.tsx` | 摺疊/展開面板。包裝 System Settings 區段 |
| WorkflowSection | `docker/nextjs/src/components/ui/WorkflowSection.tsx` | 工作流卡片清單。在 Agent 模式時顯示於側邊欄上方 |
### 狀態管理
| Store | 檔案路徑 | 角色 |
|-------|------------|------|
| useSidebarStore | `docker/nextjs/src/store/useSidebarStore.ts` | 管理側邊欄的摺疊狀態（Zustand + localStorage 持久化） |
### 行為規格
| 項目 | 說明 |
|------|------|
| 預設狀態 | System Settings: 摺疊（KB/Agent 兩種模式） |
| 持久化 | 透過 localStorage 使用 Zustand persist middleware |
| KB 模式時 | 使用者資訊 + 存取權限 + 可摺疊的系統管理 |
| Agent 模式時 | Agent 資訊（選擇、新建、刪除）+ 可摺疊的系統管理 |
---
## 11. 動態 Agent-Card 綁定
### 概述
點擊卡片時，搜尋對應類別的 Agent，若不存在則動態建立並與卡片綁定的功能。
### 流程
```
點擊卡片
  │
  ▼
cardAgentBindingService
  │ 1. 以 AGENT_CATEGORY_MAP 判定類別
  │ 2. 搜尋既有 Agent（名稱比對）
  │ 3. 找不到時 → 以 Bedrock CreateAgent API 動態建立
  │ 4. 持久化卡片-Agent 對應
  ▼
以 Agent InvokeAgent API 執行
```
### AGENT_CATEGORY_MAP（10 個類別）
定義卡片類別與 Agent 對應關係的對應表。每個類別都設定了 Agent 名稱前綴、系統提示詞與建議模型。
| 類別 | Agent 名稱前綴 | 用途 |
|---------|---------------------|------|
| financial | FinancialAnalysis | 財務報告分析、風險分析 |
| project | ProjectManagement | 專案進度、里程碑管理 |
| hr | HRPolicy | 人事政策、合規 |
| search | DocumentSearch | 跨文件搜尋、資料分析 |
| presentation | PresentationDraft | 製作簡報 |
| approval | ApprovalDocument | 製作簽呈 |
| minutes | MeetingMinutes | 製作會議記錄 |
| report | ReportGeneration | 製作報告 |
| contract | ContractReview | 契約審閱 |
| onboarding | OnboardingGuide | 新進人員培訓 |
### 相關檔案
| 檔案 | 角色 |
|---------|------|
| `docker/nextjs/src/services/cardAgentBindingService.ts` | Agent 搜尋、動態建立、卡片綁定服務 |
| `docker/nextjs/src/store/useCardAgentMappingStore.ts` | 卡片-Agent 對應的持久化（Zustand + localStorage） |
| `docker/nextjs/src/app/api/bedrock/agent/route.ts` | Agent CRUD API（create, list, delete, invoke） |
---
## 12. 以產出為導向的工作流卡片
### 概述
將 Agent 模式的卡片擴充為「研究類」8 張 + 「產出類」6 張，共 14 張。產出類卡片的目的是產生具體的成果物（簡報、簽呈、會議記錄、報告、契約書、新進人員培訓資料）。
### Agent 模式卡片清單（14 張）
#### 研究類（既有 8 張）
| ID | 圖示 | 類別 | 用途 |
|----|---------|---------|------|
| `agent-financial` | 📊 | financial | 財務報告分析 |
| `agent-project` | 📝 | project | 確認專案進度 |
| `agent-cross-search` | 🔍 | search | 跨文件搜尋 |
| `agent-hr` | 📋 | hr | 確認人事政策 |
| `agent-risk` | ⚠ | financial | 風險分析 |
| `agent-milestone` | 🎯 | project | 里程碑管理 |
| `agent-compliance` | 🔐 | hr | 合規確認 |
| `agent-data-analysis` | 📉 | search | 資料分析 |
#### 產出類（新增 6 張）
| ID | 圖示 | 類別 | 用途 |
|----|---------|---------|------|
| `agent-presentation` | 🎤 | presentation | 製作簡報 |
| `agent-approval` | 📑 | approval | 製作簽呈 |
| `agent-minutes` | 🗒 | minutes | 製作會議記錄 |
| `agent-report` | 📈 | report | 製作報告 |
| `agent-contract` | 📄 | contract | 契約審閱 |
| `agent-onboarding` | 🎓 | onboarding | 製作新進人員培訓資料 |
### 點擊卡片時的行為
1. 從卡片的類別參照 `AGENT_CATEGORY_MAP`
2. `cardAgentBindingService` 搜尋或動態建立對應的 Agent
3. 將對應持久化到 `useCardAgentMappingStore`
4. 以 Agent InvokeAgent API 執行提示詞
---
## 13. Citation Display：檔案路徑顯示與存取等級徽章
### 概述
CitationDisplay 元件（`docker/nextjs/src/components/chat/CitationDisplay.tsx`）會針對 RAG 搜尋結果中的每個來源文件，顯示 FSx 檔案路徑與存取等級徽章。
### 檔案路徑顯示
從 S3 URI 擷取 FSx 上的檔案路徑並顯示。不只顯示檔名，還包含目錄路徑，以避免同名檔案位於不同資料夾時造成混淆。
| 顯示格式 | 範例 |
|---------|-----|
| S3 URI | `s3://bucket-alias/confidential/financial-report.md` |
| 顯示路徑 | `confidential/financial-report.md` |
```typescript
// 從 S3 URI 擷取 FSx 檔案路徑
function extractFilePath(s3Uri: string, fileName: string): string {
  if (!s3Uri) return fileName;
  const withoutProtocol = s3Uri.replace(/^s3:\/\/[^/]+\//, '');
  return withoutProtocol || fileName;
}
```
### 存取等級徽章
<!-- allow:source-language:start -->
| `access_level` 值 | 徽章顏色 | 顯示標籤 | 意義 |
|-------------------|---------|-----------|------|
| `public` | 綠（Green） | 全員アクセス可 | Everyone SID（所有使用者皆可存取） |
| `confidential` | 紅（Red） | 管理者のみ | 僅 Domain Admins SID 可存取 |
| `restricted` | 黃（Yellow） | 特定グループ | 特定群組（例: Engineering + Domain Admins） |
| 其他 / 未設定 | 黃（Yellow） | （直接顯示原始值） | 未分類的存取等級 |
<!-- allow:source-language:end -->
`access_level` 未設定（`metadata.access_level` 不存在）時，不會顯示徽章本身。
### 資料來源
徽章的標籤取自 S3 上文件所附的 `.metadata.json` 的 `access_level` 欄位。
```json
{
  "metadataAttributes": {
    "access_level": "public",
    "allowed_group_sids": ["S-1-1-0"]
  }
}
```
`access_level` 是文件的分類標籤（供顯示用），實際的存取控制是以 `allowed_group_sids` 進行的 SID 篩選。2 個欄位的用途如下。
| 欄位 | 用途 |
|-----------|------|
| `access_level` | 用於 UI 上的徽章顯示（視覺上的分類） |
| `allowed_group_sids` | 用於伺服器端的 SID 比對（實際的權限控制） |
兩者互相獨立，變更 `access_level` 不會影響存取控制。
### 自訂標籤
新增 `access_level` 值時，請在 `CitationDisplay.tsx` 內的 `getAccessLevelLabel()` 函式新增 case。
```typescript
// docker/nextjs/src/components/chat/CitationDisplay.tsx
function getAccessLevelLabel(accessLevel: string): string {
  switch (accessLevel) {
    case 'public':
      return 'Accessible to all';
    case 'confidential':
      return 'Admins only';
    case 'restricted':
      return 'Specific groups';
    // 新增存取等級:
    case 'internal':
      return '社内限定';
    default:
      return accessLevel; // 未定義的值直接顯示
  }
}
```
若要變更徽章的顏色，請編輯同一檔案內條件分支（`access_level === 'public'` 等）所對應的 Tailwind CSS 類別。
---
## 10. Agent Directory：Agent 管理畫面
**最後更新**: 2026-03-29
### 概述
Agent Directory（`/[locale]/genai/agents`）是以目錄形式列出並管理 Bedrock Agent 的專用畫面。其設計參考了 Bedrock Engineer 的 Agent Directory UX 模式。
### 存取方式
- URL: `/{locale}/genai/agents`（例: `/ja/genai/agents`, `/en/genai/agents`）
- 從標頭的「📋 Agent 清單」連結存取
- 從導覽列的「Agent 清單」分頁存取
![Agent Directory：含企業版分頁的清單畫面](../screenshots/agent-directory-enterprise.png)
### 導覽列
畫面上方顯示 3 個分頁。
| 分頁 | 前往 | 說明 |
|------|--------|------|
| Agent 模式 | `/genai?mode=agent` | Agent 模式的卡片格線畫面 |
| Agent 清單 | `/genai/agents` | Agent Directory（目前的畫面） |
| KB 模式 | `/genai` | KB 模式的卡片格線畫面 |
導覽列右側配置了深色模式切換（☀/🌙）與語言切換下拉選單。
### Agent 清單（格線檢視）
#### 搜尋與篩選
| 功能 | 說明 |
|------|------|
| 文字搜尋 | 針對 Agent 名稱與說明的不分大小寫（case-insensitive）部分比對搜尋 |
| 類別篩選 | 10 個類別（financial, project, hr, search, presentation, approval, minutes, report, contract, onboarding）+ 「全部」 |
搜尋與類別篩選可以組合使用（AND 條件）。
#### Agent 卡片
每張卡片顯示以下資訊。
| 項目 | 說明 |
|------|------|
| Agent 名稱 | Bedrock Agent 的名稱 |
| 狀態徽章 | 準備完成（綠）/ 建立中、準備中（藍+載入圖示）/ 失敗（紅）/ 其他（灰） |
| 說明 | Agent 的說明文字（最多 2 行） |
| 類別標籤 | 依 Agent 名稱與說明以關鍵字比對自動推定（紫色標籤） |
點擊卡片會切換到詳細面板。
#### 狀態徽章的顏色對應
| 狀態 | 顏色 | 載入圖示 |
|-----------|-----|---------|
| PREPARED | 綠 | 無 |
| CREATING / PREPARING | 藍 | 有 |
| FAILED | 紅 | 無 |
| NOT_PREPARED / DELETING / VERSIONING / UPDATING | 灰 | 無 |
### Agent 詳細面板
點擊 Agent 卡片後顯示的詳細畫面。
#### 顯示項目
| 項目 | 資料來源 |
|------|------------|
| Agent ID | `GetAgentCommand` |
| Agent 名稱 | 同上 |
| 說明 | 同上 |
| 狀態 | 同上 |
| 模型 | `foundationModel` |
| 版本 | `agentVersion` |
| 建立日期 | `createdAt`（依地區設定顯示日期） |
| 最後更新 | `updatedAt`（依地區設定顯示日期） |
| 系統提示詞 | `instruction`（可摺疊） |
| Action Group | `actionGroups[]`（清單顯示） |
#### 動作按鈕
| 按鈕 | 行為 |
|--------|------|
| 用於聊天 | 設定 `useAgentStore.selectedAgentId` 並前往 `/genai?mode=agent` |
| 編輯 | 切換到行內編輯表單 |
| 匯出 | 將 Agent 設定下載為 JSON 檔案（`enableAgentSharing` 時） |
| 上傳至共享儲存貯體 | 將 Agent 設定上傳至 S3 共享儲存貯體（`enableAgentSharing` 時） |
| 建立排程 | 以 EventBridge Scheduler 設定 cron 定期執行（`enableAgentSchedules` 時） |
| 刪除 | 含 Agent 名稱的確認對話方塊 → 執行 Delete API |
![Agent 詳細面板（含匯出、共享、排程功能）](../screenshots/agent-detail-panel.png)
### Agent 編輯表單
以詳細面板的「編輯」按鈕顯示的表單。
| 欄位 | 型別 | 驗證 |
|-----------|-----|-------------|
| Agent 名稱 | 文字輸入 | 必須 3 個字元以上 |
| 說明 | 文字輸入 | 選填 |
| 系統提示詞 | 文字區域 | 選填 |
| 模型 | 下拉選單 | 從 7 個模型中選擇 |
儲存時會執行 `Update API` → `PrepareAgent`。發生錯誤時會保留表單的輸入內容。
### Agent 建立表單（從範本建立）
點擊範本卡片的「從範本建立」，或在 Agent 模式點擊卡片而 Agent 尚未建立時顯示。
#### 範本清單（10 個類別）
| 類別 | Agent 名稱模式 | 模型 |
|---------|----------------|--------|
| financial | financial-analysis-agent | Claude 3 Haiku |
| project | project-management-agent | Claude 3 Haiku |
| hr | hr-policy-agent | Claude 3 Haiku |
| search | cross-search-agent | Claude 3 Haiku |
| presentation | presentation-creator-agent | Claude 3 Haiku |
| approval | approval-document-agent | Claude 3 Haiku |
| minutes | meeting-minutes-agent | Claude 3 Haiku |
| report | report-generator-agent | Claude 3 Haiku |
| contract | contract-review-agent | Claude 3 Haiku |
| onboarding | onboarding-guide-agent | Claude 3 Haiku |
範本的值會預先填入，所有欄位（Agent 名稱、說明、系統提示詞、模型）都可以編輯後再建立。
![Agent 建立表單](../screenshots/agent-creator-form.png)
#### 建立流程
```
選擇範本 → 顯示建立表單（可編輯值）
  → 點擊「建立並部署」
  → CreateAgent → PrepareAgent → CreateAgentAlias
  → 顯示進度（建立中 → 準備中 → 完成）
  → 自動加入 Agent 清單
```
#### 從 Agent 模式卡片建立的流程
```
在 Agent 模式點擊卡片
  → 確認快取 → 搜尋既有 Agent（關鍵字比對）
  → 找不到時: 重新導向至 /genai/agents?create={category}
  → 自動開啟 Agent Directory 建立表單
  → 建立完成後，返回 Agent 清單
```
### API 整合
Agent Directory 共用既有的 `/api/bedrock/agent` API，沒有新增端點。
| 動作 | 請求 | 用途 |
|-----------|----------|------|
| `list` | `POST {action: 'list'}` | 取得 Agent 清單 |
| `get` | `POST {action: 'get', agentId}` | 取得 Agent 詳細資料 |
| `create` | `POST {action: 'create', agentName, instruction, foundationModel, description, attachActionGroup}` | 從範本建立 Agent |
| `update` | `POST {action: 'update', agentId, agentName, description, instruction, foundationModel}` | 儲存 Agent 編輯 |
| `delete` | `POST {action: 'delete', agentId}` | 刪除 Agent |
### 狀態管理
| Store | 用途 | 持久化 |
|--------|------|--------|
| `useAgentDirectoryStore` | Agent 清單、選取的 Agent、搜尋查詢、類別、檢視模式、建立進度 | 無（每次從 API 取得） |
| `useAgentStore` | `selectedAgentId`（聊天畫面使用的 Agent） | localStorage |
| `useCardAgentMappingStore` | 卡片 ID→Agent ID 對應 | localStorage |
### i18n 支援
以 `agentDirectory` 命名空間支援 8 種語言（ja, en, ko, zh-CN, zh-TW, fr, de, es）。翻譯鍵同時定義於 `messages/{locale}.json` 與 `src/messages/{locale}.json`。
### 元件組成
```
AgentDirectoryPage (page.tsx)
├── NavigationBar          # Agent 模式 / Agent 清單 / KB 模式 分頁
├── ThemeToggle            # 深色模式切換
├── LanguageSwitcher       # 語言切換
└── AgentDirectory         # 主容器
    ├── TabBar                      # Agent 清單 / 共享 Agent / 排程任務
    ├── ImportButton                # JSON 匯入按鈕
    ├── SearchBar + CategoryFilter  # 搜尋、篩選
    ├── AgentCard[]                 # Agent 卡片格線
    ├── AgentTemplateSection        # 範本清單
    │   └── TemplateCard[]          # 範本卡片
    ├── AgentDetailPanel            # Agent 詳細顯示
    │   ├── ScheduleForm            # 排程設定
    │   └── ExecutionHistoryList    # 執行歷史
    ├── AgentEditor                 # Agent 編輯表單
    │   ├── ActionGroupSelector     # 工具選擇
    │   ├── GuardrailSettings       # Guardrail 設定
    │   └── InferenceProfileSelector # 推論設定檔選擇
    ├── AgentCreator                # Agent 建立表單
    │   ├── ActionGroupSelector     # 工具選擇
    │   ├── GuardrailSettings       # Guardrail 設定
    │   └── InferenceProfileSelector # 推論設定檔選擇
    ├── ImportDialog                # JSON 匯入對話方塊
    └── SharedConfigPreview         # 共享 Agent 設定預覽
```
### 錯誤處理
| 錯誤情況 | 處理 |
|-------------|------|
| 取得 Agent 清單失敗 | 錯誤訊息 + 重試按鈕 |
| 取得 Agent 詳細資料失敗 | 錯誤訊息，返回格線檢視 |
| 建立 Agent 失敗 | 在進度列顯示錯誤，保留表單輸入 |
| 更新 Agent 失敗 | 錯誤訊息，保留表單輸入 |
| 刪除 Agent 失敗 | 錯誤訊息 |
| 篩選結果為 0 筆 | 「找不到符合的 Agent」訊息 |
---
## 11. 側邊欄：聊天歷史設定
**最後更新**: 2026-03-29
### 概述
聊天歷史的儲存設定，在 KB 模式與 Agent 模式皆以側邊欄的獨立區段顯示（配置於系統管理 CollapsiblePanel 之上）。
### 顯示內容
<!-- allow:source-language:start -->
| 狀態 | 圖示 | 文字 | 背景色 |
|------|---------|---------|--------|
| 儲存已啟用 | 💾 | 「履歴を保存」+「自動保存」 | 綠（`bg-green-100`） |
| 儲存已停用 | 🚫 | 「履歴無効」+「セッションのみ」 | 灰（`bg-gray-50`） |
<!-- allow:source-language:end -->
### 資料流程
```
點擊切換按鈕
  → useChatStore.setSaveHistory(!saveHistory)
  → saveHistory === true 時:
    → 送出訊息後自動執行 saveChatHistory()
    → 儲存至 DynamoDB chat-history 資料表
```
### KB 模式與 Agent 模式的差異
| 項目 | KB 模式 | Agent 模式 |
|------|---------|------------|
| 側邊欄位置 | FSx 目錄資訊下方 | Agent 資訊區段下方 |
| Store | `useChatStore.saveHistory` | `useChatStore.saveHistory`（共用） |
| 儲存位置 | DynamoDB | DynamoDB（共用） |
#### KB 模式側邊欄
![KB 模式側邊欄](../screenshots/kb-mode-sidebar.png)
#### Agent 模式側邊欄
![Agent 模式側邊欄](../screenshots/agent-mode-sidebar.png)
---
## 12. 訊息輸入區域
**最後更新**: 2026-03-29
### 版面
```
[➕] [文字輸入欄位                              ] [送出按鈕]
```
| 元素 | 說明 |
|------|------|
| ➕ 按鈕 | 開始新的聊天工作階段。返回卡片格線 |
| 文字輸入 | 輸入訊息。送出中停用 |
| 送出按鈕 | 送出訊息。輸入為空或送出中時停用 |
聊天中，輸入區域上方會顯示「🔄 返回工作流選擇」連結。
---
## 截圖拍攝指南
為文件拍攝截圖時，請依下列步驟拍攝各畫面。
### 需要的截圖
| 檔名 | 畫面 | 拍攝步驟 |
|-----------|------|---------|
| `agent-directory-enterprise.png` | Agent Directory 清單（含企業版分頁） | 前往 `/ja/genai/agents` |
| `agent-directory-shared-tab.png` | 共享 Agent 分頁 | 在 Agent Directory 點擊「共享 Agent」分頁 |
| `agent-directory-schedules-tab.png` | 排程任務分頁 | 在 Agent Directory 點擊「排程任務」分頁 |
| `agent-creator-form.png` | Agent 建立表單 | 點擊範本的「從範本建立」 |
| `agent-detail-panel.png` | Agent 詳細面板 | 在 Agent 清單點擊 Agent 卡片 |
| `agent-mode-card-grid.png` | Agent 模式卡片格線 | 前往 `/ja/genai?mode=agent` |
| `kb-mode-cards-full.png` | KB 模式卡片格線 | 前往 `/ja/genai` |
| `kb-mode-chat-citation.png` | 聊天回應 + Citation | 在 KB 模式送出問題 |
儲存位置: `docs/screenshots/`
---
## 14. 企業版 Agent 功能（選用）
**最後更新**: 2026-03-30
### 概述
可在 CDK 部署時以選用參數啟用的企業級 Agent 管理功能群。
### 啟用方式
```bash
# Enable Agent sharing feature
npx cdk deploy --all -c enableAgentSharing=true
# Enable Agent scheduled execution feature
npx cdk deploy --all -c enableAgentSchedules=true
# Enable both
npx cdk deploy --all -c enableAgent=true -c enableAgentSharing=true -c enableAgentSchedules=true
```
### 5 項功能
| # | 功能 | CDK 參數 | 額外資源 |
|---|------|-------------|------------|
| 1 | Agent Tool Selection UI | 無（僅 UI 功能） | 無 |
| 2 | Guardrails UI Settings | `enableGuardrails` | Bedrock Guardrail |
| 3 | Application Inference Profiles | 無（僅 UI 功能） | 無 |
| 4 | Organization Sharing | `enableAgentSharing` | S3 儲存貯體（`${prefix}-shared-agents`） |
| 5 | Background Agent | `enableAgentSchedules` | Lambda + DynamoDB + EventBridge Scheduler |
### 1. Agent Tool Selection UI
在 Agent 建立、編輯表單新增 Action Group（工具）選擇核取方塊。可從 PermissionAwareSearch、Browser、CodeInterpreter 中選擇。
### 2. Guardrails UI Settings
在 Agent 建立、編輯表單新增 Guardrail 啟用切換開關與 ID 選擇下拉選單。從 Bedrock ListGuardrails API 動態取得。
### 3. Application Inference Profiles
在 Agent 建立、編輯表單新增推論設定檔選擇，以及成本標籤（部門、專案）輸入。
### 4. Organization Sharing（`enableAgentSharing`）
Agent 設定的 JSON export/import 功能與 S3 共享儲存貯體。
- Agent 詳細面板中有「匯出」「上傳至共享儲存貯體」按鈕
- Agent Directory 中有「匯入」按鈕與 JSON 檔案上傳對話方塊
- 在「共享 Agent」分頁列出、預覽並匯入 S3 儲存貯體內的共享設定
CDK 資源: S3 儲存貯體（S3 受管加密、90 天 Intelligent-Tiering）
### 5. Background Agent（`enableAgentSchedules`）
以 EventBridge Scheduler + Lambda 定期執行 Agent。
- Agent 詳細面板中有「排程設定」區段（輸入 cron 運算式、設定提示詞）
- 在「排程任務」分頁列出所有排程並顯示執行歷史
- 手動執行按鈕
CDK 資源:
- Lambda 函數（`${prefix}-agent-scheduler`、Node.js 22.x、逾時 5 分鐘）
- DynamoDB 執行歷史資料表（`${prefix}-agent-executions`、含 GSI、90 天 TTL）
### Agent Directory 分頁 UI
啟用企業版功能時，Agent Directory 會顯示 3 個分頁。
| 分頁 | 內容 |
|------|------|
| Agent 清單 | 既有的 Agent 卡片格線 + 範本 |
| 共享 Agent | S3 共享儲存貯體內的 Agent 設定清單（`enableAgentSharing` 時） |
| 排程任務 | 所有 Agent 的排程清單 + 執行歷史（`enableAgentSchedules` 時） |
#### 共享 Agent 分頁
![共享 Agent 分頁](../screenshots/agent-directory-shared-tab.png)
#### 排程任務分頁
![排程任務分頁](../screenshots/agent-directory-schedules-tab.png)
### API 清單
| 端點 | 動作 | 說明 |
|--------------|----------|------|
| `/api/bedrock/agent` | `listActionGroups` | 與 Agent 綁定的 Action Group 清單 |
| `/api/bedrock/agent` | `listAvailableActionGroups` | 可用的 Action Group 範本 |
| `/api/bedrock/agent` | `listGuardrails` | Guardrail 清單 |
| `/api/bedrock/agent` | `listInferenceProfiles` | 推論設定檔清單 |
| `/api/bedrock/agent-sharing` | `exportConfig` / `importConfig` | Agent 設定 JSON export/import |
| `/api/bedrock/agent-sharing` | `uploadSharedConfig` / `listSharedConfigs` / `downloadSharedConfig` | S3 共享儲存貯體操作 |
| `/api/bedrock/agent-schedules` | `createSchedule` / `updateSchedule` / `deleteSchedule` / `listSchedules` | EventBridge Scheduler CRUD |
| `/api/bedrock/agent-schedules` | `getExecutionHistory` / `manualTrigger` | 取得執行歷史、手動執行 |
---
## 14. AD 登入 UI：支援 SAML Federation
### 概述
啟用 AD SAML Federation（`enableAdFederation=true`）時，在登入頁面新增「以 AD 登入」按鈕，支援經由 Cognito Hosted UI 的 SAML 流程。
### 顯示條件
| 條件 | 顯示內容 |
|------|---------|
| 已設定 `COGNITO_DOMAIN` 環境變數 | 「以 AD 登入」按鈕 + 既有的電子郵件/密碼表單 |
| 未設定 `COGNITO_DOMAIN` 環境變數 | 僅顯示既有的電子郵件/密碼表單（向下相容） |
### 按鈕規格
<!-- allow:source-language:start -->
| 項目 | 說明 |
|------|------|
| 標籤 | `signin.adSignIn` 翻譯鍵（日文:「ADでサインイン」，英文:「Sign in with AD」） |
| 說明文字 | `signin.adSignInDesc` 翻譯鍵（日文:「Active Directory認証を使用」） |
| 配置 | 位於電子郵件/密碼表單上方，以分隔線（`signin.orDivider`:「または」）區隔 |
| 樣式 | 主要按鈕（與既有登入按鈕相同的樣式） |
<!-- allow:source-language:end -->
### 建構 SAML 重新導向 URL
點擊「以 AD 登入」按鈕時的重新導向目標 URL 如下。
```
https://{COGNITO_DOMAIN}.auth.{COGNITO_REGION}.amazoncognito.com/oauth2/authorize
  ?identity_provider={IDP_NAME}
  &response_type=code
  &client_id={COGNITO_CLIENT_ID}
  &redirect_uri={encodeURIComponent(CALLBACK_URL + '/api/auth/callback')}
  &scope=openid+email+profile
```
| 參數 | 環境變數 | 說明 |
|-----------|---------|------|
| `COGNITO_DOMAIN` | `COGNITO_DOMAIN` | Cognito Hosted UI 網域前綴 |
| `COGNITO_REGION` | `COGNITO_REGION` | Cognito 區域 |
| `COGNITO_CLIENT_ID` | `COGNITO_CLIENT_ID` | User Pool Client ID |
| `CALLBACK_URL` | `CALLBACK_URL` | OAuth 回呼 URL |
| `IDP_NAME` | `IDP_NAME` | SAML IdP 名稱（預設: `ActiveDirectory`） |
### OAuth 回呼流程
`/api/auth/callback` 路由接收授權碼，並執行下列 5 個步驟。
1. 以 Cognito Token Endpoint 將授權碼交換為權杖
2. 從 ID 權杖取得使用者屬性（email, cognito:groups, custom:ad_groups, custom:oidc_groups）
3. 依 ID 權杖判定角色（屬於管理員群組時為 `administrator`。見下表）
4. 設定工作階段 Cookie
5. 重新導向至聊天畫面（`/[locale]/genai`）
### 依 ID 權杖判定角色
| 條件 | 判定結果 |
|------|---------|
| `cognito:groups` 含有任一 `adminGroupNames` | `administrator` |
| 聯合身分（federation）的使用者，且 `custom:ad_groups` 或 `custom:oidc_groups` 含有任一 `adminGroupNames` | `administrator` |
| 上述以外（不看 `custom:role`、電子郵件地址，以及僅名稱含有 `admin` 的群組） | `user` |
詳情請參閱[驗證與使用者管理指南](auth-and-user-management.md#授予管理員角色)。
### 多語言支援（8 種語言）
<!-- allow:source-language:start -->
| 翻譯鍵 | ja | en |
|---------|----|----|
| `signin.adSignIn` | ADでサインイン | Sign in with AD |
| `signin.adSignInDesc` | Active Directory認証を使用 | Use Active Directory authentication |
| `signin.orDivider` | または | or |
| `signin.emailSignIn` | メール/パスワードでサインイン | Sign in with email/password |
<!-- allow:source-language:end -->
### 相關檔案
| 檔案 | 角色 |
|---------|------|
| `docker/nextjs/src/app/[locale]/signin/page.tsx` | 登入頁面（整合 AdSignInSection） |
| `docker/nextjs/src/app/api/auth/ad-config/route.ts` | AD Federation 設定 API（回傳伺服器端環境變數） |
| `docker/nextjs/src/app/api/auth/callback/route.ts` | OAuth 回呼 API |
| `docker/nextjs/src/app/api/auth/signin/route.ts` | Cognito USER_PASSWORD_AUTH 登入 API |
| `docker/nextjs/src/messages/{locale}.json` | 翻譯檔（`signin` 命名空間） |
### 部署驗證筆記（2026-04-01 驗證完成）
以下彙整在實際 AWS 環境部署驗證中確認的實作注意事項。
#### 經由 API 取得 AD 設定
顯示 AD 登入按鈕所需的設定（`COGNITO_DOMAIN`、`COGNITO_CLIENT_ID` 等），不是以 `NEXT_PUBLIC_*` 環境變數，而是經由伺服器端 API（`/api/auth/ad-config`）取得。在 Lambda Web Adapter 環境中，`NEXT_PUBLIC_*` 不會包含在用戶端 bundle 內，因此採用在執行階段從 API 取得的方式。
```typescript
// AdSignInSection: fetch the configuration through the API in useEffect
useEffect(() => {
  fetch('/api/auth/ad-config')
    .then(res => res.ok ? res.json() : null)
    .then(data => { if (data?.enabled) setAdConfig(data); })
    .catch(() => {});
}, []);
```
#### OAuth Callback 的 CALLBACK_URL 環境變數
在 Lambda Web Adapter 環境中，`request.url` 會是 `http://0.0.0.0:3000/...`，因此 `NextResponse.redirect(new URL("/path", request.url))` 會重新導向到 `0.0.0.0:3000`。需從 `CALLBACK_URL` 環境變數取得基底 URL 來建構重新導向目標。
```typescript
// callback/route.ts
const baseUrl = CALLBACK_URL
  ? new URL(CALLBACK_URL).origin
  : new URL(request.url).origin;
```
#### USER_PASSWORD_AUTH + SECRET_HASH
`enableAdFederation=true` 時，User Pool Client 會設定 `generateSecret: true`，因此即使是 USER_PASSWORD_AUTH 流程，也必須傳送 `SECRET_HASH`。以 `COGNITO_CLIENT_SECRET` 環境變數透過 HMAC-SHA256 計算。
```typescript
// signin/route.ts
const clientSecret = process.env.COGNITO_CLIENT_SECRET;
if (clientSecret) {
  secretHash = crypto
    .createHmac('sha256', clientSecret)
    .update(username + clientId)
    .digest('base64');
}
```
#### Post-Auth Trigger Lambda 的 esbuild 編譯
AD Sync Lambda（TypeScript）若直接以 `lambda.Code.fromAsset` 部署，Node.js 執行階段無法執行 `.ts` 檔案，會發生 `Cannot find module 'index'` 錯誤。需要在 CDK 的 `Code.fromAsset` 加入 esbuild 打包選項，或以下列指令預先編譯。
```bash
npx esbuild index.ts --bundle --platform=node --target=node22 --outfile=index.js --external:@aws-sdk/*
```
---
## 圖片上傳 UI（Advanced RAG Features）
### ImageUploadZone
配置於聊天輸入區域內的拖放區域與檔案選擇按鈕。
| 項目 | 規格 |
|------|------|
| 配置 | 聊天輸入表單內，文字輸入的左側 |
| 支援格式 | JPEG, PNG, GIF, WebP |
| 大小上限 | 3MB |
| 拖曳中 | 醒目標示放置區域（`border-blue-500 bg-blue-50`） |
| 錯誤顯示 | 不支援的格式 → `imageUpload.invalidFormat`，超過 3MB → `imageUpload.fileTooLarge` |
| i18n 鍵 | `imageUpload.dropzone`, `imageUpload.selectFile` |
### ImagePreview
附加圖片的預覽顯示。配置於輸入區域上方。
| 項目 | 規格 |
|------|------|
| 大小 | 80×80px，`object-cover` |
| 刪除按鈕 | 右上角的「×」按鈕 |
### ImageThumbnail
聊天訊息氣泡內的圖片縮圖。
| 項目 | 規格 |
|------|------|
| 最大大小 | 200×200px，`object-contain` |
| alt 屬性 | `imageUpload.uploadedImage`（i18n 翻譯值） |
| 載入中 | 骨架載入器（`animate-pulse`） |
| 點擊 | 以 ImageModal 顯示完整大小 |
### ImageModal
以完整大小顯示圖片的彈出視窗。
| 項目 | 規格 |
|------|------|
| 最大大小 | 90vw × 90vh |
| 關閉 | 「×」按鈕 + 點擊背景 |
---
## Knowledge Base 連接 UI（Advanced RAG Features）
### KBSelector
Agent 建立、編輯表單內的 Knowledge Base 選擇元件。
| 項目 | 規格 |
|------|------|
| 顯示項目 | KB 名稱、說明、狀態徽章、資料來源數 |
| 狀態徽章顏色 | ACTIVE→綠、CREATING→藍、FAILED→紅 |
| 選擇限制 | 僅 ACTIVE 可勾選核取方塊 |
| 多選 | 支援（選取時醒目標示） |
| 載入中 | 骨架載入器（3 行） |
| 錯誤 | 錯誤訊息 + 重試按鈕 |
| i18n 鍵 | `kbSelector.*` |
### ConnectedKBList
Agent 詳細面板內已連接 KB 的清單顯示。
| 項目 | 規格 |
|------|------|
| 顯示項目 | KB 名稱、說明、狀態徽章 |
| 0 筆時 | 顯示 `kbSelector.noKBConnected` 訊息 |
---
## Smart Routing UI（Advanced RAG Features）
### RoutingToggle
配置於側邊欄設定區段的 Smart Routing ON/OFF 切換開關。
| 項目 | 規格 |
|------|------|
| 配置 | KB 模式側邊欄，ModelSelector 下方 |
| 切換開關 | `role="switch"`, `aria-checked` |
| ON 時 | 顯示輕量模型名稱 / 高效能模型名稱的配對（藍色背景） |
| OFF 時 | 不顯示模型配對 |
| 持久化 | localStorage（`smart-routing-enabled` 鍵） |
| 預設 | OFF |
| i18n 鍵 | `smartRouting.*` |
### ResponseMetadata
在助理訊息下方顯示所使用的模型資訊。
| 項目 | 規格 |
|------|------|
| 模型名稱 | 可點擊（以彈出視窗顯示詳細資料） |
| Auto 徽章 | 藍（`bg-blue-100`），Smart Routing ON 且為自動選擇時 |
| Manual 徽章 | 灰（`bg-gray-100`），手動覆寫時 |
| 相機圖示 | 📷，使用圖片分析時 |
| 工具提示 | 分類結果（simple/complex）+ 信賴度 |
### ModelSelector 擴充
Smart Routing 為 ON 時，在模型清單開頭新增「自動」選項。
| 項目 | 規格 |
|------|------|
| 自動選項 | ⚡ 圖示 + `smartRouting.auto` 標籤 |
| 選取時 | `isAutoMode = true`（Zustand Store） |
| 手動選取時 | `isAutoMode = false`（手動覆寫） |
| Smart Routing 為 OFF 時 | 不顯示自動選項（不改變既有行為） |
### 相關檔案
| 檔案 | 角色 |
|---------|------|
| `docker/nextjs/src/types/image-upload.ts` | 圖片上傳型別定義 |
| `docker/nextjs/src/types/kb-selector.ts` | KB 連接 UI 型別定義 |
| `docker/nextjs/src/types/smart-routing.ts` | Smart Routing 型別定義 |
| `docker/nextjs/src/messages/{locale}.json` | 翻譯檔（`imageUpload`、`kbSelector`、`smartRouting` 命名空間） |
