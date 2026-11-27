<p align="center"><img src="app-icon.png" width="120" alt=""></p>

<h1 align="center">Pupitre</h1>

<p align="center">Présenter un PDF avec ses notes, comme le mode présentateur de PowerPoint.<br>
Pensé pour les présentations <b>LaTeX Beamer</b>, compatible avec tout PDF (PowerPoint, Keynote, Word… exportés en PDF).</p>

---

## Le problème

Avec Beamer, on peut mettre des notes d'orateur dans le PDF, mais ensuite il faut un logiciel capable de montrer **la diapo au public** et **les notes à l'orateur**. Les outils existants (pympress, pdfpc…) sont puissants mais parfois capricieux à installer ou à configurer, surtout sous Windows.

Pupitre fait une seule chose, simplement :

- **sur le projecteur** : la diapo, en plein écran, rien d'autre ;
- **sur ton ordinateur** : la diapo en cours, la suivante, tes notes, un chrono et l'heure.

## Fonctionnalités

- Notes **sur la même page** (moitié droite, gauche, haute ou basse) : la page est coupée, le public ne voit que la diapo.
- Notes **sur la page suivante** (`\setbeameroption{show notes}`) : les pages de notes sont retirées de la projection et affichées à côté de leur diapo. Les pages de notes Beamer sont reconnues automatiquement ; pour les autres PDF, un écran de tri permet d'indiquer quelles pages sont des notes.
- Détection automatique de la disposition à l'ouverture.
- L'écran public s'ouvre **directement en plein écran sur le projecteur**.
- Compatible avec les **télécommandes de présentation** (Page suivante / précédente, B pour l'écran noir…).
- Vue d'ensemble des diapos, aller à une diapo par son numéro, écran noir ou blanc.
- Notes perso tapées dans le logiciel, mémorisées pour chaque PDF.
- Fonctionne **hors ligne** ; le PDF ne quitte jamais l'ordinateur.

## Télécharger

Va dans l'onglet **[Releases](../../releases)** et prends le fichier correspondant à ton ordinateur :

| Système | Fichier |
|---|---|
| Windows 10 / 11 | `Pupitre_x.y.z_x64-setup.exe` |
| Mac Apple Silicon (M1, M2…) | `Pupitre_x.y.z_aarch64.dmg` |
| Mac Intel | `Pupitre_x.y.z_x64.dmg` |
| Linux | `.AppImage` (toutes distributions), `.deb` (Ubuntu, Debian) ou `.rpm` (Fedora) |

**Premier lancement** — l'application n'est pas encore signée numériquement, donc :

- **Windows** : si « Windows a protégé votre ordinateur » s'affiche, clique sur *Informations complémentaires* puis *Exécuter quand même*.
- **macOS** : si le Mac refuse de l'ouvrir, fais clic droit sur l'application → *Ouvrir*. Si le message dit que l'app est « endommagée », lance une fois dans le Terminal : `xattr -cr /Applications/Pupitre.app`
- **Linux (AppImage)** : rends le fichier exécutable (`chmod +x Pupitre*.AppImage`) puis lance-le.

## Utilisation

1. Ouvre ton PDF (glisser-déposer, bouton, ou clic droit sur le PDF → *Ouvrir avec* → Pupitre).
2. Branche le projecteur, affichage en mode **Étendre** (Windows : <kbd>Win</kbd>+<kbd>P</kbd> → Étendre ; Mac : désactiver la recopie vidéo).
3. Clique sur **Ouvrir l'écran public** (ou <kbd>F5</kbd>) : il part en plein écran sur le projecteur.
4. Présente avec les flèches ou ta télécommande.

| Touches | Action |
|---|---|
| <kbd>→</kbd> <kbd>↓</kbd> <kbd>Espace</kbd> <kbd>Page suiv.</kbd> | Diapo suivante |
| <kbd>←</kbd> <kbd>↑</kbd> <kbd>Page préc.</kbd> | Diapo précédente |
| <kbd>Début</kbd> / <kbd>Fin</kbd> | Première / dernière diapo |
| numéro puis <kbd>Entrée</kbd> | Aller à une diapo |
| <kbd>B</kbd> ou <kbd>.</kbd> / <kbd>W</kbd> ou <kbd>,</kbd> | Écran public noir / blanc |
| <kbd>G</kbd> | Vue d'ensemble |
| <kbd>F</kbd> | Plein écran |
| <kbd>T</kbd> | Remettre le chrono à zéro |
| <kbd>H</kbd> | Aide |

## Préparer son PDF avec Beamer

Le plus simple : notes **à droite** de chaque diapo, sur la même page.

```latex
\documentclass{beamer}
\usepackage{pgfpages}
\setbeameroption{show notes on second screen=right}

\begin{document}
\begin{frame}{Titre}
  Contenu de la diapo
  \note{Ce que je dois dire ici}
\end{frame}
\end{document}
```

Autres possibilités, toutes reconnues : `show notes on second screen=bottom` (notes en dessous) et `show notes` (notes sur la page suivante). Des exemples se trouvent dans le dossier [`exemples/`](exemples).

## Développement

**Stack** : [Tauri 2](https://tauri.app) (Rust) pour l'application de bureau, [Vite](https://vite.dev) + JavaScript sans framework pour l'interface, [PDF.js](https://mozilla.github.io/pdf.js/) pour l'affichage des PDF.

Prérequis : [Node.js](https://nodejs.org) 20.19 ou plus, [Rust](https://rustup.rs), et les [dépendances système de Tauri](https://tauri.app/start/prerequisites/) (sous Windows : WebView2, déjà présent sur Windows 10/11 à jour, et les outils de compilation C++ de Visual Studio).

```bash
npm install
npm run tauri dev      # lance l'application de bureau en mode développement
npm run dev            # ou seulement la version navigateur sur http://localhost:1420
npm run tauri build    # fabrique l'installateur pour ton système
```

### Organisation du code

```
index.html          vue présentateur (structure de la page)
public.html         écran public (projecteur)
src/presenter.js    logique de la vue présentateur : modes de notes, navigation, chrono
src/public.js       logique de l'écran public
src/render.js       rendu des pages avec PDF.js, découpe des moitiés, détection des notes Beamer
src/platform.js     tout ce qui diffère entre bureau et navigateur (fichiers, fenêtres, messages)
src-tauri/          partie Rust : lecture des fichiers, placement de l'écran public sur le 2e moniteur
.github/workflows/  fabrication automatique des installateurs et de la version web
```

Les deux fenêtres communiquent par messages : la vue présentateur envoie à l'écran public le PDF à ouvrir et la diapo à afficher ; l'écran public renvoie les touches pressées.

### Publier une nouvelle version

1. Mets à jour le numéro de version dans `package.json`, `src-tauri/tauri.conf.json` et `src-tauri/Cargo.toml`.
2. `git tag v0.2.0 && git push origin v0.2.0`
3. GitHub fabrique les installateurs (≈ 15 min, onglet *Actions*) et crée un **brouillon** de Release : relis-le puis clique sur *Publish*.

### Version web

Le workflow `pages.yml` publie aussi une version utilisable dans le navigateur (Chrome ou Edge conseillés) sur GitHub Pages. À activer une fois dans *Settings → Pages → Source : GitHub Actions*.

## Contribuer

Les signalements de bugs et propositions sont bienvenus dans l'onglet *Issues*. Pour un bug d'affichage, joindre si possible le PDF (ou un PDF d'exemple qui reproduit le problème).

## Licence

[MIT](LICENSE). PDF.js est distribué sous licence Apache 2.0.
