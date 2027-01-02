# Guía de autenticación y gestión de usuarios

**🌐 Language:** [日本語](../auth-and-user-management.md) | [English](../en/auth-and-user-management.md) | [한국어](../ko/auth-and-user-management.md) | [简体中文](../zh-CN/auth-and-user-management.md) | [繁體中文](../zh-TW/auth-and-user-management.md) | [Français](../fr/auth-and-user-management.md) | [Deutsch](../de/auth-and-user-management.md) | **Español**

**Fecha de creación**: 2026-04-02
**Versión**: 3.4.0

---

## Descripción general

Este sistema ofrece dos modos de autenticación. Puede alternar entre ellos mediante los parámetros de contexto CDK durante el despliegue.

| Modo | Parámetro CDK | Creación de usuario | Registro de SID | Uso recomendado |
|------|--------------|--------------------|-----------------|-----------------| 
| Correo/Contraseña | `enableAdFederation=false` (predeterminado) | El administrador crea manualmente | El administrador registra manualmente | PoC / Demo |
| AD Federation | `enableAdFederation=true` | Creación automática en el primer inicio de sesión | Registro automático al iniciar sesión | Producción / Empresa |
| OIDC/LDAP Federation | `oidcProviderConfig` especificado | Creación automática en el primer inicio de sesión | Registro automático al iniciar sesión | Multi-IdP / Entornos LDAP |

### Aprovisionamiento de usuarios sin intervención

Los modos AD Federation y OIDC/LDAP Federation logran un "aprovisionamiento de usuarios sin intervención". Este mecanismo mapea automáticamente los permisos de usuario existentes del servidor de archivos (FSx for NetApp ONTAP) a los usuarios de la interfaz RAG.

- Los administradores no necesitan crear usuarios manualmente en el sistema RAG
- Los usuarios no necesitan auto-registrarse
- Cuando un usuario gestionado por un IdP (AD/Keycloak/Okta/Entra ID, etc.) inicia sesión por primera vez, la creación del usuario en Cognito → obtención de permisos → registro en DynamoDB se realizan automáticamente
- Los cambios de permisos en el servidor de archivos se reflejan automáticamente en el siguiente inicio de sesión después de que expire el TTL de la caché (24 horas)

```
IdP (AD/OIDC) ──autenticación──> Cognito User Pool
                              │
                        Post-Auth Trigger
                              │
                              v
                    Identity Sync Lambda
                     ┌────────┴────────┐
                     │                 │
              SSM PowerShell      Consulta LDAP directa
              (Windows AD)     (OpenLDAP/FreeIPA)
                     │                 │
                     └────────┬────────┘
                              │
                     SID / UID+GID / Groups
                              │
                              v
                    DynamoDB user-access Table
                              │
                              v
                    Filtrado de permisos en la búsqueda RAG
```

---

## Modo 1: Autenticación por correo/contraseña (predeterminado)

### Funcionamiento

```
User -> CloudFront -> Next.js Sign-in Page
  -> Cognito USER_PASSWORD_AUTH (email + password)
  -> JWT issued -> Session Cookie -> Chat UI
```

Los usuarios se crean directamente en el Cognito User Pool e inician sesión con su dirección de correo electrónico y contraseña.

### Tareas del administrador

#### Paso 1: Crear usuarios en Cognito

```bash
# post-deploy-setup.sh se ejecuta automáticamente, o manualmente:
bash demo-data/scripts/create-demo-users.sh
```

#### Paso 2: Registrar datos SID en DynamoDB

```bash
# Registrar datos SID manualmente
bash demo-data/scripts/setup-user-access.sh
```

Este script registra lo siguiente en la tabla DynamoDB `user-access`:

| userId | userSID | groupSIDs | Alcance de acceso |
|--------|---------|-----------|------------------|
| admin@example.com | S-1-5-21-...-500 | [...-512, S-1-1-0] | Todos los documentos |
| user@example.com | S-1-5-21-...-1001 | [S-1-1-0] | Solo público |

### Limitaciones

- Cada vez que se añade un usuario, el administrador debe actualizar manualmente tanto Cognito como DynamoDB
- Los cambios en la pertenencia a grupos de AD no se reflejan automáticamente
- No es adecuado para operaciones a gran escala

---

## Modo 2: AD Federation (recomendado: empresa)

### Funcionamiento

```
AD User -> CloudFront UI -> "AD Sign-in" button
  -> Cognito Hosted UI -> SAML IdP (AD)
  -> AD authentication
  -> Cognito auto user creation
  -> Post-Auth Trigger -> AD Sync Lambda
  -> DynamoDB SID auto-registration (24h cache)
  -> OAuth Callback -> Session Cookie -> Chat UI
```

Cuando un usuario de AD inicia sesión a través de SAML, las tres operaciones siguientes se realizan automáticamente.

1. **Creación automática de usuario en Cognito** — Se genera automáticamente un usuario de Cognito a partir del atributo de correo electrónico en la aserción SAML
2. **Obtención automática de SID** — AD Sync Lambda obtiene el SID del usuario + SIDs de grupo desde AD
3. **Registro automático en DynamoDB** — Los datos SID obtenidos se guardan en la tabla `user-access` (caché de 24 horas)

No se requiere trabajo manual del administrador.

### Comportamiento de AD Sync Lambda

| Tipo de AD | Método de obtención de SID | Infraestructura requerida |
|-----------|--------------------------|--------------------------|
| Managed AD | LDAP o PowerShell a través de SSM | AWS Managed AD + (opcional) Windows EC2 |
| Self-managed AD | PowerShell a través de SSM | Windows EC2 (unido a AD) |

#### Comportamiento de la caché
- Primer inicio de sesión: consulta AD para obtener SIDs, guarda en DynamoDB
- Inicios de sesión posteriores (dentro de 24 horas): usa la caché de DynamoDB, omite la consulta a AD
- Después de 24 horas: vuelve a obtener desde AD en el siguiente inicio de sesión

#### Comportamiento en caso de error
- El inicio de sesión no se bloquea aunque AD Sync Lambda falle (solo registro de errores)
- Si no hay datos SID, el filtrado SID opera en modo Fail-Closed (todos los documentos denegados)

### Patrón A: AWS Managed AD

```bash
npx cdk deploy --all \
  -c enableAdFederation=true \
  -c adType=managed \
  -c adPassword="YourStrongP@ssw0rd123" \
  -c adDirectoryId=d-0123456789 \
  -c samlMetadataUrl="https://portal.sso.ap-northeast-1.amazonaws.com/saml/metadata/..." \
  -c cloudFrontUrl="https://dxxxxxxxx.cloudfront.net"
```

#### Pasos de configuración
1. Despliegue CDK (crea Managed AD + SAML IdP + Cognito Domain)
2. Unión de SVM a AD (`post-deploy-setup.sh` se ejecuta automáticamente)
3. Crear una aplicación SAML para Cognito en IAM Identity Center (o especificar un IdP externo con `samlMetadataUrl`)
4. Ejecutar la autenticación AD desde el botón "Iniciar sesión con AD" en la interfaz Cognito Hosted UI

### Patrón B: Self-managed AD + Entra ID

```bash
npx cdk deploy --all \
  -c enableAdFederation=true \
  -c adType=self-managed \
  -c adEc2InstanceId=i-0123456789 \
  -c samlMetadataUrl="https://login.microsoftonline.com/.../federationmetadata.xml" \
  -c cloudFrontUrl="https://dxxxxxxxx.cloudfront.net"
```

#### Pasos de configuración
1. Unir una instancia Windows EC2 a AD y habilitar SSM Agent
2. Crear una aplicación SAML en Entra ID y obtener la URL de metadatos
3. Despliegue CDK
4. Ejecutar la autenticación AD desde el botón "Iniciar sesión con AD" en la interfaz CloudFront

### Lista de parámetros CDK

| Parámetro | Tipo | Predeterminado | Descripción |
|-----------|------|---------------|-------------|
| `enableAdFederation` | boolean | `false` | Habilitar federación SAML |
| `adType` | string | `none` | `managed` / `self-managed` / `none` |
| `adPassword` | string | - | Contraseña de administrador de Managed AD |
| `adDirectoryId` | string | - | AWS Managed AD Directory ID |
| `adEc2InstanceId` | string | - | ID de instancia Windows EC2 unida a AD |
| `samlMetadataUrl` | string | - | URL de metadatos de SAML IdP |
| `adDomainName` | string | - | Nombre de dominio AD (ej.: demo.local) |
| `adDnsIps` | string | - | IPs DNS de AD (separadas por comas) |
| `cloudFrontUrl` | string | - | URL de callback OAuth |

---

## Modo 3: OIDC/LDAP Federation (Multi-IdP / Entornos LDAP)

### Funcionamiento

```
OIDC User -> CloudFront UI -> "Sign in with OIDC" button
  -> Cognito Hosted UI -> OIDC IdP (Keycloak/Okta/Entra ID)
  -> OIDC authentication
  -> Cognito auto user creation
  -> Post-Auth Trigger -> Identity Sync Lambda
  -> LDAP Query or OIDC Claims -> DynamoDB auto-registration (24h cache)
  -> OAuth Callback -> Session Cookie -> Chat UI
```

Cuando un usuario OIDC inicia sesión, las tres operaciones siguientes se realizan automáticamente.

1. **Creación automática de usuario en Cognito** (se genera un usuario de Cognito a partir del atributo email de la aserción OIDC)
2. **Obtención automática de permisos** (Identity Sync Lambda obtiene la información de SID/UID/GID/grupos desde el servidor LDAP o desde los claims OIDC)
3. **Registro automático en DynamoDB** (los datos de permisos obtenidos se guardan en la tabla `user-access`, con caché de 24 horas)

### Activación automática basada en configuración

Cada método de autenticación se activa automáticamente cuando se proporciona su valor de configuración. El costo adicional de recursos de AWS es prácticamente nulo.

| Funcionalidad | Condición de activación | Costo adicional |
|--------------|------------------------|----------------|
| OIDC Federation | `oidcProviderConfig` especificado | Ninguno (el registro de IdP en Cognito es gratuito) |
| Obtención de permisos LDAP | `ldapConfig` especificado | Ninguno (solo el cobro por ejecución de Lambda) |
| Obtención de permisos por claims OIDC | `oidcProviderConfig` especificado + sin `ldapConfig` | Ninguno |
| Filtrado de permisos UID/GID | `permissionMappingStrategy` es `uid-gid` o `hybrid` | Ninguno |
| ONTAP name-mapping | `ontapNameMappingEnabled=true` | Ninguno |

> **Configuración automática de CDK**: al desplegar con CDK especificando `oidcProviderConfig`, se realiza automáticamente lo siguiente:
> - El IdP OIDC se registra en el Cognito User Pool
> - Se crea el Cognito Domain (si no lo creó ya `enableAdFederation=true`)
> - El IdP OIDC se agrega como proveedor admitido al User Pool Client
> - Se crea Identity Sync Lambda y se registra como Post-Authentication Trigger
> - Las variables de entorno OAuth (`COGNITO_DOMAIN`, `COGNITO_CLIENT_SECRET`, `CALLBACK_URL`) se configuran automáticamente en la Lambda de WebAppStack
>
> Si se especifican a la vez `enableAdFederation=true` y `oidcProviderConfig`, se admiten tanto SAML como OIDC y la pantalla de inicio de sesión muestra ambos botones.

### Pantalla de inicio de sesión dinámica

La pantalla de inicio de sesión muestra los botones de forma dinámica según los métodos de autenticación habilitados.

| Métodos de autenticación habilitados | Pantalla de inicio de sesión |
|--------------------|----------------------------|
| Solo correo/contraseña | Formulario de correo/contraseña |
| + SAML | + Botón «Iniciar sesión con AD» |
| + OIDC | + Botón «Iniciar sesión con {providerName}» |
| + SAML + OIDC | + Se muestran ambos botones |

El nombre que se muestra en el botón lo determina el valor de `oidcProviderConfig.providerName`:

| Valor de `providerName` | Botón mostrado |
|----------------------|-----------|
| `Auth0` | «Iniciar sesión con Auth0» |
| `Keycloak` | «Iniciar sesión con Keycloak» |
| `Okta` | «Iniciar sesión con Okta» |
| `EntraID` | «Iniciar sesión con EntraID» |

> **¿Qué botón deben elegir los usuarios LDAP?**
>
> Elija el botón «Iniciar sesión con {providerName}». LDAP es un mecanismo de backend que se encarga de la «obtención de permisos», no de la «autenticación». Los usuarios no necesitan conocer la existencia de LDAP.
>
> ```
> Autenticación (operada por el usuario):  inicio de sesión en el IdP OIDC (Auth0/Keycloak/Okta, etc.)
>                              ↓
> Obtención de permisos (automática y transparente):  Identity Sync Lambda → LDAP Connector → OpenLDAP
>                              ↓
> Resultado:                   uid/gid/grupos se guardan automáticamente en DynamoDB
> ```
>
> El formulario de correo/contraseña es para los usuarios creados directamente en Cognito. Si un usuario OIDC/LDAP inicia sesión por ahí, no se ejecuta la ruta de obtención de permisos de LDAP.

Pantalla de inicio de sesión cuando están habilitadas AD Federation y OIDC Federation (configuración híbrida SAML + OIDC):

![Pantalla de inicio de sesión (híbrido SAML + OIDC)](../screenshots/signin-page-saml-oidc-hybrid.png)

### Patrón C: OIDC + LDAP (OpenLDAP/FreeIPA + Keycloak)

```json
{
  "oidcProviderConfig": {
    "providerName": "Keycloak",
    "clientId": "rag-system",
    "clientSecret": "arn:aws:secretsmanager:ap-northeast-1:123456789012:secret:oidc-client-secret",
    "issuerUrl": "https://keycloak.example.com/realms/main",
    "groupClaimName": "groups"
  },
  "ldapConfig": {
    "ldapUrl": "ldaps://ldap.example.com:636",
    "baseDn": "dc=example,dc=com",
    "bindDn": "cn=readonly,dc=example,dc=com",
    "bindPasswordSecretArn": "arn:aws:secretsmanager:ap-northeast-1:123456789012:secret:ldap-bind-password",
    "userSearchFilter": "(mail={email})",
    "groupSearchFilter": "(member={dn})"
  },
  "permissionMappingStrategy": "uid-gid"
}
```

#### Pasos de configuración
1. Cree una aplicación cliente en el IdP OIDC (Keycloak, etc.) y obtenga `clientId`/`clientSecret`/`issuerUrl`
2. Registre la contraseña de enlace de LDAP en Secrets Manager y obtenga el ARN
3. Configure los parámetros anteriores en `cdk.context.json` y despliegue con CDK
4. Ejecute la autenticación OIDC desde el botón «Iniciar sesión con {providerName}» de la UI de CloudFront

### Patrón D: OIDC Claims Only (sin LDAP)

Patrón en el que el mapeo de permisos se hace solo con los claims de grupo del token OIDC, sin conexión directa a un servidor LDAP.

```json
{
  "oidcProviderConfig": {
    "providerName": "Okta",
    "clientId": "0oa1234567890",
    "clientSecret": "arn:aws:secretsmanager:...",
    "issuerUrl": "https://company.okta.com",
    "groupClaimName": "groups"
  }
}
```

En este caso, hay que configurar el IdP para que incluya el claim `groups` en el token.

> **Nota importante para usuarios de Auth0**: en las aplicaciones compatibles con OIDC de Auth0, los claims personalizados del ID token requieren un espacio de nombres (prefijo de URL). Los claims `groups` sin espacio de nombres se excluyen automáticamente del ID token. Configure un claim con espacio de nombres en el Post Login Action de Auth0 de la siguiente manera:
>
> ```javascript
> // Auth0 Post Login Action
> exports.onExecutePostLogin = async (event, api) => {
>   const groups = ['developers', 'rag-users']; // User's groups
>   api.idToken.setCustomClaim('https://rag-system/groups', groups);
>   api.accessToken.setCustomClaim('https://rag-system/groups', groups);
> };
> ```
>
> El `groupClaimName` del lado de CDK puede seguir siendo `groups`. CDK configura automáticamente el mapeo de atributos `https://rag-system/groups` → `custom:oidc_groups`.

### Patrón E: Híbrido SAML + OIDC

Patrón en el que, además de la AD SAML Federation existente, se habilita también un IdP OIDC.

```json
{
  "enableAdFederation": true,
  "adPassword": "YourStrongP@ssw0rd123",
  "adDomainName": "demo.local",
  "oidcProviderConfig": {
    "providerName": "Okta",
    "clientId": "0oa1234567890",
    "clientSecret": "arn:aws:secretsmanager:...",
    "issuerUrl": "https://company.okta.com"
  },
  "permissionMappingStrategy": "hybrid",
  "cloudFrontUrl": "https://dxxxxxxxx.cloudfront.net"
}
```

### Flujo de obtención de permisos de Identity Sync Lambda

```
Post-Auth Trigger Event
  │
  ├─ Determine auth source (SAML / OIDC / Direct)
  │
  ├─ SAML → existing AD Sync processing (backward compatible)
  │
  └─ OIDC → is ldapConfig set?
       │
       ├─ Yes → look up the user with the LDAP Connector
       │         ├─ get objectSid → store SID-based (source: OIDC-LDAP)
       │         └─ get uidNumber/gidNumber → store UID/GID-based (source: OIDC-LDAP)
       │
       └─ No → get group info from OIDC claims (source: OIDC-Claims)
```

### Lista de parámetros CDK (OIDC/LDAP)

| Parámetro | Tipo | Predeterminado | Descripción |
|-----------|------|---------------|-------------|
| `oidcProviderConfig.providerName` | string | `OIDCProvider` | Nombre de visualización del IdP (se muestra en el botón de inicio de sesión) |
| `oidcProviderConfig.clientId` | string | **Requerido** | ID de cliente OIDC |
| `oidcProviderConfig.clientSecret` | string | **Requerido** | Secreto de cliente OIDC (ARN de Secrets Manager o texto plano. Si se especifica un ARN, se resuelve automáticamente al desplegar con CDK) |
| `oidcProviderConfig.issuerUrl` | string | **Requerido** | URL del emisor OIDC |
| `oidcProviderConfig.groupClaimName` | string | `groups` | Nombre del claim de información de grupo |
| `ldapConfig.ldapUrl` | string | - | URL LDAP/LDAPS (ej.: `ldaps://ldap.example.com:636`) |
| `ldapConfig.baseDn` | string | - | DN base de búsqueda (ej.: `dc=example,dc=com`) |
| `ldapConfig.bindDn` | string | - | DN de enlace (ej.: `cn=readonly,dc=example,dc=com`) |
| `ldapConfig.bindPasswordSecretArn` | string | - | ARN de Secrets Manager de la contraseña de enlace |
| `ldapConfig.userSearchFilter` | string | `(mail={email})` | Filtro de búsqueda de usuario |
| `ldapConfig.groupSearchFilter` | string | `(member={dn})` | Filtro de búsqueda de grupo |
| `permissionMappingStrategy` | string | `sid-only` | Estrategia de mapeo de permisos: `sid-only`, `uid-gid`, `hybrid` |
| `ontapNameMappingEnabled` | boolean | `false` | Integración con ONTAP name-mapping |

> **Consideraciones para el despliegue con CDK**:
> - Si se especifica en `clientSecret` un ARN con el formato `arn:aws:secretsmanager:...`, al desplegar con CDK el valor se obtiene automáticamente de Secrets Manager y se configura en el IdP de Cognito. Como así no hace falta incluir el secreto en texto plano en `cdk.context.json`, en producción se recomienda especificar el ARN.
> - Una restricción de CloudFormation impide modificar o eliminar los atributos personalizados del Cognito User Pool (como `custom:oidc_groups`) una vez creados. El código de CDK excluye el atributo `oidc_groups` de la definición del User Pool y aprovecha que Cognito lo agrega automáticamente al crear el IdP OIDC.
> - Justo después de que un despliegue con CDK actualice el IdP OIDC, el inicio de sesión OIDC puede fallar temporalmente hasta que Cognito vuelva a resolver el endpoint (normalmente se resuelve en 1–2 minutos).
> - El permiso `cognito-idp:AdminGetUser` de Identity Sync Lambda se configura con un ARN comodín basado en la región y la cuenta (`arn:aws:cognito-idp:{region}:{account}:userpool/*`) para evitar una dependencia circular.

### Esquema extendido de DynamoDB

Con OIDC/LDAP Federation, se agregan los siguientes campos al esquema existente:

```json
{
  "userId": "OIDCProvider_user@example.com",
  "userSID": "",
  "groupSIDs": [],
  "uid": 1001,
  "gid": 1001,
  "unixGroups": [
    { "name": "developers", "gid": 1001 },
    { "name": "docker", "gid": 999 }
  ],
  "oidcGroups": ["developers", "project-alpha"],
  "email": "user@example.com",
  "displayName": "User Name",
  "source": "OIDC-LDAP",
  "authSource": "oidc",
  "retrievedAt": 1705750800000,
  "ttl": 1705837200
}
```

| Campo | Tipo | Descripción | Condición |
|-----------|-----|------|------|
| `uid` | Number | UID de UNIX | Al obtener los atributos POSIX de LDAP |
| `gid` | Number | GID primario de UNIX | Al obtener los atributos POSIX de LDAP |
| `unixGroups` | List | Lista de grupos UNIX `[{name, gid}]` | Al obtener los atributos POSIX de LDAP |
| `oidcGroups` | List | Valores del claim de grupo del token OIDC | En la autenticación OIDC |
| `authSource` | String | Fuente de autenticación (`saml`, `oidc`, `direct`) | Todos los registros |

### Consideraciones del LDAP Connector en entornos OpenLDAP

Al usar el LDAP Connector en un entorno OpenLDAP, hay que tener en cuenta lo siguiente.

| Elemento | Contenido |
|------|------|
| Overlay memberOf | El LDAP Connector obtiene los grupos del atributo `memberOf` de la entrada del usuario. El OpenLDAP básico no asigna `memberOf` automáticamente, por lo que hay que agregar `moduleload memberof` y `overlay memberof` en `slapd.conf` y crear entradas `groupOfNames` |
| posixGroup y groupOfNames | `posixGroup` (atributo `memberUid`) y `groupOfNames` (atributo `member`) tienen clases estructurales distintas y no pueden convivir en la misma entrada. Como el overlay `memberOf` requiere `groupOfNames`, se crean las entradas `groupOfNames` en otra OU (por ejemplo, `ou=roles`) |
| Restricción de unixGroups | El LDAP Connector extrae el nombre del grupo del DN de `memberOf`, pero no hace una búsqueda secundaria del `gidNumber` de cada grupo. Por ello el campo `unixGroups` queda como `[{name: "groupname"}]` (sin `gid`), y en el filtrado UID/GID solo se usa el GID primario |
| groupSearchFilter | El `groupSearchFilter` de `cdk.context.json` no se usa en la implementación actual del LDAP Connector. La información de grupos se obtiene del atributo `memberOf` de la entrada del usuario |
| Secrets Manager | La contraseña de enlace se guarda como una cadena de texto plano (no requiere formato JSON) |
| Ubicación en la VPC | Cuando se especifica `ldapConfig`, CDK coloca automáticamente la Lambda dentro de la VPC y crea el grupo de seguridad de LDAP (salida por los puertos 389/636/443) |

### Scripts de configuración de OpenLDAP

Hay scripts disponibles para construir un entorno de prueba de OpenLDAP dentro de la VPC:

```bash
# Build the OpenLDAP server (EC2 + test users/groups)
bash demo-data/scripts/setup-openldap.sh

# Verify the LDAP integration
bash demo-data/scripts/verify-ldap-integration.sh
```

### Integración con ONTAP Name-Mapping

Al configurar `ontapNameMappingEnabled=true`, Permission Resolver Lambda obtiene las reglas de name-mapping a través de la API REST de ONTAP y convierte los nombres de usuario UNIX en nombres de usuario de Windows.

```bash
# Set up ONTAP name-mapping
bash demo-data/scripts/setup-ontap-namemapping.sh

# Verify
bash demo-data/scripts/verify-ontap-namemapping.sh
```

Para más detalles, consulte la [guía de configuración de FSx for ONTAP](../../demo-data/guides/ontap-setup-guide.md), sección 10 (ONTAP name-mapping).

---

## Asignación del rol de administrador

Solo los usuarios con el rol de administrador (`administrator`) pueden cambiar lo que comparten todos los usuarios. Esto abarca la creación, actualización y eliminación de Agents y la asociación de bases de conocimiento, los equipos, las plantillas, las programaciones, las políticas, la carga e importación de la configuración compartida, y la publicación e importación en Agent Registry. La consulta del registro de auditoría también es exclusiva de los administradores. Cuando un usuario sin ese rol llama a la API, esta devuelve 403 y la pantalla no muestra los botones de esas operaciones. El uso de Agents, el chat y la descarga de la configuración en JSON están abiertos a todos los usuarios.

El rol se determina al iniciar sesión, a partir de grupos que solo un administrador puede configurar.

| Tipo de usuario | Grupos que se consultan |
|---|---|
| Correo/contraseña (Cognito) | Grupos del grupo de usuarios (`cognito:groups` en el token de ID) |
| Federación SAML / OIDC | Los anteriores, más los grupos que envía el IdP (`custom:ad_groups`, `custom:oidc_groups`). Cognito reescribe estos valores en cada inicio de sesión federado, por lo que solo se leen para los usuarios federados |

Un usuario es administrador si el nombre de un grupo coincide con alguno de los valores de `adminGroupNames` en el CDK context (separados por comas, valor predeterminado `admins`). La comparación no distingue mayúsculas de minúsculas. Una coincidencia parcial no concede el rol, y la forma de la dirección de correo tampoco influye. CDK crea el primer nombre como grupo del grupo de usuarios. Los nombres posteriores sirven para grupos que solo envía el IdP (por ejemplo, grupos de AD con espacios).

```bash
# Convertir en administrador a un usuario de correo/contraseña (post-deploy-setup.sh lo ejecuta para admin@example.com)
aws cognito-idp admin-add-user-to-group --user-pool-id <USER_POOL_ID> \
  --username <email> --group-name admins
# Tratar también a Domain Admins de AD como administradores
npx cdk deploy --all -c adminGroupNames='admins,Domain Admins'
```

El rol va dentro del token de la sesión, por lo que un cambio de grupos se aplica a partir del siguiente inicio de sesión.

---

## Integración con el filtrado de permisos

Independientemente del modo de autenticación, el mecanismo de filtrado de permisos funciona de la misma manera. El Permission Resolver selecciona automáticamente la estrategia de filtrado apropiada según la fuente de autenticación.

### Estrategias de filtrado

| Estrategia | Condición | Comportamiento |
|-----------|-----------|---------------|
| SID Matching | Solo existe `userSID` | Coincidencia de `allowed_group_sids` del documento con los SID del usuario |
| UID/GID Matching | Solo existen `uid` + `gid` | Coincidencia de `allowed_uids` / `allowed_gids` del documento con UID/GID del usuario |
| Hybrid Matching | Existen tanto `userSID` como `uid` | Prioridad a SID, respaldo con UID/GID |
| Deny All (Fail-Closed) | Sin datos de permisos | Denegar todo acceso a documentos |

```
DynamoDB user-access Table
  |
  | userId -> userSID + groupSIDs + uid + gid + unixGroups
  v
Permission Resolver (automatic strategy selection)
  |
  ├─ SID Matching: userSIDs ∩ documentSIDs
  ├─ UID/GID Matching: uid ∈ allowed_uids OR gid ∈ allowed_gids
  └─ Hybrid: SID first → UID/GID fallback
  v
Match -> ALLOW, No match -> DENY
```

#### Diferencias en la fuente de registro de los datos SID

| Modo de autenticación | Fuente de los datos SID | Campo `source` |
|----------------------|--------------------|-----------------|
| Correo/contraseña | `setup-user-access.sh` (manual) | `Demo` |
| AD Federation (Managed) | AD Sync Lambda (automático) | `AD-Sync-managed` |
| AD Federation (Self-managed) | AD Sync Lambda (automático) | `AD-Sync-self-managed` |
| OIDC + LDAP | Identity Sync Lambda (automático) | `OIDC-LDAP` |
| OIDC + Claims | Identity Sync Lambda (automático) | `OIDC-Claims` |

### Esquema de la tabla DynamoDB user-access

```json
{
  "userId": "admin@example.com",
  "userSID": "S-1-5-21-...-500",
  "groupSIDs": ["S-1-5-21-...-512", "S-1-1-0"],
  "displayName": "Admin User",
  "email": "admin@example.com",
  "source": "AD-Sync-managed",
  "retrievedAt": 1705750800000,
  "ttl": 1705837200
}
```

---

## Solución de problemas

| Síntoma | Causa | Solución |
|---------|-------|----------|
| Todos los documentos denegados después de iniciar sesión | No hay datos SID/UID/GID en DynamoDB | AD Federation: verificar los registros de AD Sync Lambda. OIDC: verificar los registros de Identity Sync Lambda. Manual: ejecutar `setup-user-access.sh` |
| El botón «Iniciar sesión con AD» no se muestra | `enableAdFederation=false` | Verificar los parámetros CDK y volver a desplegar |
| El botón «Iniciar sesión con OIDC» no se muestra | `oidcProviderConfig` no configurado | Agregar `oidcProviderConfig` a los parámetros CDK y volver a desplegar |
| Fallo en la autenticación SAML | URL de metadatos SAML incorrecta | Managed AD: verificar la configuración de IAM Identity Center. Self-managed: verificar la URL de metadatos de Entra ID |
| Fallo en la autenticación OIDC | `clientId` / `issuerUrl` incorrecto | Verificar que la configuración del cliente del IdP OIDC coincida con los parámetros CDK |
| Fallo en la obtención de permisos LDAP | Error de conexión LDAP | Verificar los errores de Identity Sync Lambda en CloudWatch Logs. El inicio de sesión en sí no se bloquea (Fail-Open) |
| Los cambios de grupo de AD no se reflejan | Caché de SID (24 horas) | Esperar 24 horas, o eliminar el registro correspondiente en DynamoDB e iniciar sesión de nuevo |
| Tiempo de espera agotado en AD Sync Lambda | La ejecución de PowerShell a través de SSM es lenta | Aumentar la variable de entorno `SSM_TIMEOUT` (predeterminado: 60 segundos) |
| Grupos OIDC no obtenidos | Claim de grupo no configurado en el IdP, o claim sin espacio de nombres | Los IdP compatibles con OIDC como Auth0 requieren claims personalizados con espacio de nombres (prefijo de URL) en el ID token. Con Auth0, configure un claim con espacio de nombres en el Post Login Action, por ejemplo `api.idToken.setCustomClaim('https://rag-system/groups', groups)`, y haga que el mapeo de atributos de Cognito coincida con `https://rag-system/groups` → `custom:oidc_groups` |
| Los datos de permisos no se registran en DynamoDB después del inicio de sesión OIDC | Post-Auth Trigger o Identity Sync Lambda no creado | Al desplegar con CDK especificando `oidcProviderConfig`, se crean automáticamente Identity Sync Lambda y el Post-Auth Trigger. Verificar los registros de ejecución de la Lambda en CloudWatch Logs |
| Atributos personalizados vacíos en el trigger PostConfirmation | Por el comportamiento de Cognito, el evento PostConfirmation puede no incluir los atributos personalizados | Identity Sync Lambda ya implementa un respaldo con la API AdminGetUser de Cognito. Verificar que el rol de ejecución de la Lambda tenga el permiso `cognito-idp:AdminGetUser` |
| Error de callback OAuth (configuración OIDC) | `cloudFrontUrl` no configurado | `cloudFrontUrl` también es necesario en la configuración OIDC. Configurarlo en `cdk.context.json` y volver a desplegar |

---

## Resultados de verificación

### Verificación CDK Synth + Despliegue (v3.4.0)

- CDK synth/deploy: ✅ Éxito
- Registro de Cognito OIDC IdP: ✅ Auth0
- Página de inicio de sesión: ✅ Híbrido SAML + OIDC
- Flujo de autenticación OIDC: ✅ Éxito de extremo a extremo
- Post-Auth Trigger: ✅ PostConfirmation
- Guardado automático en DynamoDB: ✅ OIDC-Claims
- Pipeline de claims de grupos OIDC: ✅ Auth0 Post Login Action → claim con espacio de nombres (`https://rag-system/groups`) → Cognito `custom:oidc_groups` → Identity Sync Lambda → DynamoDB `oidcGroups: ["developers","rag-users"]`
- Respaldo API Cognito AdminGetUser: ✅ Cuando el evento del trigger PostConfirmation no contiene atributos personalizados, Lambda los obtiene a través de la API de Cognito
- Pruebas unitarias: ✅ 130 aprobadas
- Pruebas de propiedades: ✅ 52 aprobadas
- Prueba LDAP en entorno real: ✅ OpenLDAP (EC2 en VPC) → LDAP Connector → DynamoDB (uid:10001, gid:5001, source:OIDC-LDAP)
- Prueba ONTAP name-mapping en entorno real: ✅ Conexión ONTAP REST API → 3 reglas name-mapping creadas/obtenidas → resolveWindowsUser verificado

![Página de inicio de sesión (Híbrido SAML + OIDC)](../screenshots/signin-page-saml-oidc-hybrid.png)

![Página de inicio de sesión Auth0 OIDC](../screenshots/oidc-auth0-login-page.png)

![Página de chat después del inicio de sesión OIDC exitoso](../screenshots/oidc-auth0-signin-success.png)

---

## Documentos relacionados

- [README.md — Federación AD SAML](../../README.es.md#federación-ad-saml-opción) — Instrucciones de despliegue CDK
- [docs/implementation-overview.md — Sección 3: Autenticación IAM](../es/implementation-overview.md#3-autenticación-iam-lambda-function-url-iam-auth--cloudfront-oac) — Diseño de autenticación a nivel de infraestructura
- [docs/SID-Filtering-Architecture.md](../es/SID-Filtering-Architecture.md) — Diseño detallado del filtrado SID
- [demo-data/guides/ontap-setup-guide.md](../../demo-data/guides/ontap-setup-guide.md) — Configuración de integración AD de FSx for ONTAP
