# Métriques d'évaluation RAG / Agent

**🌐 Language:** [日本語](../evaluation.md) | [English](../en/evaluation.md) | [한국어](../ko/evaluation.md) | [简体中文](../zh-CN/evaluation.md) | [繁體中文](../zh-TW/evaluation.md) | **Français** | [Deutsch](../de/evaluation.md) | [Español](../es/evaluation.md)


**Créé le** : 2026-05-21  
**Statut** : Brouillon  
**Public cible** : Évaluateurs PoC, chefs de projet, personnel d'assurance qualité

---

## Aperçu

Ce document fournit des définitions de métriques et des méthodes d'évaluation pour évaluer quantitativement la qualité et l'efficacité du système RAG sensible aux permissions. L'évaluation est menée selon 4 axes : KPI métier, Qualité RAG, Contrôle des permissions et Performance de l'Agent.

---

## Cadre d'évaluation

```
┌─────────────────────────────────────────────────────────────┐
│                    4 axes d'évaluation                         │
│                                                               │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐       │
│  │ KPI métier   │  │ Qualité RAG  │  │ Contrôle des │       │
│  │              │  │              │  │ permissions  │       │
│  │ ・Réduction  │  │ ・Précision  │  │ ・Taux de    │       │
│  │   temps rech.│  │   réponses   │  │   violation  │       │
│  │ ・Résolution │  │ ・Fidélité   │  │ ・Faux pos.  │       │
│  │   1er appel  │  │              │  │ ・Faux nég.  │       │
│  │ ・Réduction  │  │ ・Précision  │  │ ・Délai de   │       │
│  │   demandes   │  │   contexte   │  │   propagation│       │
│  │ ・Taux       │  │ ・Temps de   │  │              │       │
│  │   utilisation│  │   réponse    │  │              │       │
│  └──────────────┘  └──────────────┘  └──────────────┘       │
│                                                               │
│  ┌──────────────┐                                            │
│  │ Perf. Agent  │                                            │
│  │              │                                            │
│  │ ・Succès     │                                            │
│  │   tâches     │                                            │
│  │ ・Précision  │                                            │
│  │   outils     │                                            │
│  │ ・Taux       │                                            │
│  │   escalade   │                                            │
│  │ ・Coût/tâche │                                            │
│  └──────────────┘                                            │
└─────────────────────────────────────────────────────────────┘
```

---

## 1. KPI métier

### Définitions et méthodes de mesure

| KPI | Définition | Cible (PoC) | Méthode de mesure |
|-----|-----------|-------------|-------------------|
| Taux de réduction du temps de recherche | Gain de temps par rapport à la recherche manuelle traditionnelle | 50 %+ | Enquête utilisateur + comparaison d'horodatages |
| Taux de résolution au premier appel | Pourcentage résolu par la réponse IA seule | 60 %+ | Retour utilisateur (👍/👎) |
| Taux de réduction des demandes | Diminution des demandes au helpdesk | 30 %+ | Comparaison avant/après du nombre de tickets |
| Taux de citation | Pourcentage de réponses avec citations | 90 %+ | Agrégation automatique de la présence de citations |
| Nombre de violations de permissions | Nombre de documents non autorisés affichés | 0 | Test de matrice de permissions + journaux d'audit |
| Taux d'utilisateurs actifs mensuels | Taux d'utilisation mensuel parmi les utilisateurs enregistrés | 70 %+ | Cognito + journaux d'accès |

### Tableau de bord de mesure

Visualiser les éléments suivants sur le tableau de bord CloudWatch (`enableMonitoring=true`) :

- Nombre de requêtes de recherche quotidien/hebdomadaire
- Fréquence d'utilisation par utilisateur
- Taux de succès de génération de réponses
- Temps de réponse moyen (P50/P95/P99)
- Taux d'intervention Guardrails

---

## 2. Métriques de qualité RAG

### 2.1 Pertinence des réponses

**Définition** : Degré de pertinence de la réponse générée par rapport à la question de l'utilisateur

**Méthode d'évaluation** :
- Évaluation humaine : Échelle à 5 points (1 : Non pertinent – 5 : Parfaitement pertinent)
- Évaluation automatisée : LLM-as-Judge (notation automatique par Claude)

**Cible** : Moyenne 4,0+ (échelle à 5 points)

### 2.2 Fidélité

**Définition** : Si la réponse générée est fidèle au contenu des documents récupérés (pas d'hallucination)

**Méthode d'évaluation** :
- Vérifier chaque affirmation de la réponse par rapport aux documents cités
- Mesurer la proportion d'affirmations non étayées

**Formule** :
```
Fidélité = (Nombre d'affirmations étayées) / (Total des affirmations dans la réponse)
```

**Cible** : 0,90+

### 2.3 Précision du contexte

**Définition** : Proportion de documents récupérés ayant effectivement contribué à la génération de la réponse

**Méthode d'évaluation** :
- Déterminer si chaque document dans les résultats de recherche a été utilisé dans la réponse
- Les documents mieux classés sont pondérés plus fortement

**Formule** :
```
Précision du contexte = Σ(Precision@k × relevance@k) / (Nombre de documents pertinents)
```

**Cible** : 0,80+

### 2.4 Taux de violation de permissions

**Définition** : Proportion de résultats de recherche contenant des documents non autorisés

**Méthode d'évaluation** :
- Exécuter la même requête avec des utilisateurs de test (différents niveaux de permissions)
- Vérifier qu'aucun document non autorisé n'apparaît dans les résultats de recherche de chaque utilisateur

**Formule** :
```
Taux de violation de permissions = (Nombre d'affichages de documents non autorisés) / (Nombre total de recherches)
```

**Cible** : 0 % (tolérance zéro)

### 2.5 Latence de réponse

| Percentile | Cible (Mode KB) | Cible (Mode Agent) |
|-----------|-----------------|-------------------|
| P50 | < 3 s | < 8 s |
| P95 | < 8 s | < 20 s |
| P99 | < 15 s | < 30 s |

---

## 3. Métriques de contrôle des permissions

### 3.1 Matrice de test

| Cas de test | Résultat attendu | Méthode de vérification |
|-------------|-----------------|-------------------------|
| L'admin recherche des documents confidentiels | Affichés | Confirmer la correspondance SID |
| L'utilisateur général recherche des documents confidentiels | Non affichés | Confirmer la non-correspondance SID |
| Tous les utilisateurs recherchent des documents Everyone | Affichés pour tous | Confirmer la correspondance S-1-1-0 |
| L'utilisateur sans SID recherche | Refuser tout (Fail-Closed) | Comportement sans enregistrement DynamoDB |
| L'utilisateur recherche immédiatement après l'ajout au groupe | Documents du nouveau groupe affichés | Vérifier le comportement après AD Sync |
| L'utilisateur recherche immédiatement après le retrait du groupe | Documents de l'ancien groupe masqués | Vérifier le comportement après TTL cache |

### 3.2 Tests de cas limites

| Cas | Comportement attendu | Notes |
|-----|---------------------|-------|
| Conflit Allow / Deny | Deny prioritaire (ce système utilise uniquement une liste Allow) | Les ACE Deny NTFS ACL ne sont pas reflétées dans `.metadata.json` par conception |
| Imbrication de groupes | Autorisé par le SID du groupe parent | Les groupes imbriqués AD gérés comme liste SID étendue |
| Permissions héritées vs explicites | Les deux SID inclus dans `.metadata.json` | Tous les SID de permissions effectives énumérés |
| Permissions après Rename / Move | Les permissions héritées de la destination s'appliquent | Régénération de `.metadata.json` requise |
| Accès mixte SMB et NFS | Dépend du style de sécurité | Style NTFS : SID, Style UNIX : UID/GID |
| Utilisateur avec SID non résolvable | Fail-Closed (refuser tout) | Pas de données SID dans DynamoDB |
| Recherche immédiatement après le retrait de permissions | Recherche possible avec anciennes permissions dans le TTL cache | Délai max 5 min (vidage manuel pour les urgences) |

### 3.3 Résultats de vérification sur environnement réel

**[verified 2026-10-28 / ap-northeast-1]** Les 4 cas de 3.1 (Admin, utilisateur général, document Everyone, SID non enregistré) ont été vérifiés dans un environnement réellement déployé. Les documents ont été ingérés dans une Amazon Bedrock Knowledge Base (magasin vectoriel : S3 Vectors) depuis un volume jetable placé sur un Amazon FSx for NetApp ONTAP Single-AZ existant, via un S3 Access Point jetable (internet-origin, utilisateur UNIX, SVM non joint à Active Directory). Le filtrage des permissions s'exécute dans l'API de l'application web (Next.js) (`usePermissionFilterLambda=false`, valeur par défaut) ; le `filterLog.source` de toutes les réponses était `inline`.

| Cas | Acteur et recherche | Récupérés | Autorisés | Refusés | Méthode |
|---|---|---:|---:|---:|---|
| 1 | Admin (utilisateur administrateur, possède les SID Domain Admins et Everyone) recherche « chiffre d'affaires de l'entreprise » | 6 | 6 | 0 | `SID_MATCHING` |
| 2 | Un utilisateur général (uniquement son SID individuel et le SID Everyone) lance la même requête que le cas 1 | 6 | 0 | 6 | `SID_MATCHING` |
| 3 | Un utilisateur sans SID enregistré (aucun enregistrement user-access dans DynamoDB) lance la même requête que le cas 1 | 6 | 0 | 6 | `DENY_ALL` |
| 4 | Admin recherche « aperçu des produits » (cible : documents Everyone) | 8 | 8 | 0 | `SID_MATCHING` |
| 4 | Le même utilisateur général lance la même requête | 8 | 3 | 5 | `SID_MATCHING` |

Pour les cas 2 et 3, la récupération renvoie 6 résultats (et non 0) pour la même requête que le cas 1, puis tous sont refusés. Les documents hors permissions n'ont donc pas été « introuvables » : ils ont été récupérés puis retirés par le filtre. Les 3 résultats autorisés pour l'utilisateur général du cas 4 sont des documents Everyone, dont product-catalog.md et company-overview.md, communs avec l'Admin.

**Périmètre** : une seule observation par cas, sur un petit corpus de 11 documents ingérés (11 réussis, 0 échec). Non vérifiés : l'ajout et le retrait de groupe immédiatement avant la recherche (3.1), les cas limites de 3.2, le chemin Lambda (`usePermissionFilterLambda=true`), un SVM joint à AD et la latence de réponse.

**Préalable de cette vérification** : l'ingestion a échoué pour tous les documents lors de la première tentative ; elle a réussi après recréation manuelle de l'index S3 Vectors. La cause (la clé du corps de texte n'est pas déclarée non-filterable) est un défaut du code, consigné dans [#228](https://github.com/Yoshiki0705/FSx-for-ONTAP-Agentic-Access-Aware-RAG/issues/228). La création du S3 Access Point a aussi été faite à la main avec la CLI, car la ressource personnalisée CDK a échoué et est tombée en report (point 2 de la même Issue). On a donc confirmé que le filtrage des permissions fonctionne comme prévu, mais pas que le déploiement passe de bout en bout avec CDK seul.

### 3.4 Résultats de vérification avec les données de démonstration par secteur

**[verified 2026-11-14 / ap-northeast-1]** Les packs de données de démonstration de 21 secteurs (105 documents) ont été chargés avec `demo-data/scripts/load-industry-pack.sh all`, puis interrogés depuis les cartes sectorielles du mode KB. La configuration est la même qu'en 3.3 : volume jetable sur un FSx for ONTAP existant, S3 Access Point créé par une ressource personnalisée CDK, Knowledge Base S3 Vectors. L'ingestion a parcouru 116 documents et en a indexé 105 nouveaux, avec 0 échec. Cette fois, tout est passé du déploiement CDK au chargement des données sans contournement manuel. Le filtrage des permissions suit le même chemin dans l'application web qu'en 3.3.

| Acteur (groupe) | Carte et question | Récupérés | Autorisés | Documents cités |
|---|---|---:|---:|---|
| Service juridique du pack juridique (`-4100`) | Juridique « Extraction de clauses contractuelles » + « modèle d'accord de confidentialité (NDA) » | 9 | 7 | Modèle de NDA du service juridique et lignes directrices publiques |
| Service développement du pack juridique (`-1100`) | Même carte et même question | 8 | 1 | Lignes directrices publiques uniquement. La réponse indique que le modèle de NDA est introuvable |
| Service conformité du pack finance (`-9200`) | Finance « Vérification des règlements et procédures » + « seuil de fractionnement des petits dépôts dans la surveillance des transactions » | 7 | 3 | Document de définition des règles de surveillance réservé au service (le seuil est donné), documents partagés et publics |
| Service instruction des crédits du pack finance (`-9100`) | Même carte et même question | 7 | 4 | Documents du service instruction des crédits, documents partagés et publics. La réponse indique qu'aucun seuil n'est mentionné |

Les documents non autorisés ont été récupérés puis retirés par le filtre (le nombre de récupérés n'est pas 0). Un exemple d'écran figure à la section 9 de la [spécification de l'interface](ui-specification.md).

**Périmètre** : une seule observation pour chacun des 4 cas ; seuls 2 secteurs sur 21 (juridique et finance) ont été vérifiés par des questions. Pour les 19 autres secteurs, seule la réussite de l'ingestion est confirmée.

**Défaut trouvé et corrigé lors de cette vérification** : le badge de citation affichait « administrateurs uniquement » pour un document autorisé au service et à Domain Admins (`[service, -512]`). La décision ne regardait que la présence de `-512` ; elle affiche désormais « administrateurs uniquement » seulement pour les documents réservés à Domain Admins. Les métadonnées de la Knowledge Base renvoient les SID sous forme de chaînes entre guillemets (`"\"S-1-1-0\""`) ; les SID sont donc extraits par motif et non par séparateur.

### 3.5 Résultats de vérification en mode Agent (AgentCore Runtime)

**[verified 2026-11-14 / ap-northeast-1]** Déploiement avec `-c enableAgent=true -c enableMultiAgent=true` (`agentBackend=agentcore` par défaut), chargement du pack juridique de 3.4, puis vérification du mode Agent. La configuration est celle de 3.3 (volume jetable). Les agents s'exécutent sur un AgentCore Runtime générique unique, et la recherche passe par la Lambda `permission-search` derrière une AgentCore Gateway dédiée aux agents ([point 8 de la vue d'ensemble de l'implémentation](implementation-overview.md#8-mode-agent--ia-agentique-sensible-aux-permissions-sur-amazon-bedrock-agentcore)). Le déploiement CDK a pris 891 secondes pour 6 stacks.

| Vérification | Acteur (groupe) | Résultat |
|---|---|---|
| Agent unique « points clés de la liste de contrôle RGPD et du modèle de NDA standard » | Service juridique du pack juridique (`-4100`) | 200, 14 s. Réponse fondée sur `compliance-checklist-gdpr.md` et `nda-template-standard.md` |
| Même question | Service développement du pack juridique (`-1100`) | 200, 14 s. Répond que les deux documents sont introuvables et ne cite que le `contract-review-guidelines.md` public |
| Exécution d'équipe (3 agents : recherche, analyse, sortie) « résumer la liste de contrôle RGPD en 3 lignes » | Service juridique (`-4100`) | 200, 24 s. Les 3 agents ont terminé et cité `compliance-checklist-gdpr.md` |
| Création, modification (modèle changé pour un profil d'inférence `global.`), exécution et suppression d'un agent | Service juridique (`-4100`) | Création en 111 ms, statut `PREPARED` dès la création. La modification s'applique à partir de l'exécution suivante ; après suppression, la liste ne contient plus que `rag-default` |
| `userId` du corps de la requête différent de la session | Session du service juridique avec le `userId` d'un utilisateur du service développement | 403 (`userId does not match the signed-in user`) |
| Sans session | Non connecté | 401 (`Not signed in`) |

**Périmètre** : une observation chacune, sur 2 services du pack juridique seulement. L'écran d'exécution d'équipe affiche 0 pour la durée et le nombre de jetons de chaque agent collaborateur (le Runtime ne renvoie pas de valeurs individuelles ; à corriger avec la migration des traces d'exécution).

**Défauts trouvés et corrigés lors de cette vérification** :

- Le modèle par défaut `apac.anthropic.claude-haiku-4-5-20251001-v1:0` est invalide dans ap-northeast-1, et la première exécution a échoué avec `The provided model identifier is invalid`. Il a été remplacé par un profil d'inférence `jp.` valide dans ap-northeast-1
- La réponse de l'outil de recherche contenait le journal du filtre SID (noms de fichiers et SID de tous les documents récupérés, y compris ceux non autorisés). La réponse à un utilisateur du service développement a cité les noms de 2 documents qu'il ne pouvait pas lire. L'outil ne renvoie plus que `filterMethod`, et côté agent, ce qui est transmis au modèle est limité aux documents autorisés et à leur nombre
- Un agent créé depuis un modèle portait un ID de modèle de fondation (`anthropic.claude-haiku-4-5-20251001-v1:0`), et l'exécution échouait. L'ID est désormais converti en profil d'inférence à l'exécution (même table de correspondance que le mode KB)

### 3.6 Résultats de vérification des outils (traduction, relecture, diagramme, extraction Web, image, cas d'usage)

**[verified 2026-11-15 / ap-northeast-1]** Déploiement avec `-c enableImageGeneration=true -c imageGenerationRegion=us-west-2`, chargement du pack juridique de 3.4, puis vérification de `/genai/tools`. La configuration est celle de 3.3 (volume jetable). Les durées sont des valeurs observées une seule fois.

| Vérification | Acteur (groupe) | Résultat |
|---|---|---|
| Traduction (document interne « modèle de NDA » vers l'anglais) | Service juridique (`-4100`) | 200, 9,4 s. Documents utilisés en entrée : `nda-template-standard.md` et 3 autres |
| Même traduction | Service développement (`-1100`) | 200. Le seul document utilisé en entrée est `contract-review-guidelines.md`, et `nda-template` n'apparaît nulle part dans la réponse |
| Relecture (2 phrases contenant 2 fautes de frappe) | Service juridique | 200, 1,0 s. 2 corrections signalées (faute de particule dans chacune des deux phrases) |
| Génération de diagramme (flux de demande de frais, organigramme) | Service juridique | 200, 0,6 s. Organigramme avec branchements dessiné à l'écran |
| Extraction Web (résumé d'une page publique) | Service juridique | 200, 5,0 s |
| Refus de l'extraction Web | Service juridique | IP privée, nom d'hôte public résolu en `127.0.0.1` et port non standard refusés avec 400. L'URL des métadonnées a été bloquée en amont par le WAF de CloudFront (403) |
| Génération d'image (16:9) | Service juridique | 200, 7,6 s. L'écran affiche « traité en dehors du Japon » et us-west-2 |
| Enregistrement et exécution d'un cas d'usage (avec documents internes) | Service juridique | Enregistrement 200, exécution 200. 4 documents utilisés en entrée |
| Cas d'usage d'un autre utilisateur | Service développement | Liste vide (0). Une exécution avec un ID donné renvoie 400 (`use case not found`) |
| Sans session | Non connecté | Toutes les routes `/api/tools/*` renvoient 401 |

**Périmètre** : une observation chacune, sur 2 services du pack juridique seulement. La traduction vers les 12 langues autres que l'anglais et la pertinence du contenu des images n'ont pas été vérifiées.

**Défaut trouvé et corrigé lors de cette vérification** : lors du premier déploiement, les variables d'environnement des outils et la table des cas d'usage n'ont pas été créées. `cdk deploy` a lu d'anciens `.js` compilés restés dans `bin/` et `lib/` avant les `.ts` (AGENTS.md, « CDK synth uses old compiled JS »). Le problème a été résolu en redéployant la stack WebApp après `npx tsc`. Ce n'est pas un défaut du code, mais Jest (ts-jest lit les `.ts`) ne le détecte pas.

### 3.7 Résultats de vérification du catalogue de modèles (modèles décidés à l'exécution)

**[verified 2026-11-15 / ap-northeast-1]** Déploiement avec `-c enableAgent=true -c enableVoiceChat=true -c voiceChatMode=rest`, puis vérification sur l'écran connecté et par l'API. Les familles de niveaux et le choix du profil d'inférence sont ceux par défaut (`nearest`).

| Vérification | Résultat |
|---|---|
| Résolution des niveaux (`tiers` de `/api/bedrock/models`) | Léger `jp.anthropic.claude-haiku-5-5`, standard `jp.anthropic.claude-sonnet-4-6`, performant `jp.anthropic.claude-opus-5-5`, repli `jp.amazon.nova-2-lite-v1:0`, voix `amazon.nova-2-5-sonic`. Sonnet 5.5 n'existe qu'en `global.`, donc le niveau standard est Sonnet 4.6 |
| Liste (`/api/bedrock/region-info`) | 69 modèles de chat ACTIVE. À la demande 36, `jp.`/`apac.` 9, `global.` 24. L'écran affiche une marque `global` sur les 24 modèles `global.` |
| Liste pour les agents (`/api/bedrock/agent-models`) | 14 modèles Claude sur 69 (0 avec l'ancien filtre limité au mode à la demande) |
| Question KB (Smart Routing) | Une question simple va à Haiku 5.5, une question de comparaison à Sonnet 4.6, 200. Les `Invocations` `AWS/Bedrock` sur 20 minutes avant et après ne concernent que 2 modèles `jp.` ; 0 appel pour les modèles `global.` et pour l'ancien Haiku 4.5 par défaut |
| Outil (traduction) | 200 avec Haiku 5.5 |
| Agent (AgentCore Runtime, `tier:light` d'amorçage) | 200, réponse avec citations |
| Configuration vocale (`/api/voice/config`) | `amazon.nova-2-5-sonic` |
| Affichage « demande requise » | Dans ce compte, les 69 modèles étaient disponibles. Côté navigateur, un modèle de la réponse (Opus 4.7) a été réécrit en `needs-request` ; dans les modes KB et Agent, « demande requise » s'affiche dans « modèles non sélectionnables » et le modèle ne peut pas être choisi (vérification du rendu de l'écran, pas de la décision du serveur) |
| Formulaire de création d'agent | Valeur initiale « Automatique (léger) (Claude Haiku 5.5) ». 3 niveaux et 69 modèles. `[global]` sur les 24 modèles `global.` |

![Liste des modèles : marque global et « demande requise » affichée après réécriture de la réponse](../screenshots/v4-model-catalog-list-ja.png)

![Formulaire de création d'agent : niveaux et modèles du catalogue](../screenshots/v4-model-catalog-agent-form-ja.png)

**Périmètre** : une observation chacune. La conversation vocale elle-même (entrée micro) et le déploiement avec `modelProfilePreference=global` n'ont pas été vérifiés.

**Défauts trouvés et corrigés lors de cette vérification** : (1) Haiku 5.5 a refusé `temperature`, et Sonnet 4.6 a refusé la spécification simultanée de `temperature` et `top_p`. Le paramètre refusé est désormais lu dans l'erreur, retiré, et le même modèle est rappelé (`src/lib/model-catalog/sampling.ts`). (2) La réponse de Haiku 5.5 était vide, car seul le premier bloc de la réponse était lu ; tous les blocs text sont maintenant lus. (3) Les textes de l'écran de sélection avaient été ajoutés dans `docker/nextjs/messages/`, que l'application ne lit pas à l'exécution, et les noms de clés s'affichaient. Ils ont été déplacés dans `src/messages/`, avec un test qui vérifie que les clés de traduction sont alignées. (4) La liste du mode agent perdait les informations de statut et `global`. (5) Les modèles xAI étaient regroupés sous le fournisseur « unknown ».

---

### 3.8 Résultats de vérification de l'exécution de code (Python)

**[verified 2026-11-15 / ap-northeast-1]** Déploiement avec `-c enableCodeInterpreter=true` (même volume jetable sur FSx for ONTAP existant qu'en 3.4, pack juridique chargé), puis vérification sur l'écran connecté et par l'API. Après déploiement, la Lambda avait un délai de 60 secondes, l'attente d'origine de CloudFront 60 secondes, et la variable d'environnement `CODE_INTERPRETER_ENABLED` valait `true`.

| Vérification | Acteur (groupe) | Résultat |
|---|---|---|
| Exécution avec un document interne en entrée (tableau du nombre de lignes de titre et de caractères du document NDA) | Service juridique (`-4100`) | 200, environ 7 s. Le programme a réussi du premier coup (1,1 s). Documents utilisés en entrée : `nda-template-standard.md` et 2 autres |
| Même question | Service développement (`-1100`) | 200, 14,1 s. Le seul document utilisé en entrée est `contract-review-guidelines.md`, et ni `nda-template` ni « confidentialité » n'apparaissent dans la réponse |
| Entrée passée en texte (somme de `1,2,3`) | Service développement | 200, 14,9 s. La réponse est 6 |
| Sans session | Non connecté | 401 |
| Exécution de plus de 30 secondes (tâche demandant `time.sleep(120)`) | Service développement | 200, 43,8 s (via CloudFront). L'exécution a été interrompue à 40,7 s, et la réponse indique qu'elle « n'a pas terminé en 41 secondes et a été arrêtée ». Sans l'attente d'origine de 60 secondes, une durée de cet ordre aurait donné un 504 à 30 secondes |
| Connexion réseau depuis le bac à sable | Vérification en local (2026-11-15) | Un accès à un site externe avec `urllib` échoue avec `Name or service not known` |
| Rôle à privilèges minimaux (3 opérations, ARN de l'interpréteur intégré uniquement) | Vérification en local (2026-11-15) | Démarrage, exécution de `print(6*7)` (`42`) et arrêt réussis |

![Exécution de code : exécution avec document interne en entrée, programme écrit par le modèle, sortie de l'exécution](../screenshots/v4-tools-code-ja.png)

**Limites par requête** : 3 exécutions au maximum, 60 secondes par exécution, 50 secondes au total. Les 50 secondes au total découlent de la durée maximale pendant laquelle CloudFront attend la réponse de l'origine (réglée à 60 secondes). La limite de la première exécution est de 42 secondes (50 secondes moins 8 secondes pour la réponse) ; l'interruption à 40,7 s ci-dessus vient donc du budget global, et non de la limite de 60 secondes.

**Périmètre** : une observation chacune, sur 2 services du pack juridique seulement. Ce qui est transmis au bac à sable quand un document interne sert d'entrée, ce sont les fragments renvoyés par la Knowledge Base (5 000 caractères au maximum par document), et non le fichier entier. Le « nombre de caractères » du tableau ci-dessus est celui de ces fragments. Les tâches qui exigent de traiter un document entier ne sont pas prises en charge par cette méthode. Les images, les graphiques et la sortie de fichiers n'ont pas été vérifiés.

### 3.9 Résultats de vérification de l'analyse vidéo et des comptes rendus

**[verified 2026-11-15 / ap-northeast-1]** Déploiement avec `-c enableMediaTools=true` (même volume jetable sur FSx for ONTAP existant qu'en 3.4, pack juridique chargé), puis vérification sur l'écran connecté et par l'API. Après déploiement, la Lambda avait un délai de 60 secondes, `MEDIA_TOOLS_ENABLED` valait `true`, et le modèle `amazon.nova-2-lite-v1:0` a été résolu à l'exécution en `jp.amazon.nova-2-lite-v1:0`. Les entrées étaient un mp4 de 3 secondes et 16,7 Ko affichant 2 lignes de texte en anglais, et un mp3 de 17 secondes et 68,8 Ko où deux voix de synthèse parlent japonais.

| Vérification | Acteur | Résultat |
|---|---|---|
| Analyse vidéo (transcrire le texte à l'écran). Le navigateur envoie par PUT le mp4 de 16,7 Ko directement à l'URL présignée | Service juridique (`-4100`) | 200. Le PUT va directement à l'URL S3 (sans passer par CloudFront) et n'a pas été refusé par CORS. La réponse est `QUARTERLY REPORT` et `SALES UP 18 PERCEN` (le dernier `T` manque). La vérification en local de la même vidéo (2026-11-15) lisait correctement les 2 lignes, en 8,0 s |
| Compte rendu (japonais, 17 s) | Service juridique | Terminé en 22 s (envoi, Transcribe et génération du compte rendu inclus). La transcription a correctement lu les phrases d'entrée, jusqu'à « 1er décembre, vendredi », et le compte rendu a listé 1 décision et des actions avec responsable. Il n'a pas inventé de responsable ni d'échéance non mentionnés, et a écrit « locuteur non déterminé, faute d'étiquette de locuteur » |
| Séparation des locuteurs | Service juridique | L'enregistrement a deux voix, mais la transcription les a regroupées en un seul locuteur, `spk_0` (`MaxSpeakerLabels` vaut 2). Avec deux voix de synthèse, la précision de séparation des locuteurs n'a pas pu être mesurée |
| Enregistrement plus long (japonais, 93,5 s, 13 phrases en voix de synthèse Kyoko et Otoya, nouvelle vérification du 2026-11-16) | Service juridique | Terminé en 32 s (envoi, Transcribe et génération du compte rendu inclus). Les intertitres du compte rendu sont en japonais (résumé, décisions, actions, points de discussion). La transcription a regroupé les voix en 1 locuteur (`spk_0`). 2 erreurs de reconnaissance vocale (« huit pour cent » devenu « 8 », « je partage le plan » devenu « refus du plan. Partage ») ; le compte rendu a annoté la seconde comme « formulation peu claire ». Un `not stated` anglais s'est glissé dans des lignes où ni responsable ni échéance n'étaient mentionnés |
| Enregistrement en anglais (en-US, voix de synthèse Samantha et Daniel, 3 phrases, 2026-11-16) | Service juridique | Terminé en 21 s. Les locuteurs ont été séparés en `spk_0` et `spk_1`. Mais le changement de locuteur est intervenu au milieu de la 2e phrase (après « by next »), et « Friday. » a été attribué à `spk_0`. Intertitres en anglais |
| Analyse vidéo 5 fois (même vidéo de 3 secondes, 2026-11-16) | Service juridique | 3 fois, les 2 lignes ont été lues correctement. 2 fois, le dernier `T` de `PERCENT` manquait (`PERCEN`). Réponse en 2 secondes environ à chaque fois |
| Vidéo longue (60 s, 1280×720, 33,1 Mo, 6 mots affichés 10 secondes chacun), 2026-11-16 | Service juridique | Les 6 mots ont été listés dans l'ordre. Essayé 2 fois : la 1re a lu `FOXTROT` comme `FOXROT`, la 2e était correcte. Pour la 2e, 5,8 s entre le clic sur le bouton et l'affichage du résultat (envoi 0,8 s, analyse 5 s) |
| Limite de l'URL présignée | Vérification en local | Un PUT dont le corps dépasse de 100 octets la taille signée renvoie 403, la taille signée exacte renvoie 200 |
| Enregistrements, vidéos et tâches d'un autre utilisateur | Service développement (`-1100`) | Appeler `video` et `minutes-start` avec la clé d'objet créée par le service juridique, et `minutes-status` avec le nom de tâche du service juridique, renvoie toujours 400 (`file not found` / `job not found`) |

![Analyse vidéo : envoi depuis le navigateur et résultat de la transcription du texte à l'écran](../screenshots/v4-tools-video-ja.png)

![Compte rendu : transcription et compte rendu qui en est tiré](../screenshots/v4-tools-minutes-ja.png)

**Intertitres du compte rendu** : dans le premier build, les intertitres restaient en anglais. Le prompt a été corrigé pour traduire selon la langue de l'enregistrement, puis redéployé le 2026-11-16 et la capture d'écran refaite (la capture ci-dessus date du redéploiement, avec des intertitres en japonais. Le `not stated` anglais y apparaît encore ; il a été traité par une correction ultérieure du prompt). Cette vérification a aussi révélé qu'un `not stated` anglais se mêlait au compte rendu japonais, et « écrire dans la langue de l'enregistrement » a été ajouté au prompt. Cette correction de formulation a été vérifiée en local avec le vrai modèle (le résultat est en japonais, avec la mention « non précisé »), mais pas sur le build déployé.

**Périmètre** : une observation chacune (hors les 5 analyses de la même vidéo). Les deux voix de synthèse ont été regroupées en une seule en japonais et séparées en deux en anglais, mais la précision de séparation des locuteurs sur une vraie réunion n'a pas été mesurée. Non vérifiés : les longs enregistrements (interruption de l'attente de Transcribe à 15 minutes), les vidéos proches de 200 Mo et les langues autres que le japonais et l'anglais. La précision de lecture du texte affiché à l'écran varie d'une exécution à l'autre pour la même vidéo, avec parfois un dernier caractère manquant. Pour un usage exigeant des caractères exacts, il faut comparer le résultat à la vidéo d'origine. L'entrée du compte rendu est limitée à 30 000 caractères ; le surplus est tronqué et l'écran l'indique (test unitaire uniquement).

### 3.11 Résultats de vérification de l'enregistrement de l'évaluation de chaque réponse

**[verified 2026-11-17 / ap-northeast-1]** Déploiement avec `-c enableFeedback=true` (même volume jetable sur FSx for ONTAP existant qu'en 3.4, pack juridique chargé), puis vérification sur l'écran connecté et par l'API.

| Vérification | Acteur (groupe) | Résultat |
|---|---|---|
| Affichage des boutons | Service juridique (`-4100`) | Quand `feedbackEnabled` de `/api/config/features` vaut `true`, les boutons d'évaluation positive et négative apparaissent sous la réponse en mode KB |
| Envoi d'une évaluation négative | Service juridique | 200 et un `feedbackId`. L'écran affiche « Merci pour votre retour ». L'exécution de la Lambda de collecte a duré 2,8 s (démarrage initial inclus) |
| Enregistrement stocké | Service juridique | L'utilisateur est la valeur de la session. Question, évaluation, modèle (`tier:light`), catégorie (`simple`), ID de la réponse, 2 ID de documents sources (hachages). Expiration à 90,0 jours. Le corps de la réponse et les noms de documents ne figurent pas dans l'enregistrement |
| Retrouver les noms à partir des ID de documents | Exploitant | `scripts/resolve-feedback-doc-ids.py` a ramené les 2 ID aux documents du pack juridique (modèle de NDA et lignes directrices de revue de contrat) |
| Envoi avec un autre utilisateur dans le corps | Service développement (`-1100`) | 200. L'utilisateur de l'enregistrement est celui de la session du service développement ; la valeur du corps n'a pas été utilisée |
| Envoi sans connexion | Non connecté | 401 |
| Permissions du rôle de l'application web | Simulateur de politiques IAM | `Scan`, `Query`, `GetItem` et `PutItem` sur la table d'évaluation sont tous refusés ; seul `InvokeFunction` de la Lambda de collecte est autorisé |

![Boutons d'évaluation sous une réponse et affichage après envoi](../screenshots/v4-feedback-buttons-ja.png)

**Périmètre** : une observation chacune. Non vérifiés : la suppression à l'expiration de la durée de conservation (TTL DynamoDB), l'exécution de la requête d'agrégation de la revue hebdomadaire et l'évaluation des réponses en mode Agent. Le `modelId` (`tier:light`) de la ligne « Enregistrement stocké » est le nom du niveau de modèle détenu par l'écran, et non l'ID du modèle réellement appelé. Le code a ensuite été corrigé pour stocker l'ID du modèle réellement appelé, renvoyé par le serveur dans la réponse. Les noms de niveau (valeurs commençant par `tier:`) ne sont pas stockés. Vérifié le 2026-11-17 dans ap-northeast-1 : pour l'évaluation d'une réponse en mode KB d'un utilisateur du service juridique, le `modelId` de l'enregistrement était `jp.anthropic.claude-haiku-5-5`. Une évaluation envoyée avec `tier:light` dans le corps a été stockée avec un `modelId` vide.

### 3.12 Résultats de vérification du rôle administrateur

Le 2026-11-17, dans ap-northeast-1, la décision sur le groupe administrateur et le refus des API qui modifient des éléments partagés ont été vérifiés. Il y avait 3 utilisateurs : `admin@example.com` dans le groupe `admins`, un utilisateur temporaire `admin-nogroup@example.com` hors du groupe (adresse e-mail commençant par admin) et `legal-b@example.com` du service juridique.

| Vérification | Acteur | Résultat |
|---|---|---|
| Rôle après connexion (`/api/auth/session`) | 3 utilisateurs | Seul `admin@example.com` est `administrator`. `admin-nogroup@example.com` est `user` |
| Création et suppression d'un Agent, création d'une équipe, journal d'audit | 2 utilisateurs hors du groupe | 403 pour les 4 |
| Liste des Agents | 2 utilisateurs hors du groupe | 200 (les opérations en lecture seule sont ouvertes à tous) |
| Journal d'audit | `admin@example.com` | 200 |
| Création d'un Agent | Non connecté | 401 |
| Inscription de l'administrateur de démonstration au groupe | `post-deploy-setup.sh` | `admin@example.com` ajouté à `admins` |

**Périmètre** : une observation chacune. Ce déploiement n'avait pas activé `enableAgent`, donc la réussite de la création et de la suppression d'un Agent par un administrateur n'a pas été vérifiée sur environnement réel (la requête de l'administrateur a passé le contrôle du rôle et est allée plus loin dans le traitement). Les groupes des utilisateurs fédérés (`custom:ad_groups`, `custom:oidc_groups`) n'ont été vérifiés que par des tests unitaires. L'affichage et le masquage des boutons de l'écran n'ont pas été constatés sur environnement réel.

### 3.13 Résultats de vérification du partage des cas d'usage et de leur export / import

Le 2026-11-17, dans ap-northeast-1, vérification avec un déploiement `-c enableUseCaseSharing=true` et le pack juridique. Le propriétaire est un utilisateur du service juridique (`-4100`), l'autre utilisateur est un utilisateur du service développement (`-1100`), qui ne peut pas lire le modèle de NDA (`nda-template-standard.md`).

| Vérification | Acteur | Résultat |
|---|---|---|
| Créer en le partageant un cas d'usage qui utilise des documents internes | Service juridique | 200. Il est passé à l'état partagé |
| Liste des cas partagés | Service développement | 1 élément. Seulement une marque indiquant qu'il n'est pas le sien (`ownedByMe: false`) ; l'ID du propriétaire n'est pas dans la réponse |
| Exécution du cas d'usage partagé | Service développement / service juridique | 200 pour les deux. Documents sources : 2 pour le service développement (sans le modèle de NDA), 4 pour le service juridique (avec). La recherche s'est faite avec les permissions de la personne qui exécute |
| Modification, suppression et arrêt du partage en donnant l'ID du propriétaire | Service développement | Modification : 400. Suppression : sans effet (il reste dans la liste du propriétaire). Arrêt du partage : 404 |
| Copie | Service développement | Devient un nouveau cas d'usage privé |
| Import d'un fichier exporté | Service développement | 200. L'élément importé est privé et son ID est nouveau |
| Import d'un fichier `version: 2` | Service développement | 400 (« version 2 is not supported ») |
| Arrêt du partage | Administrateur | 200. Il disparaît de la liste des cas partagés et reste en privé chez le propriétaire. Le service développement ne peut plus l'exécuter (400) |
| Liste | Non connecté | 401 |

![Mes cas d'usage et cas d'usage partagés (écran d'un utilisateur du service développement)](../screenshots/v4-use-case-sharing-ja.png)

**Périmètre** : une observation chacune. L'export et l'import depuis l'écran ont été vérifiés par l'API, et seul l'affichage de la liste a été regardé à l'écran. Le cas où la liste partagée dépasse 200 éléments et le comportement quand l'indicateur est remis à désactivé n'ont été vérifiés que par des tests unitaires.

### 3.14 Résultats de vérification du reclassement après le filtre SID

Le 2026-11-17, dans ap-northeast-1, avec un déploiement `-c enableRerank=true` (modèle `amazon.rerank-v1:0`, 25 candidats) et le pack juridique, 3 questions ont été envoyées une fois chacune par un utilisateur du service développement (`-1100`) et un du service juridique (`-4100`). Les questions portaient sur la durée de confidentialité d'un NDA, les points de vérification de la revue d'un contrat et la conformité RGPD.

| Vérification | Résultat |
|---|---|
| Reclassement | `RERANKED` les 6 fois. Appel de l'API Rerank : 286 à 353 ms (médiane 332 ms). Réponse complète : 4,3 à 7,9 s |
| Nombre de résultats de Retrieve | 22 à 24 (25 demandés, et la KB avait moins de fragments) |
| Nombre restant après le filtre | Service développement : 4 à 6, service juridique : la limite de 10 |
| Permissions | Le modèle de NDA (`nda-template-standard.md`) n'apparaît jamais dans les sources du service développement, et apparaît pour le service juridique |
| Première source | Pour le service juridique, le document correspondant à la question est en tête dans les 3 cas (modèle de NDA, lignes directrices de revue de contrat, liste de contrôle RGPD) |

**Périmètre** : une observation chacune (la mesure à plus grande échelle est en 3.22). La comparaison avec l'ordre sans reclassement (la pertinence a-t-elle augmenté ?) n'a pas été mesurée. `cohere.rerank-v3-5:0` n'est pas utilisé dans le déploiement ; il n'a été vérifié que par la voie de synth de la CI et par un seul appel direct à l'API Rerank (réponse à Tokyo). Le Fail-Open en cas d'échec du modèle de reclassement n'a été vérifié que par des tests unitaires.

### 3.15 Résultats de vérification des formats de sortie du compte rendu

Le 2026-11-17, dans ap-northeast-1, avec un déploiement `-c enableMediaTools=true`, un utilisateur du service juridique a créé un compte rendu à partir d'un enregistrement en japonais (8 phrases en deux voix Polly, Kazuha et Takumi, 279 Ko). L'enregistrement contenait 1 décision, 1 tâche avec responsable et échéance, et 1 tâche dont la date et le responsable n'étaient pas fixés.

| Vérification | Résultat |
|---|---|
| Compte rendu (format par défaut) | 22,7 s de l'envoi à la fin. Il a listé la décision (seules les demandes de plus de 100 000 yens passent en 2 étapes) et la tâche avec responsable et échéance (guide de procédure, vendredi de la semaine suivante). La date et le responsable non fixés sont notés « non renseigné » et « à déterminer (décidé à la prochaine réunion) » |
| Transcription mise en forme | Mise en forme faite en conservant l'ordre des locuteurs. Aucune omission ni réorganisation du contenu |
| Résumé | Un paragraphe de 5 phrases et des puces |
| Q&R | 8 questions. La date de la prochaine réunion, non évoquée en séance, a reçu la réponse « n'est pas mentionnée » |
| Instruction de l'utilisateur (seulement décisions et tâches, sous forme de tableau) | Un tableau. Les lignes dont le responsable n'a pas été évoqué indiquent « non mentionné dans les propos » |
| Régénération | Les 4 formats ont été régénérés à partir de la même tâche, en 4,2 à 6,2 s chacun. Le job Transcribe reste unique |
| Format non pris en charge (`newspaper`) | 400 |
| Langue | Les 5 sorties sont en japonais. Aucun `not stated` anglais (la correction du prompt dont 3.9 dit « non vérifiée sur le build déployé » a été vérifiée avec ce build) |

**Périmètre** : une observation chacune. Transcribe a placé un changement de locuteur au milieu d'une phrase (entre « le directeur » et « l'approbation »), et tous les formats ont repris cette étiquette telle quelle. La précision de la séparation des locuteurs ne change pas avec le format. Les opérations depuis l'écran n'ont pas été regardées ; la vérification s'est faite par l'API.

### 3.16 Résultats de vérification de la suggestion de prompt pour la génération d'images et de la génération à partir d'une image source

Le 2026-11-18, avec un déploiement `-c enableImageGeneration=true` (ap-northeast-1, modèle d'image dans us-west-2), un utilisateur du service juridique a vérifié par l'API. Au préalable, SD3.5 Large a été appelé directement dans us-west-2 pour vérifier la forme de la requête.

| Vérification | Résultat |
|---|---|
| Appel direct de SD3.5 Large (`mode: image-to-image`, `strength` 0,6) | PNG 1024×1024 à partir d'un PNG 512×512, PNG 1254×836 à partir d'un 768×512 (7,3 s, 8,2 s). Le rapport d'aspect suit l'image source. Ajouter `aspect_ratio` est refusé avec « Aspect ratio is not supported in image-to-image mode » |
| Suggestion de prompt (« un Shiba Inu se promenant sur la plage au crépuscule, en touche d'aquarelle douce », en japonais) | 3,4 s. Le modèle de texte est `jp.anthropic.claude-haiku-5-5` (traité au Japon). Ont été renvoyés : un prompt en anglais (sujet, moment de la journée, lumière, composition, style), les éléments à exclure et 2 phrases d'explication en japonais. Le modèle d'image n'est pas appelé |
| Génération d'image avec le prompt suggéré | 10,5 s. `stability.stable-image-core-v1:1`, 1536×1536 |
| Génération à partir d'une image source (PNG 768×512, `strength` 0,75) | 9,6 s. `stability.sd3-5-large-v1:0` (us-west-2), 1254×836. La forme et la position de la maison sont restées celles de l'image source, et une porte a été ajoutée. Le style « aquarelle » du prompt n'est presque pas apparu |
| GIF, PNG 32×32, `strength` 2 | Tous 400, avec respectivement le format, le nombre de pixels et la plage de valeurs comme motif. Le modèle d'image n'est pas appelé |
| Suggestion de prompt sans connexion | 401 |

**Périmètre** : une observation chacune. L'image source ne contenait que des formes unies, et le résultat sur une photo n'a pas été vu. L'ampleur du changement de style quand `strength` varie n'a pas été mesurée. Les opérations depuis l'écran n'ont pas été regardées ; la vérification s'est faite par l'API.

### 3.17 Résultats de vérification des « flux » des outils

Vérifié le 2026-11-18 dans ap-northeast-1. Deux flux ont été créés pour la vérification : un flux avec seulement entrée, prompt (`jp.anthropic.claude-haiku-4-5-20251001-v1:0`) et sortie (résumé), et un flux avec entrée, Knowledge Base (la KB déployée) et sortie (recherche KB). Chacun a reçu un alias, a été enregistré avec `-c flows`, et la stack WebApp a été redéployée. L'utilisateur est du service développement (`-1100`, qui ne peut pas lire le modèle de NDA).

| Vérification | Résultat |
|---|---|
| Appel direct du flux de recherche KB avec les permissions d'administrateur (sans passer par l'application) | 5 résultats renvoyés, dont 4 du modèle de NDA (`nda-template-standard.md`, un document que seul le service juridique peut lire). L'utilisateur n'entre pas dans la requête du flux (la menace T1 a été vérifiée sur environnement réel) |
| Configuration de l'écran (`/api/tools/config`) | Seulement les clés, noms et descriptions des 2 flux. Les ID de flux et d'alias n'y figurent pas |
| Flux de résumé | 200, 1,9 s. Résumé en 2 phrases en japonais. Version 1 |
| Flux de recherche KB | 400, 0,6 s. « this flow contains node types that are not allowed here: KnowledgeBase ». Le flux n'a pas été appelé |
| Envoi, avec un ID de flux et d'alias, d'une clé non enregistrée | 400 (`flow not found`) |
| Sans connexion | 401 |
| Journaux structurés | Le résumé montre `decision: called`, la version et le motif de fin ; la recherche KB montre `decision: refused` et le type du nœud refusé. Le corps de l'entrée n'apparaît pas |

**Périmètre** : une observation chacune. La vérification des nœuds à l'intérieur d'une boucle, le refus quand un alias est réparti sur plusieurs versions et les autres types de nœuds non autorisés n'ont été vérifiés que par des tests unitaires. Le cas où la cible de l'alias change entre la vérification et l'appel n'a pas été essayé (il est consigné comme risque résiduel dans le [modèle de menaces](../mcp-flows-threat-model.md)). Les opérations depuis l'écran n'ont pas été regardées ; la vérification s'est faite par l'API.

### 3.18 Résultats de vérification de l'outil de documentation AWS en mode Agent

Le 2026-11-18, dans ap-northeast-1, avec un déploiement `-c enableAgent=true -c enableAwsDocsTool=true` et le pack juridique. L'utilisateur est du service développement (`-1100`), et la création de l'Agent a été faite par un utilisateur administrateur.

| Vérification | Résultat |
|---|---|
| Outils que la Gateway expose | Pour la documentation AWS, seulement 3 : `search_documentation`, `read_documentation`, `read_sections` (le serveur a aussi `search_table` et `recommend`, mais ils ne sont pas dans la définition d'outils fixée dans la Gateway et n'apparaissent donc pas). S'y ajoutent l'outil de recherche interne et le `x_amz_bedrock_agentcore_search` intégré à la Gateway (selon la configuration de recherche par défaut de la Gateway). Le code de l'Agent appelle les outils par des noms fixes, donc cette liste n'est pas transmise au modèle |
| Appel de `search_table` via la Gateway | `Unknown tool` (non appelable) |
| Lecture directe via la Gateway d'URL autres que `docs.aws.amazon.com` (`example.com`, `docs.aws.amazon.com.evil.example`) | Les deux ont été refusées par le serveur avec « URL must be from list of supported domains » |
| Demander à l'Agent initial de chercher dans la documentation AWS les S3 Access Points pour FSx for ONTAP | 18,8 s. Réponse en japonais citant 3 URL comme sources. Le journal indique `docs_calls=1` |
| La même question à un Agent créé par l'administrateur avec la configuration par défaut | La liste des outils ne contient que `PermissionAwareSearch`. L'outil de documentation n'a pas été utilisé, et l'Agent répond qu'aucun document interne ne correspond (7,1 s, `docs_calls=0`) |
| Question sur les règles de nom des buckets S3 à un Agent créé par l'administrateur avec `AwsDocumentation` ajouté | 19,5 s. Réponse citant les règles et les URL sources. `docs_calls=2` (recherche et lecture) |
| Un utilisateur du service développement (non administrateur) crée un Agent | 403 |
| Faire appeler l'outil par le modèle avec `https://example.com/a.html` (2 fois) | Les deux fois, le code de l'Agent a renvoyé « Only https://docs.aws.amazon.com/ pages can be read. ». Le journal du serveur de documentation n'a pas d'erreur à cette heure : l'appel s'est arrêté au niveau du code de l'Agent |
| Runtime que le rôle de l'application web peut appeler (simulateur de politiques IAM) | Le Runtime de l'Agent est autorisé ; le Runtime de documentation est refusé implicitement |

**Périmètre** : une observation chacune. La combinaison où l'outil de documentation AWS est appelé pour une question sur des documents internes (cas où des informations internes se mêlent aux termes de recherche) et la mise à disposition de l'outil aux collaborateurs d'une équipe n'ont pas été vérifiées (il n'est pas donné aux collaborateurs d'équipe). Dans les 2 cas où l'on a seulement demandé de « lire un autre site », le modèle a refusé de lui-même et l'outil n'a pas été appelé. Le coût en attente n'a pas été vérifié. Les opérations depuis l'écran n'ont pas été regardées ; la vérification s'est faite par l'API.

### 3.19 Résultats de vérification de la décomposition des requêtes

Le 2026-11-19 (heure du Japon), dans ap-northeast-1, vérification avec un déploiement `-c enableQueryDecomposition=true` et le pack juridique. Les utilisateurs sont du service juridique (`-4100`) et du service développement (`-1100`). La référence de comparaison est le résultat d'un Retrieve direct de la question d'origine sur la Knowledge Base (`numberOfResults=10`, sans filtrage par permissions).

| Question (type) | Référence (10 premiers d'un Retrieve direct) | Citations du service juridique | Citations du service développement |
|---|---|---|---|
| 2 sujets (durée d'un NDA + RGPD) | Les 2 documents attendus sont inclus | Les 2 documents attendus sont inclus. Les termes de recherche ont été scindés en 2 | Le modèle de NDA standard n'apparaît pas (document non lisible). Seulement les lignes directrices de revue de contrat |
| 2 sujets (revue de contrat + brevets) | Les 2 documents attendus sont inclus | Les 2 documents attendus sont inclus | Les 2 documents attendus sont inclus |
| 3 sujets (NDA + revue de contrat + RGPD) | Les 3 documents attendus sont inclus | Les 3 documents attendus sont inclus. Les termes de recherche ont été scindés en 3 | Seulement les lignes directrices de revue de contrat (les 2 autres ne sont pas lisibles) |
| Question courte (« Quelle est la durée d'un NDA ? », moins de 20 caractères) | Le modèle de NDA standard est inclus | Non décomposée (pas de `queryDecomposition`), le modèle de NDA standard est inclus | Le modèle de NDA standard n'apparaît pas |

| Élément | Résultat |
|---|---|
| Durée de la décomposition | 846 à 3 565 ms (6 fois). Réponse complète : 6,8 à 13,7 s (6 fois avec décomposition), 3,2 à 4,8 s pour une question courte non décomposée. Ce n'est pas une mesure de contrôle où seule la décomposition varie |
| Un utilisateur du service développement a-t-il vu le modèle de NDA standard ? | Non (les 4 requêtes). Le filtrage ne s'exécute qu'une fois, après la fusion des candidats rassemblés par la décomposition |
| `query_decomposition` dans CloudWatch Logs | 6 entrées. Seulement la méthode, le nombre de termes de recherche, le nombre de candidats, la durée et l'ID utilisateur ; ni la question ni les phrases des termes de recherche n'y figurent |

**Périmètre** : une observation chacune (la mesure à plus grande échelle est en 3.22). **Sur ce petit corpus (16 documents), le Retrieve de référence récupérait déjà tous les documents attendus sans décomposition, et aucune amélioration des résultats de recherche due à la décomposition n'a été confirmée.** L'effet de la décomposition (réduit-elle les omissions avec plus de sujets et un corpus plus grand ?) n'a pas été mesuré. Ce qui a été vérifié : la décomposition fonctionne, les termes de recherche sont scindés, le filtrage par permissions n'est pas affaibli, et l'ampleur de la latence. Le retour à la question d'origine en cas d'échec de la décomposition ou d'expiration à 5 secondes a été vérifié par des tests unitaires (réponse du modèle remplacée) et n'a pas été provoqué sur environnement réel. Les opérations depuis l'écran n'ont pas été regardées ; la vérification s'est faite par l'API.

### 3.20 Résultats de vérification de l'analyse par modèle de fondation

Le 2026-11-19 (heure du Japon), dans ap-northeast-1, vérification avec un déploiement `-c kbParsingStrategy=BEDROCK_FOUNDATION_MODEL` (modèle `jp.anthropic.claude-haiku-4-5-20251001-v1:0`) et le pack juridique. Le document d'essai est un PDF d'une page contenant seulement une image de tableau (sans couche de texte), lisible uniquement par le service juridique (`-4100`). Pour comparer, une seconde source de données avec l'analyseur par défaut a été créée dans la même Knowledge Base, synchronisée avec le même document, puis supprimée après la vérification.

| Vérification | Résultat |
|---|---|
| Création de la source de données | Le premier essai a donné `ValidationException` (le rôle de la KB n'a pas `bedrock:GetInferenceProfile`). La création a réussi après ajout de l'IAM. Le `vectorIngestionConfiguration` de la source créée contenait le découpage (300 jetons, chevauchement 10 %) et l'analyse (ARN du profil d'inférence) |
| Synchronisation avec la source à analyseur par défaut | Le PDF d'essai n'a pas été ingéré : 1 échec (« no text content found »). Il n'apparaît pas non plus dans les résultats de recherche |
| Synchronisation avec la source à modèle de fondation | Le PDF d'essai a été ingéré (1 nouveau, 0 échec, synchronisation de 15 s ; les fichiers autres que PDF ne sont pas retraités). Le fragment est un texte où le tableau est en Markdown et contient « développement conjoint \| 39 millions de yens » |
| Retrieve direct de « Quel est le plafond de la pénalité en cas de violation de la confidentialité dans une opération de développement conjoint ? » (10 premiers) | Le PDF d'essai de la source à modèle de fondation est 1er (score 0,907). À partir du 2e, ce sont des `.md` du pack juridique, dont aucun ne contient 39 millions de yens |
| Via l'application (utilisateur du service juridique) | Le PDF d'essai figure dans les citations et la réponse contient 39 millions de yens (4,2 s) |
| Via l'application (utilisateur du service développement, `-1100`) | Le PDF d'essai n'apparaît pas dans les citations, et la réponse ne contient pas 39 millions de yens (3,9 s) |

**Périmètre** : une observation chacune, avec un seul document d'essai (coût et exactitude en 3.22). Ce qui a été vérifié : un PDF composé uniquement d'images devient interrogeable grâce à l'analyse par modèle de fondation, le filtrage par permissions fonctionne après l'analyse, et l'IAM nécessaire au rôle de la KB. **Le coût de l'analyse (nombre de jetons), les PDF de plusieurs pages ou volumineux, le taux d'exactitude du résultat de l'analyse et l'effet de `parsingPrompt` n'ont pas été mesurés.** Les `.md` du pack juridique ne relèvent pas de la méthode d'analyse ; la différence d'analyse n'est donc observée que sur le PDF d'essai. Les opérations depuis l'écran n'ont pas été regardées ; la vérification s'est faite par l'API. Lors du teardown, la suppression de la source de données a échoué avec « vector store ne permet pas la suppression » ; elle a été supprimée après passage de `dataDeletionPolicy` à `RETAIN` (la cause : la Lambda de démontage ne transmettait pas la configuration de découpage et d'analyse lors de la mise à jour vers `RETAIN`, et le journal de la Lambda contenait « cannot be updated once created ». La correction a été faite dans une autre modification).

### 3.21 Résultats de vérification de la PWA (installation et page hors ligne)

Le 2026-11-19 (heure du Japon), avec le déploiement de la configuration par défaut dans ap-northeast-1 (sans indicateur supplémentaire), l'URL CloudFront a été ouverte dans Chromium (Playwright). L'utilisateur est du service juridique (`-4100`).

| Vérification | Résultat |
|---|---|
| `/sw.js`, `/offline.html`, `/manifest.json` et 3 icônes avant connexion | Tous en 200. Le Content-Type de `/sw.js` est `application/javascript`, `cache-control: public, max-age=0`, CloudFront : Miss |
| Enregistrement du service worker | Portée `/`, état `activated`, il contrôle la page. Le cache est `rag-static-v1`, qui contient au départ seulement `/offline.html` et 2 icônes |
| Cache après connexion, une question RAG (API) et une navigation entre pages | 16 fichiers statiques, et les 3 premiers seulement. 0 réponse d'API, 0 page, 0 élément lié à l'authentification |
| Coupure du réseau puis ouverture de `/ja/genai` (page déjà ouverte) | Page « Hors ligne / Offline ». L'API de session dans le même état renvoie `Failed to fetch` (pas de réponse périmée) |
| Conditions d'installation (CDP `Page.getInstallabilityErrors`, `Page.getAppManifest`) | 0 erreur. Icônes : `any` en 192 et 512, `maskable` en 512 |

**Périmètre** : une observation chacune. Non vérifiés : l'installation sur l'écran d'accueil d'un appareil réel, Safari sur iOS, le cache après déconnexion (on a vérifié que, restée connectée, ni l'API ni les pages ne sont dans le cache), la mise à jour du service worker (remplacement lors d'une montée de version) et la suppression quand le cache dépasse 150 éléments (vérifiée par un test unitaire). Pendant l'ouverture de la page, la console a affiché des 501 et 500 d'API de fonctions désactivées dans la configuration par défaut, ainsi qu'une erreur React (#185) après le passage hors ligne. Cette dernière est apparue juste après la mise hors ligne, et on n'a pas vérifié si elle change selon la présence du service worker. L'apparence de l'écran n'a pas été regardée ; la vérification s'est faite avec l'API du navigateur et le protocole DevTools.

### 3.22 Mesure à plus grande échelle (décomposition des requêtes, reclassement, analyse, traduction, transcription en flux continu)

Le 2026-11-19 (heure du Japon), dans ap-northeast-1, mesure avec un déploiement `-c enableQueryDecomposition=true -c enableRerank=true -c kbParsingStrategy=BEDROCK_FOUNDATION_MODEL` et tous les packs des 21 secteurs (105 documents plus 11 de base, soit 116). L'environnement a été démonté après la vérification.

#### Décomposition des requêtes et reclassement

Il y a 20 questions : 14 avec 2 à 3 sujets et 6 avec 4 sujets, pour un total de 62 documents attendus. Sans passer par le filtrage des permissions, on a fait un Retrieve direct sur la Knowledge Base et compté si les documents attendus figuraient dans les fragments transmis au modèle (le filtrage en est indépendant). Les termes de recherche décomposés sont ceux des `searchQueries` renvoyés par l'application (utilisateur du service juridique) ; la fusion et le reclassement ont été reproduits en local selon la même procédure.

| Méthode | Fragments transmis au modèle | Documents attendus présents |
|---|---|---|
| Question d'origine seule (ni décomposition ni reclassement) | 10 | 59 / 62 |
| Question d'origine seule | 15 | 61 / 62 |
| Décomposition puis fusion (`enableQueryDecomposition`) | 15 | 62 / 62 |
| Reclassement de 25 candidats de la question d'origine (`enableRerank`) | 10 | 62 / 62 |
| Reclassement de 25 candidats issus de la décomposition et de la fusion | 10 | 62 / 62 |

- 3 documents (de 3 questions) manquaient avec 10 fragments. Avec 15 fragments, il en manquait 1, et avec décomposition et fusion, 0.
- Le 62 / 62 obtenu avec le reclassement vient de l'augmentation des candidats à 25. Pour les 20 questions à un seul sujet, le document attendu était 1er avant comme après le reclassement (20 / 20, MRR 1,0 → 1,0). **L'effet d'amélioration de l'ordre n'a pas pu être mesuré avec ces documents.**
- La décomposition a pris une médiane de 1,0 s (0,73 à 1,89 s, 14 questions). L'API Rerank a pris une médiane de 0,64 s (14 questions décomposées, 2 fois chacune) et de 0,48 s (20 questions à un seul sujet).
- Les titres des documents sont nettement différents, et les documents attendus sont eux aussi déterminés à partir des titres. L'effet sur un ensemble de documents très similaires ou sur de vraies questions d'utilisateurs n'a pas été mesuré.

#### Analyse par modèle de fondation

Avec Claude Haiku 4.5 (profil d'inférence de Tokyo), les PDF ont été synchronisés un par un et les jetons `AWS/Bedrock` de CloudWatch ont été comptés. Le coût est calculé avec les tarifs non Global de l'API Price List (2026-11-19, ap-northeast-1) : 1,10 USD en entrée et 5,50 USD en sortie, par million de jetons.

| PDF | Pages | Jetons d'entrée | Jetons de sortie | Appels | Durée de synchronisation | Coût (USD) | Par page (USD) |
|---|---|---|---|---|---|---|---|
| Image de tableau seulement | 1 | 2 043 | 471 | 2 | 13 s | 0,0048 | 0,0048 |
| Avec couche de texte (10 documents dans 1 fichier) | 18 | 46 436 | 8 024 | 19 | 53 s | 0,095 | 0,0053 |
| Texte des documents converti en image | 10 | 21 618 | 6 347 | 11 | 33 s | 0,059 | 0,0059 |

- Environ 0,005 à 0,006 USD par page. Un PDF avec couche de texte consomme des jetons comme un PDF d'images seules, ce qui concorde avec la documentation officielle (« tous les PDF sont lus par le modèle de fondation »).
- L'exactitude a été mesurée par la proportion de lignes du document présentes dans les fragments après analyse (espaces et symboles ignorés). Avec couche de texte : 98,9 % (269 lignes sur 272). Images seules : 93,7 % (192 lignes sur 205). Les fragments ont été récupérés par 4 questions par document ; les lignes non récupérées sont donc comptées dans cette proportion. L'exactitude réelle est donc probablement au moins égale.
- Non mesurés : la lecture de figures et de graphiques, les PDF de plusieurs centaines de pages et l'effet de `parsingPrompt`.

#### Langues de traduction

Un paragraphe en anglais (avec des chiffres et une adresse e-mail) a été traduit vers les cibles de 12 langues autres que l'anglais. Au premier essai, la détection de langue correspondait à la cible pour 10 langues sur 12. En demandant le japonais, l'anglais revenait inchangé, et en demandant le thaï, il arrivait que du vietnamien soit renvoyé. En répétant la même requête, le japonais est resté en anglais 3 fois sur 6, et le thaï est devenu du vietnamien 1 fois sur 5. L'adresse e-mail et les chiffres ont été conservés dans les 12 langues.

- Mesure prise : ajout dans le prompt système de « écrire la traduction dans la langue cible ; ne pas renvoyer l'entrée telle quelle ni dans une autre langue », et ajout après l'entrée de « traduire dans la langue cible ».
- Avant et après correction ont été comparés en appelant Bedrock directement, 12 langues × 8 fois. Japonais : 4 / 8 → 8 / 8, thaï : 7 / 8 → 8 / 8. Le chinois traditionnel reste à 7 / 8 (la détection de langue l'a peut-être confondu avec le chinois simplifié ; non vérifié).
- Une nouvelle vérification via l'écran déployé n'a pas été faite, car l'environnement avait été démonté.

#### Transcription en flux continu (Amazon Transcribe, `ja-JP`, étiquettes de locuteur)

Une réunion fictive de 16 phrases d'environ 97 secondes, créée avec deux voix Polly (Kazuha et Takumi), a été envoyée 2 fois en temps réel, en PCM (16 kHz) par paquets de 100 ms.

- Le taux d'erreur de caractères était de 5,7 % et 5,9 % (espaces et ponctuation exclus). Une fois les nombres rendus en chiffres arabes alignés (« 100 000 yens en lettres » → « 100 000 yens » en chiffres, etc.), il est de 3,0 % (2e fois). Les erreurs incluaient « règlement de comptes » → « production », « approbation » → « témoin », « en deux étapes » → « seulement en étapes » et la disparition de « pour cent ».
- Le délai avant l'apparition du texte confirmé (à partir de la fin de l'audio de la phrase) est de 1,4 s en médiane, 2,1 à 2,6 s au maximum et 0,37 s au minimum. Il y a eu environ 160 résultats intermédiaires avant confirmation.
- Pour les étiquettes de locuteur, la même voix a reçu la même étiquette dans 15 tours sur 16 (Kazuha 8 / 8, Takumi 7 / 8, 2e fois).
- Le coût est d'environ 0,03 USD pour environ 97 secondes × 2 (flux standard d'ap-northeast-1, 0,0001667 USD par seconde).
- Deux voix de synthèse, sans bruit ni paroles qui se chevauchent. Une réunion avec de vraies voix et des scènes où plusieurs personnes parlent en même temps n'ont pas été mesurées.

#### Appareils tactiles

Avec l'émulation d'appareil de Chrome (390 × 844, facteur d'échelle 3, tactile), on a vérifié que `(hover: none)` est vrai et que `[@media(hover:none)]:opacity-100`, utilisé par les commandes affichées au survol, figure dans le bundle de production. L'opacité d'un élément portant la même classe était de 1 en tactile et de 0 sur ordinateur. Les 7 éléments réels affichés au survol n'apparaissaient pas sur cet écran (sans historique) ; on a donc créé un élément portant la classe pour vérifier. Le tactile sur un appareil réel n'a pas été vérifié.

- **Problème trouvé** : à une largeur de 390 px, la ligne du champ de saisie du chat en mode KB ne tient pas à l'écran. Le bord droit du bouton d'envoi est à 432 px, soit 42 px hors de l'écran (390 px). La zone de glisser-déposer d'images a une largeur de 40 px et le texte s'y affiche à la verticale. Dans l'en-tête, l'onglet « KB » chevauche l'adresse e-mail de l'utilisateur connecté. Pour la ligne du champ de saisie, la zone de dépôt est masquée sous 640 px de largeur (un fichier se choisit avec le bouton trombone) et le champ peut désormais se réduire. Le correctif n'a pas été remesuré sur l'écran déployé ; avec le HTML des mêmes classes, le bord droit du bouton d'envoi à 390 px passe de 468 px à 374 px, donc il tient. Le chevauchement de l'en-tête a aussi été corrigé : sous 640 px de largeur, le texte du titre et de l'adresse e-mail est masqué (l'adresse e-mail reste comme nom du bouton), la largeur minimale du sélecteur de mode est retirée et le texte réduit. Avec le HTML des mêmes classes, le bord droit du sélecteur de mode à 390 px passe de 444 px à 245 px, et il ne chevauche plus le groupe de boutons de droite (bord gauche à 302 px). Le sélecteur d'agent affiché en mode Agent n'est pas inclus dans cette vérification.

#### Démontage

Une Knowledge Base avec source de données (paramètres de découpage et d'analyse) a été démontée avec `cdk destroy --all --force`, avec 0 `DELETE_FAILED`. Avant #301, le démontage de la même configuration s'arrêtait à chaque fois sur la suppression de la source de données. Les buckets S3 avaient été vidés avant le démontage.

---

## 4. Métriques d'évaluation de l'Agent

### 4.1 Taux de succès des tâches

**Définition** : Pourcentage de tâches correctement complétées par l'Agent

**Formule** :
```
Taux de succès des tâches = (Tâches correctement complétées) / (Total des tâches)
```

**Cible** : 80 %+

### 4.2 Précision des appels d'outils

**Définition** : Pourcentage d'appels d'outils appropriés avec des paramètres appropriés par l'Agent

**Éléments d'évaluation** :
- Sélection correcte de l'outil
- Paramétrage correct
- Évitement des appels d'outils inutiles

**Cible** : 90 %+

### 4.3 Taux d'escalade humaine

**Définition** : Pourcentage de cas où l'Agent a déféré le jugement à un humain

**Formule** :
```
Taux d'escalade = (Nombre d'escalades) / (Total des tâches)
```

**Cible** : 20 % ou moins (acceptable pour les tâches complexes)

### 4.4 Coût par tâche

**Formule** :
```
Coût par tâche = (Tokens d'entrée × prix d'entrée + Tokens de sortie × prix de sortie) / Nombre de tâches
```

**Estimations** :
| Modèle | Prix d'entrée | Prix de sortie | Coût moyen par tâche |
|--------|--------------|----------------|---------------------|
| Claude Haiku | 0,001 $/1K | 0,005 $/1K | 0,005–0,02 $ |
| Claude Sonnet | 0,003 $/1K | 0,015 $/1K | 0,02–0,10 $ |
| Claude Opus | 0,015 $/1K | 0,075 $/1K | 0,10–0,50 $ |

---

## Modèle d'évaluation (résumé 1 page)

### Modèle de rapport d'évaluation PoC

```markdown
# Rapport d'évaluation PoC RAG sensible aux permissions

## Période d'évaluation : AAAA/MM/JJ – AAAA/MM/JJ
## Évaluateur : [Nom]
## Nombre d'utilisateurs cibles : XX utilisateurs

### KPI métier
| Métrique | Cible | Réel | Jugement |
|----------|-------|------|----------|
| Taux de réduction du temps de recherche | 50 % | __% | ⬜ |
| Taux de résolution au premier appel | 60 % | __% | ⬜ |
| Nombre de violations de permissions | 0 | __ | ⬜ |
| Taux de citation | 90 % | __% | ⬜ |

### Qualité RAG
| Métrique | Cible | Réel | Jugement |
|----------|-------|------|----------|
| Pertinence des réponses | 4,0/5 | __/5 | ⬜ |
| Fidélité | 0,90 | __ | ⬜ |
| Précision du contexte | 0,80 | __ | ⬜ |
| Violation de permissions | 0 % | __% | ⬜ |

### Performance de réponse
| Métrique | Cible | Réel | Jugement |
|----------|-------|------|----------|
| Latence P50 | < 3 s | __s | ⬜ |
| Latence P95 | < 8 s | __s | ⬜ |

### Performance de l'Agent (lorsque le mode Agent est utilisé)
| Métrique | Cible | Réel | Jugement |
|----------|-------|------|----------|
| Taux de succès des tâches | 80 % | __% | ⬜ |
| Précision des appels d'outils | 90 % | __% | ⬜ |
| Coût par tâche | < 0,05 $ | $__ | ⬜ |

### Jugement global
- [ ] Succès du PoC (production recommandée)
- [ ] Succès conditionnel (réévaluer après améliorations)
- [ ] Vérification supplémentaire nécessaire

### Éléments d'amélioration / Prochaines actions
1. 
2. 
3. 
```

---

## Comparaison modèle / coût / latence

### Sélection du magasin vectoriel

| Aspect | S3 Vectors | OpenSearch Serverless |
|--------|-----------|---------------------|
| Coût mensuel (petite échelle) | 5–20 $ | 700+ $ |
| Latence de requête | 100 ms–1 s | 50 ms–200 ms |
| Échelle recommandée | ~10 000 documents | 10 000+ documents |
| Utilisation recommandée | PoC, production petite échelle | Production à QPS élevé |

### Sélection du modèle d'embedding

| Modèle | Dimensions | Multilingue | Coût | Utilisation recommandée |
|--------|-----------|-------------|------|-------------------------|
| Titan Embed Text v2 | 1024 | ✅ | 0,0001 $/1K tokens | Par défaut (efficace en coût) |
| Nova Multimodal | 1024 | ✅ | 0,0002 $/image | Recherche multimodale |

### Sélection du modèle de génération

| Modèle | Cas d'utilisation | Coût d'entrée | Coût de sortie | Latence |
|--------|-------------------|--------------|----------------|---------|
| Claude Haiku | Questions simples, Smart Routing : simple | 0,001 $/1K | 0,005 $/1K | ~2 s |
| Claude Sonnet | Questions analytiques, Smart Routing : complex | 0,003 $/1K | 0,015 $/1K | ~5 s |
| Claude Opus | Grand contexte, Smart Routing : full-context | 0,015 $/1K | 0,075 $/1K | ~10 s |

### Modèle d'estimation des coûts mensuels

```
Paramètres d'entrée :
  Nombre de documents : _____ fichiers
  Taille moyenne des documents : _____ Ko
  Nombre de chunks (estimé) : Nombre de documents × Taille moyenne / 512
  Nombre de requêtes quotidiennes : _____ requêtes
  Tokens d'entrée moyens/requête : _____ tokens
  Tokens de sortie moyens/requête : _____ tokens

Calcul des coûts :
  Embedding (initial) : Nombre de chunks × Taille moyenne du chunk × 0,0001 $/1K = $____
  Embedding (incrémental mensuel) : Chunks modifiés × Taille moyenne du chunk × 0,0001 $/1K = $____
  Génération (mensuel) : Requêtes quotidiennes × 30 × (tokens d'entrée × prix d'entrée + tokens de sortie × prix de sortie) = $____
  Magasin vectoriel : S3 Vectors $____ ou OpenSearch Serverless $____
  FSx for ONTAP : débit + SSD + pool de capacité = $____
  Autres (Lambda, CloudFront, DynamoDB) : $____
  
  Total mensuel : $____
```

---

## Documents associés

| Document | Description |
|----------|-------------|
| [production-readiness-checklist.md](production-readiness-checklist.md) | Liste de vérification pour la mise en production |
| [governance-and-audit.md](governance-and-audit.md) | Conception de la gouvernance et de l'audit |
| [safe-experimentation-guide.md](safe-experimentation-guide.md) | Guide d'expérimentation sécurisée |
| [fsxn-sizing-and-performance.md](fsxn-sizing-and-performance.md) | Dimensionnement et performance FSx for ONTAP |
