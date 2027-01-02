# 2026 Q2 AI Update Hands-On Guide

**🌐 Language:** [日本語](../2026q2-update-hands-on-guide.md) | **English**

**Created**: 2026-06-07  
**Duration**: ~60 minutes  
**Audience**: Developers and partners who want to try new features

---

## Overview

A hands-on guide to the features added in the 2026 Q2 AI update (phases 0-5). You enable them one at a time on an existing deployment and confirm each works.

---

## Prerequisites

- An already-deployed Permission-aware RAG environment
- AWS CLI configured
- Node.js 22+, npm

---

## Step 1: confirm the model update (5 min)

Check that each tier (light, standard, heavy) resolves to the newest model in the Region. A model processed in bounded Regions (such as `jp.`) is chosen before a newer model that only has a `global.` profile. Models are not fixed values: they are determined at run time from the Bedrock APIs (`ListFoundationModels` and `ListInferenceProfiles`, see `docker/nextjs/src/lib/model-catalog`).

```text
# Open this URL in a signed-in browser and look at data.tiers
https://<CloudFront domain>/api/bedrock/models
# Example (derived from the 2026-11-15 ap-northeast-1 record):
# "light": "jp.anthropic.claude-haiku-5-5"
# "standard": "jp.anthropic.claude-sonnet-4-6"
```

Send a query from the chat UI and confirm that `modelId` in the response metadata names the new model.

---

## Step 2: confirm the effect of prompt caching (10 min)

> **Prerequisite**: prompt caching works with **Anthropic Claude models only**. The default (no model selected) is the standard tier, which resolves to a Claude Sonnet model, so it is cached. A non-Claude model such as Nova is not cached.

Send consecutive queries within one session and confirm a cache hit.

```bash
# 1. Ask a question in the chat UI
# 2. Ask a second question within 5 minutes
# 3. Check CloudWatch Logs:
aws logs filter-log-events \
  --log-group-name "/aws/lambda/${PREFIX}-webapp" \
  --filter-pattern '"Cache hit"' \
  --start-time $(date -d '5 minutes ago' +%s000) \
  --region ap-northeast-1

# Expected log line:
# [Converse] Cache hit: 550/1200 input tokens cached (46%)
```

Check the CloudWatch metric:
```bash
aws cloudwatch get-metric-statistics \
  --namespace "RAG/TokenUsage" \
  --metric-name "CachedInputTokens" \
  --start-time $(date -u -d '1 hour ago' +%Y-%m-%dT%H:%M:%S) \
  --end-time $(date -u +%Y-%m-%dT%H:%M:%S) \
  --period 300 \
  --statistics Sum \
  --region ap-northeast-1
```

---

## Step 3: Automated Reasoning Guardrails (15 min)

Deliberately provoke a permission violation and confirm that Automated Reasoning blocks it.

```bash
# 1. Deploy with Guardrails enabled
npx cdk deploy ${PREFIX}-AI \
  -c enableGuardrails=true \
  -c 'guardrailsConfig={"enableAutomatedReasoning":true,"contextualGrounding":true}'

# 2. In the chat UI, try a query outside the permission boundary
#    Example: ask a regular user about an administrator-only document
#    → Confirm that the reply says the answer was restricted by the security policy

# 3. Check the Guardrail intervention log
aws logs filter-log-events \
  --log-group-name "/aws/lambda/${PREFIX}-webapp" \
  --filter-pattern '"guardrailResult"' \
  --region ap-northeast-1
```

---

## Step 4: AgentCore Gateway and the Permission Interceptor (15 min)

```bash
# 1. Deploy with the Gateway enabled
npx cdk deploy ${PREFIX}-AI -c enableAgentCoreGateway=true

# 2. Get the Gateway URL from the stack outputs
aws cloudformation describe-stacks \
  --stack-name ${PREFIX}-AI \
  --query 'Stacks[0].Outputs[?contains(OutputKey,`GatewayUrl`)].OutputValue' \
  --output text

# 3. Check the Interceptor Lambda log
aws logs filter-log-events \
  --log-group-name "/aws/lambda/${PREFIX}-gateway-interceptor" \
  --filter-pattern '"permission_decision"' \
  --region ap-northeast-1

# Expected logs:
# {"event":"permission_decision","toolName":"list_volumes","decision":"ALLOW",...}
# {"event":"permission_decision","toolName":"expand_volume","decision":"DENY",...}
```

---

## Step 5: citations and the permission boundary (10 min)

Send a query from the chat UI and inspect the citations in the response.

<!-- allow:source-language:start --> <!-- sample data or a query that must match the Japanese sample documents -->
> The sample documents are in Japanese, so the query stays in Japanese: `売上レポートについて教えて` means "Tell me about the sales report".

```bash
# Check the citations field of the API response
curl -s ${CLOUDFRONT_URL}/api/bedrock/kb/retrieve \
  -H "Authorization: Bearer ${TOKEN}" \
  -d '{"query":"売上レポートについて教えて","userId":"user@example.com","knowledgeBaseId":"'${KB_ID}'"}' \
  | jq '.citations[] | {index, fileName, boundaryType, permissionVerified}'

# Expected:
# { "index": 1, "fileName": "quarterly-report.pdf", "boundaryType": "verified", "permissionVerified": true }
```
<!-- allow:source-language:end -->

---

## Step 6: Graph RAG (optional, 5 min)

```bash
# 1. Deploy with Graph RAG enabled (Neptune Analytics takes about 10 minutes to start)
npx cdk deploy ${PREFIX}-AI -c enableGraphRAG=true

# 2. Check the Neptune Analytics endpoint
aws cloudformation describe-stacks \
  --stack-name ${PREFIX}-AI \
  --query 'Stacks[0].Outputs[?contains(OutputKey,`GraphEndpoint`)].OutputValue' \
  --output text

# 3. Send a test query to the graph (through Lambda)
# Building the document relationship graph needs a separate script run
```

---

## Cleanup

Disable the new features to save cost:

```bash
# Disable Graph RAG (stops Neptune Analytics)
npx cdk deploy ${PREFIX}-AI -c enableGraphRAG=false

# Disable the Gateway
npx cdk deploy ${PREFIX}-AI -c enableAgentCoreGateway=false

# Disable Guardrails
npx cdk deploy ${PREFIX}-AI -c enableGuardrails=false
```

---

## Related Documents
- [チャンキング戦略選定ガイド](chunking-strategy-guide.md)
- [コスト見積もりワークシート](cost-estimation-worksheet.md)
- [本番化チェックリスト](production-readiness-checklist.md)
