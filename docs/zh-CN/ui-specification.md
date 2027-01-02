# 聊天机器人 UI 规格
**🌐 Language:** [日本語](../ui-specification.md) | [English](../en/ui-specification.md) | [한국어](../ko/ui-specification.md) | **简体中文** | [繁體中文](../zh-TW/ui-specification.md) | [Français](../fr/ui-specification.md) | [Deutsch](../de/ui-specification.md) | [Español](../es/ui-specification.md)
**创建日期**: 2026-03-26  
**目标读者**: 开发人员和运维人员  
**应用**: Permission-aware RAG Chatbot
---
## 概述
本文档说明 RAG 聊天机器人各 UI 元素的规格，以及它们与后端的集成。
---
## 1. 侧边栏：用户信息部分
### 显示内容
| 项目 | 数据源 | 说明 |
|------|------------|------|
| 用户名 | Cognito JWT | 登录时的邮箱地址 |
| 角色 | Cognito JWT | `admin` 或 `user` |
### 访问权限显示
| 项目 | 数据源 | 说明 |
|------|------------|------|
| 目录 | `/api/fsx/directories` | 基于 SID 的可访问目录 |
| 读取 | 同上 | 存在 SID 数据时显示 `✅` |
| 写入 | 同上 | 仅当用户拥有 Domain Admins SID 时显示 `✅` |
### 可访问目录的工作原理
Introduction Message 会显示 3 种目录信息。
| 项目 | 图标 | 数据源 | 说明 |
|------|---------|------------|------|
| FSx for ONTAP 可访问目录 | 📁 | DynamoDB SID → SID_DIRECTORY_MAP | 在 Amazon FSx for NetApp ONTAP 上可在文件级别访问的目录 |
| RAG 可搜索目录 | 🔍 | 对 S3 `.metadata.json` 做 SID 匹配 | KB 搜索中 SID 匹配的文档所在的目录 |
| Embedding 目标目录 | 📚 | S3 存储桶内全部 `.metadata.json` | 已在 KB 中建立索引的全部目录 |
#### 按用户的显示示例
| 用户 | FSx for ONTAP 访问 | RAG 搜索 | Embedding 目标 |
|---------|-----------|---------|-------------|
| admin@example.com | `public/`、`confidential/`、`restricted/` | `public/`、`confidential/`、`restricted/` | `public/`、`confidential/`、`restricted/`（显示） |
| user@example.com | `public/` | `public/` | 不显示（出于安全考虑，隐藏无法访问的目录的存在） |
Embedding 目标目录不会向普通用户显示（以免让用户知道自己无法访问的目录的存在）。只有像管理员那样 RAG 可搜索目录与 Embedding 目标目录相同时，才会显示 📚 Embedding 目标目录。
#### 数据获取流程
```
/api/fsx/directories?username={email}
  ↓
1. DynamoDB user-access → Retrieve user SID
  ↓
2. FSx directories: SID → Calculated via SID_DIRECTORY_MAP
  ↓
3. RAG/Embedding directories: Scan .metadata.json in S3 bucket
   - Match allowed_group_sids of each file against user SID
   - Match → RAG accessible
   - All directories → Embedding target
  ↓
4. Return three types of directory information
```
#### SID 与目录的映射
| SID | 名称 | 可访问目录 |
|-----|------|----------------------|
| `S-1-1-0` | Everyone | `public/` |
| `S-1-5-21-...-512` | Domain Admins | `confidential/`、`restricted/` |
| `S-1-5-21-...-1100` | Engineering | `restricted/` |
#### 按用户的显示示例
| 用户 | 持有的 SID | 显示的目录 |
|---------|--------|---------------------|
| admin@example.com | Everyone + Domain Admins | `public/`、`confidential/`、`restricted/` |
| user@example.com | 仅 Everyone | `public/` |
#### 环境类型显示
| directoryType | 显示 | 条件 |
|--------------|------|------|
| `sid-based` | 🔐 基于 SID 的访问权限 | 已从 DynamoDB 的 SID 数据正常获取 |
| `actual` | 🟢 FSx for ONTAP 生产环境 | 直接从 FSx API 获取（计划支持） |
| `fallback` | ⚠ 模拟环境 | DynamoDB 出错时 |
| `no-table` | ⚠ 模拟环境 | 未设置 USER_ACCESS_TABLE_NAME |
### 添加新目录的方法
1. 将文档和 `.metadata.json` 上传到 S3
2. 在 `.metadata.json` 的 `allowed_group_sids` 中设置合适的 SID
3. 同步 Bedrock KB 数据源
4. 在 `/api/fsx/directories` 的 `SID_DIRECTORY_MAP` 中添加映射
```typescript
// docker/nextjs/src/app/api/fsx/directories/route.ts
const SID_DIRECTORY_MAP: Record<string, string[]> = {
  'S-1-1-0': ['public/'],
  'S-1-5-21-...-512': ['confidential/', 'restricted/'],
  'S-1-5-21-...-1100': ['restricted/'],
  // Add a new directory:
  'S-1-5-21-...-1200': ['engineering-docs/'],
};
```
---
## 2. 侧边栏：Bedrock 区域部分
### 显示内容
| 项目 | 数据源 | 说明 |
|------|------------|------|
| 区域名称 | `RegionConfigManager` | 所选区域的日语名称 |
| 区域 ID | `regionStore` | 例如 `ap-northeast-1` |
| 模型数量 | `/api/bedrock/region-info` | 所选区域中可用模型的数量 |
### 区域更改流程
```
User selects a region
  ↓
RegionSelector → /api/bedrock/change-region (POST)
  ↓
Update Cookie bedrock_region
  ↓
Page reload
  ↓
/api/bedrock/region-info → Retrieve model list for the new region
  ↓
/api/bedrock/models → Update model selector
```
### 模型列表的获取来源
模型列表、各模型的调用方式（区域内按需调用还是推理配置文件）以及是否可用，都在调用 `/api/bedrock/region-info` 时，从该区域的 Bedrock API（`ListFoundationModels`、`ListInferenceProfiles`、`GetFoundationModelAvailability`）求得，并缓存 1 小时（`docker/nextjs/src/lib/model-catalog`）。模型数量只统计当前显示的区域。没有需要手工更新的表格或数量。
- 列表中只显示 ACTIVE 的模型，按从新到旧排序（`modelLifecycle.startOfLifeTime`）
- 尚未完成使用申请的模型显示为"需要申请"，无法选择
- 通过 `global` 推理配置文件调用的模型带有 `global` 标记。可能在日本以外的区域处理
---
## 3. AI 模型选择部分
### 获取模型列表
```
/api/bedrock/models (GET)
  ↓
ListFoundationModels API (byOutputModality=TEXT)
  ↓
Auto-detect provider via provider-patterns.ts
  ↓
Return all models (including Unknown providers)
```
### 支持的提供商（13 家）
amazon、anthropic、cohere、deepseek、google、minimax、mistral、moonshot、nvidia、openai、qwen、twelvelabs、zai
### 选择模型时的处理
在 KB Retrieve API 中，Converse API 的调用方式会随所选的模型 ID 而变化。
| 模型 ID 模式 | 处理 |
|----------------|------|
| `apac.xxx` / `us.xxx` / `eu.xxx` | 直接作为 inference profile 使用 |
| `anthropic.xxx` | 以按需方式直接调用 |
| `google.xxx`、`qwen.xxx`、`deepseek.xxx` 等 | 以按需方式直接调用 |
| `amazon.nova-2-lite-v1:0` 等（无前缀） | 回退到 Claude Haiku |
| Legacy 模型 | 自动回退（Nova 2 Lite → Claude Haiku） |
### 回退链
```
Selected model → (failure) → jp.amazon.nova-2-lite-v1:0 → (failure) → anthropic.claude-haiku-4-5-20251001-v1:0
```
发生 Legacy 模型错误、不支持按需调用的错误或 ValidationException 时，会自动尝试下一个模型。
---
## 4. 聊天区域：Introduction Message
### 显示内容
登录后自动生成的初始消息。
| 部分 | 内容 |
|-----------|------|
| 问候语 | 包含用户名的欢迎消息 |
| 访问权限 | 用户名、角色、可访问目录 |
| 环境类型 | 基于 SID / FSx for ONTAP 生产环境 / 模拟环境 |
| 权限详情 | 读取 / 写入 / 执行 是否可用 |
| 可用功能 | 文档搜索和问答、基于权限的访问控制 |
### 多语言支持
支持 8 种语言（ja、en、de、es、fr、ko、zh-CN、zh-TW）。翻译键定义在 `docker/nextjs/src/messages/{locale}.json` 的 `introduction` 部分。
---
## 5. 聊天区域：RAG 搜索流程
### 两阶段方式（Retrieve + Converse）
```
User question
  ↓
/api/bedrock/kb/retrieve (POST)
  ↓
Step 1: DynamoDB user-access → Retrieve user SID
  ↓
Step 2: Bedrock KB Retrieve API → Vector search (with metadata)
  ↓
Step 3: SID Filtering
  - Match document's allowed_group_sids against user SID
  - Match → ALLOW, Mismatch → DENY
  ↓
Step 4: Converse API → Generate response using only permitted documents
  ↓
Return response + Citation + filterLog
```
### 不使用 RetrieveAndGenerate API 的原因
RetrieveAndGenerate API 不会在 citation 的 `metadata` 字段中包含 `.metadata.json` 里的 `allowed_group_sids`。Retrieve API 能正确返回元数据，因此采用两阶段方式。
### 前端回退
KB Retrieve API 返回 500 错误时，前端会回退到常规的 Bedrock Chat API（`/api/bedrock/chat`）。此时返回的是不引用 KB 文档的通用 AI 回答。
---
## 6. API 列表
| 端点 | 方法 | 说明 |
|--------------|---------|------|
| `/api/bedrock/kb/retrieve` | POST | RAG 搜索 + SID 过滤 + 回答生成 |
| `/api/bedrock/chat` | POST | 常规聊天（不使用 KB，用于回退） |
| `/api/bedrock/models` | GET | 可用模型列表 |
| `/api/bedrock/region-info` | GET | 区域信息 + 模型数量 |
| `/api/bedrock/change-region` | POST | 更改区域（更新 Cookie） |
| `/api/fsx/directories` | GET | 用户的可访问目录（基于 SID） |
| `/api/auth/signin` | POST | Cognito 认证 |
| `/api/auth/session` | GET | 会话信息 |
| `/api/auth/signout` | POST | 退出登录 |
| `/api/health` | GET | 健康检查 |
---
## 7. 环境变量
在 Lambda 函数中设置的环境变量。
| 变量名 | 说明 | 示例 |
|--------|------|-----|
| `DATA_BUCKET_NAME` | KB 数据源 S3 存储桶名称 | `perm-rag-demo-demo-kb-data-${ACCOUNT_ID}` |
| `BEDROCK_KB_ID` | Knowledge Base ID | `3ZZMK6YA0Q` |
| `BEDROCK_REGION` | Bedrock 区域 | `ap-northeast-1` |
| `USER_ACCESS_TABLE_NAME` | DynamoDB user-access 表名 | `perm-rag-demo-demo-user-access` |
| `COGNITO_USER_POOL_ID` | Cognito User Pool ID | `ap-northeast-1_xxxxx` |
| `COGNITO_CLIENT_ID` | Cognito Client ID | `xxxxx` |
| `ENABLE_PERMISSION_CHECK` | 启用权限检查 | `true` |
---
## 8. 故障排查
### 聊天中不返回文档信息
<!-- allow:source-language:start -->

| 症状 | 原因 | 处理 |
|------|------|------|
| 所有用户都不返回信息 | KB 未同步，或未设置 BEDROCK_KB_ID | 执行 `sync-kb-datasource.sh`，检查环境变量 |
| 即使是 admin 也不返回机密信息 | 未登记 SID 数据 | 执行 `setup-user-access.sh` |
| 有回答但没有 Citation | 使用了回退用的 Chat API | 在 Lambda 日志中确认 500 错误 |
| 「アクセス権限のあるドキュメントが見つかりませんでした」（未找到有访问权限的文档） | 没有 SID 匹配 | 检查 DynamoDB 的 SID 数据与元数据中的 SID |

<!-- allow:source-language:end -->
### 选择模型时出现 500 错误
| 症状 | 原因 | 处理 |
|------|------|------|
| 特定模型出现 500 | Legacy 模型，或不支持按需调用 | 已通过自动回退处理 |
| 所有模型都出现 500 | Lambda 超时 | 将 Lambda 超时设置为 30 秒以上 |
### 目录显示为"❓ 未知环境"
| 症状 | 原因 | 处理 |
|------|------|------|
| 显示为未知环境 | `directoryType` 是未支持的值 | 检查 `page.tsx` 中的 switch 分支 |
| 目录为空 | 未登记 SID 数据 | 执行 `setup-user-access.sh` |
---
## 8. KB/Agent 模式切换
### 概述
在页眉中放置 KB/Agent 模式切换开关，可以在两种模式之间无缝切换。
```
┌─────────────────────────────────────────────────────────┐
│ ≡  RAG System  [📚 KB] [🤖 Agent]  ➕  Nova Pro  🇯🇵  │
│                                                         │
│    📚 Knowledge Base  ← Changes dynamically by mode     │
│    🤖 Agent                                             │
└─────────────────────────────────────────────────────────┘
```
### 模式切换的机制
| 项目 | 说明 |
|------|------|
| 开关位置 | 页眉标题的右侧 |
| 状态管理 | `useState` + URL 参数（`?mode=agent`） |
| 持久化 | 通过 URL 参数持久化（可加入书签） |
| 默认值 | KB 模式（没有 `?mode` 参数） |
### 各模式的行为
| 功能 | KB 模式 | Agent 模式 |
|------|---------|------------|
| 侧边栏 | KBModeSidebar（内联） | AgentModeSidebar（组件） |
| 模型列表 | `/api/bedrock/region-info`（全部模型） | `/api/bedrock/agent-models`（仅支持 Agent 的模型） |
| 模型获取方式 | 静态配置 + API | Bedrock `ListFoundationModels` API（`ON_DEMAND` + `TEXT` 过滤） |
| 聊天 API | `/api/bedrock/kb/retrieve` | `/api/bedrock/kb/retrieve`（带 `agentMode=true` 标志） |
| SID 过滤 | ✅ 有 | ✅ 有（混合方式） |
| 页眉徽章 | 📚 Knowledge Base（蓝色） | 🤖 Agent（紫色） |
| 运行模式显示 | 📚 Knowledge Base | 🤖 Agent |
### Agent 模式的混合方式
Agent 模式为了实现 Permission-aware 的 RAG，采用混合方式。
```
User question
  │
  ▼
KB Retrieve API (vector search)
  │
  ▼
SID Filtering (same pipeline as KB mode)
  │ User SID ∩ Document SID → Allow/Deny
  ▼
Only permitted documents as context
  │
  ▼
Converse API (with Agent system prompt)
  │ "Respond using multi-step reasoning and document search as an AI agent"
  ▼
回答 + Citation表示
```
采用混合方式的原因如下。
- Bedrock Agent 的 InvokeAgent API 没有让应用侧进行 SID 过滤的余地
- KB Retrieve API 会返回元数据（`allowed_group_sids`），因此可以进行 SID 过滤
- 可以原样复用现有的 SID 过滤管道
### 动态获取支持 Agent 的模型
支持 Agent 的模型不硬编码，而是从 Bedrock API 动态获取。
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
Filter:
  - TEXT入力 + TEXT出力
  - ON_DEMAND inference support
  - Exclude Embedding models
  │
  ▼
Agent-compatible model list (no maintenance required)
```
### AgentModeSidebar 的构成
工作流选择已整合到中央的卡片网格中，因此从侧边栏中移除。侧边栏由 Agent 信息显示和可折叠的系统管理部分构成。
<!-- allow:source-language:start --> <!-- sample data or a query that must match the Japanese sample documents -->
```
┌─────────────────────────┐
│ Workflow Information     │
│  [Agent選択 ▼]          │
│  Agent ID: 1YZW9MRRSA   │
│  Agent名: presentation..│
│  Status: ✅ PREPARED     │
│  Description: Based on..│
│  [🚀 新規作成] [🗑 削除]│
├─────────────────────────┤
│ ▶ ⚙ システム管理       │  ← CollapsiblePanel（デフォルト折りたたみ）
│   Region Settings        │
│   AI Model Selection     │
│   機能                   │
│   Chat History           │
└─────────────────────────┘
```
<!-- allow:source-language:end -->
![Agent 模式侧边栏](../screenshots/agent-mode-sidebar.png)
### 工作流选择
工作流选择已整合到中央的卡片网格中（参见第 9 节）。点击卡片时，会自动搜索或动态创建与类别对应的 Bedrock Agent，并将提示词自动设置到聊天输入框中（`agent-workflow-selected` 自定义事件）。
### Agent 调用流程（正式实现）
```
User question or workflow selection
  │
  ▼
InvokeAgent API（Bedrock Agent Runtime）
  │ Agent ID + Alias ID + Session ID
  │ Streaming response
  ▼
Agent 多段階推論
  ├── KB検索（Agent内部）
  ├── Action Group invocation (when configured)
  └── 回答生成
  │
  ▼
Success → Agent response + Citation (extracted from trace)
  │
  ▼ Fallback on failure
KB Retrieve API → SID Filtering → Converse API
  │ (Hybrid method, Permission-aware guaranteed)
  ▼
回答 + Citation表示
```
### 相关文件
| 文件 | 角色 |
|---------|------|
| `docker/nextjs/src/app/[locale]/genai/page.tsx` | 模式切换开关、按条件渲染侧边栏 |
| `docker/nextjs/src/components/bedrock/AgentModeSidebar.tsx` | Agent 模式侧边栏 |
| `docker/nextjs/src/components/bedrock/AgentInfoSection.tsx` | Agent 选择与信息显示 |
| `docker/nextjs/src/components/bedrock/ModelSelector.tsx` | 模型选择（通过 `mode` 属性切换 KB/Agent） |
| `docker/nextjs/src/app/api/bedrock/agent-models/route.ts` | 支持 Agent 的模型 API（动态获取） |
| `docker/nextjs/src/app/api/bedrock/agent/route.ts` | Agent API（invoke、create、delete、list） |
| `docker/nextjs/src/hooks/useAgentMode.ts` | 模式切换逻辑 |
| `docker/nextjs/src/hooks/useAgentsList.ts` | 获取 Agent 列表 |
| `docker/nextjs/src/store/useAgentStore.ts` | Agent 状态管理（Zustand） |
---
## 9. 基于卡片的任务导向 UI
### 概述
在聊天区域的初始状态（不存在用户消息时）显示卡片网格的功能。KB 模式提供 14 张按目的划分的卡片（文档搜索、摘要创建等），以及通过卡片列表上方的"行业"选择切换的行业卡片（21 个行业 × 3 张，`INDUSTRY_CARDS`）；Agent 模式提供 14 张工作流卡片（财务分析、项目管理、演示文稿创建等）。用户一键即可输入提示词。
![KB 模式卡片网格](../screenshots/kb-mode-cards-full.png)
选择行业后，会切换为该行业的 3 张卡片（查找、起草、确认）。下面的图片是在本地开发服务器（`next dev`）上模拟认证后截取的，不是部署环境，可访问目录显示为 0 个。
![行业选择（通用）](../screenshots/industry-selector-general-ja.png)
![行业卡片（法务，日语）](../screenshots/industry-cards-legal-ja.png)
![行业卡片（制造，英语）](../screenshots/industry-cards-manufacturing-en.png)
下面是在部署环境（ap-northeast-1，2026-11-14）中，使用 `demo-data/scripts/load-industry-pack.sh` 加载的法务包截取的画面。法务部的演示用户通过"合同条款提取"卡片询问 NDA 模板时，仅限法务部和 Domain Admins 访问的 `nda-template-standard.md` 会带着"受限"徽章被引用。
![行业卡片（法务，部署环境）](../screenshots/industry-live-legal-cards-ja.png)
![法务部用户的回答与引用](../screenshots/industry-live-legal-allowed-ja.png)
开发部的演示用户提出同样的问题时，引用仅剩对所有人公开的 `contract-review-guidelines.md`，回答称找不到 NDA 模板。
![开发部用户的回答与引用](../screenshots/industry-live-legal-denied-ja.png)
```
┌─────────────────────────────────────────────────────────────┐
│ ≡  RAG System  [📚 KB] [🤖 Agent]  ➕  Nova Pro  🇯🇵      │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  ┌─ InfoBanner ──────────────────────────────────────────┐  │
│  │ admin@example.com | admin | 📁 3 directories  ▼      │  │
│  └───────────────────────────────────────────────────────┘  │
│                                                             │
│  [All] [Search] [Summary] [Learning] [Analysis] ← CategoryFilter │
│                                                             │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐                    │
│  │ 🔍       │ │ 📝       │ │ 📚       │                    │
│  │ 文書検索  │ │ 要約作成  │ │ 学習問題  │  ← TaskCard     │
│  │ Search    │ │ Creation │ │ Generator│                    │
│  └──────────┘ └──────────┘ └──────────┘                    │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐                    │
│  │ ⚖       │ │ 🏷       │ │ 📊       │                    │
│  │ Compare  │ │ Keyword  │ │ Report   │                    │
│  │ Analysis │ │ Search   │ │ Summary  │                    │
│  └──────────┘ └──────────┘ └──────────┘                    │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```
### 组件构成
| 组件 | 文件路径 | 角色 |
|--------------|------------|------|
| CardGrid | `docker/nextjs/src/components/cards/CardGrid.tsx` | 主容器。整合 InfoBanner、CategoryFilter 和 TaskCard，负责按模式显示卡片、过滤和按收藏排序 |
| TaskCard | `docker/nextjs/src/components/cards/TaskCard.tsx` | 单个卡片组件（KB/Agent 通用）。显示图标、标题、说明文字和收藏切换 |
| InfoBanner | `docker/nextjs/src/components/cards/InfoBanner.tsx` | 权限信息横幅。将现有 Introduction Text 的信息以紧凑形式折叠/展开显示 |
| CategoryFilter | `docker/nextjs/src/components/cards/CategoryFilter.tsx` | 类别过滤芯片。按模式的类别筛选卡片 |
#### 组件层级
```
CardGrid
├── InfoBanner          # Permission information banner (collapsible/expandable)
├── CategoryFilter      # Category filter chips
└── TaskCard × N        # Individual cards (grid display)
    └── Favorite button  # ★/☆ toggle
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
### 卡片数据
卡片数据统一在 `docker/nextjs/src/constants/card-constants.ts` 中管理。
#### CardData 类型定义
```typescript
interface CardData {
  id: string;                // 一意識別子 (例: 'kb-doc-search')
  icon: string;              // emoji (例: '🔍')
  titleKey: string;          // Translation key (e.g., 'cards.kb.docSearch.title')
  descriptionKey: string;    // Translation key (e.g., 'cards.kb.docSearch.description')
  promptTemplateKey: string; // Translation key (e.g., 'cards.kb.docSearch.prompt')
  category: string;          // Category ID (e.g., 'search')
  mode: 'kb' | 'agent';     // Display mode
}
```
#### KB 模式卡片列表（14 张）
##### 调查类（8 张）
| ID | 图标 | 类别 | 用途 |
|----|---------|---------|------|
| `kb-doc-search` | 🔍 | search | 文档搜索 |
| `kb-doc-summary` | 📝 | summary | 摘要创建 |
| `kb-quiz-gen` | 📚 | learning | 学习题创建 |
| `kb-compare` | ⚖ | analysis | 比较分析 |
| `kb-keyword-search` | 🏷 | search | 关键词搜索 |
| `kb-report-summary` | 📊 | summary | 报告摘要 |
| `kb-qa-gen` | ❓ | learning | 问答生成 |
| `kb-trend-analysis` | 📈 | analysis | 趋势分析 |
##### 输出类（6 张）
| ID | 图标 | 类别 | 用途 |
|----|---------|---------|------|
| `kb-presentation` | 🎬 | output | 演示文稿创建 |
| `kb-approval` | 📋 | output | 审批文档创建 |
| `kb-minutes` | 🗒 | output | 会议纪要创建 |
| `kb-report-gen` | 📑 | output | 报告自动生成 |
| `kb-contract` | 📄 | output | 合同审查 |
| `kb-onboarding` | 🎓 | output | 入职材料 |
#### Agent 模式卡片列表（14 张）
##### 研究类（8 张）
| ID | 图标 | 类别 | 用途 |
|----|---------|---------|------|
| `agent-financial` | 📊 | financial | 财务报告分析 |
| `agent-project` | 📝 | project | 项目进度确认 |
| `agent-cross-search` | 🔍 | search | 跨文档搜索 |
| `agent-hr` | 📋 | hr | 人事政策确认 |
| `agent-risk` | ⚠ | financial | 风险分析 |
| `agent-milestone` | 🎯 | project | 里程碑管理 |
| `agent-compliance` | 🔐 | hr | 合规确认 |
| `agent-data-analysis` | 📉 | search | 数据分析 |
##### 输出类（6 张）
| ID | 图标 | 类别 | 用途 |
|----|---------|---------|------|
| `agent-presentation` | 📊 | presentation | 演示文稿创建 |
| `agent-approval` | 📋 | approval | 审批文档创建 |
| `agent-minutes` | 📝 | minutes | 会议纪要创建 |
| `agent-report` | 📈 | report | 报告创建 |
| `agent-contract` | 📄 | contract | 合同审查 |
| `agent-onboarding` | 🎓 | onboarding | 入职材料创建 |
![Agent 模式卡片网格](../screenshots/agent-mode-card-grid.png)
### 显示条件
CardGrid 的显示由是否存在用户消息来控制。
| 条件 | 显示内容 |
|------|---------|
| 没有用户消息（`messages` 中 `role === 'user'` 为 0 条） | 显示 CardGrid |
| 有用户消息（`role === 'user'` 为 1 条以上） | 显示常规消息列表 + "🔄 返回工作流选择"按钮 |
| 点击"新聊天"按钮 | 创建新会话 → 重新显示 CardGrid |
| 点击"🔄 返回工作流选择"按钮 | 创建新会话 → 重新显示 CardGrid |
```typescript
// Display switching logic in page.tsx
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
  // Existing message list display
  currentSession?.messages?.map(...)
)}
```
### "返回工作流选择"按钮
聊天过程中（存在 1 条以上用户消息时），聊天输入框上方会显示"🔄 返回工作流选择"按钮。点击后会创建新会话并返回卡片网格。
![聊天回答 + Citation + 返回按钮](../screenshots/kb-mode-chat-citation.png)
| 项目 | 说明 |
|------|------|
| 显示条件 | `currentSession.messages` 中 `role === 'user'` 有 1 条以上 |
| 位置 | 聊天输入框的上方 |
| 行为 | 创建新的 ChatSession，并通过 `setCurrentSession` 设置。卡片网格重新显示 |
| 样式 | 文字链接风格（`text-blue-600`），带 🔄 图标 |
### 收藏管理
#### Zustand store
**文件**: `docker/nextjs/src/store/useFavoritesStore.ts`
```typescript
interface FavoritesStore {
  favorites: string[];                        // Favorite card ID list
  toggleFavorite: (cardId: string) => void;   // Favorite toggle (add/remove)
  isFavorite: (cardId: string) => boolean;    // Favorite check
}
```
| 项目 | 说明 |
|------|------|
| 持久化方式 | Zustand `persist` 中间件 + localStorage |
| localStorage 键 | `card-favorites-storage` |
| 回退 | 不支持 localStorage 时仅保存在内存中（会话期间保留） |
| 排序行为 | 收藏的卡片显示在网格开头。各组内的相对顺序保持不变 |
#### 排序逻辑
```typescript
// card-constants.ts
function sortCardsByFavorites(cards: CardData[], favorites: string[]): CardData[] {
  const favoriteSet = new Set(favorites);
  const favoriteCards = cards.filter((card) => favoriteSet.has(card.id));
  const nonFavoriteCards = cards.filter((card) => !favoriteSet.has(card.id));
  return [...favoriteCards, ...nonFavoriteCards];
}
```
### 类别过滤
下面两张表的"显示名称（ja）"列是界面上实际显示的日语字符串，按原样保留，并在"中文含义"列给出对应的中文。
#### KB 模式类别
<!-- allow:source-language:start -->

| 类别 ID | 翻译键 | 显示名称（ja） | 中文含义 |
|-----------|---------|------------|------|
| `all` | `cards.categories.all` | すべて | 全部 |
| `search` | `cards.categories.search` | 検索 | 搜索 |
| `summary` | `cards.categories.summary` | 要約 | 摘要 |
| `learning` | `cards.categories.learning` | 学習 | 学习 |
| `analysis` | `cards.categories.analysis` | 分析 | 分析 |
| `output` | `cards.categories.output` | 資料作成 | 文档创建 |

<!-- allow:source-language:end -->
#### Agent 模式类别
<!-- allow:source-language:start -->

| 类别 ID | 翻译键 | 显示名称（ja） | 中文含义 |
|-----------|---------|------------|------|
| `all` | `cards.categories.all` | すべて | 全部 |
| `financial` | `cards.categories.financial` | 財務 | 财务 |
| `project` | `cards.categories.project` | プロジェクト | 项目 |
| `hr` | `cards.categories.hr` | 人事 | 人事 |
| `search` | `cards.categories.search` | 検索 | 搜索 |
| `presentation` | `cards.categories.presentation` | 資料作成 | 文档创建 |
| `approval` | `cards.categories.approval` | 申請・稟議 | 申请与审批 |
| `minutes` | `cards.categories.minutes` | 議事録 | 会议纪要 |
| `report` | `cards.categories.report` | レポート | 报告 |
| `contract` | `cards.categories.contract` | 契約 | 合同 |
| `onboarding` | `cards.categories.onboarding` | オンボーディング | 入职 |

<!-- allow:source-language:end -->
#### 过滤行为
| 操作 | 行为 |
|------|------|
| 选择类别 | 仅显示与所选类别一致的卡片 |
| 选择"全部" | 显示当前模式的全部卡片 |
| 切换模式（KB↔Agent） | 将类别选择重置为"全部" |
### InfoBanner
将现有 Introduction Text 的信息汇总为紧凑的横幅。
#### 折叠状态（默认）
单行显示: `用户名 | 角色 | 📁 可访问 N 个目录`
#### 展开状态
| 显示项目 | 说明 |
|---------|------|
| 用户名 | Cognito JWT 中的邮箱地址 |
| 角色 | `admin` 或 `user` |
| SID | 用户的安全标识符 |
| 目录列表 | FSx for ONTAP / RAG / Embedding 共 3 种 |
| 权限详情 | 读取 ✅/❌、写入 ✅/❌、执行 ✅/❌ |
保留了现有 Introduction Text 中包含的全部信息（用户名、角色、SID、目录列表、权限详情）。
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
### 翻译
支持全部 8 种语言。翻译键定义在各语言的 `messages/{locale}.json` 内的 `cards` 命名空间中。
| 语言 | 语言代码 | 翻译文件 |
|------|---------|------------|
| 日语 | `ja` | `docker/nextjs/src/messages/ja.json` |
| 英语 | `en` | `docker/nextjs/src/messages/en.json` |
| 中文（简体） | `zh-CN` | `docker/nextjs/src/messages/zh-CN.json` |
| 中文（繁体） | `zh-TW` | `docker/nextjs/src/messages/zh-TW.json` |
| 韩语 | `ko` | `docker/nextjs/src/messages/ko.json` |
| 法语 | `fr` | `docker/nextjs/src/messages/fr.json` |
| 德语 | `de` | `docker/nextjs/src/messages/de.json` |
| 西班牙语 | `es` | `docker/nextjs/src/messages/es.json` |
#### 翻译键结构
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
### 相关文件
| 文件 | 角色 |
|---------|------|
| `docker/nextjs/src/components/cards/CardGrid.tsx` | 卡片网格主容器 |
| `docker/nextjs/src/components/cards/TaskCard.tsx` | 单个卡片组件（KB/Agent 通用） |
| `docker/nextjs/src/components/cards/InfoBanner.tsx` | 权限信息横幅（折叠/展开） |
| `docker/nextjs/src/components/cards/CategoryFilter.tsx` | 类别过滤芯片 |
| `docker/nextjs/src/constants/card-constants.ts` | 卡片数据定义、辅助函数、AGENT_CATEGORY_MAP |
| `docker/nextjs/src/store/useFavoritesStore.ts` | 收藏管理 Zustand store |
| `docker/nextjs/src/services/cardAgentBindingService.ts` | Agent 搜索、动态创建、卡片绑定服务 |
| `docker/nextjs/src/store/useCardAgentMappingStore.ts` | 卡片与 Agent 映射的持久化 |
| `docker/nextjs/src/messages/{locale}.json` | 翻译文件（`cards` 命名空间） |
| `docker/nextjs/src/app/[locale]/genai/page.tsx` | CardGrid 集成、显示条件控制、返回按钮 |
---
## 10. 侧边栏布局改版
### 概述
重新设计 Agent 模式的侧边栏，使 System Settings（区域、模型选择等）可以折叠，并将工作流部分放在侧边栏顶部。
### 布局构成
在 KB 模式和 Agent 模式中，系统管理部分（区域、模型选择等）都可以折叠。
#### KB 模式
<!-- allow:source-language:start --> <!-- sample data or a query that must match the Japanese sample documents -->
```
┌─────────────────────────┐
│ User Information         │
│  admin@example.com       │
│  (administrator)         │
├─────────────────────────┤
│ Access Permissions       │
│  📁 Directory ✅ Read    │
├─────────────────────────┤
│ ▶ ⚙ システム管理       │  ← CollapsiblePanel（折りたたみ可能）
│   Bedrock Region         │
│   AI Model Selection     │
│   Chat History           │
│   KB機能                │
└─────────────────────────┘
```
<!-- allow:source-language:end -->
#### Agent 模式
<!-- allow:source-language:start --> <!-- sample data or a query that must match the Japanese sample documents -->
```
┌─────────────────────────┐
│ Workflow Information     │
│  [Agent選択 ▼]          │
│  Agent ID / Agent名     │
│  Status / Description    │
│  [🚀 新規作成] [🗑 削除]│
├─────────────────────────┤
│ ▶ ⚙ システム管理       │  ← CollapsiblePanel（デフォルト折りたたみ）
│   Region Settings        │
│   AI Model Selection     │
│   機能                   │
│   Chat History           │
└─────────────────────────┘
```
<!-- allow:source-language:end -->
### 新增组件
| 组件 | 文件路径 | 角色 |
|--------------|------------|------|
| CollapsiblePanel | `docker/nextjs/src/components/ui/CollapsiblePanel.tsx` | 折叠/展开面板。包裹 System Settings 部分 |
| WorkflowSection | `docker/nextjs/src/components/ui/WorkflowSection.tsx` | 工作流卡片列表。Agent 模式时显示在侧边栏顶部 |
### 状态管理
| Store | 文件路径 | 角色 |
|-------|------------|------|
| useSidebarStore | `docker/nextjs/src/store/useSidebarStore.ts` | 管理侧边栏折叠状态（Zustand + localStorage 持久化） |
### 行为规格
| 项目 | 说明 |
|------|------|
| 默认状态 | System Settings：折叠（KB/Agent 两种模式） |
| 持久化 | 通过 localStorage 使用 Zustand persist 中间件 |
| KB 模式时 | 用户信息 + 访问权限 + 可折叠的系统管理 |
| Agent 模式时 | Agent 信息（选择、创建、删除）+ 可折叠的系统管理 |
---
## 11. 动态 Agent-Card 绑定
### 概述
点击卡片时搜索与类别对应的 Agent，不存在则动态创建并与卡片绑定的功能。
### 流程
```
Card click
  │
  ▼
cardAgentBindingService
  │ 1. Determine category via AGENT_CATEGORY_MAP
  │ 2. Search for existing Agent (name matching)
  │ 3. If not found → Dynamically create via Bedrock CreateAgent API
  │ 4. Persist card-Agent mapping
  ▼
Execute via Agent InvokeAgent API
```
### AGENT_CATEGORY_MAP（10 个类别）
定义卡片类别与 Agent 对应关系的映射。每个类别都设置了 Agent 名称前缀、系统提示词和推荐模型。
| 类别 | Agent 名称前缀 | 用途 |
|---------|---------------------|------|
| financial | FinancialAnalysis | 财务报告分析、风险分析 |
| project | ProjectManagement | 项目进度、里程碑管理 |
| hr | HRPolicy | 人事政策、合规 |
| search | DocumentSearch | 跨文档搜索、数据分析 |
| presentation | PresentationDraft | 演示文稿创建 |
| approval | ApprovalDocument | 审批文档创建 |
| minutes | MeetingMinutes | 会议纪要创建 |
| report | ReportGeneration | 报告创建 |
| contract | ContractReview | 合同审查 |
| onboarding | OnboardingGuide | 入职 |
### 相关文件
| 文件 | 角色 |
|---------|------|
| `docker/nextjs/src/services/cardAgentBindingService.ts` | Agent 搜索、动态创建、卡片绑定服务 |
| `docker/nextjs/src/store/useCardAgentMappingStore.ts` | 卡片与 Agent 映射的持久化（Zustand + localStorage） |
| `docker/nextjs/src/app/api/bedrock/agent/route.ts` | Agent CRUD API（create、list、delete、invoke） |
---
## 12. 输出导向的工作流卡片
### 概述
将 Agent 模式的卡片扩展为"研究类"8 张 + "输出类"6 张，共 14 张。输出类卡片以生成具体成果物（演示文稿、审批文档、会议纪要、报告、合同、入职材料）为目的。
### Agent 模式卡片列表（14 张）
#### 研究类（现有 8 张）
| ID | 图标 | 类别 | 用途 |
|----|---------|---------|------|
| `agent-financial` | 📊 | financial | 财务报告分析 |
| `agent-project` | 📝 | project | 项目进度确认 |
| `agent-cross-search` | 🔍 | search | 跨文档搜索 |
| `agent-hr` | 📋 | hr | 人事政策确认 |
| `agent-risk` | ⚠ | financial | 风险分析 |
| `agent-milestone` | 🎯 | project | 里程碑管理 |
| `agent-compliance` | 🔐 | hr | 合规确认 |
| `agent-data-analysis` | 📉 | search | 数据分析 |
#### 输出类（新增 6 张）
| ID | 图标 | 类别 | 用途 |
|----|---------|---------|------|
| `agent-presentation` | 🎤 | presentation | 演示文稿创建 |
| `agent-approval` | 📑 | approval | 审批文档创建 |
| `agent-minutes` | 🗒 | minutes | 会议纪要创建 |
| `agent-report` | 📈 | report | 报告创建 |
| `agent-contract` | 📄 | contract | 合同审查 |
| `agent-onboarding` | 🎓 | onboarding | 入职材料创建 |
### 点击卡片时的行为
1. 根据卡片的类别参照 `AGENT_CATEGORY_MAP`
2. `cardAgentBindingService` 搜索或动态创建对应的 Agent
3. 将映射持久化到 `useCardAgentMappingStore`
4. 通过 Agent InvokeAgent API 执行提示词
---
## 13. Citation Display：文件路径显示与访问级别徽章
### 概述
CitationDisplay 组件（`docker/nextjs/src/components/chat/CitationDisplay.tsx`）会针对 RAG 搜索结果中的每个来源文档，显示 FSx for ONTAP 上的文件路径和访问级别徽章。
### 文件路径显示
从 S3 URI 中提取 FSx for ONTAP 上的文件路径并显示。不仅显示文件名，还包含目录路径，以免同名文件位于不同文件夹时造成混淆。
| 显示形式 | 示例 |
|---------|-----|
| S3 URI | `s3://bucket-alias/confidential/financial-report.md` |
| 显示路径 | `confidential/financial-report.md` |
```typescript
// Extract FSx file path from S3 URI
function extractFilePath(s3Uri: string, fileName: string): string {
  if (!s3Uri) return fileName;
  const withoutProtocol = s3Uri.replace(/^s3:\/\/[^/]+\//, '');
  return withoutProtocol || fileName;
}
```
### 访问级别徽章
| `access_level` 值 | 徽章颜色 | 显示标签 | 含义 |
|-------------------|---------|-----------|------|
| `public` | 绿色（Green） | 所有人可访问 | Everyone SID（所有用户都可访问） |
| `confidential` | 红色（Red） | 仅管理员 | 仅 Domain Admins SID 可访问 |
| `restricted` | 黄色（Yellow） | 特定组 | 特定组（例如 Engineering + Domain Admins） |
| 其他 / 未设置 | 黄色（Yellow） | （原样显示原始值） | 未分类的访问级别 |
`access_level` 未设置（`metadata.access_level` 不存在）时，不显示徽章本身。
### 数据源
徽章的标签取自 S3 上文档附带的 `.metadata.json` 的 `access_level` 字段。
```json
{
  "metadataAttributes": {
    "access_level": "public",
    "allowed_group_sids": ["S-1-1-0"]
  }
}
```
`access_level` 是文档的分类标签（用于显示），实际的访问控制通过 `allowed_group_sids` 进行 SID 过滤。两个字段的用途如下。
| 字段 | 用途 |
|-----------|------|
| `access_level` | 用于 UI 上的徽章显示（视觉分类） |
| `allowed_group_sids` | 用于服务端的 SID 匹配（实际的权限控制） |
两者相互独立，修改 `access_level` 不会影响访问控制。
### 标签的自定义
添加新的 `access_level` 值时，请在 `CitationDisplay.tsx` 的 `getAccessLevelLabel()` 函数中添加 case。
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
    // Add a new access level:
    case 'internal':
      return '社内限定';
    default:
      return accessLevel; // Display undefined values as-is
  }
}
```
要更改徽章的颜色，请编辑同一文件内条件分支（`access_level === 'public'` 等）对应的 Tailwind CSS 类。
---
## 10. Agent Directory：Agent 管理界面
**最后更新**: 2026-03-29
### 概述
Agent Directory（`/[locale]/genai/agents`）是以目录形式列出和管理 Bedrock Agent 的专用界面。参考 Bedrock Engineer 的 Agent Directory UX 模式设计。
### 访问方式
- URL: `/{locale}/genai/agents`（例如 `/ja/genai/agents`、`/en/genai/agents`）
- 从页眉的"📋 Agent 列表"链接访问
- 从导航栏的"Agent 列表"标签访问
![Agent Directory：带企业标签的列表界面](../screenshots/agent-directory-enterprise.png)
### 导航栏
界面顶部显示 3 个标签。
| 标签 | 跳转目标 | 说明 |
|------|--------|------|
| Agent 模式 | `/genai?mode=agent` | Agent 模式的卡片网格界面 |
| Agent 列表 | `/genai/agents` | Agent Directory（当前界面） |
| KB 模式 | `/genai` | KB 模式的卡片网格界面 |
导航栏的右侧放置了深色模式切换（☀/🌙）和语言切换下拉菜单。
### Agent 列表（网格视图）
#### 搜索与过滤
| 功能 | 说明 |
|------|------|
| 文本搜索 | 对 Agent 名称和说明进行不区分大小写（case-insensitive）的部分匹配搜索 |
| 类别过滤 | 10 个类别（financial、project、hr、search、presentation、approval、minutes、report、contract、onboarding）+ "全部" |
搜索和类别过滤可以组合使用（AND 条件）。
#### Agent 卡片
每张卡片显示以下信息。
| 项目 | 说明 |
|------|------|
| Agent 名称 | Bedrock Agent 的名称 |
| 状态徽章 | 准备完成（绿色）/ 创建中・准备中（蓝色 + 旋转图标）/ 失败（红色）/ 其他（灰色） |
| 说明 | Agent 的说明文字（最多 2 行） |
| 类别标签 | 根据 Agent 名称和说明通过关键词匹配自动推断（紫色标签） |
点击卡片会跳转到详情面板。
#### 状态徽章的颜色映射
| 状态 | 颜色 | 旋转图标 |
|-----------|-----|---------|
| PREPARED | 绿色 | 无 |
| CREATING / PREPARING | 蓝色 | 有 |
| FAILED | 红色 | 无 |
| NOT_PREPARED / DELETING / VERSIONING / UPDATING | 灰色 | 无 |
### Agent 详情面板
点击 Agent 卡片时显示的详情界面。
#### 显示项目
| 项目 | 数据源 |
|------|------------|
| Agent ID | `GetAgentCommand` |
| Agent 名称 | 同上 |
| 说明 | 同上 |
| 状态 | 同上 |
| 模型 | `foundationModel` |
| 版本 | `agentVersion` |
| 创建日期 | `createdAt`（按语言区域显示日期） |
| 最后更新 | `updatedAt`（按语言区域显示日期） |
| 系统提示词 | `instruction`（可折叠） |
| Action Group | `actionGroups[]`（列表显示） |
#### 操作按钮
| 按钮 | 行为 |
|--------|------|
| 在聊天中使用 | 设置 `useAgentStore.selectedAgentId` 并跳转到 `/genai?mode=agent` |
| 编辑 | 切换到内联编辑表单 |
| 导出 | 将 Agent 配置作为 JSON 文件下载（`enableAgentSharing` 时） |
| 上传到共享存储桶 | 将 Agent 配置上传到 S3 共享存储桶（`enableAgentSharing` 时） |
| 创建计划 | 通过 EventBridge Scheduler 设置 cron 定期执行（`enableAgentSchedules` 时） |
| 删除 | 包含 Agent 名称的确认对话框 → 执行 Delete API |
![Agent 详情面板（带导出、共享、计划功能）](../screenshots/agent-detail-panel.png)
### Agent 编辑表单
通过详情面板的"编辑"按钮显示的表单。
| 字段 | 类型 | 校验 |
|-----------|-----|-------------|
| Agent 名称 | 文本输入 | 必须 3 个字符以上 |
| 说明 | 文本输入 | 可选 |
| 系统提示词 | 文本区域 | 可选 |
| 模型 | 下拉菜单 | 从 7 个模型中选择 |
保存时会执行 `Update API` → `PrepareAgent`。出错时会保留表单中输入的内容。
### Agent 创建表单（从模板创建）
点击模板卡片上的"从模板创建"，或在 Agent 模式下点击卡片而 Agent 尚未创建时显示。
#### 模板列表（10 个类别）
| 类别 | Agent 名称模式 | 模型 |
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
模板的值会预先填入，可以编辑全部字段（Agent 名称、说明、系统提示词、模型）后再创建。
![Agent 创建表单](../screenshots/agent-creator-form.png)
#### 创建流程
```
Template selection → Display creation form (values are editable)
  → Click "Create and Deploy"
  → CreateAgent → PrepareAgent → CreateAgentAlias
  → 進捗表示（作成中 → 準備中 → 完了）
  → Automatically added to Agent list
```
#### 从 Agent 模式卡片创建的流程
```
Click card in Agent mode
  → Check cache → Search for existing Agent (keyword matching)
  → If not found: Redirect to /genai/agents?create={category}
  → Agent Directory creation form opens automatically
  → After creation, return to Agent list
```
### API 集成
Agent Directory 共用现有的 `/api/bedrock/agent` API，没有新增端点。
| 操作 | 请求 | 用途 |
|-----------|----------|------|
| `list` | `POST {action: 'list'}` | 获取 Agent 列表 |
| `get` | `POST {action: 'get', agentId}` | 获取 Agent 详情 |
| `create` | `POST {action: 'create', agentName, instruction, foundationModel, description, attachActionGroup}` | 从模板创建 Agent |
| `update` | `POST {action: 'update', agentId, agentName, description, instruction, foundationModel}` | 保存 Agent 编辑 |
| `delete` | `POST {action: 'delete', agentId}` | 删除 Agent |
### 状态管理
| Store | 用途 | 持久化 |
|--------|------|--------|
| `useAgentDirectoryStore` | Agent 列表、所选 Agent、搜索查询、类别、视图模式、创建进度 | 无（每次通过 API 获取） |
| `useAgentStore` | `selectedAgentId`（聊天界面使用的 Agent） | localStorage |
| `useCardAgentMappingStore` | 卡片 ID → Agent ID 映射 | localStorage |
### i18n 支持
通过 `agentDirectory` 命名空间支持 8 种语言（ja、en、ko、zh-CN、zh-TW、fr、de、es）。翻译键同时定义在 `messages/{locale}.json` 和 `src/messages/{locale}.json` 中。
### 组件构成
```
AgentDirectoryPage (page.tsx)
├── NavigationBar          # Agent Mode / Agent List / KB Mode tabs
├── ThemeToggle            # Dark mode toggle
├── LanguageSwitcher       # 言語切替
└── AgentDirectory         # Main container
    ├── TabBar                      # Agent List / Shared Agents / Schedule Tasks
    ├── ImportButton                # JSON import button
    ├── SearchBar + CategoryFilter  # Search & filter
    ├── AgentCard[]                 # Agent card grid
    ├── AgentTemplateSection        # Template list
    │   └── TemplateCard[]          # Template cards
    ├── AgentDetailPanel            # Agent詳細表示
    │   ├── ScheduleForm            # Schedule settings
    │   └── ExecutionHistoryList    # 実行履歴
    ├── AgentEditor                 # Agent edit form
    │   ├── ActionGroupSelector     # Tool selection
    │   ├── GuardrailSettings       # Guardrail settings
    │   └── InferenceProfileSelector # Inference profile selection
    ├── AgentCreator                # Agent creation form
    │   ├── ActionGroupSelector     # Tool selection
    │   ├── GuardrailSettings       # Guardrail settings
    │   └── InferenceProfileSelector # Inference profile selection
    ├── ImportDialog                # JSON import dialog
    └── SharedConfigPreview         # Shared Agent configuration preview
```
### 错误处理
| 错误情形 | 处理 |
|-------------|------|
| 获取 Agent 列表失败 | 错误消息 + 重试按钮 |
| 获取 Agent 详情失败 | 错误消息，返回网格视图 |
| 创建 Agent 失败 | 在进度条中显示错误，保留表单输入 |
| 更新 Agent 失败 | 错误消息，保留表单输入 |
| 删除 Agent 失败 | 错误消息 |
| 过滤结果为 0 条 | 显示"未找到符合条件的 Agent"消息 |
---
## 11. 侧边栏：聊天历史设置
**最后更新**: 2026-03-29
### 概述
聊天历史的保存设置在 KB 模式和 Agent 模式中通用，作为侧边栏中的独立部分显示（放在系统管理 CollapsiblePanel 的上方）。
### 显示内容
| 状态 | 图标 | 文本 | 背景色 |
|------|---------|---------|--------|
| 保存启用 | 💾 | "保存历史" + "自动保存" | 绿色（`bg-green-100`） |
| 保存禁用 | 🚫 | "历史已禁用" + "仅会话" | 灰色（`bg-gray-50`） |
### 数据流
```
Toggle button click
  → useChatStore.setSaveHistory(!saveHistory)
  → If saveHistory === true:
    → saveChatHistory() is automatically executed after message send
    → Saved to DynamoDB chat-history table
```
### KB 模式与 Agent 模式的差异
| 项目 | KB 模式 | Agent 模式 |
|------|---------|------------|
| 侧边栏位置 | FSx for ONTAP 目录信息的下方 | Agent 信息部分的下方 |
| Store | `useChatStore.saveHistory` | `useChatStore.saveHistory`（通用） |
| 保存位置 | DynamoDB | DynamoDB（通用） |
#### KB 模式侧边栏
![KB 模式侧边栏](../screenshots/kb-mode-sidebar.png)
#### Agent 模式侧边栏
![Agent 模式侧边栏](../screenshots/agent-mode-sidebar.png)
---
## 12. 消息输入区域
**最后更新**: 2026-03-29
### 布局
```
[➕] [Text input field                              ] [Send button]
```
| 元素 | 说明 |
|------|------|
| ➕ 按钮 | 开始新的聊天会话。返回卡片网格 |
| 文本输入 | 输入消息。发送期间禁用 |
| 发送按钮 | 发送消息。输入为空或发送期间禁用 |
聊天过程中，输入区域上方会显示"🔄 返回工作流选择"链接。
---
## 截图拍摄指南
为文档拍摄截图时，请按以下步骤拍摄各界面。
### 所需的截图
| 文件名 | 界面 | 拍摄步骤 |
|-----------|------|---------|
| `agent-directory-enterprise.png` | Agent Directory 列表（带企业标签） | 访问 `/ja/genai/agents` |
| `agent-directory-shared-tab.png` | 共享 Agent 标签 | 在 Agent Directory 中点击"共享 Agent"标签 |
| `agent-directory-schedules-tab.png` | 计划任务标签 | 在 Agent Directory 中点击"计划任务"标签 |
| `agent-creator-form.png` | Agent 创建表单 | 点击模板上的"从模板创建" |
| `agent-detail-panel.png` | Agent 详情面板 | 在 Agent 列表中点击 Agent 卡片 |
| `agent-mode-card-grid.png` | Agent 模式卡片网格 | 访问 `/ja/genai?mode=agent` |
| `kb-mode-cards-full.png` | KB 模式卡片网格 | 访问 `/ja/genai` |
| `kb-mode-chat-citation.png` | 聊天回答 + Citation | 在 KB 模式下发送问题 |
保存位置：`docs/screenshots/`
---
## 14. 企业 Agent 功能（可选）
**最后更新**: 2026-03-30
### 概述
这是一组可通过 CDK 部署时的可选参数启用的、面向企业的 Agent 管理功能。
### 启用方法
```bash
# Enable Agent sharing feature
npx cdk deploy --all -c enableAgentSharing=true
# Enable Agent scheduled execution feature
npx cdk deploy --all -c enableAgentSchedules=true
# Enable both
npx cdk deploy --all -c enableAgent=true -c enableAgentSharing=true -c enableAgentSchedules=true
```
### 5 项功能
| # | 功能 | CDK 参数 | 追加资源 |
|---|------|-------------|------------|
| 1 | Agent Tool Selection UI | 无（仅 UI 功能） | 无 |
| 2 | Guardrails UI Settings | `enableGuardrails` | Bedrock Guardrail |
| 3 | Application Inference Profiles | 无（仅 UI 功能） | 无 |
| 4 | Organization Sharing | `enableAgentSharing` | S3 存储桶（`${prefix}-shared-agents`） |
| 5 | Background Agent | `enableAgentSchedules` | Lambda + DynamoDB + EventBridge Scheduler |
### 1. Agent Tool Selection UI
在 Agent 创建和编辑表单中添加 Action Group（工具）选择复选框。可以从 PermissionAwareSearch、Browser、CodeInterpreter 中选择。
### 2. Guardrails UI Settings
在 Agent 创建和编辑表单中添加启用 Guardrails 的开关和 ID 选择下拉菜单。从 Bedrock ListGuardrails API 动态获取。
### 3. Application Inference Profiles
在 Agent 创建和编辑表单中添加推理配置文件选择，以及成本标签（部门、项目）输入。
### 4. Organization Sharing（`enableAgentSharing`）
Agent 配置的 JSON export/import 功能和 S3 共享存储桶。
- Agent 详情面板中有"导出"和"上传到共享存储桶"按钮
- Agent Directory 中有"导入"按钮和 JSON 文件上传对话框
- 在"共享 Agent"标签中，可以列出、预览、导入 S3 存储桶内的共享配置
CDK 资源：S3 存储桶（S3 托管加密，90 天 Intelligent-Tiering）
### 5. Background Agent（`enableAgentSchedules`）
通过 EventBridge Scheduler + Lambda 定期执行 Agent。
- Agent 详情面板中有"计划设置"部分（输入 cron 表达式、设置提示词）
- 在"计划任务"标签中显示全部计划的列表和执行历史
- 手动执行按钮
CDK 资源：
- Lambda 函数（`${prefix}-agent-scheduler`，Node.js 22.x，超时 5 分钟）
- DynamoDB 执行历史表（`${prefix}-agent-executions`，带 GSI，90 天 TTL）
### Agent Directory 标签 UI
启用企业功能后，Agent Directory 会显示 3 个标签。
| 标签 | 内容 |
|------|------|
| Agent 列表 | 现有的 Agent 卡片网格 + 模板 |
| 共享 Agent | S3 共享存储桶内的 Agent 配置列表（`enableAgentSharing` 时） |
| 计划任务 | 全部 Agent 的计划列表 + 执行历史（`enableAgentSchedules` 时） |
#### 共享 Agent 标签
![共享 Agent 标签](../screenshots/agent-directory-shared-tab.png)
#### 计划任务标签
![计划任务标签](../screenshots/agent-directory-schedules-tab.png)
### API 列表
| 端点 | 操作 | 说明 |
|--------------|----------|------|
| `/api/bedrock/agent` | `listActionGroups` | 与 Agent 绑定的 Action Group 列表 |
| `/api/bedrock/agent` | `listAvailableActionGroups` | 可用的 Action Group 模板 |
| `/api/bedrock/agent` | `listGuardrails` | Guardrail 列表 |
| `/api/bedrock/agent` | `listInferenceProfiles` | 推理配置文件列表 |
| `/api/bedrock/agent-sharing` | `exportConfig` / `importConfig` | Agent 配置 JSON export/import |
| `/api/bedrock/agent-sharing` | `uploadSharedConfig` / `listSharedConfigs` / `downloadSharedConfig` | S3 共享存储桶操作 |
| `/api/bedrock/agent-schedules` | `createSchedule` / `updateSchedule` / `deleteSchedule` / `listSchedules` | EventBridge Scheduler CRUD |
| `/api/bedrock/agent-schedules` | `getExecutionHistory` / `manualTrigger` | 获取执行历史、手动执行 |
---
## 14. AD 登录 UI：SAML 联合身份验证支持
### 概述
启用 AD SAML 联合身份验证（`enableAdFederation=true`）时，在登录页面添加"使用 AD 登录"按钮，支持经由 Cognito Hosted UI 的 SAML 流程。
### 显示条件
| 条件 | 显示内容 |
|------|---------|
| 设置了 `COGNITO_DOMAIN` 环境变量 | "使用 AD 登录"按钮 + 现有的邮箱/密码表单 |
| 未设置 `COGNITO_DOMAIN` 环境变量 | 仅现有的邮箱/密码表单（向后兼容） |
### 按钮规格
<!-- allow:source-language:start -->

| 项目 | 说明 |
|------|------|
| 标签 | `signin.adSignIn` 翻译键（日语：「ADでサインイン」，英语：「Sign in with AD」） |
| 说明文字 | `signin.adSignInDesc` 翻译键（日语：「Active Directory認証を使用」） |
| 位置 | 邮箱/密码表单的上方，用分隔线（`signin.orDivider`：「または」）隔开 |
| 样式 | 主按钮（与现有登录按钮相同的样式） |

<!-- allow:source-language:end -->
### SAML 重定向 URL 的构建
点击"使用 AD 登录"按钮时，重定向目标 URL 如下。
```
https://{COGNITO_DOMAIN}.auth.{COGNITO_REGION}.amazoncognito.com/oauth2/authorize
  ?identity_provider={IDP_NAME}
  &response_type=code
  &client_id={COGNITO_CLIENT_ID}
  &redirect_uri={encodeURIComponent(CALLBACK_URL + '/api/auth/callback')}
  &scope=openid+email+profile
```
| 参数 | 环境变量 | 说明 |
|-----------|---------|------|
| `COGNITO_DOMAIN` | `COGNITO_DOMAIN` | Cognito Hosted UI 的域名前缀 |
| `COGNITO_REGION` | `COGNITO_REGION` | Cognito 所在区域 |
| `COGNITO_CLIENT_ID` | `COGNITO_CLIENT_ID` | User Pool Client ID |
| `CALLBACK_URL` | `CALLBACK_URL` | OAuth 回调 URL |
| `IDP_NAME` | `IDP_NAME` | SAML IdP 名称（默认：`ActiveDirectory`） |
### OAuth 回调流程
`/api/auth/callback` 路由接收授权码，并执行以下 5 个步骤。
1. 用 Cognito Token Endpoint 将授权码交换为令牌
2. 从 ID 令牌获取用户属性（email、cognito:groups、custom:ad_groups、custom:oidc_groups）
3. 基于 ID 令牌判定角色（属于管理员组则为 `administrator`。见下表）
4. 设置会话 Cookie
5. 重定向到聊天界面（`/[locale]/genai`）
### 基于 ID 令牌的角色判定
| 条件 | 判定结果 |
|------|---------|
| `cognito:groups` 中包含任一 `adminGroupNames` | `administrator` |
| 是联合身份验证的用户，且 `custom:ad_groups` 或 `custom:oidc_groups` 中包含任一 `adminGroupNames` | `administrator` |
| 以上以外（不看 `custom:role`、邮箱地址、仅名称中含有 `admin` 的组名） | `user` |
详情请参阅[认证与用户管理指南](auth-and-user-management.md#管理员角色的授予)。
### 多语言支持（8 种语言）
<!-- allow:source-language:start -->

| 翻译键 | ja | en |
|---------|----|----|
| `signin.adSignIn` | ADでサインイン | Sign in with AD |
| `signin.adSignInDesc` | Active Directory認証を使用 | Use Active Directory authentication |
| `signin.orDivider` | または | or |
| `signin.emailSignIn` | メール/パスワードでサインイン | Sign in with email/password |

<!-- allow:source-language:end -->
### 相关文件
| 文件 | 角色 |
|---------|------|
| `docker/nextjs/src/app/[locale]/signin/page.tsx` | 登录页面（集成 AdSignInSection） |
| `docker/nextjs/src/app/api/auth/ad-config/route.ts` | AD Federation 配置 API（返回服务端环境变量） |
| `docker/nextjs/src/app/api/auth/callback/route.ts` | OAuth 回调 API |
| `docker/nextjs/src/app/api/auth/signin/route.ts` | Cognito USER_PASSWORD_AUTH 登录 API |
| `docker/nextjs/src/messages/{locale}.json` | 翻译文件（`signin` 命名空间） |
### 部署验证说明（2026-04-01 验证完成）
以下汇总了在实际 AWS 环境中部署验证时确认的实现注意事项。
#### 通过 API 获取 AD 配置
显示 AD 登录按钮所需的配置（`COGNITO_DOMAIN`、`COGNITO_CLIENT_ID` 等），不使用 `NEXT_PUBLIC_*` 环境变量，而是通过服务端 API（`/api/auth/ad-config`）获取。在 Lambda Web Adapter 环境中，`NEXT_PUBLIC_*` 不会包含在客户端包中，因此采用了在运行时从 API 获取的方式。
```typescript
// AdSignInSection: fetch the configuration through the API in useEffect
useEffect(() => {
  fetch('/api/auth/ad-config')
    .then(res => res.ok ? res.json() : null)
    .then(data => { if (data?.enabled) setAdConfig(data); })
    .catch(() => {});
}, []);
```
#### OAuth Callback 的 CALLBACK_URL 环境变量
在 Lambda Web Adapter 环境中，`request.url` 会变成 `http://0.0.0.0:3000/...`，因此 `NextResponse.redirect(new URL("/path", request.url))` 会重定向到 `0.0.0.0:3000`。需要从 `CALLBACK_URL` 环境变量获取基础 URL 来构建重定向目标。
```typescript
// callback/route.ts
const baseUrl = CALLBACK_URL
  ? new URL(CALLBACK_URL).origin
  : new URL(request.url).origin;
```
#### USER_PASSWORD_AUTH + SECRET_HASH
由于 `enableAdFederation=true` 时 User Pool Client 会设置 `generateSecret: true`，因此即使是 USER_PASSWORD_AUTH 流程，也必须发送 `SECRET_HASH`。使用 `COGNITO_CLIENT_SECRET` 环境变量通过 HMAC-SHA256 计算。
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
#### Post-Auth Trigger Lambda 的 esbuild 编译
如果将 AD Sync Lambda（TypeScript）直接通过 `lambda.Code.fromAsset` 部署，Node.js 运行时无法执行 `.ts` 文件，会发生 `Cannot find module 'index'` 错误。需要在 CDK 的 `Code.fromAsset` 中添加 esbuild 打包选项，或者用下面的命令预先编译。
```bash
npx esbuild index.ts --bundle --platform=node --target=node22 --outfile=index.js --external:@aws-sdk/*
```
---
## 图像上传 UI（Advanced RAG Features）
### ImageUploadZone
放置在聊天输入区域内的拖放区域和文件选择按钮。
| 项目 | 规格 |
|------|------|
| 位置 | 聊天输入表单内，文本输入的左侧 |
| 支持格式 | JPEG、PNG、GIF、WebP |
| 大小上限 | 3MB |
| 拖动中 | 高亮放置区域（`border-blue-500 bg-blue-50`） |
| 错误显示 | 不支持的格式 → `imageUpload.invalidFormat`，超过 3MB → `imageUpload.fileTooLarge` |
| i18n 键 | `imageUpload.dropzone`、`imageUpload.selectFile` |
### ImagePreview
已附加图像的预览显示。放置在输入区域的上部。
| 项目 | 规格 |
|------|------|
| 大小 | 80×80px，`object-cover` |
| 删除按钮 | 右上角的"×"按钮 |
### ImageThumbnail
聊天消息气泡内的图像缩略图。
| 项目 | 规格 |
|------|------|
| 最大尺寸 | 200×200px，`object-contain` |
| alt 属性 | `imageUpload.uploadedImage`（i18n 翻译值） |
| 加载中 | 骨架加载器（`animate-pulse`） |
| 点击 | 在 ImageModal 中以完整尺寸显示 |
### ImageModal
以完整尺寸显示图像的模态框。
| 项目 | 规格 |
|------|------|
| 最大尺寸 | 90vw × 90vh |
| 关闭 | "×"按钮 + 点击背景 |
---
## Knowledge Base 连接 UI（Advanced RAG Features）
### KBSelector
Agent 创建和编辑表单内的 Knowledge Base 选择组件。
| 项目 | 规格 |
|------|------|
| 显示项目 | KB 名称、说明、状态徽章、数据源数量 |
| 状态徽章颜色 | ACTIVE→绿色，CREATING→蓝色，FAILED→红色 |
| 选择限制 | 仅 ACTIVE 的复选框可用 |
| 多选 | 支持（选中时高亮） |
| 加载中 | 骨架加载器（3 行） |
| 错误 | 错误消息 + 重试按钮 |
| i18n 键 | `kbSelector.*` |
### ConnectedKBList
Agent 详情面板内已连接 KB 的列表显示。
| 项目 | 规格 |
|------|------|
| 显示项目 | KB 名称、说明、状态徽章 |
| 0 条时 | 显示 `kbSelector.noKBConnected` 消息 |
---
## Smart Routing UI（Advanced RAG Features）
### RoutingToggle
放置在侧边栏设置部分的 Smart Routing ON/OFF 开关。
| 项目 | 规格 |
|------|------|
| 位置 | KB 模式侧边栏，ModelSelector 的下方 |
| 开关 | `role="switch"`、`aria-checked` |
| ON 时 | 显示轻量模型名称 / 高性能模型名称的一对（蓝色背景） |
| OFF 时 | 不显示模型对 |
| 持久化 | localStorage（`smart-routing-enabled` 键） |
| 默认值 | OFF |
| i18n 键 | `smartRouting.*` |
### ResponseMetadata
在助手消息下部显示所用模型的信息。
| 项目 | 规格 |
|------|------|
| 模型名称 | 可点击（弹出框显示详情） |
| Auto 徽章 | 蓝色（`bg-blue-100`），Smart Routing ON 且自动选择时 |
| Manual 徽章 | 灰色（`bg-gray-100`），手动覆盖时 |
| 相机图标 | 📷，使用了图像分析时 |
| 工具提示 | 分类结果（simple/complex）+ 置信度 |
### ModelSelector 扩展
Smart Routing ON 时，在模型列表开头添加"自动"选项。
| 项目 | 规格 |
|------|------|
| 自动选项 | ⚡ 图标 + `smartRouting.auto` 标签 |
| 选中时 | `isAutoMode = true`（Zustand store） |
| 手动选择时 | `isAutoMode = false`（手动覆盖） |
| Smart Routing OFF 时 | 不显示自动选项（不改变现有行为） |
### 相关文件
| 文件 | 角色 |
|---------|------|
| `docker/nextjs/src/types/image-upload.ts` | 图像上传类型定义 |
| `docker/nextjs/src/types/kb-selector.ts` | KB 连接 UI 类型定义 |
| `docker/nextjs/src/types/smart-routing.ts` | Smart Routing 类型定义 |
| `docker/nextjs/src/messages/{locale}.json` | 翻译文件（`imageUpload`、`kbSelector`、`smartRouting` 命名空间） |
