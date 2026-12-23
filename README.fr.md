# ReelGraph

[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md) | **Français** | [Deutsch](README.de.md)

[![CI](https://github.com/tianyu487/reelgraph/actions/workflows/ci.yml/badge.svg)](https://github.com/tianyu487/reelgraph/actions/workflows/ci.yml)

**Écrivez la vidéo en code, ajustez-la sur un canevas : aucun des deux n'écrase l'autre.**

ReelGraph est un éditeur code-to-video open source : les composants visuels et la timeline restent écrits dans le code (par vous ou par une IA),
et vous disposez en plus d'un canevas sur lequel placer librement texte, images, vidéos, audio, sous-titres et nœuds de composants. Déplacer un élément, modifier une phrase, ajuster une durée sur le canevas
ne demande pas de réécrire le prompt, et rien n'est perdu la prochaine fois que le code est régénéré.

> Version actuelle 0.8 : les deux chaînes, montage vidéo et figures pour articles scientifiques, sont utilisables. Les nouveautés sont dans [CHANGELOG.md](CHANGELOG.md) (en chinois) ; ce qui n'est pas encore implémenté figure dans « Limites actuelles » à la fin.

![Canevas de flux](docs/flow.png)

## Quel problème cela résout-il

Avec le rendu programmatique (Remotion, Motion Canvas et consorts), l'image est déterminée exactement par le code, ce qui convient bien à la génération par IA. Mais pour décaler un titre de
40 pixels vers la droite, il faut modifier le code, ou modifier le prompt et tout régénérer, et une régénération change souvent autre chose au passage.

Les canevas de nœuds (du type LibTV) permettent de construire le flux à la main et d'ajuster à volonté, mais l'image est générée par IA en dessous, et le résultat n'est jamais entièrement maîtrisé.

ReelGraph relie les deux : **le rendu reste programmatique et déterministe image par image ; les ajustements sont manuels et WYSIWYG.**

## Conception : couche code + couche canevas

```
video.tsx          ─┐  couche code : composants, médias, scènes, timeline. Peut être réécrite entièrement à tout moment
components/        ─┘
                              ╲
                               fusion (par id d'élément, champ par champ)  ──▶  aperçu / export MP4
                              ╱
canvas.json        ───  couche canevas : ne contient que les champs modifiés à la main
```

La couche canevas est un [JSON Merge Patch](https://www.rfc-editor.org/rfc/rfc7396) appliqué à la couche code.
Si vous faites glisser le titre à une nouvelle position, `canvas.json` ne gagne que ces quelques lignes :

```json
{ "scenes": { "intro": { "layers": { "title": { "x": 180, "y": 260 } } } } }
```

On en tire quelques règles prévisibles :

| Situation | Résultat |
| --- | --- |
| Le code a été réécrit ; vous aviez modifié un champ à la main et sa valeur dans le code n'a pas changé | Votre valeur est conservée |
| Le code change une valeur que vous aviez ajustée (par ex. l'IA passe l'amplitude de 3 cm à 4 cm alors que vous l'aviez réglée à 2.5 cm) | L'éditeur demande « Which one should stay? » (laquelle garder ?) ; tant que vous n'avez pas choisi, l'image garde votre valeur |
| Le code a été réécrit ; vous n'aviez pas touché à ce champ | Il suit le nouveau code |
| Vous avez ajouté des nœuds, des calques ou des scènes sur le canevas | Ils sont entièrement stockés dans la couche canevas et ne sont pas affectés par une réécriture du code |
| Le code supprime un élément que vous aviez ajusté | Ces ajustements sont « mis de côté » et signalés, sans effet sur la vidéo ; ils reviennent automatiquement si l'élément réapparaît avec le même id |
| Vous voulez abandonner un ajustement | Cliquez sur ↺ à côté du champ dans le panneau des propriétés, ou rétablissez les ajustements un par un dans « Edits » |

Pour pouvoir détecter qu'« une valeur que vous aviez ajustée a été modifiée par le code », `canvas.json` enregistre aussi, pour chaque ajustement manuel, la valeur qu'avait le code à ce moment-là (`$codeAtEdit`).
Ce n'est qu'un enregistrement, sans effet sur l'image.

La seule convention est donc : **les id des éléments dans le code restent stables.**

## Démarrage rapide

Il faut Node.js 20.19+ ou 22.12+. Pour exporter en MP4, il faut aussi Chrome (ou Chromium / Edge) et FFmpeg installés sur la machine.

Créer un projet vidéo :

```bash
npm create reelgraph@latest my-video
cd my-video
npm install
npm run dev        # ouvre l'éditeur, par défaut http://localhost:5173
```

> Les deux paquets sont publiés sur npm depuis la 0.8.0. S'ils n'y apparaissent pas encore, lancez-les depuis les sources comme indiqué dans « Contribuer » ci-dessous,
> ou créez un projet avec les paquets produits par `npm pack` (voir la tâche scaffold dans `.github/workflows/ci.yml`).

Le dossier du projet ne contient que vos propres fichiers :

```
my-video/
  video.tsx       point d'entrée de la couche code
  components/     composants en code
  assets/         images, vidéos, audio, fichiers de sous-titres (à créer au besoin)
  canvas.json     couche canevas (écrite automatiquement par l'éditeur ; à versionner de préférence)
  AGENTS.md       règles du projet pour les assistants de programmation IA
  package.json    dépend de reelgraph ; pour mettre l'éditeur à jour, il suffit de mettre à jour cette dépendance
```

Commandes disponibles dans le projet :

```bash
npm run dev        # ouvre l'éditeur
npm run render     # exporte out/video.mp4 et out/video.srt (ou cliquez sur « Export MP4 » dans l'éditeur)
npm run bake       # réécrit les ajustements manuels du canevas dans video.tsx (voir « Consolidation » ci-dessous)
npm run check      # vérifie le projet : chaque scène peut être dessinée, toutes les vérifications des diagrammes passent (à lancer après une modification du code par l'IA)
npm run build      # empaquette une démo en ligne en un seul fichier HTML (pas de lecture/écriture locale, les ajustements sont stockés dans le navigateur)
npm run typecheck
```

Ce sont des raccourcis de la commande `reelgraph` ; vous pouvez aussi lancer directement `npx reelgraph <commande>`,
désigner un autre dossier de projet avec `--project <dossier>`, et voir toutes les options avec `npx reelgraph --help`.
Options de `render` : `--out chemin`, `--scale 2` (résolution doublée), `--crf 18` (qualité, plus c'est petit, mieux c'est).
Exporter quelques images fixes (vignette, aperçus) : `npx reelgraph still --frames 0,90,300`, les images sont écrites dans `stills/`.
Si le navigateur ou FFmpeg n'est pas trouvé, indiquez-les avec les variables d'environnement `CHROME_PATH` et `FFMPEG_PATH`.

## Les quatre vues de l'éditeur

Langue de l'interface : le bouton **EN / 中** en haut à droite bascule entre anglais et chinois, et le choix est mémorisé (chinois par défaut). Le texte des figures et des vidéos n'est pas concerné : il s'affiche dans la langue écrite dans le code (anglais par défaut) ; les résultats des vérifications et les messages d'erreur n'existent pour l'instant qu'en chinois.

**Flow** — le canevas de nœuds. Les médias (texte, image, vidéo, audio, sous-titres, composant en code), les scènes et la sortie sont tous des nœuds que l'on place librement.

- Média → scène : tracez un lien, et le média devient un calque de cette scène. Un même média peut être relié à plusieurs scènes ; une modification les met toutes à jour.
- Scène → scène → sortie : détermine l'ordre de lecture. Une scène non reliée à la sortie est un brouillon : elle reste sur le canevas mais n'est pas rendue ; il suffit de changer un lien pour l'insérer dans la vidéo.
- Audio ou sous-titres → sortie : musique, voix off ou sous-titres sur toute la vidéo, indépendants des changements de scène. Reliés à une scène, ils n'appartiennent qu'à cette scène.
- Cliquez sur le lien entre deux scènes pour régler la transition (Fade, Fade to black, Push, Wipe, Zoom). Le type de transition est indiqué sur le lien.
- Le coin supérieur droit de chaque nœud indique son origine : `code` (代码), `code · edited` (代码 · 已调整), `added on canvas` (画布新增).

**Stage** — édition WYSIWYG d'une scène.

- Glisser pour déplacer (aimantation automatique aux bords et aux axes médians de l'image, désactivée en maintenant Alt), glisser les poignées pour redimensionner, glisser le point du haut pour pivoter (Shift aimante par pas de 15°).
- Une fois sélectionné, un calque d'arrière-plan qui couvre toute l'image est dessiné au-dessus des autres (pour faciliter la prise de ses poignées), mais un simple clic sélectionne quand même le calque situé au-dessus de lui sous le pointeur ; il faut maintenir et glisser pour déplacer l'arrière-plan.
- Sélection multiple : Shift+clic, ou tracer un cadre dans une zone vide (y compris sur un arrière-plan couvrant toute l'image). Les calques sélectionnés se déplacent, s'ajustent, se dupliquent et se suppriment ensemble.
  Les quatre coins du cadre de sélection redimensionnent tout le groupe proportionnellement (par rapport au coin opposé, le texte grandit et rétrécit avec), le point du haut fait pivoter l'ensemble (Shift aimante par pas de 15°).
- Alignement : gauche, centre, droite, haut, milieu, bas. Avec un calque sélectionné, il s'aligne sur l'image ; avec plusieurs, ils s'alignent entre eux ; à partir de trois, on peut les répartir à intervalles égaux horizontalement ou verticalement.
- Groupes : Ctrl/⌘+G pour grouper, Ctrl/⌘+Shift+G pour dissocier. Cliquer sur n'importe quel calque d'un groupe sélectionne tout le groupe ; Alt+clic sélectionne un seul calque.
- Verrouillage : l'icône de cadenas sur la ligne de la timeline, ou Ctrl/⌘+Shift+L. Un calque verrouillé ne peut ni être cliqué, ni déplacé, ni supprimé sur la scène, et ses temps ne se modifient pas dans la timeline ; le panneau des propriétés permet toujours de le modifier.
- Timeline en bas : glisser la barre colorée change le moment d'apparition, glisser ses extrémités recadre la durée, cliquer sur la règle positionne la tête de lecture. Le son figure aussi dans la timeline, simplement sans cadre sur la scène.
- Images clés : posez une image clé sur un calque dans le panneau des propriétés, déplacez la tête de lecture ailleurs, puis déplacez, redimensionnez ou faites pivoter directement le calque : une image clé est automatiquement créée à l'image courante.
  Les losanges de la timeline se cliquent pour s'y positionner et se glissent à gauche ou à droite pour changer leur temps ; la ligne pointillée sur la scène est la trajectoire du calque.
- Pendant la lecture, vidéo et son suivent la tête de lecture : on entend le son de cette scène et la musique de la vidéo à cet endroit.
- Panneau des propriétés à droite : contenu du texte, taille et couleur de police, animations d'entrée et de sortie, paramètres des composants, ainsi que position de départ, volume et fondus des vidéos et de l'audio.
- Raccourcis : Espace pour lire, flèches pour ajuster finement (Shift ×10), `,` `.` image par image, Delete pour supprimer, Ctrl/⌘+D pour dupliquer, Ctrl/⌘+A pour tout sélectionner (sauf l'arrière-plan couvrant toute l'image), Esc pour désélectionner, Ctrl/⌘+Z pour annuler.

![Édition de la scène](docs/stage.png)

![Calques vidéo et musique](docs/media.png)

![Images clés](docs/keyframes.png)

![Sélection multiple et alignement](docs/multi.png)

**Preview** — lit la vidéo finale du début à la fin, avec le son. L'image est dessinée exactement par le même code que l'export.

**Edits** — liste chaque ajustement manuel : la valeur dans le code, la valeur sur le canevas, un rétablissement en un clic, ainsi que le texte brut de `canvas.json`. C'est aussi là que l'on peut consolider les ajustements dans le code.

![Historique des ajustements](docs/record.png)

## Écrire la vidéo en code

`video.tsx` est du TypeScript ordinaire : on peut y calculer des temps, parcourir des données, importer des composants :

```tsx
import { component, defineVideo, layer, scene, text } from 'reelgraph';
import { BarChart } from './components/BarChart';

const FPS = 30;
const sec = (s: number) => Math.round(s * FPS);

export default defineVideo({
  width: 1280, height: 720, fps: FPS,
  components: { BarChart },

  assets: {
    title: text('用代码写视频'),
    chart: component('BarChart', { data: [{ label: 'A', value: 86 }] }),
  },

  scenes: {
    intro: scene({
      duration: sec(3),
      background: '#0e1116',
      layers: {
        title: layer('title', { x: 96, y: 200, w: 1088, h: 120, style: { fontSize: 92 }, enter: 'fadeUp' }),
        chart: layer('chart', { x: 96, y: 360, w: 720, h: 300, start: sec(0.5) }),
      },
    }),
  },

  sequence: ['intro'],
});
```

Les composants sont des composants React ordinaires ; la seule horloge est `useFrame()` :

```tsx
import { interpolate, easing, useFrame } from 'reelgraph';

export function Bar({ value = 50 }: { value?: number }) {
  const { frame } = useFrame(); // compté à partir de l'image où le calque apparaît
  const t = interpolate(frame, [0, 24], [0, 1], easing.outCubic);
  return <div style={{ width: `${value * t}%`, height: 40, background: '#3dd6c4' }} />;
}
```

**Une règle stricte : chaque image ne doit dépendre que de son numéro d'image.** N'utilisez pas `setTimeout`, les animations/transitions CSS, `Date.now()`,
`Math.random()`. L'export capture image par image ; ce n'est pas un enregistrement d'écran en temps réel. C'est en respectant cette règle que l'aperçu et la vidéo finale sont identiques image par image.

Le modèle de données compte cinq notions :

- **Média (asset)** : le contenu lui-même. Six types : `text`, `image`, `video`, `audio`, `captions`, `component`.
- **Calque (layer)** : un placement d'un média dans une scène : position, taille, rotation, moment d'apparition, animation, style. Un calque audio n'a qu'un temps, pas de position.
- **Scène (scene)** : un segment d'image d'une certaine durée, contenant des calques.
- **Séquence (sequence)** : l'ordre de lecture des scènes.
- **Piste globale (track)** : son ou sous-titres sur toute la vidéo, dont le temps est compté par rapport à la vidéo entière.

### Polices

ReelGraph embarque deux familles de polices, si bien que l'export ne dépend pas de ce qui est installé sur l'ordinateur :

- `fonts.sans` : Noto Sans SC (思源黑体), chinois et latin, graisses 100–900. C'est la police par défaut du texte sans police précisée.
- `fonts.mono` : JetBrains Mono, adaptée aux chiffres et au code ; le chinois y retombe sur Noto Sans SC.

```tsx
import { fonts } from 'reelgraph';
layer('price', { /* … */ style: { fontFamily: fonts.mono } });
// dans un composant : <div style={{ font: `700 28px ${fonts.mono}` }}>
```

Avant d'exporter chaque image, on attend que les fichiers de police nécessaires au texte de cette image soient chargés. Des exports répétés sur la même machine sont identiques au pixel près.
Sous Linux, le navigateur utilisé pour l'export fixe le mode de lissage du texte (anticrénelage en niveaux de gris, sans hinting) au lieu de suivre les réglages du système,
si bien que la même version de Chrome produit des exports identiques au pixel près sur différentes machines Linux. Chrome sur Mac et Windows utilise sa propre rastérisation du texte :
glyphes, mise en page et retours à la ligne sont identiques, mais l'anticrénelage des bords du texte peut différer légèrement.
Si vous attribuez au texte une police installée seulement sur votre ordinateur, le rendu peut changer sur une autre machine ; préférez donc `fonts.*`.
Les deux familles sont sous SIL Open Font License.

### Sous-titres

```tsx
import { captions, track } from 'reelgraph';
import srt from './assets/talk.srt?raw';      // on peut aussi lire directement un fichier .srt / .vtt

assets: {
  subs: captions([
    { start: 0.4, end: 2.8, text: '第一句' },    // les temps sont en secondes
    { start: 3.4, end: 6.2, text: '第二句' },
  ]),
  talk: captions(srt),
},
tracks: {
  // sous-titres sur toute la vidéo. x y w h est la zone d'affichage (par défaut en bas de l'image), style est le style du texte
  subs: track('subs', { style: { fontSize: 28 } }),
},
```

- Les sous-titres peuvent être une piste globale (reliée à « Output ») ou un calque d'une scène (qui suit la scène, se déplace et accepte des images clés).
- Dans l'éditeur, on peut modifier le temps et le texte de chaque ligne, en ajouter une à la tête de lecture, importer du SRT / VTT ; la zone d'affichage des sous-titres globaux se déplace directement sur la scène.
- Dans la timeline, chaque sous-titre est un bloc coloré : glisser le bloc le déplace, glisser ses extrémités change le début ou la fin (avec aimantation à l'image), un clic place la tête de lecture sur cette ligne.
- À l'export, les sous-titres sont incrustés dans l'image, et un `.srt` du même nom est écrit à côté de la vidéo (temps convertis vers la timeline finale), pour les lecteurs ou les plateformes.
- Les lignes modifiées à la main sont conservées une par une selon leur « heure de début » : quand l'IA régénère les sous-titres, les lignes que vous avez modifiées restent dans votre version.

![Sous-titres](docs/subtitles.png)

### Images clés et transitions

```tsx
scenes: {
  intro: scene({ duration: sec(3), layers: {
    logo: layer('logo', {
      x: 96, y: 250, w: 224, h: 88,
      // les clés sont des numéros d'image, comptés depuis l'apparition du calque ; n'écrire que les propriétés qui changent
      keyframes: {
        0: { x: 96, scale: 1 },
        [sec(1)]: { x: 400, scale: 1.3, ease: 'outBack' },   // ease : comment atteindre cette image clé
        [sec(2)]: { opacity: 0.2 },
      },
    }),
  } }),
  next: scene({
    duration: sec(4),
    transition: { type: 'fade', duration: sec(0.5) },   // comment cette scène prend le relais de la précédente
    layers: { /* … */ },
  }),
},
```

- Propriétés animables par images clés : `x` `y` `w` `h` `rotation` `opacity` `scale`. Chaque propriété ne varie qu'entre les images clés qui la mentionnent ;
  une propriété mentionnée par aucune image clé garde la valeur propre du calque.
- Accélération `ease` : `inOutCubic` (par défaut), `outCubic`, `inCubic`, `linear`, `outBack`, `hold` (saute seulement à l'instant de la clé), etc.
- Types de transition : `fade` `fadeBlack` `slideLeft` `slideRight` `slideUp` `slideDown` `wipe` `zoom`.
- **Pendant une transition, les deux scènes sont lues en même temps**, si bien que la vidéo finale est raccourcie de la durée de la transition ; le son des scènes est avancé avec elles.
  Le chevauchement occupe au plus la moitié de la plus courte des deux scènes. La transition de la première scène n'a pas d'effet.
- Les images clés sont stockées avec le numéro d'image pour clé, donc les ajustements manuels sont conservés image clé par image clé et propriété par propriété : si vous avez déplacé la position à 1 seconde
  et que le code modifie ensuite son échelle, les deux s'appliquent.

### Vidéo et audio

```tsx
import { audio, audioLayer, layer, track, video } from 'reelgraph';
import clip from './assets/clip.mp4';
import voice from './assets/voice.mp3';
import music from './assets/music.mp3';

assets: {
  clip: video(clip),
  voice: audio(voice),
  music: audio(music),
},
scenes: {
  demo: scene({
    duration: sec(6),
    layers: {
      // la vidéo est un calque de la scène ; les unités de media sont des secondes
      clip: layer('clip', { x: 96, y: 120, w: 1088, h: 480, media: { from: 2, volume: 0.3 } }),
      // un son qui ne joue que dans cette scène
      voice: audioLayer('voice', { start: sec(0.5), fadeOut: 0.3 }),
    },
  }),
},
// son sur toute la vidéo
tracks: {
  music: track('music', { volume: 0.5, fadeIn: 1.5, fadeOut: 2 }),
},
```

En aperçu, vidéo et son sont pilotés par la tête de lecture : en lecture ils avancent librement et sont recalés en cas de dérive ; en pause ou pendant un déplacement, ils s'arrêtent exactement sur la bonne image.
À l'export, chaque image est positionnée (seek) avant la capture ; le son ne passe pas par le navigateur : FFmpeg le découpe, applique les fondus et le mixe selon le même minutage, puis l'encapsule dans le MP4.

Les formats dépendent de ce que le navigateur utilisé pour l'export sait décoder : MP4 (H.264/AAC) et WebM fonctionnent tous deux dans Chrome ;
Chromium sans codecs brevetés ne lit que le WebM. N'écrivez pas directement `<video>` / `<audio>` dans vos composants :
ils ne seraient pas synchronisés avec la timeline, et leur son n'irait pas dans la vidéo finale.

### Voix off automatique à partir des sous-titres

`npx reelgraph voiceover` envoie chaque ligne de sous-titre de la vidéo à un service de synthèse vocale, produit un MP3 et le place à l'instant où cette ligne commence.
Sont pris en charge Alibaba Cloud Model Studio (百炼, CosyVoice / Qwen-Audio-TTS) et OpenAI (`gpt-4o-mini-tts`), à configurer dans le `.env.local` du projet (déjà dans `.gitignore`) :

```bash
# Alibaba Cloud Model Studio : adresse de l'espace de travail, n'importe laquelle de celles fournies par la console convient (y compris avec /compatible-mode/v1)
DASHSCOPE_API_KEY=sk-...
DASHSCOPE_BASE_URL=https://<WorkspaceId>.cn-beijing.maas.aliyuncs.com
# ou OpenAI : OPENAI_API_KEY=sk-...
REELGRAPH_TTS_VOICE=longanyang          # facultatif : voix (par défaut longanyang / coral)
REELGRAPH_TTS_MODEL=cosyvoice-v3-flash  # facultatif : modèle
REELGRAPH_TTS_RATE=1.0                  # facultatif : débit
REELGRAPH_TTS_INSTRUCTION=平稳清晰的讲解语气   # facultatif : ton (ici « ton d'explication posé et clair »)
```

```bash
npx reelgraph voiceover --dry-run   # liste les phrases à synthétiser et leur nombre de caractères, sans appeler le service
npx reelgraph voiceover             # produit la voix off dans voiceover/
```

Puis branchez-la dans `video.tsx` :

```tsx
import { voiceAssets, voiceTracks } from './voiceover/voiceover';
assets: { ...voiceAssets, /* … */ },
tracks: { ...voiceTracks, /* … */ },
```

- Dans `voiceover/script.json`, chaque phrase a un `say` : le texte réellement lu, égal par défaut au sous-titre. Remplacez les nombres et symboles par leur lecture (« 0.355(11) » → « zéro virgule trois cent cinquante-cinq, incertitude zéro virgule zéro onze ») et relancez : seules les phrases modifiées sont resynthétisées.
- Les phrases déjà synthétisées sont mises en cache dans `voiceover/clips/` selon leur texte et les réglages de voix : on ne paie pas deux fois.
- Quand une phrase dure plus longtemps que l'intervalle jusqu'au sous-titre suivant, la commande indique laquelle et de combien elle dépasse, et se termine avec le code de sortie 1 : allongez l'image, décalez le sous-titre ou raccourcissez le `say`.
- Après une modification des sous-titres ou de la durée d'une scène, `npx reelgraph check` signale que la voix off n'est plus alignée ; il suffit de relancer `voiceover`.
- La voix off est une voix de synthèse ; à la publication, il est conseillé de le mentionner au générique de fin ou dans la description.

## Diagrammes paramétriques (figures pour articles)

`reelgraph/diagram` décrit des schémas scientifiques par des données : les grandeurs physiques ont des unités, les relations géométriques sont calculées par des expressions, et une même description peut être exportée
en SVG / PDF / PNG pour une soumission, ou placée comme média dans une vidéo et animée selon le temps `t`. Le texte des figures et des vidéos est en anglais par défaut (la langue des revues) ; on peut le passer en chinois ou dans une autre langue au besoin. Le flux complet, des données à la figure d'article puis à la vidéo explicative, se trouve dans `examples/showcase` (une expérience dose-réponse, avec les étapes de démonstration) ; la vidéo de présentation de toutes les fonctions est `examples/tour` (cette vidéo est elle-même réalisée avec ReelGraph). Des exemples complets sont dans `examples/figures` (oscillateur à ressort, courbe d'oscillation amortie + points de données CSV, forces sur un plan incliné, rail incliné et barrières optiques, pendule à grande amplitude (équation différentielle), ajustement d'une oscillation amortie, ainsi que des graphiques de données : diagramme de Bode, histogramme, décroissance avec bande de confiance, carte de chaleur et équipotentielles du potentiel d'un dipôle électrique, et une figure à quatre panneaux).

```ts
import { attached, diagram, frame, ground, param, rect, spring } from 'reelgraph/diagram';

export const oscillator = diagram({
  label: '弹簧振子',
  size: { width: 120, height: 60, unit: 'mm' },          // taille de la figure
  alt: '水平弹簧振子……',                                 // description pour l'accessibilité, écrite dans le SVG/PDF
  params: {
    k: param(20, 'N/m', { min: 1, max: 100, label: '劲度系数' }),
    m: param(0.5, 'kg'),
    A: param(3, 'cm', { show: 'cm' }),
  },
  derived: { omega: 'sqrt(k / m)', T: { expr: '2 * pi / omega', unit: 's' }, x: 'A * cos(omega * t)' },
  frames: { lab: frame({ origin: [12, 33], scale: '1 cm = 7 mm', yUp: true }) }, // coordonnées physiques → mm sur la page
  objects: {
    floor: ground({ frame: 'lab', from: [0, 0], to: ['14 cm', 0] }),
    block: rect({ frame: 'lab', center: ['6 cm + x', '1 cm'], size: ['2 cm', '2 cm'] }),
    spring: spring({ frame: 'lab', from: [0, '1 cm'], to: 'block.left', coils: 9, diameter: '0.8 cm' }),
  },
  checks: [attached('spring.end', 'block.left')],
});
```

Règles d'exactitude (détails dans le document de conception) :

- **Les dimensions sont vérifiées à la compilation** : dans `'6 cm + x'`, `x` doit être une longueur ; un nombre nu là où une longueur est attendue (sauf 0) est une erreur qui indique l'objet et le champ concernés.
  Toutes les erreurs sont signalées en une fois avant le dessin ; on ne dessine jamais une figure « à peu près juste ».
- **Les courbes sont échantillonnées de façon adaptative**, à moins de 0.01 mm de la courbe réelle ; elles sont interrompues aux discontinuités et aux valeurs hors du domaine de définition, au lieu d'être reliées par un faux trait.
- **Les données CSV sont conservées point par point** : `csv(text, { columns: { t: 's', x: 'cm' } })` analyse strictement ; toute cellule non numérique ou tout nombre de colonnes incorrect est signalé avec le numéro de ligne dans le fichier ;
  les tests reconvertissent chaque point dessiné en grandeur physique et le comparent un à un aux données d'origine.
- **Vérifications** : `holds('L0 - A > 1 cm')`, `attached`, `inside` (ne sort pas de l'image), `noOverlap` (les annotations ne se chevauchent pas). Elles ne s'exécutent pas seulement sur l'image courante :
  - **Sur toute la durée** : les vérifications qui dépendent de `t` sont contrôlées sur toute la durée d'apparition du diagramme. En plus d'un échantillonnage uniforme, on recherche finement entre les échantillons l'instant de marge minimale,
    si bien qu'un échec plus court que l'intervalle d'échantillonnage est trouvé aussi ; l'instant de l'échec est précis à 1 ms.
  - **Sur toute la plage de valeurs** : contrôle sur la plage min–max des paramètres, y compris la valeur courante, les coins de la plage, et 64 jeux de valeurs aléatoires à graine fixe,
    avec le même résultat à chaque fois. Un échec indique la combinaison de paramètres concernée, par exemple « pour une longueur à vide du ressort L0 = 4.0 cm et une amplitude A = 5.0 cm : le ressort est écrasé ».
    Tout paramètre qui apparaît dans une vérification doit avoir un min–max.
- **Points sur un tracé** : `pointOn('rail', 's')` place un point à la fraction s de la longueur du contour d'un autre objet (droite, ligne brisée, rectangle, cercle, arc, sol, courbe).
- **Répétition** : `repeat({ of: line({...}), count: 'n', step: ['gap', 0] })`. Le nombre et l'espacement restent des paramètres ; les points d'ancrage sont `name` et `name_k`.
- **Chronophotographie** : `snapshots: { at: ['0 s', 'T/4', 'T/2'] }` superpose ces instants dans une seule figure lors d'un export statique, les plus anciens plus pâles ; les objets immobiles ne sont dessinés qu'une fois.
- Dans le texte, `{T in s:.2f}` insère une valeur (arrondie, signe moins U+2212, espace fine entre le nombre et l'unité) ; `$…$` est une formule TeX (MathJax).

### Simulation numérique : équations différentielles et ajustement de paramètres

```ts
odes: {
  swing: ode({
    init: { theta: 'theta0', omega: '0 rad/s' },
    rates: { theta: 'omega', omega: '-g / L * sin(theta)' },   // sans approximation des petits angles
    to: '4.2 s',
    events: { T: { when: 'omega', direction: 'down' } },       // instant où ω passe du positif au négatif = période
  }),
},
fits: {
  damp: fit({ data: 'run', x: 't', y: 'x', sigma: 'dx', model: 'A * exp(-gamma * t) * cos(omega * t + phi)',
              params: { A: '2 cm', gamma: '0.5 s^-1', omega: '4 rad/s', phi: '0 rad' } }),
},
```

- **Équations différentielles ordinaires** : Dormand–Prince 5(4), rtol = 1e-10 par défaut ; l'état à n'importe quel instant est interpolé par la sortie continue ; les instants d'événements sont trouvés par la méthode de Brent.
  Chaque figure contenant une équation différentielle reçoit automatiquement une vérification : le calcul est refait avec une tolérance dix fois plus petite, et la figure ne doit pas différer de plus de 0.01 mm.
  Un pas réduit sous la résolution temporelle, une dérivée non finie, un t hors de l'intervalle de résolution, un événement qui ne se produit pas : tous sont des erreurs qui indiquent l'endroit concerné, sans dessiner de figure approchée.
  `plot({ fn: 'theta', var: 't', range })` trace la solution en fonction du temps.
- **Ajustement de paramètres** : Levenberg–Marquardt (l'équation amortie est résolue par QR de Householder, sans former JᵀJ) ; sur les jeux de données de difficulté faible et moyenne du NIST StRD,
  il atteint les valeurs certifiées depuis les deux points de départ (au moins 6 chiffres significatifs) ; en cas de non-convergence ou de paramètres non identifiables (que les données ne permettent pas de distinguer), c'est une erreur, et on ne donne pas d'incertitude faussement petite.
  Si une colonne σ est fournie, les incertitudes sont calculées d'après σ ; sinon, elles sont mises à l'échelle par le χ² réduit (les deux conventions de `absolute_sigma` de SciPy), et `{damp:method}` écrit sur la figure laquelle a été utilisée (en anglais ; pour une figure en chinois, `{damp:method_zh}`).
  `{gamma in 1/s:u}` s'écrit `0.452(7) 1/s` (incertitude à 1–2 chiffres selon les règles du Particle Data Group).
  `plot({ fit: 'damp' })` trace la courbe ajustée, `points({ …, residual: 'damp' })` les résidus, `points({ …, yerr: 'dx' })` les barres d'erreur.
- **Fonctions spéciales** : `ellipk(m)`, `ellipe(m)` (paramètre m = k²), `besselj0`, `besselj1`, `fresnelc`, `fresnels`,
  comparées à des valeurs de référence mpmath à 50 chiffres : erreur relative ≤ 1e-12 (pour les fonctions de Bessel près de leurs zéros, erreur absolue ≤ 1e-15).

### Graphiques de données

```ts
frames: {
  gain: frame({ box: [14, 5, 58, 42], x: { range: ['10 Hz', '1e5 Hz'], log: true }, y: { range: [1e-3, 2], log: true } }),
  phase: frame({ box: [14, 5, 58, 42], x: { range: ['10 Hz', '1e5 Hz'], log: true }, y: { range: ['-100 deg', '0 deg'] } }),
},
objects: {
  gainAxes: axes({ frame: 'gain', x: { unit: 'Hz', title: '频率 / Hz' }, y: { title: '$|H|$' } }),
  phaseAxes: axes({ frame: 'phase', y: { unit: 'deg', ticks: '20 deg', side: 'right', title: '相位 / °' } }),
  mag: plot({ frame: 'gain', var: 'f', fn: '1 / sqrt(1 + (2 * pi * f * R * C)^2)' }),
  key: legend({ at: ['17 mm', '29 mm'], entries: [{ of: 'mag', text: '幅值' }] }),
}
```

- **Repère de données** : `frame({ box, x: { range, log? }, y: { range, log? } })`, les données sont dessinées dans box ; un second repère sur la même box,
  avec `axes` et `side: 'right'`, donne un second axe vertical à droite. Sur un axe logarithmique, les positions diffèrent de moins de 1e-9 mm d'un calcul log10 indépendant (vérifié par les tests) ;
  graduations principales aux puissances entières de 10, secondaires aux multiples 2…9 ; sur moins d'une décade, aux multiples 1, 2, 5.
- **Pas de rognage silencieux des données** : un point, une bande d'erreur ou une barre hors de la plage du repère, ou ≤ 0 sur un axe logarithmique, est une erreur qui indique l'objet et le numéro de ligne ;
  seules les courbes de fonctions (`plot`, bandes d'erreur de fonctions, lignes de niveau) sont coupées au bord du cadre.
- **Légende** : `legend({ at, entries: [{ of, text }] })` ; chaque entrée doit correspondre à un objet dessiné, et l'échantillon reprend la couleur, l'épaisseur, les tirets et le marqueur de l'objet.
- **Bande d'erreur** `band` (colonnes de données lo/hi, ou deux fonctions), **diagramme en barres** `bars` (barres d'erreur possibles), **histogramme** `histogram`
  (classes `[a, b)`, la dernière inclut sa borne droite ; les valeurs hors des classes sont une erreur qui en donne le nombre ; avec `density: true`, l'aire totale vaut 1 ; les effectifs sont vérifiés classe par classe dans les tests).
- **Carte de chaleur** `heatmap` (fonction ou données sur grille régulière) + **barre de couleurs** `colorbar` + **lignes de niveau** `contour` : la couleur de chaque case est exactement l'entrée de la palette correspondant à la valeur en son centre
  (palettes viridis, cividis, magma, coolwarm, gray reprises de matplotlib) ; une valeur hors de `range` est une erreur qui donne les minimum et maximum réels,
  si bien que la barre de couleurs couvre toujours toutes les valeurs de la figure ; les lignes de niveau sont trouvées par marching squares, projetées sur l'isoligne le long du gradient, et densifiées jusqu'à moins de 0.01 mm de la courbe réelle.

- **Figures à panneaux** : `panels({ box, rows, cols, gap })` calcule d'un coup les cadres de tous les panneaux ; les bords gauche et droit d'une même colonne, haut et bas d'une même ligne sont parfaitement alignés ;
  `x: { same: 'a' }` fait partager à un panneau les axes d'un autre (plage, échelle log et coupure identiques) ; `labels: false` supprime les nombres de graduation répétés des panneaux intérieurs ;
  `panelLabels` écrit a, b, c alignés à gauche par colonne et sur une même ligne de base par ligne (par défaut 8 pt gras minuscule, conforme aux règles de Nature ; les préréglages de revue le vérifient).
- **Bande de confiance d'ajustement** : `band({ fit: 'damp', level: 0.95 })`, de largeur k·√(gᵀCg) (g dérivée du modèle par rapport aux paramètres, C covariance) ;
  sans σ, k est le quantile de la loi t à ν degrés de liberté ; avec σ, le quantile de la loi normale ; on peut aussi écrire directement `sigma: 1`.
  Les quantiles des lois t et normale sont implémentés en interne et diffèrent de moins de 1e-12 des références mpmath à 50 chiffres ; la bande de confiance d'un ajustement linéaire est vérifiée point par point contre la solution analytique.
- **Boîtes à moustaches** : quartiles par interpolation linéaire (comme par défaut dans numpy et R), moustaches à 1.5 fois l'écart interquartile selon Tukey, le reste dessiné comme valeurs aberrantes ;
  les groupes viennent d'une colonne de texte et chacun doit être listé, sinon c'est une erreur : aucune donnée n'est omise en silence. `categories` sur un axe écrit les noms des groupes en 1, 2, …
- **Axes coupés** : `y: { range: [0, 100], breaks: [[15, 80]] }`, tous les segments à la même échelle, avec des traits obliques de part et d'autre de la coupure ;
  une donnée dans la coupure est une erreur ; barres et lignes qui la traversent sont coupées exactement des deux côtés.

Export :

```bash
npx reelgraph figure                      # exporte tous les diagrammes du projet : figures/<id>.svg et .pdf
npx reelgraph figure oscillator --format svg,pdf,png --dpi 600 --strict
```

- **SVG** : texte et formules sont convertis en contours, identiques sur n'importe quel ordinateur.
- **PDF** : entièrement vectoriel ; le texte courant **reste du texte** (les polices embarquées sont incorporées en sous-ensembles TrueType, copiables et recherchables ; Nature et d'autres revues demandent de ne pas convertir le texte en contours),
  les formules sont des contours. La page a exactement la taille de la figure.
- **PNG** : sortie selon `--dpi`, résolution inscrite dans le fichier ; taille en pixels = millimètres ÷ 25.4 × dpi.
- Avec un préréglage de revue comme `preset: 'nature-single'`, l'export vérifie la largeur, la hauteur maximale, la taille de police, le nombre de tailles de police, l'épaisseur des traits et les lettres de panneau. Sont disponibles :
  Nature (89 / 120–136 / 183 mm ; lettres de panneau 8 pt gras minuscule), Science (selon le guide graphique 2025 : 90 / 183 mm, texte 6–9 pt, au plus 3 tailles,
  lettres de panneau 10 pt gras majuscule ; l'ancien format à trois colonnes 57 / 121 / 184 mm est `science-legacy-1/2/3`), Cell (85 / 114 / 174 mm, texte 6–8 pt,
  traits 0.5–1.5 pt, lettres de panneau majuscules), Elsevier (90 / 140 / 190 mm), IEEE (88.9 / 182 mm) ; les valeurs et leurs sources sont dans `src/core/diagram/presets.ts`.
- Le latin et les lettres grecques des figures utilisent par défaut Arimo (une police open source aux chasses identiques à Arial), le chinois Noto Sans SC (思源黑体). Les trois revues demandent une police sans empattement standard comme Arial ou
  Helvetica ; le nom de la police incorporée dans le PDF n'est pas « Arial » : si la rédaction exige strictement ce nom, il faut remplacer la police dans le logiciel de mise en page.
  On peut aussi passer à la police à empattements Source Serif 4, à Carlito (chasses identiques à Calibri) ou à Source Sans 3 (`style.family`, voir les figures de vue d’ensemble de méthode dans « Schémas : organigrammes et frises chronologiques » ci-dessous).
  Avec `--strict`, aucun fichier n'est écrit si une vérification échoue (y compris celles sur toute la plage de valeurs).

Chaque figure passe en outre deux audits automatiques (inspirés des skills open source nature-figure et scientific-visualization, réimplémentés sur la géométrie de ReelGraph) :

- **Collisions de texte** (vérification, un échec fait échouer) : texte traversé par les traits d'un autre objet, texte qui chevauche un autre texte, ou qui dépasse du cadre. Pour un texte qui doit vraiment être posé sur un trait
  (par exemple le long d'une ligne de cote), écrivez `overlap: true` sur cet objet.
- **Couleurs** (suggestion, pas un échec) : contraste du texte sur fond blanc inférieur au 4.5:1 de WCAG ; deux séries distinguées uniquement par la couleur dont la différence de luminance en niveaux de gris est ΔL* < 10,
  ou ΔE < 10 après simulation d'une deutéranopie selon Machado 2009. Rien n'est signalé si elles se distinguent déjà par des tirets ou des marqueurs différents.

Transmettre les valeurs d'un diagramme à un programme externe (par exemple une animation Manim) :

```bash
npx reelgraph values pendulum --at 1 --out manim/pendulum.json   # pour chaque grandeur : valeur SI, valeur dans l'unité d'affichage, unité et nom
```

Le MP4 rendu par Manim se place dans une scène comme média `video()`, avec les mêmes valeurs que le diagramme.

### Mise en page : disposition automatique multi-panneaux

Inutile de calculer à la main la position de chaque cadre d'une figure à panneaux. Écrivez une grille, et désignez la case d'un repère avec `cell` :

```ts
layout: { cols: [2.6, 1, 1.5], rows: [1, 1], gap: [4, 4],
          cells: { a: [0, 0, 2, 1], b: [0, 1], c: [1, 1], d: [0, 2, 2, 1] } },   // [ligne, colonne, lignes couvertes, colonnes couvertes]
frames: {
  whole: imageFrame(nuclei, { cell: 'a' }),
  quant: frame({ cell: 'd', x: { range: [...] }, y: { range: [...] } }),
}
```

ReelGraph fait une première disposition avec des marges estimées, puis, une fois les polices chargées, mesure ce que chaque case dessine hors de sa zone de données (nombres des graduations, titres d'axe, barres de couleurs, lettres de panneau)
et refait la disposition jusqu'à ce qu'elle ne change plus. C'est la zone de données elle-même qui est alignée : les bords gauche et droit des cadres d'une même colonne sont parfaitement alignés, ceux du haut et du bas d'une même ligne aussi, et des cases de même poids
ont des zones de données de même taille ; une colonne qui ne contient que des images prend une largeur déterminée par la hauteur de ligne et les proportions de l'image, si bien que l'image remplit exactement la case. Si cela ne tient pas, une erreur indique l'espace dont les étiquettes ont besoin.
Les titres d'axe y d'une même colonne et les titres d'axe x d'une même ligne sont aussi alignés à la même position. Exemples dans `examples/figures/panels.ts` et `micrograph.ts`.

### Noms à côté des courbes et flèches d'annotation

`directLabels` écrit le nom à l'extrémité de chaque courbe (dans la couleur de la courbe) ; les noms trop serrés sont écartés dans l'ordre et reliés par des traits de rappel, ce qui peut remplacer une légende ;
`callout` dessine une annotation avec flèche, en cherchant par défaut parmi huit directions (en allongeant la flèche si nécessaire) la première position qui ne recouvre ni trait ni texte.
Exemple dans `examples/figures/kinetics.ts`.

### Sélection de lignes, groupes et marqueurs

Les données d'un même tableau n'ont plus besoin d'être réparties en plusieurs fichiers : `where` sélectionne des lignes par colonne de texte (nom de groupe) ou par intervalle d'une colonne numérique (avec unité, bornes incluses), pour les nuages de points, lignes,
bandes, barres, boîtes à moustaches, significativité et ajustements ; `by` dessine des nuages de points, lignes, bandes ou barres en plusieurs séries par groupe, une couleur par groupe, chaque groupe ayant sa propre ligne ; une légende
`{ of: 'pts' }` liste tous les groupes. Les boîtes à moustaches peuvent avoir une couleur de bordure et de remplissage par groupe ; les nuages de points peuvent prendre leur couleur dans une palette selon une valeur (`colorBy`), avec une barre de couleurs.
Marqueurs : cercle, carré, losange, triangles vers le haut et vers le bas, étoile (les marqueurs pleins ont la même aire), croix, plus ; `edge` ajoute un contour, `fill: 'none'` donne un marqueur creux.
Les titres d'axe peuvent passer à la ligne avec `\n`, `hidden: true` masque entièrement un axe, et une légende peut avoir un titre. Exemples dans `examples/replicas`.

### Texte, encarts et lettres de panneau

Dans le texte, `<i>E. coli</i>` donne de l'italique (noms d'espèces, de gènes, en Arimo Italic) ; les caractères absents des polices latines embarquées, comme ‰, sont pris automatiquement dans Noto Sans SC.
Les nombres des graduations peuvent être groupés par milliers : `format: ','` sur l'axe, ou une virgule devant le format (`',.0f'` → 12,500). Si les noms de catégories sont trop longs, `rotate: 45` les incline ;
`groups` dessine des accolades de groupe sous les catégories et écrit le nom du groupe. Un encart (inset) est un repère placé dans le cadre d'un autre repère : `frame({ inset: { in: 'a', box: [gauche, haut, largeur, hauteur] } })`,
les quatre nombres étant des fractions du cadre parent ; `imageFrame(img, { inset })` fixe la hauteur d'après les proportions de l'image. `panelLabels` peut recevoir `letters` pour la lettre de chaque panneau (par exemple a, b, c, f, g) ;
`colorbar({ frame, of })` sans box se place à droite de ce repère et est prise en compte dans la grille. Exemples dans `examples/replicas`.

### Éléments graphiques, unités et intervalles de confiance

Les nuages de points peuvent avoir des barres d'erreur horizontales (`xerr`) ; `summary` dessine sur le nuage la moyenne ± SD / SEM / IC 95 % ou la médiane et l'écart interquartile ; `band` avec seulement `hi` donne l'aire sous la courbe ;
`span` colore une colonne entière sur un intervalle de x (ou de y) ; `step` de `dataLine` trace une ligne en escalier ; l'option `with` d'une entrée de légende dessine trait et marqueur ensemble ; `directLabels` sait aussi annoter des lignes de données.
Dans un repère de plot, une extrémité de `line` hors du cadre est une erreur (`clip: true` la coupe au cadre). Nouvelles unités : %, ‰, ppm, mrad, counts, ka/Ma, mAh, etc.,
qui peuvent s'écrire avec des espaces comme dans les revues (`mA cm^-2`) ; `degC` est une température absolue, les écarts de température (pas de graduation, colonnes d'erreur) s'écrivent en K. Les expressions disposent de `step`, `if`, `piecewise` et des fonctions hyperboliques.
Un paramètre ajusté peut s'écrire comme intervalle de confiance : `{k in unit:ci}` → « 47.2 (95% CI 46.1 to 48.7) », avec le quantile t selon les degrés de liberté de l'ajustement.
Un encart qui recouvre les données de son repère fait échouer la vérification automatique ; les avertissements de couleur ne comparent que les séries d'un même panneau ou d'une même légende.

### Police des formules, tableaux, intégrales et facettes

Les formules `$…$` sont composées par défaut dans la police du texte (symboles en italique de style Arial, chiffres et `\mathrm` en romain, comme dans les revues) ; `\frac`, `\sqrt`, etc. restent confiés à TeX ;
`style.math: 'tex'` passe tout en TeX. `table` dessine un tableau dans la figure : toutes les cellules sont des emplacements remplis par le modèle, les colonnes numériques sont alignées sur la virgule décimale, avec seulement trois filets horizontaux ;
`{x in V:#.2f}` n'écrit que le nombre, sans l'unité. Les expressions acceptent `integral(f, x, a, b)` ; `integrals` intègre exactement des courbes de tableau (et le produit de deux courbes).
`facets` écrit une seule fois des panneaux répétés (un panneau par groupe, numérotés `key·groupe`) ; `brace` dessine des accolades ou des crochets d'annotation ; les lettres de panneau peuvent désigner directement un repère.

### Cartes, dégradés et schémas 3D

Les repères cartographiques prennent en charge cinq projections : équirectangulaire, Robinson, Mollweide, Albers équivalente, Lambert azimutale équivalente (vérifiées point par point contre PROJ) ; longitude et latitude sont les coordonnées de données ;
`geo` dessine les frontières et côtes Natural Earth (fournies avec le paquet, 1:110m et 1:50m, domaine public) ou votre propre GeoJSON, éventuellement colorié selon des données (un avertissement est émis pour les projections non équivalentes) ; `graticule` dessine le canevas méridiens-parallèles.
Les objets schématiques peuvent utiliser des dégradés linéaires ; les objets qui représentent des données ne le peuvent pas. Nouvelle palette turbo ; jet n'est utilisable qu'avec `acknowledge: 'rainbow'`.
`scene3d` dessine des vues éclatées isométriques : pavés (éventuellement percés), cylindres, cônes, disques, avec des contours exacts, une occultation déterminée selon la ligne de visée, des déplacements d'éclatement paramétrables,
et des vérifications du contact entre pièces et de l'absence de chevauchement une fois écartées. Exemple dans `examples/figures/explode.ts`.

### Schémas : organigrammes et frises chronologiques

`node` est un cadre dimensionné d'après son texte (coins arrondis, droits, ellipse ou pilule), qui peut être placé juste à côté d'un autre cadre avec `after` / `below`, etc. ;
`connector` relie le contour d'un cadre à celui d'un autre, en ligne droite, en `elbow` (une ligne horizontale s'ils sont côte à côte, sinon deux coudes à angle droit) ou en `corner` (un seul coude, entrée par le haut ou le bas).
Une frise chronologique se dessine dans un repère dont l'axe x est le temps (unités possibles `d`, `week`, etc.) : `intervals` dessine les phases de traitement, `events` marque des instants comme une administration ou un prélèvement ;
les annotations qui se chevauchent sont automatiquement décalées d'une ligne ; un temps hors de l'axe est une erreur. Exemple dans `examples/figures/protocol.ts`.

Les figures de vue d'ensemble de méthode n'ont pas à se ressembler toutes : `look('latex')`, `'office'`, `'bold'`, `'blocks'`, `'bands'`, `'mono'`, `'sketch'` sont chacun un style complet
(police, taille, épaisseur des traits, forme des cadres, couleurs) ; choisissez-en un selon le domaine de l'article et mettez-le dans `style`, en prenant les couleurs de remplissage dans sa `palette` ; `style.defaults` modifie encore les valeurs par défaut par type d'objet.
`style: { family: 'serif' }` utilise une police à empattements (Source Serif 4, formules en TeX), `'carlito'` utilise Carlito (chasses identiques à Calibri), `'sourcesans'` Source Sans 3 (de la même famille que Myriad, la police par défaut d'Illustrator) ; ces deux dernières composent les formules dans leur propre italique.
Photos, images de vidéo et rendus d'un organigramme se placent dans des nœuds : `node({ image: '名字', width })` (`'名字'` = « nom ») ; tant que l'image manque, `placeholder: 'photo'` réserve la place, et `check` rappelle de la remplacer. `stages` pose au niveau le plus bas une couleur de fond par colonne pour chaque phase et écrit le nom de la phase en bas,
ce qui peut remplacer les cadres de groupe en pointillés. `check` signale ce qui, dans la figure, ressemble à une image générée : signature dans la figure, trop de courtes phrases explicatives, trop de cadres en pointillés, tailles de police sans hiérarchie.

### Icônes (Bioicons)

`npx reelgraph icons search mouse` cherche des icônes dans [Bioicons](https://bioicons.com), `npx reelgraph icons add <nom>`
enregistre le SVG dans `icons/` du projet, note dans `icons/icons.json` la licence, l'auteur, la source et l'étendue des parties colorées (`crop`, qui rogne les marges vides),
et affiche le code de déclaration. Dans la figure, on le place avec `icon({ icon, at, width, text })`, on peut l'enchaîner après une autre icône ou un cadre avec `after`, et le relier avec `connector`.
Avant utilisation, chaque icône est réécrite d'après une liste blanche : les feuilles de style sont intégrées aux éléments, les id renommés, les références ne peuvent pointer qu'à l'intérieur de l'icône ; les icônes contenant du texte, des images matricielles, des filtres ou des liens externes sont refusées.
Sur les 2503 icônes CC0 / CC BY / MIT / BSD de Bioicons, les 2132 utilisables ont été comparées pixel par pixel dans Chrome avant et après nettoyage : 2131 sont identiques, 1 diffère d'au plus 1/255.
Les icônes CC BY, MIT et BSD exigent une attribution : `{icons:credit}` l'écrit dans le format demandé par Bioicons, et l'export la signale si elle manque ; les icônes partagées à l'identique (CC BY-SA) ne sont pas ajoutées par défaut.
Exemple dans `examples/figures/workflow.ts`.

### Marques de significativité

`significance` effectue des tests deux à deux sur les mêmes données que la figure (test t de Welch / Student / apparié, U de Mann–Whitney, test des rangs signés de Wilcoxon), avec correction de Bonferroni,
Holm ou BH possible, et dessine au-dessus des données des crochets avec la valeur P exacte (ou des astérisques). Les valeurs P sont comparées à celles de scipy, avec une erreur relative inférieure à 1e-10.
Si les crochets ne tiennent pas, une erreur donne la limite supérieure de y qui permettrait de les placer ; `{sig:method}` écrit la méthode utilisée (en anglais ; pour une figure en chinois, `{sig:method_zh}`).
Quand le test ne peut pas être fait ici (modèles mixtes, tests post hoc dans R), `p` lit les valeurs P dans un tableau exporté par un autre programme, et `method` doit alors indiquer la méthode ;
chaque ligne du tableau doit correspondre à une paire de crochets dessinée. Si une boîte à moustaches montre aussi tous les points de données, écrivez `outliers: false` pour que les valeurs aberrantes ne soient pas dessinées deux fois (l'export le signale).
Exemple dans `examples/figures/stats.ts`.

### Images de microscopie et photos

Un diagramme peut contenir des images matricielles (PNG, JPEG, TIFF, y compris 16 bits et virgule flottante) :

```ts
import dapiTif from './images/nuclei.tif?inline';
const dapi = image(dapiTif, { pixelSize: '0.2 um' });          // doit concorder avec l'étalonnage ImageJ du fichier
frames: { a: imageFrame(dapi, { at: [5, 6], width: 56 }) }      // hauteur d'après les proportions de l'image ; region en sélectionne une partie
objects: {
  pic: picture({ frame: 'a', channels: [{ image: 'dapi', color: 'blue', range: [100, 2600] }] }),
  bar: scaleBar({ frame: 'a', length: '20 um' }),              // longueur exacte calculée d'après la taille du pixel
  box: zoom({ frame: 'a', to: ['b', 'c'] }),                    // cadre et traits de liaison de la zone agrandie
}
```

Le repère de l'image est en µm (ou en pixels), y vers le bas ; annotations et flèches tombent directement sur les pixels correspondants. La plage d'affichage n'est qu'une application linéaire, uniforme sur toute l'image.
Un étirement non proportionnel, un dépassement de l'image ou une taille de pixel qui ne concorde pas avec l'étalonnage du fichier sont des erreurs ; l'export signale les images sous 300 ppi ainsi que le texte
insuffisamment contrasté par rapport aux pixels en dessous. Exemple dans `examples/figures/micrograph.ts`.

### Skill pour assistants IA

Le projet fournit le skill `reelgraph-figure` (`.claude/skills/` pour Claude Code, `.agents/skills/` pour Codex et autres), qui décrit le processus de création d'une figure scientifique :
écrire d'abord la conclusion en une phrase et la répartition des panneaux, choisir le préréglage selon la revue, lire et comprendre chaque message de vérification et le corriger correctement, exporter en PDF, et la façon de brancher Manim. Le panneau IA de l'éditeur
(modèle intégré, Claude Code, Codex) s'en sert. `CLAUDE.md` ne contient qu'une ligne, `@AGENTS.md`, pour que Claude Code lise les mêmes instructions.
Les sources du skill sont dans `skills/` du dépôt ; après modification, lancez `node scripts/sync-skills.mjs` pour les synchroniser vers le modèle de projet et les exemples.

### Animation des diagrammes

Quand un diagramme est placé dans une vidéo, le calque détermine quelle période du diagramme s'affiche et à quelle vitesse :

```ts
layer('oscillator', {
  x: 40, y: 20, w: 1200, h: 680,
  time: { from: 0, speed: 0.5 },          // t = from + speed × numéro d'image / fps : ralenti à demi-vitesse
  keyframes: {                             // les paramètres acceptent aussi des images clés (dans leur propre unité), avec les mêmes accélérations
    0: { params: { A: 0 } },
    60: { params: { A: 0.03 }, ease: 'outCubic' },
  },
})
```

- N'importe quelle image de la vidéo est géométriquement identique à l'export statique au même instant t. Les tests comparent les données de tracé image par image, et comparent pixel par pixel une image du MP4 encodé avec la figure statique au même instant.
- Les valeurs des images clés doivent être dans la plage de valeurs du paramètre. Les vérifications sur toute la durée utilisent les valeurs données par les images clés à chaque instant.
- Un paramètre piloté par des images clés est marqué « keyframes » (关键帧) dans la vue diagramme, affiche sa valeur à l'instant courant, et ne peut pas être glissé.

### Éditer un diagramme dans l'éditeur

Double-cliquez sur un calque de diagramme dans « Stage », ou sur un média diagramme dans « Flow », pour ouvrir la vue « Diagram » :

- **Glisser directement** : glisser **résout une nouvelle valeur pour un paramètre** ; c'est le paramètre qui est écrit dans la couche canevas, pas des coordonnées, et une expression comme `L0 + x + 1 cm` n'est pas remplacée par un nombre.
  Par exemple, si l'on glisse la masse, l'amplitude A suit. Si un objet dépend de plusieurs paramètres, le premier glissement demande lequel modifier, puis s'en souvient ; on peut aussi l'indiquer dans le code avec `drag: 'A'`.
  - Résolution : une relation linéaire est résolue exactement ; pour une relation non linéaire, on prend la solution la plus proche de la valeur courante, si bien que le glissement est continu et ne saute pas sur une autre branche.
  - Le résultat est aimanté au `step` du paramètre et reste dans min–max.
  - Si une vérification satisfaite au début du glissement échouerait en continuant, le glissement s'arrête juste à l'endroit où elle tient encore, et indique laquelle l'a bloqué ; maintenir Alt permet de passer outre.
  - Si la position à l'instant courant ne dépend pas de ce paramètre (par exemple cos(ωt + φ) = 0), rien n'est modifié et il est suggéré de changer d'instant.
  - Pour un objet qui ne dépend d'aucun paramètre (par exemple une annotation à coordonnées fixes), le glissement modifie directement ses coordonnées, sans changer d'unité, à 0.01 mm près.
- **Panneau des paramètres** : chaque paramètre a un champ de saisie et un curseur, édités dans l'unité d'affichage (par ex. cm). Un paramètre modifié à la main affiche la valeur du code et se rétablit en un clic.
- **Panneau des objets** : sélectionnez un objet pour modifier directement ses expressions. Tant qu'une expression est en cours d'écriture et temporairement invalide, l'image garde le dernier état valide et liste les erreurs et leur position.
- **Panneau des vérifications** : liste les trois niveaux de vérification : instant courant, toute la durée, toute la plage de valeurs. Cliquer sur un échec amène le canevas à l'instant fautif et entoure de rouge les objets concernés ;
  un échec sur la plage de valeurs peut être prévisualisé avec cette combinaison de paramètres (sans modifier les paramètres), ou adopté en un clic.
- **Export** : le bouton « Export SVG / PDF / PNG » de la vue donne le même résultat que `reelgraph figure`, et les fichiers sont écrits dans `figures/`.

## Consolidation : réécrire la couche canevas dans le code

Garder la couche canevas indéfiniment ne pose aucun problème : elle fait partie de la conception. Mais quand vous voulez que le code redevienne la seule source de vérité (pour une passation, une revue de code,
ou parce que les ajustements se sont trop accumulés) :

```bash
npm run bake -- --dry-run   # montre seulement ce qui se passerait
npm run bake                # écrit
```

Ou cliquez sur « Bake into code » dans « Edits » de l'éditeur. La commande :

1. trouve `defineVideo({...})` et, en suivant les littéraux d'objet et les appels comme `scene()` et `layer()`, localise dans le source l'emplacement de chaque ajustement ;
2. là où l'emplacement est trouvé, **ne modifie que cette valeur**, sans toucher un caractère du reste du fichier (`x: 96` à côté de `duration: sec(4)` devient `x: 183`) ;
3. là où une constante partagée, une clé déterminée seulement à l'exécution, etc. bloque, réécrit entièrement le calque ou le média concerné, en gardant l'écriture d'origine pour les parties inchangées ;
4. ce qui ne peut vraiment pas être écrit (par exemple des scènes générées par `.map()`) reste tel quel dans `canvas.json`, avec la raison.

**La vidéo finale est garantie inchangée** : après l'écriture, le nouveau code est réévalué, et « la différence entre le nouveau code et la vidéo d'origine » devient le nouveau `canvas.json`.
Ainsi, même si une réécriture n'est pas idéale, le pire qui puisse arriver est que cet ajustement ne soit pas consolidé. La position des nœuds sur le canevas Flow n'a pas d'équivalent dans le code et reste toujours dans la couche canevas.

La consolidation réécrit des fichiers source : faites de préférence un commit git avant, puis regardez `git diff`.

![Consolidation](docs/bake.png)

## Utilisation avec l'IA

La couche code est faite pour être écrite par l'IA. Les deux façons de faire se combinent :

**L'assistant IA dans l'éditeur.** Cliquez sur « AI assistant » en haut à droite et décrivez la modification en une phrase, par exemple « Change the opening title to “New launch” and make it a bit larger ».
L'IA modifie directement `video.tsx` et `components/`, puis lance la vérification automatique : charger le code et dessiner chaque scène. En cas d'échec, le problème est renvoyé à l'IA pour correction
(trois tours au plus) ; une fois la vérification réussie, l'éditeur se recharge une fois et reste sur la même scène, la même image et le même calque sélectionné.

Pour les diagrammes, la vérification automatique est plus stricte. Quand on demande en une phrase à l'IA de dessiner « un oscillateur à ressort avec une animation d'oscillation harmonique », les trois niveaux de vérification suivants doivent tous passer pour que l'IA ait terminé :

- les vérifications à un instant statique ;
- les vérifications de chaque paramètre sur toute sa plage de valeurs ;
- les vérifications sur toute la durée dans la vidéo (selon la vitesse et les images clés du calque).

En cas d'échec, la combinaison de paramètres ou l'instant précis est transmis à l'IA, par exemple « pour L0 = 4.0 cm, A = 5.0 cm, le ressort est écrasé », pour qu'elle réduise la plage de valeurs ou modifie la figure.

- Les messages incluent ce que vous êtes en train de regarder (vue, scène, calque sélectionné, tête de lecture), si bien que l'on peut dire « ce titre » ou « Make the selected layer slide in from the left ».
- Sous chaque modification figurent les fichiers modifiés et « Undo this change », qui rétablit en un clic l'état d'avant. On peut arrêter à tout moment pendant la modification.
- L'IA ne peut modifier que les fichiers de code du projet, pas `canvas.json`, `package.json` ni `.env` : vos ajustements manuels ne seront pas écrasés.
- La conversation est conservée sur le serveur de développement local : recharger la page ne la perd pas ; elle est effacée au redémarrage de `reelgraph dev`.

Configurer le modèle : créez `.env.local` dans le dossier du projet (déjà dans `.gitignore`, il ne sera pas commité), écrivez-y l'une des deux variantes ci-dessous, puis redémarrez `npm run dev`.

```bash
# Claude
ANTHROPIC_API_KEY=sk-ant-...
# REELGRAPH_AI_MODEL=claude-sonnet-5-5      facultatif, c'est la valeur par défaut

# ou n'importe quelle API compatible OpenAI : OpenAI, DeepSeek, Qwen (通义千问), Kimi, un serveur de modèles local…
OPENAI_API_KEY=sk-...
OPENAI_BASE_URL=https://api.deepseek.com/v1
REELGRAPH_AI_MODEL=deepseek-chat
```

On peut aussi utiliser des variables d'environnement du même nom. Si les deux clés sont présentes, Claude est utilisé par défaut ; `REELGRAPH_AI_PROVIDER=openai` choisit l'autre.
La clé n'est utilisée que sur votre ordinateur par `reelgraph dev` et n'est jamais envoyée au navigateur ; le modèle doit prendre en charge l'appel d'outils (function calling).
La démo empaquetée en un seul fichier n'a pas d'assistant IA.

**Utiliser Claude Code ou Codex installé sur la machine, sans clé d'API séparée.** Sous le titre du panneau, « Who edits » permet de choisir : « API », « Claude Code » ou « Codex » sur cette machine.
Avec l'un des deux derniers, `reelgraph dev` lance dans le dossier du projet le `claude` (`claude -p`) ou le `codex` (`codex exec`) déjà installé et connecté sur votre ordinateur,
et lui transmet votre demande et l'état de l'éditeur ; l'utilisation est décomptée sur le compte ou l'abonnement auquel il est connecté, et ReelGraph ne touche ni au compte ni aux jetons.

- Il modifie directement les fichiers ; à la fin, ReelGraph compare les fichiers modifiés et lance la même série de vérifications ; en cas d'échec, le problème lui est renvoyé dans la même conversation (trois tours au plus), puis l'éditeur se recharge.
  Annuler, arrêter et poursuivre la conversation fonctionnent comme avec l'API.
- Claude Code n'est autorisé qu'à lire et écrire des fichiers et à lancer `npx reelgraph check`, et il lui est interdit de modifier `canvas.json`, `package.json`, etc. ;
  Codex tourne dans le bac à sable `workspace-write` (écriture uniquement dans le dossier du projet, sans réseau). Si ces fichiers étaient malgré tout modifiés, ils sont restaurés à la fin ; vos ajustements manuels dans l'éditeur ne sont pas affectés.
- Sans clé d'API configurée, le panneau utilise par défaut le programme trouvé ; le choix est enregistré dans `.reelgraph/ai.json` du projet.
- Le droit d'utiliser un abonnement pour ce type d'appel dépend des conditions en vigueur de chaque fournisseur (Anthropic comme OpenAI ont modifié la facturation des usages non interactifs) ; vérifiez-les à nouveau avant de distribuer à d'autres.

**Assistants de programmation IA externes** (Claude Code, Codex, Cursor, etc. utilisés directement dans un terminal) :

1. Demandez à l'IA de générer ou modifier `video.tsx` et `components/` selon les conventions de [`AGENTS.md`](examples/demo/AGENTS.md) du projet.
   AGENTS.md lui demande de lancer `npx reelgraph check` après chaque modification (la même série que la vérification automatique du panneau) et de corriger jusqu'à ce que cela passe.
2. Après l'enregistrement, l'éditeur se recharge automatiquement. Ajustez directement sur le canevas ce qui ne vous convient pas.
3. Ensuite, demandez à l'IA de changer le contenu, d'ajouter des scènes ou de remplacer des composants : tant que les id ne changent pas, vos ajustements sont conservés tels quels.

`AGENTS.md` énonce les règles que l'IA doit respecter : id stables, ne pas modifier `canvas.json`, l'image ne dépend que du numéro d'image. L'assistant IA de l'éditeur suit les mêmes règles.

## Pourquoi une couche de rendu propre plutôt que de s'appuyer directement sur Remotion

- **Remotion** : mature, également basé sur React, mais sous licence source-available et non open source ; selon sa
  [licence](https://www.remotion.dev/docs/license), il est gratuit pour les particuliers et les entreprises de 3 personnes au plus, les organisations plus grandes devant acheter une licence d'entreprise.
  En faire une dépendance obligatoire d'un produit open source reporterait cette condition sur tous ses utilisateurs.
- **Motion Canvas / Revideo** (MIT) : les animations sont décrites séquentiellement par des fonctions génératrices et dessinées sur un Canvas ;
  il est difficile de faire correspondre « un élément déplacé sur le canevas » à un champ précis.
- **HyperFrames** (Apache-2.0) : HTML + attributs de données pour décrire le temps ; une approche proche, et une cible d'export qui vaut la peine.

L'édition WYSIWYG exige que « l'image soit une fonction pure du numéro d'image et des propriétés », ce que des composants React déclaratifs satisfont précisément. D'où un runtime maison très léger
(`packages/reelgraph/src/core`) : dessin avec React dans le navigateur ; à l'export, capture image par image avec Chrome headless, assemblage et mixage avec FFmpeg,
sur le même principe que les frameworks ci-dessus. Le modèle de données est séparé de la couche de rendu ; des adaptateurs d'export vers Remotion / HyperFrames pourront être ajoutés plus tard.

Toutes les dépendances sont sous licences permissives : React, React Flow, Zustand, Vite (MIT), puppeteer-core (Apache-2.0).

## Contribuer

Ce dépôt est un monorepo géré avec les npm workspaces :

```
packages/reelgraph/          éditeur et runtime, c'est-à-dire le paquet npm reelgraph
  bin/reelgraph.mjs            ligne de commande : dev / render / still / bake / build
  src/core/                    runtime : types de données, logique de fusion, fonctions d'animation, dessin de l'image (ce que le code utilisateur obtient avec import 'reelgraph')
  src/editor/                  éditeur : canevas Flow, édition de la scène, timeline, panneau des propriétés
  src/render/                  page utilisée pour l'export
  scripts/                     configuration Vite, export, consolidation, interface de lecture/écriture locale du serveur de développement
  tests/                       tests unitaires ; tests/visual/ contient les tests de régression visuelle et les images de référence
  e2e/                         tests navigateur de l'éditeur (Playwright)
packages/create-reelgraph/   script de création de projet et modèle pour npm create reelgraph
examples/demo/               vidéo d'exemple, aussi le projet ouvert pendant le développement
examples/showcase/           démonstration complète : une expérience dose-réponse → figure d'article + vidéo explicative (étapes dans son README)
examples/tour/               vidéo de présentation des fonctions, elle-même réalisée avec ReelGraph (découpage dans son README)
```

```bash
npm install          # à la racine du dépôt, installe tous les paquets en une fois
npm run dev          # ouvre examples/demo dans l'éditeur
npm test             # tests unitaires
npm run typecheck    # vérification des types de tous les paquets
npm run test:visual  # régression visuelle : rend les images clés de l'exemple et les compare pixel par pixel aux références
npm run test:e2e     # tests navigateur : manipule réellement l'éditeur dans Chrome
npm run render       # exporte la vidéo d'exemple
npm run build:demo   # empaquette la démo de l'exemple en un seul fichier
```

Le **test de régression visuelle** prend une image au milieu de chaque scène et au point médian de chaque transition, 11 images en tout, et les compare aux références de `packages/reelgraph/tests/visual/golden/`.
La comparaison fait la moyenne par blocs de 4×4 pixels ; au-delà de 0.5 % de blocs différents, le test échoue et écrit l'image réelle, la référence et l'image des différences dans `test-results/visual/`.
Pour un changement d'image voulu, regardez d'abord la nouvelle image, puis lancez `npm run test:visual -- --update` pour mettre à jour les références, et commitez-les avec la modification.
Les références sont générées sous Linux ; sur des machines Linux avec la même version de Chrome, le résultat est identique au pixel près. Sur Mac, Windows ou une autre version de Chrome, les bords du texte diffèrent légèrement, ce que la moyenne par blocs compense en grande partie. Un titre décalé de 3 pixels (environ 1.1 % des blocs) ou une opacité de transition erronée (environ 4.9 %) font échouer le test.

Les **tests navigateur** pilotent avec Playwright le Google Chrome installé sur la machine, et couvrent les liens et transitions du canevas Flow,
le déplacement, le redimensionnement et les images clés sur la scène, la sélection multiple, l'alignement, les groupes et le verrouillage, le déplacement des sous-titres et l'import SRT, la consolidation dans le code, le maintien de l'éditeur au même endroit après une modification du code,
ainsi que l'assistant IA (`e2e/mock-model.mjs` simule une API de modèle compatible OpenAI, sans vraie clé).
Les tests opèrent sur une copie temporaire du projet d'exemple et ne modifient pas `examples/demo`.

À chaque push sur `main` et pour chaque Pull Request, GitHub Actions lance la vérification des types, les tests unitaires et l'empaquetage,
exporte entièrement la vidéo d'exemple et vérifie le résultat (le MP4 et le SRT sont téléchargeables depuis la page de cette exécution), lance la régression visuelle et les tests navigateur
(en cas d'échec, les images des différences et le rapport Playwright sont aussi téléchargeables),
puis empaquette les deux paquets et crée un projet hors du dépôt, pour s'assurer que ce que reçoivent les utilisateurs s'installe, se vérifie et s'exporte.

Publier une nouvelle version : passez d'abord le `version` des deux paquets au même nouveau numéro et commitez, puis poussez une étiquette du même nom,
par exemple `git tag v0.5.1 && git push origin v0.5.1`. `.github/workflows/release.yml` lance les vérifications et publie les deux paquets sur npm
(via la publication de confiance de npm : aucun jeton n'est stocké ; chaque paquet déclare ce dépôt et `release.yml` comme éditeur de confiance sur npmjs.com, autorisé seulement à préparer les versions). Chaque version préparée est publiée quand un mainteneur l'approuve avec l'authentification à deux facteurs dans Staged Packages sur npmjs.com.

## Limites actuelles

La version actuelle reste volontairement petite et complète ; ce qui suit n'est pas encore implémenté :

- Lecture en boucle et changement de vitesse des vidéos et de l'audio ; pas de formes d'onde ni de bande de vignettes dans la timeline.
- Pas de reconnaissance vocale ni de surlignage mot à mot pour les sous-titres : il faut les écrire ou les importer.
- Pas de contrôle automatique du volume sonore au mixage : plusieurs sons superposés peuvent saturer, il faut baisser le volume soi-même.
- Les images clés n'offrent que des mouvements rectilignes et des accélérations prédéfinies : pas de trajectoires courbes ni de courbes de Bézier personnalisées ; les styles du texte comme la taille ou la couleur ne s'animent pas par images clés.
- Seules les transitions intégrées sont disponibles, non personnalisables en code ; pas de fondu au début ni à la fin de la vidéo.
- Pas de repères personnalisés ; un groupe ne se redimensionne que proportionnellement, sans étirement dans une seule direction.
- La consolidation ne reconnaît que la structure écrite directement dans `defineVideo({...})` ; les scènes et calques générés par une boucle ou une fonction ne peuvent pas y être écrits et restent dans la couche canevas.
- L'export ne se fait que sur la machine locale, sans rendu dans le cloud ni distribué. Les caractères absents des polices intégrées, comme les émojis, utilisent toujours les polices du système.
- L'assistant IA ne voit pas l'image (il ne lit pas de captures d'écran) et ne peut pas ajouter de fichiers de médias comme des images ou des vidéos : il ne peut utiliser que ceux déjà présents dans le projet.
- Diagrammes : les formules composées par TeX (`\frac`, `\mathcal`, etc.) sont des contours dans le PDF et ne peuvent pas être copiées ; les formules simples composées dans la police du texte sont du texte.
  Le graphe des paramètres (graphe de nœuds des dépendances) n'est pas encore fait ; les vérifications `holds` ne sont évaluées qu'aux instants échantillonnés (les vérifications géométriques recherchent finement la marge minimale).
- Figures de vue d'ensemble de méthode : pas de losange de décision ni de trapèze combiné « en deux moitiés haut et bas » ; les connexions résiduelles latérales des blocs empilés verticalement doivent être écrites à la main en lignes brisées ; les petites images de l'auteur ne peuvent être placées qu'en très petit
  avec l'exigence de 300 ppi. Les figures de vue d'ensemble générées à partir d'une description textuelle sont encore souvent reconnues en test à l'aveugle (raisons les plus fréquentes : mise en page trop régulière, trop de texte explicatif),
  et l'auteur doit encore les ajuster à sa manière.

## Licence

[MIT](LICENSE). Les contenus tiers fournis ou en dépendance (polices, données cartographiques, icônes, etc.) et leurs licences sont décrits dans [THIRD_PARTY.md](THIRD_PARTY.md).
