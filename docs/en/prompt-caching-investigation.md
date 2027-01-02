# Prompt Caching Investigation Report

**🌐 Language:** [日本語](../prompt-caching-investigation.md) | **English**

**Created**: 2026-06-08  
**Status**: Under Investigation  
**Audience**: Developers, Architects

---

## Overview

Records what was learned from implementing and verifying Bedrock Prompt Caching (ephemeral), and analysis of why cache hits were not obtained.

---

## Implementation Status

### Code Implementation (✅ Complete)

| Component | File | Description |
|-----------|------|-------------|
| cacheControl setting | `converse-client.ts` | Adds `cacheControl: { type: 'ephemeral' }` to the system message |
| EMF metrics | `converse-client.ts` | Emits `CacheStatus` and `CachedInputTokens` to the `RAG/TokenUsage` namespace |
| Diagnostic logging | `converse-client.ts` | Logs three states: cache write / read / none |
| System Prompt size | `prompt-templates.ts` | ~4,200 chars / ~1,100 tokens (above the 1024-token threshold) |
| Feature Toggle | env `ENABLE_PROMPT_CACHING` | Default `true`; set `false` to disable |

### Inference Profile Resolution (✅ Complete)

| Issue | Cause | Fix |
|-------|-------|-----|
| Claude on-demand error | Base ID not allowed in ap-northeast-1 | `INFERENCE_PROFILE_MAP` converts it to `jp.*` |
| 2nd query Marketplace error | `inference-profile-resolver.ts` did not support Claude 4.x | Added to the model list + jp prefix |

---

## Test Results

### Test Environment

- Region: ap-northeast-1
- Model: `jp.anthropic.claude-sonnet-4-6`
- Lambda: `v4-test-demo-webapp` (1024 MB, container image)
- Vector Store: S3 Vectors
- Test Date: 2026-06-08

### Test Procedure

1. Select Claude Sonnet 4.6 in the chat UI
2. Send the first query and confirm the response completes
3. Send the second query within 5 minutes and confirm the response completes
4. Check the EMF metrics in CloudWatch Logs

### Test Results

```
[1] jp.anthropic.claude-sonnet-4-6 | ❌ MISS | Input: 2778 | Cached: 0 | Output: 667
[2] jp.anthropic.claude-sonnet-4-6 | ❌ MISS | Input: 2952 | Cached: 0 | Output: 324
```

**Result**: Two consecutive cache misses. `cacheReadInputTokenCount = 0`, and no `cacheWriteInputTokenCount` was emitted.

---

## Analysis

### Conditions for Bedrock Prompt Caching (from the Anthropic documentation)

| Condition | Requirement | This environment |
|-----------|-------------|------------------|
| Model | Claude 3.5+, Claude 4.x | ✅ Claude Sonnet 4.6 |
| API | Converse API or Messages API | ✅ Converse API |
| cacheControl marker | `{ type: 'ephemeral' }` on the system block | ✅ Set |
| Cacheable size | **≥ 1,024 tokens** (for Claude Sonnet) | ⚠ Needs confirmation |
| TTL | 5 minutes (ephemeral) | ✅ Second query sent within 5 minutes |
| Request source | Same AWS account + same model ID | ✅ |

### Possible Causes

#### Hypothesis 1: System prompt token count below the threshold

**Basis**: `RAG_SYSTEM_PROMPT_KB` is ~4,200 characters. English-only text would be ~1,100 tokens, but with Anthropic's tokenizer (BPE) the token count of mixed Japanese/English text can differ. For Claude, Japanese can take 2-3 tokens per character, so even a mostly English prompt has an exact token count that depends on the Claude tokenizer.

**Verification method**:
```bash
# Anthropic Token Counter API (where available)
# Or send the text to the count_tokens endpoint by hand
```

#### Hypothesis 2: Limits of cacheControl support in the Converse API

**Basis**: The Bedrock Converse API accepts the `cacheControl` field, but caching is not necessarily enabled for every inference profile. Prompt Caching may not be supported with `jp.anthropic.claude-sonnet-4-6` (a regional inference profile).

**Verification method**:
```bash
# Call the InvokeModel API directly (Messages API format) with a cache point
# Verify with the Messages API, not the Converse API
```

#### Hypothesis 3: Cache key mismatch in the stateless Lambda environment

**Basis**: Bedrock Prompt Caching identifies the "same request pattern" as the cache key. Each Lambda invocation is independent, so Bedrock may not be able to relate it to the previous request.

In particular:
- The execution environment differs between Lambda cold starts
- Even if the source IP (VPC NAT Gateway) is the same, Bedrock keeps no session information
- `cacheControl: ephemeral` only marks the content as "cacheable"; whether the cache is "read" is decided server-side by Bedrock

**Verification method**:
- Call Converse twice within the same Lambda invocation (= same TCP connection)
- Compare the results to see the difference between calls across invocations and within one invocation

#### Hypothesis 4: Prompt Caching not supported via a regional inference profile

**Basis**: AWS documentation sometimes lists Prompt Caching support only for "direct model IDs". It is not stated whether caching works with a regional inference profile such as `jp.anthropic.claude-sonnet-4-6`.

**Verification method**:
```bash
# Call anthropic.claude-sonnet-4-6 directly in us-east-1
# (on-demand may be possible in us-east-1)
# Compare the results
```

---

## Recommended Action Plan

### Short term (next deployment)

1. **Check the cache write logs**: After the next deployment, confirm whether the diagnostic log emits `Cache write:`
2. **Call the Messages API directly**: Instead of the Converse API, use `InvokeModel` (Messages API) with `cache_control` specified explicitly, and compare
3. **Verify in us-east-1**: Confirm behavior in a Region where direct on-demand invocation is possible

### Medium term

4. **Confirm with AWS Support**: Ask formally whether Prompt Caching works with a regional inference profile (jp.*)
5. **Consider Provisioned Throughput**: In high-volume environments, combining Provisioned Throughput with Prompt Caching can be effective

### Long term

6. **Re-evaluate cost effectiveness**: Revise the cost estimate for the case where no cache hit is obtained
7. **Alternative caching strategy**: Consider response caching at the application layer (DynamoDB/ElastiCache)

---

## Cost Impact

| Scenario | Approx. monthly cost (100 queries/day) |
|----------|----------------------------------------|
| No cache hit (current) | ~$42/month (assuming Smart Routing) |
| 70% cache hit | ~$26/month (38% reduction) |
| Application-layer cache | ~$15/month + DynamoDB $5 |

> **Note**: Even if Prompt Caching does not work, cost optimization through Smart Routing to Haiku/Nova remains effective.

---

## Current Conclusion

1. **Prompt Caching works with the Messages API (InvokeModel)**: cache write and cache hit were confirmed with a system prompt of 1161 tokens
2. **No cache hit with the Converse API**: even with the `cacheControl` field set, the Bedrock Converse API does not process it (verified 2026-06-08)
3. **Root cause identified**: the Converse API silently ignores the `cacheControl` field. Prompt Caching is effective only in the Messages API format (InvokeModel)
4. **Mitigation implemented**: hybrid approach. Claude uses the Messages API; non-Claude models use the Converse API. If the Messages API fails, it falls back to the Converse API (`converse-client.ts`)
5. **Cost effect (with the Messages API)**: caching 1161 tokens substantially reduces input token cost from the second request on (a cache read costs 1/10 of the normal rate)
6. **Minimum token requirement**: system prompt ≥ 1024 tokens (measured with the Claude tokenizer). 3836 chars = 824 tokens (insufficient) → 5579 chars ≈ 1161 tokens (confirmed working)

---

## Related Documents

- [2026 Q2 Update Hands-On Guide](2026q2-update-hands-on-guide.md) — Step 2: Prompt Caching verification steps
- [Cost Estimation Worksheet](cost-estimation-worksheet.md) — Estimate after applying Prompt Caching
- [Deployment Troubleshooting](deployment-troubleshooting.md) — Sections 20-21
- [Operations Runbook](operations-runbook.md) — Section 5: Prompt Caching verification
