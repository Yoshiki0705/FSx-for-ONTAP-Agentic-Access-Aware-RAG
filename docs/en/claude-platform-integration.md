# Claude Platform on AWS Integration Guide

**🌐 Language:** [日本語](../claude-platform-integration.md) | **English**

**Created**: 2026-06-08  
**Status**: Implementation complete, not yet activated  
**Audience**: Developers, Operations staff

---

## Overview

Claude Platform on AWS is Anthropic's native platform on AWS, providing Web Search, Citations, MCP Connector, and Managed Agents.

This system uses **Claude Platform Web Search as a fallback when KB search results are insufficient**, generating reference answers from public web information.

---

## Architecture

```
User Query
  │
  ▼
KB Retrieve API (Permission-Aware RAG)
  │
  ├── Results found (score ≥ threshold) ──→ Bedrock Messages/Converse API → Answer
  │
  └── No results or insufficient ──→ Invocation Router decision
       │
       ├── ENABLE_WEB_SEARCH=false → "No information available" answer
       │
       └── ENABLE_WEB_SEARCH=true
            │
            ▼
       Web Search Sanitizer (PII removal)
            │
            ├── Mechanism C: WEB_SEARCH_GATEWAY_URL is set
            │     → AgentCore Gateway MCP (us-east-1, SigV4, 5-second timeout)
            │     → Success → Answer + Citations (boundary: 'reference')
            │     → Failure → fall back to mechanism A ↓
            │
            └── Mechanism A: Claude Platform Messages API (Web Search tool)
                  → Answer + Citations (boundary: 'reference')
```

### Web Search Two-Path Architecture

| Mechanism | Path | Region constraint | Characteristics |
|-----------|------|-------------------|-----------------|
| **C** (recommended) | AgentCore Web Search Gateway (MCP) | us-east-1 only | Stays inside the AWS environment, SigV4 authentication, zero data egress |
| **A** (fallback) | Claude Platform callWithWebSearch | None | Needs a Claude Platform API key, calls an external API |

When mechanism C is configured it is used first, and a failure falls back to mechanism A automatically.

**Related files**:
- `docker/nextjs/src/lib/web-search/gateway-client.ts` — mechanism C client (SigV4 signing + MCP JSON-RPC)
- `docker/nextjs/src/lib/claude-platform/client.ts` — mechanism A client
- `docker/nextjs/src/lib/claude-platform/invocation-router.ts` — path decision logic
- `lib/stacks/demo/demo-web-search-gateway-stack.ts` — us-east-1 Gateway CDK stack

### Permission Boundary Separation

| Source | Boundary | UI Display | Meaning |
|--------|----------|-----------|---------|
| KB search results | `verified` | 🔒 | Permission-verified internal documents |
| Web Search results | `reference` | 🌐 | Public web info (no permission verification) |

---

## Implementation Files

| File | Role |
|------|------|
| `lib/claude-platform/client.ts` | Claude Platform API client (Web Search, API key management) |
| `lib/claude-platform/invocation-router.ts` | Logic that routes between the Bedrock and Claude Platform paths |
| `lib/claude-platform/index.ts` | Public API exports |
| `lib/web-search/sanitizer.ts` | PII removal and sanitization of Web Search queries |
| `app/api/bedrock/kb/retrieve/route.ts` | Fallback integration inside the KB retrieve route |

---

## Configuration

### Environment Variables

| Variable | Values | Description |
|----------|--------|-------------|
| `CLAUDE_PLATFORM_MODE` | `disabled` (default) / `web-search-only` / `full` | Feature scope |
| `CLAUDE_PLATFORM_API_KEY` | Secrets Manager ARN or direct key | Claude Platform API key |
| `CLAUDE_PLATFORM_REGION` | `ap-northeast-1` (default) | Claude Platform Region |
| `ENABLE_WEB_SEARCH` | `true` / `false` | Enable web search fallback |
| `WEB_SEARCH_FALLBACK_THRESHOLD` | `0.5` (default) | KB score below this value switches to web search |

### Activation Steps

```bash
# Step 1: Get a Claude Platform API key
# Issue an AWS-integration key in the Anthropic Console (console.anthropic.com)

# Step 2: Store it in Secrets Manager
aws secretsmanager create-secret \
  --name "claude-platform-api-key" \
  --secret-string "<YOUR_API_KEY>" \
  --region ap-northeast-1

# Step 3: Set the Lambda environment variables (CDK context recommended)
# cdk.context.json:
#   "claudePlatformMode": "web-search-only",
#   "claudePlatformApiKeyArn": "arn:aws:secretsmanager:ap-northeast-1:...:secret:claude-platform-api-key"

# Step 4: Deploy
npx cdk deploy <prefix>-WebApp
```

### Manual Configuration (Outside CDK)

```bash
# Update the Lambda environment variables directly
python3 -c "
import boto3, json
lam = boto3.client('lambda', region_name='ap-northeast-1')
config = lam.get_function_configuration(FunctionName='<function-name>')
env = config['Environment']['Variables']
env['CLAUDE_PLATFORM_MODE'] = 'web-search-only'
env['CLAUDE_PLATFORM_API_KEY'] = 'arn:aws:secretsmanager:ap-northeast-1:123456789012:secret:claude-platform-api-key'
env['ENABLE_WEB_SEARCH'] = 'true'
lam.update_function_configuration(FunctionName='<function-name>', Environment={'Variables': env})
"
```

---

## Operation Modes

### `disabled` (default)

- Claude Platform is not used
- When the KB has no information, the answer is "not contained in the available documents"
- No API key needed, no additional cost

### `web-search-only`

- Web Search is used as a fallback only when KB results are insufficient
- Web results are marked `boundary: 'reference'` (kept apart from internal documents)
- Additional cost: Claude Platform API usage fees (see below)

### Cost Estimate

Claude Platform on AWS is priced the same as the Anthropic API (see [aws.amazon.com/claude-platform](https://aws.amazon.com/claude-platform/)). It is billed through AWS Marketplace and can be drawn down from an EDP/PPA commitment.

| Model | Input (per 1M tokens) | Output (per 1M tokens) |
|-------|----------------------|----------------------|
| Claude Haiku 4.5 | $1.00 | $5.00 |
| Claude Sonnet 4.6 | $3.00 | $15.00 |
| Claude Opus 4.7/4.8 | $5.00 | $25.00 |

> ⚠️ The figures above are reference values based on public information as of May 2026. For current prices see [Anthropic Pricing](https://www.anthropic.com/pricing) and [AWS Claude Platform](https://aws.amazon.com/claude-platform/).

**Additional cost of the Web Search fallback**:
- The Web Search tool itself has no extra charge (normal token billing only)
- One Web Search adds 2,000-5,000 input tokens (the retrieved web content)
- With Sonnet 4.6: about $0.02 per call

**Monthly estimate (100 queries/day, 10% going to the Web Search fallback)**:
```
10 queries/day × 30 days × $0.02 = ~$6/month
```

### `full` (future extension)

- Web Search + MCP Connector + Extended Citations
- Currently behaves the same as `web-search-only`

---

## Security Design

### PII Sanitization

Before a query is sent to Web Search, `sanitizeWebSearchQuery()` removes:

- Email addresses
- Phone numbers
- Personal names (where detectable)
- Organization-specific identifiers

### API Key Management

- The API key is **stored in Secrets Manager** (putting it directly in an environment variable also works but is not recommended)
- 5-minute TTL cache (supports Secrets Manager rotation)
- The design never writes the API key to logs

### Timeout

- Claude Platform API calls have a **10-second timeout**
- On timeout the answer falls back to "no information" (the Bedrock side is unaffected)

---

## CloudWatch Metrics

| Namespace | Metric | Dimension | Meaning |
|-----------|--------|-----------|---------|
| `RAG/InvocationRouting` | `RoutingDecisions` | `InvocationPath` (bedrock/claude-platform) | Number of routing decisions |
| `RAG/ClaudePlatform` | `Errors` | `ErrorType` (timeout/network/api_error) | Number of Claude Platform errors |

---

## Testing

```bash
# Unit tests (fetch mock)
cd docker/nextjs && npx vitest run src/__tests__/claude-platform/

# Integration test (API key required)
# Send a question the KB does not cover and check the Web Search fallback
curl -X POST https://<cloudfront-url>/api/bedrock/kb/retrieve \
  -H "Authorization: Bearer <token>" \
  -d '{"query":"What is the weather in Tokyo today?","userId":"test@example.com","useWebSearch":true}'
```

---

## Related Documents
- [Prompt Caching Investigation](../prompt-caching-investigation.md) — findings on the Messages API
- [Operations Runbook](../operations-runbook.md) — operating procedures
- [Cost Estimation Worksheet](../cost-estimation-worksheet.md) — cost estimates
