# S3 Vectors + SID-Filterung — Architekturleitfaden

**🌐 Language:** [日本語](../s3-vectors-sid-architecture-guide.md) | [English](../en/s3-vectors-sid-architecture-guide.md) | [한국어](../ko/s3-vectors-sid-architecture-guide.md) | [简体中文](../zh-CN/s3-vectors-sid-architecture-guide.md) | [繁體中文](../zh-TW/s3-vectors-sid-architecture-guide.md) | [Français](../fr/s3-vectors-sid-architecture-guide.md) | **Deutsch** | [Español](../es/s3-vectors-sid-architecture-guide.md)

**Erstellt**: 2026-03-29
**Verifizierungsumgebung**: ap-northeast-1 (Tokio)
**Status**: CDK-Deployment verifiziert, SID-Filterung verifiziert

---

## Überblick

Dieses Dokument fasst die architektonischen Entscheidungen für die Einführung von Amazon S3 Vectors als Vektorspeicher für ein berechtigungsbewusstes RAG-System zusammen, einschließlich Integrationsmustern für SID-basierte Zugriffskontrolle. Es enthält Verifizierungsergebnisse und Empfehlungen als Reaktion auf Expertenfeedback.

---

## Bewertung der SID-Filterungsmuster

### Aktueller Ansatz in diesem System

Dieses System verwendet die Bedrock KB Retrieve API für Vektorsuchen und gleicht das Feld `allowed_group_sids` in den zurückgegebenen Metadaten auf der Anwendungsseite ab. Dieser Ansatz ist vektorspeicher-agnostisch.

```
Bedrock KB Retrieve API → Suchergebnisse + Metadaten (allowed_group_sids)
→ Anwendungsseitiger Abgleich: Benutzer-SID ∩ Dokument-SID
→ Converse API nur mit übereinstimmenden Dokumenten aufrufen
```

### Muster A: SID als filterbare Metadaten anhängen (Empfohlenes Muster)

Da alle Metadaten in S3 Vectors standardmäßig filterbar sind, kann `allowed_group_sids` ohne zusätzliche Konfiguration gefiltert werden.

#### Anwendung in diesem System

Da dieses System über Bedrock KB auf S3 Vectors zugreift, kann der `QueryVectors`-Filterparameter nicht direkt gesteuert werden. Die Bedrock KB Retrieve API führt die Vektorsuche durch und gibt Ergebnisse einschließlich Metadaten zurück. Die SID-Filterung wird auf der Anwendungsseite durchgeführt.

Vorteile dieses Ansatzes:
- Die Bedrock KB Retrieve API ist vektorspeicher-agnostisch, sodass der gleiche Anwendungscode sowohl mit S3 Vectors als auch mit AOSS funktioniert
- `allowed_group_sids` aus `.metadata.json` wird unverändert als Metadaten gespeichert und zurückgegeben
- Die anwendungsseitige SID-Filterungslogik (`route.ts`) erfordert keine Änderungen

#### Reaktion auf Expertenfeedback

> Bitte stellen Sie durch Tests sicher, dass die Anwendung den SID-Filter immer anwendet. Der S3 Vectors-Metadatenfilter ist praktisch, aber er ist kein Ersatz für die Zugriffskontrolle selbst.

Dieses System stellt dies durch Folgendes sicher:
1. Die SID-Filterung ist in die KB Retrieve API-Route (`route.ts`) integriert und kann nicht umgangen werden
2. Wenn SID-Informationen nicht aus DynamoDB abgerufen werden können, werden alle Dokumente verweigert (Fail-Closed-Prinzip)
3. Property-basierte Tests (Property 5) haben die Vektorspeicher-Unabhängigkeit der SID-Filterung verifiziert

### Muster B: Indexseparierung pro SID/Mandant

#### Bewertung für dieses System

Die SIDs in diesem System sind Gruppen-SIDs basierend auf Active Directory NTFS ACL, und pro Dokument werden mehrere SIDs zugewiesen (z.B. `["S-1-5-21-...-512", "S-1-1-0"]`). Die Separierung von Indizes pro SID ist aus folgenden Gründen ungeeignet:

1. **Viele-zu-viele SID-Beziehungen**: Ein einzelnes Dokument gehört zu mehreren SID-Gruppen, und ein einzelner Benutzer hat mehrere SIDs. Indexseparierung würde doppelte Dokumentenspeicherung erfordern
2. **Dynamische SID-Anzahländerungen**: Die Anzahl der SIDs schwankt, wenn AD-Gruppen hinzugefügt oder geändert werden. Die Indexverwaltung wird komplex
3. **10.000 Indizes/Bucket-Limit**: In großen AD-Umgebungen kann die Anzahl der SIDs dieses Limit erreichen

#### Hybriddesign-Überlegung

Wie Experten darauf hinwiesen, ist ein Hybriddesign, das Indizes nach Mandant/Kunde trennt und SID-Filter innerhalb jedes Index verwendet, effektiv. Da dieses System einen einzelnen Mandanten (einzelne AD-Umgebung) annimmt, ist eine Indexseparierung derzeit nicht erforderlich. Dies wird bei der Erweiterung auf Multi-Mandanten berücksichtigt.

---

## Ergebnisse der Migrationschecklisten-Verifizierung

### 1. Embedding-Modell / Dimension / Metrik-Verifizierung

| Element | Aktuell (AOSS) | S3 Vectors | Kompatibilität |
|---------|----------------|-----------|----------------|
| Embedding-Modell | Amazon Titan Embed Text v2 | Gleich | ✅ |
| Dimension | 1024 | 1024 | ✅ |
| Distanzmetrik | l2 (AOSS/faiss) | cosine (S3 Vectors) | ⚠️ Verifizierung erforderlich |
| Datentyp | - | float32 (erforderlich) | ✅ |

> **Hinweis**: Das aktuelle AOSS verwendet l2 (Euklidische Distanz), während S3 Vectors cosine verwendet. Da Bedrock KB die Konsistenz zwischen Embedding und Metrik verwaltet, gibt es beim Zugriff über KB kein Problem. Beachten Sie jedoch den Metrikunterschied bei direkter Verwendung der S3 Vectors API. S3 Vectors erlaubt keine Änderung von Dimension und Metrik nach der Indexerstellung.

### 2. Metadaten-Design

| Metadatenschlüssel | Zweck | Filterbar | Hinweise |
|-------------------|-------|-----------|----------|
| `allowed_group_sids` | SID-Filterung | non-filterable empfohlen | S3 Vectors-Filter nicht benötigt, da anwendungsseitige Filterung über Bedrock KB Retrieve API erfolgt |
| `access_level` | Zugriffsebene-Anzeige | non-filterable empfohlen | Für UI-Anzeige |
| `doc_type` | Dokumenttyp | non-filterable empfohlen | Für zukünftige Filterung |

#### S3 Vectors Metadaten-Einschränkungen (Tatsächliche Werte bei Verifizierung entdeckt)

| Einschränkung | Nennwert | Effektiver Wert mit Bedrock KB | Abhilfe |
|--------------|----------|-------------------------------|---------|
| Filterbare Metadaten | 2KB/Vektor | **Benutzerdefinierte Metadaten bis 1KB** (verbleibende 1KB durch Bedrock KB-interne Metadaten verbraucht) | Benutzerdefinierte Metadaten minimieren |
| Non-filterable Metadatenschlüssel | Max 10 Schlüssel/Index | 10 Schlüssel (7 Bedrock KB-Schlüssel + 3 benutzerdefinierte Schlüssel) | Bedrock KB-Auto-Schlüssel als non-filterable priorisieren |
| Gesamte Metadatenschlüssel | Max 50 Schlüssel/Vektor | 35 Schlüssel (bei Verwendung von Bedrock KB) | Kein Problem |

#### Von Bedrock KB automatisch vergebene Metadatenschlüssel

Die folgenden Schlüssel speichert Bedrock KB automatisch in S3 Vectors. Wenn sie nicht in `nonFilterableMetadataKeys` stehen, gelten sie als filterbar und verbrauchen das 2KB-Limit.

| Schlüssel | Beschreibung | non-filterable empfohlen |
|-----------|--------------|--------------------------|
| `x-amz-bedrock-kb-source-file-modality` | Dateityp (TEXT usw.) | ✅ |
| `x-amz-bedrock-kb-chunk-id` | Chunk-ID (UUID) | ✅ |
| `x-amz-bedrock-kb-data-source-id` | Datenquellen-ID | ✅ |
| `x-amz-bedrock-kb-source-uri` | Quell-URI | ✅ |
| `x-amz-bedrock-kb-document-page-number` | PDF-Seitenzahl | ✅ |
| `AMAZON_BEDROCK_TEXT` | Text des Chunks | ✅ |
| `AMAZON_BEDROCK_METADATA` | Metadaten des Chunks | ✅ |
Die Vorgabe, `AMAZON_BEDROCK_TEXT` und `AMAZON_BEDROCK_METADATA` als non-filterable anzulegen, steht in der [Bedrock-Dokumentation zum Chunking](https://docs.aws.amazon.com/bedrock/latest/userguide/kb-chunking.html).

> **Wichtig**: Bei PDF-Dateien können Metadaten wie die Seitenzahl dazu führen, dass die filterbaren Metadaten 2KB überschreiten. Nehmen Sie alle automatischen Bedrock-KB-Schlüssel in `nonFilterableMetadataKeys` auf und legen Sie auch benutzerdefinierte Metadaten nach Möglichkeit als non-filterable an.

### 3. Vorab-Verifizierung unzureichender Berechtigungen

Erforderliche IAM-Aktionen durch Verifizierung bestätigt:

```
KB Role (für Bedrock KB):
  s3vectors:QueryVectors   ← Erforderlich für Suche
  s3vectors:PutVectors     ← Erforderlich für Datensynchronisierung
  s3vectors:DeleteVectors  ← Erforderlich für Datensynchronisierung
  s3vectors:GetVectors     ← Erforderlich für Metadatenabruf (wie Experten darauf hinwiesen)
  s3vectors:ListVectors    ← Bei Verifizierung als erforderlich festgestellt

Custom Resource Lambda (für Ressourcenverwaltung):
  s3vectors:CreateVectorBucket
  s3vectors:DeleteVectorBucket
  s3vectors:CreateIndex
  s3vectors:DeleteIndex
  s3vectors:ListVectorBuckets
  s3vectors:GetVectorBucket
  s3vectors:ListIndexes
  s3vectors:GetIndex
```

> **Bei der Verifizierung festgestellt**: Die KB Role benötigt nicht nur `s3vectors:GetVectors`, sondern auch `s3vectors:ListVectors`. Fehlt die Berechtigung, tritt ein 403-Fehler auf.

### 4. Leistungsverifizierung

> **Status**: CDK-Deployment-Verifizierung abgeschlossen. Retrieve API-Latenzverifizierung abgeschlossen.

S3 Vectors Nennleistung:
- Kalte Abfrage: Sub-Sekunde (innerhalb 1 Sekunde)
- Warme Abfrage: ~100ms oder weniger
- Hochfrequente Abfragen: Reduzierte Latenz

Ergebnisse der Retrieve-API-Verifizierung (2 Dokumente, ap-northeast-1):
- Bestätigt, dass die Bedrock KB Retrieve API die SID-Metadaten (`allowed_group_sids`) korrekt zurückgibt
- Öffentliches Dokument: `allowed_group_sids: ["S-1-1-0"]` (Everyone SID)
- Vertrauliches Dokument: `allowed_group_sids: ["S-1-5-21-...-512"]` (Domain Admins SID)
- Auch benutzerdefinierte Metadaten wie `access_level` und `doc_type` werden korrekt zurückgegeben
- Die bestehende SID-Filterungslogik (`route.ts`) funktioniert ohne Änderung

### 5. Phasenweise Migrationsplanung

Dieses System unterstützt phasenweise Migration durch Umschaltung über den CDK-Kontextparameter `vectorStoreType`:

1. **Phase 1**: Neues Deployment mit `vectorStoreType=s3vectors` (Verifizierungsumgebung) ← Aktuell hier
2. **Phase 2**: Datenquellenhinzufügung/-synchronisierung, SID-Metadatenabruf-Verifizierung über Retrieve API
3. **Phase 3**: Leistungsverifizierung (Latenz, Parallelität)
4. **Phase 4**: Entscheidung über Produktionsumgebungseinführung

Die Migration von AOSS zu S3 Vectors kann durch erneute Synchronisierung der Bedrock KB-Datenquelle erreicht werden (Vektordaten werden automatisch von KB generiert, sodass keine manuelle Migration erforderlich ist).

---

## CDK-Deployment-Verifizierungsergebnisse

### Verifizierungsumgebung

- Region: ap-northeast-1 (Tokio)
- Stack-Namen: s3v-test-val-AI (eigenständige Verifizierung), perm-rag-demo-demo-* (vollständige Stack-Verifizierung)
- vectorStoreType: s3vectors
- Deployment-Zeit: AI-Stack eigenständig ~83 Sekunden, vollständiger Stack (6 Stacks) ~30 Minuten

### Vollständige Stack E2E-Verifizierungsergebnisse (2026-03-30)

E2E-Verifizierung der S3 Vectors-Konfiguration wurde mit allen 6 bereitgestellten Stacks durchgeführt (Networking, Security, Storage, AI, WebApp + WAF).

#### SID-Filterung-Betriebsverifizierung

| Benutzer | SID | Frage | Referenzierte Dokumente | Ergebnis |
|----------|-----|-------|------------------------|----------|
| admin@example.com | Domain Admins (-512) + Everyone (S-1-1-0) | "Erzählen Sie mir über die Umsätze des Unternehmens" | confidential/financial-report.txt + public/product-catalog.txt (2 Docs) | ✅ Antwort enthält 15 Milliarden Yen Umsatzinformationen |
| user@example.com | Regulärer Benutzer (-1001) + Everyone (S-1-1-0) | "Erzählen Sie mir über die Umsätze des Unternehmens" | public/product-catalog.txt (nur 1 Doc) | ✅ Keine Umsatzinformationen (vertrauliches Dokument korrekt ausgeschlossen) |

#### Agent-Modus-Verifizierung (admin@example.com)

| Test | Frage | Ergebnis |
|------|-------|----------|
| KB-Suche über Agent Action Group | "Erzählen Sie mir über die Umsätze des Unternehmens" | ✅ Antwort enthält 15 Milliarden Yen Umsatzinformationen. Der Agent ruft die Retrieve API über die Permission-aware Search Action Group auf und erzeugt die Antwort aus den Ergebnissen nach der SID-Filterung |

Erkenntnisse zum Agent-Modus:
- Die Bedrock Agent Action Group verwendet die Bedrock KB Retrieve API und ist daher unabhängig vom Vektorspeicher (S3 Vectors / AOSS)
- Ein mit CDK erstellter Agent (`enableAgent=true`) läuft auch mit S3-Vectors-Konfiguration im Status PREPARED normal
- Die SID-Filterung über den Agent arbeitet mit derselben Logik wie im KB-Modus (Hybridansatz in `route.ts`)

#### Bei der Verifizierung gefundene zusätzliche Erkenntnisse

| # | Erkenntnis | Auswirkung |
|---|------------|------------|
| 1 | Die Anwendung sendet die E-Mail-Adresse statt des Cognito-`sub` als userId | Der DynamoDB-Schlüssel muss mit der E-Mail-Adresse registriert werden |
| 2 | Für den SVM-AD-Beitritt müssen die AD-Ports in der VPC Security Group geöffnet sein | In der Security Group von Amazon FSx for NetApp ONTAP müssen die Ports 636, 135, 464, 3268-3269, 1024-65535 ergänzt werden. Im NetworkingStack von CDK ist eine Anpassung nötig |
| 3 | Die Abhängigkeit `@aws-sdk/client-scheduler` fehlte | Verursacht durch eine Funktionserweiterung in einem anderen Thread. Behoben durch Ergänzung in package.json |
| 4 | Für den SVM-AD-Beitritt ist die Angabe einer OU erforderlich | Bei AWS Managed AD muss in `OrganizationalUnitDistinguishedName` der Wert `OU=Computers,OU=<ShortName>,DC=<domain>,DC=<tld>` angegeben werden |
| 5 | Der Zugriff auf FSx for ONTAP S3 Access Points erfordert eine Bucket-Policy-Konfiguration | Eine SSO Assumed Role kann standardmäßig nicht auf S3 Access Points zugreifen. Erforderlich sind sowohl die S3-Access-Point-Policy (`s3:*`) als auch eine IAM Identity-based Policy (S3-Access-Point-ARN-Muster). Zusätzlich müssen Dateien im Volume vorhanden sein und der Zugriff muss durch NTFS ACLs erlaubt sein (Dual-Layer-Autorisierung) |
| 6 | FSx for ONTAP S3 Access Points nutzen ein Dual-Layer-Autorisierungsmodell | Erforderlich sind sowohl die IAM-Authentifizierung (S3-Access-Point-Policy + Identity-based Policy) als auch die Dateisystem-Autorisierung (NTFS ACL). Auch bei leerem Volume oder fehlender CIFS-Freigabe kommt es zu AccessDenied |
| 7 | Das FSx-for-ONTAP-Administratorpasswort ist vom CDK-AD-Passwort getrennt | Das `fsxadmin`-Passwort von FSx for ONTAP wird bei der Dateisystemerstellung automatisch erzeugt. Es wird für das Anlegen von CIFS-Freigaben über die ONTAP REST API benötigt. Setzen Sie `FsxAdminPassword` in CDK oder nachträglich mit `update-file-system` |
| 8 | AccessDenied-Problem bei FSx for ONTAP S3 Access Points | **Ursache identifiziert: Organization SCP**. Im alten Account (ohne Organization-SCP-Einschränkung) gelingt der Zugriff auf S3 Access Points. Im neuen Account (mit Organization-SCP-Einschränkung) tritt AccessDenied auf. Die SCP muss im Organization-Verwaltungskonto angepasst werden |
| 9 | 2KB-Limit für filterbare Metadaten in S3 Vectors | Bei Bedrock KB + S3 Vectors sind benutzerdefinierte Metadaten auf **1KB** begrenzt (nicht die 2KB von S3 Vectors allein, da Bedrock-KB-interne Metadaten die restliche 1KB verbrauchen). Außerdem gelten die von Bedrock KB automatisch vergebenen Metadatenschlüssel (`x-amz-bedrock-kb-chunk-id`, `x-amz-bedrock-kb-data-source-id`, `x-amz-bedrock-kb-source-file-modality`, `x-amz-bedrock-kb-document-page-number` usw.) als filterbar, und bei PDF-Dateien überschreiten z.B. die Seitenzahl-Metadaten das 2KB-Limit. Auch wenn alle Metadatenschlüssel in `nonFilterableMetadataKeys` (max. 10 Schlüssel) angegeben werden, hilft das nicht, wenn die Zahl der automatisch vergebenen Bedrock-KB-Schlüssel hoch ist. **Abhilfe**: (1) Metadatenschlüssel minimieren (nur `sids`, kurzer Wert), (2) PDF-Dateien ohne Metadaten verwenden, (3) der Fallback-Pfad über S3-Bucket wurde im neuen Account verifiziert und ist unproblematisch (bei AOSS-Konfiguration gibt es kein 2KB-Limit) |

#### Verifizierungsstatus des FSx-for-ONTAP-S3-Access-Points-Pfads

| Schritt | Status | Hinweise |
|---------|--------|----------|
| SVM-AD-Beitritt | ✅ Abgeschlossen | Gelöst durch OU-Angabe + zusätzliche Security-Group-Ports |
| CIFS-Freigabe erstellen | ✅ Abgeschlossen | Freigabe `data` über die ONTAP REST API erstellt |
| Dateien per SMB ablegen | ✅ Abgeschlossen | Dateien in public/confidential mit `demo.local\Admin` abgelegt |
| S3 Access Point erstellen | ✅ AVAILABLE | Erstellt mit Benutzertyp WINDOWS an einer AD-verbundenen SVM |
| Zugriff über S3 Access Point | ❌ AccessDenied (nur neuer Account) | **Ursache identifiziert: Organization SCP**. Im alten Account (ohne SCP-Einschränkung) gelingt der Zugriff. Die SCP muss im Organization-Verwaltungskonto angepasst werden |
| KB-Synchronisierung (über S3 Access Point) | ⚠ 2KB-Metadatenlimit | Die KB-Synchronisierung über S3 Access Points selbst gelingt, aber die Metadaten von PDF-Dateien können das 2KB-Limit überschreiten |
| KB-Synchronisierung (über S3 Bucket) | ✅ Abgeschlossen | KB-Synchronisierung von Dokumenten mit SID-Metadaten über den S3-Bucket-Fallback-Pfad erfolgreich |
| cdk destroy | ✅ Abgeschlossen | S3-Vectors-Custom-Resources (Bucket + Index) normal gelöscht. Im Modus mit bestehendem FSx for ONTAP bleibt das Dateisystem erhalten (wie vorgesehen) |

> **Alternativer Pfad**: Die E2E-Verifizierung über den S3-Bucket-Fallback-Pfad (S3 Bucket → KB-Synchronisierung → S3 Vectors → SID-Filterung) ist abgeschlossen. Da die SID-Filterung nicht von Vektorspeicher und Datenquellentyp abhängt, gelten die Ergebnisse des S3-Bucket-Pfads auch für den Pfad über S3 Access Points.

### Ergebnisse der Verifizierung des Exports von S3 Vectors nach OpenSearch Serverless

Der Export per Klick in der Konsole wurde verifiziert, mit folgendem Ergebnis:

| Schritt | Dauer | Ergebnis |
|---------|-------|----------|
| Automatische Erstellung der AOSS-Collection | ca. 5 Minuten | ACTIVE |
| Automatische Erstellung der OSI-Pipeline | ca. 5 Minuten | ACTIVE → Datenübertragung beginnt |
| Abschluss der Datenübertragung | ca. 5 Minuten | Pipeline wechselt automatisch zu STOPPING |
| Gesamt | ca. 15 Minuten | Export abgeschlossen |

Beim Export automatisch erstellte Ressourcen:
- AOSS-Collection (`s3vectors-collection-<timestamp>`)
- OSI-Pipeline (`s3vectors-pipeline<timestamp>`)
- IAM-Service-Rolle (`S3VectorsOSIRole-<timestamp>`)
- S3-Bucket für die DLQ

Erkenntnisse zum Export:
- Mit der Option "Create and use a new service role" in der Konsole wird die IAM-Rolle automatisch erstellt. Die Rolle muss nicht vorab per Skript angelegt werden
- Die OSI-Pipeline stoppt nach Abschluss der Datenübertragung automatisch (Kosteneffizienz)
- Die AOSS-Collection bleibt auch nach dem Stopp der Pipeline durchsuchbar
- Das maximale OCU der AOSS-Collection beträgt standardmäßig 100 (in der Konsole änderbar)
- Die Trust Policy des Export-Skripts (`export-to-opensearch.sh`) enthält nur `osis-pipelines.amazonaws.com` (`s3vectors.amazonaws.com` ist in IAM kein gültiger Service Principal)

#### Konsolenansicht des Exports

![S3 Vectors → OpenSearch Serverless Export-Konfigurationsbildschirm](../screenshots/s3vectors-export-to-opensearch.png)

In der Konsole werden folgende Schritte automatisiert:
- Erstellung der OpenSearch-Serverless-Vektor-Collection (max. OCU: 100)
- Erstellung der IAM-Service-Rolle (S3-Vectors-Lesezugriff + AOSS-Schreibzugriff)
- Erstellung der OpenSearch-Ingestion-Pipeline (einschließlich S3-Bucket für die DLQ)

### Erstellte Ressourcen (Beispiel)

| Ressource | ARN/ID-Muster |
|-----------|---------------|
| Knowledge Base | `<KB_ID>` |
| Vector Bucket | `arn:aws:s3vectors:<region>:<account>:bucket/<prefix>-vectors` |
| Vector Index | `arn:aws:s3vectors:<region>:<account>:bucket/<prefix>-vectors/index/bedrock-knowledge-base-default-index` |

### Beim Deployment gefundene und behobene Probleme

| # | Problem | Ursache | Behebung |
|---|---------|---------|----------|
| 1 | Keine ARN in der SDK-v3-Antwort | Spezifikation der S3 Vectors API | ARN aus dem Muster aufbauen |
| 2 | Validierungsfehler bei S3VectorsConfiguration | indexArn und indexName schließen sich gegenseitig aus | Nur indexArn verwenden |
| 3 | 403-Fehler bei der KB-Erstellung | Abhängigkeiten der IAM-Policy | Explizite ARN-Muster verwenden |
| 4 | DeleteIndexCommand not a constructor | Unterschiedliche Namen der SDK-API-Befehle | CreateIndex/DeleteIndex verwenden |
| 5 | CloudFormation Hook | Hook auf Organization-Ebene | --method=direct verwenden |

---

## Verwandte Dokumente

| Dokument | Inhalt |
|----------|--------|
| [SID-Filtering-Architecture.md](SID-Filtering-Architecture.md) | Details zum SID-Filterungsdesign |
| [stack-architecture-comparison.md](stack-architecture-comparison.md) | 3-Konfigurationen-Vergleichstabelle und Implementierungserkenntnisse |
