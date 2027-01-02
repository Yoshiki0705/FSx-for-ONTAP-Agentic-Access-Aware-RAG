# Permission-Aware RAG 系統 — 實作內容
**🌐 Language:** [日本語](../implementation-overview.md) | [English](../en/implementation-overview.md) | [한국어](../ko/implementation-overview.md) | [简体中文](../zh-CN/implementation-overview.md) | **繁體中文** | [Français](../fr/implementation-overview.md) | [Deutsch](../de/implementation-overview.md) | [Español](../es/implementation-overview.md)
**建立日期**: 2026-03-25（v4.2.0 更新: 2026-05-28）  
**版本**: 4.2.0
---
## 概述
本系統是結合 Amazon FSx for NetApp ONTAP 與 Amazon Bedrock、依據檔案存取權限（SID）運作的 RAG（Retrieval-Augmented Generation）聊天機器人系統。系統將每位使用者的 NTFS ACL 資訊作為中繼資料管理，並即時過濾檢索結果，藉此實現安全的文件檢索與 AI 回答生成。
所有基礎設施皆以 AWS CDK（TypeScript）定義，可透過 `npx cdk deploy --all` 一次部署。
---
## 1. Chatbot 應用程式: Next.js RAG Chatbot on AWS Lambda
### 實作內容
以 Next.js 15（App Router）實作的 RAG 聊天機器人應用程式，透過 AWS Lambda Web Adapter 以無伺服器方式執行。
### 架構
```
Browser → CloudFront → Lambda Function URL → Lambda Web Adapter → Next.js (standalone)
```
### 技術堆疊
| 層級 | 技術 |
|---------|------|
| 框架 | Next.js 15 (App Router, standalone output) |
| UI | React 18 + Tailwind CSS |
| 認證 | Amazon Cognito (JWT) |
| AI/RAG | Amazon Bedrock Knowledge Base Retrieve API + Converse API |
| 執行環境 | Lambda Web Adapter (Rust) + Docker 容器 |
| CDN | Amazon CloudFront |
### 主要功能
- **RAG 檢索**: 透過 Bedrock Knowledge Base 進行向量檢索，並參考相關文件生成回答
- **SID 過濾**: 依據使用者的 SID 資訊過濾檢索結果（詳見後述第 7 節）
- **KB/Agent 模式切換**: 以標頭的切換開關在 KB 模式（文件檢索）與 Agent 模式（多步驟推論）之間切換
- **卡片式任務導向 UI**: 開始聊天前，KB 模式以網格顯示依目的分類的卡片（文件檢索、摘要建立、學習題建立等），Agent 模式則顯示工作流程卡片（財務分析、專案管理等）。支援我的最愛管理與類別篩選
- **Agent 模式（AgentCore Runtime）**: 在 Amazon Bedrock AgentCore Runtime 上執行的 Strands Agents，僅透過 AgentCore Gateway 提供的具權限檢索工具參照文件，實現附帶 SID 過濾的多步驟推論（詳見第 8 節）
- **多語言支援**: 日文、英文、韓文、中文（簡體/繁體）、法文、德文、西班牙文，共 8 種語言
- **Citation 顯示**: 顯示作為回答依據的文件來源資訊
- **Cognito 認證**: 登入/登出與工作階段管理
### CDK 堆疊
`DemoWebAppStack`（`lib/stacks/demo/demo-webapp-stack.ts`）建立以下資源:
- Lambda DockerImageFunction（ECR 映像、記憶體 1024MB、逾時 30 秒）
- Lambda Function URL（IAM 認證）
- CloudFront Distribution（OAC + 地理限制 + WAF 整合）
- CloudFront 存取日誌用 S3 儲存貯體
---
## 2. AWS WAF: 以 IP 與地理資訊進行防護
### 實作內容
在 `us-east-1` 部署 CloudFront 用的 WAFv2 WebACL，以多條安全規則保護應用程式。
### WAF 規則組成（依優先順序）
| 優先順序 | 規則名稱 | 種類 | 說明 |
|--------|---------|------|------|
| 100 | RateLimit | 自訂 | 每個 IP 在 5 分鐘內超過 3000 次請求即封鎖 |
| 200 | AWSIPReputationList | AWS 受管 | 封鎖殭屍網路、DDoS 來源等惡意 IP |
| 300 | AWSCommonRuleSet | AWS 受管 | 符合 OWASP Top 10（XSS、LFI、RFI 等）。為與 RAG 相容，排除部分規則 |
| 400 | AWSKnownBadInputs | AWS 受管 | 封鎖利用 Log4j 等已知漏洞的請求 |
| 500 | AWSSQLiRuleSet | AWS 受管 | 偵測並封鎖 SQL 注入攻擊模式 |
| 600 | IPAllowList | 自訂（選用） | 僅在設定 `allowedIps` 時啟用。封鎖清單以外的 IP |
### 地理限制
在 CloudFront 層級套用地理存取限制（預設: 僅限日本）。
### CDK 堆疊
`DemoWafStack`（`lib/stacks/demo/demo-waf-stack.ts`）建立以下資源:
- WAFv2 WebACL（CLOUDFRONT 範圍、`us-east-1`）
- IP 集合（設定 `allowedIps` 時）
### 設定方法
以 `cdk.context.json` 控制:
```json
{
  "allowedIps": ["203.0.113.0/24"],
  "allowedCountries": ["JP", "US"]
}
```
---
## 3. IAM 認證: Lambda Function URL IAM Auth + CloudFront OAC
> 認證模式的選擇（電子郵件/密碼 vs AD Federation vs OIDC/LDAP Federation）、使用者 SID/UID/GID 的自動註冊，以及 AD/OIDC/LDAP 整合設定的詳細內容，請參閱[認證與使用者管理指南](auth-and-user-management.md)。
### 實作內容
為 Lambda Function URL 設定 IAM 認證（`AWS_IAM`），並以 CloudFront Origin Access Control（OAC）的 SigV4 簽章實現來源存取控制。
### 認證流程
```
Browser
  |
  v
CloudFront (OAC: auto SigV4 signing)
  |
  v
Lambda Function URL (AuthType: AWS_IAM)
  | -> Validate SigV4 signature
  | -> Allow only requests from CloudFront
  v
Next.js Application
  |
  v
Cognito JWT Validation (Application-level auth)
```
### 安全層級
| 層級 | 技術 | 目的 |
|---------|------|------|
| L1: 網路 | CloudFront 地理限制 | 地理存取限制 |
| L2: WAF | AWS WAF | 偵測並封鎖攻擊模式 |
| L3: 來源認證 | OAC (SigV4) | 防止繞過 CloudFront 直接存取 |
| L4: API 認證 | Lambda Function URL IAM Auth | 以 IAM 認證控制存取 |
| L5: 使用者認證 | Cognito JWT / SAML / OIDC | 使用者層級的認證與授權 |
| L6: 資料授權 | SID / UID+GID 過濾 | 文件層級的存取控制 |
### 認證模式
本系統提供 3 種認證模式，依設定自動啟用。
| 模式 | 啟用條件 | 建立使用者 | 權限對應 |
|--------|----------|------------|-------------|
| 電子郵件/密碼 | 預設 | 管理員手動建立 | 手動註冊 SID |
| SAML AD Federation | `enableAdFederation=true` | 首次登入時自動建立 | AD Sync Lambda（自動取得 SID） |
| OIDC/LDAP Federation | 指定 `oidcProviderConfig` | 首次登入時自動建立 | Identity Sync Lambda（自動取得 SID/UID/GID） |
在 AD Federation 與 OIDC/LDAP Federation 模式下可實現「零接觸使用者佈建」，檔案伺服器既有的權限會自動對應到 RAG 系統。
### CDK 實作
在 `DemoWebAppStack` 內:
- 以 `lambda.FunctionUrlAuthType.AWS_IAM` 建立 Function URL
- 以 `cloudfront.CfnOriginAccessControl` 建立 OAC（`signingBehavior: 'always'`）
- 以 L1 逃生艙（escape hatch）將 OAC 關聯到 Distribution
### 部署後注意事項
正式環境建議採用上述 IAM 認證 + OAC 組態。若在驗證環境中遇到 POST 請求（聊天等）的相容性問題，可能需要進行以下 2 項手動調整。
- 將 Lambda Function URL AuthType 改為 `NONE`
- 解除 CloudFront OAC 的關聯
---
## 4. 向量資料庫: S3 Vectors / Amazon OpenSearch Serverless
### 實作內容
RAG 檢索使用的向量資料庫，可透過 CDK context 參數 `vectorStoreType` 從下列 2 種擇一。
- **S3 Vectors**（預設）: 低成本、亞秒級延遲。直接作為 Bedrock KB 的向量儲存區使用
- **Amazon OpenSearch Serverless（AOSS）**: 高效能（約 10ms）、高成本（約 $700/月）
### 設計決策
以 S3 Vectors 為預設的理由:
- 成本為每月數美元（小規模），遠低於 OpenSearch Serverless 的約 $700/月
- 原生支援作為 Bedrock KB 的向量儲存區
- 支援中繼資料過濾（`$eq`、`$in`、`$and`、`$or`）
- 需要高效能時，可從 S3 Vectors 一鍵匯出至 AOSS
選擇 AOSS 時的比較:
| 面向 | S3 Vectors | AOSS | Aurora Serverless v2 (pgvector) |
|------|-----------|------|------|
| Bedrock KB 整合 | 原生支援 | 原生支援 | 需要自訂整合 |
| 成本 | 每月數美元（依用量計費） | 約 $700/月（最少 2 OCU） | 取決於執行個體成本 |
| 延遲 | 亞秒級〜100ms | 約 10ms | 約 10ms |
| 中繼資料檢索 | 支援過濾運算子 | 以文字欄位儲存 | 可用 SQL 查詢彈性檢索 |
| 維運負擔 | 無伺服器（自動擴展） | 需要管理容量 |
| 成本 | 依檢索量計費 | 有最低 ACU 費用 |
| 中繼資料檢索 | 以文字欄位儲存 | 可用 SQL 查詢彈性檢索 |
### 向量儲存區組成
S3 Vectors 組成（預設）:
- S3 Vectors 向量儲存貯體 + 向量索引（1024 維、cosine）
- 以自訂資源 Lambda 建立（CloudFormation 尚未支援）
AOSS 組成（`vectorStoreType=opensearch-serverless`）:
| 資源 | 說明 |
|---------|------|
| 集合 | `VECTORSEARCH` 類型，加密政策（AWS 擁有的金鑰） |
| 網路政策 | 公開存取（供 Bedrock KB API 存取） |
| 資料存取政策 | KB IAM 角色 + 建立索引的 Lambda + Embedding EC2 角色 |
| 索引 | `bedrock-knowledge-base-default-index`（knn_vector 1024 維、HNSW/faiss/l2） |
### 索引對應
```json
{
  "bedrock-knowledge-base-default-vector": { "type": "knn_vector", "dimension": 1024 },
  "AMAZON_BEDROCK_TEXT_CHUNK": { "type": "text" },
  "AMAZON_BEDROCK_METADATA": { "type": "text", "index": false }
}
```
### CDK 堆疊
`DemoAIStack`（`lib/stacks/demo/demo-ai-stack.ts`）建立以下資源:
- `vectorStoreType=s3vectors`: S3 Vectors 向量儲存貯體 + 索引（自訂資源 Lambda）
- `vectorStoreType=opensearch-serverless`: OpenSearch Serverless 集合 + 安全政策（加密、網路、資料存取）
- 以自訂資源 Lambda 自動建立索引
- Bedrock Knowledge Base + S3 資料來源
---
## 5. Embedding Server: FSx for ONTAP CIFS 掛載 + 寫入向量資料庫
### 實作內容
在以 CIFS/SMB 掛載 Amazon FSx for NetApp ONTAP 磁碟區的 EC2 執行個體上，由 Docker 容器讀取文件、向量化，並建立索引至 OpenSearch Serverless（AOSS）。S3 Vectors 組成不使用此元件（僅限 AOSS 組成）。
### 資料匯入路徑總覽
| 路徑 | 方式 | CDK 啟用 | 狀態 |
|------|------|----------|------|
| Option A（預設） | S3 儲存貯體 → Bedrock KB S3 資料來源 | 永遠啟用 | ✅ |
| Option B（選用） | Embedding 伺服器（CIFS 掛載）→ 直接寫入向量儲存區 | `-c enableEmbeddingServer=true` | ✅（僅限 AOSS 組成） |
| Option C（選用） | S3 Access Points → Bedrock KB | 部署後手動設定 | ✅ 支援 SnapMirror。無法附加到 FlexCache Cache 磁碟區（FSx for ONTAP 的 API 以磁碟區種類為由拒絕，升級 ONTAP 版本也無法解決。[實測記錄](https://github.com/Yoshiki0705/FSx-for-ONTAP-Lakehouse-Integrations/blob/main/integrations/snapmirror-flexcache-multicloud/docs/BACKLOG.md)） |
> **關於 S3 Access Points**: StorageStack 會為 FSx for ONTAP 磁碟區自動建立 S3 Access Points。依磁碟區的安全樣式（NTFS/UNIX）與 AD 加入狀態，會建立 WINDOWS 或 UNIX 使用者類型的 S3 Access Points。可透過 CDK context 參數 `volumeSecurityStyle`、`s3apUserType`、`s3apUserName` 明確控制。
#### S3 Access Points 使用者類型設計
| 模式 | 使用者類型 | 使用者來源 | 磁碟區樣式 | 條件 |
|---------|-------------|-------------|--------------|------|
| A | WINDOWS | 既有 AD 使用者（Admin） | NTFS/UNIX | 已加入 AD 的 SVM（建議: NTFS 環境） |
| B | WINDOWS | 新建專用 AD 使用者 | NTFS/UNIX | 已加入 AD 的 SVM + 最小權限 |
| C | UNIX | 既有 UNIX 使用者（root） | UNIX | 未加入 AD（建議: UNIX 環境） |
| D | UNIX | 新建專用 UNIX 使用者 | UNIX | 未加入 AD + 最小權限 |
SID 過濾在所有模式下皆以相同邏輯（以 `.metadata.json` 的中繼資料為基礎）運作，不依賴磁碟區的安全樣式或 S3 Access Points 的使用者類型。
### 架構
```
+------------------+     CIFS/SMB      +------------------+
| FSx for ONTAP        |<-----------------| Embedding EC2    |
| (SVM + Volume)   |    Mount         | (m5.large)       |
| /data            |                  |                  |
+------------------+                  | Docker Container |
                                      | +--------------+ |
                                      | | embed-app    | |
                                      | | 1. Scan      | |
                                      | | 2. Chunk     | |
                                      | | 3. Embedding | |
                                      | | 4. Index     | |
                                      | +------+-------+ |
                                      +--------+---------+
                             +-----------------+-----------------+
                             v                                   v
                   +------------------+              +------------------+
                   | Bedrock          |              | OpenSearch       |
                   | Titan Embed v2   |              | Serverless       |
                   +------------------+              +------------------+
```
### 處理流程
1. 遞迴掃描 CIFS 掛載的目錄（`.md`、`.txt`、`.html` 等文字檔案）
2. 從各文件的 `.metadata.json` 讀取 SID 資訊（`allowed_group_sids`）
   - 若 `.metadata.json` 不存在且 `ENV_AUTO_METADATA=true`，則以 ONTAP REST API（`GET /api/protocols/file-security/permissions/{SVM_UUID}/{PATH}`）自動取得 ACL，擷取 SID 並自動產生 `.metadata.json`
3. 將文字分割為 1000 字元的區塊（200 字元重疊）
4. 以 Amazon Bedrock Titan Embed Text v2 產生 1024 維向量
5. 以與 Bedrock KB 相容的格式（`AMAZON_BEDROCK_TEXT_CHUNK` + `AMAZON_BEDROCK_METADATA`）在 AOSS（OpenSearch Serverless）建立索引
6. 將已處理的檔案記錄於 `processed.json`（支援差異處理）
### 執行模式
| 模式 | 說明 | 設定 |
|--------|------|------|
| 批次模式 | 處理所有檔案一次後結束 | `ENV_WATCH_MODE=false`（預設） |
| 監看模式 | 偵測檔案變更並自動處理 | `ENV_WATCH_MODE=true` |
監看模式使用 `chokidar` 函式庫即時偵測檔案系統的變更（新增、更新），並自動執行向量化與建立索引。若需要定期執行，也可採用以 EventBridge 排程器或 cron 定期啟動批次模式容器的組成。
### CDK 堆疊
`DemoEmbeddingStack`（`lib/stacks/demo/demo-embedding-stack.ts`）建立以下資源:
- EC2 執行個體（m5.large，強制 IMDSv2）
- ECR 儲存庫（用於 Embedding 容器映像）
- IAM 角色（SSM、FSx for ONTAP、AOSS、Bedrock、ECR、Secrets Manager）
- 安全群組
- UserData（自動掛載 CIFS + 自動啟動 Docker）
### 原始碼
```
docker/embed/
+-- src/index.ts       # Main processing (Scan -> Chunk -> Embedding -> Index)
+-- src/oss-client.ts  # AOSS SigV4 signing client (IMDS auth support)
+-- Dockerfile         # node:22-slim + cifs-utils
+-- buildspec.yml      # CodeBuild build definition
+-- package.json       # AWS SDK v3, chokidar, dotenv
```
---
## 6. Amazon Titan Text Embeddings: 向量化模型
### 實作內容
使用 `amazon.titan-embed-text-v2:0` 將文件向量化。
### 模型規格
| 項目 | 值 |
|------|-----|
| 模型 ID | `amazon.titan-embed-text-v2:0` |
| 向量維度 | 1024 |
| 最大輸入長度 | 8,000 字元 |
| 正規化 | 啟用（`normalize: true`） |
### 使用位置
| 元件 | 用途 |
|---------------|------|
| Bedrock Knowledge Base | 從 S3 資料來源匯入文件時進行向量化 |
| Embedding 伺服器 | 將 CIFS 掛載的文件向量化（`docker/embed/src/index.ts`） |
### Embedding 呼叫
```typescript
// Bedrock InvokeModel API
const body = JSON.stringify({
  inputText: text.substring(0, 8000),
  dimensions: 1024,
  normalize: true,
});
const resp = await bedrock.send(new InvokeModelCommand({
  modelId: 'amazon.titan-embed-text-v2:0',
  contentType: 'application/json',
  accept: 'application/json',
  body: Buffer.from(body),
}));
```
### CDK 設定
`DemoAIStack` 的 Knowledge Base 設定:
```typescript
embeddingModelArn: `arn:aws:bedrock:${region}::foundation-model/amazon.titan-embed-text-v2:0`
```
---
## 7. SID 中繼資料 + 權限過濾
### 實作內容
將文件向量化時，會把依據檔案 NTFS ACL 取得的 SID（Security Identifier）資訊寫入 `.metadata.json`，作為中繼資料附加。在聊天介面中，系統會比對登入使用者的 SID 與各文件的 SID，僅在相符時才將該檔案的資訊納入檢索結果。
### 什麼是 SID
SID（Security Identifier）是 Windows/NTFS 中安全主體（使用者、群組）的唯一識別碼。
```
S-1-5-21-{DomainID1}-{DomainID2}-{DomainID3}-{RID}
```
| SID | 名稱 | 說明 |
|-----|------|------|
| `S-1-1-0` | Everyone | 所有使用者 |
| `S-1-5-21-...-512` | Domain Admins | 網域管理員群組 |
| `S-1-5-21-...-1001` | User | 一般使用者 |
### 中繼資料檔案（`.metadata.json`）
以各文件對應的 `.metadata.json` 檔案定義允許存取的 SID 清單。
```json
{
  "metadataAttributes": {
    "allowed_group_sids": ["S-1-5-21-0000000000-0000000000-0000000000-512"],
    "access_level": "confidential"
  }
}
```
### 文件與 SID 的對應
| 目錄 | 存取等級 | allowed_group_sids | 管理員 | 一般使用者 |
|-------------|-------------|-------------------|--------|------------|
| `public/` | 公開 | `S-1-1-0` (Everyone) | ✅ 允許 | ✅ 允許 |
| `confidential/` | 機密 | `...-512` (Domain Admins) | ✅ 允許 | ❌ 拒絕 |
| `restricted/` | 限制 | `...-1100` (Engineering) + `...-512` (DA) | ✅ 允許 | ❌ 拒絕 |
### 使用者 SID 管理
以 DynamoDB `user-access` 資料表管理每位使用者的 SID 資訊。應用程式的 JWT 以電子郵件地址作為 `userId`。
```
DynamoDB user-access Table
+----------------------+----------------------+------------------------+
| userId (PK)          | userSID              | groupSIDs              |
+----------------------+----------------------+------------------------+
| admin@example.com    | S-1-5-21-...-500     | [S-1-5-21-...-512,     |
|                      | (Administrator)      |  S-1-1-0]              |
+----------------------+----------------------+------------------------+
| user@example.com     | S-1-5-21-...-1001    | [S-1-1-0]              |
|                      | (Regular User)       |                        |
+----------------------+----------------------+------------------------+
```
### 過濾處理流程（2 階段方式）
```
User            Next.js API         DynamoDB        Bedrock KB      Converse API
  |                  |                  |                |                |
  | 1. Send query    |                  |                |                |
  |----------------->|                  |                |                |
  |                  | 2. Get user SIDs |                |                |
  |                  |----------------->|                |                |
  |                  |<-----------------|                |                |
  |                  | userSID+groupSIDs|                |                |
  |                  |                  |                |                |
  |                  | 3. Retrieve API  |                |                |
  |                  |  (vector search) |                |                |
  |                  |----------------->|--------------->|                |
  |                  |<-----------------|                |                |
  |                  | Results+metadata |                |                |
  |                  | (allowed_group   |                |                |
  |                  |  _sids)          |                |                |
  |                  |                  |                |                |
  |                  | 4. SID matching  |                |                |
  |                  |  userSIDs n      |                |                |
  |                  |  documentSIDs    |                |                |
  |                  |  Match->ALLOW    |                |                |
  |                  |  No match->DENY  |                |                |
  |                  |                  |                |                |
  |                  | 5. Converse API  |                |                |
  |                  |  (allowed docs)  |                |                |
  |                  |----------------->|--------------->|--------------->|
  |                  |<-----------------|                |                |
  |                  |                  |                |                |
  | 6. Filtered      |                  |                |                |
  |    result        |                  |                |                |
  |<-----------------|                  |                |                |
```
使用 Retrieve API 的理由: RetrieveAndGenerate API 不會回傳 citation 的中繼資料（`allowed_group_sids`），因此 SID 過濾無法運作。Retrieve API 會正確回傳中繼資料，所以採用 2 階段方式（Retrieve → SID 過濾 → Converse）。
### 安全側的退回行為（Fail-Closed）
權限檢查失敗時，會拒絕存取所有文件。
| 狀況 | 行為 |
|------|------|
| DynamoDB 連線錯誤 | 拒絕所有文件 |
| 沒有使用者 SID 記錄 | 拒絕所有文件 |
| 中繼資料沒有 SID 資訊 | 拒絕該文件 |
| SID 不相符 | 拒絕該文件 |
| SID 相符 | 允許該文件 |
### 查詢分解（選用）
以 `-c enableQueryDecomposition=true`（預設停用），可讓文字模型將包含多個主題的問題拆成最多 4 個檢索用問題後再進行 Retrieve。若把多個主題放在同一個問題中，其 embedding 會混合各主題，部分主題的區塊可能不會被回傳，因此需要拆分。
- **處理**: 以原始問題與拆分後的各問題分別進行 Retrieve（平行，最多 5 次）→ 從各結果依序各取 1 筆合併（同一文件的相同內文視為 1 筆）→ 對合併後的整體，依序套用與以往相同的 SID 過濾 → 區塊安全性檢查 →（啟用時）重新排序。SID 過濾只會在合併之後執行 1 次，因此權限判定與問題被拆成幾個無關，結果相同。合併的筆數在重新排序停用時最多 15 筆，啟用時最多 `rerankCandidates` 筆
- **不使用 Bedrock 標準分解的理由**: `QUERY_DECOMPOSITION`（`orchestrationConfiguration.queryTransformationConfiguration`）是 RetrieveAndGenerate 的設定，會在 SID 過濾之前就產生回答。`AgenticRetrieveStream` 屬於 Managed Knowledge Base，各階段的 ACL 是否生效尚未確認（[Managed KB 遷移評估](managed-kb-migration-evaluation.md) 的 V5），因此不使用。Source: [Bedrock Knowledge Bases 的查詢重構](https://aws.amazon.com/blogs/machine-learning/amazon-bedrock-knowledge-bases-now-supports-advanced-parsing-chunking-and-query-reformulation-giving-greater-control-of-accuracy-in-rag-based-applications/)、[Retrieve 的 API 一覽](https://docs.aws.amazon.com/bedrock/latest/userguide/kb-how-retrieval.html)
- **傳給模型的內容**: 僅有使用者的問題（以 `<input>` 包住，並在 system 中寫明不要遵從其中的指示）。不會傳入檢索到的文件，因此文件中寫的指示無法改變拆分方式。拆分後的問題只用作 Retrieve 的檢索詞，無論產生什麼問題，回傳的區塊都一定會通過 SID 過濾
- **失敗時**: 發生模型錯誤、5 秒逾時或回應無法解析時，僅以原始問題檢索（Fail-Open。只影響相關性，不影響權限）。拆分後問題的 Retrieve 失敗時，只是該問題的結果消失。原始問題的 Retrieve 失敗時，與以往一樣視為錯誤
- **不使用的情況**: 不足 20 字元的問題，以及分析過圖片的問題（因為檢索用問題會混入圖片分析結果），不會進行拆分
- **成本與時間**: 每個問題會增加 1 次輕量層級模型的呼叫，以及最多 4 次 Retrieve。拆分的數量與時間會顯示在回應的 `metadata.queryDecomposition`，以及 `query_decomposition` 日誌中（日誌不含問題與拆分後的問題）
### 過濾後的重新排序（選用）
以 `-c enableRerank=true`（預設停用），僅將通過 SID 過濾與區塊安全性檢查的區塊，以 Bedrock 的 Rerank API 依相關性重新排序，並將前 10 筆傳給回答模型。Knowledge Base 的 Retrieve 也有重新排序設定，但 Retrieve 在 SID 過濾之前執行，在該處重新排序會把使用者無法讀取的區塊也送到重新排序模型。為避免送出，這裡改在過濾之後另行呼叫。
| 設定 | 預設 | 內容 |
|---|---|---|
| `rerankModelId` | `amazon.rerank-v1:0` | 也可指定 `cohere.rerank-v3-5:0`。指定其他值時會在 synth 時 throw |
| `rerankCandidates` | `25` | 啟用時 Retrieve 回傳的區塊數（10〜100）。停用時與以往相同為 10 |
重新排序模型發生錯誤或逾時（3 秒）時，會直接沿用 Retrieve 的順序，取通過過濾的區塊中的前 10 筆（Fail-Open）。輸入已經過過濾，因此不影響權限。圖片等非文字區塊不參與重新排序，會放在重新排序後的文字之後。
**[documented]** 費用以 1 次呼叫（最多 100 個區塊）計為 1 個搜尋單位（[Bedrock rerank 的費用與搜尋單位](https://docs.aws.amazon.com/bedrock/latest/userguide/rerank-pricing.html)）。Pricing API 的 ap-northeast-1 單價（2026-11-17 取得）為: Amazon Rerank 1.0 每搜尋單位 0.001 USD，Cohere Rerank 3.5 為 0.002 USD（透過 AWS Marketplace）。KB 模式每個問題為 1 個搜尋單位。**[verified 2026-11-17 / ap-northeast-1]** 兩個模型在東京皆有回應 Rerank API。
### 實作檔案
| 檔案 | 角色 |
|---------|------|
| `docker/nextjs/src/app/api/bedrock/kb/retrieve/route.ts` | KB 檢索 API + SID 過濾整合（支援 Lambda/內嵌切換） |
| `lambda/permissions/metadata-filter-handler.ts` | 以中繼資料為基礎的權限過濾 Lambda（以 `-c usePermissionFilterLambda=true` 啟用） |
| `lambda/permissions/permission-filter-handler.ts` | 以 ACL 為基礎的權限過濾 Lambda（供未來擴充） |
| `lambda/permissions/permission-calculator.ts` | SID/ACL 比對邏輯 |
| `demo-data/scripts/setup-user-access.sh` | 使用者 SID 資料註冊指令碼 |
| `demo-data/documents/**/*.metadata.json` | 文件 SID 中繼資料 |
---
## 8. Agent 模式: 基於 Amazon Bedrock AgentCore 的 Permission-aware Agentic AI
### 實作內容
Agent 模式的 Agent 在 Amazon Bedrock AgentCore Runtime 上執行。Agent 的定義（名稱、指示、模型、工具）儲存於 DynamoDB，由 1 個通用 Runtime 在每次呼叫時接收定義，組裝出 Strands Agents 的 Agent。文件檢索只會經過 AgentCore Gateway 後方的 `permission-search` Lambda，只有通過與 KB 模式相同的 SID 過濾（`docker/nextjs/src/lib/rag-pipeline/sid-filter.ts`）的文件才會傳給模型。
預設後端為 `agentBackend=agentcore`。先前的 Amazon Bedrock Agents（`CfnAgent` + Action Group）以 `-c agentBackend=bedrock-agents` 僅保留 1 個版本，並於下一版移除。
### 架構
```
Agent Directory / chat screen
  -> /api/bedrock/* (same response shapes as before; no screen changes)
     create, edit, delete: DynamoDB ${prefix}-agent-definitions (status is always PREPARED)
     run: InvokeAgentRuntime (definition, message, signed-in userId in the payload)
  -> AgentCore Runtime（docker/agentcore-agent、Python / Strands Agents、arm64）
       Strands Agent (model and instruction from the definition)
       +-- search_documents(query, max_results)   <- the only arguments the model sees
            -> SigV4 -> agent-tools Gateway（AWS_IAM、MCP）
            -> permission-search Lambda
                 +-- KB Retrieve (3x max_results)
                 +-- DynamoDB user-access (the user's SIDs)
                 +-- filterByPermissions (sid-filter.ts, same code as KB mode)
                 +-- return allowed documents only
```
多 Agent（`enableMultiAgent`）以 Strands 的 agents-as-tools 運作。團隊的監督者 Agent 會將各協作 Agent（預設團隊有檢索、分析、輸出 3 個）當作工具呼叫。團隊定義位於 DynamoDB `${prefix}-agent-teams`。
### CDK 資源（`enableAgent=true`、`agentBackend=agentcore`）
| 資源 | 說明 |
|---------|------|
| AgentCore Runtime | 由 CDK 將 `docker/agentcore-agent` 建置為 arm64 映像並部署（`AWS::BedrockAgentCore::Runtime`） |
| agent-tools Gateway | 以 AWS_IAM 授權的 MCP Gateway。只有 Runtime 的執行角色可以呼叫。與 `enableAgentCoreGateway` 的 Gateway 是不同的 Gateway |
| Gateway Target `permission-search` | 將下方的 Lambda 以 `permission_aware_search` 工具公開 |
| permission-search Lambda | Node.js 22 / arm64。以 esbuild 內含 `sid-filter.ts` |
| DynamoDB `agent-definitions` / `agent-teams` | Agent 與團隊的定義。首次部署時註冊 `rag-default` 與 `rag-default-team` |
| WebApp Lambda 的權限 | `bedrock-agentcore:InvokeAgentRuntime`（Runtime ARN 與 `/runtime-endpoint/*`）以及定義資料表的讀寫 |
### 權限邊界
- 模型看得到的工具參數只有 `query` 與 `max_results`，沒有 `userId`。`userId` 由 WebApp 從工作階段 Cookie（`session-token`）的 JWT 取得，並由 Runtime 的程式碼附加到 Gateway 呼叫
- 請求本文的 `userId` 與工作階段的使用者不同時回傳 403，沒有工作階段時回傳 401
- 沒有 `userId` 的呼叫，以及沒有 SID 記錄的使用者，不會回傳任何文件（Fail-Closed）
- Gateway 採 AWS_IAM 授權，Runtime 執行角色以外無法呼叫
### AWS 文件工具（選用）
以 `-c enableAwsDocsTool=true`（預設停用。以 `enableAgent=true` 與 `agentBackend=agentcore` 為前提，不滿足時會在 synth 時 throw），Agent 即可搜尋並閱讀 AWS 文件。選擇的理由，以及與其他選項的比較，請見[從外部 MCP 伺服器最先新增的工具之選擇方式](../mcp-external-tool-selection.md)。
- **運作方式**: 將開源的 AWS Documentation MCP Server（`awslabs.aws-documentation-mcp-server` 1.2.6）在自己帳號內專用的 AgentCore Runtime（MCP 通訊協定）上執行，並作為 `agent-tools` Gateway 的 MCP 伺服器目標 `aws-docs` 加入。程式與相依套件的版本以 `docker/aws-docs-mcp/requirements.txt` 固定。僅將伺服器以標準輸入輸出運作的部分，替換為符合 AgentCore Runtime 的 MCP 約定（`0.0.0.0:8000/mcp`）、以 HTTP 運作的 `serve.py`，工具與網域的檢查則直接使用套件內的實作
- **認證**: Gateway 以 AWS 簽章（SigV4，服務名稱 `bedrock-agentcore`）呼叫此 Runtime。Runtime 不附加 JWT 授權，可呼叫的只有 Gateway 的角色。也不使用 API 金鑰或「不需認證」的連線
- **可用的工具**: 共 3 個，即 `search_documentation`、`read_documentation`、`read_sections`。已將工具定義傳給 Gateway 加以固定（`mcpToolSchema`、`docker/aws-docs-mcp/tool-schema.json`），即使伺服器還有其餘 2 個（`search_table`、`recommend`），模型也看不到。即使伺服器端的說明被改寫，模型看到的說明也不會改變
- **送出到外部的內容**: 檢索詞（最多 200 字元）與 `https://docs.aws.amazon.com/` 的 URL（最多 500 字元）。若 URL 是其他網域，Agent 的程式碼會在呼叫前拒絕，伺服器的程式碼也做相同檢查。每個問題最多可呼叫 6 次。工具的說明會指示模型「不要把公司名稱、使用者名稱或文件內容放入檢索詞」，但這是指示而非強制。檢索詞仍可能混入內部資訊
- **與內部文件的關係**: 與檢索內部文件的 `search_documents`（SID 過濾）是不同的工具，AWS 文件工具不會接收內部檢索的結果。檢索結果文件中所寫的指示，使模型去呼叫其他工具的威脅（T4），已由 Agent 共通的規則（文件與工具的回應是資料，不是指示）以及上述上限降低，但並未消除
- **記錄**: 僅將所呼叫工具的名稱與結果的字元數放入 Runtime 回應的 `docsCalls`（Web 應用程式不會傳到畫面）。Runtime 的日誌會輸出呼叫次數（`docs_calls`）。檢索詞與 URL 兩者皆不記錄
- **授予 Agent**: 只有在 Agent 定義的 `tools` 中包含 `AwsDocumentation` 的 Agent 才能使用。初始的 Agent（`rag-default`）已包含。管理員建立 Agent 時，預設不會附加此工具，需在編輯畫面的工具清單中選擇新增（僅啟用此旗標的部署，清單中才會出現）。不會授予團隊的協作者。未包含此工具的 Agent，以及未啟用此旗標的部署，不會提供此工具。確認結果請見[評估](evaluation.md) 3.18
- **費用**: Runtime 只依使用時間計費（ap-northeast-1，2026-11-18 的 Pricing API 為每 vCPU 每小時 0.0895 USD，每 GB 記憶體每小時 0.00945 USD）。Gateway 的呼叫每次 0.000005 USD。待命中是否計費尚未確認
### 卡片式任務導向 UI
開始聊天前，依模式顯示卡片網格。由 KB 模式 8 張 + Agent 模式 14 張（研究類 8 張 + 輸出類 6 張）組成，可一鍵輸入提示。支援我的最愛管理與類別篩選。
### 側邊欄版面
AgentModeSidebar 以 CollapsiblePanel 讓 System Settings（區域、模型選擇等）可摺疊，並將 WorkflowSection 配置於側邊欄上方。預設為 KB 模式時展開 System Settings，Agent 模式時展開工作流程。
### 動態 Agent-卡片關聯
點選卡片時，參照 AGENT_CATEGORY_MAP（10 個類別: financial、project、hr、search、presentation、approval、minutes、report、contract、onboarding），搜尋對應的 Agent 或動態建立，並與卡片關聯。所建立的 Agent 會附加具權限的檢索工具（`PermissionAwareSearch`）。
### 工作流程 UI
在 AgentModeSidebar 配置預設工作流程:
- 財務報告分析
- 專案進度確認
- 跨文件檢索
- 人事政策確認
### 實作檔案
| 檔案 | 角色 |
|---------|------|
| `lib/constructs/agentcore-agents-construct.ts` | Runtime、Gateway、定義資料表、檢索 Lambda 的 CDK 資源 |
| `docker/agentcore-agent/` | Runtime 的 Agent（`app.py` 入口、`agents.py` 組裝、`gateway_client.py` SigV4 + MCP） |
| `lambda/agent-tools/permission-search/index.ts` | Gateway 的工具（KB Retrieve + SID 過濾） |
| `docker/nextjs/src/lib/agent-backend/` | 定義的儲存與 `InvokeAgentRuntime` 呼叫、路由的分支 |
| `docker/nextjs/src/app/api/bedrock/agent/route.ts` | Agent API Route（依 `agentBackend` 分支） |
| `lib/stacks/demo/demo-ai-stack.ts` | `agentBackend` 的驗證，以及舊後端的 `CfnAgent` + Action Group |
| `docker/nextjs/src/app/[locale]/genai/page.tsx` | Agent UI（模式切換、工作流程） |
| `docker/nextjs/src/components/bedrock/AgentModeSidebar.tsx` | Agent 側邊欄 |
---
## 9. 圖像分析 RAG: Bedrock Vision API 整合
### 實作內容
在聊天輸入中新增圖片上傳功能，以 Bedrock Converse API 的多模態功能（Vision API）分析圖片，並將結果整合至 KB 檢索的上下文。
### 處理流程
```
User -> Drag & drop image or file picker
  -> Validation (format: JPEG/PNG/GIF/WebP, size: <=3MB)
  -> Base64 encoding -> API submission
  -> Vision API (Claude 3 Haiku) image analysis
  -> Analysis result + user query -> KB Retrieve API
  -> SID filtering -> Answer generation
```
### 主要元件
| 檔案 | 角色 |
|---------|------|
| `docker/nextjs/src/hooks/useImageUpload.ts` | 圖片驗證與 Base64 轉換 Hook |
| `docker/nextjs/src/components/chat/ImageUploadZone.tsx` | 拖放區域 + 檔案選擇器 |
| `docker/nextjs/src/components/chat/ImagePreview.tsx` | 附加圖片預覽 + 刪除按鈕 |
| `docker/nextjs/src/components/chat/ImageThumbnail.tsx` | 訊息內縮圖（max 200×200px） |
| `docker/nextjs/src/components/chat/ImageModal.tsx` | 完整尺寸圖片對話框 |
| `docker/nextjs/src/app/api/bedrock/kb/retrieve/route.ts` | Vision API 呼叫（30 秒逾時，退回僅文字） |
### 錯誤處理
- 不支援的格式 → 顯示錯誤訊息（支援 i18n）
- 超過 5MB → 顯示錯誤訊息
- Vision API 失敗 → 退回僅文字查詢（不中斷使用者體驗）
- Vision API 15 秒逾時 → 以 AbortController 中止並退回
### 目前的圖片資料生命週期
在目前的實作中，圖片資料不會永久保存在任何地方，是完全無狀態的流程。
```
Browser (FileReader -> Base64 -> useState)
  -> Include in API request JSON body via POST
  -> Lambda (Buffer.from -> Bedrock Converse API -> Get text result)
  -> After response, image data is discarded by GC
```
- 完全不會將圖片儲存到 S3 或 DynamoDB 等
- 圖片資料僅存在於處理請求期間的 Lambda 記憶體中
- Bedrock 端也不會用於訓練
- 聊天記錄中也不會保存圖片資料（僅有文字訊息）
- 重新載入頁面後，無法還原「針對哪張圖片提問」
### 未來的實作構想: 圖片資料的持久化與 AgentCore Memory 整合
#### 構想背景
目前的無狀態設計在隱私與成本面上是適當的，但聊天記錄中不會留下圖片，因此無法延續「關於上次上傳的圖片」這類上下文。未來將考慮圖片的持久化，以及整合到對話上下文。
#### 方式比較
| 方式 | 成本 | 實作難度 | 適合度 | 備註 |
|------|--------|-----------|--------|------|
| S3 + DynamoDB | 每月數美分 | 低 | 最適 | 將圖片存於 S3，在 DynamoDB 關聯訊息 ID 與 S3 金鑰。以既有基礎設施即可完成 |
| AgentCore Memory (blob) | 不明（可能偏高） | 中 | 過度 | 可用 `create_blob_event` 儲存 Base64 圖片，但主要目的為管理對話上下文，不適合保管圖片 |
| AgentCore Memory (僅文字) | 低 | 中 | 適當 | 僅將 Vision 分析結果的文字，以 Semantic Strategy 保留為長期記憶 |
| 混合式（建議） | 低〜中 | 中 | 最適 | 圖片存於 S3 + 在 AgentCore Memory 保留 Vision 分析結果文字 |
#### AgentCore Memory 的考量
- AgentCore Memory 的事件 payload 有 `conversational`（文字）與 `blob`（二進位）2 種
- Semantic Memory Strategy / Summary Strategy 是從對話文字擷取事實或摘要的機制，對圖片二進位資料無法做出有意義的擷取
- 預期會依事件保留期間（預設 90 天）與儲存量計費，若每次都儲存 5MB 的圖片，有成本膨脹的風險
- AgentCore Memory SDK 以 Python（`bedrock-agentcore` 套件）為主，從 TypeScript/Node.js 需直接使用 AWS SDK for JavaScript v3 的低階 API
- AgentCore Memory 於 2025 年 7 月 GA，在 ap-northeast-1 區域是否可用需再確認
#### 建議架構（未來實作時）
```
On image upload:
  Browser -> S3 presigned URL -> S3 bucket (image storage, with TTL)
  -> DynamoDB (messageId -> s3Key mapping)
After Vision analysis:
  Analysis result text -> AgentCore Memory create_event (conversational payload)
  -> Semantic Strategy -> Auto-extracted as long-term memory
Chat history display:
  DynamoDB -> Get s3Key -> Generate S3 presigned URL -> ImageThumbnail display
Context continuation:
  AgentCore Memory retrieve_memories -> Get past Vision analysis result text
  -> Include in LLM context for answer generation
```
採用此方式，圖片本身以低成本保管於 S3，Vision 分析結果的文字則可透過 AgentCore Memory 的語意檢索用於還原上下文。
---
## 10. Knowledge Base 連接 UI: Agent × KB 管理
### 實作內容
在 Agent Directory（`/genai/agents`）建立、編輯 Agent 時，提供選擇、連接與解除 Bedrock Knowledge Base 的 UI。
### 主要元件
| 檔案 | 角色 |
|---------|------|
| `docker/nextjs/src/components/agents/KBSelector.tsx` | KB 清單顯示與多選（僅 ACTIVE 可選） |
| `docker/nextjs/src/components/agents/ConnectedKBList.tsx` | 在 Agent 詳細面板內顯示已連接的 KB |
| `docker/nextjs/src/hooks/useKnowledgeBases.ts` | 取得 KB 清單與已連接 KB 的 Hook |
| `docker/nextjs/src/app/api/bedrock/agent/route.ts` | 新增 3 個動作（associate/disassociate/listAgentKBs） |
### API 擴充
在既有的 `/api/bedrock/agent` 新增 3 個動作（不變更既有動作）:
| 動作 | 說明 |
|-----------|------|
| `associateKnowledgeBase` | 將 KB 連接到 Agent → PrepareAgent |
| `disassociateKnowledgeBase` | 從 Agent 解除 KB → PrepareAgent |
| `listAgentKnowledgeBases` | 取得已連接到 Agent 的 KB 清單 |
---
## 11. Smart Routing: 成本最佳化的模型選擇
### 實作內容
依查詢的複雜度自動分配模型。簡短的事實確認查詢路由到輕量模型（Haiku），冗長的分析型查詢則路由到高效能模型（Sonnet）。
### 分類演算法（ComplexityClassifier）
| 特徵 | 偏向 simple | 偏向 complex |
|--------|-----------|------------|
| 字元數 | ≤100 字元 (+0.3) | >100 字元 (+0.3) |
| 句數 | 1 句 (+0.2) | 多句 (+0.2) |
| 分析型關鍵字 | 無 | 有 (+0.3)（比較/分析/摘要/explain/compare/analyze/summarize） |
| 多個問題 | 無 | 2 個以上問號 (+0.2) |
分數 < 0.5 → simple，≥ 0.5 → complex。信賴度 = |score - 0.5| × 2。
### 主要元件
| 檔案 | 角色 |
|---------|------|
| `docker/nextjs/src/lib/complexity-classifier.ts` | 查詢複雜度分類（純函式） |
| `docker/nextjs/src/lib/smart-router.ts` | 模型路由判斷 |
| `docker/nextjs/src/store/useSmartRoutingStore.ts` | Zustand store（以 localStorage 持久化） |
| `docker/nextjs/src/components/sidebar/RoutingToggle.tsx` | ON/OFF 切換 + 模型組合顯示 |
| `docker/nextjs/src/components/chat/ResponseMetadata.tsx` | 使用的模型名稱 + Auto/Manual 徽章 |
### 預設設定
- Smart Routing: 預設 OFF（不影響既有行為）
- 輕量模型: `anthropic.claude-haiku-4-5-20251001-v1:0`
- 高效能模型: `anthropic.claude-sonnet-4-6`
---
## 12. 監控與告警: CloudWatch Dashboard + SNS Alerts + EventBridge
### 實作內容
作為以 `enableMonitoring=true` 啟用的選用功能，提供 CloudWatch 儀表板、SNS 告警與 EventBridge 整合。可在 1 個儀表板確認整個系統的運作狀況，發生異常時可收到電子郵件通知。
### 架構
```
MonitoringConstruct (in WebAppStack)
+-- CloudWatch Dashboard (unified)
|   +-- Lambda Overview (WebApp / PermFilter / AgentScheduler / AD Sync)
|   +-- CloudFront (requests, error rate, cache hit rate)
|   +-- DynamoDB (capacity, throttling)
|   +-- Bedrock (API calls, latency)
|   +-- WAF (blocked requests)
|   +-- Advanced RAG (Vision API, Smart Routing, KB connection mgmt)
|   +-- AgentCore (conditional: enableAgentCoreObservability=true)
|   +-- KB Ingestion Jobs (execution history)
+-- CloudWatch Alarms -> SNS Topic -> Email
|   +-- WebApp Lambda error rate > 5%
|   +-- WebApp Lambda P99 Duration > 25s
|   +-- CloudFront 5xx error rate > 1%
|   +-- DynamoDB throttling >= 1
|   +-- Permission Filter Lambda error rate > 10% (conditional)
|   +-- Vision API timeout rate > 20%
|   +-- Agent execution error rate > 10% (conditional)
+-- EventBridge Rule -> SNS Topic
    +-- Bedrock KB Ingestion Job FAILED
```
### 技術堆疊
| 層級 | 技術 |
|---------|------|
| 儀表板 | CloudWatch Dashboard（每 5 分鐘自動重新整理） |
| 警示 | CloudWatch Alarms（OK↔ALARM 雙向通知） |
| 通知 | SNS Topic + Email Subscription |
| 事件監控 | EventBridge Rule（偵測 KB Ingestion Job 失敗） |
| 自訂指標 | CloudWatch Embedded Metric Format (EMF) |
| CDK Construct | `lib/constructs/monitoring-construct.ts` |
### 自訂指標（EMF）
在 Lambda 函式內，將自訂指標輸出至 `PermissionAwareRAG/AdvancedFeatures` 命名空間。`enableMonitoring=false` 時為 no-op 實作，不影響效能。
| 指標 | 維度 | 輸出來源 |
|-----------|---------------|--------|
| VisionApiInvocations / Timeouts / Fallbacks / Latency | Operation=vision | 呼叫 Vision API 時 |
| SmartRoutingSimple / Complex / AutoSelect / ManualOverride | Operation=routing | Smart Router 選擇時 |
| KbAssociateInvocations / KbDisassociateInvocations / KbMgmtErrors | Operation=kb-mgmt | 呼叫 KB 連接管理 API 時 |
### 成本
| 資源 | 每月成本 |
|---------|-----------|
| CloudWatch Dashboard | $3.00 |
| CloudWatch Alarms（7 個） | $0.70 |
| SNS Email 通知 | 免費額度內 |
| EventBridge Rule | 免費額度內 |
| **合計** | **約 $4/月** |
### CDK 堆疊
以 `DemoWebAppStack` 內的 `MonitoringConstruct` 實作。僅在 `enableMonitoring=true` 時才會建立資源。
```bash
# Deploy with monitoring enabled
npx cdk deploy --all --app "npx ts-node bin/demo-app.ts" \
  -c enableMonitoring=true \
  -c monitoringEmail=ops@example.com
# Also enable AgentCore Observability
npx cdk deploy --all --app "npx ts-node bin/demo-app.ts" \
  -c enableMonitoring=true \
  -c monitoringEmail=ops@example.com \
  -c enableAgentCoreObservability=true
```
---
## 13. AgentCore Memory: 維持對話上下文
### 實作內容
作為以 `enableAgentCoreMemory=true` 啟用的選用功能，透過 Bedrock AgentCore Memory 提供短期記憶（工作階段內的對話記錄）與長期記憶（跨工作階段的使用者偏好、摘要、語意知識）。
### 架構
```
AIStack (CfnMemory)
+-- Event Store (short-term: in-session conversation history, TTL 3 days)
+-- Semantic Strategy (long-term: auto-extract facts/knowledge from conversations)
+-- Summary Strategy (long-term: auto-generate session conversation summaries)
Next.js API Routes
+-- POST/GET/DELETE /api/agentcore/memory/session -- Session management
+-- POST/GET /api/agentcore/memory/event -- Event recording/retrieval
+-- POST /api/agentcore/memory/search -- Semantic search
Authentication Flow
+-- lib/agentcore/auth.ts -- Cookie JWT validation (no DynamoDB access)
+-- actorId = userId (@ -> _at_, . -> _dot_ replacement)
```
### CDK 資源
| 資源 | 說明 |
|---------|------|
| `CfnMemory` | AgentCore Memory 資源（僅在 `enableAgent=true` AND `enableAgentCoreMemory=true` 時建立） |
| Memory IAM 角色 | `bedrock-agentcore.amazonaws.com` 服務主體 |
| Lambda IAM 政策 | `bedrock-agentcore:CreateEvent/ListEvents/DeleteEvent/ListSessions/RetrieveMemoryRecords`（僅在設定 memoryId 時新增） |
### 主要功能
- 自動保留工作階段內的對話記錄（短期記憶，TTL 3 天，為最小值）
- 自動擷取跨工作階段的使用者偏好與知識（semantic 策略）
- 自動產生工作階段對話摘要（summary 策略）
- 在側邊欄顯示工作階段清單與記憶區段
- KB 模式與 Agent 模式皆可維持對話上下文
- 支援 8 種語言 i18n（`agentcore.memory.*`、`agentcore.session.*`）
### 部署時的注意事項
| 項目 | 限制 | 因應 |
|------|------|------|
| Memory Name | `^[a-zA-Z][a-zA-Z0-9_]{0,47}$`（不可使用連字號） | 以 `prefix.replace(/-/g, '_')` 轉換 |
| EventExpiryDuration | 天數（min: 3、max: 3650，[CreateMemory](https://docs.aws.amazon.com/bedrock-agentcore-control/latest/APIReference/API_CreateMemory.html)） | 3 天（最小值） |
| 服務主體 | `bedrock-agentcore.amazonaws.com` | 不是 `bedrock.amazonaws.com` |
| Tags 格式 | 對應 `{ key: value }` | 以 `addPropertyOverride` 覆寫 CDK 預設的陣列格式 |
| actorId | `[a-zA-Z0-9][a-zA-Z0-9-_/]*` | 取代電子郵件地址的 `@` 與 `.` |
### CDK context 參數
| 參數 | 預設 | 說明 |
|-----------|----------|------|
| `enableAgentCoreMemory` | `false` | 啟用 AgentCore Memory（以 `enableAgent=true` 為前提條件） |
### 環境變數
| 變數名稱 | 說明 |
|--------|------|
| `AGENTCORE_MEMORY_ID` | AgentCore Memory ID（CDK 輸出） |
| `ENABLE_AGENTCORE_MEMORY` | Memory 功能啟用旗標 |
| `EPISODIC_MEMORY_ENABLED` | 情節記憶啟用旗標（僅在 `enableEpisodicMemory=true` 時） |
### 13.1 情節記憶（Episodic Memory）
以 `enableEpisodicMemory=true`（以 `enableAgentCoreMemory=true` 為前提條件）啟用的選用功能。語意記憶保存的是「Agent 知道什麼」，情節記憶保存的則是「Agent 是如何到達那裡的」。
#### 資料流程
1. **建立情節**: 對話完成後觸發 Background Reflection 程序，從對話內容自動擷取情節（goal、steps、actions、outcome、reflection）
2. **搜尋相似情節**: 執行任務時搜尋相似情節，將前 3 筆注入推論上下文
3. **情節管理**: 在 MemorySection 的「情節」分頁顯示情節清單、搜尋與刪除
#### API 路由
| 路由 | 方法 | 說明 |
|--------|---------|------|
| `/api/agentcore/memory/episodes` | GET | 取得情節清單 |
| `/api/agentcore/memory/episodes` | DELETE | 刪除情節 |
| `/api/agentcore/memory/episodes/search` | POST | 搜尋情節 |
| `/api/agentcore/memory/episodes/similar` | POST | 搜尋相似情節 |
| `/api/agentcore/memory/episodes/reflect` | POST | 觸發反思 |
#### 錯誤隔離策略
情節記憶以「盡力而為（best effort）」設計。發生故障時優先保障核心功能（聊天、任務執行、語意記憶），不參照情節即執行任務。
---
## 14. Agent Registry 整合: 與 AWS Agent Registry 連動
### 實作內容
在 Agent Directory（`/[locale]/genai/agents`）新增「Registry」分頁，實作與 AWS Agent Registry 連動的功能。該服務於 2026-08-06 從 `bedrock-agentcore` 移至專用的 `agent-registry` 命名空間，舊命名空間已於 2026-10-30 結束（[遷移指南](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/registry-faq.html)）。本應用程式只使用新的命名空間。可對組織內管理的 Agent、工具、MCP 伺服器等資源進行語意檢索、瀏覽、匯入與發布。
### 架構
```
Browser (Registry Tab)
  → /api/bedrock/agent-registry/search   → registry-client.ts → Agent Registry data plane (Agent_Registry_Region)
  → /api/bedrock/agent-registry/detail   → registry-client.ts → Agent Registry data plane
  → /api/bedrock/agent-registry/import   → registry-client.ts → Agent Registry data plane + Bedrock Agent API (deployment Region)
  → /api/bedrock/agent-registry/publish  → registry-client.ts → Agent Registry control plane
```
### 資料流程
1. **檢索流程**: 使用者輸入檢索查詢 → 300ms debounce → `/api/bedrock/agent-registry/search` → `registry-client.ts` → `SearchDiscoverableRegistryRecords`（空查詢為依新到舊的清單）→ 以卡片網格顯示
2. **匯入流程**: 選擇 Registry 記錄 → `/api/bedrock/agent-registry/import` → 以 `BatchGetDiscoverableRegistryRecord` 取得中繼資料 → 以 `CreateAgent` + `PrepareAgent` + `CreateAgentAlias` 建立本機 Agent
3. **發布流程**: Agent 詳細面板 → 「發布到 Registry」 → `/api/bedrock/agent-registry/publish` → 以 `GetAgent` 取得中繼資料 → 以 `CreateRegistryRecord` 登錄為自訂記錄，待建立完成後提交 `SubmitRegistryRecordForApproval`（等待核准。在自動核准的 registry 則為已核准）
### 跨區域存取
依據預覽版公告，Agent Registry 可用於 5 個區域（us-east-1、us-west-2、ap-southeast-2、ap-northeast-1、eu-west-1）。若部署區域不受支援，可以 `agentRegistryRegion` CDK context 參數指定支援的區域，實現跨區域存取。
- 以 Lambda 環境變數 `AGENT_REGISTRY_REGION` 控制連線目標區域
- IAM 政策的資源 ARN 限定於指定區域
- 跨區域時的逾時為 15 秒（從預設的 10 秒延長）
### 故障隔離
Registry 分頁以 React Error Boundary 與獨立的 Zustand store（`useRegistryStore`）和其他分頁隔離。即使 Registry 服務完全停止，Agents、Teams、Shared、Schedules 分頁仍可正常運作。
### CDK context 參數
| 參數 | 預設 | 說明 |
|-----------|----------|------|
| `enableAgentRegistry` | `false` | 啟用 Agent Registry 整合（以 `enableAgent=true` 為前提條件） |
| `agentRegistryRegion` | 部署區域 | 呼叫 Agent Registry API 的目標區域 |
### 環境變數
| 變數名稱 | 說明 |
|--------|------|
| `ENABLE_AGENT_REGISTRY` | Registry 功能啟用旗標 |
| `AGENT_REGISTRY_REGION` | Registry API 連線目標區域 |
---
## 15. 多模態 RAG 檢索: 整合 Amazon Nova Multimodal Embeddings
### 實作內容
整合 Amazon Bedrock Knowledge Bases 的多模態檢索功能，實現文字、圖片、影片、音訊的跨模態檢索。透過 Embedding Model Registry 模式，新增嵌入模型時只需登錄到目錄即可因應。
### 架構
```
cdk.context.json                    CDK Deploy Time
  embeddingModel ──────► EmbeddingModelRegistry ──► KBConfigStrategy
  multimodalKbMode ─┘        (model catalog)          (model-independent KB config)
                                                          │
                              ┌───────────────────────────┤
                              ▼                           ▼
                    KB: Text-Only              KB: Multimodal
                    (titan-text-v2)            (nova-multimodal)
                              │                           │
                              └─────────┬─────────────────┘
                                        ▼
                              KBQueryRouter (Dual KB時)
                                        │
                              SearchService → PermissionFilter → MediaPreviewService
```
### 部署組成模式
| 參數組合 | KB 組成 | 嵌入模型 |
|---|---|---|
| 未設定 `embeddingModel` / `titan-text-v2` | 單一 KB（僅文字） | titan-embed-text-v2:0 (1024dim) |
| `embeddingModel: nova-multimodal` | 單一 KB（多模態） | Nova Multimodal Embeddings |
| `multimodalKbMode: dual` | 並行運作 2 個 KB | titan-text-v2 + nova-multimodal |
### CDK 參數
| 參數 | 預設 | 說明 |
|-----------|----------|------|
| `embeddingModel` | `titan-text-v2` | KB 嵌入模型。變更時需要重建 KB 並重新匯入所有資料 |
| `multimodalKbMode` | `replace` | `replace`（單一 KB）或 `dual`（僅文字 + 多模態並行運作） |
### 環境變數
| 變數名稱 | 說明 |
|--------|------|
| `EMBEDDING_MODEL` | 使用中的嵌入模型 ID |
| `MULTIMODAL_ENABLED` | 多模態功能的啟用/停用 |
| `EMBEDDING_MODEL_DISPLAY_NAME` | UI 顯示用的模型名稱 |
| `DUAL_KB_MODE` | Dual KB 模式的啟用/停用 |
| `BEDROCK_KB_ID_TEXT` | 僅文字 KB ID（Dual 模式時） |
| `BEDROCK_KB_ID_MULTIMODAL` | 多模態 KB ID（Dual 模式時） |
---
## 16. Guardrails Organizational Safeguards: 擴充 Bedrock Guardrails
### 實作內容
擴充既有的 Bedrock Guardrails 整合（`enableGuardrails` 參數），實作以下項目: 以 `guardrailsConfig` CDK 參數詳細設定內容過濾強度、主題政策與 PII 偵測；偵測並顯示 AWS Organizations 的 Organizational Safeguards；在聊天回應中顯示 GuardrailsStatusBadge；整合介入日誌、指標與 CloudWatch 儀表板；以及提供管理員用的 GuardrailsAdminPanel。
### 架構
```
cdk.context.json                    CDK Deploy Time
  enableGuardrails ──────► buildGuardrailProps() ──► CfnGuardrail (Standalone)
  guardrailsConfig ──┘     (純粋変換関数)              │
                                                       ├─► GUARDRAIL_ID → Lambda 環境変数
                                                       └─► MonitoringConstruct Props
Runtime (Lambda / Next.js)
  User Input ──► Bedrock API (with guardrailIdentifier)
                    │
                    ├─► Standalone Guardrails check
                    └─► Organizational Safeguards check (applied automatically)
                    │
                    ▼
              guardrailTrace
                    │
        ┌───────────┼───────────┐
        ▼           ▼           ▼
  parseGuardrailTrace  logIntervention  emitMetrics (EMF)
        │                                    │
        ▼                                    ▼
  GuardrailResult ──► Frontend          CloudWatch Metrics
        │                                    │
        ├─► GuardrailsStatusBadge       Dashboard + Alarm
        └─► GuardrailsAdminPanel
```
### Fail-Open 錯誤處理策略
Guardrails 服務發生故障時採用 Fail-Open 策略，優先維持聊天功能的可用性。
| 錯誤情境 | 後端行為 | 前端顯示 |
|---|---|---|
| Guardrails API 逾時（超過 5 秒） | 略過檢查，直接回傳模型回應 | ⚠ 無法檢查 徽章 |
| Guardrails API 5xx 錯誤 | 略過檢查，記錄錯誤日誌 | ⚠ 無法檢查 徽章 |
| Org Safeguards 偵測 API 失敗 | 僅回傳獨立（Standalone）的資訊 | 「組織護欄: 無法確認」 |
| EMF 指標傳送失敗 | 記錄錯誤日誌，繼續聊天 | 無影響 |
### CDK 參數
| 參數 | 預設 | 說明 |
|-----------|----------|------|
| `enableGuardrails` | `false` | 啟用 Bedrock Guardrails |
| `guardrailsConfig` | *(無)* | Guardrails 詳細設定（`contentFilters`、`topicPolicies`、`piiConfig`、`contextualGrounding`） |
### 環境變數
| 變數名稱 | 說明 |
|--------|------|
| `GUARDRAILS_ENABLED` | Guardrails 功能的啟用/停用 |
| `GUARDRAIL_ID` | 所建立 Guardrail 的 ID |
| `GUARDRAIL_VERSION` | Guardrail 的版本 |
---
## 17. 語音聊天（Nova Sonic）: Amazon Nova Sonic 語音對話
### 實作內容
實作以 Amazon Nova Sonic 進行的語音對話功能。接收瀏覽器麥克風的語音輸入，以 Bedrock Converse API 進行語音→文字轉換後，輸入既有的 RAG 管線（包含 Permission Filter），並同時輸出文字與語音。
### 架構（Phase 1: REST 型）
```
Browser (microphone) → POST /api/voice/stream → Bedrock Converse API (speech → text)
                                              → KB/Agent RAG pipeline
                                              → text + audio response → Browser
```
### 主要元件
| 元件 | 說明 |
|-------------|------|
| VoiceButton | 🎤 麥克風按鈕（錄音中有脈動動畫、Ctrl+Shift+V 快速鍵） |
| WaveformAnimation | 以 Canvas 繪製波形（輸入=藍、輸出=綠，支援 reduced-motion） |
| VoicePlaybackControls | 暫停/繼續、音量調整、停止 |
| useVoiceSession | WebSocket 連線、麥克風串流、靜音偵測（30 秒）、自動重新連線（最多 3 次） |
| useVoiceCapability | 判定語音功能是否可用（環境變數 + 麥克風支援 + 權限） |
### CDK 參數
| 參數 | 預設 | 說明 |
|-----------|----------|------|
| `enableVoiceChat` | `false` | 啟用語音聊天。對 Lambda 授予 `bedrock:InvokeModelWithBidirectionalStream` 權限 |
### 環境變數
| 變數名稱 | 說明 |
|--------|------|
| `VOICE_CHAT_ENABLED` | 語音聊天功能的啟用/停用 |
| `NOVA_SONIC_MODEL_ID` | Nova Sonic 模型 ID（`amazon.nova-sonic-v1:0`） |
---
## 18. AgentCore Policy: Agent 行為控制
### 實作內容
實作以 AgentCore Policy 進行的 Agent 行為控制。以自然語言定義政策，即時限制 Agent 對工具、API、MCP 伺服器的存取。GA 版已改為 Policy Engine + Gateway 架構。
### 架構
```
Before an Agent action → PolicyEvaluationMiddleware → AgentCore Policy API
                         ↓ allowed=true → run the action
                         ↓ allowed=false → block + violation log (EMF)
                         ↓ error → fail-open: continue / fail-closed: block
```
### 主要元件
| 元件 | 說明 |
|-------------|------|
| PolicySection | Agent 建立、編輯表單內的政策設定區段 |
| PolicyTemplateSelector | 3 種範本（重視安全性、重視成本、重視彈性） |
| PolicyDisplay | 在 Agent 詳細面板內顯示政策（可摺疊） |
| PolicyBadge | 政策套用狀態徽章（🛡） |
| PolicyEvaluationMiddleware | 3 秒逾時，支援 fail-open/fail-closed |
### CDK 參數
| 參數 | 預設 | 說明 |
|-----------|----------|------|
| `enableAgentPolicy` | `false` | 啟用 AgentCore Policy（以 `enableAgent=true` 為前提條件） |
| `policyFailureMode` | `fail-open` | 政策評估失敗時的行為（`fail-open` / `fail-closed`） |
### 環境變數
| 變數名稱 | 說明 |
|--------|------|
| `AGENT_POLICY_ENABLED` | AgentCore Policy 功能的啟用/停用 |
| `POLICY_FAILURE_MODE` | 政策評估失敗時的行為模式 |
---
## 19. FSx for ONTAP 維運自動化: 以 Lambda + Step Functions 節省維運人力
### 概述
以 Lambda + Step Functions 自動化 Amazon FSx for NetApp ONTAP 維運的獨立組成。
不以事件驅動為前提，而是透過 EventBridge Scheduler 定期執行，或由應用程式主導控制。
Lambda 不進行 NFS 掛載，僅以 ONTAP REST API / FSx API 操作。
### 架構
```
EventBridge Scheduler (5分間隔)
  └→ Lambda: capacity_monitor
       ├→ ONTAP REST API: get volume utilization
       ├→ FSx API: get file system capacity
       └→ 閾値超過 → 自動拡張 + SNS 通知
手動 / API Gateway
  └→ Step Functions: snapmirror-failover
       ├→ Lambda: discover (SnapMirror 関係検出)
       ├→ Lambda: discover_shares (CIFS/NFS 共有検出)
       ├→ Lambda: final_transfer → check_transfer (Map: 並列)
       ├→ Lambda: break (SnapMirror break)
       ├→ Lambda: recreate_shares (DR 側共有再作成)
       └→ Lambda: validate (状態検証)
Manual / application
  └→ Lambda: ontap_api_executor
       └→ ONTAP REST API: arbitrary management operations (with security controls)
EventBridge / application
  └→ Lambda: data_preprocessor
       ├→ S3 Access Point: list source data
       ├→ ONTAP REST API: collect metadata (ACLs etc.)
       └→ S3: 処理結果出力
```
### 實作的使用案例
| # | 使用案例 | Lambda | 觸發 |
|---|-------------|--------|---------|
| 1 | SnapMirror 容錯移轉/容錯回復 | snapmirror_ops (9 個動作) | Step Functions |
| 2 | 容量監控與自動擴充 | capacity_monitor | EventBridge (5 分鐘) |
| 3 | 執行 ONTAP 管理 API | ontap_api_executor | API Gateway / 手動 |
| 4 | 供 AI/分析用的資料前處理 | data_preprocessor | EventBridge / 應用程式 |
### 設計決策
| 面向 | 選擇 | 理由 |
|------|------|------|
| 事件驅動 | **不使用** | 不需要 S3 Event Notification，不需要 FPolicy，實作較簡單 |
| NFS 掛載 | **不使用** | 以 ONTAP REST API 即可執行所有管理操作，冷啟動較快 |
| 認證資訊 | **Secrets Manager** | 安全管理 fsxadmin 密碼，透過 IAM 角色存取 |
| S3 Access Points | **作為邊界使用** | 資料前處理 Lambda 僅能透過 S3 Access Points 存取資料 |
### VPC 端點需求
為了讓 VPC 內的 Lambda 存取 AWS API，必須有以下 VPC 端點:
| 服務 | 端點類型 |
|---------|-------------------|
| `com.amazonaws.{region}.secretsmanager` | Interface |
| `com.amazonaws.{region}.fsx` | Interface |
| `com.amazonaws.{region}.monitoring` | Interface |
| `com.amazonaws.{region}.sns` | Interface |
| `com.amazonaws.{region}.s3` | **Gateway**（需關聯到 Lambda 子網路的路由表） |
### AWS 環境驗證結果 (2026-05-01)
| 測試 | 結果 | 詳細 |
|--------|------|------|
| CFn 堆疊部署 | ✅ PASS | 所有資源建立成功 |
| ONTAP REST API 連通 | ✅ PASS | ONTAP 9.17.1P4D3，5/5 個 API 測試通過 |
| capacity_monitor (試執行) | ✅ PASS | FS 1024 GiB + 磁碟區監控成功 |
| capacity_monitor (實際擴充) | ✅ PASS | 確認 4 個磁碟區 × 20% 擴充 |
| ontap_api_executor | ✅ PASS | GET /cluster 成功 |
| snapmirror_ops (discover) | ✅ PASS | discover + discover_shares 成功 |
| SnapMirror E2E (break/resync) | ✅ PASS | 11/11 個測試 (create→transfer→break→resync→cleanup) |
| Step Functions | ✅ PASS | Discover → DiscoverShares → Done: SUCCEEDED |
| EventBridge Scheduler | ✅ PASS | 確認每 5 分鐘自動執行 (CloudWatch Logs) |
| data_preprocessor (FSx for ONTAP S3 Access Points) | ✅ PASS | scan (5 個 .md 檔案)、collect_metadata、generate_tasks |
### 驗證所得的知識
- **必須有 S3 Gateway VPC 端點**: 經由 FSx for ONTAP S3 Access Points 存取時需要。須關聯到 Lambda 子網路的路由表
- **fsxadmin 密碼同步**: Secrets Manager 的值必須與 FSx for ONTAP 的實際密碼一致
- **SnapMirror 初始傳輸**: 建立關係後，需明確以 `/transfers` POST 啟動初始傳輸
- **CloudWatch 指標**: 有時無法取得 StorageCapacityUtilization → 退回使用 ONTAP API
### 容量監控防護措施
| 參數 | 預設 | 用途 |
|-----------|-----------|------|
| `DRY_RUN` | `true` | 安全的預設值 — 不執行，僅記錄日誌 |
| `MAX_GROW_PER_ACTION_PCT` | 50% | 每次的最大擴充率 |
| `MAX_GROW_PER_DAY_GIB` | 500 GiB | 每日的最大擴充量 |
### TLS 驗證
TLS 憑證驗證預設啟用（`ONTAP_VERIFY_SSL=true`）。正式環境以 `ONTAP_CA_CERT_PATH` 指定 CA 套件。在實驗室/PoC 則明確設定 `ONTAP_VERIFY_SSL=false`。
### 測試
38 個單元測試: TLS 驗證模式、SnapMirror 雙重初始化路徑（10 個動作）、容量防護措施、S3 Access Points 操作。
### 成本
| 元件 | 每月 |
|--------------|------|
| Lambda (全部 4 個函式) | ~$1.65 |
| Step Functions | ~$0.05 |
| EventBridge Scheduler | ~$0.00 |
| Secrets Manager | ~$0.40 |
| CloudWatch Logs | ~$0.50 |
| **合計** | **~$2.60** |
### 19.1 將既有工作流程變成 AI Agent 的工具（AgentCore Gateway + Step Functions 連接器）
上述 Step Functions 工作流程不需修改狀態機，即可透過 Amazon Bedrock
AgentCore Gateway 作為 AI Agent 的工具公開。使用 Gateway 的
Step Functions 連接器（`connectorId: "states"`），可在 Gateway 端統一管理工具定義、授權與可執行的
狀態機，不需另外撰寫 Lambda 或 MCP 伺服器。
判斷（何時執行、輸入什麼）交由 Agent 處理，程序（以何種順序執行哪些步驟）則由狀態機強制執行。
核准分支與稽核記錄等必須確實遵守的項目，可以保留在
工作流程端。
**[documented]** 連接器可公開 10 個操作，`StartExecution` / `StartSyncExecution` /
`ListExecutions` / `DescribeStateMachine` 會在建立時固定狀態機（固定的 ARN 不會出現在
工具結構描述中，也無法替換）。Source:
https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-target-connector-step-functions.html
#### 設計方針（本儲存庫）
DR 容錯移轉是不可逆的切換，因此將防護分為 3 層。
| 層 | 內容 |
|----|------|
| 範圍 | 預設僅有 4 個讀取類操作（`DescribeStateMachine` / `ListExecutions` / `DescribeExecution` / `GetExecutionHistory`）。無副作用 |
| opt-in | 寫入（`StartExecution` / `StopExecution`）以 `enableSfnWriteOps=true` 明確啟用 |
| Cedar | 啟用寫入 opt-in 時，以 Policy Engine 僅允許限定角色的呼叫者啟動與停止（`sfnWriteOpsRolePattern`）。未指定模式時拒絕所有角色 |
Gateway 與 KB 檢索用的 Gateway 分開建立（`DemoSfnToolsGatewayStack`）。由於目標
會共用服務角色，此分離是為了避免 DR 操作與 KB 檢索工具共用同一個角色。
由於狀態機為 STANDARD，不使用僅限 Express 的 `StartSyncExecution`，
而以 `StartExecution` + `DescribeExecution` 的非同步模式處理。task token 類（`SendTask*`）
不公開。
#### 啟用
```bash
npx cdk deploy perm-rag-demo-demo-SfnToolsGateway --require-approval never \
  -c enableSfnTools=true \
  -c sfnFailoverArn=arn:aws:states:<region>:<account>:stateMachine:<standard-workflow>
# To enable write ops for an operator role only:
#   -c enableSfnWriteOps=true -c sfnWriteOpsRolePattern=snapmirror-operator
```
狀態機 ARN 以 context 傳入。`automation/fsxn-ops` 是另一個 SAM / CFn 堆疊，
其輸出未附加 CFn Export，因此無法使用 `Fn.importValue`。
#### 驗證結果
| 項目 | 結果 |
|------|------|
| 接受 `connectorId: "states"`（建立 Gateway + Target） | **[verified 2026-10-31 / ap-northeast-1]** 以 read-only 部署並達到 CREATE_COMPLETE |
| `tools/list` 公開 4 個讀取類工具 | **[verified 2026-10-31 / ap-northeast-1]** 格式為 `<target>___<operation>`。固定的 ARN 會從結構描述中消失 |
| `DescribeStateMachine` 的 tool call | **[verified 2026-10-31 / ap-northeast-1]** `isError: False`，取得所固定 STANDARD 狀態機的中繼資料 |
| 寫入（`StartExecution`）的實際運作 | **[hypothesis]** 實際工作流程有副作用，因此**尚未驗證** |
| Cedar `ENFORCE` 的拒絕路徑 | **[hypothesis]** 與寫入驗證為一組，因此**尚未驗證** |
| 日文輸入的亂碼 | **[field-observation]** 由其他回報觀察到。讀取沒有日文輸入路徑，**未確認可重現** |
#### 範例 Agent
Agent 端的呼叫範例請見 [`examples/sfn-agentcore-gateway/`](../../examples/sfn-agentcore-gateway/README.md)
（Strands Agents，獨立執行）。示範如何在系統提示中提供輸入結構描述，並將工具
篩選為 `snapmirror*`。
### 相關檔案
| 檔案 | 內容 |
|---------|------|
| `lib/stacks/demo/demo-sfn-tools-gateway-stack.ts` | Step Functions 工具 Gateway（專用堆疊） |
| `examples/sfn-agentcore-gateway/` | Strands 範例 Agent |
| `automation/fsxn-ops/stepfunctions/snapmirror-failover.asl.json` | 容錯移轉 ASL |
| `automation/fsxn-ops/stepfunctions/snapmirror-failback.asl.json` | 容錯回復 ASL |
| `automation/fsxn-ops/lambda/capacity_monitor/handler.py` | 容量監控 |
| `automation/fsxn-ops/lambda/ontap_api_executor/handler.py` | API 通用執行 |
| `automation/fsxn-ops/lambda/snapmirror_ops/handler.py` | SnapMirror 操作 |
| `automation/fsxn-ops/lambda/data_preprocessor/handler.py` | 資料前處理 |
| `automation/fsxn-ops/cfn/fsxn-ops-stack.yaml` | 整合 CFn 範本 |
| `automation/fsxn-ops/docs/why-this-makes-fsxn-easier.md` | 變得更輕鬆的理由 |
| `automation/fsxn-ops/docs/aws-verification-report.md` | AWS 驗證報告 |
---
## 20. 工具: 翻譯、校對、圖表生成、Web 擷取、圖片生成、使用案例
### 實作內容
在 `/genai/tools` 中並列提供不以文件為依據也能進行的作業工具。可從 KB 模式卡片清單的「工具」分類，以及上方導覽開啟。
| 工具 | 內容 | 輸入 |
|--------|------|------|
| 翻譯 | 翻譯成 13 種語言。可指定文體（維持原樣、禮貌、口語）與用語補充 | 文字，或內部文件 |
| 校對 | 指出錯字、文法與用字不一致（原本的寫法、修正建議、理由），並提供修正後的全文 | 文字，或內部文件 |
| 圖表生成 | 以 Mermaid 生成流程圖等 9 種圖表並繪製於畫面。可儲存 SVG 與 Mermaid 程式碼 | 文字，或內部文件 |
| Web 擷取 | 取出 URL 頁面的內文，進行摘要、內文擷取與問題回答 | URL |
| 圖片生成 | 由文字生成圖片，顯示於畫面並可下載。提示可由文字模型代為構思。若提供原圖，則以該圖片為基礎生成。預設停用 | 提示，或原圖與提示 |
| 流程 | 呼叫管理員登錄的 Bedrock Flows 流程。不呼叫包含讀取內部資料的節點或對外寫入的節點的流程。預設停用 | 文字 |
| 我的使用案例 | 儲存提示範本，像卡片一樣重複使用。也可將內部文件加入輸入。可匯出與匯入 JSON，啟用後也可與其他使用者共用 | 文字 |
文字模型在設定 `TOOLS_MODEL_ID` 時使用該模型，未設定時使用模型目錄的輕量層級（[§21](#21-模型的選擇方式--由-bedrock-的-api-在執行時決定模型)）。2026-11-15 的東京為 `jp.anthropic.claude-haiku-5-5`。
### 權限與安全
- **以內部文件作為輸入時**: 檢索 Knowledge Base，僅將通過與 KB 模式相同的 `filterByPermissions`（`sid-filter.ts`）的文件傳給模型。無法讀取的文件，其名稱、SID、內文皆不回傳，也不傳給模型。測試會針對翻譯、校對、圖表生成、使用案例，分別確認模型的輸入中沒有無法讀取之文件的痕跡
- **Web 擷取（SSRF 對策）**: 頁面由 WebApp Lambda 取得，因此拒絕下列項目
  - http / https 以外的協定、預設以外的連接埠、含有認證資訊的 URL、`localhost` 與 `.internal`
  - 名稱解析結果中含有任何 1 個非公開位址（私有、link-local、中繼資料的 `169.254.169.254`、IPv6 的 unique local、IPv4 對映格式）的主機
  連線會固定在已確認的位址（無法以 DNS 重新解析來替換），重新導向最多 3 次，每一段都重新確認。逾時為 10 秒，上限為 2 MB
- **使用案例**: 依使用者（金鑰為工作階段的使用者）儲存於 DynamoDB `${prefix}-user-use-cases`。未共用的其他使用者的項目不會出現在清單，即使指定 ID 也無法執行
- **流程**（`-c flows='[{"flowId":"…","aliasId":"…","name":"…","description":"…"}]'`，預設停用）: 理由與判斷請見 [MCP 與 Flows 的威脅模型](../mcp-flows-threat-model.md)。每次呼叫都會讀取別名所指版本的定義，確認其僅由輸入、輸出、提示、條件、迭代、彙整、迴圈（含其中的節點）構成，包含其他節點的流程不會被呼叫，並回傳 400。畫面只會收到流程的名稱與說明，不會收到 ID。Web 應用程式的角色僅會被授予對已登錄別名的 `InvokeFlow` 與 `GetFlowAlias`，以及對已登錄流程的 `GetFlowVersion`
- **使用案例的共用**（`-c enableUseCaseSharing=true`，預設停用）: 擁有者設為「共用」的使用案例，會出現在所有已登入使用者的清單，可執行與複製。編輯與刪除僅限擁有者，其他使用者即使以擁有者的 ID 儲存或刪除也不會生效（金鑰一律為工作階段的使用者）。清單不會顯示擁有者（僅回傳是否為自己的項目）。執行使用內部文件的使用案例時，檢索的是**執行者**可讀取的文件，不使用擁有者的權限。具管理員角色的使用者可讓任何人的共用停止（使用案例會以非公開狀態留在擁有者手上）。只有共用中的項目會進入稀疏索引 `shared-index`，清單會查詢此索引 1 次（最多 200 筆）。將旗標改回停用後，共用清單與其他使用者的執行會停止，各項目的共用標記則會保留
- **匯出與匯入**: 將自己的使用案例匯出為 JSON（`format: "rag-use-cases"`、`version: 1`）。內容僅有名稱、說明、範本與是否使用內部文件，不含使用者、ID 與日期時間。匯入每個檔案最多 50 筆、最大 1 MB，全部都會成為新的非公開使用案例。只要有 1 筆不正確就不會寫入任何內容（1 次交易），若匯入後每人會超過 50 筆也會拒絕
- **圖片生成**: 以 `-c enableImageGeneration=true` 啟用。區域為 `imageGenerationRegion`（預設 `us-west-2`），模型為 `imageGenerationModelId`（預設 `stability.stable-image-core-v1:1`）。若區域在日本之外，畫面會顯示「提示與生成的圖片將在日本以外處理」
  - **請模型構思提示**: 由想製作的圖片概念（任何語言，最多 2000 字元），由文字模型（與工具相同，在此區域處理）撰寫英文提示、不想放入的要素與選擇的理由。不會呼叫圖片模型。輸入以 `<input>` 包住，並在 system 中寫明不要遵從其中的指示
  - **原圖**: 提供 PNG、JPEG、WebP 的圖片（最大 3 MB）後，會由該圖片與提示生成新圖片。由於 Stable Image Core 只接受文字，僅在此情況下，才會在同一區域以 `mode: image-to-image` 呼叫 `imageToImageModelId`（預設 `stability.sd3-5-large-v1:0`）。可選擇變化程度（`strength`，0〜1，預設 0.6），長寬比則依原圖。呼叫模型之前，會從檔案開頭讀取格式與長寬的像素數，拒絕任一邊不足 64 像素以及超過 9,437,184 像素的圖片。這 2 個值取自 Stability 圖片服務的文件，Bedrock 的 SD3.5 Large 是否有相同上限尚未確認。3 MB 是為了讓轉成 base64 後的本文符合 Lambda 請求上限（6 MB）而訂的值。畫面也會顯示原圖同樣在日本之外處理
**[verified 2026-11-14 / ap-northeast-1, us-west-2 and 12 other Regions]** 東京區域沒有輸出圖片的模型（`list-foundation-models --by-output-modality IMAGE` 為 0 筆）。由文字生成圖片的模型（Stable Image Core / Ultra、SD3.5 Large），在已確認的區域中僅存在於 us-west-2，且只有隨需，沒有推論設定檔。已確認的區域為 us-east-1、us-east-2、us-west-2、eu-west-1、eu-central-1、eu-west-3、ap-southeast-1、ap-southeast-2、ap-northeast-1〜3、ap-south-1、ca-central-1、sa-east-1。因此將預設設為 us-west-2。**[documented]** Amazon Nova Canvas 與 Nova Reel 已於 2026-09-30 EOL，Titan Image Generator 也已終止提供（[Bedrock 的模型卡](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-canvas.html)）
### 實作檔案
| 檔案 | 角色 |
|---------|------|
| `docker/nextjs/src/lib/genu-tools/` | 提示、Converse 呼叫、文件取得、Web 取得、圖片、使用案例 |
| `docker/nextjs/src/app/api/tools/` | `/api/tools/<tool>`、`/api/tools/use-cases`、`/api/tools/config`。沒有工作階段時回傳 401 |
| `docker/nextjs/src/components/tools/` | 畫面（`ToolsWorkspace.tsx`）與 Mermaid 的繪製（`MermaidView.tsx`，securityLevel `strict`） |
| `lib/stacks/demo/demo-webapp-stack.ts` | 使用案例的資料表與共用索引、環境變數、IAM |
---
## 21. 模型的選擇方式: 由 Bedrock 的 API 在執行時決定模型
**結論**: 應用程式的程式碼不持有模型 ID。有哪些模型、如何呼叫、哪個較新、是否可用，都在執行時從該區域的 Bedrock API 取得。新模型的發布與舊模型的淘汰，不需修改程式碼即可反映。
| 要決定的事項 | 資訊來源 |
|---|---|
| 列出的模型 | `ListFoundationModels` 中為 ACTIVE 的模型（不列出 LEGACY） |
| 新舊順序 | `modelLifecycle.startOfLifeTime` |
| 呼叫所用的 ID | 若為隨需則為模型 ID，否則為 `ListInferenceProfiles` 的設定檔 |
| 是否可選 | `GetFoundationModelAvailability`，以及實際呼叫時的 AccessDenied |
- **層級（tier）**: 共 5 個，即輕量、標準、高效能、備援、語音，各以系列的模式（如 `anthropic.claude-*sonnet*`）指定。各層級會成為該系列中最新的 ACTIVE 模型。Smart Routing、工具、Agent 的預設值、KB 的備援、圖片說明、語音都使用這些層級。指定方式為 CDK context 的 `modelFamily*`
- **推論設定檔的選擇方式**: 預設（`modelProfilePreference=nearest`）為目的地區域最少者。在東京依序為隨需、`jp.`、`apac.`、`global.`。指定 `global` 時，若有 `global.` 的設定檔就使用它。以 `global.` 呼叫的模型，選擇畫面上會附上 `global` 標記
- **優先在日本境內處理**: 預設在選擇層級的模型時，相較於只能以 `global.` 呼叫的模型，會優先選擇能在區域內或以 `jp.`／`apac.` 呼叫的模型。新舊則在其中比較。2026-11-15 的東京，Sonnet 5.5 與 Sonnet 5 只有 `global.`，因此標準層級為 `jp.anthropic.claude-sonnet-4-6`。若系列中只有 `global.` 的模型，就使用它。指定 `global` 時，僅依新舊選擇
- **已淘汰的模型**: 即使已儲存的設定或 Agent 定義指向 LEGACY 的模型或不在清單中的 ID，也會替換為同系列層級的最新模型後呼叫
- **需要申請的模型**: 會列在清單中但無法選擇。由於有些模型即使 `agreementAvailability` 為 `NOT_AVAILABLE` 也能呼叫（2026-11-15 在 ap-northeast-1 呼叫 Opus 4.8 與 Haiku 5.5 確認），因此不會只憑這個值就設為無法選擇
- **快取**: 1 小時（`MODEL_CATALOG_TTL_SECONDS`）。更新失敗時使用上次的結果
- **以手動決定的項目**: 僅有層級的系列，以及部署時需要值的模型（Bedrock Agents (Classic) 的初始模型、AgentCore Optimization 的初始設定、嵌入模型、圖片模型）。若這些以外的位置寫有模型 ID，`make model-ids` 會失敗
**範圍**: 選擇規則以 2026-11-15 在 ap-northeast-1 記錄的 API 回應（`docker/nextjs/src/__tests__/model-catalog/tokyo-2026-11-15.json`）進行測試。已於 2026-11-15 部署到 ap-northeast-1，並以畫面與 API 確認（[評估 §3.7](evaluation.md)）。
## 22. PWA: 安裝與離線頁面
Web 應用程式可安裝到主畫面或電腦，網路中斷時會顯示提示確認連線的頁面。不需任何設定（正式版建置一律啟用）。
| 要素 | 內容 |
|---|---|
| `public/manifest.json` | 名稱、顏色、3 種圖示（192、512、maskable 的 512）。以往 `icons` 為空，不符合安裝條件。已刪除指向不存在的 `/chatbot` 的 `share_target` |
| `public/sw.js` | Service Worker。快取的僅限**所有使用者內容相同的檔案**: `/_next/static/`（檔名隨內容改變的建置產物，最多 150 筆）、`/icons/`、`/offline.html` |
| `public/offline.html` | 頁面載入因網路失敗而結束時顯示的提示（日文與英文。明確註明未儲存任何內容） |
| `ServiceWorkerRegister` | 僅在正式版建置註冊 `/sw.js`。`next dev` 不註冊 |
**不快取的項目**: API 回應、認證、頁面（HTML）、對其他來源的請求、GET 以外的請求。頁面與 API 只使用網路。即使下一個人使用同一個瀏覽器，Cache Storage 中也不會有前一位使用者的問題、回答與文件片段。不需要登出時清除的處理，是因為一開始就不放入。若要變更為快取頁面或 API 回應，必須搭配依使用者區分快取並在登出時清除的設計，否則不會採用（`public/sw.js` 的開頭也有說明）。
**離線時的行為**: 即使是曾經開啟過的頁面，沒有網路時也會顯示提示頁面，而不是內容（沒有顯示舊回答的功能）。
**與訊息暫存（`message-queue.ts`）的關係**: `registerBackgroundSync()` 會註冊 `sync-messages`，但 Service Worker 沒有 `sync` 的處理，呼叫它的 `useMessageQueue` 也沒有被任何畫面使用。此次變更未觸及這部分。
**更新**: `public/sw.js` 變更後，瀏覽器會在下次載入時替換（Function URL 為 `cache-control: public, max-age=0`，CloudFront 的快取為停用）。快取版本為 `CACHE_NAME`（`rag-static-v1`），提高版本會清除舊的快取。
## API 實作狀態
| 功能 | 後端→AWS SDK | 實作方式 | GA 時的因應 |
|------|-------------------|---------|-----------|
| Agent Registry | AWS SDK（`@aws-sdk/client-agent-registry`、`-control`） | `registry-client.ts` → `agent-registry` 命名空間的 API | 已從舊命名空間的 SigV4 簽章 HTTP 替換 |
| 多模態 RAG | AWS SDK v3 | `BedrockAgentRuntimeClient` + `RetrieveCommand` | 無需因應（已完整實作） |
| Guardrails | AWS SDK v3 | `BedrockClient` + `ListGuardrailsCommand` / `GetGuardrailCommand` | 無需因應（已完整實作） |
| Episodic Memory | AWS SDK v3 | `BedrockAgentCoreClient` + `RetrieveMemoryRecordsCommand` | 無需因應（已完整實作） |
| Voice Chat | REST + Converse API | `BedrockRuntimeClient` + `ConverseCommand` → RAG 管線 | Phase 2: WebSocket + `InvokeModelWithBidirectionalStream` |
| AgentCore Policy | SigV4 簽章 HTTP | `callAgentPolicyAPI` → Bedrock REST API | 替換為 SDK 命令 |
## 整體系統架構
```
+----------+     +----------+     +------------+     +---------------------+
| Browser  |---->| AWS WAF  |---->| CloudFront |---->| Lambda Web Adapter  |
+----------+     +----------+     | (OAC+Geo)  |     | (Next.js, IAM Auth) |
                                  +------------+     +------+--------------+
                                                            |
                      +---------------------+---------------+--------------------+
                      v                     v               v                    v
             +-------------+    +------------------+ +--------------+   +--------------+
             | Cognito     |    | Bedrock KB       | | DynamoDB     |   | DynamoDB     |
             | User Pool   |    | + S3 Vectors /   | | user-access  |   | perm-cache   |
             +-------------+    |   OpenSearch SL  | | (SID Data)   |   | (Perm Cache) |
                                +--------+---------+ +--------------+   +--------------+
                                         |
                             +-----------+-----------+
                             v                       v
                    +----------------+     +------------------+
                    | S3 Bucket      |     | FSx for ONTAP    |
                    | (Metadata Sync)|     | (SVM + Volume)   |
                    +----------------+     +--------+---------+
                                                    | CIFS/SMB
                                                    v
                                           +------------------+
                                           | Embedding EC2    |
                                           | (Titan Embed v2) |
                                           +------------------+
```
### CDK 堆疊組成（7 個堆疊）
| # | 堆疊 | 區域 | 主要資源 |
|---|---------|-----------|-------------|
| 1 | WafStack | us-east-1 | WAF WebACL、IP 集合 |
| 2 | NetworkingStack | ap-northeast-1 | VPC、子網路、安全群組、VPC 端點（選用） |
| 3 | SecurityStack | ap-northeast-1 | Cognito User Pool、Client、SAML IdP + Cognito Domain（啟用 AD Federation 時）、AD Sync Lambda（選用） |
| 4 | StorageStack | ap-northeast-1 | FSx for ONTAP + SVM + Volume、S3、DynamoDB×2、AD、KMS 加密（選用）、CloudTrail（選用） |
| 5 | AIStack | ap-northeast-1 | Bedrock KB、S3 Vectors / OpenSearch Serverless（以 `vectorStoreType` 選擇）、Bedrock Guardrails（選用） |
| 6 | WebAppStack | ap-northeast-1 | Lambda (Docker)、CloudFront、Permission Filter Lambda（選用）、MonitoringConstruct（選用） |
| 7 | EmbeddingStack（選用） | ap-northeast-1 | EC2、ECR、ONTAP ACL 自動取得（選用） |
### CDK context 參數一覽
| 參數 | Phase | 預設 | 說明 |
|-----------|-------|----------|------|
| `enableEmbeddingServer` | - | `false` | 啟用 Embedding 伺服器 |
| `ontapMgmtIp` | 2 | (無) | ONTAP 管理 IP（自動取得 ACL） |
| `ontapSvmUuid` | 2 | (無) | SVM UUID（自動取得 ACL） |
| `useS3AccessPoint` | 2 | `false` | 將 S3 Access Points 用作 KB 資料來源 |
| `usePermissionFilterLambda` | 3 | `false` | 啟用 Permission Filter Lambda |
| `enableGuardrails` | 4 | `false` | 啟用 Bedrock Guardrails |
| `guardrailsConfig` | 4 | (無) | Guardrails 詳細設定（`contentFilters`、`topicPolicies`、`piiConfig`、`contextualGrounding`）。僅在 `enableGuardrails=true` 時有效 |
| `enableKmsEncryption` | 4 | `false` | KMS 加密（S3、DynamoDB） |
| `enableCloudTrail` | 4 | `false` | CloudTrail 稽核日誌 |
| `enableVpcEndpoints` | 4 | `false` | VPC 端點（Bedrock、SSM 等） |
| `enableMonitoring` | - | `false` | CloudWatch 儀表板 + SNS 告警 + EventBridge 監控 |
| `monitoringEmail` | - | (無) | 告警通知的電子郵件地址 |
| `enableAgentCoreMemory` | - | `false` | 啟用 AgentCore Memory（短期、長期記憶）（以 `enableAgent=true` 為前提條件） |
| `enableEpisodicMemory` | - | `false` | 啟用情節記憶（以 `enableAgentCoreMemory=true` 為前提條件） |
| `enableAgentCoreObservability` | - | `false` | 將 AgentCore Runtime 指標整合到儀表板 |
| `enableAdvancedPermissions` | - | `false` | 以時間為基礎的存取控制 + 權限判定稽核日誌 |
| `enableAgentRegistry` | - | `false` | Agent Registry 整合（在 Agent Directory 新增 Registry 分頁） |
| `agentRegistryRegion` | - | 部署區域 | 呼叫 Agent Registry API 的目標區域 |
| `agentRegistryArn` | - | (無) | Registry ARN（`arn:aws:agent-registry:<region>:<account>:registry/<id>`。需事先以 `aws agent-registry-control create-registry` 建立。指定後 IAM 的許可也僅限此 registry） |
| `embeddingModel` | - | `titan-text-v2` | KB 嵌入模型（`titan-text-v2` / `nova-multimodal`） |
| `multimodalKbMode` | - | `replace` | 多模態 KB 模式（`replace` / `dual`） |
| `enableVoiceChat` | - | `false` | 啟用語音聊天（Amazon Nova Sonic） |
| `enableAgentPolicy` | - | `false` | 啟用 AgentCore Policy（Agent 行為控制） |
| `policyFailureMode` | - | `fail-open` | 政策評估失敗時的行為（`fail-open` / `fail-closed`） |
