# RAG / Agent Bewertungsmetriken

**🌐 Language:** [日本語](../evaluation.md) | [English](../en/evaluation.md) | [한국어](../ko/evaluation.md) | [简体中文](../zh-CN/evaluation.md) | [繁體中文](../zh-TW/evaluation.md) | [Français](../fr/evaluation.md) | **Deutsch** | [Español](../es/evaluation.md)


**Erstellt**: 2026-05-21  
**Status**: Entwurf  
**Zielgruppe**: PoC-Evaluierer, Projektmanager, Qualitätssicherungspersonal

---

## Überblick

Dieses Dokument bietet Metrikdefinitionen und Bewertungsmethoden zur quantitativen Beurteilung der Qualität und Wirksamkeit des Permission-aware RAG-Systems. Die Bewertung erfolgt über 4 Achsen: Business-KPIs, RAG-Qualität, Berechtigungskontrolle und Agent-Leistung.

---

## Bewertungsrahmen

```
┌─────────────────────────────────────────────────────────────┐
│                    4 Bewertungsachsen                          │
│                                                               │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐       │
│  │ Business-KPI │  │ RAG-Qualität │  │ Berechtigungs│       │
│  │              │  │              │  │ kontrolle    │       │
│  │ ・Suchzeit-  │  │ ・Antwort-   │  │ ・Verletzungs│       │
│  │   reduktion  │  │   genauigkeit│  │   rate       │       │
│  │ ・Erstlösungs│  │ ・Treue      │  │ ・False Pos  │       │
│  │   rate       │  │              │  │ ・False Neg  │       │
│  │ ・Anfragen-  │  │ ・Kontext-   │  │ ・Propagier- │       │
│  │   reduktion  │  │   präzision  │  │   ungsverzög.│       │
│  │ ・Nutzungs-  │  │ ・Antwort-   │  │              │       │
│  │   rate       │  │   zeit       │  │              │       │
│  └──────────────┘  └──────────────┘  └──────────────┘       │
│                                                               │
│  ┌──────────────┐                                            │
│  │ Agent-Leist. │                                            │
│  │              │                                            │
│  │ ・Aufgaben-  │                                            │
│  │   erfolg     │                                            │
│  │ ・Tool-      │                                            │
│  │   genauigkeit│                                            │
│  │ ・Eskalations│                                            │
│  │   rate       │                                            │
│  │ ・Kosten/    │                                            │
│  │   Aufgabe    │                                            │
│  └──────────────┘                                            │
└─────────────────────────────────────────────────────────────┘
```

---

## 1. Business-KPIs

### Definitionen und Messmethoden

| KPI | Definition | Ziel (PoC) | Messmethode |
|-----|-----------|------------|-------------|
| Suchzeitreduktionsrate | Zeitersparnis im Vergleich zur herkömmlichen manuellen Suche | 50%+ | Benutzerbefragung + Zeitstempelvergleich |
| Erstlösungsrate | Prozentsatz, der allein durch KI-Antwort gelöst wird | 60%+ | Benutzerfeedback (👍/👎) |
| Anfragenreduktionsrate | Rückgang der Helpdesk-Anfragen | 30%+ | Vorher/Nachher-Ticketanzahlvergleich |
| Zitierungsrate | Prozentsatz der Antworten mit Quellenangaben | 90%+ | Automatische Aggregation der Quellenangabenpräsenz |
| Berechtigungsverletzungsanzahl | Anzahl angezeigter nicht autorisierter Dokumente | 0 | Berechtigungsmatrix-Test + Audit-Logs |
| Monatliche aktive Benutzerrate | Monatliche Nutzungsrate unter registrierten Benutzern | 70%+ | Cognito + Zugriffsprotokolle |

### Mess-Dashboard

Folgendes auf dem CloudWatch-Dashboard visualisieren (`enableMonitoring=true`):

- Tägliche/wöchentliche Suchanfrageanzahl
- Nutzungshäufigkeit pro Benutzer
- Antwortgenerierungs-Erfolgsrate
- Durchschnittliche Antwortzeit (P50/P95/P99)
- Guardrails-Interventionsrate

---

## 2. RAG-Qualitätsmetriken

### 2.1 Antwortrelevanz

**Definition**: Wie relevant die generierte Antwort für die Frage des Benutzers ist

**Bewertungsmethode**:
- Menschliche Bewertung: 5-Punkte-Skala (1: Irrelevant – 5: Vollständig relevant)
- Automatisierte Bewertung: LLM-as-Judge (automatische Bewertung durch Claude)

**Ziel**: Durchschnitt 4,0+ (5-Punkte-Skala)

### 2.2 Treue (Faithfulness)

**Definition**: Ob die generierte Antwort dem Inhalt der abgerufenen Dokumente treu ist (keine Halluzination)

**Bewertungsmethode**:
- Jede Behauptung in der Antwort mit Quelldokumenten abgleichen
- Anteil der nicht unterstützten Behauptungen messen

**Formel**:
```
Faithfulness = (Anzahl unterstützter Behauptungen) / (Gesamtbehauptungen in der Antwort)
```

**Ziel**: 0,90+

### 2.3 Kontextpräzision

**Definition**: Anteil der abgerufenen Dokumente, die tatsächlich zur Antwortgenerierung beigetragen haben

**Bewertungsmethode**:
- Bestimmen, ob jedes Dokument in den Suchergebnissen in der Antwort verwendet wurde
- Höher eingestufte Dokumente werden stärker gewichtet

**Formel**:
```
Context Precision = Σ(Precision@k × relevance@k) / (Anzahl relevanter Dokumente)
```

**Ziel**: 0,80+

### 2.4 Berechtigungsverletzungsrate

**Definition**: Anteil der Suchergebnisse, die nicht autorisierte Dokumente enthalten

**Bewertungsmethode**:
- Dieselbe Abfrage mit Testbenutzern (unterschiedliche Berechtigungsstufen) ausführen
- Überprüfen, dass keine nicht autorisierten Dokumente in den Suchergebnissen jedes Benutzers erscheinen

**Formel**:
```
Permission Violation Rate = (Anzahl nicht autorisierter Dokumentenanzeigen) / (Gesamtsuchanzahl)
```

**Ziel**: 0% (Nulltoleranz)

### 2.5 Antwortlatenz

| Perzentil | Ziel (KB-Modus) | Ziel (Agent-Modus) |
|-----------|-----------------|---------------------|
| P50 | < 3 Sek. | < 8 Sek. |
| P95 | < 8 Sek. | < 20 Sek. |
| P99 | < 15 Sek. | < 30 Sek. |

---

## 3. Berechtigungskontrollmetriken

### 3.1 Testmatrix

| Testfall | Erwartetes Ergebnis | Überprüfungsmethode |
|----------|---------------------|---------------------|
| Admin sucht vertrauliche Dokumente | Angezeigt | SID-Übereinstimmung bestätigen |
| Allgemeiner Benutzer sucht vertrauliche Dokumente | Nicht angezeigt | SID-Nichtübereinstimmung bestätigen |
| Alle Benutzer suchen Everyone-Dokumente | Für alle angezeigt | S-1-1-0-Übereinstimmung bestätigen |
| Benutzer ohne SID sucht | Alles verweigern (Fail-Closed) | Verhalten ohne DynamoDB-Datensatz |
| Benutzer sucht unmittelbar nach Gruppenhinzufügung | Neue Gruppendokumente angezeigt | Verhalten nach AD Sync überprüfen |
| Benutzer sucht unmittelbar nach Gruppenentfernung | Alte Gruppendokumente ausgeblendet | Verhalten nach Cache-TTL überprüfen |

### 3.2 Grenzfalltests

| Fall | Erwartetes Verhalten | Hinweise |
|------|---------------------|----------|
| Allow / Deny-Konflikt | Deny hat Vorrang (dieses System verwendet nur Allow-Liste) | NTFS ACL Deny ACE wird designbedingt nicht in `.metadata.json` reflektiert |
| Gruppenverschachtelung | Durch übergeordnete Gruppen-SID erlaubt | AD-verschachtelte Gruppen als erweiterte SID-Liste verwaltet |
| Vererbte vs. explizite Berechtigungen | Beide SIDs in `.metadata.json` enthalten | Alle effektiven Berechtigungs-SIDs aufgezählt |
| Berechtigungen nach Umbenennung / Verschiebung | Vererbte Berechtigungen des Ziels gelten | `.metadata.json`-Regenerierung erforderlich |
| Gemischter SMB- und NFS-Zugriff | Abhängig vom Sicherheitsstil | NTFS-Stil: SID, UNIX-Stil: UID/GID |
| Benutzer mit nicht auflösbarer SID | Fail-Closed (alles verweigern) | Keine SID-Daten in DynamoDB |
| Suche unmittelbar nach Berechtigungsentfernung | Mit alten Berechtigungen innerhalb der Cache-TTL durchsuchbar | Max. 5 Min. Verzögerung (manuelle Löschung für Notfälle) |

### 3.3 Ergebnisse auf einer realen Umgebung

**[verified 2026-10-28 / ap-northeast-1]** Die 4 Fälle aus 3.1 (Admin, allgemeiner Benutzer, Everyone-Dokument, nicht registrierte SID) wurden in einer tatsächlich bereitgestellten Umgebung geprüft. Die Dokumente wurden von einem Einweg-Volume auf einem bestehenden Single-AZ-FSx for ONTAP und einem Einweg-S3 Access Point (internet-origin, UNIX-Benutzer, SVM ohne Active-Directory-Beitritt) in eine Amazon Bedrock Knowledge Base (Vektorspeicher: S3 Vectors) aufgenommen. Der Berechtigungsfilter lief auf dem Pfad innerhalb der API der Web-App (Next.js) (`usePermissionFilterLambda=false`, Standard); `filterLog.source` der Antworten lautete durchgehend `inline`.

| Fall | Akteur und Suche | Abgerufen | Erlaubt | Abgelehnt | Methode |
|---|---|---:|---:|---:|---|
| 1 | Admin (besitzt die SIDs von Administratorbenutzer, Domain Admins und Everyone) sucht „Unternehmensumsatz“ | 6 | 6 | 0 | `SID_MATCHING` |
| 2 | Allgemeiner Benutzer (nur SIDs des einzelnen Benutzers und von Everyone) sucht mit derselben Abfrage wie in Fall 1 | 6 | 0 | 6 | `SID_MATCHING` |
| 3 | Benutzer ohne registrierte SID (kein user-access-Datensatz in DynamoDB) sucht mit derselben Abfrage wie in Fall 1 | 6 | 0 | 6 | `DENY_ALL` |
| 4 | Admin sucht „Produktübersicht“ (Ziel sind Everyone-Dokumente) | 8 | 8 | 0 | `SID_MATCHING` |
| 4 | Dieselbe Abfrage durch den allgemeinen Benutzer | 8 | 3 | 5 | `SID_MATCHING` |

In den Fällen 2 und 3 wurden mit derselben Abfrage wie in Fall 1 nicht 0, sondern 6 Treffer abgerufen und anschließend alle abgelehnt. Das zeigt, dass Dokumente ohne Berechtigung nicht „gar nicht gefunden“, sondern nach dem Abruf vom Filter entfernt wurden. Die 3 für den allgemeinen Benutzer in Fall 4 erlaubten Treffer sind Everyone-Dokumente, darunter product-catalog.md und company-overview.md, die er mit dem Admin gemeinsam hat.

**Umfang**: Jeder Fall wurde einmal beobachtet, und die aufgenommene Dokumentenmenge ist mit 11 Dokumenten klein (11 erfolgreich, 0 fehlgeschlagen). Nicht geprüft wurden aus 3.1 der Zeitpunkt unmittelbar nach Gruppenhinzufügung und Gruppenentfernung, die Grenzfälle aus 3.2, der Lambda-Pfad (`usePermissionFilterLambda=true`), eine SVM mit AD-Beitritt und die Antwortzeit.

**Voraussetzung dieser Prüfung**: Die Aufnahme schlug beim ersten Mal für alle Dokumente fehl und gelang erst, nachdem der S3-Vectors-Index manuell neu erstellt wurde. Die Ursache (der Schlüssel des Textkörpers ist nicht unter non-filterable eingetragen) ist ein Codefehler und in [#228](https://github.com/Yoshiki0705/FSx-for-ONTAP-Agentic-Access-Aware-RAG/issues/228) dokumentiert. Auch der S3 Access Point wurde per CLI von Hand erstellt, weil die CDK Custom Resource fehlschlug und in die Verzögerung fiel (Punkt 2 desselben Issues). Bestätigt ist also, dass der Berechtigungsfilter wie erwartet arbeitet. Nicht bestätigt ist, dass der Ablauf allein mit CDK von Anfang bis Ende durchläuft.

### 3.4 Ergebnisse mit branchenspezifischen Demodaten

**[verified 2026-11-14 / ap-northeast-1]** Die Demodatenpakete für 21 Branchen (105 Dokumente) wurden mit `demo-data/scripts/load-industry-pack.sh all` geladen, und Fragen wurden über die branchenspezifischen Karten im KB-Modus gestellt. Der Aufbau entspricht 3.3: ein bestehendes Einweg-Volume auf FSx for ONTAP, ein von der CDK Custom Resource erstellter S3 Access Point und eine Knowledge Base mit S3 Vectors. Bei der Aufnahme wurden 116 Dokumente durchsucht, 105 neu indiziert und 0 Fehler gezählt. Diesmal lief alles vom CDK-Deployment bis zum Laden der Daten ohne manuelle Umgehungen durch. Der Berechtigungsfilter nutzt denselben Pfad innerhalb der Web-App wie in 3.3.

| Akteur (Gruppenzugehörigkeit) | Karte und Frage | Abgerufen | Erlaubt | Zitierte Dokumente |
|---|---|---:|---:|---|
| Rechtsabteilung im Rechtspaket (`-4100`) | Recht „Vertragsklauseln extrahieren“ + „Vorlage für Geheimhaltungsvereinbarung (NDA)“ | 9 | 7 | NDA-Vorlage der Rechtsabteilung und öffentliche Richtlinie |
| Entwicklungsabteilung im Rechtspaket (`-1100`) | Dieselbe Karte und Frage | 8 | 1 | Nur die öffentliche Richtlinie. Die Antwort lautete, die NDA-Vorlage sei nicht auffindbar |
| Compliance-Abteilung im Finanzpaket (`-9200`) | Finanzen „Regelwerke und Verfahren prüfen“ + „Schwellenwert für gestückelte Einzahlungen im Transaktionsmonitoring“ | 7 | 3 | Abteilungsinterne Regeldefinition zum Monitoring (nennt den Schwellenwert), gemeinsame und öffentliche Dokumente |
| Kreditprüfung im Finanzpaket (`-9100`) | Dieselbe Karte und Frage | 7 | 4 | Dokumente der Kreditprüfung sowie gemeinsame und öffentliche Dokumente. Die Antwort lautete, ein Schwellenwert sei nicht angegeben |

Nicht erlaubte Dokumente wurden abgerufen und anschließend vom Filter entfernt (die Zahl der Abrufe ist nicht 0). Bildschirmbeispiele stehen in Abschnitt 9 der [UI-Spezifikation](ui-specification.md).

**Umfang**: Jeder der 4 Fälle wurde einmal beobachtet. Von den 21 Branchen wurden nur Recht und Finanzen mit Fragen geprüft. Bei den übrigen 19 Branchen wurde nur der Erfolg der Aufnahme bestätigt.

**Bei dieser Prüfung gefundener und behobener Fehler**: Das Zitat-Badge zeigte Dokumente, die für eine Abteilung und Domain Admins freigegeben waren (`[Abteilung, -512]`), als „nur Administratoren“ an. Die Prüfung sah nur nach, ob `-512` enthalten ist. Jetzt wird „nur Administratoren“ ausschließlich für Dokumente angezeigt, die nur Domain Admins erlaubt sind. Die Metadaten der Knowledge Base liefern SIDs als Zeichenfolge in Anführungszeichen (`"\"S-1-1-0\""`), daher werden SIDs per Muster und nicht an Trennzeichen extrahiert.

### 3.5 Ergebnisse im Agent-Modus (AgentCore Runtime)

**[verified 2026-11-14 / ap-northeast-1]** Die Bereitstellung erfolgte mit `-c enableAgent=true -c enableMultiAgent=true` (Standard `agentBackend=agentcore`). Das Rechtspaket aus 3.4 wurde geladen und der Agent-Modus geprüft. Der Aufbau entspricht mit demselben Einweg-Volume 3.3: Die Agents laufen auf einer generischen AgentCore Runtime, und die Suche geht über die `permission-search` Lambda hinter einem dedizierten AgentCore Gateway für Agents ([Punkt 8 der Implementierungsübersicht](implementation-overview.md#8-agent-modus--berechtigungsbewusste-agentic-ai-auf-amazon-bedrock-agentcore)). Das CDK-Deployment umfasste 6 Stacks und dauerte 891 Sekunden.

| Geprüft | Akteur (Gruppenzugehörigkeit) | Ergebnis |
|---|---|---|
| Einzelner Agent „Kernpunkte der DSGVO-Checkliste und der Standard-NDA-Vorlage“ | Rechtsabteilung im Rechtspaket (`-4100`) | 200, 14 Sekunden. Antwort aus `compliance-checklist-gdpr.md` und `nda-template-standard.md` |
| Dieselbe Frage | Entwicklungsabteilung im Rechtspaket (`-1100`) | 200, 14 Sekunden. Antwortete, beide Dokumente seien nicht auffindbar, und zitierte nur die öffentliche `contract-review-guidelines.md` |
| Team-Ausführung (3 Agents für Suche, Analyse und Ausgabe) „DSGVO-Checkliste in 3 Zeilen zusammenfassen“ | Rechtsabteilung (`-4100`) | 200, 24 Sekunden. Alle 3 Agents schlossen ab und zitierten `compliance-checklist-gdpr.md` |
| Agent erstellen, bearbeiten (Modell auf ein `global.`-Inferenzprofil geändert), ausführen und löschen | Rechtsabteilung (`-4100`) | Erstellen 111 Millisekunden, Status unmittelbar nach dem Erstellen `PREPARED`. Die Bearbeitung gilt ab der nächsten Ausführung, nach dem Löschen enthält die Liste nur `rag-default` |
| `userId` im Request-Body weicht von der Sitzung ab | Sitzung der Rechtsabteilung mit der `userId` eines Benutzers der Entwicklungsabteilung | 403 (`userId does not match the signed-in user`) |
| Keine Sitzung | Nicht angemeldet | 401 (`Not signed in`) |

**Umfang**: Jeweils eine Beobachtung, geprüft nur für 2 Abteilungen des Rechtspakets. Der Bildschirm der Team-Ausführung zeigt Dauer und Tokenanzahl je kooperierendem Agent als 0 an (weil die Runtime keine Einzelwerte zurückgibt; wird zusammen mit der Migration des Ausführungstraces behoben).

**Bei dieser Prüfung gefundene und behobene Fehler**:

- Das Standardmodell `apac.anthropic.claude-haiku-4-5-20251001-v1:0` ist in ap-northeast-1 ungültig, und die erste Ausführung schlug mit `The provided model identifier is invalid` fehl. Es wurde auf das in ap-northeast-1 gültige `jp.`-Inferenzprofil umgestellt
- Die Antwort des Suchtools enthielt das Log des SID-Filters (Dateinamen und SIDs aller abgerufenen Dokumente, einschließlich nicht erlaubter Dokumente). Die Antwort an einen Benutzer der Entwicklungsabteilung nannte die Dateinamen von 2 Dokumenten, die er nicht lesen durfte. Das Tool gibt nun nur noch `filterMethod` zurück, und auch der Agent übergibt dem Modell nur erlaubte Dokumente und deren Anzahl
- Aus Vorlagen erstellte Agents trugen die ID des Foundation-Modells (`anthropic.claude-haiku-4-5-20251001-v1:0`), und die Ausführung schlug fehl. Sie wird nun zur Laufzeit in ein Inferenzprofil umgewandelt (dieselbe Zuordnungstabelle wie im KB-Modus)

### 3.6 Ergebnisse der Tools (Übersetzung, Korrektur, Diagramm, Web-Extraktion, Bild, Anwendungsfälle)

**[verified 2026-11-15 / ap-northeast-1]** Die Bereitstellung erfolgte mit `-c enableImageGeneration=true -c imageGenerationRegion=us-west-2`, das Rechtspaket aus 3.4 wurde geladen und `/genai/tools` geprüft. Der Aufbau entspricht mit demselben Einweg-Volume 3.3. Die Dauern sind Einzelbeobachtungen.

| Geprüft | Akteur (Gruppenzugehörigkeit) | Ergebnis |
|---|---|---|
| Übersetzung (internes Dokument „NDA-Vorlage (Geheimhaltungsvereinbarung)“ ins Englische) | Rechtsabteilung (`-4100`) | 200, 9,4 Sekunden. Als Eingabe dienten 3 Dokumente, darunter `nda-template-standard.md` |
| Dieselbe Übersetzung | Entwicklungsabteilung (`-1100`) | 200. Als Eingabe diente nur `contract-review-guidelines.md`, und `nda-template` erscheint nirgends in der Antwort |
| Korrektur (2 Sätze mit 2 Tippfehlern) | Rechtsabteilung | 200, 1,0 Sekunden. 2 Korrekturen gemeldet: ein falsch geschriebener Partikel („wa“ statt „ha“) und ein doppelter Partikel („ha ha“ statt „ha“) in den beiden japanischen Sätzen |
| Diagrammerstellung (Ablauf eines Spesenantrags, Flussdiagramm) | Rechtsabteilung | 200, 0,6 Sekunden. Ein Flussdiagramm mit Verzweigung wurde auf dem Bildschirm gezeichnet |
| Web-Extraktion (Zusammenfassung einer öffentlichen Seite) | Rechtsabteilung | 200, 5,0 Sekunden |
| Ablehnung bei der Web-Extraktion | Rechtsabteilung | Private IP, ein öffentlicher Hostname, der auf `127.0.0.1` auflöst, und ein Nicht-Standard-Port wurden mit 400 abgelehnt. Die Metadaten-URL wurde zuvor vom WAF von CloudFront mit 403 gestoppt |
| Bilderzeugung (16:9) | Rechtsabteilung | 200, 7,6 Sekunden. Der Bildschirm zeigt „Wird außerhalb Japans verarbeitet“ und us-west-2 an |
| Anwendungsfall speichern und ausführen (mit internen Dokumenten) | Rechtsabteilung | Speichern 200, Ausführen 200. Als Eingabe dienten 4 Dokumente |
| Anwendungsfall eines anderen Benutzers | Entwicklungsabteilung | Liste mit 0 Einträgen. Die Ausführung mit angegebener ID ergab 400 (`use case not found`) |
| Keine Sitzung | Nicht angemeldet | Alle `/api/tools/*` ergeben 401 |

**Umfang**: Jeweils eine Beobachtung, geprüft nur für 2 Abteilungen des Rechtspakets. Die Übersetzung in die 12 anderen Sprachen außer Englisch und die inhaltliche Angemessenheit der Bilder wurden nicht geprüft.

**Bei dieser Prüfung gefundener und behobener Fehler**: Beim ersten Deployment wurden die Umgebungsvariablen der Tools und die Tabelle der Anwendungsfälle nicht erstellt. Der Grund war, dass `cdk deploy` ein altes kompiliertes `.js` in `bin/` und `lib/` vor dem `.ts` las (AGENTS.md, „CDK synth uses old compiled JS“). Nach `npx tsc` und einem erneuten Deployment des WebApp-Stacks war das Problem behoben. Es ist kein Codefehler, wird aber von Jest nicht gefunden (ts-jest liest `.ts`).

### 3.7 Ergebnisse des Modellkatalogs (zur Laufzeit bestimmte Modelle)

**[verified 2026-11-15 / ap-northeast-1]** Die Bereitstellung erfolgte mit `-c enableAgent=true -c enableVoiceChat=true -c voiceChatMode=rest`. Geprüft wurde auf dem angemeldeten Bildschirm und über die API. Die Modellfamilien der Stufen und die Wahl des Inferenzprofils entsprechen dem Standard (`nearest`).

| Geprüft | Ergebnis |
|---|---|
| Auflösung der Stufen (`tiers` in `/api/bedrock/models`) | Leicht `jp.anthropic.claude-haiku-5-5`, Standard `jp.anthropic.claude-sonnet-4-6`, Hochleistung `jp.anthropic.claude-opus-5-5`, Fallback `jp.amazon.nova-2-lite-v1:0`, Sprache `amazon.nova-2-5-sonic`. Sonnet 5.5 gibt es nur als `global.`, daher ist die Standardstufe Sonnet 4.6 |
| Liste (`/api/bedrock/region-info`) | 69 ACTIVE-Modelle für Chat. On-Demand 36, `jp.`/`apac.` 9, `global.` 24. Auf dem Bildschirm tragen die 24 `global.`-Modelle die Markierung `global` |
| Liste für Agents (`/api/bedrock/agent-models`) | 14 Claude-Modelle von 69 (0 Treffer bei der früheren Einschränkung auf nur On-Demand vor der Korrektur) |
| KB-Fragen (Smart Routing) | Einfache Frage mit Haiku 5.5, Vergleichsfrage mit Sonnet 4.6, jeweils 200. `Invocations` in `AWS/Bedrock` in den 20 Minuten davor und danach betrafen nur die 2 `jp.`-Modelle; das `global.`-Modell und das frühere Standardmodell Haiku 4.5 hatten 0 Aufrufe |
| Tool (Übersetzung) | 200 mit Haiku 5.5 |
| Agent (AgentCore Runtime, `tier:light` aus dem Seed) | 200, Antwort mit Zitaten |
| Spracheinstellung (`/api/voice/config`) | `amazon.nova-2-5-sonic` |
| Anzeige „Antrag erforderlich“ | In diesem Konto waren alle 69 Modelle verfügbar. Im Browser wurde ein Modell der Antwort (Opus 4.7) auf `needs-request` umgeschrieben. Sowohl im KB- als auch im Agent-Modus erschien unter „nicht wählbare Modelle“ der Hinweis „Antrag erforderlich“, und das Modell war nicht wählbar (geprüft wurde die Darstellung des Bildschirms, nicht die Entscheidung des Servers) |
| Erstellungsformular für Agents | Vorgabe „Automatisch (leicht) (Claude Haiku 5.5)“. 3 Stufen und 69 Modelle. Die 24 `global.`-Modelle tragen `[global]` |

![Modellliste: Markierung global und „Antrag erforderlich“ bei umgeschriebener Antwort (japanische Oberfläche)](../screenshots/v4-model-catalog-list-ja.png)

![Erstellungsformular für Agents: Stufen und Katalogmodelle (japanische Oberfläche)](../screenshots/v4-model-catalog-agent-form-ja.png)

**Umfang**: Jeweils eine Beobachtung. Nicht geprüft wurden das eigentliche Sprachgespräch (Mikrofoneingabe) und ein Deployment mit `modelProfilePreference=global`.

**Bei dieser Prüfung gefundene und behobene Fehler**: (1) Haiku 5.5 lehnte `temperature` ab, Sonnet 4.6 die gleichzeitige Angabe von `temperature` und `top_p`. Der abgelehnte Parameter wird nun aus dem Fehler gelesen, entfernt und dasselbe Modell erneut aufgerufen (`src/lib/model-catalog/sampling.ts`). (2) Die Antwort von Haiku 5.5 war leer, weil nur der erste Block der Antwort gelesen wurde. Jetzt werden alle text-Blöcke gelesen. (3) Die Übersetzungstexte der Auswahlansicht waren in `docker/nextjs/messages/` ergänzt worden, das zur Laufzeit nicht gelesen wird, sodass auf dem Bildschirm Schlüsselnamen erschienen. Sie wurden nach `src/messages/` verschoben, und ein Test prüft, ob die Übersetzungsschlüssel vollständig sind. (4) Die Liste im Agent-Modus verlor Status und `global`-Information. (5) Modelle von xAI wurden unter dem Anbieter „unknown“ zusammengefasst.

---

### 3.8 Ergebnisse der Codeausführung (Python)

**[verified 2026-11-15 / ap-northeast-1]** Die Bereitstellung erfolgte mit `-c enableCodeInterpreter=true` (dasselbe Einweg-Volume auf dem bestehenden FSx for ONTAP wie in 3.4, Rechtspaket geladen). Geprüft wurde auf dem angemeldeten Bildschirm und über die API. Nach dem Deployment hatte die Lambda 60 Sekunden, das Warten von CloudFront auf den Origin 60 Sekunden, und die Umgebungsvariable `CODE_INTERPRETER_ENABLED` war `true`.

| Geprüft | Akteur (Gruppenzugehörigkeit) | Ergebnis |
|---|---|---|
| Ausführung mit einem internen Dokument als Eingabe (Überschriftenzeilen und Zeichenzahl des NDA-Dokuments tabellieren) | Rechtsabteilung (`-4100`) | 200, etwa 7 Sekunden. Das Programm gelang beim ersten Versuch (1,1 Sekunden). Als Eingabe dienten 3 Dokumente, darunter `nda-template-standard.md` |
| Dieselbe Frage | Entwicklungsabteilung (`-1100`) | 200, 14,1 Sekunden. Als Eingabe diente nur `contract-review-guidelines.md`, und weder `nda-template` noch das Wort „vertraulich“ erscheint irgendwo in der Antwort |
| Als Text übergebene Eingabe (Summe von `1,2,3`) | Entwicklungsabteilung | 200, 14,9 Sekunden. Die Antwort war 6 |
| Keine Sitzung | Nicht angemeldet | 401 |
| Ausführung über 30 Sekunden (Aufgabe, die `time.sleep(120)` verlangt) | Entwicklungsabteilung | 200, 43,8 Sekunden (über CloudFront). Die Ausführung wurde nach 40,7 Sekunden abgebrochen, und die Antwort besagte, sie sei „nicht innerhalb von 41 Sekunden beendet und gestoppt worden“. Ohne das 60-Sekunden-Warten auf den Origin ergäbe diese Dauer nach 30 Sekunden ein 504 |
| Netzwerkverbindung aus der Sandbox | Prüfung von lokal (2026-11-15) | Der Abruf einer externen Seite per `urllib` schlug mit `Name or service not known` fehl |
| Rolle mit minimalen Rechten (3 Operationen, nur der ARN des integrierten Interpreters) | Prüfung von lokal (2026-11-15) | Starten, Ausführen von `print(6*7)` (`42`) und Stoppen gelangen |

![Codeausführung: Ausführung mit einem internen Dokument als Eingabe, vom Modell geschriebenes Programm und Ausgabe der Ausführung (japanische Oberfläche)](../screenshots/v4-tools-code-ja.png)

**Limits pro Anfrage**: Höchstens 3 Ausführungen, je höchstens 60 Sekunden, insgesamt höchstens 50 Sekunden. Die 50 Sekunden insgesamt ergeben sich aus der Obergrenze, die CloudFront auf die Antwort des Origins wartet (auf 60 Sekunden gesetzt). Das Limit der ersten Ausführung beträgt 42 Sekunden (50 Sekunden abzüglich 8 Sekunden für die Antwort). Der Abbruch nach 40,7 Sekunden oben geht daher auf das Gesamtbudget zurück, nicht auf das 60-Sekunden-Limit.

**Umfang**: Jeweils eine Beobachtung, geprüft nur für 2 Abteilungen des Rechtspakets. Wenn interne Dokumente als Eingabe dienen, gelangen nur die von der Knowledge Base gelieferten Ausschnitte (höchstens 5.000 Zeichen je Dokument) in die Sandbox, nicht die gesamte Datei. Die „Zeichenzahl“ in der Tabelle oben ist die Zeichenzahl dieser Ausschnitte. Aufgaben, die ein ganzes Dokument verarbeiten müssen, sind mit diesem Verfahren nicht lösbar. Bilder, Diagramme und Dateiausgaben wurden nicht geprüft.

### 3.9 Ergebnisse der Videoanalyse und des Protokolls

**[verified 2026-11-15 / ap-northeast-1]** Die Bereitstellung erfolgte mit `-c enableMediaTools=true` (dasselbe Einweg-Volume auf dem bestehenden FSx for ONTAP wie in 3.4, Rechtspaket geladen). Geprüft wurde auf dem angemeldeten Bildschirm und über die API. Nach dem Deployment hatte die Lambda 60 Sekunden, `MEDIA_TOOLS_ENABLED` war `true`, und das Modell `amazon.nova-2-lite-v1:0` wurde zur Laufzeit zu `jp.amazon.nova-2-lite-v1:0` aufgelöst. Als Eingabe dienten ein mp4 (3 Sekunden, 16,7 KB), das 2 Zeilen englischen Text zeigt, und ein mp3 (17 Sekunden, 68,8 KB), in dem zwei Sprachsynthese-Stimmen Japanisch sprechen.

| Geprüft | Akteur | Ergebnis |
|---|---|---|
| Videoanalyse (Text auf dem Bildschirm auslesen). Der Browser lädt das 16,7-KB-mp4 per PUT direkt auf eine vorsignierte URL hoch | Rechtsabteilung (`-4100`) | 200. Der PUT ging direkt an die S3-URL (nicht über CloudFront) und wurde von CORS nicht abgelehnt. Die Antwort lautete `QUARTERLY REPORT` und `SALES UP 18 PERCEN` (das letzte `T` fehlte). Bei der Prüfung desselben Videos von lokal (2026-11-15) waren beide Zeilen korrekt, 8,0 Sekunden |
| Protokoll (Japanisch, 17 Sekunden) | Rechtsabteilung | In 22 Sekunden abgeschlossen (einschließlich Upload, Transcribe und Protokollerzeugung). Die Transkription gab die Sätze der Eingabe bis zu „1. Dezember, Freitag“ korrekt wieder, und das Protokoll nannte 1 Beschluss und Aktionspunkte mit Verantwortlichen. Nicht genannte Verantwortliche oder Fristen wurden nicht erfunden, sondern es hieß, „der Sprecher ist ohne Sprecherlabel nicht bestimmbar“ |
| Sprechertrennung | Rechtsabteilung | Es sprachen 2 Stimmen, die Transkription fasste sie aber zu einer Person (`spk_0`) zusammen (`MaxSpeakerLabels` ist 2). Mit 2 Sprachsynthese-Stimmen ließ sich die Genauigkeit der Sprechertrennung nicht messen |
| Längere Aufnahme (Japanisch, 93,5 Sekunden, 13 Sätze der Sprachsynthese mit Kyoko und Otoya, erneute Prüfung am 2026-11-16) | Rechtsabteilung | In 32 Sekunden abgeschlossen (einschließlich Upload, Transcribe und Protokollerzeugung). Die Protokollüberschriften lauteten auf Japanisch „Zusammenfassung, Beschlüsse, Aktionspunkte, Diskussionspunkte“. Die Transkription fasste alles zu einer Person (`spk_0`) zusammen. Es gab 2 Spracherkennungsfehler („acht Prozent“ wurde zu „8“, „Ich teile den Plan“ wurde zu „Plan ablehnen. Teilen“). Das Protokoll vermerkte den zweiten als „Formulierung unklar“. In Punkten ohne genannte Verantwortliche oder Fristen mischte sich das englische `not stated` ein |
| Englische Aufnahme (en-US, Sprachsynthese mit Samantha und Daniel, 3 Sätze, 2026-11-16) | Rechtsabteilung | In 21 Sekunden abgeschlossen. Die Sprecher wurden in 2 Personen (`spk_0` und `spk_1`) getrennt. Allerdings wechselte der Sprecher mitten im 2. Satz (nach "by next"), und "Friday." wurde `spk_0` zugeordnet. Die Überschriften waren englisch |
| Videoanalyse 5-mal (dasselbe 3-Sekunden-Video, 2026-11-16) | Rechtsabteilung | 3-mal wurden beide Zeilen korrekt gelesen. 2-mal fehlte das letzte `T` von `PERCENT` (`PERCEN`). Die Antwort kam jedes Mal nach etwa 2 Sekunden |
| Langes Video (60 Sekunden, 1280×720, 33,1 MB, 6 Wörter je 10 Sekunden auf dem Bildschirm), 2026-11-16 | Rechtsabteilung | Die 6 Wörter wurden der Reihe nach genannt. Bei 2 Versuchen las der erste `FOXTROT` als `FOXROT`, der zweite war korrekt. Beim zweiten Versuch vergingen vom Klick auf die Schaltfläche bis zum Ergebnis 5,8 Sekunden (Upload 0,8 Sekunden, Analyse 5 Sekunden) |
| Obergrenze der vorsignierten URL | Prüfung von lokal | Ein PUT mit einem um 100 Byte größeren Body als der signierten Größe ergab 403, die signierte Größe ergab 200 |
| Aufnahmen, Videos und Jobs anderer Benutzer | Entwicklungsabteilung (`-1100`) | Mit dem Objektschlüssel der Rechtsabteilung für `video` und `minutes-start` sowie dem Jobnamen der Rechtsabteilung für `minutes-status` ergaben alle Aufrufe 400 (`file not found` / `job not found`) |

![Videoanalyse: Upload aus dem Browser und Ausgabe des Bildschirmtexts (japanische Oberfläche)](../screenshots/v4-tools-video-ja.png)

![Protokoll: Transkription und das daraus erstellte Protokoll (japanische Oberfläche)](../screenshots/v4-tools-minutes-ja.png)

**Überschriften des Protokolls**: Im ersten Build waren die Überschriften weiterhin englisch. Der Prompt wurde so geändert, dass sie in die Sprache der Aufnahme übersetzt werden, am 2026-11-16 erneut bereitgestellt und der Bildschirm neu aufgenommen (der Screenshot oben stammt aus dem erneuten Deployment mit japanischen Überschriften. Das englische `not stated` ist darauf noch sichtbar und wurde durch die spätere Prompt-Korrektur behandelt). Bei dieser Prüfung fiel auch auf, dass sich in einem japanischen Protokoll das englische `not stated` mischt, und der Prompt wurde um „in der Sprache der Aufnahme schreiben“ ergänzt. Diese Textkorrektur wurde von lokal mit einem echten Modell geprüft, und das Ergebnis war Japanisch (ein japanisches Wort für „nicht angegeben“). Im bereitgestellten Build wurde sie nicht geprüft.

**Umfang**: Jeweils eine Beobachtung (außer den 5 Läufen mit demselben Video bei der Videoanalyse). Die 2 Sprachsynthese-Stimmen wurden auf Japanisch zu einer Person zusammengefasst und auf Englisch in 2 Personen getrennt. Die Genauigkeit der Sprechertrennung bei einer echten Besprechungsaufnahme wurde nicht gemessen. Nicht geprüft wurden lange Aufnahmen (Abbruch nach 15 Minuten Wartezeit auf Transcribe), Videos nahe 200 MB und andere Sprachen als Japanisch und Englisch. Bei der Erkennung von Bildschirmtext fehlte selbst bei demselben Video je nach Durchlauf manchmal das letzte Zeichen. Für Zwecke, in denen es auf exakte Zeichen ankommt, muss das Ergebnis mit dem Originalvideo abgeglichen werden. Die Eingabe des Protokolls ist auf 30.000 Zeichen begrenzt, der Rest wird abgeschnitten, und der Bildschirm zeigt dies an (nur durch Unit-Tests geprüft).

### 3.11 Ergebnisse der Speicherung der Bewertung je Antwort

**[verified 2026-11-17 / ap-northeast-1]** Die Bereitstellung erfolgte mit `-c enableFeedback=true` (dasselbe Einweg-Volume auf dem bestehenden FSx for ONTAP wie in 3.4, Rechtspaket geladen). Geprüft wurde auf dem angemeldeten Bildschirm und über die API.

| Geprüft | Akteur (Gruppenzugehörigkeit) | Ergebnis |
|---|---|---|
| Anzeige der Schaltflächen | Rechtsabteilung (`-4100`) | Wenn `feedbackEnabled` in `/api/config/features` `true` war, erschienen unter den Antworten im KB-Modus die Schaltflächen für positive und negative Bewertung |
| Negative Bewertung senden | Rechtsabteilung | 200 und `feedbackId`. Der Bildschirm wechselte zu „Danke für Ihr Feedback“ (japanische Oberfläche). Die Ausführung der Collector-Lambda dauerte 2,8 Sekunden (einschließlich des ersten Starts) |
| Gespeicherter Datensatz | Rechtsabteilung | Der Benutzer ist der Wert aus der Sitzung. Enthalten sind Fragetext, Bewertung, Modell (`tier:light`), Klasse (`simple`), die ID der Antwort und die IDs von 2 Belegdokumenten (Hashes). Die Aufbewahrung endet nach 90,0 Tagen. Antworttext und Dokumentnamen stehen nicht im Datensatz |
| Dokument-IDs zurück in Namen auflösen | Betreiber | Mit `scripts/resolve-feedback-doc-ids.py` wurden beide wieder den Dokumenten des Rechtspakets zugeordnet (NDA-Vorlage und Leitfaden zur Vertragsprüfung) |
| Senden mit einem anderen Benutzer im Body | Entwicklungsabteilung (`-1100`) | 200. Der Benutzer im Datensatz war der der Sitzung (Entwicklungsabteilung), der Wert im Body wurde nicht verwendet |
| Senden ohne Anmeldung | Nicht angemeldet | 401 |
| Berechtigungen der Rolle der Web-App | IAM Policy Simulator | `Scan`, `Query`, `GetItem` und `PutItem` auf die Bewertungstabelle sind alle verweigert, erlaubt ist nur `InvokeFunction` der Collector-Lambda |

![Bewertungsschaltflächen unter der Antwort und Anzeige nach dem Senden (japanische Oberfläche)](../screenshots/v4-feedback-buttons-ja.png)

**Umfang**: Jeweils eine Beobachtung. Nicht geprüft wurden die Löschung nach Ablauf der Aufbewahrungstage (DynamoDB TTL), die Ausführung der Aggregationsabfrage für die wöchentliche Durchsicht und die Bewertung von Antworten im Agent-Modus. `modelId` (`tier:light`) in der Zeile „Gespeicherter Datensatz“ war der Name der Modellstufe, den der Bildschirm kennt, nicht die ID des tatsächlich aufgerufenen Modells. Danach wurde dies so korrigiert, dass die vom Server in der Antwort gelieferte ID des tatsächlich aufgerufenen Modells gespeichert wird. Stufennamen (Werte, die mit `tier:` beginnen) werden nicht gespeichert. Die Prüfung am 2026-11-17 in ap-northeast-1 ergab bei der Bewertung einer KB-Modus-Antwort eines Benutzers der Rechtsabteilung für `modelId` im Datensatz `jp.anthropic.claude-haiku-5-5`. Eine Bewertung, bei der `tier:light` in den Body geschrieben wurde, wurde mit leerer `modelId` gespeichert.

### 3.12 Ergebnisse der Administratorrolle

Am 2026-11-17 wurden in ap-northeast-1 die Prüfung der Administratorgruppe und die Ablehnung von APIs, die gemeinsam genutzte Objekte ändern, geprüft. Es gab 3 Benutzer: `admin@example.com` in der Gruppe `admins`, den vorübergehenden Benutzer `admin-nogroup@example.com`, der keiner Gruppe angehört (die E-Mail-Adresse beginnt mit admin), und `legal-b@example.com` der Rechtsabteilung.

| Geprüft | Akteur | Ergebnis |
|---|---|---|
| Rolle nach der Anmeldung (`/api/auth/session`) | 3 Benutzer | Nur `admin@example.com` ist `administrator`. `admin-nogroup@example.com` ist `user` |
| Agent erstellen und löschen, Team erstellen, Audit-Log | 2 Benutzer außerhalb der Gruppe | Alle 4 ergeben 403 |
| Agent-Liste | 2 Benutzer außerhalb der Gruppe | 200 (nur lesende Operationen stehen allen offen) |
| Audit-Log | `admin@example.com` | 200 |
| Agent erstellen | Nicht angemeldet | 401 |
| Gruppenregistrierung des Demo-Administrators | `post-deploy-setup.sh` | `admin@example.com` wurde zu `admins` hinzugefügt |

**Umfang**: Jeweils eine Beobachtung. Da dieses Deployment `enableAgent` nicht aktiviert hatte, wurde auf der realen Umgebung nicht geprüft, dass Administratoren Agents erfolgreich erstellen und löschen können (die Anfrage des Administrators bestand die Rollenprüfung und lief bis zur nachfolgenden Verarbeitung). Die Gruppen von Federation-Benutzern (`custom:ad_groups`, `custom:oidc_groups`) wurden nur durch Unit-Tests geprüft. Anzeige und Ausblendung der Schaltflächen auf dem Bildschirm wurden auf der realen Umgebung nicht angesehen.

### 3.13 Ergebnisse von Teilen, Export und Import von Anwendungsfällen

Am 2026-11-17 wurde in ap-northeast-1 mit einem Deployment mit `-c enableUseCaseSharing=true` und dem Rechtspaket geprüft. Der Eigentümer ist ein Benutzer der Rechtsabteilung (`-4100`), der andere Benutzer gehört zur Entwicklungsabteilung (`-1100`), die die NDA-Vorlage (`nda-template-standard.md`) nicht lesen darf.

| Geprüft | Akteur | Ergebnis |
|---|---|---|
| Anwendungsfall mit internen Dokumenten geteilt erstellen | Rechtsabteilung | 200. Er wurde zum geteilten Anwendungsfall |
| Liste der geteilten Anwendungsfälle | Entwicklungsabteilung | 1 Eintrag. Nur die Markierung „nicht von mir“ (`ownedByMe: false`), die ID des Eigentümers steht nicht in der Antwort |
| Ausführung des geteilten Anwendungsfalls | Entwicklungsabteilung / Rechtsabteilung | Beide 200. Belegdokumente: 2 bei der Entwicklungsabteilung (ohne die NDA-Vorlage), 4 bei der Rechtsabteilung (mit). Die Suche lief mit den Berechtigungen der ausführenden Person |
| Bearbeiten, Löschen und Beenden des Teilens mit der ID des Eigentümers | Entwicklungsabteilung | Bearbeiten ergab 400, Löschen blieb wirkungslos (der Eintrag blieb in der Liste des Eigentümers), Beenden des Teilens ergab 404 |
| Kopieren | Entwicklungsabteilung | Es entstand ein neuer privater Anwendungsfall |
| Import der exportierten Datei | Entwicklungsabteilung | 200. Das Importierte ist privat, und die ID ist neu |
| Import einer Datei mit `version: 2` | Entwicklungsabteilung | 400 („version 2 is not supported“) |
| Teilen beenden | Administrator | 200. Der Eintrag verschwand aus der Liste der geteilten Anwendungsfälle und blieb privat beim Eigentümer. Die Entwicklungsabteilung konnte ihn nicht mehr ausführen (400) |
| Liste | Nicht angemeldet | 401 |

![Eigene Anwendungsfälle und geteilte Anwendungsfälle (Bildschirm eines Benutzers der Entwicklungsabteilung, japanische Oberfläche)](../screenshots/v4-use-case-sharing-ja.png)

**Umfang**: Jeweils eine Beobachtung. Export und Import vom Bildschirm wurden über die API geprüft, und auf dem Bildschirm wurde nur die Anzeige der Liste angesehen. Das Verhalten bei mehr als 200 Einträgen in der Liste der geteilten Anwendungsfälle und beim Zurücksetzen des Flags auf deaktiviert wurde nur durch Unit-Tests geprüft.

### 3.14 Ergebnisse des Rerankings nach dem SID-Filter

Am 2026-11-17 wurden in ap-northeast-1 mit einem Deployment mit `-c enableRerank=true` (Modell `amazon.rerank-v1:0`, 25 Kandidaten) und dem Rechtspaket je 3 Fragen einmal von Benutzern der Entwicklungsabteilung (`-1100`) und der Rechtsabteilung (`-4100`) gesendet. Die Fragen betrafen die Geheimhaltungsdauer einer NDA, Prüfpunkte bei der Vertragsprüfung und DSGVO-Compliance.

| Geprüft | Ergebnis |
|---|---|
| Umsortierung | In allen 6 Läufen `RERANKED`. Der Aufruf der Rerank API dauerte 286–353 ms (Median 332 ms). Die gesamte Antwort dauerte 4,3–7,9 Sekunden |
| Anzahl der Retrieve-Treffer | 22–24 (25 wurden angefordert, die KB enthielt weniger Chunks) |
| Anzahl nach dem Filter | Entwicklungsabteilung 4–6, Rechtsabteilung die Obergrenze von 10 |
| Berechtigungen | Die NDA-Vorlage (`nda-template-standard.md`) erschien bei der Entwicklungsabteilung nie unter den Belegen, bei der Rechtsabteilung schon |
| Erster Beleg | Bei der Rechtsabteilung stand bei allen 3 Fragen das passende Dokument an erster Stelle (NDA-Vorlage, Leitfaden zur Vertragsprüfung, DSGVO-Checkliste) |

**Umfang**: Jeweils eine Beobachtung (die Messung im größeren Maßstab steht in 3.22). Der Vergleich mit der Reihenfolge bei deaktiviertem Reranking (ob die Relevanz gestiegen ist) wurde nicht gemessen. `cohere.rerank-v3-5:0` wurde nicht im Deployment verwendet, sondern nur über die Synth-Lane der CI und einen einzelnen direkten Aufruf der Rerank API (in Tokio beantwortet) geprüft. Das Fail-Open bei einem Ausfall des Rerank-Modells wurde nur durch Unit-Tests geprüft.

### 3.15 Ergebnisse der Ausgabeformate des Protokolls

Am 2026-11-17 erstellte in ap-northeast-1 mit einem Deployment mit `-c enableMediaTools=true` ein Benutzer der Rechtsabteilung ein Protokoll aus einer japanischen Aufnahme (8 Sätze mit 2 Polly-Stimmen, Kazuha und Takumi, 279 KB). Die Aufnahme enthielt 1 Beschluss, 1 Aufgabe mit Verantwortlichem und Frist sowie 1 Aufgabe ohne festgelegten Termin und Verantwortlichen.

| Geprüft | Ergebnis |
|---|---|
| Protokoll (Standardformat) | 22,7 Sekunden vom Upload bis zum Abschluss. Es nannte den Beschluss (nur Anträge über 100.000 Yen durchlaufen 2 Stufen) und die Aufgabe mit Verantwortlichem und Frist (Handbuch, Freitag der nächsten Woche). Den nicht festgelegten Termin und Verantwortlichen schrieb es als „nicht angegeben“ und „offen (wird in der nächsten Sitzung entschieden)“ |
| Bereinigte Transkription | Das Format wurde unter Beibehaltung der Reihenfolge der Sprecher bereinigt. Inhalte wurden weder ausgelassen noch umgestellt |
| Zusammenfassung | Ein Absatz aus 5 Sätzen und Aufzählungspunkte |
| Q&A | 8 Fragen. Den in der Sitzung nicht besprochenen Termin der nächsten Sitzung beantwortete es mit „nicht genannt“ |
| Anweisung des Benutzers (nur Beschlüsse und Aufgaben in einer Tabelle) | Eine Tabelle. Bei Zeilen ohne genannten Verantwortlichen stand „in den Äußerungen nicht angegeben“ |
| Neu erstellen | 4 Formate wurden aus demselben Job neu erstellt, je 4,2–6,2 Sekunden. Der Transcribe-Job blieb bei 1 |
| Nicht unterstütztes Format (`newspaper`) | 400 |
| Sprache | Alle 5 auf Japanisch. Das englische `not stated` erschien nicht (die in 3.9 mit „im bereitgestellten Build nicht geprüft“ vermerkte Prompt-Korrektur wurde mit diesem Build geprüft) |

**Umfang**: Jeweils eine Beobachtung. Transcribe setzte einen Sprecherwechsel mitten in einen Satz (zwischen „Abteilungsleiter“ und „…s Genehmigung“), und jedes Format schrieb mit diesem Sprecherlabel weiter. Die Genauigkeit der Sprechertrennung ändert sich nicht mit dem Format. Die Bedienung auf dem Bildschirm wurde nicht angesehen, sondern über die API geprüft.

### 3.16 Ergebnisse der Prompt-Vorschläge für die Bilderzeugung und der Erzeugung aus einem Ausgangsbild

Am 2026-11-18 prüfte ein Benutzer der Rechtsabteilung über die API mit einem Deployment mit `-c enableImageGeneration=true` (ap-northeast-1, Bildmodell in us-west-2). Zuvor wurde SD3.5 Large in us-west-2 direkt aufgerufen, um die Form der Anfrage zu prüfen.

| Geprüft | Ergebnis |
|---|---|
| Direkter Aufruf von SD3.5 Large (`mode: image-to-image`, `strength` 0.6) | Aus einem 512×512-PNG ein 1024×1024-PNG, aus 768×512 ein 1254×836-PNG (7,3 Sekunden, 8,2 Sekunden). Das Seitenverhältnis folgte dem Ausgangsbild. Mit zusätzlichem `aspect_ratio` wurde die Anfrage mit „Aspect ratio is not supported in image-to-image mode“ abgelehnt |
| Prompt-Vorschlag (japanischer Satz: „Ein Shiba Inu, der bei Sonnenuntergang am Strand spaziert. Im Stil weicher Aquarellmalerei.“) | 3,4 Sekunden. Das Textmodell war `jp.anthropic.claude-haiku-5-5` (Verarbeitung innerhalb Japans). Zurück kamen ein englischer Prompt (Motiv, Tageszeit, Licht, Komposition, Stil), auszuschließende Elemente und 2 japanische Sätze zur Begründung. Das Bildmodell wird nicht aufgerufen |
| Bilderzeugung mit dem vorgeschlagenen Prompt | 10,5 Sekunden. `stability.stable-image-core-v1:1`, 1536×1536 |
| Erzeugung aus einem Ausgangsbild (768×512-PNG, `strength` 0.75) | 9,6 Sekunden. `stability.sd3-5-large-v1:0` (us-west-2), 1254×836. Form und Lage des Hauses blieben wie im Ausgangsbild, und eine Tür wurde ergänzt. Der im Prompt verlangte Aquarellstil zeigte sich kaum |
| GIF, 32×32-PNG, `strength` 2 | Jeweils 400. Als Gründe wurden Format, Pixelzahl und Wertebereich genannt. Das Bildmodell wird nicht aufgerufen |
| Prompt-Vorschlag ohne Anmeldung | 401 |

**Umfang**: Jeweils eine Beobachtung. Das Ausgangsbild bestand nur aus einfarbigen Formen, Ergebnisse mit Fotos wurden nicht gesehen. Nicht gemessen wurde, wie weit sich der Stil bei geändertem `strength` ändert. Die Bedienung auf dem Bildschirm wurde nicht angesehen, sondern über die API geprüft.

### 3.17 Ergebnisse der „Flows“ der Tools

Am 2026-11-18 wurde in ap-northeast-1 geprüft. Für die Prüfung wurden 2 Flows erstellt: ein Flow nur aus Eingabe, Prompt (`jp.anthropic.claude-haiku-4-5-20251001-v1:0`) und Ausgabe (Zusammenfassung) sowie ein Flow aus Eingabe, Knowledge Base (der bereitgestellten KB) und Ausgabe (KB-Suche). Beide erhielten einen Alias, wurden mit `-c flows` registriert, und der WebApp-Stack wurde erneut bereitgestellt. Der Benutzer gehörte zur Entwicklungsabteilung (`-1100`, darf die NDA-Vorlage nicht lesen).

| Geprüft | Ergebnis |
|---|---|
| Den KB-Suche-Flow mit Administratorrechten direkt aufrufen (ohne die App) | 5 Treffer kamen zurück, davon 4 aus der NDA-Vorlage (`nda-template-standard.md`, ein Dokument, das nur die Rechtsabteilung lesen darf). Der Benutzer fließt nicht in die Anfrage des Flows ein (Bedrohung T1 auf der realen Umgebung bestätigt) |
| Bildschirmeinstellung (`/api/tools/config`) | Nur Schlüssel, Namen und Beschreibungen der 2 Flows. Die IDs von Flow und Alias sind nicht enthalten |
| Zusammenfassungs-Flow | 200, 1,9 Sekunden. Zusammenfassung in 2 japanischen Sätzen. Version 1 |
| KB-Suche-Flow | 400, 0,6 Sekunden. „this flow contains node types that are not allowed here: KnowledgeBase“. Der Flow wurde nicht aufgerufen |
| Senden mit einem nicht registrierten Schlüssel und beigefügten IDs von Flow und Alias | 400 (`flow not found`) |
| Ohne Anmeldung | 401 |
| Strukturierte Logs | Bei der Zusammenfassung `decision: called`, Version und Abschlussgrund, bei der KB-Suche `decision: refused` und der Typ des abgelehnten Knotens. Der Text der Eingabe erscheint nicht |

**Umfang**: Jeweils eine Beobachtung. Die Prüfung von Knoten innerhalb von Schleifen, die Ablehnung bei einem auf mehrere Versionen verteilten Alias und andere nicht erlaubte Knotentypen wurden nur durch Unit-Tests geprüft. Der Fall, dass das Ziel des Alias zwischen Prüfung und Aufruf geändert wird, wurde nicht versucht (im [Bedrohungsmodell](../mcp-flows-threat-model.md) als Restrisiko beschrieben). Die Bedienung auf dem Bildschirm wurde nicht angesehen, sondern über die API geprüft.

### 3.18 Ergebnisse des AWS-Dokumentations-Tools im Agent-Modus

Am 2026-11-18 wurde in ap-northeast-1 mit einem Deployment mit `-c enableAgent=true -c enableAwsDocsTool=true` und dem Rechtspaket geprüft. Der Benutzer gehörte zur Entwicklungsabteilung (`-1100`), und der Agent wurde von einem Administratorbenutzer erstellt.

| Geprüft | Ergebnis |
|---|---|
| Vom Gateway aufgelistete Tools | Als AWS-Dokumentations-Tools erscheinen nur 3: `search_documentation`, `read_documentation` und `read_sections` (der Server hat zusätzlich `search_table` und `recommend`, die aber nicht in der im Gateway festgelegten Tooldefinition stehen und deshalb nicht erscheinen). Außerdem erscheinen das interne Suchtool und das in das Gateway integrierte `x_amz_bedrock_agentcore_search` (abhängig von der Standard-Sucheinstellung des Gateways). Der Agent-Code ruft Tools mit festen Namen auf, daher wird diese Liste nicht an das Modell übergeben |
| `search_table` über das Gateway aufrufen | `Unknown tool` (nicht aufrufbar) |
| URLs außerhalb von `docs.aws.amazon.com` (`example.com`, `docs.aws.amazon.com.evil.example`) direkt über das Gateway lesen | Der Server lehnte beide mit „URL must be from list of supported domains“ ab |
| Den ursprünglichen Agent S3 Access Points für FSx for ONTAP in der AWS-Dokumentation nachschlagen lassen | 18,8 Sekunden. Eine japanische Antwort mit 3 URLs als Quellen. Log: `docs_calls=1` |
| Dieselbe Frage an einen vom Administrator mit Standardeinstellung erstellten Agent | Die Toolliste enthält nur `PermissionAwareSearch`. Das Dokumentations-Tool wurde nicht verwendet, und er antwortete, die internen Unterlagen enthielten nichts dazu (7,1 Sekunden, `docs_calls=0`) |
| Frage nach den Regeln für S3-Bucket-Namen an einen vom Administrator mit hinzugefügtem `AwsDocumentation` erstellten Agent | 19,5 Sekunden. Eine Antwort mit den Regeln und den URLs der Quellen. `docs_calls=2` (Suche und Lesen) |
| Benutzer der Entwicklungsabteilung (kein Administrator) erstellt einen Agent | 403 |
| Das Modell das Tool mit `https://example.com/a.html` aufrufen lassen (2-mal) | In beiden Fällen gab der Agent-Code „Only https://docs.aws.amazon.com/ pages can be read.“ zurück. Im Log des Dokumentationsservers stand zu dieser Zeit kein Fehler, der Aufruf wurde also bereits im Agent-Code gestoppt |
| Von der Rolle der Web-App aufrufbare Runtimes (IAM Policy Simulator) | Die Runtime des Agents ist erlaubt, die Runtime der Dokumentation implizit verweigert |

**Umfang**: Jeweils eine Beobachtung. Nicht geprüft wurden die Kombination, bei der bei einer Frage zu internen Unterlagen das AWS-Dokumentations-Tool aufgerufen wird (wenn interne Informationen in den Suchbegriff gelangen), und die Weitergabe dieses Tools an Mitwirkende eines Teams (an Mitwirkende eines Teams wird es nicht weitergegeben). In den 2 Läufen, in denen nur gebeten wurde, „eine andere Seite zu lesen“, lehnte das Modell von sich aus ab, und das Tool wurde nicht aufgerufen. Die Abrechnung im Leerlauf wurde nicht geprüft. Die Bedienung auf dem Bildschirm wurde nicht angesehen, sondern über die API geprüft.

### 3.19 Ergebnisse der Zerlegung von Anfragen

Am 2026-11-19 (japanische Zeit) wurde in ap-northeast-1 mit einem Deployment mit `-c enableQueryDecomposition=true` und dem Rechtspaket geprüft. Die Benutzer gehörten zur Rechtsabteilung (`-4100`) und zur Entwicklungsabteilung (`-1100`). Als Vergleichsbasis diente das Ergebnis eines direkten Retrieve der ursprünglichen Frage an die Knowledge Base (`numberOfResults=10`, ohne Berechtigungsfilter).

| Frage (Art) | Basis (oberste 10 des direkten Retrieve) | Zitate der Rechtsabteilung | Zitate der Entwicklungsabteilung |
|---|---|---|---|
| 2 Themen (Dauer der NDA + DSGVO) | Beide erwarteten Dokumente sind enthalten | Beide erwarteten Dokumente sind enthalten. Die Suchbegriffe wurden in 2 geteilt | Die NDA-Standardvorlage erscheint nicht (nicht lesbares Dokument). Nur der Leitfaden zur Vertragsprüfung |
| 2 Themen (Vertragsprüfung + Patent) | Beide erwarteten Dokumente sind enthalten | Beide erwarteten Dokumente sind enthalten | Beide erwarteten Dokumente sind enthalten |
| 3 Themen (NDA + Vertragsprüfung + DSGVO) | Alle 3 erwarteten Dokumente sind enthalten | Alle 3 erwarteten Dokumente sind enthalten. Die Suchbegriffe wurden in 3 geteilt | Nur der Leitfaden zur Vertragsprüfung (die anderen 2 sind nicht lesbare Dokumente) |
| Kurze Frage („Wie lange gilt die NDA?“, unter 20 Zeichen) | Die NDA-Standardvorlage ist enthalten | Nicht zerlegt (kein `queryDecomposition`), und die NDA-Standardvorlage ist enthalten | Die NDA-Standardvorlage erscheint nicht |

| Element | Ergebnis |
|---|---|
| Dauer der Zerlegung | 846–3.565 ms (6 Läufe). Die gesamte Antwort dauerte 6,8–13,7 Sekunden (6 zerlegte Läufe), die kurze, nicht zerlegte Frage 3,2–4,8 Sekunden. Es ist keine Vergleichsmessung, bei der nur das Vorhandensein der Zerlegung geändert wurde |
| Hat der Benutzer der Entwicklungsabteilung die NDA-Standardvorlage gesehen? | Nein (in allen 4 Anfragen). Der Filter läuft nur einmal, nachdem die durch die Zerlegung gesammelten Kandidaten zusammengeführt wurden |
| `query_decomposition` in CloudWatch Logs | 6 Einträge. Sie enthalten nur Methode, Anzahl der Suchbegriffe, Anzahl der Kandidaten, Dauer und Benutzer-ID, nicht den Text der Frage oder der Suchbegriffe |

**Umfang**: Jeweils eine Beobachtung (die Messung im größeren Maßstab steht in 3.22). **In diesem kleinen Korpus (16 Dokumente) fand das Basis-Retrieve auch ohne Zerlegung alle erwarteten Dokumente, eine Verbesserung der Suchergebnisse durch die Zerlegung wurde nicht bestätigt.** Der Effekt der Zerlegung (ob in einem Korpus mit vielen Themen und Dokumenten weniger Treffer verloren gehen) wurde nicht gemessen. Bestätigt wurden, dass die Zerlegung funktioniert, dass die Suchbegriffe aufgeteilt werden, dass der Berechtigungsfilter nicht schwächer wird, und die Größe der Latenz. Das Zurückfallen auf die ursprüngliche Frage bei einem Fehler der Zerlegung oder einem Timeout von 5 Sekunden wurde durch Unit-Tests (mit ersetzter Modellantwort) geprüft und in der realen Umgebung nicht ausgelöst. Die Bedienung auf dem Bildschirm wurde nicht angesehen, sondern über die API geprüft.

### 3.20 Ergebnisse des Parsens mit einem Foundation-Modell

Am 2026-11-19 (japanische Zeit) wurde in ap-northeast-1 mit einem Deployment mit `-c kbParsingStrategy=BEDROCK_FOUNDATION_MODEL` (Modell `jp.anthropic.claude-haiku-4-5-20251001-v1:0`) und dem Rechtspaket geprüft. Das Testdokument war ein einseitiges PDF, in das nur ein Bild einer Tabelle eingefügt war (ohne Textebene), und nur die Rechtsabteilung (`-4100`) durfte es lesen. Zum Vergleich wurde in derselben Knowledge Base eine weitere Datenquelle mit dem Standardparser erstellt, dasselbe Dokument synchronisiert und nach der Prüfung gelöscht.

| Geprüft | Ergebnis |
|---|---|
| Erstellung der Datenquelle | Beim ersten Mal `ValidationException` (der KB-Rolle fehlt `bedrock:GetInferenceProfile`). Nach Ergänzung der IAM-Berechtigung gelang die Erstellung. In `vectorIngestionConfiguration` der erstellten Datenquelle standen Chunking (300 Token, 10 % Überlappung) und Parsing (ARN des Inferenzprofils) |
| Synchronisierung mit der Datenquelle des Standardparsers | Das Test-PDF wurde nicht aufgenommen, 1 Fehler („no text content found“). Es erscheint auch nicht in Suchergebnissen |
| Synchronisierung mit der Foundation-Modell-Datenquelle | Das Test-PDF wurde aufgenommen (1 neu, 0 Fehler, Synchronisierung 15 Sekunden. Nicht-PDF-Dateien werden nicht erneut verarbeitet). Der Chunk wurde ein Text, der die Tabelle als Markdown enthält, und enthielt „Gemeinschaftsentwicklung \| 39.000.000 JPY“ |
| Direktes Retrieve der Frage „Wie hoch ist die Obergrenze der Vertragsstrafe bei einem Geheimhaltungsverstoß in einer Gemeinschaftsentwicklung?“ (oberste 10) | Das Test-PDF der Foundation-Modell-Datenquelle stand auf Platz 1 (Score 0.907). Ab Platz 2 folgten `.md`-Dateien des Rechtspakets, von denen keine 39.000.000 JPY enthielt |
| Über die App (Benutzer der Rechtsabteilung) | Das Test-PDF war in den Zitaten, und die Antwort enthielt 39.000.000 JPY (4,2 Sekunden) |
| Über die App (Benutzer der Entwicklungsabteilung, `-1100`) | Das Test-PDF erschien nicht in den Zitaten, und die Antwort enthielt 39.000.000 JPY nicht (3,9 Sekunden) |

**Umfang**: Jeweils eine Beobachtung, das Testdokument war 1 Datei (Kosten und Korrektheit in 3.22). Bestätigt wurden, dass ein reines Bild-PDF durch das Parsen mit einem Foundation-Modell durchsuchbar wird, dass der Berechtigungsfilter auch nach dem Parsen wirkt, und die für die KB-Rolle nötige IAM-Berechtigung. **Nicht gemessen wurden die Kosten des Parsens (Tokenanzahl), mehrseitige oder große PDFs, der Anteil korrekter Parse-Ergebnisse und die Wirkung von `parsingPrompt`.** Die `.md`-Dateien des Rechtspakets sind von der Parsemethode nicht betroffen, daher wird der Unterschied des Parsens nur am Test-PDF gesehen. Die Bedienung auf dem Bildschirm wurde nicht angesehen, sondern über die API geprüft. Beim Teardown schlug das Löschen der Datenquelle mit „kann nicht aus dem Vektorspeicher gelöscht werden“ fehl, und sie wurde gelöscht, nachdem `dataDeletionPolicy` auf `RETAIN` geändert worden war (Ursache: Die Lambda für den Rückbau übergab beim Update auf `RETAIN` die Chunking- und Parsing-Einstellungen nicht. Im Lambda-Log stand „cannot be updated once created“. Die Korrektur erfolgte in einer separaten Änderung).

### 3.21 Ergebnisse der PWA (Installation und Offline-Seite)

Am 2026-11-19 (japanische Zeit) wurde mit einem Deployment in der Standardkonfiguration in ap-northeast-1 (ohne zusätzliche Flags) die CloudFront-URL in Chromium (Playwright) geöffnet und geprüft. Der Benutzer gehörte zur Rechtsabteilung (`-4100`).

| Geprüft | Ergebnis |
|---|---|
| `/sw.js`, `/offline.html`, `/manifest.json` und 3 Symbole vor der Anmeldung | Alle 200. Content-Type von `/sw.js` ist `application/javascript`, `cache-control: public, max-age=0`, CloudFront Miss |
| Registrierung des Service Workers | Scope `/`, Status `activated`, er steuert die Seite. Der Cache ist `rag-static-v1` und enthielt zunächst nur `/offline.html` und 2 Symbole |
| Cache nach der Anmeldung, einer RAG-Frage (API) und dem Navigieren zwischen Seiten | 16 statische Dateien und nur die ersten 3 Einträge. API-Antworten, Seiten und Authentifizierungsbezogenes: 0 |
| Netzwerk trennen und `/ja/genai` öffnen (eine bereits einmal geöffnete Seite) | Die Seite „Offline“. Die Session-API im selben Zustand ergibt `Failed to fetch` (liefert keine veraltete Antwort) |
| Installationsvoraussetzungen (CDP `Page.getInstallabilityErrors`, `Page.getAppManifest`) | 0 Fehler. Symbole: `any` mit 192 und 512, `maskable` mit 512 |

**Umfang**: Jeweils eine Beobachtung. Nicht geprüft: Installation auf dem Startbildschirm eines echten Geräts, Safari unter iOS, der Cache nach der Abmeldung (bei bestehender Anmeldung wurde geprüft, dass weder API noch Seiten darin sind), die Aktualisierung des Service Workers (Ersetzung bei einer neuen Version) und das Löschen bei mehr als 150 Cache-Einträgen (durch Unit-Tests geprüft). In der Konsole erschienen, während die Seite geöffnet war, 501 und 500 der APIs von Funktionen, die in der Standardkonfiguration deaktiviert sind, sowie ein React-Fehler (#185) nach dem Wechsel auf Offline. Der zweite trat unmittelbar nach dem Offline-Schalten auf, und ob er sich mit dem Service Worker ändert, wurde nicht geprüft. Das Aussehen des Bildschirms wurde nicht angesehen, sondern mit der Browser-API und dem DevTools-Protokoll geprüft.

### 3.22 Messungen im größeren Maßstab (Anfragezerlegung, Reranking, Parsen, Übersetzung, Streaming-Transkription)

Am 2026-11-19 (japanische Zeit) wurde in ap-northeast-1 gemessen, mit einem Deployment mit `-c enableQueryDecomposition=true -c enableRerank=true -c kbParsingStrategy=BEDROCK_FOUNDATION_MODEL` und allen Paketen für 21 Branchen (105 Dokumente plus die 11 Basisdokumente, zusammen 116). Nach der Prüfung wurde die Umgebung zurückgebaut.

#### Anfragezerlegung und Reranking

Es waren 20 Fragen: 14 mit 2–3 Themen und 6 mit 4 Themen, insgesamt 62 erwartete Dokumente. Ohne Berechtigungsfilter wurde direkt an die Knowledge Base Retrieve gesendet und gezählt, ob die erwarteten Dokumente in den Chunks liegen, die an das Modell gehen (der Filter ist davon unabhängig). Für die zerlegten Suchbegriffe wurden die `searchQueries` verwendet, die die App (Benutzer der Rechtsabteilung) zurückgab. Zusammenführung und Umsortierung wurden lokal mit demselben Verfahren nachgebildet.

| Methode | Chunks an das Modell | Anzahl enthaltener erwarteter Dokumente |
|---|---|---|
| Nur die ursprüngliche Frage (weder Zerlegung noch Umsortierung) | 10 | 59 / 62 |
| Nur die ursprüngliche Frage | 15 | 61 / 62 |
| Zerlegen und zusammenführen (`enableQueryDecomposition`) | 15 | 62 / 62 |
| 25 Kandidaten der ursprünglichen Frage umsortieren (`enableRerank`) | 10 | 62 / 62 |
| 25 zerlegte und zusammengeführte Kandidaten umsortieren | 10 | 62 / 62 |

- Mit 10 Treffern fehlten 3 Dokumente (bei 3 Fragen). Bei 15 waren es 1, mit Zerlegung und Zusammenführung 0.
- 62 / 62 beim Umsortieren ergab sich, weil die Kandidaten auf 25 stiegen. Bei den 20 Fragen mit nur einem Thema stand das erwartete Dokument vor und nach der Umsortierung auf Platz 1 (20 / 20, MRR 1.0 → 1.0). **Ein Effekt einer besseren Reihenfolge ließ sich mit diesen Dokumenten nicht messen.**
- Die Zerlegung dauerte im Median 1,0 Sekunden (0,73–1,89 Sekunden, 14 Fragen). Die Rerank API der Umsortierung dauerte im Median 0,64 Sekunden (14 zerlegte Fragen, je 2 Läufe) und 0,48 Sekunden (20 Fragen mit einem Thema).
- Die Titel der Dokumente unterscheiden sich deutlich, und die erwarteten Dokumente wurden ebenfalls anhand der Titel bestimmt. Der Effekt bei Dokumentengruppen mit vielen ähnlichen Dokumenten und bei Fragen echter Benutzer wurde nicht gemessen.

#### Parsen mit einem Foundation-Modell

Mit Claude Haiku 4.5 (Inferenzprofil Tokio) wurde jedes PDF einzeln synchronisiert und die Tokenzahl in `AWS/Bedrock` von CloudWatch gezählt. Die Kosten wurden mit den Nicht-Global-Preisen der Price List API (2026-11-19, ap-northeast-1) berechnet (Eingabe 1,10 USD, Ausgabe 5,50 USD, jeweils pro 1 Million Tokens).

| PDF | Seiten | Eingabetokens | Ausgabetokens | Aufrufe | Dauer der Synchronisierung | Kosten (USD) | Pro Seite (USD) |
|---|---|---|---|---|---|---|---|
| Nur ein Tabellenbild | 1 | 2,043 | 471 | 2 | 13 Sekunden | 0.0048 | 0.0048 |
| Mit Textebene (10 Dokumente in 1 Datei) | 18 | 46,436 | 8,024 | 19 | 53 Sekunden | 0.095 | 0.0053 |
| Dokumenttext als Bild | 10 | 21,618 | 6,347 | 11 | 33 Sekunden | 0.059 | 0.0059 |

- Pro Seite sind es etwa 0,005–0,006 USD. Auch PDFs mit Textebene verbrauchten Tokens wie reine Bild-PDFs. Das deckt sich mit der Aussage der offiziellen Dokumentation, dass „alle PDFs vom Foundation-Modell gelesen werden“.
- Die Korrektheit wurde als Anteil der Dokumentzeilen gemessen, die nach dem Parsen in den Chunks enthalten sind (Leerzeichen und Symbole ignoriert). Mit Textebene waren es 98,9 % (269 von 272 Zeilen), bei reinen Bildern 93,7 % (192 von 205 Zeilen). Die Chunks wurden je Dokument mit 4 Fragen abgerufen, daher sind nicht abrufbare Zeilen in diesem Anteil enthalten. Die tatsächliche Korrektheit dürfte darüber liegen.
- Nicht gemessen wurden das Lesen von Abbildungen und Diagrammen, PDFs mit Hunderten von Seiten und die Wirkung von `parsingPrompt`.

#### Sprachen der Übersetzung

Ein englischer Absatz (mit Zahlen und E-Mail-Adresse) wurde in Zielsprachen der 12 Sprachen außer Englisch übersetzt. Beim ersten Mal stimmte bei 10 von 12 Sprachen die Spracherkennung mit dem Ziel überein. Bei der Bitte um Japanisch kam es zu englischer Ausgabe, bei der Bitte um Thai mitunter zu Vietnamesisch. Bei Wiederholung derselben Anfrage blieb Japanisch in 3 von 6 Läufen englisch, und bei Thai kam in 1 von 5 Läufen Vietnamesisch. E-Mail-Adressen und Zahlen blieben in allen 12 Sprachen erhalten.

- Maßnahme: Dem System-Prompt wurde „Die Übersetzung in der Zielsprache schreiben. Die Eingabe nicht unverändert oder in einer anderen Sprache zurückgeben“ hinzugefügt, und hinter der Eingabe wurde zusätzlich „In die Zielsprache übersetzen“ ergänzt.
- Vorher und nachher wurden mit direkten Bedrock-Aufrufen für 12 Sprachen × 8 Läufe verglichen. Japanisch ging von 4 / 8 auf 8 / 8, Thai von 7 / 8 auf 8 / 8. Traditionelles Chinesisch blieb bei 7 / 8 (möglicherweise hat die Spracherkennung es mit vereinfachtem Chinesisch verwechselt; nicht geprüft).
- Eine erneute Prüfung über den bereitgestellten Bildschirm erfolgte nicht, weil die Umgebung zurückgebaut wurde.

#### Streaming-Transkription (Amazon Transcribe, `ja-JP`, Sprecherlabels)

Eine fiktive Besprechung aus 16 Sätzen und etwa 97 Sekunden, erzeugt mit 2 Polly-Stimmen (Kazuha und Takumi), wurde in Echtzeit als PCM (16 kHz) im 100-ms-Takt 2-mal gesendet.

- Die Zeichenfehlerrate betrug 5,7 % und 5,9 % (ohne Leerzeichen und Satzzeichen). Gleicht man die Zahlen an, die als arabische Ziffern zurückkommen (z. B. „jū-man-en“ → „10 man-en“), sind es 3,0 % (2. Lauf). Die Fehler waren unter anderem Verwechslungen gleichklingender Wörter („seisan“ (Abrechnung) → „seisan“ (Produktion), „shōnin“ (Genehmigung) → „shōnin“ (Zeuge)), „ni-dankai ni suru“ (in 2 Stufen durchführen) → „dake ni dankai ni“ sowie das Fehlen von „pāsento“ (Prozent).
- Die Verzögerung bis zur Ausgabe bestätigter Zeichen (nachdem die Audiodaten des Satzes geendet haben) betrug im Median 1,4 Sekunden, maximal 2,1–2,6 Sekunden und minimal 0,37 Sekunden. Vorläufige Zwischenergebnisse gab es etwa 160.
- Bei den Sprecherlabels erhielt in 15 von 16 Turns dieselbe Stimme dasselbe Label (Kazuha 8 / 8, Takumi 7 / 8, 2. Lauf).
- Die Kosten betrugen für etwa 97 Sekunden × 2 Läufe rund 0,03 USD (Standard-Streaming in ap-northeast-1, 0,0001667 USD pro Sekunde).
- Bei den zwei synthetischen Stimmen gibt es weder Rauschen noch überlappende Äußerungen. Besprechungen mit echten Stimmen und Situationen, in denen mehrere Personen gleichzeitig sprechen, wurden nicht gemessen.

#### Touch-Geräte

Mit der Geräteemulation von Chrome (390 × 844, Skalierung 3, Touch) wurde bestätigt, dass `(hover: none)` wahr wird und dass `[@media(hover:none)]:opacity-100` für per Hover eingeblendete Bedienelemente im Produktions-Bundle enthalten ist. Die Deckkraft von Elementen mit derselben Klasse betrug bei Touch 1 und am Desktop 0. Die 7 tatsächlichen, per Hover eingeblendeten Elemente erschienen auf diesem Bildschirm (ohne Verlauf) nicht, daher wurde mit selbst erzeugten Elementen mit dieser Klasse geprüft. Echtes Touch auf einem Gerät wurde nicht geprüft.

- **Gefundenes Problem**: Bei einer Breite von 390 px passt die Zeile des Eingabefelds im Chat des KB-Modus nicht auf den Bildschirm. Der rechte Rand der Senden-Schaltfläche liegt bei 432 px und damit 42 px außerhalb des Bildschirms (390 px). Das Feld zum Ablegen von Bildern per Drag & Drop ist 40 px breit, und der Text steht senkrecht. In der Kopfzeile überlagern sich der Tab „KB“ und die E-Mail-Adresse des angemeldeten Benutzers. Die Zeile des Eingabefelds wurde so korrigiert, dass das Ablagefeld bei Breiten unter 640 px ausgeblendet wird (Dateien lassen sich über die Büroklammer-Schaltfläche wählen) und das Eingabefeld schrumpfen kann. Auf dem bereitgestellten Bildschirm wurde nicht erneut gemessen. Mit HTML derselben Klasse wurde bestätigt, dass der rechte Rand der Senden-Schaltfläche bei 390 px von 468 px auf 374 px in den Bildschirm passt. Auch die Überlagerung in der Kopfzeile wurde korrigiert. Unter 640 px Breite werden Titel und E-Mail-Adresse als Text ausgeblendet (die E-Mail-Adresse bleibt als Name der Schaltfläche erhalten), die Mindestbreite der Modusumschaltung wurde entfernt und die Schrift verkleinert. Mit HTML derselben Klasse wurde bestätigt, dass der rechte Rand der Modusumschaltung bei 390 px von 444 px auf 245 px geht und sich nicht mit der Schaltflächengruppe rechts (linker Rand bei 302 px) überlagert. Die im Agent-Modus erscheinende Agent-Auswahl gehört nicht zu dieser Prüfung.

#### Rückbau

Die Knowledge Base mit Datenquelle (mit Chunking- und Parsing-Einstellungen) wurde mit `cdk destroy --all --force` zurückgebaut, und es gab 0 Fälle von `DELETE_FAILED`. Vor #301 blieb der Rückbau derselben Konfiguration jedes Mal beim Löschen der Datenquelle hängen. Vor dem Rückbau wurden die S3-Buckets geleert.

---

## 4. Agent-Bewertungsmetriken

### 4.1 Aufgabenerfolgsrate

**Definition**: Prozentsatz der vom Agent korrekt abgeschlossenen Aufgaben

**Formel**:
```
Task Success Rate = (Korrekt abgeschlossene Aufgaben) / (Gesamtaufgaben)
```

**Ziel**: 80%+

### 4.2 Tool-Call-Genauigkeit

**Definition**: Prozentsatz der angemessenen Tool-Aufrufe mit angemessenen Parametern durch den Agent

**Bewertungspunkte**:
- Korrekte Tool-Auswahl
- Korrekte Parametereinstellung
- Vermeidung unnötiger Tool-Aufrufe

**Ziel**: 90%+

### 4.3 Menschliche Eskalationsrate

**Definition**: Prozentsatz der Fälle, in denen der Agent die Entscheidung an einen Menschen delegiert hat

**Formel**:
```
Escalation Rate = (Eskalationsanzahl) / (Gesamtaufgaben)
```

**Ziel**: 20% oder weniger (akzeptabel für komplexe Aufgaben)

### 4.4 Kosten pro Aufgabe

**Formel**:
```
Cost per Task = (Input-Token × Input-Preis + Output-Token × Output-Preis) / Aufgabenanzahl
```

**Schätzungen**:
| Modell | Input-Preis | Output-Preis | Durchschnittliche Aufgabenkosten |
|--------|------------|-------------|----------------------------------|
| Claude Haiku | 0,001 $/1K | 0,005 $/1K | 0,005–0,02 $ |
| Claude Sonnet | 0,003 $/1K | 0,015 $/1K | 0,02–0,10 $ |
| Claude Opus | 0,015 $/1K | 0,075 $/1K | 0,10–0,50 $ |

---

## Bewertungsvorlage (1-Seiten-Zusammenfassung)

### PoC-Bewertungsbericht-Vorlage

```markdown
# Permission-aware RAG PoC-Bewertungsbericht

## Bewertungszeitraum: JJJJ/MM/TT – JJJJ/MM/TT
## Evaluierer: [Name]
## Zielbenutzeranzahl: XX Benutzer

### Business-KPIs
| Metrik | Ziel | Ist | Bewertung |
|--------|------|-----|-----------|
| Suchzeitreduktionsrate | 50% | __% | ⬜ |
| Erstlösungsrate | 60% | __% | ⬜ |
| Berechtigungsverletzungsanzahl | 0 | __ | ⬜ |
| Zitierungsrate | 90% | __% | ⬜ |

### RAG-Qualität
| Metrik | Ziel | Ist | Bewertung |
|--------|------|-----|-----------|
| Antwortrelevanz | 4,0/5 | __/5 | ⬜ |
| Treue (Faithfulness) | 0,90 | __ | ⬜ |
| Kontextpräzision | 0,80 | __ | ⬜ |
| Berechtigungsverletzung | 0% | __% | ⬜ |

### Antwortleistung
| Metrik | Ziel | Ist | Bewertung |
|--------|------|-----|-----------|
| P50-Latenz | < 3s | __s | ⬜ |
| P95-Latenz | < 8s | __s | ⬜ |

### Agent-Leistung (bei Nutzung des Agent-Modus)
| Metrik | Ziel | Ist | Bewertung |
|--------|------|-----|-----------|
| Aufgabenerfolgsrate | 80% | __% | ⬜ |
| Tool-Call-Genauigkeit | 90% | __% | ⬜ |
| Kosten pro Aufgabe | < 0,05 $ | $__ | ⬜ |

### Gesamtbewertung
- [ ] PoC erfolgreich (Produktion empfohlen)
- [ ] Bedingt erfolgreich (nach Verbesserungen erneut bewerten)
- [ ] Zusätzliche Überprüfung erforderlich

### Verbesserungspunkte / Nächste Schritte
1. 
2. 
3. 
```

---

## Modellauswahl / Kosten / Latenzvergleich

### Vektorspeicher-Auswahl

| Aspekt | S3 Vectors | OpenSearch Serverless |
|--------|-----------|---------------------|
| Monatliche Kosten (kleine Skalierung) | 5–20 $ | 700+ $ |
| Abfragelatenz | 100ms–1s | 50ms–200ms |
| Empfohlene Skalierung | ~10.000 Dokumente | 10.000+ Dokumente |
| Empfohlene Nutzung | PoC, kleine Produktion | Hochleistungs-Produktion |

### Embedding-Modellauswahl

| Modell | Dimensionen | Mehrsprachig | Kosten | Empfohlene Nutzung |
|--------|-------------|-------------|--------|-------------------|
| Titan Embed Text v2 | 1024 | ✅ | 0,0001 $/1K Token | Standard (kosteneffizient) |
| Nova Multimodal | 1024 | ✅ | 0,0002 $/Bild | Multimodale Suche |

### Generierungsmodell-Auswahl

| Modell | Anwendungsfall | Input-Kosten | Output-Kosten | Latenz |
|--------|----------------|-------------|---------------|--------|
| Claude Haiku | Einfache Fragen, Smart Routing: simple | 0,001 $/1K | 0,005 $/1K | ~2s |
| Claude Sonnet | Analytische Fragen, Smart Routing: complex | 0,003 $/1K | 0,015 $/1K | ~5s |
| Claude Opus | Großer Kontext, Smart Routing: full-context | 0,015 $/1K | 0,075 $/1K | ~10s |

### Monatliche Kostenschätzungsvorlage

```
Eingabeparameter:
  Dokumentenanzahl: _____ Dateien
  Durchschnittliche Dokumentgröße: _____ KB
  Chunk-Anzahl (geschätzt): Dokumentenanzahl × Durchschnittsgröße / 512
  Tägliche Abfrageanzahl: _____ Abfragen
  Durchschnittliche Input-Token/Abfrage: _____ Token
  Durchschnittliche Output-Token/Abfrage: _____ Token

Kostenberechnung:
  Embedding (initial): Chunk-Anzahl × Durchschnittliche Chunk-Größe × 0,0001 $/1K = $____
  Embedding (monatlich inkrementell): Geänderte Chunk-Anzahl × Durchschnittliche Chunk-Größe × 0,0001 $/1K = $____
  Generierung (monatlich): Tägliche Abfragen × 30 × (Input-Token × Input-Preis + Output-Token × Output-Preis) = $____
  Vektorspeicher: S3 Vectors $____ oder OpenSearch Serverless $____
  FSx for ONTAP: Durchsatz + SSD + Capacity Pool = $____
  Sonstiges (Lambda, CloudFront, DynamoDB): $____
  
  Monatliche Gesamtkosten: $____
```

---

## Verwandte Dokumente

| Dokument | Beschreibung |
|----------|--------------|
| [production-readiness-checklist.md](production-readiness-checklist.md) | Checkliste für die Produktionsbereitschaft |
| [governance-and-audit.md](governance-and-audit.md) | Governance- und Audit-Design |
| [safe-experimentation-guide.md](safe-experimentation-guide.md) | Leitfaden für sicheres Experimentieren |
| [fsxn-sizing-and-performance.md](fsxn-sizing-and-performance.md) | FSx for ONTAP Dimensionierung und Leistung |
