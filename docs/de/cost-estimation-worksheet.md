# Kostenschätzungs-Arbeitsblatt

**🌐 Language:** [日本語](../cost-estimation-worksheet.md) | [English](../en/cost-estimation-worksheet.md) | [한국어](../ko/cost-estimation-worksheet.md) | [简体中文](../zh-CN/cost-estimation-worksheet.md) | [繁體中文](../zh-TW/cost-estimation-worksheet.md) | [Français](../fr/cost-estimation-worksheet.md) | **Deutsch** | [Español](../es/cost-estimation-worksheet.md)


**Erstellungsdatum**: 2026-05-23  
**Status**: Entwurf  
**Zielgruppe**: Projektmanager, Partner-Angebotsverantwortliche, Budgetplaner

> **⚠️ Hinweis**: Die Preise in diesem Arbeitsblatt sind Referenzwerte basierend auf den öffentlichen Preisen der Region ap-northeast-1 vom Mai 2026. Die tatsächlichen Kosten variieren je nach Region, Nutzung, Rabatten und Preisänderungen. Aktuelle Preise finden Sie unter [AWS Pricing](https://aws.amazon.com/pricing/).

---

## Eingabeparameter

Füllen Sie die folgenden Werte aus, um Ihre monatlichen Kosten zu schätzen.

| Parameter | Wert | Hinweise |
|-----------|------|----------|
| Anzahl der Dokumente | _____ | Dateien auf dem FSx-Volume |
| Durchschnittliche Dokumentgröße | _____ KB | Textäquivalent |
| Tägliche Abfragen | _____ /Tag | Alle Benutzer zusammen |
| Gleichzeitige Benutzer | _____ | Spitzenwert |
| Registrierte Benutzer | _____ | Cognito User Pool |
| KB-Synchronisierungsfrequenz | _____ /Tag | Aus Auto-Sync-Intervall berechnet |
| Agent-Modus-Nutzungsrate | _____ % | Anteil der Abfragen mit Agent |
| Verfügbarkeitsanforderung | Single-AZ / Multi-AZ | FSx-Konfiguration |

---

## Kostenberechnungsformeln

### 1. FSx for ONTAP

```
Monatlich = Throughput-Kosten + SSD-Kosten + Capacity-Pool-Kosten + Backup-Kosten

Throughput-Kosten:
  128 MB/s: ~$210/Monat
  256 MB/s: ~$420/Monat
  512 MB/s: ~$840/Monat
  1,024 MB/s: ~$1,680/Monat

SSD-Kosten: $0.125/GiB/Monat × SSD-Kapazität (GiB)
Capacity-Pool-Kosten: $0.0125/GiB/Monat × Capacity-Pool-Nutzung (GiB)
Backup-Kosten: $0.025/GiB/Monat × Backup-Kapazität (GiB)

Bei Multi-AZ: Throughput- + SSD-Kosten verdoppeln sich ungefähr
```

**Berechnungsbeispiele**:
- 128 MB/s + 1 TiB SSD + 500 GiB CP (Single-AZ): $210 + $128 + $6.25 = **~$344/Monat**
- 512 MB/s + 5 TiB SSD + 2 TiB CP (Multi-AZ): $1,680 + $640 + $25 = **~$2,345/Monat**

### 2. Vektorspeicher

```
S3 Vectors:
  Speicher: $0.023/GB/Monat × Vektordatengröße
  Anfragen: $0.005/1.000 PUT + $0.0004/1.000 GET
  Schätzung: 10.000 Dokumente → ~$5/Monat

OpenSearch Serverless:
  OCU: $0.24/OCU/Stunde × 24 × 30 = $172.80/OCU/Monat
  Minimum 2 OCU (Suche + Index): ~$346/Monat
  Empfohlen 4 OCU: ~$691/Monat
```

### 3. Bedrock (Embedding)

```
Titan Embed Text v2: $0.0001/1.000 Tokens

Initiales Embedding:
  = Dokumentanzahl × Durchschnittsgröße (KB) × 1.000 / 4 × $0.0001/1K
  Beispiel: 10.000 Docs × 10 KB × 250 Tokens/KB × $0.0001/1K = $2.50

Monatliches inkrementelles Embedding:
  = Geänderte Dokumente × Durchschnittsgröße × $0.0001/1K
  Beispiel: 500 Docs/Monat × 10 KB × 250 Tokens/KB × $0.0001/1K = $0.13
```

### 4. Bedrock (Generierungsmodelle)

```
Smart-Routing-Verteilung (Standardannahme):
  Simple (Haiku): 60% → $0.001/Query
  Complex (Sonnet): 30% → $0.01/Query
  Full-context (Opus): 10% → $0.10/Query

Gewichtete Durchschnittskosten/Abfrage:
  = 0.6 × $0.001 + 0.3 × $0.01 + 0.1 × $0.10
  = $0.0006 + $0.003 + $0.01
  = ~$0.014/Query

Monatlich:
  = Tägliche Abfragen × 30 × $0.014
  Beispiel: 100 Queries/Tag × 30 × $0.014 = $42/Monat
  Beispiel: 1.000 Queries/Tag × 30 × $0.014 = $420/Monat
```

> **Hinweis zur Wirkung von Smart Routing**: Die obige Verteilung 60/30/10 % ist eine Annahme auf Basis von Beobachtungen in der Demo-Umgebung. Die tatsächliche Verteilung hängt vom Abfragemuster ab (Branche, Nutzergruppe, Verwendungszweck). Messen Sie die Verteilung in der Produktionsumgebung mit der CloudWatch-Metrik `SmartRouting/RoutingTier`.

#### Kostenoptimierungsoptionen (geplant)

Die folgenden Funktionen zur Kostenoptimierung sind für das 2026 Q2 AI Update vorgesehen.

| Optimierungsmethode | Einsparung (erwartet) | Voraussetzung | Status |
|-----------|-----------------|---------|-----------|
| **Prompt Caching** | 30-90 % weniger Eingabe-Tokens | System-Prompt ≥ 2.048 Zeichen, aufeinanderfolgende Abfragen desselben Nutzers innerhalb von 5 Minuten | 🔜 Phase 1 |
| **Model Distillation** | 70-90 % geringere Kosten der Lightweight Tier | Genauigkeit der Berechtigungsentscheidung des destillierten Modells ≥ 95 % | 🔜 Phase 5 |
| **Batch Inference** | 50 % weniger bei Verarbeitung ohne Echtzeitanforderung | Nur Metadatengenerierung des KB Auto-Sync | 🔜 Phase 1 |

**Beispielrechnung mit Prompt Caching (100 Queries/Tag):**

```
Ohne Prompt Caching: $42/Monat
Mit Prompt Caching (angenommene Cache-Trefferquote 70 %):
  - Kosten der Eingabe-Tokens bei Cache-Treffer: 90 % geringer
  - Kosten der Ausgabe-Tokens bleiben unverändert
  - Gewichtete Einsparungsquote: Eingabe-Tokens machen etwa 60 % der Gesamtkosten aus → 60 % × 70 % × 90 % = etwa 38 % Einsparung
  → Geschätzte monatliche Kosten: $42 × (1 - 0.38) ≈ $26/Monat (etwa 38 % Einsparung)
```

> **Gemessene Werte (Testumgebung, 2026-06-08):**
> - System Prompt: **1161 Tokens** wurden gecacht, ab dem zweiten Aufruf wurde ein Cache-Treffer bestätigt
> - Cache-Trefferquote: 1161 / (1161 + 2137) = **33 %** der gesamten Eingabe-Tokens gecacht
> - **Wichtig**: Prompt Caching funktioniert **nur mit der Messages API (InvokeModel)**. Die Converse API ignoriert `cacheControl`
> - Effektive Kosteneinsparung: Eingabe-Tokens kosten bei einem Cache-Treffer nur 1/10 des Normalpreises → 33 % × 90 % = **etwa 30 % weniger Kosten für Eingabe-Tokens**

> **Hinweis**: Die Wirkung von Prompt Caching hängt stark von der Sitzungskontinuität der Nutzer ab.
> - **Annahme der Trefferquote von 70 %**: interaktive Chat-Sitzungen (ein Nutzer sendet innerhalb von 5 Minuten 3-5 aufeinanderfolgende Abfragen)
> - **Fälle mit höherer Trefferquote**: konzentrierte Nutzung während der Arbeitszeit, aufeinanderfolgende Fragen zur Vertiefung eines Dokuments
> - **Fälle mit niedrigerer Trefferquote**: sporadische Nutzung (1-2 Abfragen pro Nutzer und Tag), Nutzung über Tagesgrenzen hinweg, Batch-artige Nutzung
> - **Messmethode**: messbar über die Dimension `CacheStatus` der CloudWatch-Metrik `RAG/TokenUsage`
> - Bedrock Prompt Cache TTL: 5 Minuten (ephemeral). Bei einer Pause von mehr als 5 Minuten tritt immer ein Cache-Miss auf
> - ⚠ **Modellbeschränkung**: Prompt Caching wird **nur von Anthropic-Claude-Modellen** unterstützt. Bei Amazon Nova, OpenAI und Modellen anderer Anbieter bringt es keine Wirkung. Wenn Smart Routing auf ein Nicht-Claude-Modell umleitet (z. B. Nova 2 Lite als Fallback), funktioniert der Cache nicht.


### 5. Lambda

```
WebApp Lambda:
  Anfragen: $0.20/1 Million Anfragen
  Compute: $0.0000166667/GB-Sekunde
  Speicher: 1.024 MB, durchschnittliche Ausführungszeit: 3 Sekunden
  
  Monatlich = Anfragen × (Speicher_GB × Ausführungssek. × $0.0000166667 + $0.0000002)
  Beispiel: 100.000 Req/Monat × (1 × 3 × $0.0000166667 + $0.0000002) = ~$5/Monat

Sync-Lambda (KB Auto-Sync, AD Sync):
  5-Minuten-Intervall × 30 Tage = 8.640 Aufrufe/Monat
  128 MB × 5 Sekunden = ~$0.60/Monat
```

### 6. Sonstige Dienste

```
CloudFront: $0.114/GB (Japan) × Übertragungsvolumen
  Beispiel: 10 GB/Monat = $1.14/Monat

WAF: $5/WebACL + $1/Regel × 6 + $0.60/1 Million Anfragen
  Basis: $11/Monat + nutzungsbasierte Gebühren

DynamoDB (On-Demand):
  Schreibvorgänge: $1.25/1 Million WRU
  Lesevorgänge: $0.25/1 Million RRU
  Speicher: $0.25/GB/Monat
  Beispiel: ~$5/Monat (kleine Umgebung)

Cognito:
  Erste 50.000 MAU: Kostenlos
  50.001–100.000: $0.0055/MAU
  Beispiel: 100 MAU = $0 (im kostenlosen Kontingent)

CloudWatch:
  Log-Aufnahme: $0.76/GB
  Log-Speicher: $0.033/GB/Monat
  Metriken: $0.30/Metrik/Monat (erste 10.000)
  Beispiel: ~$10–$30/Monat
```

---

## Monatliche Kostenschätzungsvorlagen nach Konfiguration

### Vorlage A: Kleines PoC

| Ressource | Konfiguration | Monatlich |
|-----------|--------------|-----------|
| FSx for ONTAP | 128 MB/s, 1 TiB SSD, Single-AZ | $344 |
| S3 Vectors | ~10.000 Vektoren | $5 |
| Bedrock Embedding | Initial + inkrementell | $3 |
| Bedrock Generierung | 100 Queries/Tag, Smart Routing | $42 |
| Lambda | WebApp + Sync | $6 |
| CloudFront + WAF | Basis | $15 |
| DynamoDB | On-Demand | $5 |
| Cognito | ~50 MAU | $0 |
| CloudWatch | Basis | $10 |
| Event-Driven Agent Trigger | Lambda + DynamoDB (nur KB Ingestion) | $1 |
| **Gesamt** | | **~$431/Monat** |

### Vorlage B: Mittlere Produktion

| Ressource | Konfiguration | Monatlich |
|-----------|--------------|-----------|
| FSx for ONTAP | 512 MB/s, 5 TiB SSD, Multi-AZ | $2,345 |
| OpenSearch Serverless | 4 OCU | $691 |
| Bedrock Embedding | Periodische Synchronisierung | $10 |
| Bedrock Generierung | 1.000 Queries/Tag, Smart Routing | $420 |
| Lambda | WebApp + Sync + Überwachung | $30 |
| CloudFront + WAF | Produktionstraffic | $50 |
| DynamoDB | Provisioniert | $30 |
| Cognito | ~500 MAU | $0 |
| CloudWatch | Logs + Metriken + Alarme | $50 |
| Event-Driven Agent Trigger | Lambda + DynamoDB + Scheduler (3 Trigger) | $5 |
| **Gesamt** | | **~$3,631/Monat** |

### Vorlage C: Großunternehmen

| Ressource | Konfiguration | Monatlich |
|-----------|--------------|-----------|
| FSx for ONTAP | 1.024 MB/s, 10 TiB SSD, Multi-AZ | $4,480 |
| OpenSearch Serverless | 8 OCU | $1,382 |
| Bedrock Embedding | Großsynchronisierung | $50 |
| Bedrock Generierung | 5.000 Queries/Tag, Smart Routing | $2,100 |
| Lambda | Alle Funktionen | $100 |
| CloudFront + WAF | Hoher Traffic | $200 |
| DynamoDB | Provisioniert + DAX | $100 |
| Cognito | ~2.000 MAU | $0 |
| CloudWatch | Vollständige Überwachung | $100 |
| Event-Driven Agent Trigger | Lambda + DynamoDB + Scheduler (alle Trigger + täglicher Bericht) | $15 |
| Neptune Analytics (Graph RAG) | 32 m-NCU (nur bei `enableGraphRAG=true`) | $200 |
| **Gesamt** | | **~$8,727/Monat** |

---

## Vergleich der Kostenkonfigurationsmuster

| Punkt | Standardkonfiguration | Empfohlene Konfiguration (Smart Routing ON) |
|------|-------------|--------------------------|
| Modellauswahl | Nova 2 Lite (Fallback) | Haiku (simple) / Sonnet 4.6 (complex) / Opus 4.8 (full-context) |
| Prompt Caching | ❌ keine Wirkung (von Nova nicht unterstützt) | ✅ 30-90 % weniger Eingabe-Tokens (Claude unterstützt es) |
| Smart Routing | OFF | ON (60-80 % Nutzung des Lightweight-Modells) |
| Monatliche Schätzung (100 q/Tag) | ~$12/Monat (Nova 2 Lite fest) | ~$26/Monat (nach Prompt Caching, inkl. Smart Routing) |
| Antwortqualität | ⭐⭐⭐ | ⭐⭐⭐⭐⭐ |

> **Empfehlung**: Mit aktiviertem Smart Routing und Claude-Modellen erhalten Sie sowohl den Kosteneffekt von Prompt Caching als auch hochwertige Antworten.

---

## Tipps zur Kostenoptimierung

| Methode | Einsparung | Anwendungsbedingungen |
|---------|-----------|----------------------|
| S3 Vectors (statt AOSS) | -$700/Monat | QPS < 10, Latenz tolerierbar |
| Smart Routing (Haiku-Priorität) | -30–50% | Überwiegend einfache Fragen |
| Capacity Pool Tiering | -50–80% (Speicher) | Viele selten abgerufene Daten |
| Throughput-Reduzierung (Betriebsphase) | -50% | Nach Abschluss der initialen Indexierung |
| Savings Plans (Lambda) | -17% | 1-Jahres-Verpflichtung |
| Reserved Capacity (AOSS) | Auf Anfrage | Langfristige Nutzung bestätigt |

---

## Verwandte Dokumente

| Dokument | Beschreibung |
|----------|-------------|
| [fsxn-sizing-and-performance.md](../fsxn-sizing-and-performance.md) | FSx for ONTAP Leistung und Kapazitätsplanung |
| [partner-deployment-patterns.md](../partner-deployment-patterns.md) | Partner-Bereitstellungsmuster (inkl. Kostenvergleich) |
| [evaluation.md](../evaluation.md) | RAG / Agent Bewertungsmetriken |
