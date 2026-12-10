# AeroNotes sur macOS

Le code tourne sur Mac, mais **rien n'a encore été testé sur un vrai Mac**. Ce document dit comment construire l'app, comment la signer, et ce qui est propre au Mac dans le code.

## Construire

Il faut un Mac (ou un runner macOS en CI, par exemple GitHub Actions `macos-latest`) : une app Mac ne se construit pas et ne se signe pas depuis Windows.

```sh
npm ci
npm run dist:mac
```

Le résultat est un `.dmg` par architecture (Apple Silicon `arm64` et Intel `x64`) dans `release/`. La config est la section `mac:` de `electron-builder.yml`.

**Icône** : `build/icon-mac.png` est le 256 px agrandi à 1024 px (macOS exige au moins 512 px). Pour une icône nette, il faut le remplacer par un vrai export 1024 × 1024.

## Signer et notariser

Sans signature, macOS refuse d'ouvrir l'app téléchargée : il faut passer par Réglages Système › Confidentialité et sécurité › « Ouvrir quand même ». C'est acceptable pour soi, pas pour d'autres utilisateurs.

1. Compte Apple Developer (99 $/an), puis un certificat **Developer ID Application** installé dans le trousseau du Mac qui construit. electron-builder le trouve tout seul.
2. Notarisation : electron-builder l'enchaîne automatiquement si l'une de ces séries de variables est définie (la première est recommandée) :
   - `APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER` (clé API App Store Connect) ;
   - ou `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`.

`hardenedRuntime: true` est déjà activé (obligatoire pour la notarisation).

Le lancement à l'ouverture de session (`setLoginItemSettings`) et les notifications fonctionnent mieux sur une app signée.

## Ce qui est propre au Mac dans le code

- **App de barre de menus** : pas d'icône dans le Dock (`LSUIElement` + `app.dock.hide()`). Un menu d'application réduit à l'app et à Édition garde ⌘C / ⌘V / ⌘Z dans les champs, sans le ⌘R (recharger) ni le ⌘W (fermer) du menu par défaut (`setUpMacApp` dans `src/main/index.ts`).
- **Icône de la barre de menus** : `resources/trayTemplate.png` (+ `@2x`), image « template » noire que macOS recolore ; générée par `scripts/generate-tray-template.cjs`. Clic = afficher / masquer le dock, clic droit = menu. Les rappels en retard s'affichent en nombre à côté de l'icône (le point rouge de Windows deviendrait noir sur une image template).
- **Dock** : fenêtre `panel` (prend le clavier sans activer l'app), sur tous les bureaux (Spaces) mais pas au-dessus d'une app en plein écran, et limitée à la zone utile (sous la barre de menus, hors du Dock macOS). Le surveillant de plein écran et la garde de z-order restent propres à Windows.
- **Alarme, notification de rappel, capture rapide** : visibles sur le bureau actif, y compris au-dessus d'une app en plein écran (`showOnAllSpaces`).
- **En-tête des post-its** : sur Mac, la fenêtre est déplacée par le renderer (`windowDragHandlers.ts`) au lieu d'une zone `-webkit-app-region: drag`, qui avalerait le double-clic (replier) et le clic droit (menu). Sur Windows, ces deux gestes restent interceptés nativement.
- **Raccourcis** : ⌘ remplace Ctrl partout (⌘R rappel, ⌘F recherche, ⌘-clic sélection multiple dans le dock, affichage des raccourcis dans les réglages) via `src/renderer/src/shared/platform.ts`. Les raccourcis globaux utilisent déjà `CommandOrControl`.

## À vérifier au premier lancement sur un Mac

- Le dock : clics, survol (fenêtre traversable), saisie dans la recherche, changement de bureau.
- Glisser un post-it par son en-tête, double-clic (replier), clic droit (menu).
- L'icône de barre de menus en clair et en sombre, le compteur de rappels.
- ⌘C / ⌘V / ⌘Z dans une note ; ⌘R ouvre le rappel au lieu de recharger.
- Connexion Google et synchro (le jeton est chiffré dans le trousseau via `safeStorage`).
