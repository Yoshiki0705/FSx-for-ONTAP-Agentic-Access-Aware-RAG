# Leitfaden für Authentifizierung und Benutzerverwaltung

**🌐 Language:** [日本語](../auth-and-user-management.md) | [English](../en/auth-and-user-management.md) | [한국어](../ko/auth-and-user-management.md) | [简体中文](../zh-CN/auth-and-user-management.md) | [繁體中文](../zh-TW/auth-and-user-management.md) | [Français](../fr/auth-and-user-management.md) | **Deutsch** | [Español](../es/auth-and-user-management.md)


**Erstellungsdatum**: 2026-04-02
**Version**: 3.4.0

---

## Übersicht

Dieses System bietet zwei Authentifizierungsmodi. Sie können beim Deployment über CDK-Kontextparameter zwischen ihnen wechseln.

| Modus | CDK-Parameter | Benutzererstellung | SID-Registrierung | Empfohlene Verwendung |
|-------|--------------|-------------------|-------------------|----------------------|
| E-Mail/Passwort | `enableAdFederation=false` (Standard) | Administrator erstellt manuell | Administrator registriert manuell | PoC / Demo |
| AD Federation | `enableAdFederation=true` | Automatische Erstellung bei erster Anmeldung | Automatische Registrierung bei Anmeldung | Produktion / Enterprise |
| OIDC/LDAP Federation | `oidcProviderConfig` angegeben | Automatische Erstellung bei erster Anmeldung | Automatische Registrierung bei Anmeldung | Multi-IdP / LDAP-Umgebungen |

### Zero-Touch-Benutzerbereitstellung

Die Modi AD Federation und OIDC/LDAP Federation realisieren eine „Zero-Touch-Benutzerbereitstellung". Dieser Mechanismus ordnet bestehende Benutzerberechtigungen des Dateiservers (FSx for NetApp ONTAP) automatisch den RAG-System-UI-Benutzern zu.

- Administratoren müssen keine Benutzer manuell im RAG-System erstellen
- Benutzer müssen sich nicht selbst registrieren
- Wenn sich ein von einem IdP (AD/Keycloak/Okta/Entra ID usw.) verwalteter Benutzer zum ersten Mal anmeldet, werden Cognito-Benutzererstellung → Berechtigungsabfrage → DynamoDB-Registrierung automatisch durchgeführt
- Berechtigungsänderungen auf der Dateiserverseite werden nach Ablauf des Cache-TTL (24 Stunden) bei der nächsten Anmeldung automatisch übernommen

---

## Modus 1: E-Mail/Passwort-Authentifizierung (Standard)

### Funktionsweise

```
User -> CloudFront -> Next.js Sign-in Page
  -> Cognito USER_PASSWORD_AUTH (email + password)
  -> JWT issued -> Session Cookie -> Chat UI
```

Benutzer werden direkt im Cognito User Pool erstellt und melden sich mit ihrer E-Mail-Adresse und ihrem Passwort an.

### Administratoraufgaben

#### Schritt 1: Cognito-Benutzer erstellen

```bash
# post-deploy-setup.sh wird automatisch ausgeführt, oder manuell:
bash demo-data/scripts/create-demo-users.sh
```

#### Schritt 2: DynamoDB SID-Daten registrieren

```bash
# SID-Daten manuell registrieren
bash demo-data/scripts/setup-user-access.sh
```

Dieses Skript registriert folgende Einträge in der DynamoDB `user-access`-Tabelle:

| userId | userSID | groupSIDs | Zugriffsbereich |
|--------|---------|-----------|----------------|
| admin@example.com | S-1-5-21-...-500 | [...-512, S-1-1-0] | Alle Dokumente |
| user@example.com | S-1-5-21-...-1001 | [S-1-1-0] | Nur öffentlich |

### Einschränkungen

- Bei jedem Hinzufügen eines Benutzers muss der Administrator sowohl Cognito als auch DynamoDB manuell aktualisieren
- Änderungen der AD-Gruppenmitgliedschaft werden nicht automatisch übernommen
- Nicht geeignet für den Betrieb im großen Maßstab

---

## Modus 2: AD Federation (empfohlen: Enterprise)

### Funktionsweise

```
AD User -> CloudFront UI -> "AD Sign-in" button
  -> Cognito Hosted UI -> SAML IdP (AD)
  -> AD authentication
  -> Cognito auto user creation
  -> Post-Auth Trigger -> AD Sync Lambda
  -> DynamoDB SID auto-registration (24h cache)
  -> OAuth Callback -> Session Cookie -> Chat UI
```

Wenn sich ein AD-Benutzer über SAML anmeldet, werden folgende Schritte automatisch durchgeführt:

1. **Automatische Cognito-Benutzererstellung** — Ein Cognito-Benutzer wird automatisch aus dem E-Mail-Attribut der SAML-Assertion generiert
2. **Automatische SID-Abfrage** — AD Sync Lambda ruft die Benutzer-SID + Gruppen-SIDs von AD ab
3. **Automatische DynamoDB-Registrierung** — Die abgerufenen SID-Daten werden in der `user-access`-Tabelle gespeichert (24-Stunden-Cache)

Keine manuelle Administratorarbeit erforderlich.

### Verhalten von AD Sync Lambda

| AD-Typ | SID-Abfragemethode | Erforderliche Infrastruktur |
|--------|-------------------|---------------------------|
| Managed AD | LDAP oder PowerShell über SSM | AWS Managed AD + (optional) Windows EC2 |
| Self-managed AD | PowerShell über SSM | Windows EC2 (AD-beigetreten) |

#### Cache-Verhalten
- Erste Anmeldung: Fragt AD ab, um SIDs zu erhalten, speichert in DynamoDB
- Folgende Anmeldungen (innerhalb von 24 Stunden): Verwendet DynamoDB-Cache, überspringt AD-Abfrage
- Nach 24 Stunden: Erneute Abfrage von AD bei der nächsten Anmeldung

#### Verhalten bei Fehlern
- Die Anmeldung wird auch bei einem Fehler von AD Sync Lambda nicht blockiert (nur Fehlerprotokoll)
- Wenn keine SID-Daten vorhanden sind, arbeitet die SID-Filterung im Fail-Closed-Modus (alle Dokumente abgelehnt)

### Muster A: AWS Managed AD

```bash
npx cdk deploy --all \
  -c enableAdFederation=true \
  -c adType=managed \
  -c adPassword="YourStrongP@ssw0rd123" \
  -c adDirectoryId=d-0123456789 \
  -c samlMetadataUrl="https://portal.sso.ap-northeast-1.amazonaws.com/saml/metadata/..." \
  -c cloudFrontUrl="https://dxxxxxxxx.cloudfront.net"
```

#### Einrichtungsschritte
1. CDK-Deployment (erstellt Managed AD + SAML IdP + Cognito Domain)
2. SVM AD-Beitritt (`post-deploy-setup.sh` wird automatisch ausgeführt)
3. SAML-Anwendung für Cognito in IAM Identity Center erstellen (oder externen IdP mit `samlMetadataUrl` angeben)
4. AD-Authentifizierung über die Schaltfläche „AD-Anmeldung" in der Cognito Hosted UI ausführen

### Muster B: Self-managed AD + Entra ID

```bash
npx cdk deploy --all \
  -c enableAdFederation=true \
  -c adType=self-managed \
  -c adEc2InstanceId=i-0123456789 \
  -c samlMetadataUrl="https://login.microsoftonline.com/.../federationmetadata.xml" \
  -c cloudFrontUrl="https://dxxxxxxxx.cloudfront.net"
```

#### Einrichtungsschritte
1. Windows EC2-Instanz dem AD beitreten lassen und SSM Agent aktivieren
2. SAML-Anwendung in Entra ID erstellen und Metadaten-URL abrufen
3. CDK-Deployment
4. AD-Authentifizierung über die Schaltfläche „AD-Anmeldung" in der CloudFront-Oberfläche ausführen

### CDK-Parameterliste

| Parameter | Typ | Standard | Beschreibung |
|-----------|-----|---------|-------------|
| `enableAdFederation` | boolean | `false` | SAML-Föderation aktivieren |
| `adType` | string | `none` | `managed` / `self-managed` / `none` |
| `adPassword` | string | - | Managed AD-Administratorpasswort |
| `adDirectoryId` | string | - | AWS Managed AD Directory ID |
| `adEc2InstanceId` | string | - | AD-beigetretene Windows EC2-Instanz-ID |
| `samlMetadataUrl` | string | - | SAML IdP-Metadaten-URL |
| `adDomainName` | string | - | AD-Domänenname (z. B. demo.local) |
| `adDnsIps` | string | - | AD DNS-IPs (kommagetrennt) |
| `cloudFrontUrl` | string | - | OAuth-Callback-URL |

---

## Modus 3: OIDC/LDAP Federation (Multi-IdP / LDAP-Umgebungen)

### Funktionsweise

```
OIDC User -> CloudFront UI -> "Sign in with OIDC" button
  -> Cognito Hosted UI -> OIDC IdP (Keycloak/Okta/Entra ID)
  -> OIDC authentication
  -> Cognito auto user creation
  -> Post-Auth Trigger -> Identity Sync Lambda
  -> LDAP Query or OIDC Claims -> DynamoDB auto-registration (24h cache)
  -> OAuth Callback -> Session Cookie -> Chat UI
```

Wenn sich ein OIDC-Benutzer anmeldet, werden folgende Schritte automatisch durchgeführt:

1. **Automatische Cognito-Benutzererstellung** — Ein Cognito-Benutzer wird automatisch aus dem E-Mail-Attribut der OIDC-Assertion generiert
2. **Automatische Berechtigungsabfrage** — Identity Sync Lambda ruft SID/UID/GID/Gruppeninformationen vom LDAP-Server oder aus OIDC-Claims ab
3. **Automatische DynamoDB-Registrierung** — Die abgerufenen Berechtigungsdaten werden in der `user-access`-Tabelle gespeichert (24-Stunden-Cache)

### Konfigurationsgesteuerte automatische Aktivierung

Jede Authentifizierungsmethode wird automatisch aktiviert, wenn ihre Konfiguration bereitgestellt wird. Nahezu keine zusätzlichen AWS-Ressourcenkosten.

| Funktion | Aktivierungsbedingung | Zusätzliche Kosten |
|----------|----------------------|-------------------|
| OIDC Federation | `oidcProviderConfig` angegeben | Keine (Cognito IdP-Registrierung kostenlos) |
| LDAP-Berechtigungsabfrage | `ldapConfig` angegeben | Keine (nur Lambda-Nutzungsgebühren) |
| OIDC-Claims-Berechtigungen | `oidcProviderConfig` angegeben + kein `ldapConfig` | Keine |
| UID/GID-Berechtigungsfilterung | `permissionMappingStrategy` ist `uid-gid` oder `hybrid` | Keine |
| ONTAP Name-Mapping | `ontapNameMappingEnabled=true` | Keine |

> **Automatische CDK-Konfiguration**: Bei der CDK-Bereitstellung mit `oidcProviderConfig` werden folgende Elemente automatisch konfiguriert:
> - OIDC IdP wird im Cognito User Pool registriert
> - Cognito Domain wird erstellt (falls nicht bereits durch `enableAdFederation=true` erstellt)
> - OIDC IdP wird als unterstützter Anbieter zum User Pool Client hinzugefügt
> - Identity Sync Lambda wird erstellt und als Post-Authentication Trigger registriert
> - OAuth-Umgebungsvariablen (`COGNITO_DOMAIN`, `COGNITO_CLIENT_SECRET`, `CALLBACK_URL`) werden automatisch auf der WebAppStack-Lambda konfiguriert
>
> Wenn sowohl `enableAdFederation=true` als auch `oidcProviderConfig` angegeben sind, werden SAML + OIDC unterstützt und beide Anmeldeschaltflächen angezeigt.

### Dynamischer Anmeldebildschirm

Der Anmeldebildschirm zeigt dynamisch Schaltflächen basierend auf den aktivierten Authentifizierungsmethoden an.

| Aktivierte Methoden | Anmeldebildschirm |
|--------------------|-------------------|
| Nur E-Mail/Passwort | E-Mail/Passwort-Formular |
| + SAML | + "Mit AD anmelden"-Schaltfläche |
| + OIDC | + "Mit {providerName} anmelden"-Schaltfläche |
| + SAML + OIDC | + Beide Schaltflächen angezeigt |

Der Anzeigename der Schaltfläche richtet sich nach dem Wert von `oidcProviderConfig.providerName`:

| Wert von `providerName` | Schaltflächenanzeige |
|----------------------|-----------|
| `Auth0` | "Mit Auth0 anmelden" |
| `Keycloak` | "Mit Keycloak anmelden" |
| `Okta` | "Mit Okta anmelden" |
| `EntraID` | "Mit EntraID anmelden" |


> **Welche Schaltfläche sollten LDAP-Benutzer wählen?**
>
> Wählen Sie die Schaltfläche "Mit {providerName} anmelden". LDAP ist für die "Berechtigungsabfrage" zuständig, nicht für die "Authentifizierung". Benutzer müssen LDAP nicht kennen.
>
> ```
> Authentifizierung (Benutzeraktion):  Anmeldung beim OIDC-IdP (Auth0/Keycloak/Okta usw.)
>                              ↓
> Berechtigungsabfrage (automatisch, transparent):  Identity Sync Lambda → LDAP Connector → OpenLDAP
>                              ↓
> Ergebnis:                  uid/gid/Gruppen werden automatisch in DynamoDB gespeichert
> ```
>
> Das E-Mail/Passwort-Formular ist für Benutzer gedacht, die direkt in Cognito angelegt wurden. Melden sich OIDC/LDAP-Benutzer darüber an, wird der LDAP-Berechtigungsabfragepfad nicht ausgeführt.

Anmeldebildschirm bei aktivierter AD Federation und OIDC Federation (SAML + OIDC Hybridkonfiguration):

![Anmeldeseite (SAML + OIDC Hybrid)](../screenshots/signin-page-saml-oidc-hybrid.png)

### Muster C: OIDC + LDAP (OpenLDAP/FreeIPA + Keycloak)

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
#### Einrichtungsschritte
1. Im OIDC-IdP (z. B. Keycloak) eine Client-Anwendung erstellen und `clientId`, `clientSecret` und `issuerUrl` abrufen
2. Das LDAP-Bind-Passwort in Secrets Manager registrieren und die ARN abrufen
3. Die obigen Parameter in `cdk.context.json` setzen und mit CDK bereitstellen
4. Über die Schaltfläche „Mit {providerName} anmelden“ in der CloudFront-UI die OIDC-Authentifizierung ausführen

### Muster D: OIDC Claims Only (ohne LDAP)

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

> **Wichtiger Hinweis für Auth0-Benutzer**: OIDC-konforme Anwendungen von Auth0 erfordern, dass benutzerdefinierte Claims in ID-Tokens einen Namespace (URL-Präfix) verwenden. `groups`-Claims ohne Namespace werden stillschweigend aus ID-Tokens entfernt. Konfigurieren Sie Ihre Auth0 Post Login Action mit Claims mit Namespace:
>
> ```javascript
> // Auth0 Post Login Action
> exports.onExecutePostLogin = async (event, api) => {
>   const groups = ['developers', 'rag-users']; // Gruppen des Benutzers
>   api.idToken.setCustomClaim('https://rag-system/groups', groups);
>   api.accessToken.setCustomClaim('https://rag-system/groups', groups);
> };
> ```
>
> Der CDK-`groupClaimName` kann als `groups` beibehalten werden. CDK konfiguriert automatisch das Attribut-Mapping `https://rag-system/groups` → `custom:oidc_groups`.

### Muster E: SAML + OIDC Hybrid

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

### Ablauf der Berechtigungsabfrage der Identity Sync Lambda

```
Post-Auth Trigger Event
  │
  ├─ Authentifizierungsquelle bestimmen (SAML / OIDC / Direct)
  │
  ├─ SAML → bestehende AD-Sync-Verarbeitung (Abwärtskompatibilität bleibt erhalten)
  │
  └─ OIDC → ldapConfig gesetzt?
       │
       ├─ Ja → Benutzersuche über LDAP Connector
       │         ├─ objectSid abrufen → SID-basiert speichern (source: OIDC-LDAP)
       │         └─ uidNumber/gidNumber abrufen → UID/GID-basiert speichern (source: OIDC-LDAP)
       │
       └─ Nein → Gruppeninformationen aus OIDC-Claims abrufen (source: OIDC-Claims)
```

### CDK-Parameterliste (OIDC/LDAP)

| Parameter | Typ | Standard | Beschreibung |
|-----------|-----|---------|-------------|
| `oidcProviderConfig.providerName` | string | `OIDCProvider` | IdP-Anzeigename (auf der Anmeldeschaltfläche angezeigt) |
| `oidcProviderConfig.clientId` | string | **Erforderlich** | OIDC-Client-ID |
| `oidcProviderConfig.clientSecret` | string | **Erforderlich** | OIDC-Client-Secret (Secrets Manager ARN unterstützt, CDK löst den Wert automatisch beim Deployment auf) |
| `oidcProviderConfig.issuerUrl` | string | **Erforderlich** | OIDC-Issuer-URL |
| `oidcProviderConfig.groupClaimName` | string | `groups` | Name des Gruppen-Claims |
| `ldapConfig.ldapUrl` | string | - | LDAP/LDAPS-URL (z. B. `ldaps://ldap.example.com:636`) |
| `ldapConfig.baseDn` | string | - | Such-Basis-DN (z. B. `dc=example,dc=com`) |
| `ldapConfig.bindDn` | string | - | Bind-DN (z. B. `cn=readonly,dc=example,dc=com`) |
| `ldapConfig.bindPasswordSecretArn` | string | - | Bind-Passwort Secrets Manager ARN |
| `ldapConfig.userSearchFilter` | string | `(mail={email})` | Benutzersuchfilter |
| `ldapConfig.groupSearchFilter` | string | `(member={dn})` | Gruppensuchfilter |
| `permissionMappingStrategy` | string | `sid-only` | Berechtigungszuordnungsstrategie: `sid-only`, `uid-gid`, `hybrid` |
| `ontapNameMappingEnabled` | boolean | `false` | ONTAP Name-Mapping-Integration |

> **Hinweise zum CDK-Deployment**:
> - Wenn für `clientSecret` ein ARN im Format `arn:aws:secretsmanager:...` angegeben wird, liest CDK den Wert beim Deployment automatisch aus Secrets Manager und setzt ihn im Cognito IdP. Da kein Klartext-Secret in `cdk.context.json` stehen muss, wird in Produktionsumgebungen die Angabe eines ARN empfohlen.
> - Benutzerdefinierte Attribute des Cognito User Pools (z. B. `custom:oidc_groups`) können nach der Erstellung wegen einer CloudFormation-Einschränkung weder geändert noch gelöscht werden. Der CDK-Code schließt das Attribut `oidc_groups` aus der User-Pool-Definition aus und nutzt den Mechanismus, dass Cognito es beim Erstellen des OIDC IdP automatisch hinzufügt.
> - Unmittelbar nachdem ein CDK-Deployment den OIDC IdP aktualisiert hat, kann die OIDC-Anmeldung vorübergehend fehlschlagen, bis Cognito die Endpunkte neu aufgelöst hat (normalerweise nach 1–2 Minuten behoben).
> - Die Berechtigung `cognito-idp:AdminGetUser` der Identity Sync Lambda ist mit einem ARN-Wildcard auf Basis von Region und Konto (`arn:aws:cognito-idp:{region}:{account}:userpool/*`) gesetzt, um zirkuläre Abhängigkeiten zu vermeiden.

### Erweitertes DynamoDB-Schema

Bei OIDC/LDAP Federation werden zusätzlich zum bestehenden Schema die folgenden Felder hinzugefügt:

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

| Feld | Typ | Beschreibung | Bedingung |
|------|-----|--------------|-----------|
| `uid` | Number | UNIX-UID | Wenn LDAP-POSIX-Attribute abgerufen wurden |
| `gid` | Number | Primäre UNIX-GID | Wenn LDAP-POSIX-Attribute abgerufen wurden |
| `unixGroups` | List | Array der UNIX-Gruppen `[{name, gid}]` | Wenn LDAP-POSIX-Attribute abgerufen wurden |
| `oidcGroups` | List | Werte des Gruppen-Claims im OIDC-Token | Bei OIDC-Authentifizierung |
| `authSource` | String | Authentifizierungsquelle (`saml`, `oidc`, `direct`) | Alle Datensätze |

### Hinweise zum LDAP Connector in OpenLDAP-Umgebungen

Wenn der LDAP Connector mit OpenLDAP verwendet wird, sind die folgenden Punkte zu beachten.

| Element | Details |
|---------|---------|
| memberOf-Overlay | Der LDAP Connector liest Gruppen aus dem Attribut `memberOf` des Benutzereintrags. Im einfachen OpenLDAP wird `memberOf` nicht automatisch vergeben. Daher müssen in `slapd.conf` `moduleload memberof` und `overlay memberof` ergänzt und `groupOfNames`-Einträge angelegt werden |
| posixGroup und groupOfNames | `posixGroup` (Attribut `memberUid`) und `groupOfNames` (Attribut `member`) haben unterschiedliche Strukturklassen und können nicht im selben Eintrag gemischt werden. Das `memberOf`-Overlay benötigt `groupOfNames`. Deshalb werden die `groupOfNames`-Einträge in einer separaten OU (z. B. `ou=roles`) angelegt |
| Einschränkung bei unixGroups | Der LDAP Connector extrahiert Gruppennamen aus den `memberOf`-DNs, führt aber keine zweite Suche nach dem `gidNumber` jeder Gruppe durch. Das Feld `unixGroups` lautet daher `[{name: "groupname"}]` (ohne `gid`), und die UID/GID-Filterung verwendet nur die primäre GID |
| groupSearchFilter | `groupSearchFilter` in `cdk.context.json` wird von der aktuellen Implementierung des LDAP Connectors nicht verwendet. Gruppeninformationen stammen aus dem Attribut `memberOf` des Benutzereintrags |
| Secrets Manager | Das Bind-Passwort wird als Klartext-String gespeichert (kein JSON-Format nötig) |
| VPC-Platzierung | Bei Angabe von `ldapConfig` platziert CDK die Lambda automatisch im VPC und erstellt eine Sicherheitsgruppe für LDAP (ausgehend Ports 389/636/443) |

### OpenLDAP-Einrichtungsskripte

Es stehen Skripte bereit, die im VPC eine OpenLDAP-Testumgebung aufbauen:

```bash
# OpenLDAP-Server aufbauen (EC2 + Testbenutzer/-gruppen)
bash demo-data/scripts/setup-openldap.sh

# LDAP-Integration verifizieren
bash demo-data/scripts/verify-ldap-integration.sh
```

### Integration mit ONTAP Name-Mapping

Wenn `ontapNameMappingEnabled=true` gesetzt ist, ruft die Permission Resolver Lambda die Name-Mapping-Regeln über die ONTAP REST API ab und übersetzt UNIX-Benutzernamen in Windows-Benutzernamen.

```bash
# ONTAP Name-Mapping einrichten
bash demo-data/scripts/setup-ontap-namemapping.sh

# Verifizieren
bash demo-data/scripts/verify-ontap-namemapping.sh
```

Details siehe [Einrichtungsanleitung für FSx for ONTAP](../../demo-data/guides/ontap-setup-guide.md).

---

## Vergabe der Administratorrolle

Änderungen an Objekten, die alle Benutzer gemeinsam nutzen, darf nur ein Benutzer mit der Administratorrolle (`administrator`) vornehmen. Dazu gehören: Erstellen, Aktualisieren und Löschen von Agents sowie das Verknüpfen von Knowledge Bases, Teams, Vorlagen, Zeitpläne, Richtlinien, Hochladen und Importieren von Freigabeeinstellungen sowie Veröffentlichen in und Importieren aus der Agent Registry. Auch die Einsicht in die Audit-Protokolle ist Administratoren vorbehalten. Ruft ein Nicht-Administrator diese Funktionen auf, antwortet die API mit 403, und die Oberfläche blendet die Schaltflächen für diese Aktionen aus. Agents nutzen, chatten und Einstellungen als JSON herunterladen dürfen alle Benutzer.

Die Rolle wird bei der Anmeldung aus Gruppen bestimmt, die nur Administratoren setzen können.

| Benutzerart | Ausgewertete Gruppen |
|---|---|
| E-Mail/Passwort (Cognito) | Gruppen des User Pools (`cognito:groups` im ID-Token) |
| SAML-/OIDC-Federation | Zusätzlich die vom IdP gesendeten Gruppen (`custom:ad_groups`, `custom:oidc_groups`). Cognito überschreibt diese Werte bei jeder Federation-Anmeldung, daher werden sie nur für Federation-Benutzer gelesen |

Stimmt ein Gruppenname mit einem Eintrag in `adminGroupNames` (CDK-Context, kommagetrennt, Standard `admins`) überein, gilt der Benutzer als Administrator. Groß- und Kleinschreibung wird nicht unterschieden; eine Teilübereinstimmung genügt nicht. Auch die Form der E-Mail-Adresse spielt keine Rolle. Den ersten Namen legt CDK als Gruppe im User Pool an. Die weiteren Namen dienen für Gruppen, die nur der IdP sendet (z. B. AD-Gruppen mit Leerzeichen).

```bash
# E-Mail/Passwort-Benutzer zum Administrator machen (post-deploy-setup.sh führt dies für admin@example.com aus)
aws cognito-idp admin-add-user-to-group --user-pool-id <USER_POOL_ID> \
  --username <email> --group-name admins
# AD-Gruppe Domain Admins ebenfalls als Administratoren behandeln
npx cdk deploy --all -c adminGroupNames='admins,Domain Admins'
```

Die Rolle steckt im Token der Sitzung. Gruppenänderungen wirken daher erst ab der nächsten Anmeldung.

---

## Integration mit Berechtigungsfilterung

Unabhängig vom Authentifizierungsmodus funktioniert der Berechtigungsfilterungsmechanismus auf die gleiche Weise. Der Permission Resolver wählt automatisch die geeignete Filterungsstrategie basierend auf der Authentifizierungsquelle aus.

### Filterungsstrategien

| Strategie | Bedingung | Verhalten |
|-----------|-----------|----------|
| SID Matching | Nur `userSID` vorhanden | Abgleich von `allowed_group_sids` des Dokuments mit Benutzer-SIDs |
| UID/GID Matching | Nur `uid` + `gid` vorhanden | Abgleich von `allowed_uids` / `allowed_gids` des Dokuments mit Benutzer-UID/GID |
| Hybrid Matching | Sowohl `userSID` als auch `uid` vorhanden | SID-Abgleich hat Priorität, UID/GID als Fallback |
| Deny All (Fail-Closed) | Keine Berechtigungsdaten | Zugriff auf alle Dokumente verweigert |

```
DynamoDB user-access Table
  |
  | userId -> userSID + groupSIDs + uid + gid + unixGroups
  v
Permission Resolver (automatische Strategieauswahl)
  |
  ├─ SID Matching: userSIDs ∩ documentSIDs
  ├─ UID/GID Matching: uid ∈ allowed_uids OR gid ∈ allowed_gids
  └─ Hybrid: SID Priorität → UID/GID Fallback
  v
Match -> ALLOW, No match -> DENY
```

#### Unterschiede bei der SID-Datenquelle

| Authentifizierungsmodus | SID-Datenquelle | `source`-Feld |
|------------------------|----------------|---------------|
| E-Mail/Passwort | `setup-user-access.sh` (manuell) | `Demo` |
| AD Federation (Managed) | AD Sync Lambda (automatisch) | `AD-Sync-managed` |
| AD Federation (Self-managed) | AD Sync Lambda (automatisch) | `AD-Sync-self-managed` |
| OIDC + LDAP | Identity Sync Lambda (automatisch) | `OIDC-LDAP` |
| OIDC + Claims | Identity Sync Lambda (automatisch) | `OIDC-Claims` |

### DynamoDB user-access Tabellenschema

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

## Fehlerbehebung

| Symptom | Ursache | Lösung |
|---------|---------|--------|
| Alle Dokumente nach der Anmeldung abgelehnt | Keine SID/UID/GID-Daten in DynamoDB | AD Federation: AD Sync Lambda-Protokolle prüfen. OIDC: Identity Sync Lambda-Protokolle prüfen. Manuell: `setup-user-access.sh` ausführen |
| Schaltfläche „AD-Anmeldung" wird nicht angezeigt | `enableAdFederation=false` | CDK-Parameter prüfen und erneut deployen |
| Schaltfläche „OIDC-Anmeldung" wird nicht angezeigt | `oidcProviderConfig` nicht konfiguriert | `oidcProviderConfig` zu den CDK-Parametern hinzufügen und erneut deployen |
| SAML-Authentifizierung fehlgeschlagen | Ungültige SAML-Metadaten-URL | Managed AD: IAM Identity Center-Einstellungen prüfen. Self-managed: Entra ID-Metadaten-URL prüfen |
| OIDC-Authentifizierung fehlgeschlagen | Ungültige `clientId` / `issuerUrl` | Überprüfen, ob die OIDC-IdP-Client-Einstellungen mit den CDK-Parametern übereinstimmen |
| LDAP-Berechtigungsabfrage fehlgeschlagen | LDAP-Verbindungsfehler | Identity Sync Lambda-Fehler in CloudWatch Logs prüfen. Die Anmeldung wird nicht blockiert (Fail-Open) |
| AD-Gruppenänderungen werden nicht übernommen | SID-Cache (24 Stunden) | 24 Stunden warten oder den betreffenden DynamoDB-Eintrag löschen und erneut anmelden |
| AD Sync Lambda-Zeitüberschreitung | PowerShell-Ausführung über SSM ist langsam | Umgebungsvariable `SSM_TIMEOUT` erhöhen (Standard: 60 Sekunden) |
| OIDC-Gruppen werden nicht abgerufen | Gruppen-Claim im IdP nicht konfiguriert, oder Claims ohne Namespace | OIDC-konforme IdPs wie Auth0 erfordern benutzerdefinierte Claims mit Namespace in ID-Tokens. Für Auth0 verwenden Sie `api.idToken.setCustomClaim('https://rag-system/groups', groups)` in einer Post Login Action und stellen Sie sicher, dass das Cognito-Attribut-Mapping `https://rag-system/groups` → `custom:oidc_groups` übereinstimmt |
| DynamoDB-Berechtigungsdaten nach OIDC-Anmeldung nicht registriert | Post-Auth Trigger oder Identity Sync Lambda nicht erstellt | CDK-Bereitstellung mit `oidcProviderConfig` erstellt automatisch Identity Sync Lambda und Post-Auth Trigger. Lambda-Ausführungsprotokolle in CloudWatch Logs prüfen |
| Benutzerdefinierte Attribute im PostConfirmation-Trigger leer | Cognito enthält möglicherweise keine benutzerdefinierten Attribute im PostConfirmation-Ereignis | Identity Sync Lambda enthält einen Cognito AdminGetUser API-Fallback. Stellen Sie sicher, dass die Lambda-Ausführungsrolle die Berechtigung `cognito-idp:AdminGetUser` hat |
| OAuth-Callback-Fehler (OIDC-Konfiguration) | `cloudFrontUrl` nicht gesetzt | `cloudFrontUrl` ist auch für die OIDC-Konfiguration erforderlich. In `cdk.context.json` festlegen und erneut bereitstellen |

---

## Verifizierungsergebnisse

### CDK Synth + Deployment-Verifizierung (v3.4.0)

Verifizierungsergebnisse nach dem Hinzufügen der OIDC/LDAP-Federation-Funktion:

- CDK synth: ✅ Erfolgreich (CloudFormation-Template korrekt erzeugt)
- CDK-Deployment: ✅ SecurityStack + WebAppStack UPDATE_COMPLETE
- Registrierung des Cognito OIDC IdP: ✅ Auth0 (`UserPoolIdentityProviderOidc`)
- Anmeldeseite: ✅ Beide Schaltflächen „Mit AD anmelden“ und „Mit Auth0 anmelden“ werden angezeigt (SAML + OIDC Hybrid)
- OIDC-Authentifizierungsfluss: ✅ Auth0-Authentifizierung → Cognito OAuth-Callback → Chat-Seite (End-to-End erfolgreich)
- Automatische Erstellung des Cognito-Benutzers: ✅ `Auth0_auth0|...` (Status: EXTERNAL_PROVIDER)
- Auth0 SSO: ✅ Bei der zweiten Anmeldung ist keine erneute Authentifizierung nötig
- Post-Auth Trigger: ✅ Durch den hinzugefügten PostConfirmation-Trigger wird die Identity Sync Lambda auch bei der ersten Anmeldung über den OIDC IdP ausgelöst
- Automatische Speicherung in DynamoDB: ✅ Datensatz mit `source: "OIDC-Claims"`, `authSource: "oidc"` erstellt (bestätigt)
- OIDC-Gruppen-Claim-Pipeline: ✅ Auth0 Post Login Action → Claim mit Namespace (`https://rag-system/groups`) → Cognito `custom:oidc_groups` → Identity Sync Lambda → DynamoDB `oidcGroups: ["developers","rag-users"]`
- Cognito AdminGetUser API-Fallback: ✅ Wenn das PostConfirmation-Trigger-Ereignis keine benutzerdefinierten Attribute enthält, ruft die Lambda diese direkt über die Cognito-API ab und arbeitet korrekt
- Abwärtskompatibilität: ✅ Die bestehende SAML-AD-Federation-Anmeldung funktioniert weiterhin
- Unit-Tests: ✅ Alle 130 Tests bestanden
- Property-Tests: ✅ Alle 52 Tests bestanden (17 Properties, numRuns=20)
- LDAP-Test in Live-Umgebung: ✅ OpenLDAP (EC2 im VPC) → LDAP Connector → DynamoDB (uid:10001, gid:5001, source:OIDC-LDAP)
- ONTAP Name-Mapping-Test in Live-Umgebung: ✅ ONTAP REST API Verbindung → 3 Name-Mapping-Regeln erstellt/abgerufen → resolveWindowsUser verifiziert

Anmeldeseite in der SAML + OIDC Hybrid-Konfiguration:

![Anmeldeseite (SAML + OIDC Hybrid)](../screenshots/signin-page-saml-oidc-hybrid.png)

Auth0 OIDC-Anmeldeseite:

![Auth0 OIDC-Anmeldeseite](../screenshots/oidc-auth0-login-page.png)

Chat-Seite nach erfolgreicher Auth0-OIDC-Anmeldung:

![Chat-Seite nach erfolgreicher OIDC-Anmeldung](../screenshots/oidc-auth0-signin-success.png)

---

## Verwandte Dokumente

- [README.md — AD SAML-Föderation](../../README.de.md#ad-saml-föderation-option) — CDK-Deployment-Anleitung
- [docs/implementation-overview.md — Abschnitt 3: IAM-Authentifizierung](../de/implementation-overview.md#3-iam-authentication-lambda-function-url-iam-auth--cloudfront-oac) — Authentifizierungsdesign auf Infrastrukturebene
- [docs/SID-Filtering-Architecture.md](../de/SID-Filtering-Architecture.md) — Detailliertes Design der SID-Filterung
- [demo-data/guides/ontap-setup-guide.md](../../demo-data/guides/ontap-setup-guide.md) — FSx for ONTAP AD-Integrationseinrichtung
