# ReelGraph

[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md) | [Français](README.fr.md) | **Deutsch**

[![CI](https://github.com/tianyu487/reelgraph/actions/workflows/ci.yml/badge.svg)](https://github.com/tianyu487/reelgraph/actions/workflows/ci.yml)

**Videos in Code schreiben, auf der Canvas anpassen – keine Seite überschreibt die andere.**

ReelGraph ist ein quelloffener Code-to-Video-Editor: Bildkomponenten und Zeitleiste stehen weiterhin im Code (von Ihnen oder einer KI geschrieben),
zusätzlich gibt es eine Canvas, auf der Sie Text, Bilder, Videos, Audio, Untertitel und Komponentenknoten frei anordnen können. Eine Position verschieben, einen Satz umformulieren, eine Dauer anpassen –
dafür müssen Sie keinen Prompt neu schreiben, und nichts davon geht verloren, wenn der Code das nächste Mal neu generiert wird.

> Aktuelle Version 0.8: Videobearbeitung und Abbildungen für Publikationen sind beide nutzbar. Änderungen siehe [CHANGELOG.md](CHANGELOG.md) (auf Chinesisch), noch nicht Umgesetztes unter „Aktuelle Einschränkungen“ am Ende.

![Flow-Canvas](docs/flow.png)

## Welches Problem es löst

Beim programmatischen Rendering (Remotion, Motion Canvas und Ähnliche) bestimmt der Code das Bild exakt – gut geeignet für KI-Generierung. Will man aber den Titel um
40 Pixel nach rechts schieben, muss man den Code ändern oder den Prompt anpassen und neu generieren lassen – und eine Neugenerierung ändert oft auch andere Stellen mit.

Knoten-Canvas-Werkzeuge (wie LibTV) lassen Sie Abläufe selbst zusammenbauen und spontan anpassen, doch darunter erzeugt eine KI das Bild, und das Ergebnis ist nie ganz kontrollierbar.

ReelGraph verbindet beides: **Das Rendering bleibt programmatisch und Frame für Frame deterministisch; Anpassungen erfolgen von Hand und WYSIWYG.**

## Kernkonzept: Code-Ebene + Canvas-Ebene

```
video.tsx          ─┐  Code-Ebene: Komponenten, Assets, Szenen, Zeitleiste. Kann jederzeit komplett neu geschrieben werden
components/        ─┘
                              ╲
                               Zusammenführen (nach Element-ID, Feld für Feld)  ──▶  Vorschau / MP4-Export
                              ╱
canvas.json        ───  Canvas-Ebene: enthält nur die Felder, die Sie von Hand geändert haben
```

Die Canvas-Ebene ist ein [JSON Merge Patch](https://www.rfc-editor.org/rfc/rfc7396) auf die Code-Ebene.
Ziehen Sie den Titel an eine neue Position, kommen in `canvas.json` nur diese Zeilen hinzu:

```json
{ "scenes": { "intro": { "layers": { "title": { "x": 180, "y": 260 } } } } }
```

Daraus ergeben sich einige vorhersehbare Regeln:

| Situation | Ergebnis |
| --- | --- |
| Der Code wurde neu geschrieben, ein Feld haben Sie von Hand geändert, der Wert im Code ist gleich geblieben | Ihr Wert bleibt erhalten |
| Der Code ändert einen Wert, den Sie von Hand angepasst haben (z. B. ändert die KI die Amplitude von 3 cm auf 4 cm, Sie hatten 2,5 cm eingestellt) | Der Editor fragt „Which one should stay?“; bis Sie wählen, bleibt Ihr Wert im Bild |
| Der Code wurde neu geschrieben, ein Feld haben Sie nicht angefasst | Es folgt dem neuen Code |
| Sie haben auf der Canvas Knoten, Ebenen oder Szenen hinzugefügt | Sie liegen vollständig in der Canvas-Ebene und bleiben vom Neuschreiben des Codes unberührt |
| Der Code entfernt ein Element, das Sie angepasst haben | Diese Anpassungen werden „zurückgestellt“ und Ihnen angezeigt; sie wirken sich nicht auf das Video aus und kehren automatisch zurück, wenn das Element mit derselben ID wiederkommt |
| Sie möchten eine Anpassung verwerfen | Im Eigenschaftenbereich auf ↺ neben dem Feld klicken oder sie unter „Edits“ einzeln zurücksetzen |

Damit erkannt werden kann, dass „der Code einen von Ihnen angepassten Wert geändert hat“, speichert `canvas.json` zu jeder manuellen Anpassung auch den damaligen Wert im Code (`$codeAtEdit`).
Das ist nur eine Notiz und beeinflusst das Bild nicht.

Die einzige Vereinbarung lautet also: **Die IDs der Elemente im Code bleiben stabil.**

## Schnellstart

Benötigt wird Node.js 20.19+ oder 22.12+. Für den MP4-Export müssen außerdem Chrome (oder Chromium / Edge) und FFmpeg lokal installiert sein.

Ein neues Videoprojekt anlegen:

```bash
npm create reelgraph@latest my-video
cd my-video
npm install
npm run dev        # öffnet den Editor, standardmäßig unter http://localhost:5173
```

> Beide Pakete werden ab 0.8.0 auf npm veröffentlicht. Falls sie auf npm noch nicht zu finden sind, starten Sie gemäß „Mitentwickeln“ unten aus dem Quellcode
> oder legen ein Projekt mit den per `npm pack` erzeugten Paketen an (siehe den scaffold-Job in `.github/workflows/ci.yml`).

Im Projektordner liegt nur Ihr eigenes Material:

```
my-video/
  video.tsx       Einstiegspunkt der Code-Ebene
  components/     Code-Komponenten
  assets/         Bilder, Videos, Audio, Untertiteldateien (bei Bedarf anlegen)
  canvas.json     Canvas-Ebene (schreibt der Editor automatisch; sollte versioniert werden)
  AGENTS.md       Projektregeln für KI-Programmierassistenten
  package.json    hängt von reelgraph ab; für ein Editor-Update genügt ein Update dieser Abhängigkeit
```

Verfügbare Befehle im Projekt:

```bash
npm run dev        # öffnet den Editor
npm run render     # exportiert out/video.mp4 und out/video.srt (auch per „Export MP4“ im Editor)
npm run bake       # schreibt manuelle Anpassungen auf der Canvas zurück in video.tsx (siehe „Baking“ unten)
npm run check      # prüft das Projekt: jede Szene lässt sich zeichnen, alle Diagrammprüfungen bestehen (nach KI-Änderungen ausführen)
npm run build      # baut eine Online-Demo als einzelne HTML-Datei (kein lokales Lesen/Schreiben, Anpassungen liegen im Browser)
npm run typecheck
```

Alle sind Kurzformen des Befehls `reelgraph`; Sie können auch direkt `npx reelgraph <Befehl>` ausführen,
mit `--project <Verzeichnis>` einen anderen Projektordner angeben und mit `npx reelgraph --help` alle Optionen anzeigen.
Parameter von `render`: `--out Pfad`, `--scale 2` (doppelte Auflösung), `--crf 18` (Qualität, kleiner ist besser).
Einzelne Frames als Bilder exportieren (Titelbild, Vorschaubild): `npx reelgraph still --frames 0,90,300`; die Bilder landen in `stills/`.
Werden Browser oder FFmpeg nicht gefunden, geben Sie sie über die Umgebungsvariablen `CHROME_PATH` und `FFMPEG_PATH` an.

## Die vier Ansichten des Editors

Sprache der Oberfläche: Die Schaltfläche **EN / 中** oben rechts wechselt zwischen Englisch und Chinesisch; die Wahl wird gespeichert (Standard: Chinesisch). Text in Diagrammen und Videos ist davon nicht betroffen, er erscheint in der Sprache, in der er im Code steht (Standard: Englisch); Prüfergebnisse und Fehlermeldungen gibt es derzeit nur auf Chinesisch.

**Flow** – die Knoten-Canvas. Assets (Text, Bilder, Videos, Audio, Untertitel, Code-Komponenten), Szenen und die Ausgabe sind frei platzierbare Knoten.

- Asset → Szene: Eine Verbindungslinie macht das Asset zu einer Ebene in dieser Szene. Ein Asset kann mit mehreren Szenen verbunden sein; eine Änderung aktualisiert alle.
- Szene → Szene → Ausgabe: legt die Abspielreihenfolge fest. Szenen ohne Verbindung zur Ausgabe sind Entwürfe: Sie bleiben auf der Canvas, werden aber nicht gerendert; durch Umhängen einer Verbindung tauschen Sie sie ins Video ein.
- Audio oder Untertitel → Ausgabe: Musik, Sprecherstimme oder Untertitel über das ganze Video, unabhängig von Szenenwechseln. Mit einer Szene verbunden gehören sie nur zu dieser Szene.
- Klicken Sie auf die Verbindung zwischen zwei Szenen, um einen Übergang festzulegen (Fade, Fade to black, Push, Wipe, Zoom). Die Art des Übergangs steht an der Verbindung.
- Oben rechts an jedem Knoten steht seine Herkunft: `代码` (code), `代码 · 已调整` (code · edited), `画布新增` (added on canvas); im englischen Modus erscheinen die Bezeichnungen in Klammern.

**Stage** – eine Szene WYSIWYG bearbeiten.

- Ziehen zum Verschieben (rastet automatisch an Bildrändern und Mittellinien ein, Alt gedrückt halten schaltet das ab), Anfasser ziehen zum Skalieren, den Punkt oben ziehen zum Drehen (Shift rastet in 15°-Schritten ein).
- Ist eine bildfüllende Hintergrundebene ausgewählt, wird sie zuoberst gezeichnet (damit ihre Anfasser greifbar sind), ein Klick wählt aber weiterhin die Ebene unter dem Mauszeiger, die über ihr liegt; nur Gedrückthalten und Ziehen verschiebt den Hintergrund.
- Mehrfachauswahl: Shift-Klick oder auf einer freien Fläche (auch auf einer bildfüllenden Hintergrundebene) einen Rahmen aufziehen. Ausgewählte Ebenen werden gemeinsam gezogen, feinjustiert, dupliziert und gelöscht.
  An den vier Ecken des Auswahlrahmens lässt sich die ganze Gruppe proportional skalieren (die gegenüberliegende Ecke bleibt fest, Text wird mitskaliert), der Punkt oben dreht alles gemeinsam (Shift rastet in 15°-Schritten ein).
- Ausrichten: links, Mitte, rechts, oben, Mitte, unten. Bei einer ausgewählten Ebene wird am Bild ausgerichtet, bei mehreren aneinander; ab drei Ebenen lassen sie sich horizontal oder vertikal gleichmäßig verteilen.
- Gruppieren: Strg/⌘+G gruppiert, Strg/⌘+Shift+G hebt die Gruppierung auf. Ein Klick auf eine beliebige Ebene der Gruppe wählt die ganze Gruppe; mit gedrückter Alt-Taste wählen Sie eine einzelne.
- Sperren: das Schloss-Symbol in der Zeitleistenzeile oder Strg/⌘+Shift+L. Gesperrte Ebenen lassen sich auf der Bühne weder anklicken noch ziehen noch löschen, und auch ihre Zeiten in der Zeitleiste sind fest; im Eigenschaftenbereich bleiben sie bearbeitbar.
- Zeitleiste unten: Farbbalken ziehen ändert den Startzeitpunkt, die Enden ziehen kürzt die Dauer, ein Klick auf das Lineal setzt den Abspielkopf. Ton liegt ebenfalls in der Zeitleiste, hat auf der Bühne nur keinen Rahmen.
- Keyframes: Setzen Sie im Eigenschaftenbereich einen Keyframe für eine Ebene, bewegen Sie den Abspielkopf an eine andere Stelle und ziehen, skalieren oder drehen Sie die Ebene dann direkt – am aktuellen Frame wird automatisch ein Keyframe gesetzt.
  Die Rauten in der Zeitleiste lassen sich anklicken, um dorthin zu springen, und seitlich ziehen, um ihre Zeit zu ändern; die gestrichelte Linie auf der Bühne ist der Bewegungspfad der Ebene.
- Beim Abspielen folgen Video und Ton dem Abspielkopf; Sie hören den Ton dieser Szene und die durchgehende Musik an dieser Stelle.
- Eigenschaftenbereich rechts: Textinhalt, Schriftgröße und -farbe, Ein- und Ausblendanimationen, Komponentenparameter sowie Startposition, Lautstärke und Ein-/Ausblenden von Video und Audio.
- Tastenkürzel: Leertaste spielt ab, Pfeiltasten justieren fein (Shift ×10), `,` `.` Frame für Frame, Entf löscht, Strg/⌘+D dupliziert, Strg/⌘+A wählt alles (ohne bildfüllende Hintergrundebene), Esc hebt die Auswahl auf, Strg/⌘+Z macht rückgängig.

![Bühnenbearbeitung](docs/stage.png)

![Videoebenen und Musik](docs/media.png)

![Keyframes](docs/keyframes.png)

![Mehrfachauswahl und Ausrichten](docs/multi.png)

**Preview** – spielt das fertige Video von Anfang bis Ende mit Ton ab. Das Bild wird von genau demselben Code gezeichnet wie beim Export.

**Edits** – listet jede manuelle Anpassung auf: den Wert im Code, den Wert auf der Canvas, Zurücksetzen mit einem Klick sowie den Rohtext von `canvas.json`. Hier lassen sich die Anpassungen auch in den Code backen.

![Edits](docs/record.png)

## Videos in Code schreiben

`video.tsx` ist gewöhnliches TypeScript: Sie können Zeiten berechnen, über Daten iterieren und Komponenten importieren:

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

Komponenten sind gewöhnliche React-Komponenten; die einzige Uhr ist `useFrame()`:

```tsx
import { interpolate, easing, useFrame } from 'reelgraph';

export function Bar({ value = 50 }: { value?: number }) {
  const { frame } = useFrame(); // zählt ab dem Frame, in dem die Ebene erscheint
  const t = interpolate(frame, [0, 24], [0, 1], easing.outCubic);
  return <div style={{ width: `${value * t}%`, height: 40, background: '#3dd6c4' }} />;
}
```

**Eine feste Regel: Das Bild jedes Frames darf nur von der Frame-Nummer abhängen.** Verwenden Sie kein `setTimeout`, keine CSS-Animationen/-Transitions, kein `Date.now()`,
kein `Math.random()`. Der Export macht Frame für Frame Screenshots, keine Echtzeit-Bildschirmaufnahme; nur wenn diese Regel eingehalten wird, stimmen Vorschau und fertiges Video Frame für Frame überein.

Das Datenmodell kennt insgesamt fünf Begriffe:

- **Asset (asset)**: der Inhalt selbst. Sechs Arten: `text`, `image`, `video`, `audio`, `captions`, `component`.
- **Ebene (layer)**: eine Platzierung eines Assets in einer Szene: Position, Größe, Drehung, Erscheinungszeit, Animation, Stil. Audioebenen haben nur eine Zeit, keine Position.
- **Szene (scene)**: ein Abschnitt mit Dauer, der mehrere Ebenen enthält.
- **Sequenz (sequence)**: die Abspielreihenfolge der Szenen.
- **Spur über das ganze Video (track)**: Ton oder Untertitel über das gesamte Video; die Zeit bezieht sich auf das ganze Video.

### Schriften

ReelGraph bringt zwei Schriftfamilien mit, sodass der Export nicht davon abhängt, was auf dem Rechner installiert ist:

- `fonts.sans`: Noto Sans SC (Source Han Sans), Chinesisch und Latein, Strichstärken 100–900. Text ohne angegebene Schrift verwendet sie standardmäßig.
- `fonts.mono`: JetBrains Mono, gut für Zahlen und Code; chinesische Zeichen darin fallen auf Noto Sans SC zurück.

```tsx
import { fonts } from 'reelgraph';
layer('price', { /* … */ style: { fontFamily: fonts.mono } });
// in einer Komponente: <div style={{ font: `700 28px ${fonts.mono}` }}>
```

Vor dem Export jedes Frames wird gewartet, bis die Schriftdateien geladen sind, die der Text dieses Frames braucht. Wiederholte Exporte auf derselben Maschine sind pixelgenau identisch.
Unter Linux legt der Export-Browser die Textglättung fest (Graustufen-Antialiasing, kein Hinting), unabhängig von den Systemeinstellungen,
daher liefert dieselbe Chrome-Version auf verschiedenen Linux-Rechnern pixelgenau gleiche Exporte. Chrome unter Mac und Windows nutzt jeweils die eigene Textrasterung:
Glyphen, Satz und Zeilenumbrüche sind gleich, das Antialiasing an den Textkanten kann sich geringfügig unterscheiden.
Wenn Sie für Text eine Schrift angeben, die nur auf Ihrem Rechner installiert ist, kann er auf einem anderen Rechner anders aussehen; verwenden Sie daher bevorzugt `fonts.*`.
Beide Schriftfamilien stehen unter der SIL Open Font License.

### Untertitel

```tsx
import { captions, track } from 'reelgraph';
import srt from './assets/talk.srt?raw';      // .srt- / .vtt-Dateien lassen sich auch direkt einlesen

assets: {
  subs: captions([
    { start: 0.4, end: 2.8, text: '第一句' },    // Zeiteinheit sind Sekunden
    { start: 3.4, end: 6.2, text: '第二句' },
  ]),
  talk: captions(srt),
},
tracks: {
  // Untertitel über das ganze Video. x y w h ist der Anzeigebereich (standardmäßig unten im Bild), style ist der Textstil
  subs: track('subs', { style: { fontSize: 28 } }),
},
```

- Untertitel können eine Spur über das ganze Video sein (mit „Output“ verbunden) oder eine Ebene in einer Szene (sie folgt der Szene, lässt sich ziehen und mit Keyframes versehen).
- Im Editor lassen sich Zeit und Text jeder Zeile einzeln ändern, Zeilen am Abspielkopf hinzufügen und SRT / VTT importieren; den Anzeigebereich der Untertitel über das ganze Video können Sie direkt auf der Bühne ziehen.
- In der Zeitleiste ist jede Untertitelzeile ein Farbblock: Ziehen verschiebt ihn als Ganzes, Ziehen an den Enden ändert Start- oder Endzeit (rastet an Frames ein), ein Klick setzt den Abspielkopf auf diese Zeile.
- Beim Export werden die Untertitel ins Bild eingebrannt, und zusätzlich wird neben dem Video eine gleichnamige `.srt` geschrieben (Zeiten bereits auf die Zeitleiste des fertigen Videos umgerechnet), für Player oder Plattformen.
- Von Hand geänderte Zeilen werden anhand ihrer „Startzeit“ einzeln beibehalten: Generiert die KI die Untertitel neu, bleiben die Zeilen, die Sie geändert haben, in Ihrer Fassung.

![Untertitel](docs/subtitles.png)

### Keyframes und Übergänge

```tsx
scenes: {
  intro: scene({ duration: sec(3), layers: {
    logo: layer('logo', {
      x: 96, y: 250, w: 224, h: 88,
      // Schlüssel sind Frame-Nummern, gezählt ab dem Frame, in dem die Ebene erscheint; nur die sich ändernden Eigenschaften angeben
      keyframes: {
        0: { x: 96, scale: 1 },
        [sec(1)]: { x: 400, scale: 1.3, ease: 'outBack' },   // ease: wie dieser Keyframe erreicht wird
        [sec(2)]: { opacity: 0.2 },
      },
    }),
  } }),
  next: scene({
    duration: sec(4),
    transition: { type: 'fade', duration: sec(0.5) },   // wie diese Szene die vorige ablöst
    layers: { /* … */ },
  }),
},
```

- Keyframe-fähige Eigenschaften: `x` `y` `w` `h` `rotation` `opacity` `scale`. Jede Eigenschaft ändert sich nur zwischen den Keyframes, die sie erwähnen;
  Eigenschaften, die in keinem Keyframe vorkommen, behalten den eigenen Wert der Ebene.
- Easing `ease`: `inOutCubic` (Standard), `outCubic`, `inCubic`, `linear`, `outBack`, `hold` (springt erst am Keyframe) u. a.
- Übergangsarten: `fade` `fadeBlack` `slideLeft` `slideRight` `slideUp` `slideDown` `wipe` `zoom`.
- **Während eines Übergangs laufen beide Szenen gleichzeitig**, daher wird das Video um die Dauer des Übergangs kürzer; der Ton in den Szenen rückt mit der Szene nach vorn.
  Die Überlappung beträgt höchstens die Hälfte der kürzeren der beiden Szenen. Ein Übergang an der ersten Szene hat keine Wirkung.
- Keyframes werden mit der Frame-Nummer als Schlüssel gespeichert, daher bleiben manuelle Anpassungen pro Keyframe und pro Eigenschaft erhalten: Haben Sie die Position bei 1 Sekunde gezogen
  und der Code ändert danach dort die Skalierung, wirkt beides.

### Video und Audio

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
      // Ein Video ist eine Ebene auf der Bühne; die Einheit von media sind Sekunden
      clip: layer('clip', { x: 96, y: 120, w: 1088, h: 480, media: { from: 2, volume: 0.3 } }),
      // Ton, der nur in dieser Szene erklingt
      voice: audioLayer('voice', { start: sec(0.5), fadeOut: 0.3 }),
    },
  }),
},
// Ton über das ganze Video
tracks: {
  music: track('music', { volume: 0.5, fadeIn: 1.5, fadeOut: 2 }),
},
```

In der Vorschau werden Video und Ton vom Abspielkopf gesteuert: Beim Abspielen laufen sie frei und werden bei Abweichung zurückgeholt; beim Pausieren und Ziehen stehen sie exakt auf dem richtigen Frame.
Beim Export wird das Bild Frame für Frame per Seek positioniert und dann aufgenommen; der Ton läuft nicht über den Browser, sondern wird von FFmpeg nach demselben Zeitplan geschnitten, ein- und ausgeblendet, gemischt und ins MP4 gepackt.

Welche Formate funktionieren, hängt davon ab, was der Export-Browser dekodieren kann: MP4 (H.264/AAC) und WebM gehen in Chrome beide;
Chromium ohne patentierte Codecs kann nur WebM. Schreiben Sie in Ihren eigenen Komponenten nicht direkt `<video>` / `<audio>`:
Diese laufen nicht synchron mit der Zeitleiste, und ihr Ton gelangt nicht ins fertige Video.

### Automatisches Voice-over aus Untertiteln

`npx reelgraph voiceover` übergibt jede Untertitelzeile des Videos an einen Sprachsynthesedienst, erzeugt daraus ein MP3 und setzt es an den Startzeitpunkt dieser Zeile.
Unterstützt werden Alibaba Cloud Model Studio (Bailian; CosyVoice / Qwen-Audio-TTS) und OpenAI (`gpt-4o-mini-tts`); die Einstellungen kommen in die `.env.local` des Projekts (steht bereits in `.gitignore`):

```bash
# Alibaba Cloud Model Studio: Adresse des Workspace; jede Form, die die Konsole anzeigt, funktioniert (auch mit /compatible-mode/v1)
DASHSCOPE_API_KEY=sk-...
DASHSCOPE_BASE_URL=https://<WorkspaceId>.cn-beijing.maas.aliyuncs.com
# oder OpenAI: OPENAI_API_KEY=sk-...
REELGRAPH_TTS_VOICE=longanyang          # optional: Stimme (Standard longanyang / coral)
REELGRAPH_TTS_MODEL=cosyvoice-v3-flash  # optional: Modell
REELGRAPH_TTS_RATE=1.0                  # optional: Sprechtempo
REELGRAPH_TTS_INSTRUCTION=平稳清晰的讲解语气   # optional: Tonfall (hier: „ruhiger, klarer Erklärton“)
```

```bash
npx reelgraph voiceover --dry-run   # listet die zu synthetisierenden Zeilen und ihre Zeichenzahl auf, ohne den Dienst aufzurufen
npx reelgraph voiceover             # erzeugt das Voice-over unter voiceover/
```

Dann in `video.tsx` einbinden:

```tsx
import { voiceAssets, voiceTracks } from './voiceover/voiceover';
assets: { ...voiceAssets, /* … */ },
tracks: { ...voiceTracks, /* … */ },
```

- In `voiceover/script.json` hat jede Zeile ein `say`: den tatsächlich gesprochenen Text, standardmäßig gleich dem Untertitel. Schreiben Sie Zahlen und Symbole in ihrer Aussprache aus („0.355(11)“ → „null Komma drei fünf fünf, Unsicherheit null Komma null eins eins“) und führen Sie den Befehl erneut aus – nur geänderte Zeilen werden neu synthetisiert.
- Bereits synthetisierte Zeilen werden nach Text und Stimmeinstellungen in `voiceover/clips/` zwischengespeichert, damit nichts doppelt bezahlt wird.
- Ist das Voice-over einer Zeile länger als der Abstand bis zur nächsten Untertitelzeile, nennt der Befehl die Zeile und die Überlänge und endet mit Exit-Code 1: Bild verlängern, Untertitel nach hinten schieben oder `say` kürzen.
- Nach Änderungen an Untertiteln oder Szenendauern meldet `npx reelgraph check`, dass das Voice-over nicht mehr passt; `voiceover` einfach erneut ausführen.
- Das Voice-over ist synthetische Sprache; bei einer Veröffentlichung empfiehlt sich ein Hinweis im Abspann oder in der Beschreibung.

## Parametrische Diagramme (Abbildungen für Publikationen)

`reelgraph/diagram` beschreibt wissenschaftliche Schemata mit Daten: Physikalische Größen tragen Einheiten, geometrische Beziehungen werden aus Ausdrücken berechnet, und aus derselben Beschreibung lassen sich sowohl
SVG / PDF / PNG für die Einreichung exportieren als auch ein Asset für ein Video machen, das sich mit der Zeit `t` bewegt. Text in Diagrammen und Videos ist standardmäßig Englisch (die Sprache der Fachzeitschriften); bei Bedarf wechseln Sie zu Chinesisch oder einer anderen Sprache. Den vollständigen Weg von den Daten über die Abbildung bis zum Erklärvideo zeigt `examples/showcase` (ein Dosis-Wirkungs-Experiment, mit Vorführschritten); ein Einführungsvideo zu allen Funktionen ist `examples/tour` (das Video selbst ist mit ReelGraph gemacht). Vollständige Beispiele stehen in `examples/figures` (Federschwinger, gedämpfte Schwingungskurve + CSV-Datenpunkte, Kräfte an der schiefen Ebene, schiefe Schiene mit Lichtschranken, Pendel mit großem Ausschlag (Differentialgleichung), Anpassung einer gedämpften Schwingung, dazu Datendiagramme: Bode-Diagramm, Histogramm, Abklingen mit Konfidenzband, Heatmap und Äquipotentiallinien des Potentials eines elektrischen Dipols sowie eine Abbildung mit vier Panels).

```ts
import { attached, diagram, frame, ground, param, rect, spring } from 'reelgraph/diagram';

export const oscillator = diagram({
  label: '弹簧振子',
  size: { width: 120, height: 60, unit: 'mm' },          // Größe der fertigen Abbildung
  alt: '水平弹簧振子……',                                 // Beschreibung für Barrierefreiheit, wird in SVG/PDF geschrieben
  params: {
    k: param(20, 'N/m', { min: 1, max: 100, label: '劲度系数' }),
    m: param(0.5, 'kg'),
    A: param(3, 'cm', { show: 'cm' }),
  },
  derived: { omega: 'sqrt(k / m)', T: { expr: '2 * pi / omega', unit: 's' }, x: 'A * cos(omega * t)' },
  frames: { lab: frame({ origin: [12, 33], scale: '1 cm = 7 mm', yUp: true }) }, // physikalische Koordinaten → mm auf der Seite
  objects: {
    floor: ground({ frame: 'lab', from: [0, 0], to: ['14 cm', 0] }),
    block: rect({ frame: 'lab', center: ['6 cm + x', '1 cm'], size: ['2 cm', '2 cm'] }),
    spring: spring({ frame: 'lab', from: [0, '1 cm'], to: 'block.left', coils: 9, diameter: '0.8 cm' }),
  },
  checks: [attached('spring.end', 'block.left')],
});
```

Präzisionsregeln (Details im Designdokument):

- **Dimensionen werden beim Kompilieren geprüft**: In `'6 cm + x'` muss `x` eine Länge sein; eine nackte Zahl (außer 0) an einer Stelle, die eine Länge verlangt, ergibt einen Fehler, der Objekt und Feld nennt.
  Fehler werden vor dem Zeichnen gesammelt gemeldet; es wird nie eine „ungefähr richtige“ Abbildung gezeichnet.
- **Kurven werden adaptiv abgetastet**, die Abweichung von der wahren Kurve beträgt höchstens 0,01 mm; an Unstetigkeitsstellen und bei Werten außerhalb des Definitionsbereichs wird die Kurve unterbrochen statt durch eine falsche Linie verbunden.
- **CSV-Daten bleiben Punkt für Punkt erhalten**: `csv(text, { columns: { t: 's', x: 'cm' } })` parst streng; jede Zelle, die keine Zahl ist, und jede falsche Spaltenzahl wird mit der Zeilennummer in der Datei gemeldet;
  die Tests rechnen jeden gezeichneten Punkt in die physikalische Größe zurück und vergleichen ihn einzeln mit den Originaldaten.
- **Prüfungen**: `holds('L0 - A > 1 cm')`, `attached`, `inside` (nicht außerhalb des Bildes), `noOverlap` (Beschriftungen überlappen nicht). Sie laufen nicht nur auf dem aktuellen Bild:
  - **Über die ganze Zeitspanne**: Prüfungen, die von `t` abhängen, werden über die gesamte Zeit geprüft, in der das Diagramm zu sehen ist. Neben gleichmäßiger Abtastung wird zwischen je zwei Abtastpunkten der Zeitpunkt mit dem kleinsten Spielraum gesucht,
    sodass auch Fehler gefunden werden, die kürzer als das Abtastintervall sind; der Fehlerzeitpunkt wird auf 1 ms genau angegeben.
  - **Über den ganzen Wertebereich**: Geprüft wird im min–max-Bereich der Parameter, einschließlich des aktuellen Werts, aller Ecken des Bereichs und 64 Zufallskombinationen mit festem Seed,
    sodass das Ergebnis jedes Mal gleich ist. Bei einem Fehler wird die konkrete Parameterkombination genannt, z. B. „弹簧原长 L0 = 4.0 cm、振幅 A = 5.0 cm 时：弹簧被压穿“ (bei Ruhelänge der Feder L0 = 4.0 cm und Amplitude A = 5.0 cm: die Feder wird durchgedrückt).
    Parameter, die in Prüfungen vorkommen, brauchen min–max.
- **Punkte auf Pfaden**: `pointOn('rail', 's')` setzt einen Punkt beim Anteil s der Umrisslänge eines anderen Objekts (Gerade, Polylinie, Rechteck, Kreis, Kreisbogen, Boden, Kurve).
- **Wiederholung**: `repeat({ of: line({...}), count: 'n', step: ['gap', 0] })`. Anzahl und Abstand bleiben Parameter; die Ankerpunkte heißen `name` und `name_k`.
- **Stroboskopbilder**: `snapshots: { at: ['0 s', 'T/4', 'T/2'] }` legt beim statischen Export diese Zeitpunkte in einem Bild übereinander, frühere blasser; unbewegte Objekte werden nur einmal gezeichnet.
- `{T in s:.2f}` im Text fügt einen Zahlenwert ein (gerundet, Minuszeichen als U+2212, schmales Leerzeichen zwischen Zahl und Einheit); `$…$` ist eine TeX-Formel (MathJax).

### Numerische Simulation: Differentialgleichungen und Parameteranpassung

```ts
odes: {
  swing: ode({
    init: { theta: 'theta0', omega: '0 rad/s' },
    rates: { theta: 'omega', omega: '-g / L * sin(theta)' },   // ohne Kleinwinkelnäherung
    to: '4.2 s',
    events: { T: { when: 'omega', direction: 'down' } },       // Zeitpunkt, an dem ω von positiv zu negativ wechselt = Periode
  }),
},
fits: {
  damp: fit({ data: 'run', x: 't', y: 'x', sigma: 'dx', model: 'A * exp(-gamma * t) * cos(omega * t + phi)',
              params: { A: '2 cm', gamma: '0.5 s^-1', omega: '4 rad/s', phi: '0 rad' } }),
},
```

- **Gewöhnliche Differentialgleichungen**: Dormand–Prince 5(4), standardmäßig rtol = 1e-10; Zustandsgrößen werden zu beliebigen Zeitpunkten per dichter Ausgabe interpoliert, Ereigniszeitpunkte per Brent-Nullstellensuche bestimmt.
  Jedes Diagramm mit einer Differentialgleichung erhält automatisch eine zusätzliche Prüfung: Mit einem Zehntel der Toleranz wird erneut gerechnet, und die Abbildung darf sich um höchstens 0,01 mm unterscheiden.
  Schrumpft die Schrittweite unter die Zeitauflösung, ist eine Änderungsrate nicht endlich, liegt t außerhalb des Lösungsintervalls oder tritt ein Ereignis nicht ein, wird ein Fehler mit Ortsangabe gemeldet – es wird keine Näherungsabbildung gezeichnet.
  `plot({ fn: 'theta', var: 't', range })` zeichnet den zeitlichen Verlauf der Lösung.
- **Parameteranpassung**: Levenberg–Marquardt (die gedämpften Gleichungen werden per Householder-QR gelöst, ohne JᵀJ zu bilden); auf den NIST-StRD-Datensätzen niedriger und mittlerer Schwierigkeit
  werden von beiden Startpunkten die zertifizierten Werte erreicht (mindestens 6 signifikante Stellen). Konvergiert die Anpassung nicht oder sind Parameter nicht bestimmbar (die Daten unterscheiden sie nicht), gibt es einen Fehler statt einer täuschend kleinen Unsicherheit.
  Mit einer σ-Spalte werden die Unsicherheiten aus σ berechnet, ohne σ mit dem reduzierten χ² skaliert (dieselben zwei Konventionen wie `absolute_sigma` in SciPy); `{damp:method}` schreibt auf die Abbildung, welche gilt (auf Englisch; für chinesische Abbildungen `{damp:method_zh}`).
  `{gamma in 1/s:u}` ergibt `0.452(7) 1/s` (die Unsicherheit behält nach den Regeln der Particle Data Group 1–2 Stellen).
  `plot({ fit: 'damp' })` zeichnet die angepasste Kurve, `points({ …, residual: 'damp' })` die Residuen, `points({ …, yerr: 'dx' })` Fehlerbalken.
- **Spezielle Funktionen**: `ellipk(m)`, `ellipe(m)` (Parameter m = k²), `besselj0`, `besselj1`, `fresnelc`, `fresnels`,
  verglichen mit 50-stelligen Referenzwerten aus mpmath: relativer Fehler ≤ 1e-12 (bei den Bessel-Funktionen nahe den Nullstellen absoluter Fehler ≤ 1e-15).

### Datendiagramme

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

- **Datenkoordinatensysteme**: `frame({ box, x: { range, log? }, y: { range, log? } })`; die Daten werden in die box gezeichnet. Ein weiteres Koordinatensystem auf derselben box
  mit `side: 'right'` in `axes` ergibt eine zweite y-Achse rechts. Positionen auf logarithmischen Achsen weichen um höchstens 1e-9 mm von einer unabhängigen log10-Rechnung ab (von den Tests geprüft);
  Hauptteilstriche liegen bei ganzzahligen Zehnerpotenzen, Nebenteilstriche beim 2…9-Fachen; bei weniger als einer Größenordnung beim 1-, 2- und 5-Fachen.
- **Keine stillschweigend abgeschnittenen Daten**: Datenpunkte, Fehlerbänder oder Balken außerhalb des Koordinatenbereichs oder ≤ 0 auf einer logarithmischen Achse ergeben einen Fehler, der Objekt und Zeile nennt;
  nur Funktionskurven (`plot`, Fehlerbänder aus Funktionen, Höhenlinien) werden am Rahmen abgeschnitten.
- **Legenden**: `legend({ at, entries: [{ of, text }] })`; jeder Eintrag muss zu einem gezeichneten Objekt gehören, und Farbe, Linienstärke, Strichelung und Marker des Musters stimmen mit dem Objekt überein.
- **Fehlerbänder** `band` (Datenspalten lo/hi oder zwei Funktionen), **Balkendiagramme** `bars` (optional mit Fehlerbalken), **Histogramme** `histogram`
  (Klassen `[a, b)`, die letzte Klasse schließt den rechten Rand ein; Werte außerhalb der Klassen ergeben einen Fehler mit ihrer Anzahl; bei `density: true` ist die Gesamtfläche 1; die Häufigkeiten werden in den Tests Klasse für Klasse geprüft).
- **Heatmaps** `heatmap` (Funktion oder Daten auf regelmäßigem Gitter) + **Farbskala** `colorbar` + **Höhenlinien** `contour`: Die Farbe jeder Zelle ist genau der Eintrag der Farbtabelle für den Wert in ihrer Mitte
  (die Farbtabellen viridis, cividis, magma, coolwarm, gray stammen aus matplotlib); Werte außerhalb von `range` ergeben einen Fehler mit dem tatsächlichen Minimum und Maximum,
  sodass die Farbskala sicher alle Werte der Abbildung abdeckt; Höhenlinien werden per Marching Squares gefunden, dann entlang des Gradienten auf die Isolinie projiziert und verdichtet, bis sie höchstens 0,01 mm von der wahren Kurve abweichen.

- **Mehrteilige Abbildungen**: `panels({ box, rows, cols, gap })` berechnet die Rahmen aller Panels auf einmal; linke und rechte Kanten einer Spalte und obere und untere Kanten einer Zeile sind exakt bündig;
  `x: { same: 'a' }` lässt ein Panel die Achse eines anderen mitbenutzen (Bereich, Logarithmus, Achsenbruch identisch); innere Panels entfernen mit `labels: false` doppelte Teilstrichzahlen;
  `panelLabels` schreibt a, b, c spaltenweise linksbündig und zeilenweise auf gleicher Grundlinie (standardmäßig 8 pt fett, Kleinbuchstaben, gemäß den Vorgaben von Nature; die Zeitschriften-Presets prüfen das).
- **Konfidenzband einer Anpassung**: `band({ fit: 'damp', level: 0.95 })`, Breite k·√(gᵀCg) (g ist die Ableitung des Modells nach den Parametern, C die Kovarianz);
  ohne σ ist k das Quantil der t-Verteilung mit ν Freiheitsgraden, mit σ das Quantil der Normalverteilung; man kann auch direkt `sigma: 1` angeben.
  Die Quantile der t- und der Normalverteilung sind selbst implementiert und weichen höchstens 1e-12 von 50-stelligen mpmath-Referenzwerten ab; das Konfidenzband einer Geradenanpassung wird Punkt für Punkt mit der geschlossenen Lösung verglichen.
- **Boxplots**: Quartile per linearer Interpolation (wie die Standards von numpy und R), Whisker nach Tukey mit dem 1,5-fachen Interquartilsabstand, alles Übrige als Ausreißer;
  die Gruppen kommen aus einer Textspalte, jede Gruppe muss aufgeführt sein, sonst gibt es einen Fehler – Daten fallen nicht stillschweigend weg. Die Achse `categories` schreibt die Gruppennamen bei 1, 2, ….
- **Achsenbrüche**: `y: { range: [0, 100], breaks: [[15, 80]] }`; alle Abschnitte haben denselben Maßstab, beiderseits der Lücke werden Schrägstriche gezeichnet;
  Daten in der Lücke ergeben einen Fehler, Balken und Verbindungslinien über die Lücke werden auf beiden Seiten exakt abgeschnitten.

Export:

```bash
npx reelgraph figure                      # exportiert alle Diagramme des Projekts: figures/<id>.svg und .pdf
npx reelgraph figure oscillator --format svg,pdf,png --dpi 600 --strict
```

- **SVG**: Text und Formeln werden in Umrisse umgewandelt und sehen auf jedem Rechner gleich aus.
- **PDF**: rein vektoriell; Fließtext **bleibt Text** (die mitgelieferten Schriften werden als TrueType-Teilmengen eingebettet, kopier- und durchsuchbar; Zeitschriften wie Nature verlangen, Text nicht in Umrisse umzuwandeln),
  Formeln sind Umrisse. Die Seite hat exakt die Größe der Abbildung.
- **PNG**: Ausgabe gemäß `--dpi`, die Auflösung wird in die Datei geschrieben; Pixelmaße = Millimeter ÷ 25,4 × dpi.
- Mit Zeitschriften-Presets wie `preset: 'nature-single'` werden beim Export Breite, maximale Höhe, Schriftgrößen, Anzahl der Schriftgrößen, Linienstärken und Panelbuchstaben geprüft. Vorhanden sind
  Nature (89 / 120–136 / 183 mm; Panelbuchstaben 8 pt fett, klein), Science (nach den Grafikrichtlinien 2025: 90 / 183 mm, Text 6–9 pt, höchstens 3 Schriftgrößen,
  Panelbuchstaben 10 pt fett, groß; das alte Dreispaltenformat 57 / 121 / 184 mm ist `science-legacy-1/2/3`), Cell (85 / 114 / 174 mm, Text 6–8 pt,
  Linienstärke 0,5–1,5 pt, Panelbuchstaben groß), Elsevier (90 / 140 / 190 mm), IEEE (88,9 / 182 mm); Werte und Quellen stehen in `src/core/diagram/presets.ts`.
- Lateinische und griechische Buchstaben in Abbildungen verwenden standardmäßig Arimo (eine Open-Source-Schrift mit exakt denselben Zeichenbreiten wie Arial), Chinesisch Noto Sans SC (Source Han Sans). Alle drei Verlage verlangen eine Standard-Groteskschrift wie Arial oder
  Helvetica; der im PDF eingebettete Schriftname ist nicht „Arial“ – besteht die Redaktion streng auf dem Schriftnamen, muss die Schrift im Satzprogramm ersetzt werden.
  Alternativ stehen die Serifenschrift Source Serif 4, die zu Calibri metrisch kompatible Carlito und Source Sans 3 zur Wahl (`style.family`, siehe unten „Methodenübersichten“).
  Mit `--strict` wird keine Datei geschrieben, wenn irgendeine Prüfung fehlschlägt (einschließlich der Prüfungen über den ganzen Wertebereich).

Jede Abbildung durchläuft außerdem zwei automatische Prüfungen (nach dem Vorbild der beiden Open-Source-Skills nature-figure und scientific-visualization, auf der Geometrie von ReelGraph neu implementiert):

- **Textkollisionen** (Prüfung, scheitert bei Verstoß): Text wird von Linien anderer Objekte durchkreuzt, überlappt anderen Text oder ragt aus der Abbildung. Text, der tatsächlich auf einer Linie liegen soll
  (etwa entlang einer Maßlinie), erhält an diesem Objekt `overlap: true`.
- **Farbgebung** (Empfehlung, kein Fehlschlag): Kontrast von Text zu weißem Hintergrund unter WCAG 4,5:1; zwei nur durch Farbe unterschiedene Datenreihen mit Helligkeitsunterschied ΔL* < 10 in Graustufen
  oder ΔE < 10 nach Simulation einer Rot-Grün-Sehschwäche gemäß Machado 2009. Reihen, die bereits durch Strichelung oder unterschiedliche Marker unterschieden sind, werden nicht gemeldet.

Zahlen eines Diagramms an externe Programme übergeben (etwa für Manim-Animationen):

```bash
npx reelgraph values pendulum --at 1 --out manim/pendulum.json   # SI-Wert, Wert in Anzeigeeinheit, Einheit und Name jeder Größe
```

Das von Manim gerenderte MP4 kommt als `video()`-Asset in die Szene und beruht auf denselben Zahlen wie das Diagramm.

### Layout: automatische Anordnung mehrerer Panels

Bei mehrteiligen Abbildungen müssen Sie die Lage der einzelnen Koordinatenrahmen nicht von Hand berechnen. Schreiben Sie ein Raster und weisen Sie Koordinatensystemen mit `cell` eine Zelle zu:

```ts
layout: { cols: [2.6, 1, 1.5], rows: [1, 1], gap: [4, 4],
          cells: { a: [0, 0, 2, 1], b: [0, 1], c: [1, 1], d: [0, 2, 2, 1] } },   // [Zeile, Spalte, überspannte Zeilen, überspannte Spalten]
frames: {
  whole: imageFrame(nuclei, { cell: 'a' }),
  quant: frame({ cell: 'd', x: { range: [...] }, y: { range: [...] } }),
}
```

ReelGraph ordnet zunächst mit geschätzten Rändern an, misst nach dem Laden der Schriften, was jede Zelle außerhalb ihres Datenbereichs zeichnet (Teilstrichzahlen, Achsentitel, Farbskalen, Panelbuchstaben),
und ordnet erneut an, bis sich nichts mehr ändert. Ausgerichtet werden die Datenbereiche selbst: Linke und rechte Kanten der Koordinatenrahmen einer Spalte sind exakt bündig, ebenso obere und untere Kanten einer Zeile, und Zellen mit gleichem Gewicht
haben gleich große Datenbereiche; Spalten, die nur Bilder enthalten, erhalten ihre Breite aus Zeilenhöhe und Bildseitenverhältnis, sodass das Bild die Zelle genau füllt. Passt etwas nicht hinein, gibt es einen Fehler, der angibt, wie viel Platz die Beschriftungen brauchen.
Auch die y-Achsentitel einer Spalte und die x-Achsentitel einer Zeile werden auf dieselbe Position ausgerichtet. Beispiele: `examples/figures/panels.ts` und `micrograph.ts`.

### Namen an Kurven und Hinweispfeile

`directLabels` schreibt Namen ans Ende der Kurven (in der Farbe der Kurve); gedrängte Namen werden der Reihe nach auseinandergeschoben und mit Führungslinien versehen – das kann eine Legende ersetzen;
`callout` zeichnet eine Erläuterung mit Pfeil und sucht standardmäßig in acht Richtungen (notfalls mit längerem Pfeil) die erste Position, die weder Linien noch Text überdeckt.
Beispiel: `examples/figures/kinetics.ts`.

### Zeilenauswahl, Gruppierung und Marker

Daten aus einer Tabelle müssen nicht mehr auf mehrere Dateien verteilt werden: `where` wählt Zeilen nach einer Textspalte (Gruppenname) oder einem Intervall einer Zahlenspalte (mit Einheit, Grenzen eingeschlossen) und funktioniert bei Streudiagrammen, Linien,
Bändern, Balken, Boxplots, Signifikanzangaben und Anpassungen; `by` zeichnet Streupunkte, Linien, Bänder oder Balken als mehrere Reihen nach Gruppen, eine Farbe pro Gruppe, Linien je Gruppe getrennt; ein Legendeneintrag
`{ of: 'pts' }` führt alle Gruppen auf. Boxplots können je Gruppe eigene Rahmen- und Füllfarben haben, Streupunkte können ihre Farbe nach Zahlenwert aus einer Farbtabelle beziehen (`colorBy`), samt Farbskala.
Marker gibt es als Kreis, Quadrat, Raute, Dreieck nach oben und unten, Stern (gefüllte Marker mit gleicher Fläche), Kreuz und Plus; `edge` fügt eine Kontur hinzu, `fill: 'none'` ergibt hohle Marker.
Achsentitel können mit `\n` umbrechen, `hidden: true` blendet eine ganze Achse aus, Legenden können einen Titel haben. Beispiele: `examples/replicas`.

### Text, Insets und Panelbuchstaben

`<i>E. coli</i>` im Text ergibt Kursivschrift (Artnamen, Gennamen; in Arimo Italic); Zeichen wie ‰, die der eingebauten lateinischen Schrift fehlen, werden automatisch aus Noto Sans SC genommen.
Teilstrichzahlen lassen sich mit Tausendertrennzeichen gruppieren: `format: ','` an der Achse oder ein Komma vor dem Format (`',.0f'` → 12,500). Zu lange Kategorienamen werden mit `rotate: 45` schräg gesetzt;
`groups` zeichnet unter den Kategorien Gruppenklammern mit Gruppennamen. Ein Inset ist ein Koordinatensystem innerhalb des Rahmens eines anderen: `frame({ inset: { in: 'a', box: [links, oben, Breite, Höhe] } })`,
die vier Zahlen sind Anteile des Elternrahmens; `imageFrame(img, { inset })` bestimmt die Höhe aus dem Bildseitenverhältnis. Mit `letters` gibt `panelLabels` jedem Panel einen eigenen Buchstaben (z. B. a, b, c, f, g);
`colorbar({ frame, of })` ohne box steht rechts neben diesem Koordinatensystem und wird im Rasterlayout berücksichtigt. Beispiele: `examples/replicas`.

### Diagrammelemente, Einheiten und Konfidenzintervalle

Streupunkte können horizontale Fehlerbalken erhalten (`xerr`); `summary` zeichnet über den Streupunkten Mittelwert ± SD / SEM / 95 % CI oder Median und Interquartilsabstand; `band` nur mit `hi` ergibt die Fläche unter einer Kurve;
`span` färbt ein x- (oder y-)Intervall über die ganze Höhe ein; `step` an `dataLine` zeichnet Treppenlinien; der Legendeneintrag `with` zeichnet Linie und Marker zusammen; `directLabels` beschriftet auch Datenlinien.
Ragt ein Endpunkt einer `line` im plot-Koordinatensystem aus dem Rahmen, gibt es einen Fehler (`clip: true` schneidet sie am Rahmen ab). Neu sind Einheiten wie %, ‰, ppm, mrad, counts, ka/Ma, mAh;
sie können wie in Zeitschriften mit Leerzeichen geschrieben werden (`mA cm^-2`); `degC` ist eine absolute Temperatur, Temperaturdifferenzen (Teilstrichabstände, Fehlerspalten) werden in K angegeben. Ausdrücke kennen `step`, `if`, `piecewise` und hyperbolische Funktionen.
Angepasste Parameter lassen sich als Konfidenzintervall schreiben: `{k in unit:ci}` → „47.2 (95% CI 46.1 to 48.7)“, mit dem t-Quantil gemäß den Freiheitsgraden der Anpassung.
Verdeckt ein Inset Daten seines Koordinatensystems, schlägt die automatische Prüfung fehl; Farbhinweise vergleichen nur Reihen im selben Panel oder in derselben Legende.

### Formelschrift, Tabellen, Integrale und Facetten

`$…$`-Formeln werden standardmäßig in der Textschrift gesetzt (Symbole kursiv im Arial-Stil, Ziffern und `\mathrm` aufrecht, wie in Zeitschriften üblich); `\frac`, `\sqrt` u. Ä. gehen weiterhin an TeX;
`style.math: 'tex'` setzt alles mit TeX. `table` zeichnet Tabellen in der Abbildung; alle Zellen sind Platzhalter, die aus dem Modell stammen, Zahlenspalten werden am Dezimalpunkt ausgerichtet, und es gibt nur drei waagerechte Linien;
`{x in V:#.2f}` schreibt nur die Zahl ohne Einheit. In Ausdrücken kann `integral(f, x, a, b)` stehen; `integrals` integriert tabellierte Kurven (und das Produkt zweier Kurven) exakt.
`facets` schreibt wiederholte Panels einmal (ein Panel pro Gruppe, benannt `key·Gruppenname`); `brace` zeichnet geschweifte oder eckige Klammern als Beschriftung; Panelbuchstaben können direkt auf ein Koordinatensystem verweisen.

### Karten, Verläufe und 3D-Schemata

Kartenkoordinatensysteme unterstützen fünf Projektionen – Plattkarte, Robinson, Mollweide, flächentreue Albers- und flächentreue azimutale Lambert-Projektion (Punkt für Punkt mit PROJ abgeglichen); Längen- und Breitengrade sind die Datenkoordinaten;
`geo` zeichnet Staatsgrenzen und Küstenlinien aus Natural Earth (mitgeliefert, 1:110m und 1:50m, gemeinfrei) oder eigenes GeoJSON und kann nach Daten einfärben (bei nicht flächentreuen Projektionen gibt es einen Hinweis); `graticule` zeichnet das Gradnetz.
Schematische Objekte können lineare Farbverläufe nutzen, Objekte, die Daten darstellen, nicht. Neu in den Farbtabellen ist turbo; jet ist nur mit `acknowledge: 'rainbow'` verwendbar.
`scene3d` zeichnet isometrische Explosionsdarstellungen: Quader (mit Bohrungen), Zylinder, Kegel und Scheiben mit exakten Umrissen; Verdeckung wird nach der Blickrichtung bestimmt, Explosionsabstände können Parameter sein,
und es lässt sich prüfen, ob Teile sich berühren und sich nach dem Auseinanderziehen nicht überlappen. Beispiel: `examples/figures/explode.ts`.

### Schemata: Flussdiagramme und Zeitleisten

`node` ist ein nach der Textgröße erzeugter Kasten (abgerundet, eckig, Ellipse oder Kapsel), der sich mit `after` / `below` usw. direkt neben einen anderen Kasten setzen lässt;
`connector` verbindet den Umriss eines Kastens mit dem eines anderen, gerade, als `elbow` (bei nebeneinanderliegenden Kästen eine waagerechte Linie, sonst zwei rechtwinklige Knicke) oder als `corner` (ein Knick, Eintritt von oben oder unten).
Zeitleisten werden in einem Koordinatensystem mit Zeit auf der x-Achse gezeichnet (Einheiten wie `d`, `week`): `intervals` zeichnet Behandlungsphasen, `events` markiert Zeitpunkte wie Gabe oder Probenahme;
überlappende Beschriftungen werden automatisch eine Zeile versetzt; Zeiten außerhalb der Zeitachse ergeben einen Fehler. Beispiel: `examples/figures/protocol.ts`.

Methodenübersichten sollten nicht alle gleich aussehen: `look('latex')`, `'office'`, `'bold'`, `'blocks'`, `'bands'`, `'mono'`, `'sketch'` sind jeweils ein eigener Stil
(Schrift, Schriftgröße, Linienstärke, Kastenform, Farben); wählen Sie einen passend zum Fachgebiet der Arbeit für `style` und nehmen Sie Füllfarben aus seiner `palette`; `style.defaults` ändert Vorgabewerte zusätzlich je Objekttyp.
`style: { family: 'serif' }` verwendet eine Serifenschrift (Source Serif 4, Formeln mit TeX), `'carlito'` das zu Calibri metrisch kompatible Carlito, `'sourcesans'` Source Sans 3 (verwandt mit Myriad, der Standardschrift von Illustrator); bei den beiden letzten verwenden Formeln die jeweilige Kursive.
Fotos, Videoframes und Renderings im Flussdiagramm kommen in Knoten: `node({ image: '名字', width })` (`'名字'` = der Name des Bildes); gibt es noch kein Bild, hält `placeholder: 'photo'` den Platz frei, und `check` erinnert ans Ersetzen. `stages` legt in der untersten Ebene spaltenweise Hintergrundfarben je Phase an und schreibt die Phasennamen unten darunter;
das kann gestrichelte Gruppenrahmen ersetzen. `check` weist auf Stellen hin, die nach generierter Abbildung aussehen: Urhebernennung in der Abbildung, zu viele erläuternde Kurzsätze, zu viele gestrichelte Rahmen, Schriftgrößen ohne Hierarchie.

### Icons (Bioicons)

`npx reelgraph icons search mouse` sucht Icons in [Bioicons](https://bioicons.com), `npx reelgraph icons add <Name>`
speichert das SVG im Ordner `icons/` des Projekts, vermerkt in `icons/icons.json` Lizenz, Urheber, Quelle und den Bereich der farbigen Teile (`crop`, schneidet umliegenden Leerraum ab)
und gibt den Code für den Nachweis aus. In der Abbildung wird es mit `icon({ icon, at, width, text })` platziert, kann mit `after` hinter ein anderes Icon oder einen Kasten gesetzt und mit `connector` verbunden werden.
Icons werden vor der Verwendung anhand einer Whitelist neu geschrieben: Stylesheets werden in die Elemente übernommen, IDs umbenannt, Verweise dürfen nur ins Icon selbst zeigen; Icons mit Text, Rastergrafiken, Filtern oder externen Links werden abgelehnt.
Von den 2503 Icons unter CC0 / CC BY / MIT / BSD in Bioicons wurden die 2132 verwendbaren vor und nach der Bereinigung in Chrome pixelweise verglichen: 2131 sind völlig identisch, 1 weicht um höchstens 1/255 ab.
Icons unter CC BY, MIT und BSD erfordern eine Namensnennung: `{icons:credit}` schreibt sie im von Bioicons verlangten Format, und beim Export gibt es einen Hinweis, wenn sie fehlt; Icons unter Weitergabe zu gleichen Bedingungen (CC BY-SA) werden standardmäßig nicht aufgenommen.
Beispiel: `examples/figures/workflow.ts`.

### Signifikanzmarkierungen

`significance` führt mit denselben Daten der Abbildung paarweise Tests durch (Welch- / Student- / gepaarter t-Test, Mann-Whitney-U, Wilcoxon-Vorzeichen-Rang-Test), wahlweise mit Bonferroni-,
Holm- oder BH-Korrektur, zeichnet Klammern über den Daten und schreibt exakte P-Werte (oder Sternchen). Die P-Werte werden mit den Ergebnissen von scipy verglichen, relativer Fehler unter 1e-10.
Passen die Klammern nicht hin, gibt es einen Fehler mit der y-Obergrenze, bei der sie passen würden; `{sig:method}` schreibt die verwendete Methode aus (auf Englisch; für chinesische Abbildungen `{sig:method_zh}`).
Lässt sich ein Test hier nicht durchführen (gemischte Modelle, Post-hoc-Tests in R), können mit `p` P-Werte aus einer von einem anderen Programm exportierten Tabelle gelesen werden; dabei muss `method` die Methode nennen;
jede Zeile der Tabelle muss zu einem gezeichneten Klammerpaar gehören. Zeigt ein Boxplot zusätzlich alle Datenpunkte, verhindert `outliers: false`, dass Ausreißer doppelt gezeichnet werden (der Export weist darauf hin).
Beispiel: `examples/figures/stats.ts`.

### Mikroskopbilder und Fotos

Diagramme können Rastergrafiken enthalten (PNG, JPEG, TIFF, auch 16 Bit und Gleitkomma):

```ts
import dapiTif from './images/nuclei.tif?inline';
const dapi = image(dapiTif, { pixelSize: '0.2 um' });          // muss mit der ImageJ-Kalibrierung in der Datei übereinstimmen
frames: { a: imageFrame(dapi, { at: [5, 6], width: 56 }) }      // Höhe aus dem Bildseitenverhältnis; region wählt einen Ausschnitt
objects: {
  pic: picture({ frame: 'a', channels: [{ image: 'dapi', color: 'blue', range: [100, 2600] }] }),
  bar: scaleBar({ frame: 'a', length: '20 um' }),              // exakte Länge aus der Pixelgröße
  box: zoom({ frame: 'a', to: ['b', 'c'] }),                    // Rahmen und Verbindungslinien für den vergrößerten Bereich
}
```

Bildkoordinatensysteme haben µm (oder Pixel) als Einheit, y zeigt nach unten; Beschriftungen und Pfeile liegen direkt auf den zugehörigen Pixeln. Der Anzeigebereich wird nur linear abgebildet, einheitlich für das ganze Bild.
Nicht maßstabsgetreues Strecken, Überschreiten der Bildgrenzen und eine Pixelgröße, die nicht zur Kalibrierung der Datei passt, ergeben Fehler; beim Export gibt es Hinweise auf Bilder unter 300 ppi und auf Text mit zu geringem Kontrast
zu den Pixeln darunter. Beispiel: `examples/figures/micrograph.ts`.

### Skill für KI-Assistenten

Das Projekt bringt den Skill `reelgraph-figure` mit (`.claude/skills/` für Claude Code, `.agents/skills/` für Codex u. a.). Er beschreibt den Ablauf beim Zeichnen wissenschaftlicher Abbildungen:
zuerst die Kernaussage in einem Satz und die Aufgabe jedes Panels festlegen, das Preset passend zur Zeitschrift wählen, jede Prüfmeldung verstehen und richtig beheben, als PDF exportieren, sowie die Anbindung an Manim. Das KI-Panel des Editors
(eingebautes Modell, Claude Code, Codex) nutzt ihn jeweils. `CLAUDE.md` enthält nur die Zeile `@AGENTS.md`, damit Claude Code dieselben Anweisungen liest.
Die Quelldateien des Skills liegen im Repository unter `skills/`; nach Änderungen synchronisiert `node scripts/sync-skills.mjs` sie in Vorlage und Beispiele.

### Diagramme animieren

Steht ein Diagramm in einem Video, bestimmt die Ebene, welcher Zeitabschnitt des Diagramms mit welcher Geschwindigkeit gezeigt wird:

```ts
layer('oscillator', {
  x: 40, y: 20, w: 1200, h: 680,
  time: { from: 0, speed: 0.5 },          // t = from + speed × Frame-Nummer / fps: halbe Geschwindigkeit, Zeitlupe
  keyframes: {                             // auch Parameter können Keyframes haben (in der Einheit des Parameters), mit Easing
    0: { params: { A: 0 } },
    60: { params: { A: 0.03 }, ease: 'outCubic' },
  },
})
```

- Jeder Frame des Videos stimmt geometrisch exakt mit dem statischen Export zum selben Zeitpunkt t überein. Die Tests vergleichen die Pfaddaten Frame für Frame und einen Frame des kodierten MP4 pixelweise mit dem statischen Bild desselben Zeitpunkts.
- Werte in Keyframes müssen im Wertebereich des Parameters liegen. Die Prüfungen über die ganze Zeitspanne verwenden die Werte, die die Keyframes zu jedem Zeitpunkt liefern.
- Parameter, die von Keyframes gesteuert werden, sind in der Diagramm-Ansicht als „keyframes“ markiert, zeigen den Wert zum aktuellen Zeitpunkt und lassen sich nicht ziehen.

### Diagramme im Editor bearbeiten

Ein Doppelklick auf eine Diagrammebene in „Stage“ oder auf ein Diagramm-Asset in „Flow“ öffnet die Ansicht „Diagram“:

- **Direktes Ziehen**: Ziehen **löst nach einem neuen Wert eines Parameters auf**; in die Canvas-Ebene wird der Parameter geschrieben, nicht Koordinaten, und ein Ausdruck wie `L0 + x + 1 cm` wird nicht durch eine Zahl ersetzt.
  Zieht man etwa den Klotz, ändert sich die Amplitude A mit. Hängt ein Objekt von mehreren Parametern ab, wird beim ersten Ziehen gefragt, welcher geändert werden soll, und die Wahl wird gemerkt; im Code lässt sie sich auch direkt mit `drag: 'A'` festlegen.
  - Lösung: Lineare Beziehungen werden direkt exakt gelöst; bei nichtlinearen wird die Lösung genommen, die dem aktuellen Wert am nächsten liegt – so bleibt das Ziehen stetig und springt nicht auf einen anderen Zweig.
  - Das Ergebnis rastet am `step` des Parameters ein und bleibt innerhalb von min–max.
  - Ist eine Prüfung zu Beginn des Ziehens erfüllt und würde beim Weiterziehen fehlschlagen, stoppt das Ziehen genau dort, wo sie noch gilt, und es wird angezeigt, welche Prüfung es aufhält; mit gedrückter Alt-Taste geht es darüber hinaus.
  - Hängt die Position zum aktuellen Zeitpunkt nicht von diesem Parameter ab (z. B. cos(ωt + φ) = 0), wird nichts geändert und ein anderer Zeitpunkt vorgeschlagen.
  - Bei Objekten, die von keinem Parameter abhängen (z. B. Beschriftungen mit festen Koordinaten), ändert das Ziehen direkt die Koordinatenzahlen, die Einheit bleibt, auf 0,01 mm genau.
- **Parameterbereich**: Jeder Parameter hat ein Eingabefeld und einen Schieberegler und wird in seiner Anzeigeeinheit (z. B. cm) bearbeitet. Von Hand geänderte Parameter zeigen den Wert aus dem Code und lassen sich mit einem Klick zurücksetzen.
- **Objektbereich**: Ein ausgewähltes Objekt lässt sich direkt über seine Ausdrücke bearbeiten. Ist ein Ausdruck halb geschrieben und vorübergehend ungültig, bleibt das Bild im letzten gültigen Zustand, und Fehler samt Stelle werden aufgelistet.
- **Prüfbereich**: zeigt die Prüfungen auf drei Ebenen – aktueller Zeitpunkt, ganze Zeitspanne, ganzer Wertebereich. Ein Klick auf einen Fehlschlag springt auf der Canvas zum fehlerhaften Zeitpunkt und hebt die betroffenen Objekte rot hervor;
  bei Fehlschlägen im Wertebereich lässt sich diese Parameterkombination in der Vorschau ansehen (ohne die Parameter zu ändern) oder mit einem Klick übernehmen.
- **Export**: Die Schaltfläche „Export SVG / PDF / PNG“ in der Ansicht liefert dasselbe Ergebnis wie `reelgraph figure`; die Dateien werden in `figures/` geschrieben.

## Baking: die Canvas-Ebene in den Code zurückschreiben

Die Canvas-Ebene dauerhaft zu behalten ist kein Problem – sie ist Teil des Konzepts. Wenn der Code aber wieder die einzige Quelle der Wahrheit sein soll (etwa für eine Übergabe, ein Code-Review
oder weil sich zu viele Anpassungen angesammelt haben):

```bash
npm run bake -- --dry-run   # nur anzeigen, was passieren würde
npm run bake                # schreiben
```

Oder unter „Edits“ im Editor auf „Bake into code“ klicken. Dabei wird:

1. `defineVideo({...})` gesucht und entlang von Objektliteralen und Aufrufen wie `scene()`, `layer()` die Stelle im Quellcode jeder Anpassung ermittelt.
2. Wo sich die Stelle finden lässt, **nur dieser eine Wert geändert**, der Rest der Datei bleibt Zeichen für Zeichen unverändert (`x: 96` neben `duration: sec(4)` wird zu `x: 183`).
3. Wo gemeinsam genutzte Konstanten, erst zur Laufzeit bestimmte Schlüssel o. Ä. im Weg sind, die betreffende Ebene oder das Asset als Ganzes neu geschrieben, wobei unveränderte Teile ihre bisherige Schreibweise behalten.
4. Was sich gar nicht hineinschreiben lässt (etwa per `.map()` erzeugte Szenen), unverändert in `canvas.json` belassen, und Sie erfahren den Grund.

**Das fertige Video bleibt garantiert gleich**: Nach dem Schreiben wird der neue Code ausgewertet und „die Differenz zwischen neuem Code und ursprünglichem Video“ als neue `canvas.json` gespeichert.
Selbst wenn eine Umschreibung nicht ideal gelingt, ist das schlimmste Ergebnis also, dass diese eine Stelle nicht gebacken wird. Die Positionen der Knoten auf der Flow-Canvas haben keine Entsprechung im Code und bleiben immer in der Canvas-Ebene.

Baking schreibt Quelldateien um; committen Sie am besten vorher mit git und sehen Sie sich danach `git diff` an.

![Baking](docs/bake.png)

## Mit KI arbeiten

Die Code-Ebene ist für KI gemacht. Beide Arbeitsweisen lassen sich mischen:

**Der KI-Assistent im Editor.** Klicken Sie oben rechts auf „AI assistant“ und beschreiben Sie die Änderung in einem Satz, z. B. „Ändere den Eröffnungstitel in ‚Produktlaunch‘ und mach die Schrift etwas größer“.
Die KI ändert `video.tsx` und `components/` direkt und prüft dann automatisch: Code laden, jede Szene einmal zeichnen. Schlägt das fehl, gehen die Probleme zur Korrektur an die KI zurück
(höchstens drei Runden); danach lädt der Editor einmal neu und bleibt bei der vorherigen Szene, dem Frame und der ausgewählten Ebene.

Bei Diagrammen ist die automatische Prüfung strenger. Bitten Sie die KI in einem Satz, „einen Federschwinger mit Animation der harmonischen Schwingung“ zu zeichnen, muss sie alle drei Prüfebenen bestehen, bevor sie fertig ist:

- die Prüfungen zum statischen Zeitpunkt;
- die Prüfungen jedes Parameters über seinen ganzen Wertebereich;
- die Prüfungen über die ganze Zeitspanne im Video (gemäß Geschwindigkeit und Keyframes der Ebene).

Bei einem Fehlschlag erhält die KI die konkrete Parameterkombination oder den Zeitpunkt, z. B. „L0 = 4.0 cm、A = 5.0 cm 时，弹簧被压穿“ (bei L0 = 4.0 cm und A = 5.0 cm wird die Feder durchgedrückt), und soll den Wertebereich einschränken oder die Abbildung ändern.

- Nachrichten enthalten, was Sie gerade sehen (Ansicht, Szene, ausgewählte Ebene, Abspielkopf); Sie können also „dieser Titel“ oder „lass die ausgewählte Ebene von links hereingleiten“ sagen.
- Unter jeder Änderung stehen die geänderten Dateien und „Undo this change“, womit Sie mit einem Klick zum Stand vor der Änderung zurückkehren. Während die Änderung läuft, können Sie jederzeit abbrechen.
- Die KI darf nur Codedateien im Projekt ändern, nicht `canvas.json`, `package.json` und `.env`; Ihre manuellen Anpassungen werden von ihr nicht überschrieben.
- Das Gespräch wird auf dem lokalen Entwicklungsserver gespeichert und übersteht ein Neuladen der Seite; nach einem Neustart von `reelgraph dev` ist es leer.

Modell einrichten: Legen Sie im Projektordner eine `.env.local` an (steht bereits in `.gitignore`, wird nicht committet), tragen Sie eine der beiden folgenden Varianten ein und starten Sie `npm run dev` neu.

```bash
# Claude
ANTHROPIC_API_KEY=sk-ant-...
# REELGRAPH_AI_MODEL=claude-sonnet-5-5      optional, das ist bereits der Standard

# oder eine beliebige OpenAI-kompatible Schnittstelle: OpenAI, DeepSeek, Qwen (Tongyi Qianwen), Kimi, lokale Modellserver …
OPENAI_API_KEY=sk-...
OPENAI_BASE_URL=https://api.deepseek.com/v1
REELGRAPH_AI_MODEL=deepseek-chat
```

Gleichnamige Umgebungsvariablen funktionieren ebenso. Sind beide Keys vorhanden, wird standardmäßig Claude verwendet; `REELGRAPH_AI_PROVIDER=openai` wechselt zur anderen Variante.
Der Key wird nur auf Ihrem Rechner von `reelgraph dev` verwendet und nie an den Browser geschickt; das Modell muss Tool-Aufrufe (Function Calling) unterstützen.
Die gebündelte Einzeldatei-Demo hat keinen KI-Assistenten.

**Lokales Claude Code oder Codex verwenden, ohne eigenen API-Key.** Unter dem Panel-Titel lässt sich „Who edits“ wählen: „API“, „本机 Claude Code“ (Claude Code auf diesem Rechner) oder „本机 Codex“ (Codex auf diesem Rechner).
Bei den beiden letzten startet `reelgraph dev` im Projektordner das auf Ihrem Rechner installierte und angemeldete `claude` (`claude -p`) bzw. `codex` (`codex exec`)
und übergibt ihm Ihre Nachricht und den Zustand des Editors; die Nutzung wird dem Konto oder Tarif angerechnet, mit dem es angemeldet ist – ReelGraph berührt weder Konto noch Tokens.

- Es ändert die Dateien direkt; danach vergleicht ReelGraph, welche Dateien geändert wurden, führt dieselben Prüfungen aus, gibt Probleme im selben Gespräch zurück (höchstens drei Runden) und lädt dann den Editor neu.
  Rückgängig machen, Abbrechen und Weiterreden funktionieren wie bei der API-Variante.
- Claude Code darf nur Dateien lesen und schreiben und `npx reelgraph check` ausführen; Änderungen an `canvas.json`, `package.json` usw. sind ihm untersagt;
  Codex läuft in der Sandbox `workspace-write` (darf nur in den Projektordner schreiben, kein Netzwerk). Sollten diese Dateien doch geändert werden, werden sie danach wiederhergestellt; Ihre manuellen Anpassungen im Editor sind nicht betroffen.
- Ist kein API-Key eingerichtet, verwendet das Panel standardmäßig das gefundene Programm; die Wahl wird in `.reelgraph/ai.json` im Projekt gespeichert.
- Ob ein Tarif für solche Aufrufe genutzt werden darf, richtet sich nach den jeweils aktuellen Bedingungen der Anbieter (Anthropic und OpenAI haben die Abrechnung nicht interaktiver Nutzung beide schon geändert); prüfen Sie das erneut, bevor Sie es an andere weitergeben.

**Externe KI-Programmierassistenten** (Claude Code, Codex, Cursor usw. direkt im Terminal):

1. Lassen Sie die KI `video.tsx` und `components/` gemäß den Vereinbarungen in der [`AGENTS.md`](examples/demo/AGENTS.md) des Projekts erzeugen oder ändern.
   AGENTS.md verlangt, nach jeder Änderung `npx reelgraph check` auszuführen (dieselbe Prüfung wie die automatische im Panel) und so lange zu korrigieren, bis sie besteht.
2. Nach dem Speichern lädt der Editor automatisch neu. Stellen Sie auf der Canvas direkt ein, was Ihnen nicht gefällt.
3. Lassen Sie die KI danach Inhalte ändern, Szenen hinzufügen oder Komponenten austauschen – solange die IDs gleich bleiben, bleiben Ihre Anpassungen unverändert erhalten.

`AGENTS.md` legt die Regeln fest, die die KI einhalten muss: stabile IDs, `canvas.json` nicht ändern, das Bild hängt nur von der Frame-Nummer ab. Der KI-Assistent im Editor folgt denselben Regeln.

## Warum eine eigene Rendering-Ebene statt Remotion

- **Remotion**: ausgereift und ebenfalls auf React aufgebaut, aber Source-available statt unter einer Open-Source-Lizenz; laut seinen
  [Lizenzhinweisen](https://www.remotion.dev/docs/license) ist es für Einzelpersonen und Firmen mit bis zu 3 Personen kostenlos, größere Organisationen brauchen eine Firmenlizenz.
  Als Pflichtabhängigkeit eines Open-Source-Produkts würde diese Bedingung an alle Nutzer weitergegeben.
- **Motion Canvas / Revideo** (MIT): Animationen werden mit Generatorfunktionen sequenziell beschrieben und auf ein Canvas gezeichnet;
  „ein Element auf der Canvas gezogen“ lässt sich kaum auf ein bestimmtes Feld zurückführen.
- **HyperFrames** (Apache-2.0): Zeit wird mit HTML + Datenattributen beschrieben – ein ähnlicher Ansatz und ein lohnendes Exportziel.

WYSIWYG-Bearbeitung setzt voraus, dass „das Bild eine reine Funktion von Frame-Nummer und Eigenschaften ist“, und deklarative React-Komponenten erfüllen genau das. Deshalb gibt es hier eine sehr schlanke
eigene Laufzeit (`packages/reelgraph/src/core`): Im Browser zeichnet React, beim Export macht headless Chrome Frame für Frame Screenshots, FFmpeg setzt sie zusammen und mischt den Ton –
im Prinzip wie bei den genannten Frameworks. Datenmodell und Rendering-Ebene sind getrennt; Adapter für den Export nach Remotion / HyperFrames lassen sich später ergänzen.

Alle Abhängigkeiten stehen unter freizügigen Lizenzen: React, React Flow, Zustand, Vite (MIT), puppeteer-core (Apache-2.0).

## Mitentwickeln

Dieses Repository ist ein mit npm workspaces verwaltetes Monorepo:

```
packages/reelgraph/          Editor und Laufzeit, d. h. das npm-Paket reelgraph
  bin/reelgraph.mjs            Kommandozeile: dev / render / still / bake / build
  src/core/                    Laufzeit: Datentypen, Merge-Logik, Animationsfunktionen, Bildzeichnung (das, was Nutzercode mit import 'reelgraph' erhält)
  src/editor/                  Editor: Flow-Canvas, Bühnenbearbeitung, Zeitleiste, Eigenschaftenbereich
  src/render/                  Seite für den Export
  scripts/                     Vite-Konfiguration, Export, Baking, lokale Lese-/Schreibschnittstelle des Entwicklungsservers
  tests/                       Unit-Tests; tests/visual/ enthält visuelle Regressionstests und Referenzbilder
  e2e/                         Browsertests des Editors (Playwright)
packages/create-reelgraph/   Skript und Vorlage für neue Projekte mit npm create reelgraph
examples/demo/               Beispielvideo, zugleich das Projekt, das bei der Entwicklung geöffnet wird
examples/showcase/           vollständige Vorführung: ein Dosis-Wirkungs-Experiment → Abbildung + Erklärvideo (Schritte in seiner README)
examples/tour/               Video zur Vorstellung der Funktionen, selbst mit ReelGraph gemacht (Storyboard in seiner README)
```

```bash
npm install          # im Wurzelverzeichnis des Repositorys, installiert alle Pakete auf einmal
npm run dev          # öffnet examples/demo im Editor
npm test             # Unit-Tests
npm run typecheck    # Typprüfung aller Pakete
npm run test:visual  # visuelle Regressionstests: rendert Schlüsselframes des Beispiels und vergleicht sie pixelweise mit den Referenzbildern
npm run test:e2e     # Browsertests: bedient den Editor real in Chrome
npm run render       # exportiert das Beispielvideo
npm run build:demo   # baut die Einzeldatei-Demo des Beispiels
```

**Visuelle Regressionstests** nehmen aus jeder Szene einen Frame in der Mitte und aus jedem Übergang den Mittelpunkt, insgesamt 11 Frames, und vergleichen sie mit den Referenzbildern in `packages/reelgraph/tests/visual/golden/`.
Verglichen wird über Mittelwerte von 4×4-Pixelblöcken; weichen mehr als 0,5 % der Blöcke ab, schlägt der Test fehl und schreibt Ist-Bild, Referenzbild und Differenzbild nach `test-results/visual/`.
Bei beabsichtigten Bildänderungen sehen Sie sich zuerst das neue Bild an, führen dann `npm run test:visual -- --update` aus, um die Referenzbilder zu aktualisieren, und committen sie zusammen mit der Änderung.
Die Referenzbilder werden unter Linux erzeugt; auf Linux-Rechnern mit derselben Chrome-Version ist das Ergebnis pixelgenau gleich. Unter Mac, Windows oder anderen Chrome-Versionen unterscheiden sich die Textkanten geringfügig, was sich durch die Blockmittelung meist aufhebt. Eine um 3 Pixel verschobene Überschrift (ca. 1,1 % der Blöcke) oder eine falsche Übergangsdeckkraft (ca. 4,9 %) lässt den Test fehlschlagen.

**Browsertests** steuern mit Playwright das lokal installierte Google Chrome und decken ab: Verbindungen und Übergänge auf der Flow-Canvas,
Ziehen, Skalieren und Keyframes auf der Bühne, Mehrfachauswahl, Ausrichten, Gruppieren und Sperren, Ziehen von Untertiteln und SRT-Import, Baking in den Code, das Verbleiben des Editors an derselben Stelle nach Codeänderungen
sowie den KI-Assistenten (`e2e/mock-model.mjs` simuliert eine OpenAI-kompatible Modellschnittstelle, ein echter Key ist nicht nötig).
Die Tests arbeiten auf einer temporären Kopie des Beispielprojekts und ändern `examples/demo` nicht.

Bei jedem Push auf `main` und bei jedem Pull Request laufen auf GitHub Actions Typprüfung, Unit-Tests und Build,
ein vollständiger Export des Beispielvideos mit Prüfung des Ergebnisses (MP4 und SRT lassen sich auf der Seite dieses Laufs herunterladen), die visuellen Regressionstests und die Browsertests
(bei Fehlschlägen lassen sich Differenzbilder und Playwright-Bericht ebenfalls herunterladen),
und beide Pakete werden gepackt und außerhalb des Repositorys zu einem neuen Projekt verwendet, um sicherzustellen, dass das, was Nutzer erhalten, sich installieren, prüfen und exportieren lässt.

Neue Version veröffentlichen: Setzen Sie zuerst `version` beider Pakete auf dieselbe neue Versionsnummer und committen Sie, dann pushen Sie ein gleichnamiges Tag,
z. B. `git tag v0.5.1 && git push origin v0.5.1`. `.github/workflows/release.yml` führt die Prüfungen aus und veröffentlicht beide Pakete auf npm
(über npm Trusted Publishing: Es wird kein Token gespeichert; jedes Paket trägt dieses Repository und `release.yml` auf npmjs.com als vertrauenswürdigen Herausgeber ein, der Versionen nur bereitstellen darf). Jede bereitgestellte Version wird veröffentlicht, sobald ein Maintainer sie unter Staged Packages auf npmjs.com mit Zwei-Faktor-Authentifizierung freigibt.

## Aktuelle Einschränkungen

Die aktuelle Version ist bewusst klein und vollständig gehalten; Folgendes ist noch nicht umgesetzt:

- Schleifenwiedergabe und Geschwindigkeitsänderung von Video und Audio; die Zeitleiste zeigt keine Wellenformen und keine Miniaturbildleiste.
- Untertitel haben keine Spracherkennung und keine wortweise Hervorhebung; sie müssen selbst geschrieben oder importiert werden.
- Das Mischen hat keine automatische Lautheitsregelung: Mehrere überlagerte Tonspuren können übersteuern; die Lautstärke muss selbst reduziert werden.
- Keyframes kennen nur geradlinige Bewegung und vordefinierte Easings: keine Kurvenpfade und keine eigenen Bézierkurven; Textstile wie Schriftgröße und Farbe sind nicht keyframe-fähig.
- Es gibt nur die eingebauten Übergänge, eigene lassen sich nicht im Code definieren; Anfang und Ende des ganzen Videos haben kein Ein-/Ausblenden.
- Keine eigenen Hilfslinien; Gruppen lassen sich nur proportional skalieren, nicht in eine Richtung strecken.
- Baking erkennt nur Strukturen, die direkt in `defineVideo({...})` ausgeschrieben sind; per Schleife oder Funktion erzeugte Szenen und Ebenen lassen sich nicht zurückschreiben und bleiben in der Canvas-Ebene.
- Der Export läuft nur lokal, es gibt kein Cloud- oder verteiltes Rendering. Zeichen, die die eingebauten Schriften nicht haben, etwa Emojis, verwenden weiterhin Systemschriften.
- Der KI-Assistent kann das Bild nicht sehen (er liest keine Screenshots) und keine neuen Asset-Dateien wie Bilder oder Videos hinzufügen; er kann nur die vorhandenen Assets des Projekts verwenden.
- Diagramme: Mit TeX gesetzte Formeln (`\frac`, `\mathcal` usw.) sind im PDF Umrisse und nicht kopierbar; einfache Formeln in der Textschrift sind Text.
  Parametergraphen (Knotendiagramme der Abhängigkeiten) gibt es noch nicht; `holds`-Prüfungen werden nur zu den Abtastzeitpunkten bewertet (geometrische Prüfungen suchen den kleinsten Spielraum genau).
- Methodenübersichten: keine rautenförmigen Entscheidungskästen und keine kombinierten Trapeze „obere und untere Hälfte“; seitliche Residualverbindungen vertikaler Blöcke müssen als Polylinie von Hand geschrieben werden; kleine Bilder der Autoren können bei der Anforderung von 300 ppi
  nur sehr klein platziert werden. Aus Textbeschreibungen generierte Übersichten werden in Blindtests weiterhin oft erkannt (häufigste Gründe: zu regelmäßiges Layout, viel erläuternder Text);
  Autoren müssen sie nach eigenen Gewohnheiten nachbearbeiten.

## Lizenz

[MIT](LICENSE). Mitgelieferte und abhängige Inhalte Dritter wie Schriften, Kartendaten und Icons sowie deren Lizenzen siehe [THIRD_PARTY.md](THIRD_PARTY.md).
