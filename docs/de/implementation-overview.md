# Permission-Aware RAG System — Implementierungsübersicht

**🌐 Language:** [日本語](../implementation-overview.md) | [English](../en/implementation-overview.md) | [한국어](../ko/implementation-overview.md) | [简体中文](../zh-CN/implementation-overview.md) | [繁體中文](../zh-TW/implementation-overview.md) | [Français](../fr/implementation-overview.md) | **Deutsch** | [Español](../es/implementation-overview.md)


**Created**: 2026-03-25  
**Version**: 4.0.0

---

## Überblick

Dieses System ist ein RAG (Retrieval-Augmented Generation) Chatbot-System, das Amazon FSx for NetApp ONTAP mit Amazon Bedrock kombiniert und eine dateizugriffsberechtigungsbasierte (SID) Filterung bietet. Es verwaltet NTFS ACL-Informationen pro Benutzer als Metadaten und filtert Suchergebnisse in Echtzeit, was eine sichere Dokumentensuche und KI-gestützte Antwortgenerierung ermöglicht.

Die gesamte Infrastruktur ist mit AWS CDK (TypeScript) definiert und kann auf einmal mit `npx cdk deploy --all` bereitgestellt werden.

---

## 1. Chatbot-Anwendung: Next.js RAG Chatbot auf AWS Lambda

### Implementierungsdetails

Eine mit Next.js 15 (App Router) erstellte RAG-Chatbot-Anwendung wird serverlos über AWS Lambda Web Adapter ausgeführt.

### Architecture

```
Browser → CloudFront → Lambda Function URL → Lambda Web Adapter → Next.js (standalone)
```

### Technologie-Stack

| Schicht | Technologie |
|---------|------------|
| Framework | Next.js 15 (App Router, Standalone-Ausgabe) |
| UI | React 18 + Tailwind CSS |
| Authentifizierung | Amazon Cognito (JWT) |
| KI/RAG | Amazon Bedrock Knowledge Base Retrieve API + Converse API |
| Laufzeit | Lambda Web Adapter (Rust) + Docker Container |
| CDN | Amazon CloudFront |

### Hauptfunktionen

- **RAG-Suche**: Führt Vektorsuche über Bedrock Knowledge Base durch und generiert Antworten unter Bezugnahme auf relevante Dokumente
- **SID-Filterung**: Filtert Suchergebnisse basierend auf Benutzer-SID-Informationen (Details in Abschnitt 7)
- **KB/Agent-Modus-Umschaltung**: Wechsel zwischen KB-Modus (Dokumentensuche) und Agent-Modus (mehrstufiges Reasoning) über Header-Toggle
- **Kartenbasierte aufgabenorientierte UI**: Vor dem Start eines Chats zeigt der KB-Modus zweckspezifische Karten (Dokumentensuche, Zusammenfassungserstellung, Quiz-Generierung usw.) und der Agent-Modus Workflow-Karten (Finanzanalyse, Projektmanagement usw.) in einem Rasterlayout an. Unterstützt Favoritenverwaltung und Kategoriefilterung
- **Agent-Modus (AgentCore Runtime)**: Strands Agents auf Amazon Bedrock AgentCore Runtime lesen Dokumente nur über ein berechtigungsbewusstes Such-Tool hinter AgentCore Gateway (mehrstufiges Reasoning mit SID-Filterung, siehe Abschnitt 8)
- **Mehrsprachige Unterstützung**: 8 Sprachen — Japanisch, Englisch, Koreanisch, Chinesisch (vereinfacht/traditionell), Französisch, Deutsch und Spanisch
- **Zitat-Anzeige**: Zeigt Quellinformationen der als Grundlage für Antworten verwendeten Dokumente
- **Cognito-Authentifizierung**: Anmeldung/Abmeldung und Sitzungsverwaltung

### CDK Stack

`DemoWebAppStack` (`lib/stacks/demo/demo-webapp-stack.ts`) creates the following:
- Lambda DockerImageFunction (ECR image, 1024MB memory, 30-second timeout)
- Lambda Function URL (IAM authentication)
- CloudFront Distribution (OAC + Geo restriction + WAF integration)
- S3 bucket for CloudFront access logs

---

## 2. AWS WAF: Protection via IP and Geo Information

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

## 3. IAM Authentication: Lambda Function URL IAM Auth + CloudFront OAC

> Einzelheiten zur Auswahl des Authentifizierungsmodus (E-Mail/Passwort vs. AD Federation vs. OIDC/LDAP Federation), zur automatischen Registrierung von SID/UID/GID der Nutzer und zur AD/OIDC/LDAP-Anbindung finden Sie im [Leitfaden zu Authentifizierung und Benutzerverwaltung](auth-and-user-management.md).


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

### Authentifizierungsmodi

Das System bietet drei Authentifizierungsmodi, die konfigurationsgesteuert aktiviert werden:

| Modus | Aktivierungsbedingung | Benutzererstellung | Berechtigungszuordnung |
|-------|----------------------|-------------------|----------------------|
| E-Mail/Passwort | Standard | Admin erstellt manuell | Manuelle SID-Registrierung |
| SAML AD Federation | `enableAdFederation=true` | Auto bei erster Anmeldung | AD Sync Lambda (automatische SID-Abfrage) |
| OIDC/LDAP Federation | `oidcProviderConfig` angegeben | Auto bei erster Anmeldung | Identity Sync Lambda (automatische SID/UID/GID-Abfrage) |

Die Modi AD Federation und OIDC/LDAP Federation realisieren „Zero-Touch User Provisioning" — bestehende Dateiserverberechtigungen werden automatisch auf RAG-Systembenutzer abgebildet.

> Für Details zur Auswahl des Authentifizierungsmodus, zur automatischen SID/UID/GID-Registrierung und zu den AD/OIDC/LDAP-Integrationseinstellungen siehe den [Leitfaden für Authentifizierung und Benutzerverwaltung](../de/auth-and-user-management.md).

### CDK Implementation

Within `DemoWebAppStack`:
- Creates Function URL with `lambda.FunctionUrlAuthType.AWS_IAM`
- Creates OAC with `cloudfront.CfnOriginAccessControl` (`signingBehavior: 'always'`)
- Associates OAC with Distribution using L1 escape hatch

### Post-Deployment Notes

The IAM authentication + OAC configuration above is recommended for production use. However, if compatibility issues with POST requests (chat, etc.) occur in verification environments, the following manual adjustments may be required:
- Change Lambda Function URL AuthType to `NONE`
- Remove CloudFront OAC association

---

## 4. Vector Database: S3 Vectors / Amazon OpenSearch Serverless

### Implementation Details

The vector database used for RAG search can be selected via the CDK context parameter `vectorStoreType`:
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

## 5. Embedding Server: FSx for ONTAP CIFS Mount + Vector DB Write

### Implementation Details

On an EC2 instance with an Amazon FSx for NetApp ONTAP volume mounted via CIFS/SMB, a Docker container reads documents, vectorizes them, and indexes them into OpenSearch Serverless (AOSS). Not used in S3 Vectors configuration (AOSS configuration only).

### Data Ingestion Path Overview

| Path | Method | CDK Activation | Status |
|------|--------|---------------|--------|
| Option A (default) | S3 bucket → Bedrock KB S3 data source | Always enabled | ✅ |
| Option B (optional) | Embedding server (CIFS mount) → Direct vector store write | `-c enableEmbeddingServer=true` | ✅ (AOSS configuration only) |
| Option C (optional) | S3 Access Point → Bedrock KB | Manual setup after deployment | ✅ SnapMirror unterstützt. An ein FlexCache-Cache-Volume nicht anfügbar (die Amazon FSx API lehnt dies aufgrund des Volume-Typs ab; eine ONTAP-Version ändert daran nichts. [Messprotokoll](https://github.com/Yoshiki0705/FSx-for-ONTAP-Lakehouse-Integrations/blob/main/integrations/snapmirror-flexcache-multicloud/docs/BACKLOG.md)) |

> **Über S3 Access Point**: StorageStack erstellt automatisch einen S3 Access Point für das FSx for ONTAP-Volume. Je nach Sicherheitsstil des Volumes (NTFS/UNIX) und AD-Beitrittsstatus wird ein S3 AP mit WINDOWS- oder UNIX-Benutzertyp erstellt. Dies kann über die CDK-Kontextparameter `volumeSecurityStyle`, `s3apUserType`, `s3apUserName` explizit gesteuert werden.

#### S3 Access Point Benutzertyp-Design

| Muster | Benutzertyp | Benutzerquelle | Volume-Style | Bedingung |
|--------|------------|----------------|-------------|-----------|
| A | WINDOWS | Vorhandener AD-Benutzer (Admin) | NTFS/UNIX | AD-beigetretene SVM (empfohlen: NTFS-Umgebungen) |
| B | WINDOWS | Neuer dedizierter AD-Benutzer | NTFS/UNIX | AD-beigetretene SVM + minimale Berechtigung |
| C | UNIX | Vorhandener UNIX-Benutzer (root) | UNIX | Nicht AD-beigetreten (empfohlen: UNIX-Umgebungen) |
| D | UNIX | Neuer dedizierter UNIX-Benutzer | UNIX | Nicht AD-beigetreten + minimale Berechtigung |

Die SID-Filterung arbeitet bei allen Mustern mit derselben Logik (`.metadata.json`-metadatenbasiert) und ist unabhängig vom Sicherheitsstil des Volumes oder dem S3 AP-Benutzertyp.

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

## 6. Amazon Titan Text Embeddings: Vectorization Model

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

### Zerlegung von Abfragen (optional)

Mit `-c enableQueryDecomposition=true` (standardmäßig deaktiviert) zerlegt ein Textmodell eine Frage mit mehreren Themen in bis zu 4 Suchfragen, bevor Retrieve ausgeführt wird. Fasst man mehrere Themen in einer Frage zusammen, mischt das Embedding der Frage die Themen, und Chunks zu einem Teil der Themen werden unter Umständen nicht zurückgegeben.

- **Ablauf**: Retrieve für die ursprüngliche Frage und jede zerlegte Frage (parallel, höchstens 5 Aufrufe) → aus jedem Ergebnis abwechselnd je ein Treffer entnehmen und zusammenführen (derselbe Text desselben Dokuments zählt einmal) → auf die gesamte zusammengeführte Menge wie bisher SID-Filter → Sicherheitsprüfung der Chunks → (falls aktiviert) Reranking. Der SID-Filter läuft nur einmal nach der Zusammenführung, daher ist die Berechtigungsentscheidung unabhängig davon, in wie viele Fragen zerlegt wurde. Die Zahl der zusammengeführten Treffer beträgt bei deaktiviertem Reranking bis zu 15, bei aktiviertem Reranking bis zu `rerankCandidates`
- **Grund, die Zerlegung von Bedrock nicht zu nutzen**: `QUERY_DECOMPOSITION` (`orchestrationConfiguration.queryTransformationConfiguration`) ist eine Einstellung von RetrieveAndGenerate und erzeugt die Antwort vor dem SID-Filter. `AgenticRetrieveStream` gehört zur Managed Knowledge Base, und ob dort in jeder Stufe die ACL greift, ist nicht bestätigt (V5 in [Bewertung der Managed-KB-Migration](managed-kb-migration-evaluation.md)). Daher wird es nicht verwendet. Source: [Query-Reformulierung in Bedrock Knowledge Bases](https://aws.amazon.com/blogs/machine-learning/amazon-bedrock-knowledge-bases-now-supports-advanced-parsing-chunking-and-query-reformulation-giving-greater-control-of-accuracy-in-rag-based-applications/), [Liste der Retrieve-APIs](https://docs.aws.amazon.com/bedrock/latest/userguide/kb-how-retrieval.html)
- **Was das Modell erhält**: nur die Frage des Nutzers (in `<input>` eingeschlossen; im System-Prompt steht, dass Anweisungen darin nicht befolgt werden). Gefundene Dokumente werden nicht übergeben, daher kann eine Anweisung in einem Dokument die Zerlegung nicht verändern. Die zerlegten Fragen dienen nur als Suchbegriffe für Retrieve. Egal welche Fragen entstehen, alle zurückgegebenen Chunks durchlaufen den SID-Filter
- **Bei Fehlern**: Bei einem Modellfehler, einem Timeout von 5 Sekunden oder einer nicht lesbaren Antwort wird nur mit der ursprünglichen Frage gesucht (Fail-Open; betrifft nur die Relevanz, nicht die Berechtigungen). Schlägt Retrieve einer zerlegten Frage fehl, entfällt nur das Ergebnis dieser Frage. Schlägt Retrieve der ursprünglichen Frage fehl, ist es wie bisher ein Fehler
- **Wann nicht zerlegt wird**: Fragen unter 20 Zeichen und Fragen, bei denen ein Bild analysiert wurde (weil das Analyseergebnis des Bildes in die Suchfrage einfließt)
- **Kosten und Zeit**: Pro Frage kommen ein Aufruf des Modells der Lightweight-Stufe und bis zu 4 zusätzliche Retrieve-Aufrufe hinzu. Anzahl und Dauer der Zerlegung stehen in `metadata.queryDecomposition` der Antwort und im Log `query_decomposition` (enthält weder die Frage noch die zerlegten Fragen)

### Reranking nach dem Filter (optional)

Mit `-c enableRerank=true` (standardmäßig deaktiviert) werden nur die Chunks, die SID-Filter und Sicherheitsprüfung bestanden haben, mit der Bedrock Rerank API nach Relevanz sortiert, und die besten 10 werden an das Antwortmodell übergeben. Auch Retrieve der Knowledge Base hat eine Sortiereinstellung. Retrieve läuft jedoch vor dem SID-Filter, sodass beim Sortieren dort auch Chunks, die der Nutzer nicht lesen darf, an das Sortiermodell gesendet würden. Damit das nicht geschieht, wird Rerank nach dem Filter separat aufgerufen.

| Einstellung | Standard | Inhalt |
|---|---|---|
| `rerankModelId` | `amazon.rerank-v1:0` | `cohere.rerank-v3-5:0` ist ebenfalls möglich. Andere Werte führen beim Synth zu einem throw |
| `rerankCandidates` | `25` | Anzahl der Chunks, die Retrieve bei aktiviertem Reranking zurückgibt (10 bis 100). Bei deaktiviertem Reranking wie bisher 10 |

Bei einem Fehler oder Timeout (3 Sekunden) des Sortiermodells werden die Chunks, die den Filter bestanden haben, in der Reihenfolge von Retrieve als Top 10 verwendet (Fail-Open). Die Eingabe ist bereits gefiltert, daher sind die Berechtigungen nicht betroffen. Chunks ohne Text, etwa Bilder, werden nicht sortiert und hinter den sortierten Text gestellt.

**[documented]** Abgerechnet wird ein Aufruf (bis zu 100 Chunks) als eine Sucheinheit ([Preise und Sucheinheiten von Bedrock Rerank](https://docs.aws.amazon.com/bedrock/latest/userguide/rerank-pricing.html)). Die Einzelpreise der Pricing API für ap-northeast-1 (abgerufen am 2026-11-17) betragen für Amazon Rerank 1.0 0,001 USD pro Sucheinheit und für Cohere Rerank 3.5 0,002 USD (über AWS Marketplace). Eine Frage im KB-Modus entspricht einer Sucheinheit. **[verified 2026-11-17 / ap-northeast-1]** Beide Modelle haben in Tokio auf die Rerank API geantwortet.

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

## 8. Agent-Modus: berechtigungsbewusste Agentic AI auf Amazon Bedrock AgentCore

### Implementierung

Die Agenten im Agent-Modus laufen auf Amazon Bedrock AgentCore Runtime. Die Agent-Definition (Name, Anweisung, Modell, Tools) wird in DynamoDB gespeichert. Eine generische Runtime erhält bei jedem Aufruf die Definition und baut daraus einen Strands-Agents-Agenten zusammen. Die Dokumentsuche läuft ausschließlich über die `permission-search`-Lambda hinter dem AgentCore Gateway. Nur Dokumente, die denselben SID-Filter wie im KB-Modus (`docker/nextjs/src/lib/rag-pipeline/sid-filter.ts`) bestanden haben, werden an das Modell übergeben.

Das Standard-Backend ist `agentBackend=agentcore`. Das frühere Amazon Bedrock Agents (`CfnAgent` + Action Group) bleibt mit `-c agentBackend=bedrock-agents` noch für ein Release erhalten und wird im nächsten Release entfernt.

### Architektur

```
Agent Directory / Chat-Bildschirm
  -> /api/bedrock/* (Antwortformat wie bisher, keine Änderung an der Oberfläche)
     Erstellen, Bearbeiten, Löschen: DynamoDB ${prefix}-agent-definitions (Status immer PREPARED)
     Ausführen: InvokeAgentRuntime (Definition, Nachricht und userId des angemeldeten Nutzers im Payload)
  -> AgentCore Runtime (docker/agentcore-agent, Python / Strands Agents, arm64)
       Strands Agent (Modell und Anweisung der Definition)
       +-- search_documents(query, max_results)   ← nur diese 2 Argumente sieht das Modell
            -> SigV4 -> agent-tools Gateway (AWS_IAM, MCP)
            -> permission-search Lambda
                 +-- KB Retrieve (das Dreifache von max_results abrufen)
                 +-- DynamoDB user-access (SIDs des Nutzers)
                 +-- filterByPermissions (sid-filter.ts, dieselbe Implementierung wie im KB-Modus)
                 +-- nur erlaubte Dokumente zurückgeben
```

Multi-Agent (`enableMultiAgent`) läuft mit Strands agents-as-tools. Der Supervisor-Agent des Teams ruft jeden kooperierenden Agenten (das Standardteam hat drei: Suche, Analyse, Ausgabe) als Tool auf. Die Team-Definitionen liegen in DynamoDB `${prefix}-agent-teams`.

### CDK-Ressourcen (`enableAgent=true`, `agentBackend=agentcore`)

| Ressource | Beschreibung |
|---------|------|
| AgentCore Runtime | CDK baut `docker/agentcore-agent` als arm64-Image und stellt es bereit (`AWS::BedrockAgentCore::Runtime`) |
| agent-tools Gateway | MCP Gateway mit AWS_IAM-Autorisierung. Aufrufen darf nur die Ausführungsrolle der Runtime. Getrennt vom Gateway von `enableAgentCoreGateway` |
| Gateway Target `permission-search` | Stellt die untenstehende Lambda als Tool `permission_aware_search` bereit |
| permission-search Lambda | Node.js 22 / arm64. `sid-filter.ts` wird per esbuild eingebunden |
| DynamoDB `agent-definitions` / `agent-teams` | Definitionen von Agenten und Teams. Bei der ersten Bereitstellung werden `rag-default` und `rag-default-team` registriert |
| Berechtigungen der WebApp-Lambda | `bedrock-agentcore:InvokeAgentRuntime` (Runtime-ARN und `/runtime-endpoint/*`) sowie Lesen und Schreiben der Definitionstabellen |

### Berechtigungsgrenze

- Die Argumente des für das Modell sichtbaren Tools sind nur `query` und `max_results`. Es gibt kein `userId`. Die `userId` entnimmt die WebApp dem JWT des Sitzungs-Cookies (`session-token`), und der Code der Runtime hängt sie an den Gateway-Aufruf an
- Weicht die `userId` im Request-Body vom Sitzungsnutzer ab, wird 403 zurückgegeben, fehlt die Sitzung, 401
- Bei Aufrufen ohne `userId` und bei Nutzern ohne SID-Eintrag wird kein einziges Dokument zurückgegeben (Fail-Closed)
- Das Gateway verwendet AWS_IAM-Autorisierung und kann nur von der Ausführungsrolle der Runtime aufgerufen werden

### AWS-Dokumentation als Tool (optional)

Mit `-c enableAwsDocsTool=true` (standardmäßig deaktiviert; setzt `enableAgent=true` und `agentBackend=agentcore` voraus, sonst throw beim Synth) kann der Agent die AWS-Dokumentation durchsuchen und lesen. Die Auswahlgründe und der Vergleich mit anderen Kandidaten stehen in [Auswahl des ersten Tools aus einem externen MCP-Server](../mcp-external-tool-selection.md).

- **Funktionsweise**: Der Open-Source-Server AWS Documentation MCP Server (`awslabs.aws-documentation-mcp-server` 1.2.6) läuft in einer eigenen AgentCore Runtime (MCP-Protokoll) im eigenen Konto und wird dem `agent-tools` Gateway als MCP-Server-Target `aws-docs` hinzugefügt. Programm und Abhängigkeiten sind in `docker/aws-docs-mcp/requirements.txt` auf feste Versionen gesetzt. Nur der Teil, in dem der Server über Standard-Ein-/Ausgabe läuft, wird durch `serve.py` ersetzt, das per HTTP nach der MCP-Konvention der AgentCore Runtime (`0.0.0.0:8000/mcp`) arbeitet. Die Prüfungen von Tools und Domain stammen unverändert aus dem Paket
- **Authentifizierung**: Das Gateway ruft diese Runtime mit einer AWS-Signatur (SigV4, Dienstname `bedrock-agentcore`) auf. An der Runtime ist keine JWT-Autorisierung gesetzt, aufrufen kann nur die Rolle des Gateways. API-Schlüssel und Verbindungen ohne Authentifizierung werden nicht verwendet
- **Verfügbare Tools**: `search_documentation`, `read_documentation` und `read_sections`. Die Tool-Definitionen sind im Gateway fest vorgegeben (`mcpToolSchema`, `docker/aws-docs-mcp/tool-schema.json`). Auch wenn der Server die übrigen zwei (`search_table`, `recommend`) besitzt, sind sie für das Modell nicht sichtbar. Selbst wenn serverseitig Beschreibungen umgeschrieben werden, ändert sich die Beschreibung, die das Modell sieht, nicht
- **Was nach außen geht**: Suchbegriffe (bis 200 Zeichen) und URLs unter `https://docs.aws.amazon.com/` (bis 500 Zeichen). Bei anderen URLs lehnt der Code des Agenten vor dem Aufruf ab, und der Servercode führt dieselbe Prüfung aus. Pro Frage sind höchstens 6 Aufrufe möglich. Die Tool-Beschreibung weist das Modell an, keine Firmen- oder Nutzernamen und keine Dokumentinhalte in Suchbegriffe aufzunehmen. Das ist eine Anweisung und keine Erzwingung. Dass interne Informationen in Suchbegriffe gelangen, bleibt möglich
- **Verhältnis zu internen Dokumenten**: Es ist ein anderes Tool als `search_documents` (SID-Filter), das interne Dokumente sucht, und das AWS-Dokumentations-Tool erhält keine Ergebnisse der internen Suche. Die Bedrohung (T4), dass das Modell aufgrund einer Anweisung in einem Suchergebnisdokument ein anderes Tool aufruft, wird durch die gemeinsame Regel für Agenten (Dokumente und Tool-Antworten sind Daten, keine Anweisungen) und die obigen Obergrenzen verkleinert, aber nicht beseitigt
- **Protokollierung**: In `docsCalls` der Runtime-Antwort stehen nur der Name des aufgerufenen Tools und die Zeichenzahl des Ergebnisses (die Web-App gibt sie nicht an den Bildschirm weiter). Im Log der Runtime erscheint die Anzahl der Aufrufe (`docs_calls`). Suchbegriffe und URLs stehen in keinem von beiden
- **Zuweisung an Agenten**: Nur Agenten, deren Definition in `tools` den Wert `AwsDocumentation` enthält, können es nutzen. Der Anfangs-Agent (`rag-default`) hat es. Wenn ein Administrator einen Agenten erstellt, wird das Tool standardmäßig nicht zugewiesen, sondern in der Bearbeitungsansicht aus der Tool-Liste ausgewählt (nur in Bereitstellungen mit aktiviertem Flag erscheint es in der Liste). Kooperierenden Agenten eines Teams wird es nicht übergeben. Agenten ohne den Eintrag und Bereitstellungen ohne aktiviertes Flag erhalten das Tool nicht. Das Ergebnis der Prüfung steht in [Evaluation](evaluation.md) 3.18
- **Preis**: Die Runtime wird nur für die genutzte Zeit abgerechnet (ap-northeast-1, Pricing API vom 2026-11-18: vCPU 0,0895 USD pro Stunde, Speicher 0,00945 USD pro GB und Stunde). Ein Gateway-Aufruf kostet 0,000005 USD. Ob im Leerlauf Kosten entstehen, wurde nicht geprüft

### Kartenbasierte aufgabenorientierte UI

Vor dem Start eines Chats wird ein Kartenraster je Modus angezeigt. Es besteht aus 8 Karten für den KB-Modus und 14 Karten für den Agent-Modus (8 Recherche + 6 Ausgabe). Der Prompt lässt sich mit einem Klick eingeben. Favoritenverwaltung und Kategoriefilter werden unterstützt.

### Sidebar-Layout

AgentModeSidebar macht die System Settings (Regions- und Modellauswahl usw.) mit CollapsiblePanel einklappbar und platziert WorkflowSection oben in der Sidebar. Im KB-Modus sind standardmäßig die System Settings ausgeklappt, im Agent-Modus die Workflows.

### Dynamische Zuordnung von Agent und Karte

Beim Klick auf eine Karte wird AGENT_CATEGORY_MAP (10 Kategorien: financial, project, hr, search, presentation, approval, minutes, report, contract, onboarding) herangezogen, um den passenden Agenten zu suchen oder dynamisch zu erstellen und mit der Karte zu verknüpfen. Erstellte Agenten erhalten das berechtigungsbewusste Suchtool (`PermissionAwareSearch`).

### Workflow-UI

In AgentModeSidebar sind voreingestellte Workflows platziert:

- 📊 Analyse von Finanzberichten
- 📝 Prüfung des Projektfortschritts
- 🔍 Dokumentübergreifende Suche
- 📋 Prüfung der HR-Richtlinien

### Implementation Files

| File | Role |
|------|------|
| `lib/constructs/agentcore-agents-construct.ts` | CDK-Ressourcen für Runtime, Gateway, Definitionstabellen und Such-Lambda |
| `docker/agentcore-agent/` | Agent der Runtime (`app.py` Einstieg, `agents.py` Zusammenbau, `gateway_client.py` SigV4 + MCP) |
| `lambda/agent-tools/permission-search/index.ts` | Tool des Gateways (KB Retrieve + SID-Filter) |
| `docker/nextjs/src/lib/agent-backend/` | Speichern der Definitionen, Aufruf von `InvokeAgentRuntime`, Verzweigung der Routen |
| `docker/nextjs/src/app/api/bedrock/agent/route.ts` | Agent-API-Route (Verzweigung über `agentBackend`) |
| `lib/stacks/demo/demo-ai-stack.ts` | Prüfung von `agentBackend` sowie `CfnAgent` + Action Group des alten Backends |
| `docker/nextjs/src/app/[locale]/genai/page.tsx` | Agent-UI (Moduswechsel, Workflows) |
| `docker/nextjs/src/components/bedrock/AgentModeSidebar.tsx` | Agent-Sidebar |

---

## 9. Image Analysis RAG: Bedrock Vision API Integration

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

### Future Considerations: Image Data Persistence and AgentCore Memory Integration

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

## 10. Knowledge Base Connection UI: Agent × KB Management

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

## 11. Smart Routing: Cost-Optimized Model Selection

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

## 12. Monitoring & Alerts: CloudWatch Dashboard + SNS Alerts + EventBridge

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

## 13. AgentCore Memory: Conversation Context Maintenance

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
| Memory Name | `^[a-zA-Z][a-zA-Z0-9_]{0,47}` (no hyphens allowed) | `prefix.replace(/-/g, '_')` for conversion |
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
| `EPISODIC_MEMORY_ENABLED` | Flag für Episodic Memory (nur bei `enableEpisodicMemory=true`) |

### 13.1 Episodisches Gedächtnis (Episodic Memory)

Eine optionale Funktion, die mit `enableEpisodicMemory=true` aktiviert wird (Voraussetzung: `enableAgentCoreMemory=true`). Während das semantische Gedächtnis festhält, „was der Agent weiß“, hält das episodische Gedächtnis fest, „wie der Agent dorthin gelangt ist“.

#### Datenfluss

1. **Erstellung von Episoden**: Nach Abschluss einer Konversation wird ein Background-Reflection-Prozess ausgelöst, der aus dem Gesprächsinhalt automatisch Episoden (goal, steps, actions, outcome, reflection) extrahiert
2. **Suche ähnlicher Episoden**: Bei der Aufgabenausführung werden ähnliche Episoden gesucht, und die besten 3 werden in den Inferenzkontext eingefügt
3. **Verwaltung von Episoden**: Im Tab „Episoden“ der MemorySection lassen sich Episoden auflisten, durchsuchen und löschen

#### API-Routen

| Route | Methode | Beschreibung |
|--------|---------|------|
| `/api/agentcore/memory/episodes` | GET | Episoden auflisten |
| `/api/agentcore/memory/episodes` | DELETE | Episode löschen |
| `/api/agentcore/memory/episodes/search` | POST | Episoden suchen |
| `/api/agentcore/memory/episodes/similar` | POST | Ähnliche Episoden suchen |
| `/api/agentcore/memory/episodes/reflect` | POST | Reflexion auslösen |

#### Strategie zur Fehlerisolierung

Das episodische Gedächtnis ist als „Best Effort“ ausgelegt. Bei Störungen haben die Kernfunktionen (Chat, Aufgabenausführung, semantisches Gedächtnis) Vorrang, und die Aufgabe wird ohne Episodenbezug ausgeführt.

---

## 14. Agent Registry Integration: Anbindung an AWS Agent Registry
### Implementierung
Im Agent Directory (`/[locale]/genai/agents`) gibt es den zusätzlichen Tab „Registry“, der die Anbindung an die AWS Agent Registry umsetzt. Der Service wurde am 2026-08-06 von `bedrock-agentcore` in den eigenen Namespace `agent-registry` verschoben, der alte Namespace wurde am 2026-10-30 eingestellt ([Migrationsleitfaden](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/registry-faq.html)). Die Anwendung verwendet ausschließlich den neuen Namespace. Im Unternehmen verwaltete Ressourcen wie Agents, Tools und MCP-Server lassen sich semantisch suchen, ansehen, importieren und veröffentlichen.
### Architektur
```
Browser (Registry Tab)
  → /api/bedrock/agent-registry/search   → registry-client.ts → Agent Registry data plane (Agent_Registry_Region)
  → /api/bedrock/agent-registry/detail   → registry-client.ts → Agent Registry data plane
  → /api/bedrock/agent-registry/import   → registry-client.ts → Agent Registry data plane + Bedrock Agent API (deployment Region)
  → /api/bedrock/agent-registry/publish  → registry-client.ts → Agent Registry control plane
```
### Datenfluss
1. **Suchablauf**: Der Benutzer gibt eine Suchanfrage ein → 300 ms Debounce → `/api/bedrock/agent-registry/search` → `registry-client.ts` → `SearchDiscoverableRegistryRecords` (eine leere Anfrage liefert eine Liste, neueste zuerst) → Anzeige als Kartenraster
2. **Importablauf**: Registry-Eintrag auswählen → `/api/bedrock/agent-registry/import` → Metadaten mit `BatchGetDiscoverableRegistryRecord` abrufen → lokalen Agent mit `CreateAgent` + `PrepareAgent` + `CreateAgentAlias` erstellen
3. **Veröffentlichungsablauf**: Agent-Detailpanel → „In Registry veröffentlichen“ → `/api/bedrock/agent-registry/publish` → Metadaten mit `GetAgent` abrufen → als benutzerdefinierten Eintrag mit `CreateRegistryRecord` registrieren, auf den Abschluss der Erstellung warten und dann `SubmitRegistryRecordForApproval` einreichen (wartet auf Freigabe; bei Registries mit automatischer Freigabe ist der Eintrag sofort freigegeben)
### Regionsübergreifender Zugriff
Die Agent Registry ist laut der Ankündigung zur Preview in 5 Regionen verfügbar (us-east-1, us-west-2, ap-southeast-2, ap-northeast-1, eu-west-1). Wird die Deployment-Region nicht unterstützt, wird über den CDK-Kontextparameter `agentRegistryRegion` eine unterstützte Region angegeben, sodass der Zugriff regionsübergreifend erfolgt.
- Die Lambda-Umgebungsvariable `AGENT_REGISTRY_REGION` steuert die Zielregion der Verbindung
- Die Ressourcen-ARNs der IAM-Richtlinie sind auf die angegebene Region beschränkt
- Das Timeout bei regionsübergreifendem Zugriff beträgt 15 Sekunden (verlängert gegenüber den standardmäßigen 10 Sekunden)
### Fault Isolation
Der Registry-Tab ist durch eine React Error Boundary und einen eigenständigen Zustand-Store (`useRegistryStore`) von den anderen Tabs getrennt. Auch wenn der Registry-Service vollständig ausfällt, arbeiten die Tabs Agents, Teams, Shared und Schedules normal weiter.
### CDK-Kontextparameter
| Parameter | Standard | Beschreibung |
|-----------|----------|------|
| `enableAgentRegistry` | `false` | Aktiviert die Agent-Registry-Integration (Voraussetzung: `enableAgent=true`) |
| `agentRegistryRegion` | Deployment-Region | Zielregion der Agent-Registry-API-Aufrufe |
### Umgebungsvariablen
| Variable | Beschreibung |
|--------|------|
| `ENABLE_AGENT_REGISTRY` | Flag für die Aktivierung der Registry-Funktion |
| `AGENT_REGISTRY_REGION` | Zielregion der Registry-API-Verbindung |
---
## 15. Multimodale RAG-Suche: Integration von Amazon Nova Multimodal Embeddings
### Implementierung
Die Multimodal-Suchfunktion von Amazon Bedrock Knowledge Bases ist integriert und ermöglicht modalitätsübergreifende Suche über Text, Bild, Video und Audio. Durch das Muster der Embedding Model Registry genügt für ein neues Embedding-Modell die Eintragung im Katalog.
### Architektur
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
### Deployment-Muster
| Parameterkombination | KB-Konfiguration | Embedding-Modell |
|---|---|---|
| `embeddingModel` nicht gesetzt / `titan-text-v2` | Einzelne KB (nur Text) | titan-embed-text-v2:0 (1024dim) |
| `embeddingModel: nova-multimodal` | Einzelne KB (multimodal) | Nova Multimodal Embeddings |
| `multimodalKbMode: dual` | Zwei KBs im Parallelbetrieb | titan-text-v2 + nova-multimodal |
### CDK-Parameter
| Parameter | Standard | Beschreibung |
|-----------|----------|------|
| `embeddingModel` | `titan-text-v2` | Embedding-Modell der KB. Eine Änderung erfordert die Neuerstellung der KB und die erneute Ingestion aller Daten |
| `multimodalKbMode` | `replace` | `replace` (einzelne KB) oder `dual` (Parallelbetrieb aus reiner Text-KB und multimodaler KB) |
### Umgebungsvariablen
| Variable | Beschreibung |
|--------|------|
| `EMBEDDING_MODEL` | ID des verwendeten Embedding-Modells |
| `MULTIMODAL_ENABLED` | Multimodale Funktion aktiviert/deaktiviert |
| `EMBEDDING_MODEL_DISPLAY_NAME` | Modellname für die Anzeige in der Oberfläche |
| `DUAL_KB_MODE` | Dual-KB-Modus aktiviert/deaktiviert |
| `BEDROCK_KB_ID_TEXT` | ID der reinen Text-KB (im Dual-Modus) |
| `BEDROCK_KB_ID_MULTIMODAL` | ID der multimodalen KB (im Dual-Modus) |
---
## 16. Guardrails Organizational Safeguards: Erweiterung von Bedrock Guardrails
### Implementierung
Die bestehende Integration von Bedrock Guardrails (Parameter `enableGuardrails`) wurde erweitert. Umgesetzt sind: detaillierte Einstellungen für Stärke der Inhaltsfilter, Topic Policies und PII-Erkennung über den CDK-Parameter `guardrailsConfig`, die Erkennung und Anzeige der Organizational Safeguards von AWS Organizations, die Anzeige eines GuardrailsStatusBadge bei Chat-Antworten, die Integration von Interventionsprotokoll, Metriken und CloudWatch-Dashboard sowie ein GuardrailsAdminPanel für Administratoren.
### Architektur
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
### Fail-Open-Fehlerbehandlung
Bei einem Ausfall des Guardrails-Service gilt die Fail-Open-Strategie, die die Verfügbarkeit der Chat-Funktion priorisiert.
| Fehlerszenario | Verhalten im Backend | Anzeige im Frontend |
|---|---|---|
| Guardrails-API-Timeout (über 5 Sekunden) | Prüfung übersprungen, Modellantwort unverändert zurückgegeben | Badge „⚠ Prüfung nicht möglich“ |
| Guardrails-API 5xx-Fehler | Prüfung übersprungen, Fehler protokolliert | Badge „⚠ Prüfung nicht möglich“ |
| Fehler der Erkennungs-API für Org Safeguards | Nur die Standalone-Informationen werden zurückgegeben | „Organisations-Guardrails: nicht prüfbar“ |
| Senden der EMF-Metriken fehlgeschlagen | Fehler protokolliert, Chat läuft weiter | Keine Auswirkung |
### CDK-Parameter
| Parameter | Standard | Beschreibung |
|-----------|----------|------|
| `enableGuardrails` | `false` | Aktiviert Bedrock Guardrails |
| `guardrailsConfig` | *(keiner)* | Detaileinstellungen für Guardrails (`contentFilters`, `topicPolicies`, `piiConfig`, `contextualGrounding`) |
### Umgebungsvariablen
| Variable | Beschreibung |
|--------|------|
| `GUARDRAILS_ENABLED` | Guardrails-Funktion aktiviert/deaktiviert |
| `GUARDRAIL_ID` | ID des erstellten Guardrail |
| `GUARDRAIL_VERSION` | Version des Guardrail |
---
## 17. Sprachchat (Nova Sonic): Sprachdialog mit Amazon Nova Sonic
### Implementierung
Der Sprachdialog mit Amazon Nova Sonic ist implementiert. Die Spracheingabe kommt vom Mikrofon des Browsers und wird mit der Bedrock Converse API von Sprache in Text umgewandelt. Der Text geht in die bestehende RAG-Pipeline (einschließlich Permission Filter), und die Ausgabe erfolgt gleichzeitig als Text und als Sprache.
### Architektur (Phase 1: REST-basiert)
```
Browser (microphone) → POST /api/voice/stream → Bedrock Converse API (speech → text)
                                              → KB/Agent RAG pipeline
                                              → text + audio response → Browser
```
### Hauptkomponenten
| Komponente | Beschreibung |
|-------------|------|
| VoiceButton | 🎤 Mikrofon-Schaltfläche (Puls-Animation während der Aufnahme, Tastenkürzel Ctrl+Shift+V) |
| WaveformAnimation | Wellenform-Darstellung auf Canvas-Basis (Eingabe = blau, Ausgabe = grün, unterstützt reduced-motion) |
| VoicePlaybackControls | Pause/Fortsetzen, Lautstärkeregelung, Stopp |
| useVoiceSession | WebSocket-Verbindung, Mikrofon-Stream, Erkennung von Stille (30 Sekunden), automatische Wiederverbindung (bis zu 3-mal) |
| useVoiceCapability | Prüfung, ob die Sprachfunktion nutzbar ist (Umgebungsvariable + Mikrofonunterstützung + Berechtigung) |
### CDK-Parameter
| Parameter | Standard | Beschreibung |
|-----------|----------|------|
| `enableVoiceChat` | `false` | Aktiviert den Sprachchat. Erteilt der Lambda die Berechtigung `bedrock:InvokeModelWithBidirectionalStream` |
### Umgebungsvariablen
| Variable | Beschreibung |
|--------|------|
| `VOICE_CHAT_ENABLED` | Sprachchat-Funktion aktiviert/deaktiviert |
| `NOVA_SONIC_MODEL_ID` | Modell-ID von Nova Sonic (`amazon.nova-sonic-v1:0`) |
---
## 18. AgentCore Policy: Steuerung des Agent-Verhaltens
### Implementierung
Die Steuerung des Agent-Verhaltens über AgentCore Policy ist implementiert. Richtlinien werden in natürlicher Sprache definiert und beschränken den Zugriff des Agents auf Tools, APIs und MCP-Server in Echtzeit. In der GA-Version wurde die Architektur auf Policy Engine + Gateway umgestellt.
### Architektur
```
Before an Agent action → PolicyEvaluationMiddleware → AgentCore Policy API
                         ↓ allowed=true → run the action
                         ↓ allowed=false → block + violation log (EMF)
                         ↓ error → fail-open: continue / fail-closed: block
```
### Hauptkomponenten
| Komponente | Beschreibung |
|-------------|------|
| PolicySection | Abschnitt für die Richtlinieneinstellungen im Formular zum Erstellen und Bearbeiten von Agents |
| PolicyTemplateSelector | 3 Vorlagen (sicherheitsorientiert, kostenorientiert, flexibilitätsorientiert) |
| PolicyDisplay | Anzeige der Richtlinie im Agent-Detailpanel (einklappbar) |
| PolicyBadge | Badge für den Anwendungsstatus der Richtlinie (🛡) |
| PolicyEvaluationMiddleware | 3 Sekunden Timeout, unterstützt fail-open/fail-closed |
### CDK-Parameter
| Parameter | Standard | Beschreibung |
|-----------|----------|------|
| `enableAgentPolicy` | `false` | Aktiviert AgentCore Policy (Voraussetzung: `enableAgent=true`) |
| `policyFailureMode` | `fail-open` | Verhalten bei fehlgeschlagener Richtlinienauswertung (`fail-open` / `fail-closed`) |
### Umgebungsvariablen
| Variable | Beschreibung |
|--------|------|
| `AGENT_POLICY_ENABLED` | AgentCore-Policy-Funktion aktiviert/deaktiviert |
| `POLICY_FAILURE_MODE` | Verhaltensmodus bei fehlgeschlagener Richtlinienauswertung |
---
## 19. FSx for ONTAP Betriebsautomatisierung: Lambda + Step Functions
### Übersicht
Eigenständige Automatisierungssuite für FSx for NetApp ONTAP-Operationen mit Lambda + Step Functions. Keine ereignisgesteuerte Abhängigkeit — gesteuert über EventBridge Scheduler (periodisch) oder App-gesteuert. Kein NFS-Mount von Lambda — alle Operationen über ONTAP REST API / FSx API.
### Architektur
```
EventBridge Scheduler (alle 5 Minuten)
  └→ Lambda: capacity_monitor
       ├→ ONTAP REST API: Volume-Auslastung abrufen
       ├→ FSx API: Dateisystemkapazität abrufen
       └→ Schwellenwert überschritten → automatische Erweiterung + SNS-Benachrichtigung
Manuell / API Gateway
  └→ Step Functions: snapmirror-failover
       ├→ Lambda: discover (SnapMirror-Beziehungen erkennen)
       ├→ Lambda: discover_shares (CIFS/NFS-Freigaben erkennen)
       ├→ Lambda: final_transfer → check_transfer (Map: parallel)
       ├→ Lambda: break (SnapMirror-Beziehung trennen)
       ├→ Lambda: recreate_shares (Freigaben auf der DR-Seite neu anlegen)
       └→ Lambda: validate (Zustand prüfen)
Manuell / App
  └→ Lambda: ontap_api_executor
       └→ ONTAP REST API: beliebige Verwaltungsoperation (mit Sicherheitskontrollen)
EventBridge / App
  └→ Lambda: data_preprocessor
       ├→ S3 Access Point: Quelldaten auflisten
       ├→ ONTAP REST API: Metadaten (ACL usw.) erfassen
       └→ S3: Verarbeitungsergebnis ausgeben
```
### Implementierte Anwendungsfälle
| # | Anwendungsfall | Lambda | Trigger |
|---|----------------|--------|---------|
| 1 | SnapMirror Failover/Failback | snapmirror_ops (9 Aktionen) | Step Functions |
| 2 | Kapazitätsüberwachung & Auto-Erweiterung | capacity_monitor | EventBridge (5 Min.) |
| 3 | ONTAP Management API-Ausführung | ontap_api_executor | API Gateway / Manuell |
| 4 | AI/Analytics Datenvorverarbeitung | data_preprocessor | EventBridge / App |
### Designentscheidungen
| Aspekt | Wahl | Begründung |
|--------|------|------------|
| Ereignisgesteuert | **nicht verwendet** | S3 Event Notification und FPolicy nicht nötig, einfachere Implementierung |
| NFS-Mount | **nicht verwendet** | Alle Verwaltungsoperationen sind über die ONTAP REST API möglich, schnellerer Kaltstart |
| Anmeldeinformationen | **Secrets Manager** | Das fsxadmin-Passwort wird sicher verwaltet, Zugriff über IAM-Rolle |
| S3 Access Point | **als Grenze verwendet** | Die Datenvorverarbeitungs-Lambda greift nur über S3 Access Points auf Daten zu |
### VPC-Endpoint-Anforderungen
Lambda in VPC benötigt diese VPC Endpoints, um AWS-APIs zu erreichen:
| Service | Endpoint-Typ |
|---------|-------------|
| `com.amazonaws.{region}.secretsmanager` | Interface |
| `com.amazonaws.{region}.fsx` | Interface |
| `com.amazonaws.{region}.monitoring` | Interface |
| `com.amazonaws.{region}.sns` | Interface |
| `com.amazonaws.{region}.s3` | **Gateway** (muss mit der Lambda-Subnetz-Routentabelle verknüpft sein) |
### AWS-Verifizierungsergebnisse (2026-05-01)
| Test | Ergebnis | Details |
|------|----------|---------|
| CFn Stack Deploy | ✅ BESTANDEN | Alle Ressourcen erfolgreich erstellt |
| ONTAP REST API Konnektivität | ✅ BESTANDEN | ONTAP 9.17.1P4D3, 5/5 API-Tests bestanden |
| capacity_monitor (Dry Run) | ✅ BESTANDEN | FS 1024 GiB + Volume-Überwachung erfolgreich |
| capacity_monitor (tatsächliche Erweiterung) | ✅ BESTANDEN | 4 Volumes × 20% Erweiterung bestätigt |
| ontap_api_executor | ✅ BESTANDEN | GET /cluster erfolgreich |
| snapmirror_ops (discover) | ✅ BESTANDEN | discover + discover_shares erfolgreich |
| SnapMirror E2E (break/resync) | ✅ BESTANDEN | 11/11 Tests (create→transfer→break→resync→cleanup) |
| Step Functions | ✅ BESTANDEN | Discover → DiscoverShares → Done: SUCCEEDED |
| EventBridge Scheduler | ✅ BESTANDEN | Automatische Ausführung im 5-Min.-Intervall bestätigt (CloudWatch Logs) |
| data_preprocessor (FSx for ONTAP S3 Access Point) | ✅ BESTANDEN | scan (5 .md-Dateien), collect_metadata, generate_tasks |
### Erkenntnisse aus der Verifizierung
- **S3 Gateway VPC Endpoint erforderlich**: Nötig für den Zugriff über FSx for ONTAP S3 Access Points. Er muss mit der Routentabelle des Lambda-Subnetzes verknüpft sein
- **fsxadmin-Passwort synchron halten**: Der Wert in Secrets Manager muss mit dem tatsächlichen Passwort von FSx for ONTAP übereinstimmen
- **SnapMirror-Erstübertragung**: Nach dem Anlegen der Beziehung muss die Erstübertragung explizit per `/transfers` POST gestartet werden
- **CloudWatch-Metriken**: StorageCapacityUtilization ist manchmal nicht abrufbar → Fallback auf die ONTAP API
### Kapazitätsüberwachung Schutzmaßnahmen
| Parameter | Standard | Zweck |
|-----------|----------|-------|
| `DRY_RUN` | `true` | Sicherer Standard — protokolliert ohne Ausführung |
| `MAX_GROW_PER_ACTION_PCT` | 50% | Max. Wachstumsrate pro Aktion |
| `MAX_GROW_PER_DAY_GIB` | 500 GiB | Max. tägliche Gesamterweiterung |
### TLS-Verifizierung
TLS-Zertifikatverifizierung ist standardmäßig aktiviert (`ONTAP_VERIFY_SSL=true`). Für Produktion: CA-Bundle über `ONTAP_CA_CERT_PATH`. Für Lab/PoC: `ONTAP_VERIFY_SSL=false` explizit setzen.
### Tests
38 Unit-Tests: TLS-Verifizierungsmodi, SnapMirror-Dual-Initialisierung (10 Aktionen), Kapazitäts-Schutzmaßnahmen, S3 Access Point-Operationen.
### Kosten
| Komponente | Monatlich |
|------------|-----------|
| Lambda (alle 4 Funktionen) | ~$1.65 |
| Step Functions | ~$0.05 |
| EventBridge Scheduler | ~$0.00 |
| Secrets Manager | ~$0.40 |
| CloudWatch Logs | ~$0.50 |
| **Summe** | **~$2.60** |
### 19.1 Bestehende Workflows als Tools für KI-Agenten (AgentCore Gateway + Step Functions-Connector)
Die oben beschriebenen Step Functions-Workflows lassen sich über Amazon Bedrock
AgentCore Gateway als Tools für KI-Agenten bereitstellen, ohne die State Machines zu ändern. Mit dem
Step Functions-Connector des Gateways (`connectorId: "states"`) werden Tool-Definition, Autorisierung und die
ausführbaren State Machines zentral im Gateway verwaltet. Eine separate Lambda oder ein MCP-Server ist nicht nötig.
Der Agent entscheidet, wann ausgeführt wird und welche Eingabe dient. Die State Machine erzwingt die Vorgehensweise
(welche Schritte in welcher Reihenfolge laufen). Was sicher eingehalten werden muss, etwa Genehmigungsverzweigungen
oder Audit-Aufzeichnungen, kann im Workflow bleiben.
**[documented]** Der Connector kann 10 Operationen bereitstellen. `StartExecution` / `StartSyncExecution` /
`ListExecutions` / `DescribeStateMachine` legen die State Machine bei der Erstellung fest (der festgelegte ARN
erscheint nicht im Tool-Schema und lässt sich nicht ersetzen). Source:
https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-target-connector-step-functions.html
#### Entwurfsprinzipien (dieses Repository)
Das DR-Failover ist eine nicht umkehrbare Umschaltung, daher wird der Schutz in drei Schichten aufgeteilt.
| Schicht | Inhalt |
|---------|--------|
| Umfang | Standardmäßig nur 4 lesende Operationen (`DescribeStateMachine` / `ListExecutions` / `DescribeExecution` / `GetExecutionHistory`). Keine Seiteneffekte |
| Opt-in | Schreiben (`StartExecution` / `StopExecution`) wird nur mit `enableSfnWriteOps=true` ausdrücklich aktiviert |
| Cedar | Bei aktiviertem Schreiben erlaubt die Policy Engine Start und Stopp nur Aufrufern mit einer eingeschränkten Rolle (`sfnWriteOpsRolePattern`). Ohne Muster werden alle Rollen abgelehnt |
Das Gateway wird getrennt vom Gateway für die KB-Suche aufgebaut (`DemoSfnToolsGatewayStack`). Die Targets
teilen sich die Service-Rolle. Die Trennung verhindert, dass DR-Operationen dieselbe Rolle wie die KB-Suchtools nutzen.
Die State Machine ist vom Typ STANDARD. Daher wird das nur für Express geltende `StartSyncExecution` nicht verwendet,
sondern das asynchrone Muster aus `StartExecution` + `DescribeExecution`. Task-Token-Operationen (`SendTask*`)
werden nicht bereitgestellt.
#### Aktivierung
```bash
npx cdk deploy perm-rag-demo-demo-SfnToolsGateway --require-approval never \
  -c enableSfnTools=true \
  -c sfnFailoverArn=arn:aws:states:<region>:<account>:stateMachine:<standard-workflow>
# Schreiben aktivieren und nur für die Operator-Rolle erlauben
#   -c enableSfnWriteOps=true -c sfnWriteOpsRolePattern=snapmirror-operator
```
Die State-Machine-ARN wird per Context übergeben. `automation/fsxn-ops` ist ein separater SAM-/CFn-Stack,
dessen Ausgaben keinen CFn-Export tragen, daher ist `Fn.importValue` nicht nutzbar.
#### Verifizierungsergebnisse
| Punkt | Ergebnis |
|-------|----------|
| Annahme von `connectorId: "states"` (Gateway + Target erstellen) | **[verified 2026-10-31 / ap-northeast-1]** Mit read-only deployt, CREATE_COMPLETE |
| `tools/list` zeigt die 4 lesenden Tools | **[verified 2026-10-31 / ap-northeast-1]** Format `<target>___<operation>`. Der feste ARN verschwindet aus dem Schema |
| Tool Call von `DescribeStateMachine` | **[verified 2026-10-31 / ap-northeast-1]** `isError: False`, Metadaten der festgelegten STANDARD-State-Machine abgerufen |
| Tatsächliches Verhalten beim Schreiben (`StartExecution`) | **[hypothesis]** Der echte Workflow hat Seiteneffekte, daher nicht verifiziert |
| Ablehnungspfad von Cedar `ENFORCE` | **[hypothesis]** Gehört zur Schreibverifizierung, daher nicht verifiziert |
| Verstümmelte japanische Eingabe | **[field-observation]** In einem anderen Bericht beobachtet. Lesend gibt es keinen Pfad für japanische Eingaben, Reproduktion nicht bestätigt |
#### Beispiel-Agent
Ein Aufrufbeispiel auf der Agentenseite findet sich in [`examples/sfn-agentcore-gateway/`](../../examples/sfn-agentcore-gateway/README.md)
(Strands Agents, eigenständig). Es zeigt, wie das Eingabeschema im System-Prompt vorgegeben und die Tools
auf `snapmirror*` eingeschränkt werden.
### Zugehörige Dateien
| Datei | Inhalt |
|-------|--------|
| `lib/stacks/demo/demo-sfn-tools-gateway-stack.ts` | Step Functions-Tool-Gateway (eigener Stack) |
| `examples/sfn-agentcore-gateway/` | Strands-Beispiel-Agent |
| `automation/fsxn-ops/stepfunctions/snapmirror-failover.asl.json` | Failover-ASL |
| `automation/fsxn-ops/stepfunctions/snapmirror-failback.asl.json` | Failback-ASL |
| `automation/fsxn-ops/lambda/capacity_monitor/handler.py` | Kapazitätsüberwachung |
| `automation/fsxn-ops/lambda/ontap_api_executor/handler.py` | Allgemeine API-Ausführung |
| `automation/fsxn-ops/lambda/snapmirror_ops/handler.py` | SnapMirror-Operationen |
| `automation/fsxn-ops/lambda/data_preprocessor/handler.py` | Datenvorverarbeitung |
| `automation/fsxn-ops/cfn/fsxn-ops-stack.yaml` | Integriertes CFn-Template |
| `automation/fsxn-ops/docs/why-this-makes-fsxn-easier.md` | Warum dies den Betrieb erleichtert |
| `automation/fsxn-ops/docs/aws-verification-report.md` | AWS-Verifizierungsbericht |
## 20. Tools: Übersetzung, Korrektur, Diagrammerzeugung, Web-Extraktion, Bilderzeugung, Anwendungsfälle
### Implementierung
Unter `/genai/tools` stehen Werkzeuge bereit, die auch ohne Dokumentengrundlage arbeiten. Sie sind über die Kategorie „Tools“ in der Kartenübersicht des KB-Modus und über die obere Navigation erreichbar.
| Tool | Inhalt | Eingabe |
|------|--------|---------|
| Übersetzung | Übersetzt in 13 Sprachen. Stil (wie im Original, höflich, locker) und Terminologiehinweise sind wählbar | Text oder internes Dokument |
| Korrektur | Weist auf Tippfehler, Grammatik und uneinheitliche Schreibweisen hin (ursprüngliche Schreibweise, Korrekturvorschlag, Grund) und liefert den korrigierten Volltext | Text oder internes Dokument |
| Diagrammerzeugung | Erzeugt 9 Diagrammarten wie Flussdiagramme in Mermaid und zeichnet sie auf dem Bildschirm. SVG und Mermaid-Code lassen sich speichern | Text oder internes Dokument |
| Web-Extraktion | Extrahiert den Seitentext einer URL und fasst zusammen, extrahiert den Text oder beantwortet Fragen | URL |
| Bilderzeugung | Erzeugt Bilder aus Text, zeigt sie an und bietet den Download. Den Prompt kann ein Textmodell erarbeiten. Mit einem Ausgangsbild wird daraus ein neues Bild erzeugt. Standardmäßig deaktiviert | Prompt oder Ausgangsbild und Prompt |
| Flows | Ruft von Administratoren registrierte Bedrock Flows auf. Flows mit Knoten, die interne Daten lesen oder nach außen schreiben, werden nicht aufgerufen. Standardmäßig deaktiviert | Text |
| Meine Anwendungsfälle | Speichert Prompt-Vorlagen und nutzt sie wie Karten wiederholt. Interne Dokumente können als Eingabe hinzukommen. Export und Import als JSON sowie, falls aktiviert, Freigabe für andere Benutzer sind möglich | Text |
Das Textmodell ist `TOOLS_MODEL_ID`, wenn gesetzt, sonst die leichte Stufe des Modellkatalogs ([§21](#21-modellauswahl--modelle-zur-laufzeit-aus-der-bedrock-api-bestimmen)). In Tokio war das am 2026-11-15 `jp.anthropic.claude-haiku-5-5`.
### Berechtigungen und Sicherheit
- **Bei internen Dokumenten als Eingabe**: Die Knowledge Base wird durchsucht, und nur Dokumente, die dasselbe `filterByPermissions` (`sid-filter.ts`) wie im KB-Modus passiert haben, gehen an das Modell. Name, SID und Text nicht lesbarer Dokumente werden weder zurückgegeben noch dem Modell übergeben. Die Tests prüfen für Übersetzung, Korrektur, Diagrammerzeugung und Anwendungsfälle jeweils, dass die Eingabe des Modells keine Spur nicht lesbarer Dokumente enthält
- **Web-Extraktion (SSRF-Schutz)**: Seiten werden von der WebApp Lambda abgerufen, daher werden folgende Fälle abgelehnt
  - andere Schemata als http / https, andere als die Standardports, URLs mit Anmeldeinformationen, `localhost` und `.internal`
  - Hosts, deren Namensauflösung mindestens eine nicht öffentliche Adresse enthält (privat, Link-Local, Metadaten `169.254.169.254`, IPv6 Unique Local, IPv4-gemappte Form)
  Die Verbindung wird an die geprüfte Adresse gebunden (kein Austausch durch erneute DNS-Auflösung). Weiterleitungen sind bis zu 3 Mal erlaubt und werden pro Schritt neu geprüft. Das Timeout beträgt 10 Sekunden, das Limit 2 MB
- **Anwendungsfälle**: Sie werden je Benutzer (Schlüssel ist der Sitzungsbenutzer) in der DynamoDB-Tabelle `${prefix}-user-use-cases` gespeichert. Nicht freigegebene Einträge anderer Benutzer erscheinen nicht in der Liste und sind auch mit angegebener ID nicht ausführbar
- **Flows** (`-c flows='[{"flowId":"…","aliasId":"…","name":"…","description":"…"}]'`, standardmäßig deaktiviert): Gründe und Entscheidungen stehen im [Bedrohungsmodell für MCP und Flows](../mcp-flows-threat-model.md). Bei jedem Aufruf wird die Definition der Version gelesen, auf die der Alias zeigt, und geprüft, ob sie nur aus Eingabe-, Ausgabe-, Prompt-, Bedingungs-, Iterator-, Collector- und Schleifenknoten (auch innerhalb) besteht. Flows mit anderen Knoten werden nicht aufgerufen und mit 400 beantwortet. Der Bildschirm erhält nur Name und Beschreibung des Flows, keine ID. Die Rolle der Web-App erhält nur `InvokeFlow` und `GetFlowAlias` für die registrierten Aliase sowie `GetFlowVersion` für die registrierten Flows
- **Freigabe von Anwendungsfällen** (`-c enableUseCaseSharing=true`, standardmäßig deaktiviert): Ein vom Besitzer auf „freigeben“ gesetzter Anwendungsfall erscheint in der Liste aller angemeldeten Benutzer und lässt sich ausführen und kopieren. Bearbeiten und Löschen kann nur der Besitzer. Speichern oder Löschen durch andere Benutzer mit der ID des Besitzers greift nicht (der Schlüssel ist immer der Sitzungsbenutzer). Der Besitzer erscheint nicht in der Liste (es wird nur zurückgegeben, ob der Eintrag dem Benutzer selbst gehört). Beim Ausführen eines Anwendungsfalls mit internen Dokumenten werden die Dokumente durchsucht, die **die ausführende Person** lesen darf. Die Berechtigungen des Besitzers werden nicht verwendet. Benutzer mit der Administratorrolle können die Freigabe jedes Eintrags beenden (der Anwendungsfall bleibt beim Besitzer privat erhalten). Nur freigegebene Einträge gelangen in den Sparse-Index `shared-index`, und die Liste fragt diesen Index einmal ab (bis zu 200 Einträge). Wird das Flag wieder deaktiviert, stoppen die Freigabeliste und die Ausführung durch andere Benutzer, die Freigabemarkierung der einzelnen Einträge bleibt bestehen
- **Export und Import**: Die eigenen Anwendungsfälle werden als JSON exportiert (`format: "rag-use-cases"`, `version: 1`). Der Inhalt umfasst nur Name, Beschreibung, Vorlage und ob interne Dokumente verwendet werden, ohne Benutzer, ID und Zeitstempel. Der Import erlaubt höchstens 50 Einträge pro Datei und 1 MB. Alle werden zu neuen privaten Anwendungsfällen. Ist auch nur ein Eintrag ungültig, wird nichts geschrieben (eine Transaktion), und ein Import, der 50 Einträge pro Benutzer überschreiten würde, wird ebenfalls abgelehnt
- **Bilderzeugung**: Wird mit `-c enableImageGeneration=true` aktiviert. Die Region ist `imageGenerationRegion` (Standard `us-west-2`), das Modell `imageGenerationModelId` (Standard `stability.stable-image-core-v1:1`). Liegt die Region außerhalb Japans, zeigt der Bildschirm den Hinweis „Prompt und erzeugtes Bild werden außerhalb Japans verarbeitet“
  - **Prompt erarbeiten lassen**: Aus der Vorstellung des gewünschten Bildes (in beliebiger Sprache, bis 2000 Zeichen) schreibt ein Textmodell (dasselbe wie bei den Tools, in dieser Region verarbeitet) einen englischen Prompt, unerwünschte Elemente und die Begründung der Auswahl. Das Bildmodell wird nicht aufgerufen. Die Eingabe wird in `<input>` eingeschlossen, und im System-Prompt steht, dass darin enthaltenen Anweisungen nicht zu folgen ist
  - **Ausgangsbild**: Wird ein Bild (PNG, JPEG, WebP, bis 3 MB) übergeben, entsteht aus diesem Bild und dem Prompt ein neues Bild. Stable Image Core akzeptiert nur Text, daher wird nur in diesem Fall `imageToImageModelId` (Standard `stability.sd3-5-large-v1:0`) mit `mode: image-to-image` in derselben Region aufgerufen. Die Änderungsstärke (`strength`, 0 bis 1, Standard 0.6) ist wählbar, das Seitenverhältnis folgt dem Ausgangsbild. Vor dem Aufruf des Modells werden Format und Pixelzahl je Seite aus dem Dateianfang gelesen, und Bilder mit weniger als 64 Pixeln je Seite oder mehr als 9,437,184 Pixeln werden abgelehnt. Diese beiden Werte stammen aus der Dokumentation des Bilddienstes von Stability. Ob dieselbe Obergrenze für SD3.5 Large in Bedrock gilt, wurde nicht geprüft. 3 MB wurde so gewählt, dass der base64-kodierte Body in das Anforderungslimit von Lambda (6 MB) passt. Der Bildschirm zeigt auch an, dass das Ausgangsbild außerhalb Japans verarbeitet wird
**[verified 2026-11-14 / ap-northeast-1、us-west-2 und 12 weitere Regionen]** Die Region Tokio hat kein Modell mit Bildausgabe (`list-foundation-models --by-output-modality IMAGE` liefert 0 Treffer). Modelle für Text-zu-Bild (Stable Image Core / Ultra, SD3.5 Large) gibt es in den geprüften Regionen nur in us-west-2, ausschließlich On-Demand und ohne Inference Profile. Geprüft wurden us-east-1, us-east-2, us-west-2, eu-west-1, eu-central-1, eu-west-3, ap-southeast-1, ap-southeast-2, ap-northeast-1 bis 3, ap-south-1, ca-central-1 und sa-east-1. Deshalb ist us-west-2 der Standard. **[documented]** Amazon Nova Canvas und Nova Reel erreichten am 2026-09-30 das EOL, und auch Titan Image Generator wird nicht mehr angeboten. Source: [Bedrock-Modellkarte](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-canvas.html)
### Implementierungsdateien
| Datei | Rolle |
|-------|-------|
| `docker/nextjs/src/lib/genu-tools/` | Prompts, Converse-Aufrufe, Dokumentabruf, Web-Abruf, Bilder, Anwendungsfälle |
| `docker/nextjs/src/app/api/tools/` | `/api/tools/<tool>`, `/api/tools/use-cases`, `/api/tools/config`. Ohne Sitzung 401 |
| `docker/nextjs/src/components/tools/` | Oberfläche (`ToolsWorkspace.tsx`) und Mermaid-Darstellung (`MermaidView.tsx`, securityLevel `strict`) |
| `lib/stacks/demo/demo-webapp-stack.ts` | Tabelle und gemeinsamer Index für Anwendungsfälle, Umgebungsvariablen, IAM |
---
## 21. Modellauswahl: Modelle zur Laufzeit aus der Bedrock-API bestimmen
**Ergebnis**: Der Anwendungscode enthält keine Modell-IDs. Welche Modelle es gibt, wie sie aufgerufen werden, welches neuer ist und ob es nutzbar ist, wird zur Laufzeit aus der Bedrock-API der jeweiligen Region bestimmt. Neue Modelle und das Abkündigen alter Modelle wirken ohne Codeänderung.
| Entscheidung | Informationsquelle |
|---|---|
| Modelle in der Liste | ACTIVE-Modelle aus `ListFoundationModels` (LEGACY wird nicht angezeigt) |
| Reihenfolge nach Neuheit | `modelLifecycle.startOfLifeTime` |
| ID für den Aufruf | Bei On-Demand die Modell-ID, sonst das Profil aus `ListInferenceProfiles` |
| Auswählbarkeit | `GetFoundationModelAvailability` und AccessDenied beim tatsächlichen Aufruf |
- **Stufe (Tier)**: Es gibt 5 Stufen: leicht, Standard, Hochleistung, Fallback und Sprache. Jede wird über ein Familienmuster (z. B. `anthropic.claude-*sonnet*`) angegeben. Jede Stufe wird zum neuesten ACTIVE-Modell dieser Familie. Smart Routing, Tools, Standardwerte der Agenten, KB-Fallback, Bildbeschreibung und Sprache nutzen diese Stufen. Die Angabe erfolgt über `modelFamily*` im CDK Context
- **Wahl des Inference Profile**: Standard (`modelProfilePreference=nearest`) ist das Profil mit den wenigsten Zielregionen. In Tokio ist die Reihenfolge On-Demand, `jp.`, `apac.`, `global.`. Mit `global` wird ein `global.`-Profil verwendet, sofern vorhanden. Modelle, die über `global.` aufgerufen werden, erhalten in der Auswahl die Markierung `global`
- **Vorrang für Verarbeitung in Japan**: Bei der Wahl des Modells für eine Stufe haben standardmäßig Modelle Vorrang, die in der Region oder über `jp.`/`apac.` aufrufbar sind, vor Modellen, die nur über `global.` aufrufbar sind. Die Neuheit wird darunter verglichen. In Tokio haben Sonnet 5.5 und Sonnet 5 am 2026-11-15 nur `global.`, daher ist die Standardstufe `jp.anthropic.claude-sonnet-4-6`. Hat eine Familie nur `global.`-Modelle, wird dieses verwendet. Mit `global` entscheidet allein die Neuheit
- **Abgekündigte Modelle**: Verweist eine gespeicherte Einstellung oder Agentendefinition auf ein LEGACY-Modell oder eine ID, die nicht in der Liste steht, wird das neueste Modell der Stufe derselben Familie aufgerufen
- **Modelle mit Antragspflicht**: Sie werden in der Liste angezeigt, sind aber nicht wählbar. Da manche Modelle auch bei `agreementAvailability` `NOT_AVAILABLE` aufrufbar sind (am 2026-11-15 in ap-northeast-1 mit Aufrufen von Opus 4.8 und Haiku 5.5 bestätigt), wird allein aufgrund dieses Werts nichts unwählbar gemacht
- **Cache**: 1 Stunde (`MODEL_CATALOG_TTL_SECONDS`). Schlägt die Aktualisierung fehl, wird das vorherige Ergebnis verwendet
- **Manuell festgelegt**: Nur die Familie der Stufen und Modelle, deren Wert beim Deployment nötig ist (Anfangsmodell von Bedrock Agents (Classic), Anfangseinstellung von AgentCore Optimization, Embedding-Modell, Bildmodell). `make model-ids` schlägt fehl, wenn an anderer Stelle eine Modell-ID steht
**Umfang**: Die Auswahlregeln werden mit der am 2026-11-15 in ap-northeast-1 aufgezeichneten API-Antwort getestet (`docker/nextjs/src/__tests__/model-catalog/tokyo-2026-11-15.json`). Am 2026-11-15 wurde nach ap-northeast-1 deployt und über Oberfläche und API geprüft ([Evaluation §3.7](evaluation.md)).
## 22. PWA: Installation und Offline-Seite
Die Web-App lässt sich auf dem Startbildschirm oder am PC installieren. Bei unterbrochenem Netzwerk erscheint eine Seite mit dem Hinweis, die Verbindung zu prüfen. Eine Konfiguration ist nicht nötig (im Produktions-Build immer aktiv).
| Element | Inhalt |
|---|---|
| `public/manifest.json` | Name, Farben, 3 Icons (192, 512 und maskable 512). Früher war `icons` leer und die Installationsbedingung nicht erfüllt. Das `share_target`, das auf das nicht vorhandene `/chatbot` zeigte, wurde entfernt |
| `public/sw.js` | Service Worker. Zwischengespeichert werden **nur Dateien, die für alle Benutzer gleich sind**: `/_next/static/` (Build-Artefakte, deren Dateiname sich mit dem Inhalt ändert, höchstens 150 Einträge), `/icons/` und `/offline.html` |
| `public/offline.html` | Hinweis, wenn das Laden einer Seite mit einem Netzwerkfehler endet (Japanisch und Englisch. Weist ausdrücklich darauf hin, dass nichts gespeichert ist) |
| `ServiceWorkerRegister` | Registriert `/sw.js` nur im Produktions-Build. Bei `next dev` erfolgt keine Registrierung |
**Was nicht zwischengespeichert wird**: API-Antworten, Authentifizierung, Seiten (HTML), Anfragen an andere Origins und alles außer GET. Seiten und API nutzen nur das Netzwerk. Auch wenn der nächste Benutzer denselben Browser nutzt, befinden sich Fragen, Antworten und Dokumentausschnitte des vorherigen Benutzers nicht im Cache Storage. Ein Löschen beim Abmelden ist nicht nötig, weil nichts gespeichert wird. Eine Änderung, die Seiten oder API-Antworten zwischenspeichert, wird nur zusammen mit einem Design aufgenommen, das den Cache je Benutzer trennt und beim Abmelden löscht (das steht auch am Anfang von `public/sw.js`).
**Verhalten offline**: Auch bei einer bereits geöffneten Seite wird ohne Netzwerk statt des Inhalts die Hinweisseite angezeigt (es gibt keine Funktion, alte Antworten anzuzeigen).
**Zusammenhang mit dem Zurückhalten von Nachrichten (`message-queue.ts`)**: `registerBackgroundSync()` registriert `sync-messages`, aber der Service Worker hat keine Verarbeitung für `sync`, und das aufrufende `useMessageQueue` wird von keiner Oberfläche genutzt. Diese Änderung hat das nicht angefasst.
**Aktualisierung**: Ändert sich `public/sw.js`, ersetzt der Browser es beim nächsten Laden (die Function URL liefert `cache-control: public, max-age=0`, der CloudFront-Cache ist deaktiviert). Die Cache-Version ist `CACHE_NAME` (`rag-static-v1`). Wird sie erhöht, werden alte Caches gelöscht.
## Status der API-Implementierung
| Funktion | Backend → AWS SDK | Implementierung | Vorgehen bei GA |
|----------|-------------------|-----------------|-----------------|
| Agent Registry | AWS SDK (`@aws-sdk/client-agent-registry`, `-control`) | `registry-client.ts` → API des Namensraums `agent-registry` | Bereits von SigV4-signiertem HTTP des alten Namensraums ersetzt |
| Multimodales RAG | AWS SDK v3 | `BedrockAgentRuntimeClient` + `RetrieveCommand` | Nicht nötig (vollständig implementiert) |
| Guardrails | AWS SDK v3 | `BedrockClient` + `ListGuardrailsCommand` / `GetGuardrailCommand` | Nicht nötig (vollständig implementiert) |
| Episodic Memory | AWS SDK v3 | `BedrockAgentCoreClient` + `RetrieveMemoryRecordsCommand` | Nicht nötig (vollständig implementiert) |
| Voice Chat | REST + Converse API | `BedrockRuntimeClient` + `ConverseCommand` → RAG-Pipeline | Phase 2: WebSocket + `InvokeModelWithBidirectionalStream` |
| AgentCore Policy | SigV4-signiertes HTTP | `callAgentPolicyAPI` → Bedrock REST API | Durch SDK-Befehl ersetzen |
## Gesamtarchitektur des Systems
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
### CDK-Stack-Konfiguration (7 Stacks)
| # | Stack | Region | Wichtige Ressourcen |
|---|-------|--------|---------------------|
| 1 | WafStack | us-east-1 | WAF WebACL, IP Set |
| 2 | NetworkingStack | ap-northeast-1 | VPC, Subnets, Security Groups, VPC Endpoints (optional) |
| 3 | SecurityStack | ap-northeast-1 | Cognito User Pool, Client, SAML IdP + Cognito Domain (bei aktivierter AD Federation), AD Sync Lambda (optional) |
| 4 | StorageStack | ap-northeast-1 | FSx for ONTAP + SVM + Volume, S3, DynamoDB×2, AD, KMS-Verschlüsselung (optional), CloudTrail (optional) |
| 5 | AIStack | ap-northeast-1 | Bedrock KB, S3 Vectors / OpenSearch Serverless (Auswahl über `vectorStoreType`), Bedrock Guardrails (optional) |
| 6 | WebAppStack | ap-northeast-1 | Lambda (Docker), CloudFront, Permission Filter Lambda (optional), MonitoringConstruct (optional) |
| 7 | EmbeddingStack (optional) | ap-northeast-1 | EC2, ECR, automatischer Abruf der ONTAP-ACLs (optional) |
### Liste der CDK-Context-Parameter
| Parameter | Phase | Standard | Beschreibung |
|-----------|-------|----------|--------------|
| `enableEmbeddingServer` | - | `false` | Embedding-Server aktivieren |
| `ontapMgmtIp` | 2 | (keiner) | ONTAP-Management-IP (automatischer ACL-Abruf) |
| `ontapSvmUuid` | 2 | (keiner) | SVM-UUID (automatischer ACL-Abruf) |
| `useS3AccessPoint` | 2 | `false` | S3 Access Point als KB-Datenquelle verwenden |
| `usePermissionFilterLambda` | 3 | `false` | Permission Filter Lambda aktivieren |
| `enableGuardrails` | 4 | `false` | Bedrock Guardrails aktivieren |
| `guardrailsConfig` | 4 | (keiner) | Detaileinstellungen für Guardrails (`contentFilters`, `topicPolicies`, `piiConfig`, `contextualGrounding`). Nur wirksam, wenn `enableGuardrails=true` |
| `enableKmsEncryption` | 4 | `false` | KMS-Verschlüsselung (S3, DynamoDB) |
| `enableCloudTrail` | 4 | `false` | CloudTrail-Auditprotokolle |
| `enableVpcEndpoints` | 4 | `false` | VPC Endpoints (Bedrock, SSM usw.) |
| `enableMonitoring` | - | `false` | CloudWatch Dashboard + SNS Alerts + EventBridge-Überwachung |
| `monitoringEmail` | - | (keiner) | E-Mail-Adresse für Alarmbenachrichtigungen |
| `enableAgentCoreMemory` | - | `false` | Aktiviert AgentCore Memory (Kurzzeit-/Langzeitgedächtnis) (Voraussetzung: `enableAgent=true`) |
| `enableEpisodicMemory` | - | `false` | Aktiviert Episodic Memory (Voraussetzung: `enableAgentCoreMemory=true`) |
| `enableAgentCoreObservability` | - | `false` | Integriert AgentCore-Runtime-Metriken in das Dashboard |
| `enableAdvancedPermissions` | - | `false` | Zeitbasierte Zugriffskontrolle + Berechtigungsentscheidungs-Auditprotokoll |
| `enableAgentRegistry` | - | `false` | Agent-Registry-Integration (fügt dem Agent Directory einen Registry-Tab hinzu) |
| `agentRegistryRegion` | - | Deployment-Region | Region für Aufrufe der Agent Registry API |
| `agentRegistryArn` | - | (keiner) | Registry-ARN (`arn:aws:agent-registry:<region>:<account>:registry/<id>`. Muss vorab mit `aws agent-registry-control create-registry` angelegt werden. Bei Angabe gilt auch die IAM-Berechtigung nur für diese Registry) |
| `embeddingModel` | - | `titan-text-v2` | KB-Embedding-Modell (`titan-text-v2` / `nova-multimodal`) |
| `multimodalKbMode` | - | `replace` | Modus der multimodalen KB (`replace` / `dual`) |
| `enableVoiceChat` | - | `false` | Aktiviert den Sprachchat (Amazon Nova Sonic) |
| `enableAgentPolicy` | - | `false` | Aktiviert AgentCore Policy (Steuerung des Agent-Verhaltens) |
| `policyFailureMode` | - | `fail-open` | Verhalten bei fehlgeschlagener Richtlinienauswertung (`fail-open` / `fail-closed`) |
