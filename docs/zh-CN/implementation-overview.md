# Permission-Aware RAG 系统 — 实现概述

**🌐 Language:** [日本語](../implementation-overview.md) | [English](../en/implementation-overview.md) | [한국어](../ko/implementation-overview.md) | **简体中文** | [繁體中文](../zh-TW/implementation-overview.md) | [Français](../fr/implementation-overview.md) | [Deutsch](../de/implementation-overview.md) | [Español](../es/implementation-overview.md)

**创建日期**: 2026-03-25（v4.2.0 更新: 2026-05-28）  
**版本**: 4.2.0

---

## 概述

本系统是一个结合 Amazon FSx for NetApp ONTAP 和 Amazon Bedrock 的 RAG（检索增强生成）聊天机器人系统，提供基于文件访问权限（SID）的过滤功能。它将每个用户的 NTFS ACL 信息作为元数据管理，并在搜索时实时过滤结果，实现安全的文档检索和 AI 驱动的答案生成。

所有基础设施使用 AWS CDK（TypeScript）定义，可通过 `npx cdk deploy --all` 一次性部署。

---

## 1. 聊天机器人应用: Next.js RAG Chatbot on AWS Lambda

### 实现详情

使用 Next.js 15（App Router）构建的 RAG 聊天机器人应用，通过 AWS Lambda Web Adapter 以无服务器方式运行。

### 架构

```
Browser → CloudFront → Lambda Function URL → Lambda Web Adapter → Next.js (standalone)
```

### 技术栈

| 层 | 技术 |
|---------|------|
| 框架 | Next.js 15 (App Router, standalone output) |
| UI | React 18 + Tailwind CSS |
| 认证 | Amazon Cognito (JWT) |
| AI/RAG | Amazon Bedrock Knowledge Base Retrieve API + Converse API |
| 运行时 | Lambda Web Adapter (Rust) + Docker 容器 |
| CDN | Amazon CloudFront |

### 主要功能

- **RAG 搜索**：通过 Bedrock Knowledge Base 执行向量搜索，生成引用相关文档的答案
- **SID 过滤**：基于用户 SID 信息过滤搜索结果（详见后文第 7 项）
- **KB/Agent 模式切换**：通过头部的切换开关，在 KB 模式（文档搜索）和 Agent 模式（多步推理）之间切换
- **基于卡片的任务导向 UI**：在开始聊天前，KB 模式以网格形式显示按用途划分的卡片（文档搜索、摘要创建、测验生成等），Agent 模式显示工作流卡片（财务分析、项目管理等）。支持收藏管理和类别过滤
- **Agent 模式（AgentCore Runtime）**：Amazon Bedrock AgentCore Runtime 上的 Strands Agents，只通过 AgentCore Gateway 后面带权限的检索工具读取文档，实现带 SID 过滤的多步推理（详见第 8 项）
- **多语言支持**：日语、英语、韩语、中文（简体/繁体）、法语、德语、西班牙语共 8 种语言
- **Citation 显示**：显示作为答案依据的文档来源信息
- **Cognito 认证**：登录/退出和会话管理

### CDK 堆栈

`DemoWebAppStack`（`lib/stacks/demo/demo-webapp-stack.ts`）创建以下资源：
- Lambda DockerImageFunction（ECR 镜像，内存 1024MB，超时 30 秒）
- Lambda Function URL（IAM 认证）
- CloudFront Distribution（OAC + 地理限制 + WAF 集成）
- CloudFront 访问日志用 S3 存储桶

---

## 2. AWS WAF: 通过 IP 和地理信息进行防护

### 实现详情

将用于 CloudFront 的 WAFv2 WebACL 部署在 `us-east-1`，通过多个安全规则保护应用。

### WAF 规则配置（按优先级）

| 优先级 | 规则名称 | 类型 | 说明 |
|--------|---------|------|------|
| 100 | RateLimit | 自定义 | 5 分钟内每个 IP 超过 3000 个请求时阻止 |
| 200 | AWSIPReputationList | AWS 托管 | 阻止来自僵尸网络、DDoS 源等的恶意 IP |
| 300 | AWSCommonRuleSet | AWS 托管 | 符合 OWASP Top 10（XSS、LFI、RFI 等）。为兼容 RAG，排除了部分规则 |
| 400 | AWSKnownBadInputs | AWS 托管 | 阻止利用 Log4j 等已知漏洞的请求 |
| 500 | AWSSQLiRuleSet | AWS 托管 | 检测并阻止 SQL 注入攻击模式 |
| 600 | IPAllowList | 自定义（可选） | 仅在设置 `allowedIps` 时有效。阻止不在列表中的 IP |

### 地理限制

在 CloudFront 级别应用地理访问限制（默认：仅日本）。

### CDK 堆栈

`DemoWafStack`（`lib/stacks/demo/demo-waf-stack.ts`）创建以下资源：
- WAFv2 WebACL（CLOUDFRONT 范围，`us-east-1`）
- IP 集合（设置 `allowedIps` 时）

### 配置方法

通过 `cdk.context.json` 控制：
```json
{
  "allowedIps": ["203.0.113.0/24"],
  "allowedCountries": ["JP", "US"]
}
```

---

## 3. IAM 认证: Lambda Function URL IAM Auth + CloudFront OAC

> 有关认证模式的选择（邮箱/密码 vs AD Federation vs OIDC/LDAP Federation）、用户 SID/UID/GID 的自动注册，以及 AD/OIDC/LDAP 集成设置的详细信息，请参阅[认证与用户管理指南](auth-and-user-management.md)。

### 实现详情

在 Lambda Function URL 上设置 IAM 认证（`AWS_IAM`），并通过 CloudFront Origin Access Control（OAC）的 SigV4 签名实现源访问控制。

### 认证流程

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

### 安全层

| 层 | 技术 | 目的 |
|---------|------|------|
| L1: 网络 | CloudFront 地理限制 | 地理访问限制 |
| L2: WAF | AWS WAF | 攻击模式检测和阻止 |
| L3: 源认证 | OAC (SigV4) | 防止绕过 CloudFront 的直接访问 |
| L4: API 认证 | Lambda Function URL IAM Auth | 通过 IAM 认证进行访问控制 |
| L5: 用户认证 | Cognito JWT / SAML / OIDC | 用户级认证和授权 |
| L6: 数据授权 | SID / UID+GID 过滤 | 文档级访问控制 |

### 认证模式

本系统提供 3 种认证模式，通过配置驱动自动启用。

| 模式 | 启用条件 | 用户创建 | 权限映射 |
|--------|----------|------------|-------------|
| 邮箱/密码 | 默认 | 管理员手动创建 | 手动 SID 注册 |
| SAML AD Federation | `enableAdFederation=true` | 首次登录时自动创建 | AD Sync Lambda（SID 自动获取） |
| OIDC/LDAP Federation | 指定 `oidcProviderConfig` | 首次登录时自动创建 | Identity Sync Lambda（SID/UID/GID 自动获取） |

AD Federation 和 OIDC/LDAP Federation 模式实现了"零接触用户配置"，文件服务器的现有权限会自动映射到 RAG 系统。

### CDK 实现

在 `DemoWebAppStack` 中：
- 使用 `lambda.FunctionUrlAuthType.AWS_IAM` 创建 Function URL
- 使用 `cloudfront.CfnOriginAccessControl` 创建 OAC（`signingBehavior: 'always'`）
- 通过 L1 escape hatch 将 OAC 关联到 Distribution

### 部署后注意事项

生产运行推荐使用上述 IAM 认证 + OAC 配置。但如果在验证环境中出现 POST 请求（聊天等）的兼容性问题，可能需要进行以下 2 项手动调整。

- 将 Lambda Function URL AuthType 更改为 `NONE`
- 解除 CloudFront OAC 的关联

---

## 4. 向量数据库: S3 Vectors / Amazon OpenSearch Serverless

### 实现详情

RAG 搜索使用的向量数据库，可通过 CDK 上下文参数 `vectorStoreType` 从以下 2 种中选择。

- **S3 Vectors**（默认）：低成本，亚秒级延迟。直接用作 Bedrock KB 的向量存储
- **Amazon OpenSearch Serverless（AOSS）**：高性能（约 10ms），高成本（约 $700/月）

### 设计决策

将 S3 Vectors 作为默认的原因：
- 成本为每月几美元（小规模），与 OpenSearch Serverless 的约 $700/月相比大幅降低
- 作为 Bedrock KB 的向量存储原生支持
- 支持元数据过滤（`$eq`、`$in`、`$and`、`$or`）
- 需要高性能时，可从 S3 Vectors 一键导出到 AOSS

选择 AOSS 时的对比：

| 方面 | S3 Vectors | AOSS | Aurora Serverless v2 (pgvector) |
|------|-----------|------|------|
| Bedrock KB 集成 | 原生支持 | 原生支持 | 需要自定义集成 |
| 成本 | 每月几美元（按使用量付费） | 约 $700/月（最少 2 OCU） | 取决于实例成本 |
| 延迟 | 亚秒级～100ms | 约 10ms | 约 10ms |
| 元数据搜索 | 支持过滤运算符 | 存储在文本字段中 | 可通过 SQL 查询灵活搜索 |
| 运维负担 | 无服务器（自动扩展） | 需要容量管理 |
| 成本 | 根据搜索量按使用量付费 | 有最低 ACU 费用 |
| 元数据搜索 | 存储在文本字段中 | 可通过 SQL 查询灵活搜索 |

### 向量存储配置

S3 Vectors 配置（默认）：
- S3 Vectors 向量存储桶 + 向量索引（1024 维，cosine）
- 通过自定义资源 Lambda 创建（CloudFormation 不支持）

AOSS 配置（`vectorStoreType=opensearch-serverless`）：

| 资源 | 说明 |
|---------|------|
| 集合 | `VECTORSEARCH` 类型，加密策略（AWS 拥有的密钥） |
| 网络策略 | 公共访问（用于从 Bedrock KB API 访问） |
| 数据访问策略 | KB IAM 角色 + 索引创建 Lambda + Embedding EC2 角色 |
| 索引 | `bedrock-knowledge-base-default-index`（knn_vector 1024 维，HNSW/faiss/l2） |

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
- 通过自定义资源 Lambda 自动创建索引
- Bedrock Knowledge Base + S3 数据源

---

## 5. Embedding Server: FSx for ONTAP CIFS 挂载 + 向量数据库写入

### 实现详情

在通过 CIFS/SMB 挂载了 Amazon FSx for NetApp ONTAP 卷的 EC2 实例上，Docker 容器读取文档、向量化，并索引到 OpenSearch Serverless（AOSS）。S3 Vectors 配置下不使用（仅 AOSS 配置时使用）。

### 数据摄取路径概述

| 路径 | 方式 | CDK 启用方式 | 状态 |
|------|------|----------|------|
| 选项 A（默认） | S3 存储桶 → Bedrock KB S3 数据源 | 始终启用 | ✅ |
| 选项 B（可选） | Embedding 服务器（CIFS 挂载）→ 直接写入向量存储 | `-c enableEmbeddingServer=true` | ✅（仅 AOSS 配置） |
| 选项 C（可选） | S3 Access Point → Bedrock KB | 部署后手动设置 | ✅ 支持 SnapMirror。无法挂接到 FlexCache Cache 卷（Amazon FSx 的 API 以卷类型为由拒绝，ONTAP 版本无法解决。[实测记录](https://github.com/Yoshiki0705/FSx-for-ONTAP-Lakehouse-Integrations/blob/main/integrations/snapmirror-flexcache-multicloud/docs/BACKLOG.md)） |

> **关于 S3 Access Point**：StorageStack 会为 FSx for ONTAP 卷自动创建 S3 Access Point。根据卷的安全样式（NTFS/UNIX）和 AD 加入状态，会创建 WINDOWS 或 UNIX 用户类型的 S3 Access Point。可通过 CDK 上下文参数 `volumeSecurityStyle`、`s3apUserType`、`s3apUserName` 显式控制。

#### S3 Access Point 用户类型设计

| 模式 | 用户类型 | 用户来源 | 卷 Style | 条件 |
|---------|-------------|-------------|--------------|------|
| A | WINDOWS | 现有 AD 用户（Admin） | NTFS/UNIX | 已加入 AD 的 SVM（推荐：NTFS 环境） |
| B | WINDOWS | 新建专用 AD 用户 | NTFS/UNIX | 已加入 AD 的 SVM + 最小权限 |
| C | UNIX | 现有 UNIX 用户（root） | UNIX | 未加入 AD（推荐：UNIX 环境） |
| D | UNIX | 新建专用 UNIX 用户 | UNIX | 未加入 AD + 最小权限 |

SID 过滤在所有模式中使用相同的逻辑（基于 `.metadata.json` 的元数据），不依赖于卷的安全样式或 S3 Access Point 用户类型。

### 架构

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

### 处理流程

1. 递归扫描 CIFS 挂载的目录（`.md`、`.txt`、`.html` 等文本文件）
2. 从每个文档的 `.metadata.json` 读取 SID 信息（`allowed_group_sids`）
   - 如果 `.metadata.json` 不存在，且 `ENV_AUTO_METADATA=true`，则通过 ONTAP REST API（`GET /api/protocols/file-security/permissions/{SVM_UUID}/{PATH}`）自动获取 ACL，提取 SID 并自动生成 `.metadata.json`
3. 将文本分割为 1000 字符的块（200 字符重叠）
4. 使用 Amazon Bedrock Titan Embed Text v2 生成 1024 维向量
5. 以 Bedrock KB 兼容格式（`AMAZON_BEDROCK_TEXT_CHUNK` + `AMAZON_BEDROCK_METADATA`）索引到 AOSS（OpenSearch Serverless）
6. 将已处理的文件记录在 `processed.json` 中（支持增量处理）

### 执行模式

| 模式 | 说明 | 设置 |
|--------|------|------|
| 批处理模式 | 处理所有文件一次后退出 | `ENV_WATCH_MODE=false`（默认） |
| 监视模式 | 检测文件变更并自动处理 | `ENV_WATCH_MODE=true` |

在监视模式下，使用 `chokidar` 库实时检测文件系统的变更（添加、更新），并自动执行向量化和索引。如果需要定期执行，也可以通过 EventBridge 调度器或 cron 定期启动批处理模式的容器。

### CDK 堆栈

`DemoEmbeddingStack`（`lib/stacks/demo/demo-embedding-stack.ts`）创建以下资源：
- EC2 实例（m5.large，强制 IMDSv2）
- ECR 仓库（用于 Embedding 容器镜像）
- IAM 角色（SSM、FSx、AOSS、Bedrock、ECR、Secrets Manager）
- 安全组
- UserData（CIFS 自动挂载 + Docker 自动启动）

### 源代码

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

### 实现详情

使用 `amazon.titan-embed-text-v2:0` 对文档进行向量化。

### 模型规格

| 项目 | 值 |
|------|-----|
| 模型 ID | `amazon.titan-embed-text-v2:0` |
| 向量维度 | 1024 |
| 最大输入长度 | 8,000 字符 |
| 归一化 | 启用（`normalize: true`） |

### 使用位置

| 组件 | 用途 |
|---------------|------|
| Bedrock Knowledge Base | 从 S3 数据源摄取文档时的向量化 |
| Embedding 服务器 | CIFS 挂载文档的向量化（`docker/embed/src/index.ts`） |

### Embedding 调用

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

### CDK 设置

`DemoAIStack` 的 Knowledge Base 设置：
```typescript
embeddingModelArn: `arn:aws:bedrock:${region}::foundation-model/amazon.titan-embed-text-v2:0`
```

---

## 7. SID 元数据 + 权限过滤

### 实现详情

在向量化文档时，将基于文件 NTFS ACL 的 SID（Security Identifier）信息以 `.metadata.json` 的形式作为元数据附加。在聊天界面中，将登录用户的 SID 与各文档的 SID 进行比对，仅当匹配时，才将对应文件的信息包含在搜索结果中。

### 什么是 SID

SID（Security Identifier）是 Windows/NTFS 中安全主体（用户、组）的唯一标识符。

```
S-1-5-21-{DomainID1}-{DomainID2}-{DomainID3}-{RID}
```

| SID | 名称 | 说明 |
|-----|------|------|
| `S-1-1-0` | Everyone | 所有用户 |
| `S-1-5-21-...-512` | Domain Admins | 域管理员组 |
| `S-1-5-21-...-1001` | User | 普通用户 |

### 元数据文件（`.metadata.json`）

通过与每个文档对应的 `.metadata.json` 文件，定义允许访问的 SID 列表。

```json
{
  "metadataAttributes": {
    "allowed_group_sids": ["S-1-5-21-0000000000-0000000000-0000000000-512"],
    "access_level": "confidential"
  }
}
```

### 文档与 SID 的对应

| 目录 | 访问级别 | allowed_group_sids | 管理员 | 普通用户 |
|-------------|-------------|-------------------|--------|------------|
| `public/` | 公开 | `S-1-1-0` (Everyone) | ✅ 允许 | ✅ 允许 |
| `confidential/` | 机密 | `...-512` (Domain Admins) | ✅ 允许 | ❌ 拒绝 |
| `restricted/` | 受限 | `...-1100` (Engineering) + `...-512` (DA) | ✅ 允许 | ❌ 拒绝 |

### 用户 SID 管理

通过 DynamoDB `user-access` 表管理每个用户的 SID 信息。应用的 JWT 中使用邮箱地址作为 `userId`。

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

### 过滤处理流程（两阶段方式）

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

使用 Retrieve API 的原因：RetrieveAndGenerate API 不返回 citation 的元数据（`allowed_group_sids`），因此 SID 过滤无法工作。Retrieve API 能正确返回元数据，因此采用两阶段方式（Retrieve → SID 过滤 → Converse）。

### 安全侧回退（Fail-Closed）

权限检查失败时，拒绝访问所有文档。

| 情况 | 行为 |
|------|------|
| DynamoDB 连接错误 | 拒绝所有文档 |
| 没有用户 SID 记录 | 拒绝所有文档 |
| 元数据中没有 SID 信息 | 拒绝对应文档 |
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
|---------|------|
| `docker/nextjs/src/app/api/bedrock/kb/retrieve/route.ts` | KB 搜索 API + SID 过滤集成（支持 Lambda/内联切换） |
| `lambda/permissions/metadata-filter-handler.ts` | 基于元数据的权限过滤 Lambda（通过 `-c usePermissionFilterLambda=true` 启用） |
| `lambda/permissions/permission-filter-handler.ts` | 基于 ACL 的权限过滤 Lambda（用于未来扩展） |
| `lambda/permissions/permission-calculator.ts` | SID/ACL 匹配逻辑 |
| `demo-data/scripts/setup-user-access.sh` | 用户 SID 数据注册脚本 |
| `demo-data/documents/**/*.metadata.json` | 文档 SID 元数据 |

---

## 8. Agent 模式: 基于 Amazon Bedrock AgentCore 的权限感知 Agentic AI

### 实现详情

Agent 模式的 Agent 运行在 Amazon Bedrock AgentCore Runtime 上。Agent 的定义（名称、指令、模型、工具）保存在 DynamoDB 中，一个通用 Runtime 在每次调用时接收定义，并组装出 Strands Agents 的 Agent。文档检索只经过 AgentCore Gateway 后面的 `permission-search` Lambda，只有通过与 KB 模式相同的 SID 过滤器（`docker/nextjs/src/lib/rag-pipeline/sid-filter.ts`）的文档才会传给模型。

默认后端为 `agentBackend=agentcore`。以前的 Amazon Bedrock Agents（`CfnAgent` + Action Group）通过 `-c agentBackend=bedrock-agents` 只保留 1 个版本，并在下一个版本中删除。

### 架构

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

多 Agent（`enableMultiAgent`）通过 Strands 的 agents-as-tools 运行。团队的监督 Agent 把各协作 Agent（默认团队为检索、分析、输出 3 个）作为工具调用。团队定义保存在 DynamoDB `${prefix}-agent-teams` 中。

### CDK 资源（`enableAgent=true`、`agentBackend=agentcore`）

| 资源 | 说明 |
|---------|------|
| AgentCore Runtime | CDK 将 `docker/agentcore-agent` 作为 arm64 镜像构建并部署（`AWS::BedrockAgentCore::Runtime`） |
| agent-tools Gateway | AWS_IAM 授权的 MCP Gateway。只有 Runtime 的执行角色可以调用。与 `enableAgentCoreGateway` 的 Gateway 是不同的资源 |
| Gateway Target `permission-search` | 将下面的 Lambda 作为 `permission_aware_search` 工具公开 |
| permission-search Lambda | Node.js 22 / arm64。用 esbuild 打包 `sid-filter.ts` |
| DynamoDB `agent-definitions` / `agent-teams` | Agent 和团队的定义。首次部署时注册 `rag-default` 和 `rag-default-team` |
| WebApp Lambda 的权限 | `bedrock-agentcore:InvokeAgentRuntime`（Runtime ARN 和 `/runtime-endpoint/*`）以及定义表的读写 |

### 权限边界

- 模型可见的工具参数只有 `query` 和 `max_results`，没有 `userId`。`userId` 由 WebApp 从会话 Cookie（`session-token`）的 JWT 中获取，并由 Runtime 的代码附加到 Gateway 调用上
- 请求正文的 `userId` 与会话用户不同时返回 403，没有会话时返回 401
- 没有 `userId` 的调用，以及没有 SID 记录的用户，不返回任何文档（Fail-Closed）
- Gateway 使用 AWS_IAM 授权，Runtime 执行角色以外无法调用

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

### 基于卡片的任务导向 UI

在开始聊天前显示各模式的卡片网格。配置为 KB 模式 8 张 + Agent 模式 14 张（研究类 8 张 + 输出类 6 张），可一键输入提示词。支持收藏管理和类别过滤。

### 侧边栏布局

AgentModeSidebar 使用 CollapsiblePanel 使 System Settings（区域、模型选择等）可折叠，并把 WorkflowSection 放在侧边栏上部。默认情况下，KB 模式时展开 System Settings，Agent 模式时展开工作流。

### 动态 Agent-卡片绑定

点击卡片时，引用 AGENT_CATEGORY_MAP（10 个类别：financial、project、hr、search、presentation、approval、minutes、report、contract、onboarding），查找或动态创建对应的 Agent 并绑定到卡片。所创建的 Agent 带有权限感知检索工具（`PermissionAwareSearch`）。

### 工作流 UI

在 AgentModeSidebar 中配置预设的工作流：
- 财务报告分析
- 项目进度确认
- 跨文档搜索
- 人事政策确认

### 实现文件

| 文件 | 角色 |
|---------|------|
| `lib/constructs/agentcore-agents-construct.ts` | Runtime、Gateway、定义表、检索 Lambda 的 CDK 资源 |
| `docker/agentcore-agent/` | Runtime 的 Agent（`app.py` 入口，`agents.py` 组装，`gateway_client.py` SigV4 + MCP） |
| `lambda/agent-tools/permission-search/index.ts` | Gateway 的工具（KB Retrieve + SID 过滤） |
| `docker/nextjs/src/lib/agent-backend/` | 定义的保存与 `InvokeAgentRuntime` 调用、路由的分支 |
| `docker/nextjs/src/app/api/bedrock/agent/route.ts` | Agent API Route（按 `agentBackend` 分支） |
| `lib/stacks/demo/demo-ai-stack.ts` | `agentBackend` 的验证，以及旧后端的 `CfnAgent` + Action Group |
| `docker/nextjs/src/app/[locale]/genai/page.tsx` | Agent UI（模式切换、工作流） |
| `docker/nextjs/src/components/bedrock/AgentModeSidebar.tsx` | Agent 侧边栏 |

---

## 9. 图像分析 RAG: Bedrock Vision API 集成

### 实现详情

在聊天输入中添加图像上传功能，通过 Bedrock Converse API 的多模态能力（Vision API）分析图像，并把结果集成到 KB 搜索上下文中。

### 处理流程

```
User -> Drag & drop image or file picker
  -> Validation (format: JPEG/PNG/GIF/WebP, size: <=3MB)
  -> Base64 encoding -> API submission
  -> Vision API (Claude 3 Haiku) image analysis
  -> Analysis result + user query -> KB Retrieve API
  -> SID filtering -> Answer generation
```

### 主要组件

| 文件 | 角色 |
|---------|------|
| `docker/nextjs/src/hooks/useImageUpload.ts` | 图像验证、Base64 转换 Hook |
| `docker/nextjs/src/components/chat/ImageUploadZone.tsx` | 拖放区域 + 文件选择器 |
| `docker/nextjs/src/components/chat/ImagePreview.tsx` | 附加图像预览 + 删除按钮 |
| `docker/nextjs/src/components/chat/ImageThumbnail.tsx` | 消息内缩略图（max 200×200px） |
| `docker/nextjs/src/components/chat/ImageModal.tsx` | 完整尺寸图像的模态框 |
| `docker/nextjs/src/app/api/bedrock/kb/retrieve/route.ts` | Vision API 调用（30 秒超时，回退为仅文本） |

### 错误处理

- 不支持的格式 → 显示错误消息（支持 i18n）
- 超过 5MB → 显示错误消息
- Vision API 失败 → 回退为仅文本查询（不中断用户体验）
- Vision API 15 秒超时 → 用 AbortController 中断，并回退

### 当前的图像数据生命周期

在当前的实现中，图像数据不会被永久保存在任何地方，是完全无状态的流程。

```
Browser (FileReader -> Base64 -> useState)
  -> Include in API request JSON body via POST
  -> Lambda (Buffer.from -> Bedrock Converse API -> Get text result)
  -> After response, image data is discarded by GC
```

- 完全不会把图像保存到 S3 或 DynamoDB 等
- 图像数据只在处理请求期间存在于 Lambda 内存中
- Bedrock 一侧也不会用于训练
- 聊天历史中也不保存图像数据（仅文本消息）
- 页面重新加载后，无法恢复"针对哪张图像提过问"

### 未来的实现探讨: 图像数据的持久化与 AgentCore Memory 集成

#### 探讨背景

当前的无状态设计在隐私和成本方面是合适的，但由于聊天历史中不保留图像，无法延续"关于上次上传的图像"这样的上下文。未来将探讨图像的持久化及其与对话上下文的集成。

#### 方式比较

| 方式 | 成本 | 实现难度 | 适合度 | 备注 |
|------|--------|-----------|--------|------|
| S3 + DynamoDB | 每月几美分 | 低 | 最佳 | 图像保存到 S3，在 DynamoDB 中关联消息 ID 与 S3 键。在现有基础设施内即可完成 |
| AgentCore Memory (blob) | 不明（可能较高） | 中 | 过度 | 可以用 `create_blob_event` 存储 Base64 图像，但其主要目的是管理对话上下文，不适合保管图像 |
| AgentCore Memory（仅文本） | 低 | 中 | 合适 | 仅把 Vision 分析结果的文本，通过 Semantic Strategy 作为长期记忆保留 |
| 混合（推荐） | 低～中 | 中 | 最佳 | 图像保存到 S3 + 在 AgentCore Memory 中保留 Vision 分析结果文本 |

#### AgentCore Memory 的注意点

- AgentCore Memory 的事件载荷有 `conversational`（文本）和 `blob`（二进制）2 种
- Semantic Memory Strategy / Summary Strategy 是从对话文本中提取事实和摘要的机制，无法对图像二进制进行有意义的提取
- 预计按事件保留期（默认 90 天）和存储量计费，如果每次都保存 5MB 的图像，有成本膨胀的风险
- AgentCore Memory SDK 以 Python（`bedrock-agentcore` 包）为主，从 TypeScript/Node.js 需要直接使用 AWS SDK for JavaScript v3 的低级 API
- AgentCore Memory 于 2025 年 7 月 GA，在 ap-northeast-1 区域是否可用需要确认

#### 推荐架构（未来实现时）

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

通过这种方式，图像本身以低成本保存在 S3 中，Vision 分析结果的文本则可以通过 AgentCore Memory 的语义搜索用于恢复上下文。

---

## 10. Knowledge Base 连接 UI: Agent × KB 管理

### 实现详情

在 Agent Directory（`/genai/agents`）中创建、编辑 Agent 时，提供选择、连接和解除 Bedrock Knowledge Base 的 UI。

### 主要组件

| 文件 | 角色 |
|---------|------|
| `docker/nextjs/src/components/agents/KBSelector.tsx` | KB 列表显示、多选（仅 ACTIVE 可选） |
| `docker/nextjs/src/components/agents/ConnectedKBList.tsx` | Agent 详情面板内已连接 KB 的显示 |
| `docker/nextjs/src/hooks/useKnowledgeBases.ts` | 获取 KB 列表、获取已连接 KB 的 Hook |
| `docker/nextjs/src/app/api/bedrock/agent/route.ts` | 添加 3 个操作（associate/disassociate/listAgentKBs） |

### API 扩展

在现有的 `/api/bedrock/agent` 中添加 3 个操作（不更改现有操作）：

| 操作 | 说明 |
|-----------|------|
| `associateKnowledgeBase` | 将 KB 连接到 Agent → PrepareAgent |
| `disassociateKnowledgeBase` | 从 Agent 解除 KB → PrepareAgent |
| `listAgentKnowledgeBases` | 获取已连接到 Agent 的 KB 列表 |

---

## 11. Smart Routing: 成本优化模型选择

### 实现详情

根据查询的复杂度自动分配模型。短的事实确认查询路由到轻量模型（Haiku），长的分析性查询路由到高性能模型（Sonnet）。

### 分类算法（ComplexityClassifier）

| 特征量 | 偏 simple | 偏 complex |
|--------|-----------|------------|
| 字符数 | ≤100 字符 (+0.3) | >100 字符 (+0.3) |
| 句子数 | 1 句 (+0.2) | 多句 (+0.2) |
| 分析性关键词 | 无 | 有 (+0.3)（比較/分析/要約/explain/compare/analyze/summarize） |
| 多个问题 | 无 | 2 个以上问号 (+0.2) |

分数 < 0.5 → simple，≥ 0.5 → complex。置信度 = |score - 0.5| × 2。

### 主要组件

| 文件 | 角色 |
|---------|------|
| `docker/nextjs/src/lib/complexity-classifier.ts` | 查询复杂度分类（纯函数） |
| `docker/nextjs/src/lib/smart-router.ts` | 模型路由判断 |
| `docker/nextjs/src/store/useSmartRoutingStore.ts` | Zustand 存储（localStorage 持久化） |
| `docker/nextjs/src/components/sidebar/RoutingToggle.tsx` | ON/OFF 开关 + 模型组合显示 |
| `docker/nextjs/src/components/chat/ResponseMetadata.tsx` | 所用模型名称 + Auto/Manual 徽章 |

### 默认设置

- Smart Routing：默认 OFF（不影响现有行为）
- 轻量模型：`anthropic.claude-haiku-4-5-20251001-v1:0`
- 高性能模型：`anthropic.claude-sonnet-4-6`

---

## 12. 监控与告警: CloudWatch Dashboard + SNS Alerts + EventBridge

### 实现详情

作为通过 `enableMonitoring=true` 启用的可选功能，提供 CloudWatch 仪表板、SNS 告警和 EventBridge 集成。可以在一个仪表板中查看整个系统的运行状况，异常时接收邮件通知。

### 架构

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

### 技术栈

| 层 | 技术 |
|---------|------|
| 仪表板 | CloudWatch Dashboard（自动刷新 5 分钟） |
| 告警 | CloudWatch Alarms（OK↔ALARM 双向通知） |
| 通知 | SNS Topic + Email Subscription |
| 事件监控 | EventBridge Rule（检测 KB Ingestion Job 失败） |
| 自定义指标 | CloudWatch Embedded Metric Format (EMF) |
| CDK Construct | `lib/constructs/monitoring-construct.ts` |

### 自定义指标（EMF）

在 Lambda 函数内向 `PermissionAwareRAG/AdvancedFeatures` 命名空间输出自定义指标。`enableMonitoring=false` 时为 no-op 实现，不影响性能。

| 指标 | 维度 | 输出来源 |
|-----------|---------------|--------|
| VisionApiInvocations / Timeouts / Fallbacks / Latency | Operation=vision | 调用 Vision API 时 |
| SmartRoutingSimple / Complex / AutoSelect / ManualOverride | Operation=routing | Smart Router 选择时 |
| KbAssociateInvocations / KbDisassociateInvocations / KbMgmtErrors | Operation=kb-mgmt | 调用 KB 连接管理 API 时 |

### 成本

| 资源 | 月费用 |
|---------|-----------|
| CloudWatch Dashboard | $3.00 |
| CloudWatch Alarms（7 个） | $0.70 |
| SNS Email 通知 | 免费层内 |
| EventBridge Rule | 免费层内 |
| **合计** | **约 $4/月** |

### CDK 堆栈

作为 `DemoWebAppStack` 内的 `MonitoringConstruct` 实现。仅在 `enableMonitoring=true` 时创建资源。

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

## 13. AgentCore Memory: 对话上下文保持

### 实现详情

作为通过 `enableAgentCoreMemory=true` 启用的可选功能，通过 Bedrock AgentCore Memory 提供短期记忆（会话内对话历史）和长期记忆（跨会话的用户偏好、摘要、语义知识）。

### 架构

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

### CDK 资源

| 资源 | 说明 |
|---------|------|
| `CfnMemory` | AgentCore Memory 资源（仅在 `enableAgent=true` 且 `enableAgentCoreMemory=true` 时创建） |
| Memory IAM 角色 | `bedrock-agentcore.amazonaws.com` 服务主体 |
| Lambda IAM 策略 | `bedrock-agentcore:CreateEvent/ListEvents/DeleteEvent/ListSessions/RetrieveMemoryRecords`（仅在设置了 memoryId 时添加） |

### 主要功能

- 自动保存会话内对话历史（短期记忆，TTL 3 天，最小值）
- 自动提取跨会话的用户偏好和知识（semantic 策略）
- 自动生成会话对话摘要（summary 策略）
- 在侧边栏显示会话列表和记忆部分
- KB 模式和 Agent 模式都能保持对话上下文
- 支持 8 种语言 i18n（`agentcore.memory.*`、`agentcore.session.*`）

### 部署时的注意事项

| 项目 | 限制 | 应对 |
|------|------|------|
| Memory Name | `^[a-zA-Z][a-zA-Z0-9_]{0,47}$`（不能使用连字符） | 用 `prefix.replace(/-/g, '_')` 转换 |
| EventExpiryDuration | 天数（min: 3, max: 3650，[CreateMemory](https://docs.aws.amazon.com/bedrock-agentcore-control/latest/APIReference/API_CreateMemory.html)） | 3 天（最小值） |
| 服务主体 | `bedrock-agentcore.amazonaws.com` | 不是 `bedrock.amazonaws.com` |
| Tags 格式 | 映射 `{ key: value }` | 用 `addPropertyOverride` 覆盖 CDK 默认的数组格式 |
| actorId | `[a-zA-Z0-9][a-zA-Z0-9-_/]*` | 替换邮箱地址中的 `@` 和 `.` |

### CDK 上下文参数

| 参数 | 默认值 | 说明 |
|-----------|----------|------|
| `enableAgentCoreMemory` | `false` | 启用 AgentCore Memory（前提条件为 `enableAgent=true`） |

### 环境变量

| 变量名 | 说明 |
|--------|------|
| `AGENTCORE_MEMORY_ID` | AgentCore Memory ID（CDK 输出） |
| `ENABLE_AGENTCORE_MEMORY` | Memory 功能启用标志 |
| `EPISODIC_MEMORY_ENABLED` | 情景记忆启用标志（仅在 `enableEpisodicMemory=true` 时） |

### 13.1 情景记忆（Episodic Memory）

通过 `enableEpisodicMemory=true`（前提条件为 `enableAgentCoreMemory=true`）启用的可选功能。语义记忆保存"Agent 知道什么"，而情景记忆保存"Agent 是如何得出结论的"。

#### 数据流

1. **创建情景**: 对话完成后触发 Background Reflection 流程，从对话内容中自动提取情景（goal、steps、actions、outcome、reflection）
2. **相似情景检索**: 执行任务时检索相似情景，将前 3 条注入推理上下文
3. **情景管理**: 在 MemorySection 的"情景"标签页中显示情景列表、检索和删除

#### API 路由

| 路由 | 方法 | 说明 |
|--------|---------|------|
| `/api/agentcore/memory/episodes` | GET | 获取情景列表 |
| `/api/agentcore/memory/episodes` | DELETE | 删除情景 |
| `/api/agentcore/memory/episodes/search` | POST | 检索情景 |
| `/api/agentcore/memory/episodes/similar` | POST | 检索相似情景 |
| `/api/agentcore/memory/episodes/reflect` | POST | 触发回顾 |

#### 错误隔离策略

情景记忆按"尽力而为"设计。发生故障时，优先保证核心功能（聊天、任务执行、语义记忆），在不引用情景的情况下执行任务。

---

## 14. Agent Registry 集成: AWS Agent Registry 联动

### 实现详情

在 Agent Directory（`/[locale]/genai/agents`）中添加"Registry"标签页，实现与 AWS Agent Registry 联动的功能。该服务于 2026-08-06 从 `bedrock-agentcore` 迁移到专用的 `agent-registry` 命名空间，旧命名空间已于 2026-10-30 终止（[迁移指南](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/registry-faq.html)）。本应用只使用新的命名空间。可以对组织内管理的 Agent、工具、MCP 服务器等资源进行语义搜索、浏览、导入和发布。

### 架构

```
Browser (Registry Tab)
  → /api/bedrock/agent-registry/search   → registry-client.ts → Agent Registry data plane (Agent_Registry_Region)
  → /api/bedrock/agent-registry/detail   → registry-client.ts → Agent Registry data plane
  → /api/bedrock/agent-registry/import   → registry-client.ts → Agent Registry data plane + Bedrock Agent API (deployment Region)
  → /api/bedrock/agent-registry/publish  → registry-client.ts → Agent Registry control plane
```

### 数据流

1. **搜索流程**: 用户输入搜索查询 → 300ms 防抖 → `/api/bedrock/agent-registry/search` → `registry-client.ts` → `SearchDiscoverableRegistryRecords`（空查询为按最新顺序的列表）→ 卡片网格显示
2. **导入流程**: 选择 Registry 记录 → `/api/bedrock/agent-registry/import` → 用 `BatchGetDiscoverableRegistryRecord` 获取元数据 → 用 `CreateAgent` + `PrepareAgent` + `CreateAgentAlias` 创建本地 Agent
3. **发布流程**: Agent 详情面板 → "发布到 Registry" → `/api/bedrock/agent-registry/publish` → 用 `GetAgent` 获取元数据 → 用 `CreateRegistryRecord` 注册为自定义记录，等待创建完成后提交 `SubmitRegistryRecordForApproval`（等待审批。在自动审批的注册表中为已批准）

### 跨区域访问

据预览版公告，Agent Registry 可用于 5 个区域（us-east-1、us-west-2、ap-southeast-2、ap-northeast-1、eu-west-1）。如果部署区域不受支持，可通过 `agentRegistryRegion` CDK 上下文参数指定受支持的区域，实现跨区域访问。

- 通过 Lambda 环境变量 `AGENT_REGISTRY_REGION` 控制连接的区域
- IAM 策略的资源 ARN 限制在指定区域
- 跨区域时的超时为 15 秒（从默认的 10 秒延长）

### 故障隔离

Registry 标签页通过 React Error Boundary 和独立的 Zustand 存储（`useRegistryStore`）与其他标签页隔离。即使 Registry 服务完全宕机，Agents、Teams、Shared、Schedules 标签页也能正常工作。

### CDK 上下文参数

| 参数 | 默认值 | 说明 |
|-----------|----------|------|
| `enableAgentRegistry` | `false` | 启用 Agent Registry 集成（前提条件为 `enableAgent=true`） |
| `agentRegistryRegion` | 部署区域 | 调用 Agent Registry API 的目标区域 |

### 环境变量

| 变量名 | 说明 |
|--------|------|
| `ENABLE_AGENT_REGISTRY` | Registry 功能启用标志 |
| `AGENT_REGISTRY_REGION` | Registry API 的连接目标区域 |

---

## 15. 多模态 RAG 搜索: Amazon Nova Multimodal Embeddings 集成

### 实现详情

集成 Amazon Bedrock Knowledge Bases 的多模态搜索功能，实现文本、图像、视频、音频的跨模态搜索。通过 Embedding Model Registry 模式，新增嵌入模型只需在目录中注册即可。

### 架构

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

### 部署配置模式

| 参数组合 | KB 配置 | 嵌入模型 |
|---|---|---|
| `embeddingModel` 未设置 / `titan-text-v2` | 单一 KB（仅文本） | titan-embed-text-v2:0 (1024dim) |
| `embeddingModel: nova-multimodal` | 单一 KB（多模态） | Nova Multimodal Embeddings |
| `multimodalKbMode: dual` | 并行运行 2 个 KB | titan-text-v2 + nova-multimodal |

### CDK 参数

| 参数 | 默认值 | 说明 |
|-----------|----------|------|
| `embeddingModel` | `titan-text-v2` | KB 嵌入模型。更改需要重建 KB 并重新摄取全部数据 |
| `multimodalKbMode` | `replace` | `replace`（单一 KB）或 `dual`（仅文本 + 多模态并行运行） |

### 环境变量

| 变量名 | 说明 |
|--------|------|
| `EMBEDDING_MODEL` | 正在使用的嵌入模型 ID |
| `MULTIMODAL_ENABLED` | 多模态功能的启用/禁用 |
| `EMBEDDING_MODEL_DISPLAY_NAME` | UI 显示用的模型名称 |
| `DUAL_KB_MODE` | Dual KB 模式的启用/禁用 |
| `BEDROCK_KB_ID_TEXT` | 仅文本 KB 的 ID（Dual 模式时） |
| `BEDROCK_KB_ID_MULTIMODAL` | 多模态 KB 的 ID（Dual 模式时） |

---

## 16. Guardrails Organizational Safeguards: Bedrock Guardrails 扩展

### 实现详情

扩展现有的 Bedrock Guardrails 集成（`enableGuardrails` 参数），实现了：通过 `guardrailsConfig` CDK 参数对内容过滤强度、主题策略、PII 检测进行详细设置；检测并显示 AWS Organizations 的 Organizational Safeguards；在聊天响应中显示 GuardrailsStatusBadge；干预日志、指标与 CloudWatch 仪表板的集成；以及面向管理员的 GuardrailsAdminPanel。

### 架构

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

### Fail-Open 错误处理策略

Guardrails 服务发生故障时采用 Fail-Open 策略，优先保证聊天功能的可用性。

| 错误场景 | 后端行为 | 前端显示 |
|---|---|---|
| Guardrails API 超时（超过 5 秒） | 跳过检查，原样返回模型响应 | ⚠️ 无法检查 徽章 |
| Guardrails API 5xx 错误 | 跳过检查，记录错误日志 | ⚠️ 无法检查 徽章 |
| Org Safeguards 检测 API 失败 | 仅返回独立（Standalone）信息 | "组织护栏：无法确认" |
| EMF 指标发送失败 | 记录错误日志，聊天继续 | 无影响 |

### CDK 参数

| 参数 | 默认值 | 说明 |
|-----------|----------|------|
| `enableGuardrails` | `false` | 启用 Bedrock Guardrails |
| `guardrailsConfig` | *(无)* | Guardrails 详细设置（`contentFilters`、`topicPolicies`、`piiConfig`、`contextualGrounding`） |

### 环境变量

| 变量名 | 说明 |
|--------|------|
| `GUARDRAILS_ENABLED` | Guardrails 功能的启用/禁用 |
| `GUARDRAIL_ID` | 所创建 Guardrail 的 ID |
| `GUARDRAIL_VERSION` | Guardrail 的版本 |

---

## 17. 语音聊天（Nova Sonic）: Amazon Nova Sonic 语音对话

### 实现详情

实现了基于 Amazon Nova Sonic 的语音对话功能。从浏览器麦克风接收语音输入，通过 Bedrock Converse API 进行语音→文本转换后，输入到现有的 RAG 流水线（包含 Permission Filter），并同时输出文本和语音。

### 架构（Phase 1: 基于 REST）

```
Browser (microphone) → POST /api/voice/stream → Bedrock Converse API (speech → text)
                                              → KB/Agent RAG pipeline
                                              → text + audio response → Browser
```

### 主要组件

| 组件 | 说明 |
|-------------|------|
| VoiceButton | 🎤 麦克风按钮（录音中的脉冲动画，Ctrl+Shift+V 快捷键） |
| WaveformAnimation | 基于 Canvas 的波形绘制（输入=蓝、输出=绿，支持 reduced-motion） |
| VoicePlaybackControls | 暂停/恢复、音量调整、停止 |
| useVoiceSession | WebSocket 连接、麦克风流、静音检测（30 秒）、自动重连（最多 3 次） |
| useVoiceCapability | 判断语音功能是否可用（环境变量 + 麦克风支持 + 权限） |

### CDK 参数

| 参数 | 默认值 | 说明 |
|-----------|----------|------|
| `enableVoiceChat` | `false` | 启用语音聊天。向 Lambda 授予 `bedrock:InvokeModelWithBidirectionalStream` 权限 |

### 环境变量

| 变量名 | 说明 |
|--------|------|
| `VOICE_CHAT_ENABLED` | 语音聊天功能的启用/禁用 |
| `NOVA_SONIC_MODEL_ID` | Nova Sonic 模型 ID（`amazon.nova-sonic-v1:0`） |

---

## 18. AgentCore Policy: Agent 行为控制

### 实现详情

实现了基于 AgentCore Policy 的 Agent 行为控制。用自然语言定义策略，实时限制 Agent 对工具、API 和 MCP 服务器的访问。在 GA 版本中已改为 Policy Engine + Gateway 架构。

### 架构

```
Before an Agent action → PolicyEvaluationMiddleware → AgentCore Policy API
                         ↓ allowed=true → run the action
                         ↓ allowed=false → block + violation log (EMF)
                         ↓ error → fail-open: continue / fail-closed: block
```

### 主要组件

| 组件 | 说明 |
|-------------|------|
| PolicySection | Agent 创建、编辑表单内的策略设置部分 |
| PolicyTemplateSelector | 3 种模板（重视安全、重视成本、重视灵活性） |
| PolicyDisplay | Agent 详情面板内的策略显示（可折叠） |
| PolicyBadge | 策略应用状态徽章（🛡️） |
| PolicyEvaluationMiddleware | 3 秒超时，支持 fail-open/fail-closed |

### CDK 参数

| 参数 | 默认值 | 说明 |
|-----------|----------|------|
| `enableAgentPolicy` | `false` | 启用 AgentCore Policy（前提条件为 `enableAgent=true`） |
| `policyFailureMode` | `fail-open` | 策略评估失败时的行为（`fail-open` / `fail-closed`） |

### 环境变量

| 变量名 | 说明 |
|--------|------|
| `AGENT_POLICY_ENABLED` | AgentCore Policy 功能的启用/禁用 |
| `POLICY_FAILURE_MODE` | 策略评估失败时的行为模式 |

---

## 19. FSx for ONTAP 运维自动化: 通过 Lambda + Step Functions 减轻运维负担

### 概述

用 Lambda + Step Functions 自动化 FSx for NetApp ONTAP 运维的独立配置。
不以事件驱动为前提，通过 EventBridge Scheduler 定期执行或由应用主导控制。
Lambda 不进行 NFS 挂载，只通过 ONTAP REST API / FSx API 进行操作。

### 架构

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

### 实现用例

| # | 用例 | Lambda | 触发器 |
|---|-------------|--------|---------|
| 1 | SnapMirror 故障转移/故障恢复 | snapmirror_ops (9 个操作) | Step Functions |
| 2 | 容量监控与自动扩展 | capacity_monitor | EventBridge (5 分钟) |
| 3 | 执行 ONTAP 管理 API | ontap_api_executor | API Gateway / 手动 |
| 4 | 面向 AI/分析的数据预处理 | data_preprocessor | EventBridge / 应用 |

### 设计决策

| 方面 | 选择 | 理由 |
|------|------|------|
| 事件驱动 | **不使用** | 不需要 S3 Event Notification，不需要 FPolicy，实现简单 |
| NFS 挂载 | **不使用** | 通过 ONTAP REST API 即可完成所有管理操作，冷启动更快 |
| 认证信息 | **Secrets Manager** | 安全地管理 fsxadmin 密码，通过 IAM 角色访问 |
| S3 Access Point | **作为边界使用** | 数据预处理 Lambda 只通过 S3 Access Point 访问数据 |

### VPC 端点要求

为了从 VPC 内的 Lambda 访问 AWS API，以下 VPC 端点是必需的：

| 服务 | 端点类型 |
|---------|-------------------|
| `com.amazonaws.{region}.secretsmanager` | Interface |
| `com.amazonaws.{region}.fsx` | Interface |
| `com.amazonaws.{region}.monitoring` | Interface |
| `com.amazonaws.{region}.sns` | Interface |
| `com.amazonaws.{region}.s3` | **Gateway**（需要关联到 Lambda 子网的路由表） |

### AWS 环境验证结果 (2026-05-01)

| 测试 | 结果 | 详情 |
|--------|------|------|
| CFn 堆栈部署 | ✅ PASS | 所有资源创建成功 |
| ONTAP REST API 连通 | ✅ PASS | ONTAP 9.17.1P4D3，5/5 个 API 测试通过 |
| capacity_monitor (干运行) | ✅ PASS | FS 1024 GiB + 卷监控成功 |
| capacity_monitor (实际扩展) | ✅ PASS | 确认 4 个卷 × 20% 扩展 |
| ontap_api_executor | ✅ PASS | GET /cluster 成功 |
| snapmirror_ops (discover) | ✅ PASS | discover + discover_shares 成功 |
| SnapMirror E2E (break/resync) | ✅ PASS | 11/11 个测试 (create→transfer→break→resync→cleanup) |
| Step Functions | ✅ PASS | Discover → DiscoverShares → Done: SUCCEEDED |
| EventBridge Scheduler | ✅ PASS | 确认每 5 分钟自动执行 (CloudWatch Logs) |
| data_preprocessor (FSx for ONTAP S3 Access Point) | ✅ PASS | scan (5 个 .md 文件)、collect_metadata、generate_tasks |

### 验证中获得的认识

- **必须有 S3 Gateway VPC 端点**: 通过 FSx for ONTAP S3 Access Point 访问时需要。需要关联到 Lambda 子网的路由表
- **fsxadmin 密码同步**: Secrets Manager 中的值必须与 FSx for ONTAP 的实际密码一致
- **SnapMirror 初始传输**: 创建关系后，需要显式地 POST 到 `/transfers` 来开始初始传输
- **CloudWatch 指标**: 有时无法获取 StorageCapacityUtilization → 回退到 ONTAP API

### 容量监控防护措施

| 参数 | 默认值 | 用途 |
|-----------|-----------|------|
| `DRY_RUN` | `true` | 安全的默认值 — 不执行，仅记录日志 |
| `MAX_GROW_PER_ACTION_PCT` | 50% | 单次最大扩展率 |
| `MAX_GROW_PER_DAY_GIB` | 500 GiB | 每日最大扩展量 |

### TLS 验证

TLS 证书验证默认启用（`ONTAP_VERIFY_SSL=true`）。生产环境通过 `ONTAP_CA_CERT_PATH` 指定 CA 包。实验室/PoC 中显式设置 `ONTAP_VERIFY_SSL=false`。

### 测试

38 个单元测试：TLS 验证模式、SnapMirror 双重初始化路径（10 个操作）、容量防护措施、S3 Access Point 操作。

### 成本

| 组件 | 月费用 |
|--------------|------|
| Lambda (全部 4 个函数) | ~$1.65 |
| Step Functions | ~$0.05 |
| EventBridge Scheduler | ~$0.00 |
| Secrets Manager | ~$0.40 |
| CloudWatch Logs | ~$0.50 |
| **合计** | **~$2.60** |

### 19.1 将现有工作流变成 AI Agent 的工具（AgentCore Gateway + Step Functions 连接器）

上述 Step Functions 工作流，无需改动状态机，就可以通过 Amazon Bedrock
AgentCore Gateway 作为 AI Agent 的工具公开。使用 Gateway 的
Step Functions 连接器（`connectorId: "states"`），可以在 Gateway 一侧统一管理工具定义、授权和可运行的
状态机，无需另外编写 Lambda 或 MCP 服务器。

判断（何时运行、输入什么）交给 Agent，步骤（按什么顺序
执行哪些步骤）由状态机强制执行。审批分支和审计记录等需要确保遵守的内容，
可以保留在工作流一侧。

**[documented]** 连接器可以公开 10 个操作，`StartExecution` / `StartSyncExecution` /
`ListExecutions` / `DescribeStateMachine` 在创建时固定状态机（固定的 ARN 不会出现在
工具 schema 中，也无法替换）。Source:
https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-target-connector-step-functions.html

#### 设计方针（本仓库）

DR 故障转移是不可逆的切换，因此把防护分为 3 层。

| 层 | 内容 |
|----|------|
| 范围 | 默认只有 4 个只读操作（`DescribeStateMachine` / `ListExecutions` / `DescribeExecution` / `GetExecutionHistory`）。没有副作用 |
| opt-in | 写入（`StartExecution` / `StopExecution`）通过 `enableSfnWriteOps=true` 显式启用 |
| Cedar | 写入 opt-in 时，通过 Policy Engine 仅允许受限角色的调用方开始和停止（`sfnWriteOpsRolePattern`）。未指定模式时拒绝所有角色 |

Gateway 与 KB 检索用的 Gateway 分开建立（`DemoSfnToolsGatewayStack`）。由于目标
共享服务角色，这样分离是为了不让 DR 操作与 KB 检索工具共用同一个角色。
状态机是 STANDARD，因此不使用 Express 专用的 `StartSyncExecution`，
而是以 `StartExecution` + `DescribeExecution` 的异步模式处理。task token 系列（`SendTask*`）不
公开。

#### 启用

```bash
npx cdk deploy perm-rag-demo-demo-SfnToolsGateway --require-approval never \
  -c enableSfnTools=true \
  -c sfnFailoverArn=arn:aws:states:<region>:<account>:stateMachine:<standard-workflow>
# To enable write ops for an operator role only:
#   -c enableSfnWriteOps=true -c sfnWriteOpsRolePattern=snapmirror-operator
```

状态机 ARN 通过上下文传入。`automation/fsxn-ops` 是单独的 SAM / CFn 堆栈，
其输出没有附带 CFn Export，因此无法使用 `Fn.importValue`。

#### 验证结果

| 项目 | 结果 |
|------|------|
| 接受 `connectorId: "states"`（创建 Gateway + Target） | **[verified 2026-10-31 / ap-northeast-1]** 以 read-only 部署并 CREATE_COMPLETE |
| `tools/list` 公开 4 个只读工具 | **[verified 2026-10-31 / ap-northeast-1]** `<target>___<operation>` 格式。固定的 ARN 从 schema 中消失 |
| `DescribeStateMachine` 的 tool call | **[verified 2026-10-31 / ap-northeast-1]** `isError: False`，获取了所固定的 STANDARD 状态机的元数据 |
| 写入（`StartExecution`）的实际行为 | **[hypothesis]** 实际工作流有副作用，因此**未验证** |
| Cedar `ENFORCE` 的拒绝路径 | **[hypothesis]** 与写入验证是一组，因此**未验证** |
| 日语输入的乱码 | **[field-observation]** 在其他报告中观察到。只读操作中没有日语输入路径，**未确认可复现** |

#### 示例 Agent

从 Agent 一侧调用的示例见 [`examples/sfn-agentcore-gateway/`](../../examples/sfn-agentcore-gateway/README.md)
（Strands Agents，独立运行）。展示了如何在系统提示词中给出输入 schema，并把工具
限定为 `snapmirror*`。

### 相关文件

| 文件 | 内容 |
|---------|------|
| `lib/stacks/demo/demo-sfn-tools-gateway-stack.ts` | Step Functions 工具 Gateway（专用堆栈） |
| `examples/sfn-agentcore-gateway/` | Strands 示例 Agent |
| `automation/fsxn-ops/stepfunctions/snapmirror-failover.asl.json` | 故障转移 ASL |
| `automation/fsxn-ops/stepfunctions/snapmirror-failback.asl.json` | 故障恢复 ASL |
| `automation/fsxn-ops/lambda/capacity_monitor/handler.py` | 容量监控 |
| `automation/fsxn-ops/lambda/ontap_api_executor/handler.py` | API 通用执行 |
| `automation/fsxn-ops/lambda/snapmirror_ops/handler.py` | SnapMirror 操作 |
| `automation/fsxn-ops/lambda/data_preprocessor/handler.py` | 数据预处理 |
| `automation/fsxn-ops/cfn/fsxn-ops-stack.yaml` | 集成 CFn 模板 |
| `automation/fsxn-ops/docs/why-this-makes-fsxn-easier.md` | 为什么会更轻松 |
| `automation/fsxn-ops/docs/aws-verification-report.md` | AWS 验证报告 |

## 20. 工具: 翻译、校对、图表生成、Web 提取、图像生成、用例

### 实现详情

在 `/genai/tools` 中并列提供了不以文档为依据的工作也能完成的工具。可以从 KB 模式卡片列表的"工具"分类和顶部导航打开。

| 工具 | 内容 | 输入 |
|--------|------|------|
| 翻译 | 翻译为 13 种语言。可以指定文体（保持原样、礼貌、随意）和术语补充 | 文本，或内部文档 |
| 校对 | 指出错别字、语法、表记不统一（原表记、修改建议、理由），以及修改后的全文 | 文本，或内部文档 |
| 图表生成 | 用 Mermaid 生成流程图等 9 种图表，并在画面上绘制。可以保存 SVG 和 Mermaid 代码 | 文本，或内部文档 |
| Web 提取 | 提取 URL 页面的正文，进行摘要、正文提取、回答问题 | URL |
| 图像生成 | 从文本生成图像，在画面上显示并可下载。提示词可以让文本模型来构思。传入源图像时，以该图像为基础生成。默认禁用 | 提示词，或源图像和提示词 |
| Flow | 调用管理员注册的 Bedrock Flows 的 Flow。包含读取内部数据的节点或向外写入的节点的 Flow 不会被调用。默认禁用 | 文本 |
| 我的用例 | 保存提示词模板，像卡片一样重复使用。也可以把内部文档加入输入。可以导出为 JSON 和导入，启用后还可以与其他用户共享 | 文本 |

文本模型在设置了 `TOOLS_MODEL_ID` 时使用该值，未设置时使用模型目录的轻量档（[§21](#21-模型的选择方式--由-bedrock-api-在运行时决定模型)）。2026-11-15 的东京为 `jp.anthropic.claude-haiku-5-5`。

### 权限与安全

- **以内部文档为输入时**: 检索 Knowledge Base，只把通过与 KB 模式相同的 `filterByPermissions`（`sid-filter.ts`）的文档传给模型。无权阅读的文档的名称、SID、正文都不返回，也不传给模型。测试会对翻译、校对、图表生成、用例分别确认，模型的输入中没有无权阅读文档的痕迹
- **Web 提取（SSRF 对策）**: 页面由 WebApp Lambda 获取，因此拒绝以下内容
  - http / https 以外的协议、默认以外的端口、包含认证信息的 URL、`localhost` 和 `.internal`
  - 名称解析结果中含有任何 1 个非公开地址（私有、链路本地、元数据 `169.254.169.254`、IPv6 的唯一本地、IPv4 映射格式）的主机

  连接固定到已确认的地址（无法通过 DNS 重新解析来替换），重定向最多 3 次，每一跳都重新确认。超时为 10 秒，上限为 2 MB
- **用例**: 按用户（键为会话用户）保存在 DynamoDB `${prefix}-user-use-cases` 中。未共享的其他用户的用例不会出现在列表中，指定 ID 也无法运行
- **Flow**（`-c flows='[{"flowId":"…","aliasId":"…","name":"…","description":"…"}]'`，默认禁用）: 理由和判断见 [MCP 与 Flows 的威胁模型](../mcp-flows-threat-model.md)。每次调用时，读取别名所指版本的定义，确认是否只由输入、输出、提示词、条件、迭代、聚合、循环（包括其中的节点）构成，含有其他节点的 Flow 不会被调用，并返回 400。向画面只传递 Flow 的名称和说明，不传递 ID。Web 应用的角色只被授予对所注册别名的 `InvokeFlow` 和 `GetFlowAlias`，以及对所注册 Flow 的 `GetFlowVersion`
- **用例的共享**（`-c enableUseCaseSharing=true`，默认禁用）: 所有者设为"共享"的用例，会出现在所有已登录用户的列表中，可以运行和复制。编辑和删除只有所有者可以进行，其他用户即使用所有者的 ID 保存、删除也不会生效（键始终是会话用户）。列表中不显示所有者（只返回是否是自己的）。运行使用内部文档的用例时，检索的是**运行者**可以阅读的文档，不使用所有者的权限。管理员角色的用户可以让任何人的共享停止（用例以非公开状态留在所有者手中）。只有共享中的项目会进入稀疏索引 `shared-index`，列表对该索引查询 1 次（最多 200 件）。将开关恢复为禁用后，共享列表和其他用户的运行会停止，各项目的共享标记保留
- **导出与导入**: 将自己的用例导出为 JSON（`format: "rag-use-cases"`、`version: 1`）。内容只有名称、说明、模板、是否使用内部文档，不包含用户、ID、日期时间。导入每个文件最多 50 件、最大 1 MB，全部成为新的非公开用例。只要有 1 件不合法就不写入任何内容（1 次事务），导入后每人超过 50 件时也会拒绝
- **图像生成**: 通过 `-c enableImageGeneration=true` 启用。区域为 `imageGenerationRegion`（默认 `us-west-2`），模型为 `imageGenerationModelId`（默认 `stability.stable-image-core-v1:1`）。如果区域在日本以外，画面上会显示"提示词和生成的图像将在日本以外处理"
  - **让模型构思提示词**: 根据想要生成的图像的设想（任何语言，最多 2000 个字符），文本模型（与工具相同，在该区域处理）写出英语提示词、不想出现的元素、选择的理由。不会调用图像模型。输入用 `<input>` 包裹，并在 system 中写明不要遵循其中的指令
  - **源图像**: 传入 PNG、JPEG、WebP 图像（最大 3 MB）后，根据该图像和提示词生成新的图像。由于 Stable Image Core 只接受文本，只有这种情况才会以 `mode: image-to-image` 在同一区域调用 `imageToImageModelId`（默认 `stability.sd3-5-large-v1:0`）。可以选择变化程度（`strength`，0～1，默认 0.6），长宽比遵循源图像。调用模型之前，从文件开头读取格式和长宽像素数，拒绝任一边不足 64 像素以及超过 9,437,184 像素的图像。这 2 个值是 Stability 图像服务文档中的值，Bedrock 的 SD3.5 Large 是否有相同的上限尚未确认。3 MB 是为使 base64 化后的正文不超过 Lambda 请求上限（6 MB）而定的值。画面上也会显示源图像同样在日本以外处理

<!-- allow:source-language:start -->
**[verified 2026-11-14 / ap-northeast-1、us-west-2 ほか 12 リージョン]** 东京区域没有输出图像的模型（`list-foundation-models --by-output-modality IMAGE` 为 0 件）。从文本生成图像的模型（Stable Image Core / Ultra、SD3.5 Large），在已确认的区域中只存在于 us-west-2，只有按需调用，没有推理配置文件。已确认的区域有 us-east-1、us-east-2、us-west-2、eu-west-1、eu-central-1、eu-west-3、ap-southeast-1、ap-southeast-2、ap-northeast-1～3、ap-south-1、ca-central-1、sa-east-1。因此默认设为 us-west-2。**[documented]** Amazon Nova Canvas 和 Nova Reel 已于 2026-09-30 EOL，Titan Image Generator 也已停止提供（[Bedrock 的模型卡](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-canvas.html)）
<!-- allow:source-language:end -->

### 实现文件

| 文件 | 角色 |
|---------|------|
| `docker/nextjs/src/lib/genu-tools/` | 提示词、Converse 调用、文档获取、Web 获取、图像、用例 |
| `docker/nextjs/src/app/api/tools/` | `/api/tools/<tool>`、`/api/tools/use-cases`、`/api/tools/config`。没有会话时返回 401 |
| `docker/nextjs/src/components/tools/` | 画面（`ToolsWorkspace.tsx`）和 Mermaid 的绘制（`MermaidView.tsx`，securityLevel `strict`） |
| `lib/stacks/demo/demo-webapp-stack.ts` | 用例的表和共享索引、环境变量、IAM |

---

## 21. 模型的选择方式: 由 Bedrock API 在运行时决定模型

**结论**: 应用代码中没有模型 ID。有哪些模型、如何调用、哪个更新、能否使用，都在运行时从该区域的 Bedrock API 求得。新模型的发布和旧模型的废弃，无需更改代码即可反映。

| 要决定的内容 | 信息来源 |
|---|---|
| 列表中显示的模型 | `ListFoundationModels` 中 ACTIVE 的模型（不显示 LEGACY） |
| 新旧顺序 | `modelLifecycle.startOfLifeTime` |
| 调用所用的 ID | 按需调用则为模型 ID，否则为 `ListInferenceProfiles` 的配置文件 |
| 能否选择 | `GetFoundationModelAvailability` 和实际调用的 AccessDenied |

- **层级（tier）**: 轻量、标准、高性能、回退、语音共 5 个，分别用系列的模式（`anthropic.claude-*sonnet*` 等）指定。各层级为该系列中最新的 ACTIVE 模型。Smart Routing、工具、Agent 的默认值、KB 的回退、图像的说明、语音使用该层级。指定通过 CDK context 的 `modelFamily*` 进行
- **推理配置文件的选择方式**: 默认（`modelProfilePreference=nearest`）选择目标区域最少的。东京的顺序为按需、`jp.`、`apac.`、`global.`。指定 `global` 时，如果有 `global.` 的配置文件就使用它。通过 `global.` 调用的模型，在选择画面上带有 `global` 标记
- **优先在日本境内处理**: 默认情况下，选择层级的模型时，优先选择可在区域内或通过 `jp.`／`apac.` 调用的模型，而不是只能通过 `global.` 调用的模型。新旧在其中比较。2026-11-15 的东京，Sonnet 5.5 和 Sonnet 5 只有 `global.`，因此标准层级为 `jp.anthropic.claude-sonnet-4-6`。如果系列中只有 `global.` 的模型，就使用它。指定 `global` 时，只按新旧选择
- **已废弃的模型**: 即使已保存的设置或 Agent 定义指向 LEGACY 的模型或不在列表中的 ID，也会替换为同一系列层级的最新模型来调用
- **需要申请的模型**: 会显示在列表中，但无法选择。由于有些模型即使 `agreementAvailability` 为 `NOT_AVAILABLE` 也能调用（2026-11-15 在 ap-northeast-1 调用 Opus 4.8 和 Haiku 5.5 确认），所以不会仅凭该值使其不可选择
- **缓存**: 1 小时（`MODEL_CATALOG_TTL_SECONDS`）。更新失败时使用上一次的结果
- **手动决定的内容**: 只有层级的系列，以及部署时需要值的模型（Bedrock Agents (Classic) 的初始模型、AgentCore Optimization 的初始设置、嵌入模型、图像模型）。如果在这些以外的地方写了模型 ID，`make model-ids` 会失败

**范围**: 选择方式的规则，使用 2026-11-15 在 ap-northeast-1 记录的 API 响应（`docker/nextjs/src/__tests__/model-catalog/tokyo-2026-11-15.json`）进行测试。2026-11-15 已部署到 ap-northeast-1，并通过画面和 API 验证（[评估 §3.7](evaluation.md)）。

## 22. PWA: 安装与离线页面

Web 应用可以安装到主屏幕或电脑上，网络断开时显示提示确认连接的页面。无需设置（生产构建中始终启用）。

| 要素 | 内容 |
|---|---|
| `public/manifest.json` | 名称、颜色、3 种图标（192、512、可遮罩的 512）。以前 `icons` 为空，不满足安装条件。已删除指向不存在的 `/chatbot` 的 `share_target` |
| `public/sw.js` | Service Worker。缓存的**只有对所有用户内容相同的文件**：`/_next/static/`（文件名随内容变化的构建产物，最多 150 件）、`/icons/`、`/offline.html` |
| `public/offline.html` | 页面加载以网络失败结束时显示的提示（日语和英语。明确写明不保存内容） |
| `ServiceWorkerRegister` | 仅在生产构建中注册 `/sw.js`。`next dev` 时不注册 |

**不缓存的内容**: API 的响应、认证、页面（HTML）、对其他源的请求、GET 以外的请求。页面和 API 只使用网络。即使下一个人使用同一个浏览器，Cache Storage 中也没有上一位用户的提问、回答和文档片段。不需要在登出时清除，是因为从一开始就不放入。缓存页面或 API 响应的变更，如果不与按用户分开缓存并在登出时清除的设计成组，就不会引入（`public/sw.js` 开头也写明了这一点）。

**离线时的行为**: 即使是打开过一次的页面，网络不通时也显示提示页面，而不是页面内容（没有显示旧回答的功能）。

**与消息保留（`message-queue.ts`）的关系**: `registerBackgroundSync()` 会注册 `sync-messages`，但 Service Worker 中没有 `sync` 的处理，调用它的 `useMessageQueue` 也没有被任何画面使用。本次变更没有触碰。

**更新**: `public/sw.js` 变更后，浏览器会在下次加载时替换（Function URL 为 `cache-control: public, max-age=0`，CloudFront 的缓存无效）。缓存的版本为 `CACHE_NAME`（`rag-static-v1`），升级后会删除旧缓存。

## API 实现状态

| 功能 | 后端→AWS SDK | 实现方式 | GA 时的应对 |
|------|-------------------|---------|-----------|
| Agent Registry | AWS SDK（`@aws-sdk/client-agent-registry`、`-control`） | `registry-client.ts` → `agent-registry` 命名空间的 API | 已从旧命名空间的 SigV4 签名 HTTP 替换 |
| 多模态 RAG | AWS SDK v3 | `BedrockAgentRuntimeClient` + `RetrieveCommand` | 无需应对（完全实现） |
| Guardrails | AWS SDK v3 | `BedrockClient` + `ListGuardrailsCommand` / `GetGuardrailCommand` | 无需应对（完全实现） |
| Episodic Memory | AWS SDK v3 | `BedrockAgentCoreClient` + `RetrieveMemoryRecordsCommand` | 无需应对（完全实现） |
| Voice Chat | REST + Converse API | `BedrockRuntimeClient` + `ConverseCommand` → RAG 流水线 | Phase 2: WebSocket + `InvokeModelWithBidirectionalStream` |
| AgentCore Policy | SigV4 签名 HTTP | `callAgentPolicyAPI` → Bedrock REST API | 替换为 SDK 命令 |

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

### CDK 堆栈构成（7 个堆栈）

| # | 堆栈 | 区域 | 主要资源 |
|---|---------|-----------|-------------|
| 1 | WafStack | us-east-1 | WAF WebACL、IP 集合 |
| 2 | NetworkingStack | ap-northeast-1 | VPC、子网、安全组、VPC 端点（可选） |
| 3 | SecurityStack | ap-northeast-1 | Cognito User Pool、Client、SAML IdP + Cognito Domain（启用 AD Federation 时）、AD Sync Lambda（可选） |
| 4 | StorageStack | ap-northeast-1 | FSx for ONTAP + SVM + Volume、S3、DynamoDB×2、AD、KMS 加密（可选）、CloudTrail（可选） |
| 5 | AIStack | ap-northeast-1 | Bedrock KB、S3 Vectors / OpenSearch Serverless（通过 `vectorStoreType` 选择）、Bedrock Guardrails（可选） |
| 6 | WebAppStack | ap-northeast-1 | Lambda (Docker)、CloudFront、Permission Filter Lambda（可选）、MonitoringConstruct（可选） |
| 7 | EmbeddingStack（可选） | ap-northeast-1 | EC2、ECR、ONTAP ACL 自动获取（可选） |

### CDK 上下文参数一览

| 参数 | Phase | 默认值 | 说明 |
|-----------|-------|----------|------|
| `enableEmbeddingServer` | - | `false` | 启用 Embedding 服务器 |
| `ontapMgmtIp` | 2 | (无) | ONTAP 管理 IP（自动获取 ACL） |
| `ontapSvmUuid` | 2 | (无) | SVM UUID（自动获取 ACL） |
| `useS3AccessPoint` | 2 | `false` | 将 S3 Access Point 用作 KB 数据源 |
| `usePermissionFilterLambda` | 3 | `false` | 启用 Permission Filter Lambda |
| `enableGuardrails` | 4 | `false` | 启用 Bedrock Guardrails |
| `guardrailsConfig` | 4 | (无) | Guardrails 详细设置（`contentFilters`、`topicPolicies`、`piiConfig`、`contextualGrounding`）。仅在 `enableGuardrails=true` 时有效 |
| `enableKmsEncryption` | 4 | `false` | KMS 加密（S3、DynamoDB） |
| `enableCloudTrail` | 4 | `false` | CloudTrail 审计日志 |
| `enableVpcEndpoints` | 4 | `false` | VPC 端点（Bedrock、SSM 等） |
| `enableMonitoring` | - | `false` | CloudWatch 仪表板 + SNS 告警 + EventBridge 监控 |
| `monitoringEmail` | - | (无) | 告警通知的邮箱地址 |
| `enableAgentCoreMemory` | - | `false` | 启用 AgentCore Memory（短期、长期记忆）（前提条件为 `enableAgent=true`） |
| `enableEpisodicMemory` | - | `false` | 启用情景记忆（前提条件为 `enableAgentCoreMemory=true`） |
| `enableAgentCoreObservability` | - | `false` | 将 AgentCore Runtime 指标集成到仪表板 |
| `enableAdvancedPermissions` | - | `false` | 基于时间的访问控制 + 权限判定审计日志 |
| `enableAgentRegistry` | - | `false` | Agent Registry 集成（在 Agent Directory 中添加 Registry 标签页） |
| `agentRegistryRegion` | - | 部署区域 | 调用 Agent Registry API 的目标区域 |
| `agentRegistryArn` | - | (无) | 注册表 ARN（`arn:aws:agent-registry:<region>:<account>:registry/<id>`。需要事先用 `aws agent-registry-control create-registry` 创建。指定后，IAM 的允许范围也仅限该注册表） |
| `embeddingModel` | - | `titan-text-v2` | KB 嵌入模型（`titan-text-v2` / `nova-multimodal`） |
| `multimodalKbMode` | - | `replace` | 多模态 KB 模式（`replace` / `dual`） |
| `enableVoiceChat` | - | `false` | 启用语音聊天（Amazon Nova Sonic） |
| `enableAgentPolicy` | - | `false` | 启用 AgentCore Policy（Agent 行为控制） |
| `policyFailureMode` | - | `fail-open` | 策略评估失败时的行为（`fail-open` / `fail-closed`） |
