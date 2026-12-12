# Guide développeur

- **Nouveaux tickets** : vue *Support Inbox* (label `source:player`, Status Nouveau / À qualifier). Titre `[CATÉGORIE] … (TCG-000123)`.
- **Qualifier** : retirer `needs-triage`, poser `confirmed` ou `needs-information`, renseigner Priority / Type / Module, passer le Status à *Backlog* (ou *En attente d'informations*).
- **Priorité / assignation / sprint** : champs Priority et Assignees ; poser l'Iteration puis Status = *Planifié*, puis *À faire*.
- **Pull Request** : `Closes #n` dans la PR (panneau *Development*). Le merge ferme l'issue mais le joueur voit seulement « Correction en attente de déploiement ».
- **Répondre au joueur** : commentaire dont une ligne commence par `/support-reply Votre texte`. Tout autre commentaire est interne. Publique sur GitHub aussi (dépôt public).
- **Marquer déployé** : après la mise en production, Status = *Terminé* ou label `status:deployed` ; le joueur voit « Résolu » et est notifié.
- **Fermer** : *Close as not planned* (non retenu) ou label `duplicate` (déjà signalé).
- **Roadmap publique** : Administration → Support → Roadmap publique ; renseigner titre/description publics, cocher « Publié ».
