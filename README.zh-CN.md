# ReelGraph

[English](README.md) | **简体中文** | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md) | [Français](README.fr.md) | [Deutsch](README.de.md)

[![CI](https://github.com/tianyu487/reelgraph/actions/workflows/ci.yml/badge.svg)](https://github.com/tianyu487/reelgraph/actions/workflows/ci.yml)

**用代码写视频，在画布上调整，两边互不覆盖。**

ReelGraph 是一个开源的 code-to-video 编辑器：画面组件和时间轴仍然写在代码里（由你或 AI 编写），
同时提供一张可以自由摆放文本、图片、视频、音频、字幕、组件节点的画布。在画布上拖一下位置、改一句文案、调一段时长，
不需要回去重写提示词，也不会在下一次重新生成代码时丢失。

> 当前版本 0.8：视频编辑和论文插图两条链路都已可用，更新内容见 [CHANGELOG.md](CHANGELOG.md)，尚未实现的见文末「当前限制」。

![流程画布](docs/flow.png)

## 它解决什么问题

程序化渲染（Remotion、Motion Canvas 这一类）的画面由代码精确决定，适合让 AI 生成，但想把标题往右挪
40 像素，只能改代码，或者改提示词再生成一遍，而重新生成往往连带改掉别的地方。

节点画布（LibTV 这一类）让你亲手搭流程、随手调整，但底层是 AI 生成画面，每次结果不完全可控。

ReelGraph 把两者接在一起：**渲染仍是程序化的、逐帧确定的；调整是手动的、所见即所得的。**

## 核心设计：代码层 + 画布层

```
video.tsx          ─┐  代码层：组件、素材、场景、时间轴。可以随时整份重写
components/        ─┘
                              ╲
                               合并（按元素 id，逐字段）  ──▶  预览 / 导出 MP4
                              ╱
canvas.json        ───  画布层：只记录你手动改过的字段
```

画布层是一份针对代码层的 [JSON Merge Patch](https://www.rfc-editor.org/rfc/rfc7396)。
你把标题拖到新位置，`canvas.json` 里只多出这几行：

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

为了能发现「代码改了你调过的值」，`canvas.json` 还会记下每处手动调整当时代码里的值（`$codeAtEdit`），
这只是记录，不影响画面。

所以唯一的约定是：**代码里元素的 id 保持稳定。**

## 快速开始

需要 Node.js 20.19+ 或 22.12+。导出 MP4 还需要本机装有 Chrome（或 Chromium / Edge）和 FFmpeg。

新建一个视频项目：

```bash
npm create reelgraph@latest my-video
cd my-video
npm install
npm run dev        # 打开编辑器，默认 http://localhost:5173
```

> 两个包从 0.8.0 起发布在 npm 上。如果 npm 上还查不到，请按下文「参与开发」从源码运行，
> 或用 `npm pack` 打出的包新建项目（见 `.github/workflows/ci.yml` 里的 scaffold 任务）。

项目文件夹里只有你自己的东西：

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

它们都是 `reelgraph` 命令的简写，也可以直接运行 `npx reelgraph <命令>`，
用 `--project <目录>` 指定别的项目文件夹，`npx reelgraph --help` 查看全部选项。
`render` 的参数：`--out 路径`、`--scale 2`（两倍分辨率）、`--crf 18`（画质，越小越好）。
导出几帧图片（封面、预览图）：`npx reelgraph still --frames 0,90,300`，图片写到 `stills/`。
找不到浏览器或 FFmpeg 时，用环境变量 `CHROME_PATH`、`FFMPEG_PATH` 指定。

## 编辑器的四个视图

界面语言：右上角的 **EN / 中** 按钮切换英文和中文，选择会记住（默认中文）。图和视频里的文字不受影响，它们按代码里写的语言显示（默认英文）；检查结果和报错信息目前只有中文。

**流程** — 节点画布。素材（文本、图片、视频、音频、字幕、代码组件）、场景、输出都是可以自由摆放的节点。

- 素材 → 场景：连一条线，素材就成为该场景里的一个图层。一份素材可以连到多个场景，改一次全部更新。
- 场景 → 场景 → 输出：决定播放顺序。没接入输出的场景是草稿，留在画布上但不渲染，换一条线就能替换进成片。
- 音频或字幕 → 输出：贯穿整片的配乐、旁白或字幕，不受场景切换影响。连到某个场景，则只属于那个场景。
- 点两个场景之间的连线，设置转场（淡化、闪黑、推入、擦除、缩放）。连线上会标出转场方式。
- 每个节点右上角标明来源：`代码`、`代码 · 已调整`、`画布新增`。

**画面** — 所见即所得地编辑一个场景。

- 拖动移动（自动吸附到画面边缘和中线，按住 Alt 关闭），拖控制点缩放，拖顶部圆点旋转（Shift 以 15° 吸附）。
- 选中铺满画面的背景层后，它会画在最上层（方便拖它的控制点），但点一下仍然选中鼠标处位于它上方的图层；按住拖动才移动背景。
- 多选：Shift 点选，或在空白处（包括铺满画面的背景层上）拖出一个框。选中的图层一起拖动、微调、复制、删除。
  选框四角可以等比缩放整组（以对角为基准，文字一起放大缩小），顶部圆点整体旋转（Shift 以 15° 吸附）。
- 对齐：左、中、右、顶、中、底。选中一个图层时对齐到画面，多个时相互对齐；三个以上可以横向或纵向等距分布。
- 编组：Ctrl/⌘+G 编组，Ctrl/⌘+Shift+G 取消。点编组里的任意图层就选中整组，按住 Alt 点选单个。
- 锁定：时间轴行上的锁图标，或 Ctrl/⌘+Shift+L。锁定的图层在舞台上点不中、拖不动、删不掉，时间轴上也不能改时间；属性面板仍然可以改。
- 底部时间轴：拖动色条改变出现时间，拖两端裁剪时长，点标尺定位。声音也在时间轴上，只是舞台上没有框。
- 关键帧：在属性面板给图层打一个关键帧，把播放头移到别处，再直接拖动、缩放或旋转图层，就会在当前帧自动打点。
  时间轴上的菱形可以点击定位、左右拖动改时间；舞台上的虚线是图层的运动路径。
- 播放时视频和声音跟着播放头走，能听到这个场景的声音和此处的整片配乐。
- 右侧属性面板：文字内容、字号颜色、入场出场动画、组件参数，以及视频和音频的起始位置、音量、淡入淡出。
- 快捷键：空格播放，方向键微调（Shift ×10），`,` `.` 逐帧，Delete 删除，Ctrl/⌘+D 复制，Ctrl/⌘+A 全选（不含铺满画面的背景层），Esc 取消选择，Ctrl/⌘+Z 撤销。

![画面编辑](docs/stage.png)

![视频图层与配乐](docs/media.png)

![关键帧](docs/keyframes.png)

![多选与对齐](docs/multi.png)

**预览** — 从头到尾播放成片，带声音。画面由和导出完全相同的代码绘制。

**调整记录** — 列出每一处手动调整：代码中的值、画布上的值、一键还原，以及 `canvas.json` 原文。也可以在这里把调整固化到代码。

![调整记录](docs/record.png)

## 用代码写视频

`video.tsx` 是普通的 TypeScript，可以计算时间、遍历数据、引入组件：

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

**一条硬性规则：每一帧的画面只能由帧号决定。** 不要用 `setTimeout`、CSS 动画/过渡、`Date.now()`、
`Math.random()`。导出是逐帧截图，不是实时录屏；遵守这条规则，预览和成片才逐帧一致。

数据模型一共五个概念：

- **素材 asset**：内容本身。`text`、`image`、`video`、`audio`、`captions`、`component` 六种。
- **图层 layer**：素材在某个场景里的一次摆放：位置、尺寸、旋转、出现时间、动画、样式。音频图层只有时间，没有位置。
- **场景 scene**：一段有时长的画面，包含若干图层。
- **序列 sequence**：场景的播放顺序。
- **整片轨 track**：贯穿整片的声音或字幕，时间相对整片计算。

### 字体

ReelGraph 自带两套字体，导出时不依赖电脑上装了什么：

- `fonts.sans`：思源黑体（Noto Sans SC），中英文，字重 100–900。没指定字体的文字默认用它。
- `fonts.mono`：JetBrains Mono，适合数字和代码；其中的中文落到思源黑体。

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
两套字体都采用 SIL Open Font License。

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
- 导出时字幕烧录进画面，同时在视频旁边写一份同名的 `.srt`（时间已换算到成片时间轴），供播放器或平台使用。
- 手动改过的句子按「开始时间」逐条保留：AI 重新生成字幕后，你改过的那几句仍然是你的版本。

![字幕](docs/subtitles.png)

### 关键帧和转场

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

- 可以做关键帧的属性：`x` `y` `w` `h` `rotation` `opacity` `scale`。每个属性只在提到它的关键帧之间变化，
  没有任何关键帧提到的属性保持图层自己的值。
- 缓动 `ease`：`inOutCubic`（默认）、`outCubic`、`inCubic`、`linear`、`outBack`、`hold`（到点才跳变）等。
- 转场类型：`fade` `fadeBlack` `slideLeft` `slideRight` `slideUp` `slideDown` `wipe` `zoom`。
- **转场期间两个场景同时播放**，所以成片会缩短一个转场的时长；场景里的声音跟着场景一起前移。
  重叠最多占两个场景中较短者的一半。第一个场景的转场不生效。
- 关键帧以帧号为键存放，所以手动调整是逐个关键帧、逐个属性保留的：你拖动了 1 秒处的位置，
  代码之后改它的缩放，两者都生效。

### 视频和音频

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
它们不会跟时间轴同步，声音也不会进成片。

### 按字幕自动配音

`npx reelgraph voiceover` 把视频的每一句字幕交给语音合成服务，生成一段 MP3，放在这句字幕开始的时刻。
支持阿里云百炼（CosyVoice / Qwen-Audio-TTS）和 OpenAI（`gpt-4o-mini-tts`），在项目的 `.env.local`（已在 `.gitignore` 里）设置：

```bash
# 阿里云百炼：业务空间地址，写控制台给的任何一种都行（含 /compatible-mode/v1 的也可以）
DASHSCOPE_API_KEY=sk-...
DASHSCOPE_BASE_URL=https://<WorkspaceId>.cn-beijing.maas.aliyuncs.com
# 或 OpenAI：OPENAI_API_KEY=sk-...
REELGRAPH_TTS_VOICE=longanyang          # 可选：音色（默认 longanyang / coral）
REELGRAPH_TTS_MODEL=cosyvoice-v3-flash  # 可选：模型
REELGRAPH_TTS_RATE=1.0                  # 可选：语速
REELGRAPH_TTS_INSTRUCTION=平稳清晰的讲解语气   # 可选：语气
```

```bash
npx reelgraph voiceover --dry-run   # 列出要合成的句子和字数，不调用服务
npx reelgraph voiceover             # 生成 voiceover/ 下的配音
```

然后在 `video.tsx` 里接上：

```tsx
import { voiceAssets, voiceTracks } from './voiceover/voiceover';
assets: { ...voiceAssets, /* … */ },
tracks: { ...voiceTracks, /* … */ },
```

- `voiceover/script.json` 每句有一个 `say`：实际朗读的文字，默认等于字幕。把数字和符号改成读法（“0.355(11)” → “零点三五五，误差零点零一一”）再运行一次，只有改过的句子会重新合成。
- 已合成的句子按文字和音色设置缓存在 `voiceover/clips/`，不会重复花钱。
- 一句配音比到下一句字幕的间隔还长时，命令列出是哪一句、长多少，并以退出码 1 结束：加长画面、挪后字幕或缩短 `say`。
- 改了字幕或场景时长之后，`npx reelgraph check` 会提醒配音已经对不齐，重新运行 `voiceover` 即可。
- 配音是合成语音，发布时建议在片尾或说明里注明。

## 参数化图示（论文插图）

`reelgraph/diagram` 用数据描述科研示意图：物理量带单位，几何关系由表达式算出，同一份描述既能导出投稿用的
SVG / PDF / PNG，也能作为素材放进视频、随时间 `t` 动起来。图和视频里的文字默认用英文（期刊语言），需要时再换成中文等其他语言。从数据到论文插图再到讲解视频的完整流程见 `examples/showcase`（剂量-反应实验，含演示步骤）；全部功能的介绍视频见 `examples/tour`（这段视频本身就是用 ReelGraph 做的）。完整示例见 `examples/figures`（弹簧振子、阻尼振动曲线 + CSV 数据点、斜面受力、斜轨与光电门、大角度单摆（微分方程）、阻尼振动拟合，以及数据图：伯德图、直方图、衰减与置信带、电偶极子电势的热图和等势线，以及四面板组图）。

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

- **量纲在编译时检查**：`'6 cm + x'` 里 `x` 必须是长度；需要长度的地方写裸数字（0 除外）会报错，并指出是哪个对象的哪个字段。
  错误都在绘制之前一次性报告，绝不画出一张“差不多”的图。
- **曲线自适应采样**，与真实曲线的偏差不超过 0.01 mm；遇到间断点和定义域外的值会断开，不会连成一条假线。
- **CSV 数据逐点保留**：`csv(text, { columns: { t: 's', x: 'cm' } })` 严格解析，任何一格不是数字、列数不对都会报出文件里的行号；
  测试会把画出的每个点换算回物理量，与原始数据逐一比对。
- **检查**：`holds('L0 - A > 1 cm')`、`attached`、`inside`（不出画面）、`noOverlap`（标注不重叠）。它们不只在当前画面上运行：
  - **整段时间**：依赖 `t` 的检查在图示出现的整段时间上检查。除了均匀取样，还会细找每个取样之间余量最小的时刻，
    比取样间隔还短的失败也能找到，失败时刻精确到 1 ms。
  - **整个取值范围**：在参数的 min–max 范围内检查，包括当前值、范围的各个角，以及 64 组固定种子的随机值，
    每次结果相同。失败时报出具体的参数组合，例如“弹簧原长 L0 = 4.0 cm、振幅 A = 5.0 cm 时：弹簧被压穿”。
    出现在检查里的参数都要写 min–max。
- **路径上的点**：`pointOn('rail', 's')` 把点放在另一个对象（直线、折线、矩形、圆、圆弧、地面、曲线）轮廓长度的比例 s 处。
- **重复**：`repeat({ of: line({...}), count: 'n', step: ['gap', 0] })`。个数和间距仍是参数，锚点是 `name` 和 `name_k`。
- **频闪图**：`snapshots: { at: ['0 s', 'T/4', 'T/2'] }`，静态导出时把这几个时刻叠在一张图里，越早越淡，不动的对象只画一次。
- 文字里 `{T in s:.2f}` 插入数值（四舍五入、负号用 U+2212、数和单位之间用窄空格）；`$…$` 是 TeX 公式（MathJax）。

### 数值仿真：微分方程和参数拟合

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
  `plot({ fn: 'theta', var: 't', range })` 画出解随时间的曲线。
- **参数拟合**：Levenberg–Marquardt（用 Householder QR 解阻尼方程，不形成 JᵀJ），在 NIST StRD 低、中难度数据集上
  从两组起点都达到认证值（至少 6 位有效数字）；收敛不到或参数无法确定（数据区分不了它们）时报错，不给出看起来很小的误差。
  给了 σ 列时不确定度按 σ 计算，没给时按约化 χ² 缩放（与 SciPy `absolute_sigma` 的两种约定相同），`{damp:method}` 在图上写明是哪一种（英文；中文图用 `{damp:method_zh}`）。
  `{gamma in 1/s:u}` 写成 `0.452(7) 1/s`（不确定度按粒子数据组的规则保留 1–2 位）。
  `plot({ fit: 'damp' })` 画拟合曲线，`points({ …, residual: 'damp' })` 画残差，`points({ …, yerr: 'dx' })` 画误差棒。
- **特殊函数**：`ellipk(m)`、`ellipe(m)`（参数 m = k²）、`besselj0`、`besselj1`、`fresnelc`、`fresnels`，
  与 mpmath 50 位精度的参考值对照：相对误差 ≤ 1e-12（贝塞尔函数在零点附近用绝对误差 ≤ 1e-15）。

### 数据图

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

- **数据坐标系**：`frame({ box, x: { range, log? }, y: { range, log? } })`，数据画在 box 里；同一个 box 上再放一个坐标系、
  `axes` 写 `side: 'right'` 就是右侧第二纵轴。对数轴上的位置与独立的 log10 计算相差不超过 1e-9 mm（测试核对），
  主刻度在 10 的整数次幂，次刻度在 2…9 倍处；不足一个数量级时在 1、2、5 倍处。
- **不悄悄裁掉数据**：数据点、误差带、柱子落在坐标范围外，或在对数轴上 ≤ 0，都报错并指出是哪个对象的第几行；
  只有函数曲线（`plot`、函数误差带、等高线）在框边被截断。
- **图例**：`legend({ at, entries: [{ of, text }] })`，每一项必须对应一个画出来的对象，样例的颜色、线宽、虚线、标记与对象一致。
- **误差带** `band`（数据列 lo/hi，或两个函数）、**柱状图** `bars`（可带误差棒）、**直方图** `histogram`
  （分箱 `[a, b)`、最后一箱含右端；落在分箱外的值报错并给出个数；`density: true` 时总面积为 1；计数在测试中逐箱核对）。
- **热图** `heatmap`（函数或规则网格数据）+ **色标** `colorbar` + **等高线** `contour`：每个格子的颜色就是它中心处数值在色表中的那一项
  （色表 viridis、cividis、magma、coolwarm、gray 取自 matplotlib）；数值超出 `range` 报错并给出实际最小、最大值，
  所以色标一定覆盖图上所有数值；等高线用 marching squares 找到后沿梯度投影到等值线上，并加密到与真实曲线相差不超过 0.01 mm。

- **组图**：`panels({ box, rows, cols, gap })` 一次算出所有面板的框，同一列的左右边、同一行的上下边完全对齐；
  `x: { same: 'a' }` 让面板共用另一个面板的坐标轴（范围、对数、断轴都一样）；内侧面板 `labels: false` 去掉重复的刻度数字；
  `panelLabels` 按列左对齐、按行同一基线写 a、b、c（默认 8 pt 粗体小写，符合 Nature 规定，期刊预设会检查）。
- **拟合置信带**：`band({ fit: 'damp', level: 0.95 })`，宽度为 k·√(gᵀCg)（g 为模型对参数的导数，C 为协方差）；
  没给 σ 时 k 取自由度 ν 的 t 分布分位数，给了 σ 时取正态分布分位数，也可直接写 `sigma: 1`。
  t 分布和正态分布的分位数自己实现，与 mpmath 50 位参考值相差不超过 1e-12；直线拟合的置信带与闭式解逐点核对。
- **箱线图**：四分位数用线性插值（与 numpy、R 默认一致），须按 Tukey 1.5 倍四分位距，其余画成离群点；
  分组来自文字列，每一组都必须列出，否则报错，不会悄悄漏掉数据。坐标轴 `categories` 在 1、2、… 处写组名。
- **断轴**：`y: { range: [0, 100], breaks: [[15, 80]] }`，各段比例相同，断口两侧画斜线；
  数据落在断口里报错，柱子和连线跨过断口时在两边精确截断。

导出：

```bash
npx reelgraph figure                      # 导出项目里所有图示：figures/<id>.svg 和 .pdf
npx reelgraph figure oscillator --format svg,pdf,png --dpi 600 --strict
```

- **SVG**：文字和公式都转成轮廓，任何电脑上看起来都一样。
- **PDF**：纯矢量，正文文字**保留为文字**（自带字体以 TrueType 子集嵌入，可复制、可检索；Nature 等期刊要求不要把文字转成轮廓），
  公式是轮廓。页面就是图的精确尺寸。
- **PNG**：按 `--dpi` 输出，文件里写明分辨率，像素尺寸 = 毫米 ÷ 25.4 × dpi。
- 设 `preset: 'nature-single'` 等期刊预设，导出时检查宽度、高度上限、字号、字号种类数、线宽和面板字母。已有
  Nature（89 / 120–136 / 183 mm；面板字母 8 pt 粗体小写）、Science（按 2025 版制图指南：90 / 183 mm，文字 6–9 pt、最多 3 种字号，
  面板字母 10 pt 粗体大写；旧版三栏 57 / 121 / 184 mm 为 `science-legacy-1/2/3`）、Cell（85 / 114 / 174 mm，文字 6–8 pt，
  线宽 0.5–1.5 pt，面板字母大写）、Elsevier（90 / 140 / 190 mm）、IEEE（88.9 / 182 mm），数值和出处写在 `src/core/diagram/presets.ts`。
- 图中的英文、希腊字母默认用 Arimo（与 Arial 字宽完全相同的开源字体），中文用思源黑体（Noto Sans SC）。三家期刊都要求 Arial 或
  Helvetica 一类的标准无衬线字体；PDF 里嵌入的字体名不是 "Arial"，如果编辑部严格要求字体名，需要在排版软件里替换。
  也可以换成衬线体 Source Serif 4、与 Calibri 等宽的 Carlito 或 Source Sans 3（`style.family`，见下文「方法总览图」）。
  `--strict` 时有任何检查不通过（包括整个取值范围内的检查）就不写文件。

每张图还有两项自动审查（借鉴 nature-figure 与 scientific-visualization 两个开源 skill 的做法，在 ReelGraph 的几何上重新实现）：

- **文字碰撞**（检查，不通过即失败）：文字被其他对象的线条穿过、与别的文字重叠、或超出画幅。确实要压在线上的文字
  （例如沿尺寸线书写）在那个对象上写 `overlap: true`。
- **配色**（建议，不算失败）：文字与白底对比度低于 WCAG 的 4.5:1；只靠颜色区分的两组数据在灰度下亮度差 ΔL* < 10，
  或按 Machado 2009 模拟红绿色盲后 ΔE < 10。已经用虚线或不同标记区分的不提示。

把图示里的数交给外部程序（例如 Manim 动画）：

```bash
npx reelgraph values pendulum --at 1 --out manim/pendulum.json   # 每个量的 SI 值、显示单位下的值、单位和名称
```

Manim 渲染出的 MP4 用 `video()` 素材放进场景，和图示用的是同一组数。

### 版式：多面板自动排版

组图不必手算每个坐标框的位置。写一个网格，坐标系用 `cell` 指定格子：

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

### 曲线旁的名字与指示箭头

`directLabels` 把名字写在曲线末端（用曲线的颜色），挤在一起的名字按顺序推开并加引线，可以代替图例；
`callout` 画一段带箭头的说明，默认在八个方向（不够再加长箭头）里找第一个不压线、不压字的位置。
示例见 `examples/figures/kinetics.ts`。

### 选行、分组与标记

同一个表里的数据不用再拆成多个文件：`where` 按文字列（组名）或数值列的区间（带单位，含两端）选行，可用于散点、折线、
带、柱、箱线图、显著性和拟合；`by` 把散点、折线、带或柱按组画成几条系列，每组一种颜色，折线各组分开；图例写
`{ of: 'pts' }` 就列出全部组。箱线图可以每组用不同的边框色和填充色，散点可以按数值从色表取色（`colorBy`），并配色标。
标记有圆、方、菱形、正反三角、星形（实心标记面积相等）、叉、加号，`edge` 加描边，`fill: 'none'` 即空心标记。
坐标轴标题可以用 `\n` 换行，`hidden: true` 可以整根轴不画，图例可以加标题。示例见 `examples/replicas`。

### 文字、插图与面板字母

文字里写 `<i>E. coli</i>` 即为斜体（物种名、基因名，用 Arimo Italic）；‰ 等内置拉丁字体缺的字符会自动从思源黑体取。
刻度数字可按千分位分组：坐标轴写 `format: ','`，或在格式前加逗号（`',.0f'` → 12,500）。类别名太长时 `rotate: 45` 斜排，
`groups` 在类别下方画分组括号并写组名。插图（inset）是放在另一个坐标系框内的坐标系：`frame({ inset: { in: 'a', box: [左, 上, 宽, 高] } })`，
四个数是父框的比例；`imageFrame(img, { inset })` 按图像比例定高。`panelLabels` 可用 `letters` 指定每个面板的字母（如 a、b、c、f、g），
`colorbar({ frame, of })` 不写 box 时放在该坐标系右侧，并计入网格布局。示例见 `examples/replicas`。

### 绘图元素、单位与置信区间

散点可加水平误差棒（`xerr`）；`summary` 在散点上画均值 ± SD / SEM / 95% CI 或中位数与四分位距；`band` 只写 `hi` 即为曲线下面积；
`span` 给一段 x（或 y）区间整列着色；`dataLine` 的 `step` 画阶梯线；图例项 `with` 把线和标记画在一起；`directLabels` 也能标注数据线。
plot 坐标系里的 `line` 端点出框会报错（`clip: true` 裁到框内）。单位新增 %、‰、ppm、mrad、counts、ka/Ma、mAh 等，
可按期刊写法带空格（`mA cm^-2`）；`degC` 是绝对温度，温差（刻度间隔、误差列）要写 K。表达式有 `step`、`if`、`piecewise` 与双曲函数。
拟合参数可写成置信区间：`{k in unit:ci}` → “47.2 (95% CI 46.1 to 48.7)”，按拟合自由度取 t 分位数。
插图压住所在坐标系的数据时，自动检查不通过；颜色提醒只比较同一面板或同一图例里的系列。

### 公式字体、表格、积分与分面

`$…$` 公式默认用正文字体排（符号为 Arial 式斜体、数字与 `\mathrm` 正体，与期刊一致），`\frac`、`\sqrt` 等仍交给 TeX；
`style.math: 'tex'` 可全部用 TeX。`table` 画图中表格，单元格都是取自模型的占位符，数值列按小数点对齐，只有三条横线；
`{x in V:#.2f}` 只写数字不写单位。表达式里可写 `integral(f, x, a, b)`，`integrals` 对表格曲线（及两条曲线之积）精确积分。
`facets` 把重复的面板写一次（每组一个面板，编号 `key·组名`）；`brace` 画花括号或方括号标注；面板字母可以直接指向坐标系。

### 地图、渐变与三维示意图

地图坐标系支持等距圆柱、Robinson、Mollweide、Albers 等积、Lambert 方位等积五种投影（与 PROJ 逐点核对），经纬度就是数据坐标；
`geo` 画 Natural Earth 国界与海岸线（随包附带，1:110m 与 1:50m，公有领域）或自己的 GeoJSON，可按数据填色（非等积投影会提醒）；`graticule` 画经纬网。
示意对象可用线性渐变，表示数据的对象不允许。色表新增 turbo；jet 需写 `acknowledge: 'rainbow'` 才能用。
`scene3d` 画等轴测爆炸图：长方体（可开孔）、圆柱、圆锥、圆盘，轮廓精确，遮挡按视线判断，爆炸位移可做参数，
并可检查零件接触与分开后不重叠。示例见 `examples/figures/explode.ts`。

### 示意图：流程图与时间线

`node` 是一个按文字大小生成的框（圆角、直角、椭圆或胶囊形），可以用 `after` / `below` 等紧接在另一个框旁边；
`connector` 从框的轮廓连到另一个框的轮廓，可走直线、`elbow`（并排时一条水平线，否则两次直角转弯）或 `corner`（一次转弯，从顶部或底部进入）。
时间线画在 x 轴为时间的坐标系里（单位可用 `d`、`week` 等）：`intervals` 画处理阶段，`events` 标出给药、取材等时刻，
重叠的标注自动错开一行；超出时间轴的时间会报错。示例见 `examples/figures/protocol.ts`。

方法总览图不要都画成一个样子：`look('latex')`、`'office'`、`'bold'`、`'blocks'`、`'bands'`、`'mono'`、`'sketch'` 各是一套画法
（字体、字号、线宽、框形、配色），按论文领域选一套写进 `style`，填充色取它的 `palette`；`style.defaults` 可再按对象类型改默认值。
`style: { family: 'serif' }` 用衬线字体（Source Serif 4，公式用 TeX），`'carlito'` 用与 Calibri 等宽的 Carlito，`'sourcesans'` 用 Source Sans 3（与 Illustrator 默认的 Myriad 同类），后两者的公式用各自的斜体。
流程图里的照片、视频帧、渲染图放进节点：`node({ image: '名字', width })`；还没有图时用 `placeholder: 'photo'` 占位，`check` 会提醒替换。`stages` 在最底层按阶段铺整列底色并在底部写段名，
可替代虚线分组框。`check` 会提示图里像生成图的地方：图内署名、说明短句过多、虚线框过多、字号没有层次。

### 图标（Bioicons）

`npx reelgraph icons search mouse` 在 [Bioicons](https://bioicons.com) 里找图标，`npx reelgraph icons add <名字>`
把 SVG 存到项目的 `icons/`，在 `icons/icons.json` 里记下许可证、作者、来源和有颜色部分的范围（`crop`，裁掉四周空白），
并打印声明代码。图上用 `icon({ icon, at, width, text })` 放置，可以用 `after` 接在另一个图标或框后面，用 `connector` 相连。
图标在使用前会按白名单重写：样式表并入元素、id 改名、引用只能指向图标内部；含文字、位图、滤镜或外部链接的图标会被拒绝。
对 Bioicons 里 CC0 / CC BY / MIT / BSD 的 2503 个图标，可以使用的 2132 个在 Chrome 里清理前后逐像素比较：2131 个完全相同，1 个最大相差 1/255。
CC BY、MIT、BSD 图标需要署名：`{icons:credit}` 按 Bioicons 要求的格式写出署名，导出时没写会提示；相同方式共享（CC BY-SA）的图标默认不加入。
示例见 `examples/figures/workflow.ts`。

### 显著性标记

`significance` 用图上同一批数据做两两检验（Welch / Student / 配对 t 检验、Mann–Whitney U、Wilcoxon 符号秩检验），可做 Bonferroni、
Holm、BH 校正，在数据上方画括号并写出精确 P 值（或星号）。P 值与 scipy 的结果比对，相对误差小于 1e-10。
括号放不下时会报错并给出能放下的 y 上限；`{sig:method}` 写出所用方法（英文；中文图用 `{sig:method_zh}`）。
检验无法在这里做时（混合模型、R 里的事后检验），可以用 `p` 从别的程序导出的表里读 P 值，同时必须用 `method` 写明方法；
表里每一行都要对应一对画出的括号。箱线图上同时画了全部数据点时，写 `outliers: false`，离群值就不会画两次（导出会提示）。
示例见 `examples/figures/stats.ts`。

### 显微图像与照片

图示里可以放位图（PNG、JPEG、TIFF，包括 16 位和浮点）：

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

### 给 AI 助手的 skill

项目自带 `reelgraph-figure` skill（`.claude/skills/` 给 Claude Code，`.agents/skills/` 给 Codex 等），讲画科研图的流程：
先写一句话结论和面板分工，按期刊选预设，逐条读懂检查信息并正确修复，导出 PDF，以及接 Manim 的做法。编辑器的 AI 面板
（内置模型、Claude Code、Codex）都会用到它。`CLAUDE.md` 只有一行 `@AGENTS.md`，让 Claude Code 读到同一份说明。
skill 的源文件在仓库的 `skills/`，改完运行 `node scripts/sync-skills.mjs` 同步到模板和示例。

### 图示动画

图示放进视频时，图层决定显示图示的哪段时间、以什么速度：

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

- **直接拖动**：拖动的结果是**解出一个参数的新值**，写进画布层的是参数，不是坐标，`L0 + x + 1 cm` 这样的表达式不会被改成数字。
  例如拖动质量块，振幅 A 就跟着变。如果一个对象取决于几个参数，第一次拖动时会问改哪一个，之后会记住；也可以在代码里写 `drag: 'A'` 直接指定。
  - 解法：线性关系直接精确解出；非线性关系取离当前值最近的解，所以拖动是连续的，不会跳到另一支。
  - 结果按参数的 `step` 吸附，停在 min–max 之内。
  - 如果某条检查在拖动开始时成立、拖下去会失败，拖动就停在刚好还成立的地方，并说明是哪一条拦住的；按住 Alt 可以越过。
  - 当前时刻位置与这个参数无关时（例如 cos(ωt + φ) = 0），不改任何东西，并提示换一个时刻。
  - 不取决于任何参数的对象（例如写死坐标的标注），拖动时直接改它的坐标数字，单位不变，精确到 0.01 mm。
- **参数面板**：每个参数有输入框和滑块，按显示单位（如 cm）编辑。手动改过的参数会标出代码里的值，一键还原。
- **对象面板**：选中一个对象，可以直接改它的表达式。表达式写到一半、暂时不合法时，画面保持上一次有效的状态，并列出错误和位置。
- **检查面板**：列出当前时刻、整段时间、整个取值范围三层检查。点一条失败项，画布跳到出错的时刻，相关对象描红；
  取值范围内的失败项可以预览那组参数（不改动参数），也可以一键采用。
- **导出**：视图里的「导出 SVG / PDF / PNG」按钮和 `reelgraph figure` 结果相同，文件写进 `figures/`。

## 固化：把画布层写回代码

画布层一直留着也没有问题，它就是设计的一部分。但当你想让代码重新成为唯一的事实来源（比如要交接、要代码审查，
或者调整积累得太多）时：

```bash
npm run bake -- --dry-run   # 只看会发生什么
npm run bake                # 写入
```

或者在编辑器的「调整记录」里点「固化到代码」。它会：

1. 找到 `defineVideo({...})`，沿着对象字面量和 `scene()`、`layer()` 等调用，定位每一处调整对应的源码位置。
2. 能定位到的，**只改那一个值**，文件其余部分一字不动（`duration: sec(4)` 旁边的 `x: 96` 改成 `x: 183`）。
3. 被共用常量、运行时才确定的键等挡住的，把所在的那个图层或素材整体重写一遍，没变的部分沿用原来的写法。
4. 实在写不进去的（比如场景是用 `.map()` 生成的），原样留在 `canvas.json`，并告诉你原因。

**成片保证不变**：写完后会重新求值新代码，再把「新代码与原成片的差异」作为新的 `canvas.json`。
所以即使某处改写得不理想，最坏结果也只是那一处没有被固化。节点在流程画布上的位置没有对应的代码，始终留在画布层。

固化会改写源码文件，建议先提交一次 git，之后看 `git diff`。

![固化](docs/bake.png)

## 配合 AI 使用

代码层就是给 AI 写的。两种用法可以混着来：

**编辑器里的 AI 助手。** 点右上角「AI 助手」，用一句话描述改动，例如「把开场标题改成新品发布，字号大一点」。
AI 直接修改 `video.tsx` 和 `components/`，然后自动检查：加载代码、把每个场景画一遍。没通过就把问题交回给 AI 修正
（最多三轮），通过后编辑器刷新一次，停在原来的场景、帧和选中的图层上。

对图示，自动检查更严格。一句话让 AI 画「弹簧振子并生成简谐振动动画」时，下面三层检查都要通过，AI 才算完成：

- 静态时刻的检查；
- 每个参数在整个取值范围内的检查；
- 视频里整段时间（按图层的速度和关键帧）的检查。

失败时会把具体的参数组合或时刻交给 AI，例如「L0 = 4.0 cm、A = 5.0 cm 时，弹簧被压穿」，让它缩小取值范围或修改图。

- 消息会带上你正在看的内容（视图、场景、选中的图层、播放头），所以可以说「这个标题」「让选中的图层从左边滑入」。
- 每次修改下面都有改动了哪些文件和「撤销这次修改」，一键恢复到修改之前。正在修改时可以随时停止。
- AI 只能改项目里的代码文件，不能改 `canvas.json`、`package.json` 和 `.env`，你的手动调整不会被它覆盖。
- 对话保存在本地开发服务器上，刷新页面不会丢；重启 `reelgraph dev` 后清空。

配置模型：在项目文件夹里新建 `.env.local`（已在 `.gitignore` 里，不会提交），写入下面两种之一，然后重启 `npm run dev`。

```bash
# Claude
ANTHROPIC_API_KEY=sk-ant-...
# REELGRAPH_AI_MODEL=claude-sonnet-5-5      可选，默认就是它

# 或者任何 OpenAI 兼容的接口：OpenAI、DeepSeek、通义千问、Kimi、本地模型服务……
OPENAI_API_KEY=sk-...
OPENAI_BASE_URL=https://api.deepseek.com/v1
REELGRAPH_AI_MODEL=deepseek-chat
```

也可以用同名的环境变量。两种 key 都有时默认用 Claude，`REELGRAPH_AI_PROVIDER=openai` 改用另一种。
key 只在你的电脑上由 `reelgraph dev` 使用，不会发给浏览器；模型需要支持工具调用（function calling）。
打包出来的单文件演示没有 AI 助手。

**用本机的 Claude Code 或 Codex，不另配 API key。** 面板标题下可以选「由谁来改」：「API」、「本机 Claude Code」或「本机 Codex」。
选后两者时，`reelgraph dev` 在项目文件夹里启动你电脑上已经安装并登录的 `claude`（`claude -p`）或 `codex`（`codex exec`），
把你的话和编辑器状态交给它；用量算在它登录的账号或套餐上，ReelGraph 不接触账号和令牌。

- 它直接改文件；结束后 ReelGraph 对比改了哪些文件、跑同一套检查，没通过就在同一个对话里把问题交回给它（最多三轮），然后刷新编辑器。
  撤销、停止、继续对话都和 API 方式一样。
- Claude Code 只被允许读写文件和运行 `npx reelgraph check`，并被禁止改 `canvas.json`、`package.json` 等；
  Codex 在 `workspace-write` 沙盒里运行（只能写项目文件夹，不联网）。万一这些文件被改了，结束后会恢复原样，你在编辑器里的手动调整不受影响。
- 没有配置 API key 时，面板默认用找到的那个程序；选择保存在项目的 `.reelgraph/ai.json`。
- 套餐能否用于这类调用以各家当时的条款为准（Anthropic 和 OpenAI 都调整过非交互用法的计费），给别人分发前请再核对。

**外部的 AI 编程助手**（在终端里直接用 Claude Code、Codex、Cursor 等）：

1. 让 AI 按项目里 [`AGENTS.md`](examples/demo/AGENTS.md) 的约定生成或修改 `video.tsx` 和 `components/`。
   AGENTS.md 要求它每次改完运行 `npx reelgraph check`（和面板里的自动检查是同一套），修到通过为止。
2. 保存后编辑器自动刷新。在画布上把不满意的地方直接调好。
3. 之后再让 AI 改内容、加场景、换组件，只要 id 不变，你的调整原样保留。

`AGENTS.md` 里写明了 AI 需要遵守的规则：id 稳定、不改 `canvas.json`、画面只依赖帧号。编辑器里的 AI 助手也遵守同一份规则。

## 为什么自带渲染层，而不是直接基于 Remotion

- **Remotion**：成熟、同样基于 React，但它是源码可见而非开源许可；按其
  [许可说明](https://www.remotion.dev/docs/license)，个人和 3 人以内的公司免费，更大的组织需要购买公司许可。
  作为开源产品的必选依赖，会把这个条件转嫁给所有使用者。
- **Motion Canvas / Revideo**（MIT）：动画用生成器函数按顺序描述并绘制到 Canvas 上，
  很难把「在画布上拖动了一个元素」对应回某个字段。
- **HyperFrames**（Apache-2.0）：HTML + 数据属性描述时间，思路接近，是值得做的导出目标。

所见即所得编辑需要「画面是帧号和属性的纯函数」，声明式的 React 组件正好满足。所以这里用了一个很薄的
自有运行时（`packages/reelgraph/src/core`）：浏览器里用 React 绘制，导出时用无头 Chrome 逐帧截图、FFmpeg 合成并混音，
原理与上述框架相同。数据模型与渲染层是分开的，后续可以增加导出到 Remotion / HyperFrames 的适配器。

依赖均为宽松许可：React、React Flow、Zustand、Vite（MIT），puppeteer-core（Apache-2.0）。

## 参与开发

这个仓库是 npm workspaces 管理的 monorepo：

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
里的基准图对比。对比按 4×4 像素块取平均，差异块超过 0.5% 就失败，并把实际图、基准图和差异图写到 `test-results/visual/`。
有意改变画面时，先看过新画面，再运行 `npm run test:visual -- --update` 更新基准图，和改动一起提交。
基准图在 Linux 上生成；同版本 Chrome 的 Linux 机器上结果逐像素相同。Mac、Windows 或不同版本的 Chrome 文字边缘略有差别，按块平均后大多抵消。标题移动 3 像素（约 1.1% 的块）或转场透明度不对（约 4.9%）都会失败。

**浏览器测试**用 Playwright 驱动本机安装的 Google Chrome，覆盖流程画布的连线和转场、
舞台上的拖动缩放和关键帧、多选对齐编组锁定、字幕拖动和 SRT 导入、固化到代码、改代码后编辑器停留原处，
以及 AI 助手（用 `e2e/mock-model.mjs` 模拟一个 OpenAI 兼容的模型接口，不需要真的 key）。
测试操作的是示例项目的临时副本，不会改动 `examples/demo`。

每次推送到 `main` 和每个 Pull Request 都会在 GitHub Actions 上跑类型检查、单元测试和打包，
完整导出一次示例视频并检查结果（MP4 和 SRT 可以在那次运行的页面上下载）、跑画面回归测试和浏览器测试
（失败时差异图和 Playwright 报告同样可以下载），
并把两个包打包后在仓库之外新建一个项目，确认用户拿到的东西能装、能检查、能导出。

发布新版本：先把两个包的 `version` 改成同一个新版本号并提交，然后推送同名标签，
例如 `git tag v0.5.1 && git push origin v0.5.1`。`.github/workflows/release.yml` 会跑检查并把两个包发布到 npm
（通过 npm 可信发布，不保存任何令牌；每个包在 npmjs.com 上把本仓库和 `release.yml` 设为可信发布者，只允许暂存）。暂存的版本要由维护者在 npmjs.com 的 Staged Packages 里用两步验证批准后才正式发布。

## 当前限制

当前版本有意保持小而完整，以下尚未实现：

- 视频和音频的循环播放、变速；时间轴上没有波形和缩略图条。
- 字幕没有语音识别和逐词高亮，需要自己写或导入。
- 混音没有自动响度控制：多段声音叠加可能削波，需要自己调低音量。
- 关键帧只有直线运动和预设缓动：没有曲线路径和自定义贝塞尔曲线；文字的字号、颜色等样式不能做关键帧。
- 转场只有内置的几种，不能用代码自定义；整片开头和结尾没有淡入淡出。
- 没有自定义参考线；整组只能等比缩放，不能单向拉伸。
- 固化只认识 `defineVideo({...})` 里直接写出的结构；用循环或函数生成的场景和图层写不进去，会留在画布层。
- 导出只在本机进行，没有云端或分布式渲染。表情符号等内置字体没有的字符仍然用系统字体。
- AI 助手不能看画面（不读截图），也不能新增图片、视频等素材文件，只能使用项目里已有的素材。
- 图示：TeX 排的公式（`\frac`、`\mathcal` 等）在 PDF 里是轮廓，不能复制；正文字体排的简单公式是文字。
  参数图（依赖关系的节点图）还没有做；`holds` 检查只在取样的时刻上判断（几何检查会细找最小余量）。
- 方法总览图：没有菱形判断框和“上下两半”的组合梯形；竖排 block 的侧边残差连接要手写折线；作者的小尺寸图片在 300 ppi
  要求下只能放得很小。按文字描述生成的总览图在盲测里仍常被认出（最常见的理由是版面太规整、说明文字多），
  需要作者按自己的习惯再调整。

## 许可

[MIT](LICENSE)。随附和依赖的字体、地图数据、图标等第三方内容及其许可见 [THIRD_PARTY.md](THIRD_PARTY.md)。
