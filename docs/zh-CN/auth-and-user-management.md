# 认证与用户管理指南

**🌐 Language:** [日本語](../auth-and-user-management.md) | [English](../en/auth-and-user-management.md) | [한국어](../ko/auth-and-user-management.md) | **简体中文** | [繁體中文](../zh-TW/auth-and-user-management.md) | [Français](../fr/auth-and-user-management.md) | [Deutsch](../de/auth-and-user-management.md) | [Español](../es/auth-and-user-management.md)

**创建日期**: 2026-04-02
**版本**: 3.4.0

---

## 概述

本系统提供两种认证模式。可通过部署时的 CDK 上下文参数进行切换。

| 模式 | CDK 参数 | 用户创建 | SID 注册 | 推荐用途 |
|------|---------|---------|---------|---------|
| 邮箱/密码 | `enableAdFederation=false`（默认） | 管理员手动创建 | 管理员手动注册 | PoC / 演示 |
| AD Federation | `enableAdFederation=true` | 首次登录时自动创建 | 登录时自动注册 | 生产 / 企业 |
| OIDC/LDAP Federation | `oidcProviderConfig` 指定 | 首次登录时自动创建 | 登录时自动注册 | 多 IdP / LDAP 环境 |

### 零接触用户配置

AD Federation 和 OIDC/LDAP Federation 模式实现了"零接触用户配置"。这是一种将文件服务器（FSx for NetApp ONTAP）的现有用户权限自动映射到 RAG 系统 UI 用户的机制。

- 管理员无需在 RAG 系统中手动创建用户
- 用户也无需自行注册
- 由 IdP（AD/Keycloak/Okta/Entra ID 等）管理的用户首次登录时，Cognito 用户创建 → 权限信息获取 → DynamoDB 注册全部自动完成
- 文件服务器端的权限变更在缓存 TTL（24 小时）过期后的下次登录时自动反映

```
IdP (AD/OIDC) ──认证──> Cognito User Pool
                              │
                        Post-Auth Trigger
                              │
                              v
                    Identity Sync Lambda
                     ┌────────┴────────┐
                     │                 │
              SSM PowerShell      LDAP 直接查询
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
                    RAG 检索时的权限过滤
```
---

## 模式 1：邮箱/密码认证（默认）

### 工作原理

```
User -> CloudFront -> Next.js Sign-in Page
  -> Cognito USER_PASSWORD_AUTH (email + password)
  -> JWT issued -> Session Cookie -> Chat UI
```

直接在 Cognito User Pool 中创建用户，使用邮箱地址和密码进行登录。

### 管理员操作

#### Step 1：创建 Cognito 用户

```bash
# post-deploy-setup.sh 自动执行，或手动执行：
bash demo-data/scripts/create-demo-users.sh
```

#### Step 2：注册 DynamoDB SID 数据

```bash
# 手动注册 SID 数据
bash demo-data/scripts/setup-user-access.sh
```

此脚本会在 DynamoDB `user-access` 表中注册以下内容：

| userId | userSID | groupSIDs | 访问范围 |
|--------|---------|-----------|---------|
| admin@example.com | S-1-5-21-...-500 | [...-512, S-1-1-0] | 全部文档 |
| user@example.com | S-1-5-21-...-1001 | [S-1-1-0] | 仅 public |

### 限制

- 每次添加用户时，管理员都需要手动更新 Cognito 和 DynamoDB
- AD 组成员变更不会自动反映
- 不适合大规模运营

---

## 模式 2：AD Federation（推荐：企业级）

### 工作原理

```
AD User -> CloudFront UI -> "AD Sign-in" button
  -> Cognito Hosted UI -> SAML IdP (AD)
  -> AD authentication
  -> Cognito auto user creation
  -> Post-Auth Trigger -> AD Sync Lambda
  -> DynamoDB SID auto-registration (24h cache)
  -> OAuth Callback -> Session Cookie -> Chat UI
```

当 AD 用户通过 SAML 登录时，以下操作将全部自动完成：

1. **Cognito 用户自动创建** — 从 SAML 断言的邮箱属性自动生成 Cognito 用户
2. **SID 自动获取** — AD Sync Lambda 从 AD 获取用户 SID + 组 SID
3. **DynamoDB 自动注册** — 将获取的 SID 数据保存到 `user-access` 表（24 小时缓存）

无需管理员手动操作。

### AD Sync Lambda 行为

| AD 方式 | SID 获取方法 | 所需基础设施 |
|---------|------------|------------|
| Managed AD | LDAP 或通过 SSM 执行 PowerShell | AWS Managed AD +（可选）Windows EC2 |
| Self-managed AD | 通过 SSM 执行 PowerShell | Windows EC2（已加入 AD） |

#### 缓存行为
- 首次登录：查询 AD 获取 SID，保存到 DynamoDB
- 后续登录（24 小时内）：使用 DynamoDB 缓存，跳过 AD 查询
- 24 小时后：下次登录时从 AD 重新获取

#### 错误时的行为
- AD Sync Lambda 失败时登录不会被阻止（仅记录错误日志）
- 如果没有 SID 数据，SID 过滤采用 Fail-Closed（拒绝所有文档）

### 模式 A：AWS Managed AD

```bash
npx cdk deploy --all \
  -c enableAdFederation=true \
  -c adType=managed \
  -c adPassword="YourStrongP@ssw0rd123" \
  -c adDirectoryId=d-0123456789 \
  -c samlMetadataUrl="https://portal.sso.ap-northeast-1.amazonaws.com/saml/metadata/..." \
  -c cloudFrontUrl="https://dxxxxxxxx.cloudfront.net"
```

#### 设置步骤
1. CDK 部署（创建 Managed AD + SAML IdP + Cognito Domain）
2. SVM 加入 AD（`post-deploy-setup.sh` 自动执行）
3. 在 IAM Identity Center 中创建面向 Cognito 的 SAML 应用程序（或通过 `samlMetadataUrl` 指定外部 IdP）
4. 从 Cognito Hosted UI 的"AD 登录"按钮执行 AD 认证

### 模式 B：Self-managed AD + Entra ID

```bash
npx cdk deploy --all \
  -c enableAdFederation=true \
  -c adType=self-managed \
  -c adEc2InstanceId=i-0123456789 \
  -c samlMetadataUrl="https://login.microsoftonline.com/.../federationmetadata.xml" \
  -c cloudFrontUrl="https://dxxxxxxxx.cloudfront.net"
```

#### 设置步骤
1. 将 Windows EC2 加入 AD 并启用 SSM Agent
2. 在 Entra ID 中创建 SAML 应用程序并获取元数据 URL
3. CDK 部署
4. 从 CloudFront UI 的"AD 登录"按钮执行 AD 认证

### CDK 参数列表

| 参数 | 类型 | 默认值 | 说明 |
|------|------|-------|------|
| `enableAdFederation` | boolean | `false` | 启用 SAML 联合认证 |
| `adType` | string | `none` | `managed` / `self-managed` / `none` |
| `adPassword` | string | - | Managed AD 管理员密码 |
| `adDirectoryId` | string | - | AWS Managed AD Directory ID |
| `adEc2InstanceId` | string | - | 已加入 AD 的 Windows EC2 实例 ID |
| `samlMetadataUrl` | string | - | SAML IdP 元数据 URL |
| `adDomainName` | string | - | AD 域名（例：demo.local） |
| `adDnsIps` | string | - | AD DNS IP（逗号分隔） |
| `cloudFrontUrl` | string | - | OAuth 回调 URL |

---

## 模式 3：OIDC/LDAP Federation（多 IdP / LDAP 环境）

### 工作原理

```
OIDC User -> CloudFront UI -> "OIDC 登录" button
  -> Cognito Hosted UI -> OIDC IdP (Keycloak/Okta/Entra ID)
  -> OIDC authentication
  -> Cognito auto user creation
  -> Post-Auth Trigger -> Identity Sync Lambda
  -> LDAP Query or OIDC Claims -> DynamoDB auto-registration (24h cache)
  -> OAuth Callback -> Session Cookie -> Chat UI
```

OIDC 用户登录时，以下操作将全部自动完成：

1. **Cognito 用户自动创建** — 从 OIDC 断言的 email 属性自动生成 Cognito 用户
2. **权限信息自动获取** — Identity Sync Lambda 从 LDAP 服务器或 OIDC 声明中获取 SID/UID/GID/组信息
3. **DynamoDB 自动注册** — 将获取的权限数据保存到 `user-access` 表（24 小时缓存）

### 配置驱动的自动启用

各认证方式在提供配置值时自动启用。几乎没有额外的 AWS 资源成本。

| 功能 | 启用条件 | 额外成本 |
|------|---------|---------|
| OIDC Federation | `oidcProviderConfig` 指定 | 无（Cognito IdP 注册免费） |
| LDAP 权限获取 | `ldapConfig` 指定 | 无（仅 Lambda 按执行计费） |
| OIDC 声明权限获取 | `oidcProviderConfig` 指定 + 无 `ldapConfig` | 无 |
| UID/GID 权限过滤 | `permissionMappingStrategy` 为 `uid-gid` 或 `hybrid` | 无 |
| ONTAP name-mapping | `ontapNameMappingEnabled=true` | 无 |

> **CDK 自动配置**: 指定 `oidcProviderConfig` 部署 CDK 时，以下内容会自动配置：
> - OIDC IdP 注册到 Cognito User Pool
> - 创建 Cognito Domain（如果 `enableAdFederation=true` 尚未创建）
> - OIDC IdP 作为支持的提供者添加到 User Pool Client
> - 创建 Identity Sync Lambda 并注册为 Post-Authentication Trigger
> - WebAppStack Lambda 自动设置 OAuth 环境变量（`COGNITO_DOMAIN`、`COGNITO_CLIENT_SECRET`、`CALLBACK_URL`）
>
> 同时指定 `enableAdFederation=true` 和 `oidcProviderConfig` 时，SAML + OIDC 均受支持，登录界面显示两个按钮。

### 动态登录界面

登录界面根据启用的认证方式动态显示按钮。

| 启用的认证方式 | 登录界面 |
|-------------|---------|
| 仅邮箱/密码 | 邮箱/密码表单 |
| + SAML | + "使用AD登录"按钮 |
| + OIDC | + "使用{providerName}登录"按钮 |
| + SAML + OIDC | + 两个按钮都显示 |

按钮的显示名称由 `oidcProviderConfig.providerName` 的值决定：

| `providerName` 设置值 | 按钮显示 |
|----------------------|---------|
| `Auth0` | "使用Auth0登录" |
| `Keycloak` | "使用Keycloak登录" |
| `Okta` | "使用Okta登录" |
| `EntraID` | "使用EntraID登录" |
> **LDAP用户应该选择哪个按钮？**
>
> 请选择"使用{providerName}登录"按钮。LDAP负责的是"权限获取"而非"认证"，是后端透明机制。用户无需感知LDAP的存在。
>
> ```
> 认证（用户操作）:          通过 OIDC IdP（Auth0/Keycloak/Okta 等）登录
>                              ↓
> 权限获取（自动・透明）:    Identity Sync Lambda → LDAP Connector → OpenLDAP
>                              ↓
> 结果:                      uid/gid/组 自动保存到 DynamoDB
> ```
>
> 邮箱/密码表单用于在Cognito中直接创建的用户。OIDC/LDAP用户通过此表单登录时，LDAP权限获取路径不会执行。

启用 AD Federation 和 OIDC Federation 时的登录界面（SAML + OIDC 混合配置）：

![登录界面（SAML + OIDC 混合）](../screenshots/signin-page-saml-oidc-hybrid.png)

### 模式 C：OIDC + LDAP（OpenLDAP/FreeIPA + Keycloak）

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
#### 设置步骤
1. 在 OIDC IdP（Keycloak 等）中创建客户端应用程序，获取 `clientId` / `clientSecret` / `issuerUrl`
2. 将 LDAP 绑定密码注册到 Secrets Manager 并获取 ARN
3. 将上述参数设置到 `cdk.context.json` 并部署 CDK
4. 从 CloudFront UI 的"使用{providerName}登录"按钮执行 OIDC 认证
### 模式 D：OIDC Claims Only（无 LDAP）
不直接连接 LDAP 服务器，仅依靠 OIDC 令牌中的组声明进行权限映射的模式。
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
此时需要在 IdP 端配置令牌包含 `groups` 声明。
> **Auth0 使用时的重要注意事项**: Auth0 的 OIDC 合规应用程序要求 ID 令牌中的自定义声明使用命名空间（URL 前缀）。没有命名空间的 `groups` 声明会从 ID 令牌中被自动删除。请在 Auth0 的 Post Login Action 中按如下方式设置带命名空间的声明：
>
> ```javascript
> // Auth0 Post Login Action
> exports.onExecutePostLogin = async (event, api) => {
>   const groups = ['developers', 'rag-users']; // 用户的组
>   api.idToken.setCustomClaim('https://rag-system/groups', groups);
>   api.accessToken.setCustomClaim('https://rag-system/groups', groups);
> };
> ```
>
> CDK 端的 `groupClaimName` 保持 `groups` 即可。CDK 会自动配置 `https://rag-system/groups` → `custom:oidc_groups` 的属性映射。

### 模式 E：SAML + OIDC 混合

在现有 AD SAML Federation 的基础上，同时启用 OIDC IdP 的模式。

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

### Identity Sync Lambda 的权限获取流程

```
Post-Auth Trigger Event
  │
  ├─ 判别认证来源（SAML / OIDC / Direct）
  │
  ├─ SAML → 现有 AD Sync 处理（保持向后兼容）
  │
  └─ OIDC → 是否设置了 ldapConfig？
       │
       ├─ Yes → 通过 LDAP Connector 搜索用户
       │         ├─ 获取 objectSid → 按 SID 保存（source: OIDC-LDAP）
       │         └─ 获取 uidNumber/gidNumber → 按 UID/GID 保存（source: OIDC-LDAP）
       │
       └─ No → 从 OIDC 声明获取组信息（source: OIDC-Claims）
```

### CDK 参数列表（OIDC/LDAP）

| 参数 | 类型 | 默认值 | 说明 |
|------|------|-------|------|
| `oidcProviderConfig.providerName` | string | `OIDCProvider` | IdP 显示名称（显示在登录按钮上） |
| `oidcProviderConfig.clientId` | string | **必填** | OIDC 客户端 ID |
| `oidcProviderConfig.clientSecret` | string | **必填** | OIDC 客户端密钥（支持 Secrets Manager ARN，CDK 在部署时自动解析值） |
| `oidcProviderConfig.issuerUrl` | string | **必填** | OIDC 签发者 URL |
| `oidcProviderConfig.groupClaimName` | string | `groups` | 组信息声明名称 |
| `ldapConfig.ldapUrl` | string | - | LDAP/LDAPS URL（例：`ldaps://ldap.example.com:636`） |
| `ldapConfig.baseDn` | string | - | 搜索基础 DN（例：`dc=example,dc=com`） |
| `ldapConfig.bindDn` | string | - | 绑定 DN（例：`cn=readonly,dc=example,dc=com`） |
| `ldapConfig.bindPasswordSecretArn` | string | - | 绑定密码 Secrets Manager ARN |
| `ldapConfig.userSearchFilter` | string | `(mail={email})` | 用户搜索过滤器 |
| `ldapConfig.groupSearchFilter` | string | `(member={dn})` | 组搜索过滤器 |
| `permissionMappingStrategy` | string | `sid-only` | 权限映射策略：`sid-only`、`uid-gid`、`hybrid` |
| `ontapNameMappingEnabled` | boolean | `false` | ONTAP name-mapping 集成 |

> **CDK 部署注意事项**：
> - 当 `clientSecret` 指定 `arn:aws:secretsmanager:...` 形式的 ARN 时，CDK 部署时会自动从 Secrets Manager 获取值并设置到 Cognito IdP。由于无需在 `cdk.context.json` 中包含明文密钥，生产环境推荐指定 ARN。
> - Cognito User Pool 的自定义属性（`custom:oidc_groups` 等）一旦创建就无法修改或删除，这是 CloudFormation 的限制。CDK 代码将 `oidc_groups` 属性从 User Pool 定义中排除，利用创建 OIDC IdP 时由 Cognito 自动添加的机制。
> - CDK 部署更新 OIDC IdP 后，在 Cognito 重新解析端点之前，OIDC 登录可能会暂时失败（通常 1~2 分钟后恢复）。
> - 为避免循环依赖，Identity Sync Lambda 的 `cognito-idp:AdminGetUser` 权限使用基于区域和账户的通配符 ARN（`arn:aws:cognito-idp:{region}:{account}:userpool/*`）设置。

### DynamoDB 扩展架构

OIDC/LDAP Federation 在现有架构之外增加以下字段：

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

| 字段 | 类型 | 说明 | 条件 |
|------|------|------|------|
| `uid` | Number | UNIX UID | 获取 LDAP POSIX 属性时 |
| `gid` | Number | UNIX 主 GID | 获取 LDAP POSIX 属性时 |
| `unixGroups` | List | UNIX 组数组 `[{name, gid}]` | 获取 LDAP POSIX 属性时 |
| `oidcGroups` | List | OIDC 令牌的组声明值 | OIDC 认证时 |
| `authSource` | String | 认证来源（`saml`、`oidc`、`direct`） | 所有记录 |

### OpenLDAP 环境中的 LDAP Connector 注意事项

在 OpenLDAP 环境中使用 LDAP Connector 时，需要注意以下几点。

| 项目 | 内容 |
|------|------|
| memberOf 覆盖层 | LDAP Connector 从用户条目的 `memberOf` 属性获取组。基本 OpenLDAP 不会自动填充 `memberOf`，因此需要在 `slapd.conf` 中添加 `moduleload memberof` 和 `overlay memberof`，并创建 `groupOfNames` 条目 |
| posixGroup 与 groupOfNames | `posixGroup`（`memberUid` 属性）和 `groupOfNames`（`member` 属性）的结构类不同，不能在同一条目中混用。`memberOf` 覆盖层需要 `groupOfNames`，因此需要在另一个 OU（例：`ou=roles`）中创建 `groupOfNames` 条目 |
| unixGroups 的限制 | LDAP Connector 从 `memberOf` DN 中提取组名，但不会对各组的 `gidNumber` 进行二次搜索。因此 `unixGroups` 字段为 `[{name: "groupname"}]`（无 `gid`），UID/GID 过滤仅使用主 GID |
| groupSearchFilter | `cdk.context.json` 中的 `groupSearchFilter` 在当前的 LDAP Connector 实现中不会被使用。组信息从用户条目的 `memberOf` 属性获取 |
| Secrets Manager | 绑定密码以纯文本字符串保存（无需 JSON 格式） |
| VPC 部署 | 指定 `ldapConfig` 时，CDK 会自动将 Lambda 部署到 VPC 内，并创建 LDAP 用安全组（出站端口 389/636/443） |

### OpenLDAP 设置脚本

提供了在 VPC 内构建 OpenLDAP 测试环境的脚本：

```bash
# 构建 OpenLDAP 服务器（EC2 + 测试用户/组）
bash demo-data/scripts/setup-openldap.sh
# 验证 LDAP 集成
bash demo-data/scripts/verify-ldap-integration.sh
```

### ONTAP Name-Mapping 集成

设置 `ontapNameMappingEnabled=true` 后，Permission Resolver Lambda 会通过 ONTAP REST API 获取 name-mapping 规则，并将 UNIX 用户名转换为 Windows 用户名。

```bash
# ONTAP name-mapping 设置
bash demo-data/scripts/setup-ontap-namemapping.sh
# 验证
bash demo-data/scripts/verify-ontap-namemapping.sh
```

详情请参阅 [FSx for ONTAP 设置指南](../../demo-data/guides/ontap-setup-guide.md#10-ontap-name-mapping设定unixwindows用户对应)。

---
## 管理员角色的授予
全体用户共享内容的变更，只有拥有管理员角色（`administrator`）的用户才能执行。对象包括：Agent 的创建、更新、删除与知识库关联，团队，模板，计划，策略，共享设置的上传与导入，以及向 Agent Registry 的发布与导入。审计日志的查看也仅限管理员。非管理员调用时 API 返回 403，界面上也不显示该操作的按钮。Agent 的使用、聊天、设置的 JSON 下载，所有用户均可执行。
角色在登录时根据只有管理员才能设置的组来确定。
| 用户类型 | 参照的组 |
|---|---|
| 邮箱/密码（Cognito） | 用户池的组（ID 令牌中的 `cognito:groups`） |
| SAML / OIDC 联合 | 除上述之外，还包括 IdP 发送的组（`custom:ad_groups`、`custom:oidc_groups`）。这些值会在每次联合登录时由 Cognito 重写，因此仅对联合用户读取 |
组名与 CDK context 的 `adminGroupNames`（逗号分隔，默认 `admins`）中的任意一个一致时，即为管理员（不区分大小写）。部分匹配不会成为管理员，邮箱地址的形式也无关。第一个名称由 CDK 作为用户池的组创建。第二个及之后的名称用于仅由 IdP 发送的组名（例如包含空格的 AD 组）。
```bash
# 将邮箱/密码用户设为管理员（post-deploy-setup.sh 对 admin@example.com 执行此操作）
aws cognito-idp admin-add-user-to-group --user-pool-id <USER_POOL_ID> \
  --username <email> --group-name admins
# 将 AD 的 Domain Admins 也视为管理员
npx cdk deploy --all -c adminGroupNames='admins,Domain Admins'
```
角色保存在会话令牌中，因此组的变更从下一次登录起生效。
---

## 与权限过滤的集成

无论认证模式如何，权限过滤机制都是相同的。Permission Resolver 根据认证来源自动选择适当的过滤策略。

### 过滤策略

| 策略 | 条件 | 行为 |
|------|------|------|
| SID Matching | 仅存在 `userSID` | 将文档的 `allowed_group_sids` 与用户 SID 进行匹配 |
| UID/GID Matching | 仅存在 `uid` + `gid` | 将文档的 `allowed_uids` / `allowed_gids` 与用户 UID/GID 进行匹配 |
| Hybrid Matching | `userSID` 和 `uid` 同时存在 | SID 匹配优先，UID/GID 回退 |
| Deny All (Fail-Closed) | 无权限信息 | 拒绝所有文档访问 |

```
DynamoDB user-access Table
  |
  | userId -> userSID + groupSIDs + uid + gid + unixGroups
  v
Permission Resolver (策略自动选择)
  |
  ├─ SID Matching: userSIDs ∩ documentSIDs
  ├─ UID/GID Matching: uid ∈ allowed_uids OR gid ∈ allowed_gids
  └─ Hybrid: SID 优先 → UID/GID 回退
  v
Match -> ALLOW, No match -> DENY
```

#### SID 数据注册来源的差异

| 认证模式 | SID 数据注册来源 | `source` 字段 |
|---------|----------------|--------------|
| 邮箱/密码 | `setup-user-access.sh`（手动） | `Demo` |
| AD Federation (Managed) | AD Sync Lambda（自动） | `AD-Sync-managed` |
| AD Federation (Self-managed) | AD Sync Lambda（自动） | `AD-Sync-self-managed` |
| OIDC + LDAP | Identity Sync Lambda（自动） | `OIDC-LDAP` |
| OIDC + Claims | Identity Sync Lambda（自动） | `OIDC-Claims` |

### DynamoDB user-access 表结构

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

## 故障排除

| 症状 | 原因 | 处理方法 |
|------|------|---------|
| 登录后所有文档被拒绝 | DynamoDB 中没有 SID/UID/GID 数据 | AD Federation：检查 AD Sync Lambda 日志。OIDC：检查 Identity Sync Lambda 日志。手动：执行 `setup-user-access.sh` |
| "AD 登录"按钮未显示 | `enableAdFederation=false` | 检查 CDK 参数并重新部署 |
| "OIDC 登录"按钮未显示 | `oidcProviderConfig` 未设置 | 在 CDK 参数中添加 `oidcProviderConfig` 并重新部署 |
| SAML 认证失败 | SAML 元数据 URL 错误 | Managed AD：检查 IAM Identity Center 设置。Self-managed：检查 Entra ID 元数据 URL |
| OIDC 认证失败 | `clientId` / `issuerUrl` 错误 | 确认 OIDC IdP 端的客户端设置与 CDK 参数一致 |
| LDAP 权限获取失败 | LDAP 连接错误 | 在 CloudWatch Logs 中检查 Identity Sync Lambda 错误。登录本身不会被阻止（Fail-Open） |
| AD 组变更未反映 | SID 缓存（24 小时） | 等待 24 小时，或删除 DynamoDB 中的相关记录后重新登录 |
| AD Sync Lambda 超时 | 通过 SSM 执行 PowerShell 较慢 | 增加 `SSM_TIMEOUT` 环境变量（默认 60 秒） |
| OIDC 组未获取 | IdP 端未配置组声明，或未使用命名空间声明 | Auth0 等 OIDC 合规 IdP 要求 ID 令牌中的自定义声明使用命名空间（URL 前缀）。对于 Auth0，在 Post Login Action 中使用 `api.idToken.setCustomClaim('https://rag-system/groups', groups)` 设置带命名空间的声明，并确保 Cognito 属性映射也匹配 `https://rag-system/groups` → `custom:oidc_groups` |
| OIDC 登录后 DynamoDB 中未注册权限数据 | Post-Auth Trigger 或 Identity Sync Lambda 未创建 | 指定 `oidcProviderConfig` 部署 CDK 会自动创建 Identity Sync Lambda 和 Post-Auth Trigger。在 CloudWatch Logs 中检查 Lambda 执行日志 |
| PostConfirmation 触发器中自定义属性为空 | Cognito 规范中 PostConfirmation 事件可能不包含自定义属性 | Identity Sync Lambda 已实现 Cognito AdminGetUser API 回退。确认 Lambda 执行角色已授予 `cognito-idp:AdminGetUser` 权限 |
| OAuth 回调错误（OIDC 配置） | `cloudFrontUrl` 未设置 | OIDC 配置也需要 `cloudFrontUrl`。在 `cdk.context.json` 中设置并重新部署 |

---

## 验证结果

### CDK Synth + 部署验证（v3.4.0）

OIDC/LDAP Federation 功能添加后的验证结果：

- CDK synth: ✅ 成功（CloudFormation 模板正常生成）
- CDK 部署: ✅ SecurityStack + WebAppStack UPDATE_COMPLETE
- Cognito OIDC IdP 注册: ✅ Auth0（`UserPoolIdentityProviderOidc`）
- 登录界面: ✅ "使用AD登录" + "使用Auth0登录" 两个按钮均显示（SAML + OIDC 混合）
- OIDC 认证流程: ✅ Auth0 认证 → Cognito OAuth 回调 → 聊天界面（端到端成功）
- Cognito 用户自动创建: ✅ `Auth0_auth0|...`（状态：EXTERNAL_PROVIDER）
- Auth0 SSO: ✅ 第二次登录无需重新认证
- Post-Auth Trigger: ✅ 添加 PostConfirmation 触发器后，通过 OIDC IdP 的首次登录也会触发 Identity Sync Lambda
- DynamoDB 自动保存: ✅ 确认以 `source: "OIDC-Claims"`、`authSource: "oidc"` 创建记录
- OIDC 组声明管道: ✅ Auth0 Post Login Action → 命名空间声明(`https://rag-system/groups`) → Cognito `custom:oidc_groups` → Identity Sync Lambda → DynamoDB `oidcGroups: ["developers","rag-users"]`
- Cognito AdminGetUser API 回退: ✅ PostConfirmation 触发器中未包含自定义属性时，直接从 Cognito API 获取并正常运行
- 向后兼容性: ✅ 现有 SAML AD Federation 登录正常运行
- 单元测试: ✅ 130 个测试全部通过
- 属性测试: ✅ 52 个测试全部通过（17 个属性，numRuns=20）
- LDAP 实环境测试: ✅ OpenLDAP（VPC 内 EC2）→ LDAP Connector → DynamoDB（uid:10001, gid:5001, source:OIDC-LDAP）
- ONTAP name-mapping 实环境测试: ✅ ONTAP REST API 连接 → 创建并获取 3 条 name-mapping 规则 → 确认 resolveWindowsUser 运行

SAML + OIDC 混合配置的登录界面：

![登录界面（SAML + OIDC 混合）](../screenshots/signin-page-saml-oidc-hybrid.png)

Auth0 OIDC 认证界面：

![Auth0 OIDC 登录页面](../screenshots/oidc-auth0-login-page.png)

Auth0 OIDC 登录成功后的聊天界面：

![OIDC 登录成功后的聊天界面](../screenshots/oidc-auth0-signin-success.png)

---

## 相关文档

- [README.md — AD SAML 联合认证](../../README.zh-CN.md#ad-saml-联合认证选项) — CDK 部署步骤
- [docs/implementation-overview.md — 第 3 节：IAM 认证](../zh-CN/implementation-overview.md#3-iam-认证-lambda-function-url-iam-auth--cloudfront-oac) — 基础设施层认证设计
- [docs/SID-Filtering-Architecture.md](../zh-CN/SID-Filtering-Architecture.md) — SID 过滤详细设计
- [demo-data/guides/ontap-setup-guide.md](../../demo-data/guides/ontap-setup-guide.md) — FSx for ONTAP AD 集成设置
