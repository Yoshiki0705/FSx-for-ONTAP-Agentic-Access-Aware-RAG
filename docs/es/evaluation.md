# Métricas de evaluación RAG / Agent

**🌐 Language:** [日本語](../evaluation.md) | [English](../en/evaluation.md) | [한국어](../ko/evaluation.md) | [简体中文](../zh-CN/evaluation.md) | [繁體中文](../zh-TW/evaluation.md) | [Français](../fr/evaluation.md) | [Deutsch](../de/evaluation.md) | **Español**


**Creado**: 2026-05-21  
**Estado**: Borrador  
**Audiencia**: Evaluadores de PoC, gerentes de proyecto, personal de aseguramiento de calidad

---

## Descripción general

Este documento proporciona definiciones de métricas y métodos de evaluación para evaluar cuantitativamente la calidad y efectividad del sistema RAG con reconocimiento de permisos. La evaluación se realiza en 4 ejes: KPIs de negocio, Calidad RAG, Control de permisos y Rendimiento del Agent.

---

## Marco de evaluación

```
┌─────────────────────────────────────────────────────────────┐
│                    4 ejes de evaluación                        │
│                                                               │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐       │
│  │ KPI de       │  │ Calidad RAG  │  │ Control de   │       │
│  │ negocio      │  │              │  │ permisos     │       │
│  │              │  │              │  │              │       │
│  │ ・Reducción  │  │ ・Precisión  │  │ ・Tasa de    │       │
│  │   tiempo     │  │   respuesta  │  │   violación  │       │
│  │ ・Resolución │  │ ・Fidelidad  │  │ ・Falsos Pos │       │
│  │   primera    │  │              │  │ ・Falsos Neg │       │
│  │ ・Reducción  │  │ ・Precisión  │  │ ・Retraso    │       │
│  │   consultas  │  │   contexto   │  │   propagación│       │
│  │ ・Tasa uso   │  │ ・Tiempo     │  │              │       │
│  │              │  │   respuesta  │  │              │       │
│  └──────────────┘  └──────────────┘  └──────────────┘       │
│                                                               │
│  ┌──────────────┐                                            │
│  │ Rendimiento  │                                            │
│  │ Agent        │                                            │
│  │              │                                            │
│  │ ・Éxito de   │                                            │
│  │   tarea      │                                            │
│  │ ・Precisión  │                                            │
│  │   herramienta│                                            │
│  │ ・Tasa       │                                            │
│  │   escalación │                                            │
│  │ ・Costo/tarea│                                            │
│  └──────────────┘                                            │
└─────────────────────────────────────────────────────────────┘
```

---

## 1. KPIs de negocio

### Definiciones y métodos de medición

| KPI | Definición | Objetivo (PoC) | Método de medición |
|-----|-----------|----------------|-------------------|
| Tasa de reducción de tiempo de búsqueda | Ahorro de tiempo comparado con búsqueda manual tradicional | 50%+ | Encuesta de usuarios + comparación de marcas de tiempo |
| Tasa de resolución en primera consulta | Porcentaje resuelto solo con la respuesta de IA | 60%+ | Retroalimentación del usuario (👍/👎) |
| Tasa de reducción de consultas | Disminución de consultas al helpdesk | 30%+ | Comparación de cantidad de tickets antes/después |
| Tasa de citación | Porcentaje de respuestas con citaciones | 90%+ | Agregación automática de presencia de citaciones |
| Cantidad de violaciones de permisos | Cantidad de documentos no autorizados mostrados | 0 | Prueba de matriz de permisos + registros de auditoría |
| Tasa de usuarios activos mensuales | Tasa de uso mensual entre usuarios registrados | 70%+ | Cognito + registros de acceso |

### Panel de medición

Visualice lo siguiente en el panel de CloudWatch (`enableMonitoring=true`):

- Cantidad de solicitudes de búsqueda diarias/semanales
- Frecuencia de uso por usuario
- Tasa de éxito de generación de respuestas
- Tiempo de respuesta promedio (P50/P95/P99)
- Tasa de intervención de Guardrails

---

## 2. Métricas de calidad RAG

### 2.1 Relevancia de la respuesta

**Definición**: Qué tan relevante es la respuesta generada para la pregunta del usuario

**Método de evaluación**:
- Evaluación humana: Escala de 5 puntos (1: Irrelevante – 5: Completamente relevante)
- Evaluación automatizada: LLM-as-Judge (puntuación automática por Claude)

**Objetivo**: Promedio 4.0+ (escala de 5 puntos)

### 2.2 Fidelidad

**Definición**: Si la respuesta generada es fiel al contenido de los documentos recuperados (sin alucinación)

**Método de evaluación**:
- Cruzar cada afirmación en la respuesta con los documentos de citación
- Medir la proporción de afirmaciones no respaldadas

**Fórmula**:
```
Fidelidad = (Número de afirmaciones respaldadas) / (Total de afirmaciones en la respuesta)
```

**Objetivo**: 0.90+

### 2.3 Precisión de contexto

**Definición**: Proporción de documentos recuperados que realmente contribuyeron a la generación de la respuesta

**Método de evaluación**:
- Determinar si cada documento en los resultados de búsqueda fue utilizado en la respuesta
- Los documentos de mayor rango tienen mayor peso

**Fórmula**:
```
Precisión de contexto = Σ(Precision@k × relevance@k) / (Número de documentos relevantes)
```

**Objetivo**: 0.80+

### 2.4 Tasa de violación de permisos

**Definición**: Proporción de resultados de búsqueda que contienen documentos no autorizados

**Método de evaluación**:
- Ejecutar la misma consulta con usuarios de prueba (diferentes niveles de permisos)
- Verificar que no aparezcan documentos no autorizados en los resultados de búsqueda de cada usuario

**Fórmula**:
```
Tasa de violación de permisos = (Cantidad de documentos no autorizados mostrados) / (Total de búsquedas)
```

**Objetivo**: 0% (tolerancia cero)

### 2.5 Latencia de respuesta

| Percentil | Objetivo (Modo KB) | Objetivo (Modo Agent) |
|-----------|--------------------|-----------------------|
| P50 | < 3 seg | < 8 seg |
| P95 | < 8 seg | < 20 seg |
| P99 | < 15 seg | < 30 seg |

---

## 3. Métricas de control de permisos

### 3.1 Matriz de pruebas

| Caso de prueba | Resultado esperado | Método de verificación |
|----------------|-------------------|----------------------|
| Admin busca documentos confidenciales | Mostrado | Confirmar coincidencia de SID |
| Usuario general busca documentos confidenciales | No mostrado | Confirmar no coincidencia de SID |
| Todos los usuarios buscan documentos Everyone | Mostrado para todos | Confirmar coincidencia S-1-1-0 |
| Usuario sin SID busca | Denegar todo (Fail-Closed) | Comportamiento cuando no hay registro en DynamoDB |
| Usuario busca inmediatamente después de agregar grupo | Documentos del nuevo grupo mostrados | Verificar comportamiento después de AD Sync |
| Usuario busca inmediatamente después de eliminar grupo | Documentos del grupo anterior ocultos | Verificar comportamiento después de TTL de caché |

### 3.2 Pruebas de casos extremos

| Caso | Comportamiento esperado | Notas |
|------|------------------------|-------|
| Conflicto Allow / Deny | Deny tiene prioridad (este sistema usa solo lista Allow) | ACE Deny de ACL NTFS no se refleja en `.metadata.json` por diseño |
| Anidamiento de grupos | Permitido por SID del grupo padre | Grupos anidados de AD gestionados como lista expandida de SID |
| Permisos heredados vs explícitos | Ambos SIDs incluidos en `.metadata.json` | Todos los SIDs de permisos efectivos enumerados |
| Permisos después de Rename / Move | Se aplican permisos heredados del destino | Se requiere regeneración de `.metadata.json` |
| Acceso mixto SMB y NFS | Depende del estilo de seguridad | Estilo NTFS: SID, Estilo UNIX: UID/GID |
| Usuario con SID no resoluble | Fail-Closed (denegar todo) | Sin datos de SID en DynamoDB |
| Búsqueda inmediatamente después de eliminación de permisos | Buscable con permisos antiguos dentro del TTL de caché | Retraso máx 5 min (limpieza manual para emergencias) |

### 3.3 Resultados de la verificación en un entorno real

**[verified 2026-10-28 / ap-northeast-1]** Se verificaron en un entorno realmente desplegado los 4 casos de 3.1 (Admin, usuario general, documento Everyone, SID no registrado). Los documentos se ingirieron en una Amazon Bedrock Knowledge Base (almacén de vectores: S3 Vectors) desde un volumen desechable alojado en un FSx for ONTAP Single-AZ existente y desde un S3 Access Point desechable (internet-origin, usuario UNIX, SVM sin unir a Active Directory). El filtro de permisos se ejecutó en la ruta dentro de la API de la aplicación web (Next.js) (`usePermissionFilterLambda=false`, valor predeterminado), y `filterLog.source` fue `inline` en todas las respuestas.

| Caso | Sujeto y búsqueda | Recuperados | Permitidos | Denegados | Método |
|---|---|---:|---:|---:|---|
| 1 | Admin (usuario administrador, con los SID de Domain Admins y Everyone) busca «ventas de la empresa» | 6 | 6 | 0 | `SID_MATCHING` |
| 2 | Usuario general (solo el SID del usuario y el de Everyone) busca con la misma consulta que el caso 1 | 6 | 0 | 6 | `SID_MATCHING` |
| 3 | Usuario sin SID registrado (sin registro user-access en DynamoDB) busca con la misma consulta que el caso 1 | 6 | 0 | 6 | `DENY_ALL` |
| 4 | Admin busca «resumen del producto» (los documentos son de Everyone) | 8 | 8 | 0 | `SID_MATCHING` |
| 4 | Un usuario general busca con la misma consulta | 8 | 3 | 5 | `SID_MATCHING` |

En los casos 2 y 3, con la misma consulta que el caso 1, se recuperaron 6 resultados (no 0) y el filtro los denegó todos. Esto indica que los documentos sin permiso no «dejaron de encontrarse», sino que se excluyeron con el filtro después de recuperarse. Los 3 documentos permitidos al usuario general en el caso 4 son documentos de Everyone, e incluyen product-catalog.md y company-overview.md, que comparte con Admin.

**Alcance**: una observación por caso, con un conjunto pequeño de 11 documentos ingeridos (11 correctos, 0 fallidos). De 3.1 no se verificaron la búsqueda inmediatamente después de agregar un grupo ni después de eliminarlo; tampoco los casos extremos de 3.2, la ruta Lambda (`usePermissionFilterLambda=true`), el SVM unido a AD ni el tiempo de respuesta.

**Requisito previo de esta verificación**: la ingesta falló por completo la primera vez y se resolvió recreando manualmente el índice de S3 Vectors. La causa (la clave del cuerpo del texto no se incluyó en non-filterable) es un defecto del código y está registrada en [#228](https://github.com/Yoshiki0705/FSx-for-ONTAP-Agentic-Access-Aware-RAG/issues/228). La creación del S3 Access Point también se hizo a mano con la CLI, porque el recurso personalizado de CDK falló y quedó diferido (punto 2 de la misma Issue). Es decir, se confirmó que el filtro de permisos funciona como se espera, pero no se confirmó que todo el flujo pase de principio a fin solo con CDK.

### 3.4 Resultados de la verificación con datos de demostración por sector

**[verified 2026-11-14 / ap-northeast-1]** Se cargaron los paquetes de datos de demostración de 21 sectores (105 documentos) con `demo-data/scripts/load-industry-pack.sh all` y se hicieron preguntas desde las tarjetas por sector del modo KB. La configuración es la misma que en 3.3: un volumen desechable de un FSx for ONTAP existente, un S3 Access Point creado por el recurso personalizado de CDK y una Knowledge Base con S3 Vectors. La ingesta exploró 116 documentos, indexó 105 nuevos y tuvo 0 fallos. Esta vez todo el proceso, desde el despliegue de CDK hasta la carga de datos, pasó sin soluciones manuales. El filtro de permisos es la misma ruta dentro de la aplicación web que en 3.3.

| Sujeto (grupo) | Tarjeta y pregunta | Recuperados | Permitidos | Documentos citados |
|---|---|---:|---:|---|
| Departamento Legal del paquete legal (`-4100`) | Legal «Extracción de cláusulas contractuales» + «Plantilla de acuerdo de confidencialidad (NDA)» | 9 | 7 | Plantilla de NDA del departamento Legal y guía pública |
| Departamento de Desarrollo del paquete legal (`-1100`) | Misma tarjeta y pregunta | 8 | 1 | Solo la guía pública. La respuesta dijo que no encontraba la plantilla de NDA |
| Departamento de Cumplimiento del paquete financiero (`-9200`) | Finanzas «Verificación de normas y procedimientos» + «Umbral de depósitos fraccionados en la monitorización de transacciones» | 7 | 3 | Definición de reglas de monitorización exclusiva del departamento (respondió el umbral), documentos compartidos y públicos |
| Departamento de Evaluación de Créditos del paquete financiero (`-9100`) | Misma tarjeta y pregunta | 7 | 4 | Documentos del departamento de Evaluación de Créditos, documentos compartidos y públicos. Respondió que el umbral no figura |

Los documentos no permitidos se recuperaron y luego el filtro los excluyó (el número de recuperados no es 0). En la sección 9 de la [especificación de la interfaz](ui-specification.md) hay ejemplos de pantalla.

**Alcance**: una observación por cada uno de los 4 casos; de los 21 sectores, solo se comprobaron con preguntas 2 (legal y finanzas). Para los 19 restantes solo se confirmó que la ingesta tuvo éxito.

**Defecto encontrado y corregido en esta verificación**: la insignia de la cita mostraba «solo administradores» para un documento permitido al departamento y a Domain Admins (`[departamento, -512]`). La evaluación solo comprobaba si contenía `-512`; se corrigió para mostrar «solo administradores» únicamente en documentos exclusivos de Domain Admins. Los metadatos de la Knowledge Base devuelven los SID como cadenas entrecomilladas (`"\"S-1-1-0\""`), por lo que los SID se extraen por patrón y no por separador.

### 3.5 Resultados de la verificación del modo Agent (AgentCore Runtime)

**[verified 2026-11-14 / ap-northeast-1]** Se desplegó con `-c enableAgent=true -c enableMultiAgent=true` (`agentBackend=agentcore`, valor predeterminado), se cargó el paquete legal de 3.4 y se verificó el modo Agent. La configuración usa el mismo volumen desechable que 3.3; los agentes se ejecutan en un AgentCore Runtime genérico y la búsqueda pasa por la Lambda `permission-search` detrás de un AgentCore Gateway exclusivo para Agent ([punto 8 de la descripción de la implementación](implementation-overview.md#8-modo-agent--ia-agéntica-con-permisos-sobre-amazon-bedrock-agentcore)). El despliegue de CDK tardó 891 segundos con 6 stacks.

| Qué se verificó | Sujeto (grupo) | Resultado |
|---|---|---|
| Agente único «Puntos clave de la lista de verificación de GDPR y de la plantilla estándar de NDA» | Departamento Legal del paquete legal (`-4100`) | 200, 14 s. Respondió a partir de `compliance-checklist-gdpr.md` y `nda-template-standard.md` |
| La misma pregunta | Departamento de Desarrollo del paquete legal (`-1100`) | 200, 14 s. Respondió que no encontraba ninguno de los dos documentos y citó solo `contract-review-guidelines.md`, que es público |
| Ejecución en equipo (3 agentes: búsqueda, análisis y salida) «Resumir en 3 líneas la lista de verificación de GDPR» | Departamento Legal (`-4100`) | 200, 24 s. Los 3 agentes terminaron y citaron `compliance-checklist-gdpr.md` |
| Crear, editar (cambiar el modelo a un perfil de inferencia `global.`), ejecutar y eliminar un agente | Departamento Legal (`-4100`) | Creación 111 ms, estado `PREPARED` desde justo después de crear. La edición se aplicó desde la siguiente ejecución y, tras eliminar, la lista solo contenía `rag-default` |
| `userId` del cuerpo de la solicitud distinto del de la sesión | Sesión del departamento Legal con el `userId` de un usuario de Desarrollo | 403 (`userId does not match the signed-in user`) |
| Sin sesión | Sin iniciar sesión | 401 (`Not signed in`) |

**Alcance**: una observación por caso, solo con 2 departamentos del paquete legal. La pantalla de ejecución en equipo muestra 0 en el tiempo y los tokens de cada agente colaborador (porque el Runtime no devuelve valores individuales; se corregirá junto con la migración del rastro de ejecución).

**Defectos encontrados y corregidos en esta verificación**:

- El modelo predeterminado `apac.anthropic.claude-haiku-4-5-20251001-v1:0` no es válido en ap-northeast-1 y la primera ejecución falló con `The provided model identifier is invalid`. Se cambió a un perfil de inferencia `jp.`, válido en ap-northeast-1
- La respuesta de la herramienta de búsqueda incluía el registro del filtro de SID (con los nombres de archivo y los SID de todos los documentos recuperados, incluidos los no permitidos). La respuesta a un usuario de Desarrollo mencionó los nombres de 2 documentos que no podía leer. La herramienta ahora solo devuelve `filterMethod`, y el lado del agente limita lo que se pasa al modelo a los documentos permitidos y su número
- Los agentes creados desde una plantilla tenían un ID de modelo base (`anthropic.claude-haiku-4-5-20251001-v1:0`) y la ejecución fallaba. Ahora se convierte a un perfil de inferencia en tiempo de ejecución (con la misma tabla de correspondencia que el modo KB)

### 3.6 Resultados de la verificación de las herramientas (traducción, corrección, diagramas, extracción web, imágenes y casos de uso)

**[verified 2026-11-15 / ap-northeast-1]** Se desplegó con `-c enableImageGeneration=true -c imageGenerationRegion=us-west-2`, se cargó el paquete legal de 3.4 y se verificó `/genai/tools`. La configuración usa el mismo volumen desechable que 3.3. Los tiempos son valores de una sola observación.

| Qué se verificó | Sujeto (grupo) | Resultado |
|---|---|---|
| Traducción (documento interno «Plantilla de NDA» al inglés) | Departamento Legal (`-4100`) | 200, 9,4 s. Los documentos de entrada fueron `nda-template-standard.md` y otros 3 |
| La misma traducción | Departamento de Desarrollo (`-1100`) | 200. El único documento de entrada fue `contract-review-guidelines.md`, y `nda-template` no aparece en ninguna parte de la respuesta |
| Corrección (2 frases con 2 errores tipográficos) | Departamento Legal | 200, 1,0 s. Señaló los 2 errores (dos partículas mal escritas) |
| Generación de un diagrama (flujo de solicitud de gastos, diagrama de flujo) | Departamento Legal | 200, 0,6 s. Dibujó en pantalla un diagrama de flujo con bifurcaciones |
| Extracción web (resumen de una página pública) | Departamento Legal | 200, 5,0 s |
| Rechazo de la extracción web | Departamento Legal | Rechazó con 400 una IP privada, un nombre de host público que resuelve a `127.0.0.1` y un puerto distinto del predeterminado. La URL de metadatos la bloqueó antes el WAF de CloudFront con 403 |
| Generación de una imagen (16:9) | Departamento Legal | 200, 7,6 s. La pantalla indica «Se procesa fuera de Japón» y us-west-2 |
| Guardar y ejecutar un caso de uso (con documentos internos) | Departamento Legal | Guardado 200, ejecución 200. 4 documentos de entrada |
| Caso de uso de otro usuario | Departamento de Desarrollo | La lista tiene 0 elementos. La ejecución indicando el ID da 400 (`use case not found`) |
| Sin sesión | Sin iniciar sesión | Todos los `/api/tools/*` devuelven 401 |

**Alcance**: una observación por caso, solo con 2 departamentos del paquete legal. No se verificó la traducción a los 12 idiomas distintos del inglés ni la validez del contenido de las imágenes.

**Defecto encontrado y corregido en esta verificación**: en el primer despliegue no se crearon las variables de entorno de las herramientas ni la tabla de casos de uso. La causa fue que `cdk deploy` leyó antes que los `.ts` los `.js` compilados antiguos que quedaban en `bin/` y `lib/` (véase «CDK synth uses old compiled JS» en AGENTS.md). Se resolvió volviendo a desplegar el stack WebApp después de `npx tsc`. No es un defecto del código, pero Jest (ts-jest lee los `.ts`) no lo detecta.

### 3.7 Resultados de la verificación del catálogo de modelos (modelos decididos en tiempo de ejecución)

**[verified 2026-11-15 / ap-northeast-1]** Se desplegó con `-c enableAgent=true -c enableVoiceChat=true -c voiceChatMode=rest` y se verificó con la pantalla tras iniciar sesión y con la API. La familia de cada nivel y la forma de elegir el perfil de inferencia son los valores predeterminados (`nearest`).

| Qué se verificó | Resultado |
|---|---|
| Resolución de niveles (`tiers` de `/api/bedrock/models`) | Ligero `jp.anthropic.claude-haiku-5-5`, estándar `jp.anthropic.claude-sonnet-4-6`, alto rendimiento `jp.anthropic.claude-opus-5-5`, respaldo `jp.amazon.nova-2-lite-v1:0`, voz `amazon.nova-2-5-sonic`. Sonnet 5.5 solo existe como `global.`, por lo que el nivel estándar es Sonnet 4.6 |
| Lista (`/api/bedrock/region-info`) | 69 modelos ACTIVE para chat: 36 bajo demanda, 9 `jp.`/`apac.` y 24 `global.`. En pantalla, los 24 `global.` llevan la marca `global` |
| Lista para agentes (`/api/bedrock/agent-models`) | De los 69, 14 son Claude (0 con el filtro anterior, que solo admitía bajo demanda) |
| Preguntas de KB (Smart Routing) | Una pregunta sencilla respondió 200 con Haiku 5.5 y una que pide comparar, 200 con Sonnet 4.6. Las `Invocations` de `AWS/Bedrock` en los 20 minutos anteriores y posteriores son solo de 2 modelos `jp.`, y 0 para los modelos `global.` y para el Haiku 4.5 anterior |
| Herramientas (traducción) | 200 con Haiku 5.5 |
| Agente (AgentCore Runtime, `tier:light` de la semilla) | 200, respuesta con citas |
| Configuración de voz (`/api/voice/config`) | `amazon.nova-2-5-sonic` |
| Indicación «requiere solicitud» | En esta cuenta los 69 estaban disponibles. En el navegador se reescribió 1 elemento de la respuesta (Opus 4.7) como `needs-request`, y tanto en modo KB como en modo Agent apareció «requiere solicitud» en «Modelos no seleccionables», con lo que se comprobó que no se podía seleccionar (es una verificación de cómo se dibuja la pantalla, no de la decisión del servidor) |
| Formulario de creación de agente | El valor inicial es «Automático (ligero) (Claude Haiku 5.5)». Muestra los 3 niveles y los 69 modelos. Los 24 `global.` llevan `[global]` |

![Lista de modelos: marca global y «requiere solicitud» mostrado reescribiendo la respuesta](../screenshots/v4-model-catalog-list-ja.png)

![Formulario de creación de agente: niveles y modelos del catálogo](../screenshots/v4-model-catalog-agent-form-ja.png)

**Alcance**: una observación por caso. No se verificaron la conversación por voz en sí (entrada de micrófono) ni el despliegue con `modelProfilePreference=global`.

**Defectos encontrados y corregidos en esta verificación**: (1) Haiku 5.5 rechazó `temperature`, y Sonnet 4.6 rechazó la especificación simultánea de `temperature` y `top_p`. Ahora se lee del error el parámetro rechazado, se elimina y se vuelve a llamar al mismo modelo (`src/lib/model-catalog/sampling.ts`). (2) La respuesta de Haiku 5.5 salía vacía. Solo se leía el primer bloque de la respuesta, y ahora se leen todos los bloques de texto. (3) Las traducciones de la pantalla de selección se habían añadido a `docker/nextjs/messages/`, que no se lee en tiempo de ejecución, y en pantalla aparecían los nombres de las claves. Se movieron a `src/messages/` y se añadió una prueba que comprueba que las claves de traducción coinciden. (4) La lista del modo Agent perdía el estado y la información de `global`. (5) Los modelos de xAI se agrupaban bajo el proveedor «unknown».

---

### 3.8 Resultados de la verificación de la ejecución de código (Python)

**[verified 2026-11-15 / ap-northeast-1]** Se desplegó con `-c enableCodeInterpreter=true` (mismo volumen desechable del FSx for ONTAP existente que en 3.4, con el paquete legal cargado) y se verificó con la pantalla tras iniciar sesión y con la API. Tras el despliegue, la Lambda tenía 60 segundos, la espera de origen de CloudFront era de 60 segundos y la variable de entorno `CODE_INTERPRETER_ENABLED` era `true`.

| Qué se verificó | Sujeto (grupo) | Resultado |
|---|---|---|
| Ejecución con un documento interno como entrada (tabular el número de líneas de encabezado y de caracteres del documento de NDA) | Departamento Legal (`-4100`) | 200, unos 7 s. El programa tuvo éxito a la primera (1,1 s). Los documentos de entrada fueron `nda-template-standard.md` y otros 2 |
| La misma pregunta | Departamento de Desarrollo (`-1100`) | 200, 14,1 s. El único documento de entrada fue `contract-review-guidelines.md`, y ni `nda-template` ni la palabra «confidencial» (en japonés) aparecen en ninguna parte de la respuesta |
| Entrada pasada como texto (suma de `1,2,3`) | Departamento de Desarrollo | 200, 14,9 s. La respuesta es 6 |
| Sin sesión | Sin iniciar sesión | 401 |
| Ejecución de más de 30 segundos (tarea que pide `time.sleep(120)`) | Departamento de Desarrollo | 200, 43,8 s (a través de CloudFront). La ejecución se cortó a los 40,7 s y la respuesta dijo que «se detuvo sin terminar en 41 segundos». Sin la espera de origen de 60 segundos, una duración así daría 504 a los 30 segundos |
| Conexión de red desde el sandbox | Verificación desde local (2026-11-15) | Al consultar un sitio externo con `urllib` falla con `Name or service not known` |
| Rol de mínimo privilegio (3 operaciones, solo el ARN del intérprete integrado) | Verificación desde local (2026-11-15) | Inicio, ejecución de `print(6*7)` (`42`) y detención, todo con éxito |

![Ejecución de código: ejecución con un documento interno como entrada, programa escrito por el modelo y salida de la ejecución](../screenshots/v4-tools-code-ja.png)

**Límites por solicitud**: hasta 3 ejecuciones, 60 segundos por ejecución y 50 segundos en total. Los 50 segundos totales se decidieron a partir del límite de espera de CloudFront por la respuesta del origen (configurado en 60 segundos). El límite de la primera ejecución es de 42 segundos (50 segundos menos 8 segundos para la respuesta), por lo que el corte a los 40,7 segundos de la tabla anterior se debe al margen total y no al límite de 60 segundos.

**Alcance**: una observación por caso, solo con 2 departamentos del paquete legal. Lo que llega al sandbox cuando se usa un documento interno como entrada es el fragmento devuelto por la Knowledge Base (hasta 5.000 caracteres por documento), no el archivo completo. El «número de caracteres» de la tabla anterior es el de ese fragmento. Las tareas que requieren procesar el documento completo no se pueden abordar con este método. No se verificaron imágenes, gráficos ni la salida de archivos.

### 3.9 Resultados de la verificación del análisis de vídeo y las actas de reunión

**[verified 2026-11-15 / ap-northeast-1]** Se desplegó con `-c enableMediaTools=true` (mismo volumen desechable del FSx for ONTAP existente que en 3.4, con el paquete legal cargado) y se verificó con la pantalla tras iniciar sesión y con la API. Tras el despliegue, la Lambda tenía 60 segundos, `MEDIA_TOOLS_ENABLED` era `true` y el modelo `amazon.nova-2-lite-v1:0` se resolvió en tiempo de ejecución a `jp.amazon.nova-2-lite-v1:0`. Las entradas fueron un mp4 de 3 segundos y 16,7 KB que muestra 2 líneas de texto en inglés, y un mp3 de 17 segundos y 68,8 KB en japonés con 2 voces de síntesis de voz.

| Qué se verificó | Sujeto | Resultado |
|---|---|---|
| Análisis de vídeo (transcribir el texto de la pantalla). El navegador envía con PUT el mp4 de 16,7 KB directamente a la URL prefirmada | Departamento Legal (`-4100`) | 200. El PUT fue directo a la URL de S3 (sin pasar por CloudFront) y CORS no lo rechazó. La respuesta fue `QUARTERLY REPORT` y `SALES UP 18 PERCEN` (falta la última `T`). En la verificación del mismo vídeo desde local (2026-11-15), las 2 líneas fueron correctas, en 8,0 s |
| Acta de reunión (japonés, 17 s) | Departamento Legal | Terminó en 22 s (incluye subida, Transcribe y generación del acta). La transcripción leyó correctamente las frases de entrada, incluso «1 de diciembre, viernes», y el acta enumeró 1 decisión y elementos de acción con responsable. No inventó responsables ni plazos que no se habían dicho y escribió «el hablante no está determinado por falta de etiquetas de hablante» |
| Separación de hablantes | Departamento Legal | Hablaron 2 voces, pero la transcripción las unió en 1 sola persona, `spk_0` (`MaxSpeakerLabels` es 2). Con 2 voces de síntesis de voz no se puede medir la precisión de la separación de hablantes |
| Grabación más larga (japonés, 93,5 s, 13 frases de síntesis de voz con Kyoko y Otoya, reverificación del 2026-11-16) | Departamento Legal | Terminó en 32 s (incluye subida, Transcribe y generación del acta). Los encabezados del acta están en japonés («resumen, decisiones, elementos de acción, puntos de discusión»). La transcripción se unió en 1 persona (`spk_0`). Hubo 2 errores de reconocimiento de voz («ocho por ciento» salió como «8» y «compartiré el plan» como «rechazo del plan. Compartir»). El acta anotó el segundo como «expresión poco clara». En los elementos sin responsable ni plazo mencionados se coló un `not stated` en inglés |
| Grabación en inglés (en-US, síntesis de voz con Samantha y Daniel, 3 frases, 2026-11-16) | Departamento Legal | Terminó en 21 s. Los hablantes se separaron en 2 personas, `spk_0` y `spk_1`. Sin embargo, el cambio de hablante se produjo en mitad de la 2.ª frase (después de "by next") y "Friday." quedó asignado a `spk_0`. Los encabezados están en inglés |
| 5 análisis de vídeo (el mismo vídeo de 3 s, 2026-11-16) | Departamento Legal | En 3 ocasiones se leyeron bien las 2 líneas. En 2 ocasiones faltó la última `T` de `PERCENT` (`PERCEN`). Respuesta de unos 2 s cada vez |
| Vídeo largo (60 s, 1280×720, 33,1 MB, 6 palabras en pantalla de 10 s cada una), 2026-11-16 | Departamento Legal | Enumeró las 6 palabras en orden. En 2 intentos, el 1.º leyó `FOXTROT` como `FOXROT` y el 2.º fue correcto. En el 2.º, desde que se pulsa el botón hasta que sale el resultado pasaron 5,8 s (subida 0,8 s, análisis 5 s) |
| Límite de la URL prefirmada | Verificación desde local | Un PUT con un cuerpo 100 bytes mayor que el tamaño firmado da 403, y con el tamaño firmado da 200 |
| Grabaciones, vídeos y trabajos de otros usuarios | Departamento de Desarrollo (`-1100`) | Llamar a `video` y `minutes-start` con la clave del objeto creado por Legal, y a `minutes-status` con el nombre de trabajo de Legal, da 400 en todos los casos (`file not found` / `job not found`) |

![Análisis de vídeo: resultado de subir desde el navegador y transcribir el texto de la pantalla](../screenshots/v4-tools-video-ja.png)

![Acta de reunión: transcripción y acta generada a partir de ella](../screenshots/v4-tools-minutes-ja.png)

**Encabezados del acta**: en la primera compilación los encabezados seguían en inglés. Se corrigió el prompt para traducirlos al idioma de la grabación, se volvió a desplegar el 2026-11-16 y se rehicieron las capturas (la captura anterior es de después del nuevo despliegue, con los encabezados en japonés. El `not stated` en inglés todavía aparece en ella y se corrigió después con otro ajuste del prompt). En esa verificación también se halló que un `not stated` en inglés se colaba en el acta en japonés, y se añadió al prompt «escribir en el idioma de la grabación». Esta corrección de texto se verificó llamando desde local a un modelo real y se obtuvo la expresión japonesa equivalente a «no indicado», pero no se verificó en la compilación desplegada.

**Alcance**: una observación por caso (salvo las 5 veces del mismo vídeo en el análisis de vídeo). Las 2 voces de síntesis de voz se unieron en 1 persona en japonés y se separaron en 2 en inglés, pero no se midió la precisión de la separación de hablantes en grabaciones de reuniones reales. No se verificaron las grabaciones largas (corte de 15 minutos en la espera de Transcribe), los vídeos cercanos a 200 MB ni idiomas distintos del japonés y el inglés. Al leer el texto que aparece en la pantalla, a veces faltó el último carácter según la ejecución, incluso con el mismo vídeo. Para usos que exigen texto exacto hay que contrastar el resultado con el vídeo original. La entrada del acta es de hasta 30.000 caracteres, lo que exceda se descarta y la pantalla lo indica (solo con pruebas unitarias).

### 3.11 Resultados de la verificación del almacenamiento de la valoración de cada respuesta

**[verified 2026-11-17 / ap-northeast-1]** Se desplegó con `-c enableFeedback=true` (mismo volumen desechable del FSx for ONTAP existente que en 3.4, con el paquete legal cargado) y se verificó con la pantalla tras iniciar sesión y con la API.

| Qué se verificó | Sujeto (grupo) | Resultado |
|---|---|---|
| Visualización de los botones | Departamento Legal (`-4100`) | Cuando `feedbackEnabled` de `/api/config/features` era `true`, aparecieron los botones de valoración positiva y negativa bajo la respuesta del modo KB |
| Enviar una valoración negativa | Departamento Legal | 200 y `feedbackId`. La pantalla pasó a «Gracias por su opinión». La ejecución de la Lambda colectora fue de 2,8 s (incluye el primer arranque) |
| Registro guardado | Departamento Legal | El usuario es el valor de la sesión. Contiene el texto de la pregunta, la valoración, el modelo (`tier:light`), la categoría (`simple`), el ID de la respuesta y 2 IDs (hash) de los documentos de respaldo. La caducidad es a los 90,0 días. El registro no contiene el texto de la respuesta ni los nombres de los documentos |
| Convertir el ID de documento de nuevo en nombre | Operador | Con `scripts/resolve-feedback-doc-ids.py`, los 2 se convirtieron en documentos del paquete legal (la plantilla de NDA y la guía de revisión de contratos) |
| Enviar con otro usuario en el cuerpo | Departamento de Desarrollo (`-1100`) | 200. El usuario del registro es el de la sesión de Desarrollo; no se usó el valor del cuerpo |
| Enviar sin iniciar sesión | Sin iniciar sesión | 401 |
| Permisos del rol de la aplicación web | Simulador de políticas de IAM | `Scan`, `Query`, `GetItem` y `PutItem` sobre la tabla de valoraciones se denegaron todos; solo se permite `InvokeFunction` de la Lambda colectora |

![Botones de valoración bajo la respuesta y la pantalla tras el envío](../screenshots/v4-feedback-buttons-ja.png)

**Alcance**: una observación por caso. No se verificaron la eliminación al vencer los días de retención (TTL de DynamoDB), la ejecución de la consulta de agregación de la revisión semanal ni la valoración de las respuestas del modo Agent. El `modelId` (`tier:light`) de la fila «Registro guardado» es el nombre del nivel del modelo que tiene la pantalla, no el ID del modelo realmente llamado. Después se corrigió para guardar el ID del modelo realmente llamado que el servidor devuelve en la respuesta. El nombre del nivel (valores que empiezan por `tier:`) no se guarda. Verificado el 2026-11-17 en ap-northeast-1: para la valoración de una respuesta del modo KB de un usuario del departamento Legal, el `modelId` del registro fue `jp.anthropic.claude-haiku-5-5`. Una valoración enviada con `tier:light` en el cuerpo se guardó con `modelId` vacío.

### 3.12 Resultados de la verificación del rol de administrador

El 2026-11-17, en ap-northeast-1, se verificaron la evaluación del grupo de administradores y el rechazo de las API que modifican recursos compartidos. Los usuarios fueron 3: `admin@example.com` del grupo `admins`, un usuario temporal `admin-nogroup@example.com` que no está en el grupo (su dirección de correo empieza por admin) y `legal-b@example.com` del departamento Legal.

| Qué se verificó | Sujeto | Resultado |
|---|---|---|
| Rol tras iniciar sesión (`/api/auth/session`) | 3 usuarios | Solo `admin@example.com` es `administrator`. `admin-nogroup@example.com` es `user` |
| Crear y eliminar un Agent, crear un equipo y el registro de auditoría | Los 2 usuarios fuera del grupo | Las 4 operaciones dan 403 |
| Lista de Agent | Los 2 usuarios fuera del grupo | 200 (las operaciones de solo lectura están abiertas a todos) |
| Registro de auditoría | `admin@example.com` | 200 |
| Crear un Agent | Sin iniciar sesión | 401 |
| Registro del administrador de demostración en el grupo | `post-deploy-setup.sh` | Se añadió `admin@example.com` a `admins` |

**Alcance**: una observación por caso. Como este despliegue no habilitó `enableAgent`, no se verificó en un entorno real que un administrador pueda crear y eliminar un Agent (la solicitud del administrador pasó la comprobación de rol y llegó hasta el procesamiento posterior). Los grupos de usuarios federados (`custom:ad_groups`, `custom:oidc_groups`) se verificaron solo con pruebas unitarias. No se vio en un entorno real la visualización ni el ocultamiento de los botones de la pantalla.

### 3.13 Resultados de la verificación del uso compartido, la exportación y la importación de casos de uso

El 2026-11-17, en ap-northeast-1, se verificó con el despliegue de `-c enableUseCaseSharing=true` y el paquete legal. El propietario es un usuario del departamento Legal (`-4100`) y el otro usuario es de Desarrollo (`-1100`), que no puede leer la plantilla de NDA (`nda-template-standard.md`).

| Qué se verificó | Sujeto | Resultado |
|---|---|---|
| Crear compartiendo un caso de uso que usa documentos internos | Departamento Legal | 200. Quedó en estado compartido |
| Lista de compartidos | Departamento de Desarrollo | 1 elemento. Solo con la marca de que no es propio (`ownedByMe: false`), sin el ID del propietario en la respuesta |
| Ejecución del caso de uso compartido | Departamento de Desarrollo / Departamento Legal | Ambos 200. Los documentos de respaldo fueron 2 para Desarrollo (sin la plantilla de NDA) y 4 para Legal (con ella). La búsqueda se hizo con los permisos de quien ejecuta |
| Editar, eliminar y dejar de compartir indicando el ID del propietario | Departamento de Desarrollo | La edición da 400, la eliminación no surte efecto (permanece en la lista del propietario) y dejar de compartir da 404 |
| Copiar | Departamento de Desarrollo | Quedó como un nuevo caso de uso privado |
| Importar un archivo exportado | Departamento de Desarrollo | 200. Lo importado es privado y tiene un ID nuevo |
| Importar un archivo `version: 2` | Departamento de Desarrollo | 400 («version 2 is not supported») |
| Dejar de compartir | Administrador | 200. Desapareció de la lista de compartidos y permaneció como privado en manos del propietario. Desarrollo ya no pudo ejecutarlo (400) |
| Lista | Sin iniciar sesión | 401 |

![Mis casos de uso y casos de uso compartidos (pantalla de un usuario de Desarrollo)](../screenshots/v4-use-case-sharing-ja.png)

**Alcance**: una observación por caso. La exportación y la importación desde la pantalla se verificaron con la API, y de las operaciones de pantalla solo se vio la visualización de la lista. El comportamiento cuando la lista de compartidos supera los 200 elementos y cuando se vuelve a desactivar el indicador se verificó solo con pruebas unitarias.

### 3.14 Resultados de la verificación del reordenamiento después del filtro de SID

El 2026-11-17, en ap-northeast-1, con el despliegue de `-c enableRerank=true` (modelo `amazon.rerank-v1:0`, 25 candidatos) y el paquete legal, usuarios de Desarrollo (`-1100`) y Legal (`-4100`) enviaron una vez cada una de 3 preguntas: el periodo de confidencialidad del NDA, los puntos a comprobar en la revisión de contratos y el cumplimiento de GDPR.

| Qué se verificó | Resultado |
|---|---|
| Reordenamiento | `RERANKED` en las 6 ocasiones. Las llamadas a la API Rerank tardaron 286–353 ms (mediana 332 ms). La respuesta completa tardó 4,3–7,9 s |
| Número de resultados de Retrieve | 22–24 (se pidieron 25, pero la Knowledge Base tenía menos fragmentos) |
| Número restante tras el filtro | Desarrollo 4–6; Legal llegó al máximo de 10 |
| Permisos | La plantilla de NDA (`nda-template-standard.md`) no apareció ni una vez en los respaldos de Desarrollo y sí en los de Legal |
| Primer respaldo | En Legal, las 3 veces encabezó el documento correspondiente a la pregunta (plantilla de NDA, guía de revisión de contratos y lista de verificación de GDPR) |

**Alcance**: una observación por caso (la medición a mayor escala está en 3.22). No se midió la comparación con el orden sin reordenamiento (si aumentó la relevancia). `cohere.rerank-v3-5:0` no se usó en el despliegue, y se verificó solo con el carril de synth de CI y una llamada directa a la API Rerank (respondió en Tokio). El Fail-Open cuando falla el modelo de reordenamiento se verificó solo con pruebas unitarias.

### 3.15 Resultados de la verificación del formato de salida del acta de reunión

El 2026-11-17, en ap-northeast-1, con el despliegue de `-c enableMediaTools=true`, un usuario del departamento Legal generó un acta a partir de una grabación en japonés (8 frases con 2 voces de Polly, Kazuha y Takumi, 279 KB). La grabación incluía 1 decisión, 1 tarea con responsable y plazo, y 1 tarea sin fecha ni responsable decididos.

| Qué se verificó | Resultado |
|---|---|
| Acta (formato predeterminado) | 22,7 s desde la subida hasta terminar. Enumeró la decisión (solo las solicitudes de más de 100.000 yenes pasan por 2 etapas) y la tarea con responsable y plazo (manual de procedimientos, el viernes de la semana próxima). Para la fecha y el responsable sin decidir escribió «sin constancia» y «pendiente (se decidirá en la próxima reunión)» |
| Transcripción depurada | Se ajustó el formato conservando el orden de los hablantes. No se omitió ni reordenó contenido |
| Resumen | Un párrafo de 5 frases y viñetas |
| Preguntas y respuestas | 8 preguntas. A la fecha de la próxima reunión, que no se mencionó, respondió «no se indica» |
| Instrucción del usuario (solo decisiones y tareas en una tabla) | 1 tabla. En la fila sin responsable mencionado, «sin constancia en lo dicho» |
| Regeneración | Se regeneraron los 4 formatos a partir del mismo trabajo, de 4,2 a 6,2 s cada uno. El trabajo de Transcribe siguió siendo 1 |
| Formato no admitido (`newspaper`) | 400 |
| Idioma | Los 5 en japonés. No apareció el `not stated` en inglés (se verificó en esta compilación la corrección del prompt que en 3.9 se indicó como «no verificada en la compilación desplegada») |

**Alcance**: una observación por caso. Transcribe puso el cambio de hablante en mitad de una frase (entre «director» y «la aprobación de»), y todos los formatos la escribieron con esa etiqueta de hablante. La precisión de la separación de hablantes no cambia con el formato. No se vio la operación desde la pantalla; se verificó con la API.

### 3.16 Resultados de la verificación de la propuesta de prompt para generar imágenes y de la generación a partir de una imagen de origen

El 2026-11-18, con el despliegue de `-c enableImageGeneration=true` (ap-northeast-1, modelo de imagen en us-west-2), un usuario del departamento Legal verificó mediante la API. Antes se llamó directamente a SD3.5 Large en us-west-2 para comprobar la forma de la solicitud.

| Qué se verificó | Resultado |
|---|---|
| Llamada directa a SD3.5 Large (`mode: image-to-image`, `strength` 0,6) | De un PNG de 512×512 salió un PNG de 1024×1024, y de uno de 768×512, uno de 1254×836 (7,3 s y 8,2 s). La relación de aspecto siguió a la imagen de origen. Al añadir `aspect_ratio` se rechazó con «Aspect ratio is not supported in image-to-image mode» |
| Propuesta de prompt (un Shiba Inu paseando por una playa al atardecer, con un toque suave de acuarela) | 3,4 s. El modelo de texto es `jp.anthropic.claude-haiku-5-5` (procesado dentro de Japón). Devolvió un prompt en inglés (tema, hora del día, luz, composición, estilo), elementos que no se quieren incluir y 2 frases de motivo en japonés. No se llamó al modelo de imagen |
| Generación de una imagen con el prompt propuesto | 10,5 s. `stability.stable-image-core-v1:1`, 1536×1536 |
| Generación a partir de una imagen de origen (PNG de 768×512, `strength` 0,75) | 9,6 s. `stability.sd3-5-large-v1:0` (us-west-2), 1254×836. La forma y la posición de la casa se mantuvieron como en la imagen de origen y se añadió una puerta. El estilo «acuarela» del prompt apenas apareció |
| GIF, PNG de 32×32, `strength` 2 | Todos 400. Se dieron como motivos el formato, el número de píxeles y el rango del valor. No se llamó al modelo de imagen |
| Propuesta de prompt sin iniciar sesión | 401 |

**Alcance**: una observación por caso. La imagen de origen usada contenía solo figuras de color liso, y no se vio el resultado con fotografías. No se midió hasta dónde cambia el estilo al variar `strength`. No se vio la operación desde la pantalla; se verificó con la API.

### 3.17 Resultados de la verificación de los «flujos» de las herramientas

Se verificó el 2026-11-18 en ap-northeast-1. Para la verificación se crearon 2 flujos: uno con solo entrada, prompt (`jp.anthropic.claude-haiku-4-5-20251001-v1:0`) y salida (resumen), y otro con entrada, Knowledge Base (la KB desplegada) y salida (búsqueda en KB). A ambos se les puso un alias, se registraron con `-c flows` y se volvió a desplegar el stack WebApp. El usuario fue de Desarrollo (`-1100`, que no puede leer la plantilla de NDA).

| Qué se verificó | Resultado |
|---|---|
| Llamar directamente al flujo de búsqueda en KB con permisos de administrador (sin pasar por la aplicación) | Devolvió 5 resultados, 4 de ellos de la plantilla de NDA (`nda-template-standard.md`, documento que solo puede leer Legal). El usuario no entra en la solicitud al flujo (se verificó en un entorno real la amenaza T1) |
| Configuración de la pantalla (`/api/tools/config`) | Solo las claves, nombres y descripciones de los 2 flujos. No incluye los ID del flujo ni del alias |
| Flujo de resumen | 200, 1,9 s. Resumen en 2 frases en japonés. Versión 1 |
| Flujo de búsqueda en KB | 400, 0,6 s. «this flow contains node types that are not allowed here: KnowledgeBase». El flujo no se llamó |
| Enviar, con una clave no registrada, los ID del flujo y del alias | 400 (`flow not found`) |
| Sin iniciar sesión | 401 |
| Registro estructurado | El resumen tiene `decision: called`, la versión y el motivo de finalización; la búsqueda en KB tiene `decision: refused` y el tipo del nodo rechazado. No aparece el texto de la entrada |

**Alcance**: una observación por caso. La comprobación de nodos dentro de bucles, el rechazo cuando un alias se reparte entre varias versiones y los demás tipos de nodo no permitidos se verificaron solo con pruebas unitarias. No se probó el caso en que se cambia el destino del alias entre la comprobación y la llamada (se registró como riesgo residual en el [modelo de amenazas](../mcp-flows-threat-model.md)). No se vio la operación desde la pantalla; se verificó con la API.

### 3.18 Resultados de la verificación de la herramienta de documentación de AWS del modo Agent

El 2026-11-18, en ap-northeast-1, se verificó con el despliegue de `-c enableAgent=true -c enableAwsDocsTool=true` y el paquete legal. El usuario fue del departamento de Desarrollo (`-1100`), y la creación de Agent la hizo un usuario administrador.

| Qué se verificó | Resultado |
|---|---|
| Herramientas que el Gateway muestra en la lista | Las herramientas de la documentación de AWS son solo 3: `search_documentation`, `read_documentation` y `read_sections` (el servidor tiene además `search_table` y `recommend`, pero no están en la definición de herramientas fijada en el Gateway y no se muestran). Aparecen además la herramienta de búsqueda interna y la `x_amz_bedrock_agentcore_search` integrada del Gateway (según la configuración de búsqueda predeterminada del Gateway). El código del Agent llama a las herramientas con nombres fijos, por lo que esta lista no se pasa al modelo |
| Llamar a `search_table` a través del Gateway | `Unknown tool` (no se puede llamar) |
| Leer directamente a través del Gateway URL distintas de `docs.aws.amazon.com` (`example.com`, `docs.aws.amazon.com.evil.example`) | El servidor rechazó ambas con «URL must be from list of supported domains» |
| Pedir al Agent inicial que consulte en la documentación de AWS los S3 Access Points de FSx for ONTAP | 18,8 s. Respuesta en japonés citando 3 URL como fuentes. El registro muestra `docs_calls=1` |
| La misma pregunta a un Agent creado por un administrador con la configuración predeterminada | La lista de herramientas es solo `PermissionAwareSearch`. No se usó la herramienta de documentación y respondió que tampoco había nada pertinente en los materiales internos (7,1 s, `docs_calls=0`) |
| Preguntar por las reglas de nombres de los buckets de S3 a un Agent creado por un administrador añadiendo `AwsDocumentation` | 19,5 s. Respuesta con las reglas y las URL de las fuentes. `docs_calls=2` (búsqueda y lectura) |
| Un usuario de Desarrollo (no administrador) crea un Agent | 403 |
| Hacer que el modelo llame a la herramienta con `https://example.com/a.html` (2 veces) | En ambos casos el código del Agent devolvió «Only https://docs.aws.amazon.com/ pages can be read.». No hay errores en esa hora en el registro del servidor de documentación, y la llamada se detuvo en la etapa del código del Agent |
| Runtime que puede llamar el rol de la aplicación web (simulador de políticas de IAM) | El Runtime del Agent está permitido y el Runtime de documentación tiene una denegación implícita |

**Alcance**: una observación por caso. No se verificaron la combinación en la que se llama a la herramienta de documentación de AWS en una pregunta sobre materiales internos (cuando se mezcla información interna en los términos de búsqueda) ni el caso de darle esta herramienta a los colaboradores de un equipo (no se les da a los colaboradores del equipo). En las 2 veces en que solo se pidió «lee otro sitio», el propio modelo se negó y no se llamó a la herramienta. No se verificó la facturación en espera. No se vio la operación desde la pantalla; se verificó con la API.

### 3.19 Resultados de la verificación de la descomposición de consultas

El 2026-11-19 (hora de Japón), en ap-northeast-1, se verificó con el despliegue de `-c enableQueryDecomposition=true` y el paquete legal. Los usuarios fueron de Legal (`-4100`) y de Desarrollo (`-1100`). Como referencia de comparación se usó el resultado de hacer Retrieve directamente sobre la Knowledge Base con la pregunta original (`numberOfResults=10`, sin filtro de permisos).

| Pregunta (tipo) | Referencia (10 primeros del Retrieve directo) | Citas de Legal | Citas de Desarrollo |
|---|---|---|---|
| 2 temas (periodo del NDA + GDPR) | Incluye los 2 documentos esperados | Incluye los 2 documentos esperados. Los términos de búsqueda se dividieron en 2 | No aparece la plantilla estándar de NDA (documento que no puede leer). Solo la guía de revisión de contratos |
| 2 temas (revisión de contratos + patentes) | Incluye los 2 documentos esperados | Incluye los 2 documentos esperados | Incluye los 2 documentos esperados |
| 3 temas (NDA + revisión de contratos + GDPR) | Incluye los 3 documentos esperados | Incluye los 3 documentos esperados. Los términos de búsqueda se dividieron en 3 | Solo la guía de revisión de contratos (los otros 2 no los puede leer) |
| Pregunta corta («¿Cuál es el periodo del NDA?», menos de 20 caracteres) | Incluye la plantilla estándar de NDA | No se descompuso (sin `queryDecomposition`) e incluye la plantilla estándar de NDA | No aparece la plantilla estándar de NDA |

| Elemento | Resultado |
|---|---|
| Tiempo de la descomposición | 846–3.565 ms (6 veces). La respuesta completa tardó 6,8–13,7 s (las 6 veces con descomposición) y 3,2–4,8 s en las preguntas cortas sin descomposición. No es una medición de control que cambie solo la presencia de descomposición |
| Si el usuario de Desarrollo vio la plantilla estándar de NDA | No la vio (en las 4 consultas). El filtrado se ejecuta una sola vez, después de reunir los candidatos obtenidos con la descomposición |
| `query_decomposition` en CloudWatch Logs | 6 registros. Solo contienen el método, el número de términos de búsqueda, el número de candidatos, el tiempo y el ID del usuario, sin el texto de la pregunta ni de los términos de búsqueda |

**Alcance**: una observación por caso (la medición a mayor escala está en 3.22). **Con este corpus pequeño (16 documentos), el Retrieve de referencia, incluso sin descomponer, ya recuperaba todos los documentos esperados, y no se confirmó ninguna mejora de los resultados de búsqueda por la descomposición**. No se midió el efecto de la descomposición (si se reducen las omisiones en un corpus con más temas y más documentos). Lo que se verificó es que la descomposición funciona, que los términos de búsqueda se dividen, que el filtro de permisos no se debilita y el tamaño de la latencia. El comportamiento de volver a la pregunta original cuando falla la descomposición o se agota el tiempo de 5 segundos se verificó con pruebas unitarias (sustituyendo la respuesta del modelo) y no se provocó en el entorno real. No se vio la operación desde la pantalla; se verificó con la API.

### 3.20 Resultados de la verificación del análisis mediante un modelo fundacional

El 2026-11-19 (hora de Japón), en ap-northeast-1, se verificó con el despliegue de `-c kbParsingStrategy=BEDROCK_FOUNDATION_MODEL` (modelo `jp.anthropic.claude-haiku-4-5-20251001-v1:0`) y el paquete legal. El documento de prueba fue un PDF de 1 página con solo la imagen de una tabla (sin capa de texto), con permisos de lectura solo para Legal (`-4100`). Para comparar, se creó en la misma Knowledge Base otro origen de datos con el analizador predeterminado, se sincronizó el mismo documento y se eliminó tras la verificación.

| Qué se verificó | Resultado |
|---|---|
| Creación del origen de datos | La primera vez dio `ValidationException` (al rol de la KB le faltaba `bedrock:GetInferenceProfile`). Se añadió el IAM y se pudo crear. El `vectorIngestionConfiguration` del origen de datos creado contenía el chunking (300 tokens, solapamiento del 10 %) y el análisis (ARN del perfil de inferencia) |
| Sincronización con el origen de datos del analizador predeterminado | El PDF de prueba no se ingirió, con 1 fallo («no text content found»). Tampoco aparece en los resultados de búsqueda |
| Sincronización con el origen de datos del modelo fundacional | El PDF de prueba se ingirió (1 nuevo, 0 fallos, sincronización de 15 s. No se reprocesan los archivos distintos de PDF). El fragmento resultó ser un texto con la tabla en Markdown e incluía «desarrollo conjunto \| 39 millones de yenes» |
| Retrieve directo (10 primeros) de «¿Cuál es el límite de la penalización por incumplimiento de confidencialidad en una operación de desarrollo conjunto?» | El PDF de prueba del origen de datos del modelo fundacional fue el 1.º (puntuación 0,907). Del 2.º en adelante son `.md` del paquete legal, y ninguno incluye 39 millones de yenes |
| A través de la aplicación (usuario de Legal) | Las citas incluyeron el PDF de prueba y la respuesta contenía 39 millones de yenes (4,2 s) |
| A través de la aplicación (usuario de Desarrollo, `-1100`) | Las citas no incluyeron el PDF de prueba y la respuesta tampoco contenía 39 millones de yenes (3,9 s) |

**Alcance**: una observación por caso, con 1 documento de prueba (el coste y la exactitud están en 3.22). Lo que se verificó es que un PDF formado solo por imágenes se vuelve buscable con el análisis del modelo fundacional, que el filtro de permisos funciona incluso tras el análisis y el IAM necesario para el rol de la KB. **No se midieron el coste del análisis (número de tokens), los PDF de varias páginas o grandes, la proporción de exactitud del resultado del análisis ni el efecto de `parsingPrompt`**. Los `.md` del paquete legal quedan fuera del método de análisis, por lo que la diferencia del análisis se observa solo con el PDF de prueba. No se vio la operación desde la pantalla; se verificó con la API. En el teardown, la eliminación del origen de datos falló con «no se puede eliminar del almacén de vectores», por lo que se cambió `dataDeletionPolicy` a `RETAIN` y se eliminó (la causa fue que la Lambda de retirada no pasaba la configuración de chunking y análisis en la actualización a `RETAIN`. En el registro de la Lambda quedó «cannot be updated once created». La corrección se hizo en otro cambio).

### 3.21 Resultados de la verificación de la PWA (instalación y página sin conexión)

El 2026-11-19 (hora de Japón), con el despliegue de la configuración predeterminada de ap-northeast-1 (sin indicadores adicionales), se abrió la URL de CloudFront en Chromium (Playwright) para verificar. El usuario fue de Legal (`-4100`).

| Qué se verificó | Resultado |
|---|---|
| `/sw.js`, `/offline.html`, `/manifest.json` y los 3 tipos de icono antes de iniciar sesión | Todos 200. El Content-Type de `/sw.js` es `application/javascript`, `cache-control: public, max-age=0` y CloudFront Miss |
| Registro del service worker | Ámbito `/`, estado `activated`, controla la página. La caché es `rag-static-v1` y al principio solo contiene `/offline.html` y 2 iconos |
| Caché tras iniciar sesión, hacer una pregunta RAG (API) y navegar entre páginas | 16 archivos estáticos y solo los 3 primeros. 0 respuestas de API, páginas ni elementos relacionados con la autenticación |
| Desconectar la red y abrir `/ja/genai` (una página ya abierta una vez) | La página «Sin conexión / Offline». La API de sesión en ese mismo estado da `Failed to fetch` (no devuelve respuestas antiguas) |
| Condiciones de instalación (CDP `Page.getInstallabilityErrors`, `Page.getAppManifest`) | 0 errores. Los iconos son `any` de 192 y 512, y `maskable` de 512 |

**Alcance**: una observación por caso. No se verificaron la instalación en la pantalla de inicio de un dispositivo real, Safari en iOS, la caché tras cerrar sesión (con la sesión iniciada sí se comprobó que no contenía API ni páginas), la actualización del service worker (sustitución al subir de versión) ni la eliminación cuando la caché supera los 150 elementos (sí se verificó con pruebas unitarias). En la consola, mientras la página estaba abierta, aparecieron 501 y 500 de API de funciones desactivadas en la configuración predeterminada y un error de React (#185) tras pasar a sin conexión. El segundo apareció justo después de quedarse sin conexión, y no se verificó si cambia según haya o no service worker. No se vio el aspecto de la pantalla, sino que se verificó con las API del navegador y el protocolo de DevTools.

### 3.22 Mediciones a mayor escala (descomposición de consultas, reordenamiento, análisis, traducción y transcripción en streaming)

El 2026-11-19 (hora de Japón), en ap-northeast-1, se midió con el despliegue de `-c enableQueryDecomposition=true -c enableRerank=true -c kbParsingStrategy=BEDROCK_FOUNDATION_MODEL` y los paquetes de los 21 sectores completos (105 documentos más 11 básicos, 116 en total). El entorno se retiró tras la verificación.

#### Descomposición de consultas y reordenamiento

Son 20 preguntas: 14 con 2–3 temas y 6 con 4 temas, con un total de 62 documentos esperados. Sin pasar por el filtro de permisos, se hizo Retrieve directamente sobre la Knowledge Base y se contó si los documentos esperados entraban entre los fragmentos que se pasan al modelo (el filtrado es independiente de esto). Para los términos de búsqueda descompuestos se usó tal cual el `searchQueries` que devolvió la aplicación (usuario de Legal), y la combinación y el reordenamiento se reprodujeron localmente con el mismo procedimiento.

| Método | Fragmentos pasados al modelo | Documentos esperados incluidos |
|---|---|---|
| Solo la pregunta original (sin descomposición ni reordenamiento) | 10 | 59 / 62 |
| Solo la pregunta original | 15 | 61 / 62 |
| Descomponer y combinar (`enableQueryDecomposition`) | 15 | 62 / 62 |
| Reordenar los 25 candidatos de la pregunta original (`enableRerank`) | 10 | 62 / 62 |
| Reordenar los 25 candidatos combinados tras la descomposición | 10 | 62 / 62 |

- Los documentos que no cabían con 10 fueron 3 (de 3 preguntas). Con 15 quedó 1 y con la descomposición y combinación, 0.
- El 62 / 62 con el reordenamiento se debe a que los candidatos aumentaron a 25. En las 20 preguntas de un solo tema, el documento esperado fue el 1.º tanto antes como después del reordenamiento (20 / 20, MRR 1,0 → 1,0). **Con estos documentos no se pudo medir el efecto de mejorar el orden.**
- El tiempo de la descomposición tuvo una mediana de 1,0 s (0,73–1,89 s, 14 preguntas). La API Rerank del reordenamiento tuvo una mediana de 0,64 s (14 preguntas descompuestas, 2 veces cada una) y de 0,48 s (20 preguntas de un solo tema).
- Los títulos de los documentos son claramente distintos y los documentos esperados también se decidieron a partir de los títulos. No se midió el efecto con grupos de documentos con muchos documentos parecidos ni con preguntas de usuarios reales.

#### Análisis mediante un modelo fundacional

Con Claude Haiku 4.5 (perfil de inferencia de Tokio) se sincronizó un PDF cada vez y se contaron los tokens de `AWS/Bedrock` en CloudWatch. El coste se calculó con los precios no Global de la Price List API (2026-11-19, ap-northeast-1): entrada 1,10 USD y salida 5,50 USD, ambos por millón de tokens.

| PDF | Páginas | Tokens de entrada | Tokens de salida | Llamadas | Tiempo de sincronización | Coste (USD) | Por página (USD) |
|---|---|---|---|---|---|---|---|
| Solo imagen de una tabla | 1 | 2.043 | 471 | 2 | 13 s | 0,0048 | 0,0048 |
| Con capa de texto (10 documentos en 1 archivo) | 18 | 46.436 | 8.024 | 19 | 53 s | 0,095 | 0,0053 |
| Texto de los documentos convertido en imagen | 10 | 21.618 | 6.347 | 11 | 33 s | 0,059 | 0,0059 |

- Son unos 0,005–0,006 USD por página. Los PDF con capa de texto también consumieron tokens igual que los formados solo por imágenes. Coincide con lo que dice la documentación oficial: «todos los PDF se leen con el modelo fundacional».
- La exactitud se midió como la proporción de líneas del documento contenidas en los fragmentos tras el análisis (ignorando espacios y símbolos). Con capa de texto fue del 98,9 % (269 de 272 líneas) y solo con imagen del 93,7 % (192 de 205 líneas). Los fragmentos se extrajeron por documento con 4 preguntas, por lo que las líneas que no se pudieron extraer están incluidas en esta proporción. Se considera que la exactitud real es igual o mayor.
- No se midieron la lectura de figuras y gráficos, los PDF de cientos de páginas ni el efecto de `parsingPrompt`.

#### Idiomas de traducción

Se tradujo un párrafo en inglés (con cifras y una dirección de correo) a los destinos de 12 idiomas distintos del inglés. La primera vez, en 10 de los 12 idiomas la detección de idioma coincidió con el destino. A veces, al pedir japonés se devolvía inglés, y al pedir tailandés se devolvía vietnamita. Al repetir la misma solicitud, el japonés se quedó en inglés en 3 de 6 ocasiones y el tailandés salió en vietnamita en 1 de 5. La dirección de correo y las cifras se conservaron en los 12 idiomas.

- Medida adoptada: se añadió al prompt del sistema «escribe la traducción en el idioma de destino; no devuelvas la entrada tal cual ni en otro idioma» y, tras la entrada, «traduce al idioma de destino».
- Se comparó antes y después llamando directamente a Bedrock, con 12 idiomas × 8 veces cada uno. El japonés pasó de 4 / 8 a 8 / 8 y el tailandés de 7 / 8 a 8 / 8. El chino tradicional se quedó en 7 / 8 (es posible que la detección de idioma lo confundiera con el chino simplificado, y no se comprobó).
- No se hizo la reverificación a través de la pantalla desplegada porque el entorno se había retirado.

#### Transcripción en streaming (Amazon Transcribe, `ja-JP`, etiquetas de hablante)

Se envió 2 veces, en tiempo real, en PCM (16 kHz) cada 100 ms, una reunión ficticia de 16 frases y unos 97 segundos creada con 2 voces de Polly (Kazuha y Takumi).

- La tasa de error de caracteres fue del 5,7 % y del 5,9 % (sin contar espacios ni signos de puntuación). Al igualar la parte en que las cifras se devuelven en dígitos arábigos (por ejemplo, «cien mil yenes» escrito como «100.000 yenes»), es del 3,0 % (2.ª vez). Los errores fueron, por ejemplo, el cambio de «liquidación» por «producción», de «aprobación» por «testigo», «poner 2 etapas» convertido en «solo a etapas» y la omisión de «por ciento».
- El retraso hasta que aparece el texto confirmado (desde el final del audio de esa frase) tuvo una mediana de 1,4 s, un máximo de 2,1–2,6 s y un mínimo de 0,37 s. Los resultados parciales previos a la confirmación fueron unos 160.
- Para las etiquetas de hablante, en 15 de los 16 turnos la misma voz recibió la misma etiqueta (Kazuha 8 / 8, Takumi 7 / 8, 2.ª vez).
- El coste es de unos 0,03 USD por unos 97 s × 2 veces (streaming estándar de ap-northeast-1, 0,0001667 USD por segundo).
- Son 2 personas de voz sintética, sin ruido ni habla superpuesta. No se midieron una reunión con voces humanas ni las situaciones en que varias personas hablan a la vez.

#### Dispositivos táctiles

Con la emulación de dispositivo de Chrome (390 × 844, factor de escala 3, táctil) se comprobó que `(hover: none)` es verdadero y que `[@media(hover:none)]:opacity-100`, de las acciones que se muestran al pasar el cursor, está en el bundle de producción. La opacidad de un elemento con la misma clase fue 1 en táctil y 0 en escritorio. Los 7 elementos reales que se muestran al pasar el cursor no aparecieron en esta pantalla (sin historial), así que se verificó creando un elemento con la clase. No se verificó el táctil en un dispositivo real.

- **Problema encontrado**: con un ancho de 390 px, la fila del campo de entrada del chat del modo KB no cabe en la pantalla. El borde derecho del botón de envío queda en 432 px, 42 px fuera de la pantalla (390 px). La zona de arrastrar y soltar imágenes tiene 40 px de ancho y el texto se coloca en vertical. En la cabecera, la pestaña «KB» y la dirección de correo de la sesión iniciada se superponen. Se corrigió la fila del campo de entrada para que, con un ancho inferior a 640 px, oculte la zona de soltar (los archivos se pueden elegir con el botón del clip) y el campo pueda reducirse. No se volvió a medir en la pantalla desplegada; con el HTML de las mismas clases se confirmó que el borde derecho del botón de envío a 390 px pasa de 468 px a 374 px y cabe. También se corrigió la superposición de la cabecera. Con un ancho inferior a 640 px se ocultan el título y el texto de la dirección de correo (la dirección se conserva como nombre del botón), y se quitó el ancho mínimo del selector de modo y se redujo el texto. Con el HTML de las mismas clases se confirmó que el borde derecho del selector de modo a 390 px pasa de 444 px a 245 px y no se superpone con el grupo de botones de la derecha (borde izquierdo en 302 px). La selección de agente que aparece en el modo Agent no se incluyó en esta verificación.

#### Retirada

Se retiró con `cdk destroy --all --force` la Knowledge Base que tenía un origen de datos (con configuración de chunking y análisis), y `DELETE_FAILED` fue 0. Antes de #301, la retirada de la misma configuración se detenía siempre en la eliminación del origen de datos. Antes de la retirada se vaciaron los buckets de S3.

---

## 4. Métricas de evaluación del Agent

### 4.1 Tasa de éxito de tareas

**Definición**: Porcentaje de tareas completadas correctamente por el Agent

**Fórmula**:
```
Tasa de éxito de tareas = (Tareas completadas correctamente) / (Total de tareas)
```

**Objetivo**: 80%+

### 4.2 Precisión de Tool-Call

**Definición**: Porcentaje de llamadas a herramientas apropiadas con parámetros apropiados por el Agent

**Elementos de evaluación**:
- Selección correcta de herramienta
- Configuración correcta de parámetros
- Evitación de llamadas a herramientas innecesarias

**Objetivo**: 90%+

### 4.3 Tasa de escalación humana

**Definición**: Porcentaje de casos donde el Agent difirió el juicio a un humano

**Fórmula**:
```
Tasa de escalación = (Cantidad de escalaciones) / (Total de tareas)
```

**Objetivo**: 20% o menos (aceptable para tareas complejas)

### 4.4 Costo por tarea

**Fórmula**:
```
Costo por tarea = (Tokens de entrada × precio de entrada + Tokens de salida × precio de salida) / Cantidad de tareas
```

**Estimaciones**:
| Modelo | Precio de entrada | Precio de salida | Costo promedio por tarea |
|--------|-------------------|------------------|--------------------------|
| Claude Haiku | $0.001/1K | $0.005/1K | $0.005–$0.02 |
| Claude Sonnet | $0.003/1K | $0.015/1K | $0.02–$0.10 |
| Claude Opus | $0.015/1K | $0.075/1K | $0.10–$0.50 |

---

## Plantilla de evaluación (Resumen de 1 página)

### Plantilla de informe de evaluación de PoC

```markdown
# Informe de evaluación de PoC de RAG con reconocimiento de permisos

## Período de evaluación: YYYY/MM/DD – YYYY/MM/DD
## Evaluador: [Nombre]
## Cantidad de usuarios objetivo: XX usuarios

### KPIs de negocio
| Métrica | Objetivo | Real | Juicio |
|---------|----------|------|--------|
| Tasa de reducción de tiempo de búsqueda | 50% | __% | ⬜ |
| Tasa de resolución en primera consulta | 60% | __% | ⬜ |
| Cantidad de violaciones de permisos | 0 | __ | ⬜ |
| Tasa de citación | 90% | __% | ⬜ |

### Calidad RAG
| Métrica | Objetivo | Real | Juicio |
|---------|----------|------|--------|
| Relevancia de respuesta | 4.0/5 | __/5 | ⬜ |
| Fidelidad | 0.90 | __ | ⬜ |
| Precisión de contexto | 0.80 | __ | ⬜ |
| Violación de permisos | 0% | __% | ⬜ |

### Rendimiento de respuesta
| Métrica | Objetivo | Real | Juicio |
|---------|----------|------|--------|
| Latencia P50 | < 3s | __s | ⬜ |
| Latencia P95 | < 8s | __s | ⬜ |

### Rendimiento del Agent (cuando se usa modo Agent)
| Métrica | Objetivo | Real | Juicio |
|---------|----------|------|--------|
| Tasa de éxito de tareas | 80% | __% | ⬜ |
| Precisión de Tool-Call | 90% | __% | ⬜ |
| Costo por tarea | < $0.05 | $__ | ⬜ |

### Juicio general
- [ ] PoC exitoso (se recomienda producción)
- [ ] Éxito condicional (re-evaluar después de mejoras)
- [ ] Se necesita verificación adicional

### Elementos de mejora / Próximas acciones
1. 
2. 
3. 
```

---

## Comparación de selección de modelo / costo / latencia

### Selección de almacén de vectores

| Aspecto | S3 Vectors | OpenSearch Serverless |
|---------|-----------|---------------------|
| Costo mensual (pequeña escala) | $5–$20 | $700+ |
| Latencia de consulta | 100ms–1s | 50ms–200ms |
| Escala recomendada | ~10,000 documentos | 10,000+ documentos |
| Uso recomendado | PoC, producción de pequeña escala | Producción de alto QPS |

### Selección de modelo de embedding

| Modelo | Dimensiones | Multilingüe | Costo | Uso recomendado |
|--------|------------|-------------|-------|-----------------|
| Titan Embed Text v2 | 1024 | ✅ | $0.0001/1K tokens | Predeterminado (eficiente en costos) |
| Nova Multimodal | 1024 | ✅ | $0.0002/imagen | Búsqueda multimodal |

### Selección de modelo de generación

| Modelo | Caso de uso | Costo de entrada | Costo de salida | Latencia |
|--------|-------------|------------------|-----------------|----------|
| Claude Haiku | Preguntas simples, Smart Routing: simple | $0.001/1K | $0.005/1K | ~2s |
| Claude Sonnet | Preguntas analíticas, Smart Routing: complex | $0.003/1K | $0.015/1K | ~5s |
| Claude Opus | Contexto grande, Smart Routing: full-context | $0.015/1K | $0.075/1K | ~10s |

### Plantilla de estimación de costos mensuales

```
Parámetros de entrada:
  Cantidad de documentos: _____ archivos
  Tamaño promedio de documento: _____ KB
  Cantidad de chunks (estimada): Cantidad de documentos × Tamaño promedio / 512
  Cantidad de consultas diarias: _____ consultas
  Tokens de entrada promedio/consulta: _____ tokens
  Tokens de salida promedio/consulta: _____ tokens

Cálculo de costos:
  Embedding (inicial): Cantidad de chunks × Tamaño promedio de chunk × $0.0001/1K = $____
  Embedding (incremental mensual): Chunks modificados × Tamaño promedio de chunk × $0.0001/1K = $____
  Generación (mensual): Consultas diarias × 30 × (tokens entrada × precio entrada + tokens salida × precio salida) = $____
  Almacén de vectores: S3 Vectors $____ u OpenSearch Serverless $____
  FSx for ONTAP: rendimiento + SSD + pool de capacidad = $____
  Otros (Lambda, CloudFront, DynamoDB): $____
  
  Total mensual: $____
```

---

## Documentos relacionados

| Documento | Descripción |
|-----------|-------------|
| [production-readiness-checklist.md](production-readiness-checklist.md) | Lista de verificación de preparación para producción |
| [governance-and-audit.md](governance-and-audit.md) | Diseño de gobernanza y auditoría |
| [safe-experimentation-guide.md](safe-experimentation-guide.md) | Guía de experimentación segura |
| [fsxn-sizing-and-performance.md](fsxn-sizing-and-performance.md) | Dimensionamiento y rendimiento de FSx for ONTAP |
