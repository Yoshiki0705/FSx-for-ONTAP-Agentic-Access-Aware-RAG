# Runbook de operaciones

**🌐 Idioma:** [日本語](../operations-runbook.md) | [English](../en/operations-runbook.md) | **Español**

**Creación**: 2026-06-08  
**Estado**: Operativo  
**Audiencia**: Personal de operaciones, Desarrolladores, Partners

---

## Descripción general

Runbook que consolida los procedimientos de operación diaria, verificación y resolución de problemas del sistema Permission-aware RAG. El conocimiento adquirido durante la verificación del despliegue se sistematiza en procedimientos reproducibles.

---

## 1. Verificación de la versión de ONTAP

### Contexto

Los S3 Access Points requieren ONTAP 9.17.1 o superior. La API AWS de FSx for ONTAP (`describe-file-systems`) no devuelve información de versión, lo que requiere acceso directo a la API REST de ONTAP.

### Requisitos previos

- IP del Management endpoint de FSx (ej.: `10.0.3.72`)
- Contraseña de `fsxadmin` (almacenada en Secrets Manager)
- Instancia habilitada para SSM en el mismo VPC (el Management endpoint solo es accesible por IP privada)

### Procedimiento

```bash
# Step 1: Retrieve fsxadmin password from Secrets Manager
FSX_PASS=$(aws secretsmanager get-secret-value \
  --secret-id fsx-ontap-fsxadmin-credentials \
  --region ap-northeast-1 \
  --query SecretString --output text \
  | python3 -c "import sys,json;print(json.load(sys.stdin)['password'])")

# Step 2: Access ONTAP REST API from instance in same VPC
#   The management endpoint has a private IP, so it is reachable only from inside the VPC
INSTANCE_ID="<SSM-enabled-instance-id>"
MGMT_IP="10.0.3.72"

CMD_ID=$(aws ssm send-command \
  --instance-ids $INSTANCE_ID \
  --document-name "AWS-RunShellScript" \
  --parameters "commands=[\"curl -sk -u 'fsxadmin:${FSX_PASS}' 'https://${MGMT_IP}/api/cluster?fields=version'\"]" \
  --region ap-northeast-1 \
  --query 'Command.CommandId' --output text)

# Step 3: Get results (wait 5-10 seconds)
sleep 5
aws ssm get-command-invocation \
  --command-id $CMD_ID \
  --instance-id $INSTANCE_ID \
  --region ap-northeast-1 \
  --query 'StandardOutputContent' --output text | python3 -m json.tool
```

### Salida esperada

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

### Identificación de instancias con SSM

```bash
# List SSM Online instances in the VPC
aws ssm describe-instance-information \
  --region ap-northeast-1 \
  --query 'InstanceInformationList[?PingStatus==`Online`].{Id:InstanceId,Name:ComputerName}'

# List instances in the same subnet as FSx
aws ec2 describe-instances \
  --region ap-northeast-1 \
  --filters "Name=subnet-id,Values=<FSx-subnet-id>" "Name=instance-state-name,Values=running" \
  --query 'Reservations[].Instances[].InstanceId'
```

### Notas

- El Security Group del Management endpoint debe permitir tráfico entrante HTTPS (443)
- El rol IAM de la instancia SSM NO necesita `secretsmanager:GetSecretValue` (la contraseña se obtiene localmente y se incorpora en el comando SSM)
- `curl -sk`: `-s` (silencioso), `-k` (aceptar certificado autofirmado)

---

## 2. Ingesta de datos de demostración Industry-Packs

### Contexto

21 industrias × 5 documentos = 105 documentos + 105 archivos de metadatos para la demostración de Permission-aware RAG multisectorial.

### Requisitos previos

- El S3 Access Point está en estado AVAILABLE
- La Bedrock KB y el DataSource ya están creados

### Procedimiento

```bash
S3AP_ALIAS="<S3 AP Alias>"
KB_ID="<Knowledge Base ID>"
DS_ID="<DataSource ID>"

# Step 1: Upload industry-packs via S3 AP
aws s3 sync demo-data/industry-packs/ \
  "s3://${S3AP_ALIAS}/industry-packs/" \
  --region ap-northeast-1 \
  --exclude "README.md" --exclude "DISCLAIMER.md"

# Step 2: Verify upload
aws s3 ls "s3://${S3AP_ALIAS}/industry-packs/" --recursive --region ap-northeast-1 | wc -l
# Expected: 210 files

# Step 3: Trigger KB sync (ingestion)
JOB_ID=$(aws bedrock-agent start-ingestion-job \
  --knowledge-base-id $KB_ID \
  --data-source-id $DS_ID \
  --region ap-northeast-1 \
  --query 'ingestionJob.ingestionJobId' --output text)

echo "Ingestion Job: $JOB_ID"

# Step 4: Wait for completion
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

# Step 5: Check statistics
aws bedrock-agent get-ingestion-job \
  --knowledge-base-id $KB_ID \
  --data-source-id $DS_ID \
  --ingestion-job-id $JOB_ID \
  --region ap-northeast-1 \
  --query 'ingestionJob.statistics'
```

### Consultas de verificación

```bash
# Search test by industry (query: "clinical guidelines for diabetes")
aws bedrock-agent-runtime retrieve \
  --knowledge-base-id $KB_ID \
  --region ap-northeast-1 \
  --retrieval-query '{"text":"clinical guidelines for diabetes"}' \
  --retrieval-configuration '{"vectorSearchConfiguration":{"numberOfResults":3}}' \
  --query 'retrievalResults[].metadata.allowed_group_sids'
```

### Mapeo de SID por industria

Para los SID de cada industria, consulte la lista de SID del [README de los paquetes de demostración por industria](../../demo-data/industry-packs/README.md) (21 industrias). `python3 scripts/check-industry-packs.py` comprueba que los SID de los metadatos figuran en esa lista. Para crear además usuarios de demostración por departamento, use `demo-data/scripts/load-industry-pack.sh`.

---

## 3. Build y despliegue Docker de la WebApp

### Contexto

Tras cambiar el código fuente, ocurrió con frecuencia que la caché de capas de Docker reutilizaba el código antiguo. **Al cambiar el código fuente, añada siempre `--no-cache`.**

### Procedimiento

```bash
ECR_REGISTRY="123456789012.dkr.ecr.ap-northeast-1.amazonaws.com"
ECR_REPO="permission-aware-rag-webapp"
LAMBDA_FUNCTION="v4-test-demo-webapp"

# 1. Autenticación en ECR
aws ecr get-login-password --region ap-northeast-1 \
  | docker login --username AWS --password-stdin $ECR_REGISTRY

# 2. Build (--no-cache garantiza que se reflejen los cambios de código)
docker buildx build --platform linux/amd64 \
  --provenance=false --sbom=false --output type=docker \
  --no-cache \
  -t ${ECR_REGISTRY}/${ECR_REPO}:latest \
  -f docker/nextjs/Dockerfile docker/nextjs

# 3. Push
docker push ${ECR_REGISTRY}/${ECR_REPO}:latest

# 4. Anotar el digest (para seguimiento del despliegue)
aws ecr describe-images --repository-name $ECR_REPO \
  --image-ids imageTag=latest --region ap-northeast-1 \
  --query 'imageDetails[0].imageDigest' --output text

# 5. Actualizar la función Lambda
aws lambda update-function-code \
  --function-name $LAMBDA_FUNCTION \
  --image-uri ${ECR_REGISTRY}/${ECR_REPO}:latest \
  --region ap-northeast-1

# 6. Esperar a que termine la actualización
aws lambda wait function-updated --function-name $LAMBDA_FUNCTION --region ap-northeast-1

# 7. Invalidar la caché de CloudFront
aws cloudfront create-invalidation \
  --distribution-id E5KCQ177G2665 \
  --paths "/*"
```

### Resolución de problemas: cambios no reflejados

| Causa | Verificación | Solución |
|-------|-------------|----------|
| Caché de capas Docker | Marca de tiempo en `docker images` | Reconstruir con `--no-cache` |
| Tag `latest` en ECR obsoleto | Digest en `aws ecr describe-images` | Usar tags explícitos |
| Lambda aún actualizándose | `get-function` LastUpdateStatus | `wait function-updated` |
| Caché de CloudFront | Pestaña de red en DevTools | `create-invalidation` |
| Caché `.next` | Existencia de `docker/nextjs/.next/` | `rm -rf docker/nextjs/.next` y reconstruir |

---

## 4. Depuración del filtro de permisos

### Contexto

Hubo un error por el que el filtro de SID no admitía el formato separado por comas y no se devolvían documentos al usuario (corregido en el commit `578435b`).

### Pasos de verificación

```bash
# Check user SIDs in DynamoDB
aws dynamodb get-item \
  --table-name "<user-access-table>" \
  --key '{"userId":{"S":"admin@example.com"}}' \
  --region ap-northeast-1 \
  --query 'Item.{userId:userId.S,userSID:userSID.S,groupSIDs:groupSIDs.L[*].S}'

# Retrieve document metadata from KB
aws bedrock-agent-runtime retrieve \
  --knowledge-base-id $KB_ID \
  --region ap-northeast-1 \
  --retrieval-query '{"text":"test query"}' \
  --retrieval-configuration '{"vectorSearchConfiguration":{"numberOfResults":5}}' \
  --query 'retrievalResults[].metadata.allowed_group_sids'

# Step 3: Check the SID match
# Check manually whether the user's groupSIDs and the document's allowed_group_sids intersect
```

### Variaciones del formato de metadatos

El formato de metadatos que devuelve la KB es uno de los siguientes:

| Formato | Ejemplo | Método de análisis |
|---------|---------|-------------------|
| Array | `["S-1-1-0", "S-1-5-21-xxx-512"]` | Usar directamente |
| Cadena separada por comas | `"S-1-1-0,S-1-5-21-xxx-512"` | `.split(',')` |
| Cadena JSON | `"[\"S-1-1-0\"]"` | `JSON.parse()` |
| Valor único | `"S-1-1-0"` | `[value]` |

### Comprobación del filtro de permisos en los registros de Lambda

```bash
aws logs filter-log-events \
  --log-group-name "/aws/lambda/<webapp-function>" \
  --filter-pattern '"permission" "filter"' \
  --start-time $(date -u -d '10 minutes ago' +%s000) \
  --region ap-northeast-1 \
  --query 'events[].message'
```

---

## 5. Verificación del funcionamiento del Prompt Caching

### Requisitos previos

- **Solo modelos Anthropic Claude** (Nova, OpenAI no soportados)
- Claude Sonnet 4.6 u Opus 4.8 seleccionado en la UI
- TTL del Prompt Cache de Bedrock: 5 minutos (ephemeral)

### Procedimiento de verificación

```bash
# 1. Select a Claude model in the chat UI
# 2. Send a question
# 3. Send a second question within 5 minutes
# 4. Check CloudWatch Logs for cache hits

aws logs filter-log-events \
  --log-group-name "/aws/lambda/<webapp-function>" \
  --filter-pattern '"Cache hit"' \
  --start-time $(date -u -d '10 minutes ago' +%s000) \
  --region ap-northeast-1

# Expected log:
# [Converse] Cache hit: 550/1200 input tokens cached (46%)
```

### Si la caché no funciona

| Causa | Verificación |
|-------|-------------|
| Usando modelo Nova / OpenAI | Verificar `modelId` en la respuesta |
| Prompt del sistema < 2048 caracteres | Verificar tamaño de `prompt-templates.ts` |
| Intervalo entre consultas > 5 min | Verificar marcas de tiempo en CloudWatch |
| Sesión de usuario diferente | Prompt Cache es por usuario × modelo |

---

## 6. Activación manual y verificación de KB Auto-Sync

### Ejecución manual

```bash
aws lambda invoke \
  --function-name perm-rag-demo-demo-kb-auto-sync \
  --payload '{}' \
  --cli-binary-format raw-in-base64-out \
  /tmp/kb-sync-response.json \
  --region ap-northeast-1

cat /tmp/kb-sync-response.json | python3 -m json.tool
```

### Respuesta normal esperada

```json
{
  "statusCode": 200,
  "scannedFiles": 91,
  "changedFiles": 0,
  "ingestionJobId": null,
  "durationMs": 2340
}
```

### Comprobación del estado de los Ingestion Jobs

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

## 7. Lista de verificación completa del despliegue

Lista de elementos de verificación que se ejecutan tras el despliegue.

```bash
# === Basic Operation ===
# [ ] CDK deploy all stacks success
npx cdk deploy --all --require-approval never

# [ ] Lambda update confirmed
aws lambda get-function --function-name v4-test-demo-webapp --region ap-northeast-1 \
  --query 'Configuration.{State:State,LastModified:LastModified}'

# [ ] CloudFront health check
curl -sI https://d2o9tj1d67benl.cloudfront.net | head -5

# === Permission-Aware RAG ===
# [ ] KB Retrieve (admin SID — full access)
# [ ] KB Retrieve (regular user SID — restricted)
# [ ] Fail-Closed (no metadata → access denied)

# === Model & Routing ===
# [ ] Default model (Nova 2 Lite) response
# [ ] Claude model Prompt Caching
# [ ] Smart Routing Auto Mode

# === UI/UX ===
# [ ] Sign-in page
# [ ] Chat input & response
# [ ] Citation display
# [ ] Permission badge
# [ ] Model indicator

# === Audit & Security ===
# [ ] CloudWatch Logs output
# [ ] DynamoDB user access table
# [ ] EMF metrics (RAG/TokenUsage, SmartRouting)
```

---

## 8. Plantilla de información del entorno

Parámetros principales del entorno desplegado. Se obtienen de `cdk.context.json` (gitignored) y de los Stack Outputs.

```bash
# === Current verification environment (v4-test-demo) ===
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

## Documentos relacionados

- [Deployment Troubleshooting](../deployment-troubleshooting.md) — Soluciones por tipo de error
- [Production Readiness Checklist](../production-readiness-checklist.md) — Requisitos previos a producción
- [Cost Estimation Worksheet](../cost-estimation-worksheet.md) — Estimaciones de costos mensuales
- [metadata-json-schema](../metadata-json-schema.md) — Especificación formal de .metadata.json

---

## 9. Procedimiento de actualización del modelo del modo Agent

### Contexto

El `foundationModel` de un Bedrock Agent solo admite modelos disponibles bajo demanda. En ap-northeast-1, Claude Haiku 4.5 no está disponible bajo demanda, por lo que se usa Claude 3 Haiku.

### Actualización masiva del modelo de todos los Agent

```python
import boto3, time
client = boto3.client('bedrock-agent', region_name='ap-northeast-1')

# Agent IDs (obtained from Stack Outputs)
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
    # For a Supervisor, keep agentCollaboration
    collab = agent.get('agentCollaboration')
    if collab and collab != 'DISABLED':
        params['agentCollaboration'] = collab
    
    client.update_agent(**params)
    client.prepare_agent(agentId=aid)
    print(f'Updated: {aid} → {TARGET_MODEL}')

time.sleep(15)
```

### Actualización del enrutamiento del Alias (solución alternativa con routingConfiguration vacío)

```python
# After updating the Agent, point the Alias at the latest version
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
        routingConfiguration=[]  # empty → a new version is created automatically
    )
    print(f'Alias {alias_id}: routing cleared (new version auto-created)')
```

### Verificación

```python
from botocore.config import Config
rt_client = boto3.client('bedrock-agent-runtime', region_name='ap-northeast-1',
    config=Config(retries={'max_attempts':3,'mode':'adaptive'}, read_timeout=120))

response = rt_client.invoke_agent(
    agentId='<agent-id>',
    agentAliasId='TSTALIASID',  # direct test against DRAFT
    sessionId='test-001',
    inputText='Hello'
)
for event in response['completion']:
    if 'chunk' in event:
        print(event['chunk'].get('bytes', b'').decode('utf-8'))
```

---

## 10. Gestión de las Topic Policy de Guardrails

### Configuración actual

| Nombre de la política | Tipo | Finalidad |
|-----------|------|------|
| SystemInternals | DENY | Evita revelar información interna del filtro de SID, de la base de datos de vectores y del mecanismo de permisos |
| PermissionBypass | DENY | Bloquea los intentos de eludir el control de acceso |
| CredentialTheft | DENY | Bloquea la extracción de contraseñas, claves de API y secretos |

### Verificación de la Topic Policy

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

## 11. Actualización de las claves de token de la aplicación web

La sesión (JWT) y el token CSRF de la aplicación web se firman con los valores de los secretos de Secrets Manager `${PREFIX}-webapp-jwt-key` y `${PREFIX}-webapp-csrf-key`, que crea el stack WebApp. Los valores se generan en cada despliegue y llegan a las variables de entorno de la Lambda mediante referencias dinámicas de CloudFormation. En un entorno de producción sin claves configuradas, la aplicación web no emite ni valida tokens.

Al actualizar las claves, todas las sesiones existentes dejan de ser válidas y los usuarios deben iniciar sesión de nuevo.

```bash
# 1. Generar y escribir nuevos valores (uno para JWT y otro para CSRF)
aws secretsmanager put-secret-value --secret-id ${PREFIX}-webapp-jwt-key \
  --secret-string "$(aws secretsmanager get-random-password --password-length 64 --exclude-punctuation --query RandomPassword --output text)"
aws secretsmanager put-secret-value --secret-id ${PREFIX}-webapp-csrf-key \
  --secret-string "$(aws secretsmanager get-random-password --password-length 64 --exclude-punctuation --query RandomPassword --output text)"

# 2. Volver a desplegar el stack WebApp con un valor de tokenKeysEpoch distinto del anterior.
#    CloudFormation solo relee las referencias dinámicas cuando cambia la función, así que se cambia el valor para forzar su actualización.
npx cdk deploy perm-rag-demo-demo-WebApp --require-approval never -c tokenKeysEpoch=$(date -u +%Y%m%d%H%M)
```
