# Permission-Aware RAG 시스템 — 구현 개요

**🌐 Language:** [日本語](../implementation-overview.md) | [English](../en/implementation-overview.md) | **한국어** | [简体中文](../zh-CN/implementation-overview.md) | [繁體中文](../zh-TW/implementation-overview.md) | [Français](../fr/implementation-overview.md) | [Deutsch](../de/implementation-overview.md) | [Español](../es/implementation-overview.md)

**작성일**: 2026-03-25  
**버전**: 3.4.0

---

## 개요

이 시스템은 Amazon FSx for NetApp ONTAP과 Amazon Bedrock을 결합한 RAG(Retrieval-Augmented Generation) 챗봇 시스템으로, 파일 접근 권한(SID) 기반 필터링을 제공합니다. 사용자별 NTFS ACL 정보를 메타데이터로 관리하고, 검색 결과를 실시간으로 필터링하여 안전한 문서 검색과 AI 기반 답변 생성을 가능하게 합니다.

모든 인프라는 AWS CDK(TypeScript)로 정의되며, `npx cdk deploy --all`로 한 번에 배포할 수 있습니다.

---

## 1. 챗봇 애플리케이션 — AWS Lambda 기반 Next.js RAG 챗봇

### 구현 상세

Next.js 15(App Router)로 구축된 RAG 챗봇 애플리케이션이 AWS Lambda Web Adapter를 통해 서버리스로 실행됩니다.

### 아키텍처

```
Browser → CloudFront → Lambda Function URL → Lambda Web Adapter → Next.js (standalone)
```

### 기술 스택

| 레이어 | 기술 |
|--------|------|
| 프레임워크 | Next.js 15 (App Router, standalone output) |
| UI | React 18 + Tailwind CSS |
| 인증 | Amazon Cognito (JWT) |
| AI/RAG | Amazon Bedrock Knowledge Base Retrieve API + Converse API |
| 런타임 | Lambda Web Adapter (Rust) + Docker Container |
| CDN | Amazon CloudFront |

### 주요 기능

- **RAG 검색**: Bedrock Knowledge Base를 통한 벡터 검색 수행 및 관련 문서를 참조한 답변 생성
- **SID 필터링**: 사용자 SID 정보에 기반한 검색 결과 필터링 (섹션 7에서 상세 설명)
- **KB/Agent 모드 전환**: 헤더 토글을 통해 KB 모드(문서 검색)와 Agent 모드(다단계 추론) 간 전환
- **카드 기반 태스크 지향 UI**: 채팅 시작 전 KB 모드에서는 목적별 카드(문서 검색, 요약 작성, 퀴즈 생성 등), Agent 모드에서는 워크플로우 카드(재무 분석, 프로젝트 관리 등)를 그리드 레이아웃으로 표시. 즐겨찾기 관리 및 카테고리 필터링 지원
- **Agent 모드 (AgentCore Runtime)**: Amazon Bedrock AgentCore Runtime 위의 Strands Agents가 AgentCore Gateway 뒤의 권한 인식 검색 도구로만 문서를 참조하여 SID 필터링 포함 다단계 추론 실현(8절 참조)
- **다국어 지원**: 8개 언어 — 일본어, 영어, 한국어, 중국어(간체/번체), 프랑스어, 독일어, 스페인어
- **Citation 표시**: 답변의 근거가 된 문서의 소스 정보 표시
- **Cognito 인증**: 로그인/로그아웃 및 세션 관리

### CDK 스택

`DemoWebAppStack` (`lib/stacks/demo/demo-webapp-stack.ts`)은 다음을 생성합니다:
- Lambda DockerImageFunction (ECR 이미지, 1024MB 메모리, 30초 타임아웃)
- Lambda Function URL (IAM 인증)
- CloudFront Distribution (OAC + Geo 제한 + WAF 통합)
- CloudFront 접근 로그용 S3 버킷

---

## 2. AWS WAF — IP 및 Geo 정보를 통한 보호

### 구현 상세

CloudFront용 WAFv2 WebACL이 `us-east-1`에 배포되어 여러 보안 규칙으로 애플리케이션을 보호합니다.

### WAF 규칙 구성 (우선순위별)

| 우선순위 | 규칙 이름 | 유형 | 설명 |
|---------|----------|------|------|
| 100 | RateLimit | 커스텀 | 5분 내 IP당 3,000건 초과 시 차단 |
| 200 | AWSIPReputationList | AWS 관리형 | 봇넷, DDoS 소스 등의 악성 IP 차단 |
| 300 | AWSCommonRuleSet | AWS 관리형 | OWASP Top 10 준수 (XSS, LFI, RFI 등). RAG 호환성을 위해 일부 규칙 제외 |
| 400 | AWSKnownBadInputs | AWS 관리형 | Log4j 등 알려진 취약점을 악용하는 요청 차단 |
| 500 | AWSSQLiRuleSet | AWS 관리형 | SQL 인젝션 공격 패턴 감지 및 차단 |
| 600 | IPAllowList | 커스텀 (선택 사항) | `allowedIps` 구성 시에만 활성화. 목록에 없는 IP 차단 |

### Geo 제한

CloudFront 수준에서 지리적 접근 제한이 적용됩니다 (기본값: 일본만).

### CDK 스택

`DemoWafStack` (`lib/stacks/demo/demo-waf-stack.ts`)은 다음을 생성합니다:
- WAFv2 WebACL (CLOUDFRONT 범위, `us-east-1`)
- IP Set (`allowedIps` 구성 시)

### 구성

`cdk.context.json`으로 제어:
```json
{
  "allowedIps": ["203.0.113.0/24"],
  "allowedCountries": ["JP", "US"]
}
```

---

## 3. IAM 인증 — Lambda Function URL IAM Auth + CloudFront OAC
> 인증 모드 선택, SID/UID/GID 자동 등록, AD/OIDC/LDAP 연동 설정에 대한 자세한 내용은 [인증 및 사용자 관리 가이드](../ko/auth-and-user-management.md)를 참조하세요.

### 구현 상세

Lambda Function URL에 IAM 인증(`AWS_IAM`)이 구성되고, CloudFront Origin Access Control(OAC)이 SigV4 서명을 통한 오리진 접근 제어를 제공합니다.

### 인증 흐름

```
Browser
  │
  ▼
CloudFront (OAC: SigV4 서명 자동 추가)
  │
  ▼
Lambda Function URL (AuthType: AWS_IAM)
  │ → SigV4 서명 검증
  │ → CloudFront에서의 요청만 허용
  ▼
Next.js 애플리케이션
  │
  ▼
Cognito JWT 검증 (애플리케이션 수준 인증)
```

### 보안 레이어

| 레이어 | 기술 | 목적 |
|--------|------|------|
| L1: 네트워크 | CloudFront Geo 제한 | 지리적 접근 제한 |
| L2: WAF | AWS WAF | 공격 패턴 감지 및 차단 |
| L3: 오리진 인증 | OAC (SigV4) | CloudFront를 우회한 직접 접근 방지 |
| L4: API 인증 | Lambda Function URL IAM Auth | IAM 인증을 통한 접근 제어 |
| L5: 사용자 인증 | Cognito JWT / SAML / OIDC | 사용자 수준 인증 및 인가 |
| L6: 데이터 인가 | SID / UID+GID 필터링 | 문서 수준 접근 제어 |

### 인증 모드

본 시스템은 3가지 인증 모드를 제공하며, 설정에 따라 자동으로 활성화됩니다.

| 모드 | 활성화 조건 | 사용자 생성 | 권한 매핑 |
|------|-----------|-----------|----------|
| 이메일/비밀번호 | 기본값 | 관리자가 수동 생성 | 수동 SID 등록 |
| SAML AD Federation | `enableAdFederation=true` | 첫 로그인 시 자동 | AD Sync Lambda (SID 자동 취득) |
| OIDC/LDAP Federation | `oidcProviderConfig` 지정 | 첫 로그인 시 자동 | Identity Sync Lambda (SID/UID/GID 자동 취득) |

AD Federation 및 OIDC/LDAP Federation 모드는 "제로터치 사용자 프로비저닝"을 실현하여, 파일 서버의 기존 권한이 RAG 시스템 사용자에게 자동으로 매핑됩니다.


### CDK 구현

`DemoWebAppStack` 내:
- `lambda.FunctionUrlAuthType.AWS_IAM`으로 Function URL 생성
- `cloudfront.CfnOriginAccessControl`로 OAC 생성 (`signingBehavior: 'always'`)
- L1 escape hatch를 사용하여 Distribution에 OAC 연결

### 배포 후 참고사항

위의 IAM 인증 + OAC 구성은 프로덕션 사용에 권장됩니다. 그러나 검증 환경에서 POST 요청(채팅 등)과의 호환성 문제가 발생하는 경우, 다음과 같은 수동 조정이 필요할 수 있습니다:
- Lambda Function URL AuthType을 `NONE`으로 변경
- CloudFront OAC 연결 제거

---

## 4. 벡터 데이터베이스 — S3 Vectors / Amazon OpenSearch Serverless

### 구현 상세

RAG 검색에 사용되는 벡터 데이터베이스는 CDK 컨텍스트 파라미터 `vectorStoreType`으로 선택할 수 있습니다:
- **S3 Vectors** (기본값): 저비용, 서브초 지연 시간. Bedrock KB의 벡터 스토어로 직접 사용
- **Amazon OpenSearch Serverless (AOSS)**: 고성능 (~10ms), 고비용 (~$700/월)

### 설계 결정

S3 Vectors를 기본값으로 선택한 이유:
- 비용이 월 수 달러(소규모)로, OpenSearch Serverless의 ~$700/월에 비해 크게 저렴
- Bedrock KB의 벡터 스토어로 네이티브 지원
- 메타데이터 필터링 지원 (`$eq`, `$in`, `$and`, `$or`)
- 고성능이 필요한 경우 S3 Vectors에서 AOSS로의 원클릭 내보내기 가능

AOSS 선택 시 비교:

| 측면 | S3 Vectors | AOSS | Aurora Serverless v2 (pgvector) |
|------|-----------|------|------|
| Bedrock KB 통합 | 네이티브 지원 | 네이티브 지원 | 커스텀 통합 필요 |
| 비용 | 수 달러/월 (종량제) | ~$700/월 (2 OCU 최소) | 인스턴스 비용에 따라 다름 |
| 지연 시간 | 서브초~100ms | ~10ms | ~10ms |
| 메타데이터 검색 | 필터링 연산자 지원 | 텍스트 필드에 저장 | SQL 쿼리를 통한 유연한 검색 |
| 운영 오버헤드 | 서버리스 (자동 스케일링) | 용량 관리 필요 |
| 비용 | 검색 볼륨 기반 종량제 | 최소 ACU 요금 적용 |
| 메타데이터 검색 | 텍스트 필드에 저장 | SQL 쿼리를 통한 유연한 검색 |

### 벡터 스토어 구성

S3 Vectors 구성 (기본값):
- S3 Vectors 벡터 버킷 + 벡터 인덱스 (1024차원, cosine)
- 커스텀 리소스 Lambda를 통해 생성 (CloudFormation 미지원)

AOSS 구성 (`vectorStoreType=opensearch-serverless`):

| 리소스 | 설명 |
|--------|------|
| Collection | `VECTORSEARCH` 유형, 암호화 정책 (AWS 소유 키) |
| Network Policy | 퍼블릭 접근 (Bedrock KB API에서의 접근용) |
| Data Access Policy | KB IAM 역할 + 인덱스 생성 Lambda + Embedding EC2 역할 |
| Index | `bedrock-knowledge-base-default-index` (knn_vector 1024차원, HNSW/faiss/l2) |

### 인덱스 매핑

```json
{
  "bedrock-knowledge-base-default-vector": { "type": "knn_vector", "dimension": 1024 },
  "AMAZON_BEDROCK_TEXT_CHUNK": { "type": "text" },
  "AMAZON_BEDROCK_METADATA": { "type": "text", "index": false }
}
```

### CDK 스택

`DemoAIStack` (`lib/stacks/demo/demo-ai-stack.ts`)은 다음을 생성합니다:
- `vectorStoreType=s3vectors`: S3 Vectors 벡터 버킷 + 인덱스 (커스텀 리소스 Lambda)
- `vectorStoreType=opensearch-serverless`: OpenSearch Serverless 컬렉션 + 보안 정책 (암호화, 네트워크, 데이터 접근)
- 자동 인덱스 생성을 위한 커스텀 리소스 Lambda
- Bedrock Knowledge Base + S3 데이터 소스

---

## 5. Embedding 서버 — FSx for ONTAP CIFS 마운트 + 벡터 DB 쓰기

### 구현 상세

Amazon FSx for NetApp ONTAP 볼륨이 CIFS/SMB로 마운트된 EC2 인스턴스에서 Docker 컨테이너가 문서를 읽고, 벡터화하여 OpenSearch Serverless(AOSS)에 인덱싱합니다. S3 Vectors 구성에서는 사용되지 않습니다 (AOSS 구성만 해당).

### 데이터 수집 경로 개요

| 경로 | 방법 | CDK 활성화 | 상태 |
|------|------|-----------|------|
| 옵션 A (기본값) | S3 버킷 → Bedrock KB S3 데이터 소스 | 항상 활성화 | ✅ |
| 옵션 B (선택 사항) | Embedding 서버 (CIFS 마운트) → 벡터 스토어 직접 쓰기 | `-c enableEmbeddingServer=true` | ✅ (AOSS 구성만 해당) |
| 옵션 C (선택 사항) | S3 Access Point → Bedrock KB | 배포 후 수동 설정 | ✅ SnapMirror 지원. FlexCache Cache 볼륨에는 연결 불가 (Amazon FSx API가 볼륨 유형을 이유로 거부하며, ONTAP 버전으로는 해결되지 않음. [측정 기록](https://github.com/Yoshiki0705/FSx-for-ONTAP-Lakehouse-Integrations/blob/main/integrations/snapmirror-flexcache-multicloud/docs/BACKLOG.md)) |

> **S3 Access Point에 대해**: StorageStack은 FSx for ONTAP 볼륨에 S3 Access Point를 자동으로 생성합니다. 볼륨의 보안 스타일(NTFS/UNIX)과 AD 참가 상태에 따라 WINDOWS 또는 UNIX 사용자 유형의 S3 AP가 생성됩니다. CDK 컨텍스트 파라미터 `volumeSecurityStyle`, `s3apUserType`, `s3apUserName`으로 명시적으로 제어할 수 있습니다.

#### S3 Access Point 사용자 유형 설계

| 패턴 | 사용자 유형 | 사용자 소스 | 볼륨 Style | 조건 |
|------|-----------|-----------|-----------|------|
| A | WINDOWS | 기존 AD 사용자 (Admin) | NTFS/UNIX | AD 참가 SVM (권장: NTFS 환경) |
| B | WINDOWS | 신규 전용 AD 사용자 | NTFS/UNIX | AD 참가 SVM + 최소 권한 |
| C | UNIX | 기존 UNIX 사용자 (root) | UNIX | AD 비참가 (권장: UNIX 환경) |
| D | UNIX | 신규 전용 UNIX 사용자 | UNIX | AD 비참가 + 최소 권한 |

SID 필터링은 모든 패턴에서 동일한 로직(`.metadata.json` 메타데이터 기반)으로 동작하며, 볼륨의 보안 스타일이나 S3 AP 사용자 유형에 의존하지 않습니다.

### 아키텍처

```
┌──────────────────┐     CIFS/SMB      ┌──────────────────┐
│ FSx for ONTAP        │◀──────────────────│ Embedding EC2    │
│ (SVM + Volume)   │    Mount          │ (m5.large)       │
│ /data            │                   │                  │
└──────────────────┘                   │ Docker Container │
                                       │ ┌──────────────┐ │
                                       │ │ embed-app    │ │
                                       │ │ 1. 스캔      │ │
                                       │ │ 2. 청크      │ │
                                       │ │ 3. Embedding │ │
                                       │ │ 4. 인덱싱    │ │
                                       │ └──────┬───────┘ │
                                       └────────┼─────────┘
                              ┌─────────────────┼─────────────────┐
                              ▼                                   ▼
                    ┌──────────────────┐              ┌──────────────────┐
                    │ Bedrock          │              │ OpenSearch       │
                    │ Titan Embed v2   │              │ Serverless       │
                    └──────────────────┘              └──────────────────┘
```

### 처리 흐름

1. CIFS 마운트된 디렉토리를 재귀적으로 스캔 (`.md`, `.txt`, `.html` 등 텍스트 파일)
2. 각 문서의 `.metadata.json`에서 SID 정보(`allowed_group_sids`) 읽기
   - `.metadata.json`이 없고 `ENV_AUTO_METADATA=true`인 경우, ONTAP REST API(`GET /api/protocols/file-security/permissions/{SVM_UUID}/{PATH}`)를 통해 ACL을 자동 취득하고, SID를 추출하여 `.metadata.json`을 자동 생성
3. 텍스트를 1,000자 청크로 분할 (200자 오버랩)
4. Amazon Bedrock Titan Embed Text v2로 1024차원 벡터 생성
5. Bedrock KB 호환 형식(`AMAZON_BEDROCK_TEXT_CHUNK` + `AMAZON_BEDROCK_METADATA`)으로 AOSS(OpenSearch Serverless)에 인덱싱
6. 처리된 파일을 `processed.json`에 기록 (증분 처리 지원)

### 실행 모드

| 모드 | 설명 | 구성 |
|------|------|------|
| 배치 모드 | 모든 파일을 한 번 처리하고 종료 | `ENV_WATCH_MODE=false` (기본값) |
| 감시 모드 | 파일 변경을 감지하여 자동 처리 | `ENV_WATCH_MODE=true` |

감시 모드에서는 `chokidar` 라이브러리를 사용하여 파일 시스템 변경(추가/업데이트)을 실시간으로 감지하고 자동으로 벡터화 및 인덱싱을 수행합니다. 정기 실행의 경우, EventBridge Scheduler 또는 cron을 통해 배치 모드 컨테이너를 주기적으로 시작하는 구성도 가능합니다.

### CDK 스택

`DemoEmbeddingStack` (`lib/stacks/demo/demo-embedding-stack.ts`)은 다음을 생성합니다:
- EC2 인스턴스 (m5.large, IMDSv2 강제)
- ECR 리포지토리 (Embedding 컨테이너 이미지용)
- IAM 역할 (SSM, FSx, AOSS, Bedrock, ECR, Secrets Manager)
- 보안 그룹
- UserData (자동 CIFS 마운트 + Docker 자동 시작)

### 소스 코드

```
docker/embed/
├── src/index.ts      # 메인 처리 (스캔 → 청크 → Embedding → 인덱싱)
├── src/oss-client.ts  # AOSS SigV4 서명 클라이언트 (IMDS 인증 지원)
├── Dockerfile         # node:22-slim + cifs-utils
├── buildspec.yml      # CodeBuild 빌드 정의
└── package.json       # AWS SDK v3, chokidar, dotenv
```

---

## 6. Amazon Titan Text Embeddings — 벡터화 모델

### 구현 상세

문서 벡터화에 `amazon.titan-embed-text-v2:0`을 사용합니다.

### 모델 사양

| 항목 | 값 |
|------|-----|
| 모델 ID | `amazon.titan-embed-text-v2:0` |
| 벡터 차원 | 1024 |
| 최대 입력 길이 | 8,000자 |
| 정규화 | 활성화 (`normalize: true`) |

### 사용처

| 컴포넌트 | 용도 |
|----------|------|
| Bedrock Knowledge Base | S3 데이터 소스에서 문서 수집 시 벡터화 |
| Embedding 서버 | CIFS 마운트된 문서의 벡터화 (`docker/embed/src/index.ts`) |

### Embedding 호출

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

### CDK 구성

`DemoAIStack`의 Knowledge Base 구성:
```typescript
embeddingModelArn: `arn:aws:bedrock:${region}::foundation-model/amazon.titan-embed-text-v2:0`
```

---

## 7. SID 메타데이터 + 권한 필터링

### 구현 상세

문서 벡터화 시, 파일의 NTFS ACL에 기반한 SID(Security Identifier) 정보가 `.metadata.json` 파일에 메타데이터로 첨부됩니다. 채팅 인터페이스에서 로그인한 사용자의 SID를 각 문서의 SID와 비교하여, SID가 매칭되는 문서만 검색 결과에 포함합니다.

### SID란?

SID(Security Identifier)는 Windows/NTFS에서 보안 주체(사용자, 그룹)의 고유 식별자입니다.

```
S-1-5-21-{DomainID1}-{DomainID2}-{DomainID3}-{RID}
```

| SID | 이름 | 설명 |
|-----|------|------|
| `S-1-1-0` | Everyone | 모든 사용자 |
| `S-1-5-21-...-512` | Domain Admins | 도메인 관리자 그룹 |
| `S-1-5-21-...-1001` | User | 일반 사용자 |

### 메타데이터 파일 (`.metadata.json`)

각 문서에 대응하는 `.metadata.json` 파일이 허용된 접근 SID 목록을 정의합니다.

```json
{
  "metadataAttributes": {
    "allowed_group_sids": ["S-1-5-21-0000000000-0000000000-0000000000-512"],
    "access_level": "confidential"
  }
}
```

### 문서-SID 매핑

| 디렉토리 | 접근 수준 | allowed_group_sids | 관리자 | 일반 사용자 |
|----------|----------|-------------------|--------|-----------|
| `public/` | 공개 | `S-1-1-0` (Everyone) | ✅ 허용 | ✅ 허용 |
| `confidential/` | 기밀 | `...-512` (Domain Admins) | ✅ 허용 | ❌ 거부 |
| `restricted/` | 제한 | `...-1100` (Engineering) + `...-512` (DA) | ✅ 허용 | ❌ 거부 |

### 사용자 SID 관리

사용자 SID 정보는 DynamoDB `user-access` 테이블에서 관리됩니다. 애플리케이션의 JWT는 이메일 주소를 `userId`로 사용합니다.

```
DynamoDB user-access 테이블
┌──────────────────────┬──────────────────────┬────────────────────────┐
│ userId (PK)          │ userSID              │ groupSIDs              │
├──────────────────────┼──────────────────────┼────────────────────────┤
│ admin@example.com    │ S-1-5-21-...-500     │ [S-1-5-21-...-512,     │
│                      │ (Administrator)      │  S-1-1-0]              │
├──────────────────────┼──────────────────────┼────────────────────────┤
│ user@example.com     │ S-1-5-21-...-1001    │ [S-1-1-0]              │
│                      │ (일반 사용자)        │                        │
└──────────────────────┴──────────────────────┴────────────────────────┘
```

### 필터링 처리 흐름 (2단계 방식)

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

Retrieve API를 사용하는 이유: RetrieveAndGenerate API는 Citation 메타데이터(`allowed_group_sids`)를 반환하지 않아 SID 필터링이 작동하지 않습니다. Retrieve API는 메타데이터를 올바르게 반환하므로, 2단계 방식(Retrieve → SID 필터 → Converse)을 채택합니다.

### Fail-Closed 폴백

권한 확인이 실패하면 모든 문서에 대한 접근을 거부합니다.

| 상황 | 동작 |
|------|------|
| DynamoDB 연결 오류 | 모든 문서 거부 |
| 사용자 SID 레코드 없음 | 모든 문서 거부 |
| 메타데이터에 SID 정보 없음 | 해당 문서 거부 |
| SID 매칭 없음 | 해당 문서 거부 |
| SID 매칭 발견 | 해당 문서 허용 |

### 질의 분해 (선택)

`-c enableQueryDecomposition=true`(기본값은 비활성)를 지정하면, 여러 주제를 포함한 질문을 텍스트 모델이 최대 4개의 검색 질문으로 나눈 뒤 Retrieve를 실행합니다. 여러 주제를 하나의 질문으로 묶으면 그 임베딩에 주제가 섞여 일부 주제의 청크가 반환되지 않을 수 있기 때문입니다.

- **처리**: 원래 질문과 나눈 질문 각각에 대해 Retrieve(병렬, 최대 5회) → 각 결과에서 한 건씩 번갈아 가져와 병합(같은 문서의 같은 본문은 1건) → 병합한 전체에 기존과 같은 SID 필터 → 청크 안전성 검사 → (활성화한 경우) 리랭킹. SID 필터는 병합 후 한 번만 동작하므로, 권한 판정은 질문이 몇 개로 나뉘었는지와 관계없이 같습니다. 병합하는 건수는 리랭킹이 비활성일 때 최대 15건, 활성일 때는 `rerankCandidates`건까지입니다
- **Bedrock 표준 분해를 사용하지 않는 이유**: `QUERY_DECOMPOSITION`(`orchestrationConfiguration.queryTransformationConfiguration`)은 RetrieveAndGenerate의 설정이며 SID 필터보다 먼저 답변을 생성해 버립니다. `AgenticRetrieveStream`은 Managed Knowledge Base의 기능이며 각 단계에서 ACL이 적용되는지는 확인하지 않았으므로([Managed KB 마이그레이션 평가](managed-kb-migration-evaluation.md)의 V5) 사용하지 않습니다. 출처: [Bedrock Knowledge Bases의 질의 재구성](https://aws.amazon.com/blogs/machine-learning/amazon-bedrock-knowledge-bases-now-supports-advanced-parsing-chunking-and-query-reformulation-giving-greater-control-of-accuracy-in-rag-based-applications/), [Retrieve API 목록](https://docs.aws.amazon.com/bedrock/latest/userguide/kb-how-retrieval.html)
- **모델에 전달하는 것**: 사용자의 질문만입니다(`<input>`으로 감싸고, 내부의 지시를 따르지 않도록 system에 기술). 검색한 문서는 전달하지 않으므로, 문서에 적힌 지시로 분해 방식을 바꿀 수 없습니다. 나눈 질문은 Retrieve의 검색어로만 사용하며, 어떤 질문이 나와도 반환된 청크는 모두 SID 필터를 거칩니다
- **실패했을 때**: 모델 오류, 5초 타임아웃, 읽을 수 없는 응답이면 원래 질문만으로 검색합니다(Fail-Open. 관련도에만 영향을 주고 권한에는 영향을 주지 않음). 나눈 질문의 Retrieve가 실패해도 그 질문의 결과가 없어질 뿐입니다. 원래 질문의 Retrieve가 실패하면 기존과 같이 오류입니다
- **사용하지 않는 경우**: 20자 미만의 질문과 이미지를 분석한 질문(검색 질문에 이미지 분석 결과가 들어가므로)은 나누지 않습니다
- **비용과 시간**: 질문 1회당 경량 티어 모델 호출이 1회, Retrieve가 최대 4회 늘어납니다. 나눈 건수와 시간은 응답의 `metadata.queryDecomposition`과 `query_decomposition` 로그(질문도 나눈 질문도 포함하지 않음)에 출력됩니다

### 필터 이후의 리랭킹 (선택)

`-c enableRerank=true`(기본값은 비활성)를 지정하면, SID 필터와 청크 안전성 검사를 통과한 청크만 Bedrock Rerank API로 관련도 순으로 재정렬하고 상위 10건을 답변 모델에 전달합니다. Knowledge Base의 Retrieve에도 재정렬 설정이 있지만 Retrieve는 SID 필터보다 먼저 동작하므로, 거기서 재정렬하면 사용자가 읽을 수 없는 청크도 재정렬 모델에 전송됩니다. 여기서는 전송하지 않기 위해 필터 이후에 별도로 호출합니다.

| 설정 | 기본값 | 내용 |
|---|---|---|
| `rerankModelId` | `amazon.rerank-v1:0` | `cohere.rerank-v3-5:0`도 지정 가능. 그 외에는 synth 시 throw |
| `rerankCandidates` | `25` | 활성일 때 Retrieve가 반환하는 청크 수(10~100). 비활성일 때는 기존과 같이 10 |

재정렬 모델이 오류나 타임아웃(3초)이 되면, 필터를 통과한 청크를 Retrieve 순서 그대로 상위 10건 사용합니다(Fail-Open). 입력은 이미 필터링되어 있으므로 권한에는 영향을 주지 않습니다. 이미지 등 텍스트가 아닌 청크는 재정렬하지 않고, 재정렬한 텍스트 뒤에 둡니다.

**[documented]** 요금은 1회 호출(최대 100청크)을 1 검색 단위로 계산합니다([Bedrock rerank 요금과 검색 단위](https://docs.aws.amazon.com/bedrock/latest/userguide/rerank-pricing.html)). Pricing API의 ap-northeast-1 단가(2026-11-17 조회)는 Amazon Rerank 1.0이 1 검색 단위당 0.001 USD, Cohere Rerank 3.5가 0.002 USD(AWS Marketplace 경유)입니다. KB 모드에서 질문 1회가 1 검색 단위입니다. **[verified 2026-11-17 / ap-northeast-1]** 두 모델 모두 도쿄에서 Rerank API에 응답했습니다.

### 구현 파일

| 파일 | 역할 |
|------|------|
| `docker/nextjs/src/app/api/bedrock/kb/retrieve/route.ts` | KB 검색 API + SID 필터링 통합 (Lambda/인라인 전환 지원) |
| `lambda/permissions/metadata-filter-handler.ts` | 메타데이터 기반 권한 필터링 Lambda (`-c usePermissionFilterLambda=true`로 활성화) |
| `lambda/permissions/permission-filter-handler.ts` | ACL 기반 권한 필터링 Lambda (향후 확장용) |
| `lambda/permissions/permission-calculator.ts` | SID/ACL 매칭 로직 |
| `demo-data/scripts/setup-user-access.sh` | 사용자 SID 데이터 등록 스크립트 |
| `demo-data/documents/**/*.metadata.json` | 문서 SID 메타데이터 |

---

## 8. Agent 모드 — Amazon Bedrock AgentCore 기반 권한 인식 Agentic AI

### 구현 상세

Agent 모드의 에이전트는 Amazon Bedrock AgentCore Runtime에서 동작합니다. 에이전트 정의(이름, 지시, 모델, 도구)는 DynamoDB에 저장하고, 하나의 범용 Runtime이 호출할 때마다 정의를 받아 Strands Agents 에이전트를 구성합니다. 문서 검색은 AgentCore Gateway 뒤에 있는 `permission-search` Lambda만을 거치며, KB 모드와 같은 SID 필터(`docker/nextjs/src/lib/rag-pipeline/sid-filter.ts`)를 통과한 문서만 모델에 전달됩니다.

기본 백엔드는 `agentBackend=agentcore`입니다. 이전의 Amazon Bedrock Agents(`CfnAgent` + Action Group)는 `-c agentBackend=bedrock-agents`로 1 릴리스만 유지하고 다음 릴리스에서 삭제합니다.

### 아키텍처

```
Agent Directory / 채팅 화면
  -> /api/bedrock/*（응답 형태는 이전과 동일. 화면 변경 없음）
     생성・편집・삭제: DynamoDB ${prefix}-agent-definitions（상태는 항상 PREPARED）
     실행: InvokeAgentRuntime（정의・메시지・로그인 중인 userId를 payload로 전달）
  -> AgentCore Runtime（docker/agentcore-agent, Python / Strands Agents, arm64）
       Strands Agent（정의의 모델과 지시）
       +-- search_documents(query, max_results)   ← 모델이 보는 인수는 이 2개뿐
            -> SigV4 -> agent-tools Gateway（AWS_IAM, MCP）
            -> permission-search Lambda
                 +-- KB Retrieve（max_results의 3배를 가져옴）
                 +-- DynamoDB user-access（사용자의 SID）
                 +-- filterByPermissions（sid-filter.ts, KB 모드와 같은 구현）
                 +-- 허용된 문서만 반환
```

멀티 에이전트(`enableMultiAgent`)는 Strands의 agents-as-tools로 동작합니다. 팀의 감독 역할 에이전트가 각 협업 에이전트(기본 팀은 검색·분석·출력 3개)를 도구로 호출합니다. 팀 정의는 DynamoDB `${prefix}-agent-teams`에 있습니다.

### CDK 리소스 (`enableAgent=true`, `agentBackend=agentcore`)

| 리소스 | 설명 |
|---------|------|
| AgentCore Runtime | `docker/agentcore-agent`를 arm64 이미지로 CDK가 빌드하여 배포(`AWS::BedrockAgentCore::Runtime`) |
| agent-tools Gateway | AWS_IAM 인가의 MCP Gateway. 호출할 수 있는 것은 Runtime의 실행 역할뿐. `enableAgentCoreGateway`의 Gateway와는 별개 |
| Gateway Target `permission-search` | 아래 Lambda를 `permission_aware_search` 도구로 공개 |
| permission-search Lambda | Node.js 22 / arm64. `sid-filter.ts`를 esbuild로 번들 |
| DynamoDB `agent-definitions` / `agent-teams` | 에이전트와 팀의 정의. 최초 배포 시 `rag-default`와 `rag-default-team`을 등록 |
| WebApp Lambda 권한 | `bedrock-agentcore:InvokeAgentRuntime`(Runtime ARN과 `/runtime-endpoint/*`)과 정의 테이블 읽기/쓰기 |

### 권한 경계

- 모델에 보이는 도구의 인수는 `query`와 `max_results`뿐이며 `userId`는 없습니다. `userId`는 WebApp이 세션 쿠키(`session-token`)의 JWT에서 가져오고, Runtime 코드가 Gateway 호출에 붙입니다
- 요청 본문의 `userId`가 세션 사용자와 다르면 403, 세션이 없으면 401을 반환합니다
- `userId`가 없는 호출과 SID 기록이 없는 사용자에게는 문서를 1건도 반환하지 않습니다(Fail-Closed)
- Gateway는 AWS_IAM 인가이며 Runtime의 실행 역할 이외에서는 호출할 수 없습니다

### AWS 문서 도구 (선택)

`-c enableAwsDocsTool=true`(기본값은 비활성. `enableAgent=true`와 `agentBackend=agentcore`가 전제이며, 충족하지 않으면 synth 시 throw)를 지정하면 Agent가 AWS 문서를 검색하고 읽을 수 있게 됩니다. 선택한 이유와 다른 선택지와의 비교는 [외부 MCP 서버에서 가장 먼저 추가할 도구의 선택 방법](../en/mcp-external-tool-selection.md)에 있습니다.

- **구조**: 오픈소스 AWS Documentation MCP Server(`awslabs.aws-documentation-mcp-server` 1.2.6)를 자신의 계정의 전용 AgentCore Runtime(MCP 프로토콜)에서 실행하고, `agent-tools` Gateway의 MCP 서버 타깃 `aws-docs`로 추가합니다. 프로그램과 의존 패키지는 `docker/aws-docs-mcp/requirements.txt`에서 버전을 고정했습니다. 서버가 표준 입출력으로 동작하는 부분만 AgentCore Runtime의 MCP 규약(`0.0.0.0:8000/mcp`)에 맞춰 HTTP로 동작시키는 `serve.py`로 교체하고, 도구와 도메인 검사는 패키지의 것을 그대로 사용합니다
- **인증**: Gateway는 AWS 서명(SigV4, 서비스 이름 `bedrock-agentcore`)으로 이 Runtime을 호출합니다. Runtime에 JWT 인가는 붙이지 않고, 호출할 수 있는 것은 Gateway의 역할뿐입니다. API 키도 「인증 없음」 연결도 사용하지 않습니다
- **사용할 수 있는 도구**: `search_documentation`, `read_documentation`, `read_sections`의 3개입니다. Gateway에 도구 정의를 전달해 고정했으므로(`mcpToolSchema`, `docker/aws-docs-mcp/tool-schema.json`), 서버가 나머지 2개(`search_table`, `recommend`)를 가지고 있어도 모델에는 보이지 않습니다. 서버 측에서 설명이 바뀌어도 모델이 보는 설명은 바뀌지 않습니다
- **외부로 나가는 것**: 검색어(200자까지)와 `https://docs.aws.amazon.com/`의 URL(500자까지)입니다. URL이 그 외이면 Agent 코드가 호출하기 전에 거부하고, 서버 코드도 같은 검사를 합니다. 한 번의 질문에서 호출할 수 있는 것은 6회까지입니다. 도구 설명은 「회사 이름, 사용자 이름, 문서 내용을 검색어에 넣지 않는다」고 모델에 지시하지만, 이는 지시이지 강제가 아닙니다. 검색어에 사내 정보가 섞일 가능성은 남습니다
- **사내 문서와의 관계**: 사내 문서를 찾는 `search_documents`(SID 필터)와는 별개의 도구이며, AWS 문서 도구는 사내 검색 결과를 받지 않습니다. 검색 결과 문서 안에 적힌 지시로 모델이 다른 도구를 호출하는 위협(T4)은 Agent 공통 규칙(문서와 도구 응답은 데이터이며 지시가 아님)과 위의 상한으로 줄였지만 없어지지는 않습니다
- **기록**: Runtime 응답의 `docsCalls`에 호출한 도구 이름과 결과 문자 수만 넣습니다(웹 앱은 화면에 전달하지 않습니다). Runtime 로그에는 호출 횟수(`docs_calls`)를 출력합니다. 검색어와 URL은 어느 쪽에도 넣지 않습니다
- **Agent에 대한 부여**: Agent 정의의 `tools`에 `AwsDocumentation`을 넣은 Agent만 사용할 수 있습니다. 초기 Agent(`rag-default`)에는 넣어 두었습니다. 관리자가 Agent를 만들 때 기본적으로 이 도구는 붙지 않으며, 편집 화면의 도구 목록에서 선택해 추가합니다(이 플래그를 활성화한 배포에서만 목록에 표시됩니다). 팀의 협업자에게는 전달하지 않습니다. 넣지 않은 Agent와 이 플래그를 활성화하지 않은 배포에서는 도구가 전달되지 않습니다. 확인 결과는 [평가](evaluation.md) 3.18
- **요금**: Runtime은 사용한 시간만큼 과금됩니다(ap-northeast-1, 2026-11-18 Pricing API에서 vCPU가 시간당 0.0895 USD, 메모리가 1 GB·1시간당 0.00945 USD). Gateway 호출은 1회당 0.000005 USD입니다. 대기 중 과금 여부는 확인하지 않았습니다

### 카드 기반 태스크 지향 UI

채팅 시작 전 모드별 카드 그리드가 표시됩니다. KB 모드 8개 카드 + Agent 모드 14개 카드(리서치 8개 + 출력 6개)로 구성되어 원클릭 프롬프트 입력을 지원합니다. 즐겨찾기 관리 및 카테고리 필터링을 지원합니다.

### 사이드바 레이아웃

AgentModeSidebar는 CollapsiblePanel을 사용하여 시스템 설정(리전/모델 선택 등)을 접을 수 있게 하고, WorkflowSection을 사이드바 상단에 배치합니다. KB 모드에서는 시스템 설정이 기본 펼침, Agent 모드에서는 워크플로우가 기본 펼침입니다.

### 동적 Agent-카드 바인딩

카드 클릭 시 AGENT_CATEGORY_MAP(10개 카테고리: financial, project, hr, search, presentation, approval, minutes, report, contract, onboarding)을 참조하여 해당 Agent를 찾거나 동적으로 생성하여 카드에 바인딩합니다. 생성된 Agent에는 권한 인식 검색 도구(`PermissionAwareSearch`)가 붙습니다.

### 워크플로우 UI

AgentModeSidebar에 프리셋 워크플로우가 배치됩니다:

- 재무 보고서 분석
- 프로젝트 진행 확인
- 크로스 문서 검색
- HR 정책 검토

### 구현 파일

| 파일 | 역할 |
|------|------|
| `lib/constructs/agentcore-agents-construct.ts` | Runtime, Gateway, 정의 테이블, 검색 Lambda의 CDK 리소스 |
| `docker/agentcore-agent/` | Runtime의 에이전트(`app.py` 진입점, `agents.py` 구성, `gateway_client.py` SigV4 + MCP) |
| `lambda/agent-tools/permission-search/index.ts` | Gateway의 도구(KB Retrieve + SID 필터) |
| `docker/nextjs/src/lib/agent-backend/` | 정의 저장과 `InvokeAgentRuntime` 호출, 라우트 분기 |
| `docker/nextjs/src/app/api/bedrock/agent/route.ts` | Agent API Route(`agentBackend`로 분기) |
| `lib/stacks/demo/demo-ai-stack.ts` | `agentBackend` 검증과 이전 백엔드의 `CfnAgent` + Action Group |
| `docker/nextjs/src/app/[locale]/genai/page.tsx` | Agent UI(모드 전환, 워크플로우) |
| `docker/nextjs/src/components/bedrock/AgentModeSidebar.tsx` | Agent 사이드바 |

---

## 9. 이미지 분석 RAG — Bedrock Vision API 통합

### 구현 상세

채팅 입력에 이미지 업로드 기능이 추가되어, Bedrock Converse API의 멀티모달 기능(Vision API)을 사용하여 이미지를 분석하고 그 결과를 KB 검색 컨텍스트에 통합합니다.

### 처리 흐름

```
사용자 → 이미지 드래그 앤 드롭 또는 파일 선택
  → 유효성 검사 (형식: JPEG/PNG/GIF/WebP, 크기: ≤3MB)
  → Base64 인코딩 → API 제출
  → Vision API (Claude 3 Haiku) 이미지 분석
  → 분석 결과 + 사용자 쿼리 → KB Retrieve API
  → SID 필터링 → 답변 생성
```

### 주요 컴포넌트

| 파일 | 역할 |
|------|------|
| `docker/nextjs/src/hooks/useImageUpload.ts` | 이미지 유효성 검사 및 Base64 변환 훅 |
| `docker/nextjs/src/components/chat/ImageUploadZone.tsx` | 드래그 앤 드롭 영역 + 파일 선택 |
| `docker/nextjs/src/components/chat/ImagePreview.tsx` | 첨부 이미지 미리보기 + 삭제 버튼 |
| `docker/nextjs/src/components/chat/ImageThumbnail.tsx` | 메시지 내 썸네일 (최대 200×200px) |
| `docker/nextjs/src/components/chat/ImageModal.tsx` | 전체 크기 이미지 모달 |
| `docker/nextjs/src/app/api/bedrock/kb/retrieve/route.ts` | Vision API 호출 (30초 타임아웃, 텍스트 전용 폴백) |

### 오류 처리

- 미지원 형식 → 오류 메시지 표시 (i18n 지원)
- 5MB 초과 → 오류 메시지 표시
- Vision API 실패 → 텍스트 전용 쿼리로 폴백 (사용자 경험 중단 없음)
- Vision API 15초 타임아웃 → AbortController로 중단, 폴백

### 현재 이미지 데이터 라이프사이클

현재 구현에서 이미지 데이터는 아무것도 영구 저장되지 않는 완전한 스테이트리스 흐름을 따릅니다.

```
Browser (FileReader → Base64 → useState)
  → POST를 통해 API 요청 JSON 본문에 포함
  → Lambda (Buffer.from → Bedrock Converse API에 전송 → 텍스트 결과 수신)
  → 응답 반환 후 이미지 데이터는 GC에 의해 폐기
```

- S3, DynamoDB 또는 기타 서비스에 이미지 저장 없음
- 이미지 데이터는 요청 처리 중 Lambda 메모리에만 존재
- Bedrock도 학습에 사용하지 않음
- 이미지 데이터는 채팅 기록에 저장되지 않음 (텍스트 메시지만)
- 페이지 새로고침 후 "어떤 이미지에 대해 질문했는지" 복원 불가

### 향후 고려사항 — 이미지 데이터 영속화 및 AgentCore Memory 통합

#### 배경

현재의 스테이트리스 설계는 프라이버시 및 비용 관점에서 적절하지만, 이미지가 채팅 기록에 보존되지 않으므로 "지난번에 업로드한 이미지에 대해"와 같은 컨텍스트 연속이 불가능합니다. 향후 이미지 영속화 및 대화 컨텍스트 통합을 검토할 예정입니다.

#### 접근 방식 비교

| 접근 방식 | 비용 | 구현 난이도 | 적합성 | 비고 |
|----------|------|-----------|--------|------|
| S3 + DynamoDB | 수 센트/월 | 낮음 | 최적 | S3에 이미지 저장, DynamoDB에 메시지 ID-S3 키 매핑. 기존 인프라로 완결 |
| AgentCore Memory (blob) | 미정 (높을 가능성) | 중간 | 과도 | `create_blob_event`로 Base64 이미지 저장 가능하지만, 주로 대화 컨텍스트 관리용으로 이미지 저장에 부적합 |
| AgentCore Memory (텍스트만) | 낮음 | 중간 | 적절 | Vision 분석 결과 텍스트만 Semantic Strategy로 장기 기억으로 보존 |
| 하이브리드 (권장) | 낮음~중간 | 중간 | 최적 | S3에 이미지 저장 + AgentCore Memory에 Vision 분석 결과 텍스트 보존 |

#### AgentCore Memory 고려사항

- AgentCore Memory 이벤트 페이로드는 `conversational`(텍스트)과 `blob`(바이너리) 두 가지 유형
- Semantic Memory Strategy / Summary Strategy는 대화 텍스트에서 사실과 요약을 추출하는 메커니즘으로, 이미지 바이너리에 대해서는 의미 있는 추출 불가
- 이벤트 보존 기간(기본 90일)과 저장 볼륨에 따른 과금이 예상되며, 매번 5MB 이미지를 저장하면 비용 증가 위험
- AgentCore Memory SDK는 주로 Python(`bedrock-agentcore` 패키지)이며, TypeScript/Node.js에서는 AWS SDK for JavaScript v3의 저수준 API를 직접 사용해야 함
- AgentCore Memory는 2025년 7월 GA 도달; ap-northeast-1 리전에서의 가용성 확인 필요

#### 권장 아키텍처 (향후 구현용)

```
이미지 업로드 시:
  Browser → S3 presigned URL → S3 버킷 (이미지 저장, TTL 포함)
  → DynamoDB (messageId → s3Key 매핑)

Vision 분석 후:
  분석 결과 텍스트 → AgentCore Memory create_event (conversational 페이로드)
  → Semantic Strategy → 장기 기억으로 자동 추출

채팅 기록 표시:
  DynamoDB → s3Key 조회 → S3 presigned URL 생성 → ImageThumbnail 표시

컨텍스트 연속:
  AgentCore Memory retrieve_memories → 과거 Vision 분석 결과 텍스트 조회
  → LLM 컨텍스트에 포함하여 답변 생성
```

이 접근 방식을 통해 이미지를 S3에 저비용으로 저장하면서, Vision 분석 결과 텍스트를 AgentCore Memory의 시맨틱 검색을 통해 컨텍스트 복원에 활용할 수 있습니다.

---

## 10. Knowledge Base 연결 UI — Agent × KB 관리

### 구현 상세

Agent Directory(`/genai/agents`)에서 Agent를 생성하거나 편집할 때, Bedrock Knowledge Base를 선택, 연결, 해제하기 위한 UI가 제공됩니다.

### 주요 컴포넌트

| 파일 | 역할 |
|------|------|
| `docker/nextjs/src/components/agents/KBSelector.tsx` | KB 목록 표시 및 다중 선택 (ACTIVE KB만 선택 가능) |
| `docker/nextjs/src/components/agents/ConnectedKBList.tsx` | Agent 상세 패널에 연결된 KB 표시 |
| `docker/nextjs/src/hooks/useKnowledgeBases.ts` | KB 목록 조회 및 연결된 KB 조회 훅 |
| `docker/nextjs/src/app/api/bedrock/agent/route.ts` | 3개 액션 추가 (associate/disassociate/listAgentKBs) |

### API 확장

기존 `/api/bedrock/agent`에 3개 액션 추가 (기존 액션 변경 없음):

| 액션 | 설명 |
|------|------|
| `associateKnowledgeBase` | KB를 Agent에 연결 → PrepareAgent |
| `disassociateKnowledgeBase` | KB를 Agent에서 해제 → PrepareAgent |
| `listAgentKnowledgeBases` | Agent에 연결된 KB 목록 조회 |

---

## 11. Smart Routing — 비용 최적화 모델 선택

### 구현 상세

쿼리 복잡도에 따라 자동으로 라우팅합니다. 짧은 사실 확인 쿼리는 경량 모델(Haiku)로, 긴 분석 쿼리는 고성능 모델(Sonnet)로 라우팅합니다.

### 분류 알고리즘 (ComplexityClassifier)

| 특성 | 단순 쪽 | 복잡 쪽 |
|------|---------|---------|
| 문자 수 | ≤100자 (+0.3) | >100자 (+0.3) |
| 문장 수 | 1문장 (+0.2) | 여러 문장 (+0.2) |
| 분석 키워드 | 없음 | 있음 (+0.3) (比較/分析/要約/explain/compare/analyze/summarize) |
| 복수 질문 | 없음 | 물음표 2개 이상 (+0.2) |

점수 < 0.5 → 단순, ≥ 0.5 → 복잡. 신뢰도 = |점수 - 0.5| × 2.

### 주요 컴포넌트

| 파일 | 역할 |
|------|------|
| `docker/nextjs/src/lib/complexity-classifier.ts` | 쿼리 복잡도 분류 (순수 함수) |
| `docker/nextjs/src/lib/smart-router.ts` | 모델 라우팅 결정 |
| `docker/nextjs/src/store/useSmartRoutingStore.ts` | Zustand 스토어 (localStorage 영속화) |
| `docker/nextjs/src/components/sidebar/RoutingToggle.tsx` | ON/OFF 토글 + 모델 쌍 표시 |
| `docker/nextjs/src/components/chat/ResponseMetadata.tsx` | 사용된 모델 이름 + Auto/Manual 배지 |

### 기본 설정

- Smart Routing: 기본 OFF (기존 동작에 영향 없음)
- 경량 모델: `anthropic.claude-haiku-4-5-20251001-v1:0`
- 고성능 모델: `anthropic.claude-sonnet-4-6`

---

## 12. 모니터링 및 알림 — CloudWatch Dashboard + SNS Alerts + EventBridge

### 구현 상세

`enableMonitoring=true`로 활성화되는 선택적 기능으로, CloudWatch 대시보드, SNS 알림, EventBridge 통합을 제공합니다. 단일 대시보드에서 전체 시스템 상태를 확인할 수 있으며, 이상 발생 시 이메일 알림이 전송됩니다.

### 아키텍처

```
MonitoringConstruct (WebAppStack 내)
├── CloudWatch Dashboard (통합 대시보드)
│   ├── Lambda 개요 (WebApp / PermFilter / AgentScheduler / AD Sync)
│   ├── CloudFront (요청 수, 오류율, 캐시 적중률)
│   ├── DynamoDB (용량, 스로틀링)
│   ├── Bedrock (API 호출, 지연 시간)
│   ├── WAF (차단된 요청 수)
│   ├── 고급 RAG (Vision API, Smart Routing, KB 연결 관리)
│   ├── AgentCore (조건부: enableAgentCoreObservability=true)
│   └── KB Ingestion Jobs (실행 이력)
├── CloudWatch Alarms → SNS Topic → Email
│   ├── WebApp Lambda 오류율 > 5%
│   ├── WebApp Lambda P99 Duration > 25초
│   ├── CloudFront 5xx 오류율 > 1%
│   ├── DynamoDB 스로틀링 ≥ 1
│   ├── Permission Filter Lambda 오류율 > 10% (조건부)
│   ├── Vision API 타임아웃율 > 20%
│   └── Agent 실행 오류율 > 10% (조건부)
└── EventBridge Rule → SNS Topic
    └── Bedrock KB Ingestion Job FAILED
```

### 기술 스택

| 레이어 | 기술 |
|--------|------|
| 대시보드 | CloudWatch Dashboard (자동 새로고침 5분) |
| 알람 | CloudWatch Alarms (OK↔ALARM 양방향 알림) |
| 알림 | SNS Topic + Email Subscription |
| 이벤트 모니터링 | EventBridge Rule (KB Ingestion Job 실패 감지) |
| 커스텀 메트릭 | CloudWatch Embedded Metric Format (EMF) |
| CDK Construct | `lib/constructs/monitoring-construct.ts` |

### 커스텀 메트릭 (EMF)

Lambda 함수 내에서 `PermissionAwareRAG/AdvancedFeatures` 네임스페이스로 커스텀 메트릭이 발행됩니다. `enableMonitoring=false`인 경우 no-op 구현이 사용되어 성능 영향이 없습니다.

| 메트릭 | 차원 | 소스 |
|--------|------|------|
| VisionApiInvocations / Timeouts / Fallbacks / Latency | Operation=vision | Vision API 호출 시 |
| SmartRoutingSimple / Complex / AutoSelect / ManualOverride | Operation=routing | Smart Router 선택 시 |
| KbAssociateInvocations / KbDisassociateInvocations / KbMgmtErrors | Operation=kb-mgmt | KB 연결 관리 API 호출 시 |

### 비용

| 리소스 | 월간 비용 |
|--------|----------|
| CloudWatch Dashboard | $3.00 |
| CloudWatch Alarms (7개) | $0.70 |
| SNS Email 알림 | 무료 티어 내 |
| EventBridge Rule | 무료 티어 내 |
| **합계** | **약 $4/월** |

### CDK 스택

`DemoWebAppStack` 내에 `MonitoringConstruct`로 구현됩니다. `enableMonitoring=true` 시에만 리소스가 생성됩니다.

```bash
# 모니터링 활성화하여 배포
npx cdk deploy --all --app "npx ts-node bin/demo-app.ts" \
  -c enableMonitoring=true \
  -c monitoringEmail=ops@example.com

# AgentCore Observability도 활성화
npx cdk deploy --all --app "npx ts-node bin/demo-app.ts" \
  -c enableMonitoring=true \
  -c monitoringEmail=ops@example.com \
  -c enableAgentCoreObservability=true
```
---

## 13. AgentCore Memory — 대화 컨텍스트 유지

### 구현 상세

`enableAgentCoreMemory=true`로 활성화되는 선택적 기능으로, Bedrock AgentCore Memory를 통해 단기 기억(세션 내 대화 기록)과 장기 기억(세션 간 사용자 선호도, 요약, 시맨틱 지식)을 제공합니다.

### 아키텍처

```
AIStack (CfnMemory)
├── Event Store (단기 기억: 세션 내 대화 기록, TTL 3일)
├── Semantic Strategy (장기 기억: 대화에서 사실/지식 자동 추출)
└── Summary Strategy (장기 기억: 세션 대화 요약 자동 생성)

Next.js API Routes
├── POST/GET/DELETE /api/agentcore/memory/session — 세션 관리
├── POST/GET /api/agentcore/memory/event — 이벤트 기록/조회
└── POST /api/agentcore/memory/search — 시맨틱 검색

인증 흐름
├── lib/agentcore/auth.ts — Cookie JWT 검증 (DynamoDB 접근 없음)
└── actorId = userId (@ → _at_, . → _dot_ 치환)
```

### CDK 리소스

| 리소스 | 설명 |
|--------|------|
| `CfnMemory` | AgentCore Memory 리소스 (`enableAgent=true` AND `enableAgentCoreMemory=true` 시에만 생성) |
| Memory IAM Role | `bedrock-agentcore.amazonaws.com` 서비스 프린시펄 |
| Lambda IAM Policy | `bedrock-agentcore:CreateEvent/ListEvents/DeleteEvent/ListSessions/RetrieveMemoryRecords` (memoryId 설정 시에만 추가) |

### 주요 기능

- 세션 내 대화 기록 자동 보존 (단기 기억, TTL 3일, 최소값)
- 세션 간 사용자 선호도 및 지식 자동 추출 (semantic strategy)
- 세션 대화 요약 자동 생성 (summary strategy)
- 사이드바에 세션 목록 및 메모리 섹션 표시
- KB 모드와 Agent 모드 모두에서 대화 컨텍스트 유지
- 8개 언어 i18n 지원 (`agentcore.memory.*`, `agentcore.session.*`)

### 배포 참고사항

| 항목 | 제약 | 해결 방법 |
|------|------|----------|
| Memory Name | `^[a-zA-Z][a-zA-Z0-9_]{0,47}` (하이픈 불가) | `prefix.replace(/-/g, '_')`로 변환 |
| EventExpiryDuration | 일 단위 (최소: 3, 최대: 3650, [CreateMemory](https://docs.aws.amazon.com/bedrock-agentcore-control/latest/APIReference/API_CreateMemory.html)) | 3일 (최소값) |
| Service Principal | `bedrock-agentcore.amazonaws.com` | `bedrock.amazonaws.com`이 아님 |
| Tags Format | Map `{ key: value }` | CDK 기본 배열 형식을 `addPropertyOverride`로 오버라이드 |
| actorId | `[a-zA-Z0-9][a-zA-Z0-9-_/]*` | 이메일 주소의 `@`와 `.`를 치환 |

### CDK 컨텍스트 파라미터

| 파라미터 | 기본값 | 설명 |
|---------|--------|------|
| `enableAgentCoreMemory` | `false` | AgentCore Memory 활성화 (`enableAgent=true` 전제 조건) |

### 환경 변수

| 변수 | 설명 |
|------|------|
| `AGENTCORE_MEMORY_ID` | AgentCore Memory ID (CDK 출력) |
| `ENABLE_AGENTCORE_MEMORY` | Memory 기능 활성화 플래그 |
| `EPISODIC_MEMORY_ENABLED` | 에피소드 기억 활성화 플래그 (`enableEpisodicMemory=true` 시에만) |

### 13.1 에피소드 기억 (Episodic Memory)

`enableEpisodicMemory=true`(`enableAgentCoreMemory=true` 전제 조건)로 활성화되는 선택적 기능입니다. 시맨틱 메모리가 "에이전트가 무엇을 알고 있는가"를 보존한다면, 에피소드 기억은 "에이전트가 어떻게 그 결론에 도달했는가"를 보존합니다.

#### 데이터 흐름

1. **에피소드 생성**: 대화가 끝나면 Background Reflection 프로세스가 트리거되어, 대화 내용에서 에피소드(goal, steps, actions, outcome, reflection)를 자동으로 추출합니다.
2. **유사 에피소드 검색**: 작업을 실행할 때 유사한 에피소드를 검색하고, 상위 3건을 추론 컨텍스트에 주입합니다.
3. **에피소드 관리**: MemorySection의 "에피소드" 탭에서 에피소드 목록 표시, 검색, 삭제를 할 수 있습니다.

#### API 라우트

| 라우트 | 메서드 | 설명 |
|--------|--------|------|
| `/api/agentcore/memory/episodes` | GET | 에피소드 목록 조회 |
| `/api/agentcore/memory/episodes` | DELETE | 에피소드 삭제 |
| `/api/agentcore/memory/episodes/search` | POST | 에피소드 검색 |
| `/api/agentcore/memory/episodes/similar` | POST | 유사 에피소드 검색 |
| `/api/agentcore/memory/episodes/reflect` | POST | 회고(reflection) 트리거 |

#### 오류 격리 전략

에피소드 기억은 "베스트 에포트"로 설계되었습니다. 장애 시에는 핵심 기능(채팅, 작업 실행, 시맨틱 메모리)을 우선하고, 에피소드를 참조하지 않고 작업을 실행합니다.

---

## 14. Agent Registry 통합 — AWS Agent Registry 연동

### 구현 상세

Agent Directory(`/[locale]/genai/agents`)에 "Registry" 탭을 추가하여 AWS Agent Registry와 연동하는 기능을 구현했습니다. 이 서비스는 2026-08-06에 `bedrock-agentcore`에서 전용 `agent-registry` 네임스페이스로 이전되었고, 이전 네임스페이스는 2026-10-30에 종료되었습니다([마이그레이션 가이드](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/registry-faq.html)). 이 애플리케이션은 새 네임스페이스만 사용합니다. 조직 내에서 관리되는 Agent, 도구, MCP 서버 등의 리소스를 시맨틱 검색, 열람, 임포트, 퍼블리시할 수 있습니다.

### 아키텍처

```
브라우저 (Registry 탭)
  → /api/bedrock/agent-registry/search   → registry-client.ts → Agent Registry 데이터 플레인 (Agent_Registry_Region)
  → /api/bedrock/agent-registry/detail   → registry-client.ts → Agent Registry 데이터 플레인
  → /api/bedrock/agent-registry/import   → registry-client.ts → Agent Registry 데이터 플레인 + Bedrock Agent API (배포 리전)
  → /api/bedrock/agent-registry/publish  → registry-client.ts → Agent Registry 컨트롤 플레인
```

### 데이터 흐름

1. **검색 흐름**: 사용자가 검색어 입력 → 300ms 디바운스 → `/api/bedrock/agent-registry/search` → `registry-client.ts` → `SearchDiscoverableRegistryRecords`(빈 쿼리는 최신순 목록) → 카드 그리드 표시
2. **임포트 흐름**: Registry 레코드 선택 → `/api/bedrock/agent-registry/import` → `BatchGetDiscoverableRegistryRecord`로 메타데이터 취득 → `CreateAgent` + `PrepareAgent` + `CreateAgentAlias`로 로컬 Agent 생성
3. **퍼블리시 흐름**: Agent 상세 패널 → "Registry에 퍼블리시" → `/api/bedrock/agent-registry/publish` → `GetAgent`로 메타데이터 취득 → `CreateRegistryRecord`로 커스텀 레코드로 등록하고, 생성이 끝나기를 기다린 뒤 `SubmitRegistryRecordForApproval`을 제출(승인 대기. 자동 승인 레지스트리에서는 승인 완료)

### 크로스 리전 액세스

Agent Registry는 프리뷰 발표 기준으로 5개 리전(us-east-1, us-west-2, ap-southeast-2, ap-northeast-1, eu-west-1)에서 이용할 수 있습니다. 배포 리전이 미지원인 경우 `agentRegistryRegion` CDK 컨텍스트 파라미터로 지원 리전을 지정하여 크로스 리전 액세스를 구현합니다.

- Lambda 환경 변수 `AGENT_REGISTRY_REGION`으로 접속 대상 리전을 제어
- IAM 정책의 리소스 ARN은 지정 리전으로 제한
- 크로스 리전 시 타임아웃은 15초(기본 10초에서 연장)

### 장애 격리

Registry 탭은 React Error Boundary와 독립된 Zustand 스토어(`useRegistryStore`)로 다른 탭과 분리되어 있습니다. Registry 서비스가 완전히 중단되어도 Agents, Teams, Shared, Schedules 탭은 정상 동작합니다.

### CDK 컨텍스트 파라미터

| 파라미터 | 기본값 | 설명 |
|---------|--------|------|
| `enableAgentRegistry` | `false` | Agent Registry 통합 활성화 (`enableAgent=true` 전제 조건) |
| `agentRegistryRegion` | 배포 리전 | Agent Registry API 호출 대상 리전 |

### 환경 변수

| 변수 | 설명 |
|------|------|
| `ENABLE_AGENT_REGISTRY` | Registry 기능 활성화 플래그 |
| `AGENT_REGISTRY_REGION` | Registry API 접속 대상 리전 |

---

## 15. 멀티모달 RAG 검색 — Amazon Nova Multimodal Embeddings 통합

### 구현 상세

Amazon Bedrock Knowledge Bases의 멀티모달 검색 기능을 통합하여 텍스트, 이미지, 동영상, 음성의 크로스 모달 검색을 구현했습니다. Embedding Model Registry 패턴으로 새 임베딩 모델을 카탈로그에 등록하는 것만으로 추가할 수 있습니다.

### 아키텍처

```
cdk.context.json                    CDK Deploy Time
  embeddingModel ──────► EmbeddingModelRegistry ──► KBConfigStrategy
  multimodalKbMode ─┘        (모델 카탈로그)          (모델 비의존 KB 구성)
                                                          │
                              ┌───────────────────────────┤
                              ▼                           ▼
                    KB: Text-Only              KB: Multimodal
                    (titan-text-v2)            (nova-multimodal)
                              │                           │
                              └─────────┬─────────────────┘
                                        ▼
                              KBQueryRouter (Dual KB 시)
                                        │
                              SearchService → PermissionFilter → MediaPreviewService
```

### 배포 구성 패턴

| 파라미터 조합 | KB 구성 | 임베딩 모델 |
|---|---|---|
| `embeddingModel` 미설정 / `titan-text-v2` | 단일 KB (텍스트 전용) | titan-embed-text-v2:0 (1024dim) |
| `embeddingModel: nova-multimodal` | 단일 KB (멀티모달) | Nova Multimodal Embeddings |
| `multimodalKbMode: dual` | 2개 KB 병행 운영 | titan-text-v2 + nova-multimodal |

### CDK 파라미터

| 파라미터 | 기본값 | 설명 |
|---------|--------|------|
| `embeddingModel` | `titan-text-v2` | KB 임베딩 모델. 변경하려면 KB 재생성과 전체 데이터 재인제스트가 필요 |
| `multimodalKbMode` | `replace` | `replace`(단일 KB) 또는 `dual`(텍스트 전용 + 멀티모달 병행 운영) |

### 환경 변수

| 변수 | 설명 |
|------|------|
| `EMBEDDING_MODEL` | 사용 중인 임베딩 모델 ID |
| `MULTIMODAL_ENABLED` | 멀티모달 기능 활성화 여부 |
| `EMBEDDING_MODEL_DISPLAY_NAME` | UI 표시용 모델명 |
| `DUAL_KB_MODE` | Dual KB 모드 활성화 여부 |
| `BEDROCK_KB_ID_TEXT` | 텍스트 전용 KB ID (Dual 모드 시) |
| `BEDROCK_KB_ID_MULTIMODAL` | 멀티모달 KB ID (Dual 모드 시) |

---

## 16. Guardrails Organizational Safeguards — Bedrock Guardrails 확장

### 구현 상세

기존 Bedrock Guardrails 통합(`enableGuardrails` 파라미터)을 확장하여, `guardrailsConfig` CDK 파라미터에 의한 콘텐츠 필터 강도·토픽 정책·PII 탐지의 상세 설정, AWS Organizations Organizational Safeguards의 탐지와 표시, 채팅 응답의 GuardrailsStatusBadge 표시, 개입 로그·메트릭·CloudWatch 대시보드 통합, 관리자용 GuardrailsAdminPanel을 구현했습니다.

### 아키텍처

```
cdk.context.json                    CDK Deploy Time
  enableGuardrails ──────► buildGuardrailProps() ──► CfnGuardrail (Standalone)
  guardrailsConfig ──┘     (순수 변환 함수)             │
                                                       ├─► GUARDRAIL_ID → Lambda 환경 변수
                                                       └─► MonitoringConstruct Props
Runtime (Lambda / Next.js)
  User Input ──► Bedrock API (with guardrailIdentifier)
                    │
                    ├─► Standalone Guardrails 검사
                    └─► Organizational Safeguards 검사 (자동 적용)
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

### Fail-Open 오류 처리 전략

Guardrails 서비스 장애 시에는 Fail-Open 전략을 채택하여 채팅 기능의 가용성을 우선합니다.

| 오류 시나리오 | 백엔드 동작 | 프론트엔드 표시 |
|---|---|---|
| Guardrails API 타임아웃 (5초 초과) | 검사 생략, 모델 응답을 그대로 반환 | ⚠ 검사 불가 배지 |
| Guardrails API 5xx 오류 | 검사 생략, 오류 로그 기록 | ⚠ 검사 불가 배지 |
| Org Safeguards 탐지 API 실패 | 스탠드얼론 정보만 반환 | "조직 가드레일: 확인 불가" |
| EMF 메트릭 전송 실패 | 오류 로그 기록, 채팅 계속 | 영향 없음 |

### CDK 파라미터

| 파라미터 | 기본값 | 설명 |
|---------|--------|------|
| `enableGuardrails` | `false` | Bedrock Guardrails 활성화 |
| `guardrailsConfig` | *(없음)* | Guardrails 상세 설정 (`contentFilters`, `topicPolicies`, `piiConfig`, `contextualGrounding`) |

### 환경 변수

| 변수 | 설명 |
|------|------|
| `GUARDRAILS_ENABLED` | Guardrails 기능 활성화 여부 |
| `GUARDRAIL_ID` | 생성된 Guardrail의 ID |
| `GUARDRAIL_VERSION` | Guardrail의 버전 |

---

## 17. 음성 채팅 (Nova Sonic) — Amazon Nova Sonic 음성 대화

### 구현 상세

Amazon Nova Sonic에 의한 음성 대화 기능을 구현했습니다. 브라우저 마이크로 음성 입력을 받아 Bedrock Converse API로 음성→텍스트 변환을 한 뒤, 기존 RAG 파이프라인(Permission Filter 포함)에 입력하고, 텍스트와 음성을 동시에 출력합니다.

### 아키텍처 (Phase 1: REST 기반)

```
브라우저 (마이크) → POST /api/voice/stream → Bedrock Converse API (음성→텍스트)
                                              → KB/Agent RAG 파이프라인
                                              → 텍스트 + 음성 응답 → 브라우저
```

### 주요 컴포넌트

| 컴포넌트 | 설명 |
|---------|------|
| VoiceButton | 🎤 마이크 버튼 (녹음 중 펄스 애니메이션, Ctrl+Shift+V 단축키) |
| WaveformAnimation | Canvas 기반 파형 렌더링 (입력=파랑, 출력=초록, reduced-motion 대응) |
| VoicePlaybackControls | 일시 정지/재개, 볼륨 조정, 정지 |
| useVoiceSession | WebSocket 연결, 마이크 스트림, 무음 감지(30초), 자동 재연결(최대 3회) |
| useVoiceCapability | 음성 기능 사용 가능 여부 판정 (환경 변수 + 마이크 지원 + 권한) |

### CDK 파라미터

| 파라미터 | 기본값 | 설명 |
|---------|--------|------|
| `enableVoiceChat` | `false` | 음성 채팅 활성화. Lambda에 `bedrock:InvokeModelWithBidirectionalStream` 권한을 부여 |

### 환경 변수

| 변수 | 설명 |
|------|------|
| `VOICE_CHAT_ENABLED` | 음성 채팅 기능 활성화 여부 |
| `NOVA_SONIC_MODEL_ID` | Nova Sonic 모델 ID (`amazon.nova-sonic-v1:0`) |

---

## 18. AgentCore Policy — 에이전트 행동 제어

### 구현 상세

AgentCore Policy에 의한 에이전트 행동 제어를 구현했습니다. 자연어로 정책을 정의하고, 에이전트의 도구·API·MCP 서버 접근을 실시간으로 제한합니다. GA 버전에서는 Policy Engine + Gateway 아키텍처로 변경되었습니다.

### 아키텍처

```
Agent 액션 실행 전 → PolicyEvaluationMiddleware → AgentCore Policy API
                     ↓ allowed=true → 액션 실행
                     ↓ allowed=false → 차단 + 위반 로그 (EMF)
                     ↓ 오류 → fail-open: 실행 계속 / fail-closed: 차단
```

### 주요 컴포넌트

| 컴포넌트 | 설명 |
|---------|------|
| PolicySection | Agent 생성·편집 폼 내 정책 설정 섹션 |
| PolicyTemplateSelector | 3종 템플릿 (보안 중시, 비용 중시, 유연성 중시) |
| PolicyDisplay | Agent 상세 패널 내 정책 표시 (접기 가능) |
| PolicyBadge | 정책 적용 상태 배지 (🛡) |
| PolicyEvaluationMiddleware | 3초 타임아웃, fail-open/fail-closed 대응 |

### CDK 파라미터

| 파라미터 | 기본값 | 설명 |
|---------|--------|------|
| `enableAgentPolicy` | `false` | AgentCore Policy 활성화 (`enableAgent=true` 전제 조건) |
| `policyFailureMode` | `fail-open` | 정책 평가 실패 시 동작 (`fail-open` / `fail-closed`) |

### 환경 변수

| 변수 | 설명 |
|------|------|
| `AGENT_POLICY_ENABLED` | AgentCore Policy 기능 활성화 여부 |
| `POLICY_FAILURE_MODE` | 정책 평가 실패 시 동작 모드 |

---
## 19. FSx for ONTAP 운영 자동화 — Lambda + Step Functions를 통한 운영 효율화

### 개요

FSx for ONTAP 운영을 Lambda + Step Functions로 자동화하는 독립형 구성입니다.

이벤트 기반을 전제로 하지 않고, EventBridge Scheduler에 의한 정기 실행 또는 애플리케이션 주도로 제어합니다.

Lambda에서 NFS 마운트는 하지 않으며, ONTAP REST API / FSx API만으로 조작합니다.

### 아키텍처

```
EventBridge Scheduler (5분 간격)
  └→ Lambda: capacity_monitor
       ├→ ONTAP REST API: 볼륨 사용률 취득
       ├→ FSx API: 파일 시스템 용량 취득
       └→ 임계값 초과 → 자동 확장 + SNS 알림
수동 / API Gateway
  └→ Step Functions: snapmirror-failover
       ├→ Lambda: discover (SnapMirror 관계 검출)
       ├→ Lambda: discover_shares (CIFS/NFS 공유 검출)
       ├→ Lambda: final_transfer → check_transfer (Map: 병렬)
       ├→ Lambda: break (SnapMirror 브레이크)
       ├→ Lambda: recreate_shares (DR 측 공유 재생성)
       └→ Lambda: validate (상태 검증)
수동 / 애플리케이션
  └→ Lambda: ontap_api_executor
       └→ ONTAP REST API: 임의의 관리 작업 (보안 제어 포함)
EventBridge / 애플리케이션
  └→ Lambda: data_preprocessor
       ├→ S3 Access Point: 소스 데이터 목록
       ├→ ONTAP REST API: 메타데이터 (ACL 등) 수집
       └→ S3: 처리 결과 출력
```

### 구현 사용 사례

| # | 사용 사례 | Lambda | 트리거 |
|---|----------|--------|--------|
| 1 | SnapMirror 페일오버/페일백 | snapmirror_ops (9개 액션) | Step Functions |
| 2 | 용량 모니터링 및 자동 확장 | capacity_monitor | EventBridge (5분) |
| 3 | ONTAP 관리 API 실행 | ontap_api_executor | API Gateway / 수동 |
| 4 | AI/분석용 데이터 전처리 | data_preprocessor | EventBridge / 앱 |

### 설계 판단

| 관점 | 선택 | 이유 |
|------|------|------|
| 이벤트 기반 | **사용 안 함** | S3 Event Notification 불필요, FPolicy 불필요, 구현이 단순 |
| NFS 마운트 | **사용 안 함** | ONTAP REST API로 모든 관리 작업이 가능, 콜드 스타트가 빠름 |
| 자격 증명 | **Secrets Manager** | fsxadmin 패스워드를 안전하게 관리, IAM 역할을 통해 접근 |
| S3 Access Points | **경계로 사용** | 데이터 전처리 Lambda는 S3 Access Points를 통해서만 데이터에 접근 |

### VPC 엔드포인트 요구사항

VPC 내 Lambda에서 AWS API에 접근하려면 다음 VPC 엔드포인트가 필수입니다:

| 서비스 | 엔드포인트 유형 |
|--------|----------------|
| `com.amazonaws.{region}.secretsmanager` | Interface |
| `com.amazonaws.{region}.fsx` | Interface |
| `com.amazonaws.{region}.monitoring` | Interface |
| `com.amazonaws.{region}.sns` | Interface |
| `com.amazonaws.{region}.s3` | **Gateway** (Lambda 서브넷의 라우트 테이블에 연결 필요) |

### AWS 환경 검증 결과 (2026-05-01)

| 테스트 | 결과 | 상세 |
|--------|------|------|
| CFn 스택 배포 | ✅ PASS | 전체 리소스 생성 성공 |
| ONTAP REST API 연결 | ✅ PASS | ONTAP 9.17.1P4D3, 5/5 API 테스트 통과 |
| capacity_monitor (드라이 런) | ✅ PASS | FS 1024 GiB + 볼륨 모니터링 성공 |
| capacity_monitor (실제 확장) | ✅ PASS | 4 볼륨 × 20% 확장 확인 |
| ontap_api_executor | ✅ PASS | GET /cluster 성공 |
| snapmirror_ops (discover) | ✅ PASS | discover + discover_shares 성공 |
| SnapMirror E2E (break/resync) | ✅ PASS | 11/11 테스트 (create→transfer→break→resync→cleanup) |
| Step Functions | ✅ PASS | Discover → DiscoverShares → Done: SUCCEEDED |
| EventBridge Scheduler | ✅ PASS | 5분 간격 자동 실행 확인 (CloudWatch Logs) |
| data_preprocessor (FSx for ONTAP S3 Access Points) | ✅ PASS | scan (.md 파일 5개), collect_metadata, generate_tasks |

### 검증에서 얻은 지식

- **S3 Gateway VPC 엔드포인트 필수**: FSx for ONTAP S3 Access Points를 통한 접근에 필요합니다. Lambda 서브넷의 라우트 테이블에 연결해야 합니다
- **fsxadmin 패스워드 동기화**: Secrets Manager의 값과 FSx for ONTAP의 실제 패스워드가 일치해야 합니다
- **SnapMirror 초기 전송**: 관계 생성 후 명시적으로 `/transfers` POST로 초기 전송을 시작해야 합니다
- **CloudWatch 메트릭**: StorageCapacityUtilization을 취득하지 못하는 경우가 있습니다 → ONTAP API로 폴백

### 용량 모니터링 가드레일

| 파라미터 | 기본값 | 용도 |
|----------|--------|------|
| `DRY_RUN` | `true` | 안전한 기본값 — 실행하지 않고 로그만 기록 |
| `MAX_GROW_PER_ACTION_PCT` | 50% | 1회당 최대 확장률 |
| `MAX_GROW_PER_DAY_GIB` | 500 GiB | 1일당 최대 확장량 |

### TLS 검증

TLS 인증서 검증은 기본적으로 활성화되어 있습니다(`ONTAP_VERIFY_SSL=true`). 프로덕션 환경에서는 `ONTAP_CA_CERT_PATH`로 CA 번들을 지정합니다. 랩/PoC에서는 `ONTAP_VERIFY_SSL=false`를 명시적으로 설정합니다.

### 테스트

38개 단위 테스트: TLS 검증 모드, SnapMirror 이중 초기화 경로(10개 액션), 용량 가드레일, S3 Access Points 작업.

### 비용

| 컴포넌트 | 월간 |
|----------|------|
| Lambda (전체 4개 함수) | ~$1.65 |
| Step Functions | ~$0.05 |
| EventBridge Scheduler | ~$0.00 |
| Secrets Manager | ~$0.40 |
| CloudWatch Logs | ~$0.50 |
| **합계** | **~$2.60** |

### 19.1 기존 워크플로를 AI 에이전트의 도구로 만들기 (AgentCore Gateway + Step Functions 커넥터)

위의 Step Functions 워크플로는 스테이트 머신을 수정하지 않고 Amazon Bedrock AgentCore Gateway를 통해 AI 에이전트의 도구로 공개할 수 있습니다. Gateway의 Step Functions 커넥터(`connectorId: "states"`)를 사용하면 도구 정의, 인가, 실행 가능한 스테이트 머신을 Gateway 쪽에서 한꺼번에 관리할 수 있어, Lambda나 MCP 서버를 따로 작성할 필요가 없습니다. 판단(언제 실행하고 무엇을 입력할지)은 에이전트에 맡기고, 절차(어떤 단계를 어떤 순서로 실행할지)는 스테이트 머신이 강제합니다. 승인 분기나 감사 기록처럼 반드시 지켜야 하는 것은 워크플로 쪽에 남길 수 있습니다. **[documented]** 커넥터는 10개 작업을 공개할 수 있으며, `StartExecution` / `StartSyncExecution` / `ListExecutions` / `DescribeStateMachine`은 생성 시 스테이트 머신을 고정합니다(고정한 ARN은 도구 스키마에 나타나지 않으며 교체할 수 없음). 출처: https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-target-connector-step-functions.html

#### 설계 방침 (이 리포지토리)

DR 페일오버는 되돌릴 수 없는 전환이므로 방어를 3개 층으로 나눕니다.

| 층 | 내용 |
|----|------|
| 범위 | 기본은 읽기 계열 4개 작업만(`DescribeStateMachine` / `ListExecutions` / `DescribeExecution` / `GetExecutionHistory`). 부작용 없음 |
| opt-in | 쓰기(`StartExecution` / `StopExecution`)는 `enableSfnWriteOps=true`로 명시적으로 활성화 |
| Cedar | 쓰기 opt-in 시 Policy Engine으로 시작·중지를 제한된 역할의 호출자에게만 허용(`sfnWriteOpsRolePattern`). 패턴 미지정이면 모든 역할 거부 |

Gateway는 KB 검색용 Gateway와 별도로 구성합니다(`DemoSfnToolsGatewayStack`). 타깃은

서비스 역할을 공유하므로, DR 작업을 KB 검색 도구와 같은 역할에 동거시키지 않기 위한 분리입니다.

스테이트 머신은 STANDARD이므로 Express 전용 `StartSyncExecution`은 사용하지 않고,

`StartExecution` + `DescribeExecution`의 비동기 패턴으로 다룹니다. task token 계열(`SendTask*`)은

공개하지 않습니다.

#### 활성화

```bash
npx cdk deploy perm-rag-demo-demo-SfnToolsGateway --require-approval never \
  -c enableSfnTools=true \
  -c sfnFailoverArn=arn:aws:states:<region>:<account>:stateMachine:<standard-workflow>
# 쓰기를 활성화하고 operator 역할에만 허용하는 경우
#   -c enableSfnWriteOps=true -c sfnWriteOpsRolePattern=snapmirror-operator
```

스테이트 머신 ARN은 컨텍스트로 전달합니다. `automation/fsxn-ops`는 별도의 SAM / CFn 스택이며,

그 출력에 CFn Export가 없기 때문에 `Fn.importValue`는 사용할 수 없습니다.

#### 검증 결과

| 항목 | 결과 |
|------|------|
| `connectorId: "states"` 수락 (Gateway + Target 생성) | **[verified 2026-10-31 / ap-northeast-1]** read-only로 배포하여 CREATE_COMPLETE |
| `tools/list`가 읽기 계열 4개 도구를 공개 | **[verified 2026-10-31 / ap-northeast-1]** `<target>___<operation>` 형식. 고정 ARN은 스키마에서 사라짐 |
| `DescribeStateMachine`의 tool call | **[verified 2026-10-31 / ap-northeast-1]** `isError: False`, 고정한 STANDARD 스테이트 머신의 메타데이터를 취득 |
| 쓰기(`StartExecution`)의 실제 동작 | **[hypothesis]** 실제 워크플로에 부작용이 있어 **미검증** |
| Cedar `ENFORCE`의 거부 경로 | **[hypothesis]** 쓰기 검증과 세트이므로 **미검증** |
| 일본어 입력 문자 깨짐 | **[field-observation]** 별도 보고에서 관측. 읽기에는 일본어 입력 경로가 없어 **재현 미확인** |

#### 샘플 에이전트

에이전트 측에서의 호출 예는 [`examples/sfn-agentcore-gateway/`](../../examples/sfn-agentcore-gateway/README.md)

(Strands Agents, 스탠드얼론)에 있습니다. 시스템 프롬프트에 입력 스키마를 제공하고, 도구를

`snapmirror*`로 좁히는 방법을 보여 줍니다.

### 관련 파일

| 파일 | 내용 |
|------|------|
| `lib/stacks/demo/demo-sfn-tools-gateway-stack.ts` | Step Functions 도구 Gateway (전용 스택) |
| `examples/sfn-agentcore-gateway/` | Strands 샘플 에이전트 |
| `automation/fsxn-ops/stepfunctions/snapmirror-failover.asl.json` | 페일오버 ASL |
| `automation/fsxn-ops/stepfunctions/snapmirror-failback.asl.json` | 페일백 ASL |
| `automation/fsxn-ops/lambda/capacity_monitor/handler.py` | 용량 모니터링 |
| `automation/fsxn-ops/lambda/ontap_api_executor/handler.py` | API 범용 실행 |
| `automation/fsxn-ops/lambda/snapmirror_ops/handler.py` | SnapMirror 작업 |
| `automation/fsxn-ops/lambda/data_preprocessor/handler.py` | 데이터 전처리 |
| `automation/fsxn-ops/cfn/fsxn-ops-stack.yaml` | 통합 CFn 템플릿 |
| `automation/fsxn-ops/docs/why-this-makes-fsxn-easier.md` | 편해지는 이유 |
| `automation/fsxn-ops/docs/aws-verification-report.md` | AWS 검증 보고서 |

## 20. 도구 — 번역·교정·다이어그램 생성·Web 추출·이미지 생성·유스케이스

### 구현 상세

`/genai/tools`에는 문서를 근거로 하지 않는 작업도 할 수 있는 도구들이 나열되어 있습니다. KB 모드의 카드 목록 중 "도구" 분류와 상단 내비게이션에서 열 수 있습니다.

| 도구 | 내용 | 입력 |
|------|------|------|
| 번역 | 13개 언어로 번역. 문체(원문 유지·정중체·구어체)와 용어 보충을 지정할 수 있음 | 텍스트 또는 사내 문서 |
| 교정 | 오탈자·문법·표기 불일치 지적(원래 표기·수정안·이유)과 수정한 전체 문장 | 텍스트 또는 사내 문서 |
| 다이어그램 생성 | 플로차트 등 9종의 다이어그램을 Mermaid로 생성하여 화면에 그림. SVG와 Mermaid 코드를 저장할 수 있음 | 텍스트 또는 사내 문서 |
| Web 추출 | URL의 페이지 본문을 추출하여 요약, 본문 추출, 질문에 대한 답변을 수행 | URL |
| 이미지 생성 | 텍스트로 이미지를 생성하여 화면에 표시하고 다운로드할 수 있음. 프롬프트는 텍스트 모델에 작성시킬 수 있음. 원본 이미지를 전달하면 그 이미지를 바탕으로 생성. 기본값은 비활성화 | 프롬프트, 또는 원본 이미지와 프롬프트 |
| 플로 | 관리자가 등록한 Bedrock Flows의 플로를 호출. 사내 데이터를 읽는 노드나 외부에 쓰는 노드를 포함한 플로는 호출하지 않음. 기본값은 비활성화 | 텍스트 |
| 마이 유스케이스 | 프롬프트 템플릿을 저장하고 카드처럼 반복 사용. 사내 문서를 입력에 추가할 수도 있음. JSON으로 내보내기와 가져오기, 활성화하면 다른 사용자와 공유도 가능 | 텍스트 |

텍스트 모델은 `TOOLS_MODEL_ID`를 설정했을 때는 그 모델, 설정하지 않았을 때는 모델 카탈로그의 경량 티어입니다([§21](#21-모델-선택-방법--bedrock-api에서-실행-시점에-결정하는-모델)). 2026-11-15 도쿄에서는 `jp.anthropic.claude-haiku-5-5`였습니다.

### 권한과 안전

- **사내 문서를 입력으로 할 때**: Knowledge Base를 검색하고, KB 모드와 동일한 `filterByPermissions`(`sid-filter.ts`)를 통과한 문서만 모델에 전달합니다. 읽을 수 없는 문서의 이름·SID·본문은 반환하지 않으며 모델에도 전달하지 않습니다. 테스트는 번역·교정·다이어그램 생성·유스케이스 각각에서 읽을 수 없는 문서의 흔적이 모델 입력에 없음을 확인합니다
- **Web 추출 (SSRF 대책)**: 페이지는 WebApp Lambda에서 가져오므로 다음을 거부합니다
  - http / https 이외의 스킴, 기본 이외의 포트, 인증 정보를 포함한 URL, `localhost`와 `.internal`
  - 이름 해석 결과에 공개되지 않은 주소(프라이빗, 링크 로컬, 메타데이터 `169.254.169.254`, IPv6 유니크 로컬, IPv4 매핑 형식)가 하나라도 포함된 호스트
  연결은 확인한 주소로 고정하며(DNS 재해석으로 교체할 수 없음), 리다이렉트는 3회까지, 한 단계마다 다시 확인합니다. 타임아웃은 10초, 상한은 2 MB입니다
- **유스케이스**: DynamoDB `${prefix}-user-use-cases`에 사용자별(키는 세션의 사용자)로 저장합니다. 공유하지 않은 다른 사용자의 것은 목록에 나오지 않으며, ID를 지정해도 실행할 수 없습니다
- **플로** (`-c flows='[{"flowId":"…","aliasId":"…","name":"…","description":"…"}]'`, 기본값 비활성화): 이유와 판단은 [MCP와 Flows 위협 모델](../mcp-flows-threat-model.md)에 있습니다. 호출할 때마다 별칭이 가리키는 버전의 정의를 읽어, 입력·출력·프롬프트·조건·반복·수집·루프(내부 노드 포함)만으로 구성되어 있는지 확인하고, 다른 노드를 포함한 플로는 호출하지 않고 400을 반환합니다. 화면에는 플로의 이름과 설명만 전달하고 ID는 전달하지 않습니다. 웹 앱의 역할에는 등록한 별칭에 대한 `InvokeFlow`와 `GetFlowAlias`, 등록한 플로에 대한 `GetFlowVersion`만 부여합니다
- **유스케이스 공유** (`-c enableUseCaseSharing=true`, 기본값 비활성화): 소유자가 "공유"로 설정한 유스케이스는 로그인한 모든 사용자의 목록에 나타나며 실행과 복사를 할 수 있습니다. 편집과 삭제는 소유자만 할 수 있고, 다른 사용자가 소유자의 ID로 저장·삭제해도 반영되지 않습니다(키는 항상 세션의 사용자). 목록에 소유자는 표시되지 않습니다(자신의 것인지만 반환). 사내 문서를 사용하는 유스케이스를 실행하면, 검색하는 것은 **실행한 사람**이 읽을 수 있는 문서이며 소유자의 권한은 사용하지 않습니다. 관리자 역할의 사용자는 누구의 것이든 공유를 중지시킬 수 있습니다(유스케이스는 소유자의 손에 비공개로 남음). 공유 중인 항목만 희소 인덱스 `shared-index`에 들어가며, 목록은 이 인덱스를 1회 조회합니다(200건까지). 플래그를 다시 비활성화하면 공유 목록과 다른 사용자의 실행이 중지되고, 각 항목의 공유 표시는 남습니다
- **내보내기와 가져오기**: 자신의 유스케이스를 JSON(`format: "rag-use-cases"`, `version: 1`)으로 내보냅니다. 내용은 이름·설명·템플릿·사내 문서 사용 여부뿐이며 사용자·ID·일시는 포함되지 않습니다. 가져오기는 파일당 50건까지, 1 MB까지이며, 모두 새로운 비공개 유스케이스가 됩니다. 1건이라도 잘못되면 아무것도 쓰지 않으며(1회 트랜잭션), 가져오면 1인당 50건을 넘는 경우에도 거부합니다
- **이미지 생성**: `-c enableImageGeneration=true`로 활성화됩니다. 리전은 `imageGenerationRegion`(기본 `us-west-2`), 모델은 `imageGenerationModelId`(기본 `stability.stable-image-core-v1:1`)입니다. 리전이 일본 밖이면 화면에 "프롬프트와 생성한 이미지는 일본 밖에서 처리됩니다"라고 표시합니다
  - **프롬프트 작성 맡기기**: 만들고 싶은 이미지의 이미지(어떤 언어든, 2000자까지)를 바탕으로, 텍스트 모델(도구와 동일, 이 리전에서 처리)이 영어 프롬프트, 넣지 않을 요소, 선택한 이유를 작성합니다. 이미지 모델은 호출하지 않습니다. 입력은 `<input>`으로 감싸고, 안의 지시를 따르지 않도록 system에 적어 두었습니다
  - **원본 이미지**: PNG·JPEG·WebP 이미지(3 MB까지)를 전달하면 그 이미지와 프롬프트로 새 이미지를 만듭니다. Stable Image Core는 텍스트만 받으므로, 이 경우에만 `imageToImageModelId`(기본 `stability.sd3-5-large-v1:0`)를 `mode: image-to-image`로 같은 리전에서 호출합니다. 변화 정도(`strength`, 0~1, 기본 0.6)를 선택할 수 있고, 종횡비는 원본 이미지를 따릅니다. 모델을 호출하기 전에 파일 선두에서 형식과 가로세로 픽셀 수를 읽어, 한 변이 64픽셀 미만이거나 9,437,184픽셀을 초과하는 것을 거부합니다. 이 두 값은 Stability 이미지 서비스 문서의 값이며, Bedrock의 SD3.5 Large에 같은 상한이 있는지는 확인하지 않았습니다. 3 MB는 base64로 만든 본문이 Lambda 요청 상한(6 MB)에 들어가도록 정한 값입니다. 원본 이미지도 일본 밖에서 처리됨을 화면에 표시합니다

**[verified 2026-11-14 / ap-northeast-1, us-west-2 외 12개 리전]** 도쿄 리전에는 이미지를 출력하는 모델이 없습니다(`list-foundation-models --by-output-modality IMAGE`가 0건). 텍스트에서 이미지를 만드는 모델(Stable Image Core / Ultra, SD3.5 Large)은 확인한 리전 중 us-west-2에만 있으며, 온디맨드뿐이고 추론 프로파일은 없습니다. 확인한 것은 us-east-1, us-east-2, us-west-2, eu-west-1, eu-central-1, eu-west-3, ap-southeast-1, ap-southeast-2, ap-northeast-1~3, ap-south-1, ca-central-1, sa-east-1입니다. 이 때문에 기본값을 us-west-2로 했습니다. **[documented]** Amazon Nova Canvas와 Nova Reel은 2026-09-30에 EOL이 되었고, Titan Image Generator도 제공이 종료되었습니다([Bedrock 모델 카드](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-canvas.html)).

### 구현 파일

| 파일 | 역할 |
|------|------|
| `docker/nextjs/src/lib/genu-tools/` | 프롬프트, Converse 호출, 문서 취득, Web 취득, 이미지, 유스케이스 |
| `docker/nextjs/src/app/api/tools/` | `/api/tools/<tool>`, `/api/tools/use-cases`, `/api/tools/config`. 세션이 없으면 401 |
| `docker/nextjs/src/components/tools/` | 화면(`ToolsWorkspace.tsx`)과 Mermaid 렌더링(`MermaidView.tsx`, securityLevel `strict`) |
| `lib/stacks/demo/demo-webapp-stack.ts` | 유스케이스 테이블과 공유 인덱스, 환경 변수, IAM |

---

## 21. 모델 선택 방법 — Bedrock API에서 실행 시점에 결정하는 모델

**결론**: 애플리케이션 코드는 모델 ID를 갖지 않습니다. 어떤 모델이 있는지, 어떻게 호출하는지, 어느 것이 최신인지, 사용할 수 있는지를 해당 리전의 Bedrock API에서 실행 시점에 구합니다. 새 모델의 공개와 오래된 모델의 폐지는 코드를 변경하지 않고 반영됩니다.

| 결정할 것 | 정보의 출처 |
|---|---|
| 목록에 표시할 모델 | `ListFoundationModels`의 ACTIVE인 것 (LEGACY는 표시하지 않음) |
| 최신 순서 | `modelLifecycle.startOfLifeTime` |
| 호출에 사용할 ID | 온디맨드면 모델 ID, 아니면 `ListInferenceProfiles`의 프로파일 |
| 선택 가능 여부 | `GetFoundationModelAvailability`와 실제 호출의 AccessDenied |

- **티어(tier)**: 경량·표준·고성능·폴백·음성의 5개이며, 각각 계열 패턴(`anthropic.claude-*sonnet*` 등)으로 지정합니다. 각 티어는 그 계열에서 가장 새로운 ACTIVE 모델이 됩니다. Smart Routing, 도구, 에이전트 기본값, KB 폴백, 이미지 설명, 음성이 이 티어를 사용합니다. 지정은 CDK context의 `modelFamily*`입니다
- **추론 프로파일 선택 방법**: 기본값(`modelProfilePreference=nearest`)은 전송 대상 리전이 가장 적은 것입니다. 도쿄에서는 온디맨드, `jp.`, `apac.`, `global.` 순입니다. `global`을 지정하면 `global.` 프로파일이 있을 때 그것을 사용합니다. `global.`로 호출하는 모델은 선택 화면에 `global` 표시가 붙습니다
- **일본 내 처리 우선**: 기본적으로 티어의 모델을 선택할 때 `global.`로만 호출할 수 있는 모델보다 리전 내 또는 `jp.`/`apac.`로 호출할 수 있는 모델을 먼저 고릅니다. 최신 여부는 그 안에서 비교합니다. 2026-11-15 도쿄에서는 Sonnet 5.5와 Sonnet 5가 `global.`뿐이므로 표준 티어는 `jp.anthropic.claude-sonnet-4-6`이 됩니다. 계열에 `global.` 모델만 있으면 그것을 사용합니다. `global`을 지정하면 최신 여부만으로 선택합니다
- **폐지된 모델**: 저장된 설정이나 에이전트 정의가 LEGACY 모델이나 목록에 없는 ID를 가리켜도, 같은 계열 티어의 최신 모델로 대체하여 호출합니다
- **신청이 필요한 모델**: 목록에는 표시하지만 선택할 수 없습니다. `agreementAvailability`가 `NOT_AVAILABLE`이어도 호출할 수 있는 모델이 있으므로(2026-11-15에 ap-northeast-1에서 Opus 4.8과 Haiku 5.5를 호출하여 확인), 이 값만으로는 선택 불가로 하지 않습니다
- **캐시**: 1시간(`MODEL_CATALOG_TTL_SECONDS`). 갱신에 실패하면 이전 결과를 사용합니다
- **수동으로 정하는 것**: 티어의 계열과, 배포 시점에 값이 필요한 모델(Bedrock Agents (Classic)의 초기 모델, AgentCore Optimization의 초기 설정, 임베딩 모델, 이미지 모델)뿐입니다. `make model-ids`는 이들 이외의 장소에 모델 ID가 적히면 실패합니다

**범위**: 선택 규칙은 2026-11-15에 ap-northeast-1에서 기록한 API 응답(`docker/nextjs/src/__tests__/model-catalog/tokyo-2026-11-15.json`)으로 테스트합니다. 2026-11-15에 ap-northeast-1에 배포하여 화면과 API로 확인했습니다([평가 §3.7](../evaluation.md)).

## 22. PWA — 설치와 오프라인 페이지

웹 앱을 홈 화면이나 PC에 설치할 수 있으며, 네트워크가 끊겼을 때는 연결을 확인하라는 안내 페이지를 표시합니다. 설정은 필요 없습니다(프로덕션 빌드에서 항상 활성화).

| 요소 | 내용 |
|---|---|
| `public/manifest.json` | 이름, 색상, 아이콘 3종(192, 512, 마스커블 512). 이전에는 `icons`가 비어 있어 설치 조건을 충족하지 못했음. 존재하지 않는 `/chatbot`을 가리키던 `share_target`은 삭제함 |
| `public/sw.js` | 서비스 워커. 캐시하는 것은 **모든 사용자에게 동일한 파일뿐**: `/_next/static/`(파일명이 내용에 따라 바뀌는 빌드 산출물, 최대 150건), `/icons/`, `/offline.html` |
| `public/offline.html` | 페이지 로드가 네트워크 실패로 끝났을 때 표시하는 안내(일본어와 영어. 저장하지 않았음을 명기) |
| `ServiceWorkerRegister` | 프로덕션 빌드에서만 `/sw.js`를 등록. `next dev`에서는 등록하지 않음 |

**캐시하지 않는 것**: API 응답, 인증, 페이지(HTML), 다른 오리진에 대한 요청, GET 이외. 페이지와 API는 네트워크만 사용합니다. 같은 브라우저를 다음 사람이 사용해도 이전 사용자의 질문·답변·문서 조각은 Cache Storage에 없습니다. 로그아웃 시 삭제하는 처리가 필요 없는 것은 처음부터 넣지 않기 때문입니다. 페이지나 API 응답을 캐시하는 변경은 사용자별로 캐시를 분리하고 로그아웃 시 삭제하는 설계와 세트가 아니면 넣지 않습니다(`public/sw.js` 맨 앞에도 적혀 있습니다).

**오프라인 시 동작**: 한 번 연 페이지라도 네트워크가 없으면 내용 대신 안내 페이지를 표시합니다(오래된 답변을 표시하는 기능은 없습니다).

**메시지 보류(`message-queue.ts`)와의 관계**: `registerBackgroundSync()`가 `sync-messages`를 등록하지만, 서비스 워커에 `sync` 처리는 없고, 이를 호출하는 `useMessageQueue`도 어떤 화면에서도 사용되지 않습니다. 이번 변경에서는 건드리지 않았습니다.

**업데이트**: `public/sw.js`가 바뀌면 브라우저가 다음 로드 때 교체합니다(Function URL은 `cache-control: public, max-age=0`, CloudFront 캐시는 비활성화). 캐시 버전은 `CACHE_NAME`(`rag-static-v1`)이며, 올리면 오래된 캐시를 삭제합니다.

## API 구현 상태

| 기능 | 백엔드→AWS SDK | 구현 방식 | GA 시 대응 |
|------|---------------|----------|-----------|
| Agent Registry | AWS SDK (`@aws-sdk/client-agent-registry`, `-control`) | `registry-client.ts` → `agent-registry` 네임스페이스 API | 이전 네임스페이스의 SigV4 서명 HTTP에서 교체 완료 |
| 멀티모달 RAG | AWS SDK v3 | `BedrockAgentRuntimeClient` + `RetrieveCommand` | 대응 불필요 (완전 구현) |
| Guardrails | AWS SDK v3 | `BedrockClient` + `ListGuardrailsCommand` / `GetGuardrailCommand` | 대응 불필요 (완전 구현) |
| Episodic Memory | AWS SDK v3 | `BedrockAgentCoreClient` + `RetrieveMemoryRecordsCommand` | 대응 불필요 (완전 구현) |
| Voice Chat | REST + Converse API | `BedrockRuntimeClient` + `ConverseCommand` → RAG 파이프라인 | Phase 2: WebSocket + `InvokeModelWithBidirectionalStream` |
| AgentCore Policy | SigV4 서명 HTTP | `callAgentPolicyAPI` → Bedrock REST API | SDK 커맨드로 교체 |

## 전체 시스템 아키텍처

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

### CDK 스택 구성 (7개 스택)

| # | 스택 | 리전 | 주요 리소스 |
|---|------|------|-----------|
| 1 | WafStack | us-east-1 | WAF WebACL, IP Set |
| 2 | NetworkingStack | ap-northeast-1 | VPC, Subnets, Security Groups, VPC Endpoints (선택 사항) |
| 3 | SecurityStack | ap-northeast-1 | Cognito User Pool, Client, SAML IdP + Cognito Domain (AD Federation 활성화 시), AD Sync Lambda (선택 사항) |
| 4 | StorageStack | ap-northeast-1 | FSx for ONTAP + SVM + Volume, S3, DynamoDB×2, AD, KMS 암호화 (선택 사항), CloudTrail (선택 사항) |
| 5 | AIStack | ap-northeast-1 | Bedrock KB, S3 Vectors / OpenSearch Serverless (`vectorStoreType`으로 선택), Bedrock Guardrails (선택 사항) |
| 6 | WebAppStack | ap-northeast-1 | Lambda (Docker), CloudFront, Permission Filter Lambda (선택 사항), MonitoringConstruct (선택 사항) |
| 7 | EmbeddingStack (선택 사항) | ap-northeast-1 | EC2, ECR, ONTAP ACL 자동 취득 (선택 사항) |

### CDK 컨텍스트 파라미터 목록

| 파라미터 | 단계 | 기본값 | 설명 |
|---------|------|--------|------|
| `enableEmbeddingServer` | - | `false` | Embedding 서버 활성화 |
| `ontapMgmtIp` | 2 | (없음) | ONTAP 관리 IP (ACL 자동 취득) |
| `ontapSvmUuid` | 2 | (없음) | SVM UUID (ACL 자동 취득) |
| `useS3AccessPoint` | 2 | `false` | S3 Access Points를 KB 데이터 소스로 사용 |
| `usePermissionFilterLambda` | 3 | `false` | Permission Filter Lambda 활성화 |
| `enableGuardrails` | 4 | `false` | Bedrock Guardrails 활성화 |
| `guardrailsConfig` | 4 | (없음) | Guardrails 상세 설정 (`contentFilters`, `topicPolicies`, `piiConfig`, `contextualGrounding`). `enableGuardrails=true` 시에만 유효 |
| `enableKmsEncryption` | 4 | `false` | KMS 암호화 (S3, DynamoDB) |
| `enableCloudTrail` | 4 | `false` | CloudTrail 감사 로그 |
| `enableVpcEndpoints` | 4 | `false` | VPC Endpoints (Bedrock, SSM 등) |
| `enableMonitoring` | - | `false` | CloudWatch Dashboard + SNS Alerts + EventBridge 모니터링 |
| `monitoringEmail` | - | (없음) | 알림 통지 이메일 주소 |
| `enableAgentCoreMemory` | - | `false` | AgentCore Memory 활성화 (단기/장기 기억) (`enableAgent=true` 전제 조건) |
| `enableEpisodicMemory` | - | `false` | 에피소드 기억 활성화 (`enableAgentCoreMemory=true` 전제 조건) |
| `enableAgentCoreObservability` | - | `false` | AgentCore Runtime 메트릭을 대시보드에 통합 |
| `enableAdvancedPermissions` | - | `false` | 시간 기반 접근 제어 + 권한 판정 감사 로그 |
| `enableAgentRegistry` | - | `false` | Agent Registry 통합 (Agent Directory에 Registry 탭 추가) |
| `agentRegistryRegion` | - | 배포 리전 | Agent Registry API 호출 대상 리전 |
| `agentRegistryArn` | - | (없음) | 레지스트리 ARN (`arn:aws:agent-registry:<region>:<account>:registry/<id>`. 사전에 `aws agent-registry-control create-registry`로 생성 필요. 지정하면 IAM 허용도 이 레지스트리로만 한정됨) |
| `embeddingModel` | - | `titan-text-v2` | KB 임베딩 모델 (`titan-text-v2` / `nova-multimodal`) |
| `multimodalKbMode` | - | `replace` | 멀티모달 KB 모드 (`replace` / `dual`) |
| `enableVoiceChat` | - | `false` | 음성 채팅(Amazon Nova Sonic) 활성화 |
| `enableAgentPolicy` | - | `false` | AgentCore Policy(에이전트 행동 제어) 활성화 |
| `policyFailureMode` | - | `fail-open` | 정책 평가 실패 시 동작 (`fail-open` / `fail-closed`) |
