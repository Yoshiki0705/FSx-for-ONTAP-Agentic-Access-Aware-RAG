# Feuille de calcul d'estimation des coûts

**🌐 Language:** [日本語](../cost-estimation-worksheet.md) | [English](../en/cost-estimation-worksheet.md) | [한국어](../ko/cost-estimation-worksheet.md) | [简体中文](../zh-CN/cost-estimation-worksheet.md) | [繁體中文](../zh-TW/cost-estimation-worksheet.md) | **Français** | [Deutsch](../de/cost-estimation-worksheet.md) | [Español](../es/cost-estimation-worksheet.md)

> **⚠️ Traduction partielle** : cette traduction ne couvre qu'une partie de l'original japonais. Voir la [version japonaise](../cost-estimation-worksheet.md) pour le contenu complet.

**Date de création** : 2026-05-23  
**Statut** : Brouillon  
**Public cible** : Chefs de projet, responsables de propositions partenaires, planificateurs budgétaires

> **⚠️ Remarque** : Les tarifs de cette feuille de calcul sont des valeurs de référence basées sur les prix publics de la région ap-northeast-1 en mai 2026. Les coûts réels varient selon la région, l'utilisation, les remises et les mises à jour tarifaires. Consultez [AWS Pricing](https://aws.amazon.com/pricing/) pour les tarifs les plus récents.

---

## Paramètres d'entrée

Remplissez les valeurs ci-dessous pour estimer votre coût mensuel.

| Paramètre | Valeur | Remarques |
|-----------|--------|-----------|
| Nombre de documents | _____ fichiers | Fichiers sur le volume FSx for ONTAP |
| Taille moyenne des documents | _____ Ko | Équivalent texte |
| Requêtes quotidiennes | _____ requêtes/jour | Total tous utilisateurs |
| Utilisateurs simultanés | _____ utilisateurs | Pic |
| Utilisateurs enregistrés | _____ utilisateurs | Cognito User Pool |
| Fréquence de synchronisation KB | _____ fois/jour | Calculée à partir de l'intervalle Auto-Sync |
| Taux d'utilisation du mode Agent | _____ % | Pourcentage de requêtes utilisant Agent |
| Exigence de disponibilité | Single-AZ / Multi-AZ | Configuration FSx for ONTAP |

---

## Formules de calcul des coûts

### 1. FSx for ONTAP

```
Mensuel = coût throughput + coût SSD + coût Capacity Pool + coût sauvegarde

Coût throughput :
  128 MB/s : ~$210/mois
  256 MB/s : ~$420/mois
  512 MB/s : ~$840/mois
  1,024 MB/s : ~$1,680/mois

Coût SSD : $0.125/GiB/mois × capacité SSD (GiB)
Coût Capacity Pool : $0.0125/GiB/mois × utilisation Capacity Pool (GiB)
Coût sauvegarde : $0.025/GiB/mois × capacité de sauvegarde (GiB)

Pour Multi-AZ : les coûts throughput + SSD sont environ doublés
```

**Exemples de calcul** :
- 128 MB/s + 1 TiB SSD + 500 GiB CP (Single-AZ) : $210 + $128 + $6.25 = **~$344/mois**
- 512 MB/s + 5 TiB SSD + 2 TiB CP (Multi-AZ) : $1,680 + $640 + $25 = **~$2,345/mois**

### 2. Stockage vectoriel

```
S3 Vectors :
  Stockage : $0.023/GB/mois × taille des données vectorielles
  Requêtes : $0.005/1,000 PUT + $0.0004/1,000 GET
  Estimation : 10,000 documents → ~$5/mois

OpenSearch Serverless :
  OCU : $0.24/OCU/heure × 24 × 30 = $172.80/OCU/mois
  Minimum 2 OCU (recherche + index) : ~$346/mois
  Recommandé 4 OCU : ~$691/mois
```

### 3. Bedrock (Embedding)

```
Titan Embed Text v2 : $0.0001/1,000 tokens

Embedding initial :
  = nombre de documents × taille moyenne (Ko) × 1,000 / 4 × $0.0001/1K
  Exemple : 10,000 docs × 10 Ko × 250 tokens/Ko × $0.0001/1K = $2.50

Embedding incrémentiel mensuel :
  = documents modifiés × taille moyenne × $0.0001/1K
  Exemple : 500 docs/mois × 10 Ko × 250 tokens/Ko × $0.0001/1K = $0.13
```

### 4. Bedrock (Modèles de génération)

```
Distribution Smart Routing (hypothèse par défaut) :
  Simple (Haiku) : 60% → $0.001/query
  Complex (Sonnet) : 30% → $0.01/query
  Full-context (Opus) : 10% → $0.10/query

Coût moyen pondéré/requête :
  = 0.6 × $0.001 + 0.3 × $0.01 + 0.1 × $0.10
  = $0.0006 + $0.003 + $0.01
  = ~$0.014/query

Mensuel :
  = requêtes quotidiennes × 30 × $0.014
  Exemple : 100 queries/jour × 30 × $0.014 = $42/mois
  Exemple : 1,000 queries/jour × 30 × $0.014 = $420/mois
```

> **Remarque sur l'effet du Smart Routing** : la répartition 60/30/10 % ci-dessus est une hypothèse fondée sur des observations dans l'environnement de démonstration. La répartition réelle dépend du profil des requêtes (secteur, type d'utilisateurs, usage). En production, mesurez-la avec la métrique CloudWatch `SmartRouting/RoutingTier`.

#### Options d'optimisation des coûts (prévues)

Les fonctions d'optimisation des coûts suivantes doivent être introduites avec la mise à jour IA 2026 Q2.

| Méthode d'optimisation | Réduction (estimation) | Conditions d'application | Statut |
|------------------------|------------------------|--------------------------|--------|
| **Prompt Caching** | Réduction de 30-90 % des tokens d'entrée | Prompt système ≥ 2,048 caractères, requêtes consécutives du même utilisateur en moins de 5 minutes | 🔜 Phase 1 |
| **Model Distillation** | Réduction de 70-90 % du coût du niveau Lightweight | Précision de la décision de permission du modèle distillé ≥ 95 % | 🔜 Phase 5 |
| **Batch Inference** | Réduction de 50 % du traitement non temps réel | Génération des métadonnées KB Auto-Sync uniquement | 🔜 Phase 1 |

**Exemple d'estimation avec Prompt Caching (100 queries/jour) :**

```
Sans Prompt Caching : $42/mois
Avec Prompt Caching (taux de succès du cache supposé de 70 %) :
  - Coût des tokens d'entrée en cas de succès du cache : réduction de 90 %
  - Le coût des tokens de sortie ne change pas
  - Taux de réduction moyen pondéré : les tokens d'entrée représentent environ 60 % du coût total → 60 % × 70 % × 90 % = environ 38 % de réduction
  → Mensuel estimé : $42 × (1 - 0.38) ≈ $26/mois (environ 38 % de réduction)
```

> **Valeurs mesurées (2026-06-08, environnement de vérification) :**
> - Prompt système : **1161 tokens** mis en cache, succès du cache (cache hit) confirmé à partir du deuxième appel
> - Taux de succès du cache : 1161 / (1161 + 2137) = **33 %** du total des tokens d'entrée mis en cache
> - **Important** : Prompt Caching ne fonctionne **qu'avec la Messages API (InvokeModel)**. La Converse API ignore `cacheControl`
> - Réduction effective du coût : en cas de succès du cache, un token d'entrée coûte 1/10 du coût normal → 33 % × 90 % = **environ 30 % de réduction du coût des tokens d'entrée**

> **Remarque** : l'effet de Prompt Caching dépend fortement de la continuité des sessions des utilisateurs.
> - **Hypothèse du taux de succès de 70 %** : sessions de chat interactives (un utilisateur envoie 3 à 5 requêtes consécutives en moins de 5 minutes)
> - **Cas où le taux de succès est plus élevé** : usage concentré pendant les heures de bureau, questions consécutives pour approfondir un document
> - **Cas où le taux de succès est plus faible** : usage épars (1 à 2 requêtes par jour et par utilisateur), usage réparti sur plusieurs jours, usage de type batch
> - **Méthode de mesure** : mesurable avec la dimension `CacheStatus` de la métrique CloudWatch `RAG/TokenUsage`
> - TTL du Bedrock Prompt Cache : 5 minutes (éphémère). Au-delà de 5 minutes d'intervalle, le cache est toujours manqué (cache miss)
> - ⚠ **Limite de modèles** : Prompt Caching n'est pris en charge que par les **modèles Anthropic Claude**. Il est sans effet avec Amazon Nova, OpenAI et les modèles des autres fournisseurs. Si Smart Routing oriente une requête vers un modèle autre que Claude (repli Nova 2 Lite, etc.), le cache ne fonctionne pas.

### 5. Lambda

```
WebApp Lambda :
  Requêtes : $0.20/1 million de requêtes
  Calcul : $0.0000166667/GB-seconde
  Mémoire : 1,024 MB, durée d'exécution moyenne : 3 secondes
  
  Mensuel = requêtes × (mémoire_GB × secondes_exec × $0.0000166667 + $0.0000002)
  Exemple : 100,000 req/mois × (1 × 3 × $0.0000166667 + $0.0000002) = ~$5/mois

Lambda de synchronisation (KB Auto-Sync, AD Sync) :
  Intervalle de 5 minutes × 30 jours = 8,640 invocations/mois
  128 MB × 5 secondes = ~$0.60/mois
```

### 6. Autres services

```
CloudFront : $0.114/GB (Japon) × volume de transfert
  Exemple : 10 GB/mois = $1.14/mois

WAF : $5/WebACL + $1/règle × 6 + $0.60/1 million de requêtes
  Base : $11/mois + facturation à l'usage

DynamoDB (à la demande) :
  Écritures : $1.25/1 million WRU
  Lectures : $0.25/1 million RRU
  Stockage : $0.25/GB/mois
  Exemple : ~$5/mois (petite échelle)

Cognito :
  Premiers 50,000 MAU : Gratuit
  50,001–100,000 : $0.0055/MAU
  Exemple : 100 MAU = $0 (dans le niveau gratuit)

CloudWatch :
  Ingestion de logs : $0.76/GB
  Stockage de logs : $0.033/GB/mois
  Métriques : $0.30/métrique/mois (premiers 10,000)
  Exemple : ~$10–$30/mois
```

---

## Modèles d'estimation mensuelle par configuration

### Modèle A : PoC à petite échelle

| Ressource | Configuration | Mensuel |
|-----------|--------------|---------|
| FSx for ONTAP | 128 MB/s, 1 TiB SSD, Single-AZ | $344 |
| S3 Vectors | ~10,000 vecteurs | $5 |
| Bedrock Embedding | Initial + incrémentiel | $3 |
| Bedrock Génération | 100 queries/jour, Smart Routing | $42 |
| Lambda | WebApp + Sync | $6 |
| CloudFront + WAF | Basique | $15 |
| DynamoDB | À la demande | $5 |
| Cognito | ~50 MAU | $0 |
| CloudWatch | Basique | $10 |
| Event-Driven Agent Trigger | Lambda + DynamoDB (KB Ingestion uniquement) | $1 |
| **Total** | | **~$431/mois** |

### Modèle B : Production à moyenne échelle

| Ressource | Configuration | Mensuel |
|-----------|--------------|---------|
| FSx for ONTAP | 512 MB/s, 5 TiB SSD, Multi-AZ | $2,345 |
| OpenSearch Serverless | 4 OCU | $691 |
| Bedrock Embedding | Synchronisation périodique | $10 |
| Bedrock Génération | 1,000 queries/jour, Smart Routing | $420 |
| Lambda | WebApp + Sync + Surveillance | $30 |
| CloudFront + WAF | Trafic de production | $50 |
| DynamoDB | Provisionné | $30 |
| Cognito | ~500 MAU | $0 |
| CloudWatch | Logs + Métriques + Alarmes | $50 |
| Event-Driven Agent Trigger | Lambda + DynamoDB + Scheduler (3 triggers) | $5 |
| **Total** | | **~$3,631/mois** |

### Modèle C : Grande entreprise

| Ressource | Configuration | Mensuel |
|-----------|--------------|---------|
| FSx for ONTAP | 1,024 MB/s, 10 TiB SSD, Multi-AZ | $4,480 |
| OpenSearch Serverless | 8 OCU | $1,382 |
| Bedrock Embedding | Synchronisation à grande échelle | $50 |
| Bedrock Génération | 5,000 queries/jour, Smart Routing | $2,100 |
| Lambda | Toutes fonctionnalités | $100 |
| CloudFront + WAF | Trafic élevé | $200 |
| DynamoDB | Provisionné + DAX | $100 |
| Cognito | ~2,000 MAU | $0 |
| CloudWatch | Surveillance complète | $100 |
| Event-Driven Agent Trigger | Lambda + DynamoDB + Scheduler (tous les triggers + rapport quotidien) | $15 |
| Neptune Analytics (Graph RAG) | 32 m-NCU (uniquement avec `enableGraphRAG=true`) | $200 |
| **Total** | | **~$8,727/mois** |

---

## Comparaison des configurations de coûts

| Élément | Configuration par défaut | Configuration recommandée (Smart Routing ON) |
|---------|--------------------------|----------------------------------------------|
| Choix du modèle | Nova 2 Lite (repli) | Haiku (simple) / Sonnet 4.6 (complex) / Opus 4.8 (full-context) |
| Prompt Caching | ❌ Sans effet (Nova non pris en charge) | ✅ Réduction de 30-90 % des tokens d'entrée (Claude pris en charge) |
| Smart Routing | OFF | ON (60-80 % d'utilisation de modèles légers) |
| Estimation mensuelle (100 q/jour) | ~$12/mois (Nova 2 Lite fixe) | ~$26/mois (après Prompt Caching, Smart Routing inclus) |
| Qualité des réponses | ⭐⭐⭐ | ⭐⭐⭐⭐⭐ |

> **Recommandation** : activer Smart Routing et utiliser des modèles Claude permet d'obtenir à la fois l'effet de coût de Prompt Caching et des réponses de haute qualité.

---

## Points d'optimisation des coûts

| Méthode | Économie | Conditions d'application |
|---------|----------|------------------------|
| S3 Vectors (au lieu de AOSS) | -$700/mois | QPS < 10, latence tolérée |
| Smart Routing (priorité Haiku) | -30–50% | Majorité de questions simples |
| Capacity Pool Tiering | -50–80% (stockage) | Données peu fréquemment accédées |
| Réduction du throughput (phase opérationnelle) | -50% | Après l'indexation initiale |
| Savings Plans (Lambda) | -17% | Engagement 1 an |
| Reserved Capacity (AOSS) | Contacter AWS | Utilisation à long terme confirmée |

---

## Documents associés

| Document | Description |
|----------|-------------|
| [fsxn-sizing-and-performance.md](../fsxn-sizing-and-performance.md) | Dimensionnement et performance FSx for ONTAP |
| [partner-deployment-patterns.md](../partner-deployment-patterns.md) | Modèles de déploiement partenaires (comparaison des coûts incluse) |
| [evaluation.md](../evaluation.md) | Métriques d'évaluation RAG / Agent |
