# Guía de Arquitectura de S3 Vectors + Filtrado SID

**🌐 Language:** [日本語](../s3-vectors-sid-architecture-guide.md) | [English](../en/s3-vectors-sid-architecture-guide.md) | [한국어](../ko/s3-vectors-sid-architecture-guide.md) | [简体中文](../zh-CN/s3-vectors-sid-architecture-guide.md) | [繁體中文](../zh-TW/s3-vectors-sid-architecture-guide.md) | [Français](../fr/s3-vectors-sid-architecture-guide.md) | [Deutsch](../de/s3-vectors-sid-architecture-guide.md) | **Español**

**Creado**: 2026-03-29
**Entorno de verificación**: ap-northeast-1 (Tokio)
**Estado**: Despliegue CDK verificado, filtrado SID verificado

---

## Descripción general

Este documento resume las decisiones arquitectónicas para adoptar Amazon S3 Vectors como almacén vectorial para un sistema RAG con permisos, junto con patrones de integración para control de acceso basado en SID. Incluye resultados de verificación y recomendaciones en respuesta a comentarios de expertos.

---

## Evaluación de patrones de filtrado SID

### Enfoque actual en este sistema

Este sistema utiliza la API Bedrock KB Retrieve para realizar búsquedas vectoriales y coincide el campo `allowed_group_sids` en los metadatos devueltos en el lado de la aplicación. Este enfoque es agnóstico al almacén vectorial.

```
Bedrock KB Retrieve API → Resultados de búsqueda + Metadatos (allowed_group_sids)
→ Coincidencia en el lado de la aplicación: SID del usuario ∩ SID del documento
→ Llamar a Converse API solo con documentos coincidentes
```

### Patrón A: Adjuntar SID como metadatos filtrables (Patrón recomendado)

Dado que todos los metadatos en S3 Vectors son filtrables por defecto, `allowed_group_sids` puede filtrarse sin configuración adicional.

#### Aplicación en este sistema

Dado que este sistema accede a S3 Vectors a través de Bedrock KB, el parámetro de filtro `QueryVectors` no puede controlarse directamente. La API Bedrock KB Retrieve realiza la búsqueda vectorial y devuelve resultados incluyendo metadatos. El filtrado SID se realiza en el lado de la aplicación.

Ventajas de este enfoque:
- La API Bedrock KB Retrieve es agnóstica al almacén vectorial, por lo que el mismo código de aplicación funciona tanto con S3 Vectors como con AOSS
- `allowed_group_sids` de `.metadata.json` se almacena y devuelve tal cual como metadatos
- La lógica de filtrado SID del lado de la aplicación (`route.ts`) no requiere cambios

#### Respuesta a comentarios de expertos

> Por favor, asegúrese mediante pruebas de que la aplicación siempre aplica el filtro SID. El filtro de metadatos de S3 Vectors es conveniente, pero no es un sustituto del control de acceso en sí.

Este sistema asegura esto mediante lo siguiente:
1. El filtrado SID está integrado en la ruta de la API KB Retrieve (`route.ts`) y no puede ser evitado
2. Si la información SID no puede recuperarse de DynamoDB, todos los documentos son denegados (principio Fail-Closed)
3. Las pruebas basadas en propiedades (Propiedad 5) han verificado la independencia del almacén vectorial del filtrado SID

### Patrón B: Separación de índices por SID/Inquilino

#### Evaluación para este sistema

Los SIDs en este sistema son SIDs de grupo basados en ACL NTFS de Active Directory, y se asignan múltiples SIDs por documento (ej., `["S-1-5-21-...-512", "S-1-1-0"]`). La separación de índices por SID es inapropiada por las siguientes razones:

1. **Relaciones SID de muchos a muchos**: Un solo documento pertenece a múltiples grupos SID, y un solo usuario tiene múltiples SIDs. La separación de índices requeriría almacenamiento duplicado de documentos
2. **Cambios dinámicos en el conteo de SIDs**: El número de SIDs fluctúa a medida que se agregan o modifican grupos AD. La gestión de índices se vuelve compleja
3. **Límite de 10.000 índices/bucket**: En entornos AD grandes, el número de SIDs puede acercarse a este límite

#### Consideración de un diseño híbrido

Como señalaron los expertos, un diseño híbrido que separa los índices por inquilino o por usuario y aplica el filtro SID dentro de cada índice es válido. Este sistema asume un único inquilino (un único entorno AD), por lo que por ahora no es necesaria la separación de índices. Se considerará al ampliar a múltiples inquilinos.

---

## Resultados de verificación de la lista de verificación de migración

### 1. Verificación de modelo de Embedding / Dimensión / Métrica

| Elemento | Actual (AOSS) | S3 Vectors | Compatibilidad |
|----------|---------------|-----------|----------------|
| Modelo de Embedding | Amazon Titan Embed Text v2 | Igual | ✅ |
| Dimensión | 1024 | 1024 | ✅ |
| Métrica de distancia | l2 (AOSS/faiss) | cosine (S3 Vectors) | ⚠ Necesita verificación |
| Tipo de datos | - | float32 (requerido) | ✅ |

> **Nota**: el AOSS actual usa l2 (distancia euclidiana) y S3 Vectors usa cosine. Bedrock KB gestiona la coherencia entre embedding y métrica, por lo que el acceso a través de KB no presenta problemas. Sin embargo, al usar directamente la API de S3 Vectors hay que tener en cuenta la diferencia de métrica. S3 Vectors no permite cambiar la dimensión ni la métrica después de crear el índice.

### 2. Diseño de metadatos

| Clave de metadatos | Propósito | Filtrable | Notas |
|--------------------|-----------|-----------|-------|
| `allowed_group_sids` | Filtrado SID | non-filterable recomendado | El filtro de S3 Vectors no es necesario ya que el filtrado del lado de la aplicación se realiza a través de la API Bedrock KB Retrieve |
| `access_level` | Visualización de nivel de acceso | non-filterable recomendado | Para visualización en UI |
| `doc_type` | Tipo de documento | non-filterable recomendado | Para filtrado futuro |

#### Restricciones de metadatos de S3 Vectors (Valores reales descubiertos durante la verificación)

| Restricción | Valor nominal | Valor efectivo con Bedrock KB | Mitigación |
|------------|---------------|-------------------------------|------------|
| Metadatos filtrables | 2KB/vector | **Metadatos personalizados hasta 1KB** (1KB restante consumido por metadatos internos de Bedrock KB) | Minimizar metadatos personalizados |
| Claves de metadatos non-filterable | Máx 10 claves/índice | 10 claves (7 claves de Bedrock KB + 3 claves personalizadas) | Priorizar claves auto de Bedrock KB como non-filterable |
| Total de claves de metadatos | Máx 50 claves/vector | 35 claves (al usar Bedrock KB) | Sin problema |

#### Claves de metadatos que Bedrock KB asigna automáticamente

Bedrock KB almacena automáticamente las siguientes claves en S3 Vectors. Si no se incluyen en `nonFilterableMetadataKeys`, se tratan como filtrables y consumen el límite de 2KB.

| Clave | Descripción | non-filterable recomendado |
|-------|-------------|----------------------------|
| `x-amz-bedrock-kb-source-file-modality` | Tipo de archivo (TEXT, etc.) | ✅ |
| `x-amz-bedrock-kb-chunk-id` | ID del fragmento (UUID) | ✅ |
| `x-amz-bedrock-kb-data-source-id` | ID de la fuente de datos | ✅ |
| `x-amz-bedrock-kb-source-uri` | URI de origen | ✅ |
| `x-amz-bedrock-kb-document-page-number` | Número de página del PDF | ✅ |
| `AMAZON_BEDROCK_TEXT` | Texto del fragmento | ✅ |
| `AMAZON_BEDROCK_METADATA` | Metadatos del fragmento | ✅ |

La indicación de declarar `AMAZON_BEDROCK_TEXT` y `AMAZON_BEDROCK_METADATA` como non-filterable está en la [documentación de Bedrock sobre fragmentación](https://docs.aws.amazon.com/bedrock/latest/userguide/kb-chunking.html).

> **Importante**: los metadatos filtrables pueden superar los 2KB, por ejemplo con los metadatos de número de página de archivos PDF. Incluya todas las claves automáticas de Bedrock KB en `nonFilterableMetadataKeys` y declare también los metadatos personalizados como non-filterable siempre que sea posible.

### 3. Verificación previa de permisos insuficientes

Acciones IAM requeridas confirmadas mediante verificación:

```
KB Role (para Bedrock KB):
  s3vectors:QueryVectors   ← Requerido para búsqueda
  s3vectors:PutVectors     ← Requerido para sincronización de datos
  s3vectors:DeleteVectors  ← Requerido para sincronización de datos
  s3vectors:GetVectors     ← Requerido para recuperación de metadatos (según lo señalado por los expertos)
  s3vectors:ListVectors    ← Encontrado como requerido durante la verificación

Lambda de recurso personalizado (gestión de recursos):
  s3vectors:CreateVectorBucket
  s3vectors:DeleteVectorBucket
  s3vectors:CreateIndex
  s3vectors:DeleteIndex
  s3vectors:ListVectorBuckets
  s3vectors:GetVectorBucket
  s3vectors:ListIndexes
  s3vectors:GetIndex
```

> **Descubierto durante la verificación**: el KB Role necesita no solo `s3vectors:GetVectors` sino también `s3vectors:ListVectors`. Si falta, se produce un error 403.

### 4. Verificación de rendimiento

> **Estado**: Verificación de despliegue CDK completada. Verificación de latencia de API Retrieve completada.

Rendimiento nominal de S3 Vectors:
- Consulta fría: Sub-segundo (dentro de 1 segundo)
- Consulta caliente: ~100ms o menos
- Consultas de alta frecuencia: Latencia reducida

Resultados de verificación de la API Retrieve (2 documentos, ap-northeast-1):
- Se confirmó que la API Bedrock KB Retrieve devuelve correctamente los metadatos SID (`allowed_group_sids`)
- Documento público: `allowed_group_sids: ["S-1-1-0"]` (SID de Everyone)
- Documento confidencial: `allowed_group_sids: ["S-1-5-21-...-512"]` (SID de Domain Admins)
- Los metadatos personalizados como `access_level` y `doc_type` también se devuelven correctamente
- La lógica de filtrado SID existente (`route.ts`) puede funcionar sin cambios

### 5. Diseño de migración por fases

Este sistema soporta migración por fases mediante cambio a través del parámetro de contexto CDK `vectorStoreType`:

1. **Fase 1**: Nuevo despliegue con `vectorStoreType=s3vectors` (entorno de verificación) ← Actualmente aquí
2. **Fase 2**: Adición/sincronización de fuente de datos, verificación de recuperación de metadatos SID a través de API Retrieve
3. **Fase 3**: Verificación de rendimiento (latencia, concurrencia)
4. **Fase 4**: Decisión sobre adopción en entorno de producción

La migración de AOSS a S3 Vectors se puede realizar volviendo a sincronizar la fuente de datos de Bedrock KB (KB genera automáticamente los datos vectoriales, por lo que no hace falta migrarlos manualmente).

---

## Resultados de verificación de despliegue CDK

### Entorno de verificación

- Región: ap-northeast-1 (Tokio)
- Nombres de stack: s3v-test-val-AI (verificación independiente), perm-rag-demo-demo-* (verificación de stack completo)
- vectorStoreType: s3vectors
- Tiempo de despliegue: AI stack independiente ~83 segundos, stack completo (6 stacks) ~30 minutos

### Resultados de verificación E2E de stack completo (2026-03-30)

Se realizó verificación E2E de la configuración S3 Vectors con los 6 stacks desplegados (Networking, Security, Storage, AI, WebApp + WAF).

#### Verificación de operación de filtrado SID

| Usuario | SID | Pregunta | Documentos referenciados | Resultado |
|---------|-----|----------|-------------------------|-----------|
| admin@example.com | Domain Admins (-512) + Everyone (S-1-1-0) | "Cuéntame sobre las ventas de la empresa" | confidential/financial-report.txt + public/product-catalog.txt (2 docs) | ✅ La respuesta incluye información de ventas de 15 mil millones de yenes |
| user@example.com | Usuario regular (-1001) + Everyone (S-1-1-0) | "Cuéntame sobre las ventas de la empresa" | public/product-catalog.txt (solo 1 doc) | ✅ Sin información de ventas (documento confidencial correctamente excluido) |

#### Verificación del modo Agent (admin@example.com)

| Prueba | Pregunta | Resultado |
|--------|----------|-----------|
| Búsqueda en KB a través del Action Group del Agent | "Cuéntame sobre las ventas de la empresa" | ✅ La respuesta incluye información de ventas de 15 mil millones de yenes. El Agent llamó a la API Retrieve mediante el Action Group de búsqueda con reconocimiento de permisos y generó la respuesta con los resultados posteriores al filtrado SID |

Hallazgos del modo Agent:
- El Action Group de Bedrock Agent usa la API Bedrock KB Retrieve, por lo que no depende del tipo de almacén vectorial (S3 Vectors / AOSS)
- El Agent creado con CDK (`enableAgent=true`) funciona correctamente en estado PREPARED también con la configuración S3 Vectors
- El filtrado SID a través del Agent funciona con la misma lógica que el modo KB (método híbrido de `route.ts`)

#### Hallazgos adicionales durante la verificación

| # | Hallazgo | Impacto |
|---|----------|---------|
| 1 | La aplicación envía la dirección de correo electrónico como userId en lugar del sub de Cognito | Las claves de DynamoDB deben registrarse con la dirección de correo electrónico |
| 2 | Unir la SVM al AD requiere abrir los puertos de AD en el grupo de seguridad de la VPC | Hay que añadir al SG de FSx for ONTAP los puertos 636, 135, 464, 3268-3269, 1024-65535. Debe abordarse en el NetworkingStack de CDK |
| 3 | Falta la dependencia `@aws-sdk/client-scheduler` | Causado por la incorporación de funciones en otro hilo de trabajo. Se resolvió añadiéndola a package.json |
| 4 | Unir la SVM al AD requiere especificar la OU | Con AWS Managed AD, hay que especificar `OU=Computers,OU=<ShortName>,DC=<domain>,DC=<tld>` en `OrganizationalUnitDistinguishedName` |
| 5 | El acceso a los S3 Access Points de FSx for ONTAP requiere configurar una política | Con un rol asumido de SSO no se puede acceder al S3 Access Point por defecto. Se necesitan tanto la política del S3 Access Point (`s3:*`) como una política basada en identidad de IAM (patrón de ARN del S3 Access Point). Además, el volumen debe contener archivos y las ACL NTFS deben permitir el acceso (autorización de doble capa) |
| 6 | Los S3 Access Points de FSx for ONTAP usan un modelo de autorización de doble capa | Se requieren tanto la autenticación IAM (política del S3 Access Point + política basada en identidad) como la autorización del sistema de archivos (ACL NTFS). También se produce AccessDenied si el volumen está vacío o no se ha creado el recurso compartido CIFS |
| 7 | La contraseña de administración de FSx for ONTAP es distinta de la contraseña de AD de CDK | La contraseña `fsxadmin` de FSx for ONTAP se genera automáticamente al crear el sistema de archivos. Se necesita para crear el recurso compartido CIFS mediante la API REST de ONTAP. Configure `FsxAdminPassword` en CDK o defínala después con `update-file-system` |
| 8 | Problema de AccessDenied en los S3 Access Points de FSx for ONTAP | **Causa identificada: SCP de Organization**. En la cuenta anterior (sin restricciones de SCP de Organization) el acceso al S3 Access Point funcionó. En la cuenta nueva (con restricciones de SCP de Organization) se produce AccessDenied. Hay que corregir la SCP en la cuenta de administración de la Organization |
| 9 | Límite de 2KB de metadatos filtrables en S3 Vectors | Con Bedrock KB + S3 Vectors, los metadatos personalizados llegan solo hasta **1KB** (no los 2KB de S3 Vectors por sí solo; los metadatos internos de Bedrock KB consumen el otro 1KB). Además, las claves de metadatos que Bedrock KB asigna automáticamente (`x-amz-bedrock-kb-chunk-id`, `x-amz-bedrock-kb-data-source-id`, `x-amz-bedrock-kb-source-file-modality`, `x-amz-bedrock-kb-document-page-number`, etc.) se tratan como filtrables y, con los metadatos de número de página de archivos PDF, superan el límite de 2KB. Aunque se indiquen todas las claves de metadatos en `nonFilterableMetadataKeys` (máximo 10 claves), no se puede resolver si es grande el número de claves asignadas automáticamente por Bedrock KB. **Mitigación**: (1) minimizar las claves de metadatos (solo `sids`, con valores cortos), (2) usar los archivos PDF sin metadatos, (3) la ruta alternativa con bucket S3 está verificada en la cuenta nueva y no presenta problemas (la configuración AOSS no tiene el límite de 2KB) |

#### Estado de verificación de la ruta S3 Access Points de FSx for ONTAP

| Paso | Estado | Notas |
|------|--------|-------|
| Unión de la SVM al AD | ✅ Completado | Resuelto con la especificación de OU + puertos añadidos al SG |
| Creación del recurso compartido CIFS | ✅ Completado | Recurso compartido `data` creado mediante la API REST de ONTAP |
| Colocación de archivos por SMB | ✅ Completado | Archivos colocados en public/confidential con `demo.local\Admin` |
| Creación del S3 Access Point | ✅ AVAILABLE | Creado con tipo de usuario WINDOWS en una SVM unida al AD |
| Acceso a través del S3 Access Point | ❌ AccessDenied (solo en la cuenta nueva) | **Causa identificada: SCP de Organization**. En la cuenta anterior (sin restricciones de SCP) el acceso funcionó. Hay que corregir la SCP en la cuenta de administración de la Organization |
| Sincronización de KB (a través del S3 Access Point) | ⚠ Límite de 2KB de metadatos | La sincronización de KB a través del S3 Access Point tiene éxito, pero los metadatos de los archivos PDF pueden superar el límite de 2KB |
| Sincronización de KB (a través de bucket S3) | ✅ Completado | La sincronización de KB de documentos con metadatos SID tuvo éxito en la ruta alternativa con bucket S3 |
| cdk destroy | ✅ Completado | Los recursos personalizados de S3 Vectors (bucket + índice) se eliminaron correctamente. En el modo de referencia a un FSx for ONTAP existente, este permanece (según el diseño) |

> **Ruta alternativa**: la verificación E2E en la ruta alternativa con bucket S3 (bucket S3 → sincronización de KB → S3 Vectors → filtrado SID) está completada. El filtrado SID no depende del tipo de almacén vectorial ni de la fuente de datos, por lo que los resultados de la verificación en la ruta con bucket S3 también se aplican a la ruta con S3 Access Points.

### Resultados de verificación de exportación de S3 Vectors a OpenSearch Serverless

Se verificó la exportación con un clic desde la consola y se confirmó lo siguiente:

| Paso | Tiempo requerido | Resultado |
|------|------------------|-----------|
| Creación automática de la colección AOSS | ~5 minutos | ACTIVE |
| Creación automática del pipeline OSI | ~5 minutos | ACTIVE → inicio de la transferencia de datos |
| Finalización de la transferencia de datos | ~5 minutos | El pipeline pasa automáticamente a STOPPING |
| Total | ~15 minutos | Exportación completada |

Recursos creados automáticamente por la exportación:
- Colección AOSS (`s3vectors-collection-<timestamp>`)
- Pipeline OSI (`s3vectors-pipeline<timestamp>`)
- Rol de servicio IAM (`S3VectorsOSIRole-<timestamp>`)
- Bucket S3 para DLQ

Hallazgos de la exportación:
- La opción "Create and use a new service role" de la consola crea automáticamente el rol IAM. No es necesario crear el rol de antemano con un script
- El pipeline OSI se detiene automáticamente al terminar la transferencia de datos (eficiencia de costos)
- La colección AOSS sigue siendo consultable después de que el pipeline se detiene
- El max OCU de la colección AOSS es 100 por defecto (modificable en la consola)
- La política de confianza del script de exportación (`export-to-opensearch.sh`) contiene solo `osis-pipelines.amazonaws.com` (`s3vectors.amazonaws.com` es un service principal no válido en IAM)

#### Pantalla de exportación de la consola

![Pantalla de configuración de exportación de S3 Vectors a OpenSearch Serverless](../screenshots/s3vectors-export-to-opensearch.png)

La consola automatiza lo siguiente:
- Creación de la colección vectorial de OpenSearch Serverless (max OCU: 100)
- Creación del rol de servicio IAM (lectura de S3 Vectors + escritura en AOSS)
- Creación del pipeline de OpenSearch Ingestion (incluido el bucket S3 para DLQ)

### Recursos creados (ejemplo)

| Recurso | Patrón de ARN/ID |
|---------|------------------|
| Knowledge Base | `<KB_ID>` |
| Vector Bucket | `arn:aws:s3vectors:<region>:<account>:bucket/<prefix>-vectors` |
| Vector Index | `arn:aws:s3vectors:<region>:<account>:bucket/<prefix>-vectors/index/bedrock-knowledge-base-default-index` |

### Problemas encontrados y corregidos durante el despliegue

| # | Problema | Causa | Corrección |
|---|----------|-------|------------|
| 1 | La respuesta del SDK v3 no incluye ARN | Especificación de la API de S3 Vectors | Construir el ARN a partir del patrón |
| 2 | Error de validación de S3VectorsConfiguration | Exclusión mutua entre indexArn e indexName | Usar solo indexArn |
| 3 | Error 403 al crear la KB | Dependencia de la política IAM | Usar patrones de ARN explícitos |
| 4 | DeleteIndexCommand not a constructor | Diferencia en el nombre del comando del SDK | Usar CreateIndex/DeleteIndex |
| 5 | CloudFormation Hook | Hook a nivel de Organization | Usar --method=direct |

---

## Documentos relacionados

| Documento | Contenido |
|-----------|-----------|
| [SID-Filtering-Architecture.md](SID-Filtering-Architecture.md) | Detalles del diseño de filtrado SID |
| [stack-architecture-comparison.md](stack-architecture-comparison.md) | Tabla comparativa de 3 configuraciones y lecciones de implementación |
