# Spécification de l'interface utilisateur du chatbot

**🌐 Language:** [日本語](../ui-specification.md) | [English](../en/ui-specification.md) | [한국어](../ko/ui-specification.md) | [简体中文](../zh-CN/ui-specification.md) | [繁體中文](../zh-TW/ui-specification.md) | **Français** | [Deutsch](../de/ui-specification.md) | [Español](../es/ui-specification.md)

**Date de création** : 2026-03-26  
**Public cible** : Développeurs et opérateurs  
**Application** : Chatbot RAG sensible aux permissions (Permission-aware RAG Chatbot)

---

## Vue d'ensemble

Ce document décrit les spécifications de chaque élément de l'interface utilisateur du chatbot RAG et son intégration avec le backend.

---

## 1. Barre latérale : section des informations utilisateur

### Contenu affiché

| Élément | Source de données | Description |
|---------|-------------------|-------------|
| Nom d'utilisateur | Cognito JWT | Adresse e-mail utilisée à la connexion |
| Rôle | Cognito JWT | `admin` ou `user` |

### Affichage des permissions d'accès

| Élément | Source de données | Description |
|---------|-------------------|-------------|
| Répertoires | `/api/fsx/directories` | Répertoires accessibles selon les SID |
| Lecture | Idem | `✅` si des données SID existent |
| Écriture | Idem | `✅` uniquement si l'utilisateur possède le SID Domain Admins |

### Fonctionnement des répertoires accessibles

Le message d'introduction affiche trois types d'informations sur les répertoires.

| Élément | Icône | Source de données | Description |
|---------|-------|-------------------|-------------|
| Répertoires accessibles sur FSx | 📁 | DynamoDB SID → SID_DIRECTORY_MAP | Répertoires accessibles au niveau fichier sur Amazon FSx for NetApp ONTAP |
| Répertoires interrogeables par RAG | 🔍 | Correspondance des SID dans `.metadata.json` sur S3 | Répertoires des documents dont le SID correspond lors de la recherche dans la KB |
| Répertoires cibles de l'embedding | 📚 | Tous les `.metadata.json` du bucket S3 | Tous les répertoires indexés dans la KB |

#### Exemples d'affichage par utilisateur

| Utilisateur | Accès FSx | Recherche RAG | Cible de l'embedding |
|-------------|-----------|---------------|----------------------|
| admin@example.com | `public/`, `confidential/`, `restricted/` | `public/`, `confidential/`, `restricted/` | `public/`, `confidential/`, `restricted/` (affiché) |
| user@example.com | `public/` | `public/` | Masqué (pour des raisons de sécurité, l'existence des répertoires inaccessibles est cachée) |

Les répertoires cibles de l'embedding ne sont pas affichés aux utilisateurs généraux (pour ne pas révéler l'existence de répertoires auxquels ils n'ont pas accès). Les répertoires cibles de l'embedding 📚 ne sont affichés que lorsque les répertoires interrogeables par RAG et ceux de l'embedding sont identiques, comme pour un administrateur.

#### Flux de récupération des données

```
/api/fsx/directories?username={email}
  ↓
1. DynamoDB user-access → récupérer les SID de l'utilisateur
  ↓
2. Répertoires FSx : calcul via SID → SID_DIRECTORY_MAP
  ↓
3. Répertoires RAG/Embedding : analyse des .metadata.json du bucket S3
   - comparer allowed_group_sids de chaque fichier aux SID de l'utilisateur
   - correspondance → accessible par RAG
   - tous les répertoires → cibles de l'embedding
  ↓
4. Retourner les trois types d'informations sur les répertoires
```

#### Correspondance entre SID et répertoires

| SID | Nom | Répertoires accessibles |
|-----|-----|-------------------------|
| `S-1-1-0` | Everyone | `public/` |
| `S-1-5-21-...-512` | Domain Admins | `confidential/`, `restricted/` |
| `S-1-5-21-...-1100` | Engineering | `restricted/` |

#### Exemples d'affichage par utilisateur

| Utilisateur | SID détenus | Répertoires affichés |
|-------------|-------------|----------------------|
| admin@example.com | Everyone + Domain Admins | `public/`, `confidential/`, `restricted/` |
| user@example.com | Everyone uniquement | `public/` |

#### Affichage du type d'environnement

| directoryType | Affichage | Condition |
|---------------|-----------|-----------|
| `sid-based` | 🔐 Permissions d'accès basées sur les SID | Récupéré normalement depuis les données SID de DynamoDB |
| `actual` | 🟢 Environnement de production FSx for ONTAP | Récupéré directement depuis l'API FSx (prévu ultérieurement) |
| `fallback` | ⚠️ Environnement de simulation | En cas d'erreur DynamoDB |
| `no-table` | ⚠️ Environnement de simulation | `USER_ACCESS_TABLE_NAME` non défini |

### Ajout d'un nouveau répertoire

1. Téléverser les documents et `.metadata.json` dans S3
2. Définir les SID appropriés dans `allowed_group_sids` de `.metadata.json`
3. Synchroniser la source de données de la Bedrock KB
4. Ajouter la correspondance dans `SID_DIRECTORY_MAP` de `/api/fsx/directories`

```typescript
// docker/nextjs/src/app/api/fsx/directories/route.ts
const SID_DIRECTORY_MAP: Record<string, string[]> = {
  'S-1-1-0': ['public/'],
  'S-1-5-21-...-512': ['confidential/', 'restricted/'],
  'S-1-5-21-...-1100': ['restricted/'],
  // Add a new directory:
  'S-1-5-21-...-1200': ['engineering-docs/'],
};
```

---

## 2. Barre latérale : section de la région Bedrock

### Contenu affiché

| Élément | Source de données | Description |
|---------|-------------------|-------------|
| Nom de la région | `RegionConfigManager` | Nom en japonais de la région sélectionnée |
| ID de la région | `regionStore` | `ap-northeast-1`, etc. |
| Nombre de modèles | `/api/bedrock/region-info` | Nombre de modèles disponibles dans la région sélectionnée |

### Flux de changement de région

```
L'utilisateur sélectionne une région
  ↓
RegionSelector → /api/bedrock/change-region (POST)
  ↓
Mise à jour du cookie bedrock_region
  ↓
Rechargement de la page
  ↓
/api/bedrock/region-info → récupérer la liste des modèles de la nouvelle région
  ↓
/api/bedrock/models → mettre à jour le sélecteur de modèle
```

### Source de la liste des modèles

La liste des modèles, la manière d'appeler chacun (à la demande dans la région ou via un profil d'inférence) et leur disponibilité sont déterminées à l'appel de `/api/bedrock/region-info` à partir des API Bedrock de la région (`ListFoundationModels`, `ListInferenceProfiles`, `GetFoundationModelAvailability`), puis mises en cache pendant 1 heure (`docker/nextjs/src/lib/model-catalog`). Le nombre de modèles n'est compté que pour la région affichée. Aucun tableau ni nombre n'est mis à jour à la main.

- Seuls les modèles ACTIVE sont listés, du plus récent au plus ancien (`modelLifecycle.startOfLifeTime`)
- Un modèle dont l'utilisation n'a pas été demandée s'affiche comme « demande requise » et ne peut pas être sélectionné
- Un modèle appelé via un profil d'inférence `global` porte une marque `global`. Il peut être traité dans une région hors du Japon

---

## 3. Section de sélection du modèle IA

### Récupération de la liste des modèles

```
/api/bedrock/models (GET)
  ↓
API ListFoundationModels (byOutputModality=TEXT)
  ↓
Détection automatique du fournisseur avec provider-patterns.ts
  ↓
Retourner tous les modèles (y compris les fournisseurs Unknown)
```

### Fournisseurs pris en charge (13)

amazon, anthropic, cohere, deepseek, google, minimax, mistral, moonshot, nvidia, openai, qwen, twelvelabs, zai

### Traitement lors de la sélection du modèle

Avec l'API KB Retrieve, la manière d'appeler l'API Converse change selon l'ID du modèle sélectionné.

| Motif d'ID de modèle | Traitement |
|----------------------|------------|
| `apac.xxx` / `us.xxx` / `eu.xxx` | Utilisé tel quel comme profil d'inférence |
| `anthropic.xxx` | Appel direct à la demande |
| `google.xxx`, `qwen.xxx`, `deepseek.xxx`, etc. | Appel direct à la demande |
| `amazon.nova-2-lite-v1:0`, etc. (sans préfixe) | Repli sur Claude Haiku |
| Modèle Legacy | Repli automatique (Nova 2 Lite → Claude Haiku) |

### Chaîne de repli

```
Modèle sélectionné → (échec) → jp.amazon.nova-2-lite-v1:0 → (échec) → anthropic.claude-haiku-4-5-20251001-v1:0
```

En cas d'erreur de modèle Legacy, d'erreur d'indisponibilité à la demande ou de ValidationException, le modèle suivant est essayé automatiquement.

---

## 4. Zone de chat : message d'introduction

### Contenu affiché

Message initial généré automatiquement après la connexion.

| Section | Contenu |
|---------|---------|
| Salutation | Message de bienvenue contenant le nom de l'utilisateur |
| Permissions d'accès | Nom de l'utilisateur, rôle, répertoires accessibles |
| Type d'environnement | Basé sur les SID / production FSx / simulation |
| Détail des permissions | Lecture / écriture / exécution autorisées ou non |
| Fonctionnalités disponibles | Recherche de documents et Q&R, contrôle d'accès basé sur les permissions |

### Prise en charge multilingue

8 langues prises en charge (ja, en, de, es, fr, ko, zh-CN, zh-TW). Les clés de traduction sont définies dans la section `introduction` de `docker/nextjs/src/messages/{locale}.json`.

---

## 5. Zone de chat : flux de recherche RAG

### Méthode en deux étapes (Retrieve + Converse)

```
Question de l'utilisateur
  ↓
/api/bedrock/kb/retrieve (POST)
  ↓
Étape 1 : DynamoDB user-access → récupérer les SID de l'utilisateur
  ↓
Étape 2 : API Bedrock KB Retrieve → recherche vectorielle (avec métadonnées)
  ↓
Étape 3 : filtrage par SID
  - comparer allowed_group_sids du document aux SID de l'utilisateur
  - correspondance → ALLOW, sinon → DENY
  ↓
Étape 4 : API Converse → génération de la réponse avec les seuls documents autorisés
  ↓
Retourner la réponse + Citation + filterLog
```

### Pourquoi ne pas utiliser l'API RetrieveAndGenerate

L'API RetrieveAndGenerate n'inclut pas `allowed_group_sids` de `.metadata.json` dans le champ `metadata` des citations. L'API Retrieve renvoie correctement les métadonnées ; la méthode en deux étapes a donc été retenue.

### Repli côté frontend

Lorsque l'API KB Retrieve renvoie une erreur 500, le frontend se replie sur l'API Bedrock Chat ordinaire (`/api/bedrock/chat`). Dans ce cas, une réponse générale de l'IA, sans référence aux documents de la KB, est renvoyée.

---

## 6. Liste des API

| Point de terminaison | Méthode | Description |
|----------------------|---------|-------------|
| `/api/bedrock/kb/retrieve` | POST | Recherche RAG + filtrage par SID + génération de la réponse |
| `/api/bedrock/chat` | POST | Chat ordinaire (sans KB, pour le repli) |
| `/api/bedrock/models` | GET | Liste des modèles disponibles |
| `/api/bedrock/region-info` | GET | Informations sur la région + nombre de modèles |
| `/api/bedrock/change-region` | POST | Changement de région (mise à jour du cookie) |
| `/api/fsx/directories` | GET | Répertoires accessibles de l'utilisateur (basés sur les SID) |
| `/api/auth/signin` | POST | Authentification Cognito |
| `/api/auth/session` | GET | Informations de session |
| `/api/auth/signout` | POST | Déconnexion |
| `/api/health` | GET | Vérification de santé |

---

## 7. Variables d'environnement

Variables d'environnement définies sur la fonction Lambda.

| Nom de la variable | Description | Exemple |
|--------------------|-------------|---------|
| `DATA_BUCKET_NAME` | Nom du bucket S3 de la source de données de la KB | `perm-rag-demo-demo-kb-data-${ACCOUNT_ID}` |
| `BEDROCK_KB_ID` | ID de la Knowledge Base | `3ZZMK6YA0Q` |
| `BEDROCK_REGION` | Région Bedrock | `ap-northeast-1` |
| `USER_ACCESS_TABLE_NAME` | Nom de la table DynamoDB user-access | `perm-rag-demo-demo-user-access` |
| `COGNITO_USER_POOL_ID` | ID du Cognito User Pool | `ap-northeast-1_xxxxx` |
| `COGNITO_CLIENT_ID` | ID du Cognito Client | `xxxxx` |
| `ENABLE_PERMISSION_CHECK` | Activation du contrôle des permissions | `true` |

---

## 8. Dépannage

### Le chat ne renvoie pas d'informations issues des documents

| Symptôme | Cause | Action |
|----------|-------|--------|
| Aucune information pour tous les utilisateurs | KB non synchronisée ou BEDROCK_KB_ID non défini | Exécuter `sync-kb-datasource.sh`, vérifier les variables d'environnement |
| Les informations confidentielles ne sont pas renvoyées même pour admin | Données SID non enregistrées | Exécuter `setup-user-access.sh` |
| Une réponse est renvoyée mais sans Citation | L'API Chat de repli est utilisée | Vérifier l'erreur 500 dans les journaux Lambda |
| « Aucun document auquel vous avez accès n'a été trouvé » (message affiché en japonais dans l'interface) | Aucune correspondance de SID | Vérifier les données SID de DynamoDB et les SID des métadonnées |

### Erreur 500 lors de la sélection d'un modèle

| Symptôme | Cause | Action |
|----------|-------|--------|
| 500 pour un modèle précis | Modèle Legacy ou indisponible à la demande | Géré par le repli automatique |
| 500 pour tous les modèles | Délai d'expiration de la Lambda | Définir le délai d'expiration de la Lambda à 30 secondes ou plus |

### L'affichage des répertoires indique « ❓ Environnement inconnu »

| Symptôme | Cause | Action |
|----------|-------|--------|
| « Environnement inconnu » affiché | `directoryType` a une valeur non prise en charge | Vérifier les cas du switch dans `page.tsx` |
| Répertoires vides | Données SID non enregistrées | Exécuter `setup-user-access.sh` |

---

## 8. Basculement des modes KB/Agent

### Vue d'ensemble

Un bouton de basculement des modes KB/Agent est placé dans l'en-tête et permet de passer d'un mode à l'autre sans rupture.

```
┌─────────────────────────────────────────────────────────┐
│ ≡  RAG System  [📚 KB] [🤖 Agent]  ➕  Nova Pro  🇯🇵  │
│                                                         │
│    📚 Knowledge Base  ← change dynamiquement selon le mode │
│    🤖 Agent                                             │
└─────────────────────────────────────────────────────────┘
```

### Mécanisme de basculement

| Élément | Description |
|---------|-------------|
| Position du bouton | À droite du titre dans l'en-tête |
| Gestion d'état | `useState` + paramètre d'URL (`?mode=agent`) |
| Persistance | Persisté par le paramètre d'URL (ajoutable aux favoris) |
| Valeur par défaut | Mode KB (sans paramètre `?mode`) |

### Comportement par mode

| Fonctionnalité | Mode KB | Mode Agent |
|----------------|---------|------------|
| Barre latérale | KBModeSidebar (en ligne) | AgentModeSidebar (composant) |
| Liste des modèles | `/api/bedrock/region-info` (tous les modèles) | `/api/bedrock/agent-models` (modèles compatibles Agent uniquement) |
| Méthode d'obtention des modèles | Configuration statique + API | API Bedrock `ListFoundationModels` (filtres `ON_DEMAND` + `TEXT`) |
| API de chat | `/api/bedrock/kb/retrieve` | `/api/bedrock/kb/retrieve` (avec l'indicateur `agentMode=true`) |
| Filtrage par SID | ✅ Oui | ✅ Oui (méthode hybride) |
| Badge d'en-tête | 📚 Knowledge Base (bleu) | 🤖 Agent (violet) |
| Affichage du mode de fonctionnement | 📚 Knowledge Base | 🤖 Agent |

### Méthode hybride du mode Agent

Le mode Agent adopte une méthode hybride pour réaliser un RAG sensible aux permissions.

```
Question de l'utilisateur
  │
  ▼
API KB Retrieve (recherche vectorielle)
  │
  ▼
Filtrage par SID (même pipeline que le mode KB)
  │ SID de l'utilisateur ∩ SID du document → autorisé/refusé
  ▼
Seuls les documents autorisés servent de contexte
  │
  ▼
API Converse (avec prompt système pour Agent)
  │ « En tant qu'agent IA, répondre en s'appuyant sur le raisonnement multi-étapes et la recherche de documents »
  ▼
Réponse + affichage des Citations
```

Les raisons de la méthode hybride sont les suivantes.

- L'API Bedrock Agent InvokeAgent ne laisse aucune possibilité de filtrage par SID côté application
- L'API KB Retrieve renvoie les métadonnées (`allowed_group_sids`), ce qui permet le filtrage par SID
- Le pipeline de filtrage par SID existant peut être réutilisé tel quel

### Récupération dynamique des modèles compatibles Agent

Les modèles compatibles Agent ne sont pas codés en dur ; ils sont récupérés dynamiquement depuis l'API Bedrock.

```
/api/bedrock/agent-models?region=ap-northeast-1
  │
  ▼
BedrockClient.ListFoundationModels({
  byOutputModality: 'TEXT',
  byInferenceType: 'ON_DEMAND',
})
  │
  ▼
Filtre :
  - entrée TEXT + sortie TEXT
  - inférence ON_DEMAND prise en charge
  - exclusion des modèles d'embedding
  │
  ▼
Liste des modèles compatibles Agent (aucune maintenance)
```

### Structure de l'AgentModeSidebar

La sélection du workflow est intégrée à la grille de cartes centrale et a donc été retirée de la barre latérale. La barre latérale se compose de l'affichage des informations de l'Agent et d'une section d'administration système repliable.

```
┌─────────────────────────┐
│ Informations workflow   │
│  [Sélection Agent ▼]    │
│  Agent ID: 1YZW9MRRSA   │
│  Nom de l'Agent: presentation..│
│  Statut: ✅ PREPARED    │
│  Description: Basé sur les données internes..│
│  [🚀 Créer] [🗑️ Supprimer]│
├─────────────────────────┤
│ ▶ ⚙️ Administration système │  ← CollapsiblePanel (replié par défaut)
│   Paramètres de région  │
│   Sélection du modèle IA│
│   Fonctionnalités       │
│   Historique du chat    │
└─────────────────────────┘
```

![Barre latérale du mode Agent](../screenshots/agent-mode-sidebar.png)

### Sélection du workflow

La sélection du workflow est intégrée à la grille de cartes centrale (voir la section 9). Au clic sur une carte, le Bedrock Agent correspondant à la catégorie est recherché automatiquement ou créé dynamiquement, et le prompt est placé automatiquement dans la zone de saisie du chat (événement personnalisé `agent-workflow-selected`).

### Flux d'appel de l'Agent (implémentation complète)

```
Question de l'utilisateur ou sélection du workflow
  │
  ▼
API InvokeAgent (Bedrock Agent Runtime)
  │ Agent ID + Alias ID + Session ID
  │ Réponse en streaming
  ▼
Raisonnement multi-étapes de l'Agent
  ├── Recherche KB (à l'intérieur de l'Agent)
  ├── Appel d'Action Group (si configuré)
  └── Génération de la réponse
  │
  ▼
Succès → réponse de l'Agent + Citations (extraites de la trace)
  │
  ▼ Repli en cas d'échec
API KB Retrieve → filtrage par SID → API Converse
  │ (méthode hybride, Permission-aware garanti)
  ▼
Réponse + affichage des Citations
```

### Fichiers associés

| Fichier | Rôle |
|---------|------|
| `docker/nextjs/src/app/[locale]/genai/page.tsx` | Bouton de basculement de mode, rendu conditionnel de la barre latérale |
| `docker/nextjs/src/components/bedrock/AgentModeSidebar.tsx` | Barre latérale du mode Agent |
| `docker/nextjs/src/components/bedrock/AgentInfoSection.tsx` | Sélection de l'Agent et affichage des informations |
| `docker/nextjs/src/components/bedrock/ModelSelector.tsx` | Sélection du modèle (bascule KB/Agent via la propriété `mode`) |
| `docker/nextjs/src/app/api/bedrock/agent-models/route.ts` | API des modèles compatibles Agent (récupération dynamique) |
| `docker/nextjs/src/app/api/bedrock/agent/route.ts` | API Agent (invoke, create, delete, list) |
| `docker/nextjs/src/hooks/useAgentMode.ts` | Logique de basculement de mode |
| `docker/nextjs/src/hooks/useAgentsList.ts` | Récupération de la liste des Agents |
| `docker/nextjs/src/store/useAgentStore.ts` | Gestion d'état des Agents (Zustand) |

---

## 9. Interface orientée tâches basée sur des cartes

### Vue d'ensemble

Cette fonctionnalité affiche une grille de cartes dans l'état initial de la zone de chat (lorsqu'il n'y a aucun message utilisateur). En mode KB, elle présente 14 cartes par objectif (recherche de documents, création de résumés, etc.) et des cartes par secteur (21 secteurs × 3 cartes, `INDUSTRY_CARDS`) que l'on change avec la sélection « Secteur » au-dessus de la liste des cartes. En mode Agent, elle présente 14 cartes de workflow (analyse financière, gestion de projet, création de présentations, etc.). L'utilisateur peut saisir un prompt en un clic.

![Grille de cartes du mode KB](../screenshots/kb-mode-cards-full.png)

Lorsqu'on choisit un secteur, l'affichage passe aux 3 cartes de ce secteur (trouver, rédiger, vérifier). Les images suivantes ont été prises sur le serveur de développement local (`next dev`) avec une authentification simulée. Il ne s'agit pas d'un environnement déployé, et les répertoires accessibles s'affichent à 0.

![Sélection du secteur (général)](../screenshots/industry-selector-general-ja.png)

![Cartes par secteur (juridique, japonais)](../screenshots/industry-cards-legal-ja.png)

![Cartes par secteur (industrie manufacturière, anglais)](../screenshots/industry-cards-manufacturing-en.png)

Ces écrans ont été pris dans un environnement déployé (ap-northeast-1, 2026-11-14) avec le pack juridique chargé par `demo-data/scripts/load-industry-pack.sh`. Lorsque l'utilisateur de démonstration du service juridique interroge sur un modèle de NDA depuis la carte « Extraction de clauses contractuelles », `nda-template-standard.md`, limité au service juridique et à Domain Admins, est cité avec le badge « Restreint ».

![Cartes par secteur (juridique, environnement déployé)](../screenshots/industry-live-legal-cards-ja.png)

![Réponse et citations pour l'utilisateur du service juridique](../screenshots/industry-live-legal-allowed-ja.png)

Si l'utilisateur de démonstration du service développement pose la même question, la citation se limite à `contract-review-guidelines.md`, ouvert à tous, et la réponse indique que le modèle de NDA est introuvable.

![Réponse et citations pour l'utilisateur du service développement](../screenshots/industry-live-legal-denied-ja.png)

```
┌─────────────────────────────────────────────────────────────┐
│ ≡  RAG System  [📚 KB] [🤖 Agent]  ➕  Nova Pro  🇯🇵      │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  ┌─ InfoBanner ──────────────────────────────────────────┐  │
│  │ admin@example.com | admin | 📁 3 répertoires       ▼  │  │
│  └───────────────────────────────────────────────────────┘  │
│                                                             │
│  [Tout] [Recherche] [Résumé] [Étude] [Analyse] ← CategoryFilter │
│                                                             │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐                    │
│  │ 🔍       │ │ 📝       │ │ 📚       │                    │
│  │ Recherche│ │ Création │ │ Questions│  ← TaskCard        │
│  │ de docs  │ │ de résumé│ │ d'étude  │                    │
│  └──────────┘ └──────────┘ └──────────┘                    │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐                    │
│  │ ⚖️       │ │ 🏷️       │ │ 📊       │                    │
│  │ Analyse  │ │ Recherche│ │ Résumé de│                    │
│  │ comparée │ │ par mots │ │ rapport  │                    │
│  └──────────┘ └──────────┘ └──────────┘                    │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

### Structure des composants

| Composant | Chemin du fichier | Rôle |
|-----------|-------------------|------|
| CardGrid | `docker/nextjs/src/components/cards/CardGrid.tsx` | Conteneur principal. Intègre InfoBanner, CategoryFilter et TaskCard, et gère l'affichage des cartes selon le mode, le filtrage et le tri par favoris |
| TaskCard | `docker/nextjs/src/components/cards/TaskCard.tsx` | Composant de carte individuelle (commun KB/Agent). Affiche l'icône, le titre, la description et le bouton favori |
| InfoBanner | `docker/nextjs/src/components/cards/InfoBanner.tsx` | Bandeau d'informations sur les permissions. Affiche de façon compacte, repliée ou dépliée, les informations de l'ancien texte d'introduction |
| CategoryFilter | `docker/nextjs/src/components/cards/CategoryFilter.tsx` | Pastilles de filtre par catégorie. Filtre les cartes selon les catégories du mode |

#### Hiérarchie des composants

```
CardGrid
├── InfoBanner          # Bandeau d'informations sur les permissions (replié/déplié)
├── CategoryFilter      # Pastilles de filtre par catégorie
└── TaskCard × N        # Cartes individuelles (affichage en grille)
    └── Bouton favori   # Bascule ★/☆
```

#### Props de CardGrid

```typescript
interface CardGridProps {
  mode: 'kb' | 'agent';
  locale: string;
  onCardClick: (promptTemplate: string, label: string) => void;
  username: string;
  role: string;
  userDirectories: any | null;
}
```

#### Props de TaskCard

```typescript
interface TaskCardProps {
  card: CardData;
  isFavorite: boolean;
  onFavoriteToggle: (cardId: string) => void;
  onClick: (promptTemplate: string, label: string) => void;
  locale: string;
}
```

### Données des cartes

Les données des cartes sont gérées de façon centralisée dans `docker/nextjs/src/constants/card-constants.ts`.

#### Définition du type CardData

```typescript
interface CardData {
  id: string;                // unique identifier (e.g. 'kb-doc-search')
  icon: string;              // emoji (e.g. '🔍')
  titleKey: string;          // translation key (e.g. 'cards.kb.docSearch.title')
  descriptionKey: string;    // translation key (e.g. 'cards.kb.docSearch.description')
  promptTemplateKey: string; // translation key (e.g. 'cards.kb.docSearch.prompt')
  category: string;          // category ID (e.g. 'search')
  mode: 'kb' | 'agent';     // display mode
}
```

#### Liste des cartes du mode KB (14 cartes)

##### Catégorie recherche (8 cartes)

| ID | Icône | Catégorie | Usage |
|----|-------|-----------|-------|
| `kb-doc-search` | 🔍 | search | Recherche de documents |
| `kb-doc-summary` | 📝 | summary | Création de résumés |
| `kb-quiz-gen` | 📚 | learning | Création de questions d'étude |
| `kb-compare` | ⚖️ | analysis | Analyse comparative |
| `kb-keyword-search` | 🏷️ | search | Recherche par mots-clés |
| `kb-report-summary` | 📊 | summary | Résumé de rapports |
| `kb-qa-gen` | ❓ | learning | Génération de Q&R |
| `kb-trend-analysis` | 📈 | analysis | Analyse de tendances |

##### Catégorie production (6 cartes)

| ID | Icône | Catégorie | Usage |
|----|-------|-----------|-------|
| `kb-presentation` | 🎬 | output | Création de présentations |
| `kb-approval` | 📋 | output | Création de demandes d'approbation |
| `kb-minutes` | 🗒️ | output | Création de comptes rendus |
| `kb-report-gen` | 📑 | output | Génération automatique de rapports |
| `kb-contract` | 📄 | output | Revue de contrats |
| `kb-onboarding` | 🎓 | output | Documents d'intégration |

#### Liste des cartes du mode Agent (14 cartes)

##### Catégorie recherche (8 cartes)

| ID | Icône | Catégorie | Usage |
|----|-------|-----------|-------|
| `agent-financial` | 📊 | financial | Analyse de rapports financiers |
| `agent-project` | 📝 | project | Suivi de l'avancement des projets |
| `agent-cross-search` | 🔍 | search | Recherche transversale dans les documents |
| `agent-hr` | 📋 | hr | Vérification des politiques RH |
| `agent-risk` | ⚠️ | financial | Analyse des risques |
| `agent-milestone` | 🎯 | project | Gestion des jalons |
| `agent-compliance` | 🔐 | hr | Vérification de la conformité |
| `agent-data-analysis` | 📉 | search | Analyse de données |

##### Catégorie production (6 cartes)

| ID | Icône | Catégorie | Usage |
|----|-------|-----------|-------|
| `agent-presentation` | 📊 | presentation | Création de présentations |
| `agent-approval` | 📋 | approval | Création de demandes d'approbation |
| `agent-minutes` | 📝 | minutes | Création de comptes rendus |
| `agent-report` | 📈 | report | Création de rapports |
| `agent-contract` | 📄 | contract | Revue de contrats |
| `agent-onboarding` | 🎓 | onboarding | Création de documents d'intégration |

![Grille de cartes du mode Agent](../screenshots/agent-mode-card-grid.png)

### Conditions d'affichage

L'affichage de CardGrid dépend de la présence de messages utilisateur.

| Condition | Affichage |
|-----------|-----------|
| Aucun message utilisateur (0 élément avec `role === 'user'` dans `messages`) | Affichage de CardGrid |
| Au moins un message utilisateur (1 élément ou plus avec `role === 'user'`) | Liste de messages ordinaire + bouton « 🔄 Retour à la sélection du workflow » |
| Clic sur le bouton « Nouveau chat » | Création d'une nouvelle session → CardGrid réaffiché |
| Clic sur le bouton « 🔄 Retour à la sélection du workflow » | Création d'une nouvelle session → CardGrid réaffiché |

```typescript
// Display switching logic in page.tsx
const hasUserMessages = currentSession?.messages?.some(m => m.role === 'user') ?? false;

{!hasUserMessages ? (
  <CardGrid
    mode={agentMode ? 'agent' : 'kb'}
    locale={memoizedLocale}
    onCardClick={(prompt, label) => {
      setInputText(prompt);
      if (agentMode) {
        window.dispatchEvent(new CustomEvent('agent-workflow-selected', {
          detail: { prompt, label }
        }));
      }
    }}
    username={user?.email || ''}
    role={user?.role || ''}
    userDirectories={userDirectories}
  />
) : (
  // Existing message list display
  currentSession?.messages?.map(...)
)}
```

### Bouton « Retour à la sélection du workflow »

Pendant le chat (lorsqu'il existe au moins un message utilisateur), le bouton « 🔄 Retour à la sélection du workflow » s'affiche au-dessus de la zone de saisie. Un clic crée une nouvelle session et ramène à la grille de cartes.

![Réponse du chat + Citation + bouton de retour](../screenshots/kb-mode-chat-citation.png)

| Élément | Description |
|---------|-------------|
| Condition d'affichage | Au moins un élément avec `role === 'user'` dans `currentSession.messages` |
| Position | Au-dessus de la zone de saisie du chat |
| Comportement | Crée un nouveau ChatSession et le définit avec `setCurrentSession`. La grille de cartes est réaffichée |
| Style | Apparence de lien textuel (`text-blue-600`), avec l'icône 🔄 |

### Gestion des favoris

#### Store Zustand

**Fichier** : `docker/nextjs/src/store/useFavoritesStore.ts`

```typescript
interface FavoritesStore {
  favorites: string[];                        // list of favorite card IDs
  toggleFavorite: (cardId: string) => void;   // toggle favorite (add/remove)
  isFavorite: (cardId: string) => boolean;    // favorite check
}
```

| Élément | Description |
|---------|-------------|
| Méthode de persistance | Middleware Zustand `persist` + localStorage |
| Clé localStorage | `card-favorites-storage` |
| Repli | Si localStorage n'est pas pris en charge, en mémoire uniquement (conservé pendant la session) |
| Comportement du tri | Les cartes favorites s'affichent en tête de grille. L'ordre relatif au sein de chaque groupe est conservé |

#### Logique de tri

```typescript
// card-constants.ts
function sortCardsByFavorites(cards: CardData[], favorites: string[]): CardData[] {
  const favoriteSet = new Set(favorites);
  const favoriteCards = cards.filter((card) => favoriteSet.has(card.id));
  const nonFavoriteCards = cards.filter((card) => !favoriteSet.has(card.id));
  return [...favoriteCards, ...nonFavoriteCards];
}
```

### Filtrage par catégorie

<!-- allow:source-language:start --> <!-- Japanese UI labels shown to users (ja column) -->

#### Catégories du mode KB

| ID de catégorie | Clé de traduction | Libellé affiché (ja) |
|-----------------|-------------------|----------------------|
| `all` | `cards.categories.all` | すべて |
| `search` | `cards.categories.search` | 検索 |
| `summary` | `cards.categories.summary` | 要約 |
| `learning` | `cards.categories.learning` | 学習 |
| `analysis` | `cards.categories.analysis` | 分析 |
| `output` | `cards.categories.output` | 資料作成 |

#### Catégories du mode Agent

| ID de catégorie | Clé de traduction | Libellé affiché (ja) |
|-----------------|-------------------|----------------------|
| `all` | `cards.categories.all` | すべて |
| `financial` | `cards.categories.financial` | 財務 |
| `project` | `cards.categories.project` | プロジェクト |
| `hr` | `cards.categories.hr` | 人事 |
| `search` | `cards.categories.search` | 検索 |
| `presentation` | `cards.categories.presentation` | 資料作成 |
| `approval` | `cards.categories.approval` | 申請・稟議 |
| `minutes` | `cards.categories.minutes` | 議事録 |
| `report` | `cards.categories.report` | レポート |
| `contract` | `cards.categories.contract` | 契約 |
| `onboarding` | `cards.categories.onboarding` | オンボーディング |

<!-- allow:source-language:end -->

#### Comportement du filtrage

| Action | Comportement |
|--------|--------------|
| Sélection d'une catégorie | N'affiche que les cartes de la catégorie sélectionnée |
| Sélection de « Tout » | Affiche toutes les cartes du mode courant |
| Changement de mode (KB↔Agent) | Remet la catégorie sélectionnée sur « Tout » |

### InfoBanner

Regroupe dans un bandeau compact les informations de l'ancien texte d'introduction.

#### État replié (par défaut)

Affichage sur une ligne : `Nom d'utilisateur | Rôle | 📁 Accès à N répertoires`

#### État déplié

| Élément affiché | Description |
|-----------------|-------------|
| Nom d'utilisateur | Adresse e-mail du Cognito JWT |
| Rôle | `admin` ou `user` |
| SID | Identifiant de sécurité de l'utilisateur |
| Liste des répertoires | 3 types : FSx / RAG / Embedding |
| Détail des permissions | Lecture ✅/❌, écriture ✅/❌, exécution ✅/❌ |

Toutes les informations de l'ancien texte d'introduction (nom d'utilisateur, rôle, SID, liste des répertoires, détail des permissions) sont conservées.

#### Props de InfoBanner

```typescript
interface InfoBannerProps {
  username: string;
  role: string;
  userDirectories: any | null;
  locale: string;
  isExpanded: boolean;
  onToggleExpand: () => void;
}
```

### Traduction

Les 8 langues sont prises en charge. Les clés de traduction sont définies dans l'espace de noms `cards` de `messages/{locale}.json` de chaque langue.

| Langue | Locale | Fichier de traduction |
|--------|--------|-----------------------|
| Japonais | `ja` | `docker/nextjs/src/messages/ja.json` |
| Anglais | `en` | `docker/nextjs/src/messages/en.json` |
| Chinois (simplifié) | `zh-CN` | `docker/nextjs/src/messages/zh-CN.json` |
| Chinois (traditionnel) | `zh-TW` | `docker/nextjs/src/messages/zh-TW.json` |
| Coréen | `ko` | `docker/nextjs/src/messages/ko.json` |
| Français | `fr` | `docker/nextjs/src/messages/fr.json` |
| Allemand | `de` | `docker/nextjs/src/messages/de.json` |
| Espagnol | `es` | `docker/nextjs/src/messages/es.json` |

#### Structure des clés de traduction

```json
{
  "cards": {
    "categories": {
      "all": "All",
      "search": "Search",
      "summary": "Summary",
      "learning": "Learning",
      "analysis": "Analysis",
      "output": "Document Creation",
      "financial": "Financial",
      "project": "Project",
      "hr": "HR",
      "presentation": "Document Creation",
      "approval": "Approval",
      "minutes": "Minutes",
      "report": "Report",
      "contract": "Contract",
      "onboarding": "Onboarding"
    },
    "kb": {
      "docSearch": { "title": "...", "description": "...", "prompt": "..." },
      "docSummary": { "title": "...", "description": "...", "prompt": "..." },
      "quizGen": { "title": "...", "description": "...", "prompt": "..." },
      "compare": { "title": "...", "description": "...", "prompt": "..." },
      "keywordSearch": { "title": "...", "description": "...", "prompt": "..." },
      "reportSummary": { "title": "...", "description": "...", "prompt": "..." },
      "qaGen": { "title": "...", "description": "...", "prompt": "..." },
      "trendAnalysis": { "title": "...", "description": "...", "prompt": "..." },
      "presentation": { "title": "...", "description": "...", "prompt": "..." },
      "approval": { "title": "...", "description": "...", "prompt": "..." },
      "minutes": { "title": "...", "description": "...", "prompt": "..." },
      "reportGen": { "title": "...", "description": "...", "prompt": "..." },
      "contract": { "title": "...", "description": "...", "prompt": "..." },
      "onboarding": { "title": "...", "description": "...", "prompt": "..." }
    },
    "agent": {
      "financial": { "title": "...", "description": "...", "prompt": "..." },
      "project": { "title": "...", "description": "...", "prompt": "..." },
      "crossSearch": { "title": "...", "description": "...", "prompt": "..." },
      "hr": { "title": "...", "description": "...", "prompt": "..." },
      "risk": { "title": "...", "description": "...", "prompt": "..." },
      "milestone": { "title": "...", "description": "...", "prompt": "..." },
      "compliance": { "title": "...", "description": "...", "prompt": "..." },
      "dataAnalysis": { "title": "...", "description": "...", "prompt": "..." },
      "presentation": { "title": "...", "description": "...", "prompt": "..." },
      "approval": { "title": "...", "description": "...", "prompt": "..." },
      "minutes": { "title": "...", "description": "...", "prompt": "..." },
      "report": { "title": "...", "description": "...", "prompt": "..." },
      "contract": { "title": "...", "description": "...", "prompt": "..." },
      "onboarding": { "title": "...", "description": "...", "prompt": "..." }
    },
    "infoBanner": {
      "directoriesCount": "Access to {count} directories",
      "showDetails": "Show details",
      "hideDetails": "Hide details",
      "user": "User",
      "role": "Role",
      "sid": "SID",
      "directories": "Directories",
      "permissions": "Permissions",
      "read": "Read",
      "write": "Write",
      "execute": "Execute",
      "available": "Available",
      "unavailable": "Unavailable"
    },
    "favorites": {
      "addToFavorites": "Add to favorites",
      "removeFromFavorites": "Remove from favorites"
    }
  }
}
```

### Fichiers associés

| Fichier | Rôle |
|---------|------|
| `docker/nextjs/src/components/cards/CardGrid.tsx` | Conteneur principal de la grille de cartes |
| `docker/nextjs/src/components/cards/TaskCard.tsx` | Composant de carte individuelle (commun KB/Agent) |
| `docker/nextjs/src/components/cards/InfoBanner.tsx` | Bandeau d'informations sur les permissions (replié/déplié) |
| `docker/nextjs/src/components/cards/CategoryFilter.tsx` | Pastilles de filtre par catégorie |
| `docker/nextjs/src/constants/card-constants.ts` | Définition des données de cartes, fonctions utilitaires, AGENT_CATEGORY_MAP |
| `docker/nextjs/src/store/useFavoritesStore.ts` | Store Zustand de gestion des favoris |
| `docker/nextjs/src/services/cardAgentBindingService.ts` | Service de recherche d'Agent, de création dynamique et de liaison aux cartes |
| `docker/nextjs/src/store/useCardAgentMappingStore.ts` | Persistance de la correspondance carte-Agent |
| `docker/nextjs/src/messages/{locale}.json` | Fichiers de traduction (espace de noms `cards`) |
| `docker/nextjs/src/app/[locale]/genai/page.tsx` | Intégration de CardGrid, contrôle des conditions d'affichage, bouton de retour |

---

## 10. Refonte de la disposition de la barre latérale

### Vue d'ensemble

La barre latérale du mode Agent est repensée : les System Settings (région, sélection du modèle, etc.) deviennent repliables, et la section workflow est placée en haut de la barre latérale.

### Structure de la disposition

Dans les modes KB et Agent, la section d'administration système (région, sélection du modèle, etc.) est repliable.

#### Mode KB

```
┌─────────────────────────┐
│ Informations utilisateur │
│  admin@example.com       │
│  (administrator)         │
├─────────────────────────┤
│ Permissions d'accès      │
│  📁 Répertoires ✅ Lecture │
├─────────────────────────┤
│ ▶ ⚙️ Administration système │  ← CollapsiblePanel (repliable)
│   Région Bedrock        │
│   Sélection du modèle IA│
│   Historique du chat    │
│   Fonctionnalités KB    │
└─────────────────────────┘
```

#### Mode Agent

```
┌─────────────────────────┐
│ Informations workflow   │
│  [Sélection Agent ▼]    │
│  Agent ID / Nom de l'Agent │
│  Statut / Description   │
│  [🚀 Créer] [🗑️ Supprimer]│
├─────────────────────────┤
│ ▶ ⚙️ Administration système │  ← CollapsiblePanel (replié par défaut)
│   Paramètres de région  │
│   Sélection du modèle IA│
│   Fonctionnalités       │
│   Historique du chat    │
└─────────────────────────┘
```

### Nouveaux composants

| Composant | Chemin du fichier | Rôle |
|-----------|-------------------|------|
| CollapsiblePanel | `docker/nextjs/src/components/ui/CollapsiblePanel.tsx` | Panneau repliable/dépliable. Enveloppe la section System Settings |
| WorkflowSection | `docker/nextjs/src/components/ui/WorkflowSection.tsx` | Liste des cartes de workflow. Affichée en haut de la barre latérale en mode Agent |

### Gestion d'état

| Store | Chemin du fichier | Rôle |
|-------|-------------------|------|
| useSidebarStore | `docker/nextjs/src/store/useSidebarStore.ts` | Gestion de l'état replié de la barre latérale (Zustand + persistance localStorage) |

### Spécification du comportement

| Élément | Description |
|---------|-------------|
| État par défaut | System Settings : replié (dans les deux modes KB/Agent) |
| Persistance | Middleware Zustand persist via localStorage |
| En mode KB | Informations utilisateur + permissions d'accès + administration système repliable |
| En mode Agent | Informations de l'Agent (sélection, création, suppression) + administration système repliable |

---

## 11. Liaison dynamique Agent-Carte

### Vue d'ensemble

Cette fonctionnalité recherche, au clic sur une carte, l'Agent correspondant à la catégorie ; s'il n'existe pas, elle le crée dynamiquement et le lie à la carte.

### Flux

```
Clic sur la carte
  │
  ▼
cardAgentBindingService
  │ 1. Déterminer la catégorie avec AGENT_CATEGORY_MAP
  │ 2. Rechercher un Agent existant (correspondance de nom)
  │ 3. Introuvable → création dynamique avec l'API Bedrock CreateAgent
  │ 4. Persister la correspondance carte-Agent
  ▼
Exécution avec l'API Agent InvokeAgent
```

### AGENT_CATEGORY_MAP (10 catégories)

Correspondance qui définit le lien entre la catégorie d'une carte et un Agent. Pour chaque catégorie, un préfixe de nom d'Agent, un prompt système et un modèle recommandé sont définis.

| Catégorie | Préfixe du nom d'Agent | Usage |
|-----------|------------------------|-------|
| financial | FinancialAnalysis | Analyse de rapports financiers et des risques |
| project | ProjectManagement | Avancement des projets et gestion des jalons |
| hr | HRPolicy | Politiques RH et conformité |
| search | DocumentSearch | Recherche transversale dans les documents et analyse de données |
| presentation | PresentationDraft | Création de présentations |
| approval | ApprovalDocument | Création de demandes d'approbation |
| minutes | MeetingMinutes | Création de comptes rendus |
| report | ReportGeneration | Création de rapports |
| contract | ContractReview | Revue de contrats |
| onboarding | OnboardingGuide | Intégration (onboarding) |

### Fichiers associés

| Fichier | Rôle |
|---------|------|
| `docker/nextjs/src/services/cardAgentBindingService.ts` | Service de recherche d'Agent, de création dynamique et de liaison aux cartes |
| `docker/nextjs/src/store/useCardAgentMappingStore.ts` | Persistance de la correspondance carte-Agent (Zustand + localStorage) |
| `docker/nextjs/src/app/api/bedrock/agent/route.ts` | API CRUD des Agents (create, list, delete, invoke) |

---

## 12. Cartes de workflow orientées production

### Vue d'ensemble

Les cartes du mode Agent passent à 14 au total : 8 cartes « recherche » et 6 cartes « production ». Les cartes de production visent à générer des livrables concrets (présentations, demandes d'approbation, comptes rendus, rapports, contrats, documents d'intégration).

### Liste des cartes du mode Agent (14 cartes)

#### Catégorie recherche (8 cartes existantes)

| ID | Icône | Catégorie | Usage |
|----|-------|-----------|-------|
| `agent-financial` | 📊 | financial | Analyse de rapports financiers |
| `agent-project` | 📝 | project | Suivi de l'avancement des projets |
| `agent-cross-search` | 🔍 | search | Recherche transversale dans les documents |
| `agent-hr` | 📋 | hr | Vérification des politiques RH |
| `agent-risk` | ⚠️ | financial | Analyse des risques |
| `agent-milestone` | 🎯 | project | Gestion des jalons |
| `agent-compliance` | 🔐 | hr | Vérification de la conformité |
| `agent-data-analysis` | 📉 | search | Analyse de données |

#### Catégorie production (6 nouvelles cartes)

| ID | Icône | Catégorie | Usage |
|----|-------|-----------|-------|
| `agent-presentation` | 🎤 | presentation | Création de présentations |
| `agent-approval` | 📑 | approval | Création de demandes d'approbation |
| `agent-minutes` | 🗒️ | minutes | Création de comptes rendus |
| `agent-report` | 📈 | report | Création de rapports |
| `agent-contract` | 📄 | contract | Revue de contrats |
| `agent-onboarding` | 🎓 | onboarding | Création de documents d'intégration |

### Comportement au clic sur une carte

1. Consulter `AGENT_CATEGORY_MAP` à partir de la catégorie de la carte
2. `cardAgentBindingService` recherche l'Agent correspondant ou le crée dynamiquement
3. Persister la correspondance dans `useCardAgentMappingStore`
4. Exécuter le prompt avec l'API Agent InvokeAgent

---

## 13. Affichage des citations : chemin de fichier et badge de niveau d'accès

### Vue d'ensemble

Le composant CitationDisplay (`docker/nextjs/src/components/chat/CitationDisplay.tsx`) affiche, pour chaque document source d'un résultat de recherche RAG, le chemin du fichier sur FSx et un badge de niveau d'accès.

### Affichage du chemin de fichier

Le chemin du fichier sur FSx est extrait de l'URI S3 et affiché. Inclure le chemin du répertoire, et pas seulement le nom du fichier, évite toute confusion lorsque des fichiers du même nom existent dans des dossiers différents.

| Format | Exemple |
|--------|---------|
| URI S3 | `s3://bucket-alias/confidential/financial-report.md` |
| Chemin affiché | `confidential/financial-report.md` |

```typescript
// Extract the FSx file path from the S3 URI
function extractFilePath(s3Uri: string, fileName: string): string {
  if (!s3Uri) return fileName;
  const withoutProtocol = s3Uri.replace(/^s3:\/\/[^/]+\//, '');
  return withoutProtocol || fileName;
}
```

### Badge de niveau d'accès

| Valeur de `access_level` | Couleur du badge | Libellé affiché | Signification |
|--------------------------|------------------|-----------------|---------------|
| `public` | Vert (Green) | Accessible à tous | SID Everyone (accessible à tous les utilisateurs) |
| `confidential` | Rouge (Red) | Administrateurs uniquement | Accessible uniquement avec le SID Domain Admins |
| `restricted` | Jaune (Yellow) | Groupes spécifiques | Groupes spécifiques (exemple : Engineering + Domain Admins) |
| Autre / non défini | Jaune (Yellow) | (valeur brute affichée telle quelle) | Niveau d'accès non classé |

Si `access_level` n'est pas défini (`metadata.access_level` n'existe pas), le badge lui-même n'est pas affiché.

### Source des données

Le libellé du badge provient du champ `access_level` de `.metadata.json`, associé au document sur S3.

```json
{
  "metadataAttributes": {
    "access_level": "public",
    "allowed_group_sids": ["S-1-1-0"]
  }
}
```

`access_level` est une étiquette de classification du document (pour l'affichage) ; le contrôle d'accès réel s'effectue par le filtrage de SID avec `allowed_group_sids`. Les usages des deux champs sont les suivants.

| Champ | Usage |
|-------|-------|
| `access_level` | Utilisé pour le badge de l'interface (classification visuelle) |
| `allowed_group_sids` | Utilisé pour la correspondance de SID côté serveur (contrôle réel des permissions) |

Les deux sont indépendants ; modifier `access_level` n'a aucun effet sur le contrôle d'accès.

### Personnalisation des libellés

Pour ajouter une nouvelle valeur de `access_level`, ajouter un case dans la fonction `getAccessLevelLabel()` de `CitationDisplay.tsx`.

```typescript
// docker/nextjs/src/components/chat/CitationDisplay.tsx
function getAccessLevelLabel(accessLevel: string): string {
  switch (accessLevel) {
    case 'public':
      return 'Accessible to all';
    case 'confidential':
      return 'Admins only';
    case 'restricted':
      return 'Specific groups';
    // Add a new access level:
    case 'internal':
      return 'Internal only';
    default:
      return accessLevel; // Undefined values are shown as-is
  }
}
```

Pour changer la couleur du badge, modifier les classes Tailwind CSS correspondant aux branches conditionnelles du même fichier (`access_level === 'public'`, etc.).

---

## 10. Agent Directory : écran de gestion des Agents

**Dernière mise à jour** : 2026-03-29

### Vue d'ensemble

L'Agent Directory (`/[locale]/genai/agents`) est un écran dédié qui liste et gère les Bedrock Agents sous forme de catalogue. Il est conçu en s'inspirant du modèle d'expérience utilisateur de l'Agent Directory de Bedrock Engineer.

### Méthode d'accès

- URL : `/{locale}/genai/agents` (exemple : `/ja/genai/agents`, `/en/genai/agents`)
- Accès par le lien « 📋 Liste des Agents » de l'en-tête
- Accès par l'onglet « Liste des Agents » de la barre de navigation

![Agent Directory : liste avec onglets entreprise](../screenshots/agent-directory-enterprise.png)

### Barre de navigation

Trois onglets s'affichent en haut de l'écran.

| Onglet | Destination | Description |
|--------|-------------|-------------|
| Mode Agent | `/genai?mode=agent` | Écran de la grille de cartes du mode Agent |
| Liste des Agents | `/genai/agents` | Agent Directory (écran actuel) |
| Mode KB | `/genai` | Écran de la grille de cartes du mode KB |

À droite de la barre de navigation se trouvent le bouton de thème sombre (☀️/🌙) et une liste déroulante de changement de langue.

### Liste des Agents (vue grille)

#### Recherche et filtrage

| Fonctionnalité | Description |
|----------------|-------------|
| Recherche textuelle | Recherche par correspondance partielle, insensible à la casse, sur le nom et la description de l'Agent |
| Filtre par catégorie | 10 catégories (financial, project, hr, search, presentation, approval, minutes, report, contract, onboarding) + « Tout » |

La recherche et le filtre par catégorie sont combinables (condition AND).

#### Carte Agent

Chaque carte affiche les informations suivantes.

| Élément | Description |
|---------|-------------|
| Nom de l'Agent | Nom du Bedrock Agent |
| Badge de statut | Prêt (vert) / En création ou en préparation (bleu + spinner) / Échec (rouge) / Autre (gris) |
| Description | Description de l'Agent (2 lignes au maximum) |
| Étiquette de catégorie | Estimée automatiquement par correspondance de mots-clés dans le nom et la description de l'Agent (étiquette violette) |

Un clic sur la carte mène au panneau de détail.

#### Correspondance des couleurs des badges de statut

| Statut | Couleur | Spinner |
|--------|---------|---------|
| PREPARED | Vert | Non |
| CREATING / PREPARING | Bleu | Oui |
| FAILED | Rouge | Non |
| NOT_PREPARED / DELETING / VERSIONING / UPDATING | Gris | Non |

### Panneau de détail de l'Agent

Écran de détail affiché au clic sur une carte Agent.

#### Éléments affichés

| Élément | Source de données |
|---------|-------------------|
| Agent ID | `GetAgentCommand` |
| Nom de l'Agent | Idem |
| Description | Idem |
| Statut | Idem |
| Modèle | `foundationModel` |
| Version | `agentVersion` |
| Date de création | `createdAt` (date adaptée à la locale) |
| Dernière mise à jour | `updatedAt` (date adaptée à la locale) |
| Prompt système | `instruction` (repliable) |
| Groupes d'actions | `actionGroups[]` (affichage en liste) |

#### Boutons d'action

| Bouton | Comportement |
|--------|--------------|
| Utiliser dans le chat | Définit `useAgentStore.selectedAgentId` et navigue vers `/genai?mode=agent` |
| Modifier | Bascule vers le formulaire de modification en ligne |
| Exporter | Télécharge la configuration de l'Agent en fichier JSON (si `enableAgentSharing`) |
| Téléverser dans le bucket partagé | Téléverse la configuration de l'Agent dans le bucket S3 partagé (si `enableAgentSharing`) |
| Créer une planification | Configure une exécution périodique cron avec EventBridge Scheduler (si `enableAgentSchedules`) |
| Supprimer | Boîte de dialogue de confirmation contenant le nom de l'Agent → exécution de l'API Delete |

![Panneau de détail de l'Agent (avec fonctions d'export, de partage et de planification)](../screenshots/agent-detail-panel.png)

### Formulaire de modification de l'Agent

Formulaire affiché par le bouton « Modifier » du panneau de détail.

| Champ | Type | Validation |
|-------|------|------------|
| Nom de l'Agent | Saisie de texte | 3 caractères ou plus obligatoires |
| Description | Saisie de texte | Facultative |
| Prompt système | Zone de texte | Facultatif |
| Modèle | Liste déroulante | Choix parmi 7 modèles |

À l'enregistrement, `Update API` → `PrepareAgent` est exécuté. En cas d'erreur, le contenu saisi dans le formulaire est conservé.

### Formulaire de création d'un Agent (à partir d'un modèle)

Il s'affiche lorsqu'on clique sur « Créer à partir du modèle » sur une carte de modèle, ou lorsqu'on clique sur une carte du mode Agent alors que l'Agent n'est pas encore créé.

#### Liste des modèles (10 catégories)

| Catégorie | Modèle de nom d'Agent | Modèle IA |
|-----------|-----------------------|-----------|
| financial | financial-analysis-agent | Claude 3 Haiku |
| project | project-management-agent | Claude 3 Haiku |
| hr | hr-policy-agent | Claude 3 Haiku |
| search | cross-search-agent | Claude 3 Haiku |
| presentation | presentation-creator-agent | Claude 3 Haiku |
| approval | approval-document-agent | Claude 3 Haiku |
| minutes | meeting-minutes-agent | Claude 3 Haiku |
| report | report-generator-agent | Claude 3 Haiku |
| contract | contract-review-agent | Claude 3 Haiku |
| onboarding | onboarding-guide-agent | Claude 3 Haiku |

Les valeurs du modèle sont préremplies, mais tous les champs (nom de l'Agent, description, prompt système, modèle) peuvent être modifiés avant la création.

![Formulaire de création d'un Agent](../screenshots/agent-creator-form.png)

#### Flux de création

```
Sélection du modèle → affichage du formulaire de création (valeurs modifiables)
  → clic sur « Créer et déployer »
  → CreateAgent → PrepareAgent → CreateAgentAlias
  → affichage de la progression (création → préparation → terminé)
  → ajout automatique à la liste des Agents
```

#### Flux de création depuis une carte du mode Agent

```
Clic sur une carte en mode Agent
  → vérification du cache → recherche d'un Agent existant (correspondance de mots-clés)
  → s'il est introuvable : redirection vers /genai/agents?create={category}
  → le formulaire de création de l'Agent Directory s'ouvre automatiquement
  → après la création, retour à la liste des Agents
```

### Intégration API

L'Agent Directory partage l'API existante `/api/bedrock/agent` et n'ajoute aucun nouveau point de terminaison.

| Action | Requête | Usage |
|--------|---------|-------|
| `list` | `POST {action: 'list'}` | Récupérer la liste des Agents |
| `get` | `POST {action: 'get', agentId}` | Récupérer le détail d'un Agent |
| `create` | `POST {action: 'create', agentName, instruction, foundationModel, description, attachActionGroup}` | Créer un Agent à partir d'un modèle |
| `update` | `POST {action: 'update', agentId, agentName, description, instruction, foundationModel}` | Enregistrer la modification d'un Agent |
| `delete` | `POST {action: 'delete', agentId}` | Supprimer un Agent |

### Gestion d'état

| Store | Usage | Persistance |
|-------|-------|-------------|
| `useAgentDirectoryStore` | Liste des Agents, Agent sélectionné, requête de recherche, catégorie, mode d'affichage, progression de la création | Non (récupéré à chaque fois par l'API) |
| `useAgentStore` | `selectedAgentId` (Agent utilisé dans l'écran de chat) | localStorage |
| `useCardAgentMappingStore` | Correspondance ID de carte → Agent ID | localStorage |

### Prise en charge de l'i18n

8 langues (ja, en, ko, zh-CN, zh-TW, fr, de, es) sont prises en charge par l'espace de noms `agentDirectory`. Les clés de traduction sont définies à la fois dans `messages/{locale}.json` et dans `src/messages/{locale}.json`.

### Structure des composants

```
AgentDirectoryPage (page.tsx)
├── NavigationBar          # Onglets Mode Agent / Liste des Agents / Mode KB
├── ThemeToggle            # Bascule du thème sombre
├── LanguageSwitcher       # Changement de langue
└── AgentDirectory         # Conteneur principal
    ├── TabBar                      # Liste des Agents / Agents partagés / Tâches planifiées
    ├── ImportButton                # Bouton d'import JSON
    ├── SearchBar + CategoryFilter  # Recherche et filtre
    ├── AgentCard[]                 # Grille de cartes Agent
    ├── AgentTemplateSection        # Liste des modèles
    │   └── TemplateCard[]          # Carte de modèle
    ├── AgentDetailPanel            # Affichage du détail de l'Agent
    │   ├── ScheduleForm            # Paramétrage de la planification
    │   └── ExecutionHistoryList    # Historique d'exécution
    ├── AgentEditor                 # Formulaire de modification de l'Agent
    │   ├── ActionGroupSelector     # Sélection des outils
    │   ├── GuardrailSettings       # Paramétrage des garde-fous
    │   └── InferenceProfileSelector # Sélection du profil d'inférence
    ├── AgentCreator                # Formulaire de création de l'Agent
    │   ├── ActionGroupSelector     # Sélection des outils
    │   ├── GuardrailSettings       # Paramétrage des garde-fous
    │   └── InferenceProfileSelector # Sélection du profil d'inférence
    ├── ImportDialog                # Boîte de dialogue d'import JSON
    └── SharedConfigPreview         # Aperçu de la configuration d'Agent partagée
```

### Gestion des erreurs

| Cas d'erreur | Traitement |
|--------------|------------|
| Échec de la récupération de la liste des Agents | Message d'erreur + bouton de nouvel essai |
| Échec de la récupération du détail d'un Agent | Message d'erreur, retour à la vue grille |
| Échec de la création d'un Agent | Erreur affichée dans la barre de progression, saisie du formulaire conservée |
| Échec de la mise à jour d'un Agent | Message d'erreur, saisie du formulaire conservée |
| Échec de la suppression d'un Agent | Message d'erreur |
| 0 résultat après filtrage | Message « Aucun Agent correspondant n'a été trouvé » |

---

## 11. Barre latérale : paramètres de l'historique du chat

**Dernière mise à jour** : 2026-03-29

### Vue d'ensemble

Le paramètre d'enregistrement de l'historique du chat s'affiche comme section indépendante de la barre latérale, commune aux modes KB et Agent (placée au-dessus du CollapsiblePanel d'administration système).

### Contenu affiché

| État | Icône | Texte | Couleur de fond |
|------|-------|-------|-----------------|
| Enregistrement activé | 💾 | « Enregistrer l'historique » + « Enregistrement automatique » | Vert (`bg-green-100`) |
| Enregistrement désactivé | 🚫 | « Historique désactivé » + « Session uniquement » | Gris (`bg-gray-50`) |

### Flux de données

```
Clic sur le bouton de bascule
  → useChatStore.setSaveHistory(!saveHistory)
  → si saveHistory === true :
    → saveChatHistory() s'exécute automatiquement après l'envoi d'un message
    → enregistrement dans la table DynamoDB chat-history
```

### Différences entre le mode KB et le mode Agent

| Élément | Mode KB | Mode Agent |
|---------|---------|------------|
| Position dans la barre latérale | Sous les informations sur les répertoires FSx | Sous la section d'informations de l'Agent |
| Store | `useChatStore.saveHistory` | `useChatStore.saveHistory` (commun) |
| Destination de l'enregistrement | DynamoDB | DynamoDB (commun) |

#### Barre latérale du mode KB

![Barre latérale du mode KB](../screenshots/kb-mode-sidebar.png)

#### Barre latérale du mode Agent

![Barre latérale du mode Agent](../screenshots/agent-mode-sidebar.png)

---

## 12. Zone de saisie des messages

**Dernière mise à jour** : 2026-03-29

### Disposition

```
[➕] [Champ de saisie de texte                    ] [Bouton d'envoi]
```

| Élément | Description |
|---------|-------------|
| Bouton ➕ | Démarre une nouvelle session de chat. Retour à la grille de cartes |
| Saisie de texte | Saisie du message. Désactivée pendant l'envoi |
| Bouton d'envoi | Envoie le message. Désactivé si la saisie est vide ou pendant l'envoi |

Pendant le chat, le lien « 🔄 Retour à la sélection du workflow » s'affiche au-dessus de la zone de saisie.

---

## Guide de prise de captures d'écran

Pour prendre les captures d'écran de la documentation, photographier chaque écran selon les étapes suivantes.

### Captures d'écran nécessaires

| Nom du fichier | Écran | Étapes de prise de vue |
|----------------|-------|------------------------|
| `agent-directory-enterprise.png` | Liste de l'Agent Directory (avec onglets entreprise) | Accéder à `/ja/genai/agents` |
| `agent-directory-shared-tab.png` | Onglet des Agents partagés | Dans l'Agent Directory, cliquer sur l'onglet « Agents partagés » |
| `agent-directory-schedules-tab.png` | Onglet des tâches planifiées | Dans l'Agent Directory, cliquer sur l'onglet « Tâches planifiées » |
| `agent-creator-form.png` | Formulaire de création d'un Agent | Cliquer sur « Créer à partir du modèle » d'un modèle |
| `agent-detail-panel.png` | Panneau de détail de l'Agent | Dans la liste des Agents, cliquer sur une carte Agent |
| `agent-mode-card-grid.png` | Grille de cartes du mode Agent | Accéder à `/ja/genai?mode=agent` |
| `kb-mode-cards-full.png` | Grille de cartes du mode KB | Accéder à `/ja/genai` |
| `kb-mode-chat-citation.png` | Réponse du chat + Citation | Envoyer une question en mode KB |

Destination d'enregistrement : `docs/screenshots/`

---

## 14. Fonctionnalités d'entreprise Agent (optionnel)

**Dernière mise à jour** : 2026-03-30

### Vue d'ensemble

Ensemble de fonctionnalités de gestion des Agents pour l'entreprise, que l'on active par des paramètres facultatifs lors du déploiement CDK.

### Comment activer

```bash
# Enable the Agent sharing feature
npx cdk deploy --all -c enableAgentSharing=true

# Enable the scheduled Agent execution feature
npx cdk deploy --all -c enableAgentSchedules=true

# Enable both
npx cdk deploy --all -c enableAgent=true -c enableAgentSharing=true -c enableAgentSchedules=true
```

### 5 fonctionnalités

| # | Fonctionnalité | Paramètre CDK | Ressources ajoutées |
|---|----------------|---------------|---------------------|
| 1 | Agent Tool Selection UI | Aucun (fonction d'interface uniquement) | Aucune |
| 2 | Guardrails UI Settings | `enableGuardrails` | Bedrock Guardrail |
| 3 | Application Inference Profiles | Aucun (fonction d'interface uniquement) | Aucune |
| 4 | Organization Sharing | `enableAgentSharing` | Bucket S3 (`${prefix}-shared-agents`) |
| 5 | Background Agent | `enableAgentSchedules` | Lambda + DynamoDB + EventBridge Scheduler |

### 1. Agent Tool Selection UI

Ajoute des cases à cocher de sélection d'Action Group (outils) aux formulaires de création et de modification d'un Agent. On peut choisir parmi PermissionAwareSearch, Browser et CodeInterpreter.

### 2. Guardrails UI Settings

Ajoute aux formulaires de création et de modification d'un Agent un bouton d'activation des garde-fous et une liste déroulante de sélection de l'ID. Les garde-fous sont récupérés dynamiquement avec l'API Bedrock ListGuardrails.

### 3. Application Inference Profiles

Ajoute aux formulaires de création et de modification d'un Agent la sélection d'un profil d'inférence et la saisie de balises de coût (service, projet).

### 4. Organization Sharing (`enableAgentSharing`)

Fonction d'export/import JSON de la configuration d'un Agent et bucket S3 partagé.

- Boutons « Exporter » et « Téléverser dans le bucket partagé » dans le panneau de détail de l'Agent
- Bouton « Importer » et boîte de dialogue de téléversement d'un fichier JSON dans l'Agent Directory
- L'onglet « Agents partagés » permet de lister, prévisualiser et importer les configurations partagées du bucket S3

Ressource CDK : bucket S3 (chiffrement géré par S3, Intelligent-Tiering à 90 jours)

### 5. Background Agent (`enableAgentSchedules`)

Exécution périodique d'un Agent avec EventBridge Scheduler + Lambda.

- Section « Paramétrage de la planification » dans le panneau de détail de l'Agent (saisie d'une expression cron, configuration du prompt)
- L'onglet « Tâches planifiées » affiche la liste de toutes les planifications et l'historique d'exécution
- Bouton d'exécution manuelle

Ressources CDK :
- Fonction Lambda (`${prefix}-agent-scheduler`, Node.js 22.x, délai d'expiration de 5 minutes)
- Table DynamoDB d'historique d'exécution (`${prefix}-agent-executions`, avec GSI, TTL de 90 jours)

### Interface à onglets de l'Agent Directory

Lorsque les fonctionnalités d'entreprise sont activées, l'Agent Directory affiche trois onglets.

| Onglet | Contenu |
|--------|---------|
| Liste des Agents | Grille de cartes Agent existante + modèles |
| Agents partagés | Liste des configurations d'Agent du bucket S3 partagé (si `enableAgentSharing`) |
| Tâches planifiées | Liste des planifications de tous les Agents + historique d'exécution (si `enableAgentSchedules`) |

#### Onglet des Agents partagés

![Onglet des Agents partagés](../screenshots/agent-directory-shared-tab.png)

#### Onglet des tâches planifiées

![Onglet des tâches planifiées](../screenshots/agent-directory-schedules-tab.png)

### Liste des API

| Point de terminaison | Action | Description |
|----------------------|--------|-------------|
| `/api/bedrock/agent` | `listActionGroups` | Liste des Action Groups liés à l'Agent |
| `/api/bedrock/agent` | `listAvailableActionGroups` | Modèles d'Action Group disponibles |
| `/api/bedrock/agent` | `listGuardrails` | Liste des garde-fous |
| `/api/bedrock/agent` | `listInferenceProfiles` | Liste des profils d'inférence |
| `/api/bedrock/agent-sharing` | `exportConfig` / `importConfig` | Export/import JSON de la configuration d'un Agent |
| `/api/bedrock/agent-sharing` | `uploadSharedConfig` / `listSharedConfigs` / `downloadSharedConfig` | Opérations sur le bucket S3 partagé |
| `/api/bedrock/agent-schedules` | `createSchedule` / `updateSchedule` / `deleteSchedule` / `listSchedules` | CRUD d'EventBridge Scheduler |
| `/api/bedrock/agent-schedules` | `getExecutionHistory` / `manualTrigger` | Récupération de l'historique d'exécution et exécution manuelle |

---

## 14. Interface de connexion AD : prise en charge de la fédération SAML

### Vue d'ensemble

Lorsque la fédération SAML AD est activée (`enableAdFederation=true`), un bouton « Se connecter avec AD » est ajouté à la page de connexion, et le flux SAML via l'interface hébergée (Hosted UI) de Cognito est pris en charge.

### Conditions d'affichage

| Condition | Affichage |
|-----------|-----------|
| La variable d'environnement `COGNITO_DOMAIN` est définie | Bouton « Se connecter avec AD » + formulaire e-mail/mot de passe existant |
| La variable d'environnement `COGNITO_DOMAIN` n'est pas définie | Formulaire e-mail/mot de passe existant uniquement (rétrocompatibilité) |

### Spécification du bouton

| Élément | Description |
|---------|-------------|
| Libellé | Clé de traduction `signin.adSignIn` (anglais : « Sign in with AD » ; la valeur japonaise figure dans le tableau de la prise en charge multilingue ci-dessous) |
| Texte d'explication | Clé de traduction `signin.adSignInDesc` (anglais : « Use Active Directory authentication ») |
| Placement | Au-dessus du formulaire e-mail/mot de passe, séparé par un trait de séparation (`signin.orDivider` : « ou ») |
| Style | Bouton principal (même style que le bouton de connexion existant) |

### Construction de l'URL de redirection SAML

Au clic sur le bouton « Se connecter avec AD », l'URL de destination de la redirection est la suivante.

```
https://{COGNITO_DOMAIN}.auth.{COGNITO_REGION}.amazoncognito.com/oauth2/authorize
  ?identity_provider={IDP_NAME}
  &response_type=code
  &client_id={COGNITO_CLIENT_ID}
  &redirect_uri={encodeURIComponent(CALLBACK_URL + '/api/auth/callback')}
  &scope=openid+email+profile
```

| Paramètre | Variable d'environnement | Description |
|-----------|--------------------------|-------------|
| `COGNITO_DOMAIN` | `COGNITO_DOMAIN` | Préfixe de domaine de la Hosted UI de Cognito |
| `COGNITO_REGION` | `COGNITO_REGION` | Région de Cognito |
| `COGNITO_CLIENT_ID` | `COGNITO_CLIENT_ID` | ID du User Pool Client |
| `CALLBACK_URL` | `CALLBACK_URL` | URL de rappel OAuth |
| `IDP_NAME` | `IDP_NAME` | Nom de l'IdP SAML (valeur par défaut : `ActiveDirectory`) |

### Flux de rappel OAuth

La route `/api/auth/callback` reçoit le code d'autorisation et exécute les 5 étapes suivantes.

1. Échanger le code d'autorisation contre des jetons auprès du Cognito Token Endpoint
2. Récupérer les attributs de l'utilisateur (email, cognito:groups, custom:ad_groups, custom:oidc_groups) à partir du jeton d'identité
3. Déterminer le rôle à partir du jeton d'identité (`administrator` si l'utilisateur appartient à un groupe d'administrateurs ; voir le tableau ci-dessous)
4. Définir le cookie de session
5. Rediriger vers l'écran de chat (`/[locale]/genai`)

### Détermination du rôle à partir du jeton d'identité

| Condition | Résultat |
|-----------|----------|
| `cognito:groups` contient l'un des `adminGroupNames` | `administrator` |
| Utilisateur fédéré dont `custom:ad_groups` ou `custom:oidc_groups` contient l'un des `adminGroupNames` | `administrator` |
| Autres cas (ni `custom:role`, ni l'adresse e-mail, ni un nom de groupe qui contient simplement `admin` ne sont examinés) | `user` |

Pour le détail, voir le [guide d'authentification et de gestion des utilisateurs](auth-and-user-management.md#attribution-du-rôle-administrateur).

### Prise en charge multilingue (8 langues)

<!-- allow:source-language:start --> <!-- Japanese UI strings shown to users (ja column) -->

| Clé de traduction | ja | en |
|-------------------|----|----|
| `signin.adSignIn` | ADでサインイン | Sign in with AD |
| `signin.adSignInDesc` | Active Directory認証を使用 | Use Active Directory authentication |
| `signin.orDivider` | または | or |
| `signin.emailSignIn` | メール/パスワードでサインイン | Sign in with email/password |

<!-- allow:source-language:end -->

### Fichiers associés

| Fichier | Rôle |
|---------|------|
| `docker/nextjs/src/app/[locale]/signin/page.tsx` | Page de connexion (intégration d'AdSignInSection) |
| `docker/nextjs/src/app/api/auth/ad-config/route.ts` | API de configuration de la fédération AD (renvoie les variables d'environnement côté serveur) |
| `docker/nextjs/src/app/api/auth/callback/route.ts` | API de rappel OAuth |
| `docker/nextjs/src/app/api/auth/signin/route.ts` | API de connexion Cognito USER_PASSWORD_AUTH |
| `docker/nextjs/src/messages/{locale}.json` | Fichiers de traduction (espace de noms `signin`) |

### Notes de vérification du déploiement (vérification terminée le 2026-04-01)

Les points d'attention d'implémentation constatés lors de la vérification du déploiement dans un environnement AWS réel sont résumés ci-dessous.

#### Récupération de la configuration AD par l'API

La configuration nécessaire à l'affichage du bouton de connexion AD (`COGNITO_DOMAIN`, `COGNITO_CLIENT_ID`, etc.) est récupérée par l'API côté serveur (`/api/auth/ad-config`) et non par des variables d'environnement `NEXT_PUBLIC_*`. Dans un environnement Lambda Web Adapter, `NEXT_PUBLIC_*` n'est pas inclus dans le bundle client ; la méthode retenue est donc de la récupérer auprès de l'API à l'exécution.

```typescript
// AdSignInSection: fetch the configuration through the API in useEffect
useEffect(() => {
  fetch('/api/auth/ad-config')
    .then(res => res.ok ? res.json() : null)
    .then(data => { if (data?.enabled) setAdConfig(data); })
    .catch(() => {});
}, []);
```

#### Variable d'environnement CALLBACK_URL pour le rappel OAuth

Dans un environnement Lambda Web Adapter, `request.url` vaut `http://0.0.0.0:3000/...`, de sorte que `NextResponse.redirect(new URL("/path", request.url))` redirige vers `0.0.0.0:3000`. L'URL de base est donc obtenue à partir de la variable d'environnement `CALLBACK_URL` pour construire la destination de la redirection.

```typescript
// callback/route.ts
const baseUrl = CALLBACK_URL
  ? new URL(CALLBACK_URL).origin
  : new URL(request.url).origin;
```

#### USER_PASSWORD_AUTH + SECRET_HASH

Comme `enableAdFederation=true` définit `generateSecret: true` sur le User Pool Client, l'envoi de `SECRET_HASH` devient obligatoire même avec le flux USER_PASSWORD_AUTH. Il se calcule en HMAC-SHA256 à partir de la variable d'environnement `COGNITO_CLIENT_SECRET`.

```typescript
// signin/route.ts
const clientSecret = process.env.COGNITO_CLIENT_SECRET;
if (clientSecret) {
  secretHash = crypto
    .createHmac('sha256', clientSecret)
    .update(username + clientId)
    .digest('base64');
}
```

#### Compilation esbuild de la Lambda Post-Auth Trigger

Si la Lambda AD Sync (TypeScript) est déployée telle quelle avec `lambda.Code.fromAsset`, le runtime Node.js ne peut pas exécuter le fichier `.ts` et l'erreur `Cannot find module 'index'` se produit. Il faut ajouter l'option de bundling esbuild à `Code.fromAsset` de CDK, ou compiler au préalable avec la commande suivante.

```bash
npx esbuild index.ts --bundle --platform=node --target=node22 --outfile=index.js --external:@aws-sdk/*
```

---

## Interface d'upload d'images (fonctionnalités RAG avancées)

### ImageUploadZone

Zone de glisser-déposer et bouton de sélection de fichier placés dans la zone de saisie du chat.

| Élément | Spécification |
|---------|---------------|
| Placement | Dans le formulaire de saisie du chat, à gauche de la saisie de texte |
| Formats pris en charge | JPEG, PNG, GIF, WebP |
| Taille maximale | 3 Mo |
| Pendant le glissement | La zone de dépôt est mise en surbrillance (`border-blue-500 bg-blue-50`) |
| Affichage des erreurs | Format non pris en charge → `imageUpload.invalidFormat`, dépassement de 3 Mo → `imageUpload.fileTooLarge` |
| Clés i18n | `imageUpload.dropzone`, `imageUpload.selectFile` |

### ImagePreview

Aperçu de l'image jointe. Placé en haut de la zone de saisie.

| Élément | Spécification |
|---------|---------------|
| Taille | 80×80 px, `object-cover` |
| Bouton de suppression | Bouton « × » en haut à droite |

### ImageThumbnail

Miniature d'image dans la bulle d'un message du chat.

| Élément | Spécification |
|---------|---------------|
| Taille maximale | 200×200 px, `object-contain` |
| Attribut alt | `imageUpload.uploadedImage` (valeur de traduction i18n) |
| Chargement | Squelette de chargement (`animate-pulse`) |
| Clic | Affichage en taille réelle dans ImageModal |

### ImageModal

Fenêtre modale d'affichage de l'image en taille réelle.

| Élément | Spécification |
|---------|---------------|
| Taille maximale | 90vw × 90vh |
| Fermeture | Bouton « × » + clic sur l'arrière-plan |

---

## Interface de connexion Knowledge Base (fonctionnalités RAG avancées)

### KBSelector

Composant de sélection de la Knowledge Base dans les formulaires de création et de modification d'un Agent.

| Élément | Spécification |
|---------|---------------|
| Éléments affichés | Nom de la KB, description, badge de statut, nombre de sources de données |
| Couleurs du badge de statut | ACTIVE→vert, CREATING→bleu, FAILED→rouge |
| Restriction de sélection | Case à cocher activée uniquement pour ACTIVE |
| Sélection multiple | Prise en charge (mise en surbrillance à la sélection) |
| Chargement | Squelette de chargement (3 lignes) |
| Erreur | Message d'erreur + bouton de nouvel essai |
| Clés i18n | `kbSelector.*` |

### ConnectedKBList

Affichage de la liste des KB connectées dans le panneau de détail de l'Agent.

| Élément | Spécification |
|---------|---------------|
| Éléments affichés | Nom de la KB, description, badge de statut |
| Lorsqu'il y en a 0 | Affichage du message `kbSelector.noKBConnected` |

---

## Interface de routage intelligent (fonctionnalités RAG avancées)

### RoutingToggle

Bouton de bascule Smart Routing ON/OFF placé dans la section des paramètres de la barre latérale.

| Élément | Spécification |
|---------|---------------|
| Placement | Barre latérale du mode KB, sous ModelSelector |
| Bascule | `role="switch"`, `aria-checked` |
| Lorsque ON | Affichage de la paire nom du modèle léger / nom du modèle performant (fond bleu) |
| Lorsque OFF | Paire de modèles masquée |
| Persistance | localStorage (clé `smart-routing-enabled`) |
| Valeur par défaut | OFF |
| Clés i18n | `smartRouting.*` |

### ResponseMetadata

Affichage des informations sur le modèle utilisé, en bas du message de l'assistant.

| Élément | Spécification |
|---------|---------------|
| Nom du modèle | Cliquable (détail dans une fenêtre contextuelle) |
| Badge Auto | Bleu (`bg-blue-100`), lorsque Smart Routing est ON et que la sélection est automatique |
| Badge Manual | Gris (`bg-gray-100`), en cas de remplacement manuel |
| Icône d'appareil photo | 📷, lorsque l'analyse d'image est utilisée |
| Info-bulle | Résultat de la classification (simple/complex) + niveau de confiance |

### Extension de ModelSelector

Lorsque Smart Routing est ON, une option « Automatique » est ajoutée en tête de la liste des modèles.

| Élément | Spécification |
|---------|---------------|
| Option automatique | Icône ⚡ + libellé `smartRouting.auto` |
| À la sélection | `isAutoMode = true` (store Zustand) |
| À la sélection manuelle | `isAutoMode = false` (remplacement manuel) |
| Lorsque Smart Routing est OFF | Option automatique masquée (aucun changement du comportement existant) |

### Fichiers associés

| Fichier | Rôle |
|---------|------|
| `docker/nextjs/src/types/image-upload.ts` | Définition des types du téléversement d'images |
| `docker/nextjs/src/types/kb-selector.ts` | Définition des types de l'interface de connexion KB |
| `docker/nextjs/src/types/smart-routing.ts` | Définition des types de Smart Routing |
| `docker/nextjs/src/messages/{locale}.json` | Fichiers de traduction (espaces de noms `imageUpload`, `kbSelector`, `smartRouting`) |
