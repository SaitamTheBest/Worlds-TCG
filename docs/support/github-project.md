# GitHub Project « TCG — Development & Support »

Création : `pwsh scripts/github/setup-support-project.ps1 -DryRun` puis sans `-DryRun` (prérequis : `gh auth login` + `gh auth refresh -s project`). Idempotent, ne supprime rien. Il crée les labels de `scripts/github/labels.json` (les labels existants `bug`, `enhancement`, `duplicate`… sont conservés), le Project (privé à régler dans l'interface), le rattachement au dépôt et les champs.

## Champs
Status (natif, options du workflow), Priority, Ticket Type (« Type » est un nom réservé par GitHub), Module, Source, Sévérité (listes), Start Date, Target Date (dates), Estimate (nombre), Release (texte), Iteration (2 semaines ; la date de départ est celle du jour de création : à ajuster). **Assignees, Milestone, Labels, Repository** restent les champs natifs.
Source de vérité : *Status* pour l'avancement ; *Milestone* pour la version ; labels `type:`/`module:` posés à la création, Ticket Type/Module du Project à renseigner à la qualification.

## À faire à la main (non couvert par l'API GitHub)
**Vues** : l'API GraphQL ne permet pas de créer des vues. Créez, puis enregistrez :
| Vue | Type | Réglage |
|---|---|---|
| Development Kanban | Board | Group by Status |
| Product Roadmap | Roadmap | Start Date → Target Date, group by Release |
| Support Inbox | Table | `label:source:player` ET Status ∈ Nouveau, À qualifier, En attente d'informations |
| Current Sprint | Table/Board | `iteration:@current`, colonnes Assignees, Estimate |
| Bug Tracker | Table | `label:type:bug`, tri Priority puis création |
| Feature Backlog | Table | `label:type:feature,type:enhancement` |
| Security | Table | `label:type:security` (Project privé uniquement) |
| Performance | Table | `label:type:performance` |
| Releases | Table | group by Milestone |

**Workflows natifs** (Project → ⋯ → Workflows) : *Item added to project* → Status = Nouveau ; *Auto-add to project* sur le dépôt avec filtre `label:source:player` (évite un token dans une Action) ; *Item closed* → Status = Terminé **désactivé** (voir ci-dessous) ; *Pull request merged* → Status = En test ; *Item reopened* → À qualifier.

## Règle importante : fermeture ≠ résolu
Le joueur voit « Résolu » seulement si le Project est à **Terminé** ou si le label `status:deployed` est posé. Une issue fermée sans cela devient « Correction en attente de déploiement ». Un merge ou un `Closes #n` ne suffit donc pas. Fermer en *not planned* → « Fermé : non retenu » ; label `duplicate` → « Fermé : déjà signalé ».

## Versions
Utiliser les Milestones (`vX.Y.Z`) uniquement pour des versions décidées par l'équipe ; aucun n'est créé automatiquement.
