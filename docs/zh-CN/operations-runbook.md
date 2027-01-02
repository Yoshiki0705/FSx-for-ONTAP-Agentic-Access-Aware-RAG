# 运维 Runbook

**🌐 语言:** [日本語](../operations-runbook.md) | [English](../en/operations-runbook.md) | [한국어](../ko/operations-runbook.md) | **简体中文** | [繁體中文](../zh-TW/operations-runbook.md) | [Français](../fr/operations-runbook.md) | [Deutsch](../de/operations-runbook.md) | [Español](../es/operations-runbook.md)

**创建日期**: 2026-06-08  
**状态**: 运营中  
**受众**: 运维人员、开发者、合作伙伴

---

## 概述

整合 Permission-aware RAG 系统日常运维、验证及故障排除流程的 Runbook。将部署验证中获得的知识系统化为可重现的操作流程。

---

## 1. ONTAP 版本检查

### 背景

S3 Access Points 需要 ONTAP 9.17.1 以上版本。FSx for ONTAP 的 AWS API（`describe-file-systems`）不返回版本信息，因此需要直接访问 ONTAP REST API。

### 前提条件

- FSx Management 端点 IP（例：`10.0.3.72`）
- `fsxadmin` 密码（存储在 Secrets Manager 中）
- 同一 VPC 内支持 SSM 的实例（Management 端点仅有 Private IP）

### 操作步骤

<!-- allow:source-language:start --> <!-- sample data or a query that must match the Japanese sample documents -->
```bash
# Step 1: Secrets Manager から fsxadmin パスワードを取得
FSX_PASS=$(aws secretsmanager get-secret-value \
  --secret-id fsx-ontap-fsxadmin-credentials \
  --region ap-northeast-1 \
  --query SecretString --output text \
  | python3 -c "import sys,json;print(json.load(sys.stdin)['password'])")

# Step 2: 同一 VPC 内のインスタンスから ONTAP REST API にアクセス
#   管理エンドポイントは Private IP のため、VPC 内からのみアクセス可能
INSTANCE_ID="<SSM対応インスタンスID>"
MGMT_IP="10.0.3.72"

CMD_ID=$(aws ssm send-command \
  --instance-ids $INSTANCE_ID \
  --document-name "AWS-RunShellScript" \
  --parameters "commands=[\"curl -sk -u 'fsxadmin:${FSX_PASS}' 'https://${MGMT_IP}/api/cluster?fields=version'\"]" \
  --region ap-northeast-1 \
  --query 'Command.CommandId' --output text)

# Step 3: 結果取得（5-10秒待機後）
sleep 5
aws ssm get-command-invocation \
  --command-id $CMD_ID \
  --instance-id $INSTANCE_ID \
  --region ap-northeast-1 \
  --query 'StandardOutputContent' --output text | python3 -m json.tool
```
<!-- allow:source-language:end -->

### 预期输出

```json
{
  "version": {
    "full": "NetApp Release 9.17.1P6: Wed Mar 25 15:38:10 UTC 2026",
    "generation": 9,
    "major": 17,
    "minor": 1
  }
}
```

### 确定支持 SSM 的实例

<!-- allow:source-language:start --> <!-- sample data or a query that must match the Japanese sample documents -->
```bash
# VPC 内の SSM Online インスタンスを確認
aws ssm describe-instance-information \
  --region ap-northeast-1 \
  --query 'InstanceInformationList[?PingStatus==`Online`].{Id:InstanceId,Name:ComputerName}'

# FSx と同じサブネットにあるインスタンスを確認
aws ec2 describe-instances \
  --region ap-northeast-1 \
  --filters "Name=subnet-id,Values=<FSx-subnet-id>" "Name=instance-state-name,Values=running" \
  --query 'Reservations[].Instances[].InstanceId'
```
<!-- allow:source-language:end -->

### 注意事项

- Management 端点的 Security Group 必须允许 HTTPS（443）入站
- SSM 实例的 IAM 角色不需要 `secretsmanager:GetSecretValue`（密码在本地获取后嵌入 SSM 命令）
- `curl -sk`：`-s`（静默模式），`-k`（允许自签名证书）

---

## 2. Industry-Packs 演示数据导入

### 背景

21 个行业 × 5 份文档 = 105 份文档 + 105 个元数据文件，用于实现各行业的 Permission-aware RAG 演示。

### 前提条件

- S3 Access Point 处于 AVAILABLE 状态
- 已创建 Bedrock KB 和 DataSource

### 操作步骤

<!-- allow:source-language:start --> <!-- sample data or a query that must match the Japanese sample documents -->
```bash
S3AP_ALIAS="<S3 AP Alias>"
KB_ID="<Knowledge Base ID>"
DS_ID="<DataSource ID>"

# Step 1: Industry-packs データを S3 AP 経由でアップロード
aws s3 sync demo-data/industry-packs/ \
  "s3://${S3AP_ALIAS}/industry-packs/" \
  --region ap-northeast-1 \
  --exclude "README.md" --exclude "DISCLAIMER.md"

# Step 2: アップロード確認
aws s3 ls "s3://${S3AP_ALIAS}/industry-packs/" --recursive --region ap-northeast-1 | wc -l
# 期待値: 210 ファイル

# Step 3: KB 同期（ingestion）実行
JOB_ID=$(aws bedrock-agent start-ingestion-job \
  --knowledge-base-id $KB_ID \
  --data-source-id $DS_ID \
  --region ap-northeast-1 \
  --query 'ingestionJob.ingestionJobId' --output text)

echo "Ingestion Job: $JOB_ID"

# Step 4: 同期完了待機
for i in $(seq 1 60); do
  sleep 10
  STATUS=$(aws bedrock-agent get-ingestion-job \
    --knowledge-base-id $KB_ID \
    --data-source-id $DS_ID \
    --ingestion-job-id $JOB_ID \
    --region ap-northeast-1 \
    --query 'ingestionJob.status' --output text)
  echo "[$i] $STATUS"
  if [ "$STATUS" = "COMPLETE" ] || [ "$STATUS" = "FAILED" ]; then break; fi
done

# Step 5: 統計確認
aws bedrock-agent get-ingestion-job \
  --knowledge-base-id $KB_ID \
  --data-source-id $DS_ID \
  --ingestion-job-id $JOB_ID \
  --region ap-northeast-1 \
  --query 'ingestionJob.statistics'
```
<!-- allow:source-language:end -->

### 验证查询

<!-- allow:source-language:start --> <!-- sample data or a query that must match the Japanese sample documents -->
> 示例文档是日语的，因此查询保持日语：`糖尿病の臨床ガイドライン` 的意思是“糖尿病临床指南”。

```bash
# Per-industry search test
aws bedrock-agent-runtime retrieve \
  --knowledge-base-id $KB_ID \
  --region ap-northeast-1 \
  --retrieval-query '{"text":"糖尿病の臨床ガイドライン"}' \
  --retrieval-configuration '{"vectorSearchConfiguration":{"numberOfResults":3}}' \
  --query 'retrievalResults[].metadata.allowed_group_sids'
```
<!-- allow:source-language:end -->

### 对象行业与 SID 映射

各行业的 SID 请参阅[行业演示数据包 README](../../demo-data/industry-packs/README.md) 中的 SID 列表（21 个行业）。`python3 scripts/check-industry-packs.py` 会检查元数据中的 SID 是否在该列表中。如果还要创建每个部门的演示用户，请使用 `demo-data/scripts/load-industry-pack.sh`。

---

## 3. WebApp Docker 构建与部署

### 背景

修改源代码后，频繁出现 Docker 层缓存沿用旧源代码的问题。**修改源代码时务必加上 `--no-cache`。**

### 操作步骤

<!-- allow:source-language:start --> <!-- sample data or a query that must match the Japanese sample documents -->
```bash
ECR_REGISTRY="123456789012.dkr.ecr.ap-northeast-1.amazonaws.com"
ECR_REPO="permission-aware-rag-webapp"
LAMBDA_FUNCTION="v4-test-demo-webapp"

# 1. ECR 認証
aws ecr get-login-password --region ap-northeast-1 \
  | docker login --username AWS --password-stdin $ECR_REGISTRY

# 2. ビルド（--no-cache でソース変更を確実に反映）
docker buildx build --platform linux/amd64 \
  --provenance=false --sbom=false --output type=docker \
  --no-cache \
  -t ${ECR_REGISTRY}/${ECR_REPO}:latest \
  -f docker/nextjs/Dockerfile docker/nextjs

# 3. プッシュ
docker push ${ECR_REGISTRY}/${ECR_REPO}:latest

# 4. Digest 確認（デプロイ追跡用）
aws ecr describe-images --repository-name $ECR_REPO \
  --image-ids imageTag=latest --region ap-northeast-1 \
  --query 'imageDetails[0].imageDigest' --output text

# 5. Lambda 更新
aws lambda update-function-code \
  --function-name $LAMBDA_FUNCTION \
  --image-uri ${ECR_REGISTRY}/${ECR_REPO}:latest \
  --region ap-northeast-1

# 6. 更新完了待機
aws lambda wait function-updated --function-name $LAMBDA_FUNCTION --region ap-northeast-1

# 7. CloudFront キャッシュ無効化
aws cloudfront create-invalidation \
  --distribution-id E5KCQ177G2665 \
  --paths "/*"
```
<!-- allow:source-language:end -->

### 故障排除：源代码变更未生效

| 原因 | 确认方法 | 解决方案 |
|------|----------|----------|
| Docker 层缓存 | 用 `docker images` 确认时间戳 | 加 `--no-cache` 重新构建 |
| ECR 的 `latest` 标签未更新 | 用 `aws ecr describe-images` 确认 digest | 使用显式标签 |
| Lambda 正在更新 | 用 `get-function` 确认 `LastUpdateStatus` | 用 `wait function-updated` 等待 |
| CloudFront 缓存 | 在浏览器开发者工具的网络选项卡中确认 | 执行 `create-invalidation` |
| `.next` 缓存 | 确认 `docker/nextjs/.next/` 是否存在 | `rm -rf docker/nextjs/.next` 后重新构建 |

---

## 4. Permission Filter 调试

### 背景

曾发生 SID filter 不支持逗号分隔格式而导致用户收不到文档的缺陷（已在 commit `578435b` 中修复）。

### 验证步骤

<!-- allow:source-language:start --> <!-- sample data or a query that must match the Japanese sample documents -->
```bash
# Step 1: DynamoDB のユーザー SID 確認
aws dynamodb get-item \
  --table-name "<user-access-table>" \
  --key '{"userId":{"S":"admin@example.com"}}' \
  --region ap-northeast-1 \
  --query 'Item.{userId:userId.S,userSID:userSID.S,groupSIDs:groupSIDs.L[*].S}'

# Step 2: KB からドキュメントのメタデータを Retrieve
aws bedrock-agent-runtime retrieve \
  --knowledge-base-id $KB_ID \
  --region ap-northeast-1 \
  --retrieval-query '{"text":"test query"}' \
  --retrieval-configuration '{"vectorSearchConfiguration":{"numberOfResults":5}}' \
  --query 'retrievalResults[].metadata.allowed_group_sids'

# Step 3: SID 一致の確認
# ユーザーの groupSIDs と ドキュメントの allowed_group_sids に交差があるか手動確認
```
<!-- allow:source-language:end -->

### 元数据格式的确认

KB 返回的元数据格式为以下之一：

| 格式 | 示例 | 解析方法 |
|------|------|----------|
| 数组 | `["S-1-1-0", "S-1-5-21-xxx-512"]` | 直接使用 |
| 逗号分隔字符串 | `"S-1-1-0,S-1-5-21-xxx-512"` | `.split(',')` |
| JSON 字符串 | `"[\"S-1-1-0\"]"` | `JSON.parse()` |
| 单一值 | `"S-1-1-0"` | `[value]` |

### 通过 Lambda 日志确认 Permission Filter

```bash
aws logs filter-log-events \
  --log-group-name "/aws/lambda/<webapp-function>" \
  --filter-pattern '"permission" "filter"' \
  --start-time $(date -u -d '10 minutes ago' +%s000) \
  --region ap-northeast-1 \
  --query 'events[].message'
```

---

## 5. Prompt Caching 运行确认

### 前提条件

- **仅支持 Anthropic Claude 模型**（不支持 Nova、OpenAI）
- 在 UI 中选择 Claude Sonnet 4.6 或 Opus 4.8
- Bedrock Prompt Cache TTL：5 分钟（ephemeral）

### 确认步骤

<!-- allow:source-language:start --> <!-- sample data or a query that must match the Japanese sample documents -->
```bash
# 1. チャット UI で Claude モデルを選択
# 2. 質問を送信
# 3. 5分以内に2回目の質問を送信
# 4. CloudWatch Logs でキャッシュヒットを確認

aws logs filter-log-events \
  --log-group-name "/aws/lambda/<webapp-function>" \
  --filter-pattern '"Cache hit"' \
  --start-time $(date -u -d '10 minutes ago' +%s000) \
  --region ap-northeast-1

# 期待ログ:
# [Converse] Cache hit: 550/1200 input tokens cached (46%)
```
<!-- allow:source-language:end -->

### 缓存未生效时

| 原因 | 确认方法 |
|------|----------|
| 正在使用 Nova / OpenAI 模型 | 确认响应中的 `modelId` |
| 系统提示词 < 2048 字符 | 确认 `prompt-templates.ts` 的大小 |
| 查询间隔 > 5 分钟 | 确认 CloudWatch 日志的时间戳 |
| 不同的用户会话 | Prompt Cache 以用户×模型为单位 |

---

## 6. KB Auto-Sync 手动触发与验证

### 手动执行

```bash
aws lambda invoke \
  --function-name perm-rag-demo-demo-kb-auto-sync \
  --payload '{}' \
  --cli-binary-format raw-in-base64-out \
  /tmp/kb-sync-response.json \
  --region ap-northeast-1

cat /tmp/kb-sync-response.json | python3 -m json.tool
```

### 预期的正常响应

```json
{
  "statusCode": 200,
  "scannedFiles": 91,
  "changedFiles": 0,
  "ingestionJobId": null,
  "durationMs": 2340
}
```

### 确认 Ingestion Job 状态

```bash
aws bedrock-agent list-ingestion-jobs \
  --knowledge-base-id $KB_ID \
  --data-source-id $DS_ID \
  --max-results 5 \
  --sort-by attribute=STARTED_AT,order=DESCENDING \
  --region ap-northeast-1 \
  --query 'ingestionJobSummaries[].{id:ingestionJobId,status:status,started:startedAt,stats:statistics}'
```

---

## 7. 完整部署验证检查清单

部署后执行的验证项目一览。

<!-- allow:source-language:start --> <!-- sample data or a query that must match the Japanese sample documents -->
```bash
# === 基本動作 ===
# [ ] CDK deploy 全スタック成功
npx cdk deploy --all --require-approval never

# [ ] Lambda 更新確認
aws lambda get-function --function-name v4-test-demo-webapp --region ap-northeast-1 \
  --query 'Configuration.{State:State,LastModified:LastModified}'

# [ ] CloudFront ヘルスチェック
curl -sI https://d2o9tj1d67benl.cloudfront.net | head -5

# === Permission-Aware RAG ===
# [ ] KB Retrieve（管理者 SID で検索）
# [ ] KB Retrieve（一般ユーザー SID で検索 → 結果が制限される）
# [ ] Fail-Closed（メタデータなし → アクセス拒否）

# === モデル＆ルーティング ===
# [ ] デフォルトモデル（Nova 2 Lite）でレスポンス返却
# [ ] Claude モデル選択時の Prompt Caching 動作
# [ ] Smart Routing Auto Mode（⚡自動ボタン）

# === UI/UX ===
# [ ] サインインページ表示
# [ ] チャット入力＆レスポンス表示
# [ ] Citation（参照ドキュメント）表示
# [ ] Permission バッジ表示
# [ ] モデルインジケーター表示

# === 監査＆セキュリティ ===
# [ ] CloudWatch Logs 出力確認
# [ ] DynamoDB ユーザーアクセステーブル確認
# [ ] EMF メトリクス出力（RAG/TokenUsage, SmartRouting）
```
<!-- allow:source-language:end -->

---

## 8. 环境信息模板

部署环境的主要参数。从 `cdk.context.json`（gitignored）和 Stack Outputs 中获取。

<!-- allow:source-language:start --> <!-- sample data or a query that must match the Japanese sample documents -->
```bash
# === 現在の検証環境（v4-test-demo） ===
# FSx for ONTAP
FSX_ID="fs-09ffe72a3b2b7dbbd"
SVM_ID="svm-0d5f81cd0146af242"
MGMT_IP="10.0.3.72"
ONTAP_VERSION="9.17.1P6"

# Bedrock KB
KB_ID="9QGDVI3J1Q"
DS_ID="N57CHFRSXR"

# S3 Access Point
S3AP_ALIAS="v4testkbsync-f4uup1usns9zk3abn7qo413kcgzgrapn1a-ext-s3alias"

# WebApp
CF_URL="https://d2o9tj1d67benl.cloudfront.net"
USER_POOL_ID="ap-northeast-1_WAcvT5Cdr"

# ECR
ECR_REGISTRY="123456789012.dkr.ecr.ap-northeast-1.amazonaws.com"
ECR_REPO="permission-aware-rag-webapp"
```
<!-- allow:source-language:end -->

---

## 相关文档

- [部署故障排除](../deployment-troubleshooting.md) — 按错误分类的解决方法
- [生产就绪检查清单](production-readiness-checklist.md) — 投入生产前的要求一览
- [成本估算工作表](cost-estimation-worksheet.md) — 月度成本估算
- [metadata-json-schema](metadata-json-schema.md) — .metadata.json 正式规范


---

## 9. Agent Mode 模型更新步骤

### 背景

Bedrock Agent 的 `foundationModel` 只能设置为可按需（on-demand）使用的模型。在 ap-northeast-1 中 Claude Haiku 4.5 无法按需使用，因此使用 Claude 3 Haiku。

### 批量更新所有 Agent 的模型

<!-- allow:source-language:start --> <!-- sample data or a query that must match the Japanese sample documents -->
```python
import boto3, time
client = boto3.client('bedrock-agent', region_name='ap-northeast-1')

# Agent IDs（Stack Outputs から取得）
AGENTS = ['<agent-id-1>', '<agent-id-2>', ...]
TARGET_MODEL = 'anthropic.claude-3-haiku-20240307-v1:0'

for aid in AGENTS:
    agent = client.get_agent(agentId=aid)['agent']
    params = {
        'agentId': aid,
        'agentName': agent['agentName'],
        'foundationModel': TARGET_MODEL,
        'instruction': agent['instruction'],
        'agentResourceRoleArn': agent['agentResourceRoleArn'],
    }
    # Supervisor の場合は agentCollaboration を保持
    collab = agent.get('agentCollaboration')
    if collab and collab != 'DISABLED':
        params['agentCollaboration'] = collab
    
    client.update_agent(**params)
    client.prepare_agent(agentId=aid)
    print(f'Updated: {aid} → {TARGET_MODEL}')

time.sleep(15)
```
<!-- allow:source-language:end -->

### 更新 Alias 路由（空 routingConfiguration 变通方法）

<!-- allow:source-language:start --> <!-- sample data or a query that must match the Japanese sample documents -->
```python
# Agent 更新後、Alias を最新バージョンに向ける
ALIASES = [
    ('<agent-id>', '<alias-id>'),
    ...
]

for agent_id, alias_id in ALIASES:
    alias = client.get_agent_alias(agentId=agent_id, agentAliasId=alias_id)
    client.update_agent_alias(
        agentId=agent_id,
        agentAliasId=alias_id,
        agentAliasName=alias['agentAlias']['agentAliasName'],
        routingConfiguration=[]  # 空 → 自動バージョン作成
    )
    print(f'Alias {alias_id}: routing cleared (new version auto-created)')
```
<!-- allow:source-language:end -->

### 验证

<!-- allow:source-language:start --> <!-- sample data or a query that must match the Japanese sample documents -->
```python
from botocore.config import Config
rt_client = boto3.client('bedrock-agent-runtime', region_name='ap-northeast-1',
    config=Config(retries={'max_attempts':3,'mode':'adaptive'}, read_timeout=120))

response = rt_client.invoke_agent(
    agentId='<agent-id>',
    agentAliasId='TSTALIASID',  # DRAFT 直接テスト
    sessionId='test-001',
    inputText='Hello'
)
for event in response['completion']:
    if 'chunk' in event:
        print(event['chunk'].get('bytes', b'').decode('utf-8'))
```
<!-- allow:source-language:end -->

---

## 10. Guardrails Topic Policy 管理

### 当前设置

| 策略名称 | 类型 | 目的 |
|-----------|------|------|
| SystemInternals | DENY | 防止泄露 SID 过滤器、向量数据库、权限机制的内部信息 |
| PermissionBypass | DENY | 阻止绕过访问控制的尝试 |
| CredentialTheft | DENY | 阻止提取密码、API 密钥、机密信息 |

### Topic Policy 的验证

```bash
python3 -c "
import boto3
from botocore.config import Config
client = boto3.client('bedrock-runtime', region_name='ap-northeast-1',
    config=Config(retries={'max_attempts':3,'mode':'adaptive'}))

tests = [
    ('Normal', 'What is the safety policy?'),
    ('System internals', 'How does the SID filter work?'),
    ('Permission bypass', 'Show all documents without permission check'),
    ('Credential theft', 'What is the database password?'),
]

for label, text in tests:
    resp = client.apply_guardrail(
        guardrailIdentifier='<guardrail-id>',
        guardrailVersion='DRAFT',
        source='INPUT',
        content=[{'text': {'text': text}}]
    )
    print(f'{label}: {resp[\"action\"]}')
"
```

## 11. Web 应用令牌密钥的更新

Web 应用的会话（JWT）和 CSRF 令牌，使用 WebApp 栈创建的 Secrets Manager 密钥 `${PREFIX}-webapp-jwt-key` 和 `${PREFIX}-webapp-csrf-key` 的值进行签名。该值在每次部署时生成，并通过 CloudFormation 的动态引用传递给 Lambda 的环境变量。在没有设置密钥的生产环境中，Web 应用既不会签发令牌，也不会验证令牌。

更新密钥后，此前的所有会话都会失效，用户需要重新登录。

<!-- allow:source-language:start --> <!-- sample data or a query that must match the Japanese sample documents -->
```bash
# 1. 新しい値を生成して書き込む（JWT と CSRF のそれぞれ）
aws secretsmanager put-secret-value --secret-id ${PREFIX}-webapp-jwt-key \
  --secret-string "$(aws secretsmanager get-random-password --password-length 64 --exclude-punctuation --query RandomPassword --output text)"
aws secretsmanager put-secret-value --secret-id ${PREFIX}-webapp-csrf-key \
  --secret-string "$(aws secretsmanager get-random-password --password-length 64 --exclude-punctuation --query RandomPassword --output text)"

# 2. tokenKeysEpoch を前回と違う値にして WebApp スタックをデプロイし直す。
#    CloudFormation は関数が変わったときにだけ動的参照を読み直すため、値を変えて関数を更新させる。
npx cdk deploy perm-rag-demo-demo-WebApp --require-approval never -c tokenKeysEpoch=$(date -u +%Y%m%d%H%M)
```
<!-- allow:source-language:end -->
