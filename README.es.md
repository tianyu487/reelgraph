# ReelGraph

[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | **Español** | [Français](README.fr.md) | [Deutsch](README.de.md)

[![CI](https://github.com/tianyu487/reelgraph/actions/workflows/ci.yml/badge.svg)](https://github.com/tianyu487/reelgraph/actions/workflows/ci.yml)

**Escribe el vídeo con código, ajústalo en un lienzo, y ninguno de los dos sobrescribe al otro.**

ReelGraph es un editor code-to-video de código abierto: los componentes visuales y la línea de tiempo siguen escritos en código (por ti o por una IA),
y además ofrece un lienzo en el que puedes colocar libremente nodos de texto, imagen, vídeo, audio, subtítulos y componentes. Arrastrar algo a otra posición, cambiar una frase o ajustar una duración
no exige volver a reescribir el prompt, y tampoco se pierde la próxima vez que se regenera el código.

> Versión actual 0.8: tanto la edición de vídeo como las ilustraciones para artículos científicos ya funcionan; los cambios están en [CHANGELOG.md](CHANGELOG.md) (en chino) y lo que aún no está implementado, en «Limitaciones actuales» al final.

![Lienzo de flujo](docs/flow.png)

## ¿Qué problema resuelve?

En el renderizado programático (Remotion, Motion Canvas y similares) la imagen la determina exactamente el código, lo que lo hace adecuado para que lo genere una IA; pero si quieres mover el título
40 píxeles a la derecha, solo puedes cambiar el código, o cambiar el prompt y volver a generarlo, y la regeneración a menudo modifica de paso otras partes.

Los lienzos de nodos (LibTV y similares) te permiten montar el flujo a mano y ajustarlo sobre la marcha, pero por debajo es una IA la que genera la imagen y el resultado nunca es del todo controlable.

ReelGraph une ambos: **el renderizado sigue siendo programático y determinista fotograma a fotograma; los ajustes son manuales y WYSIWYG.**

## Diseño central: capa de código + capa de lienzo

```
video.tsx          ─┐  Capa de código: componentes, recursos, escenas, línea de tiempo. Se puede reescribir entera en cualquier momento
components/        ─┘
                              ╲
                               Fusión (por id de elemento, campo a campo)  ──▶  Vista previa / exportar MP4
                              ╱
canvas.json        ───  Capa de lienzo: solo registra los campos que has cambiado a mano
```

La capa de lienzo es un [JSON Merge Patch](https://www.rfc-editor.org/rfc/rfc7396) sobre la capa de código.
Si arrastras el título a una nueva posición, en `canvas.json` solo aparecen estas líneas:

```json
{ "scenes": { "intro": { "layers": { "title": { "x": 180, "y": 260 } } } } }
```

De ahí salen unas cuantas reglas predecibles:

| Situación | Resultado |
| --- | --- |
| El código se reescribió; un campo lo cambiaste a mano y el valor en el código no cambió | Se conserva tu valor |
| El código cambió un valor que habías ajustado a mano (por ejemplo, la IA cambia la amplitud de 3 cm a 4 cm y tú la habías puesto a mano en 2.5 cm) | El editor pregunta «¿Cuál conservar?»; hasta que elijas, la imagen sigue usando tu valor |
| El código se reescribió; un campo que no tocaste | Sigue al nuevo código |
| Añadiste nodos, capas o escenas en el lienzo | Se guardan completos en la capa de lienzo y no les afecta la reescritura del código |
| El código eliminó un elemento que habías ajustado | Esos ajustes quedan «apartados» y se te avisa, sin afectar al vídeo final; si el elemento vuelve con el mismo id, se restauran automáticamente |
| Quieres descartar un ajuste | Pulsa ↺ junto al campo en el panel de propiedades, o revierte uno a uno en «Edits» (Registro de ajustes) |

Para poder detectar que «el código cambió un valor que ajustaste», `canvas.json` también anota el valor que tenía el código en el momento de cada ajuste manual (`$codeAtEdit`);
es solo un registro y no afecta a la imagen.

Así que la única convención es: **los id de los elementos en el código se mantienen estables.**

## Inicio rápido

Se necesita Node.js 20.19+ o 22.12+. Para exportar MP4 también hace falta tener instalados Chrome (o Chromium / Edge) y FFmpeg.

Crea un proyecto de vídeo:

```bash
npm create reelgraph@latest my-video
cd my-video
npm install
npm run dev        # abre el editor, por defecto en http://localhost:5173
```

> Los dos paquetes se publican en npm desde la 0.8.0. Si todavía no aparecen en npm, ejecútalo desde el código fuente según «Contribuir» más abajo,
> o crea el proyecto con los paquetes generados por `npm pack` (véase la tarea scaffold en `.github/workflows/ci.yml`).

La carpeta del proyecto solo contiene lo tuyo:

```
my-video/
  video.tsx       entrada de la capa de código
  components/     componentes de código
  assets/         archivos de imagen, vídeo, audio y subtítulos (créala si la necesitas)
  canvas.json     capa de lienzo (la escribe el editor automáticamente; se recomienda ponerla bajo control de versiones)
  AGENTS.md       reglas del proyecto para asistentes de programación con IA
  package.json    depende de reelgraph; para actualizar el editor basta con actualizar esta dependencia
```

Comandos disponibles en el proyecto:

```bash
npm run dev        # abre el editor
npm run render     # exporta out/video.mp4 y out/video.srt (también puedes pulsar «Export MP4» en el editor)
npm run bake       # escribe los ajustes manuales del lienzo de vuelta en video.tsx (véase «Consolidar» más abajo)
npm run check      # comprueba el proyecto: todas las escenas se pueden dibujar y todas las comprobaciones de los diagramas pasan (ejecútalo después de que la IA cambie el código)
npm run build      # empaqueta una demo en línea en un único HTML (sin lectura/escritura local; los ajustes se guardan en el navegador)
npm run typecheck
```

Todos son atajos del comando `reelgraph`; también puedes ejecutar directamente `npx reelgraph <comando>`,
indicar otra carpeta de proyecto con `--project <directorio>`, y ver todas las opciones con `npx reelgraph --help`.
Parámetros de `render`: `--out ruta`, `--scale 2` (resolución doble), `--crf 18` (calidad; cuanto menor, mejor).
Exportar algunos fotogramas como imagen (portada, miniatura): `npx reelgraph still --frames 0,90,300`; las imágenes se escriben en `stills/`.
Si no se encuentra el navegador o FFmpeg, indícalos con las variables de entorno `CHROME_PATH` y `FFMPEG_PATH`.

## Las cuatro vistas del editor

Idioma de la interfaz: el botón **EN / 中** de la esquina superior derecha cambia entre inglés y chino, y la elección se recuerda (por defecto, chino). El texto de los diagramas y vídeos no se ve afectado: se muestra en el idioma escrito en el código (por defecto, inglés); los resultados de las comprobaciones y los mensajes de error por ahora solo están en chino.

**Flow** (Flujo): lienzo de nodos. Los recursos (texto, imagen, vídeo, audio, subtítulos, componentes de código), las escenas y la salida son nodos que se pueden colocar libremente.

- Recurso → escena: tiende una conexión y el recurso se convierte en una capa de esa escena. Un mismo recurso puede conectarse a varias escenas; cámbialo una vez y se actualizan todas.
- Escena → escena → salida: determina el orden de reproducción. Una escena no conectada a la salida es un borrador: se queda en el lienzo pero no se renderiza; cambiando una conexión la metes en el vídeo final.
- Audio o subtítulos → salida: música, narración o subtítulos que recorren todo el vídeo, sin verse afectados por los cambios de escena. Si se conectan a una escena, pertenecen solo a esa escena.
- Pulsa la conexión entre dos escenas para configurar la transición (Fade, Fade to black, Push, Wipe, Zoom: fundido, fundido a negro, empuje, barrido, zoom). La conexión muestra el tipo de transición.
- La esquina superior derecha de cada nodo indica su origen: `代码` (código), `代码 · 已调整` (código · ajustado), `画布新增` (añadido en el lienzo); en modo inglés, `code`, `code · edited`, `added on canvas`.

**Stage** (Escena): edita una escena en modo WYSIWYG.

- Arrastra para mover (se ajusta automáticamente a los bordes y ejes centrales de la imagen; mantén Alt para desactivarlo), arrastra los tiradores para escalar y el punto superior para rotar (Shift ajusta en pasos de 15°).
- Al seleccionar una capa de fondo que cubre toda la imagen, esta se dibuja encima de todo (para que sus tiradores sean fáciles de arrastrar), pero un clic sigue seleccionando la capa que esté por encima de ella bajo el ratón; solo arrastrando con el botón pulsado se mueve el fondo.
- Selección múltiple: Shift+clic, o arrastra un rectángulo sobre una zona vacía (incluida una capa de fondo que cubre toda la imagen). Las capas seleccionadas se arrastran, desplazan, duplican y eliminan juntas.
  Las cuatro esquinas del rectángulo de selección escalan el grupo proporcionalmente (con la esquina opuesta como referencia; el texto se agranda y encoge con él) y el punto superior lo rota entero (Shift ajusta en pasos de 15°).
- Alinear: izquierda, centro, derecha, arriba, medio, abajo. Con una capa seleccionada se alinea a la imagen; con varias, entre sí; con tres o más se pueden distribuir uniformemente en horizontal o vertical.
- Agrupar: Ctrl/⌘+G agrupa, Ctrl/⌘+Shift+G desagrupa. Hacer clic en cualquier capa de un grupo selecciona el grupo entero; mantén Alt para seleccionar una sola.
- Bloquear: el icono de candado en la fila de la línea de tiempo, o Ctrl/⌘+Shift+L. Una capa bloqueada no se puede seleccionar, arrastrar ni eliminar en el escenario, y tampoco cambiar su tiempo en la línea de tiempo; el panel de propiedades sí puede modificarla.
- Línea de tiempo inferior: arrastra la barra de color para cambiar cuándo aparece, arrastra sus extremos para recortar la duración y haz clic en la regla para situarte. El sonido también está en la línea de tiempo, solo que no tiene recuadro en el escenario.
- Fotogramas clave: en el panel de propiedades añade un fotograma clave a la capa, mueve el cabezal a otro punto y luego arrastra, escala o rota directamente la capa: se añade automáticamente un fotograma clave en el fotograma actual.
  Los rombos de la línea de tiempo se pueden pulsar para situarse y arrastrar a izquierda y derecha para cambiar su tiempo; la línea discontinua del escenario es la trayectoria de la capa.
- Durante la reproducción, el vídeo y el sonido siguen al cabezal: se oye el sonido de esta escena y la música de todo el vídeo en ese punto.
- Panel de propiedades a la derecha: contenido del texto, tamaño y color de letra, animaciones de entrada y salida, parámetros de componentes, y para vídeo y audio el punto de inicio, el volumen y los fundidos de entrada y salida.
- Atajos: Espacio reproduce, flechas desplazan (Shift ×10), `,` `.` fotograma a fotograma, Supr elimina, Ctrl/⌘+D duplica, Ctrl/⌘+A selecciona todo (excepto las capas de fondo que cubren toda la imagen), Esc cancela la selección, Ctrl/⌘+Z deshace.

![Edición de escena](docs/stage.png)

![Capas de vídeo y música](docs/media.png)

![Fotogramas clave](docs/keyframes.png)

![Selección múltiple y alineación](docs/multi.png)

**Preview** (Vista previa): reproduce el vídeo final de principio a fin, con sonido. La imagen la dibuja exactamente el mismo código que en la exportación.

**Edits** (Registro de ajustes): lista cada ajuste manual: el valor en el código, el valor en el lienzo, reversión con un clic, y el texto original de `canvas.json`. Aquí también puedes consolidar los ajustes en el código.

![Registro de ajustes](docs/record.png)

## Escribir vídeos con código

`video.tsx` es TypeScript normal: puedes calcular tiempos, recorrer datos e importar componentes:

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

Los componentes son componentes React normales; el único reloj es `useFrame()`:

```tsx
import { interpolate, easing, useFrame } from 'reelgraph';

export function Bar({ value = 50 }: { value?: number }) {
  const { frame } = useFrame(); // cuenta desde el fotograma en que aparece la capa
  const t = interpolate(frame, [0, 24], [0, 1], easing.outCubic);
  return <div style={{ width: `${value * t}%`, height: 40, background: '#3dd6c4' }} />;
}
```

**Una regla estricta: la imagen de cada fotograma solo puede depender del número de fotograma.** No uses `setTimeout`, animaciones/transiciones CSS, `Date.now()` ni
`Math.random()`. La exportación captura fotograma a fotograma, no graba la pantalla en tiempo real; respetando esta regla, la vista previa y el vídeo final coinciden fotograma a fotograma.

El modelo de datos tiene cinco conceptos en total:

- **Recurso (asset)**: el contenido en sí. Seis tipos: `text`, `image`, `video`, `audio`, `captions`, `component`.
- **Capa (layer)**: una colocación de un recurso en una escena: posición, tamaño, rotación, momento de aparición, animación, estilo. Las capas de audio solo tienen tiempo, no posición.
- **Escena (scene)**: un tramo de imagen con duración, que contiene varias capas.
- **Secuencia (sequence)**: el orden de reproducción de las escenas.
- **Pista global (track)**: sonido o subtítulos que recorren todo el vídeo, con tiempos relativos al vídeo completo.

### Fuentes

ReelGraph incluye dos familias tipográficas, de modo que la exportación no depende de lo que haya instalado en el ordenador:

- `fonts.sans`: Noto Sans SC (思源黑体), chino e inglés, pesos 100–900. El texto sin fuente especificada la usa por defecto.
- `fonts.mono`: JetBrains Mono, adecuada para números y código; los caracteres chinos recurren a Noto Sans SC.

```tsx
import { fonts } from 'reelgraph';
layer('price', { /* … */ style: { fontFamily: fonts.mono } });
// en un componente: <div style={{ font: `700 28px ${fonts.mono}` }}>
```

Antes de exportar cada fotograma se espera a que terminen de cargarse los archivos de fuente que necesita su texto. Exportaciones repetidas en la misma máquina son idénticas píxel a píxel.
En Linux, el navegador de exportación fija el suavizado del texto (antialiasing en escala de grises, sin hinting) en lugar de seguir la configuración del sistema,
así que la misma versión de Chrome exporta resultados idénticos píxel a píxel en distintas máquinas Linux. Chrome en Mac y Windows usa cada uno su propia rasterización de texto:
glifos, composición y saltos de línea son iguales, pero el antialiasing de los bordes del texto puede diferir ligeramente.
Si asignas al texto una fuente instalada solo en tu ordenador, puede verse distinto en otra máquina, así que usa preferentemente `fonts.*`.
Ambas familias usan la SIL Open Font License.

### Subtítulos

```tsx
import { captions, track } from 'reelgraph';
import srt from './assets/talk.srt?raw';      // también se pueden leer directamente archivos .srt / .vtt

assets: {
  subs: captions([
    { start: 0.4, end: 2.8, text: '第一句' },    // los tiempos están en segundos
    { start: 3.4, end: 6.2, text: '第二句' },
  ]),
  talk: captions(srt),
},
tracks: {
  // subtítulos para todo el vídeo. x y w h es la zona de visualización (por defecto en la parte inferior de la imagen); style es el estilo del texto
  subs: track('subs', { style: { fontSize: 28 } }),
},
```

- Los subtítulos pueden ser una pista global (conectada a «Output», la salida) o una capa dentro de una escena (sigue a la escena, se puede arrastrar y animar con fotogramas clave).
- En el editor se pueden cambiar tiempo y texto línea a línea, añadir una línea en el cabezal e importar SRT / VTT; la zona de visualización de los subtítulos globales se arrastra directamente en el escenario.
- En la línea de tiempo cada subtítulo es un bloque de color: arrástralo para moverlo entero, arrastra sus extremos para cambiar el inicio o el final (con ajuste a fotogramas), y un clic lleva el cabezal a esa línea.
- Al exportar, los subtítulos se queman en la imagen y además se escribe junto al vídeo un `.srt` con el mismo nombre (con los tiempos convertidos a la línea de tiempo final), para reproductores o plataformas.
- Las líneas cambiadas a mano se conservan una a una según su «tiempo de inicio»: después de que la IA regenere los subtítulos, las líneas que cambiaste siguen siendo tu versión.

![Subtítulos](docs/subtitles.png)

### Fotogramas clave y transiciones

```tsx
scenes: {
  intro: scene({ duration: sec(3), layers: {
    logo: layer('logo', {
      x: 96, y: 250, w: 224, h: 88,
      // las claves son números de fotograma, contados desde el fotograma en que aparece la capa; escribe solo las propiedades que cambian
      keyframes: {
        0: { x: 96, scale: 1 },
        [sec(1)]: { x: 400, scale: 1.3, ease: 'outBack' },   // ease: cómo se llega a este fotograma clave
        [sec(2)]: { opacity: 0.2 },
      },
    }),
  } }),
  next: scene({
    duration: sec(4),
    transition: { type: 'fade', duration: sec(0.5) },   // cómo esta escena sustituye a la anterior
    layers: { /* … */ },
  }),
},
```

- Propiedades animables con fotogramas clave: `x` `y` `w` `h` `rotation` `opacity` `scale`. Cada propiedad solo cambia entre los fotogramas clave que la mencionan;
  las propiedades que ningún fotograma clave menciona conservan el valor propio de la capa.
- Suavizado `ease`: `inOutCubic` (por defecto), `outCubic`, `inCubic`, `linear`, `outBack`, `hold` (salta solo al llegar al punto), etc.
- Tipos de transición: `fade` `fadeBlack` `slideLeft` `slideRight` `slideUp` `slideDown` `wipe` `zoom`.
- **Durante una transición las dos escenas se reproducen a la vez**, así que el vídeo final se acorta en la duración de la transición; el sonido de la escena se adelanta con ella.
  El solapamiento ocupa como máximo la mitad de la más corta de las dos escenas. La transición de la primera escena no tiene efecto.
- Los fotogramas clave se guardan con el número de fotograma como clave, así que los ajustes manuales se conservan por fotograma clave y por propiedad: si arrastraste la posición en el segundo 1
  y luego el código cambia su escala, ambos cambios tienen efecto.

### Vídeo y audio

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
      // el vídeo es una capa del escenario; las unidades de media son segundos
      clip: layer('clip', { x: 96, y: 120, w: 1088, h: 480, media: { from: 2, volume: 0.3 } }),
      // sonido que solo suena en esta escena
      voice: audioLayer('voice', { start: sec(0.5), fadeOut: 0.3 }),
    },
  }),
},
// sonido para todo el vídeo
tracks: {
  music: track('music', { volume: 0.5, fadeIn: 1.5, fadeOut: 2 }),
},
```

En la vista previa, el vídeo y el sonido los dirige el cabezal: durante la reproducción corren libremente y se recolocan si se desvían; al pausar o arrastrar se detienen en el fotograma exacto.
Al exportar, la imagen hace seek fotograma a fotograma hasta su posición antes de capturarse; el sonido no pasa por el navegador: FFmpeg lo recorta, aplica fundidos y mezcla según el mismo plan de tiempos y lo empaqueta en el MP4.

Los formatos dependen de lo que pueda decodificar el navegador de exportación: MP4 (H.264/AAC) y WebM funcionan en Chrome;
un Chromium sin códecs patentados solo puede usar WebM. No escribas `<video>` / `<audio>` directamente en tus componentes:
no se sincronizan con la línea de tiempo y su sonido no llega al vídeo final.

### Locución automática a partir de los subtítulos

`npx reelgraph voiceover` envía cada línea de subtítulo del vídeo a un servicio de síntesis de voz, genera un MP3 y lo coloca en el momento en que empieza esa línea.
Admite Alibaba Cloud Model Studio (阿里云百炼; CosyVoice / Qwen-Audio-TTS) y OpenAI (`gpt-4o-mini-tts`); se configura en el `.env.local` del proyecto (ya incluido en `.gitignore`):

```bash
# Alibaba Cloud Model Studio: dirección del espacio de trabajo; vale cualquiera de las formas que da la consola (también la que incluye /compatible-mode/v1)
DASHSCOPE_API_KEY=sk-...
DASHSCOPE_BASE_URL=https://<WorkspaceId>.cn-beijing.maas.aliyuncs.com
# u OpenAI: OPENAI_API_KEY=sk-...
REELGRAPH_TTS_VOICE=longanyang          # opcional: voz (por defecto longanyang / coral)
REELGRAPH_TTS_MODEL=cosyvoice-v3-flash  # opcional: modelo
REELGRAPH_TTS_RATE=1.0                  # opcional: velocidad
REELGRAPH_TTS_INSTRUCTION=平稳清晰的讲解语气   # opcional: tono (aquí: «tono explicativo, sereno y claro»)
```

```bash
npx reelgraph voiceover --dry-run   # lista las líneas a sintetizar y su número de caracteres, sin llamar al servicio
npx reelgraph voiceover             # genera la locución en voiceover/
```

Después conéctala en `video.tsx`:

```tsx
import { voiceAssets, voiceTracks } from './voiceover/voiceover';
assets: { ...voiceAssets, /* … */ },
tracks: { ...voiceTracks, /* … */ },
```

- En `voiceover/script.json` cada línea tiene un `say`: el texto que se lee realmente, por defecto igual al subtítulo. Cambia números y símbolos por su lectura («0.355(11)» → «cero coma tres cinco cinco, con una incertidumbre de cero coma cero uno uno») y vuelve a ejecutarlo: solo se resintetizan las líneas cambiadas.
- Las líneas ya sintetizadas se guardan en caché en `voiceover/clips/` según su texto y la configuración de voz, para no pagar dos veces.
- Si la locución de una línea dura más que el intervalo hasta el siguiente subtítulo, el comando indica qué línea es y cuánto se pasa, y termina con código de salida 1: alarga la imagen, retrasa el subtítulo o acorta el `say`.
- Si después cambias los subtítulos o la duración de las escenas, `npx reelgraph check` avisa de que la locución ya no cuadra; basta con volver a ejecutar `voiceover`.
- La locución es voz sintética; al publicar, se recomienda indicarlo al final del vídeo o en la descripción.

## Diagramas paramétricos (ilustraciones para artículos)

`reelgraph/diagram` describe diagramas científicos con datos: las magnitudes físicas llevan unidades y las relaciones geométricas se calculan a partir de expresiones; una misma descripción puede exportarse como
SVG / PDF / PNG para enviar a una revista, o colocarse como recurso en un vídeo y animarse con el tiempo `t`. El texto de los diagramas y vídeos está por defecto en inglés (el idioma de las revistas); cuando haga falta se puede cambiar a chino u otros idiomas. El flujo completo de los datos a la ilustración del artículo y al vídeo explicativo está en `examples/showcase` (un experimento de dosis-respuesta, con pasos de demostración); un vídeo que presenta todas las funciones está en `examples/tour` (ese vídeo está hecho con ReelGraph). Los ejemplos completos están en `examples/figures` (oscilador de muelle, curva de oscilación amortiguada + puntos de datos CSV, fuerzas en un plano inclinado, carril inclinado con fotopuertas, péndulo de gran amplitud (ecuación diferencial), ajuste de oscilación amortiguada, y gráficos de datos: diagrama de Bode, histograma, decaimiento con banda de confianza, mapa de calor y equipotenciales del potencial de un dipolo eléctrico, y una figura de cuatro paneles).

```ts
import { attached, diagram, frame, ground, param, rect, spring } from 'reelgraph/diagram';

export const oscillator = diagram({
  label: '弹簧振子',
  size: { width: 120, height: 60, unit: 'mm' },          // tamaño de la figura final
  alt: '水平弹簧振子……',                                 // descripción accesible, se escribe en el SVG/PDF
  params: {
    k: param(20, 'N/m', { min: 1, max: 100, label: '劲度系数' }),
    m: param(0.5, 'kg'),
    A: param(3, 'cm', { show: 'cm' }),
  },
  derived: { omega: 'sqrt(k / m)', T: { expr: '2 * pi / omega', unit: 's' }, x: 'A * cos(omega * t)' },
  frames: { lab: frame({ origin: [12, 33], scale: '1 cm = 7 mm', yUp: true }) }, // coordenadas físicas → mm de página
  objects: {
    floor: ground({ frame: 'lab', from: [0, 0], to: ['14 cm', 0] }),
    block: rect({ frame: 'lab', center: ['6 cm + x', '1 cm'], size: ['2 cm', '2 cm'] }),
    spring: spring({ frame: 'lab', from: [0, '1 cm'], to: 'block.left', coils: 9, diameter: '0.8 cm' }),
  },
  checks: [attached('spring.end', 'block.left')],
});
```

Reglas de precisión (detalles en el documento de diseño):

- **Las dimensiones se comprueban al compilar**: en `'6 cm + x'`, `x` debe ser una longitud; un número sin unidad donde se espera una longitud (salvo 0) da error, indicando qué campo de qué objeto.
  Todos los errores se notifican de una vez antes de dibujar; nunca se dibuja una figura «más o menos».
- **Las curvas se muestrean de forma adaptativa**, con una desviación respecto a la curva real de no más de 0.01 mm; en discontinuidades y valores fuera del dominio se cortan, en lugar de unirse con una línea falsa.
- **Los datos CSV se conservan punto a punto**: `csv(text, { columns: { t: 's', x: 'cm' } })` analiza de forma estricta; cualquier celda que no sea un número o un número de columnas incorrecto se notifica con el número de línea del archivo;
  las pruebas convierten cada punto dibujado de vuelta a magnitudes físicas y lo comparan uno a uno con los datos originales.
- **Comprobaciones**: `holds('L0 - A > 1 cm')`, `attached`, `inside` (no sale de la imagen), `noOverlap` (las anotaciones no se solapan). No solo se ejecutan sobre la imagen actual:
  - **Todo el intervalo de tiempo**: las comprobaciones que dependen de `t` se evalúan durante todo el tiempo en que aparece el diagrama. Además del muestreo uniforme, se busca con detalle el momento de menor margen entre cada par de muestras,
    de modo que también se encuentran fallos más cortos que el intervalo de muestreo, y el momento del fallo se precisa a 1 ms.
  - **Todo el rango de valores**: se comprueba dentro del rango min–max de los parámetros, incluyendo el valor actual, las esquinas del rango y 64 conjuntos de valores aleatorios con semilla fija,
    con el mismo resultado cada vez. Al fallar se indica la combinación concreta de parámetros, por ejemplo «con longitud natural del muelle L0 = 4.0 cm y amplitud A = 5.0 cm: el muelle se comprime por completo».
    Los parámetros que aparecen en las comprobaciones deben tener min–max.
- **Puntos sobre una trayectoria**: `pointOn('rail', 's')` coloca un punto en la fracción s de la longitud del contorno de otro objeto (línea, polilínea, rectángulo, círculo, arco, suelo, curva).
- **Repetición**: `repeat({ of: line({...}), count: 'n', step: ['gap', 0] })`. El número y la separación siguen siendo parámetros; los anclajes son `name` y `name_k`.
- **Figura estroboscópica**: `snapshots: { at: ['0 s', 'T/4', 'T/2'] }`: en la exportación estática superpone esos instantes en una sola figura, los más tempranos más tenues, y los objetos inmóviles se dibujan una sola vez.
- En el texto, `{T in s:.2f}` inserta un valor (redondeado, con U+2212 como signo menos y un espacio fino entre número y unidad); `$…$` es una fórmula TeX (MathJax).

### Simulación numérica: ecuaciones diferenciales y ajuste de parámetros

```ts
odes: {
  swing: ode({
    init: { theta: 'theta0', omega: '0 rad/s' },
    rates: { theta: 'omega', omega: '-g / L * sin(theta)' },   // sin aproximación de ángulo pequeño
    to: '4.2 s',
    events: { T: { when: 'omega', direction: 'down' } },       // instante en que ω pasa de positivo a negativo = periodo
  }),
},
fits: {
  damp: fit({ data: 'run', x: 't', y: 'x', sigma: 'dx', model: 'A * exp(-gamma * t) * cos(omega * t + phi)',
              params: { A: '2 cm', gamma: '0.5 s^-1', omega: '4 rad/s', phi: '0 rad' } }),
},
```

- **Ecuaciones diferenciales ordinarias**: Dormand–Prince 5(4), rtol = 1e-10 por defecto; las variables de estado en cualquier instante se interpolan con la salida continua; los instantes de los eventos se hallan con el método de Brent.
  Cada figura con ecuaciones diferenciales recibe automáticamente una comprobación más: se recalcula con una tolerancia diez veces menor y la diferencia en la figura no puede superar 0.01 mm.
  Si el paso se reduce por debajo de la resolución temporal, la tasa de cambio no es un número finito, t sale del intervalo de integración o un evento no ocurre, se da un error indicando dónde, en vez de dibujar una figura aproximada.
  `plot({ fn: 'theta', var: 't', range })` dibuja la solución en función del tiempo.
- **Ajuste de parámetros**: Levenberg–Marquardt (resuelve la ecuación amortiguada con QR de Householder, sin formar JᵀJ); en los conjuntos de datos de dificultad baja y media de NIST StRD
  alcanza los valores certificados (al menos 6 cifras significativas) desde ambos puntos de partida; si no converge o los parámetros no se pueden determinar (los datos no los distinguen), da un error en lugar de una incertidumbre engañosamente pequeña.
  Con una columna σ la incertidumbre se calcula según σ; sin ella se escala con el χ² reducido (las mismas dos convenciones que `absolute_sigma` de SciPy); `{damp:method}` indica en la figura cuál se usó (en inglés; en figuras en chino, `{damp:method_zh}`).
  `{gamma in 1/s:u}` se escribe como `0.452(7) 1/s` (la incertidumbre se redondea a 1–2 cifras según las reglas del Particle Data Group).
  `plot({ fit: 'damp' })` dibuja la curva ajustada, `points({ …, residual: 'damp' })` los residuos, `points({ …, yerr: 'dx' })` las barras de error.
- **Funciones especiales**: `ellipk(m)`, `ellipe(m)` (parámetro m = k²), `besselj0`, `besselj1`, `fresnelc`, `fresnels`,
  comparadas con valores de referencia de mpmath con 50 dígitos: error relativo ≤ 1e-12 (para las funciones de Bessel cerca de sus ceros, error absoluto ≤ 1e-15).

### Gráficos de datos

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

- **Sistemas de coordenadas de datos**: `frame({ box, x: { range, log? }, y: { range, log? } })`; los datos se dibujan dentro de box. Colocando otro sistema de coordenadas sobre el mismo box
  y escribiendo `side: 'right'` en `axes` se obtiene un segundo eje vertical a la derecha. Las posiciones en ejes logarítmicos difieren de un cálculo log10 independiente en no más de 1e-9 mm (comprobado por las pruebas);
  las marcas principales están en potencias enteras de 10 y las secundarias en los múltiplos 2…9; si el rango no llega a un orden de magnitud, en los múltiplos 1, 2 y 5.
- **Los datos no se recortan en silencio**: si puntos de datos, bandas de error o barras caen fuera del rango de coordenadas, o son ≤ 0 en un eje logarítmico, se da un error indicando el objeto y la fila;
  solo las curvas de funciones (`plot`, bandas de error de funciones, curvas de nivel) se cortan en el borde del marco.
- **Leyendas**: `legend({ at, entries: [{ of, text }] })`; cada entrada debe corresponder a un objeto dibujado, y el color, grosor de línea, trazo discontinuo y marcador de la muestra coinciden con los del objeto.
- **Bandas de error** `band` (columnas de datos lo/hi, o dos funciones), **gráficos de barras** `bars` (con barras de error opcionales), **histogramas** `histogram`
  (intervalos `[a, b)`, el último incluye su extremo derecho; los valores fuera de los intervalos dan error con su número; con `density: true` el área total es 1; las pruebas comprueban los recuentos intervalo a intervalo).
- **Mapas de calor** `heatmap` (función o datos en rejilla regular) + **barra de color** `colorbar` + **curvas de nivel** `contour`: el color de cada celda es la entrada de la escala de color correspondiente al valor en su centro
  (las escalas viridis, cividis, magma, coolwarm y gray se toman de matplotlib); los valores fuera de `range` dan error indicando los valores mínimo y máximo reales,
  así que la barra de color siempre cubre todos los valores de la figura; las curvas de nivel se encuentran con marching squares, luego se proyectan sobre la isolínea siguiendo el gradiente y se densifican hasta diferir de la curva real en no más de 0.01 mm.

- **Figuras de varios paneles**: `panels({ box, rows, cols, gap })` calcula de una vez los marcos de todos los paneles, con los bordes izquierdo y derecho de una misma columna y los superior e inferior de una misma fila perfectamente alineados;
  `x: { same: 'a' }` hace que un panel comparta el eje de otro (mismo rango, escala logarítmica y cortes); `labels: false` en los paneles interiores quita los números de marca repetidos;
  `panelLabels` escribe a, b, c alineadas a la izquierda por columna y con la misma línea base por fila (por defecto 8 pt en negrita minúscula, según las normas de Nature; los preajustes de revista lo comprueban).
- **Bandas de confianza del ajuste**: `band({ fit: 'damp', level: 0.95 })`, con anchura k·√(gᵀCg) (g es la derivada del modelo respecto a los parámetros y C la covarianza);
  sin σ, k es el cuantil de la distribución t con ν grados de libertad; con σ, el cuantil de la normal; también se puede escribir directamente `sigma: 1`.
  Los cuantiles de las distribuciones t y normal están implementados en el propio proyecto y difieren de los valores de referencia de mpmath con 50 dígitos en no más de 1e-12; la banda de confianza de un ajuste lineal se comprueba punto a punto con la solución cerrada.
- **Diagramas de caja**: los cuartiles usan interpolación lineal (igual que numpy y R por defecto), los bigotes siguen la regla de Tukey de 1.5 veces el rango intercuartílico y el resto se dibuja como valores atípicos;
  los grupos vienen de una columna de texto y cada grupo debe estar listado, o se da un error, de modo que no se omiten datos en silencio. `categories` en un eje escribe los nombres de los grupos en 1, 2, …
- **Ejes cortados**: `y: { range: [0, 100], breaks: [[15, 80]] }`; todos los tramos tienen la misma escala y se dibujan líneas oblicuas a ambos lados del corte;
  los datos que caen en el corte dan error, y las barras y líneas que lo cruzan se cortan con precisión a ambos lados.

Exportación:

```bash
npx reelgraph figure                      # exporta todos los diagramas del proyecto: figures/<id>.svg y .pdf
npx reelgraph figure oscillator --format svg,pdf,png --dpi 600 --strict
```

- **SVG**: texto y fórmulas se convierten en contornos y se ven igual en cualquier ordenador.
- **PDF**: vectorial puro; el texto del cuerpo **se conserva como texto** (las fuentes incluidas se incrustan como subconjuntos TrueType, por lo que se puede copiar y buscar; revistas como Nature piden no convertir el texto en contornos),
  y las fórmulas son contornos. La página tiene exactamente el tamaño de la figura.
- **PNG**: se genera según `--dpi`, con la resolución indicada en el archivo; tamaño en píxeles = milímetros ÷ 25.4 × dpi.
- Con preajustes de revista como `preset: 'nature-single'`, la exportación comprueba la anchura, la altura máxima, el tamaño de letra, el número de tamaños distintos, el grosor de línea y las letras de los paneles. Existen
  Nature (89 / 120–136 / 183 mm; letras de panel de 8 pt en negrita minúscula), Science (según la guía de figuras de 2025: 90 / 183 mm, texto de 6–9 pt, como máximo 3 tamaños de letra,
  letras de panel de 10 pt en negrita mayúscula; las antiguas tres columnas de 57 / 121 / 184 mm son `science-legacy-1/2/3`), Cell (85 / 114 / 174 mm, texto de 6–8 pt,
  líneas de 0.5–1.5 pt, letras de panel mayúsculas), Elsevier (90 / 140 / 190 mm) e IEEE (88.9 / 182 mm); los valores y sus fuentes están en `src/core/diagram/presets.ts`.
- El texto latino y las letras griegas de la figura usan por defecto Arimo (una fuente libre con exactamente las mismas anchuras que Arial), y el chino, Noto Sans SC (思源黑体). Las tres revistas exigen una fuente sans serif estándar como Arial o
  Helvetica; el nombre de la fuente incrustada en el PDF no es "Arial", así que si la redacción exige estrictamente ese nombre, hay que sustituirla en el software de maquetación.
  También se puede cambiar a la serif Source Serif 4, a Carlito (con las mismas anchuras que Calibri) o a Source Sans 3 (`style.family`; véanse las figuras de resumen del método en «Esquemas: diagramas de flujo y líneas de tiempo» más abajo).
  Con `--strict`, si falla cualquier comprobación (incluidas las de todo el rango de valores), no se escribe ningún archivo.

Cada figura tiene además dos revisiones automáticas (basadas en el enfoque de dos skills de código abierto, nature-figure y scientific-visualization, y reimplementadas sobre la geometría de ReelGraph):

- **Colisiones de texto** (comprobación; si no pasa, falla): texto atravesado por líneas de otro objeto, solapado con otro texto o fuera del área de la figura. Para un texto que realmente debe ir sobre una línea
  (por ejemplo, escrito a lo largo de una cota), escribe `overlap: true` en ese objeto.
- **Colores** (sugerencia, no cuenta como fallo): contraste del texto sobre fondo blanco inferior al 4.5:1 de WCAG; dos series de datos distinguidas solo por el color cuya diferencia de luminosidad en escala de grises es ΔL* < 10,
  o cuya ΔE < 10 tras simular daltonismo rojo-verde según Machado 2009. No se avisa si ya se distinguen por trazo discontinuo o marcadores distintos.

Pasar los valores de un diagrama a un programa externo (por ejemplo, animaciones de Manim):

```bash
npx reelgraph values pendulum --at 1 --out manim/pendulum.json   # para cada magnitud: valor SI, valor en la unidad de visualización, unidad y nombre
```

El MP4 renderizado por Manim se coloca en una escena como recurso `video()`, usando el mismo conjunto de valores que el diagrama.

### Composición: maquetación automática de varios paneles

En una figura de varios paneles no hace falta calcular a mano la posición de cada marco de coordenadas. Escribe una rejilla y asigna una celda a cada sistema de coordenadas con `cell`:

```ts
layout: { cols: [2.6, 1, 1.5], rows: [1, 1], gap: [4, 4],
          cells: { a: [0, 0, 2, 1], b: [0, 1], c: [1, 1], d: [0, 2, 2, 1] } },   // [fila, columna, filas que abarca, columnas que abarca]
frames: {
  whole: imageFrame(nuclei, { cell: 'a' }),
  quant: frame({ cell: 'd', x: { range: [...] }, y: { range: [...] } }),
}
```

ReelGraph maqueta primero con márgenes estimados; una vez cargadas las fuentes, mide lo que cada celda dibuja fuera de su zona de datos (números de marca, títulos de eje, barras de color, letras de panel)
y vuelve a maquetar hasta que nada cambia. Lo que se alinea es la propia zona de datos: los bordes izquierdo y derecho de los marcos de una misma columna coinciden exactamente, igual que los superior e inferior de una misma fila, y las celdas con el mismo peso
tienen zonas de datos del mismo tamaño; las columnas que solo contienen imágenes toman su anchura de la altura de fila y de la proporción de la imagen, de modo que la imagen llena exactamente la celda. Si algo no cabe, se da un error indicando cuánto espacio necesitan las etiquetas.
Los títulos del eje y de una misma columna y los del eje x de una misma fila también se alinean en la misma posición. Ejemplos en `examples/figures/panels.ts` y `micrograph.ts`.

### Nombres junto a las curvas y flechas indicadoras

`directLabels` escribe los nombres al final de las curvas (en el color de la curva); los nombres demasiado juntos se separan por orden y se les añaden líneas guía, lo que puede sustituir a una leyenda;
`callout` dibuja una nota con flecha y, por defecto, busca entre ocho direcciones (alargando la flecha si no basta) la primera posición que no pisa líneas ni texto.
Ejemplo en `examples/figures/kinetics.ts`.

### Selección de filas, agrupación y marcadores

Los datos de una misma tabla ya no tienen que dividirse en varios archivos: `where` selecciona filas por una columna de texto (nombre de grupo) o por un intervalo de una columna numérica (con unidades, extremos incluidos), y sirve para dispersión, líneas,
bandas, barras, diagramas de caja, significación y ajustes; `by` dibuja dispersión, líneas, bandas o barras como varias series por grupo, un color por grupo, con las líneas de cada grupo separadas; en la leyenda,
`{ of: 'pts' }` lista todos los grupos. En los diagramas de caja cada grupo puede tener su propio color de borde y de relleno; los puntos de dispersión pueden tomar el color de una escala según un valor (`colorBy`), acompañados de una barra de color.
Hay marcadores de círculo, cuadrado, rombo, triángulo hacia arriba y hacia abajo, estrella (los marcadores rellenos tienen la misma área), aspa y signo más; `edge` añade un contorno y `fill: 'none'` da marcadores huecos.
Los títulos de eje pueden partirse en líneas con `\n`, `hidden: true` oculta un eje entero y las leyendas pueden tener título. Ejemplos en `examples/replicas`.

### Texto, recuadros insertados y letras de panel

Escribir `<i>E. coli</i>` en un texto lo pone en cursiva (nombres de especies y genes, con Arimo Italic); los caracteres que faltan en la fuente latina incluida, como ‰, se toman automáticamente de Noto Sans SC.
Los números de marca pueden agruparse por miles: escribe `format: ','` en el eje, o pon una coma delante del formato (`',.0f'` → 12,500). Si los nombres de categoría son demasiado largos, `rotate: 45` los inclina,
y `groups` dibuja corchetes de grupo bajo las categorías con el nombre del grupo. Un recuadro insertado (inset) es un sistema de coordenadas colocado dentro del marco de otro: `frame({ inset: { in: 'a', box: [izquierda, arriba, ancho, alto] } })`;
los cuatro números son fracciones del marco padre; `imageFrame(img, { inset })` fija la altura según la proporción de la imagen. `panelLabels` puede indicar con `letters` la letra de cada panel (por ejemplo a, b, c, f, g);
`colorbar({ frame, of })` sin box se coloca a la derecha de ese sistema de coordenadas y cuenta en la maquetación de la rejilla. Ejemplos en `examples/replicas`.

### Elementos de gráfico, unidades e intervalos de confianza

Los puntos de dispersión pueden llevar barras de error horizontales (`xerr`); `summary` dibuja sobre la dispersión la media ± SD / SEM / IC del 95 % o la mediana y el rango intercuartílico; `band` con solo `hi` es el área bajo la curva;
`span` colorea toda la columna de un intervalo de x (o y); `step` en `dataLine` dibuja líneas escalonadas; `with` en una entrada de leyenda dibuja juntos línea y marcador; `directLabels` también puede rotular líneas de datos.
Un extremo de `line` fuera del marco en un sistema de coordenadas de gráfico da error (`clip: true` lo recorta al marco). Nuevas unidades: %, ‰, ppm, mrad, counts, ka/Ma, mAh, etc.,
que pueden escribirse con espacios como en las revistas (`mA cm^-2`); `degC` es una temperatura absoluta, y las diferencias de temperatura (intervalos de marca, columnas de error) deben escribirse en K. Las expresiones tienen `step`, `if`, `piecewise` y funciones hiperbólicas.
Los parámetros ajustados pueden escribirse como intervalo de confianza: `{k in unit:ci}` → “47.2 (95% CI 46.1 to 48.7)”, con el cuantil t según los grados de libertad del ajuste.
Si un recuadro insertado tapa datos de su sistema de coordenadas, la comprobación automática falla; los avisos de color solo comparan series del mismo panel o de la misma leyenda.

### Tipografía de fórmulas, tablas, integrales y facetas

Las fórmulas `$…$` se componen por defecto con la fuente del texto (símbolos en cursiva al estilo Arial, números y `\mathrm` en redonda, como en las revistas); `\frac`, `\sqrt` y similares siguen pasando por TeX;
`style.math: 'tex'` lo hace todo con TeX. `table` dibuja una tabla dentro de la figura cuyas celdas son marcadores de posición tomados del modelo; las columnas numéricas se alinean por el punto decimal y solo hay tres líneas horizontales;
`{x in V:#.2f}` escribe solo el número, sin unidad. En las expresiones se puede escribir `integral(f, x, a, b)`, e `integrals` integra con exactitud curvas tabuladas (y el producto de dos curvas).
`facets` escribe una sola vez paneles repetidos (un panel por grupo, numerados `key·grupo`); `brace` dibuja anotaciones con llaves o corchetes; las letras de panel pueden apuntar directamente a un sistema de coordenadas.

### Mapas, degradados y esquemas tridimensionales

Los sistemas de coordenadas de mapa admiten cinco proyecciones: equirrectangular, Robinson, Mollweide, Albers de áreas iguales y azimutal de áreas iguales de Lambert (comprobadas punto a punto con PROJ); la longitud y la latitud son las coordenadas de datos;
`geo` dibuja fronteras y costas de Natural Earth (incluidas en el paquete, 1:110m y 1:50m, dominio público) o tu propio GeoJSON, y puede colorear según datos (las proyecciones que no conservan áreas generan un aviso); `graticule` dibuja la retícula de meridianos y paralelos.
Los objetos esquemáticos pueden usar degradados lineales; los objetos que representan datos, no. Nueva escala de color turbo; jet solo se puede usar escribiendo `acknowledge: 'rainbow'`.
`scene3d` dibuja vistas explosionadas isométricas: prismas rectangulares (que pueden tener agujeros), cilindros, conos y discos, con contornos exactos, ocultación según la línea de visión y desplazamientos de explosión que pueden ser parámetros,
y puede comprobar que las piezas se tocan y que, una vez separadas, no se solapan. Ejemplo en `examples/figures/explode.ts`.

### Esquemas: diagramas de flujo y líneas de tiempo

`node` es un recuadro generado según el tamaño de su texto (esquinas redondeadas, rectas, elipse o cápsula) que puede colocarse justo al lado de otro con `after` / `below`, etc.;
`connector` une el contorno de un recuadro con el de otro, en línea recta, `elbow` (una línea horizontal si están lado a lado, si no dos giros en ángulo recto) o `corner` (un solo giro, entrando por arriba o por abajo).
Las líneas de tiempo se dibujan en un sistema de coordenadas cuyo eje x es el tiempo (se pueden usar unidades como `d` o `week`): `intervals` dibuja fases de tratamiento y `events` marca momentos como la administración o la toma de muestras;
las anotaciones solapadas se desplazan automáticamente una fila; los tiempos fuera del eje dan error. Ejemplo en `examples/figures/protocol.ts`.

No dibujes todas las figuras de resumen del método con el mismo aspecto: `look('latex')`, `'office'`, `'bold'`, `'blocks'`, `'bands'`, `'mono'` y `'sketch'` son cada uno un estilo de dibujo
(fuente, tamaño de letra, grosor de línea, forma de los recuadros, colores); elige uno según el campo del artículo, escríbelo en `style` y toma los rellenos de su `palette`; `style.defaults` permite además cambiar los valores por defecto por tipo de objeto.
`style: { family: 'serif' }` usa una fuente serif (Source Serif 4, con fórmulas en TeX), `'carlito'` usa Carlito, con las mismas anchuras que Calibri, y `'sourcesans'` usa Source Sans 3 (de la misma familia que Myriad, la fuente por defecto de Illustrator); estas dos últimas usan su propia cursiva en las fórmulas.
Las fotos, fotogramas de vídeo e imágenes renderizadas de un diagrama de flujo se colocan en nodos: `node({ image: '名字', width })` (`'名字'` = «nombre»); si aún no hay imagen, `placeholder: 'photo'` reserva el sitio y `check` recuerda sustituirla. `stages` colorea en la capa más baja columnas enteras por fase y escribe el nombre de la fase abajo,
lo que puede sustituir a los recuadros de agrupación discontinuos. `check` señala lo que en la figura parece generado por máquina: firmas dentro de la figura, demasiadas frases explicativas, demasiados recuadros discontinuos, tamaños de letra sin jerarquía.

### Iconos (Bioicons)

`npx reelgraph icons search mouse` busca iconos en [Bioicons](https://bioicons.com); `npx reelgraph icons add <nombre>`
guarda el SVG en `icons/` del proyecto, anota en `icons/icons.json` la licencia, el autor, la fuente y la extensión de la parte con color (`crop`, que recorta los márgenes vacíos),
e imprime el código de declaración. En la figura se coloca con `icon({ icon, at, width, text })`; puede ir a continuación de otro icono o recuadro con `after` y unirse con `connector`.
Antes de usarse, los iconos se reescriben según una lista blanca: las hojas de estilo se integran en los elementos, los id se renombran y las referencias solo pueden apuntar dentro del icono; los iconos con texto, mapas de bits, filtros o enlaces externos se rechazan.
De los 2503 iconos CC0 / CC BY / MIT / BSD de Bioicons, los 2132 utilizables se compararon píxel a píxel en Chrome antes y después de la limpieza: 2131 son idénticos y 1 difiere como máximo en 1/255.
Los iconos CC BY, MIT y BSD requieren atribución: `{icons:credit}` escribe la atribución en el formato que pide Bioicons, y la exportación avisa si falta; los iconos de compartir igual (CC BY-SA) no se añaden por defecto.
Ejemplo en `examples/figures/workflow.ts`.

### Marcas de significación

`significance` realiza pruebas por pares con los mismos datos de la figura (t de Welch / Student / pareada, U de Mann–Whitney, prueba de rangos con signo de Wilcoxon), con corrección opcional de Bonferroni,
Holm o BH, y dibuja corchetes sobre los datos con el valor P exacto (o asteriscos). Los valores P se comparan con los resultados de scipy, con un error relativo inferior a 1e-10.
Si los corchetes no caben, se da un error indicando el límite superior de y con el que caben; `{sig:method}` escribe el método usado (en inglés; en figuras en chino, `{sig:method_zh}`).
Cuando la prueba no puede hacerse aquí (modelos mixtos, pruebas post hoc en R), `p` puede leer los valores P de una tabla exportada por otro programa, y entonces `method` debe indicar el método;
cada fila de la tabla debe corresponder a un corchete dibujado. Si un diagrama de caja muestra además todos los puntos de datos, escribe `outliers: false` para que los valores atípicos no se dibujen dos veces (la exportación lo avisa).
Ejemplo en `examples/figures/stats.ts`.

### Imágenes de microscopía y fotografías

Un diagrama puede contener imágenes de mapa de bits (PNG, JPEG, TIFF, incluidas de 16 bits y de coma flotante):

```ts
import dapiTif from './images/nuclei.tif?inline';
const dapi = image(dapiTif, { pixelSize: '0.2 um' });          // debe coincidir con la calibración de ImageJ del archivo
frames: { a: imageFrame(dapi, { at: [5, 6], width: 56 }) }      // la altura se calcula según la proporción de la imagen; region selecciona una parte
objects: {
  pic: picture({ frame: 'a', channels: [{ image: 'dapi', color: 'blue', range: [100, 2600] }] }),
  bar: scaleBar({ frame: 'a', length: '20 um' }),              // longitud exacta calculada a partir del tamaño de píxel
  box: zoom({ frame: 'a', to: ['b', 'c'] }),                    // recuadro y líneas de la zona ampliada
}
```

El sistema de coordenadas de la imagen usa µm (o píxeles) con y hacia abajo, y las anotaciones y flechas caen directamente sobre los píxeles correspondientes. El rango de visualización es solo un mapeo lineal, uniforme en toda la imagen.
Estirar sin mantener la proporción, salirse de la imagen o un tamaño de píxel que no coincide con la calibración del archivo dan error; la exportación avisa de imágenes por debajo de 300 ppi y de texto con
contraste insuficiente respecto a los píxeles de debajo. Ejemplo en `examples/figures/micrograph.ts`.

### Skill para asistentes de IA

El proyecto incluye la skill `reelgraph-figure` (`.claude/skills/` para Claude Code, `.agents/skills/` para Codex y otros), que explica el proceso de dibujar figuras científicas:
escribir primero la conclusión en una frase y el reparto de los paneles, elegir el preajuste según la revista, leer y entender cada mensaje de comprobación y corregirlo correctamente, exportar el PDF y cómo conectar con Manim. El panel de IA del editor
(modelo integrado, Claude Code, Codex) la usa. `CLAUDE.md` tiene una sola línea, `@AGENTS.md`, para que Claude Code lea las mismas instrucciones.
Los archivos fuente de la skill están en `skills/` del repositorio; tras modificarlos, ejecuta `node scripts/sync-skills.mjs` para sincronizarlos con la plantilla y los ejemplos.

### Animación de diagramas

Cuando un diagrama se coloca en un vídeo, la capa decide qué tramo de tiempo del diagrama se muestra y a qué velocidad:

```ts
layer('oscillator', {
  x: 40, y: 20, w: 1200, h: 680,
  time: { from: 0, speed: 0.5 },          // t = from + speed × número de fotograma / fps: cámara lenta a media velocidad
  keyframes: {                             // los parámetros también admiten fotogramas clave (en sus propias unidades), con el mismo suavizado
    0: { params: { A: 0 } },
    60: { params: { A: 0.03 }, ease: 'outCubic' },
  },
})
```

- Cualquier fotograma del vídeo coincide geométricamente por completo con la exportación estática en el mismo instante t. Las pruebas comparan fotograma a fotograma los datos de los trazados, y comparan píxel a píxel un fotograma del MP4 codificado con la figura estática del mismo instante.
- Los valores de los fotogramas clave deben estar dentro del rango de valores del parámetro. Las comprobaciones de todo el intervalo de tiempo usan el valor que dan los fotogramas clave en cada instante.
- Los parámetros controlados por fotogramas clave aparecen en la vista del diagrama marcados como «keyframes» (fotogramas clave), muestran el valor del instante actual y no se pueden arrastrar.

### Editar diagramas en el editor

Haz doble clic en una capa de diagrama en «Stage» (Escena), o en un recurso de diagrama en «Flow» (Flujo), para entrar en la vista «Diagram» (Diagrama):

- **Arrastre directo**: el resultado de arrastrar es **resolver un nuevo valor para un parámetro**; lo que se escribe en la capa de lienzo es el parámetro, no coordenadas, y una expresión como `L0 + x + 1 cm` no se convierte en un número.
  Por ejemplo, al arrastrar el bloque cambia la amplitud A. Si un objeto depende de varios parámetros, en el primer arrastre se pregunta cuál cambiar y después se recuerda; también se puede indicar directamente en el código con `drag: 'A'`.
  - Resolución: las relaciones lineales se resuelven directamente de forma exacta; en las no lineales se toma la solución más cercana al valor actual, de modo que el arrastre es continuo y no salta a otra rama.
  - El resultado se ajusta al `step` del parámetro y se queda dentro de min–max.
  - Si una comprobación se cumple al empezar el arrastre y fallaría al seguir arrastrando, el arrastre se detiene justo donde todavía se cumple y se indica qué comprobación lo impidió; mantén Alt para sobrepasarla.
  - Si en el instante actual la posición no depende de ese parámetro (por ejemplo, cos(ωt + φ) = 0), no se cambia nada y se sugiere elegir otro instante.
  - Para un objeto que no depende de ningún parámetro (por ejemplo, una anotación con coordenadas fijas), el arrastre cambia directamente sus números de coordenadas, con las mismas unidades y precisión de 0.01 mm.
- **Panel de parámetros**: cada parámetro tiene un campo de entrada y un control deslizante, y se edita en su unidad de visualización (por ejemplo, cm). Los parámetros cambiados a mano muestran el valor del código y se revierten con un clic.
- **Panel de objetos**: selecciona un objeto para editar directamente su expresión. Mientras una expresión a medio escribir no sea válida, la imagen conserva su último estado válido y se listan los errores y su posición.
- **Panel de comprobaciones**: lista tres niveles de comprobaciones: instante actual, todo el intervalo de tiempo y todo el rango de valores. Al pulsar un fallo, el lienzo salta al instante del error y resalta en rojo los objetos implicados;
  los fallos dentro del rango de valores permiten previsualizar esa combinación de parámetros (sin cambiarlos) o adoptarla con un clic.
- **Exportación**: el botón «Export SVG / PDF / PNG» de la vista da el mismo resultado que `reelgraph figure`; los archivos se escriben en `figures/`.

## Consolidar: escribir la capa de lienzo de vuelta en el código

No hay ningún problema en conservar siempre la capa de lienzo: forma parte del diseño. Pero cuando quieres que el código vuelva a ser la única fuente de verdad (por ejemplo, para un traspaso, para una revisión de código,
o porque se han acumulado demasiados ajustes):

```bash
npm run bake -- --dry-run   # solo muestra lo que ocurriría
npm run bake                # escribe
```

O pulsa «Bake into code» (Consolidar en el código) en «Edits» (Registro de ajustes) del editor. Esto:

1. Encuentra `defineVideo({...})` y, siguiendo los literales de objeto y las llamadas como `scene()` y `layer()`, localiza la posición en el código fuente que corresponde a cada ajuste.
2. Donde puede localizarlo, **cambia solo ese valor** y deja intacto el resto del archivo (el `x: 96` junto a `duration: sec(4)` pasa a ser `x: 183`).
3. Donde lo impiden constantes compartidas, claves que solo se conocen en tiempo de ejecución, etc., reescribe entera la capa o el recurso correspondiente, manteniendo la forma original de escribir las partes que no cambian.
4. Lo que de verdad no se puede escribir (por ejemplo, escenas generadas con `.map()`) se queda tal cual en `canvas.json`, y se te indica el motivo.

**Se garantiza que el vídeo final no cambia**: tras escribir, se vuelve a evaluar el nuevo código y «la diferencia entre el nuevo código y el vídeo final original» pasa a ser el nuevo `canvas.json`.
Así que, aunque alguna reescritura no salga bien, lo peor que puede pasar es que ese punto no quede consolidado. Las posiciones de los nodos en el lienzo de flujo no tienen código correspondiente y siempre se quedan en la capa de lienzo.

La consolidación reescribe archivos de código fuente, así que se recomienda hacer antes un commit en git y revisar después `git diff`.

![Consolidar](docs/bake.png)

## Uso con IA

La capa de código está hecha para que la escriba una IA. Las dos formas de uso se pueden combinar:

**El asistente de IA del editor.** Pulsa «AI assistant» (Asistente de IA) arriba a la derecha y describe el cambio en una frase, por ejemplo «cambia el título inicial a Nuevo lanzamiento y hazlo un poco más grande».
La IA modifica directamente `video.tsx` y `components/`, y después se comprueba automáticamente: se carga el código y se dibuja cada escena. Si no pasa, el problema se devuelve a la IA para que lo corrija
(como máximo tres rondas); cuando pasa, el editor se recarga una vez y se queda en la misma escena, el mismo fotograma y las mismas capas seleccionadas.

Para los diagramas, la comprobación automática es más estricta. Cuando con una frase pides a la IA que dibuje «un oscilador de muelle y genere una animación de movimiento armónico simple», tienen que pasar los tres niveles de comprobación siguientes para que la IA dé el trabajo por terminado:

- las comprobaciones en un instante estático;
- las comprobaciones de cada parámetro en todo su rango de valores;
- las comprobaciones durante todo el intervalo de tiempo en el vídeo (según la velocidad y los fotogramas clave de la capa).

Si falla, se pasa a la IA la combinación concreta de parámetros o el instante, por ejemplo «con L0 = 4.0 cm y A = 5.0 cm, el muelle se comprime por completo», para que reduzca el rango de valores o modifique la figura.

- El mensaje incluye lo que estás viendo (vista, escena, capas seleccionadas, cabezal), así que puedes decir «este título» o «haz que la capa seleccionada entre deslizándose desde la izquierda».
- Debajo de cada modificación aparecen los archivos cambiados y «Undo this change» (Deshacer este cambio), que restaura con un clic el estado anterior. Mientras se está modificando, se puede detener en cualquier momento.
- La IA solo puede cambiar archivos de código del proyecto, no `canvas.json`, `package.json` ni `.env`, así que no sobrescribe tus ajustes manuales.
- La conversación se guarda en el servidor de desarrollo local, así que recargar la página no la pierde; se borra al reiniciar `reelgraph dev`.

Configurar el modelo: crea `.env.local` en la carpeta del proyecto (ya incluido en `.gitignore`, no se sube al repositorio), escribe una de las dos opciones siguientes y reinicia `npm run dev`.

```bash
# Claude
ANTHROPIC_API_KEY=sk-ant-...
# REELGRAPH_AI_MODEL=claude-sonnet-5-5      opcional; es el valor por defecto

# o cualquier API compatible con OpenAI: OpenAI, DeepSeek, Qwen (通义千问), Kimi, servicios de modelos locales…
OPENAI_API_KEY=sk-...
OPENAI_BASE_URL=https://api.deepseek.com/v1
REELGRAPH_AI_MODEL=deepseek-chat
```

También se pueden usar variables de entorno con el mismo nombre. Si hay ambas claves, se usa Claude por defecto; `REELGRAPH_AI_PROVIDER=openai` cambia a la otra.
La clave solo la usa `reelgraph dev` en tu ordenador y nunca se envía al navegador; el modelo debe admitir llamadas a herramientas (function calling).
La demo empaquetada en un único archivo no tiene asistente de IA.

**Usar Claude Code o Codex instalados en tu ordenador, sin configurar otra clave de API.** Bajo el título del panel puedes elegir «Who edits» (Quién hace los cambios): «API», Claude Code en este ordenador o Codex en este ordenador.
Con cualquiera de los dos últimos, `reelgraph dev` inicia en la carpeta del proyecto el `claude` (`claude -p`) o `codex` (`codex exec`) que ya tienes instalado y con sesión iniciada,
y le pasa tu mensaje y el estado del editor; el uso se carga a la cuenta o al plan con el que ha iniciado sesión, y ReelGraph no toca la cuenta ni los tokens.

- Modifica los archivos directamente; al terminar, ReelGraph compara qué archivos cambiaron y ejecuta las mismas comprobaciones; si no pasan, le devuelve el problema en la misma conversación (como máximo tres rondas) y después recarga el editor.
  Deshacer, detener y continuar la conversación funcionan igual que con la API.
- A Claude Code solo se le permite leer y escribir archivos y ejecutar `npx reelgraph check`, y se le prohíbe cambiar `canvas.json`, `package.json`, etc.;
  Codex se ejecuta en el sandbox `workspace-write` (solo puede escribir en la carpeta del proyecto, sin red). Si aun así esos archivos se modificaran, se restauran al terminar, y tus ajustes manuales en el editor no se ven afectados.
- Si no hay ninguna clave de API configurada, el panel usa por defecto el programa que encuentre; la elección se guarda en `.reelgraph/ai.json` del proyecto.
- Si un plan puede usarse para este tipo de llamadas depende de las condiciones vigentes de cada proveedor (tanto Anthropic como OpenAI han cambiado la facturación del uso no interactivo); compruébalo de nuevo antes de distribuirlo a otras personas.

**Asistentes de programación con IA externos** (Claude Code, Codex, Cursor, etc. usados directamente en la terminal):

1. Pide a la IA que genere o modifique `video.tsx` y `components/` siguiendo las convenciones de [`AGENTS.md`](examples/demo/AGENTS.md) del proyecto.
   AGENTS.md le exige ejecutar `npx reelgraph check` después de cada cambio (las mismas comprobaciones automáticas del panel) y corregir hasta que pase.
2. Al guardar, el editor se recarga automáticamente. Ajusta directamente en el lienzo lo que no te convenza.
3. Después, cuando pidas a la IA que cambie contenidos, añada escenas o sustituya componentes, mientras los id no cambien, tus ajustes se conservan tal cual.

`AGENTS.md` especifica las reglas que debe seguir la IA: id estables, no tocar `canvas.json`, la imagen solo depende del número de fotograma. El asistente de IA del editor sigue las mismas reglas.

## Por qué tiene su propia capa de renderizado en lugar de basarse directamente en Remotion

- **Remotion**: maduro y también basado en React, pero es de código visible (source-available), no de licencia de código abierto; según su
  [información de licencia](https://www.remotion.dev/docs/license), es gratuito para particulares y empresas de hasta 3 personas, y las organizaciones mayores deben comprar una licencia de empresa.
  Como dependencia obligatoria de un producto de código abierto, trasladaría esa condición a todos sus usuarios.
- **Motion Canvas / Revideo** (MIT): las animaciones se describen secuencialmente con funciones generadoras y se dibujan en un Canvas,
  lo que hace muy difícil hacer corresponder «arrastré un elemento en el lienzo» con un campo concreto.
- **HyperFrames** (Apache-2.0): describe el tiempo con HTML + atributos de datos; un enfoque parecido y un destino de exportación que merece la pena.

La edición WYSIWYG requiere que «la imagen sea una función pura del número de fotograma y de las propiedades», y los componentes React declarativos cumplen justo eso. Por eso aquí se usa un runtime propio muy ligero
(`packages/reelgraph/src/core`): en el navegador dibuja con React y, al exportar, Chrome sin interfaz (headless) captura fotograma a fotograma y FFmpeg compone y mezcla el audio,
con el mismo principio que los frameworks anteriores. El modelo de datos está separado de la capa de renderizado, así que más adelante se pueden añadir adaptadores para exportar a Remotion / HyperFrames.

Todas las dependencias tienen licencias permisivas: React, React Flow, Zustand, Vite (MIT), puppeteer-core (Apache-2.0).

## Contribuir

Este repositorio es un monorepo gestionado con npm workspaces:

```
packages/reelgraph/          editor y runtime, es decir, el paquete npm reelgraph
  bin/reelgraph.mjs            línea de comandos: dev / render / still / bake / build
  src/core/                    runtime: tipos de datos, lógica de fusión, funciones de animación, dibujo de la imagen (lo que obtiene el código del usuario con import 'reelgraph')
  src/editor/                  editor: lienzo de flujo, edición de escena, línea de tiempo, panel de propiedades
  src/render/                  la página usada para exportar
  scripts/                     configuración de Vite, exportación, consolidación, interfaz de lectura/escritura local del servidor de desarrollo
  tests/                       pruebas unitarias; tests/visual/ son las pruebas de regresión visual y las imágenes de referencia
  e2e/                         pruebas del editor en el navegador (Playwright)
packages/create-reelgraph/   script y plantilla de creación de proyectos usados por npm create reelgraph
examples/demo/               vídeo de ejemplo, que también es el proyecto que se abre durante el desarrollo
examples/showcase/           demostración completa: un experimento de dosis-respuesta → ilustración para artículo + vídeo explicativo (pasos en su README)
examples/tour/               vídeo de presentación de funciones, hecho con ReelGraph (guion gráfico en su README)
```

```bash
npm install          # en la raíz del repositorio, instala todos los paquetes de una vez
npm run dev          # abre examples/demo en el editor
npm test             # pruebas unitarias
npm run typecheck    # comprobación de tipos de todos los paquetes
npm run test:visual  # pruebas de regresión visual: renderiza fotogramas clave del ejemplo y los compara píxel a píxel con las imágenes de referencia
npm run test:e2e     # pruebas en el navegador: maneja el editor de verdad en Chrome
npm run render       # exporta el vídeo de ejemplo
npm run build:demo   # empaqueta la demo en un único archivo del ejemplo
```

Las **pruebas de regresión visual** toman un fotograma de la mitad de cada escena y el punto medio de cada transición, 11 fotogramas en total, y los comparan con las imágenes de referencia de `packages/reelgraph/tests/visual/golden/`.
La comparación promedia bloques de 4×4 píxeles; si más del 0.5 % de los bloques difieren, falla y escribe la imagen real, la de referencia y la de diferencias en `test-results/visual/`.
Si cambias la imagen a propósito, revisa primero la nueva imagen y luego ejecuta `npm run test:visual -- --update` para actualizar las referencias, y súbelas junto con el cambio.
Las imágenes de referencia se generan en Linux; en máquinas Linux con la misma versión de Chrome el resultado es idéntico píxel a píxel. En Mac, Windows o con otra versión de Chrome, los bordes del texto difieren ligeramente, pero al promediar por bloques la mayor parte se compensa. Un título desplazado 3 píxeles (aprox. el 1.1 % de los bloques) o una opacidad de transición errónea (aprox. el 4.9 %) hacen fallar la prueba.

Las **pruebas en el navegador** usan Playwright para manejar el Google Chrome instalado en la máquina, y cubren las conexiones y transiciones del lienzo de flujo,
el arrastre, escalado y fotogramas clave en el escenario, la selección múltiple, alineación, agrupación y bloqueo, el arrastre de subtítulos y la importación de SRT, la consolidación en el código, que el editor se quede en su sitio tras cambiar el código,
y el asistente de IA (con `e2e/mock-model.mjs` simulando una API de modelo compatible con OpenAI, sin necesidad de una clave real).
Las pruebas operan sobre una copia temporal del proyecto de ejemplo y no modifican `examples/demo`.

Cada push a `main` y cada Pull Request ejecutan en GitHub Actions la comprobación de tipos, las pruebas unitarias y el empaquetado,
exportan completo el vídeo de ejemplo y comprueban el resultado (el MP4 y el SRT se pueden descargar en la página de esa ejecución), ejecutan las pruebas de regresión visual y en el navegador
(si fallan, las imágenes de diferencias y el informe de Playwright también se pueden descargar),
y empaquetan los dos paquetes para crear un proyecto fuera del repositorio, confirmando que lo que reciben los usuarios se instala, se comprueba y se exporta.

Publicar una nueva versión: cambia primero el `version` de los dos paquetes al mismo número nuevo y haz commit; después sube una etiqueta con ese nombre,
por ejemplo `git tag v0.5.1 && git push origin v0.5.1`. `.github/workflows/release.yml` ejecuta las comprobaciones y publica los dos paquetes en npm
(mediante la publicación de confianza de npm: no se guarda ningún token; cada paquete tiene este repositorio y `release.yml` como publicador de confianza en npmjs.com, con permiso solo para preparar versiones). Cada versión preparada se publica cuando un mantenedor la aprueba con autenticación en dos pasos en Staged Packages de npmjs.com.

## Limitaciones actuales

La versión actual se mantiene deliberadamente pequeña y completa; lo siguiente aún no está implementado:

- Reproducción en bucle y cambio de velocidad de vídeo y audio; la línea de tiempo no muestra formas de onda ni tiras de miniaturas.
- Los subtítulos no tienen reconocimiento de voz ni resaltado palabra a palabra; hay que escribirlos o importarlos.
- La mezcla no tiene control automático de sonoridad: varios sonidos superpuestos pueden saturar, y hay que bajar el volumen a mano.
- Los fotogramas clave solo tienen movimiento en línea recta y suavizados predefinidos: no hay trayectorias curvas ni curvas de Bézier personalizadas; los estilos de texto como el tamaño de letra o el color no se pueden animar con fotogramas clave.
- Solo están los pocos tipos de transición integrados, y no se pueden personalizar con código; el principio y el final del vídeo completo no tienen fundido de entrada ni de salida.
- No hay guías personalizadas; un grupo solo se puede escalar proporcionalmente, no estirar en una sola dirección.
- La consolidación solo reconoce estructuras escritas directamente dentro de `defineVideo({...})`; las escenas y capas generadas con bucles o funciones no se pueden escribir y se quedan en la capa de lienzo.
- La exportación solo se hace en la máquina local; no hay renderizado en la nube ni distribuido. Los caracteres que no tienen las fuentes incluidas, como los emojis, siguen usando fuentes del sistema.
- El asistente de IA no puede ver la imagen (no lee capturas de pantalla) ni añadir archivos de recursos como imágenes o vídeos; solo puede usar los recursos que ya están en el proyecto.
- Diagramas: las fórmulas compuestas con TeX (`\frac`, `\mathcal`, etc.) son contornos en el PDF y no se pueden copiar; las fórmulas simples compuestas con la fuente del texto son texto.
  Aún no existe el grafo de parámetros (un diagrama de nodos de las dependencias); la comprobación `holds` solo se evalúa en los instantes muestreados (las comprobaciones geométricas buscan con detalle el margen mínimo).
- Figuras de resumen del método: no hay cajas de decisión en rombo ni trapecios combinados de «mitad superior e inferior»; las conexiones residuales laterales de bloques verticales hay que escribirlas a mano como polilíneas; las imágenes pequeñas del autor, con el requisito de 300 ppi,
  solo pueden colocarse muy pequeñas. Las figuras de resumen generadas a partir de descripciones de texto todavía se reconocen a menudo en pruebas a ciegas (los motivos más frecuentes: una composición demasiado regular y mucho texto explicativo),
  y el autor tiene que ajustarlas a su propio estilo.

## Licencia

[MIT](LICENSE). El contenido de terceros incluido o del que se depende (fuentes, datos cartográficos, iconos, etc.) y sus licencias figuran en [THIRD_PARTY.md](THIRD_PARTY.md).
