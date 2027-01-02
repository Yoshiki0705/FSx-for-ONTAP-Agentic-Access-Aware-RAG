# Permission-Aware RAG System — Implementation Overview

**🌐 Language:** [日本語](../implementation-overview.md) | **English** | [한국어](../ko/implementation-overview.md) | [简体中文](../zh-CN/implementation-overview.md) | [繁體中文](../zh-TW/implementation-overview.md) | [Français](../fr/implementation-overview.md) | [Deutsch](../de/implementation-overview.md) | [Español](../es/implementation-overview.md)

**Created**: 2026-03-25  
**Version**: 4.0.0

---

## Overview

This system is a RAG (Retrieval-Augmented Generation) chatbot system that combines Amazon FSx for NetApp ONTAP with Amazon Bedrock, providing file access permission (SID)-based filtering. It manages NTFS ACL information per user as metadata and filters search results in real time, enabling secure document retrieval and AI-powered answer generation.

All infrastructure is defined using AWS CDK (TypeScript) and can be deployed at once with `npx cdk deploy --all`.

---

## 1. Chatbot Application — Next.js RAG Chatbot on AWS Lambda

### Implementation Details

A RAG chatbot application built with Next.js 15 (App Router) is executed serverlessly via AWS Lambda Web Adapter.

### Architecture

```
Browser → CloudFront → Lambda Function URL → Lambda Web Adapter → Next.js (standalone)
```

### Technology Stack

| Layer | Technology |
|-------|-----------|
| Framework | Next.js 15 (App Router, standalone output) |
| UI | React 18 + Tailwind CSS |
| Authentication | Amazon Cognito (JWT) |
| AI/RAG | Amazon Bedrock Knowledge Base Retrieve API + Converse API |
| Runtime | Lambda Web Adapter (Rust) + Docker Container |
| CDN | Amazon CloudFront |

### Key Features

- **RAG Search**: Performs vector search via Bedrock Knowledge Base and generates answers referencing relevant documents
- **SID Filtering**: Filters search results based on user SID information (detailed in Section 7)
- **KB/Agent Mode Toggle**: Switch between KB mode (document search) and Agent mode (multi-step reasoning) via header toggle
- **Card-Based Task-Oriented UI**: Before starting a chat, KB mode displays purpose-specific cards (document search, summary creation, quiz generation, etc.) and Agent mode displays workflow cards (financial analysis, project management, etc.) in a grid layout. Supports favorites management and category filtering
- **Agent Mode (AgentCore Runtime)**: Strands Agents on Amazon Bedrock AgentCore Runtime read documents only through a permission-aware search tool behind AgentCore Gateway, giving multi-step reasoning with SID filtering (see section 8)
- **Multi-Language Support**: 8 languages — Japanese, English, Korean, Chinese (Simplified/Traditional), French, German, and Spanish
- **Citation Display**: Shows source information of documents used as the basis for answers
- **Cognito Authentication**: Sign-in/sign-out and session management

### CDK Stack

`DemoWebAppStack` (`lib/stacks/demo/demo-webapp-stack.ts`) creates the following:
- Lambda DockerImageFunction (ECR image, 1024MB memory, 30-second timeout)
- Lambda Function URL (IAM authentication)
- CloudFront Distribution (OAC + Geo restriction + WAF integration)
- S3 bucket for CloudFront access logs

---

## 2. AWS WAF — Protection via IP and Geo Information

### Implementation Details

A WAFv2 WebACL for CloudFront is deployed in `us-east-1`, protecting the application with multiple security rules.

### WAF Rule Configuration (by Priority)

| Priority | Rule Name | Type | Description |
|----------|-----------|------|-------------|
| 100 | RateLimit | Custom | Blocks when exceeding 3,000 requests per IP in 5 minutes |
| 200 | AWSIPReputationList | AWS Managed | Blocks malicious IPs from botnets, DDoS sources, etc. |
| 300 | AWSCommonRuleSet | AWS Managed | OWASP Top 10 compliant (XSS, LFI, RFI, etc.). Some rules excluded for RAG compatibility |
| 400 | AWSKnownBadInputs | AWS Managed | Blocks requests exploiting known vulnerabilities such as Log4j |
| 500 | AWSSQLiRuleSet | AWS Managed | Detects and blocks SQL injection attack patterns |
| 600 | IPAllowList | Custom (optional) | Active only when `allowedIps` is configured. Blocks IPs not on the list |

### Geo Restriction

Geographic access restrictions are applied at the CloudFront level (default: Japan only).

### CDK Stack

`DemoWafStack` (`lib/stacks/demo/demo-waf-stack.ts`) creates the following:
- WAFv2 WebACL (CLOUDFRONT scope, `us-east-1`)
- IP Set (when `allowedIps` is configured)

### Configuration

Controlled via `cdk.context.json`:
```json
{
  "allowedIps": ["203.0.113.0/24"],
  "allowedCountries": ["JP", "US"]
}
```

---

## 3. IAM Authentication — Lambda Function URL IAM Auth + CloudFront OAC

### Implementation Details

IAM authentication (`AWS_IAM`) is configured on the Lambda Function URL, and CloudFront Origin Access Control (OAC) provides origin access control via SigV4 signing.

### Authentication Flow

```
Browser
  │
  ▼
CloudFront (OAC: Automatically adds SigV4 signature)
  │
  ▼
Lambda Function URL (AuthType: AWS_IAM)
  │ → Validates SigV4 signature
  │ → Allows only requests from CloudFront
  ▼
Next.js Application
  │
  ▼
Cognito JWT Validation (Application-level authentication)
```

### Security Layers

| Layer | Technology | Purpose |
|-------|-----------|---------|
| L1: Network | CloudFront Geo Restriction | Geographic access restriction |
| L2: WAF | AWS WAF | Attack pattern detection and blocking |
| L3: Origin Auth | OAC (SigV4) | Prevents direct access bypassing CloudFront |
| L4: API Auth | Lambda Function URL IAM Auth | Access control via IAM authentication |
| L5: User Auth | Cognito JWT / SAML / OIDC | User-level authentication and authorization |
| L6: Data Authz | SID / UID+GID Filtering | Document-level access control |

### Authentication Modes

The system provides three authentication modes, activated by configuration:

| Mode | Activation Condition | User Creation | Permission Mapping |
|------|---------------------|---------------|-------------------|
| Email/Password | Default | Admin creates manually | Manual SID registration |
| SAML AD Federation | `enableAdFederation=true` | Auto on first sign-in | AD Sync Lambda (auto SID retrieval) |
| OIDC/LDAP Federation | `oidcProviderConfig` specified | Auto on first sign-in | Identity Sync Lambda (auto SID/UID/GID retrieval) |

AD Federation and OIDC/LDAP Federation modes achieve "Zero-Touch User Provisioning" — existing file server permissions are automatically mapped to RAG system users.

> For details on authentication mode selection, SID/UID/GID auto-registration, and AD/OIDC/LDAP integration settings, see the [Authentication & User Management Guide](../en/auth-and-user-management.md).

### CDK Implementation

Within `DemoWebAppStack`:
- Creates Function URL with `lambda.FunctionUrlAuthType.AWS_IAM`
- Creates OAC with `cloudfront.CfnOriginAccessControl` (`signingBehavior: 'always'`)
- Associates OAC with Distribution using L1 escape hatch

### Post-Deployment Notes

The IAM authentication + OAC configuration above is recommended for production use. However, if compatibility issues with POST requests (chat, etc.) occur in verification environments, the following two manual adjustments may be required.

- Change Lambda Function URL AuthType to `NONE`
- Remove CloudFront OAC association

---

## 4. Vector Database — S3 Vectors / Amazon OpenSearch Serverless

### Implementation Details

The vector database used for RAG search can be selected from the following two options via the CDK context parameter `vectorStoreType`.

- **S3 Vectors** (default): Low cost, sub-second latency. Used directly as a vector store for Bedrock KB
- **Amazon OpenSearch Serverless (AOSS)**: High performance (~10ms), high cost (~$700/month)

### Design Decision

Reasons for choosing S3 Vectors as the default:
- Cost is a few dollars per month (small scale), significantly lower compared to ~$700/month for OpenSearch Serverless
- Natively supported as a vector store for Bedrock KB
- Supports metadata filtering (`$eq`, `$in`, `$and`, `$or`)
- One-click export from S3 Vectors to AOSS is available when high performance is needed

Comparison when choosing AOSS:

| Aspect | S3 Vectors | AOSS | Aurora Serverless v2 (pgvector) |
|--------|-----------|------|------|
| Bedrock KB Integration | Native support | Native support | Custom integration required |
| Cost | A few dollars/month (pay-per-use) | ~$700/month (2 OCU minimum) | Depends on instance cost |
| Latency | Sub-second to 100ms | ~10ms | ~10ms |
| Metadata Search | Filtering operators supported | Stored in text fields | Flexible search via SQL queries |
| Operational Overhead | Serverless (auto-scaling) | Capacity management required |
| Cost | Pay-per-use based on search volume | Minimum ACU charges apply |
| Metadata Search | Stored in text fields | Flexible search via SQL queries |

### Vector Store Configuration

S3 Vectors configuration (default):
- S3 Vectors vector bucket + vector index (1024 dimensions, cosine)
- Created via custom resource Lambda (not supported by CloudFormation)

AOSS configuration (`vectorStoreType=opensearch-serverless`):

| Resource | Description |
|----------|-------------|
| Collection | `VECTORSEARCH` type, encryption policy (AWS-owned key) |
| Network Policy | Public access (for access from Bedrock KB API) |
| Data Access Policy | KB IAM role + Index creation Lambda + Embedding EC2 role |
| Index | `bedrock-knowledge-base-default-index` (knn_vector 1024 dimensions, HNSW/faiss/l2) |

### Index Mapping

```json
{
  "bedrock-knowledge-base-default-vector": { "type": "knn_vector", "dimension": 1024 },
  "AMAZON_BEDROCK_TEXT_CHUNK": { "type": "text" },
  "AMAZON_BEDROCK_METADATA": { "type": "text", "index": false }
}
```

### CDK Stack

`DemoAIStack` (`lib/stacks/demo/demo-ai-stack.ts`) creates the following:
- `vectorStoreType=s3vectors`: S3 Vectors vector bucket + index (custom resource Lambda)
- `vectorStoreType=opensearch-serverless`: OpenSearch Serverless collection + security policies (encryption, network, data access)
- Custom resource Lambda for automatic index creation
- Bedrock Knowledge Base + S3 data source

---

## 5. Embedding Server — FSx for ONTAP CIFS Mount + Vector DB Write

### Implementation Details

On an EC2 instance with an Amazon FSx for NetApp ONTAP volume mounted via CIFS/SMB, a Docker container reads documents, vectorizes them, and indexes them into OpenSearch Serverless (AOSS). Not used in S3 Vectors configuration (AOSS configuration only).

### Data Ingestion Path Overview

| Path | Method | CDK Activation | Status |
|------|--------|---------------|--------|
| Option A (default) | S3 bucket → Bedrock KB S3 data source | Always enabled | ✅ |
| Option B (optional) | Embedding server (CIFS mount) → Direct vector store write | `-c enableEmbeddingServer=true` | ✅ (AOSS configuration only) |
| Option C (optional) | S3 Access Point → Bedrock KB | Manual setup after deployment | ✅ SnapMirror supported. Cannot be attached to a FlexCache Cache volume (the Amazon FSx API refuses by volume type; an ONTAP version does not change this. [Measurement record](https://github.com/Yoshiki0705/FSx-for-ONTAP-Lakehouse-Integrations/blob/main/integrations/snapmirror-flexcache-multicloud/docs/BACKLOG.md)) |

> **About S3 Access Point**: StorageStack automatically creates an S3 Access Point for the FSx for ONTAP volume. Depending on the volume's security style (NTFS/UNIX) and AD join status, an S3 AP with either WINDOWS or UNIX user type is created. This can be explicitly controlled via CDK context parameters `volumeSecurityStyle`, `s3apUserType`, `s3apUserName`.

#### S3 Access Point User Type Design

| Pattern | User Type | User Source | Volume Style | Condition |
|---------|-----------|-------------|--------------|----------|
| A | WINDOWS | Existing AD user (Admin) | NTFS/UNIX | AD-joined SVM (recommended: NTFS environments) |
| B | WINDOWS | New dedicated AD user | NTFS/UNIX | AD-joined SVM + least privilege |
| C | UNIX | Existing UNIX user (root) | UNIX | Non-AD-joined (recommended: UNIX environments) |
| D | UNIX | New dedicated UNIX user | UNIX | Non-AD-joined + least privilege |

SID filtering operates with the same logic (`.metadata.json` metadata-based) across all patterns and does not depend on the volume security style or S3 AP user type.

### Architecture

```
┌──────────────────┐     CIFS/SMB      ┌──────────────────┐
│ FSx for ONTAP        │◀──────────────────│ Embedding EC2    │
│ (SVM + Volume)   │    Mount          │ (m5.large)       │
│ /data            │                   │                  │
└──────────────────┘                   │ Docker Container │
                                       │ ┌──────────────┐ │
                                       │ │ embed-app    │ │
                                       │ │ 1. Scan      │ │
                                       │ │ 2. Chunk     │ │
                                       │ │ 3. Embedding │ │
                                       │ │ 4. Index     │ │
                                       │ └──────┬───────┘ │
                                       └────────┼─────────┘
                              ┌─────────────────┼─────────────────┐
                              ▼                                   ▼
                    ┌──────────────────┐              ┌──────────────────┐
                    │ Bedrock          │              │ OpenSearch       │
                    │ Titan Embed v2   │              │ Serverless       │
                    └──────────────────┘              └──────────────────┘
```

### Processing Flow

1. Recursively scans CIFS-mounted directories (text files such as `.md`, `.txt`, `.html`)
2. Reads SID information (`allowed_group_sids`) from each document's `.metadata.json`
   - If `.metadata.json` does not exist and `ENV_AUTO_METADATA=true`, automatically retrieves ACLs via the ONTAP REST API (`GET /api/protocols/file-security/permissions/{SVM_UUID}/{PATH}`), extracts SIDs, and auto-generates `.metadata.json`
3. Splits text into 1,000-character chunks (200-character overlap)
4. Generates 1024-dimensional vectors using Amazon Bedrock Titan Embed Text v2
5. Indexes into AOSS (OpenSearch Serverless) in Bedrock KB-compatible format (`AMAZON_BEDROCK_TEXT_CHUNK` + `AMAZON_BEDROCK_METADATA`)
6. Records processed files in `processed.json` (supports incremental processing)

### Execution Modes

| Mode | Description | Configuration |
|------|-------------|---------------|
| Batch Mode | Processes all files once and exits | `ENV_WATCH_MODE=false` (default) |
| Watch Mode | Detects file changes and processes automatically | `ENV_WATCH_MODE=true` |

In watch mode, the `chokidar` library is used to detect file system changes (additions/updates) in real time and automatically perform vectorization and indexing. For scheduled execution, a configuration that periodically starts the batch mode container via EventBridge Scheduler or cron is also possible.

### CDK Stack

`DemoEmbeddingStack` (`lib/stacks/demo/demo-embedding-stack.ts`) creates the following:
- EC2 instance (m5.large, IMDSv2 enforced)
- ECR repository (for Embedding container image)
- IAM role (SSM, FSx, AOSS, Bedrock, ECR, Secrets Manager)
- Security group
- UserData (automatic CIFS mount + Docker auto-start)

### Source Code

```
docker/embed/
├── src/index.ts      # Main processing (Scan → Chunk → Embedding → Index)
├── src/oss-client.ts  # AOSS SigV4 signing client (IMDS authentication support)
├── Dockerfile         # node:22-slim + cifs-utils
├── buildspec.yml      # CodeBuild build definition
└── package.json       # AWS SDK v3, chokidar, dotenv
```

---

## 6. Amazon Titan Text Embeddings — Vectorization Model

### Implementation Details

`amazon.titan-embed-text-v2:0` is used for document vectorization.

### Model Specifications

| Item | Value |
|------|-------|
| Model ID | `amazon.titan-embed-text-v2:0` |
| Vector Dimensions | 1024 |
| Max Input Length | 8,000 characters |
| Normalization | Enabled (`normalize: true`) |

### Usage

| Component | Purpose |
|-----------|---------|
| Bedrock Knowledge Base | Vectorization during document ingestion from S3 data source |
| Embedding Server | Vectorization of CIFS-mounted documents (`docker/embed/src/index.ts`) |

### Embedding Invocation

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

### CDK Configuration

Knowledge Base configuration in `DemoAIStack`:
```typescript
embeddingModelArn: `arn:aws:bedrock:${region}::foundation-model/amazon.titan-embed-text-v2:0`
```

---

## 7. SID Metadata + Permission Filtering

### Implementation Details

When vectorizing documents, SID (Security Identifier) information based on the file's NTFS ACL is attached as metadata in `.metadata.json` files. In the chat interface, the logged-in user's SIDs are compared against each document's SIDs, and only documents with matching SIDs are included in the search results.

### What is a SID?

A SID (Security Identifier) is a unique identifier for security principals (users, groups) in Windows/NTFS.

```
S-1-5-21-{DomainID1}-{DomainID2}-{DomainID3}-{RID}
```

| SID | Name | Description |
|-----|------|-------------|
| `S-1-1-0` | Everyone | All users |
| `S-1-5-21-...-512` | Domain Admins | Domain administrators group |
| `S-1-5-21-...-1001` | User | Regular user |

### Metadata File (`.metadata.json`)

A `.metadata.json` file corresponding to each document defines the list of allowed access SIDs.

```json
{
  "metadataAttributes": {
    "allowed_group_sids": ["S-1-5-21-0000000000-0000000000-0000000000-512"],
    "access_level": "confidential"
  }
}
```

### Document-to-SID Mapping

| Directory | Access Level | allowed_group_sids | Admin | Regular User |
|-----------|-------------|-------------------|-------|-------------|
| `public/` | Public | `S-1-1-0` (Everyone) | ✅ Allowed | ✅ Allowed |
| `confidential/` | Confidential | `...-512` (Domain Admins) | ✅ Allowed | ❌ Denied |
| `restricted/` | Restricted | `...-1100` (Engineering) + `...-512` (DA) | ✅ Allowed | ❌ Denied |

### User SID Management

User SID information is managed in the DynamoDB `user-access` table. The application's JWT uses the email address as the `userId`.

```
DynamoDB user-access Table
┌──────────────────────┬──────────────────────┬────────────────────────┐
│ userId (PK)          │ userSID              │ groupSIDs              │
├──────────────────────┼──────────────────────┼────────────────────────┤
│ admin@example.com    │ S-1-5-21-...-500     │ [S-1-5-21-...-512,     │
│                      │ (Administrator)      │  S-1-1-0]              │
├──────────────────────┼──────────────────────┼────────────────────────┤
│ user@example.com     │ S-1-5-21-...-1001    │ [S-1-1-0]              │
│                      │ (Regular User)       │                        │
└──────────────────────┴──────────────────────┴────────────────────────┘
```

### Filtering Processing Flow (Two-Stage Method)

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

Reason for using the Retrieve API: The RetrieveAndGenerate API does not return citation metadata (`allowed_group_sids`), so SID filtering does not work. The Retrieve API correctly returns metadata, so the two-stage method (Retrieve → SID Filter → Converse) is adopted.

### Fail-Closed Fallback

When permission checks fail, access to all documents is denied.

| Situation | Behavior |
|-----------|----------|
| DynamoDB connection error | All documents denied |
| No user SID record | All documents denied |
| No SID info in metadata | Corresponding document denied |
| No SID match | Corresponding document denied |
| SID match found | Corresponding document allowed |

### Query Decomposition (Optional)

With `-c enableQueryDecomposition=true` (off by default), a text model splits a question about several topics into up to 4 search queries before Retrieve. When several topics sit in one question, its embedding is a blend of them, and chunks for some topics may not come back.

- **Flow**: Retrieve for the original question and for each split query (in parallel, at most 5 calls) -> merge by taking one result from each list in turn (the same text of the same document counts once) -> the same SID filter as before on the whole merged pool -> chunk safety check -> reranking (if on). The SID filter runs once after the merge, so the permission decision is the same however many queries the question was split into. The merged pool holds up to 15 chunks while reranking is off, and `rerankCandidates` chunks when it is on
- **Why not Bedrock's own decomposition**: `QUERY_DECOMPOSITION` (`orchestrationConfiguration.queryTransformationConfiguration`) is a RetrieveAndGenerate setting that writes the answer before the SID filter. `AgenticRetrieveStream` belongs to the Managed Knowledge Base, and whether the ACL applies at each of its steps is unchecked (V5 in the [Managed KB migration evaluation](managed-kb-migration-evaluation.md)), so neither is used. Sources: [Bedrock Knowledge Bases query reformulation](https://aws.amazon.com/blogs/machine-learning/amazon-bedrock-knowledge-bases-now-supports-advanced-parsing-chunking-and-query-reformulation-giving-greater-control-of-accuracy-in-rag-based-applications/), [the list of retrieval APIs](https://docs.aws.amazon.com/bedrock/latest/userguide/kb-how-retrieval.html)
- **What the model gets**: only the user's question (wrapped in `<input>`, with the system prompt saying not to follow instructions inside it). No retrieved document is given, so an instruction written in a document cannot change how the question is split. The split queries are used only as Retrieve queries, and whatever they are, every chunk that comes back goes through the SID filter
- **On failure**: on a model error, a 5-second timeout or an unreadable reply, the original question alone is searched (fail-open; it affects relevance only, not permissions). If a split query's Retrieve fails, only that query's results are missing. If the original question's Retrieve fails, the request fails as before
- **When it is not used**: questions under 20 characters, and questions where an image was analyzed (the search query then also holds the image analysis) are not split
- **Cost and time**: per question, one call to the light-tier model and up to 4 more Retrieve calls. The number of split queries and the time are in `metadata.queryDecomposition` of the response and in the `query_decomposition` log (which holds neither the question nor the split queries)

### Reranking After the Filter (Optional)

With `-c enableRerank=true` (off by default), only the chunks that passed the SID filter and the chunk safety check are reordered by relevance with the Bedrock Rerank API, and the top 10 go to the answer model. Knowledge Base Retrieve has its own reranking setting, but Retrieve runs before the SID filter, so reranking there would send chunks the user may not read to the reranking model. The Rerank API is therefore called separately, after the filter.

| Setting | Default | Meaning |
|---|---|---|
| `rerankModelId` | `amazon.rerank-v1:0` | `cohere.rerank-v3-5:0` is also accepted; anything else throws at synth time |
| `rerankCandidates` | `25` | Chunks Retrieve returns while reranking is on (10 to 100); 10 as before while it is off |

When the reranking model fails or times out (3 seconds), the filtered chunks are used in Retrieve's order, top 10 (fail-open). The input is already filtered, so permissions are not affected. Chunks that are not text (images and the like) are not reranked and come after the reranked text.

**[documented]** One call (up to 100 chunks) counts as one search unit ([Bedrock rerank pricing and search units](https://docs.aws.amazon.com/bedrock/latest/userguide/rerank-pricing.html)). The Pricing API prices for ap-northeast-1 (read 2026-11-17) are 0.001 USD per search unit for Amazon Rerank 1.0 and 0.002 USD for Cohere Rerank 3.5 (through AWS Marketplace). One KB-mode question is one search unit. **[verified 2026-11-17 / ap-northeast-1]** Both models answered the Rerank API in Tokyo.

### Implementation Files

| File | Role |
|------|------|
| `docker/nextjs/src/app/api/bedrock/kb/retrieve/route.ts` | KB search API + SID filtering integration (Lambda/inline switching support) |
| `lambda/permissions/metadata-filter-handler.ts` | Metadata-based permission filtering Lambda (enabled with `-c usePermissionFilterLambda=true`) |
| `lambda/permissions/permission-filter-handler.ts` | ACL-based permission filtering Lambda (for future expansion) |
| `lambda/permissions/permission-calculator.ts` | SID/ACL matching logic |
| `demo-data/scripts/setup-user-access.sh` | User SID data registration script |
| `demo-data/documents/**/*.metadata.json` | Document SID metadata |

---

## 8. Agent Mode — Permission-aware Agentic AI on Amazon Bedrock AgentCore

### Implementation Details

Agent-mode agents run on Amazon Bedrock AgentCore Runtime. Agent definitions (name, instruction, model, tools) are stored in DynamoDB, and one generic Runtime receives the definition on every call and builds a Strands Agents agent from it. Document search goes only through the `permission-search` Lambda behind an AgentCore Gateway, so the model sees only documents that passed the same SID filter as KB mode (`docker/nextjs/src/lib/rag-pipeline/sid-filter.ts`).

The default backend is `agentBackend=agentcore`. The previous Amazon Bedrock Agents backend (`CfnAgent` + Action Group) stays available for one release with `-c agentBackend=bedrock-agents` and is removed in the next release.

### Architecture

```
Agent Directory / chat screen
  -> /api/bedrock/* (same response shapes as before; no screen changes)
     create, edit, delete: DynamoDB ${prefix}-agent-definitions (status is always PREPARED)
     run: InvokeAgentRuntime (definition, message, signed-in userId in the payload)
  -> AgentCore Runtime (docker/agentcore-agent, Python / Strands Agents, arm64)
       Strands Agent (model and instruction from the definition)
       +-- search_documents(query, max_results)   <- the only arguments the model sees
            -> SigV4 -> agent-tools Gateway (AWS_IAM, MCP)
            -> permission-search Lambda
                 +-- KB Retrieve (3x max_results)
                 +-- DynamoDB user-access (the user's SIDs)
                 +-- filterByPermissions (sid-filter.ts, same code as KB mode)
                 +-- return allowed documents only
```

Multi-agent (`enableMultiAgent`) uses Strands agents-as-tools. The team's supervisor agent calls each collaborator agent (the default team has retrieval, analysis and output) as a tool. Team definitions are in DynamoDB `${prefix}-agent-teams`.

### CDK Resources (`enableAgent=true`, `agentBackend=agentcore`)

| Resource | Description |
|----------|-------------|
| AgentCore Runtime | CDK builds `docker/agentcore-agent` as an arm64 image and deploys it (`AWS::BedrockAgentCore::Runtime`) |
| agent-tools Gateway | MCP Gateway with AWS_IAM authorization; only the Runtime's execution role can call it. Separate from the `enableAgentCoreGateway` Gateway |
| Gateway Target `permission-search` | Exposes the Lambda below as the `permission_aware_search` tool |
| permission-search Lambda | Node.js 22 / arm64, bundles `sid-filter.ts` with esbuild |
| DynamoDB `agent-definitions` / `agent-teams` | Agent and team definitions. The first deploy registers `rag-default` and `rag-default-team` |
| WebApp Lambda permissions | `bedrock-agentcore:InvokeAgentRuntime` (Runtime ARN and `/runtime-endpoint/*`) and read/write on the definition tables |

### Permission Boundary

- The tool the model sees has only `query` and `max_results`, no `userId`. The web app takes `userId` from the JWT in the session cookie (`session-token`), and the Runtime code adds it to the Gateway call
- A request body `userId` that differs from the session user returns 403; no session returns 401
- A call without `userId`, and a user with no SID record, get no documents (Fail-Closed)
- The Gateway uses AWS_IAM authorization; nothing except the Runtime's execution role can call it

### AWS Documentation Tools (Optional)

With `-c enableAwsDocsTool=true` (off by default; it needs `enableAgent=true` and `agentBackend=agentcore`, and synth throws otherwise), agents can search and read AWS documentation. The reasons for the choice and the comparison with the other options are in [Choosing the first tool to add from an external MCP server](mcp-external-tool-selection.md).

- **How it works**: the open-source AWS Documentation MCP Server (`awslabs.aws-documentation-mcp-server` 1.2.6) runs in its own AgentCore Runtime (MCP protocol) in our own account and is added as the MCP server target `aws-docs` of the `agent-tools` Gateway. The program and its dependencies are version-fixed in `docker/aws-docs-mcp/requirements.txt`. Only the part where the server speaks over standard input and output is replaced, by `serve.py`, which serves it over HTTP the way AgentCore Runtime's MCP convention expects (`0.0.0.0:8000/mcp`); the tools and the domain check are the package's, unchanged
- **Authentication**: the Gateway calls this Runtime with an AWS signature (SigV4, service name `bedrock-agentcore`). The Runtime has no JWT authorizer, and only the Gateway's role can call it. No API key and no "no authorization" connection is used
- **Tools available**: three, `search_documentation`, `read_documentation` and `read_sections`. The tool definitions are given to the Gateway and fixed (`mcpToolSchema`, `docker/aws-docs-mcp/tool-schema.json`), so even though the server has two more (`search_table`, `recommend`), the model does not see them. If the server rewrites a description, the description the model sees does not change
- **What leaves**: the search phrase (up to 200 characters) and a `https://docs.aws.amazon.com/` URL (up to 500 characters). A URL elsewhere is refused by the agent code before the call, and the server's code makes the same check. One question can make at most 6 calls. The tool description tells the model not to put company names, user names or document contents in a search phrase, but that is an instruction, not enforcement; internal information may still end up in a search phrase
- **Relation to internal documents**: it is a different tool from `search_documents` (the SID filter) that finds internal documents, and the AWS documentation tools never receive the results of the internal search. The threat of an instruction written in a retrieved document making the model call another tool (T4) is kept small by the agents' shared rule (text from documents and tools is data, not instructions) and by the limits above, but does not go away
- **Record**: the Runtime's response carries `docsCalls` with only the names of the tools called and the number of characters returned (the web app does not pass it to the screen), and the Runtime log has the number of calls (`docs_calls`). Search phrases and URLs are in neither
- **Giving it to an agent**: only agents whose definition lists `AwsDocumentation` in `tools` can use it. The initial agent (`rag-default`) has it. When an administrator creates an agent it is not added by default; it is chosen from the tool list in the editor (the list shows it only on deployments with this flag). Team collaborators are not given it. Agents without it, and deployments without this flag, are not given the tools. Results are in [evaluation](evaluation.md) 3.18
- **Cost**: the Runtime is charged for the time used (ap-northeast-1, Pricing API on 2026-11-18: 0.0895 USD per vCPU-hour and 0.00945 USD per GB-hour of memory). A Gateway call is 0.000005 USD. Whether anything is charged while idle was not checked

### Card-Based Task-Oriented UI

Mode-specific card grids are displayed before starting a chat. The configuration consists of 8 cards for KB mode + 14 cards for Agent mode (8 research + 6 output), allowing one-click prompt input. Supports favorites management and category filtering.

### Sidebar Layout

AgentModeSidebar uses CollapsiblePanel to make System Settings (region/model selection, etc.) collapsible, with WorkflowSection positioned at the top of the sidebar. System Settings is expanded by default in KB mode, and workflows are expanded by default in Agent mode.

### Dynamic Agent-Card Binding

When a card is clicked, AGENT_CATEGORY_MAP (10 categories: financial, project, hr, search, presentation, approval, minutes, report, contract, onboarding) is referenced to find or dynamically create a corresponding Agent and bind it to the card. Created Agents get the permission-aware search tool (`PermissionAwareSearch`).

### Workflow UI

Preset workflows are placed in AgentModeSidebar:
- Financial Report Analysis
- Project Progress Check
- Cross-Document Search
- HR Policy Review

### Implementation Files

| File | Role |
|------|------|
| `lib/constructs/agentcore-agents-construct.ts` | CDK resources: Runtime, Gateway, definition tables, search Lambda |
| `docker/agentcore-agent/` | The Runtime agent (`app.py` entry point, `agents.py` builder, `gateway_client.py` SigV4 + MCP) |
| `lambda/agent-tools/permission-search/index.ts` | Gateway tool (KB Retrieve + SID filter) |
| `docker/nextjs/src/lib/agent-backend/` | Definition storage, `InvokeAgentRuntime` calls, route branches |
| `docker/nextjs/src/app/api/bedrock/agent/route.ts` | Agent API Route (branches on `agentBackend`) |
| `lib/stacks/demo/demo-ai-stack.ts` | `agentBackend` validation and the legacy `CfnAgent` + Action Group |
| `docker/nextjs/src/app/[locale]/genai/page.tsx` | Agent UI (mode toggle, workflows) |
| `docker/nextjs/src/components/bedrock/AgentModeSidebar.tsx` | Agent sidebar |

---

## 9. Image Analysis RAG — Bedrock Vision API Integration

### Implementation Details

An image upload feature is added to the chat input, using Bedrock Converse API's multimodal capability (Vision API) to analyze images and integrate the results into the KB search context.

### Processing Flow

```
User → Drag & drop image or file picker
  → Validation (format: JPEG/PNG/GIF/WebP, size: ≤3MB)
  → Base64 encoding → API submission
  → Vision API (Claude 3 Haiku) image analysis
  → Analysis result + user query → KB Retrieve API
  → SID filtering → Answer generation
```

### Key Components

| File | Role |
|------|------|
| `docker/nextjs/src/hooks/useImageUpload.ts` | Image validation and Base64 conversion hook |
| `docker/nextjs/src/components/chat/ImageUploadZone.tsx` | Drag & drop area + file picker |
| `docker/nextjs/src/components/chat/ImagePreview.tsx` | Attached image preview + delete button |
| `docker/nextjs/src/components/chat/ImageThumbnail.tsx` | In-message thumbnail (max 200×200px) |
| `docker/nextjs/src/components/chat/ImageModal.tsx` | Full-size image modal |
| `docker/nextjs/src/app/api/bedrock/kb/retrieve/route.ts` | Vision API invocation (30-second timeout, text-only fallback) |

### Error Handling

- Unsupported format → Error message display (i18n supported)
- Exceeds 5MB → Error message display
- Vision API failure → Falls back to text-only query (does not interrupt user experience)
- Vision API 15-second timeout → Aborted via AbortController, falls back

### Current Image Data Lifecycle

In the current implementation, image data follows a completely stateless flow where nothing is persistently stored.

```
Browser (FileReader → Base64 → useState)
  → Included in API request JSON body via POST
  → Lambda (Buffer.from → Send to Bedrock Converse API → Get text result)
  → After response is returned, image data is discarded by GC
```

- No image storage in S3, DynamoDB, or any other service
- Image data exists only in Lambda memory during request processing
- Bedrock does not use it for training either
- Image data is not stored in chat history (text messages only)
- After page reload, "which image was asked about" cannot be restored

### Future Considerations — Image Data Persistence and AgentCore Memory Integration

#### Background

The current stateless design is appropriate from privacy and cost perspectives, but since images are not retained in chat history, context continuation like "about the image I uploaded last time" is not possible. Future consideration of image persistence and conversation context integration is planned.

#### Approach Comparison

| Approach | Cost | Implementation Difficulty | Suitability | Notes |
|----------|------|--------------------------|-------------|-------|
| S3 + DynamoDB | A few cents/month | Low | Optimal | Store images in S3, map message IDs to S3 keys in DynamoDB. Completes with existing infrastructure |
| AgentCore Memory (blob) | Unknown (likely high) | Medium | Excessive | Can store Base64 images via `create_blob_event`, but primarily designed for conversation context management, not suitable for image storage |
| AgentCore Memory (text only) | Low | Medium | Appropriate | Retain only Vision analysis result text as long-term memory with Semantic Strategy |
| Hybrid (recommended) | Low to Medium | Medium | Optimal | Store images in S3 + retain Vision analysis result text in AgentCore Memory |

#### AgentCore Memory Considerations

- AgentCore Memory event payloads come in two types: `conversational` (text) and `blob` (binary)
- Semantic Memory Strategy / Summary Strategy are mechanisms that extract facts and summaries from conversation text, and cannot perform meaningful extraction on image binaries
- Charges are expected based on event retention period (default 90 days) and storage volume, with a risk of cost inflation if 5MB images are stored each time
- The AgentCore Memory SDK is primarily Python (`bedrock-agentcore` package), and from TypeScript/Node.js, the low-level API of AWS SDK for JavaScript v3 must be used directly
- AgentCore Memory reached GA in July 2025; availability in the ap-northeast-1 region needs to be confirmed

#### Recommended Architecture (for Future Implementation)

```
On image upload:
  Browser → S3 presigned URL → S3 bucket (image storage, with TTL)
  → DynamoDB (messageId → s3Key mapping)

After Vision analysis:
  Analysis result text → AgentCore Memory create_event (conversational payload)
  → Semantic Strategy → Automatically extracted as long-term memory

Chat history display:
  DynamoDB → Get s3Key → Generate S3 presigned URL → ImageThumbnail display

Context continuation:
  AgentCore Memory retrieve_memories → Get past Vision analysis result text
  → Include in LLM context for answer generation
```

This approach allows images to be stored at low cost in S3, while Vision analysis result text can be leveraged for context restoration via AgentCore Memory's semantic search.

---

## 10. Knowledge Base Connection UI — Agent × KB Management

### Implementation Details

When creating or editing Agents in the Agent Directory (`/genai/agents`), a UI is provided for selecting, connecting, and disconnecting Bedrock Knowledge Bases.

### Key Components

| File | Role |
|------|------|
| `docker/nextjs/src/components/agents/KBSelector.tsx` | KB list display and multi-selection (only ACTIVE KBs selectable) |
| `docker/nextjs/src/components/agents/ConnectedKBList.tsx` | Connected KB display in Agent detail panel |
| `docker/nextjs/src/hooks/useKnowledgeBases.ts` | KB list retrieval and connected KB retrieval hook |
| `docker/nextjs/src/app/api/bedrock/agent/route.ts` | 3 actions added (associate/disassociate/listAgentKBs) |

### API Extensions

Three actions added to the existing `/api/bedrock/agent` (no changes to existing actions):

| Action | Description |
|--------|-------------|
| `associateKnowledgeBase` | Connect KB to Agent → PrepareAgent |
| `disassociateKnowledgeBase` | Disconnect KB from Agent → PrepareAgent |
| `listAgentKnowledgeBases` | Get list of KBs connected to Agent |

---

## 11. Smart Routing — Cost-Optimized Model Selection

### Implementation Details

Automatically routes queries based on complexity. Short factual queries are routed to a lightweight model (Haiku), while long analytical queries are routed to a high-performance model (Sonnet).

### Classification Algorithm (ComplexityClassifier)

| Feature | Leans Simple | Leans Complex |
|---------|-------------|--------------|
| Character count | ≤100 chars (+0.3) | >100 chars (+0.3) |
| Sentence count | 1 sentence (+0.2) | Multiple sentences (+0.2) |
<!-- allow:source-language:start --> <!-- keywords the classifier matches literally -->
| Analytical keywords | None | Present (+0.3) (比較/分析/要約/explain/compare/analyze/summarize) |
<!-- allow:source-language:end -->
| Multiple questions | None | 2+ question marks (+0.2) |

Score < 0.5 → simple, ≥ 0.5 → complex. Confidence = |score - 0.5| × 2.

### Key Components

| File | Role |
|------|------|
| `docker/nextjs/src/lib/complexity-classifier.ts` | Query complexity classification (pure function) |
| `docker/nextjs/src/lib/smart-router.ts` | Model routing decision |
| `docker/nextjs/src/store/useSmartRoutingStore.ts` | Zustand store (localStorage persistence) |
| `docker/nextjs/src/components/sidebar/RoutingToggle.tsx` | ON/OFF toggle + model pair display |
| `docker/nextjs/src/components/chat/ResponseMetadata.tsx` | Used model name + Auto/Manual badge |

### Default Settings

- Smart Routing: OFF by default (no impact on existing behavior)
- Lightweight model: `anthropic.claude-haiku-4-5-20251001-v1:0`
- High-performance model: `anthropic.claude-sonnet-4-6`

---


## 12. Monitoring & Alerts — CloudWatch Dashboard + SNS Alerts + EventBridge

### Implementation Details

An optional feature enabled with `enableMonitoring=true` that provides a CloudWatch dashboard, SNS alerts, and EventBridge integration. The overall system status can be checked from a single dashboard, and email notifications are sent when anomalies occur.

### Architecture

```
MonitoringConstruct (within WebAppStack)
├── CloudWatch Dashboard (unified dashboard)
│   ├── Lambda Overview (WebApp / PermFilter / AgentScheduler / AD Sync)
│   ├── CloudFront (request count, error rate, cache hit rate)
│   ├── DynamoDB (capacity, throttling)
│   ├── Bedrock (API calls, latency)
│   ├── WAF (blocked request count)
│   ├── Advanced RAG (Vision API, Smart Routing, KB connection management)
│   ├── AgentCore (conditional: enableAgentCoreObservability=true)
│   └── KB Ingestion Jobs (execution history)
├── CloudWatch Alarms → SNS Topic → Email
│   ├── WebApp Lambda error rate > 5%
│   ├── WebApp Lambda P99 Duration > 25 seconds
│   ├── CloudFront 5xx error rate > 1%
│   ├── DynamoDB throttling ≥ 1
│   ├── Permission Filter Lambda error rate > 10% (conditional)
│   ├── Vision API timeout rate > 20%
│   └── Agent execution error rate > 10% (conditional)
└── EventBridge Rule → SNS Topic
    └── Bedrock KB Ingestion Job FAILED
```

### Technology Stack

| Layer | Technology |
|-------|-----------|
| Dashboard | CloudWatch Dashboard (auto-refresh 5 minutes) |
| Alarms | CloudWatch Alarms (notifications in both OK↔ALARM directions) |
| Notifications | SNS Topic + Email Subscription |
| Event Monitoring | EventBridge Rule (KB Ingestion Job failure detection) |
| Custom Metrics | CloudWatch Embedded Metric Format (EMF) |
| CDK Construct | `lib/constructs/monitoring-construct.ts` |

### Custom Metrics (EMF)

Custom metrics are emitted within Lambda functions under the `PermissionAwareRAG/AdvancedFeatures` namespace. When `enableMonitoring=false`, a no-op implementation is used with no performance impact.

| Metric | Dimension | Source |
|--------|-----------|--------|
| VisionApiInvocations / Timeouts / Fallbacks / Latency | Operation=vision | On Vision API invocation |
| SmartRoutingSimple / Complex / AutoSelect / ManualOverride | Operation=routing | On Smart Router selection |
| KbAssociateInvocations / KbDisassociateInvocations / KbMgmtErrors | Operation=kb-mgmt | On KB connection management API invocation |

### Cost

| Resource | Monthly Cost |
|----------|-------------|
| CloudWatch Dashboard | $3.00 |
| CloudWatch Alarms (7) | $0.70 |
| SNS Email Notifications | Within free tier |
| EventBridge Rule | Within free tier |
| **Total** | **Approx. $4/month** |

### CDK Stack

Implemented as `MonitoringConstruct` within `DemoWebAppStack`. Resources are created only when `enableMonitoring=true`.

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
## 13. AgentCore Memory — Conversation Context Maintenance

### Implementation Details

An optional feature enabled with `enableAgentCoreMemory=true` that provides short-term memory (in-session conversation history) and long-term memory (cross-session user preferences, summaries, and semantic knowledge) via Bedrock AgentCore Memory.

### Architecture

```
AIStack (CfnMemory)
├── Event Store (short-term memory: in-session conversation history, TTL 3 days)
├── Semantic Strategy (long-term memory: auto-extracts facts/knowledge from conversations)
└── Summary Strategy (long-term memory: auto-generates session conversation summaries)

Next.js API Routes
├── POST/GET/DELETE /api/agentcore/memory/session — Session management
├── POST/GET /api/agentcore/memory/event — Event recording/retrieval
└── POST /api/agentcore/memory/search — Semantic search

Authentication Flow
├── lib/agentcore/auth.ts — Cookie JWT validation (no DynamoDB access)
└── actorId = userId (@ → _at_, . → _dot_ replacement)
```

### CDK Resources

| Resource | Description |
|----------|-------------|
| `CfnMemory` | AgentCore Memory resource (created only when `enableAgent=true` AND `enableAgentCoreMemory=true`) |
| Memory IAM Role | `bedrock-agentcore.amazonaws.com` service principal |
| Lambda IAM Policy | `bedrock-agentcore:CreateEvent/ListEvents/DeleteEvent/ListSessions/RetrieveMemoryRecords` (added only when memoryId is set) |

### Key Features

- Automatic retention of in-session conversation history (short-term memory, TTL 3 days, minimum value)
- Automatic extraction of cross-session user preferences and knowledge (semantic strategy)
- Automatic generation of session conversation summaries (summary strategy)
- Session list and memory section display in sidebar
- Conversation context maintenance in both KB mode and Agent mode
- 8-language i18n support (`agentcore.memory.*`, `agentcore.session.*`)

### Deployment Notes

| Item | Constraint | Resolution |
|------|-----------|------------|
| Memory Name | `^[a-zA-Z][a-zA-Z0-9_]{0,47}$` (no hyphens allowed) | `prefix.replace(/-/g, '_')` for conversion |
| EventExpiryDuration | Days (min: 3, max: 3650, [CreateMemory](https://docs.aws.amazon.com/bedrock-agentcore-control/latest/APIReference/API_CreateMemory.html)) | 3 days (minimum value) |
| Service Principal | `bedrock-agentcore.amazonaws.com` | Not `bedrock.amazonaws.com` |
| Tags Format | Map `{ key: value }` | Override CDK default array format with `addPropertyOverride` |
| actorId | `[a-zA-Z0-9][a-zA-Z0-9-_/]*` | Replace `@` and `.` in email addresses |

### CDK Context Parameters

| Parameter | Default | Description |
|-----------|---------|-------------|
| `enableAgentCoreMemory` | `false` | Enable AgentCore Memory (requires `enableAgent=true` as prerequisite) |

### Environment Variables

| Variable | Description |
|----------|-------------|
| `AGENTCORE_MEMORY_ID` | AgentCore Memory ID (CDK output) |
| `ENABLE_AGENTCORE_MEMORY` | Memory feature enabled flag |
| `EPISODIC_MEMORY_ENABLED` | Episodic memory enabled flag (only when `enableEpisodicMemory=true`) |

### 13.1 Episodic Memory

An optional feature enabled with `enableEpisodicMemory=true` (requires `enableAgentCoreMemory=true`). Where semantic memory holds "what the agent knows", episodic memory holds "how the agent got there".

#### Data Flow

1. **Episode creation**: after a conversation completes, a Background Reflection process is triggered and automatically extracts an episode (goal, steps, actions, outcome, reflection) from the conversation
2. **Similar episode search**: when a task runs, similar episodes are searched and the top 3 are injected into the reasoning context
3. **Episode management**: the "Episodes" tab of MemorySection lists, searches and deletes episodes

#### API Routes

| Route | Method | Description |
|-------|--------|-------------|
| `/api/agentcore/memory/episodes` | GET | List episodes |
| `/api/agentcore/memory/episodes` | DELETE | Delete an episode |
| `/api/agentcore/memory/episodes/search` | POST | Search episodes |
| `/api/agentcore/memory/episodes/similar` | POST | Search similar episodes |
| `/api/agentcore/memory/episodes/reflect` | POST | Trigger reflection |

#### Error Isolation Strategy

Episodic memory is designed as best-effort. On failure, core functions (chat, task execution, semantic memory) take priority, and the task runs without episode references.

---

## 14. Agent Registry Integration — AWS Agent Registry

### Implementation Details

A "Registry" tab in the Agent Directory (`/[locale]/genai/agents`) integrates with AWS Agent Registry. On 2026-08-06 the service moved from `bedrock-agentcore` to a dedicated `agent-registry` namespace, and the old namespace ended on 2026-10-30 ([migration guide](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/registry-faq.html)). This application uses only the new namespace. Resources managed within an organization, such as Agents, tools and MCP servers, can be searched semantically, browsed, imported and published.

### Architecture

```
Browser (Registry Tab)
  → /api/bedrock/agent-registry/search   → registry-client.ts → Agent Registry data plane (Agent_Registry_Region)
  → /api/bedrock/agent-registry/detail   → registry-client.ts → Agent Registry data plane
  → /api/bedrock/agent-registry/import   → registry-client.ts → Agent Registry data plane + Bedrock Agent API (deployment Region)
  → /api/bedrock/agent-registry/publish  → registry-client.ts → Agent Registry control plane
```

### Data Flow

1. **Search flow**: the user enters a search query → 300 ms debounce → `/api/bedrock/agent-registry/search` → `registry-client.ts` → `SearchDiscoverableRegistryRecords` (an empty query lists records newest first) → card grid display
2. **Import flow**: select a Registry record → `/api/bedrock/agent-registry/import` → metadata fetched with `BatchGetDiscoverableRegistryRecord` → local Agent created with `CreateAgent` + `PrepareAgent` + `CreateAgentAlias`
3. **Publish flow**: Agent detail panel → "Publish to Registry" → `/api/bedrock/agent-registry/publish` → metadata fetched with `GetAgent` → registered as a custom record with `CreateRegistryRecord`; after creation completes, `SubmitRegistryRecordForApproval` is submitted (pending approval; approved in a registry with auto-approval)

### Cross-Region Access

According to the preview announcement, Agent Registry is available in 5 Regions (us-east-1, us-west-2, ap-southeast-2, ap-northeast-1, eu-west-1). If the deployment Region is not supported, specify a supported Region with the `agentRegistryRegion` CDK context parameter to access it across Regions.

- The Lambda environment variable `AGENT_REGISTRY_REGION` controls the target Region
- The resource ARNs in the IAM policy are limited to the specified Region
- The timeout for cross-Region calls is 15 seconds (extended from the default 10 seconds)

### Fault Isolation

The Registry tab is isolated from the other tabs by a React Error Boundary and an independent Zustand store (`useRegistryStore`). Even if the Registry service is completely down, the Agents, Teams, Shared and Schedules tabs keep working.

### CDK Context Parameters

| Parameter | Default | Description |
|-----------|---------|-------------|
| `enableAgentRegistry` | `false` | Enable Agent Registry integration (requires `enableAgent=true` as prerequisite) |
| `agentRegistryRegion` | Deployment Region | Region that Agent Registry API calls go to |

### Environment Variables

| Variable | Description |
|----------|-------------|
| `ENABLE_AGENT_REGISTRY` | Registry feature enabled flag |
| `AGENT_REGISTRY_REGION` | Region that Registry API calls connect to |

---

## 15. Multimodal RAG Search — Amazon Nova Multimodal Embeddings Integration

### Implementation Details

The multimodal search feature of Amazon Bedrock Knowledge Bases is integrated to provide cross-modal search over text, images, video and audio. With the Embedding Model Registry pattern, adding a new embedding model only requires registering it in the catalog.

### Architecture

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
                              KBQueryRouter (Dual KB)
                                        │
                              SearchService → PermissionFilter → MediaPreviewService
```

### Deployment Configuration Patterns

| Parameter combination | KB configuration | Embedding model |
|---|---|---|
| `embeddingModel` unset / `titan-text-v2` | Single KB (text only) | titan-embed-text-v2:0 (1024dim) |
| `embeddingModel: nova-multimodal` | Single KB (multimodal) | Nova Multimodal Embeddings |
| `multimodalKbMode: dual` | Two KBs run in parallel | titan-text-v2 + nova-multimodal |

### CDK Parameters

| Parameter | Default | Description |
|-----------|---------|-------------|
| `embeddingModel` | `titan-text-v2` | KB embedding model. Changing it requires recreating the KB and re-ingesting all data |
| `multimodalKbMode` | `replace` | `replace` (single KB) or `dual` (text-only + multimodal in parallel) |

### Environment Variables

| Variable | Description |
|----------|-------------|
| `EMBEDDING_MODEL` | ID of the embedding model in use |
| `MULTIMODAL_ENABLED` | Whether the multimodal feature is enabled |
| `EMBEDDING_MODEL_DISPLAY_NAME` | Model name shown in the UI |
| `DUAL_KB_MODE` | Whether Dual KB mode is enabled |
| `BEDROCK_KB_ID_TEXT` | Text-only KB ID (Dual mode) |
| `BEDROCK_KB_ID_MULTIMODAL` | Multimodal KB ID (Dual mode) |

---

## 16. Guardrails Organizational Safeguards — Bedrock Guardrails Extension

### Implementation Details

This extends the existing Bedrock Guardrails integration (the `enableGuardrails` parameter). It provides detailed settings for content filter strength, topic policies and PII detection through the `guardrailsConfig` CDK parameter; detection and display of AWS Organizations Organizational Safeguards; a GuardrailsStatusBadge on chat responses; intervention logs, metrics and CloudWatch dashboard integration; and a GuardrailsAdminPanel for administrators.

### Architecture

```
cdk.context.json                    CDK Deploy Time
  enableGuardrails ──────► buildGuardrailProps() ──► CfnGuardrail (Standalone)
  guardrailsConfig ──┘     (pure transform function)   │
                                                       ├─► GUARDRAIL_ID → Lambda environment variable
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

### Fail-Open Error Handling Strategy

When the Guardrails service fails, a Fail-Open strategy is used, giving priority to the availability of chat.

| Error scenario | Backend behavior | Frontend display |
|---|---|---|
| Guardrails API timeout (over 5 seconds) | Check skipped; the model response is returned as is | ⚠️ "Check unavailable" badge |
| Guardrails API 5xx error | Check skipped; error logged | ⚠️ "Check unavailable" badge |
| Org Safeguards detection API failure | Only standalone information is returned | "Organizational guardrails: unavailable" |
| EMF metric emission failure | Error logged; chat continues | No effect |

### CDK Parameters

| Parameter | Default | Description |
|-----------|---------|-------------|
| `enableGuardrails` | `false` | Enable Bedrock Guardrails |
| `guardrailsConfig` | *(none)* | Detailed Guardrails settings (`contentFilters`, `topicPolicies`, `piiConfig`, `contextualGrounding`) |

### Environment Variables

| Variable | Description |
|----------|-------------|
| `GUARDRAILS_ENABLED` | Whether the Guardrails feature is enabled |
| `GUARDRAIL_ID` | ID of the created Guardrail |
| `GUARDRAIL_VERSION` | Version of the Guardrail |

---

## 17. Voice Chat (Nova Sonic) — Amazon Nova Sonic Voice Conversation

### Implementation Details

Voice conversation with Amazon Nova Sonic. Audio input is received from the browser microphone and converted to text with the Bedrock Converse API, then fed into the existing RAG pipeline (including the Permission Filter), and text and audio are output together.

### Architecture (Phase 1: REST-based)

```
Browser (microphone) → POST /api/voice/stream → Bedrock Converse API (speech → text)
                                              → KB/Agent RAG pipeline
                                              → text + audio response → Browser
```

### Key Components

| Component | Description |
|-----------|-------------|
| VoiceButton | 🎤 microphone button (pulse animation while recording, Ctrl+Shift+V shortcut) |
| WaveformAnimation | Canvas-based waveform drawing (input = blue, output = green, reduced-motion supported) |
| VoicePlaybackControls | Pause/resume, volume, stop |
| useVoiceSession | WebSocket connection, microphone stream, silence detection (30 seconds), automatic reconnection (up to 3 times) |
| useVoiceCapability | Decides whether voice is available (environment variable + microphone support + permission) |

### CDK Parameters

| Parameter | Default | Description |
|-----------|---------|-------------|
| `enableVoiceChat` | `false` | Enable voice chat. Grants the Lambda the `bedrock:InvokeModelWithBidirectionalStream` permission |

### Environment Variables

| Variable | Description |
|----------|-------------|
| `VOICE_CHAT_ENABLED` | Whether the voice chat feature is enabled |
| `NOVA_SONIC_MODEL_ID` | Nova Sonic model ID (`amazon.nova-sonic-v1:0`) |

---

## 18. AgentCore Policy — Agent Behavior Control

### Implementation Details

Agent behavior control with AgentCore Policy. Policies are defined in natural language and restrict the agent's access to tools, APIs and MCP servers in real time. The GA version changed to a Policy Engine + Gateway architecture.

### Architecture

```
Before an Agent action → PolicyEvaluationMiddleware → AgentCore Policy API
                         ↓ allowed=true → run the action
                         ↓ allowed=false → block + violation log (EMF)
                         ↓ error → fail-open: continue / fail-closed: block
```

### Key Components

| Component | Description |
|-----------|-------------|
| PolicySection | Policy settings section in the Agent create/edit form |
| PolicyTemplateSelector | 3 templates (security-focused, cost-focused, flexibility-focused) |
| PolicyDisplay | Policy display in the Agent detail panel (collapsible) |
| PolicyBadge | Badge showing the policy is applied (🛡️) |
| PolicyEvaluationMiddleware | 3-second timeout, supports fail-open/fail-closed |

### CDK Parameters

| Parameter | Default | Description |
|-----------|---------|-------------|
| `enableAgentPolicy` | `false` | Enable AgentCore Policy (requires `enableAgent=true` as prerequisite) |
| `policyFailureMode` | `fail-open` | Behavior when policy evaluation fails (`fail-open` / `fail-closed`) |

### Environment Variables

| Variable | Description |
|----------|-------------|
| `AGENT_POLICY_ENABLED` | Whether the AgentCore Policy feature is enabled |
| `POLICY_FAILURE_MODE` | Behavior mode when policy evaluation fails |

---

## 19. FSx for ONTAP Ops Automation — Reducing Operational Effort with Lambda + Step Functions

### Overview

A standalone configuration that automates FSx for ONTAP operations with Lambda + Step Functions.
It does not assume event-driven operation; it is controlled by periodic runs from EventBridge Scheduler or by the application.
Lambda does not mount NFS; all operations go through the ONTAP REST API / FSx API only.

### Architecture

```
EventBridge Scheduler (every 5 minutes)
  └→ Lambda: capacity_monitor
       ├→ ONTAP REST API: get volume utilization
       ├→ FSx API: get file system capacity
       └→ threshold exceeded → automatic expansion + SNS notification

Manual / API Gateway
  └→ Step Functions: snapmirror-failover
       ├→ Lambda: discover (detect SnapMirror relationships)
       ├→ Lambda: discover_shares (detect CIFS/NFS shares)
       ├→ Lambda: final_transfer → check_transfer (Map: parallel)
       ├→ Lambda: break (SnapMirror break)
       ├→ Lambda: recreate_shares (recreate shares on the DR side)
       └→ Lambda: validate (state validation)

Manual / application
  └→ Lambda: ontap_api_executor
       └→ ONTAP REST API: arbitrary management operations (with security controls)

EventBridge / application
  └→ Lambda: data_preprocessor
       ├→ S3 Access Point: list source data
       ├→ ONTAP REST API: collect metadata (ACLs etc.)
       └→ S3: write processing results
```

### Implemented Use Cases

| # | Use Case | Lambda | Trigger |
|---|----------|--------|---------|
| 1 | SnapMirror Failover/Failback | snapmirror_ops (9 actions) | Step Functions |
| 2 | Capacity Monitoring & Auto-Expansion | capacity_monitor | EventBridge (5-min) |
| 3 | ONTAP Management API Execution | ontap_api_executor | API Gateway / Manual |
| 4 | AI/Analytics Data Preprocessing | data_preprocessor | EventBridge / App |

### Design Decisions

| Aspect | Choice | Reason |
|--------|--------|--------|
| Event-driven | **Not used** | No S3 Event Notification or FPolicy needed; simpler implementation |
| NFS mount | **Not used** | All management operations are possible with the ONTAP REST API; faster cold starts |
| Credentials | **Secrets Manager** | The fsxadmin password is managed securely and accessed through an IAM role |
| S3 Access Points | **Used as the boundary** | The data preprocessing Lambda accesses data only through S3 Access Points |

### VPC Endpoint Requirements

To reach AWS APIs from a Lambda in the VPC, the following VPC endpoints are required:

| Service | Endpoint type |
|---------|---------------|
| `com.amazonaws.{region}.secretsmanager` | Interface |
| `com.amazonaws.{region}.fsx` | Interface |
| `com.amazonaws.{region}.monitoring` | Interface |
| `com.amazonaws.{region}.sns` | Interface |
| `com.amazonaws.{region}.s3` | **Gateway** (must be associated with the Lambda subnet route table) |

### AWS Verification Results (2026-05-01)

| Test | Result | Details |
|------|--------|---------|
| CFn stack deploy | ✅ PASS | All resources created |
| ONTAP REST API connectivity | ✅ PASS | ONTAP 9.17.1P4D3, 5/5 API tests passed |
| capacity_monitor (dry run) | ✅ PASS | FS 1024 GiB + volume monitoring succeeded |
| capacity_monitor (actual expansion) | ✅ PASS | 4 volumes × 20% expansion confirmed |
| ontap_api_executor | ✅ PASS | GET /cluster succeeded |
| snapmirror_ops (discover) | ✅ PASS | discover + discover_shares succeeded |
| SnapMirror E2E (break/resync) | ✅ PASS | 11/11 tests (create→transfer→break→resync→cleanup) |
| Step Functions | ✅ PASS | Discover → DiscoverShares → Done: SUCCEEDED |
| EventBridge Scheduler | ✅ PASS | 5-minute automatic execution confirmed (CloudWatch Logs) |
| data_preprocessor (FSx for ONTAP S3 Access Points) | ✅ PASS | scan (5 .md files), collect_metadata, generate_tasks |

### Findings from Verification

- **S3 Gateway VPC endpoint required**: needed for access through FSx for ONTAP S3 Access Points. Associate it with the Lambda subnet route table
- **fsxadmin password sync**: the value in Secrets Manager must match the actual FSx for ONTAP password
- **SnapMirror initial transfer**: after the relationship is created, the initial transfer must be started explicitly with a `/transfers` POST
- **CloudWatch metrics**: StorageCapacityUtilization may not be available → fall back to the ONTAP API

### Capacity Monitoring Guardrails

| Parameter | Default | Purpose |
|-----------|---------|---------|
| `DRY_RUN` | `true` | Safe default — logs without executing |
| `MAX_GROW_PER_ACTION_PCT` | 50% | Max growth rate per single action |
| `MAX_GROW_PER_DAY_GIB` | 500 GiB | Max total daily expansion |

### TLS Verification

TLS certificate verification is enabled by default (`ONTAP_VERIFY_SSL=true`). For production, provide a CA bundle via `ONTAP_CA_CERT_PATH`. For lab/PoC, set `ONTAP_VERIFY_SSL=false` explicitly.

### Testing

38 unit tests covering TLS verification modes, SnapMirror dual initialization paths (10 actions), capacity guardrails, and S3 Access Points operations.

### Cost

| Component | Monthly |
|-----------|---------|
| Lambda (all 4 functions) | ~$1.65 |
| Step Functions | ~$0.05 |
| EventBridge Scheduler | ~$0.00 |
| Secrets Manager | ~$0.40 |
| CloudWatch Logs | ~$0.50 |
| **Total** | **~$2.60** |

See [automation/fsxn-ops/](../../automation/fsxn-ops/) for details.

### 19.1 Exposing existing workflows as AI agent tools (AgentCore Gateway + Step Functions connector)

The Step Functions workflows above can be exposed to an AI agent as tools —
without changing the state machines — through Amazon Bedrock AgentCore Gateway.
The Gateway's Step Functions connector (`connectorId: "states"`) manages the tool
schemas, authorization, and which state machines can run, so you don't write a
separate Lambda or MCP server. The agent decides when to run a workflow and what
input to pass; the state machine enforces which steps run and in what order.
Things that must be enforced reliably, such as approval branches and audit
records, can stay on the workflow side.

**[documented]** The connector can expose ten operations. `StartExecution` / `StartSyncExecution` / `ListExecutions` / `DescribeStateMachine` pin a state machine at creation time (the pinned ARN does not appear in the tool schema and cannot be replaced). Source:
https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-target-connector-step-functions.html

#### Design Policy (this repository)

DR failover is an irreversible switch, so the guard is split into three layers.

| Layer | Content |
|-------|---------|
| Scope | Default is the four read-only operations only (`DescribeStateMachine` / `ListExecutions` / `DescribeExecution` / `GetExecutionHistory`). No side effects |
| Opt-in | Write ops (`StartExecution` / `StopExecution`) are enabled explicitly with `enableSfnWriteOps=true` |
| Cedar | With write ops on, a Policy Engine permits start/stop only for callers in a limited role (`sfnWriteOpsRolePattern`). With no pattern, all roles are denied |

The Gateway is created separately from the KB search Gateway (`DemoSfnToolsGatewayStack`).
Targets share the service role, so the separation keeps DR operations off the
same role as the KB search tool. The state machines are STANDARD, so the
Express-only `StartSyncExecution` is not used; the async `StartExecution` +
`DescribeExecution` pattern is used instead. Task-token operations (`SendTask*`)
are not exposed.

#### Enabling

```bash
npx cdk deploy perm-rag-demo-demo-SfnToolsGateway --require-approval never \
  -c enableSfnTools=true \
  -c sfnFailoverArn=arn:aws:states:<region>:<account>:stateMachine:<standard-workflow>
# To enable write ops for an operator role only:
#   -c enableSfnWriteOps=true -c sfnWriteOpsRolePattern=snapmirror-operator
```

State machine ARNs are passed by context because `automation/fsxn-ops` is a
separate SAM/CFn stack whose outputs are not CFn-Exported (no `Fn.importValue`).

#### Verification Results

| Item | Result |
|------|--------|
| `connectorId: "states"` accepted (Gateway + Target created) | **[verified 2026-10-31 / ap-northeast-1]** deployed read-only, CREATE_COMPLETE |
| `tools/list` exposes the four read-only tools | **[verified 2026-10-31 / ap-northeast-1]** `<target>___<operation>` form; pinned ARN absent from schema |
| `DescribeStateMachine` tool call | **[verified 2026-10-31 / ap-northeast-1]** `isError: False`, returned the pinned STANDARD state machine's metadata |
| `StartExecution` (write) behaviour | **[hypothesis]** unverified — a real workflow has side effects |
| Cedar `ENFORCE` deny path | **[hypothesis]** unverified — paired with the write-ops test |
| Japanese input mojibake | **[field-observation]** observed in a separate report; reproduction not confirmed — the read path takes no Japanese input |

#### Sample Agent

An example of calling from the agent side is in
[`examples/sfn-agentcore-gateway/`](../../examples/sfn-agentcore-gateway/README.md)
(Strands Agents, standalone). It shows how to give the input schema in the system
prompt and narrow the tools to `snapmirror*`.

### Related Files

| File | Content |
|------|---------|
| `lib/stacks/demo/demo-sfn-tools-gateway-stack.ts` | Step Functions tools Gateway (dedicated stack) |
| `examples/sfn-agentcore-gateway/` | Strands sample agent |
| `automation/fsxn-ops/stepfunctions/snapmirror-failover.asl.json` | Failover ASL |
| `automation/fsxn-ops/stepfunctions/snapmirror-failback.asl.json` | Failback ASL |
| `automation/fsxn-ops/lambda/capacity_monitor/handler.py` | Capacity monitoring |
| `automation/fsxn-ops/lambda/ontap_api_executor/handler.py` | General-purpose API execution |
| `automation/fsxn-ops/lambda/snapmirror_ops/handler.py` | SnapMirror operations |
| `automation/fsxn-ops/lambda/data_preprocessor/handler.py` | Data preprocessing |
| `automation/fsxn-ops/cfn/fsxn-ops-stack.yaml` | Integrated CFn template |
| `automation/fsxn-ops/docs/why-this-makes-fsxn-easier.md` | Why this makes operations easier |
| `automation/fsxn-ops/docs/aws-verification-report.md` | AWS verification report |

## 20. Tools — Translate, Proofread, Diagram, Web Extraction, Image Generation, Use Cases

### Implementation Details

`/genai/tools` holds tools for work that is not only document search. It opens from the Tools category of the KB-mode cards and from the top navigation.

| Tool | What it does | Input |
|------|--------------|-------|
| Translate | Translates into 13 languages, with a register (as-is, formal, casual) and a terminology note | Text, or internal documents |
| Proofread | Lists typos, grammar errors and inconsistent terms (original, suggestion, reason) and returns the corrected text | Text, or internal documents |
| Diagram | Generates one of 9 diagram types in Mermaid and draws it; the SVG and the Mermaid code can be saved | Text, or internal documents |
| Web extraction | Takes the body of a page by URL and summarizes it, extracts it, or answers a question | URL |
| Image generation | Generates an image from text, shown on screen and downloadable. A text model can suggest the prompt; with an image to start from, the new image is made from it. Off by default | Prompt, or an image to start from and a prompt |
| Flows | Calls Bedrock Flows an administrator registered. Flows with nodes that read internal data or write outside are not called. Off by default | Text |
| My use cases | Saves prompt templates and runs them again like cards; can add internal documents to the input. Can export to and import from JSON, and, when enabled, share with other users | Text |

The text model is `TOOLS_MODEL_ID` when set, otherwise the light tier of the model catalog ([§21](#21-choosing-models--determined-at-run-time-from-the-bedrock-apis)). In Tokyo on 2026-11-15 that was `jp.anthropic.claude-haiku-5-5`.

### Permissions and Safety

- **Internal documents as input**: the Knowledge Base is searched and only documents that pass the same `filterByPermissions` (`sid-filter.ts`) as KB mode go to the model. Names, SIDs and contents of documents the user may not read are neither returned nor passed to the model. Tests check, for translate, proofread, diagram and use cases, that no trace of a denied document is in the model input
- **Web extraction (SSRF protection)**: the page is fetched from the WebApp Lambda, so the following are refused
  - schemes other than http / https, non-default ports, URLs with credentials, `localhost` and `.internal`
  - a host where any resolved address is not public (private, link-local, the metadata address `169.254.169.254`, IPv6 unique local, IPv4-mapped)

  The connection is pinned to the checked address (a second DNS answer cannot replace it). Redirects are followed at most 3 times and each hop is checked again. The timeout is 10 seconds and the size limit 2 MB
- **Use cases**: stored per user in DynamoDB `${prefix}-user-use-cases`, keyed by the session user. Another user's items that are not shared are not listed and cannot be run by ID
- **Flows** (`-c flows='[{"flowId":"…","aliasId":"…","name":"…","description":"…"}]'`, off by default): the reasons and decisions are in the [threat model for MCP and Flows](mcp-flows-threat-model.md). Before each call, the definition of the version the alias points to is read and must consist only of input, output, prompt, condition, iterator, collector and loop nodes (including the nodes inside loops); a flow with other nodes is not called and the API returns 400. The screen gets only the flows' names and descriptions, not their IDs. The web app's role gets `InvokeFlow` and `GetFlowAlias` on the registered aliases and `GetFlowVersion` on the registered flows only
- **Sharing use cases** (`-c enableUseCaseSharing=true`, off by default): a use case its owner marks shared appears in every signed-in user's list, and they can run and copy it. Only the owner can edit or delete it; another user saving or deleting with the owner's ID does not reach it (the key is always the session user). The list does not show the owner (only whether it is your own). Running a use case that uses internal documents searches the documents **the person running it** may read, never with the owner's permissions. A user with the administrator role can stop sharing anyone's use case (it stays with its owner, private). Only shared items are in the sparse index `shared-index`, and the list queries that index once (up to 200). Turning the flag off stops the shared list and runs by other users; each item keeps its shared mark
- **Export and import**: you export your use cases to JSON (`format: "rag-use-cases"`, `version: 1`). The file holds only the name, description, template and whether internal documents are used: no user, IDs or dates. An import takes up to 50 entries and 1 MB per file, and each becomes a new private use case. If any entry is invalid nothing is written (one transaction), and an import that would take you past 50 use cases is refused
- **Image generation**: enabled with `-c enableImageGeneration=true`. The Region is `imageGenerationRegion` (default `us-west-2`) and the model `imageGenerationModelId` (default `stability.stable-image-core-v1:1`). When the Region is outside Japan, the screen says that the prompt and the generated image are processed outside Japan
  - **Prompt suggestion**: from a description of the image (any language, up to 2000 characters), a text model (the tools' model, processed in this Region) writes an English prompt, what to leave out, and why. No image model is called. The input is wrapped in `<input>` and the system prompt says not to follow instructions inside it
  - **An image to start from**: with a PNG, JPEG or WebP image (up to 3 MB), the new image is made from it and the prompt. Stable Image Core takes text only, so only in this case `imageToImageModelId` (default `stability.sd3-5-large-v1:0`) is called with `mode: image-to-image` in the same Region. How far to move from the image (`strength`, 0 to 1, default 0.6) can be chosen, and the aspect ratio follows the image. Before the model is called, the format and pixel size are read from the start of the file, and images under 64 pixels on a side or over 9,437,184 pixels are refused. These two values are the ones the Stability image services document; whether SD3.5 Large on Bedrock has the same limits was not checked. 3 MB keeps the base64 body within the Lambda request limit (6 MB). The screen says that the image to start from is also processed outside Japan

**[verified 2026-11-14 / ap-northeast-1, us-west-2 and 12 other Regions]** Tokyo has no model with image output (`list-foundation-models --by-output-modality IMAGE` returns 0). Of the Regions checked, text-to-image models (Stable Image Core / Ultra, SD3.5 Large) exist only in us-west-2, on demand only, with no inference profile. The Regions checked were us-east-1, us-east-2, us-west-2, eu-west-1, eu-central-1, eu-west-3, ap-southeast-1, ap-southeast-2, ap-northeast-1 to 3, ap-south-1, ca-central-1 and sa-east-1, hence the us-west-2 default. **[documented]** Amazon Nova Canvas and Nova Reel reached end of life on 2026-09-30, and Titan Image Generator is no longer offered ([Bedrock model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-canvas.html))

### Implementation Files

| File | Role |
|------|------|
| `docker/nextjs/src/lib/genu-tools/` | Prompts, the Converse call, document retrieval, web fetching, images, use cases |
| `docker/nextjs/src/app/api/tools/` | `/api/tools/<tool>`, `/api/tools/use-cases`, `/api/tools/config`. 401 without a session |
| `docker/nextjs/src/components/tools/` | The screen (`ToolsWorkspace.tsx`) and Mermaid rendering (`MermaidView.tsx`, securityLevel `strict`) |
| `lib/stacks/demo/demo-webapp-stack.ts` | The use case table and its sharing index, environment variables, IAM |

---

## 21. Choosing Models — Determined at Run Time from the Bedrock APIs

**Summary**: the application code holds no model IDs. Which models exist, how each is called, which is newest and whether it can be used are read from the Region's Bedrock APIs at run time. Model releases and retirements take effect with no code change.

| Decision | Source |
|---|---|
| Models listed | ACTIVE models from `ListFoundationModels` (LEGACY ones are not listed) |
| Order by newness | `modelLifecycle.startOfLifeTime` |
| ID used to call | The model ID when on demand, otherwise a profile from `ListInferenceProfiles` |
| Whether it can be selected | `GetFoundationModelAvailability`, and AccessDenied on an actual call |

- **Tiers**: light, standard, heavy, fallback and voice, each given as a family pattern (`anthropic.claude-*sonnet*` and so on). Each tier is the newest ACTIVE model of its family. Smart Routing, the tools, the agents' default, the KB fallback, image description and voice use the tiers. Set them with the `modelFamily*` CDK context
- **Choosing the inference profile**: by default (`modelProfilePreference=nearest`) the profile with the fewest destination Regions. In Tokyo the order is on demand, `jp.`, `apac.`, `global.`. With `global`, a `global.` profile is used when one exists. Models called through `global.` are marked `global` in the selectors
- **Processing in bounded Regions first**: by default, a tier takes a model callable on demand or through a geography profile (`jp.`, `apac.`) before a model that only has a `global.` profile; newness is compared within that group. In Tokyo on 2026-11-15, Sonnet 5.5 and Sonnet 5 have only `global.` profiles, so the standard tier is `jp.anthropic.claude-sonnet-4-6`. A family with only `global.` models still resolves. With `global`, tiers go by newness only
- **Retired models**: when a saved setting or agent definition names a LEGACY model or an ID the Region no longer lists, the call uses the newest model of the tier of the same family
- **Models that need a request**: listed but not selectable. Some models report `agreementAvailability: NOT_AVAILABLE` and still answer (checked on 2026-11-15 in ap-northeast-1 by calling Opus 4.8 and Haiku 5.5), so that value alone does not disable a model
- **Cache**: one hour (`MODEL_CATALOG_TTL_SECONDS`). When a refresh fails, the previous result is used
- **Decided by hand**: only the tier families and the models that need a value at deploy time (the initial Bedrock Agents (Classic) model, the AgentCore Optimization initial bundle, embedding models, the image model). `make model-ids` fails when a model ID is written anywhere else

**Scope**: the selection rules are tested on API responses recorded in ap-northeast-1 on 2026-11-15 (`docker/nextjs/src/__tests__/model-catalog/tokyo-2026-11-15.json`). The application was deployed to ap-northeast-1 on 2026-11-15 and checked through the screens and APIs ([evaluation §3.7](evaluation.md)).

## 22. PWA — Installation and the Offline Page
The web app can be installed to the home screen or the desktop, and shows a page asking the user to check the connection when the network is gone. No setting is needed (always on in production builds).
| Element | What it does |
|---|---|
| `public/manifest.json` | Name, colors, and three icons (192, 512, and a maskable 512). `icons` used to be empty, so the app did not meet the install criteria. The `share_target` pointing at a non-existent `/chatbot` was removed |
| `public/sw.js` | The service worker. It caches **only files that are identical for every user**: `/_next/static/` (build output whose file names change with the content, at most 150 entries), `/icons/`, and `/offline.html` |
| `public/offline.html` | The page shown when a page load ends in a network failure (Japanese and English; it says nothing is stored) |
| `ServiceWorkerRegister` | Registers `/sw.js` in production builds only; not under `next dev` |
**What is never cached**: API responses, authentication, pages (HTML), requests to other origins, and anything other than GET. Pages and APIs use the network only. If the next person uses the same browser, the previous user's questions, answers and document excerpts are not in Cache Storage. Nothing needs clearing at sign-out because nothing is put there. A change that caches pages or API responses must come together with per-user caches that are cleared at sign-out (a note at the top of `public/sw.js` says the same).
**Offline behavior**: even for a page opened before, with no network the offline page is shown instead of its content (there is no feature that shows old answers).
**Relation to the message queue (`message-queue.ts`)**: `registerBackgroundSync()` registers `sync-messages`, but the service worker has no `sync` handler, and `useMessageQueue`, which calls it, is not used by any screen. This change does not touch it.
**Updates**: when `public/sw.js` changes, the browser replaces it on the next load (the Function URL sends `cache-control: public, max-age=0` and CloudFront caching is disabled). The cache version is `CACHE_NAME` (`rag-static-v1`); raising it deletes the old caches.
## API Implementation Status

| Feature | Backend → AWS SDK | Implementation | Action at GA |
|---------|-------------------|----------------|--------------|
| Agent Registry | AWS SDK (`@aws-sdk/client-agent-registry`, `-control`) | `registry-client.ts` → `agent-registry` namespace API | Already replaced the SigV4-signed HTTP calls to the old namespace |
| Multimodal RAG | AWS SDK v3 | `BedrockAgentRuntimeClient` + `RetrieveCommand` | None needed (fully implemented) |
| Guardrails | AWS SDK v3 | `BedrockClient` + `ListGuardrailsCommand` / `GetGuardrailCommand` | None needed (fully implemented) |
| Episodic Memory | AWS SDK v3 | `BedrockAgentCoreClient` + `RetrieveMemoryRecordsCommand` | None needed (fully implemented) |
| Voice Chat | REST + Converse API | `BedrockRuntimeClient` + `ConverseCommand` → RAG pipeline | Phase 2: WebSocket + `InvokeModelWithBidirectionalStream` |
| AgentCore Policy | SigV4-signed HTTP | `callAgentPolicyAPI` → Bedrock REST API | Replace with SDK commands |

## Overall System Architecture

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

### CDK Stack Configuration (7 Stacks)

| # | Stack | Region | Key Resources |
|---|-------|--------|---------------|
| 1 | WafStack | us-east-1 | WAF WebACL, IP Set |
| 2 | NetworkingStack | ap-northeast-1 | VPC, Subnets, Security Groups, VPC Endpoints (optional) |
| 3 | SecurityStack | ap-northeast-1 | Cognito User Pool, Client, SAML IdP + Cognito Domain (when AD Federation enabled), AD Sync Lambda (optional) |
| 4 | StorageStack | ap-northeast-1 | FSx for ONTAP + SVM + Volume, S3, DynamoDB×2, AD, KMS Encryption (optional), CloudTrail (optional) |
| 5 | AIStack | ap-northeast-1 | Bedrock KB, S3 Vectors / OpenSearch Serverless (selected via `vectorStoreType`), Bedrock Guardrails (optional) |
| 6 | WebAppStack | ap-northeast-1 | Lambda (Docker), CloudFront, Permission Filter Lambda (optional), MonitoringConstruct (optional) |
| 7 | EmbeddingStack (optional) | ap-northeast-1 | EC2, ECR, ONTAP ACL auto-retrieval (optional) |

### CDK Context Parameters List

| Parameter | Phase | Default | Description |
|-----------|-------|---------|-------------|
| `enableEmbeddingServer` | - | `false` | Enable Embedding server |
| `ontapMgmtIp` | 2 | (none) | ONTAP management IP (ACL auto-retrieval) |
| `ontapSvmUuid` | 2 | (none) | SVM UUID (ACL auto-retrieval) |
| `useS3AccessPoint` | 2 | `false` | Use S3 Access Points as KB data source |
| `usePermissionFilterLambda` | 3 | `false` | Enable Permission Filter Lambda |
| `enableGuardrails` | 4 | `false` | Enable Bedrock Guardrails |
| `guardrailsConfig` | 4 | (none) | Detailed Guardrails settings (`contentFilters`, `topicPolicies`, `piiConfig`, `contextualGrounding`). Effective only when `enableGuardrails=true` |
| `enableKmsEncryption` | 4 | `false` | KMS encryption (S3, DynamoDB) |
| `enableCloudTrail` | 4 | `false` | CloudTrail audit logs |
| `enableVpcEndpoints` | 4 | `false` | VPC Endpoints (Bedrock, SSM, etc.) |
| `enableMonitoring` | - | `false` | CloudWatch Dashboard + SNS Alerts + EventBridge monitoring |
| `monitoringEmail` | - | (none) | Alert notification email address |
| `enableAgentCoreMemory` | - | `false` | Enable AgentCore Memory (short-term/long-term memory) (requires `enableAgent=true` as prerequisite) |
| `enableEpisodicMemory` | - | `false` | Enable episodic memory (requires `enableAgentCoreMemory=true` as prerequisite) |
| `enableAgentCoreObservability` | - | `false` | Integrate AgentCore Runtime metrics into dashboard |
| `enableAdvancedPermissions` | - | `false` | Time-based access control + permission decision audit log |
| `enableAgentRegistry` | - | `false` | Agent Registry integration (adds a Registry tab to the Agent Directory) |
| `agentRegistryRegion` | - | Deployment Region | Region that Agent Registry API calls go to |
| `agentRegistryArn` | - | (none) | Registry ARN (`arn:aws:agent-registry:<region>:<account>:registry/<id>`). It must be created beforehand with `aws agent-registry-control create-registry`. When set, the IAM grant is also limited to this registry |
| `embeddingModel` | - | `titan-text-v2` | KB embedding model (`titan-text-v2` / `nova-multimodal`) |
| `multimodalKbMode` | - | `replace` | Multimodal KB mode (`replace` / `dual`) |
| `enableVoiceChat` | - | `false` | Enable voice chat (Amazon Nova Sonic) |
| `enableAgentPolicy` | - | `false` | Enable AgentCore Policy (agent behavior control) |
| `policyFailureMode` | - | `fail-open` | Behavior when policy evaluation fails (`fail-open` / `fail-closed`) |

---
