# Mode hors ligne — état réel, sécurité et suite

Ce document dit **exactement** ce qui fonctionne pendant une coupure d'internet, ce qui ne fonctionne pas encore,
et comment la suite sera construite. Il est volontairement sans promesse que le code ne tient pas.

## 1. Ce qui est livré (phase 1, testé de bout en bout)

| Fonction | Détail |
|---|---|
| Ouverture sans internet | L'application desktop s'ouvre sans réseau (service worker : fichiers de l'application seulement). |
| Coffre local chiffré | AES-256-GCM. Clé maîtresse aléatoire, jamais stockée en clair, enveloppée par le **PIN à 6 chiffres** (PBKDF2-SHA256, 600 000 itérations, sel aléatoire). Un coffre par agent. |
| Lecture hors ligne | Chaque écran consulté en ligne est mémorisé (chiffré) ; les listes principales de chaque rôle sont préchargées à la connexion puis toutes les 10 min, avec le détail des 40 premiers dossiers/hospitalisations. |
| Écritures hors ligne | Liste blanche (`frontend-web/src/offline/rules.js`) : nouveau patient, rendez-vous, arrivée, annulation, fin de consultation, constantes, notes de soins/tournée, médicaments administrés, documents du dossier, vente/réservation pharmacie, confirmation/paiement/remise de commande, entrée de stock, facture, encaissement, prise/fin de poste. |
| Aucun doublon | Chaque écriture porte une clé d'idempotence ; le serveur l'exécute **une seule fois** même si la coupure survient après le traitement (`backend/app/idempotency.py`, tests). |
| Ordre et dépendances | Les opérations sont rejouées dans l'ordre. Un patient créé hors ligne puis utilisé dans un rendez-vous hors ligne : l'identifiant provisoire est remplacé par le vrai. |
| Jamais de perte | Une opération refusée par le serveur n'est **jamais supprimée** : elle reste dans « À traiter » avec le motif. Le retrait demande une confirmation explicite. La déconnexion verrouille le coffre, elle ne le vide pas. |
| Verrouillage | Après 5 PIN faux : délais croissants (1, 2, 4… jusqu'à 15 min) ; après 10 : verrouillage complet. **Aucune donnée n'est effacée.** Verrouillage automatique après 5 min d'inactivité (réglable de 0,1 à 30 min, jamais plus lâche). |
| PIN oublié | Avec internet et après connexion par mot de passe, un secret de secours (calculé par le serveur, tracé dans le journal d'audit) permet de choisir un nouveau PIN sans rien perdre. Le serveur ne voit jamais le contenu du coffre. |
| Poste durci | Electron : `sandbox`, `contextIsolation`, pas de `nodeIntegration`, aucune nouvelle fenêtre, navigation limitée à l'application, permissions navigateur refusées. |

## 2. Ce qui n'est PAS encore livré (honnêtement)

1. **Partage entre postes pendant la coupure.** Aujourd'hui chaque poste est isolé : l'accueil ne voit pas ce que la pharmacie a saisi
   tant qu'internet n'est pas revenu. Voir §4.
2. **Affichage immédiat de ce qu'on vient de saisir hors ligne.** L'opération est enregistrée et visible dans la pastille « à envoyer »,
   mais les listes (stock, rendez-vous) ne l'affichent qu'après synchronisation. Conséquence : une vente hors ligne ne diminue pas le stock
   *affiché*. Les règles « stock recalculé depuis les mouvements, alerte si négatif » et « deux rendez-vous sur le même créneau signalés »
   sont à construire côté serveur (§5).
3. **Conflits de modification** (dossier patient, allergies, ordonnances) avec conservation des deux versions et validation par une
   personne autorisée : non faits. Aujourd'hui un rejet serveur = opération « À traiter ».
4. **Réinitialisation du PIN d'un agent par le responsable sans internet** : non faite (la réinitialisation exige internet, §1).
5. **Installateur signé et mises à jour signées** : demande un certificat de signature de code (achat auprès d'une autorité) ; non fait.
   Version d'Electron : `^31` dans `package.json` ; à passer à la dernière version stable et à retester sous Windows avant diffusion.
6. **Envoi de fichiers (photos de profil, ordonnances scannées)** : impossible hors ligne (message clair).
7. **Polices** : chargées depuis Google Fonts ; sans internet, polices système de remplacement (aucun impact fonctionnel).
8. **Base locale SQLCipher** : volontairement non utilisée en phase 1 (module natif à compiler pour Windows, non testable ici). Le coffre
   actuel offre le même niveau de chiffrement (AES-256-GCM) avec une clé protégée par PIN. Protection supplémentaire par Windows (DPAPI)
   possible en phase 2 via `safeStorage`.

## 3. Sécurité : ce qu'il faut savoir

- Les données de santé mémorisées sur le poste sont chiffrées ; sans PIN elles sont illisibles. **Activer BitLocker** sur les postes reste recommandé.
- Le secret de secours est dérivé du `JWT_SECRET_KEY` du serveur : le garder confidentiel ; le changer rend les secours des coffres existants inutilisables
  (les coffres restent utilisables par PIN).
- Seule l'application **desktop** utilise le coffre. Le site patient ne conserve rien.

## 4. Plusieurs postes d'un même établissement pendant une coupure (conception de la phase 2)

Quand internet est coupé, les postes peuvent encore se parler **sur le réseau local** (Wi-Fi/câble de l'établissement). La solution :

- un poste désigné « **serveur local** » exécute la même API que celle de Railway avec une base locale ;
- les autres postes se connectent à lui (adresse locale) quand Railway est injoignable ;
- au retour d'internet, le serveur local et Railway échangent leurs changements (journal de modifications, règles de conflit du §5).

C'est la seule façon fiable de partager les données entre postes sans internet. C'est un chantier à part entière
(empaquetage de l'API pour Windows, réplication, tests de coupure avec plusieurs postes réels).

## 5. Règles de conflit prévues (validées par M. Kakpo)

- Ventes, notes, constantes : s'additionnent, chacune avec un identifiant unique (déjà en place via les clés d'idempotence).
- Stock : recalculé à partir des mouvements ; alerte si négatif.
- Rendez-vous : deux sur le même créneau sont signalés, aucun n'est supprimé.
- Dossier patient, allergies, ordonnances : les deux versions sont conservées jusqu'à validation par une personne autorisée, avec historique (qui, quoi, quand).

## 6. Déploiement de la phase 1

1. Exécuter `MIGRATION_2027_01_idempotence.sql` sur la base Railway (table `idempotency_keys`).
2. Pousser le code (backend + frontend). Vercel et Railway redéploient.
3. Reconstruire l'installateur desktop (`npm run build` dans `desktop-app`).
4. Au premier lancement après connexion, chaque agent choisit son PIN (internet requis une fois).
