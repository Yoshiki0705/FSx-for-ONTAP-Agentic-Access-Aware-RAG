# Production Readiness Checklist

**🌐 Language:** [日本語](../production-readiness-checklist.md) | **English** | [한국어](../ko/production-readiness-checklist.md) | [简体中文](../zh-CN/production-readiness-checklist.md) | [繁體中文](../zh-TW/production-readiness-checklist.md) | [Français](../fr/production-readiness-checklist.md) | [Deutsch](../de/production-readiness-checklist.md) | [Español](../es/production-readiness-checklist.md)


**Created**: 2026-05-21  
**Status**: Draft  
**Audience**: Teams considering PoC → Production migration

---

## Overview

This document provides a checklist of items to verify when migrating the Permission-aware RAG system from a PoC environment to a production environment.

---

## Maturity Level Definitions

| Level | Name | Description | Target |
|-------|------|-------------|--------|
| L1 | Demo | Verify operation with bundled sample data and users. Fastest deployment | Technical validation, internal demos |
| L2 | PoC | Connect customer AD/IdP, ingest real files, collect evaluation logs | Customer proposals, effectiveness verification |
| L3 | Production | Multi-account, audit log retention, DR, SLO, threat model, operations Runbook | Production business use |

---

## L1 → L2 (Demo → PoC) Checklist

### Authentication & ID Federation
| Check item | Approver | Done |
|------------|----------|------|
| Connect Cognito User Pool to customer IdP (OIDC / SAML / LDAP) | Tech lead | ☐ |
| Confirm successful SSO sign-in with test users | Tech lead | ☐ |
| Confirm automatic SID / UID+GID retrieval is working | Security owner | ☐ |
| Set `authFailureMode` to `fail-closed` and confirm blocking behavior on permission retrieval failure | Security owner | ☐ |

### Data Ingestion
| Check item | Approver | Done |
|------------|----------|------|
| Place real files (10–100) on FSx for ONTAP volume | Data owner | ☐ |
| Confirm `.metadata.json` is generated correctly | Tech lead | ☐ |
| Confirm Bedrock KB data source sync completes successfully | Tech lead | ☐ |
| Confirm search results are correctly filtered for users with different permissions | Security owner | ☐ |

### Evaluation
| Check item | Approver | Done |
|------------|----------|------|
| Qualitative evaluation of answer accuracy (10+ questions) | Evaluation owner | ☐ |
| Confirm zero permission violations | Security owner | ☐ |
| Measure response times (P50 / P95 / P99) | Tech lead | ☐ |

---

## L2 → L3 (PoC → Production) Checklist

### 1. Security

#### Encryption

- [ ] KMS CMK encryption for S3 / DynamoDB / FSx (`enableKmsEncryption=true`)
- [ ] Enable KMS key rotation
- [ ] Enforce TLS 1.2 or higher (CloudFront, ALB, FSx)
- [ ] Manage passwords and API keys with Secrets Manager (do not hardcode in `cdk.context.json`)

#### Network

- [ ] Enable VPC endpoints (`enableVpcEndpoints=true`)
  - S3, DynamoDB, Bedrock, Bedrock Agent, CloudWatch Logs, STS
- [ ] Minimize security group permissions (remove unnecessary inbound rules)
- [ ] Restrict outbound traffic via NAT Gateway
- [ ] Configure appropriate CloudFront Geo restrictions

#### WAF

- [ ] Set production rate limit values (default: 2000 req/5min)
- [ ] Configure IP allow list (internal IPs only)
- [ ] Enable WAF log storage to S3
- [ ] Consider adding Bot Control rules

#### IAM

- [ ] Minimize Lambda execution role permissions
- [ ] Minimize Bedrock KB role permissions
- [ ] Restrict cross-account access
- [ ] Detect unused permissions with IAM Access Analyzer

### 2. Audit & Logging

- [ ] Enable CloudTrail (all regions, management events + data events)
- [ ] Set CloudWatch Logs retention period (minimum 1 year)
- [ ] Enable S3 access logging
- [ ] Track permission changes via DynamoDB Streams
- [ ] Enable Bedrock model invocation logging
- [ ] Prevent audit log tampering (S3 Object Lock / Glacier Vault Lock)
- [ ] Store RAG search logs (user ID, query, referenced documents, filtering results)

### 3. Availability & DR

- [ ] Confirm FSx for ONTAP Multi-AZ configuration
- [x] Enable DynamoDB Point-in-Time Recovery (PITR) — enabled by the stacks for every table; pinned by `tests/transfer-family-stack.test.ts`
- [ ] Enable S3 versioning
- [ ] Configure backup schedule (FSx automatic backups)
- [ ] Define and verify RTO / RPO
- [ ] Select DR region and design SnapMirror replication
- [ ] Create manual failover procedure documentation

### 4. Operations

- [ ] Configure CloudWatch dashboard (`enableMonitoring=true`)
- [ ] Set alert thresholds
  - Lambda error rate > 1%
  - Bedrock latency P95 > 10s
  - DynamoDB throttling
  - FSx storage utilization > 80%
- [ ] Create operations Runbook
  - KB re-sync procedure
  - Permission cache force-clear procedure
  - Emergency permission revocation procedure
  - Rollback procedure
- [ ] Define incident response flow
- [ ] Establish on-call structure

### 5. Cost Management

- [ ] Set cost alerts with AWS Budgets
- [ ] Define tagging strategy (Environment, Project, CostCenter)
- [ ] S3 lifecycle policy (Glacier migration for logs)
- [ ] Set appropriate Lambda memory and timeout values
- [ ] Monitor Bedrock model usage
- [ ] Establish monthly cost review process

### 6. Scalability

- [ ] Select DynamoDB capacity mode (On-Demand vs Provisioned)
- [ ] Configure Lambda concurrency limits
- [ ] Verify Bedrock throughput (consider Provisioned Throughput)
- [ ] Set appropriate FSx throughput capacity
- [ ] Optimize CloudFront caching strategy

### 7. Compliance

- [ ] Establish data classification policy (Confidential, Internal, Public)
- [ ] Define personal information handling rules
- [ ] Define data retention periods
- [ ] Prepare terms of service and privacy policy
- [ ] Address industry-specific regulations (Healthcare: HIPAA, Finance: FISC, Public: ISMAP)

### 8. Testing

- [ ] Execute permission matrix tests (see [tests/permission-matrix/](../../tests/permission-matrix/))
- [ ] Load testing (2x expected concurrent users)
- [ ] Security testing (penetration testing)
- [ ] DR testing (failover / failback)
- [ ] Permission change propagation testing (ACL change → search result reflection)
- [ ] Threat model review (confirm countermeasures against the 10 threat categories in [threat-model.md](../threat-model.md))
### 9. Model Lifecycle Management
- [ ] Track the EOL (End of Life) dates of models in use (subscribe to AWS Health Dashboard)
- [ ] Define a quality-gate process for model updates:
  - Permission-matrix 31-scenario regression test (100% pass required)
  - RAGAS evaluation (Faithfulness ≥ 0.85, Answer Relevancy ≥ 0.80, Context Precision ≥ 0.75)
  - Baseline comparison (no quality drop of 5% or more)
- [ ] Decide the model tiers (`modelFamily*`) and how inference profiles are chosen (`modelProfilePreference`). Do not write model IDs. Newly released and retired models are reflected at run time (`docker/nextjs/src/lib/model-catalog`)
- [ ] Confirm `make model-ids` passes in CI (a check that no model ID is hardcoded in application code)
- [ ] Monthly model inventory: review availability, cost, and performance of models in use
- [ ] With Prompt Caching enabled: confirm the cache is invalidated automatically after a model change
- [ ] Confirm the model of each Smart Routing tier is available in the intended Region (ap-northeast-1)
- [ ] Write a procedure for emergency model switching (switch to a fallback model during an API outage)
### 10. AgentCore Gateway Operations (when `enableAgentCoreGateway=true`)
- [ ] Set up latency monitoring for the Gateway Interceptor Lambda (alarm at P99 < 200 ms)
- [ ] Set a threshold alarm on the permission denial rate (notify on DENY rate > 30% — detects a large number of unauthorized access attempts)
- [ ] Set an alarm for the Interceptor fail-safe firing (all requests denied because of a DynamoDB error — immediate action required)
- [ ] Define Gateway CloudWatch Logs query patterns:
  - `fields @timestamp, toolName, userId, decision | filter decision = "DENY"` — list of denied requests
  - `stats count(*) by toolName, decision | sort count desc` — usage statistics per tool
- [ ] Set a concurrency limit on the Interceptor Lambda (prevents overloading DynamoDB)
- [ ] Review `TOOL_PERMISSION_RULES` regularly (prevents missed rule updates when a tool is added)
- [ ] Workaround for a Gateway outage: Gateway bypass procedure (emergency only, audit log required)
- [ ] Configure a dead-letter queue for the Interceptor Lambda (records events on timeout)

---

## Final Verification Before Production Deployment

```bash
# 1. Verify changes with CDK diff
npx cdk diff --all

# 2. Security scan
npx cdk synth --quiet | cfn-nag

# 3. Run tests
npx jest --no-coverage
cd automation/fsxn-ops && python3 -m pytest tests/ -v

# 4. Deploy (with approval)
npx cdk deploy --all --require-approval broadening
```

---

## Related Documents

| Document | Description |
|----------|-------------|
| [permission-consistency.md](permission-consistency.md) | Permission Metadata Consistency Model |
| [governance-and-audit.md](governance-and-audit.md) | Governance and Audit Design |
| [partner-deployment-patterns.md](partner-deployment-patterns.md) | Multi-Tenant Deployment Patterns |
| [safe-experimentation-guide.md](safe-experimentation-guide.md) | Safe Experimentation Guide |
| [evaluation.md](evaluation.md) | RAG / Agent Evaluation Metrics |
