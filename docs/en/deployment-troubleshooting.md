# Deployment Troubleshooting

**🌐 Language:** [日本語](../deployment-troubleshooting.md) | **English**

This document covers known issues and their solutions when deploying to AWS environments.

---

## 1. Deployment Blocked by CloudFormation Guard Hook

A CloudFormation Guard Hook `FSxNS3AP::Guard::Hook` registered by another project and active in the account makes `cdk deploy` fail on every resource it creates.

### Symptoms

All resource creation fails with the following error during `cdk deploy`:

```
Resource handler returned message: "Guard Hook FSxNS3AP::Guard::Hook failed with status: FAILED. 
Reason: ruleLocation contains invalid extension type"
```

### Cause

A CloudFormation Guard Hook `FSxNS3AP::Guard::Hook` registered by another project (e.g., FSx for ONTAP S3 Access Point validation) is active in the account. This hook evaluates all CloudFormation resource creation, but due to issues in its rule definition, it blocks all resources.

### Solution

Deactivate the Guard Hook before deploying and, if another project needs it, reactivate it afterwards.

#### Before Deployment: Deactivate the Guard Hook

```bash
aws cloudformation deactivate-type \
  --type HOOK \
  --type-name "FSxNS3AP::Guard::Hook" \
  --region ap-northeast-1
```

#### After Deployment: Reactivate the Guard Hook

If the Guard Hook is needed for other projects, reactivate it after deployment:

```bash
aws cloudformation activate-type \
  --type HOOK \
  --type-name "FSxNS3AP::Guard::Hook" \
  --region ap-northeast-1
```

### Verification

Check active Hooks in the account:

```bash
aws cloudformation list-types \
  --type HOOK \
  --visibility PRIVATE \
  --filters TypeNamePrefix=FSxNS3AP \
  --region ap-northeast-1
```

### Prevention

- Check active Hooks with `aws cloudformation list-types --type HOOK` before deployment
- Add a hook verification step to CI/CD pipelines
- Fix the Guard Hook rule definition to set correct extension filters

---

## 2. Smart Routing Auto Mode Behavior

While a model is selected by hand, Smart Routing does not route automatically even when it is ON.

### Overview

Smart Routing's Auto Mode is only enabled when the user explicitly clicks the "⚡Auto" button.

### Behavior Matrix

| Smart Routing | Model Selection | Behavior |
|---------------|----------------|----------|
| OFF | Any | Uses manually selected model |
| ON + Manual model selection | Selected from list | "Manual override active" — uses manually selected model |
| ON + "⚡Auto" clicked | Automatic | 3-tier automatic routing based on query complexity |

### UX Flow

1. Turn ON the Smart Routing toggle in the sidebar
2. A "⚡ Auto" option appears in the ModelSelector
3. Clicking "⚡ Auto" activates Auto Mode
4. Selecting another model from the list returns to Manual Override

### Notes

- Even with Smart Routing ON, automatic routing does not occur if a model is manually selected
- This is intentional design (respecting the user's explicit choice)
- The "Auto" badge in response metadata only appears during automatic routing

---

## 3. Full-Context Classification Trigger Conditions

`full-context` is chosen only when the query contains a document-analysis keyword and the context is longer than 4000 characters.

### Overview

The 3-tier routing's `full-context` classification is triggered only when **both conditions** are met simultaneously:

### Conditions

1. **Document analysis intent keywords**: The query contains specific keywords
2. **Context size > 4000 characters**: Context from RAG search results exceeds 4000 characters

### Document Analysis Intent Keywords

The keywords are 8 Japanese phrases and 7 English phrases; the query must contain one of them.

#### Japanese
<!-- allow:source-language:start --> <!-- literal Japanese queries that trigger full-context routing -->
- この文書を要約
- レポート全体を分析
- 文書全体
- ドキュメントを要約
- 全文を分析
- 資料全体
- 報告書を要約
- ファイル全体
<!-- allow:source-language:end -->

#### English
- summarize this document
- analyze the full report
- summarize the entire
- analyze the whole
- full document analysis
- review the complete
- process the entire

### Important Constraints

- **When no RAG search results exist (contextSize=0)**: Even if keywords are present, it will NOT be classified as `full-context`
- **When keywords are absent**: Even with large context, it will NOT be classified as `full-context`
- **When only one condition is met**: Classified as `simple` or `complex` (existing 2-tier logic)

### Design Intent (Property 3)

This "both conditions required" design is guaranteed by Property-Based Test Property 3:

> *For any* query string that either (a) lacks all Document_Analysis_Intent keywords OR (b) has a context size less than or equal to the configured threshold, the `classifyQuery` function SHALL NOT return `classification: 'full-context'`.

This prevents short questions that merely contain keywords from being unnecessarily routed to the heavy model (Opus).

### Current Limitations

In the current implementation, `routeQuery()` is called **before** RAG search, so the `contextSize` parameter uses the default value of 0. This means full-context routing will not trigger on the initial query.

**Workaround**: By passing the length of conversation context (recent messages from AgentCore Memory) as `contextSize`, full-context routing may trigger for queries later in the conversation.

---

## 4. GPT-5.5 Availability Error

GPT-5.5 is available in some Regions and not in others; where it is not, ModelSelector shows an inline error.

### Symptoms

An inline error is displayed when selecting GPT-5.5 in the ModelSelector.

### Cause

GPT-5.5 availability varies by region. When selected, `ModelAccessVerifier` verifies availability in real-time and displays an error if unavailable, reverting to the previous model selection.

### Solution

- Select a region where GPT-5.5 is available
- Or use a different model

### Notes

- GPT-5.5 is manual selection only (not eligible for automatic routing)
- Per Property 6, Smart Routing Auto Mode will never select GPT-5.5

---

## 5. CloudWatch Metrics Not Displaying

Smart Routing metrics are extracted automatically from the EMF output in the Lambda function's CloudWatch Logs.

### Verification Items

1. **Namespace**: `SmartRouting`
2. **Dimension**: `RoutingTier` (values: `simple`, `complex`, `full-context`, `manual`)
3. **Metric name**: `RoutingCount`

### Troubleshooting

```bash
# Verify metrics exist
aws cloudwatch list-metrics \
  --namespace SmartRouting \
  --region ap-northeast-1

# Check recent data points
aws cloudwatch get-metric-statistics \
  --namespace SmartRouting \
  --metric-name RoutingCount \
  --dimensions Name=RoutingTier,Value=simple \
  --start-time $(date -u -v-1H +%Y-%m-%dT%H:%M:%S) \
  --end-time $(date -u +%Y-%m-%dT%H:%M:%S) \
  --period 300 \
  --statistics Sum \
  --region ap-northeast-1
```

### Notes

- EMF metrics are automatically extracted from Lambda CloudWatch Logs
- There is a lag of several minutes before metrics appear
- Verify that EMF JSON is being output in Lambda execution logs

---

## 6. Pre-Deployment Checklist

```bash
# 1. Check Guard Hooks
aws cloudformation list-types --type HOOK --visibility PRIVATE --region ap-northeast-1

# 2. Verify Bedrock model access
aws bedrock list-foundation-models --region ap-northeast-1 \
  --query 'modelSummaries[?contains(modelId, `opus`)].modelId'

# 3. Review changes with CDK diff
npx cdk diff --all

# 4. Execute deployment
npx cdk deploy --all --require-approval never
```

---

## 7. Guard Hook Reactivation Procedure (Post-Deployment)

After deployment, reactivate the Guard Hook if needed for other projects:

```bash
aws cloudformation activate-type \
  --type HOOK \
  --type-name "FSxNS3AP::Guard::Hook" \
  --region ap-northeast-1
```

⚠️ **Warning**: If the Guard Hook rule definition has issues ("ruleLocation contains invalid extension type"), reactivating it will block other deployments as well. Fix the rule definition before reactivating.

---

## 8. S3 Access Point Creation CLI Syntax

Creating an FSx for ONTAP S3 Access Point from the CLI needs `--type ONTAP` and `--ontap-configuration` as a JSON string.

### Overview

When creating FSx for ONTAP S3 Access Points via CLI, the correct syntax must be used. Use `--generate-cli-skeleton` to verify the exact format.

### Correct CLI Syntax

```bash
# Check skeleton (verify correct parameter structure)
aws fsx create-and-attach-s3-access-point --generate-cli-skeleton

# For UNIX user type
aws fsx create-and-attach-s3-access-point \
  --name "my-s3-access-point" \
  --type ONTAP \
  --ontap-configuration '{
    "VolumeId": "fsvol-0123456789abcdef0",
    "FileSystemIdentity": {
      "Type": "UNIX",
      "UnixUser": {"Name": "root"}
    }
  }' \
  --region ap-northeast-1

# For WINDOWS user type (SVM must be AD-joined)
aws fsx create-and-attach-s3-access-point \
  --name "my-s3-access-point" \
  --type ONTAP \
  --ontap-configuration '{
    "VolumeId": "fsvol-0123456789abcdef0",
    "FileSystemIdentity": {
      "Type": "WINDOWS",
      "WindowsUser": {"Name": "Admin"}
    }
  }' \
  --region ap-northeast-1
```

### Important Notes

- `--type ONTAP` is required (omitting it causes an error)
- `--ontap-configuration` is specified as a JSON string
- Do not include domain prefix (e.g., `DEMO\Admin`) for WINDOWS users. Specify only the username (e.g., `Admin`)
- Creation takes several minutes. Verify `Lifecycle: AVAILABLE` with `describe-s3-access-point-attachments`

### Check Creation Status

```bash
aws fsx describe-s3-access-point-attachments \
  --region ap-northeast-1 \
  --query "S3AccessPointAttachments[?Name=='my-s3-access-point'].[Lifecycle,S3AccessPoint.Alias]" \
  --output table
```

---

## 9. Bedrock KB Data Source and S3 Access Point Alias

The Bedrock Knowledge Base `CreateDataSource` API does not accept an S3 Access Point ARN, so pass the alias in the standard bucket ARN form.

### Overview

The Bedrock Knowledge Base `CreateDataSource` API does not accept S3 Access Point ARNs directly. Instead, you must specify the S3 AP **alias** in standard bucket ARN format.

### Important Integration Pattern

```
❌ Wrong: Specify S3 Access Point ARN directly
   arn:aws:s3:ap-northeast-1:123456789012:accesspoint/my-s3-access-point

✅ Correct: Specify S3 AP alias in bucket ARN format
   arn:aws:s3:::{alias}
   Example: arn:aws:s3:::my-s3-access-point-abc123def-s3alias
```

### Procedure

```bash
# 1. Get S3 AP alias
S3AP_ALIAS=$(aws fsx describe-s3-access-point-attachments \
  --region ap-northeast-1 \
  --query "S3AccessPointAttachments[?Name=='my-s3-access-point'].S3AccessPoint.Alias" \
  --output text)

echo "S3 AP Alias: $S3AP_ALIAS"

# 2. Use alias as bucket ARN when creating Bedrock KB Data Source
aws bedrock-agent create-data-source \
  --knowledge-base-id "KB_ID" \
  --name "fsx-ontap-datasource" \
  --data-source-configuration '{
    "type": "S3",
    "s3Configuration": {
      "bucketArn": "arn:aws:s3:::'$S3AP_ALIAS'"
    }
  }' \
  --region ap-northeast-1
```

### Integration with KB Auto-Sync

Specify the Data Source ID created above in the KB Auto-Sync `kbDataSourceId` parameter.

```bash
# Check Data Source ID
aws bedrock-agent list-data-sources \
  --knowledge-base-id "KB_ID" \
  --region ap-northeast-1 \
  --query "dataSourceSummaries[].dataSourceId" --output text
```

---

## 10. Lambda invoke Encoding Issue (macOS)

On macOS with zsh, passing `--payload` inline to `aws lambda invoke` can inject invalid characters and cause an encoding error.

### Symptoms

When specifying `--payload` inline with `aws lambda invoke` in a macOS/zsh environment, encoding errors occur (invalid characters like '²' are injected).

### Cause

The macOS shell (zsh) may convert the encoding of the payload string.

### Solution

Add the `--cli-binary-format raw-in-base64-out` flag:

```bash
# ❌ May cause encoding issues
aws lambda invoke \
  --function-name perm-rag-demo-demo-kb-auto-sync \
  --payload '{}' \
  /tmp/response.json

# ✅ Correct method
aws lambda invoke \
  --function-name perm-rag-demo-demo-kb-auto-sync \
  --payload '{}' \
  --cli-binary-format raw-in-base64-out \
  /tmp/response.json

# Check response
cat /tmp/response.json | python3 -m json.tool
```

### Alternative Method

Reading the payload from a file also works:

```bash
echo '{}' > /tmp/payload.json
aws lambda invoke \
  --function-name perm-rag-demo-demo-kb-auto-sync \
  --payload file:///tmp/payload.json \
  /tmp/response.json
```

---

## 11. KB Auto-Sync Verification Commands

Check KB Auto-Sync component by component: the Lambda function, the DynamoDB inventory, the ingestion job, EventBridge Scheduler, and the CloudWatch metrics and alarm.

### Manual Lambda Execution

```bash
# Manual trigger
aws lambda invoke \
  --function-name perm-rag-demo-demo-kb-auto-sync \
  --payload '{}' \
  --cli-binary-format raw-in-base64-out \
  /tmp/kb-sync-response.json \
  --region ap-northeast-1

# Check response
cat /tmp/kb-sync-response.json | python3 -m json.tool
# Expected output: {"statusCode": 200, "scannedFiles": N, "changedFiles": M, "ingestionJobId": "...", "durationMs": ...}
```

### DynamoDB Inventory Check

```bash
# Check inventory table item count
aws dynamodb scan \
  --table-name perm-rag-demo-demo-kb-sync-inventory \
  --select COUNT \
  --region ap-northeast-1

# Check inventory contents (first 5 items)
aws dynamodb scan \
  --table-name perm-rag-demo-demo-kb-sync-inventory \
  --max-items 5 \
  --region ap-northeast-1 \
  --query "Items[].{fileKey: fileKey.S, size: size.N, lastModified: lastModified.S, eTag: eTag.S}"
```

### Ingestion Job Check

```bash
# Check latest ingestion jobs
aws bedrock-agent list-ingestion-jobs \
  --knowledge-base-id "KB_ID" \
  --data-source-id "DS_ID" \
  --max-results 3 \
  --sort-by attribute=STARTED_AT,order=DESCENDING \
  --region ap-northeast-1

# Check specific job details
aws bedrock-agent get-ingestion-job \
  --knowledge-base-id "KB_ID" \
  --data-source-id "DS_ID" \
  --ingestion-job-id "JOB_ID" \
  --region ap-northeast-1
```

### EventBridge Scheduler Check

```bash
# Check schedule status
aws scheduler get-schedule \
  --name perm-rag-demo-demo-kb-auto-sync-schedule \
  --region ap-northeast-1 \
  --query "{State: State, Expression: ScheduleExpression, Target: Target.Arn}"
```

### CloudWatch Metrics Check

```bash
# Verify KbAutoSync metrics exist
aws cloudwatch list-metrics \
  --namespace KbAutoSync \
  --region ap-northeast-1

# Recent scanned file count
aws cloudwatch get-metric-statistics \
  --namespace KbAutoSync \
  --metric-name ScannedFileCount \
  --dimensions Name=FunctionName,Value=perm-rag-demo-demo-kb-auto-sync \
  --start-time $(date -u -v-1H +%Y-%m-%dT%H:%M:%S) \
  --end-time $(date -u +%Y-%m-%dT%H:%M:%S) \
  --period 300 \
  --statistics Sum \
  --region ap-northeast-1
```

### CloudWatch Alarm Check

```bash
aws cloudwatch describe-alarms \
  --alarm-names perm-rag-demo-demo-kb-auto-sync-errors \
  --region ap-northeast-1 \
  --query "MetricAlarms[].{Name: AlarmName, State: StateValue, Threshold: Threshold}"
```


---

## 12. Capacity Guardrails Deployment Procedure

The Capacity Guardrails template carries the Lambda code as a `ZipFile` placeholder, so deploy the real code separately after the CloudFormation deployment.

### CloudFormation Deployment

```bash
aws cloudformation deploy \
  --template-file automation/fsxn-ops/cfn/fsxn-ops-stack.yaml \
  --stack-name fsxn-ops \
  --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides \
    FsxFilesystemId=<FSX_FILESYSTEM_ID> \
    ManagementLif=<MANAGEMENT_LIF_IP> \
    OntapSecretId=<SECRETS_MANAGER_SECRET_ARN> \
    VpcId=<VPC_ID> \
    SubnetIds=<PRIVATE_SUBNET_ID> \
    SecurityGroupId=<SECURITY_GROUP_ID> \
    NotificationEmail=<YOUR_EMAIL> \
    MaxGrowPerActionPct=50 \
    MaxGrowPerDayGiB=500 \
    CooldownMinutes=30 \
    CreateVpcEndpoints=false \
  --region ap-northeast-1
```

> **Note**: Specify `CreateVpcEndpoints=false` if VPC endpoints already exist in the CDK-deployed VPC. The DynamoDB Gateway Endpoint is included in the template, but duplicating existing endpoints will cause an error.

### Lambda Code Deployment (Separate Step)

The CloudFormation template uses `ZipFile` inline placeholder code, so actual Lambda code must be deployed separately:

```bash
# Package Lambda code
cd automation/fsxn-ops/lambda
zip -r /tmp/capacity_monitor.zip common/ capacity_monitor/

# Update Lambda function code
aws lambda update-function-code \
  --function-name fsxn-ops-capacity-monitor \
  --zip-file fileb:///tmp/capacity_monitor.zip \
  --region ap-northeast-1

# Verify deployment
aws lambda get-function \
  --function-name fsxn-ops-capacity-monitor \
  --query "Configuration.{LastModified: LastModified, CodeSize: CodeSize, Runtime: Runtime}" \
  --region ap-northeast-1
```

### Verification Commands

Verify four things: the DynamoDB table, the CloudWatch dashboard, a manual Lambda run, and the CloudWatch metrics.

#### DynamoDB Table Check

```bash
# Verify table exists
aws dynamodb describe-table \
  --table-name fsxn-ops-guardrails-fsxn-ops \
  --query "Table.{TableName: TableName, Status: TableStatus, TTL: TimeToLiveDescription}" \
  --region ap-northeast-1

# Verify TTL configuration
aws dynamodb describe-time-to-live \
  --table-name fsxn-ops-guardrails-fsxn-ops \
  --region ap-northeast-1
# Expected output: {"TimeToLiveDescription": {"TimeToLiveStatus": "ENABLED", "AttributeName": "ttl_epoch"}}
```

#### CloudWatch Dashboard Check

```bash
# Verify dashboard exists
aws cloudwatch get-dashboard \
  --dashboard-name FSxNOps-Guardrails-Dashboard \
  --region ap-northeast-1 \
  --query "DashboardName"
```

#### Manual Lambda Execution (Test)

```bash
# Manually trigger capacity_monitor
aws lambda invoke \
  --function-name fsxn-ops-capacity-monitor \
  --payload '{"test": true}' \
  --cli-binary-format raw-in-base64-out \
  /tmp/guardrails-response.json \
  --region ap-northeast-1

cat /tmp/guardrails-response.json | python3 -m json.tool
```

#### CloudWatch Metrics Check

```bash
# Verify Guardrails metrics exist (only output during auto-expansion attempts)
aws cloudwatch list-metrics \
  --namespace FSxNOps/Guardrails \
  --region ap-northeast-1

# Note: If the threshold is not exceeded, guardrails are not evaluated and no metrics are output.
# If no metrics appear, this is normal operation (no auto-expansion was attempted).
```

### Reset Environment Variables After Testing

If thresholds were modified during testing, always reset to safe default values:

```bash
# Reset to safe defaults
aws lambda update-function-configuration \
  --function-name fsxn-ops-capacity-monitor \
  --environment "Variables={
    AUTO_RESIZE_ENABLED=false,
    DRY_RUN=true,
    MAX_GROW_PER_ACTION_PCT=50,
    MAX_GROW_PER_DAY_GIB=500,
    COOLDOWN_MINUTES=30,
    GUARDRAILS_TABLE_NAME=fsxn-ops-guardrails-fsxn-ops,
    FSX_FILESYSTEM_ID=<FSX_FILESYSTEM_ID>,
    MANAGEMENT_LIF=<MANAGEMENT_LIF_IP>,
    ONTAP_SECRET_ID=<SECRETS_MANAGER_SECRET_ARN>,
    SNS_TOPIC_ARN=<SNS_TOPIC_ARN>
  }" \
  --region ap-northeast-1
```

> **Important**: Setting `AUTO_RESIZE_ENABLED=false` and `DRY_RUN=true` prevents unintended auto-expansion after testing.

### VPC Endpoints Notes

| Scenario | `CreateVpcEndpoints` Setting | Reason |
|----------|------------------------------|--------|
| CDK VPC has existing endpoints | `false` | Avoid duplicate creation errors |
| Standalone VPC (no endpoints) | `true` | Creates all endpoints including DynamoDB Gateway Endpoint |

The DynamoDB Gateway Endpoint requires association with the Lambda subnet's route table. When `CreateVpcEndpoints=true`, the template automatically associates it with the route table specified by the `RouteTableIds` parameter.

---

## 13. Transfer Family StructuredLogDestinations EarlyValidation Error

Setting `StructuredLogDestinations` on `AWS::Transfer::Server` to a CloudWatch Logs ARN with the `:*` suffix is rejected when the ChangeSet is created.

### Symptoms

The following error occurs during ChangeSet creation when running `cdk deploy`:

```
AWS::EarlyValidation::PropertyValidation - Resource handler returned message: 
"Invalid request provided: StructuredLogDestinations..."
```

### Cause

When specifying a CloudWatch Logs ARN + `:*` suffix in the `StructuredLogDestinations` property of `AWS::Transfer::Server`, AWS's new property validation (EarlyValidation) rejects it.

This issue has been occurring since early 2026, caused by the Transfer Family CloudFormation resource handler being unable to properly validate `StructuredLogDestinations` values.

### Solution

Remove the `structuredLogDestinations` property from the Transfer Family server configuration. Transfer Family outputs logs to CloudWatch Logs in standard format just by setting `loggingRole`.

```typescript
// ❌ Configuration that causes errors
const server = new transfer.CfnServer(this, 'Server', {
  structuredLogDestinations: [`${logGroup.logGroupArn}:*`],
  // ...
});

// ✅ Correct configuration (remove structuredLogDestinations)
const server = new transfer.CfnServer(this, 'Server', {
  loggingRole: loggingRole.roleArn,
  // Do not specify structuredLogDestinations
  // ...
});
```

### Impact

- Transfer Family structured JSON logs (`structuredLogDestinations`) are unavailable
- Standard format logs are output normally to CloudWatch Logs via `loggingRole`
- Audit trail for SFTP operations (login, upload, download) is maintained

---

## 14. Transfer Family HomeDirectoryMappings Target Format

A trailing `/` in `Target` fails with `Target in mapping has a trailing '/'`.

### Correct Format

The `Target` in Transfer Family logical directory mappings (`HomeDirectoryMappings`) must follow this format:

```
/{bucket-or-access-point-name}/prefix
```

**Examples:**

```
# ✅ Correct — AP name + prefix (no trailing slash)
Target: /my-s3-access-point/uploads/demo-user

# ✅ Correct — AP name only (root mapping)
Target: /my-s3-access-point
```

### Incorrect Patterns

```
# ❌ Using full ARN — Transfer Family rejects this
Target: /arn:aws:s3:ap-northeast-1:123456789012:accesspoint/my-ap/uploads/demo-user

# ❌ Trailing slash — "Target in mapping has a trailing '/'" error
Target: /my-s3-access-point/uploads/demo-user/

# ❌ Missing leading slash
Target: my-s3-access-point/uploads/demo-user
```

### Correct CDK Implementation

```typescript
// Extract AP name from S3 Access Point ARN
const apName = s3AccessPointArn.split('/').pop()!;

// Define homeDirectoryPrefix without trailing slash
const homePrefix = `/uploads/${userConfig.userName}`;  // No trailing slash

// Construct Target
const target = `/${apName}${homePrefix}`;
// Result: /my-access-point/uploads/demo-user

const user = new transfer.CfnUser(this, 'User', {
  homeDirectoryType: 'LOGICAL',
  homeDirectoryMappings: [{
    entry: '/',
    target: target,  // /{ap-name}/uploads/{userName}
  }],
  // ...
});
```

### Error Messages

| Error Message | Cause | Fix |
|---------------|-------|-----|
| `Target in mapping has a trailing '/'` | Target has a trailing `/` | Remove trailing slash from `homeDirectoryPrefix` |
| `CREATE_FAILED` (User resource) | Invalid Target format | Use AP name (not ARN) in `/{ap-name}/prefix` format |

---

## 15. Transfer Family Deployment Verification Commands

Verify a Transfer Family deployment in this order: the server, SFTP users, the Ingestion Trigger Lambda, DynamoDB, EventBridge Scheduler, an SFTP connection, and the CloudWatch metrics.

### Server Status Check

```bash
# List Transfer Family servers
aws transfer list-servers \
  --region ap-northeast-1 \
  --query "Servers[].{ServerId: ServerId, State: State, EndpointType: EndpointType}"

# Check specific server details
aws transfer describe-server \
  --server-id s-xxxxxxxxxxxxxxxxx \
  --region ap-northeast-1 \
  --query "{ServerId: Server.ServerId, State: Server.State, Endpoint: Server.EndpointDetails, Protocols: Server.Protocols, SecurityPolicy: Server.SecurityPolicyName}"
```

### SFTP User Check

```bash
# List users
aws transfer list-users \
  --server-id s-xxxxxxxxxxxxxxxxx \
  --region ap-northeast-1

# User details (check home directory mappings)
aws transfer describe-user \
  --server-id s-xxxxxxxxxxxxxxxxx \
  --user-name demo-user \
  --region ap-northeast-1 \
  --query "{UserName: User.UserName, HomeDirectoryType: User.HomeDirectoryType, HomeDirectoryMappings: User.HomeDirectoryMappings, Role: User.Role}"
```

### Ingestion Trigger Lambda Manual Execution

```bash
# Manual Lambda trigger
aws lambda invoke \
  --function-name perm-rag-demo-demo-transfer-ingestion-trigger \
  --payload '{}' \
  --cli-binary-format raw-in-base64-out \
  /tmp/transfer-trigger-response.json \
  --region ap-northeast-1

# Check response
cat /tmp/transfer-trigger-response.json | python3 -m json.tool
# Expected output: {"statusCode": 200, "detectedFiles": N, "changedFiles": M, ...}
```

### DynamoDB Table Check

```bash
# Scan state table
aws dynamodb scan \
  --table-name perm-rag-demo-demo-transfer-scan-state \
  --select COUNT \
  --region ap-northeast-1

# File inventory table
aws dynamodb scan \
  --table-name perm-rag-demo-demo-transfer-file-inventory \
  --select COUNT \
  --region ap-northeast-1

# Permission mapping table
aws dynamodb scan \
  --table-name perm-rag-demo-demo-transfer-permission-mapping \
  --select COUNT \
  --region ap-northeast-1
```

### EventBridge Scheduler Check

```bash
# Check schedule status
aws scheduler list-schedules \
  --name-prefix perm-rag-demo-demo-transfer \
  --region ap-northeast-1 \
  --query "Schedules[].{Name: Name, State: State}"

# Detailed check
aws scheduler get-schedule \
  --name perm-rag-demo-demo-transfer-ingestion-schedule \
  --region ap-northeast-1 \
  --query "{State: State, Expression: ScheduleExpression, Target: Target.Arn}"
```

### SFTP Connection Test (After SSH Key Setup)

```bash
# SFTP connection test
sftp -i /path/to/private-key \
  demo-user@s-xxxxxxxxxxxxxxxxx.server.transfer.ap-northeast-1.amazonaws.com

# Example commands after connection
sftp> pwd
sftp> ls
sftp> put test-document.pdf
sftp> quit
```

### CloudWatch Metrics Check

```bash
# Verify TransferFamilyIngestion metrics exist
aws cloudwatch list-metrics \
  --namespace TransferFamilyIngestion \
  --region ap-northeast-1

# Recent detected file count
aws cloudwatch get-metric-statistics \
  --namespace TransferFamilyIngestion \
  --metric-name DetectedFiles \
  --start-time $(date -u -v-1H +%Y-%m-%dT%H:%M:%S) \
  --end-time $(date -u +%Y-%m-%dT%H:%M:%S) \
  --period 300 \
  --statistics Sum \
  --region ap-northeast-1
```

---

## 16. Docker Image OCI Format vs Lambda Docker V2 Requirements

CodeBuild Standard 7.0 and local Docker with BuildKit enabled produce an OCI Image Index manifest by default. A Lambda function updated with an image in that format failed to start.

### Symptoms

After updating a Lambda function's Docker image, the function fails to start with:

```
The image manifest, config or layer media type for the source image is not supported.
```

### Cause

CodeBuild Standard 7.0 and local Docker (Colima/BuildKit-enabled environments) generate **OCI Image Index format** (`application/vnd.oci.image.index.v1+json`) manifests by default. Lambda only supports **Docker V2 manifest** (`application/vnd.docker.distribution.manifest.v2+json`).

The following workarounds are **insufficient**:
- `DOCKER_BUILDKIT=0`: Disabling BuildKit does not work reliably on modern Docker
- `--provenance=false` alone: SBOM attachments may remain, causing OCI Index generation

### Solution

Specify `--provenance=false --sbom=false --push` with `docker buildx build`:

```bash
# ✅ Correct build command (guarantees Docker V2 manifest)
docker buildx build \
  --provenance=false \
  --sbom=false \
  --platform linux/amd64 \
  -t ${ECR_URI}:${IMAGE_TAG} \
  -f Dockerfile \
  --push \
  .
```

### Manifest Format Verification

Always verify the manifest format after pushing:

```bash
# Check manifest media type from ECR
aws ecr batch-get-image \
  --repository-name permission-aware-rag-webapp \
  --image-ids imageTag=${IMAGE_TAG} \
  --region ap-northeast-1 \
  --query 'images[0].imageManifestMediaType' \
  --output text

# Expected: application/vnd.docker.distribution.manifest.v2+json
# NG:       application/vnd.oci.image.index.v1+json
```

### Alternative Verification (docker manifest inspect)

```bash
# Check manifest locally
docker manifest inspect ${ECR_URI}:${IMAGE_TAG} | jq '.mediaType'

# Expected: "application/vnd.docker.distribution.manifest.v2+json"
```

### Prevention

- `pre-deploy-setup.sh` has been fixed (uses `docker buildx build --provenance=false --sbom=false --push`)
- Use the same build command in CI/CD pipelines
- Do not use `DOCKER_BUILDKIT=0` in CodeBuild buildspec (unreliable)

---

## 17. CDK Image Tag Cache Issue

When the `latest` tag points to an OCI Index, `cdk deploy` left the Lambda image unchanged, because the digest CDK compares differs from the image manifest.

### Symptoms

A new Docker image was pushed to ECR, but `cdk deploy` does not update the Lambda function's image.

### Cause

When CDK uses the `latest` tag, it compares image digests at synth time to detect resource changes. However, if the ECR `latest` tag points to an OCI Index, the digest differs from the actual image manifest, preventing CDK from detecting changes.

### Solution

Use an **explicit tag** in the `cdk.context.json` `imageTag` parameter:

```json
{
  "imageTag": "voice-btn-page-20260615"
}
```

### Important Rules

- For deployments that include frontend changes, **always change the `imageTag`**
- Tag naming convention: `{feature}-{YYYYMMDD}` or `{feature}-{YYYYMMDD-HHMMSS}`
- Use the `latest` tag only for development convenience; never reference it in CDK deployments

### Verification

```bash
# Check imageTag in cdk.context.json
cat cdk.context.json | jq '.imageTag'

# Check available tags in ECR
aws ecr list-images \
  --repository-name permission-aware-rag-webapp \
  --region ap-northeast-1 \
  --query 'imageIds[*].imageTag' \
  --output table
```

---

## 18. VoiceButton Not Displaying

The microphone button can be missing for three reasons: page integration, the microphone permission state, and an environment variable at build time.

### Symptoms

Voice chat is enabled (`NEXT_PUBLIC_VOICE_CHAT_ENABLED=true`) but the microphone button does not appear on the chat screen.

### Cause Patterns

Pattern A comes from `genai/page.tsx`, pattern B from `useVoiceCapability`, and pattern C from the `--build-arg` of the Docker build.

#### Pattern A: Page Integration Issue

If `genai/page.tsx` renders a direct `<input>` element instead of using the `MessageInput` component, the VoiceButton inside `MessageInput.tsx` will not be displayed.

**Verification**: Check if VoiceButton import and rendering exists in `genai/page.tsx`.

```typescript
// genai/page.tsx needs the following:
import { VoiceButton } from '@/components/VoiceButton';
// ... render <VoiceButton /> in JSX
```

#### Pattern B: useVoiceCapability Permission State

When browser microphone permission is in "prompt" (unconfirmed) state, `canUseVoice` returns `false` and the button is hidden.

**Fixed logic**:
```typescript
// Correct mapping:
// "granted" → isMicrophonePermitted = true
// "prompt"  → isMicrophonePermitted = null (unconfirmed but button is shown)
// "denied"  → isMicrophonePermitted = false (button hidden)

// canUseVoice condition:
const canUseVoice = isMicrophonePermitted !== false && /* other conditions */;
```

#### Pattern C: Environment Variable Issue

`NEXT_PUBLIC_VOICE_CHAT_ENABLED=true` was not passed during Docker build.

**Verification**:
```bash
# Check Lambda environment variables
aws lambda get-function-configuration \
  --function-name perm-rag-demo-demo-webapp \
  --region ap-northeast-1 \
  --query "Environment.Variables.NEXT_PUBLIC_VOICE_CHAT_ENABLED"
```

> **Note**: `NEXT_PUBLIC_*` environment variables are embedded at Next.js build time, so they must be passed via `--build-arg` during Docker build, not as Lambda environment variables.

### Prevention

- Render VoiceButton directly in `genai/page.tsx` (don't depend on MessageInput)
- Map "prompt" state to `null` in the `useVoiceCapability` hook
- Include `--build-arg NEXT_PUBLIC_VOICE_CHAT_ENABLED=true` during Docker build

---

## 19. AgentCore Runtime CloudFormation Limitation

As of June 2026, AgentCore Runtime and the KVS SignalingChannelPolicy are not supported as CloudFormation resource types.

### Symptoms

Adding `AWS::BedrockAgentCore::AgentRuntime` or `AWS::KinesisVideo::SignalingChannelPolicy` resources to the CDK template causes the following error during deployment:

```
Resource type 'AWS::BedrockAgentCore::AgentRuntime' is not supported.
```

### Cause

AgentCore Runtime and KVS SignalingChannelPolicy are not supported as CloudFormation resource types (as of June 2026). No CDK L1/L2 constructs exist either.

### Solution

Deploy the Voice Agent manually using CLI/SDK outside of CDK/CloudFormation:

```bash
# 1. Build and push Pipecat Voice Agent Docker image
docker buildx build --provenance=false --sbom=false \
  --platform linux/amd64 \
  -t ${ECR_URI}:pipecat-agent \
  -f docker/pipecat-agent/Dockerfile \
  --push \
  docker/pipecat-agent/

# 2. Create AgentCore Runtime agent (CLI/SDK)
aws bedrock-agentcore create-agent-runtime \
  --agent-runtime-name "voice-rag-agent" \
  --description "Voice RAG Agent with Pipecat" \
  --agent-runtime-artifact '{
    "containerImage": {
      "uri": "'${ECR_URI}':pipecat-agent"
    }
  }' \
  --region ap-northeast-1

# 3. Create KVS Signaling Channel
aws kinesisvideo create-signaling-channel \
  --channel-name "voice-chat-signaling" \
  --channel-type SINGLE_MASTER \
  --region ap-northeast-1
```

### CDK Template Approach

Remove AgentCore Runtime resources from the CDK template and document CLI commands in the deployment procedure:

```typescript
// ❌ Do not define in CDK (CloudFormation not supported)
// new CfnResource(this, 'VoiceAgent', {
//   type: 'AWS::BedrockAgentCore::AgentRuntime',
//   ...
// });

// ✅ Output necessary information via CDK Outputs for manual deployment input
new cdk.CfnOutput(this, 'EcrRepoUri', { value: ecrRepo.repositoryUri });
new cdk.CfnOutput(this, 'VpcSubnetIds', { value: vpc.privateSubnets.map(s => s.subnetId).join(',') });
```

### Future Plans

- Migrate to CDK constructs once CloudFormation support is added
- Until then, consider adding Voice Agent deployment steps to `post-deploy-setup.sh`

---

## 20. Source Changes Not Reflected Due to Docker Layer Cache (Finding of 2026-06-08)

When `docker buildx build` reuses a cached layer that holds old source files, the redeployed function behaves as before.

### Symptoms

After changing source code (under `docker/nextjs/src/`), rebuilding and deploying, the behavior does not change. The Lambda environment variables and image URI are updated, but the runtime behavior still matches the old code.

### Cause

`docker buildx build` reuses cached layers, and the `COPY . .` step reuses a layer that contains the old source files. This is especially likely under the following conditions:

1. The `COPY package*.json ./` + `npm install` layers in the `Dockerfile` have not changed
2. Layers from a previous build remain in the local Docker cache
3. Cache files that are not excluded by `.dockerignore` interfere

### Solution

```bash
# ✅ Rebuild with the --no-cache flag (recommended by default)
docker buildx build --platform linux/amd64 \
  --provenance=false --sbom=false --output type=docker \
  --no-cache \
  -t ${ECR_REGISTRY}/${ECR_REPO}:latest \
  -f docker/nextjs/Dockerfile docker/nextjs
```

### Items to Include in the Procedure

In addition to the build command above, adding the following four items to the procedure speeds up root-cause tracking:

- Use `--no-cache` when the source changed (it can be omitted for dependency-only updates)
- Record the ECR image digest after deployment (`aws ecr describe-images ... --query 'imageDetails[0].imageDigest'`)
- Check the image URI applied to the Lambda function (`aws lambda get-function --query 'Code.ImageUri'`)
- The full command set is in "3. WebApp Docker Build & Deploy" of [operations-runbook.md](operations-runbook.md)

### Prevention

1. Always use `--no-cache` when source code changes
2. Delete the `docker/nextjs/.next/` cache beforehand
3. After deployment, hard-reload the CloudFront URL in the browser (Ctrl+Shift+R)
4. Check the version of the running code in the Lambda logs (for example, EMF metric timestamps)

---

## 21. SID Filter Comma-Separated Format Issue (Fixed 2026-06-08)

When Bedrock Knowledge Base returns `allowed_group_sids` as one comma-separated string, the old `parseDocumentSIDs()` treated the whole string as a single SID and excluded every document.

### Symptoms

When searching with Permission-aware RAG, documents that have metadata are excluded as "access denied", and an empty answer is returned.

### Cause

When Bedrock Knowledge Base stores metadata, it may return `allowed_group_sids`, defined as an array in `.metadata.json`, as a single comma-separated string:

```json
// Format defined in .metadata.json:
{"metadataAttributes": {"allowed_group_sids": ["S-1-1-0", "S-1-5-21-xxx-512"]}}

// Format returned by the KB:
{"allowed_group_sids": "S-1-1-0,S-1-5-21-xxx-512"}
```

Before the fix, `parseDocumentSIDs()` could not parse this comma-separated format and treated the whole string as a single SID.

### Fix

The following fallback was added to `parseDocumentSIDs()` in `docker/nextjs/src/lib/rag-pipeline/sid-filter.ts`:

```typescript
// Support for the comma-separated format
if (raw.includes(',')) {
  return raw.split(',').map(s => s.trim().replace(/^"|"$/g, ''));
}
```

### Fix Commit

The fix is commit `578435b` (`fix: SID filter — support comma-separated allowed_group_sids format`).

### Tests

- A test case for the comma-separated format was added to `docker/nextjs/src/__tests__/rag-pipeline/sid-filter.test.ts`
- A formal schema definition and a normalization function were added to `lib/schemas/metadata-schema.ts`

### Lessons Learned

1. The format in which Bedrock KB stores metadata can differ from the definition in `.metadata.json`
2. Parse all formats exhaustively (array, comma-separated, JSON string, single value)
3. Cover the format variations with property-based tests

---

## 22. S3 Vectors Filterable Metadata 2048 Bytes Limit (Discovered 2026-06-08)

S3 Vectors limits the total filterable metadata on a chunk to 2048 bytes; documents over the limit fail to ingest while the job still ends as `COMPLETE`.

### Symptoms

The KB Ingestion Job reaches `COMPLETE`, but many documents are reported in `numberOfDocumentsFailed`. The ingestion is treated as successful, but some documents are not added to the index.

### Error Message

```
Encountered error: Invalid record for key '<chunk-id>': 
Filterable metadata must have at most 2048 bytes 
(Service: S3Vectors, Status Code: 400)
```

### Cause

Amazon S3 Vectors limits the total size of **filterable metadata** attached to each chunk to **2048 bytes**. The limit is exceeded in the following cases:

1. `allowed_group_sids` contains many long SIDs (for example, `S-1-5-21-1234567890-1234567890-1234567890-512`)
2. Multiple metadata fields such as `category`, `owner` and `classification` are attached at the same time
3. Metadata that Bedrock KB adds internally (such as `x-amz-bedrock-kb-chunk-id`) also counts toward the total

### Impact

- Affected documents do not appear in search results
- The permission filter may wrongly conclude that "there are no accessible documents"
- The ingestion job itself reaches `COMPLETE`, so the problem is easy to miss

### Solution

There are two fixes: reduce the metadata size (method A), or change `vectorStoreType` to `opensearch-serverless` (method B).

#### Option A: Reduce the Metadata Size

```json
// ❌ May exceed 2048 bytes (long SIDs × many)
{
  "metadataAttributes": {
    "allowed_group_sids": [
      "S-1-5-21-1234567890-1234567890-1234567890-512",
      "S-1-5-21-1234567890-1234567890-1234567890-1001",
      "S-1-5-21-1234567890-1234567890-1234567890-2200",
      "S-1-5-21-1234567890-1234567890-1234567890-8100",
      "S-1-1-0"
    ],
    "category": "healthcare",
    "owner": "medical-department-team-alpha",
    "classification": "confidential"
  }
}

// ✅ Limit to group SIDs only to keep the size down
{
  "metadataAttributes": {
    "allowed_group_sids": ["S-1-1-0", "S-1-5-21-xxx-512"],
    "category": "healthcare"
  }
}
```

#### Option B: Switch to OpenSearch Serverless

If the S3 Vectors limit is a problem, change `vectorStoreType` to `opensearch-serverless`. OpenSearch Serverless does not have this limit.

```bash
# Switch with a CDK context value
npx cdk deploy --all -c vectorStoreType=opensearch-serverless
```

> **Note**: Switching the vector store requires re-creating the KB. Existing data is re-ingested.

### Verification

```bash
# Check the failure reasons of the ingestion job
aws bedrock-agent get-ingestion-job \
  --knowledge-base-id $KB_ID \
  --data-source-id $DS_ID \
  --ingestion-job-id $JOB_ID \
  --region ap-northeast-1 \
  --query 'ingestionJob.failureReasons'

# Check the number of failures
aws bedrock-agent get-ingestion-job \
  --knowledge-base-id $KB_ID \
  --data-source-id $DS_ID \
  --ingestion-job-id $JOB_ID \
  --region ap-northeast-1 \
  --query 'ingestionJob.statistics.numberOfDocumentsFailed'
```

### Prevention

1. Calculate the total size of `.metadata.json` before running ingestion
2. Limit `allowed_group_sids` to 3-5 groups at most
3. Consider adding a size check to `validateMetadata()` in Metadata Schema Validation (`lib/schemas/metadata-schema.ts`)
4. Alert on `numberOfDocumentsFailed > 0` after ingestion

---

## 23. Bedrock Agent foundationModel and Inference Profile (Updated 2026-07-19)

`claude-3-haiku-20240307` became LEGACY and is blocked after 30 days without use, and some models have no on-demand support in ap-northeast-1.

### Symptoms

One of the following errors occurs when invoking an Agent:

```
# Pattern A: using claude-3-haiku (LEGACY)
Access denied. This Model is marked by provider as Legacy and you have not been
actively using the model in the last 30 days.

# Pattern B: using a base model ID (on-demand not supported)
Invocation of model ID anthropic.claude-haiku-4-5-20251001-v1:0 with on-demand
throughput isn't supported.

# Pattern C: using an inference profile ID in CFn
Access denied for operation 'AWS::Bedrock::Agent'.

# Pattern D: using an inference profile ID via the API + insufficient IAM permissions
Access denied while trying to create/update an agent using InferenceProfile
jp.anthropic.claude-haiku-4-5-20251001-v1:0
```

### Quick Diagnostic Flow

```
1. Check the error message
   ├─ "marked by provider as Legacy" → Pattern A → Step 2a
   ├─ "on-demand throughput isn't supported" → Pattern B → Step 2b
   ├─ "Access denied for operation 'AWS::Bedrock::Agent'" → Pattern C → Step 2c
   └─ "using InferenceProfile" → Pattern D → Step 2d

2a. Fix for Pattern A:
    → Update the Agent's foundationModel to an inference profile (see Step 2 below)

2b. Fix for Pattern B:
    → Check available IDs with aws bedrock list-inference-profiles --region ap-northeast-1
    → Use an ID with the jp.anthropic.* prefix

2c. Fix for Pattern C:
    → Create the Agent in CFn with an on-demand model (amazon.nova-lite-v1:0)
    → After deployment, update it to an inference profile via the API (see the two-step pattern below)

2d. Fix for Pattern D:
    → Add 'arn:aws:bedrock:*:*:inference-profile/*' to the Agent IAM role
    → Wait for IAM propagation (~15 seconds) and retry
```

### Causes and Solutions (Verified 2026-07-19)

| Pattern | Cause | Solution |
|---------|-------|----------|
| A | `claude-3-haiku-20240307` became LEGACY and is blocked after 30 days of non-use | Migrate to an Inference Profile (cannot be restored) |
| B | On-demand is not supported in ap-northeast-1 | Use a JP Inference Profile |
| C | **CFn `AWS::Bedrock::Agent` does not accept inference profile IDs** | Create with an on-demand model, then update via the API (procedure below) |
| D | The Agent IAM role has no `inference-profile/*` resource | Add the ARN to the IAM policy |

**Correct two-step pattern (confirmed 2026-07):**

```typescript
// Step 1: CDK/CFn — create the Agent with an on-demand model (CFn constraint)
const singleAgentModel = 'amazon.nova-lite-v1:0';  // ON_DEMAND, ACTIVE

// IAM role: include inference-profile/* (for update_agent in Step 2)
resources: [
  `arn:aws:bedrock:${cdk.Aws.REGION}::foundation-model/*`,
  'arn:aws:bedrock:*:*:inference-profile/*',
],
```

```python
# Step 2: post-deploy — update to an inference profile via the API
import boto3
client = boto3.client('bedrock-agent', region_name='ap-northeast-1')
client.update_agent(
    agentId='AGENT_ID',
    agentName='...',
    foundationModel='jp.anthropic.claude-haiku-4-5-20251001-v1:0',
    instruction='...',
    agentResourceRoleArn='...',
)
client.prepare_agent(agentId='AGENT_ID')
# Update the alias routing to the latest version
client.update_agent_alias(
    agentId='AGENT_ID', agentAliasId='ALIAS_ID',
    agentAliasName='updated', routingConfiguration=[]
)
```

### Agent Alias Version Update

After changing `foundationModel`, responses do not reflect the change if the Alias still points to an old version:

```python
# An empty routingConfiguration automatically creates and references the latest DRAFT version
client.update_agent_alias(
    agentId='AGENT_ID',
    agentAliasId='ALIAS_ID',
    agentAliasName='updated-alias',
    routingConfiguration=[]  # Automatically creates the latest version
)
```

### Inference Profiles Available in ap-northeast-1 (as of 2026-07)

```
jp.anthropic.claude-haiku-4-5-20251001-v1:0    # Haiku 4.5 (recommended: for Agents)
jp.anthropic.claude-sonnet-4-5-20250929-v1:0   # Sonnet 4.5
apac.anthropic.claude-sonnet-4-20250514-v1:0   # Sonnet 4
jp.anthropic.claude-sonnet-4-6                  # Sonnet 4.6 (recommended: for Smart Routing)
jp.anthropic.claude-opus-4-8                    # Opus 4.8 (recommended: for full-context)
```

### On-Demand Models Usable for Agent Creation in CFn (ap-northeast-1)

```
amazon.nova-lite-v1:0       # Recommended: lightweight, fast, for Agent creation
amazon.nova-2-sonic-v1:0    # Voice support
mistral.mistral-large-3-675b-instruct  # High accuracy
```

> **Important**: From 2026-07, all ACTIVE Anthropic models support `INFERENCE_PROFILE` only.
> Anthropic models cannot be used with CFn `AWS::Bedrock::Agent` (on-demand not supported).
> Create the Agent with an on-demand non-Anthropic model, then update it to an Anthropic inference profile via the API.

---

## 24. Agent Alias Routing Update (Workaround Without create_agent_version)

After you update an Agent's `foundationModel` through the API, invoking it through the Alias still runs the old model.

### Symptoms

After updating an Agent's `foundationModel` via the API, invoking it through the Alias still runs the old model. The `create_agent_version` API is not available in boto3/AWS CLI.

### Cause

An Agent Alias references a specific version number (for example, v1). Even after the DRAFT model is updated, the Alias routing keeps pointing to the existing version.

### Solution

Passing an **empty `routingConfiguration`** to `update_agent_alias` makes Bedrock automatically create a new version from DRAFT and attach it to the Alias:

```python
import boto3

client = boto3.client('bedrock-agent', region_name='ap-northeast-1')

# Step 1: Update the Agent's foundationModel
agent = client.get_agent(agentId='AGENT_ID')['agent']
client.update_agent(
    agentId='AGENT_ID',
    agentName=agent['agentName'],
    foundationModel='anthropic.claude-3-haiku-20240307-v1:0',  # new model
    instruction=agent['instruction'],
    agentResourceRoleArn=agent['agentResourceRoleArn'],
    # For a Supervisor: keep agentCollaboration='SUPERVISOR_ROUTER'
)
client.prepare_agent(agentId='AGENT_ID')

# Step 2: Empty the Alias routing (automatic version creation)
alias = client.get_agent_alias(agentId='AGENT_ID', agentAliasId='ALIAS_ID')
client.update_agent_alias(
    agentId='AGENT_ID',
    agentAliasId='ALIAS_ID',
    agentAliasName=alias['agentAlias']['agentAliasName'],
    routingConfiguration=[]  # empty → Bedrock creates a new version from DRAFT
)

# Verify: the new version is reflected in the routing
import time
time.sleep(10)
updated = client.get_agent_alias(agentId='AGENT_ID', agentAliasId='ALIAS_ID')
print(updated['agentAlias']['routingConfiguration'])
# → [{'agentVersion': '2'}] (new version number)
```

### Notes

- `routingConfiguration=['DRAFT']` is rejected (DRAFT cannot be set on an Alias)
- An empty list `[]` is accepted and the latest version is created automatically
- For Multi-Agent, the Alias of each Collaborator must be updated in the same way
- An Alias of a Collaborator that is in use (associated with a Supervisor) cannot be deleted (ConflictException)

---

## 25. CDK synth Uses Stale Compiled Output

When `cdk synth` prints old values after you edit a `.ts` file, it is using stale compiled output.

### Symptoms

After editing a `.ts` file and running `cdk synth`, the template still contains old values.

### Cause

CDK runs TypeScript directly with `ts-node`, but it may prefer an existing `.js` file. If a `.js` file compiled earlier with `npx tsc` remains in a stale state, `cdk synth` loads it.

### Solution

```bash
# Recompile TypeScript, then synth
npx tsc && rm -rf cdk.out && npx cdk synth --quiet

# Verify: the template reflects the correct values
grep "FoundationModel" cdk.out/<stack-name>.template.json | sort -u
```

### Prevention

- Always run `npx tsc` before `cdk synth`
- In CI/CD pipelines, run `npx tsc && npx cdk synth` as a pair
- Compare the timestamps of the `.js` and `.ts` files
- Check the `outDir` setting in `tsconfig.json`: if it is not set, `.js` files are generated in the same directory as the `.ts` files. If `"outDir": "./dist"` is set, check under `dist/`. This project does not set `outDir` (because CDK runs through `ts-node`), but running `npx tsc` may leave `.js` files directly under the root

---

## 26. S3 Access Points Creation Fails (FAILED) on an AD-joined SVM (Verified 2026-07-19)

On an AD-joined SVM, the Lifecycle of a newly created S3 Access Point changes from `CREATING` to `FAILED`.

### Symptoms

After running `create-and-attach-s3-access-point`, the S3 Access Points Lifecycle moves from `CREATING` to `FAILED`. It fails for both WINDOWS users and UNIX users.

### Cause

On an AD-joined SVM, Amazon FSx for NetApp ONTAP (FSx for ONTAP) attempts to connect to the AD DC when creating S3 Access Points. If the AD DC is unreachable (deleted, IP changed, blocked by a security group, and so on), the creation of the S3 Access Points itself fails.

**How to tell:**

```bash
# Check the AD configuration of the SVM
aws fsx describe-storage-virtual-machines \
  --storage-virtual-machine-ids svm-XXXX \
  --query 'StorageVirtualMachines[0].ActiveDirectoryConfiguration' \
  --region ap-northeast-1

# If an AD DC IP is returned, check whether that IP is reachable
# Check that TCP 53/88/389/445/636 are open in the security group
```

### Solution

| Situation | Action |
|-----------|--------|
| The AD DC exists and is reachable | Create the S3 Access Points with a WINDOWS user (no domain prefix: `Admin`) |
| The AD DC is unreachable (deleted/rebuilt) | Use another SVM that is not joined to AD, or force-delete CIFS from the SVM to leave AD (procedure: see the "CIFS Force-Delete and AD Re-Join" section of [operations-runbook.md](operations-runbook.md)) |
| You want to test in a new environment | Deploy with CDK without setting `adPassword` → an SVM without AD is created → create the S3 Access Points with a UNIX user |

### Relation to the Deployment Guide

When specifying `existingSvmId` in `cdk.context.json`, check the AD join state of the SVM beforehand:

```bash
# Check the AD join state
aws fsx describe-storage-virtual-machines \
  --storage-virtual-machine-ids svm-XXXX \
  --query 'StorageVirtualMachines[0].ActiveDirectoryConfiguration.SelfManagedActiveDirectoryConfiguration.DomainName' \
  --output text --region ap-northeast-1
# "None" → not joined to AD → a UNIX user is fine
# A domain name is returned → joined to AD → check AD DC reachability
```

### CDK context Parameters

| SVM state | Recommended `s3apUserType` | Recommended `s3apUserName` |
|-----------|---------------------------|---------------------------|
| Not joined to AD | `UNIX` (default) | `root` (default) |
| Joined to AD + DC reachable | `WINDOWS` | `Admin` (no domain prefix) |
| Joined to AD + DC unreachable | — | Use another SVM or leave AD |

---

## 27. Deployment Stops on cdk-nag AwsSolutions Errors (Finding of 2026-07-19)

When `npx cdk deploy --all` stops with `Found errors`, CloudFormation does not create a changeset.

### Symptoms

`npx cdk deploy --all` stops with `Found errors`, and no CloudFormation changeset is created.

```
[Error at /...-AI/AgentRole/Resource] AwsSolutions-IAM5[Resource::arn:aws:bedrock:*:*:inference-profile/*]:
The IAM entity contains wildcard permissions...
Found errors
```

### Cause

`AwsSolutionsChecks` of `cdk-nag` is enabled, and an IAM wildcard is used without a NagSuppression, so synth fails.

### Solution

**Recommended for production**: add a NagSuppression to each resource:

```typescript
import { NagSuppressions } from 'cdk-nag';

NagSuppressions.addResourceSuppressions(agentRole, [
  {
    id: 'AwsSolutions-IAM5',
    reason: 'Agent needs access to all inference profiles for model invocation',
    appliesTo: ['Resource::arn:aws:bedrock:*:*:inference-profile/*'],
  },
], true);
```

**Temporary workaround**: disable cdk-nag in `bin/demo-app.ts` (for testing and PoC purposes only):

```typescript
// Aspects.of(app).add(new AwsSolutionsChecks({ verbose: true }));
```

> **Note**: In production, keep cdk-nag enabled and state the reason in each NagSuppression.
