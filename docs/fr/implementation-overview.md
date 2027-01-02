# Système RAG sensible aux permissions — Vue d'ensemble de l'implémentation

**🌐 Language:** [日本語](../implementation-overview.md) | [English](../en/implementation-overview.md) | [한국어](../ko/implementation-overview.md) | [简体中文](../zh-CN/implementation-overview.md) | [繁體中文](../zh-TW/implementation-overview.md) | **Français** | [Deutsch](../de/implementation-overview.md) | [Español](../es/implementation-overview.md)

**Date de création** : 2026-03-25 (mise à jour v4.2.0 : 2026-05-28)  
**Version** : 4.2.0

---

## Vue d'ensemble

Ce système est un chatbot RAG (Retrieval-Augmented Generation) qui combine Amazon FSx for NetApp ONTAP avec Amazon Bedrock, fournissant un filtrage basé sur les permissions d'accès aux fichiers (SID). Il gère les informations ACL NTFS par utilisateur comme métadonnées et filtre les résultats de recherche en temps réel, permettant une recherche de documents sécurisée et une génération de réponses par IA.

Toute l'infrastructure est définie avec AWS CDK (TypeScript) et peut être déployée en une seule fois avec `npx cdk deploy --all`.

---

## 1. Application chatbot — Chatbot RAG Next.js sur AWS Lambda

### Détails d'implémentation

Une application chatbot RAG construite avec Next.js 15 (App Router) est exécutée de manière serverless via AWS Lambda Web Adapter.

### Architecture

```
Navigateur → CloudFront → Lambda Function URL → Lambda Web Adapter → Next.js (standalone)
```

### Stack technologique

| Couche | Technologie |
|--------|-----------|
| Framework | Next.js 15 (App Router, standalone output) |
| UI | React 18 + Tailwind CSS |
| Authentification | Amazon Cognito (JWT) |
| IA/RAG | Amazon Bedrock Knowledge Base Retrieve API + Converse API |
| Runtime | Lambda Web Adapter (Rust) + Docker Container |
| CDN | Amazon CloudFront |

### Fonctionnalités clés

- **Recherche RAG** : Effectue une recherche vectorielle via Bedrock Knowledge Base et génère des réponses en référençant les documents pertinents
- **Filtrage SID** : Filtre les résultats de recherche basé sur les informations SID de l'utilisateur (détaillé dans la section 7)
- **Basculement mode KB/Agent** : Basculez entre le mode KB (recherche de documents) et le mode Agent (raisonnement multi-étapes) via le toggle dans l'en-tête
- **Interface orientée tâches basée sur des cartes** : Avant de commencer un chat, le mode KB affiche des cartes spécifiques (recherche de documents, création de résumés, génération de quiz, etc.) et le mode Agent affiche des cartes de workflow (analyse financière, gestion de projet, etc.) en grille. Supporte la gestion des favoris et le filtrage par catégorie
- **Mode Agent (AgentCore Runtime)** : des agents Strands Agents sur Amazon Bedrock AgentCore Runtime ne lisent les documents que via un outil de recherche sensible aux permissions derrière AgentCore Gateway (raisonnement multi-étapes avec filtrage SID, voir section 8)
- **Support multilingue** : 8 langues — japonais, anglais, coréen, chinois (simplifié/traditionnel), français, allemand et espagnol
- **Affichage des citations** : Affiche les informations sources des documents utilisés comme base des réponses
- **Authentification Cognito** : Connexion/déconnexion et gestion de session

### Stack CDK

`DemoWebAppStack` (`lib/stacks/demo/demo-webapp-stack.ts`) crée les ressources suivantes :
- Lambda DockerImageFunction (image ECR, 1024 Mo de mémoire, timeout de 30 secondes)
- Lambda Function URL (authentification IAM)
- Distribution CloudFront (OAC + restriction géographique + intégration WAF)
- Bucket S3 pour les logs d'accès CloudFront

---

## 2. AWS WAF — Protection via IP et informations géographiques

### Détails d'implémentation

Un WebACL WAFv2 pour CloudFront est déployé dans `us-east-1`, protégeant l'application avec plusieurs règles de sécurité.

### Configuration des règles WAF (par priorité)

| Priorité | Nom de la règle | Type | Description |
|----------|----------------|------|-------------|
| 100 | RateLimit | Personnalisé | Bloque au-delà de 3 000 requêtes par IP en 5 minutes |
| 200 | AWSIPReputationList | AWS Managed | Bloque les IP malveillantes des botnets, sources DDoS, etc. |
| 300 | AWSCommonRuleSet | AWS Managed | Conforme OWASP Top 10 (XSS, LFI, RFI, etc.). Certaines règles exclues pour la compatibilité RAG |
| 400 | AWSKnownBadInputs | AWS Managed | Bloque les requêtes exploitant des vulnérabilités connues comme Log4j |
| 500 | AWSSQLiRuleSet | AWS Managed | Détecte et bloque les patterns d'attaque par injection SQL |
| 600 | IPAllowList | Personnalisé (optionnel) | Actif uniquement lorsque `allowedIps` est configuré. Bloque les IP non listées |

### Restriction géographique

Les restrictions d'accès géographique sont appliquées au niveau CloudFront (par défaut : Japon uniquement).

### Stack CDK

`DemoWafStack` (`lib/stacks/demo/demo-waf-stack.ts`) crée les ressources suivantes :
- WAFv2 WebACL (portée CLOUDFRONT, `us-east-1`)
- IP Set (lorsque `allowedIps` est configuré)

### Configuration

Contrôlé via `cdk.context.json` :
```json
{
  "allowedIps": ["203.0.113.0/24"],
  "allowedCountries": ["JP", "US"]
}
```

---

## 3. Authentification IAM — Lambda Function URL IAM Auth + CloudFront OAC

### Détails d'implémentation

L'authentification IAM (`AWS_IAM`) est configurée sur la Lambda Function URL, et CloudFront Origin Access Control (OAC) fournit le contrôle d'accès à l'origine via la signature SigV4.

### Flux d'authentification

```
Browser
  │
  ▼
CloudFront (OAC: Automatically adds SigV4 signature)
  │
  ▼
Lambda Function URL (AuthType: AWS_IAM)
  │ → Validates SigV4 signature
  │ → Allows only requests from CloudFront
  ▼
Next.js Application
  │
  ▼
Cognito JWT Validation (Application-level authentication)
```

### Couches de sécurité

| Couche | Technologie | Objectif |
|--------|-----------|---------|
| L1 : Réseau | Restriction géographique CloudFront | Restriction d'accès géographique |
| L2 : WAF | AWS WAF | Détection et blocage des patterns d'attaque |
| L3 : Auth origine | OAC (SigV4) | Empêche l'accès direct contournant CloudFront |
| L4 : Auth API | Lambda Function URL IAM Auth | Contrôle d'accès via authentification IAM |
| L5 : Auth utilisateur | Cognito JWT / SAML / OIDC | Authentification et autorisation au niveau utilisateur |
| L6 : Authz données | Filtrage SID / UID+GID | Contrôle d'accès au niveau document |

### Modes d'authentification

Le système fournit trois modes d'authentification, activés par configuration :

| Mode | Condition d'activation | Création d'utilisateur | Mappage des permissions |
|------|----------------------|----------------------|------------------------|
| E-mail/Mot de passe | Par défaut | Création manuelle par l'admin | Enregistrement SID manuel |
| SAML AD Federation | `enableAdFederation=true` | Auto à la première connexion | AD Sync Lambda (récupération SID auto) |
| OIDC/LDAP Federation | `oidcProviderConfig` spécifié | Auto à la première connexion | Identity Sync Lambda (récupération SID/UID/GID auto) |

Les modes AD Federation et OIDC/LDAP Federation réalisent le « provisionnement utilisateur sans intervention » — les permissions existantes du serveur de fichiers sont automatiquement mappées aux utilisateurs du système RAG.

> Pour plus de détails sur la sélection du mode d'authentification, l'enregistrement automatique SID/UID/GID et les paramètres d'intégration AD/OIDC/LDAP, consultez le [Guide d'authentification et de gestion des utilisateurs](../fr/auth-and-user-management.md).

### Implémentation CDK

Dans `DemoWebAppStack` :
- Crée la Function URL avec `lambda.FunctionUrlAuthType.AWS_IAM`
- Crée l'OAC avec `cloudfront.CfnOriginAccessControl` (`signingBehavior: 'always'`)
- Associe l'OAC à la Distribution en utilisant l'escape hatch L1

### Notes post-déploiement

La configuration IAM authentication + OAC ci-dessus est recommandée pour l'utilisation en production. Cependant, si des problèmes de compatibilité avec les requêtes POST (chat, etc.) surviennent dans les environnements de vérification, les ajustements manuels suivants peuvent être nécessaires :
- Changer le AuthType de Lambda Function URL à `NONE`
- Supprimer l'association OAC de CloudFront

---

## 4. Base de données vectorielle — S3 Vectors / Amazon OpenSearch Serverless

### Détails d'implémentation

La base de données vectorielle utilisée pour la recherche RAG peut être sélectionnée via le paramètre de contexte CDK `vectorStoreType` :
- **S3 Vectors** (par défaut) : Faible coût, latence sous-seconde. Utilisé directement comme vector store pour Bedrock KB
- **Amazon OpenSearch Serverless (AOSS)** : Haute performance (~10 ms), coût élevé (~700 $/mois)

### Décision de conception

Raisons du choix de S3 Vectors par défaut :
- Le coût est de quelques dollars par mois (petite échelle), significativement inférieur aux ~700 $/mois pour OpenSearch Serverless
- Supporté nativement comme vector store pour Bedrock KB
- Supporte le filtrage de métadonnées (`$eq`, `$in`, `$and`, `$or`)
- L'export en un clic de S3 Vectors vers AOSS est disponible lorsque de hautes performances sont nécessaires

Comparaison en cas de choix d'AOSS :

| Critère | S3 Vectors | AOSS | Aurora Serverless v2 (pgvector) |
|---------|-----------|------|------|
| Intégration Bedrock KB | Support natif | Support natif | Intégration personnalisée requise |
| Coût | Quelques dollars par mois (paiement à l'usage) | ~700 $/mois (minimum 2 OCU) | Dépend du coût des instances |
| Latence | Sous-seconde à 100 ms | ~10 ms | ~10 ms |
| Recherche par métadonnées | Opérateurs de filtrage supportés | Stockées dans un champ texte | Recherche flexible par requêtes SQL |
| Charge d'exploitation | Serverless (mise à l'échelle automatique) | Gestion de la capacité requise |
| Coût | Paiement à l'usage selon le volume de recherche | Facturation d'ACU minimale |
| Recherche par métadonnées | Stockées dans un champ texte | Recherche flexible par requêtes SQL |

### Configuration du vector store

Configuration S3 Vectors (par défaut) :
- Bucket vectoriel S3 Vectors + index vectoriel (1024 dimensions, cosine)
- Créés par une Lambda de ressource personnalisée (non supporté par CloudFormation)

Configuration AOSS (`vectorStoreType=opensearch-serverless`) :

| Ressource | Description |
|-----------|-------------|
| Collection | Type `VECTORSEARCH`, politique de chiffrement (clé détenue par AWS) |
| Politique réseau | Accès public (pour l'accès depuis l'API Bedrock KB) |
| Politique d'accès aux données | Rôle IAM de la KB + Lambda de création d'index + rôle EC2 Embedding |
| Index | `bedrock-knowledge-base-default-index` (knn_vector 1024 dimensions, HNSW/faiss/l2) |

### Mappage de l'index

```json
{
  "bedrock-knowledge-base-default-vector": { "type": "knn_vector", "dimension": 1024 },
  "AMAZON_BEDROCK_TEXT_CHUNK": { "type": "text" },
  "AMAZON_BEDROCK_METADATA": { "type": "text", "index": false }
}
```

### Stack CDK

`DemoAIStack` (`lib/stacks/demo/demo-ai-stack.ts`) crée les ressources suivantes :
- `vectorStoreType=s3vectors` : Bucket vectoriel S3 Vectors + index (Lambda de ressource personnalisée)
- `vectorStoreType=opensearch-serverless` : Collection OpenSearch Serverless + politiques de sécurité (chiffrement, réseau, accès aux données)
- Lambda de ressource personnalisée pour la création automatique d'index
- Bedrock Knowledge Base + source de données S3

---

## 5. Serveur d'Embedding — Montage CIFS FSx for ONTAP + écriture dans la base vectorielle

### Détails d'implémentation

Sur une instance EC2 avec un volume Amazon FSx for NetApp ONTAP monté via CIFS/SMB, un conteneur Docker lit les documents, les vectorise et les indexe dans OpenSearch Serverless (AOSS). Non utilisé dans la configuration S3 Vectors (configuration AOSS uniquement).

### Vue d'ensemble des chemins d'ingestion de données

| Chemin | Méthode | Activation CDK | Statut |
|------|--------|---------------|--------|
| Option A (par défaut) | Bucket S3 → Source de données S3 Bedrock KB | Toujours activé | ✅ |
| Option B (optionnel) | Serveur d'Embedding (montage CIFS) → Écriture directe dans le vector store | `-c enableEmbeddingServer=true` | ✅ (configuration AOSS uniquement) |
| Option C (optionnel) | S3 Access Point → Bedrock KB | Configuration manuelle après déploiement | ✅ SnapMirror supporté. Ne peut pas être attaché à un volume FlexCache Cache (l'API Amazon FSx le refuse en raison du type de volume ; une version d'ONTAP n'y change rien. [Relevé de mesure](https://github.com/Yoshiki0705/FSx-for-ONTAP-Lakehouse-Integrations/blob/main/integrations/snapmirror-flexcache-multicloud/docs/BACKLOG.md)) |

> **À propos du S3 Access Point** : StorageStack crée automatiquement un S3 Access Point pour le volume FSx for ONTAP. Selon le style de sécurité du volume (NTFS/UNIX) et l'état d'adhésion AD, un S3 AP de type utilisateur WINDOWS ou UNIX est créé. Cela peut être contrôlé explicitement via les paramètres de contexte CDK `volumeSecurityStyle`, `s3apUserType`, `s3apUserName`.

#### Conception du type d'utilisateur S3 Access Point

| Modèle | Type d'utilisateur | Source utilisateur | Style du volume | Condition |
|--------|-------------------|-------------------|----------------|-----------|
| A | WINDOWS | Utilisateur AD existant (Admin) | NTFS/UNIX | SVM joint à AD (recommandé : environnements NTFS) |
| B | WINDOWS | Nouvel utilisateur AD dédié | NTFS/UNIX | SVM joint à AD + moindre privilège |
| C | UNIX | Utilisateur UNIX existant (root) | UNIX | Non joint à AD (recommandé : environnements UNIX) |
| D | UNIX | Nouvel utilisateur UNIX dédié | UNIX | Non joint à AD + moindre privilège |

Le filtrage SID fonctionne avec la même logique (basée sur les métadonnées `.metadata.json`) pour tous les modèles et ne dépend pas du style de sécurité du volume ni du type d'utilisateur S3 AP.

### Architecture

```
+------------------+     CIFS/SMB      +------------------+
| FSx for ONTAP        |<-----------------| Embedding EC2    |
| (SVM + Volume)   |    Mount         | (m5.large)       |
| /data            |                  |                  |
+------------------+                  | Docker Container |
                                      | +--------------+ |
                                      | | embed-app    | |
                                      | | 1. Scan      | |
                                      | | 2. Chunk     | |
                                      | | 3. Embedding | |
                                      | | 4. Index     | |
                                      | +------+-------+ |
                                      +--------+---------+
                             +-----------------+-----------------+
                             v                                   v
                   +------------------+              +------------------+
                   | Bedrock          |              | OpenSearch       |
                   | Titan Embed v2   |              | Serverless       |
                   +------------------+              +------------------+
```

### Flux de traitement

1. Parcourir récursivement le répertoire monté via CIFS (fichiers texte tels que `.md`, `.txt`, `.html`)
2. Lire les informations SID (`allowed_group_sids`) depuis le `.metadata.json` de chaque document
   - Si `.metadata.json` n'existe pas et que `ENV_AUTO_METADATA=true`, récupérer automatiquement l'ACL via l'API REST ONTAP (`GET /api/protocols/file-security/permissions/{SVM_UUID}/{PATH}`), en extraire les SID et générer automatiquement `.metadata.json`
3. Découper le texte en chunks de 1000 caractères (chevauchement de 200 caractères)
4. Générer des vecteurs de 1024 dimensions avec Amazon Bedrock Titan Embed Text v2
5. Indexer dans AOSS (OpenSearch Serverless) au format compatible Bedrock KB (`AMAZON_BEDROCK_TEXT_CHUNK` + `AMAZON_BEDROCK_METADATA`)
6. Enregistrer les fichiers traités dans `processed.json` (traitement différentiel)

### Modes d'exécution

| Mode | Description | Configuration |
|------|-------------|---------------|
| Mode batch | Traite tous les fichiers une fois, puis se termine | `ENV_WATCH_MODE=false` (par défaut) |
| Mode surveillance | Détecte les modifications de fichiers et les traite automatiquement | `ENV_WATCH_MODE=true` |

En mode surveillance, la bibliothèque `chokidar` détecte en temps réel les modifications du système de fichiers (ajouts et mises à jour), puis lance automatiquement la vectorisation et l'indexation. Si une exécution périodique est nécessaire, il est également possible de démarrer périodiquement le conteneur en mode batch avec un scheduler EventBridge ou cron.

### Stack CDK

`DemoEmbeddingStack` (`lib/stacks/demo/demo-embedding-stack.ts`) crée les ressources suivantes :
- Instance EC2 (m5.large, IMDSv2 imposé)
- Dépôt ECR (pour l'image de conteneur Embedding)
- Rôle IAM (SSM, FSx, AOSS, Bedrock, ECR, Secrets Manager)
- Security group
- UserData (montage CIFS automatique + démarrage automatique de Docker)

### Code source

```
docker/embed/
+-- src/index.ts       # Main processing (Scan -> Chunk -> Embedding -> Index)
+-- src/oss-client.ts  # AOSS SigV4 signing client (IMDS auth support)
+-- Dockerfile         # node:22-slim + cifs-utils
+-- buildspec.yml      # CodeBuild build definition
+-- package.json       # AWS SDK v3, chokidar, dotenv
```

Pour plus de détails sur le serveur d'Embedding, voir [embedding-server-design.md](embedding-server-design.md).

---

## 6. Amazon Titan Text Embeddings — Modèle de vectorisation

### Détails d'implémentation

`amazon.titan-embed-text-v2:0` est utilisé pour la vectorisation des documents.

### Spécifications du modèle

| Élément | Valeur |
|------|-------|
| ID du modèle | `amazon.titan-embed-text-v2:0` |
| Dimensions vectorielles | 1024 |
| Longueur d'entrée maximale | 8 000 caractères |
| Normalisation | Activée (`normalize: true`) |

### Utilisation

| Composant | Objectif |
|-----------|---------|
| Bedrock Knowledge Base | Vectorisation lors de l'ingestion de documents depuis la source de données S3 |
| Serveur d'Embedding | Vectorisation des documents montés via CIFS (`docker/embed/src/index.ts`) |

### Appel d'Embedding

```typescript
// Bedrock InvokeModel API
const body = JSON.stringify({
  inputText: text.substring(0, 8000),
  dimensions: 1024,
  normalize: true,
});
const resp = await bedrock.send(new InvokeModelCommand({
  modelId: 'amazon.titan-embed-text-v2:0',
  contentType: 'application/json',
  accept: 'application/json',
  body: Buffer.from(body),
}));
```

### Configuration CDK

Configuration de la Knowledge Base dans `DemoAIStack` :
```typescript
embeddingModelArn: `arn:aws:bedrock:${region}::foundation-model/amazon.titan-embed-text-v2:0`
```

---

## 7. Métadonnées SID + filtrage des permissions

### Détails d'implémentation

Lors de la vectorisation des documents, les informations SID (Security Identifier) basées sur l'ACL NTFS du fichier sont attachées comme métadonnées dans les fichiers `.metadata.json`. Dans l'interface de chat, les SID de l'utilisateur connecté sont comparés aux SID de chaque document, et seuls les documents avec des SID correspondants sont inclus dans les résultats de recherche.

### Qu'est-ce qu'un SID ?

Un SID (Security Identifier) est un identifiant unique pour les principaux de sécurité (utilisateurs, groupes) dans Windows/NTFS.

```
S-1-5-21-{DomainID1}-{DomainID2}-{DomainID3}-{RID}
```

| SID | Nom | Description |
|-----|------|-------------|
| `S-1-1-0` | Everyone | Tous les utilisateurs |
| `S-1-5-21-...-512` | Domain Admins | Groupe des administrateurs du domaine |
| `S-1-5-21-...-1001` | User | Utilisateur standard |

### Fichier de métadonnées (`.metadata.json`)

Un fichier `.metadata.json` correspondant à chaque document définit la liste des SID d'accès autorisés.

```json
{
  "metadataAttributes": {
    "allowed_group_sids": ["S-1-5-21-0000000000-0000000000-0000000000-512"],
    "access_level": "confidential"
  }
}
```

### Correspondance document-SID

| Répertoire | Niveau d'accès | allowed_group_sids | Admin | Utilisateur standard |
|-----------|-------------|-------------------|-------|---------------------|
| `public/` | Public | `S-1-1-0` (Everyone) | ✅ Autorisé | ✅ Autorisé |
| `confidential/` | Confidentiel | `...-512` (Domain Admins) | ✅ Autorisé | ❌ Refusé |
| `restricted/` | Restreint | `...-1100` (Engineering) + `...-512` (DA) | ✅ Autorisé | ❌ Refusé |

### Gestion des SID utilisateur

La table DynamoDB `user-access` gère les informations SID de chaque utilisateur. Dans le JWT de l'application, l'adresse e-mail est utilisée comme `userId`.

```
DynamoDB user-access Table
+----------------------+----------------------+------------------------+
| userId (PK)          | userSID              | groupSIDs              |
+----------------------+----------------------+------------------------+
| admin@example.com    | S-1-5-21-...-500     | [S-1-5-21-...-512,     |
|                      | (Administrator)      |  S-1-1-0]              |
+----------------------+----------------------+------------------------+
| user@example.com     | S-1-5-21-...-1001    | [S-1-1-0]              |
|                      | (Regular User)       |                        |
+----------------------+----------------------+------------------------+
```

### Flux de traitement du filtrage (méthode en deux étapes)

```
User            Next.js API         DynamoDB        Bedrock KB      Converse API
  |                  |                  |                |                |
  | 1. Send query    |                  |                |                |
  |----------------->|                  |                |                |
  |                  | 2. Get user SIDs |                |                |
  |                  |----------------->|                |                |
  |                  |<-----------------|                |                |
  |                  | userSID+groupSIDs|                |                |
  |                  |                  |                |                |
  |                  | 3. Retrieve API  |                |                |
  |                  |  (vector search) |                |                |
  |                  |----------------->|--------------->|                |
  |                  |<-----------------|                |                |
  |                  | Results+metadata |                |                |
  |                  | (allowed_group   |                |                |
  |                  |  _sids)          |                |                |
  |                  |                  |                |                |
  |                  | 4. SID matching  |                |                |
  |                  |  userSIDs n      |                |                |
  |                  |  documentSIDs    |                |                |
  |                  |  Match->ALLOW    |                |                |
  |                  |  No match->DENY  |                |                |
  |                  |                  |                |                |
  |                  | 5. Converse API  |                |                |
  |                  |  (allowed docs)  |                |                |
  |                  |----------------->|--------------->|--------------->|
  |                  |<-----------------|                |                |
  |                  |                  |                |                |
  | 6. Filtered      |                  |                |                |
  |    result        |                  |                |                |
  |<-----------------|                  |                |                |
```

Raison de l'utilisation de l'API Retrieve : L'API RetrieveAndGenerate ne retourne pas les métadonnées de citation (`allowed_group_sids`), donc le filtrage SID ne fonctionne pas. L'API Retrieve retourne correctement les métadonnées, donc la méthode en deux étapes (Retrieve → filtre SID → Converse) est adoptée.

### Repli Fail-Closed

Lorsque les vérifications de permissions échouent, l'accès à tous les documents est refusé.

| Situation | Comportement |
|-----------|-------------|
| Erreur de connexion DynamoDB | Tous les documents refusés |
| Pas d'enregistrement SID utilisateur | Tous les documents refusés |
| Pas d'info SID dans les métadonnées | Document correspondant refusé |
| Pas de correspondance SID | Document correspondant refusé |
| Correspondance SID trouvée | Document correspondant autorisé |

### Décomposition de la question (optionnel)

Avec `-c enableQueryDecomposition=true` (désactivé par défaut), lorsqu'une question couvre plusieurs sujets, un modèle de texte la découpe en au plus 4 questions de recherche avant le Retrieve. Si plusieurs sujets sont réunis dans une seule question, son embedding mélange ces sujets et les chunks de certains sujets peuvent ne pas être renvoyés.

- **Traitement** : Retrieve pour la question d'origine et pour chaque question découpée (en parallèle, 5 appels au maximum) → fusion en prenant tour à tour un résultat dans chaque liste (un même texte d'un même document ne compte qu'une fois) → sur l'ensemble fusionné, le même filtre SID qu'auparavant, puis le contrôle de sécurité des chunks, puis (si activé) le reranking. Le filtre SID ne s'exécute qu'une seule fois après la fusion, donc la décision de permission est la même quel que soit le nombre de questions obtenues. Le nombre de résultats fusionnés est de 15 au plus lorsque le reranking est désactivé, et de `rerankCandidates` au plus lorsqu'il est activé
- **Pourquoi la décomposition native de Bedrock n'est pas utilisée** : `QUERY_DECOMPOSITION` (`orchestrationConfiguration.queryTransformationConfiguration`) est un paramètre de RetrieveAndGenerate, qui produit la réponse avant le filtre SID. `AgenticRetrieveStream` appartient à la Managed Knowledge Base ; on ne sait pas encore si l'ACL s'applique à chaque étape (V5 de l'[évaluation de la migration vers la Managed KB](managed-kb-migration-evaluation.md)), donc il n'est pas utilisé. Sources : [Reformulation de requêtes dans Bedrock Knowledge Bases](https://aws.amazon.com/blogs/machine-learning/amazon-bedrock-knowledge-bases-now-supports-advanced-parsing-chunking-and-query-reformulation-giving-greater-control-of-accuracy-in-rag-based-applications/), [Liste des API Retrieve](https://docs.aws.amazon.com/bedrock/latest/userguide/kb-how-retrieval.html)
- **Ce qui est transmis au modèle** : uniquement la question de l'utilisateur (encadrée par `<input>`, avec une consigne dans le system de ne pas suivre les instructions qu'elle contient). Les documents retrouvés ne sont pas transmis, donc une instruction écrite dans un document ne peut pas modifier le découpage. Les questions découpées ne servent que de termes de recherche pour Retrieve ; quelles que soient les questions produites, tous les chunks renvoyés passent par le filtre SID
- **En cas d'échec** : en cas d'erreur du modèle, de délai dépassé (5 secondes) ou de réponse illisible, la recherche se fait avec la question d'origine seule (Fail-Open ; n'affecte que la pertinence, pas les permissions). Si le Retrieve d'une question découpée échoue, seuls les résultats de cette question manquent. Si le Retrieve de la question d'origine échoue, c'est une erreur, comme auparavant
- **Cas où elle n'est pas utilisée** : les questions de moins de 20 caractères et celles pour lesquelles une image a été analysée (le résultat de l'analyse d'image entre dans la question de recherche) ne sont pas découpées
- **Coût et durée** : par question, on ajoute 1 appel au modèle de niveau léger et au plus 4 Retrieve. Le nombre de questions découpées et la durée figurent dans `metadata.queryDecomposition` de la réponse et dans les logs `query_decomposition` (qui ne contiennent ni la question ni les questions découpées)

### Reranking après le filtre (optionnel)

Avec `-c enableRerank=true` (désactivé par défaut), seuls les chunks ayant passé le filtre SID et le contrôle de sécurité des chunks sont triés par pertinence avec l'API Rerank de Bedrock, et les 10 premiers sont transmis au modèle de réponse. Le Retrieve de la Knowledge Base dispose aussi d'un paramètre de tri, mais Retrieve s'exécute avant le filtre SID ; trier à ce niveau enverrait au modèle de tri des chunks que l'utilisateur ne peut pas lire. Pour éviter cela, le tri est appelé séparément après le filtre.

| Paramètre | Valeur par défaut | Contenu |
|---|---|---|
| `rerankModelId` | `amazon.rerank-v1:0` | `cohere.rerank-v3-5:0` est aussi possible. Toute autre valeur provoque un throw au synth |
| `rerankCandidates` | `25` | Nombre de chunks renvoyés par Retrieve lorsque la fonction est activée (10 à 100). Lorsqu'elle est désactivée, 10 comme auparavant |

Si le modèle de tri renvoie une erreur ou dépasse le délai (3 secondes), les 10 premiers chunks ayant passé le filtre sont utilisés dans l'ordre de Retrieve (Fail-Open). L'entrée étant déjà filtrée, les permissions ne sont pas affectées. Les chunks non textuels, comme les images, ne sont pas triés et sont placés après les textes triés.

**[documented]** Un appel (jusqu'à 100 chunks) compte pour une unité de recherche pour la facturation ([Tarifs et unités de recherche de Rerank dans Bedrock](https://docs.aws.amazon.com/bedrock/latest/userguide/rerank-pricing.html)). D'après l'API Pricing pour ap-northeast-1 (obtenue le 2026-11-17), le tarif est de 0,001 USD par unité de recherche pour Amazon Rerank 1.0 et de 0,002 USD pour Cohere Rerank 3.5 (via AWS Marketplace). Une question en mode KB consomme une unité de recherche. **[verified 2026-11-17 / ap-northeast-1]** Les deux modèles ont répondu à l'API Rerank à Tokyo.

### Fichiers d'implémentation

| Fichier | Rôle |
|------|------|
| `docker/nextjs/src/app/api/bedrock/kb/retrieve/route.ts` | API de recherche KB + intégration du filtrage SID (support Lambda/inline) |
| `lambda/permissions/metadata-filter-handler.ts` | Lambda de filtrage des permissions basé sur les métadonnées (activé avec `-c usePermissionFilterLambda=true`) |
| `lambda/permissions/permission-filter-handler.ts` | Lambda de filtrage des permissions basé sur les ACL (pour extension future) |
| `lambda/permissions/permission-calculator.ts` | Logique de correspondance SID/ACL |
| `demo-data/scripts/setup-user-access.sh` | Script d'enregistrement des données SID utilisateur |
| `demo-data/documents/**/*.metadata.json` | Métadonnées SID des documents |

---

## 8. Mode Agent — IA agentique sensible aux permissions sur Amazon Bedrock AgentCore

### Détails d'implémentation

Les agents du mode Agent s'exécutent sur Amazon Bedrock AgentCore Runtime. Les définitions d'agent (nom, instruction, modèle, outils) sont stockées dans DynamoDB, et un Runtime générique unique reçoit la définition à chaque appel pour assembler un agent Strands Agents. La recherche de documents passe uniquement par la Lambda `permission-search` derrière AgentCore Gateway, et seuls les documents ayant passé le même filtre SID que le mode KB (`docker/nextjs/src/lib/rag-pipeline/sid-filter.ts`) sont transmis au modèle.

Le backend par défaut est `agentBackend=agentcore`. L'ancien Amazon Bedrock Agents (`CfnAgent` + Action Group) est conservé pour une version avec `-c agentBackend=bedrock-agents`, puis sera supprimé à la version suivante.

### Architecture

```
Agent Directory / écran de chat
  -> /api/bedrock/*  (la forme des réponses est inchangée ; aucun changement d'écran)
     création / édition / suppression : DynamoDB ${prefix}-agent-definitions (statut toujours PREPARED)
     exécution : InvokeAgentRuntime (définition, message et userId connecté transmis dans le payload)
  -> AgentCore Runtime (docker/agentcore-agent, Python / Strands Agents, arm64)
       Strands Agent (modèle et instruction de la définition)
       +-- search_documents(query, max_results)   <- seuls arguments visibles par le modèle
            -> SigV4 -> agent-tools Gateway (AWS_IAM, MCP)
            -> permission-search Lambda
                 +-- KB Retrieve (récupère 3 fois max_results)
                 +-- DynamoDB user-access (SID de l'utilisateur)
                 +-- filterByPermissions (sid-filter.ts, même implémentation que le mode KB)
                 +-- ne renvoie que les documents autorisés
```

Le multi-agent (`enableMultiAgent`) fonctionne avec les agents-as-tools de Strands. L'agent superviseur de l'équipe appelle chaque agent collaborateur (l'équipe par défaut en compte trois : recherche, analyse et production) comme un outil. Les définitions d'équipe se trouvent dans DynamoDB `${prefix}-agent-teams`.

### Ressources CDK (`enableAgent=true`, `agentBackend=agentcore`)

| Ressource | Description |
|-----------|-------------|
| AgentCore Runtime | `docker/agentcore-agent` est construit par CDK comme image arm64 puis déployé (`AWS::BedrockAgentCore::Runtime`) |
| agent-tools Gateway | Gateway MCP avec autorisation AWS_IAM. Seul le rôle d'exécution du Runtime peut l'appeler. Distinct du Gateway de `enableAgentCoreGateway` |
| Gateway Target `permission-search` | Expose la Lambda ci-dessous comme outil `permission_aware_search` |
| Lambda permission-search | Node.js 22 / arm64. `sid-filter.ts` est inclus avec esbuild |
| DynamoDB `agent-definitions` / `agent-teams` | Définitions des agents et des équipes. `rag-default` et `rag-default-team` sont enregistrés au premier déploiement |
| Permissions de la Lambda WebApp | `bedrock-agentcore:InvokeAgentRuntime` (ARN du Runtime et `/runtime-endpoint/*`) et lecture/écriture de la table des définitions |

### Limite des permissions

- Les arguments de l'outil visibles par le modèle sont uniquement `query` et `max_results` ; il n'y a pas de `userId`. La WebApp obtient `userId` depuis le JWT du cookie de session (`session-token`), et le code du Runtime l'ajoute à l'appel du Gateway
- Si le `userId` du corps de la requête diffère de l'utilisateur de la session, la réponse est 403 ; sans session, 401
- Un appel sans `userId` et un utilisateur sans enregistrement SID ne reçoivent aucun document (Fail-Closed)
- Le Gateway utilise l'autorisation AWS_IAM et ne peut être appelé que par le rôle d'exécution du Runtime

### Outil de documentation AWS (optionnel)

Avec `-c enableAwsDocsTool=true` (désactivé par défaut ; suppose `enableAgent=true` et `agentBackend=agentcore`, sinon throw au synth), un Agent peut rechercher et lire la documentation AWS. La raison du choix et la comparaison avec les autres options figurent dans [Choisir le premier outil à ajouter depuis un serveur MCP externe](../mcp-external-tool-selection.md).

- **Fonctionnement** : le serveur open source AWS Documentation MCP Server (`awslabs.aws-documentation-mcp-server` 1.2.6) s'exécute dans un AgentCore Runtime dédié (protocole MCP) du compte, et est ajouté comme cible de serveur MCP `aws-docs` du Gateway `agent-tools`. Le programme et ses dépendances sont figés en version dans `docker/aws-docs-mcp/requirements.txt`. Seule la partie où le serveur fonctionne par entrée/sortie standard est remplacée par `serve.py`, qui l'exécute en HTTP selon la convention MCP d'AgentCore Runtime (`0.0.0.0:8000/mcp`) ; les contrôles des outils et des domaines du paquet sont utilisés tels quels
- **Authentification** : le Gateway appelle ce Runtime avec une signature AWS (SigV4, nom de service `bedrock-agentcore`). Aucune autorisation JWT n'est ajoutée au Runtime, et seul le rôle du Gateway peut l'appeler. Ni clé d'API ni connexion « sans authentification » ne sont utilisées
- **Outils utilisables** : trois outils, `search_documentation`, `read_documentation` et `read_sections`. Leur définition est transmise au Gateway et figée (`mcpToolSchema`, `docker/aws-docs-mcp/tool-schema.json`) ; même si le serveur possède deux autres outils (`search_table`, `recommend`), le modèle ne les voit pas. Même si la description est réécrite côté serveur, la description vue par le modèle ne change pas
- **Ce qui sort de l'organisation** : les termes de recherche (200 caractères au maximum) et les URL `https://docs.aws.amazon.com/` (500 caractères au maximum). Si l'URL est autre, le code de l'Agent refuse avant l'appel, et le code du serveur effectue le même contrôle. Une question peut provoquer 6 appels au plus. La description de l'outil demande au modèle de ne pas mettre de nom d'entreprise, de nom d'utilisateur ni de contenu de document dans les termes de recherche, mais il s'agit d'une consigne et non d'une contrainte ; des informations internes peuvent encore se glisser dans les termes de recherche
- **Relation avec les documents internes** : c'est un outil distinct de `search_documents` (filtre SID), qui recherche les documents internes ; l'outil de documentation AWS ne reçoit pas les résultats de la recherche interne. La menace (T4) où une instruction écrite dans un document trouvé amènerait le modèle à appeler un autre outil est réduite par la règle commune aux Agents (les documents et les réponses des outils sont des données, pas des instructions) et par les limites ci-dessus, mais elle n'est pas supprimée
- **Journalisation** : le champ `docsCalls` de la réponse du Runtime ne contient que le nom de l'outil appelé et le nombre de caractères du résultat (l'application web ne le transmet pas à l'écran). Le nombre d'appels (`docs_calls`) est écrit dans le log du Runtime. Ni les termes de recherche ni les URL n'y figurent
- **Attribution à un Agent** : seuls les Agents dont le champ `tools` de la définition contient `AwsDocumentation` peuvent l'utiliser. L'Agent initial (`rag-default`) l'inclut. Lorsqu'un administrateur crée un Agent, l'outil n'est pas attribué par défaut ; on l'ajoute en le choisissant dans la liste des outils de l'écran d'édition (la liste n'apparaît que dans les déploiements où ce flag est activé). Il n'est pas transmis aux collaborateurs d'une équipe. Aux Agents qui ne l'incluent pas et aux déploiements où ce flag n'est pas activé, l'outil n'est pas fourni. Résultats de vérification : [évaluation](evaluation.md) 3.18
- **Tarifs** : le Runtime est facturé uniquement au temps d'utilisation (ap-northeast-1, API Pricing du 2026-11-18 : 0,0895 USD par vCPU-heure et 0,00945 USD par Go-heure de mémoire). Un appel au Gateway coûte 0,000005 USD. Je n'ai pas vérifié s'il y a une facturation pendant l'attente

### Interface orientée tâches basée sur des cartes

Des grilles de cartes spécifiques au mode sont affichées avant de commencer un chat. La configuration comprend 8 cartes pour le mode KB + 14 cartes pour le mode Agent (8 recherche + 6 production), permettant la saisie de prompts en un clic. Supporte la gestion des favoris et le filtrage par catégorie.

### Disposition de la barre latérale

AgentModeSidebar rend les paramètres système (région, choix du modèle, etc.) repliables avec CollapsiblePanel, et place WorkflowSection en haut de la barre latérale. Par défaut, les paramètres système sont dépliés en mode KB et les workflows sont dépliés en mode Agent.

### Association dynamique Agent-Card

Au clic sur une carte, AGENT_CATEGORY_MAP (10 catégories : financial, project, hr, search, presentation, approval, minutes, report, contract, onboarding) est consulté pour rechercher l'Agent correspondant ou en créer un dynamiquement, puis l'associer à la carte. L'Agent créé reçoit l'outil de recherche avec permissions (`PermissionAwareSearch`).

### Interface de workflows

Des workflows prédéfinis sont placés dans AgentModeSidebar :
- Analyse de rapports financiers
- Suivi de l'avancement des projets
- Recherche transversale dans les documents
- Vérification des politiques RH

### Fichiers d'implémentation

| Fichier | Rôle |
|------|------|
| `lib/constructs/agentcore-agents-construct.ts` | Ressources CDK du Runtime, du Gateway, de la table des définitions et de la Lambda de recherche |
| `docker/agentcore-agent/` | Agent du Runtime (`app.py` point d'entrée, `agents.py` assemblage, `gateway_client.py` SigV4 + MCP) |
| `lambda/agent-tools/permission-search/index.ts` | Outil du Gateway (KB Retrieve + filtre SID) |
| `docker/nextjs/src/lib/agent-backend/` | Stockage des définitions, appel de `InvokeAgentRuntime` et aiguillage des routes |
| `docker/nextjs/src/app/api/bedrock/agent/route.ts` | Agent API Route (aiguillage selon `agentBackend`) |
| `lib/stacks/demo/demo-ai-stack.ts` | Validation de `agentBackend` et `CfnAgent` + Action Group de l'ancien backend |
| `docker/nextjs/src/app/[locale]/genai/page.tsx` | Interface Agent (toggle de mode, workflows) |
| `docker/nextjs/src/components/bedrock/AgentModeSidebar.tsx` | Barre latérale Agent |

---

## 9. RAG par analyse d'images — Intégration de l'API Vision Bedrock

### Détails d'implémentation

Une fonctionnalité d'upload d'images est ajoutée à la saisie du chat, utilisant la capacité multimodale (API Vision) de l'API Converse de Bedrock pour analyser les images et intégrer les résultats dans le contexte de recherche KB.

### Flux de traitement

```
User → Drag & drop image or file picker
  → Validation (format: JPEG/PNG/GIF/WebP, size: ≤3MB)
  → Base64 encoding → API submission
  → Vision API (Claude 3 Haiku) image analysis
  → Analysis result + user query → KB Retrieve API
  → SID filtering → Answer generation
```

### Composants clés

| Fichier | Rôle |
|---------|------|
| `docker/nextjs/src/hooks/useImageUpload.ts` | Hook de validation des images et de conversion Base64 |
| `docker/nextjs/src/components/chat/ImageUploadZone.tsx` | Zone de glisser-déposer + sélecteur de fichiers |
| `docker/nextjs/src/components/chat/ImagePreview.tsx` | Aperçu de l'image jointe + bouton de suppression |
| `docker/nextjs/src/components/chat/ImageThumbnail.tsx` | Miniature dans le message (max 200×200 px) |
| `docker/nextjs/src/components/chat/ImageModal.tsx` | Modale d'image en taille réelle |
| `docker/nextjs/src/app/api/bedrock/kb/retrieve/route.ts` | Appel de l'API Vision (timeout de 30 secondes, repli sur le texte seul) |

### Gestion des erreurs

- Format non supporté → Affichage du message d'erreur (i18n supporté)
- Dépasse 5 Mo → Affichage du message d'erreur
- Échec de l'API Vision → Se replie sur la requête texte uniquement (n'interrompt pas l'expérience utilisateur)
- Timeout de 15 secondes de l'API Vision → Annulé via AbortController, repli

### Cycle de vie actuel des données d'image

Dans l'implémentation actuelle, le flux est entièrement sans état : les données d'image ne sont conservées durablement nulle part.

```
Browser (FileReader -> Base64 -> useState)
  -> Include in API request JSON body via POST
  -> Lambda (Buffer.from -> Bedrock Converse API -> Get text result)
  -> After response, image data is discarded by GC
```

- Aucune image n'est enregistrée dans S3, DynamoDB, etc.
- Les données d'image n'existent que dans la mémoire de la Lambda pendant le traitement de la requête
- Bedrock ne les utilise pas non plus pour l'entraînement
- Les données d'image ne sont pas enregistrées dans l'historique du chat (messages texte uniquement)
- Après un rechargement de la page, il est impossible de retrouver « sur quelle image la question portait »

### Étude pour une implémentation future — persistance des images et intégration d'AgentCore Memory

#### Contexte de l'étude

La conception actuelle sans état est appropriée en matière de confidentialité et de coût, mais comme les images ne restent pas dans l'historique du chat, on ne peut pas poursuivre un contexte du type « à propos de l'image envoyée précédemment ». La persistance des images et leur intégration au contexte de la conversation seront étudiées à l'avenir.

#### Comparaison des méthodes

| Méthode | Coût | Difficulté d'implémentation | Adéquation | Remarques |
|---------|------|---------------------------|------------|-----------|
| S3 + DynamoDB | Quelques cents par mois | Faible | Optimale | L'image est stockée dans S3, et DynamoDB associe l'ID du message à la clé S3. Se réalise avec l'infrastructure existante |
| AgentCore Memory (blob) | Inconnu (probablement élevé) | Moyenne | Excessive | `create_blob_event` permet de stocker une image en Base64, mais l'objectif principal est la gestion du contexte de conversation, pas le stockage d'images |
| AgentCore Memory (texte seul) | Faible | Moyenne | Adaptée | Seul le texte du résultat d'analyse Vision est conservé en mémoire à long terme avec la Semantic Strategy |
| Hybride (recommandé) | Faible à moyen | Moyenne | Optimale | Image stockée dans S3 + texte du résultat d'analyse Vision conservé dans AgentCore Memory |

#### Points d'attention sur AgentCore Memory

- Les charges utiles d'événement d'AgentCore Memory sont de deux types : `conversational` (texte) et `blob` (binaire)
- La Semantic Memory Strategy et la Summary Strategy extraient des faits ou des résumés à partir du texte de conversation ; elles ne permettent pas d'extraction pertinente à partir d'un binaire d'image
- Une facturation fondée sur la durée de conservation des événements (90 jours par défaut) et le volume de stockage est attendue, et stocker à chaque fois une image de 5 Mo risque de faire gonfler les coûts
- Le SDK AgentCore Memory est principalement en Python (paquet `bedrock-agentcore`) ; depuis TypeScript/Node.js, il faut utiliser directement les API de bas niveau d'AWS SDK for JavaScript v3
- AgentCore Memory est en disponibilité générale depuis juillet 2025 ; la disponibilité dans la région ap-northeast-1 reste à vérifier

#### Architecture recommandée (pour une implémentation future)

```
On image upload:
  Browser -> S3 presigned URL -> S3 bucket (image storage, with TTL)
  -> DynamoDB (messageId -> s3Key mapping)

After Vision analysis:
  Analysis result text -> AgentCore Memory create_event (conversational payload)
  -> Semantic Strategy -> Auto-extracted as long-term memory

Chat history display:
  DynamoDB -> Get s3Key -> Generate S3 presigned URL -> ImageThumbnail display

Context continuation:
  AgentCore Memory retrieve_memories -> Get past Vision analysis result text
  -> Include in LLM context for answer generation
```

Avec cette méthode, l'image elle-même est stockée à faible coût dans S3, et le texte du résultat d'analyse Vision peut servir à restaurer le contexte grâce à la recherche sémantique d'AgentCore Memory.

---

## 10. Interface de connexion Knowledge Base — Gestion Agent × KB

### Détails d'implémentation

Lors de la création ou de l'édition d'Agents dans l'Agent Directory (`/genai/agents`), une interface est fournie pour sélectionner, connecter et déconnecter les Bedrock Knowledge Bases.

### Composants clés

| Fichier | Rôle |
|---------|------|
| `docker/nextjs/src/components/agents/KBSelector.tsx` | Affichage de la liste des KB et sélection multiple (seules les KB ACTIVE sont sélectionnables) |
| `docker/nextjs/src/components/agents/ConnectedKBList.tsx` | Affichage des KB connectées dans le panneau de détail de l'Agent |
| `docker/nextjs/src/hooks/useKnowledgeBases.ts` | Hook de récupération de la liste des KB et des KB connectées |
| `docker/nextjs/src/app/api/bedrock/agent/route.ts` | Trois actions ajoutées (associate/disassociate/listAgentKBs) |

### Extensions API

Trois actions ajoutées à l'existant `/api/bedrock/agent` (pas de changements aux actions existantes) :

| Action | Description |
|--------|-------------|
| `associateKnowledgeBase` | Connecter la KB à l'Agent → PrepareAgent |
| `disassociateKnowledgeBase` | Déconnecter la KB de l'Agent → PrepareAgent |
| `listAgentKnowledgeBases` | Obtenir la liste des KB connectées à l'Agent |

---

## 11. Routage intelligent — Sélection de modèle optimisée en coût

### Détails d'implémentation

Route automatiquement les requêtes en fonction de leur complexité. Les requêtes factuelles courtes sont dirigées vers un modèle léger (Haiku), tandis que les requêtes analytiques longues sont dirigées vers un modèle haute performance (Sonnet).

### Algorithme de classification (ComplexityClassifier)

| Caractéristique | Tend vers Simple | Tend vers Complexe |
|-----------------|-----------------|-------------------|
| Nombre de caractères | ≤100 caractères (+0.3) | >100 caractères (+0.3) |
| Nombre de phrases | 1 phrase (+0.2) | Plusieurs phrases (+0.2) |
<!-- allow:source-language:start --> <!-- keywords the classifier matches literally -->
| Mots-clés analytiques | Aucun | Présents (+0.3) (比較/分析/要約/explain/compare/analyze/summarize) |
<!-- allow:source-language:end -->
| Questions multiples | Aucune | 2+ points d'interrogation (+0.2) |

Score < 0.5 → simple, ≥ 0.5 → complexe. Confiance = |score - 0.5| × 2.

### Composants clés

| Fichier | Rôle |
|---------|------|
| `docker/nextjs/src/lib/complexity-classifier.ts` | Classification de la complexité des requêtes (fonction pure) |
| `docker/nextjs/src/lib/smart-router.ts` | Décision de routage du modèle |
| `docker/nextjs/src/store/useSmartRoutingStore.ts` | Store Zustand (persistance localStorage) |
| `docker/nextjs/src/components/sidebar/RoutingToggle.tsx` | Toggle ON/OFF + affichage de la paire de modèles |
| `docker/nextjs/src/components/chat/ResponseMetadata.tsx` | Nom du modèle utilisé + badge Auto/Manual |

### Paramètres par défaut

- Smart Routing : OFF par défaut (aucun impact sur le comportement existant)
- Modèle léger : `anthropic.claude-haiku-4-5-20251001-v1:0`
- Modèle haute performance : `anthropic.claude-sonnet-4-6`

---

## 12. Monitoring et alertes — CloudWatch Dashboard + SNS Alerts + EventBridge

### Détails d'implémentation

Une fonctionnalité optionnelle activée avec `enableMonitoring=true` qui fournit un tableau de bord CloudWatch, des alertes SNS et une intégration EventBridge. L'état global du système peut être vérifié depuis un seul tableau de bord, et des notifications par e-mail sont envoyées lorsque des anomalies surviennent.

### Architecture

```
MonitoringConstruct (dans WebAppStack)
├── CloudWatch Dashboard (tableau de bord unifié)
│   ├── Lambda Overview (WebApp / PermFilter / AgentScheduler / AD Sync)
│   ├── CloudFront (nombre de requêtes, taux d'erreur, taux de cache hit)
│   ├── DynamoDB (capacité, throttling)
│   ├── Bedrock (appels API, latence)
│   ├── WAF (nombre de requêtes bloquées)
│   ├── Advanced RAG (Vision API, Smart Routing, gestion des connexions KB)
│   ├── AgentCore (conditionnel : enableAgentCoreObservability=true)
│   └── KB Ingestion Jobs (historique d'exécution)
├── CloudWatch Alarms → SNS Topic → Email
│   ├── WebApp Lambda taux d'erreur > 5%
│   ├── WebApp Lambda P99 Duration > 25 secondes
│   ├── CloudFront taux d'erreur 5xx > 1%
│   ├── DynamoDB throttling ≥ 1
│   ├── Permission Filter Lambda taux d'erreur > 10% (conditionnel)
│   ├── Vision API taux de timeout > 20%
│   └── Agent taux d'erreur d'exécution > 10% (conditionnel)
└── EventBridge Rule → SNS Topic
    └── Bedrock KB Ingestion Job FAILED
```

### Stack technologique

| Couche | Technologie |
|--------|-----------|
| Tableau de bord | CloudWatch Dashboard (rafraîchissement automatique 5 minutes) |
| Alarmes | CloudWatch Alarms (notifications dans les deux directions OK↔ALARM) |
| Notifications | SNS Topic + Email Subscription |
| Surveillance des événements | EventBridge Rule (détection d'échec KB Ingestion Job) |
| Métriques personnalisées | CloudWatch Embedded Metric Format (EMF) |
| Construct CDK | `lib/constructs/monitoring-construct.ts` |

### Métriques personnalisées (EMF)

Des métriques personnalisées sont émises dans les fonctions Lambda sous le namespace `PermissionAwareRAG/AdvancedFeatures`. Lorsque `enableMonitoring=false`, une implémentation no-op est utilisée sans impact sur les performances.

| Métrique | Dimension | Source |
|----------|-----------|--------|
| VisionApiInvocations / Timeouts / Fallbacks / Latency | Operation=vision | Lors de l'invocation de l'API Vision |
| SmartRoutingSimple / Complex / AutoSelect / ManualOverride | Operation=routing | Lors de la sélection du Smart Router |
| KbAssociateInvocations / KbDisassociateInvocations / KbMgmtErrors | Operation=kb-mgmt | Lors de l'invocation de l'API de gestion des connexions KB |

### Coût

| Ressource | Coût mensuel |
|-----------|-------------|
| CloudWatch Dashboard | $3.00 |
| CloudWatch Alarms (7) | $0.70 |
| SNS Email Notifications | Dans le niveau gratuit |
| EventBridge Rule | Dans le niveau gratuit |
| **Total** | **Environ $4/mois** |

### Stack CDK

Implémenté en tant que `MonitoringConstruct` dans `DemoWebAppStack`. Les ressources sont créées uniquement lorsque `enableMonitoring=true`.

```bash
# Déployer avec le monitoring activé
npx cdk deploy --all --app "npx ts-node bin/demo-app.ts" \
  -c enableMonitoring=true \
  -c monitoringEmail=ops@example.com

# Activer également AgentCore Observability
npx cdk deploy --all --app "npx ts-node bin/demo-app.ts" \
  -c enableMonitoring=true \
  -c monitoringEmail=ops@example.com \
  -c enableAgentCoreObservability=true
```

---

## 13. AgentCore Memory — Maintien du contexte de conversation

### Détails d'implémentation

Une fonctionnalité optionnelle activée avec `enableAgentCoreMemory=true` qui fournit une mémoire à court terme (historique de conversation en session) et une mémoire à long terme (préférences utilisateur inter-sessions, résumés et connaissances sémantiques) via Bedrock AgentCore Memory.

### Architecture

```
AIStack (CfnMemory)
├── Event Store (mémoire à court terme : historique de conversation en session, TTL 3 jours)
├── Semantic Strategy (mémoire à long terme : extraction automatique de faits/connaissances des conversations)
└── Summary Strategy (mémoire à long terme : génération automatique de résumés de conversation de session)

Next.js API Routes
├── POST/GET/DELETE /api/agentcore/memory/session — Gestion des sessions
├── POST/GET /api/agentcore/memory/event — Enregistrement/récupération d'événements
└── POST /api/agentcore/memory/search — Recherche sémantique

Flux d'authentification
├── lib/agentcore/auth.ts — Validation JWT par Cookie (pas d'accès DynamoDB)
└── actorId = userId (@ → _at_, . → _dot_ remplacement)
```

### Ressources CDK

| Ressource | Description |
|-----------|-------------|
| `CfnMemory` | Ressource AgentCore Memory (créée uniquement lorsque `enableAgent=true` ET `enableAgentCoreMemory=true`) |
| Rôle IAM Memory | Service principal `bedrock-agentcore.amazonaws.com` |
| Politique IAM Lambda | `bedrock-agentcore:CreateEvent/ListEvents/DeleteEvent/ListSessions/RetrieveMemoryRecords` (ajoutée uniquement lorsque memoryId est défini) |

### Fonctionnalités clés

- Conservation automatique de l'historique de conversation en session (mémoire à court terme, TTL 3 jours, valeur minimale)
- Extraction automatique des préférences et connaissances utilisateur inter-sessions (stratégie sémantique)
- Génération automatique de résumés de conversation de session (stratégie de résumé)
- Affichage de la liste des sessions et de la section mémoire dans la barre latérale
- Maintien du contexte de conversation en mode KB et en mode Agent
- Support i18n 8 langues (`agentcore.memory.*`, `agentcore.session.*`)

### Notes de déploiement

| Élément | Contrainte | Résolution |
|---------|-----------|------------|
| Memory Name | `^[a-zA-Z][a-zA-Z0-9_]{0,47}$` (tirets non autorisés) | `prefix.replace(/-/g, '_')` pour la conversion |
| EventExpiryDuration | Jours (min : 3, max : 3650, [CreateMemory](https://docs.aws.amazon.com/bedrock-agentcore-control/latest/APIReference/API_CreateMemory.html)) | 3 jours (valeur minimale) |
| Service Principal | `bedrock-agentcore.amazonaws.com` | Pas `bedrock.amazonaws.com` |
| Format des Tags | Map `{ key: value }` | Remplacer le format tableau par défaut de CDK avec `addPropertyOverride` |
| actorId | `[a-zA-Z0-9][a-zA-Z0-9-_/]*` | Remplacer `@` et `.` dans les adresses e-mail |

### Paramètres de contexte CDK

| Paramètre | Défaut | Description |
|-----------|--------|-------------|
| `enableAgentCoreMemory` | `false` | Activer AgentCore Memory (nécessite `enableAgent=true` comme prérequis) |

### Variables d'environnement

| Variable | Description |
|----------|-------------|
| `AGENTCORE_MEMORY_ID` | AgentCore Memory ID (sortie CDK) |
| `ENABLE_AGENTCORE_MEMORY` | Indicateur d'activation de la fonctionnalité Memory |
| `EPISODIC_MEMORY_ENABLED` | Indicateur d'activation de la mémoire épisodique (uniquement lorsque `enableEpisodicMemory=true`) |

### 13.1 Mémoire épisodique (Episodic Memory)

Fonctionnalité optionnelle activée avec `enableEpisodicMemory=true` (nécessite `enableAgentCoreMemory=true` comme prérequis). Alors que la mémoire sémantique conserve « ce que l'agent sait », la mémoire épisodique conserve « comment l'agent y est parvenu ».

#### Flux de données

1. **Création d'épisodes** : une fois la conversation terminée, un processus Background Reflection est déclenché et extrait automatiquement de la conversation des épisodes (goal, steps, actions, outcome, reflection)
2. **Recherche d'épisodes similaires** : lors de l'exécution d'une tâche, les épisodes similaires sont recherchés et les 3 premiers sont injectés dans le contexte de raisonnement
3. **Gestion des épisodes** : l'onglet « Épisodes » de MemorySection permet d'afficher la liste des épisodes, de les rechercher et de les supprimer

#### Routes API

| Route | Méthode | Description |
|-------|---------|-------------|
| `/api/agentcore/memory/episodes` | GET | Récupérer la liste des épisodes |
| `/api/agentcore/memory/episodes` | DELETE | Supprimer un épisode |
| `/api/agentcore/memory/episodes/search` | POST | Rechercher des épisodes |
| `/api/agentcore/memory/episodes/similar` | POST | Rechercher des épisodes similaires |
| `/api/agentcore/memory/episodes/reflect` | POST | Déclencher une réflexion |

#### Stratégie d'isolation des erreurs

La mémoire épisodique est conçue en « best effort ». En cas de panne, les fonctionnalités principales (chat, exécution de tâches, mémoire sémantique) sont prioritaires et la tâche est exécutée sans référence aux épisodes.

---

## 14. Intégration Agent Registry — Connexion à AWS Agent Registry

### Détails d'implémentation

Un onglet « Registry » est ajouté à l'Agent Directory (`/[locale]/genai/agents`) pour se connecter à AWS Agent Registry. Le 2026-08-06, le service est passé de l'espace de noms `bedrock-agentcore` à un espace de noms dédié `agent-registry`, et l'ancien espace de noms a pris fin le 2026-10-30 ([guide de migration](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/registry-faq.html)). Cette application n'utilise que le nouvel espace de noms. Elle permet de rechercher sémantiquement, consulter, importer et publier les ressources gérées dans l'organisation (Agents, outils, serveurs MCP, etc.).

### Architecture

```
Navigateur (onglet Registry)
  → /api/bedrock/agent-registry/search   → registry-client.ts → plan de données Agent Registry (Agent_Registry_Region)
  → /api/bedrock/agent-registry/detail   → registry-client.ts → plan de données Agent Registry
  → /api/bedrock/agent-registry/import   → registry-client.ts → plan de données Agent Registry + Bedrock Agent API (région de déploiement)
  → /api/bedrock/agent-registry/publish  → registry-client.ts → plan de contrôle Agent Registry
```

### Flux de données

1. **Flux de recherche** : l'utilisateur saisit une requête → debounce de 300 ms → `/api/bedrock/agent-registry/search` → `registry-client.ts` → `SearchDiscoverableRegistryRecords` (une requête vide renvoie la liste par ordre de récence) → affichage en grille de cartes
2. **Flux d'import** : sélection d'un enregistrement Registry → `/api/bedrock/agent-registry/import` → récupération des métadonnées avec `BatchGetDiscoverableRegistryRecord` → création d'un Agent local avec `CreateAgent` + `PrepareAgent` + `CreateAgentAlias`
3. **Flux de publication** : panneau de détail de l'Agent → « Publier dans Registry » → `/api/bedrock/agent-registry/publish` → récupération des métadonnées avec `GetAgent` → enregistrement comme enregistrement personnalisé avec `CreateRegistryRecord`, attente de la fin de la création, puis soumission avec `SubmitRegistryRecordForApproval` (en attente d'approbation ; approuvé d'emblée dans un registre à approbation automatique)

### Accès inter-régions

Selon l'annonce de la préversion, Agent Registry est disponible dans 5 régions (us-east-1, us-west-2, ap-southeast-2, ap-northeast-1, eu-west-1). Si la région de déploiement n'est pas prise en charge, le paramètre de contexte CDK `agentRegistryRegion` permet de spécifier une région prise en charge et d'obtenir un accès inter-régions.

- La variable d'environnement Lambda `AGENT_REGISTRY_REGION` contrôle la région de destination
- L'ARN de ressource de la politique IAM est limité à la région spécifiée
- En inter-régions, le délai d'expiration est de 15 secondes (au lieu de 10 secondes par défaut)

### Isolation des pannes

L'onglet Registry est isolé des autres onglets par un React Error Boundary et un store Zustand indépendant (`useRegistryStore`). Même si le service Registry est totalement indisponible, les onglets Agents, Teams, Shared et Schedules continuent de fonctionner normalement.

### Paramètres de contexte CDK

| Paramètre | Défaut | Description |
|-----------|--------|-------------|
| `enableAgentRegistry` | `false` | Activer l'intégration Agent Registry (nécessite `enableAgent=true` comme prérequis) |
| `agentRegistryRegion` | Région de déploiement | Région cible des appels à l'API Agent Registry |

### Variables d'environnement

| Variable | Description |
|----------|-------------|
| `ENABLE_AGENT_REGISTRY` | Indicateur d'activation de la fonctionnalité Registry |
| `AGENT_REGISTRY_REGION` | Région de connexion à l'API Registry |

---

## 15. Recherche RAG multimodale — Intégration d'Amazon Nova Multimodal Embeddings

### Détails d'implémentation

La fonctionnalité de recherche multimodale d'Amazon Bedrock Knowledge Bases est intégrée pour permettre une recherche intermodale sur le texte, les images, les vidéos et l'audio. Grâce au modèle Embedding Model Registry, l'ajout d'un nouveau modèle d'embedding se résume à son enregistrement dans le catalogue.

### Architecture

```
cdk.context.json                    CDK Deploy Time
  embeddingModel ──────► EmbeddingModelRegistry ──► KBConfigStrategy
  multimodalKbMode ─┘   (catalogue de modèles)     (configuration KB indépendante du modèle)
                                                          │
                              ┌───────────────────────────┤
                              ▼                           ▼
                    KB: Text-Only              KB: Multimodal
                    (titan-text-v2)            (nova-multimodal)
                              │                           │
                              └─────────┬─────────────────┘
                                        ▼
                              KBQueryRouter (en mode Dual KB)
                                        │
                              SearchService → PermissionFilter → MediaPreviewService
```

### Modèles de configuration de déploiement

| Combinaison de paramètres | Configuration KB | Modèle d'embedding |
|---|---|---|
| `embeddingModel` non défini / `titan-text-v2` | KB unique (texte uniquement) | titan-embed-text-v2:0 (1024dim) |
| `embeddingModel: nova-multimodal` | KB unique (multimodale) | Nova Multimodal Embeddings |
| `multimodalKbMode: dual` | 2 KB exploitées en parallèle | titan-text-v2 + nova-multimodal |

### Paramètres CDK

| Paramètre | Défaut | Description |
|-----------|--------|-------------|
| `embeddingModel` | `titan-text-v2` | Modèle d'embedding de la KB. Le modifier exige de recréer la KB et de réingérer toutes les données |
| `multimodalKbMode` | `replace` | `replace` (KB unique) ou `dual` (KB texte uniquement + KB multimodale en parallèle) |

### Variables d'environnement

| Variable | Description |
|----------|-------------|
| `EMBEDDING_MODEL` | ID du modèle d'embedding utilisé |
| `MULTIMODAL_ENABLED` | Activation/désactivation de la fonctionnalité multimodale |
| `EMBEDDING_MODEL_DISPLAY_NAME` | Nom du modèle affiché dans l'interface |
| `DUAL_KB_MODE` | Activation/désactivation du mode Dual KB |
| `BEDROCK_KB_ID_TEXT` | ID de la KB texte uniquement (mode Dual) |
| `BEDROCK_KB_ID_MULTIMODAL` | ID de la KB multimodale (mode Dual) |

---

## 16. Guardrails Organizational Safeguards — Extension de Bedrock Guardrails

### Détails d'implémentation

L'intégration Bedrock Guardrails existante (paramètre `enableGuardrails`) est étendue. Le paramètre CDK `guardrailsConfig` permet de configurer en détail l'intensité des filtres de contenu, les politiques de sujets et la détection des PII. L'implémentation couvre aussi la détection et l'affichage des Organizational Safeguards d'AWS Organizations, l'affichage d'un GuardrailsStatusBadge dans les réponses du chat, l'intégration des journaux d'intervention, des métriques et du tableau de bord CloudWatch, ainsi qu'un GuardrailsAdminPanel destiné aux administrateurs.

### Architecture

```
cdk.context.json                    CDK Deploy Time
  enableGuardrails ──────► buildGuardrailProps() ──► CfnGuardrail (Standalone)
  guardrailsConfig ──┘     (fonction de conversion pure) │
                                                       ├─► GUARDRAIL_ID → variable d'environnement Lambda
                                                       └─► MonitoringConstruct Props

Runtime (Lambda / Next.js)
  User Input ──► Bedrock API (with guardrailIdentifier)
                    │
                    ├─► Vérification Standalone Guardrails
                    └─► Vérification Organizational Safeguards (appliquée automatiquement)
                    │
                    ▼
              guardrailTrace
                    │
        ┌───────────┼───────────┐
        ▼           ▼           ▼
  parseGuardrailTrace  logIntervention  emitMetrics (EMF)
        │                                    │
        ▼                                    ▼
  GuardrailResult ──► Frontend          CloudWatch Metrics
        │                                    │
        ├─► GuardrailsStatusBadge       Dashboard + Alarm
        └─► GuardrailsAdminPanel
```

### Stratégie de gestion des erreurs Fail-Open

En cas de panne du service Guardrails, la stratégie Fail-Open est adoptée afin de privilégier la disponibilité de la fonction de chat.

| Scénario d'erreur | Comportement du backend | Affichage du frontend |
|---|---|---|
| Délai d'expiration de l'API Guardrails (plus de 5 s) | Vérification ignorée, la réponse du modèle est renvoyée telle quelle | Badge ⚠️ Vérification impossible |
| Erreur 5xx de l'API Guardrails | Vérification ignorée, erreur consignée dans les journaux | Badge ⚠️ Vérification impossible |
| Échec de l'API de détection des Org Safeguards | Seules les informations Standalone sont renvoyées | « Garde-fous de l'organisation : vérification impossible » |
| Échec de l'envoi des métriques EMF | Erreur consignée, le chat continue | Aucun impact |

### Paramètres CDK

| Paramètre | Défaut | Description |
|-----------|--------|-------------|
| `enableGuardrails` | `false` | Activer Bedrock Guardrails |
| `guardrailsConfig` | *(aucun)* | Configuration détaillée de Guardrails (`contentFilters`, `topicPolicies`, `piiConfig`, `contextualGrounding`) |

### Variables d'environnement

| Variable | Description |
|----------|-------------|
| `GUARDRAILS_ENABLED` | Activation/désactivation de la fonctionnalité Guardrails |
| `GUARDRAIL_ID` | ID du Guardrail créé |
| `GUARDRAIL_VERSION` | Version du Guardrail |

---

## 17. Chat vocal (Nova Sonic) — Dialogue vocal avec Amazon Nova Sonic

### Détails d'implémentation

Un dialogue vocal avec Amazon Nova Sonic est implémenté. L'entrée audio provenant du micro du navigateur est convertie en texte par l'API Bedrock Converse, puis transmise au pipeline RAG existant (y compris le Permission Filter), qui produit simultanément une sortie texte et audio.

### Architecture (Phase 1 : basée sur REST)

```
Navigateur (micro) → POST /api/voice/stream → Bedrock Converse API (voix → texte)
                                              → pipeline RAG KB/Agent
                                              → réponse texte + audio → navigateur
```

### Composants principaux

| Composant | Description |
|-----------|-------------|
| VoiceButton | Bouton micro 🎤 (animation pulsée pendant l'enregistrement, raccourci Ctrl+Shift+V) |
| WaveformAnimation | Dessin de forme d'onde sur Canvas (entrée = bleu, sortie = vert, prise en charge de reduced-motion) |
| VoicePlaybackControls | Pause/reprise, réglage du volume, arrêt |
| useVoiceSession | Connexion WebSocket, flux du micro, détection de silence (30 s), reconnexion automatique (3 fois au maximum) |
| useVoiceCapability | Détermination de la disponibilité de la fonction vocale (variable d'environnement + prise en charge du micro + autorisation) |

### Paramètres CDK

| Paramètre | Défaut | Description |
|-----------|--------|-------------|
| `enableVoiceChat` | `false` | Activer le chat vocal. Accorde à Lambda la permission `bedrock:InvokeModelWithBidirectionalStream` |

### Variables d'environnement

| Variable | Description |
|----------|-------------|
| `VOICE_CHAT_ENABLED` | Activation/désactivation de la fonctionnalité de chat vocal |
| `NOVA_SONIC_MODEL_ID` | ID du modèle Nova Sonic (`amazon.nova-sonic-v1:0`) |

---

## 18. AgentCore Policy — Contrôle du comportement des agents

### Détails d'implémentation

Le contrôle du comportement des agents par AgentCore Policy est implémenté. Les politiques sont définies en langage naturel et restreignent en temps réel l'accès des agents aux outils, aux API et aux serveurs MCP. Dans la version GA, l'architecture est passée à Policy Engine + Gateway.

### Architecture

```
Avant l'exécution d'une action de l'Agent → PolicyEvaluationMiddleware → AgentCore Policy API
                         ↓ allowed=true → exécution de l'action
                         ↓ allowed=false → blocage + journal de violation (EMF)
                         ↓ erreur → fail-open : l'exécution continue / fail-closed : blocage
```

### Composants principaux

| Composant | Description |
|-----------|-------------|
| PolicySection | Section de configuration des politiques dans le formulaire de création/édition d'un Agent |
| PolicyTemplateSelector | 3 modèles (priorité à la sécurité, priorité au coût, priorité à la flexibilité) |
| PolicyDisplay | Affichage de la politique dans le panneau de détail de l'Agent (repliable) |
| PolicyBadge | Badge d'état d'application de la politique (🛡️) |
| PolicyEvaluationMiddleware | Délai d'expiration de 3 secondes, prise en charge de fail-open/fail-closed |

### Paramètres CDK

| Paramètre | Défaut | Description |
|-----------|--------|-------------|
| `enableAgentPolicy` | `false` | Activer AgentCore Policy (nécessite `enableAgent=true` comme prérequis) |
| `policyFailureMode` | `fail-open` | Comportement en cas d'échec de l'évaluation de la politique (`fail-open` / `fail-closed`) |

### Variables d'environnement

| Variable | Description |
|----------|-------------|
| `AGENT_POLICY_ENABLED` | Activation/désactivation de la fonctionnalité AgentCore Policy |
| `POLICY_FAILURE_MODE` | Mode de comportement en cas d'échec de l'évaluation de la politique |

---

## 19. Automatisation des opérations FSx for ONTAP — Lambda + Step Functions pour alléger l'exploitation

### Vue d'ensemble

Configuration autonome qui automatise l'exploitation d'Amazon FSx for NetApp ONTAP avec Lambda + Step Functions.
Elle ne suppose pas de pilotage par événements : le contrôle se fait par exécution périodique via EventBridge Scheduler ou à l'initiative de l'application.
Lambda ne réalise aucun montage NFS et opère uniquement via l'ONTAP REST API et l'API FSx.

### Architecture

```
EventBridge Scheduler (intervalle de 5 minutes)
  └→ Lambda: capacity_monitor
       ├→ ONTAP REST API : récupération du taux d'utilisation des volumes
       ├→ FSx API : récupération de la capacité du système de fichiers
       └→ seuil dépassé → extension automatique + notification SNS

Manuel / API Gateway
  └→ Step Functions: snapmirror-failover
       ├→ Lambda: discover (détection des relations SnapMirror)
       ├→ Lambda: discover_shares (détection des partages CIFS/NFS)
       ├→ Lambda: final_transfer → check_transfer (Map : parallèle)
       ├→ Lambda: break (rupture SnapMirror)
       ├→ Lambda: recreate_shares (recréation des partages côté DR)
       └→ Lambda: validate (vérification de l'état)

Manuel / application
  └→ Lambda: ontap_api_executor
       └→ ONTAP REST API : opération d'administration arbitraire (avec contrôles de sécurité)

EventBridge / application
  └→ Lambda: data_preprocessor
       ├→ S3 Access Point : liste des données sources
       ├→ ONTAP REST API : collecte des métadonnées (ACL, etc.)
       └→ S3 : sortie des résultats de traitement
```

### Cas d'utilisation implémentés

| # | Cas d'utilisation | Lambda | Déclencheur |
|---|-------------------|--------|-------------|
| 1 | Failover/Failback SnapMirror | snapmirror_ops (9 actions) | Step Functions |
| 2 | Surveillance de capacité et auto-expansion | capacity_monitor | EventBridge (5 min) |
| 3 | Exécution de l'API d'administration ONTAP | ontap_api_executor | API Gateway / Manuel |
| 4 | Prétraitement de données pour l'IA/l'analytique | data_preprocessor | EventBridge / Application |

### Décisions de conception

| Point de vue | Choix | Raison |
|--------------|-------|--------|
| Pilotage par événements | **Non utilisé** | Pas besoin de S3 Event Notification ni de FPolicy, implémentation plus simple |
| Montage NFS | **Non utilisé** | L'ONTAP REST API permet toutes les opérations d'administration, démarrage à froid plus rapide |
| Identifiants | **Secrets Manager** | Gestion sécurisée du mot de passe fsxadmin, accès via le rôle IAM |
| S3 Access Point | **Utilisé comme frontière** | La Lambda de prétraitement n'accède aux données que via S3 Access Points |

### Exigences VPC Endpoints

Pour accéder aux API AWS depuis une Lambda dans un VPC, les VPC Endpoints suivants sont obligatoires :

| Service | Type d'endpoint |
|---------|-----------------|
| `com.amazonaws.{region}.secretsmanager` | Interface |
| `com.amazonaws.{region}.fsx` | Interface |
| `com.amazonaws.{region}.monitoring` | Interface |
| `com.amazonaws.{region}.sns` | Interface |
| `com.amazonaws.{region}.s3` | **Gateway** (doit être associé à la table de routage du sous-réseau Lambda) |

### Résultats de vérification AWS (2026-05-01)

| Test | Résultat | Détails |
|------|----------|---------|
| Déploiement de la stack CFn | ✅ PASS | Toutes les ressources créées avec succès |
| Connectivité ONTAP REST API | ✅ PASS | ONTAP 9.17.1P4D3, 5/5 tests d'API réussis |
| capacity_monitor (dry run) | ✅ PASS | FS 1024 Gio + surveillance des volumes réussie |
| capacity_monitor (expansion réelle) | ✅ PASS | Expansion de 20 % sur 4 volumes confirmée |
| ontap_api_executor | ✅ PASS | GET /cluster réussi |
| snapmirror_ops (discover) | ✅ PASS | discover + discover_shares réussis |
| SnapMirror E2E (break/resync) | ✅ PASS | 11/11 tests (create→transfer→break→resync→cleanup) |
| Step Functions | ✅ PASS | Discover → DiscoverShares → Done : SUCCEEDED |
| EventBridge Scheduler | ✅ PASS | Exécution automatique toutes les 5 minutes confirmée (CloudWatch Logs) |
| data_preprocessor (FSx for ONTAP S3 AP) | ✅ PASS | scan (5 fichiers .md), collect_metadata, generate_tasks |

### Enseignements de la vérification

- **VPC Endpoint S3 Gateway obligatoire** : nécessaire pour l'accès via FSx for ONTAP S3 Access Points. Il doit être associé à la table de routage du sous-réseau Lambda
- **Synchronisation du mot de passe fsxadmin** : la valeur dans Secrets Manager doit correspondre au mot de passe réel de FSx for ONTAP
- **Transfert initial SnapMirror** : après la création de la relation, il faut démarrer explicitement le transfert initial par un POST sur `/transfers`
- **Métriques CloudWatch** : StorageCapacityUtilization peut être indisponible → repli sur l'API ONTAP

### Garde-fous de surveillance de capacité

| Paramètre | Défaut | Objectif |
|-----------|--------|----------|
| `DRY_RUN` | `true` | Défaut sûr — journalise sans exécuter |
| `MAX_GROW_PER_ACTION_PCT` | 50% | Taux de croissance max par action |
| `MAX_GROW_PER_DAY_GIB` | 500 Gio | Expansion quotidienne max totale |

### Vérification TLS

La vérification des certificats TLS est activée par défaut (`ONTAP_VERIFY_SSL=true`). En production, spécifiez un bundle CA via `ONTAP_CA_CERT_PATH`. Pour un lab/PoC, définissez explicitement `ONTAP_VERIFY_SSL=false`.

### Tests

38 tests unitaires : modes de vérification TLS, chemins d'initialisation doubles SnapMirror (10 actions), garde-fous de capacité, opérations S3 AP.

### Coût

| Composant | Mensuel |
|-----------|---------|
| Lambda (les 4 fonctions) | ~$1.65 |
| Step Functions | ~$0.05 |
| EventBridge Scheduler | ~$0.00 |
| Secrets Manager | ~$0.40 |
| CloudWatch Logs | ~$0.50 |
| **Total** | **~$2.60** |

### 19.1 Exposer les workflows existants comme outils d'agent IA (AgentCore Gateway + connecteur Step Functions)

Les workflows Step Functions ci-dessus peuvent être exposés comme outils d'un agent IA via Amazon Bedrock
AgentCore Gateway, sans toucher aux machines à états. Avec le connecteur Step Functions de la Gateway
(`connectorId: "states"`), la définition des outils, l'autorisation et les machines à états exécutables
sont gérées ensemble côté Gateway, sans avoir à écrire une Lambda ou un serveur MCP séparé.

L'agent décide (quand exécuter, quelle entrée fournir), tandis que la machine à états impose la
procédure (quelles étapes, dans quel ordre). Ce qui doit absolument être respecté, comme les branches
d'approbation ou l'enregistrement d'audit, peut rester dans le workflow.

**[documented]** Le connecteur peut exposer 10 opérations, et `StartExecution` / `StartSyncExecution` /
`ListExecutions` / `DescribeStateMachine` fixent la machine à états à la création (l'ARN fixé
n'apparaît pas dans le schéma de l'outil et ne peut pas être remplacé). Source :
https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/gateway-target-connector-step-functions.html

#### Principes de conception (ce dépôt)

Le basculement DR du failover étant irréversible, la protection est répartie en 3 couches.

| Couche | Contenu |
|--------|---------|
| Périmètre | Par défaut, seulement 4 opérations en lecture (`DescribeStateMachine` / `ListExecutions` / `DescribeExecution` / `GetExecutionHistory`). Aucun effet de bord |
| opt-in | Les écritures (`StartExecution` / `StopExecution`) sont activées explicitement avec `enableSfnWriteOps=true` |
| Cedar | Lorsque l'écriture est activée, le Policy Engine n'autorise le démarrage et l'arrêt qu'aux appelants dont le rôle est limité (`sfnWriteOpsRolePattern`). Sans motif, tous les rôles sont refusés |

La Gateway est créée séparément de celle de la recherche KB (`DemoSfnToolsGatewayStack`). Les cibles
partageant un rôle de service, cette séparation évite de faire cohabiter les opérations DR et les
outils de recherche KB sous le même rôle. Les machines à états étant de type STANDARD,
`StartSyncExecution`, réservé à Express, n'est pas utilisé ; on emploie le modèle asynchrone
`StartExecution` + `DescribeExecution`. Les opérations à task token (`SendTask*`) ne sont pas exposées.

#### Activation

```bash
npx cdk deploy perm-rag-demo-demo-SfnToolsGateway --require-approval never \
  -c enableSfnTools=true \
  -c sfnFailoverArn=arn:aws:states:<region>:<account>:stateMachine:<standard-workflow>
# Pour activer l'écriture et l'autoriser uniquement au rôle operator
#   -c enableSfnWriteOps=true -c sfnWriteOpsRolePattern=snapmirror-operator
```

L'ARN de la machine à états est transmis par le contexte. `automation/fsxn-ops` est une stack SAM / CFn
distincte dont les sorties n'ont pas de CFn Export, donc `Fn.importValue` est inutilisable.

#### Résultats de vérification

| Élément | Résultat |
|---------|----------|
| Acceptation de `connectorId: "states"` (création de Gateway + Target) | **[verified 2026-10-31 / ap-northeast-1]** Déployé en lecture seule, CREATE_COMPLETE |
| `tools/list` expose les 4 outils en lecture | **[verified 2026-10-31 / ap-northeast-1]** Format `<target>___<operation>`. L'ARN fixé disparaît du schéma |
| Appel d'outil `DescribeStateMachine` | **[verified 2026-10-31 / ap-northeast-1]** `isError: False`, métadonnées de la machine à états STANDARD fixée récupérées |
| Comportement réel de l'écriture (`StartExecution`) | **[hypothesis]** **non vérifié**, car un workflow réel a des effets de bord |
| Chemin de refus de Cedar `ENFORCE` | **[hypothesis]** **non vérifié**, car indissociable de la vérification de l'écriture |
| Caractères corrompus avec une entrée en japonais | **[field-observation]** Observé dans un autre rapport. Aucun chemin d'entrée en japonais n'existe en lecture, **reproduction non confirmée** |

#### Agent d'exemple

Un exemple d'appel côté agent se trouve dans [`examples/sfn-agentcore-gateway/`](../../examples/sfn-agentcore-gateway/README.md)
(Strands Agents, autonome). Il montre comment fournir le schéma d'entrée dans le prompt système et
restreindre les outils à `snapmirror*`.

### Fichiers associés

| Fichier | Contenu |
|---------|---------|
| `lib/stacks/demo/demo-sfn-tools-gateway-stack.ts` | Gateway d'outils Step Functions (stack dédiée) |
| `examples/sfn-agentcore-gateway/` | Agent d'exemple Strands |
| `automation/fsxn-ops/stepfunctions/snapmirror-failover.asl.json` | ASL du failover |
| `automation/fsxn-ops/stepfunctions/snapmirror-failback.asl.json` | ASL du failback |
| `automation/fsxn-ops/lambda/capacity_monitor/handler.py` | Surveillance de capacité |
| `automation/fsxn-ops/lambda/ontap_api_executor/handler.py` | Exécution générique d'API |
| `automation/fsxn-ops/lambda/snapmirror_ops/handler.py` | Opérations SnapMirror |
| `automation/fsxn-ops/lambda/data_preprocessor/handler.py` | Prétraitement de données |
| `automation/fsxn-ops/cfn/fsxn-ops-stack.yaml` | Template CFn intégré |
| `automation/fsxn-ops/docs/why-this-makes-fsxn-easier.md` | Pourquoi l'exploitation devient plus simple |
| `automation/fsxn-ops/docs/aws-verification-report.md` | Rapport de vérification AWS |

Détails dans [automation/fsxn-ops/](../../automation/fsxn-ops/).

## 20. Outils — Traduction, relecture, génération de diagrammes, extraction Web, génération d'images, cas d'usage

### Détails d'implémentation

`/genai/tools` rassemble des outils qui permettent aussi de travailler sans s'appuyer sur des documents. Ils s'ouvrent depuis la catégorie « Outils » de la liste de cartes du mode KB et depuis la navigation en haut de page.

| Outil | Contenu | Entrée |
|-------|---------|--------|
| Traduction | Traduit vers 13 langues. On peut choisir le style (tel quel, poli, familier) et ajouter des notes de terminologie | Texte ou document interne |
| Relecture | Signale les fautes de frappe, de grammaire et les variations de notation (notation d'origine, correction proposée, raison), et fournit le texte complet corrigé | Texte ou document interne |
| Génération de diagrammes | Génère 9 types de diagrammes (organigramme, etc.) en Mermaid et les dessine à l'écran. Le SVG et le code Mermaid peuvent être enregistrés | Texte ou document interne |
| Extraction Web | Extrait le corps de la page d'une URL, puis le résume, l'extrait ou répond à des questions | URL |
| Génération d'images | Génère une image à partir de texte, l'affiche à l'écran et permet de la télécharger. Un modèle de texte peut rédiger le prompt. Si une image source est fournie, l'image est générée à partir d'elle. Désactivé par défaut | Prompt, ou image source et prompt |
| Flux | Appelle un flux Bedrock Flows enregistré par un administrateur. Les flux contenant des nœuds qui lisent des données internes ou écrivent vers l'extérieur ne sont pas appelés. Désactivé par défaut | Texte |
| Mes cas d'usage | Enregistre des modèles de prompt et les réutilise comme des cartes. Des documents internes peuvent être ajoutés à l'entrée. Export et import JSON, et partage avec d'autres utilisateurs si l'option est activée | Texte |

Le modèle de texte est `TOOLS_MODEL_ID` s'il est défini, sinon le niveau léger du catalogue de modèles ([§21](#21-choix-des-modèles--modèles-déterminés-à-lexécution-depuis-les-api-bedrock)). À Tokyo le 2026-11-15, il s'agissait de `jp.anthropic.claude-haiku-5-5`.

### Autorisations et sécurité

- **Lorsque des documents internes servent d'entrée** : la Knowledge Base est interrogée et seuls les documents ayant passé `filterByPermissions` (`sid-filter.ts`), comme en mode KB, sont transmis au modèle. Le nom, le SID et le contenu d'un document non lisible ne sont ni renvoyés ni transmis au modèle. Les tests vérifient, pour la traduction, la relecture, la génération de diagrammes et les cas d'usage, qu'aucune trace d'un document non lisible n'apparaît dans l'entrée du modèle
- **Extraction Web (protection contre le SSRF)** : la page étant récupérée depuis la Lambda WebApp, les éléments suivants sont refusés
  - Les schémas autres que http / https, les ports autres que ceux par défaut, les URL contenant des identifiants, `localhost` et `.internal`
  - Les hôtes dont la résolution de noms contient ne serait-ce qu'une adresse non publique (privée, link-local, `169.254.169.254` des métadonnées, unique-local IPv6, forme IPv4 mappée)

  La connexion est figée sur l'adresse vérifiée (pas de substitution par une nouvelle résolution DNS), les redirections sont limitées à 3 et revérifiées à chaque étape. Le délai d'expiration est de 10 secondes et la limite de 2 Mo
- **Cas d'usage** : enregistrés par utilisateur (la clé est l'utilisateur de la session) dans DynamoDB `${prefix}-user-use-cases`. Ceux des autres utilisateurs, s'ils ne sont pas partagés, n'apparaissent pas dans la liste et ne peuvent pas être exécutés même en indiquant leur ID
- **Flux** (`-c flows='[{"flowId":"…","aliasId":"…","name":"…","description":"…"}]'`, désactivé par défaut) : les raisons et les décisions sont dans le [modèle de menaces MCP et Flows](../mcp-flows-threat-model.md). À chaque appel, la définition de la version vers laquelle pointe l'alias est lue pour vérifier qu'elle n'est composée que de nœuds d'entrée, de sortie, de prompt, de condition, d'itération, d'agrégation et de boucle (y compris les nœuds internes) ; un flux contenant d'autres nœuds n'est pas appelé et renvoie 400. L'écran ne reçoit que le nom et la description du flux, pas son ID. Le rôle de l'application Web ne reçoit que `InvokeFlow` et `GetFlowAlias` sur les alias enregistrés, et `GetFlowVersion` sur les flux enregistrés
- **Partage des cas d'usage** (`-c enableUseCaseSharing=true`, désactivé par défaut) : un cas d'usage que son propriétaire a choisi de « partager » apparaît dans la liste de tous les utilisateurs connectés, qui peuvent l'exécuter et le copier. Seul le propriétaire peut le modifier ou le supprimer, et un autre utilisateur qui tenterait de l'enregistrer ou de le supprimer avec l'ID du propriétaire n'y parviendrait pas (la clé est toujours l'utilisateur de la session). Le propriétaire n'apparaît pas dans la liste (seule l'information « est-ce le mien » est renvoyée). Lorsqu'un cas d'usage utilisant des documents internes est exécuté, la recherche porte sur les documents lisibles par **la personne qui l'exécute**, sans utiliser les droits du propriétaire. Un utilisateur au rôle administrateur peut mettre fin au partage de n'importe quel cas d'usage (celui-ci reste privé chez son propriétaire). Seuls les éléments partagés entrent dans l'index clairsemé `shared-index`, et la liste interroge cet index une seule fois (jusqu'à 200 éléments). Lorsque l'option est désactivée, la liste partagée et l'exécution par d'autres utilisateurs s'arrêtent, mais la marque de partage de chaque élément est conservée
- **Export et import** : les cas d'usage de l'utilisateur sont exportés en JSON (`format: "rag-use-cases"`, `version: 1`). Le contenu se limite au nom, à la description, au modèle et à l'indication d'utilisation de documents internes ; ni utilisateur, ni ID, ni date. L'import accepte 50 éléments et 1 Mo par fichier, et tous deviennent de nouveaux cas d'usage privés. Si un seul élément est invalide, rien n'est écrit (une seule transaction), et l'import est aussi refusé s'il dépasse 50 éléments par utilisateur
- **Génération d'images** : activée avec `-c enableImageGeneration=true`. La région est `imageGenerationRegion` (par défaut `us-west-2`) et le modèle `imageGenerationModelId` (par défaut `stability.stable-image-core-v1:1`). Si la région est hors du Japon, l'écran affiche « Le prompt et l'image générée sont traités hors du Japon »
  - **Faire rédiger le prompt** : à partir de l'idée de l'image souhaitée (dans n'importe quelle langue, 2000 caractères au maximum), un modèle de texte (le même que pour les outils, traité dans cette région) rédige un prompt en anglais, les éléments à exclure et la raison de son choix. Le modèle d'image n'est pas appelé. L'entrée est encadrée par `<input>` et le system indique de ne pas suivre les instructions qu'elle contient
  - **Image source** : si une image PNG, JPEG ou WebP (3 Mo au maximum) est fournie, une nouvelle image est créée à partir d'elle et du prompt. Stable Image Core n'accepte que du texte ; dans ce cas seulement, `imageToImageModelId` (par défaut `stability.sd3-5-large-v1:0`) est appelé avec `mode: image-to-image` dans la même région. Le degré de modification (`strength`, 0 à 1, 0,6 par défaut) est réglable et le rapport d'aspect suit l'image source. Avant d'appeler le modèle, le format et le nombre de pixels en hauteur et largeur sont lus au début du fichier, et les images de moins de 64 pixels par côté ou de plus de 9 437 184 pixels sont refusées. Ces deux valeurs proviennent de la documentation du service d'images de Stability ; il n'a pas été confirmé que SD3.5 Large sur Bedrock ait les mêmes limites. Les 3 Mo ont été choisis pour que le corps encodé en base64 tienne dans la limite de requête de Lambda (6 Mo). L'écran indique que l'image source est elle aussi traitée hors du Japon

**[verified 2026-11-14 / ap-northeast-1, us-west-2 et 12 autres régions]** La région de Tokyo n'a aucun modèle produisant des images (`list-foundation-models --by-output-modality IMAGE` renvoie 0 résultat). Les modèles de texte vers image (Stable Image Core / Ultra, SD3.5 Large) n'existent, parmi les régions vérifiées, qu'en us-west-2, à la demande uniquement et sans profil d'inférence. Les régions vérifiées sont us-east-1, us-east-2, us-west-2, eu-west-1, eu-central-1, eu-west-3, ap-southeast-1, ap-southeast-2, ap-northeast-1 à 3, ap-south-1, ca-central-1 et sa-east-1. C'est pourquoi la valeur par défaut est us-west-2. **[documented]** Amazon Nova Canvas et Nova Reel ont atteint leur EOL le 2026-09-30, et Titan Image Generator n'est plus proposé non plus ([fiche de modèle Bedrock](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-canvas.html)).

### Fichiers d'implémentation

| Fichier | Rôle |
|---------|------|
| `docker/nextjs/src/lib/genu-tools/` | Prompts, appels Converse, récupération des documents, récupération Web, images, cas d'usage |
| `docker/nextjs/src/app/api/tools/` | `/api/tools/<tool>`, `/api/tools/use-cases`, `/api/tools/config`. 401 sans session |
| `docker/nextjs/src/components/tools/` | Écran (`ToolsWorkspace.tsx`) et rendu Mermaid (`MermaidView.tsx`, securityLevel `strict`) |
| `lib/stacks/demo/demo-webapp-stack.ts` | Table des cas d'usage et index de partage, variables d'environnement, IAM |

---

## 21. Choix des modèles — modèles déterminés à l'exécution depuis les API Bedrock

**Conclusion** : le code de l'application ne contient aucun ID de modèle. Les modèles disponibles, leur mode d'appel, le plus récent et leur disponibilité sont déterminés à l'exécution à partir des API Bedrock de la région. La publication d'un nouveau modèle et le retrait d'un ancien sont pris en compte sans modifier le code.

| Ce qui est déterminé | Source d'information |
|---|---|
| Modèles affichés dans la liste | Modèles ACTIVE de `ListFoundationModels` (les LEGACY ne sont pas affichés) |
| Ordre de récence | `modelLifecycle.startOfLifeTime` |
| ID utilisé pour l'appel | L'ID du modèle s'il est à la demande, sinon le profil de `ListInferenceProfiles` |
| Sélectionnable ou non | `GetFoundationModelAvailability` et l'AccessDenied d'un appel réel |

- **Niveaux (tier)** : il y en a 5 (léger, standard, haute performance, repli, voix), chacun spécifié par un motif de famille (`anthropic.claude-*sonnet*`, etc.). Chaque niveau correspond au modèle ACTIVE le plus récent de cette famille. Smart Routing, les outils, la valeur par défaut des agents, le repli de la KB, la description d'images et la voix utilisent ces niveaux. La spécification se fait avec `modelFamily*` dans le contexte CDK
- **Choix du profil d'inférence** : par défaut (`modelProfilePreference=nearest`), on retient celui qui a le moins de régions de destination. À Tokyo, l'ordre est à la demande, `jp.`, `apac.`, `global.`. Avec `global`, le profil `global.` est utilisé s'il existe. Les modèles appelés via `global.` portent la marque `global` dans l'écran de sélection
- **Priorité au traitement au Japon** : par défaut, pour choisir le modèle d'un niveau, on préfère les modèles appelables dans la région ou via `jp.`/`apac.` à ceux qui ne le sont que via `global.`. La récence est comparée au sein de ce groupe. À Tokyo le 2026-11-15, Sonnet 5.5 et Sonnet 5 n'existant qu'en `global.`, le niveau standard est `jp.anthropic.claude-sonnet-4-6`. Si une famille n'a que des modèles `global.`, ils sont utilisés. Avec `global`, le choix se fait sur la seule récence
- **Modèles retirés** : même si une configuration enregistrée ou une définition d'agent pointe vers un modèle LEGACY ou un ID absent de la liste, l'appel est remplacé par le modèle le plus récent du niveau de la même famille
- **Modèles nécessitant une demande** : ils apparaissent dans la liste mais ne sont pas sélectionnables. Certains modèles sont appelables même avec `agreementAvailability` à `NOT_AVAILABLE` (confirmé le 2026-11-15 en ap-northeast-1 en appelant Opus 4.8 et Haiku 5.5), donc cette seule valeur ne suffit pas à les rendre non sélectionnables
- **Cache** : 1 heure (`MODEL_CATALOG_TTL_SECONDS`). En cas d'échec de la mise à jour, le résultat précédent est utilisé
- **Ce qui est décidé à la main** : uniquement la famille de chaque niveau et les modèles dont une valeur est nécessaire au déploiement (modèle initial de Bedrock Agents (Classic), configuration initiale d'AgentCore Optimization, modèle d'embedding, modèle d'image). `make model-ids` échoue si un ID de modèle est écrit ailleurs

**Périmètre** : les règles de choix sont testées avec les réponses d'API enregistrées le 2026-11-15 en ap-northeast-1 (`docker/nextjs/src/__tests__/model-catalog/tokyo-2026-11-15.json`). Le déploiement en ap-northeast-1 du 2026-11-15 a été vérifié par l'écran et l'API ([évaluation §3.7](evaluation.md)).

## 22. PWA — Installation et page hors ligne

L'application Web peut être installée sur l'écran d'accueil ou sur un PC, et lorsque le réseau est coupé, une page invite à vérifier la connexion. Aucune configuration n'est nécessaire (toujours activé dans le build de production).

| Élément | Contenu |
|---|---|
| `public/manifest.json` | Nom, couleurs, 3 icônes (192, 512 et 512 maskable). Auparavant, `icons` était vide et les conditions d'installation n'étaient pas remplies. `share_target`, qui pointait vers un `/chatbot` inexistant, a été supprimé |
| `public/sw.js` | Service worker. Ne met en cache que **les fichiers au contenu identique pour tous les utilisateurs** : `/_next/static/` (artefacts de build dont le nom de fichier change avec le contenu, 150 éléments au maximum), `/icons/`, `/offline.html` |
| `public/offline.html` | Page d'information affichée lorsque le chargement d'une page se termine par un échec réseau (japonais et anglais. Indique explicitement que rien n'est enregistré) |
| `ServiceWorkerRegister` | N'enregistre `/sw.js` que dans le build de production. Pas d'enregistrement avec `next dev` |

**Ce qui n'est pas mis en cache** : les réponses d'API, l'authentification, les pages (HTML), les requêtes vers d'autres origines et tout ce qui n'est pas GET. Les pages et les API n'utilisent que le réseau. Même si l'utilisateur suivant se sert du même navigateur, les questions, réponses et extraits de documents de l'utilisateur précédent ne sont pas dans Cache Storage. Aucun traitement de suppression à la déconnexion n'est nécessaire, car rien n'y est jamais placé. Une modification qui mettrait en cache des pages ou des réponses d'API ne peut être introduite que conjointement avec une conception qui sépare le cache par utilisateur et le supprime à la déconnexion (cela est aussi écrit en tête de `public/sw.js`).

**Comportement hors ligne** : même pour une page déjà ouverte, sans réseau, la page d'information s'affiche au lieu du contenu (il n'y a aucune fonction d'affichage d'anciennes réponses).

**Relation avec la mise en attente des messages (`message-queue.ts`)** : `registerBackgroundSync()` enregistre `sync-messages`, mais le service worker n'a aucun traitement `sync`, et `useMessageQueue`, qui l'appelle, n'est utilisé par aucun écran. Cette modification n'y touche pas.

**Mise à jour** : lorsque `public/sw.js` change, le navigateur le remplace au prochain chargement (la Function URL renvoie `cache-control: public, max-age=0` et le cache CloudFront est désactivé). La version du cache est `CACHE_NAME` (`rag-static-v1`) ; l'incrémenter supprime les anciens caches.

## État d'implémentation des API

| Fonctionnalité | Backend → AWS SDK | Méthode d'implémentation | Action à la GA |
|----------------|-------------------|--------------------------|----------------|
| Agent Registry | AWS SDK (`@aws-sdk/client-agent-registry`, `-control`) | `registry-client.ts` → API de l'espace de noms `agent-registry` | Remplacement déjà effectué du HTTP signé SigV4 de l'ancien espace de noms |
| RAG multimodal | AWS SDK v3 | `BedrockAgentRuntimeClient` + `RetrieveCommand` | Aucune action (implémentation complète) |
| Guardrails | AWS SDK v3 | `BedrockClient` + `ListGuardrailsCommand` / `GetGuardrailCommand` | Aucune action (implémentation complète) |
| Episodic Memory | AWS SDK v3 | `BedrockAgentCoreClient` + `RetrieveMemoryRecordsCommand` | Aucune action (implémentation complète) |
| Voice Chat | REST + Converse API | `BedrockRuntimeClient` + `ConverseCommand` → pipeline RAG | Phase 2 : WebSocket + `InvokeModelWithBidirectionalStream` |
| AgentCore Policy | HTTP signé SigV4 | `callAgentPolicyAPI` → Bedrock REST API | Remplacement par des commandes du SDK |

## Architecture globale du système

```
+----------+     +----------+     +------------+     +---------------------+
| Browser  |---->| AWS WAF  |---->| CloudFront |---->| Lambda Web Adapter  |
+----------+     +----------+     | (OAC+Geo)  |     | (Next.js, IAM Auth) |
                                  +------------+     +------+--------------+
                                                            |
                      +---------------------+---------------+--------------------+
                      v                     v               v                    v
             +-------------+    +------------------+ +--------------+   +--------------+
             | Cognito     |    | Bedrock KB       | | DynamoDB     |   | DynamoDB     |
             | User Pool   |    | + S3 Vectors /   | | user-access  |   | perm-cache   |
             +-------------+    |   OpenSearch SL  | | (SID Data)   |   | (Perm Cache) |
                                +--------+---------+ +--------------+   +--------------+
                                         |
                             +-----------+-----------+
                             v                       v
                    +----------------+     +------------------+
                    | S3 Bucket      |     | FSx for ONTAP    |
                    | (Metadata Sync)|     | (SVM + Volume)   |
                    +----------------+     +--------+---------+
                                                    | CIFS/SMB
                                                    v
                                           +------------------+
                                           | Embedding EC2    |
                                           | (Titan Embed v2) |
                                           +------------------+
```

### Configuration des stacks CDK (7 stacks)

| # | Stack | Région | Ressources principales |
|---|-------|--------|------------------------|
| 1 | WafStack | us-east-1 | WAF WebACL, jeux d'IP |
| 2 | NetworkingStack | ap-northeast-1 | VPC, sous-réseaux, groupes de sécurité, VPC Endpoints (optionnel) |
| 3 | SecurityStack | ap-northeast-1 | Cognito User Pool, Client, SAML IdP + Cognito Domain (avec AD Federation activée), AD Sync Lambda (optionnel) |
| 4 | StorageStack | ap-northeast-1 | FSx for ONTAP + SVM + Volume, S3, DynamoDB×2, AD, chiffrement KMS (optionnel), CloudTrail (optionnel) |
| 5 | AIStack | ap-northeast-1 | Bedrock KB, S3 Vectors / OpenSearch Serverless (au choix avec `vectorStoreType`), Bedrock Guardrails (optionnel) |
| 6 | WebAppStack | ap-northeast-1 | Lambda (Docker), CloudFront, Permission Filter Lambda (optionnel), MonitoringConstruct (optionnel) |
| 7 | EmbeddingStack (facultatif) | ap-northeast-1 | EC2, ECR, récupération automatique des ACL ONTAP (optionnel) |

### Liste des paramètres de contexte CDK

| Paramètre | Phase | Défaut | Description |
|-----------|-------|--------|-------------|
| `enableEmbeddingServer` | - | `false` | Activer le serveur d'embedding |
| `ontapMgmtIp` | 2 | (aucun) | IP d'administration ONTAP (récupération automatique des ACL) |
| `ontapSvmUuid` | 2 | (aucun) | UUID de la SVM (récupération automatique des ACL) |
| `useS3AccessPoint` | 2 | `false` | Utiliser S3 Access Points comme source de données de la KB |
| `usePermissionFilterLambda` | 3 | `false` | Activer la Permission Filter Lambda |
| `enableGuardrails` | 4 | `false` | Activer Bedrock Guardrails |
| `guardrailsConfig` | 4 | (aucun) | Configuration détaillée de Guardrails (`contentFilters`, `topicPolicies`, `piiConfig`, `contextualGrounding`). Effective uniquement avec `enableGuardrails=true` |
| `enableKmsEncryption` | 4 | `false` | Chiffrement KMS (S3, DynamoDB) |
| `enableCloudTrail` | 4 | `false` | Journaux d'audit CloudTrail |
| `enableVpcEndpoints` | 4 | `false` | VPC Endpoints (Bedrock, SSM, etc.) |
| `enableMonitoring` | - | `false` | Tableau de bord CloudWatch + alertes SNS + surveillance EventBridge |
| `monitoringEmail` | - | (aucun) | Adresse e-mail de destination des alertes |
| `enableAgentCoreMemory` | - | `false` | Activer AgentCore Memory (mémoire à court et long terme) (nécessite `enableAgent=true` comme prérequis) |
| `enableEpisodicMemory` | - | `false` | Activer la mémoire épisodique (nécessite `enableAgentCoreMemory=true` comme prérequis) |
| `enableAgentCoreObservability` | - | `false` | Intégrer les métriques d'AgentCore Runtime au tableau de bord |
| `enableAdvancedPermissions` | - | `false` | Contrôle d'accès temporel + journal d'audit des décisions de permission |
| `enableAgentRegistry` | - | `false` | Intégration Agent Registry (ajoute l'onglet Registry à l'Agent Directory) |
| `agentRegistryRegion` | - | Région de déploiement | Région cible des appels à l'API Agent Registry |
| `agentRegistryArn` | - | (aucun) | ARN du registre (`arn:aws:agent-registry:<region>:<account>:registry/<id>`. Il doit être créé au préalable avec `aws agent-registry-control create-registry`. Une fois spécifié, l'autorisation IAM est aussi limitée à ce registre) |
| `embeddingModel` | - | `titan-text-v2` | Modèle d'embedding de la KB (`titan-text-v2` / `nova-multimodal`) |
| `multimodalKbMode` | - | `replace` | Mode KB multimodale (`replace` / `dual`) |
| `enableVoiceChat` | - | `false` | Activer le chat vocal (Amazon Nova Sonic) |
| `enableAgentPolicy` | - | `false` | Activer AgentCore Policy (contrôle du comportement des agents) |
| `policyFailureMode` | - | `fail-open` | Comportement en cas d'échec de l'évaluation de la politique (`fail-open` / `fail-closed`) |
