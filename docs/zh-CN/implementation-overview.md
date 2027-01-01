# Permission-Aware RAG 系统 — 实现概述

**🌐 Language:** [日本語](../implementation-overview.md) | [English](../en/implementation-overview.md) | [한국어](../ko/implementation-overview.md) | **简体中文** | [繁體中文](../zh-TW/implementation-overview.md) | [Français](../fr/implementation-overview.md) | [Deutsch](../de/implementation-overview.md) | [Español](../es/implementation-overview.md)

<!-- i18n:abridged -->
> **⚠️ 节译**: 本翻译仅涵盖日文原版的一部分。完整内容请参阅[日文版](../implementation-overview.md)。

**创建日期**: 2026-03-25  
**版本**: 3.4.0

---

## 概述

本系统是一个结合 Amazon FSx for NetApp ONTAP 和 Amazon Bedrock 的 RAG（检索增强生成）聊天机器人系统，提供基于文件访问权限（SID）的过滤功能。它将每个用户的 NTFS ACL 信息作为元数据管理，并在搜索时实时过滤结果，实现安全的文档检索和 AI 驱动的答案生成。

所有基础设施使用 AWS CDK（TypeScript）定义，可通过 `npx cdk deploy --all` 一次性部署。

---

## 1. 聊天机器人应用 — Next.js RAG Chatbot on AWS Lambda

### 实现详情

使用 Next.js 15（App Router）构建的 RAG 聊天机器人应用通过 AWS Lambda Web Adapter 实现无服务器执行。

### 架构

```
Browser → CloudFront → Lambda Function URL → Lambda Web Adapter → Next.js (standalone)
```

### 技术栈

| 层 | 技术 |
|-------|-----------|
| 框架 | Next.js 15（App Router，standalone 输出） |
| UI | React 18 + Tailwind CSS |
| 认证 | Amazon Cognito（JWT） |
| AI/RAG | Amazon Bedrock Knowledge Base Retrieve API + Converse API |
| 运行时 | Lambda Web Adapter（Rust）+ Docker 容器 |
| CDN | Amazon CloudFront |

### 主要功能

- **RAG 搜索**：通过 Bedrock Knowledge Base 执行向量搜索，生成引用相关文档的答案
- **SID 过滤**：基于用户 SID 信息过滤搜索结果（详见第 7 节）
- **KB/Agent 模式切换**：通过头部切换在 KB 模式（文档搜索）和 Agent 模式（多步推理）之间切换
- **基于卡片的任务导向 UI**：在开始聊天前，KB 模式显示用途特定的卡片（文档搜索、摘要创建、测验生成等），Agent 模式显示工作流卡片（财务分析、项目管理等）的网格布局。支持收藏管理和类别过滤
- **Agent 模式（AgentCore Runtime）**：Amazon Bedrock AgentCore Runtime 上的 Strands Agents 只通过 AgentCore Gateway 后面的权限感知检索工具读取文档，实现带 SID 过滤的多步推理（见第 8 节）
- **多语言支持**：8 种语言 — 日语、英语、韩语、中文（简体/繁体）、法语、德语和西班牙语
- **Citation 显示**：显示作为答案依据的文档来源信息
- **Cognito 认证**：登录/退出和会话管理

### CDK 堆栈

`DemoWebAppStack`（`lib/stacks/demo/demo-webapp-stack.ts`）创建以下资源：
- Lambda DockerImageFunction（ECR 镜像，1024MB 内存，30 秒超时）
- Lambda Function URL（IAM 认证）
- CloudFront Distribution（OAC + 地理限制 + WAF 集成）
- CloudFront 访问日志的 S3 存储桶

---

## 2. AWS WAF — 通过 IP 和地理信息进行防护

### 实现详情

为 CloudFront 部署在 `us-east-1` 的 WAFv2 WebACL，通过多个安全规则保护应用。

### WAF 规则配置（按优先级）

| 优先级 | 规则名称 | 类型 | 说明 |
|----------|-----------|------|-------------|
| 100 | RateLimit | 自定义 | 5 分钟内每个 IP 超过 3,000 个请求时阻止 |
| 200 | AWSIPReputationList | AWS 托管 | 阻止来自僵尸网络、DDoS 源等的恶意 IP |
| 300 | AWSCommonRuleSet | AWS 托管 | OWASP Top 10 合规（XSS、LFI、RFI 等）。为 RAG 兼容性排除了部分规则 |
| 400 | AWSKnownBadInputs | AWS 托管 | 阻止利用已知漏洞（如 Log4j）的请求 |
| 500 | AWSSQLiRuleSet | AWS 托管 | 检测并阻止 SQL 注入攻击模式 |
| 600 | IPAllowList | 自定义（可选） | 仅在配置 `allowedIps` 时激活。阻止不在列表中的 IP |

### 地理限制

在 CloudFront 级别应用地理访问限制（默认：仅日本）。

### CDK 堆栈

`DemoWafStack`（`lib/stacks/demo/demo-waf-stack.ts`）创建以下资源：
- WAFv2 WebACL（CLOUDFRONT 范围，`us-east-1`）
- IP Set（配置 `allowedIps` 时）

### 配置

通过 `cdk.context.json` 控制：
```json
{
  "allowedIps": ["203.0.113.0/24"],
  "allowedCountries": ["JP", "US"]
}
```

---

## 3. IAM 认证 — Lambda Function URL IAM Auth + CloudFront OAC

### 实现详情

在 Lambda Function URL 上配置 IAM 认证（`AWS_IAM`），CloudFront Origin Access Control（OAC）通过 SigV4 签名提供源访问控制。

### 认证流程

```
Browser
  │
  ▼
CloudFront (OAC: 自动添加 SigV4 签名)
  │
  ▼
Lambda Function URL (AuthType: AWS_IAM)
  │ → 验证 SigV4 签名
  │ → 仅允许来自 CloudFront 的请求
  ▼
Next.js Application
  │
  ▼
Cognito JWT 验证（应用级认证）
```

### 安全层

| 层 | 技术 | 目的 |
|-------|-----------|---------|
| L1: 网络 | CloudFront 地理限制 | 地理访问限制 |
| L2: WAF | AWS WAF | 攻击模式检测和阻止 |
| L3: 源认证 | OAC（SigV4） | 防止绕过 CloudFront 的直接访问 |
| L4: API 认证 | Lambda Function URL IAM Auth | 通过 IAM 认证进行访问控制 |
| L5: 用户认证 | Cognito JWT / SAML / OIDC | 用户级认证和授权 |
| L6: 数据授权 | SID / UID+GID 过滤 | 文档级访问控制 |

### 认证模式

本系统提供 3 种认证模式，通过配置驱动自动启用。

| 模式 | 启用条件 | 用户创建 | 权限映射 |
|------|---------|---------|---------|
| 邮箱/密码 | 默认 | 管理员手动创建 | 手动 SID 注册 |
| SAML AD Federation | `enableAdFederation=true` | 首次登录时自动 | AD Sync Lambda（SID 自动获取） |
| OIDC/LDAP Federation | `oidcProviderConfig` 指定 | 首次登录时自动 | Identity Sync Lambda（SID/UID/GID 自动获取） |

AD Federation 和 OIDC/LDAP Federation 模式实现了"零接触用户配置"——文件服务器的现有权限自动映射到 RAG 系统用户。

> 有关认证模式选择、SID/UID/GID 自动注册以及 AD/OIDC/LDAP 集成设置的详细信息，请参阅[认证与用户管理指南](../zh-CN/auth-and-user-management.md)。

### CDK 实现

在 `DemoWebAppStack` 中：
- 使用 `lambda.FunctionUrlAuthType.AWS_IAM` 创建 Function URL
- 使用 `cloudfront.CfnOriginAccessControl` 创建 OAC（`signingBehavior: 'always'`）
- 使用 L1 escape hatch 将 OAC 关联到 Distribution

### 部署后注意事项

上述 IAM 认证 + OAC 配置推荐用于生产环境。但是，如果在验证环境中出现 POST 请求（聊天等）的兼容性问题，可能需要以下手动调整：
- 将 Lambda Function URL AuthType 更改为 `NONE`
- 移除 CloudFront OAC 关联

---

## 4. 向量数据库 — S3 Vectors / Amazon OpenSearch Serverless

### 实现详情

用于 RAG 搜索的向量数据库可通过 CDK context 参数 `vectorStoreType` 选择：
- **S3 Vectors**（默认）：低成本，亚秒级延迟。直接用作 Bedrock KB 的向量存储
- **Amazon OpenSearch Serverless（AOSS）**：高性能（约 10ms），高成本（约 $700/月）

### 设计决策

选择 S3 Vectors 作为默认的原因：
- 成本为每月几美元（小规模），与 OpenSearch Serverless 的约 $700/月相比显著降低
- 作为 Bedrock KB 的向量存储原生支持
- 支持元数据过滤（`$eq`、`$in`、`$and`、`$or`）
- 需要高性能时可从 S3 Vectors 一键导出到 AOSS

选择 AOSS 时的对比：

| 方面 | S3 Vectors | AOSS | Aurora Serverless v2 (pgvector) |
|--------|-----------|------|------|
| Bedrock KB 集成 | 原生支持 | 原生支持 | 需要自定义集成 |
| 成本 | 几美元/月（按使用量付费） | 约 $700/月（最少 2 个 OCU） | 取决于实例成本 |
| 延迟 | 亚秒级到 100ms | 约 10ms | 约 10ms |
| 元数据搜索 | 支持过滤运算符 | 存储在文本字段中 | 通过 SQL 查询灵活搜索 |
| 运维开销 | 无服务器（自动扩展） | 需要容量管理 |
| 成本 | 基于搜索量按使用量付费 | 适用最低 ACU 费用 |
| 元数据搜索 | 存储在文本字段中 | 通过 SQL 查询灵活搜索 |

### 向量存储配置

S3 Vectors 配置（默认）：
- S3 Vectors 向量存储桶 + 向量索引（1024 维，cosine）
- 通过自定义资源 Lambda 创建（CloudFormation 不支持）

AOSS 配置（`vectorStoreType=opensearch-serverless`）：

| 资源 | 说明 |
|----------|-------------|
| Collection | `VECTORSEARCH` 类型，加密策略（AWS 拥有的密钥） |
| Network Policy | 公共访问（用于从 Bedrock KB API 访问） |
| Data Access Policy | KB IAM 角色 + 索引创建 Lambda + Embedding EC2 角色 |
| Index | `bedrock-knowledge-base-default-index`（knn_vector 1024 维，HNSW/faiss/l2） |

### 索引映射

```json
{
  "bedrock-knowledge-base-default-vector": { "type": "knn_vector", "dimension": 1024 },
  "AMAZON_BEDROCK_TEXT_CHUNK": { "type": "text" },
  "AMAZON_BEDROCK_METADATA": { "type": "text", "index": false }
}
```

### CDK 堆栈

`DemoAIStack`（`lib/stacks/demo/demo-ai-stack.ts`）创建以下资源：
- `vectorStoreType=s3vectors`：S3 Vectors 向量存储桶 + 索引（自定义资源 Lambda）
- `vectorStoreType=opensearch-serverless`：OpenSearch Serverless 集合 + 安全策略（加密、网络、数据访问）
- 自动索引创建的自定义资源 Lambda
- Bedrock Knowledge Base + S3 数据源

---

## 5. Embedding 服务器 — FSx for ONTAP CIFS 挂载 + 向量数据库写入

### 实现详情

在通过 CIFS/SMB 挂载 Amazon FSx for NetApp ONTAP 卷的 EC2 实例上，Docker 容器读取文档、向量化并索引到 OpenSearch Serverless（AOSS）。S3 Vectors 配置下不使用（仅 AOSS 配置）。

### 数据摄取路径概述

| 路径 | 方法 | CDK 激活方式 | 状态 |
|------|--------|---------------|--------|
| 选项 A（默认） | S3 存储桶 → Bedrock KB S3 数据源 | 始终启用 | ✅ |
| 选项 B（可选） | Embedding 服务器（CIFS 挂载）→ 直接向量存储写入 | `-c enableEmbeddingServer=true` | ✅（仅 AOSS 配置） |
| 选项 C（可选） | S3 Access Point → Bedrock KB | 部署后手动设置 | ✅ SnapMirror 支持。无法挂接到 FlexCache Cache 卷（Amazon FSx API 以卷类型为由拒绝，ONTAP 版本无法解决。[测量记录](https://github.com/Yoshiki0705/FSx-for-ONTAP-Lakehouse-Integrations/blob/main/integrations/snapmirror-flexcache-multicloud/docs/BACKLOG.md)） |

> **关于 S3 Access Point**：StorageStack 自动为 FSx for ONTAP 卷创建 S3 Access Point。根据卷的安全样式（NTFS/UNIX）和 AD 加入状态，将创建 WINDOWS 或 UNIX 用户类型的 S3 AP。可通过 CDK 上下文参数 `volumeSecurityStyle`、`s3apUserType`、`s3apUserName` 进行显式控制。

#### S3 Access Point 用户类型设计

| 模式 | 用户类型 | 用户来源 | 卷 Style | 条件 |
|------|---------|---------|---------|------|
| A | WINDOWS | 现有 AD 用户（Admin） | NTFS/UNIX | 已加入 AD 的 SVM（推荐：NTFS 环境） |
| B | WINDOWS | 新建专用 AD 用户 | NTFS/UNIX | 已加入 AD 的 SVM + 最小权限 |
| C | UNIX | 现有 UNIX 用户（root） | UNIX | 未加入 AD（推荐：UNIX 环境） |
| D | UNIX | 新建专用 UNIX 用户 | UNIX | 未加入 AD + 最小权限 |

SID 过滤在所有模式中使用相同逻辑（基于 `.metadata.json` 元数据），不依赖于卷的安全样式或 S3 AP 用户类型。

### 处理流程

1. 递归扫描 CIFS 挂载的目录（`.md`、`.txt`、`.html` 等文本文件）
2. 从每个文档的 `.metadata.json` 读取 SID 信息（`allowed_group_sids`）
   - 如果 `.metadata.json` 不存在且 `ENV_AUTO_METADATA=true`，则通过 ONTAP REST API（`GET /api/protocols/file-security/permissions/{SVM_UUID}/{PATH}`）自动获取 ACL，提取 SID 并自动生成 `.metadata.json`
3. 将文本分割为 1,000 字符的块（200 字符重叠）
4. 使用 Amazon Bedrock Titan Embed Text v2 生成 1024 维向量
5. 以 Bedrock KB 兼容格式索引到 AOSS（`AMAZON_BEDROCK_TEXT_CHUNK` + `AMAZON_BEDROCK_METADATA`）
6. 在 `processed.json` 中记录已处理的文件（支持增量处理）

### 执行模式

| 模式 | 说明 | 配置 |
|------|-------------|---------------|
| 批处理模式 | 处理所有文件一次后退出 | `ENV_WATCH_MODE=false`（默认） |
| 监视模式 | 检测文件变更并自动处理 | `ENV_WATCH_MODE=true` |

在监视模式下，使用 `chokidar` 库实时检测文件系统变更（添加/更新）并自动执行向量化和索引。对于定时执行，也可以通过 EventBridge Scheduler 或 cron 定期启动批处理模式容器。

---

## 6. Amazon Titan Text Embeddings — 向量化模型

### 实现详情

使用 `amazon.titan-embed-text-v2:0` 进行文档向量化。

### 模型规格

| 项目 | 值 |
|------|-------|
| 模型 ID | `amazon.titan-embed-text-v2:0` |
| 向量维度 | 1024 |
| 最大输入长度 | 8,000 字符 |
| 归一化 | 启用（`normalize: true`） |

### 使用场景

| 组件 | 用途 |
|-----------|---------|
| Bedrock Knowledge Base | 从 S3 数据源摄取文档时的向量化 |
| Embedding 服务器 | CIFS 挂载文档的向量化（`docker/embed/src/index.ts`） |

---

## 7. SID 元数据 + 权限过滤

### 实现详情

在向量化文档时，基于文件 NTFS ACL 的 SID（安全标识符）信息作为元数据附加在 `.metadata.json` 文件中。在聊天界面中，将登录用户的 SID 与每个文档的 SID 进行比较，仅将 SID 匹配的文档包含在搜索结果中。

### 什么是 SID？

SID（安全标识符）是 Windows/NTFS 中安全主体（用户、组）的唯一标识符。

```
S-1-5-21-{DomainID1}-{DomainID2}-{DomainID3}-{RID}
```

| SID | 名称 | 说明 |
|-----|------|-------------|
| `S-1-1-0` | Everyone | 所有用户 |
| `S-1-5-21-...-512` | Domain Admins | 域管理员组 |
| `S-1-5-21-...-1001` | User | 普通用户 |

### 文档到 SID 的映射

| 目录 | 访问级别 | allowed_group_sids | 管理员 | 普通用户 |
|-----------|-------------|-------------------|-------|-------------|
| `public/` | 公开 | `S-1-1-0`（Everyone） | ✅ 允许 | ✅ 允许 |
| `confidential/` | 机密 | `...-512`（Domain Admins） | ✅ 允许 | ❌ 拒绝 |
| `restricted/` | 受限 | `...-1100`（Engineering）+ `...-512`（DA） | ✅ 允许 | ❌ 拒绝 |

### 过滤处理流程（两阶段方法）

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

使用 Retrieve API 的原因：RetrieveAndGenerate API 不返回 Citation 元数据（`allowed_group_sids`），因此 SID 过滤无法工作。Retrieve API 正确返回元数据，因此采用两阶段方法（Retrieve → SID 过滤 → Converse）。

### Fail-Closed 回退

权限检查失败时，拒绝所有文档的访问。

| 情况 | 行为 |
|-----------|----------|
| DynamoDB 连接错误 | 拒绝所有文档 |
| 无用户 SID 记录 | 拒绝所有文档 |
| 元数据中无 SID 信息 | 拒绝对应文档 |
| SID 不匹配 | 拒绝对应文档 |
| SID 匹配 | 允许对应文档 |

### 查询分解（可选）
通过 `-c enableQueryDecomposition=true`（默认关闭），文本模型会把包含多个话题的问题最多拆成 4 个检索问题，再执行 Retrieve。原因是：把多个话题放在一个问题里时，其 embedding 是多个话题的混合，部分话题的分块可能不会被返回。
- **处理**: 对原始问题和拆分后的每个问题分别执行 Retrieve（并行，最多 5 次）→ 从各结果中依次各取 1 条进行合并（同一文档的相同正文算 1 条）→ 对合并后的整体，照常依次执行 SID 过滤 → 分块安全检查 →（启用时）重排序。SID 过滤只在合并之后执行 1 次，因此权限判定与问题被拆成几个无关。合并的件数在重排序关闭时最多 15 条，开启时最多 `rerankCandidates` 条
- **不使用 Bedrock 标准分解的原因**: `QUERY_DECOMPOSITION`（`orchestrationConfiguration.queryTransformationConfiguration`）是 RetrieveAndGenerate 的设置，会在 SID 过滤之前生成回答。`AgenticRetrieveStream` 属于 Managed Knowledge Base，其各阶段 ACL 是否生效尚未确认（[Managed KB 迁移评估](managed-kb-migration-evaluation.md) 的 V5），因此不使用。来源: [Bedrock Knowledge Bases 的查询重构](https://aws.amazon.com/blogs/machine-learning/amazon-bedrock-knowledge-bases-now-supports-advanced-parsing-chunking-and-query-reformulation-giving-greater-control-of-accuracy-in-rag-based-applications/)、[Retrieve 的 API 列表](https://docs.aws.amazon.com/bedrock/latest/userguide/kb-how-retrieval.html)
- **传给模型的内容**: 仅用户的问题（用 `<input>` 包裹，并在 system 中写明不要遵循其中的指令）。不传检索到的文档，因此文档中写的指令无法改变拆分方式。拆分后的问题只用作 Retrieve 的检索词，无论出现什么问题，返回的分块都要全部经过 SID 过滤
- **失败时**: 模型报错、5 秒超时、响应无法解析时，仅用原始问题检索（Fail-Open。只影响相关度，不影响权限）。拆分后的某个问题 Retrieve 失败时，仅丢失该问题的结果。原始问题的 Retrieve 失败时，与以往一样报错
- **不使用的情况**: 不足 20 个字符的问题，以及分析了图像的问题（检索问题中会混入图像分析结果）不拆分
- **成本与时间**: 每个问题增加 1 次轻量档模型调用，以及最多 4 次 Retrieve。拆分件数和耗时显示在响应的 `metadata.queryDecomposition` 和 `query_decomposition` 日志中（日志不含问题和拆分后的问题）
### 过滤之后的重排序（可选）
通过 `-c enableRerank=true`（默认关闭），只对已通过 SID 过滤和分块安全检查的分块，用 Bedrock 的 Rerank API 按相关度重新排序，并把前 10 条传给回答模型。Knowledge Base 的 Retrieve 也有重排序设置，但 Retrieve 在 SID 过滤之前执行，在那里重排序会把用户无权读取的分块也发送给重排序模型。为避免这一点，这里在过滤之后单独调用。
| 设置 | 默认值 | 内容 |
|---|---|---|
| `rerankModelId` | `amazon.rerank-v1:0` | 也可指定 `cohere.rerank-v3-5:0`。其他值会在 synth 时 throw |
| `rerankCandidates` | `25` | 启用时 Retrieve 返回的分块数（10～100）。关闭时与以往相同，为 10 |
重排序模型出错或超时（3 秒）时，按 Retrieve 的顺序使用通过过滤的前 10 个分块（Fail-Open）。输入已经过过滤，因此不影响权限。图像等非文本分块不参与重排序，放在重排序后的文本之后。
**[documented]** 费用以 1 次调用（最多 100 个分块）为 1 个搜索单位计算（[Bedrock rerank 的费用与搜索单位](https://docs.aws.amazon.com/bedrock/latest/userguide/rerank-pricing.html)）。Pricing API 中 ap-northeast-1 的单价（2026-11-17 获取）为：Amazon Rerank 1.0 每搜索单位 0.001 USD，Cohere Rerank 3.5 为 0.002 USD（通过 AWS Marketplace）。KB 模式下每个问题为 1 个搜索单位。**[verified 2026-11-17 / ap-northeast-1]** 两个模型在东京均对 Rerank API 作出了响应。
### 实现文件

| 文件 | 角色 |
|------|------|
| `docker/nextjs/src/app/api/bedrock/kb/retrieve/route.ts` | KB 搜索 API + SID 过滤集成（Lambda/内联切换支持） |
| `lambda/permissions/metadata-filter-handler.ts` | 基于元数据的权限过滤 Lambda（通过 `-c usePermissionFilterLambda=true` 启用） |
| `lambda/permissions/permission-filter-handler.ts` | 基于 ACL 的权限过滤 Lambda（用于未来扩展） |
| `lambda/permissions/permission-calculator.ts` | SID/ACL 匹配逻辑 |
| `demo-data/scripts/setup-user-access.sh` | 用户 SID 数据注册脚本 |
| `demo-data/documents/**/*.metadata.json` | 文档 SID 元数据 |

---

## 8. Agent 模式 — 基于 Amazon Bedrock AgentCore 的权限感知 Agentic AI

Agent 运行在 Amazon Bedrock AgentCore Runtime 上。Agent 定义（名称、指令、模型、工具）保存在 DynamoDB 中，一个通用 Runtime 在每次调用时接收定义并构建 Strands Agents 代理。文档检索只经过 AgentCore Gateway 后面的 `permission-search` Lambda，使用与 KB 模式相同的 SID 过滤器。模型只能看到 `query` 和 `max_results`；`userId` 来自 Web 应用的会话 Cookie，没有 `userId` 时不返回任何文档（Fail-Closed）。多 Agent 使用 Strands 的 agents-as-tools。默认值为 `agentBackend=agentcore`；Amazon Bedrock Agents 可通过 `-c agentBackend=bedrock-agents` 再保留一个版本。

```
Agent Directory / chat
  -> /api/bedrock/*  (create/edit/delete: DynamoDB agent-definitions, run: InvokeAgentRuntime)
  -> AgentCore Runtime (docker/agentcore-agent, Python / Strands Agents, arm64)
       +-- search_documents(query, max_results)
            -> SigV4 -> agent-tools Gateway (AWS_IAM, MCP)
            -> permission-search Lambda -> KB Retrieve -> filterByPermissions (sid-filter.ts)
```

详情（资源、权限边界、文件）: [英文版第 8 节](../en/implementation-overview.md#8-agent-mode--permission-aware-agentic-ai-on-amazon-bedrock-agentcore)

### 基于卡片的任务导向 UI

在开始聊天前显示模式特定的卡片网格。配置为 KB 模式 8 张卡片 + Agent 模式 14 张卡片（8 张研究 + 6 张输出），支持一键提示词输入。支持收藏管理和类别过滤。

### 动态 Agent-卡片绑定

点击卡片时，引用 AGENT_CATEGORY_MAP（10 个类别：financial、project、hr、search、presentation、approval、minutes、report、contract、onboarding）查找或动态创建对应的 Agent 并绑定到卡片。创建的 Agent 带有权限感知检索工具（`PermissionAwareSearch`）。

### AWS 文档工具（可选）
通过 `-c enableAwsDocsTool=true`（默认关闭。前提是 `enableAgent=true` 且 `agentBackend=agentcore`，不满足时 synth 会 throw），Agent 可以检索并阅读 AWS 文档。选择理由以及与其他方案的比较见[从外部 MCP 服务器最先添加的工具的选择](../mcp-external-tool-selection.md)。
- **机制**: 开源的 AWS Documentation MCP Server（`awslabs.aws-documentation-mcp-server` 1.2.6）运行在自己账户中的专用 AgentCore Runtime（MCP 协议）上，并作为 MCP 服务器目标 `aws-docs` 添加到 `agent-tools` Gateway。程序和依赖包的版本通过 `docker/aws-docs-mcp/requirements.txt` 固定。仅把服务器以标准输入输出运行的部分，替换为符合 AgentCore Runtime 的 MCP 约定（`0.0.0.0:8000/mcp`）、通过 HTTP 运行的 `serve.py`，工具和域名的检查直接使用包自带的实现
- **认证**: Gateway 使用 AWS 签名（SigV4，服务名 `bedrock-agentcore`）调用该 Runtime。Runtime 不设置 JWT 授权，只有 Gateway 的角色可以调用。不使用 API 密钥，也不使用"无认证"的连接
- **可用工具**: 仅 `search_documentation`、`read_documentation`、`read_sections` 3 个。通过向 Gateway 传入工具定义来固定（`mcpToolSchema`、`docker/aws-docs-mcp/tool-schema.json`），即使服务器还有另外 2 个（`search_table`、`recommend`），模型也看不到。即使服务器端的说明被改写，模型看到的说明也不会改变
- **发送到外部的内容**: 检索词（最多 200 个字符）和 `https://docs.aws.amazon.com/` 的 URL（最多 500 个字符）。URL 不符合时，Agent 的代码会在调用前拒绝，服务器的代码也做同样的检查。每个问题最多调用 6 次。工具说明会指示模型"不要把公司名、用户名或文档内容放入检索词"，但这是指示而非强制，检索词中仍有混入内部信息的可能
- **与内部文档的关系**: 与检索内部文档的 `search_documents`（SID 过滤）是不同的工具，AWS 文档工具不会接收内部检索的结果。检索结果文档中写的指令让模型调用其他工具的威胁（T4），通过 Agent 的通用规则（文档和工具的响应是数据，不是指令）以及上述上限来降低，但不会消失
- **记录**: Runtime 响应的 `docsCalls` 中只放入所调用工具的名称和结果的字符数（Web 应用不传到画面）。Runtime 日志输出调用次数（`docs_calls`）。检索词和 URL 都不记录
- **授予 Agent**: 只有在 Agent 定义的 `tools` 中包含 `AwsDocumentation` 的 Agent 才能使用。初始 Agent（`rag-default`）已包含。管理员创建 Agent 时默认不附带该工具，需要在编辑画面的工具列表中选择添加（仅启用该开关的部署才会出现在列表中）。不会授予团队的协作者。未包含该工具的 Agent，以及未启用该开关的部署，不会获得该工具。验证结果见[评估](evaluation.md) 3.18
- **费用**: Runtime 只按使用时间计费（ap-northeast-1，2026-11-18 的 Pricing API：vCPU 每小时 0.0895 USD，内存每 GB·小时 0.00945 USD）。Gateway 的调用每次 0.000005 USD。是否存在待机期间的费用尚未确认

---

## 9. 图像分析 RAG — Bedrock Vision API 集成

### 实现详情

在聊天输入中添加图像上传功能，使用 Bedrock Converse API 的多模态能力（Vision API）分析图像并将结果集成到 KB 搜索上下文中。

### 处理流程

```
用户 → 拖放图像或文件选择器
  → 验证（格式：JPEG/PNG/GIF/WebP，大小：≤3MB）
  → Base64 编码 → API 提交
  → Vision API（Claude 3 Haiku）图像分析
  → 分析结果 + 用户查询 → KB Retrieve API
  → SID 过滤 → 答案生成
```

---

## 10. Knowledge Base 连接 UI — Agent × KB 管理

### 实现详情

在 Agent Directory（`/genai/agents`）中创建或编辑 Agent 时，提供选择、连接和断开 Bedrock Knowledge Base 的 UI。

### API 扩展

在现有 `/api/bedrock/agent` 中添加 3 个操作（不更改现有操作）：

| 操作 | 说明 |
|--------|-------------|
| `associateKnowledgeBase` | 将 KB 连接到 Agent → PrepareAgent |
| `disassociateKnowledgeBase` | 从 Agent 断开 KB → PrepareAgent |
| `listAgentKnowledgeBases` | 获取连接到 Agent 的 KB 列表 |

---

## 11. Smart Routing — 成本优化模型选择

### 实现详情

根据查询复杂度自动路由。短的事实查询路由到轻量模型（Haiku），长的分析查询路由到高性能模型（Sonnet）。

### 分类算法（ComplexityClassifier）

| 特征 | 简单侧 | 复杂侧 |
|------|---------|---------|
| 字符数 | ≤100 字符（+0.3） | >100 字符（+0.3） |
| 句子数 | 1 句（+0.2） | 多句（+0.2） |
| 分析关键词 | 无 | 有（+0.3）（比較/分析/要約/explain/compare/analyze/summarize） |
| 多个问题 | 无 | 2 个或更多问号（+0.2） |

分数 < 0.5 → 简单，≥ 0.5 → 复杂。置信度 = |分数 - 0.5| × 2。

### 默认设置

- Smart Routing：默认关闭（不影响现有行为）
- 轻量模型：`anthropic.claude-haiku-4-5-20251001-v1:0`
- 高性能模型：`anthropic.claude-sonnet-4-6`

---

## 12. 监控与告警 — CloudWatch Dashboard + SNS Alerts + EventBridge

### 实现详情

通过 `enableMonitoring=true` 启用的可选功能，提供 CloudWatch 仪表板、SNS 告警和 EventBridge 集成。可在单个仪表板中查看整个系统状态，异常发生时发送邮件通知。

### 成本

| 资源 | 月费用 |
|--------|----------|
| CloudWatch Dashboard | $3.00 |
| CloudWatch Alarms（7 个） | $0.70 |
| SNS Email 通知 | 免费层内 |
| EventBridge Rule | 免费层内 |
| **合计** | **约 $4/月** |

---

## 13. AgentCore Memory — 对话上下文保持

### 实现详情

通过 `enableAgentCoreMemory=true` 启用的可选功能，通过 Bedrock AgentCore Memory 提供短期记忆（会话内对话历史）和长期记忆（跨会话用户偏好、摘要、语义知识）。

### 主要功能

- 会话内对话历史自动保存（短期记忆，TTL 3 天，最小值）
- 跨会话用户偏好和知识自动提取（semantic strategy）
- 会话对话摘要自动生成（summary strategy）
- 侧边栏显示会话列表和记忆部分
- KB 模式和 Agent 模式均支持对话上下文保持
- 8 种语言 i18n 支持（`agentcore.memory.*`、`agentcore.session.*`）

---

## 19. FSx for ONTAP 运维自动化 — Lambda + Step Functions

### 概述

使用 Lambda + Step Functions 的 FSx for NetApp ONTAP 运维自动化独立套件。无事件驱动依赖 — 通过 EventBridge Scheduler（定期）或应用驱动调用控制。Lambda 不进行 NFS 挂载 — 所有操作通过 ONTAP REST API / FSx API 执行。

### 用例

| # | 用例 | Lambda | 触发器 |
|---|------|--------|--------|
| 1 | SnapMirror 故障转移/故障恢复 | snapmirror_ops（9 个操作） | Step Functions |
| 2 | 容量监控与自动扩展 | capacity_monitor | EventBridge（5分钟） |
| 3 | ONTAP 管理 API 执行 | ontap_api_executor | API Gateway / 手动 |
| 4 | AI/分析数据预处理 | data_preprocessor | EventBridge / 应用 |

### VPC 端点要求

VPC 中的 Lambda 需要以下 Interface VPC Endpoints：
- `com.amazonaws.{region}.secretsmanager`
- `com.amazonaws.{region}.fsx`
- `com.amazonaws.{region}.monitoring`
- `com.amazonaws.{region}.sns`
- `com.amazonaws.{region}.s3` — **Gateway**（必须关联到 Lambda 子网路由表）

### AWS 验证结果（2026-05-01）

| 测试 | 结果 |
|------|------|
| ONTAP REST API 连接 | ✅ 通过（ONTAP 9.17.1P4D3，5/5 测试） |
| capacity_monitor | ✅ 通过（FS 1024 GiB + 3 卷） |
| ontap_api_executor | ✅ 通过（GET /cluster） |
| snapmirror_ops | ✅ 通过（discover + discover_shares） |
| Step Functions | ✅ 通过（SUCCEEDED） |
| CFn Stack Deploy | ✅ 通过 |
| capacity_monitor（实际扩容） | ✅ 通过（4 卷 × 20% 扩展） |
| SnapMirror E2E（break/resync） | ✅ 通过（11/11 测试） |
| EventBridge Scheduler | ✅ 通过（5 分钟自动执行已确认） |
| data_preprocessor（FSx for ONTAP S3 AP） | ✅ 通过（scan、collect_metadata、generate_tasks） |

### 容量监控防护措施

| 参数 | 默认值 | 用途 |
|------|--------|------|
| `DRY_RUN` | `true` | 安全默认值 — 仅记录不执行 |
| `MAX_GROW_PER_ACTION_PCT` | 50% | 单次操作最大扩展率 |
| `MAX_GROW_PER_DAY_GIB` | 500 GiB | 每日最大总扩展量 |

### TLS 验证

TLS 证书验证默认启用。生产环境：通过 `ONTAP_CA_CERT_PATH` 指定 CA 包。实验/PoC：`ONTAP_VERIFY_SSL=false`。

### 测试

38 个单元测试，覆盖 TLS 验证模式、SnapMirror 双初始化路径（10 个操作）、容量防护措施和 S3 AP 操作。

### 成本：约 $2.60/月

详情请参阅 [automation/fsxn-ops/](../../automation/fsxn-ops/)。

---

## 整体系统架构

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

### CDK 堆栈结构（7 个堆栈）

| # | 堆栈 | 区域 | 主要资源 |
|---|------|------|-----------|
| 1 | WafStack | us-east-1 | WAF WebACL、IP Set |
| 2 | NetworkingStack | ap-northeast-1 | VPC、子网、安全组、VPC Endpoints（可选） |
| 3 | SecurityStack | ap-northeast-1 | Cognito User Pool、Client、SAML IdP + Cognito Domain（AD Federation 启用时）、AD Sync Lambda（可选） |
| 4 | StorageStack | ap-northeast-1 | FSx for ONTAP + SVM + Volume、S3、DynamoDB×2、AD、KMS 加密（可选）、CloudTrail（可选） |
| 5 | AIStack | ap-northeast-1 | Bedrock KB、S3 Vectors / OpenSearch Serverless（通过 `vectorStoreType` 选择）、Bedrock Guardrails（可选） |
| 6 | WebAppStack | ap-northeast-1 | Lambda（Docker）、CloudFront、Permission Filter Lambda（可选）、MonitoringConstruct（可选） |
| 7 | EmbeddingStack（可选） | ap-northeast-1 | EC2、ECR、ONTAP ACL 自动获取（可选） |
