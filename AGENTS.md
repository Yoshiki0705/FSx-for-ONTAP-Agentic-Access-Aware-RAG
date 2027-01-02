# AGENTS.md

> Agentic Access-Aware RAG with Amazon FSx for NetApp ONTAP — v4.2.0
> Permission-aware RAG + Agentic AI system with 22 integrated capabilities

## Build & Test Commands

**Single entry point: `make help`.** Every check below is available as a `make` target running the identical command, and `make synth` reads its lane definitions from `.github/workflows/ci-cd.yml` so the Makefile and CI cannot drift apart. [llms.txt](llms.txt) states how to read this repository.

```bash
# 単一入口
make all     # 型検査 + Jest + リンク + 証跡ラベル + 抄訳開示 + 依存関係
make synth   # CI の synth-matrix と同じレーン
```

```bash
# TypeScript compilation check (run first — catches type errors before synth)
npx tsc --noEmit

# CDK synthesis (feature flag variants — test all combinations)
npx cdk synth --quiet
# enableTransferFamily は 3 つの追加コンテキストが必須（未指定なら bin/demo-app.ts が throw）
npx cdk synth --quiet -c enableTransferFamily=true \
  -c s3AccessPointArn=arn:aws:s3:ap-northeast-1:111122223333:accesspoint/ci-dummy-ap \
  -c transferFamilyS3ApAlias=ci-dummy-alias -c kbDataSourceId=CIDUMMYDS1
npx cdk synth --quiet -c enableKbAutoSync=true
npx cdk synth --quiet -c enableMonitoring=true
npx cdk synth --quiet -c enableAgentRegistry=true
npx cdk synth --quiet -c enableAgentRegistry=true -c agentRegistryArn=arn:aws:agent-registry:ap-northeast-1:111122223333:registry/ciDummyRegistry1
npx cdk synth --quiet -c enableVoiceChat=true -c voiceChatMode=webrtc
npx cdk synth --quiet -c enableGuardrails=true -c enableAgentCoreGateway=true -c enableWebSearch=true
npx cdk synth --quiet -c enableAgent=true -c enableAgentCoreGateway=true -c enableAgentOptimization=true
# Step Functions tools Gateway。state machine ARN が 1 本も無いと bin/demo-app.ts が throw する。
npx cdk synth --quiet -c enableSfnTools=true \
  -c sfnFailoverArn=arn:aws:states:ap-northeast-1:111122223333:stateMachine:ci-dummy-failover \
  -c sfnFailbackArn=arn:aws:states:ap-northeast-1:111122223333:stateMachine:ci-dummy-failback
# 書き込み opt-in + Cedar 限定（PolicyEngine / Policy / StopExecution 権限はこのレーンでのみ生成）
npx cdk synth --quiet -c enableSfnTools=true \
  -c sfnFailoverArn=arn:aws:states:ap-northeast-1:111122223333:stateMachine:ci-dummy-failover \
  -c sfnFailbackArn=arn:aws:states:ap-northeast-1:111122223333:stateMachine:ci-dummy-failback \
  -c enableSfnWriteOps=true -c sfnWriteOpsRolePattern=snapmirror-operator
npx cdk synth --quiet -c kbSearchType=HYBRID
npx cdk synth --quiet -c kbChunkingStrategy=HIERARCHICAL
npx cdk synth --quiet -c kbChunkingStrategy=SEMANTIC
npx cdk synth --quiet -c kbParsingStrategy=BEDROCK_FOUNDATION_MODEL

# 上記が CI の synth-matrix ジョブ（.github/workflows/ci-cd.yml）のレーンと同一。
# フラグを追加したら、そのフラグでのみ生成されるリソースが増えるため、
# 行列にレーンを 1 本足す。既定 synth だけでは cdk-nag の抑制漏れを検出できない。

# CDK tests (Jest + fast-check property tests)
npx jest --no-coverage
npx jest tests/transfer-family-stack.test.ts --no-coverage
npx jest tests/kb-auto-sync-construct.test.ts --no-coverage
npx jest tests/ai-stack-chunking.test.ts --no-coverage
npx jest tests/voice-chat-webrtc-cdk.property.test.ts --no-coverage
npx jest tests/guardrails-config.property.test.ts --no-coverage

# Python Lambda tests (each directory is independent)
cd automation/transfer-family && python3 -m pytest tests/ -v
cd automation/fsxn-ops && python3 -m pytest tests/ -v
cd lambda/kb-auto-sync && python3 -m pytest tests/ -v
cd docker/agentcore-agent && python3 -m pytest -q   # Strands agent on AgentCore Runtime

# Frontend tests — the two runners own different directories:
#   Jest   : route handlers and utils (everything except src/__tests__)
#   Vitest : src/__tests__ (property and unit tests)
cd docker/nextjs && npx jest --no-coverage
cd docker/nextjs && npx vitest run

# RAG evaluation (requires deployed KB — manual trigger only)
cd tests/rag-evaluation && python3 evaluate.py --kb-id <KB_ID> --model-id <MODEL_ID> --region ap-northeast-1

# E2E Transfer Family test
bash demo-data/scripts/test-transfer-family-e2e.sh --stack-prefix perm-rag-demo --region ap-northeast-1

# ドキュメントの相対リンク切れ検査（CI: doc-links ジョブ）
python3 scripts/check-doc-links.py
python3 scripts/check-doc-links.py --selftest

# 依存関係の脆弱性ゲート（CI: Security Scan / dependency-scan ジョブ）
python3 scripts/check-dependency-audit.py
python3 scripts/check-dependency-audit.py --selftest

# WebApp イメージの事前検証（ECR にプッシュする前）
bash scripts/verify-docker-image.sh permission-aware-rag-webapp:latest
```

## Project Structure

```
├── bin/demo-app.ts                    — CDK app entry point
├── lib/
│   ├── stacks/demo/                   — CDK stacks (8 stacks)
│   │   ├── demo-waf-stack.ts          — WAF (us-east-1)
│   │   ├── demo-networking-stack.ts   — VPC, subnets, endpoints
│   │   ├── demo-security-stack.ts     — Cognito, OIDC/SAML/LDAP federation
│   │   ├── demo-storage-stack.ts      — FSx for ONTAP, S3, DynamoDB
│   │   ├── demo-ai-stack.ts           — Bedrock KB, S3 Vectors, Guardrails, KbAutoSync
│   │   ├── demo-webapp-stack.ts       — Lambda (Next.js), CloudFront, Monitoring
│   │   ├── demo-embedding-stack.ts    — EC2 embedding server (optional)
│   │   └── demo-transfer-family-stack.ts — SFTP ingestion pipeline
│   └── constructs/                    — Reusable CDK constructs (8 constructs)
├── automation/
│   ├── transfer-family/lambda/        — Transfer Family Lambda (Python 3.12)
│   └── fsxn-ops/lambda/               — FSx for ONTAP operations + Capacity Guardrails (Python 3.12)
├── lambda/kb-auto-sync/               — KB Auto-Sync Lambda (Python 3.12)
├── lambda/agent-tools/permission-search/ — Agent search tool (Gateway target, reuses sid-filter.ts)
├── docker/
│   ├── nextjs/                        — Next.js 15 frontend (Lambda Web Adapter)
│   ├── agentcore-agent/               — Agent runtime: Strands on AgentCore Runtime (Python 3.12, arm64)
│   └── pipecat-agent/                 — Pipecat Voice Agent (AgentCore Runtime)
├── tests/                             — CDK assertion + property tests (Jest + fast-check)
│   ├── rag-evaluation/                — RAGAS evaluation pipeline
│   └── permission-matrix/             — 31 permission test scenarios
├── demo-data/
│   ├── scripts/                       — Deployment scripts
│   ├── industry-packs/                — 21 industry demo data packs (match the KB-mode industry cards)
│   └── guides/                        — Demo scenario guides
└── docs/                              — 50+ design/operation documents (8 languages)
```

## Coding Conventions

### TypeScript (CDK)
- Use `aws-cdk-lib` v2 constructs only (currently v2.244.0)
- Stack props interfaces must extend `cdk.StackProps`
- Feature flags via `cdk.context.json` — never hardcode boolean toggles
- Prefix all resource names with `${projectName}-${environment}`
- Export stack outputs for cross-stack references
- Use `cdk.RemovalPolicy.DESTROY` for demo resources
- Validate CDK context parameters at synth time (throw Error for invalid values)

### Python (Lambda)
- Python 3.12 runtime
- Structured JSON logging via `logging` module
- CloudWatch EMF metrics via custom `emit_metrics()` helper
- Separate pure logic from handler (testability) — e.g., `diff.py`, `trigger.py`, `inventory.py`
- Use `boto3` with adaptive retry: `Config(retries={"max_attempts": 3, "mode": "adaptive"})`
- Property-based tests with Hypothesis; unit tests with pytest + moto
- DynamoDB operations use `batch_writer()` for bulk writes

### Frontend (Next.js 15)
- App Router (`src/app/[locale]/`)
- Zustand for state management (`src/store/`)
- `next-intl` for i18n (8 languages: ja, en, ko, zh-CN, zh-TW, fr, de, es)
- Components in `src/components/`, hooks in `src/hooks/`, types in `src/types/`
- Strategy pattern for voice chat (`src/hooks/strategies/`)
- Smart Routing: `src/lib/complexity-classifier.ts` + `src/lib/smart-router.ts`
- KB query routing: `src/lib/kb-query-router.ts` (Hybrid Search, Dual KB)
- Dynamic imports for WebRTC modules (bundle optimization)
- Vitest + fast-check for property tests (`src/__tests__/`)

## Critical Constraints

- **Never hardcode AWS account IDs** — use `cdk.Aws.ACCOUNT_ID` or CDK context parameters
- **ECR image format**: Always use `docker buildx build --provenance=false --sbom=false --push` (Docker V2 manifest required for Lambda)
- **CDK imageTag**: Never use `latest` — always use explicit tags in `cdk.context.json`
- **Transfer Family HomeDirectoryMappings**: Target uses S3 AP **alias** (not ARN). Format: `/{alias}/path`
- **IAM s3:prefix condition**: No leading slash
- **Guard Hook**: Deactivate `FSxNS3AP::Guard::Hook` before `cdk deploy` if active
- **Permission metadata**: `.metadata.json` files are generated by service role only — SFTP users have IAM Deny for `*.metadata.json`
- **Fail-closed RAG**: Documents without trusted metadata are excluded from retrieval
- **AgentCore Runtime**: the agent Runtime (`docker/agentcore-agent`) is created by CDK (`AWS::BedrockAgentCore::Runtime`, built from the local Dockerfile as an arm64 asset). The Pipecat voice agent (`docker/pipecat-agent`) is still deployed via CLI/SDK
- **Agent permission boundary**: the agents search through the `permission-search` Lambda behind a dedicated agent-tools Gateway (AWS_IAM, only the Runtime role may call it). The Lambda bundles `docker/nextjs/src/lib/rag-pipeline/sid-filter.ts`, so the web app and the agents share one SID filter. The model-visible tool has only `query` / `max_results`; `userId` comes from the session cookie in the web app, and a missing `userId` returns no documents (Fail-Closed). Do not add `userId` to the tool the model sees. The tool response goes to the model, so it must not carry `sid-filter.ts`'s full `filterLog` (it lists denied documents by file name and SID); the Lambda returns only `filterMethod`, and `gateway_client.py` passes on only `results` and `count`. **[verified 2026-11-14 / ap-northeast-1]** the full log made the agent name two files the user could not read
- **AgentCore Web Search (Option A — us-east-1 stack)**: Web Search Tool runs in **us-east-1 only**. When `enableWebSearch=true` (requires `enableAgentCoreGateway=true`), a dedicated `DemoWebSearchGatewayStack` is synthesized in us-east-1 using `crossRegionReferences`, creating the Gateway + Web Search target via `AwsCustomResource` with the **[verified 2026-06-18 / us-east-1]** connector shape (`mcp.connector.source.connectorId: "web-search"`, PoC §9.1). The Gateway URL is exported cross-region and injected into the ap-northeast-1 WebApp Lambda as `WEB_SEARCH_GATEWAY_URL` (mechanism C). The ap-northeast-1 `AgentCoreGateway` construct still emits a synth warning and does **not** host the target (region mismatch). Mechanism A (Claude Platform `callWithWebSearch` via `ENABLE_WEB_SEARCH`) remains region-agnostic and independent. The Option B PoC/teardown scripts lived in a local workspace and are **not shipped in this repository**; reproduce with `npx cdk deploy '*-WebSearchGateway' -c enableWebSearch=true -c enableAgentCoreGateway=true`.
- **Policy+Guardrails Cedar (CORRECTED)**: The Policy Engine ships a baseline `permit(principal, action, resource)` for LOG_ONLY observation (verified Cedar syntax). The earlier `context.guardrails.evaluation` policy was fabricated and removed — that field does not exist; a non-matching permit + Cedar default-deny would deny ALL tool calls in ENFORCE. Author least-privilege per-tool Cedar policies (`AgentCore::Action::"Target___tool"`) and attach Guardrails via documented `policyConfiguration` before ENFORCE
- **AgentCore Optimization (Preview)**: **[hypothesis]** `createConfigurationBundle` params via `AwsCustomResource` are **unverified** — inferred from the SDK shape, not confirmed against the service — opt-in only (`enableAgentOptimization=false` default). CDK provisions Config Bundle + IAM role; Recommendations/A/B tests run via agentcore CLI/SDK
- **Chunk Safety Filter**: Fail-Open (content-safety layer, NOT the permission boundary). The SID filter (Fail-Closed) remains the authorization boundary. ApplyGuardrail uses `source=INPUT` so PROMPT_ATTACK fires on retrieved chunks
- **Bedrock KB Chunking**: Changing `kbChunkingStrategy` requires DataSource re-sync (re-ingestion). An invalid value **throws at synth time** — it is not silently coerced to `FIXED_SIZE`, because the CfnOutput would then show the typo while the emitted configuration said otherwise. Case is normalized (`semantic` → `SEMANTIC`), and both `KbChunkingStrategy` and `KbChunkingConfig` are derived from the same converted value
- **DynamoDB Streams**: Adding Streams to existing table may trigger replacement — always run `cdk diff` first
- **S3 Vectors**: Default vector store (low cost). OpenSearch Serverless available via `vectorStoreType` context
- **Model catalog (no model IDs in app code)**: Models, how each is called and which one each tier uses come from the Bedrock APIs at run time (`docker/nextjs/src/lib/model-catalog`; the voice agent mirrors it in `docker/pipecat-agent/model_catalog.py`, kept equal by a shared fixture test). Tiers (`light` / `standard` / `heavy` / `fallback` / `voice`) are family patterns and resolve to the newest ACTIVE model by `startOfLifeTime`, preferring models processed in bounded Regions over global-only ones unless `modelProfilePreference=global`. Clients send `tier:<name>` or a model/profile ID; a LEGACY or unknown ID is replaced by the newest model of its family. `make model-ids` fails on a new model ID literal outside the files it lists with a reason. GPT models are ordinary catalog entries: never auto-routed (no tier family matches them), selectable when the catalog marks them ready
- **Model availability**: `agreementAvailability: NOT_AVAILABLE` does **not** mean blocked — **[verified 2026-11-15 / ap-northeast-1]** Opus 4.8 and Haiku 5.5 report it and answer Converse calls. Only PENDING / ERROR / NOT_AUTHORIZED / entitlement or region NOT_AVAILABLE, or an AccessDenied on a call, mark a model 「申請が必要」/ not selectable

## Feature Flags (cdk.context.json)

| Flag | Default | Description |
|------|---------|-------------|
| `enableTransferFamily` | `false` | Transfer Family SFTP ingestion pipeline |
| `enableKbAutoSync` | `false` | EventBridge Scheduler KB synchronization (polling-based). Requires `s3AccessPointArn` **and** `kbDataSourceId`; with either missing the construct is not created at all |
| `svmId` | (none) | FSx for ONTAP SVM ID. Enables the AD DC reachability diagnostics in `lambda/kb-auto-sync/handler.py` — **the code is skipped unless this is set**, since it reads `SVM_ID` from the environment |
| `enableAgent` | `false` | Agents (create, edit, run in the Agent Directory). Backend chosen by `agentBackend` |
| `enableMultiAgent` | follows `enableAgent` | Multi-agent teams. With `agentcore`: Strands agents-as-tools (a supervisor calls each collaborator as a tool). With `bedrock-agents`: Supervisor + Collaborators |
| `agentBackend` | `"agentcore"` | `"agentcore"` (AgentCore Runtime + definitions in DynamoDB) \| `"bedrock-agents"` (Amazon Bedrock Agents, kept for one release and removed in the next). Any other value throws at synth time |
| `enableVoiceChat` | `false` | Voice chat (Phase 1: REST, Phase 2: WebRTC) |
| `voiceChatMode` | `"rest"` | Voice chat mode (`"rest"` \| `"webrtc"`) |
| `enableMonitoring` | `false` | CloudWatch alarms + dashboard + SNS alerts |
| `enableGuardrails` | `false` | Bedrock Guardrails (content filter, topic policy, PII, Automated Reasoning) |
| `enableCodeInterpreter` | `false` | Tools page "Run code": a model writes Python and runs it in the AgentCore built-in Code Interpreter (no network in the sandbox; only documents the user may read are placed there). Limits per request: 3 runs, 60 s per run, 50 s in total. Gives the WebApp Lambda a 60 s timeout and makes CloudFront wait 60 s for the origin |
| `enableMediaTools` | `false` | Tools page "Video analysis" and "Meeting minutes" (Amazon Transcribe with speaker labels, then a text model): the browser uploads with a presigned URL (size and type are signed, 5 minutes) to a staging bucket that deletes objects after 1 day; Bedrock Converse reads the video from S3 with `videoModelId` (default `amazon.nova-2-lite-v1:0`, resolved at run time). A user can only analyze objects under their own `uploads/<hash>/` prefix. Gives the WebApp Lambda 60 s and CloudFront a 60 s origin wait |
| `enableUseCaseSharing` | `false` | Lets a user share a saved use case (tools page) with every signed-in user, who can run and copy it; only the owner edits or deletes it, an `administrator` can stop sharing any. Running a shared use case searches the documents of the user running it, never the owner's. The owner is not returned to other users. Shared items carry `sharedPartition`, the key of the sparse GSI `shared-index` (created unconditionally; adding a GSI updates the table in place). JSON export/import of a user's own use cases works without this flag |
| `flows` | (none) | JSON array of `{flowId, aliasId, name, description, key?}`: Bedrock Flows the tools page may call (`docker/nextjs/src/lib/genu-tools/flows.ts`, decisions in `docs/mcp-flows-threat-model.md`). Before every call the version the alias points to must consist only of Input/Output/Prompt/Condition/Iterator/Collector/Loop/LoopInput/LoopController nodes, loops walked recursively; anything else (KnowledgeBase has no per-user filter and runs with the flow's role) refuses the call. IDs must be 10 capital letters or digits and keys unique (throws at synth). IAM is scoped to the registered aliases (`InvokeFlow`, `GetFlowAlias`) and flows (`GetFlowVersion`). In a CI flags string the JSON must be single-quoted (bash and shlex split it) |
| `enableAwsDocsTool` | `false` | Adds the AWS Documentation MCP Server (`docker/aws-docs-mcp`, `awslabs.aws-documentation-mcp-server` 1.2.6, every dependency pinned) as a second AgentCore Runtime (MCP protocol, IAM only) and as the MCP server target `aws-docs` of the agent-tools Gateway, called with `GATEWAY_IAM_ROLE` (SigV4, service `bedrock-agentcore`). The three allowed tools (`search_documentation`, `read_documentation`, `read_sections`) are fixed in the Gateway with `mcpToolSchema` from `docker/aws-docs-mcp/tool-schema.json`; synth throws if that file lists anything else. Agents get the tools only when their definition lists `AwsDocumentation` (`docker/agentcore-agent/docs_tool.py`: search phrase <= 200 characters, URL must be https://docs.aws.amazon.com/, 6 calls per question, call log without arguments). Requires `enableAgent=true` and `agentBackend=agentcore` (throws otherwise). To update the server: read the diff of the URL allow-list, regenerate `requirements.txt` and `tool-schema.json`. Decision and alternatives: `docs/mcp-external-tool-selection.md` |
| `enableVideoGeneration` | `false` | Tools page "Video generation": Bedrock asynchronous invocation of `videoGenerationModelId` (default `luma.ray-v2:0`) in `videoGenerationRegion` (default `us-west-2`, **outside Japan; the screen says so**). Creates `DemoVideoOutputStack` (bucket in that Region, objects deleted after 1 day) and reads its name through a cross-Region reference. The caller role needs `s3:PutObject` on the output prefix, or StartAsyncInvoke fails with "Invalid S3 credentials". A job is readable only by the user whose `videos/<hash>/` prefix its output location carries |
| `tokenKeysEpoch` | `1` | Change it on a redeploy after putting new values in the `${prefix}-webapp-jwt-key` / `${prefix}-webapp-csrf-key` secrets, so the WebApp Lambda re-reads them (CloudFormation resolves the dynamic references only when the function changes). See docs/operations-runbook.md section 11 |
| `enableFeedback` | `false` | Thumbs up / down under each chat answer. Adds the DynamoDB table `${prefix}-rag-feedback` and the collector Lambda to the WebApp stack; the web app can only invoke that Lambda (no table access), and the managed policy `${prefix}-feedback-reader` is for the reviewers. Stores the question (500 characters at most), an optional comment, the model, and hashes of the cited documents (no names, no answer text). `/api/feedback` answers 503 when off and never reports success unless the Lambda saved the record |
| `feedbackRetentionDays` | `90` | Days a feedback record is kept (1 to 3650); applied through the table's TTL |
| `enableAgentCoreMemory` | `false` | AgentCore Memory (short-term + long-term) |
| `enableEpisodicMemory` | `false` | Episodic Memory (requires AgentCoreMemory) |
| `enableAgentPolicy` | `false` | AgentCore Policy (agent behavior control) |
| `enableAgentCoreGateway` | `false` | AgentCore Gateway + Permission Interceptor (auto-enabled with enableAgentPolicy) |
| `enableWebSearch` | `false` | Web Search: when combined with `enableAgentCoreGateway=true`, synthesizes a dedicated us-east-1 `DemoWebSearchGatewayStack` (cross-region) hosting the Web Search target; sets `ENABLE_WEB_SEARCH` env var (Claude Platform mechanism A) and injects `WEB_SEARCH_GATEWAY_URL` (mechanism C) |
| `policyEngineMode` | `"LOG_ONLY"` | Policy Engine enforcement (`"LOG_ONLY"` \| `"ENFORCE"`) |
| `enableAgentOptimization` | `false` | AgentCore Optimization — Configuration Bundles + Recommendations + A/B Testing (Preview, requires enableAgentCoreGateway) |
| `enableSfnTools` | `false` | Expose existing Step Functions workflows as agent tools via a dedicated `DemoSfnToolsGatewayStack` (separate Gateway, separate service role from the KB Gateway). Requires at least one state machine ARN (`sfnFailoverArn` / `sfnFailbackArn`); throws at synth time otherwise. Default scope is **read-only** (DescribeStateMachine / ListExecutions / DescribeExecution / GetExecutionHistory) |
| `sfnFailoverArn` / `sfnFailbackArn` | (none) | State machine ARNs (STANDARD) to expose. Passed by context because `automation/fsxn-ops` is a separate SAM/CFn stack whose outputs are not CFn-Exported (no `Fn.importValue`). One target is created per workflow |
| `enableSfnWriteOps` | `false` | Opt-in to expose write ops (`StartExecution` / `StopExecution`) on the Step Functions Gateway. Creates a Policy Engine and Cedar policies that `forbid` write ops unless the caller's role matches `sfnWriteOpsRolePattern` |
| `sfnWriteOpsRolePattern` | (none) | Role-name substring allowed to call write ops (Cedar `principal.id like "*<pattern>*"`). With `enableSfnWriteOps=true` but no pattern, write ops are forbidden for everyone (safe default) |
| `sfnPolicyEngineMode` | follows `policyEngineMode` | Enforcement mode for the Step Functions Gateway's Cedar policies (`LOG_ONLY` \| `ENFORCE`) |
| `enableImageGeneration` | `false` | Image generation in `/genai/tools`. Calls `imageGenerationModelId` (default `stability.stable-image-core-v1:1`) in `imageGenerationRegion` (default `us-west-2`). **[verified 2026-11-14 / ap-northeast-1, us-west-2 and 12 other Regions]** Tokyo has no image-output model; of the Regions checked, text-to-image exists only in us-west-2 (on demand, no inference profile). The screen and README state that data is processed outside Japan. A text model can suggest the prompt (`image-prompt`; no image model is called). With a source image (PNG/JPEG/WebP, 3 MB, header-checked: >= 64 px per side, <= 9,437,184 px) the request goes to `imageToImageModelId` (default `stability.sd3-5-large-v1:0`, same Region) with `mode: image-to-image` and `strength`, because Stable Image Core takes text only |
| `enableWebExtract` | `true` | Web extraction in `/genai/tools`. SSRF guard in `lib/genu-tools/web-fetch.ts` (public addresses only, pinned connection, redirects re-checked) |
| `modelFamilyLight` / `modelFamilyStandard` / `modelFamilyHeavy` / `modelFamilyFallback` / `modelFamilyVoice` | `anthropic.claude-*haiku*` / `anthropic.claude-*sonnet*` / `anthropic.claude-*opus*` / `amazon.nova-*lite*` / `amazon.nova-*sonic*` | Family pattern per tier (`*` wildcard). Each resolves at run time to the newest ACTIVE model of the family in the Region. Validated at synth time |
| `modelProfilePreference` | `"nearest"` | `"nearest"`: the inference profile with the fewest destination Regions (on-demand → `jp.` → `apac.` → `global.` in Tokyo), and tiers take a model with such a bounded route before a newer global-only one (Tokyo 2026-11-15: standard = `jp.anthropic.claude-sonnet-4-6`, because Sonnet 5.5 is global-only). `"global"`: a `global.` profile when one exists, tiers by newness only. Models called through `global.` are marked in the selectors |
| `enableGraphRAG` | `false` | Graph RAG with Neptune Analytics (document relationship graph) |
| `enableAgentRegistry` | `false` | AWS Agent Registry integration (the `agent-registry` namespace; the old `bedrock-agentcore` one ended 2026-10-30) |
| `agentRegistryArn` | (none) | ARN of an existing registry (`arn:aws:agent-registry:<region>:<account>:registry/<id>`). CDK does not create it. Becomes `AGENT_REGISTRY_ARN` and narrows the IAM grant to that registry |
| `enableAdvancedPermissions` | `false` | Time-based access control + audit logging |
| `enableAdFederation` | `false` | AD SAML federation for Cognito |
| `adminGroupNames` | `"admins"` | Comma-separated group names that grant the web app's `administrator` role, which changing shared agents, teams, templates, schedules, policies and the registry needs (`docker/nextjs/src/lib/auth/roles.ts`). The first name is created as a Cognito user pool group and must have no whitespace (throws at synth time otherwise); later names match groups a federated IdP sends (`custom:ad_groups` / `custom:oidc_groups`, read only when the ID token has `identities`). Exact match, case-insensitive. The email address and `custom:role` never grant the role |
| `kbSearchType` | `"SEMANTIC"` | KB search type (`"SEMANTIC"` \| `"HYBRID"`) |
| `kbChunkingStrategy` | `"FIXED_SIZE"` | Chunking strategy (`FIXED_SIZE` \| `HIERARCHICAL` \| `SEMANTIC` \| `NONE`) |
| `kbParsingStrategy` / `kbParsingModelId` / `kbParsingPrompt` | `"DEFAULT"` / `jp.anthropic.claude-haiku-4-5-20251001-v1:0` / (none) | `BEDROCK_FOUNDATION_MODEL` makes the data source read **every PDF** with that model (token charges; images and tables in a PDF become searchable). `BEDROCK_DATA_AUTOMATION` throws at synth (US West (Oregon) preview only). Adds `bedrock:GetInferenceProfile` and `bedrock:InvokeModel` to the KB role. `parsingModality` stays unset (extracted figures would sit outside the permission metadata). The data source is created by `post-deploy-setup.sh` / `setup-kb-datasource.sh` from the `KbIngestionConfig` output (chunking + parsing); **a CDK deploy alone does not change an existing data source**, and chunking cannot change after creation. See `docs/chunking-strategy-guide.md` |
| `enableQueryDecomposition` | `false` | KB mode: a text model (the tools' light-tier model, `docker/nextjs/src/lib/rag-pipeline/query-decomposer.ts`) splits a question of 20 characters or more into up to 4 search queries; Retrieve runs for the question and each query (at most 5 calls) and the results are merged round-robin (15 chunks, or `rerankCandidates` with reranking), then the SID filter runs once on the pool as before. The model sees only the user's question, never a document. Fail-open to the original question on an error, a 5 s timeout or an unusable reply. Skipped when an image was analyzed. Not Bedrock's `QUERY_DECOMPOSITION` (a RetrieveAndGenerate setting that answers before the SID filter) and not `AgenticRetrieveStream` (Managed KB; ACL per step unchecked). Environment variable only; no new resource |
| `enableRerank` / `rerankModelId` / `rerankCandidates` | `false` / `amazon.rerank-v1:0` / `25` | Rerank the chunks that passed the SID filter and the chunk safety check with the Bedrock Rerank API, then pass the top 10 to the answer model (`docker/nextjs/src/lib/rag-pipeline/reranker.ts`). Not Retrieve's built-in reranking, which runs before the SID filter and would send unreadable chunks to the reranker. Retrieve returns `rerankCandidates` (10-100) while on. Fail-open to the filtered Retrieve order on error or a 3 s timeout (relevance only; the input is already filtered). `rerankModelId` accepts `amazon.rerank-v1:0` or `cohere.rerank-v3-5:0` and throws otherwise. Adds `bedrock:Rerank` (no resource type, so `*`) only when on. One call = one search unit |
| `vectorStoreType` | `"s3-vectors"` | Vector store (`"s3-vectors"` \| `"opensearch-serverless"`) |

### Runtime Environment Variables (Chunk Safety / Web Search)

Set automatically by the stack when `enableGuardrails=true`; tunable via CDK context or Lambda env:

| Env var | Default | Description |
|---------|---------|-------------|
| `ENABLE_CHUNK_SAFETY_FILTER` | `true` when `guardrailId` set | Per-chunk inline safety check before LLM |
| `CHUNK_SAFETY_THRESHOLD` | `0.7` | Safety score below which a chunk is dropped (CDK context `chunkSafetyThreshold`) |
| `CHUNK_SAFETY_TIMEOUT_MS` | `3000` | Overall timeout for chunk checks (CDK context `chunkSafetyTimeoutMs`) |
| `CHUNK_SAFETY_CONCURRENCY` | `3` | Max concurrent ApplyGuardrail calls (throttle guard) |
| `WEB_SEARCH_GATEWAY_URL` | (set when `enableWebSearch=true`) | us-east-1 Web Search Gateway URL — cross-region import from `DemoWebSearchGatewayStack` (mechanism C) |
| `WEB_SEARCH_GATEWAY_REGION` | `us-east-1` | Region of the Web Search Gateway (set alongside `WEB_SEARCH_GATEWAY_URL`) |
| `WEB_SEARCH_TARGET_ENDPOINT` | (optional override) | Override the Web Search connector endpoint (advanced/PoC; normally derived from the Gateway URL) |

## Architecture Patterns

### Permission-Aware RAG (Core)
```
User Query → Cognito JWT → DynamoDB (user-access: SID/UID/GID)
  → Bedrock KB Retrieve → Permission Filter (SID matching) → Converse API → Response
```

### Agents (agentBackend=agentcore)
```
Agent Directory UI → /api/bedrock/* (unchanged response shapes)
  → create/edit/delete: DynamoDB ${prefix}-agent-definitions (status is always PREPARED)
  → run: InvokeAgentRuntime (one generic Runtime, definition passed in the payload)
    → Strands Agent (model + instruction from the definition)
    → SigV4 → agent-tools Gateway (AWS_IAM, MCP) → permission-search Lambda
      → KB Retrieve → filterByPermissions (sid-filter.ts) → allowed documents only
  → team run: supervisor Agent with each collaborator wrapped as a tool
```

### KB Auto-Sync (2-Phase Inventory Model)
```
EventBridge Scheduler → Lambda (scan)
  → S3 AP ListObjectsV2 → DynamoDB diff (committed only)
  → StartIngestionJob → mark_inventory_pending
  → [async] GetIngestionJob → commit_inventory / mark_inventory_failed
```

### Capacity Guardrails (3-Mode)
```
capacity_monitor Lambda → evaluate_expansion(ENFORCE | DRY_RUN | BREAK_GLASS)
  → Per-action rate limit → Daily cumulative cap → Cooldown period
  → record_expansion (DynamoDB atomic update) → CloudWatch metrics
```

### Smart Routing (3-Tier)
```
Query → classifyQuery(contextSize) → simple | complex | full-context
  → simple → tier:light | complex → tier:standard | full-context → tier:heavy
  → the server resolves each tier to the newest model of its family (model catalog)
```

### Gateway Guardrails + Web Search (Summit NY 2026)
```
Agent Request → AgentCore Gateway
  → Policy Engine (Cedar + Guardrails evaluation)
    → PASS: route to target tool
    → BLOCKED: deny with audit trace
  → Permission Interceptor Lambda (SID/UID/GID check)
  → Target Tool execution (KB search, Web Search, MCP servers)
  → Response (citations + source URLs)

Web Search flow (mechanism C — us-east-1 Gateway):
  WebApp Lambda (ap-northeast-1, WEB_SEARCH_GATEWAY_URL) → cross-region call
    → us-east-1 Web Search Gateway (DemoWebSearchGatewayStack) → web-search connector target
    → Relevant snippets + source URLs + publication dates
    → Model reasoning → Grounded response with citations (boundaryType: 'reference')
```

### AgentCore Optimization Loop (Summit NY 2026, Preview)
```
Production traces (CloudWatch) → StartRecommendation (target evaluator)
  → AI-generated prompt/tool description improvement
  → Configuration Bundle new version (immutable, versioned)
  → A/B Test via Gateway (control vs treatment, sticky session routing)
    → Online evaluation scoring → statistical significance (p < 0.05)
  → Promote winning variant → 100% traffic → next iteration

Prerequisites: enableAgentCoreGateway + CloudWatch Transaction Search
Operated via: agentcore CLI / boto3 (CDK provisions Config Bundle + IAM role)
```

### Voice Chat (Strategy Pattern)
```
useVoiceSession → createStrategy(mode)
  → REST: POST /api/voice/stream → Nova Sonic → Response
  → WebRTC: KVS Signaling → AgentCore Runtime → Pipecat Agent → RAG Tool
  → Fallback: WebRTC timeout (15s) → auto-switch to REST
```

## Testing Requirements

- All CDK changes must pass `npx tsc --noEmit` and `npx jest --no-coverage`
- All Python Lambda changes must pass `python3 -m pytest tests/ -v` in the relevant directory
- Property-based tests: Hypothesis (Python), fast-check (TypeScript/Vitest)
- Do not break existing tests when adding features
- Permission matrix: 31 scenarios in `tests/permission-matrix/` (ACL edge cases, Fail-Closed, group nesting)
- CDK synth must succeed with both `enableTransferFamily=true` and `false`
- Frontend: existing `.next/types/` errors are known (Next.js 15 async params) — not blocking

## Deployment

```bash
# Pre-deploy (ECR image build — handles Apple Silicon cross-compilation)
bash demo-data/scripts/pre-deploy-setup.sh

# Deploy all stacks (~30-40 min)
npx cdk deploy --all --require-approval never

# Post-deploy (Cognito users, KB data source, demo data)
bash demo-data/scripts/post-deploy-setup.sh

# Frontend-only update (faster iteration)
# Build+push the Next.js image to ECR, then update the Lambda function.
# Full command sequence: docs/operations-runbook.md §3 "WebApp Docker Build & Deploy"

```

### Deployment Order (Stack Dependencies)
```
WafStack (us-east-1) → WebSearchGatewayStack (us-east-1, optional: enableWebSearch)
  → NetworkingStack → SecurityStack → StorageStack
  → AIStack → WebAppStack → EmbeddingStack (optional) → TransferFamilyStack (optional)
```
- `WebSearchGatewayStack` is us-east-1 and uses `crossRegionReferences`; `WebAppStack` depends on it for `WEB_SEARCH_GATEWAY_URL` when `enableWebSearch=true`.

## Supply-Chain Security

### Automated Security Workflows

| Workflow | File | Purpose |
|----------|------|---------|
| zizmor | `.github/workflows/zizmor.yml` | GitHub Actions security linting (SHA-pinning, credential persistence, injection) |
| gitleaks | `.github/workflows/gitleaks.yml` | Secret detection — custom rules in `.gitleaks.toml` |
| OpenSSF Scorecard | `.github/workflows/scorecard.yml` | Automated security health scoring |
| Dependabot | `.github/dependabot.yml` | Automated dependency updates (npm, GitHub Actions); weekly, grouped for `@aws-sdk/*` and `aws-cdk*`, majors ignored for `aws-cdk`, `aws-cdk-lib`, `cdk-nag`, and `typescript` (each with the reason in the config). Keeps Actions pinned to a SHA with the version as a trailing comment, so it does not conflict with the zizmor SHA-pinning lint |

> **One update bot, not two.** Both Dependabot and Renovate were configured, and both opened pull requests for the same updates — the five individual Actions bumps from Dependabot overlapped with Renovate's single grouped `github-actions` PR. Renovate stopped producing updates after 2026-08-12 (its GitHub App has to be enabled separately, and the config file alone does not activate it), while Dependabot stayed active. `renovate.json` was removed on that evidence. If Renovate is preferred later, enable the App first and remove `.github/dependabot.yml` in the same change — never leave both running.

### Dependency Vulnerability Policy

- **critical / high はゲートで落とす。** moderate / low は報告のみ
- 対象は `package-lock.json` を持つ workspace すべて（root / `docker/nextjs` / `lambda/agent-core-ad-sync`）。`npm audit` は lockfile だけで動くため CI で `npm ci` は不要
- 上流に修正が無い、またはメジャー更新を要する critical / high は `.security/dependency-audit-allowlist.json` に登録する。**各エントリに理由と `review_by`（再確認期限）が必須で、期限を過ぎたエントリはゲートで落ちる**（放置による恒久的な例外を防ぐ）
- **修正の無い脆弱性は GHSA の ID（`advisory`）で登録する。** `npm audit` は脆弱なパッケージに依存する側（jest など）も 1 件ずつ数えるため、ゲートは各指摘の `via` をたどって元の脆弱性を求め、届く critical / high の脆弱性がすべて許容されているときだけ通す。パッケージ名（`workspace` + `package`）での登録は、後から同じパッケージに出た別の脆弱性も隠すので使わない。例: picomatch の GHSA-fc5q-39xc-vjpf（修正版なし）は 1 件の登録で、依存側の 61 件が通る
- 件数で減点する方式は使わない。以前のゲートは「1 件あたり −20 点、80 点未満で失敗」だったため、上流に修正が無い推移的依存が 1 つでもあると恒久的に赤で、赤であること自体が情報を持たなかった

### Local Security Checks

```bash
# Pre-commit hook runs automatically on commit (via .githooks/pre-commit):
#   1. Author email verification
#   2. gitleaks secret scanning (staged files)
#   3. zizmor lint (if workflow files changed)

# Manual verification
gitleaks detect --config .gitleaks.toml --no-git --source .
zizmor .github/workflows/
```

### Actions Pinning Policy

- All third-party Actions MUST be pinned to SHA hashes: `uses: owner/action@<sha> # vX.Y.Z`
- `actions/checkout` must set `persist-credentials: false`
- Verify with `zizmor .github/workflows/` before committing workflow changes

### Custom Secret Detection (.gitleaks.toml)

Detects: internal IPs (10.x/172.16-31.x/192.168.x), AWS Account IDs, internal hostnames (`.internal.`/`.corp.`), VPN configs, NetApp internal references

## Security Rules

- No secrets in source code — use CDK context, Secrets Manager, or environment variables
- `.gitignore` excludes: `cdk.context.json`, `cdk.out/`, `.env`, `.kiro/`, `development/`, `*.pem`
- Screenshots must mask AWS account IDs before committing
- SFTP user IAM roles are scoped to home directory with `.metadata.json` Deny
- DynamoDB guardrails use `ConditionExpression` for concurrent-request protection
- Capacity Guardrails: fail-safe on DynamoDB read errors (returns Blocked)
- BREAK_GLASS mode: always emits SNS notification + structured audit log
- WebRTC: DTLS-SRTP encryption, KVS resource policy (same-account only)

## Related Repositories

| Repository | Purpose |
|-----------|---------|
| [FSx-for-ONTAP-S3AccessPoints-Serverless-Patterns](https://github.com/Yoshiki0705/FSx-for-ONTAP-S3AccessPoints-Serverless-Patterns) | 28 industry serverless patterns (UC1 to UC28) via S3 AP |
| [FSx-for-ONTAP-Lakehouse-Integrations](https://github.com/Yoshiki0705/FSx-for-ONTAP-Lakehouse-Integrations) | Athena/Glue/EMR/SageMaker integration via S3 AP |
| [FSx-for-ONTAP-Observability-integrations](https://github.com/Yoshiki0705/FSx-for-ONTAP-Observability-integrations) | EC2-free audit log delivery to Datadog/Splunk/Grafana |

## Common Pitfalls & Solutions

| Problem | Cause | Solution |
|---------|-------|----------|
| `cdk deploy` fails with Guard Hook | `FSxNS3AP::Guard::Hook` active | Deactivate hook before deploy |
| ECR image not found | Docker V1 manifest | Use `--provenance=false --sbom=false` |
| KB search returns 0 results | Missing `.metadata.json` | Check service role generated metadata |
| Transfer Family user can't upload | Wrong S3 AP alias format | Use `/{alias}/path` (not ARN) |
| `cdk synth` schema version mismatch | Global CDK CLI outdated | Use `npx cdk` (project-local) |
| DynamoDB table replacement on deploy | Streams added to existing table | Run `cdk diff` first, backup data |
| WebRTC connection timeout | Network/TURN failure | Auto-fallback to REST after 15s |
| Smart Routing returns wrong model | Context size not passed | Ensure `contextSize` parameter is provided |
| Hybrid Search not working | `SEARCH_TYPE` env not set | Set via `kbSearchType` CDK context |
| Policy Engine blocks all requests | `policyEngineMode=ENFORCE` without validated policies | Start with `LOG_ONLY`, verify traces, then switch to `ENFORCE` |
| Web Search target not created | `enableWebSearch=true` without `enableAgentCoreGateway=true` | Gateway target removed (us-east-1 constraint); use mechanism A (Claude Platform) or wait for Step 4 |
| Web Search Gateway returns null | `WEB_SEARCH_GATEWAY_URL` set but Gateway not deployed in us-east-1 | Deploy `DemoWebSearchGatewayStack` first (`npx cdk deploy *-WebSearchGateway`); mechanism A auto-fallback covers this |
| Guardrails not evaluating at Gateway | `enableGuardrails=false` | Policy Engine requires Guardrails; set `enableGuardrails=true` + `enableAgentCoreGateway=true` |
| Optimization resources not synthesized | `enableAgentOptimization=true` without `enableAgentCoreGateway=true` | Optimization requires Gateway; set both. Also run `npx tsc` before synth (stale JS) |
| AgentCore Optimization L1 construct missing | Preview feature not in CloudFormation yet | Construct uses AwsCustomResource (SDK); Recommendations/A/B tests run via agentcore CLI post-deploy |
| Jest tests hang/timeout in CI | CDK property test `numRuns: 100` × VPC stacks | Use `numRuns: 5` for CDK stack property tests |
| Scheduled `Continuous Monitoring` failed intermittently on main | `fc.date()` generates `new Date(NaN)` unless `noInvalidDate: true`, and `evaluateSchedule` threw `RangeError` from `toISOString()` — a seed-dependent failure that looked like flakiness but was a real crash on invalid input | Guard invalid `Date` before formatting and return a denial (`reason: 'invalid_time'`). When a property test fails only sometimes, read the counterexample before calling it flaky |
| Local `make test` failed in 6 aws-sdk-client-mock suites (26 tests) while CI passed 751/751 | **[verified 2026-09-10 / local]** (macOS arm64; reproduced on Node 22.23.2 **and** 26.4.0, so it is not a version difference) `lambda/agent-core-ad-sync/node_modules` (created by running `npm install` in that directory) shadows the root `@aws-sdk` copy. The implementation resolves the nested copy while `mockClient` patches the root one, so command matching fails and `send()` returns `undefined`. CI never installs there, so it passed for the wrong reason — the absence of a directory | Fixed by pinning resolution in `jest.config.js` (`moduleNameMapper` for `@aws-sdk` and `@smithy` → `<rootDir>/node_modules`). Do not remove it: without it the suite's result depends on whether a developer ran `npm install` under `lambda/` |
| Snapshot test fails after unrelated change | CDK asset hash or schema drift | Run `npx jest --updateSnapshot` after reviewing diff |
| Test imports `vitest` in Jest directory | Wrong test runner dependency | Remove vitest import; use Jest globals (`describe/it/expect`) |
| A workflow reported success while doing nothing | It called a script under `development/` (gitignored, so absent in CI) and either printed "not found, skipping" or fell through to a hidden fallback. `document-auto-update.yml` did this twice per push; three pipelines ran the same 763 tests through such a fallback | `scripts/check-workflow-paths.py` fails when a workflow references a repo path that does not exist. Intentional absence is marked `allow:missing-path` on that line |
| Python tests passed locally but ran nowhere in CI | The three pytest directories were only reachable through `make test-python`, and that target could not run on a machine without the dependencies installed | A `python-tests` CI job runs all three on Python 3.12, wired into `quality-gate`. Same class of gap as the frontend runners |
| Frontend Jest reported 90 failed suites | `jest.config.js` `testMatch` also matched `src/__tests__/`, which Vitest owns, so Jest tried to run 121 files that import from `vitest`. Neither runner was invoked in CI, so nobody saw it | `testPathIgnorePatterns` now excludes `src/__tests__/` and `src/__tests__.disabled/`, and a `frontend-tests` CI job runs both runners |
| `ReferenceError: Request is not defined` in a route handler test | jsdom has no Web `Request` global | Add `@jest-environment node` in the file's docblock, as the other route tests do |
| 新しい画面文言を追加したのに画面にキー名が出る（`cards.industry.legal.find.title` など） | アプリが読むのは `docker/nextjs/src/messages/*.json`（`src/i18n/request.ts` の `../messages`）。`docker/nextjs/messages/` は 2026-06 以降更新されていない古い写しで、そこへ書いても反映されない。Vitest は通るので、画面を見るまで気づけない | 文言は `src/messages/` に書く。追加後は `npx next dev` で実際の画面を 1 回開いて確かめる |
| E2E test fails in CI | Real AWS resources required | Prefix with `e2e-`; excluded via `jest.config.js` |
| Property test TS error on private method | Method visibility changed | Use correct public API in test |
| Missing `await` on async in fc.property | Returns Promise instead of value | Use `fc.asyncProperty` + `async` callback |
| New required prop breaks test compile | Props interface extended | Add new prop to ALL test constructor calls |
| Docker cache — source changes not reflected | Docker layer cache reuses old source | Always use `--no-cache` for source changes |
| Frontend Vitest failed intermittently (episodic-memory, kbSelector) | Same cause as the scheduled CI failure: `fc.date()` generates `new Date(NaN)` and the test's own arbitrary called `.toISOString()` on it | `noInvalidDate: true` on both arbitraries. 937/937 across four consecutive runs afterwards |
| SID filter returns empty (permission deny all) | KB returns comma-separated SIDs | Fixed in `578435b`; parseDocumentSIDs handles all formats |
| ONTAP version cannot be retrieved via AWS API | `describe-file-systems` lacks version | Use SSM + ONTAP REST API (see operations-runbook.md) |
| Agent `foundationModel` on-demand error | Inference profiles not accepted by Agent API | **CORRECTED (2026-07-19)**: Agent API now accepts inference profile IDs (e.g., `jp.anthropic.claude-haiku-4-5-20251001-v1:0`) but IAM role MUST include `arn:aws:bedrock:*:*:inference-profile/*`. Old `claude-3-haiku-20240307` is LEGACY/blocked |
| Agent `accessDeniedException` after model update | Agent IAM role missing inference-profile resource | Add `'arn:aws:bedrock:*:*:inference-profile/*'` to InvokeModel resources in agent role. IAM propagation takes ~15s |
| S3 AP Lifecycle: FAILED on existing SVM | AD-joined SVM with unreachable AD DC | Use AD-free SVM, or verify AD DC connectivity (ports 53/88/389/445/636). Both UNIX and WINDOWS user types fail if DC is unreachable |
| cdk-nag `Found errors` blocks deploy | IAM wildcard without NagSuppression | Add NagSuppressions with `appliesTo` and documented reason. See demo-ai-stack.ts §cdk-nag suppressions |
| Agent run returns 401 / 403 (agentcore) | No `session-token` cookie, or a request body `userId` that differs from the session user | The web app takes the user from the session only. Sign in again; do not pass another user's ID |
| Agent created but runs fail with AccessDenied on InvokeAgentRuntime | WebApp Lambda role lacks `bedrock-agentcore:InvokeAgentRuntime` on the Runtime ARN **and** `<arn>/runtime-endpoint/*` | Both resources are granted by `demo-webapp-stack.ts`; check that `AGENT_RUNTIME_ARN` points at the deployed Runtime |
| Agent run fails with `The provided model identifier is invalid` (agentcore) | A base model ID (templates use `anthropic.claude-haiku-4-5-...`) or an `apac.` profile that does not exist for the model in ap-northeast-1 | `runtimeModelId()` in `lib/agent-backend/agentcore.ts` maps IDs through `INFERENCE_PROFILE_MAP` at run time; add new models to that map. The default is `jp.anthropic.claude-haiku-4-5-20251001-v1:0` |
| Tools: a tool that takes internal documents leaks a denied file name to the model | Passing `filterLog` or retrieval results before `filterByPermissions` | Use `allowedDocuments()` in `lib/genu-tools/documents.ts` only; `src/__tests__/genu-tools/tools.test.ts` fails if a denied document's name or text reaches the model input |
| `cdk deploy` creates a template without a resource you just added | Stale `.js` from an earlier `tsc` in `bin/` or `lib/` is loaded instead of the `.ts` (ts-node resolves the `.js` first). Jest does not see it, because ts-jest compiles the `.ts` | **[verified 2026-11-15 / ap-northeast-1]** happened with the tools' table and env vars. Run `npx tsc` before every `cdk deploy`, then check the synthesized template for the new resource |
| Agent Alias points to old model version (bedrock-agents) | Manual alias deletion causes CFn state drift | Use `update_agent_alias(routingConfiguration=[])` to auto-create new version |
| Multi-Agent Collaborator uses old model (bedrock-agents) | Collaborator Alias routing pinned to v1 | Clear routing with `routingConfiguration=[]` (auto-creates latest version) |
| CDK deploy fails with deleted Alias | CFn reads attributes of physically deleted aliases | Never manually delete CFn-managed aliases; use CDK for lifecycle |
| Converse API ignores cacheControl | Prompt Caching only works via Messages API | Use InvokeModel for Claude; Converse for non-Claude |
| CDK synth uses old compiled JS | `.js` files not recompiled after `.ts` change | Run `npx tsc` before `cdk synth` when modifying stack code |
| SSM domain join fails with schema error | `SsmAssociations` + custom SSM Document (`schemaVersion: '2.2'`) | Use `AWS::SSM::Association` (separate resource) with `AWS-JoinDirectoryServiceDomain` managed doc; never use `SsmAssociations` prop with `aws:domainJoin` |
| S3 AP AccessDenied on AD-joined SVM | AD DC unreachable; ONTAP `unix→win` reverse name-mapping fails | HeadBucket succeeds (false positive) but data ops fail. Check SVM→AD DC connectivity (ports 53/88/389/445/636). See `docs/s3ap-ad-prerequisites.md` |
| KB Auto-Sync AD diagnostics never run | The handler reads `SVM_ID`, but the stack passed nothing, so the diagnostic branch was dead code | Set `-c svmId=svm-...`. `tests/kb-auto-sync-construct.test.ts` pins the env var and the IAM statement in both directions |
| A synth lane passes without exercising the feature it names | `kb-auto-sync` ran with `-c enableKbAutoSync=true` only, and `KbAutoSyncConstruct` needs `s3AccessPointArn` + `kbDataSourceId`, so nothing was built and its IAM was never nag-checked | Lane flags must be sufficient to instantiate the construct. Verify by checking the synthesized template for the resource, not by the lane going green |
| S3 AP VPC-origin AP returns AccessDenied | VPC-origin AP + VPC Lambda + S3 Gateway EP — environment-dependent | Use Internet-origin AP (`NetworkOrigin: Internet`) + VPC-external Lambda (no `VpcConfig`). Same-account: no AP resource policy needed |
| FlexClone not found by FSx API | FSx API sync delay: 12–36 min after ONTAP REST API creation | Static Wait (10 min) + polling loop (120s × 25 = 50 min); total 60 min budget in Step Functions |
| AgentCore Gateway us-east-1 only assumption | Workshop examples use us-east-1 for simplicity | **[verified 2026-07 / ap-northeast-1]** 利用可能。Gateway + Lambda + S3 AP を同一リージョンに配置すること |
| AgentCore Lambda event format: `event.toolName` で取得 | ❌ 正しくは `context.client_context.custom['bedrockAgentCoreToolName']` | event はフラットなパラメータ辞書。ツール名は `targetName___toolName` 形式 |
| AgentCore Gateway + Quick Desktop: Remote MCP 追加が永続化されない | Quick Desktop v0.1000.1495 の間欠的バグ | **Import 方式**（JSON ファイルからの読み込み）を使う。Local/Remote 直接追加は不安定 |
| AgentCore Gateway `create-gateway-target` で Lambda not found | Gateway と Lambda のリージョン不一致 | Gateway と Lambda は**同一リージョン**に配置必須。クロスリージョン Lambda 呼び出しは不可 |
| Quick Desktop サインインで「account name is invalid」 | IAM ユーザー名 ≠ QuickSight ユーザー名 | `aws quicksight list-users` で確認。Email ベースのサインインが最もシンプル |
| FSx for ONTAP S3 Access Points + AgentCore MCP E2E 検証構成 | Internet-origin AP + VPC-external Lambda + AgentCore Gateway (同一リージョン) | **[verified 2026-07 / ap-northeast-1]** Gateway → Lambda → S3 AP (list/read/search) が動作 |

## CI/Test Reliability

### Test Architecture

| Directory | Framework | Runner | Scope |
|-----------|-----------|--------|-------|
| `tests/` | Jest + fast-check | `npx jest --no-coverage` | CDK assertion + property tests |
| `docker/nextjs/src/__tests__/` | Vitest + fast-check | `npx vitest run` | Frontend property + unit tests |
| `docker/nextjs` outside `src/__tests__/` | Jest | `npx jest --no-coverage` | Route handlers and utils. `jest.config.js` ignores `src/__tests__/` so the two runners do not collide |
| `lambda/permissions/__tests__/` | Jest | `npx jest --no-coverage` | Permission logic unit tests |
| `lambda/permissions/__tests__/e2e-*` | Jest (manual) | Excluded from CI | E2E (requires real AWS) |
| `automation/*/tests/`, `lambda/kb-auto-sync/tests/`, `tests/permission-matrix/`, `docker/agentcore-agent/tests/` | pytest + hypothesis + moto | `make test-python` | One run per directory in the Makefile's `PY_DIRS`. Each has its own `.venv`; `make test-python` creates it when missing, because the target previously called the system `python3` and failed on a collection error wherever `hypothesis` was absent |

### Property Test numRuns Guidelines

| Test Target | Recommended numRuns | Rationale |
|-------------|-------------------|-----------|
| CDK stack synthesis | 5-10 | Each run takes 1-3s due to full synth |
| Lambda handler (with mocks) | 20-50 | Moderate I/O overhead |
| Pure functions / utils | 100 | Millisecond-order execution |
| Type validation / parsing | 100 | Lightweight, needs broad coverage |

### Bedrock Model Lifecycle (no update procedure)

A model release or retirement needs no code change: the catalog reads both from the Bedrock APIs and the tiers move to the newest model of their family. What remains manual:

1. **Changing a tier's family** (e.g. a new product line): set `-c modelFamily<Tier>=<pattern>` and redeploy
2. **Deploy-time models** listed in `scripts/check-model-ids.py` `ALLOWED` (Bedrock Agents Classic backend, AgentCore Optimization initial bundle, embedding models, image model)
3. **The recorded fixture** (`docker/nextjs/src/__tests__/model-catalog/tokyo-*.json`) is a test input, not configuration; re-record it only to test a new API shape

### CI Execution Time Budget

| Stage | Target | Action if exceeded |
|-------|--------|-------------------|
| TypeScript compile | < 30s | Check for unnecessary includes |
| CDK synth | < 60s | Minimize context flags |
| Jest (all tests) | < 120s | Reduce numRuns, isolate E2E |
| Vitest (all tests) | < 30s | Verify parallel execution |
| Total pipeline | < 5min | Review test architecture |

## Agent Output Standards

> ユーザーレベル Kiro グローバル steering のミラー。steering 未ロードの環境でも従えるようにする。
> CI: `.github/workflows/agent-output-audit.yml`（命名/中立性/リーク/parity）と `gitleaks.yml`（シークレット）。

本リポジトリの文書に適用する writing-quality 基準は Hub に一元化してある（重複を避け、乖離を防ぐため）: https://github.com/Yoshiki0705/FSx-for-ONTAP-Adoption-Playbook/blob/main/docs/agent/writing-quality.md

多段タスク（新パターン追加 / 検証ラン / IaC 変更）の判断記録・監査役・ばらつき測定の規律は [エージェント運用規律](docs/agent-operating-discipline.md) に接続だけを置く（本体はグローバル steering、ここは複製しない）。

### Evidence labels
- 製品・サービスの挙動についての主張には [証跡の区分ポリシー](docs/evidence-policy.md) の 4 語を行内ラベルで付ける: `verified`（日付 + リージョン必須）/ `documented`（出典必須）/ `field-observation`（再現未確認と明記）/ `hypothesis`（未検証と明記）。
- 旧表記（`VERIFIED` / `UNVERIFIED`）は使わない。`python3 scripts/check-evidence.py`（`--selftest` を先に実行）が検査する。旧表記そのものを説明する行には `<!-- allow:legacy-marker -->` を付ける <!-- allow:legacy-marker -->
- **記録より細かい精度を書かない。** 日を記録していないなら `YYYY-MM` のまま書く。
- **「コードがある」と「デプロイされている」を区別する。** 例: `lambda/permissions/fsx-permission-service.ts` はどの CDK スタックからもデプロイされていない。

### Naming (NetApp / AWS)
- 初出は **Amazon FSx for NetApp ONTAP**、以降 **FSx for ONTAP**。`FSxN` / 単独 `FSx` / `FSx ONTAP` は不可。アクセスポイントは **S3 Access Points** と略さずに書く（`S3 AP` は AWS が認めた略称ではない）。Amazon S3 のアクセスポイントと紛れる場所では **FSx for ONTAP S3 Access Points**。**既存の記述は据え置きで、一括置換はしない。**
- NetApp Workload Factory / NetApp Console / BlueXP は提案しない。native 等価物（CloudWatch, ONTAP REST API, FabricPool, AWS DataSync, Snapshot/FlexClone/SnapMirror）に置換。
- 例外: 外部引用タイトルの逐語引用（その行に `allow:naming` コメントを付与）。

### Vendor neutrality (right-tool-for-the-job)
- ベンダー対決/優劣表現は禁止（"best", "beats X", "X より優れている", "競合ツール", "優位性", "game-changer"）。選択肢として提示し、推奨案自身の制約も含めてトレードオフを対称に記載。

### Public-output safety
- 個人名/ペルソナ名・メール・AWS アカウントID・内部IP/ホスト名・サポートケース番号・ベンダー内部チケットID をコミットしない。role ベース表記（"Storage Specialist lens"）と "an internal product request (tracked)" を使う。
- プロセスメタデータのノイズ禁止（"Persona Review Summary"・レビューラウンド・日付・レンズ数）。レビュー知見は inline の role-based lens note（`> **Topic** (Role lens): ...`）として織り込み、provenance は `.private/`（gitignore）へ。

### Bilingual docs (JA primary + EN)
- JA/EN parity を維持（セクション構成/数の一致、inline note の対応）。片方を変更したら同じ変更で両方に反映。
- **翻訳が原文の一部しか訳していない場合は開示バナーを付ける**（`<!-- i18n:abridged -->` + 読者向けの 1 行）。ティアと検査は [多言語ティア方針](docs/i18n-policy.md) / `scripts/check-i18n.py`。未翻訳のファイルはティア 3 の範囲で、プレースホルダのページを作らない。
- **ただし「翻訳ディレクトリに置かれた原文のコピー」は未翻訳ではなく虚偽表示。** `scripts/check-untranslated.py` が 7 言語すべてを検査する。意図的に原文を残す箇所（i18n キー表、literal に照合するキーワード）は `<!-- allow:source-language:start -->` … `end` で囲み、理由を書く。

### Technical reference / guide docs
- 必須要素: エグゼクティブサマリの結論、FAQ/よくある誤解、選択フローチャート（mermaid 可）、OT/IT セキュリティ考慮（該当時）、段階的導入ステップ、Related Documents（逆リンク）、≥10 の inline role-based lens レビュー。

### Before committing anything
- **コミットはブランチで行う。** `.githooks/pre-commit` が `main` / `master` への直接コミットを拒否する（意図的な場合のみ `ALLOW_MAIN_COMMIT=1`）。過去に 1 度直接コミットが入り、revert に 2 つの後続マージとの衝突解決が必要になった。
- フックの有効化: `git config core.hooksPath .githooks`

### Before committing docs
```bash
gitleaks detect --config .gitleaks.toml --no-git --source .
python3 scripts/check-doc-links.py            # Markdown の相対リンク切れ（CI: doc-links ジョブ）
python3 scripts/check-doc-links.py --selftest  # 検出器が機能していることの確認
# CI が agent-output チェックをミラー: .github/workflows/agent-output-audit.yml
```

**gitignore 対象へのリンクを張らない。** `development/` と `.kiro/` は `.gitignore` にあり、clone した読者には存在しない。ローカル専用のスクリプトや記録に触れる必要があるときは、リンク記法にせず本文で「ローカル専用でリポジトリには含まれない」と書き、リポジトリ内の代替手段（CDK コマンド、`scripts/` 配下のスクリプト、runbook の該当節）を併記する。`doc-links` ジョブがリンク切れで落ちる。

## Immutability (WORM) features: never enable one on your own judgement

On 2026-08-06 a verification of a documented claim created an FSx for ONTAP SnapLock audit log volume of 128 MiB. The volume, its SVM and the whole file system could not be deleted for a minimum of six months. Privileged delete had already been set to `PERMANENTLY_DISABLED`, and the run produced no usable finding. The rule and the full gate are in the Hub: [Immutability (WORM) features](https://github.com/Yoshiki0705/FSx-for-ONTAP-Adoption-Playbook/blob/6c05716b5ee0e8dae786abdd5889c4e370b66dce/AGENTS.md#immutability-worm-features-never-enable-one-on-your-own-judgement).

- **Do not enable** SnapLock (`SnaplockConfiguration`, `AuditLogVolume`, `PrivilegedDelete`, ONTAP `snaplock` commands), snapshot locking, S3 Object Lock, Glacier Vault Lock, AWS Backup Vault Lock or EBS snapshot lock without an instruction that names the retention value and the widest scope (volume, SVM, file system, account). Verification is not an exemption: the incident was verification work.
- **A missing verification record for these features is a decision, not a gap.** They are kept at the documented tier and are not verified on live resources ([why](https://github.com/Yoshiki0705/FSx-for-ONTAP-Adoption-Playbook/blob/6c05716b5ee0e8dae786abdd5889c4e370b66dce/docs/agent/irreversible-features-not-verified.md)). Do not list them as a backlog item, and do not propose running them when a request says not to.
- **Through an FSx for ONTAP S3 access point**, `PutObjectRetention`, `PutObjectLegalHold`, Object Lock and Object Versioning are listed as not supported ([AWS, read 2027-01-01](https://docs.aws.amazon.com/fsx/latest/ONTAPGuide/access-points-for-fsxn-object-api-support.html)). Immutability is set on the ONTAP side. <!-- allow:unverified: taken from the AWS object API support table, read in full on 2027-01-01 -->
- **Before writing "no record" about any of them**, search beyond this repository: the Hub section above, the sibling repositories and the private notes.
