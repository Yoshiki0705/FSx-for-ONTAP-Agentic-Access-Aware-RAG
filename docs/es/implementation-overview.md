# Sistema RAG con Permisos — Descripción General de la Implementación
**🌐 Language:** [日本語](../implementation-overview.md) | [English](../en/implementation-overview.md) | [한국어](../ko/implementation-overview.md) | [简体中文](../zh-CN/implementation-overview.md) | [繁體中文](../zh-TW/implementation-overview.md) | [Français](../fr/implementation-overview.md) | [Deutsch](../de/implementation-overview.md) | **Español**
**Fecha de creación**: 2026-03-25 (actualizado en v4.2.0: 2026-05-28)  
**Versión**: 4.2.0
---
## Descripción general
Este sistema es un chatbot RAG (Retrieval-Augmented Generation) que combina Amazon FSx for NetApp ONTAP con Amazon Bedrock y filtra los resultados según los permisos de acceso a los archivos (SID). Gestiona la información de ACL NTFS de cada usuario como metadatos y filtra los resultados de búsqueda en tiempo real, lo que permite buscar documentos de forma segura y generar respuestas con IA.
Toda la infraestructura está definida con AWS CDK (TypeScript) y puede desplegarse de una vez con `npx cdk deploy --all`.
---
## 1. Aplicación Chatbot: Next.js RAG Chatbot en AWS Lambda
### Detalles de implementación
El chatbot RAG está implementado con Next.js 15 (App Router) y se ejecuta sin servidores a través de AWS Lambda Web Adapter.
### Arquitectura
```
Browser → CloudFront → Lambda Function URL → Lambda Web Adapter → Next.js (standalone)
```
### Pila tecnológica
| Capa | Tecnología |
|---------|------|
| Framework | Next.js 15 (App Router, standalone output) |
| UI | React 18 + Tailwind CSS |
| Autenticación | Amazon Cognito (JWT) |
| IA/RAG | Amazon Bedrock Knowledge Base Retrieve API + Converse API |
| Entorno de ejecución | Lambda Web Adapter (Rust) + contenedor Docker |
| CDN | Amazon CloudFront |
### Funciones principales
- **Búsqueda RAG**: busca vectores a través de Bedrock Knowledge Base y genera respuestas que hacen referencia a los documentos relacionados
- **Filtrado por SID**: filtra los resultados de búsqueda según la información de SID del usuario (detalle en la sección 7)
- **Cambio entre modo KB y modo Agent**: un interruptor en el encabezado alterna entre el modo KB (búsqueda de documentos) y el modo Agent (razonamiento de varios pasos)
- **UI orientada a tareas basada en tarjetas**: antes de iniciar el chat, el modo KB muestra en una cuadrícula tarjetas por finalidad (búsqueda de documentos, creación de resúmenes, creación de preguntas de estudio, etc.) y el modo Agent muestra tarjetas de flujo de trabajo (análisis financiero, gestión de proyectos, etc.). Admite favoritos y filtrado por categoría
- **Modo Agent (AgentCore Runtime)**: los Strands Agents sobre Amazon Bedrock AgentCore Runtime consultan los documentos solo con la herramienta de búsqueda con permisos a través de AgentCore Gateway, y realizan razonamiento de varios pasos con filtrado por SID (detalle en la sección 8)
- **Compatibilidad multilingüe**: 8 idiomas (japonés, inglés, coreano, chino simplificado y tradicional, francés, alemán y español)
- **Visualización de citas**: muestra la información de origen de los documentos en que se basa la respuesta
- **Autenticación con Cognito**: inicio y cierre de sesión, gestión de sesiones
### Stack de CDK
`DemoWebAppStack` (`lib/stacks/demo/demo-webapp-stack.ts`) crea lo siguiente:
- Lambda DockerImageFunction (imagen de ECR, memoria de 1024 MB, tiempo de espera de 30 segundos)
- Lambda Function URL (autenticación IAM)
- CloudFront Distribution (OAC + restricción geográfica + integración con WAF)
- Bucket de S3 para los registros de acceso de CloudFront
---
## 2. AWS WAF: Protección por IP e información geográfica
### Detalles de implementación
Se despliega en `us-east-1` un WebACL de WAFv2 para CloudFront, que protege la aplicación con varias reglas de seguridad.
### Configuración de reglas de WAF (por prioridad)
| Prioridad | Nombre de la regla | Tipo | Descripción |
|--------|---------|------|------|
| 100 | RateLimit | Personalizada | Bloquea a partir de 3000 solicitudes en 5 minutos por IP |
| 200 | AWSIPReputationList | Administrada por AWS | Bloquea IP maliciosas, como orígenes de botnets y DDoS |
| 300 | AWSCommonRuleSet | Administrada por AWS | Conforme a OWASP Top 10 (XSS, LFI, RFI, etc.). Se excluyen algunas reglas por compatibilidad con RAG |
| 400 | AWSKnownBadInputs | Administrada por AWS | Bloquea solicitudes que explotan vulnerabilidades conocidas, como Log4j |
| 500 | AWSSQLiRuleSet | Administrada por AWS | Detecta y bloquea patrones de ataque de inyección SQL |
| 600 | IPAllowList | Personalizada (opcional) | Solo se activa si se define `allowedIps`. Bloquea las IP que no están en la lista |
### Restricción geográfica
Se aplica una restricción geográfica de acceso en CloudFront (valor predeterminado: solo Japón).
### Stack de CDK
`DemoWafStack` (`lib/stacks/demo/demo-waf-stack.ts`) crea lo siguiente:
- WAFv2 WebACL (ámbito CLOUDFRONT, `us-east-1`)
- Conjunto de IP (cuando se define `allowedIps`)
### Configuración
Se controla con `cdk.context.json`:
```json
{
  "allowedIps": ["203.0.113.0/24"],
  "allowedCountries": ["JP", "US"]
}
```
---
## 3. Autenticación IAM: Lambda Function URL IAM Auth + CloudFront OAC
> Para la selección del modo de autenticación (correo/contraseña, AD Federation, OIDC/LDAP Federation), el registro automático de SID/UID/GID de los usuarios y la configuración de la integración con AD/OIDC/LDAP, consulte la [Guía de autenticación y gestión de usuarios](auth-and-user-management.md).
### Detalles de implementación
Lambda Function URL usa autenticación IAM (`AWS_IAM`), y CloudFront Origin Access Control (OAC) controla el acceso al origen mediante firma SigV4.
### Flujo de autenticación
```
Browser
  |
  v
CloudFront (OAC: auto SigV4 signing)
  |
  v
Lambda Function URL (AuthType: AWS_IAM)
  | -> Validate SigV4 signature
  | -> Allow only requests from CloudFront
  v
Next.js Application
  |
  v
Cognito JWT Validation (Application-level auth)
```
### Capas de seguridad
| Capa | Tecnología | Finalidad |
|---------|------|------|
| L1: Red | Restricción geográfica de CloudFront | Restricción geográfica de acceso |
| L2: WAF | AWS WAF | Detección y bloqueo de patrones de ataque |
| L3: Autenticación de origen | OAC (SigV4) | Impide el acceso directo desde fuera de CloudFront |
| L4: Autenticación de API | Lambda Function URL IAM Auth | Control de acceso mediante autenticación IAM |
| L5: Autenticación de usuario | Cognito JWT / SAML / OIDC | Autenticación y autorización a nivel de usuario |
| L6: Autorización de datos | Filtrado por SID / UID+GID | Control de acceso a nivel de documento |
### Modos de autenticación
El sistema ofrece tres modos de autenticación, que se activan automáticamente según la configuración.
| Modo | Condición de activación | Creación de usuarios | Asignación de permisos |
|--------|----------|------------|-------------|
| Correo/contraseña | Predeterminado | Los crea manualmente un administrador | Registro manual de SID |
| SAML AD Federation | `enableAdFederation=true` | Automática en el primer inicio de sesión | AD Sync Lambda (obtención automática de SID) |
| OIDC/LDAP Federation | Se especifica `oidcProviderConfig` | Automática en el primer inicio de sesión | Identity Sync Lambda (obtención automática de SID/UID/GID) |
Los modos AD Federation y OIDC/LDAP Federation ofrecen «aprovisionamiento de usuarios sin intervención» (zero-touch), y los permisos existentes del servidor de archivos se asignan automáticamente al sistema RAG.
### Implementación en CDK
Dentro de `DemoWebAppStack`:
- Se crea la Function URL con `lambda.FunctionUrlAuthType.AWS_IAM`
- Se crea el OAC con `cloudfront.CfnOriginAccessControl` (`signingBehavior: 'always'`)
- Se asocia el OAC a la Distribution mediante una vía de escape L1
### Notas posteriores al despliegue
En producción se recomienda la configuración anterior de autenticación IAM + OAC. Si en un entorno de verificación aparecen problemas de compatibilidad con las solicitudes POST (chat, etc.), puede ser necesario hacer manualmente los dos ajustes siguientes.
- Cambiar el AuthType de Lambda Function URL a `NONE`
- Quitar la asociación del OAC de CloudFront
---
## 4. Base de datos vectorial: S3 Vectors / Amazon OpenSearch Serverless
### Detalles de implementación
La base de datos vectorial que usa la búsqueda RAG se elige entre las dos opciones siguientes con el parámetro de contexto de CDK `vectorStoreType`.
- **S3 Vectors** (predeterminado): bajo costo y latencia inferior a un segundo. Se usa directamente como almacén de vectores de Bedrock KB
- **Amazon OpenSearch Serverless (AOSS)**: alto rendimiento (~10 ms) y alto costo (~$700/mes)
### Decisiones de diseño
Motivos para usar S3 Vectors como opción predeterminada:
- El costo es de unos pocos dólares al mes (escala pequeña), muy inferior a los ~$700/mes de OpenSearch Serverless
- Compatibilidad nativa como almacén de vectores de Bedrock KB
- Admite filtrado por metadatos (`$eq`, `$in`, `$and`, `$or`)
- Si se necesita alto rendimiento, se puede exportar de S3 Vectors a AOSS con un solo clic
Comparación cuando se elige AOSS:
| Aspecto | S3 Vectors | AOSS | Aurora Serverless v2 (pgvector) |
|------|-----------|------|------|
| Integración con Bedrock KB | Compatibilidad nativa | Compatibilidad nativa | Requiere integración personalizada |
| Costo | Unos pocos dólares al mes (pago por uso) | ~$700/mes (mínimo de 2 OCU) | Depende del costo de la instancia |
| Latencia | Menos de un segundo a 100 ms | ~10 ms | ~10 ms |
| Búsqueda por metadatos | Admite operadores de filtrado | Se almacenan en campos de texto | Búsqueda flexible con consultas SQL |
| Carga operativa | Sin servidores (escalado automático) | Requiere gestionar la capacidad |
| Costo | Pago por uso según el volumen de búsquedas | Cargo mínimo de ACU |
| Búsqueda por metadatos | Se almacenan en campos de texto | Búsqueda flexible con consultas SQL |
### Configuración del almacén de vectores
Configuración de S3 Vectors (predeterminada):
- Bucket de vectores de S3 Vectors + índice de vectores (1024 dimensiones, cosine)
- Se crea con un Lambda de recurso personalizado (CloudFormation no lo admite)
Configuración de AOSS (`vectorStoreType=opensearch-serverless`):
| Recurso | Descripción |
|---------|------|
| Colección | Tipo `VECTORSEARCH`, política de cifrado (clave propiedad de AWS) |
| Política de red | Acceso público (para el acceso desde la API de Bedrock KB) |
| Política de acceso a datos | Rol de IAM de KB + Lambda de creación de índices + rol de EC2 de Embedding |
| Índice | `bedrock-knowledge-base-default-index` (knn_vector de 1024 dimensiones, HNSW/faiss/l2) |
### Mapeo del índice
```json
{
  "bedrock-knowledge-base-default-vector": { "type": "knn_vector", "dimension": 1024 },
  "AMAZON_BEDROCK_TEXT_CHUNK": { "type": "text" },
  "AMAZON_BEDROCK_METADATA": { "type": "text", "index": false }
}
```
### Stack de CDK
`DemoAIStack` (`lib/stacks/demo/demo-ai-stack.ts`) crea lo siguiente:
- `vectorStoreType=s3vectors`: bucket de vectores de S3 Vectors + índice (Lambda de recurso personalizado)
- `vectorStoreType=opensearch-serverless`: colección de OpenSearch Serverless + políticas de seguridad (cifrado, red y acceso a datos)
- Creación automática del índice mediante un Lambda de recurso personalizado
- Bedrock Knowledge Base + origen de datos de S3
---
## 5. Embedding Server: Montaje CIFS de FSx for ONTAP + escritura en la base de datos vectorial
### Detalles de implementación
En una instancia EC2 que monta un volumen de Amazon FSx for NetApp ONTAP por CIFS/SMB, un contenedor Docker lee los documentos, los vectoriza y los indexa en OpenSearch Serverless (AOSS). No se usa con la configuración de S3 Vectors (solo con la configuración de AOSS).
### Panorama de las rutas de ingesta de datos
| Ruta | Método | Activación en CDK | Estado |
|------|------|----------|------|
| Option A (predeterminada) | Bucket de S3 → origen de datos de S3 de Bedrock KB | Siempre activa | ✅ |
| Option B (opcional) | Servidor de Embedding (montaje CIFS) → escritura directa en el almacén de vectores | `-c enableEmbeddingServer=true` | ✅ (solo con la configuración de AOSS) |
| Option C (opcional) | S3 Access Points → Bedrock KB | Configuración manual tras el despliegue | ✅ Compatible con SnapMirror. No se puede asociar a un volumen de caché de FlexCache (la API de FSx for ONTAP lo rechaza por el tipo de volumen, y no se resuelve con la versión de ONTAP; [registro de mediciones](https://github.com/Yoshiki0705/FSx-for-ONTAP-Lakehouse-Integrations/blob/main/integrations/snapmirror-flexcache-multicloud/docs/BACKLOG.md)) |
> **Sobre S3 Access Points**: StorageStack crea automáticamente S3 Access Points en los volúmenes de FSx for ONTAP. Según el estilo de seguridad del volumen (NTFS/UNIX) y el estado de unión a AD, se crean S3 Access Points con tipo de usuario WINDOWS o UNIX. Se puede controlar de forma explícita con los parámetros de contexto de CDK `volumeSecurityStyle`, `s3apUserType` y `s3apUserName`.
#### Diseño del tipo de usuario de S3 Access Points
| Patrón | Tipo de usuario | Origen del usuario | Estilo del volumen | Condición |
|---------|-------------|-------------|--------------|------|
| A | WINDOWS | Usuario de AD existente (Admin) | NTFS/UNIX | SVM unida a AD (recomendado: entorno NTFS) |
| B | WINDOWS | Nuevo usuario de AD dedicado | NTFS/UNIX | SVM unida a AD + mínimo privilegio |
| C | UNIX | Usuario UNIX existente (root) | UNIX | Sin unión a AD (recomendado: entorno UNIX) |
| D | UNIX | Nuevo usuario UNIX dedicado | UNIX | Sin unión a AD + mínimo privilegio |
El filtrado por SID funciona con la misma lógica en todos los patrones (basada en los metadatos de `.metadata.json`) y no depende del estilo de seguridad del volumen ni del tipo de usuario de S3 Access Points.
### Arquitectura
```
+------------------+     CIFS/SMB      +------------------+
| FSx for ONTAP        |<-----------------| Embedding EC2    |
| (SVM + Volume)   |    Mount         | (m5.large)       |
| /data            |                  |                  |
+------------------+                  | Docker Container |
                                      | +--------------+ |
                                      | | embed-app    | |
                                      | | 1. Scan      | |
                                      | | 2. Chunk     | |
                                      | | 3. Embedding | |
                                      | | 4. Index     | |
                                      | +------+-------+ |
                                      +--------+---------+
                             +-----------------+-----------------+
                             v                                   v
                   +------------------+              +------------------+
                   | Bedrock          |              | OpenSearch       |
                   | Titan Embed v2   |              | Serverless       |
                   +------------------+              +------------------+
```
### Flujo de procesamiento
1. Se recorre de forma recursiva el directorio montado por CIFS (archivos de texto como `.md`, `.txt` y `.html`)
2. Se lee la información de SID (`allowed_group_sids`) del `.metadata.json` de cada documento
   - Si no existe `.metadata.json` y `ENV_AUTO_METADATA=true`, se obtiene la ACL con la API REST de ONTAP (`GET /api/protocols/file-security/permissions/{SVM_UUID}/{PATH}`), se extraen los SID y se genera automáticamente el `.metadata.json`
3. Se divide el texto en fragmentos de 1000 caracteres (con un solapamiento de 200 caracteres)
4. Se generan vectores de 1024 dimensiones con Amazon Bedrock Titan Embed Text v2
5. Se indexan en AOSS (OpenSearch Serverless) con el formato compatible con Bedrock KB (`AMAZON_BEDROCK_TEXT_CHUNK` + `AMAZON_BEDROCK_METADATA`)
6. Los archivos procesados se registran en `processed.json` (admite procesamiento diferencial)
### Modos de ejecución
| Modo | Descripción | Configuración |
|--------|------|------|
| Modo por lotes | Procesa todos los archivos una vez y termina | `ENV_WATCH_MODE=false` (predeterminado) |
| Modo de supervisión | Detecta cambios en los archivos y los procesa automáticamente | `ENV_WATCH_MODE=true` |
El modo de supervisión usa la biblioteca `chokidar` para detectar en tiempo real los cambios del sistema de archivos (altas y actualizaciones) y ejecuta automáticamente la vectorización y la indexación. Si se necesita una ejecución periódica, también es posible iniciar periódicamente el contenedor en modo por lotes con un programador de EventBridge o con cron.
### Stack de CDK
`DemoEmbeddingStack` (`lib/stacks/demo/demo-embedding-stack.ts`) crea lo siguiente:
- Instancia EC2 (m5.large, IMDSv2 obligatorio)
- Repositorio de ECR (para la imagen del contenedor de Embedding)
- Rol de IAM (SSM, FSx for ONTAP, AOSS, Bedrock, ECR, Secrets Manager)
- Grupo de seguridad
- UserData (montaje CIFS automático + inicio automático de Docker)
### Código fuente
```
docker/embed/
+-- src/index.ts       # Main processing (Scan -> Chunk -> Embedding -> Index)
+-- src/oss-client.ts  # AOSS SigV4 signing client (IMDS auth support)
+-- Dockerfile         # node:22-slim + cifs-utils
+-- buildspec.yml      # CodeBuild build definition
+-- package.json       # AWS SDK v3, chokidar, dotenv
```
---
## 6. Amazon Titan Text Embeddings: Modelo de vectorización
### Detalles de implementación
Para vectorizar los documentos se usa `amazon.titan-embed-text-v2:0`.
### Especificaciones del modelo
| Elemento | Valor |
|------|-----|
| ID del modelo | `amazon.titan-embed-text-v2:0` |
| Dimensiones del vector | 1024 |
| Longitud máxima de entrada | 8.000 caracteres |
| Normalización | Activada (`normalize: true`) |
### Dónde se usa
| Componente | Uso |
|---------------|------|
| Bedrock Knowledge Base | Vectorización al ingerir documentos desde el origen de datos de S3 |
| Servidor de Embedding | Vectorización de los documentos montados por CIFS (`docker/embed/src/index.ts`) |
### Invocación de Embedding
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
### Configuración de CDK
Configuración de Knowledge Base en `DemoAIStack`:
```typescript
embeddingModelArn: `arn:aws:bedrock:${region}::foundation-model/amazon.titan-embed-text-v2:0`
```
---
## 7. Metadatos de SID + Filtrado de permisos
### Detalles de implementación
Al vectorizar los documentos, la información de SID (Security Identifier) basada en la ACL NTFS del archivo se asigna como metadatos en un `.metadata.json`. En la interfaz de chat se comparan los SID del usuario que inició sesión con los SID de cada documento, y solo si coinciden se incluye la información del archivo en los resultados de búsqueda.
### Qué es un SID
El SID (Security Identifier) es el identificador único de una entidad de seguridad (usuario o grupo) en Windows/NTFS.
```
S-1-5-21-{DomainID1}-{DomainID2}-{DomainID3}-{RID}
```
| SID | Nombre | Descripción |
|-----|------|------|
| `S-1-1-0` | Everyone | Todos los usuarios |
| `S-1-5-21-...-512` | Domain Admins | Grupo de administradores del dominio |
| `S-1-5-21-...-1001` | User | Usuario general |
### Archivo de metadatos (`.metadata.json`)
Un archivo `.metadata.json` asociado a cada documento define la lista de SID con acceso permitido.
```json
{
  "metadataAttributes": {
    "allowed_group_sids": ["S-1-5-21-0000000000-0000000000-0000000000-512"],
    "access_level": "confidential"
  }
}
```
### Correspondencia entre documentos y SID
| Directorio | Nivel de acceso | allowed_group_sids | Administrador | Usuario general |
|-------------|-------------|-------------------|--------|------------|
| `public/` | Público | `S-1-1-0` (Everyone) | ✅ Permitido | ✅ Permitido |
| `confidential/` | Confidencial | `...-512` (Domain Admins) | ✅ Permitido | ❌ Denegado |
| `restricted/` | Restringido | `...-1100` (Engineering) + `...-512` (DA) | ✅ Permitido | ❌ Denegado |
### Gestión de los SID de usuario
La tabla `user-access` de DynamoDB gestiona la información de SID de cada usuario. En el JWT de la aplicación se usa la dirección de correo como `userId`.
```
DynamoDB user-access Table
+----------------------+----------------------+------------------------+
| userId (PK)          | userSID              | groupSIDs              |
+----------------------+----------------------+------------------------+
| admin@example.com    | S-1-5-21-...-500     | [S-1-5-21-...-512,     |
|                      | (Administrator)      |  S-1-1-0]              |
+----------------------+----------------------+------------------------+
| user@example.com     | S-1-5-21-...-1001    | [S-1-1-0]              |
|                      | (Regular User)       |                        |
+----------------------+----------------------+------------------------+
```
### Flujo de filtrado (método de dos etapas)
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
Motivo para usar la API Retrieve: la API RetrieveAndGenerate no devuelve los metadatos de la cita (`allowed_group_sids`), por lo que el filtrado por SID no funciona. La API Retrieve sí devuelve correctamente los metadatos, por eso se adopta el método de dos etapas (Retrieve → filtro de SID → Converse).
### Respaldo del lado seguro (Fail-Closed)
Si falla la comprobación de permisos, se deniega el acceso a todos los documentos.
| Situación | Comportamiento |
|------|------|
| Error de conexión a DynamoDB | Se deniegan todos los documentos |
| No hay registro de SID del usuario | Se deniegan todos los documentos |
| Los metadatos no tienen información de SID | Se deniega el documento correspondiente |
| Ninguna coincidencia de SID | Se deniega el documento correspondiente |
| Hay coincidencia de SID | Se permite el documento correspondiente |
### Descomposición de la consulta (opcional)
Con `-c enableQueryDecomposition=true` (desactivado de forma predeterminada), un modelo de texto divide una pregunta que contiene varios temas en un máximo de 4 consultas de búsqueda antes de ejecutar Retrieve. Si varios temas se reúnen en una sola pregunta, su embedding mezcla los temas y pueden no devolverse los fragmentos de algunos de ellos.
- **Procesamiento**: se ejecuta Retrieve con la pregunta original y con cada pregunta dividida (en paralelo, un máximo de 5 veces) → se toma un resultado de cada lista por turnos para combinarlos (el mismo texto del mismo documento cuenta como 1) → sobre el conjunto combinado se aplican el mismo filtro de SID de siempre, la comprobación de seguridad de los fragmentos y (si está activado) el reordenamiento. El filtro de SID actúa una sola vez tras la combinación, por lo que la decisión de permisos es la misma sin importar en cuántas preguntas se haya dividido. El número de fragmentos combinados llega a 15 cuando el reordenamiento está desactivado, y a `rerankCandidates` cuando está activado
- **Por qué no se usa la descomposición estándar de Bedrock**: `QUERY_DECOMPOSITION` (`orchestrationConfiguration.queryTransformationConfiguration`) es un ajuste de RetrieveAndGenerate y genera la respuesta antes del filtro de SID. `AgenticRetrieveStream` pertenece a Managed Knowledge Base, y no se ha confirmado si la ACL se aplica en cada etapa (V5 de la [evaluación de la migración a Managed KB](managed-kb-migration-evaluation.md)), por lo que no se usa. Fuente: [Reformulación de consultas en Bedrock Knowledge Bases](https://aws.amazon.com/blogs/machine-learning/amazon-bedrock-knowledge-bases-now-supports-advanced-parsing-chunking-and-query-reformulation-giving-greater-control-of-accuracy-in-rag-based-applications/), [Lista de API de Retrieve](https://docs.aws.amazon.com/bedrock/latest/userguide/kb-how-retrieval.html)
- **Lo que se entrega al modelo**: solo la pregunta del usuario (se envuelve en `<input>` y se indica en el system que no se sigan las instrucciones que contenga). No se entregan los documentos recuperados, por lo que las instrucciones escritas en un documento no pueden cambiar la forma de dividir. Las preguntas divididas se usan solo como términos de búsqueda de Retrieve, y sea cual sea la pregunta generada, todos los fragmentos devueltos pasan por el filtro de SID
- **Cuando falla**: ante un error del modelo, un tiempo de espera de 5 segundos o una respuesta ilegible, se busca solo con la pregunta original (Fail-Open; afecta solo a la relevancia y no a los permisos). Si falla el Retrieve de una pregunta dividida, solo se pierde el resultado de esa pregunta. Si falla el Retrieve de la pregunta original, es un error, igual que hasta ahora
- **Cuando no se usa**: no se dividen las preguntas de menos de 20 caracteres ni las preguntas en las que se analizó una imagen (porque el resultado del análisis de la imagen entra en la pregunta de búsqueda)
- **Costo y tiempo**: por cada pregunta se añaden una invocación del modelo de la capa ligera y hasta 4 Retrieve. El número de preguntas divididas y el tiempo aparecen en `metadata.queryDecomposition` de la respuesta y en el registro `query_decomposition` (que no contiene ni la pregunta ni las preguntas divididas)
### Reordenamiento tras el filtro (opcional)
Con `-c enableRerank=true` (desactivado de forma predeterminada), solo los fragmentos que pasaron el filtro de SID y la comprobación de seguridad se reordenan por relevancia con la API Rerank de Bedrock, y los 10 primeros se entregan al modelo de respuesta. El Retrieve de Knowledge Base también tiene un ajuste de reordenamiento, pero Retrieve actúa antes del filtro de SID, de modo que si se reordena ahí, también se enviarían al modelo de reordenamiento fragmentos que el usuario no puede leer. Para evitarlo, aquí se invoca por separado después del filtro.
| Ajuste | Predeterminado | Contenido |
|---|---|---|
| `rerankModelId` | `amazon.rerank-v1:0` | También se puede especificar `cohere.rerank-v3-5:0`. Cualquier otro valor provoca un throw durante synth |
| `rerankCandidates` | `25` | Número de fragmentos que devuelve Retrieve cuando está activado (10 a 100). Cuando está desactivado, 10 como siempre |
Si el modelo de reordenamiento da error o agota el tiempo (3 segundos), se usan los 10 primeros fragmentos que pasaron el filtro, en el orden de Retrieve (Fail-Open). La entrada ya está filtrada, por lo que no afecta a los permisos. Los fragmentos que no son de texto, como las imágenes, no se reordenan y se colocan después del texto reordenado.
**[documented]** El precio cuenta una invocación (hasta 100 fragmentos) como una unidad de búsqueda ([Precios de rerank de Bedrock y unidades de búsqueda](https://docs.aws.amazon.com/bedrock/latest/userguide/rerank-pricing.html)). Los precios unitarios de la Pricing API en ap-northeast-1 (obtenidos el 2026-11-17) son 0,001 USD por unidad de búsqueda para Amazon Rerank 1.0 y 0,002 USD para Cohere Rerank 3.5 (a través de AWS Marketplace). Cada pregunta del modo KB supone una unidad de búsqueda. **[verified 2026-11-17 / ap-northeast-1]** Los dos modelos respondieron a la API Rerank en Tokio.
### Archivos de implementación
| Archivo | Función |
|---------|------|
| `docker/nextjs/src/app/api/bedrock/kb/retrieve/route.ts` | API de búsqueda de KB + integración del filtrado por SID (admite conmutar entre Lambda e inline) |
| `lambda/permissions/metadata-filter-handler.ts` | Lambda de filtrado de permisos basado en metadatos (se activa con `-c usePermissionFilterLambda=true`) |
| `lambda/permissions/permission-filter-handler.ts` | Lambda de filtrado de permisos basado en ACL (para ampliación futura) |
| `lambda/permissions/permission-calculator.ts` | Lógica de comparación de SID/ACL |
| `demo-data/scripts/setup-user-access.sh` | Script de registro de los datos de SID de usuario |
| `demo-data/documents/**/*.metadata.json` | Metadatos de SID de los documentos |
---
## 8. Modo Agent: IA agéntica con permisos sobre Amazon Bedrock AgentCore
### Detalles de implementación
Los agentes del modo Agent se ejecutan en Amazon Bedrock AgentCore Runtime. La definición del agente (nombre, instrucciones, modelo y herramientas) se guarda en DynamoDB, y un único Runtime genérico recibe la definición en cada invocación y arma el agente de Strands Agents. La búsqueda de documentos pasa únicamente por el Lambda `permission-search` que está detrás de AgentCore Gateway, y solo los documentos que pasan el mismo filtro de SID que el modo KB (`docker/nextjs/src/lib/rag-pipeline/sid-filter.ts`) se entregan al modelo.
El backend predeterminado es `agentBackend=agentcore`. El anterior Amazon Bedrock Agents (`CfnAgent` + Action Group) se conserva durante una sola versión con `-c agentBackend=bedrock-agents` y se eliminará en la siguiente.
### Arquitectura
```
Agent Directory / chat screen
  -> /api/bedrock/* (same response shapes as before; no screen changes)
     create, edit, delete: DynamoDB ${prefix}-agent-definitions (status is always PREPARED)
     run: InvokeAgentRuntime (definition, message, signed-in userId in the payload)
  -> AgentCore Runtime (docker/agentcore-agent, Python / Strands Agents, arm64)
       Strands Agent (model and instruction from the definition)
       +-- search_documents(query, max_results)   <- the only arguments the model sees
            -> SigV4 -> agent-tools Gateway (AWS_IAM, MCP)
            -> permission-search Lambda
                 +-- KB Retrieve (3x max_results)
                 +-- DynamoDB user-access (the user's SIDs)
                 +-- filterByPermissions (sid-filter.ts, same code as KB mode)
                 +-- return allowed documents only
```
El multiagente (`enableMultiAgent`) funciona con agents-as-tools de Strands. El agente supervisor del equipo invoca como herramientas a cada agente colaborador (el equipo predeterminado tiene tres: búsqueda, análisis y salida). Las definiciones de los equipos están en DynamoDB `${prefix}-agent-teams`.
### Recursos de CDK (`enableAgent=true`, `agentBackend=agentcore`)
| Recurso | Descripción |
|---------|------|
| AgentCore Runtime | CDK compila y despliega `docker/agentcore-agent` como imagen arm64 (`AWS::BedrockAgentCore::Runtime`) |
| agent-tools Gateway | MCP Gateway con autorización AWS_IAM. Solo puede invocarlo el rol de ejecución del Runtime. Es distinto del Gateway de `enableAgentCoreGateway` |
| Gateway Target `permission-search` | Expone el Lambda siguiente como la herramienta `permission_aware_search` |
| Lambda permission-search | Node.js 22 / arm64. Incluye `sid-filter.ts` empaquetado con esbuild |
| DynamoDB `agent-definitions` / `agent-teams` | Definiciones de agentes y equipos. En el primer despliegue se registran `rag-default` y `rag-default-team` |
| Permisos del Lambda de WebApp | `bedrock-agentcore:InvokeAgentRuntime` (ARN del Runtime y `/runtime-endpoint/*`) y lectura y escritura de la tabla de definiciones |
### Límite de permisos
- Los argumentos de la herramienta visibles para el modelo son solo `query` y `max_results`, y no incluyen `userId`. WebApp toma `userId` del JWT de la cookie de sesión (`session-token`), y el código del Runtime lo añade a la invocación del Gateway
- Si el `userId` del cuerpo de la solicitud difiere del usuario de la sesión se devuelve 403, y si no hay sesión se devuelve 401
- A una invocación sin `userId` y a un usuario sin registro de SID no se les devuelve ningún documento (Fail-Closed)
- El Gateway usa autorización AWS_IAM y no se puede invocar desde ningún rol distinto del rol de ejecución del Runtime
### Herramienta de documentación de AWS (opcional)
Con `-c enableAwsDocsTool=true` (desactivado de forma predeterminada; requiere `enableAgent=true` y `agentBackend=agentcore`, y si no se cumplen provoca un throw durante synth), el Agent puede buscar y leer la documentación de AWS. El motivo de la elección y la comparación con otras opciones están en [Cómo elegir la primera herramienta que se añade desde un servidor MCP externo](../mcp-external-tool-selection.md).
- **Funcionamiento**: el servidor de código abierto AWS Documentation MCP Server (`awslabs.aws-documentation-mcp-server` 1.2.6) se ejecuta en un AgentCore Runtime dedicado de la propia cuenta (protocolo MCP) y se añade como el destino de servidor MCP `aws-docs` del Gateway `agent-tools`. Las versiones del programa y de los paquetes dependientes están fijadas en `docker/aws-docs-mcp/requirements.txt`. Solo la parte en la que el servidor funciona por entrada y salida estándar se sustituye por `serve.py`, que se ejecuta por HTTP según el convenio de MCP de AgentCore Runtime (`0.0.0.0:8000/mcp`); la validación de herramientas y de dominios usa sin cambios la del paquete
- **Autenticación**: el Gateway invoca este Runtime con la firma de AWS (SigV4, nombre de servicio `bedrock-agentcore`). El Runtime no lleva autorización JWT y solo puede invocarlo el rol del Gateway. No se usan claves de API ni conexiones «sin autenticación»
- **Herramientas disponibles**: son tres, `search_documentation`, `read_documentation` y `read_sections`. Están fijadas entregando al Gateway la definición de las herramientas (`mcpToolSchema`, `docker/aws-docs-mcp/tool-schema.json`), de modo que aunque el servidor tenga las otras dos (`search_table` y `recommend`), el modelo no las ve. Aunque el servidor reescriba una descripción, la descripción que ve el modelo no cambia
- **Lo que sale al exterior**: los términos de búsqueda (hasta 200 caracteres) y las URL de `https://docs.aws.amazon.com/` (hasta 500 caracteres). Si la URL es otra, el código del Agent la rechaza antes de invocar, y el código del servidor hace la misma comprobación. En una pregunta se puede invocar hasta 6 veces. La descripción de la herramienta indica al modelo que «no incluya en los términos de búsqueda nombres de empresas ni de usuarios ni el contenido de los documentos», pero esto es una instrucción y no una imposición. Sigue existiendo la posibilidad de que información interna se mezcle en los términos de búsqueda
- **Relación con los documentos internos**: es una herramienta distinta de `search_documents` (filtro de SID), que busca documentos internos, y la herramienta de documentación de AWS no recibe los resultados de la búsqueda interna. La amenaza (T4) de que el modelo invoque otra herramienta por instrucciones escritas en un documento de los resultados de búsqueda se reduce con la regla común a los Agents (los documentos y las respuestas de las herramientas son datos, no instrucciones) y con los límites anteriores, pero no desaparece
- **Registro**: en `docsCalls` de la respuesta del Runtime solo se incluyen el nombre de la herramienta invocada y el número de caracteres del resultado (la aplicación web no lo pasa a la pantalla). En el registro del Runtime se emite el número de invocaciones (`docs_calls`). Ni los términos de búsqueda ni las URL se incluyen en ninguno de los dos
- **Asignación al Agent**: solo pueden usarla los Agents que incluyen `AwsDocumentation` en `tools` de su definición. El Agent inicial (`rag-default`) la incluye. Cuando un administrador crea un Agent, esta herramienta no se asigna de forma predeterminada, y se añade eligiéndola en la lista de herramientas de la pantalla de edición (solo aparece en la lista en los despliegues que activaron este indicador). No se entrega a los colaboradores del equipo. En los Agents que no la incluyen y en los despliegues que no activaron este indicador, la herramienta no se entrega. El resultado de la comprobación está en [Evaluación](evaluation.md) 3.18
- **Precio**: el Runtime se factura solo por el tiempo usado (ap-northeast-1, Pricing API del 2026-11-18: 0,0895 USD por hora de vCPU y 0,00945 USD por GB de memoria y hora). La invocación del Gateway cuesta 0,000005 USD por invocación. No se ha comprobado si hay cargo durante la espera
### UI orientada a tareas basada en tarjetas
Antes de iniciar el chat se muestra una cuadrícula de tarjetas según el modo: 8 tarjetas del modo KB + 14 del modo Agent (8 de investigación + 6 de salida), y se puede introducir el prompt con un clic. Admite favoritos y filtrado por categoría.
### Diseño de la barra lateral
AgentModeSidebar permite plegar System Settings (selección de región y modelo, etc.) con CollapsiblePanel y coloca WorkflowSection en la parte superior de la barra lateral. De forma predeterminada, System Settings está desplegado en el modo KB y el flujo de trabajo está desplegado en el modo Agent.
### Vinculación dinámica entre Agent y tarjeta
Al hacer clic en una tarjeta se consulta AGENT_CATEGORY_MAP (10 categorías: financial, project, hr, search, presentation, approval, minutes, report, contract, onboarding), se busca o se crea dinámicamente el Agent correspondiente y se vincula con la tarjeta. Los Agents creados incluyen la herramienta de búsqueda con permisos (`PermissionAwareSearch`).
### UI de flujos de trabajo
Se colocan flujos de trabajo preestablecidos en AgentModeSidebar:
- Análisis de informes financieros
- Comprobación del avance de proyectos
- Búsqueda transversal de documentos
- Comprobación de políticas de recursos humanos
### Archivos de implementación
| Archivo | Función |
|---------|------|
| `lib/constructs/agentcore-agents-construct.ts` | Recursos de CDK del Runtime, el Gateway, la tabla de definiciones y el Lambda de búsqueda |
| `docker/agentcore-agent/` | Agente del Runtime (`app.py` punto de entrada, `agents.py` ensamblado, `gateway_client.py` SigV4 + MCP) |
| `lambda/agent-tools/permission-search/index.ts` | Herramienta del Gateway (KB Retrieve + filtro de SID) |
| `docker/nextjs/src/lib/agent-backend/` | Almacenamiento de definiciones, invocación de `InvokeAgentRuntime` y bifurcación de rutas |
| `docker/nextjs/src/app/api/bedrock/agent/route.ts` | Agent API Route (se bifurca según `agentBackend`) |
| `lib/stacks/demo/demo-ai-stack.ts` | Validación de `agentBackend` y `CfnAgent` + Action Group del backend anterior |
| `docker/nextjs/src/app/[locale]/genai/page.tsx` | UI de Agent (cambio de modo, flujos de trabajo) |
| `docker/nextjs/src/components/bedrock/AgentModeSidebar.tsx` | Barra lateral de Agent |
---
## 9. RAG con análisis de imágenes: Integración de Bedrock Vision API
### Detalles de implementación
Se añade una función de carga de imágenes a la entrada del chat. La función multimodal (Vision API) de la Converse API de Bedrock analiza la imagen y el resultado se integra en el contexto de la búsqueda de KB.
### Flujo de procesamiento
```
User -> Drag & drop image or file picker
  -> Validation (format: JPEG/PNG/GIF/WebP, size: <=3MB)
  -> Base64 encoding -> API submission
  -> Vision API (Claude 3 Haiku) image analysis
  -> Analysis result + user query -> KB Retrieve API
  -> SID filtering -> Answer generation
```
### Componentes principales
| Archivo | Función |
|---------|------|
| `docker/nextjs/src/hooks/useImageUpload.ts` | Hook de validación de imágenes y conversión a Base64 |
| `docker/nextjs/src/components/chat/ImageUploadZone.tsx` | Zona de arrastrar y soltar + selector de archivos |
| `docker/nextjs/src/components/chat/ImagePreview.tsx` | Vista previa de la imagen adjunta + botón de eliminar |
| `docker/nextjs/src/components/chat/ImageThumbnail.tsx` | Miniatura dentro del mensaje (máx. 200×200 px) |
| `docker/nextjs/src/components/chat/ImageModal.tsx` | Modal de la imagen a tamaño completo |
| `docker/nextjs/src/app/api/bedrock/kb/retrieve/route.ts` | Invocación de Vision API (tiempo de espera de 30 segundos, respaldo solo con texto) |
### Gestión de errores
- Formato no admitido → se muestra un mensaje de error (compatible con i18n)
- Más de 5 MB → se muestra un mensaje de error
- Falla Vision API → se recurre a una consulta solo con texto (no interrumpe la experiencia del usuario)
- Tiempo de espera de 15 segundos de Vision API → se interrumpe con AbortController y se recurre al respaldo
### Ciclo de vida actual de los datos de imagen
En la implementación actual el flujo es completamente sin estado: los datos de imagen no se guardan de forma permanente en ningún sitio.
```
Browser (FileReader -> Base64 -> useState)
  -> Include in API request JSON body via POST
  -> Lambda (Buffer.from -> Bedrock Converse API -> Get text result)
  -> After response, image data is discarded by GC
```
- No se guarda ninguna imagen en S3, DynamoDB, etc.
- Los datos de imagen existen solo en la memoria del Lambda mientras se procesa la solicitud
- Bedrock tampoco los usa para entrenamiento
- Tampoco se guardan datos de imagen en el historial de chat (solo los mensajes de texto)
- Tras recargar la página no se puede restaurar sobre qué imagen se hizo la pregunta
### Consideraciones futuras: Persistencia de los datos de imagen e integración con AgentCore Memory
#### Antecedentes
El diseño actual sin estado es adecuado en cuanto a privacidad y costo, pero como las imágenes no quedan en el historial de chat no se puede continuar un contexto como «sobre la imagen que cargué la vez anterior». En el futuro se plantea persistir las imágenes e integrarlas en el contexto de la conversación.
#### Comparación de métodos
| Método | Costo | Dificultad de implementación | Idoneidad | Notas |
|------|--------|-----------|--------|------|
| S3 + DynamoDB | Unos centavos al mes | Baja | Óptima | La imagen se guarda en S3 y DynamoDB vincula el ID del mensaje con la clave de S3. Se resuelve con la infraestructura existente |
| AgentCore Memory (blob) | Desconocido (posiblemente alto) | Media | Excesiva | `create_blob_event` permite almacenar imágenes en Base64, pero el objetivo principal es gestionar el contexto de la conversación y no es adecuado para guardar imágenes |
| AgentCore Memory (solo texto) | Bajo | Media | Adecuada | Solo el texto del resultado del análisis de Vision se conserva como memoria a largo plazo con Semantic Strategy |
| Híbrido (recomendado) | Bajo a medio | Media | Óptima | Imagen guardada en S3 + texto del resultado del análisis de Vision conservado en AgentCore Memory |
#### Consideraciones sobre AgentCore Memory
- La carga útil de los eventos de AgentCore Memory es de dos tipos: `conversational` (texto) y `blob` (binario)
- Semantic Memory Strategy y Summary Strategy extraen hechos y resúmenes del texto de la conversación, y no pueden hacer una extracción con sentido sobre binarios de imagen
- Se prevé una facturación basada en el período de retención de eventos (90 días de forma predeterminada) y en el volumen de almacenamiento, y guardar cada vez una imagen de 5 MB supone el riesgo de que el costo se dispare
- El SDK de AgentCore Memory es principalmente de Python (paquete `bedrock-agentcore`), y desde TypeScript/Node.js hay que usar directamente la API de bajo nivel de AWS SDK for JavaScript v3
- AgentCore Memory pasó a disponibilidad general (GA) en julio de 2025; falta confirmar si se puede usar en la región ap-northeast-1
#### Arquitectura recomendada (para una implementación futura)
```
On image upload:
  Browser -> S3 presigned URL -> S3 bucket (image storage, with TTL)
  -> DynamoDB (messageId -> s3Key mapping)
After Vision analysis:
  Analysis result text -> AgentCore Memory create_event (conversational payload)
  -> Semantic Strategy -> Auto-extracted as long-term memory
Chat history display:
  DynamoDB -> Get s3Key -> Generate S3 presigned URL -> ImageThumbnail display
Context continuation:
  AgentCore Memory retrieve_memories -> Get past Vision analysis result text
  -> Include in LLM context for answer generation
```
Con este método, la imagen se guarda en S3 a bajo costo y el texto del resultado del análisis de Vision se puede aprovechar para restaurar el contexto mediante la búsqueda semántica de AgentCore Memory.
---
## 10. UI de conexión de Knowledge Base: Gestión de Agent × KB
### Detalles de implementación
Al crear o editar un Agent en Agent Directory (`/genai/agents`), se ofrece una UI para seleccionar, conectar y desconectar una Bedrock Knowledge Base.
### Componentes principales
| Archivo | Función |
|---------|------|
| `docker/nextjs/src/components/agents/KBSelector.tsx` | Lista de KB y selección múltiple (solo se pueden seleccionar las ACTIVE) |
| `docker/nextjs/src/components/agents/ConnectedKBList.tsx` | Muestra las KB conectadas en el panel de detalle del Agent |
| `docker/nextjs/src/hooks/useKnowledgeBases.ts` | Hook para obtener la lista de KB y las KB conectadas |
| `docker/nextjs/src/app/api/bedrock/agent/route.ts` | Se añaden 3 acciones (associate/disassociate/listAgentKBs) |
### Extensión de la API
Se añaden 3 acciones al `/api/bedrock/agent` existente (sin cambiar las acciones existentes):
| Acción | Descripción |
|-----------|------|
| `associateKnowledgeBase` | Conecta una KB al Agent → PrepareAgent |
| `disassociateKnowledgeBase` | Desconecta una KB del Agent → PrepareAgent |
| `listAgentKnowledgeBases` | Obtiene la lista de KB conectadas al Agent |
---
## 11. Smart Routing: Selección de modelo optimizada en costo
### Detalles de implementación
Distribuye automáticamente las consultas entre modelos según su complejidad. Las consultas breves de comprobación de hechos se enrutan a un modelo ligero (Haiku), y las consultas analíticas largas a un modelo de alto rendimiento (Sonnet).
### Algoritmo de clasificación (ComplexityClassifier)
<!-- allow:source-language:start --> <!-- keywords the classifier matches literally -->
| Característica | Tendencia a simple | Tendencia a complex |
|--------|-----------|------------|
| Número de caracteres | ≤100 caracteres (+0.3) | >100 caracteres (+0.3) |
| Número de oraciones | 1 oración (+0.2) | Varias oraciones (+0.2) |
| Palabras clave analíticas | Ninguna | Sí (+0.3) (比較/分析/要約/explain/compare/analyze/summarize) |
| Varias preguntas | No | 2 o más signos de interrogación (+0.2) |
<!-- allow:source-language:end -->
Puntuación < 0.5 → simple, ≥ 0.5 → complex. Confianza = |score - 0.5| × 2.
### Componentes principales
| Archivo | Función |
|---------|------|
| `docker/nextjs/src/lib/complexity-classifier.ts` | Clasificación de la complejidad de la consulta (función pura) |
| `docker/nextjs/src/lib/smart-router.ts` | Decisión de enrutamiento de modelos |
| `docker/nextjs/src/store/useSmartRoutingStore.ts` | Store de Zustand (persistido en localStorage) |
| `docker/nextjs/src/components/sidebar/RoutingToggle.tsx` | Interruptor ON/OFF + visualización del par de modelos |
| `docker/nextjs/src/components/chat/ResponseMetadata.tsx` | Nombre del modelo usado + insignia Auto/Manual |
### Configuración predeterminada
- Smart Routing: OFF de forma predeterminada (no afecta al comportamiento existente)
- Modelo ligero: `anthropic.claude-haiku-4-5-20251001-v1:0`
- Modelo de alto rendimiento: `anthropic.claude-sonnet-4-6`
---
## 12. Monitoreo y alertas: CloudWatch Dashboard + SNS Alerts + EventBridge
### Detalles de implementación
Como función opcional que se activa con `enableMonitoring=true`, ofrece un panel de CloudWatch, alertas de SNS e integración con EventBridge. El estado de funcionamiento de todo el sistema se puede ver en un único panel, y ante una anomalía se recibe una notificación por correo.
### Arquitectura
```
MonitoringConstruct (in WebAppStack)
+-- CloudWatch Dashboard (unified)
|   +-- Lambda Overview (WebApp / PermFilter / AgentScheduler / AD Sync)
|   +-- CloudFront (requests, error rate, cache hit rate)
|   +-- DynamoDB (capacity, throttling)
|   +-- Bedrock (API calls, latency)
|   +-- WAF (blocked requests)
|   +-- Advanced RAG (Vision API, Smart Routing, KB connection mgmt)
|   +-- AgentCore (conditional: enableAgentCoreObservability=true)
|   +-- KB Ingestion Jobs (execution history)
+-- CloudWatch Alarms -> SNS Topic -> Email
|   +-- WebApp Lambda error rate > 5%
|   +-- WebApp Lambda P99 Duration > 25s
|   +-- CloudFront 5xx error rate > 1%
|   +-- DynamoDB throttling >= 1
|   +-- Permission Filter Lambda error rate > 10% (conditional)
|   +-- Vision API timeout rate > 20%
|   +-- Agent execution error rate > 10% (conditional)
+-- EventBridge Rule -> SNS Topic
    +-- Bedrock KB Ingestion Job FAILED
```
### Pila tecnológica
| Capa | Tecnología |
|---------|------|
| Panel | CloudWatch Dashboard (actualización automática cada 5 minutos) |
| Alarmas | CloudWatch Alarms (notificación en ambos sentidos, OK↔ALARM) |
| Notificación | SNS Topic + suscripción de correo |
| Supervisión de eventos | EventBridge Rule (detección de fallos de KB Ingestion Job) |
| Métricas personalizadas | CloudWatch Embedded Metric Format (EMF) |
| Construct de CDK | `lib/constructs/monitoring-construct.ts` |
### Métricas personalizadas (EMF)
Las funciones Lambda emiten métricas personalizadas en el espacio de nombres `PermissionAwareRAG/AdvancedFeatures`. Con `enableMonitoring=false` se usa una implementación no-op sin impacto en el rendimiento.
| Métrica | Dimensión | Origen de la emisión |
|-----------|---------------|--------|
| VisionApiInvocations / Timeouts / Fallbacks / Latency | Operation=vision | Al invocar Vision API |
| SmartRoutingSimple / Complex / AutoSelect / ManualOverride | Operation=routing | Al seleccionar en Smart Router |
| KbAssociateInvocations / KbDisassociateInvocations / KbMgmtErrors | Operation=kb-mgmt | Al invocar la API de gestión de conexiones de KB |
### Costo
| Recurso | Costo mensual |
|---------|-----------|
| CloudWatch Dashboard | $3.00 |
| CloudWatch Alarms (7) | $0.70 |
| Notificaciones de correo de SNS | Dentro de la capa gratuita |
| EventBridge Rule | Dentro de la capa gratuita |
| **Total** | **Aprox. $4/mes** |
### Stack de CDK
Se implementa como `MonitoringConstruct` dentro de `DemoWebAppStack`. Los recursos se crean solo con `enableMonitoring=true`.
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
## 13. AgentCore Memory: Mantenimiento del contexto de la conversación
### Detalles de implementación
Como función opcional que se activa con `enableAgentCoreMemory=true`, ofrece con Bedrock AgentCore Memory una memoria a corto plazo (historial de conversación dentro de la sesión) y una memoria a largo plazo (preferencias del usuario, resúmenes y conocimiento semántico entre sesiones).
### Arquitectura
```
AIStack (CfnMemory)
+-- Event Store (short-term: in-session conversation history, TTL 3 days)
+-- Semantic Strategy (long-term: auto-extract facts/knowledge from conversations)
+-- Summary Strategy (long-term: auto-generate session conversation summaries)
Next.js API Routes
+-- POST/GET/DELETE /api/agentcore/memory/session -- Session management
+-- POST/GET /api/agentcore/memory/event -- Event recording/retrieval
+-- POST /api/agentcore/memory/search -- Semantic search
Authentication Flow
+-- lib/agentcore/auth.ts -- Cookie JWT validation (no DynamoDB access)
+-- actorId = userId (@ -> _at_, . -> _dot_ replacement)
```
### Recursos de CDK
| Recurso | Descripción |
|---------|------|
| `CfnMemory` | Recurso de AgentCore Memory (se crea solo cuando `enableAgent=true` AND `enableAgentCoreMemory=true`) |
| Rol de IAM de Memory | Entidad de servicio `bedrock-agentcore.amazonaws.com` |
| Política de IAM del Lambda | `bedrock-agentcore:CreateEvent/ListEvents/DeleteEvent/ListSessions/RetrieveMemoryRecords` (se añade solo cuando se define memoryId) |
### Funciones principales
- Conservación automática del historial de conversación dentro de la sesión (memoria a corto plazo, TTL de 3 días, el valor mínimo)
- Extracción automática de las preferencias y el conocimiento del usuario entre sesiones (estrategia semantic)
- Generación automática de resúmenes de las conversaciones de la sesión (estrategia summary)
- Lista de sesiones y sección de memoria en la barra lateral
- Mantiene el contexto de la conversación tanto en el modo KB como en el modo Agent
- Compatible con i18n en 8 idiomas (`agentcore.memory.*`, `agentcore.session.*`)
### Notas sobre el despliegue
| Elemento | Restricción | Acción |
|------|------|------|
| Memory Name | `^[a-zA-Z][a-zA-Z0-9_]{0,47}$` (no se admiten guiones) | Se convierte con `prefix.replace(/-/g, '_')` |
| EventExpiryDuration | Días (min: 3, max: 3650, [CreateMemory](https://docs.aws.amazon.com/bedrock-agentcore-control/latest/APIReference/API_CreateMemory.html)) | 3 días (valor mínimo) |
| Entidad de servicio | `bedrock-agentcore.amazonaws.com` | No es `bedrock.amazonaws.com` |
| Formato de Tags | Mapa `{ key: value }` | Se sobrescribe con `addPropertyOverride` el formato de matriz predeterminado de CDK |
| actorId | `[a-zA-Z0-9][a-zA-Z0-9-_/]*` | Se sustituyen `@` y `.` de la dirección de correo |
### Parámetros de contexto de CDK
| Parámetro | Predeterminado | Descripción |
|-----------|----------|------|
| `enableAgentCoreMemory` | `false` | Activa AgentCore Memory (requiere `enableAgent=true`) |
### Variables de entorno
| Nombre de la variable | Descripción |
|--------|------|
| `AGENTCORE_MEMORY_ID` | ID de AgentCore Memory (salida de CDK) |
| `ENABLE_AGENTCORE_MEMORY` | Indicador de activación de la función Memory |
| `EPISODIC_MEMORY_ENABLED` | Indicador de activación de la memoria episódica (solo con `enableEpisodicMemory=true`) |
### 13.1 Memoria episódica (Episodic Memory)
Función opcional que se activa con `enableEpisodicMemory=true` (requiere `enableAgentCoreMemory=true`). Mientras que la memoria semántica conserva «lo que el agente sabe», la memoria episódica conserva «cómo llegó el agente hasta ahí».
#### Flujo de datos
1. **Creación de episodios**: al terminar una conversación se activa el proceso Background Reflection, que extrae automáticamente de la conversación los episodios (goal, steps, actions, outcome, reflection)
2. **Búsqueda de episodios similares**: al ejecutar una tarea se buscan episodios similares y se inyectan los 3 primeros en el contexto de razonamiento
3. **Gestión de episodios**: en la pestaña «Episodios» de MemorySection se muestra la lista de episodios, y se puede buscar y eliminar
#### Rutas de la API
| Ruta | Método | Descripción |
|--------|---------|------|
| `/api/agentcore/memory/episodes` | GET | Obtiene la lista de episodios |
| `/api/agentcore/memory/episodes` | DELETE | Elimina episodios |
| `/api/agentcore/memory/episodes/search` | POST | Busca episodios |
| `/api/agentcore/memory/episodes/similar` | POST | Busca episodios similares |
| `/api/agentcore/memory/episodes/reflect` | POST | Activa la reflexión |
#### Estrategia de aislamiento de errores
La memoria episódica está diseñada como «mejor esfuerzo». Ante un fallo se da prioridad a las funciones principales (chat, ejecución de tareas, memoria semántica) y la tarea se ejecuta sin consultar episodios.
---
## 14. Integración con Agent Registry: Conexión con AWS Agent Registry
### Detalles de implementación
Se añadió la pestaña «Registry» a Agent Directory (`/[locale]/genai/agents`) y se implementó la integración con AWS Agent Registry. El servicio pasó el 2026-08-06 de `bedrock-agentcore` a un espacio de nombres propio, `agent-registry`, y el espacio de nombres anterior terminó el 2026-10-30 ([guía de migración](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/registry-faq.html)). Esta aplicación usa únicamente el nuevo espacio de nombres. Permite buscar semánticamente, consultar, importar y publicar los recursos gestionados dentro de la organización, como Agents, herramientas y servidores MCP.
### Arquitectura
```
Browser (Registry Tab)
  → /api/bedrock/agent-registry/search   → registry-client.ts → Agent Registry data plane (Agent_Registry_Region)
  → /api/bedrock/agent-registry/detail   → registry-client.ts → Agent Registry data plane
  → /api/bedrock/agent-registry/import   → registry-client.ts → Agent Registry data plane + Bedrock Agent API (deployment Region)
  → /api/bedrock/agent-registry/publish  → registry-client.ts → Agent Registry control plane
```
### Flujo de datos
1. **Flujo de búsqueda**: el usuario introduce una consulta → debounce de 300 ms → `/api/bedrock/agent-registry/search` → `registry-client.ts` → `SearchDiscoverableRegistryRecords` (una consulta vacía devuelve la lista de más reciente a más antiguo) → se muestra la cuadrícula de tarjetas
2. **Flujo de importación**: se selecciona un registro del Registry → `/api/bedrock/agent-registry/import` → se obtienen los metadatos con `BatchGetDiscoverableRegistryRecord` → se crea el Agent local con `CreateAgent` + `PrepareAgent` + `CreateAgentAlias`
3. **Flujo de publicación**: panel de detalle del Agent → «Publicar en Registry» → `/api/bedrock/agent-registry/publish` → se obtienen los metadatos con `GetAgent` → se registra como registro personalizado con `CreateRegistryRecord`, se espera a que termine la creación y se envía `SubmitRegistryRecordForApproval` (pendiente de aprobación; en un registro de aprobación automática queda aprobado)
### Acceso entre regiones
Según el anuncio de la vista previa, Agent Registry está disponible en 5 regiones (us-east-1, us-west-2, ap-southeast-2, ap-northeast-1, eu-west-1). Si la región de despliegue no es compatible, se especifica una región compatible con el parámetro de contexto de CDK `agentRegistryRegion` para lograr el acceso entre regiones.
- La variable de entorno de Lambda `AGENT_REGISTRY_REGION` controla la región de destino de la conexión
- El ARN del recurso de la política de IAM se limita a la región especificada
- El tiempo de espera entre regiones es de 15 segundos (ampliado desde los 10 segundos predeterminados)
### Aislamiento de fallos
La pestaña Registry está aislada de las demás pestañas mediante un React Error Boundary y un store de Zustand independiente (`useRegistryStore`). Aunque el servicio Registry quede completamente caído, las pestañas Agents, Teams, Shared y Schedules siguen funcionando con normalidad.
### Parámetros de contexto de CDK
| Parámetro | Predeterminado | Descripción |
|-----------|----------|------|
| `enableAgentRegistry` | `false` | Activa la integración con Agent Registry (requiere `enableAgent=true`) |
| `agentRegistryRegion` | Región de despliegue | Región de destino de las invocaciones a la API de Agent Registry |
### Variables de entorno
| Nombre de la variable | Descripción |
|--------|------|
| `ENABLE_AGENT_REGISTRY` | Indicador de activación de la función Registry |
| `AGENT_REGISTRY_REGION` | Región de destino de la conexión a la API de Registry |
---
## 15. Búsqueda RAG multimodal: Integración de Amazon Nova Multimodal Embeddings
### Detalles de implementación
Integra la función de búsqueda multimodal de Amazon Bedrock Knowledge Bases y logra la búsqueda intermodal de texto, imagen, vídeo y audio. Gracias al patrón Embedding Model Registry, añadir un nuevo modelo de embedding solo requiere registrarlo en el catálogo.
### Arquitectura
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
### Patrones de configuración del despliegue
| Combinación de parámetros | Configuración de KB | Modelo de embedding |
|---|---|---|
| `embeddingModel` sin definir / `titan-text-v2` | Una sola KB (solo texto) | titan-embed-text-v2:0 (1024dim) |
| `embeddingModel: nova-multimodal` | Una sola KB (multimodal) | Nova Multimodal Embeddings |
| `multimodalKbMode: dual` | Dos KB en paralelo | titan-text-v2 + nova-multimodal |
### Parámetros de CDK
| Parámetro | Predeterminado | Descripción |
|-----------|----------|------|
| `embeddingModel` | `titan-text-v2` | Modelo de embedding de la KB. Cambiarlo requiere volver a crear la KB y reingerir todos los datos |
| `multimodalKbMode` | `replace` | `replace` (una sola KB) o `dual` (KB solo de texto + KB multimodal en paralelo) |
### Variables de entorno
| Nombre de la variable | Descripción |
|--------|------|
| `EMBEDDING_MODEL` | ID del modelo de embedding en uso |
| `MULTIMODAL_ENABLED` | Activa o desactiva la función multimodal |
| `EMBEDDING_MODEL_DISPLAY_NAME` | Nombre del modelo para mostrar en la UI |
| `DUAL_KB_MODE` | Activa o desactiva el modo Dual KB |
| `BEDROCK_KB_ID_TEXT` | ID de la KB solo de texto (en modo Dual) |
| `BEDROCK_KB_ID_MULTIMODAL` | ID de la KB multimodal (en modo Dual) |
---
## 16. Guardrails Organizational Safeguards: Extensión de Bedrock Guardrails
### Detalles de implementación
Amplía la integración existente de Bedrock Guardrails (parámetro `enableGuardrails`) e implementa lo siguiente: configuración detallada de la intensidad de los filtros de contenido, las políticas de temas y la detección de PII con el parámetro de CDK `guardrailsConfig`; detección y visualización de AWS Organizations Organizational Safeguards; visualización de GuardrailsStatusBadge en las respuestas del chat; integración de registros de intervención, métricas y el panel de CloudWatch; y GuardrailsAdminPanel para administradores.
### Arquitectura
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
### Estrategia de gestión de errores Fail-Open
Ante un fallo del servicio Guardrails se adopta la estrategia Fail-Open, que da prioridad a la disponibilidad de la función de chat.
| Escenario de error | Comportamiento del backend | Visualización en el frontend |
|---|---|---|
| Tiempo de espera de la API de Guardrails (más de 5 s) | Se omite la comprobación y se devuelve tal cual la respuesta del modelo | Insignia ⚠ Comprobación no disponible |
| Error 5xx de la API de Guardrails | Se omite la comprobación y se registra el error | Insignia ⚠ Comprobación no disponible |
| Falla la API de detección de Org Safeguards | Se devuelve solo la información independiente (standalone) | «Guardrails de la organización: no se puede confirmar» |
| Falla el envío de métricas EMF | Se registra el error y el chat continúa | Sin efecto |
### Parámetros de CDK
| Parámetro | Predeterminado | Descripción |
|-----------|----------|------|
| `enableGuardrails` | `false` | Activa Bedrock Guardrails |
| `guardrailsConfig` | *(ninguno)* | Configuración detallada de Guardrails (`contentFilters`, `topicPolicies`, `piiConfig`, `contextualGrounding`) |
### Variables de entorno
| Nombre de la variable | Descripción |
|--------|------|
| `GUARDRAILS_ENABLED` | Activa o desactiva la función Guardrails |
| `GUARDRAIL_ID` | ID del Guardrail creado |
| `GUARDRAIL_VERSION` | Versión del Guardrail |
---
## 17. Chat de voz (Nova Sonic): Conversación por voz con Amazon Nova Sonic
### Detalles de implementación
Implementa la conversación por voz con Amazon Nova Sonic. Recibe la entrada de voz del micrófono del navegador, la convierte de voz a texto con la Converse API de Bedrock, la introduce en el pipeline RAG existente (incluido Permission Filter) y emite simultáneamente texto y voz.
### Arquitectura (Fase 1: basada en REST)
```
Browser (microphone) → POST /api/voice/stream → Bedrock Converse API (speech → text)
                                              → KB/Agent RAG pipeline
                                              → text + audio response → Browser
```
### Componentes principales
| Componente | Descripción |
|-------------|------|
| VoiceButton | Botón de micrófono 🎤 (animación de pulso durante la grabación, atajo Ctrl+Shift+V) |
| WaveformAnimation | Dibujo de la forma de onda basado en Canvas (entrada = azul, salida = verde, compatible con reduced-motion) |
| VoicePlaybackControls | Pausar/reanudar, ajuste de volumen, detener |
| useVoiceSession | Conexión WebSocket, flujo del micrófono, detección de silencio (30 segundos), reconexión automática (hasta 3 veces) |
| useVoiceCapability | Determinación de si la función de voz está disponible (variable de entorno + compatibilidad con el micrófono + permisos) |
### Parámetros de CDK
| Parámetro | Predeterminado | Descripción |
|-----------|----------|------|
| `enableVoiceChat` | `false` | Activa el chat de voz. Concede al Lambda el permiso `bedrock:InvokeModelWithBidirectionalStream` |
### Variables de entorno
| Nombre de la variable | Descripción |
|--------|------|
| `VOICE_CHAT_ENABLED` | Activa o desactiva la función de chat de voz |
| `NOVA_SONIC_MODEL_ID` | ID del modelo Nova Sonic (`amazon.nova-sonic-v1:0`) |
---
## 18. AgentCore Policy: Control del comportamiento de los agentes
### Detalles de implementación
Implementa el control del comportamiento de los agentes con AgentCore Policy. Las políticas se definen en lenguaje natural y limitan en tiempo real el acceso del agente a herramientas, API y servidores MCP. En la versión GA se cambió a una arquitectura Policy Engine + Gateway.
### Arquitectura
```
Before an Agent action → PolicyEvaluationMiddleware → AgentCore Policy API
                         ↓ allowed=true → run the action
                         ↓ allowed=false → block + violation log (EMF)
                         ↓ error → fail-open: continue / fail-closed: block
```
### Componentes principales
| Componente | Descripción |
|-------------|------|
| PolicySection | Sección de configuración de políticas dentro del formulario de creación y edición del Agent |
| PolicyTemplateSelector | 3 tipos de plantilla (prioridad a la seguridad, prioridad al costo, prioridad a la flexibilidad) |
| PolicyDisplay | Visualización de la política en el panel de detalle del Agent (plegable) |
| PolicyBadge | Insignia del estado de aplicación de la política (🛡) |
| PolicyEvaluationMiddleware | Tiempo de espera de 3 segundos, compatible con fail-open/fail-closed |
### Parámetros de CDK
| Parámetro | Predeterminado | Descripción |
|-----------|----------|------|
| `enableAgentPolicy` | `false` | Activa AgentCore Policy (requiere `enableAgent=true`) |
| `policyFailureMode` | `fail-open` | Comportamiento cuando falla la evaluación de la política (`fail-open` / `fail-closed`) |
### Variables de entorno
| Nombre de la variable | Descripción |
|--------|------|
| `AGENT_POLICY_ENABLED` | Activa o desactiva la función AgentCore Policy |
| `POLICY_FAILURE_MODE` | Modo de comportamiento cuando falla la evaluación de la política |
---
## 19. Automatización de operaciones de FSx for ONTAP: Ahorro de trabajo operativo con Lambda + Step Functions
### Descripción general
Configuración independiente que automatiza las operaciones de Amazon FSx for NetApp ONTAP con Lambda + Step Functions.
No se parte de un diseño dirigido por eventos; el control se hace con ejecución periódica de EventBridge Scheduler o desde la aplicación.
Lambda no realiza montajes NFS y opera únicamente con la API REST de ONTAP y la API de FSx for ONTAP.
### Arquitectura
```
EventBridge Scheduler (every 5 min)
  └→ Lambda: capacity_monitor
       ├→ ONTAP REST API: get volume utilization
       ├→ FSx API: get file system capacity
       └→ threshold exceeded → automatic expansion + SNS notification
Manual / API Gateway
  └→ Step Functions: snapmirror-failover
       ├→ Lambda: discover (detect SnapMirror relationships)
       ├→ Lambda: discover_shares (detect CIFS/NFS shares)
       ├→ Lambda: final_transfer → check_transfer (Map: parallel)
       ├→ Lambda: break (SnapMirror break)
       ├→ Lambda: recreate_shares (recreate shares on the DR side)
       └→ Lambda: validate (state validation)
Manual / application
  └→ Lambda: ontap_api_executor
       └→ ONTAP REST API: arbitrary management operations (with security controls)
EventBridge / application
  └→ Lambda: data_preprocessor
       ├→ S3 Access Point: list source data
       ├→ ONTAP REST API: collect metadata (ACLs etc.)
       └→ S3: write processing results
```
### Casos de uso implementados
| # | Caso de uso | Lambda | Disparador |
|---|-------------|--------|---------|
| 1 | Conmutación por error y recuperación de SnapMirror | snapmirror_ops (9 acciones) | Step Functions |
| 2 | Supervisión de capacidad y ampliación automática | capacity_monitor | EventBridge (5 min) |
| 3 | Ejecución de la API de administración de ONTAP | ontap_api_executor | API Gateway / manual |
| 4 | Preprocesamiento de datos para IA/análisis | data_preprocessor | EventBridge / aplicación |
### Decisiones de diseño
| Aspecto | Elección | Motivo |
|------|------|------|
| Dirigido por eventos | **No se usa** | No hacen falta S3 Event Notification ni FPolicy, y la implementación es más sencilla |
| Montaje NFS | **No se usa** | Todas las operaciones de administración son posibles con la API REST de ONTAP y el arranque en frío es más rápido |
| Credenciales | **Secrets Manager** | La contraseña de fsxadmin se gestiona de forma segura y se accede a ella mediante un rol de IAM |
| S3 Access Points | **Se usan como frontera** | El Lambda de preprocesamiento de datos accede a los datos solo a través de S3 Access Points |
### Requisitos de VPC Endpoints
Para que los Lambda dentro de la VPC accedan a las API de AWS, los siguientes VPC Endpoints son obligatorios:
| Servicio | Tipo de endpoint |
|---------|-------------------|
| `com.amazonaws.{region}.secretsmanager` | Interface |
| `com.amazonaws.{region}.fsx` | Interface |
| `com.amazonaws.{region}.monitoring` | Interface |
| `com.amazonaws.{region}.sns` | Interface |
| `com.amazonaws.{region}.s3` | **Gateway** (debe asociarse a la tabla de rutas de la subred del Lambda) |
### Resultados de verificación en el entorno de AWS (2026-05-01)
| Prueba | Resultado | Detalle |
|--------|------|------|
| Despliegue del stack de CFn | ✅ PASS | Todos los recursos se crearon correctamente |
| Conectividad con la API REST de ONTAP | ✅ PASS | ONTAP 9.17.1P4D3, 5/5 pruebas de API superadas |
| capacity_monitor (simulación) | ✅ PASS | Supervisión correcta de FS 1024 GiB + volúmenes |
| capacity_monitor (ampliación real) | ✅ PASS | Se confirmó la ampliación del 20% en 4 volúmenes |
| ontap_api_executor | ✅ PASS | GET /cluster correcto |
| snapmirror_ops (discover) | ✅ PASS | discover + discover_shares correctos |
| SnapMirror E2E (break/resync) | ✅ PASS | 11/11 pruebas (create→transfer→break→resync→cleanup) |
| Step Functions | ✅ PASS | Discover → DiscoverShares → Done: SUCCEEDED |
| EventBridge Scheduler | ✅ PASS | Se confirmó la ejecución automática cada 5 minutos (CloudWatch Logs) |
| data_preprocessor (S3 Access Points de FSx for ONTAP) | ✅ PASS | scan (5 archivos .md), collect_metadata, generate_tasks |
### Conocimientos obtenidos en la verificación
- **El VPC Endpoint de tipo Gateway de S3 es obligatorio**: es necesario para el acceso a través de S3 Access Points de FSx for ONTAP. Debe asociarse a la tabla de rutas de la subred del Lambda
- **Sincronización de la contraseña de fsxadmin**: el valor de Secrets Manager debe coincidir con la contraseña real de FSx for ONTAP
- **Transferencia inicial de SnapMirror**: tras crear la relación hay que iniciar explícitamente la transferencia inicial con un POST a `/transfers`
- **Métricas de CloudWatch**: a veces no se puede obtener StorageCapacityUtilization → se recurre a la API de ONTAP
### Salvaguardas de supervisión de capacidad
| Parámetro | Predeterminado | Uso |
|-----------|-----------|------|
| `DRY_RUN` | `true` | Valor predeterminado seguro: solo registra, sin ejecutar |
| `MAX_GROW_PER_ACTION_PCT` | 50% | Porcentaje máximo de ampliación por vez |
| `MAX_GROW_PER_DAY_GIB` | 500 GiB | Cantidad máxima de ampliación por día |
### Verificación TLS
La verificación del certificado TLS está activada de forma predeterminada (`ONTAP_VERIFY_SSL=true`). En producción se especifica el paquete de CA con `ONTAP_CA_CERT_PATH`. En laboratorio/PoC se define explícitamente `ONTAP_VERIFY_SSL=false`.
### Pruebas
38 pruebas unitarias: modo de verificación TLS, doble ruta de inicialización de SnapMirror (10 acciones), salvaguardas de capacidad, operaciones de S3 Access Points.
### Costo
| Componente | Mensual |
|--------------|------|
| Lambda (las 4 funciones) | ~$1.65 |
| Step Functions | ~$0.05 |
| EventBridge Scheduler | ~$0.00 |
| Secrets Manager | ~$0.40 |
| CloudWatch Logs | ~$0.50 |
| **Total** | **~$2.60** |
### 19.1 Convertir los flujos de trabajo existentes en herramientas de un agente de IA (AgentCore Gateway + conector de Step Functions)
Los flujos de trabajo de Step Functions anteriores se pueden exponer como herramientas de un agente de IA a través de Amazon Bedrock
AgentCore Gateway sin modificar la máquina de estados. Con el conector de Step Functions del Gateway
(`connectorId: "states"`), la definición de las herramientas, la autorización y las máquinas de estados que se pueden ejecutar se gestionan juntas en el Gateway, y no hace falta escribir aparte un Lambda ni un servidor MCP.
El agente se encarga de las decisiones (cuándo ejecutar y qué introducir), y la máquina de estados impone el procedimiento (qué pasos se ejecutan y en qué orden). Lo que debe cumplirse sin falta, como las ramas de aprobación y los registros de auditoría, puede quedarse en el flujo de trabajo.
**[documented]** El conector puede exponer 10 operaciones, y `StartExecution` / `StartSyncExecution` / `ListExecutions` / `DescribeStateMachine` fijan la máquina de estados al crear el destino (el ARN fijado no aparece en el esquema de la herramienta y no se puede sustituir). Fuente:
https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-target-connector-step-functions.html
#### Criterio de diseño (este repositorio)
La conmutación por error de DR es un cambio irreversible, por lo que la protección se divide en 3 capas.
| Capa | Contenido |
|----|------|
| Alcance | De forma predeterminada solo 4 operaciones de lectura (`DescribeStateMachine` / `ListExecutions` / `DescribeExecution` / `GetExecutionHistory`). Sin efectos secundarios |
| opt-in | La escritura (`StartExecution` / `StopExecution`) se activa explícitamente con `enableSfnWriteOps=true` |
| Cedar | Con el opt-in de escritura, Policy Engine permite iniciar y detener solo a los llamadores con un rol limitado (`sfnWriteOpsRolePattern`). Si no se especifica el patrón, se deniega a todos los roles |
El Gateway se crea aparte del Gateway de búsqueda de KB (`DemoSfnToolsGatewayStack`). Como los destinos comparten el
rol de servicio, la separación evita que las operaciones de DR convivan con las herramientas de búsqueda de KB bajo el mismo rol.
Las máquinas de estados son STANDARD, por lo que no se usa `StartSyncExecution`, exclusivo de Express, y se trabaja con el patrón asíncrono
`StartExecution` + `DescribeExecution`. Las operaciones de task token (`SendTask*`) no
se exponen.
#### Activación
```bash
npx cdk deploy perm-rag-demo-demo-SfnToolsGateway --require-approval never \
  -c enableSfnTools=true \
  -c sfnFailoverArn=arn:aws:states:<region>:<account>:stateMachine:<standard-workflow>
# To enable write ops for an operator role only:
#   -c enableSfnWriteOps=true -c sfnWriteOpsRolePattern=snapmirror-operator
```
El ARN de la máquina de estados se pasa por contexto. `automation/fsxn-ops` es un stack de SAM / CFn aparte, y
como su salida no lleva CFn Export, no se puede usar `Fn.importValue`.
#### Resultados de la verificación
| Elemento | Resultado |
|------|------|
| Aceptación de `connectorId: "states"` (creación de Gateway + Target) | **[verified 2026-10-31 / ap-northeast-1]** Se desplegó en modo de solo lectura y llegó a CREATE_COMPLETE |
| `tools/list` expone las 4 herramientas de lectura | **[verified 2026-10-31 / ap-northeast-1]** Formato `<target>___<operation>`. El ARN fijado desaparece del esquema |
| tool call de `DescribeStateMachine` | **[verified 2026-10-31 / ap-northeast-1]** `isError: False`, se obtuvieron los metadatos de la máquina de estados STANDARD fijada |
| Comportamiento real de la escritura (`StartExecution`) | **[hypothesis]** El flujo de trabajo real tiene efectos secundarios, por lo que **no verificado** |
| Ruta de denegación de Cedar `ENFORCE` | **[hypothesis]** Va unida a la verificación de escritura, por lo que **no verificado** |
| Caracteres ilegibles en la entrada en japonés | **[field-observation]** Observado en otro informe. La lectura no tiene una ruta de entrada en japonés, por lo que queda **reproducción no confirmada** |
#### Agente de ejemplo
Un ejemplo de invocación desde el lado del agente está en [`examples/sfn-agentcore-gateway/`](../../examples/sfn-agentcore-gateway/README.md)
(Strands Agents, independiente). Muestra cómo dar el esquema de entrada en el prompt del sistema y cómo restringir las herramientas
a `snapmirror*`.
### Archivos relacionados
| Archivo | Contenido |
|---------|------|
| `lib/stacks/demo/demo-sfn-tools-gateway-stack.ts` | Gateway de herramientas de Step Functions (stack dedicado) |
| `examples/sfn-agentcore-gateway/` | Agente de ejemplo de Strands |
| `automation/fsxn-ops/stepfunctions/snapmirror-failover.asl.json` | ASL de conmutación por error |
| `automation/fsxn-ops/stepfunctions/snapmirror-failback.asl.json` | ASL de recuperación (failback) |
| `automation/fsxn-ops/lambda/capacity_monitor/handler.py` | Supervisión de capacidad |
| `automation/fsxn-ops/lambda/ontap_api_executor/handler.py` | Ejecución genérica de API |
| `automation/fsxn-ops/lambda/snapmirror_ops/handler.py` | Operaciones de SnapMirror |
| `automation/fsxn-ops/lambda/data_preprocessor/handler.py` | Preprocesamiento de datos |
| `automation/fsxn-ops/cfn/fsxn-ops-stack.yaml` | Plantilla de CFn integrada |
| `automation/fsxn-ops/docs/why-this-makes-fsxn-easier.md` | Por qué simplifica el trabajo |
| `automation/fsxn-ops/docs/aws-verification-report.md` | Informe de verificación en AWS |
## 20. Herramientas: Traducción, corrección, generación de diagramas, extracción web, generación de imágenes y casos de uso
### Detalles de implementación
En `/genai/tools` se reúnen herramientas que permiten también trabajos que no se basan en documentos. Se abren desde la categoría «Herramientas» de la lista de tarjetas del modo KB y desde la navegación superior.
| Herramienta | Contenido | Entrada |
|--------|------|------|
| Traducción | Traduce a 13 idiomas. Se puede especificar el estilo (como el original, formal, informal) y notas sobre los términos | Texto o documento interno |
| Corrección | Señala erratas, errores gramaticales e inconsistencias de notación (notación original, propuesta de corrección, motivo) y devuelve el texto completo corregido | Texto o documento interno |
| Generación de diagramas | Genera con Mermaid 9 tipos de diagramas, como diagramas de flujo, y los dibuja en pantalla. Se pueden guardar el SVG y el código de Mermaid | Texto o documento interno |
| Extracción web | Extrae el texto de la página de una URL y hace un resumen, extrae el cuerpo o responde a una pregunta | URL |
| Generación de imágenes | Genera una imagen a partir de texto, la muestra en pantalla y permite descargarla. Un modelo de texto puede pensar el prompt. Si se entrega una imagen de origen, se genera a partir de ella. Desactivada de forma predeterminada | Prompt, o imagen de origen y prompt |
| Flujo | Invoca un flujo de Bedrock Flows registrado por un administrador. No invoca flujos que incluyan nodos que lean datos internos o escriban hacia el exterior. Desactivado de forma predeterminada | Texto |
| Mis casos de uso | Guarda plantillas de prompts y las reutiliza como tarjetas. También se pueden añadir documentos internos a la entrada. Se pueden exportar e importar en JSON y, si se activa, compartir con otros usuarios | Texto |
El modelo de texto es el de `TOOLS_MODEL_ID` cuando está definido, y si no, la capa ligera del catálogo de modelos ([§21](#21-selección-de-modelos--modelos-decididos-en-tiempo-de-ejecución-desde-la-api-de-bedrock)). En Tokio, el 2026-11-15, era `jp.anthropic.claude-haiku-5-5`.
### Permisos y seguridad
- **Cuando se usan documentos internos como entrada**: se busca en Knowledge Base y solo los documentos que pasan el mismo `filterByPermissions` (`sid-filter.ts`) que el modo KB se entregan al modelo. No se devuelven ni se entregan al modelo el nombre, el SID ni el texto de los documentos que el usuario no puede leer. Las pruebas comprueban, en traducción, corrección, generación de diagramas y casos de uso, que no hay rastro de documentos no legibles en la entrada del modelo
- **Extracción web (contra SSRF)**: como la página se obtiene desde el Lambda de WebApp, se rechaza lo siguiente
  - Esquemas distintos de http / https, puertos no predeterminados, URL que contienen credenciales, `localhost` y `.internal`
  - Hosts cuya resolución de nombres incluya aunque sea una dirección no pública (privada, de enlace local, `169.254.169.254` de metadatos, local única de IPv6, formato de proyección IPv4)
  La conexión se fija a la dirección comprobada (no se puede sustituir con una nueva resolución de DNS), y las redirecciones se limitan a 3, comprobándose de nuevo en cada paso. El tiempo de espera es de 10 segundos y el límite de 2 MB
- **Casos de uso**: se guardan por usuario (la clave es el usuario de la sesión) en DynamoDB `${prefix}-user-use-cases`. Los de otros usuarios que no se han compartido no aparecen en la lista y no se pueden ejecutar aunque se indique el ID
- **Flujo** (`-c flows='[{"flowId":"…","aliasId":"…","name":"…","description":"…"}]'`, desactivado de forma predeterminada): el motivo y las decisiones están en el [modelo de amenazas de MCP y Flows](../mcp-flows-threat-model.md). En cada invocación se lee la definición de la versión a la que apunta el alias y se comprueba que está formada solo por entrada, salida, prompt, condición, iteración, agregación y repetición (incluidos los nodos internos); si el flujo contiene otros nodos no se invoca y se devuelve 400. A la pantalla solo se le entrega el nombre y la descripción del flujo, no el ID. Al rol de la aplicación web solo se le conceden `InvokeFlow` y `GetFlowAlias` sobre los alias registrados, y `GetFlowVersion` sobre los flujos registrados
- **Compartir casos de uso** (`-c enableUseCaseSharing=true`, desactivado de forma predeterminada): un caso de uso que su propietario marca como «compartir» aparece en la lista de todos los usuarios que han iniciado sesión, que pueden ejecutarlo y copiarlo. Solo el propietario puede editarlo y eliminarlo, y si otro usuario intenta guardar o eliminar con el ID del propietario no surte efecto (la clave es siempre el usuario de la sesión). El propietario no aparece en la lista (solo se devuelve si es propio o no). Al ejecutar un caso de uso que usa documentos internos, se buscan los documentos que puede leer **quien lo ejecuta**, y no se usan los permisos del propietario. Un usuario con el rol de administrador puede dejar de compartir cualquier elemento (el caso de uso sigue privado en manos de su propietario). Solo los elementos compartidos entran en el índice disperso `shared-index`, y la lista consulta este índice una vez (hasta 200 elementos). Al volver a desactivar el indicador, se detienen la lista de compartidos y la ejecución por otros usuarios, y la marca de compartido de cada elemento se conserva
- **Exportar e importar**: los casos de uso propios se exportan a JSON (`format: "rag-use-cases"`, `version: 1`). El contenido es solo el nombre, la descripción, la plantilla y si se usan documentos internos; no incluye usuario, ID ni fecha y hora. La importación admite hasta 50 elementos por archivo y hasta 1 MB, y todos se convierten en casos de uso privados nuevos. Si uno solo no es válido no se escribe nada (una sola transacción), y si al importar se superaran los 50 por usuario también se rechaza
- **Generación de imágenes**: se activa con `-c enableImageGeneration=true`. La región es `imageGenerationRegion` (predeterminada `us-west-2`) y el modelo es `imageGenerationModelId` (predeterminado `stability.stable-image-core-v1:1`). Si la región está fuera de Japón, la pantalla muestra «El prompt y la imagen generada se procesan fuera de Japón»
  - **Pensar el prompt**: a partir de la idea de la imagen que se quiere crear (en cualquier idioma, hasta 2000 caracteres), un modelo de texto (el mismo de las herramientas, procesado en esta región) escribe el prompt en inglés, los elementos que no se quieren incluir y el motivo de la elección. No se invoca el modelo de imágenes. La entrada se envuelve en `<input>` y en el system se indica que no se sigan las instrucciones que contenga
  - **Imagen de origen**: si se entrega una imagen PNG, JPEG o WebP (hasta 3 MB), se crea una imagen nueva a partir de ella y del prompt. Como Stable Image Core solo acepta texto, solo en este caso se invoca `imageToImageModelId` (predeterminado `stability.sd3-5-large-v1:0`) con `mode: image-to-image` en la misma región. Se puede elegir el grado de cambio (`strength`, de 0 a 1, predeterminado 0,6) y la relación de aspecto sigue la de la imagen de origen. Antes de invocar el modelo se lee desde el inicio del archivo el formato y el número de píxeles de alto y ancho, y se rechazan las imágenes con menos de 64 píxeles por lado o más de 9.437.184 píxeles. Estos dos valores son los de la documentación del servicio de imágenes de Stability, y no se ha comprobado que SD3.5 Large de Bedrock tenga el mismo límite. Los 3 MB se fijaron para que el cuerpo en base64 quepa en el límite de la solicitud de Lambda (6 MB). La pantalla indica también que la imagen de origen se procesa fuera de Japón
**[verified 2026-11-14 / ap-northeast-1, us-west-2 and 12 other Regions]** La región de Tokio no tiene modelos que produzcan imágenes (`list-foundation-models --by-output-modality IMAGE` devuelve 0 resultados). Los modelos que crean imágenes a partir de texto (Stable Image Core / Ultra, SD3.5 Large) existen, entre las regiones comprobadas, solo en us-west-2, únicamente bajo demanda y sin perfil de inferencia. Las regiones comprobadas son us-east-1, us-east-2, us-west-2, eu-west-1, eu-central-1, eu-west-3, ap-southeast-1, ap-southeast-2, ap-northeast-1 a 3, ap-south-1, ca-central-1 y sa-east-1. Por eso el valor predeterminado es us-west-2. **[documented]** Amazon Nova Canvas y Nova Reel llegaron al fin de su vida útil (EOL) el 2026-09-30, y Titan Image Generator también ha dejado de ofrecerse ([tarjeta del modelo de Bedrock](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-canvas.html))
### Archivos de implementación
| Archivo | Función |
|---------|------|
| `docker/nextjs/src/lib/genu-tools/` | Prompts, invocación de Converse, obtención de documentos, obtención web, imágenes y casos de uso |
| `docker/nextjs/src/app/api/tools/` | `/api/tools/<tool>`, `/api/tools/use-cases`, `/api/tools/config`. Sin sesión, 401 |
| `docker/nextjs/src/components/tools/` | Pantalla (`ToolsWorkspace.tsx`) y dibujo de Mermaid (`MermaidView.tsx`, securityLevel `strict`) |
| `lib/stacks/demo/demo-webapp-stack.ts` | Tabla de casos de uso e índice de compartidos, variables de entorno, IAM |
---
## 21. Selección de modelos: Modelos decididos en tiempo de ejecución desde la API de Bedrock
**Conclusión**: el código de la aplicación no contiene ID de modelos. Qué modelos existen, cómo se invocan, cuál es más reciente y si se pueden usar se determina en tiempo de ejecución desde la API de Bedrock de esa región. La publicación de modelos nuevos y la retirada de los antiguos se reflejan sin cambiar el código.
| Qué se decide | Origen de la información |
|---|---|
| Modelos que se muestran en la lista | Los ACTIVE de `ListFoundationModels` (los LEGACY no se muestran) |
| Orden de novedad | `modelLifecycle.startOfLifeTime` |
| ID que se usa para invocar | El ID del modelo si es bajo demanda; si no, el perfil de `ListInferenceProfiles` |
| Si se puede seleccionar | `GetFoundationModelAvailability` y el AccessDenied de la invocación real |
- **Capas (tier)**: son 5: ligera, estándar, de alto rendimiento, de respaldo y de voz, y cada una se especifica con un patrón de familia (como `anthropic.claude-*sonnet*`). Cada capa corresponde al modelo ACTIVE más reciente de esa familia. Usan estas capas Smart Routing, las herramientas, el valor predeterminado de los agentes, el respaldo de KB, la descripción de imágenes y la voz. Se especifican con `modelFamily*` en el contexto de CDK
- **Cómo se elige el perfil de inferencia**: el valor predeterminado (`modelProfilePreference=nearest`) es el que tiene menos regiones de destino. En Tokio el orden es bajo demanda, `jp.`, `apac.` y `global.`. Si se especifica `global`, se usa el perfil `global.` cuando existe. Los modelos que se invocan con `global.` se marcan con `global` en la pantalla de selección
- **Prioridad al procesamiento dentro de Japón**: de forma predeterminada, al elegir el modelo de una capa se prefieren los modelos invocables dentro de la región o con `jp.`/`apac.` antes que los que solo se pueden invocar con `global.`. La novedad se compara dentro de ese grupo. En Tokio, el 2026-11-15, Sonnet 5.5 y Sonnet 5 solo tienen `global.`, por lo que la capa estándar es `jp.anthropic.claude-sonnet-4-6`. Si una familia solo tiene modelos `global.`, se usa ese. Si se especifica `global`, se elige solo por novedad
- **Modelos retirados**: aunque una configuración guardada o la definición de un agente apunte a un modelo LEGACY o a un ID que no está en la lista, se invoca sustituyéndolo por el modelo más reciente de la capa de la misma familia
- **Modelos que requieren solicitud**: se muestran en la lista pero no se pueden seleccionar. Como hay modelos que se pueden invocar aunque `agreementAvailability` sea `NOT_AVAILABLE` (se comprobó el 2026-11-15 en ap-northeast-1 invocando Opus 4.8 y Haiku 5.5), este valor por sí solo no impide seleccionarlos
- **Caché**: 1 hora (`MODEL_CATALOG_TTL_SECONDS`). Si falla la actualización, se usa el resultado anterior
- **Lo que se decide a mano**: solo la familia de cada capa y los modelos cuyo valor se necesita en el despliegue (el modelo inicial de Bedrock Agents (Classic), la configuración inicial de AgentCore Optimization, el modelo de embedding y el modelo de imágenes). `make model-ids` falla si se escribe un ID de modelo en cualquier otro lugar
**Alcance**: las reglas de selección se prueban con la respuesta de la API registrada el 2026-11-15 en ap-northeast-1 (`docker/nextjs/src/__tests__/model-catalog/tokyo-2026-11-15.json`). El 2026-11-15 se desplegó en ap-northeast-1 y se comprobó en la pantalla y con la API ([Evaluación §3.7](evaluation.md)).
## 22. PWA: Instalación y página sin conexión
La aplicación web se puede instalar en la pantalla de inicio o en el PC y, cuando se corta la red, muestra una página que indica que se compruebe la conexión. No requiere configuración (siempre activa en la compilación de producción).
| Elemento | Contenido |
|---|---|
| `public/manifest.json` | Nombre, colores y 3 iconos (192, 512 y 512 maskable). Antes `icons` estaba vacío y no se cumplían las condiciones de instalación. Se eliminó `share_target`, que apuntaba a un `/chatbot` inexistente |
| `public/sw.js` | Service worker. Solo se guardan en caché **archivos con el mismo contenido para todos los usuarios**: `/_next/static/` (artefactos de compilación cuyo nombre cambia con el contenido, hasta 150), `/icons/` y `/offline.html` |
| `public/offline.html` | Aviso que se muestra cuando la carga de una página termina por un fallo de red (en japonés y en inglés; indica expresamente que no se guarda nada) |
| `ServiceWorkerRegister` | Registra `/sw.js` solo en la compilación de producción. No lo registra en `next dev` |
**Lo que no se guarda en caché**: respuestas de API, autenticación, páginas (HTML), solicitudes a otros orígenes y cualquier método distinto de GET. Las páginas y la API usan solo la red. Aunque la siguiente persona use el mismo navegador, las preguntas, respuestas y fragmentos de documentos del usuario anterior no están en Cache Storage. No hace falta un proceso de borrado al cerrar sesión porque nunca se guardan. Un cambio que guarde en caché páginas o respuestas de API solo se incorporará junto con un diseño que separe la caché por usuario y la borre al cerrar sesión (también está escrito al comienzo de `public/sw.js`).
**Comportamiento sin conexión**: aunque la página se haya abierto una vez, si no hay red se muestra la página de aviso y no el contenido (no existe una función que muestre respuestas antiguas).
**Relación con la retención de mensajes (`message-queue.ts`)**: `registerBackgroundSync()` registra `sync-messages`, pero el service worker no tiene un procesamiento de `sync`, y `useMessageQueue`, que lo invoca, no se usa desde ninguna pantalla. No se tocó en este cambio.
**Actualización**: cuando cambia `public/sw.js`, el navegador lo sustituye en la siguiente carga (la Function URL usa `cache-control: public, max-age=0` y la caché de CloudFront está desactivada). La versión de la caché es `CACHE_NAME` (`rag-static-v1`), y al subirla se borra la caché antigua.
## Estado de implementación de las API
| Función | Backend→AWS SDK | Método de implementación | Acción en GA |
|------|-------------------|---------|-----------|
| Agent Registry | AWS SDK (`@aws-sdk/client-agent-registry`, `-control`) | `registry-client.ts` → API del espacio de nombres `agent-registry` | Ya sustituido desde HTTP firmado con SigV4 del espacio de nombres anterior |
| RAG multimodal | AWS SDK v3 | `BedrockAgentRuntimeClient` + `RetrieveCommand` | No requiere acción (implementación completa) |
| Guardrails | AWS SDK v3 | `BedrockClient` + `ListGuardrailsCommand` / `GetGuardrailCommand` | No requiere acción (implementación completa) |
| Episodic Memory | AWS SDK v3 | `BedrockAgentCoreClient` + `RetrieveMemoryRecordsCommand` | No requiere acción (implementación completa) |
| Voice Chat | REST + Converse API | `BedrockRuntimeClient` + `ConverseCommand` → pipeline RAG | Fase 2: WebSocket + `InvokeModelWithBidirectionalStream` |
| AgentCore Policy | HTTP firmado con SigV4 | `callAgentPolicyAPI` → Bedrock REST API | Sustituir por comandos del SDK |
## Arquitectura general del sistema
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
### Configuración de stacks de CDK (7 stacks)
| # | Stack | Región | Recursos principales |
|---|---------|-----------|-------------|
| 1 | WafStack | us-east-1 | WAF WebACL, conjunto de IP |
| 2 | NetworkingStack | ap-northeast-1 | VPC, subredes, grupos de seguridad, VPC endpoints (opcional) |
| 3 | SecurityStack | ap-northeast-1 | Cognito User Pool, Client, SAML IdP + Cognito Domain (con AD Federation activado), AD Sync Lambda (opcional) |
| 4 | StorageStack | ap-northeast-1 | FSx for ONTAP + SVM + Volume, S3, DynamoDB×2, AD, cifrado KMS (opcional), CloudTrail (opcional) |
| 5 | AIStack | ap-northeast-1 | Bedrock KB, S3 Vectors / OpenSearch Serverless (se elige con `vectorStoreType`), Bedrock Guardrails (opcional) |
| 6 | WebAppStack | ap-northeast-1 | Lambda (Docker), CloudFront, Permission Filter Lambda (opcional), MonitoringConstruct (opcional) |
| 7 | EmbeddingStack (opcional) | ap-northeast-1 | EC2, ECR, obtención automática de ACL de ONTAP (opcional) |
### Lista de parámetros de contexto de CDK
| Parámetro | Fase | Predeterminado | Descripción |
|-----------|-------|----------|------|
| `enableEmbeddingServer` | - | `false` | Activa el servidor de Embedding |
| `ontapMgmtIp` | 2 | (ninguno) | IP de administración de ONTAP (obtención automática de ACL) |
| `ontapSvmUuid` | 2 | (ninguno) | UUID de la SVM (obtención automática de ACL) |
| `useS3AccessPoint` | 2 | `false` | Usa S3 Access Points como origen de datos de KB |
| `usePermissionFilterLambda` | 3 | `false` | Activa Permission Filter Lambda |
| `enableGuardrails` | 4 | `false` | Activa Bedrock Guardrails |
| `guardrailsConfig` | 4 | (ninguno) | Configuración detallada de Guardrails (`contentFilters`, `topicPolicies`, `piiConfig`, `contextualGrounding`). Solo es efectivo con `enableGuardrails=true` |
| `enableKmsEncryption` | 4 | `false` | Cifrado KMS (S3, DynamoDB) |
| `enableCloudTrail` | 4 | `false` | Registros de auditoría de CloudTrail |
| `enableVpcEndpoints` | 4 | `false` | VPC endpoints (Bedrock, SSM, etc.) |
| `enableMonitoring` | - | `false` | Panel de CloudWatch + alertas de SNS + supervisión de EventBridge |
| `monitoringEmail` | - | (ninguno) | Dirección de correo de destino de las notificaciones de alerta |
| `enableAgentCoreMemory` | - | `false` | Activa AgentCore Memory (memoria a corto y largo plazo) (requiere `enableAgent=true`) |
| `enableEpisodicMemory` | - | `false` | Activa la memoria episódica (requiere `enableAgentCoreMemory=true`) |
| `enableAgentCoreObservability` | - | `false` | Integra las métricas de AgentCore Runtime en el panel |
| `enableAdvancedPermissions` | - | `false` | Control de acceso basado en el tiempo + registro de auditoría de decisiones de permisos |
| `enableAgentRegistry` | - | `false` | Integración con Agent Registry (añade la pestaña Registry a Agent Directory) |
| `agentRegistryRegion` | - | Región de despliegue | Región de destino de las invocaciones a la API de Agent Registry |
| `agentRegistryArn` | - | (ninguno) | ARN del registro (`arn:aws:agent-registry:<region>:<account>:registry/<id>`. Hay que crearlo antes con `aws agent-registry-control create-registry`. Si se especifica, el permiso de IAM también se limita a este registro) |
| `embeddingModel` | - | `titan-text-v2` | Modelo de embedding de la KB (`titan-text-v2` / `nova-multimodal`) |
| `multimodalKbMode` | - | `replace` | Modo de KB multimodal (`replace` / `dual`) |
| `enableVoiceChat` | - | `false` | Activa el chat de voz (Amazon Nova Sonic) |
| `enableAgentPolicy` | - | `false` | Activa AgentCore Policy (control del comportamiento de los agentes) |
| `policyFailureMode` | - | `fail-open` | Comportamiento cuando falla la evaluación de la política (`fail-open` / `fail-closed`) |
