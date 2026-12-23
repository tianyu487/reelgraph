# ReelGraph

[English](README.md) | [简体中文](README.zh-CN.md) | **繁體中文** | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md) | [Français](README.fr.md) | [Deutsch](README.de.md)

[![CI](https://github.com/tianyu487/reelgraph/actions/workflows/ci.yml/badge.svg)](https://github.com/tianyu487/reelgraph/actions/workflows/ci.yml)

**用程式碼寫影片，在畫布上調整，兩邊互不覆蓋。**

ReelGraph 是一個開源的 code-to-video 編輯器：畫面元件和時間軸仍然寫在程式碼裡（由你或 AI 編寫），
同時提供一張可以自由擺放文字、圖片、影片、音訊、字幕、元件節點的畫布。在畫布上拖一下位置、改一句文案、調一段時長，
不需要回去重寫提示詞，也不會在下一次重新生成程式碼時丟失。

> 當前版本 0.8：影片編輯和論文插圖兩條鏈路都已可用，更新內容見 [CHANGELOG.md](CHANGELOG.md)，尚未實現的見文末「當前限制」。

![流程畫布](docs/flow.png)

## 它解決什麼問題

程式化渲染（Remotion、Motion Canvas 這一類）的畫面由程式碼精確決定，適合讓 AI 生成，但想把標題往右挪
40 畫素，只能改程式碼，或者改提示詞再生成一遍，而重新生成往往連帶改掉別的地方。

節點畫布（LibTV 這一類）讓你親手搭流程、隨手調整，但底層是 AI 生成畫面，每次結果不完全可控。

ReelGraph 把兩者接在一起：**渲染仍是程式化的、逐幀確定的；調整是手動的、所見即所得的。**

## 核心設計：程式碼層 + 畫布層

```
video.tsx          ─┐  代码层：组件、素材、场景、时间轴。可以随时整份重写
components/        ─┘
                              ╲
                               合并（按元素 id，逐字段）  ──▶  预览 / 导出 MP4
                              ╱
canvas.json        ───  画布层：只记录你手动改过的字段
```

画布层是一份针对代码层的 [JSON Merge Patch](https://www.rfc-editor.org/rfc/rfc7396)。
你把標題拖到新位置，`canvas.json` 裡只多出這幾行：

```json
{ "scenes": { "intro": { "layers": { "title": { "x": 180, "y": 260 } } } } }
```

由此得到几条可预期的规则：

| 情况 | 结果 |
| --- | --- |
| 代码重写了，某个字段你手动改过，代码里的值没变 | 保留你的值 |
| 代码改了某个你手动调过的值（例如 AI 把振幅从 3 cm 改成 4 cm，而你手动设成了 2.5 cm） | 编辑器提示「保留哪一个？」，选之前画面继续用你的值 |
| 代码重写了，某个字段你没碰过 | 跟随新代码 |
| 你在画布上新增了节点、图层、场景 | 完整存在画布层里，不受代码重写影响 |
| 代码删掉了一个你调整过的元素 | 这些调整被「搁置」并提示你，不影响成片；元素以原 id 回来时自动恢复 |
| 想放弃某处调整 | 属性面板里点字段旁的 ↺，或在「调整记录」里逐条还原 |

为了能发现「代码改了你调过的值」，`canvas.json` 還會記下每處手動調整當時程式碼裡的值（`$codeAtEdit`），
這只是記錄，不影響畫面。

所以唯一的約定是：**程式碼裡元素的 id 保持穩定。**

## 快速開始

需要 Node.js 20.19+ 或 22.12+。匯出 MP4 還需要本機裝有 Chrome（或 Chromium / Edge）和 FFmpeg。

新建一個影片專案：

```bash
npm create reelgraph@latest my-video
cd my-video
npm install
npm run dev        # 打开编辑器，默认 http://localhost:5173
```

> 两个包从 0.8.0 起发布在 npm 上。如果 npm 上还查不到，请按下文「参与开发」从源码运行，
> 或用 `npm pack` 打出的包新建專案（見 `.github/workflows/ci.yml` 裡的 scaffold 任務）。

專案資料夾裡只有你自己的東西：

```
my-video/
  video.tsx       代码层入口
  components/     代码组件
  assets/         图片、视频、音频、字幕文件（按需建）
  canvas.json     画布层（编辑器自动写入，建议纳入版本管理）
  AGENTS.md       给 AI 编程助手的项目规则
  package.json    依赖 reelgraph；升级编辑器只要升级这个依赖
```

项目里可用的命令：

```bash
npm run dev        # 打开编辑器
npm run render     # 导出 out/video.mp4 和 out/video.srt（也可以在编辑器里点「导出 MP4」）
npm run bake       # 把画布上的手动调整写回 video.tsx（见下文「固化」）
npm run check      # 检查项目：每个场景都能画出来，图示的检查全部通过（AI 改完代码后运行）
npm run build      # 打包成单个 HTML 的在线演示（无本地读写，调整存在浏览器里）
npm run typecheck
```

它们都是 `reelgraph` 命令的簡寫，也可以直接執行 `npx reelgraph <命令>`，
用 `--project <目录>` 指定別的專案資料夾，`npx reelgraph --help` 檢視全部選項。
`render` 的引數：`--out 路径`、`--scale 2`（兩倍解析度）、`--crf 18`（畫質，越小越好）。
匯出幾幀圖片（封面、預覽圖）：`npx reelgraph still --frames 0,90,300`，圖片寫到 `stills/`。
找不到瀏覽器或 FFmpeg 時，用環境變數 `CHROME_PATH`、`FFMPEG_PATH` 指定。

## 編輯器的四個檢視

介面語言：右上角的 **EN / 中** 按鈕切換英文和中文，選擇會記住（預設中文）。圖和影片裡的文字不受影響，它們按程式碼裡寫的語言顯示（預設英文）；檢查結果和報錯資訊目前只有中文。

**流程** — 節點畫布。素材（文字、圖片、影片、音訊、字幕、程式碼元件）、場景、輸出都是可以自由擺放的節點。

- 素材 → 場景：連一條線，素材就成為該場景裡的一個圖層。一份素材可以連到多個場景，改一次全部更新。
- 場景 → 場景 → 輸出：決定播放順序。沒接入輸出的場景是草稿，留在畫布上但不渲染，換一條線就能替換進成片。
- 音訊或字幕 → 輸出：貫穿整片的配樂、旁白或字幕，不受場景切換影響。連到某個場景，則只屬於那個場景。
- 點兩個場景之間的連線，設定轉場（淡化、閃黑、推入、擦除、縮放）。連線上會標出轉場方式。
- 每個節點右上角標明來源：`代码`、`代码 · 已调整`、`画布新增`。

**畫面** — 所見即所得地編輯一個場景。

- 拖動移動（自動吸附到畫面邊緣和中線，按住 Alt 關閉），拖控制點縮放，拖頂部圓點旋轉（Shift 以 15° 吸附）。
- 選中鋪滿畫面的背景層後，它會畫在最上層（方便拖它的控制點），但點一下仍然選中滑鼠處位於它上方的圖層；按住拖動才移動背景。
- 多選：Shift 點選，或在空白處（包括鋪滿畫面的背景層上）拖出一個框。選中的圖層一起拖動、微調、複製、刪除。
  選框四角可以等比縮放整組（以對角為基準，文字一起放大縮小），頂部圓點整體旋轉（Shift 以 15° 吸附）。
- 對齊：左、中、右、頂、中、底。選中一個圖層時對齊到畫面，多個時相互對齊；三個以上可以橫向或縱向等距分佈。
- 編組：Ctrl/⌘+G 編組，Ctrl/⌘+Shift+G 取消。點編組裡的任意圖層就選中整組，按住 Alt 點選單個。
- 鎖定：時間軸行上的鎖圖示，或 Ctrl/⌘+Shift+L。鎖定的圖層在舞臺上點不中、拖不動、刪不掉，時間軸上也不能改時間；屬性面板仍然可以改。
- 底部時間軸：拖動色條改變出現時間，拖兩端裁剪時長，點標尺定位。聲音也在時間軸上，只是舞臺上沒有框。
- 關鍵幀：在屬性面板給圖層打一個關鍵幀，把播放頭移到別處，再直接拖動、縮放或旋轉圖層，就會在當前幀自動打點。
  時間軸上的菱形可以點選定位、左右拖動改時間；舞臺上的虛線是圖層的運動路徑。
- 播放時影片和聲音跟著播放頭走，能聽到這個場景的聲音和此處的整片配樂。
- 右側屬性面板：文字內容、字號顏色、入場出場動畫、元件引數，以及影片和音訊的起始位置、音量、淡入淡出。
- 快捷鍵：空格播放，方向鍵微調（Shift ×10），`,` `.` 逐幀，Delete 刪除，Ctrl/⌘+D 複製，Ctrl/⌘+A 全選（不含鋪滿畫面的背景層），Esc 取消選擇，Ctrl/⌘+Z 撤銷。

![畫面編輯](docs/stage.png)

![影片圖層與配樂](docs/media.png)

![關鍵幀](docs/keyframes.png)

![多選與對齊](docs/multi.png)

**預覽** — 從頭到尾播放成片，帶聲音。畫面由和匯出完全相同的程式碼繪製。

**調整記錄** — 列出每一處手動調整：程式碼中的值、畫布上的值、一鍵還原，以及 `canvas.json` 原文。也可以在這裡把調整固化到程式碼。

![調整記錄](docs/record.png)

## 用程式碼寫影片

`video.tsx` 是普通的 TypeScript，可以計算時間、遍歷資料、引入元件：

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

组件是普通的 React 组件，唯一的时钟是 `useFrame()`：

```tsx
import { interpolate, easing, useFrame } from 'reelgraph';

export function Bar({ value = 50 }: { value?: number }) {
  const { frame } = useFrame(); // 从图层出现的那一帧开始计数
  const t = interpolate(frame, [0, 24], [0, 1], easing.outCubic);
  return <div style={{ width: `${value * t}%`, height: 40, background: '#3dd6c4' }} />;
}
```

**一条硬性规则：每一帧的画面只能由帧号决定。** 不要用 `setTimeout`、CSS 動畫/過渡、`Date.now()`、
`Math.random()`。匯出是逐幀截圖，不是實時錄屏；遵守這條規則，預覽和成片才逐幀一致。

資料模型一共五個概念：

- **素材 asset**：內容本身。`text`、`image`、`video`、`audio`、`captions`、`component` 六種。
- **圖層 layer**：素材在某個場景裡的一次擺放：位置、尺寸、旋轉、出現時間、動畫、樣式。音訊圖層只有時間，沒有位置。
- **場景 scene**：一段有時長的畫面，包含若干圖層。
- **序列 sequence**：場景的播放順序。
- **整片軌 track**：貫穿整片的聲音或字幕，時間相對整片計算。

### 字型

ReelGraph 自帶兩套字型，匯出時不依賴電腦上裝了什麼：

- `fonts.sans`：思源黑體（Noto Sans SC），中英文，字重 100–900。沒指定字型的文字預設用它。
- `fonts.mono`：JetBrains Mono，適合數字和程式碼；其中的中文落到思源黑體。

```tsx
import { fonts } from 'reelgraph';
layer('price', { /* … */ style: { fontFamily: fonts.mono } });
// 组件里：<div style={{ font: `700 28px ${fonts.mono}` }}>
```

导出每一帧之前，会先等这一帧文字需要的字体文件加载完成。同一台机器上重复导出逐像素相同。
在 Linux 上，导出用的浏览器会固定文字的平滑方式（灰度抗锯齿、不做微调），不跟随系统设置，
所以不同 Linux 机器上同版本的 Chrome 导出逐像素相同。Mac、Windows 的 Chrome 各用自己的文字光栅化，
字形、排版和换行相同，文字边缘的抗锯齿可能有细微差别。
如果给文字指定了只装在你电脑上的字体，换机器就可能变样，所以请优先用 `fonts.*`。
兩套字型都採用 SIL Open Font License。

### 字幕

```tsx
import { captions, track } from 'reelgraph';
import srt from './assets/talk.srt?raw';      // 也可以直接读 .srt / .vtt 文件

assets: {
  subs: captions([
    { start: 0.4, end: 2.8, text: '第一句' },    // 时间单位是秒
    { start: 3.4, end: 6.2, text: '第二句' },
  ]),
  talk: captions(srt),
},
tracks: {
  // 贯穿整片的字幕。x y w h 是显示区域（默认在画面底部），style 是文字样式
  subs: track('subs', { style: { fontSize: 28 } }),
},
```

- 字幕既可以是整片轨（连到「输出」），也可以是某个场景里的图层（跟着场景走，可以拖动、做关键帧）。
- 在编辑器里可以逐条改时间和文字、在播放头处添加、导入 SRT / VTT；整片字幕的显示区域可以在舞台上直接拖。
- 时间轴上每条字幕是一个色块：拖动整体移动，拖两端改开始或结束时间（按帧吸附），单击把播放头移到这一句。
- 导出时字幕烧录进画面，同时在视频旁边写一份同名的 `.srt`（時間已換算到成片時間軸），供播放器或平臺使用。
- 手動改過的句子按「開始時間」逐條保留：AI 重新生成字幕後，你改過的那幾句仍然是你的版本。

![字幕](docs/subtitles.png)

### 關鍵幀和轉場

```tsx
scenes: {
  intro: scene({ duration: sec(3), layers: {
    logo: layer('logo', {
      x: 96, y: 250, w: 224, h: 88,
      // 键是帧号，从图层出现的那一帧算起；只写要变化的属性
      keyframes: {
        0: { x: 96, scale: 1 },
        [sec(1)]: { x: 400, scale: 1.3, ease: 'outBack' },   // ease：怎样到达这个关键帧
        [sec(2)]: { opacity: 0.2 },
      },
    }),
  } }),
  next: scene({
    duration: sec(4),
    transition: { type: 'fade', duration: sec(0.5) },   // 这个场景如何接替上一个
    layers: { /* … */ },
  }),
},
```

- 可以做关键帧的属性：`x` `y` `w` `h` `rotation` `opacity` `scale`。每個屬性只在提到它的關鍵幀之間變化，
  沒有任何關鍵幀提到的屬性保持圖層自己的值。
- 緩動 `ease`：`inOutCubic`（預設）、`outCubic`、`inCubic`、`linear`、`outBack`、`hold`（到點才跳變）等。
- 轉場型別：`fade` `fadeBlack` `slideLeft` `slideRight` `slideUp` `slideDown` `wipe` `zoom`。
- **轉場期間兩個場景同時播放**，所以成片會縮短一個轉場的時長；場景裡的聲音跟著場景一起前移。
  重疊最多佔兩個場景中較短者的一半。第一個場景的轉場不生效。
- 關鍵幀以幀號為鍵存放，所以手動調整是逐個關鍵幀、逐個屬性保留的：你拖動了 1 秒處的位置，
  程式碼之後改它的縮放，兩者都生效。

### 影片和音訊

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
      // 视频是舞台上的图层；media 的单位是秒
      clip: layer('clip', { x: 96, y: 120, w: 1088, h: 480, media: { from: 2, volume: 0.3 } }),
      // 只在这个场景里响的声音
      voice: audioLayer('voice', { start: sec(0.5), fadeOut: 0.3 }),
    },
  }),
},
// 贯穿整片的声音
tracks: {
  music: track('music', { volume: 0.5, fadeIn: 1.5, fadeOut: 2 }),
},
```

预览时，视频和声音由播放头驱动：播放中自由运行并在漂移时拉回，暂停和拖动时停在准确的那一帧。
导出时，画面逐帧 seek 到位后再截图；声音不经过浏览器，由 FFmpeg 按同一份时间表裁剪、淡入淡出、混音后封装进 MP4。

格式取决于导出用的浏览器能解码什么：MP4（H.264/AAC）和 WebM 在 Chrome 里都可以；
不带专利编解码器的 Chromium 只能用 WebM。不要在自己的组件里直接写 `<video>` / `<audio>`，
它們不會跟時間軸同步，聲音也不會進成片。

### 按字幕自動配音

`npx reelgraph voiceover` 把影片的每一句字幕交給語音合成服務，生成一段 MP3，放在這句字幕開始的時刻。
支援阿里雲百鍊（CosyVoice / Qwen-Audio-TTS）和 OpenAI（`gpt-4o-mini-tts`），在專案的 `.env.local`（已在 `.gitignore` 裡）設定：

```bash
# 阿里云百炼：业务空间地址，写控制台给的任何一种都行（含 /compatible-mode/v1 的也可以）
DASHSCOPE_API_KEY=sk-...
DASHSCOPE_BASE_URL=https://<WorkspaceId>.cn-beijing.maas.aliyuncs.com
# 或 OpenAI：OPENAI_API_KEY=sk-...
REELGRAPH_TTS_VOICE=longanyang          # 可選：音色（預設 longanyang / coral）
REELGRAPH_TTS_MODEL=cosyvoice-v3-flash  # 可選：模型
REELGRAPH_TTS_RATE=1.0                  # 可選：語速
REELGRAPH_TTS_INSTRUCTION=平穩清晰的講解語氣   # 可選：語氣
```

```bash
npx reelgraph voiceover --dry-run   # 列出要合成的句子和字数，不调用服务
npx reelgraph voiceover             # 生成 voiceover/ 下的配音
```

然后在 `video.tsx` 裡接上：

```tsx
import { voiceAssets, voiceTracks } from './voiceover/voiceover';
assets: { ...voiceAssets, /* … */ },
tracks: { ...voiceTracks, /* … */ },
```

- `voiceover/script.json` 每句有一個 `say`：實際朗讀的文字，預設等於字幕。把數字和符號改成讀法（“0.355(11)” → “零點三五五，誤差零點零一一”）再執行一次，只有改過的句子會重新合成。
- 已合成的句子按文字和音色設定快取在 `voiceover/clips/`，不會重複花錢。
- 一句配音比到下一句字幕的間隔還長時，命令列出是哪一句、長多少，並以退出碼 1 結束：加長畫面、挪後字幕或縮短 `say`。
- 改了字幕或場景時長之後，`npx reelgraph check` 會提醒配音已經對不齊，重新執行 `voiceover` 即可。
- 配音是合成語音，釋出時建議在片尾或說明裡註明。

## 引數化圖示（論文插圖）

`reelgraph/diagram` 用資料描述科研示意圖：物理量帶單位，幾何關係由表示式算出，同一份描述既能匯出投稿用的
SVG / PDF / PNG，也能作為素材放進影片、隨時間 `t` 動起來。圖和影片裡的文字預設用英文（期刊語言），需要時再換成中文等其他語言。從資料到論文插圖再到講解影片的完整流程見 `examples/showcase`（劑量-反應實驗，含演示步驟）；全部功能的介紹影片見 `examples/tour`（這段影片本身就是用 ReelGraph 做的）。完整示例見 `examples/figures`（彈簧振子、阻尼振動曲線 + CSV 資料點、斜面受力、斜軌與光電門、大角度單擺（微分方程）、阻尼振動擬合，以及資料圖：伯德圖、直方圖、衰減與置信帶、電偶極子電勢的熱圖和等勢線，以及四面板組圖）。

```ts
import { attached, diagram, frame, ground, param, rect, spring } from 'reelgraph/diagram';

export const oscillator = diagram({
  label: '弹簧振子',
  size: { width: 120, height: 60, unit: 'mm' },          // 成图尺寸
  alt: '水平弹簧振子……',                                 // 无障碍描述，写进 SVG/PDF
  params: {
    k: param(20, 'N/m', { min: 1, max: 100, label: '劲度系数' }),
    m: param(0.5, 'kg'),
    A: param(3, 'cm', { show: 'cm' }),
  },
  derived: { omega: 'sqrt(k / m)', T: { expr: '2 * pi / omega', unit: 's' }, x: 'A * cos(omega * t)' },
  frames: { lab: frame({ origin: [12, 33], scale: '1 cm = 7 mm', yUp: true }) }, // 物理坐标 → 页面 mm
  objects: {
    floor: ground({ frame: 'lab', from: [0, 0], to: ['14 cm', 0] }),
    block: rect({ frame: 'lab', center: ['6 cm + x', '1 cm'], size: ['2 cm', '2 cm'] }),
    spring: spring({ frame: 'lab', from: [0, '1 cm'], to: 'block.left', coils: 9, diameter: '0.8 cm' }),
  },
  checks: [attached('spring.end', 'block.left')],
});
```

精确性规则（详见设计文档）：

- **量纲在编译时检查**：`'6 cm + x'` 裡 `x` 必須是長度；需要長度的地方寫裸數字（0 除外）會報錯，並指出是哪個物件的哪個欄位。
  錯誤都在繪製之前一次性報告，絕不畫出一張“差不多”的圖。
- **曲線自適應取樣**，與真實曲線的偏差不超過 0.01 mm；遇到間斷點和定義域外的值會斷開，不會連成一條假線。
- **CSV 資料逐點保留**：`csv(text, { columns: { t: 's', x: 'cm' } })` 嚴格解析，任何一格不是數字、列數不對都會報出檔案裡的行號；
  測試會把畫出的每個點換算回物理量，與原始資料逐一比對。
- **檢查**：`holds('L0 - A > 1 cm')`、`attached`、`inside`（不出畫面）、`noOverlap`（標註不重疊）。它們不只在當前畫面上執行：
  - **整段時間**：依賴 `t` 的檢查在圖示出現的整段時間上檢查。除了均勻取樣，還會細找每個取樣之間餘量最小的時刻，
    比取樣間隔還短的失敗也能找到，失敗時刻精確到 1 ms。
  - **整個取值範圍**：在引數的 min–max 範圍內檢查，包括當前值、範圍的各個角，以及 64 組固定種子的隨機值，
    每次結果相同。失敗時報出具體的引數組合，例如“彈簧原長 L0 = 4.0 cm、振幅 A = 5.0 cm 時：彈簧被壓穿”。
    出現在檢查裡的引數都要寫 min–max。
- **路徑上的點**：`pointOn('rail', 's')` 把點放在另一個物件（直線、折線、矩形、圓、圓弧、地面、曲線）輪廓長度的比例 s 處。
- **重複**：`repeat({ of: line({...}), count: 'n', step: ['gap', 0] })`。個數和間距仍是引數，錨點是 `name` 和 `name_k`。
- **頻閃圖**：`snapshots: { at: ['0 s', 'T/4', 'T/2'] }`，靜態匯出時把這幾個時刻疊在一張圖裡，越早越淡，不動的物件只畫一次。
- 文字裡 `{T in s:.2f}` 插入數值（四捨五入、負號用 U+2212、數和單位之間用窄空格）；`$…$` 是 TeX 公式（MathJax）。

### 數值模擬：微分方程和引數擬合

```ts
odes: {
  swing: ode({
    init: { theta: 'theta0', omega: '0 rad/s' },
    rates: { theta: 'omega', omega: '-g / L * sin(theta)' },   // 不用小角近似
    to: '4.2 s',
    events: { T: { when: 'omega', direction: 'down' } },       // ω 由正变负的时刻 = 周期
  }),
},
fits: {
  damp: fit({ data: 'run', x: 't', y: 'x', sigma: 'dx', model: 'A * exp(-gamma * t) * cos(omega * t + phi)',
              params: { A: '2 cm', gamma: '0.5 s^-1', omega: '4 rad/s', phi: '0 rad' } }),
},
```

- **常微分方程**：Dormand–Prince 5(4)，默认 rtol = 1e-10，状态量在任意时刻由连续输出插值；事件时刻用 Brent 求根。
  每个含微分方程的图都自动加一项检查：容差减为十分之一再算一遍，图上相差不得超过 0.01 mm。
  步长缩到时间的分辨率以下、变化率不是有限数、t 超出求解区间、事件没有发生，都会报错并指出位置，不画近似的图。
  `plot({ fn: 'theta', var: 't', range })` 畫出解隨時間的曲線。
- **引數擬合**：Levenberg–Marquardt（用 Householder QR 解阻尼方程，不形成 JᵀJ），在 NIST StRD 低、中難度資料集上
  從兩組起點都達到認證值（至少 6 位有效數字）；收斂不到或引數無法確定（資料區分不了它們）時報錯，不給出看起來很小的誤差。
  給了 σ 列時不確定度按 σ 計算，沒給時按約化 χ² 縮放（與 SciPy `absolute_sigma` 的兩種約定相同），`{damp:method}` 在圖上寫明是哪一種（英文；中文圖用 `{damp:method_zh}`）。
  `{gamma in 1/s:u}` 寫成 `0.452(7) 1/s`（不確定度按粒子資料組的規則保留 1–2 位）。
  `plot({ fit: 'damp' })` 畫擬合曲線，`points({ …, residual: 'damp' })` 畫殘差，`points({ …, yerr: 'dx' })` 畫誤差棒。
- **特殊函式**：`ellipk(m)`、`ellipe(m)`（引數 m = k²）、`besselj0`、`besselj1`、`fresnelc`、`fresnels`，
  與 mpmath 50 位精度的參考值對照：相對誤差 ≤ 1e-12（貝塞爾函式在零點附近用絕對誤差 ≤ 1e-15）。

### 資料圖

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

- **数据坐标系**：`frame({ box, x: { range, log? }, y: { range, log? } })`，資料畫在 box 裡；同一個 box 上再放一個座標系、
  `axes` 寫 `side: 'right'` 就是右側第二縱軸。對數軸上的位置與獨立的 log10 計算相差不超過 1e-9 mm（測試核對），
  主刻度在 10 的整數次冪，次刻度在 2…9 倍處；不足一個數量級時在 1、2、5 倍處。
- **不悄悄裁掉資料**：資料點、誤差帶、柱子落在座標範圍外，或在對數軸上 ≤ 0，都報錯並指出是哪個物件的第幾行；
  只有函式曲線（`plot`、函式誤差帶、等高線）在框邊被截斷。
- **圖例**：`legend({ at, entries: [{ of, text }] })`，每一項必須對應一個畫出來的物件，樣例的顏色、線寬、虛線、標記與物件一致。
- **誤差帶** `band`（資料列 lo/hi，或兩個函式）、**柱狀圖** `bars`（可帶誤差棒）、**直方圖** `histogram`
  （分箱 `[a, b)`、最後一箱含右端；落在分箱外的值報錯並給出個數；`density: true` 時總面積為 1；計數在測試中逐箱核對）。
- **熱圖** `heatmap`（函式或規則網格資料）+ **色標** `colorbar` + **等高線** `contour`：每個格子的顏色就是它中心處數值在色表中的那一項
  （色表 viridis、cividis、magma、coolwarm、gray 取自 matplotlib）；數值超出 `range` 報錯並給出實際最小、最大值，
  所以色標一定覆蓋圖上所有數值；等高線用 marching squares 找到後沿梯度投影到等值線上，並加密到與真實曲線相差不超過 0.01 mm。

- **組圖**：`panels({ box, rows, cols, gap })` 一次算出所有面板的框，同一列的左右邊、同一行的上下邊完全對齊；
  `x: { same: 'a' }` 讓面板共用另一個面板的座標軸（範圍、對數、斷軸都一樣）；內側面板 `labels: false` 去掉重複的刻度數字；
  `panelLabels` 按列左對齊、按行同一基線寫 a、b、c（預設 8 pt 粗體小寫，符合 Nature 規定，期刊預設會檢查）。
- **擬合置信帶**：`band({ fit: 'damp', level: 0.95 })`，寬度為 k·√(gᵀCg)（g 為模型對引數的導數，C 為協方差）；
  沒給 σ 時 k 取自由度 ν 的 t 分佈分位數，給了 σ 時取正態分佈分位數，也可直接寫 `sigma: 1`。
  t 分佈和正態分佈的分位數自己實現，與 mpmath 50 位參考值相差不超過 1e-12；直線擬合的置信帶與閉式解逐點核對。
- **箱線圖**：四分位數用線性插值（與 numpy、R 預設一致），須按 Tukey 1.5 倍四分位距，其餘畫成離群點；
  分組來自文字列，每一組都必須列出，否則報錯，不會悄悄漏掉資料。座標軸 `categories` 在 1、2、… 處寫組名。
- **斷軸**：`y: { range: [0, 100], breaks: [[15, 80]] }`，各段比例相同，斷口兩側畫斜線；
  資料落在斷口裡報錯，柱子和連線跨過斷口時在兩邊精確截斷。

匯出：

```bash
npx reelgraph figure                      # 导出项目里所有图示：figures/<id>.svg 和 .pdf
npx reelgraph figure oscillator --format svg,pdf,png --dpi 600 --strict
```

- **SVG**：文字和公式都转成轮廓，任何电脑上看起来都一样。
- **PDF**：纯矢量，正文文字**保留为文字**（自带字体以 TrueType 子集嵌入，可复制、可检索；Nature 等期刊要求不要把文字转成轮廓），
  公式是轮廓。页面就是图的精确尺寸。
- **PNG**：按 `--dpi` 輸出，檔案裡寫明解析度，畫素尺寸 = 毫米 ÷ 25.4 × dpi。
- 設 `preset: 'nature-single'` 等期刊預設，匯出時檢查寬度、高度上限、字號、字號種類數、線寬和麵板字母。已有
  Nature（89 / 120–136 / 183 mm；面板字母 8 pt 粗體小寫）、Science（按 2025 版製圖指南：90 / 183 mm，文字 6–9 pt、最多 3 種字號，
  面板字母 10 pt 粗體大寫；舊版三欄 57 / 121 / 184 mm 為 `science-legacy-1/2/3`）、Cell（85 / 114 / 174 mm，文字 6–8 pt，
  線寬 0.5–1.5 pt，面板字母大寫）、Elsevier（90 / 140 / 190 mm）、IEEE（88.9 / 182 mm），數值和出處寫在 `src/core/diagram/presets.ts`。
- 圖中的英文、希臘字母預設用 Arimo（與 Arial 字寬完全相同的開源字型），中文用思源黑體（Noto Sans SC）。三家期刊都要求 Arial 或
  Helvetica 一類的標準無襯線字型；PDF 裡嵌入的字型名不是 "Arial"，如果編輯部嚴格要求字型名，需要在排版軟體裡替換。
  也可以換成襯線體 Source Serif 4、與 Calibri 等寬的 Carlito 或 Source Sans 3（`style.family`，見下文「方法總覽圖」）。
  `--strict` 時有任何檢查不透過（包括整個取值範圍內的檢查）就不寫檔案。

每張圖還有兩項自動審查（借鑑 nature-figure 與 scientific-visualization 兩個開源 skill 的做法，在 ReelGraph 的幾何上重新實現）：

- **文字碰撞**（檢查，不透過即失敗）：文字被其他物件的線條穿過、與別的文字重疊、或超出畫幅。確實要壓線上上的文字
  （例如沿尺寸線書寫）在那個物件上寫 `overlap: true`。
- **配色**（建議，不算失敗）：文字與白底對比度低於 WCAG 的 4.5:1；只靠顏色區分的兩組資料在灰度下亮度差 ΔL* < 10，
  或按 Machado 2009 模擬紅綠色盲後 ΔE < 10。已經用虛線或不同標記區分的不提示。

把圖示裡的數交給外部程式（例如 Manim 動畫）：

```bash
npx reelgraph values pendulum --at 1 --out manim/pendulum.json   # 每个量的 SI 值、显示单位下的值、单位和名称
```

Manim 渲染出的 MP4 用 `video()` 素材放進場景，和圖示用的是同一組數。

### 版式：多面板自動排版

組圖不必手算每個座標框的位置。寫一個網格，座標系用 `cell` 指定格子：

```ts
layout: { cols: [2.6, 1, 1.5], rows: [1, 1], gap: [4, 4],
          cells: { a: [0, 0, 2, 1], b: [0, 1], c: [1, 1], d: [0, 2, 2, 1] } },   // [行, 列, 跨行, 跨列]
frames: {
  whole: imageFrame(nuclei, { cell: 'a' }),
  quant: frame({ cell: 'd', x: { range: [...] }, y: { range: [...] } }),
}
```

ReelGraph 先按估计的边距排一次，字体加载后量出每个格子画在数据区外面的东西（刻度数字、轴标题、色标、面板字母），
再重新排，直到不再变化。对齐的是数据区本身：同一列的坐标框左右边完全对齐，同一行的上下边对齐，权重相同的格子
数据区一样大；只放图像的列按行高和图像比例定宽，图像正好填满格子。放不下时报错并说明标签需要多少空间。
同一列的 y 轴标题、同一行的 x 轴标题也会对齐到同一位置。示例见 `examples/figures/panels.ts` 和 `micrograph.ts`。

### 曲線旁的名字與指示箭頭

`directLabels` 把名字寫在曲線末端（用曲線的顏色），擠在一起的名字按順序推開並加引線，可以代替圖例；
`callout` 畫一段帶箭頭的說明，預設在八個方向（不夠再加長箭頭）裡找第一個不壓線、不壓字的位置。
示例見 `examples/figures/kinetics.ts`。

### 選行、分組與標記

同一個表裡的資料不用再拆成多個檔案：`where` 按文字列（組名）或數值列的區間（帶單位，含兩端）選行，可用於散點、折線、
帶、柱、箱線圖、顯著性和擬合；`by` 把散點、折線、帶或柱按組畫成幾條系列，每組一種顏色，折線各組分開；圖例寫
`{ of: 'pts' }` 就列出全部組。箱線圖可以每組用不同的邊框色和填充色，散點可以按數值從色表取色（`colorBy`），並配色標。
標記有圓、方、菱形、正反三角、星形（實心標記面積相等）、叉、加號，`edge` 加描邊，`fill: 'none'` 即空心標記。
座標軸標題可以用 `\n` 換行，`hidden: true` 可以整根軸不畫，圖例可以加標題。示例見 `examples/replicas`。

### 文字、插圖與面板字母

文字裡寫 `<i>E. coli</i>` 即為斜體（物種名、基因名，用 Arimo Italic）；‰ 等內建拉丁字型缺的字元會自動從思源黑體取。
刻度數字可按千分位分組：座標軸寫 `format: ','`，或在格式前加逗號（`',.0f'` → 12,500）。類別名太長時 `rotate: 45` 斜排，
`groups` 在類別下方畫分組括號並寫組名。插圖（inset）是放在另一個座標系框內的座標系：`frame({ inset: { in: 'a', box: [左, 上, 宽, 高] } })`，
四個數是父框的比例；`imageFrame(img, { inset })` 按影象比例定高。`panelLabels` 可用 `letters` 指定每個面板的字母（如 a、b、c、f、g），
`colorbar({ frame, of })` 不寫 box 時放在該座標系右側，並計入網格佈局。示例見 `examples/replicas`。

### 繪圖元素、單位與置信區間

散點可加水平誤差棒（`xerr`）；`summary` 在散點上畫均值 ± SD / SEM / 95% CI 或中位數與四分位距；`band` 只寫 `hi` 即為曲線下面積；
`span` 給一段 x（或 y）區間整列著色；`dataLine` 的 `step` 畫階梯線；圖例項 `with` 把線和標記畫在一起；`directLabels` 也能標註資料線。
plot 座標系裡的 `line` 端點出框會報錯（`clip: true` 裁到框內）。單位新增 %、‰、ppm、mrad、counts、ka/Ma、mAh 等，
可按期刊寫法帶空格（`mA cm^-2`）；`degC` 是絕對溫度，溫差（刻度間隔、誤差列）要寫 K。表示式有 `step`、`if`、`piecewise` 與雙曲函式。
擬合引數可寫成置信區間：`{k in unit:ci}` → “47.2 (95% CI 46.1 to 48.7)”，按擬合自由度取 t 分位數。
插圖壓住所在座標系的資料時，自動檢查不透過；顏色提醒只比較同一面板或同一圖例裡的系列。

### 公式字型、表格、積分與分面

`$…$` 公式預設用正文字型排（符號為 Arial 式斜體、數字與 `\mathrm` 正體，與期刊一致），`\frac`、`\sqrt` 等仍交給 TeX；
`style.math: 'tex'` 可全部用 TeX。`table` 畫圖中表格，單元格都是取自模型的佔位符，數值列按小數點對齊，只有三條橫線；
`{x in V:#.2f}` 只寫數字不寫單位。表示式裡可寫 `integral(f, x, a, b)`，`integrals` 對錶格曲線（及兩條曲線之積）精確積分。
`facets` 把重複的面板寫一次（每組一個面板，編號 `key·组名`）；`brace` 畫花括號或方括號標註；面板字母可以直接指向座標系。

### 地圖、漸變與三維示意圖

地圖座標系支援等距圓柱、Robinson、Mollweide、Albers 等積、Lambert 方位等積五種投影（與 PROJ 逐點核對），經緯度就是資料座標；
`geo` 畫 Natural Earth 國界與海岸線（隨包附帶，1:110m 與 1:50m，公有領域）或自己的 GeoJSON，可按資料填色（非等積投影會提醒）；`graticule` 畫經緯網。
示意物件可用線性漸變，表示資料的物件不允許。色表新增 turbo；jet 需寫 `acknowledge: 'rainbow'` 才能用。
`scene3d` 畫等軸測爆炸圖：長方體（可開孔）、圓柱、圓錐、圓盤，輪廓精確，遮擋按視線判斷，爆炸位移可做引數，
並可檢查零件接觸與分開後不重疊。示例見 `examples/figures/explode.ts`。

### 示意圖：流程圖與時間線

`node` 是一個按文字大小生成的框（圓角、直角、橢圓或膠囊形），可以用 `after` / `below` 等緊接在另一個框旁邊；
`connector` 從框的輪廓連到另一個框的輪廓，可走直線、`elbow`（並排時一條水平線，否則兩次直角轉彎）或 `corner`（一次轉彎，從頂部或底部進入）。
時間線畫在 x 軸為時間的座標系裡（單位可用 `d`、`week` 等）：`intervals` 畫處理階段，`events` 標出給藥、取材等時刻，
重疊的標註自動錯開一行；超出時間軸的時間會報錯。示例見 `examples/figures/protocol.ts`。

方法總覽圖不要都畫成一個樣子：`look('latex')`、`'office'`、`'bold'`、`'blocks'`、`'bands'`、`'mono'`、`'sketch'` 各是一套畫法
（字型、字號、線寬、框形、配色），按論文領域選一套寫進 `style`，填充色取它的 `palette`；`style.defaults` 可再按物件型別改預設值。
`style: { family: 'serif' }` 用襯線字型（Source Serif 4，公式用 TeX），`'carlito'` 用與 Calibri 等寬的 Carlito，`'sourcesans'` 用 Source Sans 3（與 Illustrator 預設的 Myriad 同類），後兩者的公式用各自的斜體。
流程圖裡的照片、影片幀、渲染圖放進節點：`node({ image: '名字', width })`；還沒有圖時用 `placeholder: 'photo'` 佔位，`check` 會提醒替換。`stages` 在最底層按階段鋪整列底色並在底部寫段名，
可替代虛線分組框。`check` 會提示圖裡像生成圖的地方：圖內署名、說明短句過多、虛線框過多、字號沒有層次。

### 圖示（Bioicons）

`npx reelgraph icons search mouse` 在 [Bioicons](https://bioicons.com) 裡找圖示，`npx reelgraph icons add <名字>`
把 SVG 存到專案的 `icons/`，在 `icons/icons.json` 裡記下許可證、作者、來源和有顏色部分的範圍（`crop`，裁掉四周空白），
並列印宣告程式碼。圖上用 `icon({ icon, at, width, text })` 放置，可以用 `after` 接在另一個圖示或框後面，用 `connector` 相連。
圖示在使用前會按白名單重寫：樣式表併入元素、id 改名、引用只能指向圖示內部；含文字、點陣圖、濾鏡或外部連結的圖示會被拒絕。
對 Bioicons 裡 CC0 / CC BY / MIT / BSD 的 2503 個圖示，可以使用的 2132 個在 Chrome 裡清理前後逐畫素比較：2131 個完全相同，1 個最大相差 1/255。
CC BY、MIT、BSD 圖示需要署名：`{icons:credit}` 按 Bioicons 要求的格式寫出署名，匯出時沒寫會提示；相同方式共享（CC BY-SA）的圖示預設不加入。
示例見 `examples/figures/workflow.ts`。

### 顯著性標記

`significance` 用圖上同一批資料做兩兩檢驗（Welch / Student / 配對 t 檢驗、Mann–Whitney U、Wilcoxon 符號秩檢驗），可做 Bonferroni、
Holm、BH 校正，在資料上方畫括號並寫出精確 P 值（或星號）。P 值與 scipy 的結果比對，相對誤差小於 1e-10。
括號放不下時會報錯並給出能放下的 y 上限；`{sig:method}` 寫出所用方法（英文；中文圖用 `{sig:method_zh}`）。
檢驗無法在這裡做時（混合模型、R 裡的事後檢驗），可以用 `p` 從別的程式匯出的表裡讀 P 值，同時必須用 `method` 寫明方法；
表裡每一行都要對應一對畫出的括號。箱線圖上同時畫了全部資料點時，寫 `outliers: false`，離群值就不會畫兩次（匯出會提示）。
示例見 `examples/figures/stats.ts`。

### 顯微影象與照片

圖示裡可以放點陣圖（PNG、JPEG、TIFF，包括 16 位和浮點）：

```ts
import dapiTif from './images/nuclei.tif?inline';
const dapi = image(dapiTif, { pixelSize: '0.2 um' });          // 文件里的 ImageJ 标定必须一致
frames: { a: imageFrame(dapi, { at: [5, 6], width: 56 }) }      // 高度按图像比例算；region 选一部分
objects: {
  pic: picture({ frame: 'a', channels: [{ image: 'dapi', color: 'blue', range: [100, 2600] }] }),
  bar: scaleBar({ frame: 'a', length: '20 um' }),              // 按像素尺寸算出的精确长度
  box: zoom({ frame: 'a', to: ['b', 'c'] }),                    // 放大区域的方框和连线
}
```

图像坐标系以 µm（或像素）为单位、y 向下，标注和箭头直接落在对应像素上。显示范围只做线性映射，整幅图统一。
不按比例拉伸、超出图像范围、像素尺寸与文件标定不符都会报错；导出时会提示低于 300 ppi 的图像，以及与下方像素
对比度不足的文字。示例见 `examples/figures/micrograph.ts`。

### 給 AI 助手的 skill

專案自帶 `reelgraph-figure` skill（`.claude/skills/` 給 Claude Code，`.agents/skills/` 給 Codex 等），講畫科研圖的流程：
先寫一句話結論和麵板分工，按期刊選預設，逐條讀懂檢查資訊並正確修復，匯出 PDF，以及接 Manim 的做法。編輯器的 AI 面板
（內建模型、Claude Code、Codex）都會用到它。`CLAUDE.md` 只有一行 `@AGENTS.md`，讓 Claude Code 讀到同一份說明。
skill 的原始檔在倉庫的 `skills/`，改完執行 `node scripts/sync-skills.mjs` 同步到模板和示例。

### 圖示動畫

圖示放進影片時，圖層決定顯示圖示的哪段時間、以什麼速度：

```ts
layer('oscillator', {
  x: 40, y: 20, w: 1200, h: 680,
  time: { from: 0, speed: 0.5 },          // t = from + speed × 帧号 / fps：半速慢放
  keyframes: {                             // 参数也能打关键帧（参数自己的单位），沿用缓动
    0: { params: { A: 0 } },
    60: { params: { A: 0.03 }, ease: 'outCubic' },
  },
})
```

- 视频里的任意一帧和同一时刻 t 的静态导出在几何上完全一致。测试会逐帧比较路径数据，并把编码后 MP4 的一帧与同一时刻的静态图逐像素比较。
- 关键帧里的值要在参数的取值范围内。整段时间的检查会用关键帧在每个时刻给出的值。
- 由关键帧控制的参数在图示视图里标为「关键帧」，显示当前时刻的值，不能拖动。

### 在编辑器里编辑图示

在「画面」里双击图示图层，或在「流程」里双击图示素材，就会进入「图示」视图：

- **直接拖动**：拖动的结果是**解出一个参数的新值**，写进画布层的是参数，不是坐标，`L0 + x + 1 cm` 這樣的表示式不會被改成數字。
  例如拖動質量塊，振幅 A 就跟著變。如果一個物件取決於幾個引數，第一次拖動時會問改哪一個，之後會記住；也可以在程式碼裡寫 `drag: 'A'` 直接指定。
  - 解法：線性關係直接精確解出；非線性關係取離當前值最近的解，所以拖動是連續的，不會跳到另一支。
  - 結果按引數的 `step` 吸附，停在 min–max 之內。
  - 如果某條檢查在拖動開始時成立、拖下去會失敗，拖動就停在剛好還成立的地方，並說明是哪一條攔住的；按住 Alt 可以越過。
  - 當前時刻位置與這個引數無關時（例如 cos(ωt + φ) = 0），不改任何東西，並提示換一個時刻。
  - 不取決於任何引數的物件（例如寫死座標的標註），拖動時直接改它的座標數字，單位不變，精確到 0.01 mm。
- **引數面板**：每個引數有輸入框和滑塊，按顯示單位（如 cm）編輯。手動改過的引數會標出程式碼裡的值，一鍵還原。
- **物件面板**：選中一個物件，可以直接改它的表示式。表示式寫到一半、暫時不合法時，畫面保持上一次有效的狀態，並列出錯誤和位置。
- **檢查面板**：列出當前時刻、整段時間、整個取值範圍三層檢查。點一條失敗項，畫布跳到出錯的時刻，相關物件描紅；
  取值範圍內的失敗項可以預覽那組引數（不改動引數），也可以一鍵採用。
- **匯出**：檢視裡的「匯出 SVG / PDF / PNG」按鈕和 `reelgraph figure` 結果相同，檔案寫進 `figures/`。

## 固化：把畫布層寫回程式碼

畫布層一直留著也沒有問題，它就是設計的一部分。但當你想讓程式碼重新成為唯一的事實來源（比如要交接、要程式碼審查，
或者調整積累得太多）時：

```bash
npm run bake -- --dry-run   # 只看会发生什么
npm run bake                # 写入
```

或者在编辑器的「调整记录」里点「固化到代码」。它会：

1. 找到 `defineVideo({...})`，沿著物件字面量和 `scene()`、`layer()` 等呼叫，定位每一處調整對應的原始碼位置。
2. 能定位到的，**只改那一個值**，檔案其餘部分一字不動（`duration: sec(4)` 旁邊的 `x: 96` 改成 `x: 183`）。
3. 被共用常量、執行時才確定的鍵等擋住的，把所在的那個圖層或素材整體重寫一遍，沒變的部分沿用原來的寫法。
4. 實在寫不進去的（比如場景是用 `.map()` 生成的），原樣留在 `canvas.json`，並告訴你原因。

**成片保證不變**：寫完後會重新求值新程式碼，再把「新程式碼與原成片的差異」作為新的 `canvas.json`。
所以即使某處改寫得不理想，最壞結果也只是那一處沒有被固化。節點在流程畫布上的位置沒有對應的程式碼，始終留在畫布層。

固化會改寫原始碼檔案，建議先提交一次 git，之後看 `git diff`。

![固化](docs/bake.png)

## 配合 AI 使用

程式碼層就是給 AI 寫的。兩種用法可以混著來：

**編輯器裡的 AI 助手。** 點右上角「AI 助手」，用一句話描述改動，例如「把開場標題改成新品釋出，字號大一點」。
AI 直接修改 `video.tsx` 和 `components/`，然後自動檢查：載入程式碼、把每個場景畫一遍。沒透過就把問題交回給 AI 修正
（最多三輪），透過後編輯器重新整理一次，停在原來的場景、幀和選中的圖層上。

對圖示，自動檢查更嚴格。一句話讓 AI 畫「彈簧振子並生成簡諧振動動畫」時，下面三層檢查都要透過，AI 才算完成：

- 靜態時刻的檢查；
- 每個引數在整個取值範圍內的檢查；
- 影片裡整段時間（按圖層的速度和關鍵幀）的檢查。

失敗時會把具體的引數組合或時刻交給 AI，例如「L0 = 4.0 cm、A = 5.0 cm 時，彈簧被壓穿」，讓它縮小取值範圍或修改圖。

- 訊息會帶上你正在看的內容（檢視、場景、選中的圖層、播放頭），所以可以說「這個標題」「讓選中的圖層從左邊滑入」。
- 每次修改下面都有改動了哪些檔案和「撤銷這次修改」，一鍵恢復到修改之前。正在修改時可以隨時停止。
- AI 只能改專案裡的程式碼檔案，不能改 `canvas.json`、`package.json` 和 `.env`，你的手動調整不會被它覆蓋。
- 對話儲存在本地開發伺服器上，重新整理頁面不會丟；重啟 `reelgraph dev` 後清空。

配置模型：在專案資料夾裡新建 `.env.local`（已在 `.gitignore` 裡，不會提交），寫入下面兩種之一，然後重啟 `npm run dev`。

```bash
# Claude
ANTHROPIC_API_KEY=sk-ant-...
# REELGRAPH_AI_MODEL=claude-sonnet-5-5      可选，默认就是它

# 或者任何 OpenAI 兼容的接口：OpenAI、DeepSeek、通义千问、Kimi、本地模型服务……
OPENAI_API_KEY=sk-...
OPENAI_BASE_URL=https://api.deepseek.com/v1
REELGRAPH_AI_MODEL=deepseek-chat
```

也可以用同名的环境变量。两种 key 都有时默认用 Claude，`REELGRAPH_AI_PROVIDER=openai` 改用另一種。
key 只在你的電腦上由 `reelgraph dev` 使用，不會發給瀏覽器；模型需要支援工具呼叫（function calling）。
打包出來的單檔案演示沒有 AI 助手。

**用本機的 Claude Code 或 Codex，不另配 API key。** 面板標題下可以選「由誰來改」：「API」、「本機 Claude Code」或「本機 Codex」。
選後兩者時，`reelgraph dev` 在專案資料夾裡啟動你電腦上已經安裝並登入的 `claude`（`claude -p`）或 `codex`（`codex exec`），
把你的話和編輯器狀態交給它；用量算在它登入的賬號或套餐上，ReelGraph 不接觸賬號和令牌。

- 它直接改檔案；結束後 ReelGraph 對比改了哪些檔案、跑同一套檢查，沒透過就在同一個對話裡把問題交回給它（最多三輪），然後重新整理編輯器。
  撤銷、停止、繼續對話都和 API 方式一樣。
- Claude Code 只被允許讀寫檔案和執行 `npx reelgraph check`，並被禁止改 `canvas.json`、`package.json` 等；
  Codex 在 `workspace-write` 沙盒裡執行（只能寫專案資料夾，不聯網）。萬一這些檔案被改了，結束後會恢復原樣，你在編輯器裡的手動調整不受影響。
- 沒有配置 API key 時，面板預設用找到的那個程式；選擇儲存在專案的 `.reelgraph/ai.json`。
- 套餐能否用於這類呼叫以各家當時的條款為準（Anthropic 和 OpenAI 都調整過非互動用法的計費），給別人分發前請再核對。

**外部的 AI 程式設計助手**（在終端裡直接用 Claude Code、Codex、Cursor 等）：

1. 讓 AI 按專案裡 [`AGENTS.md`](examples/demo/AGENTS.md) 的約定生成或修改 `video.tsx` 和 `components/`。
   AGENTS.md 要求它每次改完執行 `npx reelgraph check`（和麵板裡的自動檢查是同一套），修到透過為止。
2. 儲存後編輯器自動重新整理。在畫布上把不滿意的地方直接調好。
3. 之後再讓 AI 改內容、加場景、換元件，只要 id 不變，你的調整原樣保留。

`AGENTS.md` 裡寫明瞭 AI 需要遵守的規則：id 穩定、不改 `canvas.json`、畫面只依賴幀號。編輯器裡的 AI 助手也遵守同一份規則。

## 為什麼自帶渲染層，而不是直接基於 Remotion

- **Remotion**：成熟、同樣基於 React，但它是原始碼可見而非開源許可；按其
  [許可說明](https://www.remotion.dev/docs/license)，個人和 3 人以內的公司免費，更大的組織需要購買公司許可。
  作為開源產品的必選依賴，會把這個條件轉嫁給所有使用者。
- **Motion Canvas / Revideo**（MIT）：動畫用生成器函式按順序描述並繪製到 Canvas 上，
  很難把「在畫布上拖動了一個元素」對應回某個欄位。
- **HyperFrames**（Apache-2.0）：HTML + 資料屬性描述時間，思路接近，是值得做的匯出目標。

所見即所得編輯需要「畫面是幀號和屬性的純函式」，宣告式的 React 元件正好滿足。所以這裡用了一個很薄的
自有執行時（`packages/reelgraph/src/core`）：瀏覽器裡用 React 繪製，匯出時用無頭 Chrome 逐幀截圖、FFmpeg 合成並混音，
原理與上述框架相同。資料模型與渲染層是分開的，後續可以增加匯出到 Remotion / HyperFrames 的介面卡。

依賴均為寬鬆許可：React、React Flow、Zustand、Vite（MIT），puppeteer-core（Apache-2.0）。

## 參與開發

這個倉庫是 npm workspaces 管理的 monorepo：

```
packages/reelgraph/          编辑器和运行时，即 npm 包 reelgraph
  bin/reelgraph.mjs            命令行：dev / render / still / bake / build
  src/core/                    运行时：数据类型、合并逻辑、动画函数、画面绘制（用户代码 import 'reelgraph' 得到的就是它）
  src/editor/                  编辑器：流程画布、画面编辑、时间轴、属性面板
  src/render/                  导出用的页面
  scripts/                     Vite 配置、导出、固化、开发服务器上的本地读写接口
  tests/                       单元测试；tests/visual/ 是画面回归测试和基准图
  e2e/                         编辑器的浏览器测试（Playwright）
packages/create-reelgraph/   npm create reelgraph 用的新建项目脚本和模板
examples/demo/               示例视频，也是开发时打开的项目
examples/showcase/           完整演示：一次剂量-反应实验 → 论文插图 + 讲解视频（步骤见其 README）
examples/tour/               功能介绍视频，本身由 ReelGraph 制作（分镜见其 README）
```

```bash
npm install          # 在仓库根目录，一次装好所有包
npm run dev          # 用编辑器打开 examples/demo
npm test             # 单元测试
npm run typecheck    # 所有包的类型检查
npm run test:visual  # 画面回归测试：渲染示例的关键帧，逐像素对比基准图
npm run test:e2e     # 浏览器测试：在 Chrome 里真实操作编辑器
npm run render       # 导出示例视频
npm run build:demo   # 打包示例的单文件演示
```

**画面回归测试**取每个场景中段的一帧和每个转场的中点，共 11 帧，和 `packages/reelgraph/tests/visual/golden/`
裡的基準圖對比。對比按 4×4 畫素塊取平均，差異塊超過 0.5% 就失敗，並把實際圖、基準圖和差異圖寫到 `test-results/visual/`。
有意改變畫面時，先看過新畫面，再執行 `npm run test:visual -- --update` 更新基準圖，和改動一起提交。
基準圖在 Linux 上生成；同版本 Chrome 的 Linux 機器上結果逐畫素相同。Mac、Windows 或不同版本的 Chrome 文字邊緣略有差別，按塊平均後大多抵消。標題移動 3 畫素（約 1.1% 的塊）或轉場透明度不對（約 4.9%）都會失敗。

**瀏覽器測試**用 Playwright 驅動本機安裝的 Google Chrome，覆蓋流程畫布的連線和轉場、
舞臺上的拖動縮放和關鍵幀、多選對齊編組鎖定、字幕拖動和 SRT 匯入、固化到程式碼、改程式碼後編輯器停留原處，
以及 AI 助手（用 `e2e/mock-model.mjs` 模擬一個 OpenAI 相容的模型介面，不需要真的 key）。
測試操作的是示例專案的臨時副本，不會改動 `examples/demo`。

每次推送到 `main` 和每個 Pull Request 都會在 GitHub Actions 上跑型別檢查、單元測試和打包，
完整匯出一次示例影片並檢查結果（MP4 和 SRT 可以在那次執行的頁面上下載）、跑畫面迴歸測試和瀏覽器測試
（失敗時差異圖和 Playwright 報告同樣可以下載），
並把兩個包打包後在倉庫之外新建一個專案，確認使用者拿到的東西能裝、能檢查、能匯出。

釋出新版本：先把兩個包的 `version` 改成同一個新版本號並提交，然後推送同名標籤，
例如 `git tag v0.5.1 && git push origin v0.5.1`。`.github/workflows/release.yml` 會跑檢查並把兩個包釋出到 npm
（透過 npm 可信發布，不儲存任何權杖；每個套件在 npmjs.com 上把本倉庫和 `release.yml` 設為可信發布者，只允許暫存）。暫存的版本要由維護者在 npmjs.com 的 Staged Packages 裡用兩步驟驗證核准後才正式發布。

## 當前限制

當前版本有意保持小而完整，以下尚未實現：

- 影片和音訊的迴圈播放、變速；時間軸上沒有波形和縮圖條。
- 字幕沒有語音識別和逐詞高亮，需要自己寫或匯入。
- 混音沒有自動響度控制：多段聲音疊加可能削波，需要自己調低音量。
- 關鍵幀只有直線運動和預設緩動：沒有曲線路徑和自定義貝塞爾曲線；文字的字號、顏色等樣式不能做關鍵幀。
- 轉場只有內建的幾種，不能用程式碼自定義；整片開頭和結尾沒有淡入淡出。
- 沒有自定義參考線；整組只能等比縮放，不能單向拉伸。
- 固化只認識 `defineVideo({...})` 裡直接寫出的結構；用迴圈或函式生成的場景和圖層寫不進去，會留在畫布層。
- 匯出只在本機進行，沒有云端或分散式渲染。表情符號等內建字型沒有的字元仍然用系統字型。
- AI 助手不能看畫面（不讀截圖），也不能新增圖片、影片等素材檔案，只能使用專案裡已有的素材。
- 圖示：TeX 排的公式（`\frac`、`\mathcal` 等）在 PDF 裡是輪廓，不能複製；正文字型排的簡單公式是文字。
  引數圖（依賴關係的節點圖）還沒有做；`holds` 檢查只在取樣的時刻上判斷（幾何檢查會細找最小余量）。
- 方法總覽圖：沒有菱形判斷框和“上下兩半”的組合梯形；豎排 block 的側邊殘差連線要手寫折線；作者的小尺寸圖片在 300 ppi
  要求下只能放得很小。按文字描述生成的總覽圖在盲測裡仍常被認出（最常見的理由是版面太規整、說明文字多），
  需要作者按自己的習慣再調整。

## 許可

[MIT](LICENSE)。隨附和依賴的字型、地圖資料、圖示等第三方內容及其許可見 [THIRD_PARTY.md](THIRD_PARTY.md)。
