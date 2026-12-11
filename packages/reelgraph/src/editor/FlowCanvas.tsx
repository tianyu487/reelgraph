/**
 * The flow canvas: assets, scenes and the output as nodes you can place freely.
 *
 *   asset ──▶ scene          the asset becomes a layer in that scene
 *   scene ──▶ scene ──▶ 输出  playback order
 *   audio ──▶ 输出            a sound over the whole video (music, voice-over)
 *
 * Scenes that are not wired towards the output are drafts: they stay on the
 * canvas but are not rendered. Swap one in by rewiring.
 */
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatTime, sequenceEntries, totalFrames } from '../core/timeline';
import { cueList } from '../core/captions';
import type { CaptionsAsset, TransitionType, VideoDoc } from '../core/types';
import { SceneView } from '../core/view';
import { cx, OriginBadge } from './fields';
import { flowPositions } from './layout';
import {
  addAsset,
  addLayer,
  addScene,
  addTrack,
  connectSequence,
  duplicateAsset,
  duplicateScene,
  openDiagram,
  openScene,
  originOf,
  removeElements,
  select,
  setLayout,
  setView,
  updateAsset,
  useEditor,
} from './store';
import { tr } from './i18n';

type FlowNode = Node<{ refId: string }>;
type EdgeData =
  | { kind: 'layer'; sceneId: string; layerId: string }
  | { kind: 'sequence'; sceneId: string; into: string | null }
  | { kind: 'track'; id: string };

const THUMB_WIDTH = 280;

/** Two characters, so the label fits in the gap between two scene nodes. */
const TRANSITION_LABEL: Record<TransitionType, string> = {
  fade: tr("淡化"),
  fadeBlack: tr("闪黑"),
  slideLeft: tr("左推"),
  slideRight: tr("右推"),
  slideUp: tr("上推"),
  slideDown: tr("下推"),
  wipe: tr("擦除"),
  zoom: tr("缩放@@transition"),
};

function buildNodes(doc: VideoDoc): FlowNode[] {
  const pos = flowPositions(doc);
  const at = (key: string) => pos[key] ?? { x: 0, y: 0 };
  return [
    ...Object.keys(doc.assets).map((id) => ({
      id: `asset:${id}`,
      type: 'asset',
      position: at(`asset:${id}`),
      data: { refId: id },
    })),
    ...Object.keys(doc.scenes).map((id) => ({
      id: `scene:${id}`,
      type: 'scene',
      position: at(`scene:${id}`),
      data: { refId: id },
    })),
    { id: 'output', type: 'videoOutput', position: at('output'), data: { refId: '' }, deletable: false },
  ];
}

function buildEdges(doc: VideoDoc): Edge[] {
  const edges: Edge[] = [];
  for (const [sceneId, scene] of Object.entries(doc.scenes)) {
    for (const [layerId, layer] of Object.entries(scene.layers)) {
      if (!doc.assets[layer.asset]) continue;
      edges.push({
        id: `layer:${sceneId}:${layerId}`,
        source: `asset:${layer.asset}`,
        sourceHandle: 'out',
        target: `scene:${sceneId}`,
        targetHandle: 'layers',
        className: 'edge-layer',
        data: { kind: 'layer', sceneId, layerId } satisfies EdgeData,
      });
    }
  }
  for (const [id, track] of Object.entries(doc.tracks ?? {})) {
    if (!doc.assets[track.asset]) continue;
    edges.push({
      id: `track:${id}`,
      source: `asset:${track.asset}`,
      sourceHandle: 'out',
      target: 'output',
      targetHandle: 'tracks',
      className: 'edge-track',
      data: { kind: 'track', id } satisfies EdgeData,
    });
  }
  const entries = sequenceEntries(doc);
  doc.sequence.forEach((sceneId, i) => {
    const next = doc.sequence[i + 1];
    // The wire into a scene carries that scene's transition.
    const transition = entries.find((e) => e.id === next)?.transition;
    edges.push({
      id: `seq:${sceneId}`,
      source: `scene:${sceneId}`,
      sourceHandle: 'next',
      target: next ? `scene:${next}` : 'output',
      targetHandle: next ? 'prev' : 'in',
      className: 'edge-seq',
      animated: true,
      ...(transition && {
        label: TRANSITION_LABEL[transition],
        labelStyle: { fill: '#1a1203', fontSize: 11, fontWeight: 700 },
        labelBgStyle: { fill: '#ffb224' },
        labelBgPadding: [5, 3] as [number, number],
        labelBgBorderRadius: 4,
      }),
      data: { kind: 'sequence', sceneId, into: next ?? null } satisfies EdgeData,
    });
  });
  return edges;
}

// ------------------------------------------------------------------ nodes

const KIND = {
  text: ['T', tr("文本")],
  image: ['▧', tr("图片")],
  video: ['▷', tr("视频")],
  audio: ['♪', tr("音频")],
  captions: ['CC', tr("字幕")],
  component: ['</>', tr("组件")],
  diagram: ['∠', tr("图示")],
} as const;

function AssetNode({ data, selected }: NodeProps<FlowNode>) {
  const id = data.refId;
  const asset = useEditor((s) => s.doc.assets[id]);
  const origin = useEditor((s) => originOf(s, ['assets', id]));
  if (!asset) return null;
  const [icon, kind] = KIND[asset.type];

  return (
    <div className={cx('node node-asset', `node-${asset.type}`, selected && 'is-selected')}>
      <div className="node-head">
        <span className="node-kind" title={kind}>
          {icon}
        </span>
        <span className="node-title">{asset.label ?? id}</span>
        <OriginBadge origin={origin} />
      </div>
      <div className="node-body">
        {asset.type === 'text' && (
          <textarea
            className="nodrag nowheel asset-text"
            value={asset.text}
            rows={3}
            placeholder={tr("输入文字")}
            onChange={(e) => updateAsset(id, { text: e.target.value }, { coalesce: `text:${id}` })}
          />
        )}
        {asset.type === 'image' &&
          (asset.src ? (
            <img className="asset-image" src={asset.src} alt="" draggable={false} />
          ) : (
            <div className="node-empty">{tr("在右侧面板填写图片地址或上传")}</div>
          ))}
        {asset.type === 'video' &&
          (asset.src ? (
            <video className="nodrag asset-video" src={asset.src} controls muted playsInline preload="metadata" />
          ) : (
            <div className="node-empty">{tr("在右侧面板填写视频地址或上传")}</div>
          ))}
        {asset.type === 'audio' &&
          (asset.src ? (
            <audio className="nodrag asset-audio" src={asset.src} controls preload="metadata" />
          ) : (
            <div className="node-empty">{tr("在右侧面板填写音频地址或上传")}</div>
          ))}
        {asset.type === 'captions' && <CaptionsSummary asset={asset} />}
        {asset.type === 'component' && (
          <div className="asset-component">
            <code>&lt;{asset.component} /&gt;</code>
            <span>{Object.keys(asset.props).join(' · ') || tr("无参数")}</span>
          </div>
        )}
      </div>
      <Handle type="source" id="out" position={Position.Right} className="handle handle-layer" />
    </div>
  );
}

function CaptionsSummary({ asset }: { asset: CaptionsAsset }) {
  const cues = cueList(asset);
  if (cues.length === 0) return <div className="node-empty">{tr("在右侧面板添加字幕或导入 SRT")}</div>;
  return (
    <div className="asset-captions">
      <b>
        {cues.length} {tr("条 · 到")} {cues[cues.length - 1].end.toFixed(1)}s
      </b>
      {cues.slice(0, 2).map((cue) => (
        <span key={cue.key}>{cue.text.replace(/\n/g, ' ')}</span>
      ))}
    </div>
  );
}

function SceneNode({ data, selected }: NodeProps<FlowNode>) {
  const id = data.refId;
  const doc = useEditor((s) => s.doc);
  const components = useEditor((s) => s.components);
  const origin = useEditor((s) => originOf(s, ['scenes', id]));
  const scene = doc.scenes[id];
  if (!scene) return null;
  const order = doc.sequence.indexOf(id);
  const entry = sequenceEntries(doc).find((e) => e.id === id);
  const scale = THUMB_WIDTH / doc.width;
  const frame = Math.min(scene.duration - 1, Math.round(scene.duration * 0.7));

  return (
    <div className={cx('node node-scene', selected && 'is-selected', order < 0 && 'is-draft')}>
      <Handle type="target" id="prev" position={Position.Left} className="handle handle-seq" style={{ top: 19 }} />
      <Handle type="target" id="layers" position={Position.Left} className="handle handle-layer" style={{ top: 120 }} />
      <div className="node-head">
        <span className="node-kind">{order >= 0 ? order + 1 : '–'}</span>
        <span className="node-title">{scene.label ?? id}</span>
        <span className="node-meta">{formatTime(scene.duration, doc.fps)}</span>
        <OriginBadge origin={origin} />
      </div>
      <div
        className="scene-thumb"
        style={{ width: THUMB_WIDTH, height: doc.height * scale }}
        onDoubleClick={() => openScene(id)}
        title={tr("双击进入画面编辑")}
      >
        <div style={{ transform: `scale(${scale})`, transformOrigin: '0 0', width: doc.width, height: doc.height }}>
          <SceneView doc={doc} sceneId={id} frame={frame} components={components} />
        </div>
      </div>
      <div className="node-foot">
        <span>
          {Object.keys(scene.layers).length} {tr("个图层")}{order < 0 && tr(" · 草稿（未接入输出）")}
          {entry?.transition && tr(" · 转场 {0} {1}", TRANSITION_LABEL[entry.transition], formatTime(entry.overlap, doc.fps))}
        </span>
        <button className="nodrag btn btn-small" onClick={() => openScene(id)}>
          {tr("编辑画面")}
        </button>
      </div>
      <Handle type="source" id="next" position={Position.Right} className="handle handle-seq" style={{ top: 19 }} />
    </div>
  );
}

function OutputNode({ selected }: NodeProps<FlowNode>) {
  const doc = useEditor((s) => s.doc);
  const total = totalFrames(doc);
  const tracks = Object.keys(doc.tracks ?? {}).length;
  return (
    <div className={cx('node node-output', selected && 'is-selected')}>
      <Handle type="target" id="in" position={Position.Left} className="handle handle-seq" style={{ top: 19 }} />
      <Handle type="target" id="tracks" position={Position.Left} className="handle handle-track" style={{ top: 94 }} />
      <div className="node-head">
        <span className="node-kind">▶</span>
        <span className="node-title">{tr("输出")}</span>
      </div>
      <div className="node-body output-info">
        <div>
          {doc.width}×{doc.height} · {doc.fps} fps
        </div>
        <div>
          {doc.sequence.length} {tr("个场景 ·")} {formatTime(total, doc.fps)}
        </div>
        <div className="output-tracks" title={tr("把音频节点连到这里，作为贯穿整片的配乐或旁白")}>
          ♪ {tracks > 0 ? tr("{0} 条整片音轨/字幕", tracks) : tr("把音频或字幕连到这里")}
        </div>
      </div>
      <div className="node-foot">
        <button className="nodrag btn btn-small btn-accent" onClick={() => setView('preview')}>
          {tr("预览成片")}
        </button>
      </div>
    </div>
  );
}

const nodeTypes = { asset: AssetNode, scene: SceneNode, videoOutput: OutputNode };

// ------------------------------------------------------------------ canvas

function Toolbar() {
  const rf = useReactFlow();
  const components = useEditor((s) => s.components);
  const selection = useEditor((s) => s.selection);
  const [menu, setMenu] = useState(false);
  const spot = useRef(0);

  /** New nodes land near the middle of the visible canvas: assets on the left, scenes on the right. */
  const dropPoint = (kind: 'asset' | 'scene' = 'asset') => {
    const pane = document.querySelector('.flow .react-flow')?.getBoundingClientRect();
    const n = spot.current++ % 5;
    const centre = rf.screenToFlowPosition({
      x: (pane?.left ?? 0) + (pane?.width ?? 800) / 2,
      y: (pane?.top ?? 0) + (pane?.height ?? 600) / 2,
    });
    return {
      x: Math.round(centre.x + (kind === 'asset' ? -300 : 20) + n * 28),
      y: Math.round(centre.y - 120 + n * 36),
    };
  };

  const duplicate = () => {
    if (selection?.kind === 'asset') duplicateAsset(selection.id);
    if (selection?.kind === 'scene') duplicateScene(selection.id);
  };

  return (
    <Panel position="top-left" className="flow-toolbar">
      <button className="btn" onClick={() => addAsset({ type: 'text', text: tr("新文本") }, dropPoint())}>
        {tr("＋ 文本")}
      </button>
      <button className="btn" onClick={() => addAsset({ type: 'image', src: '' }, dropPoint())}>
        {tr("＋ 图片")}
      </button>
      <button className="btn" onClick={() => addAsset({ type: 'video', src: '' }, dropPoint())}>
        {tr("＋ 视频")}
      </button>
      <button className="btn" onClick={() => addAsset({ type: 'audio', src: '' }, dropPoint())}>
        {tr("＋ 音频")}
      </button>
      <button className="btn" onClick={() => addAsset({ type: 'captions', cues: {} }, dropPoint())}>
        {tr("＋ 字幕")}
      </button>
      <div className="menu-anchor">
        <button className="btn" onClick={() => setMenu((v) => !v)} disabled={Object.keys(components).length === 0}>
          {tr("＋ 组件 ▾")}
        </button>
        {menu && (
          <div className="menu" onMouseLeave={() => setMenu(false)}>
            {Object.keys(components).map((name) => (
              <button
                key={name}
                onClick={() => {
                  addAsset({ type: 'component', component: name, props: {} }, dropPoint());
                  setMenu(false);
                }}
              >
                &lt;{name} /&gt;
              </button>
            ))}
          </div>
        )}
      </div>
      <button className="btn" onClick={() => addScene(dropPoint('scene'))}>
        {tr("＋ 场景")}
      </button>
      <span className="toolbar-sep" />
      <button
        className="btn"
        onClick={duplicate}
        disabled={selection?.kind !== 'asset' && selection?.kind !== 'scene'}
        title={tr("复制选中的节点（Ctrl/⌘ + D）")}
      >
        {tr("复制节点")}
      </button>
    </Panel>
  );
}

function Canvas() {
  const doc = useEditor((s) => s.doc);
  const rf = useReactFlow();
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [hint, setHint] = useState('');

  // The document is the source of truth. React Flow keeps only what is its own: size, selection, drag state.
  useEffect(() => {
    setNodes((prev) => {
      const old = new Map(prev.map((n) => [n.id, n]));
      return buildNodes(doc).map((n) => {
        const o = old.get(n.id);
        if (!o) return n;
        if (o.dragging || (o.position.x === n.position.x && o.position.y === n.position.y)) return o;
        return { ...o, position: n.position };
      });
    });
    setEdges((prev) => {
      const old = new Map(prev.map((e) => [e.id, e]));
      return buildEdges(doc).map((e) => ({ ...e, selected: old.get(e.id)?.selected }));
    });
  }, [doc, setNodes, setEdges]);

  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => setHint(''), 3200);
    return () => clearTimeout(t);
  }, [hint]);

  const isValidConnection = useCallback((c: Connection | Edge) => {
    if (c.source === c.target) return false;
    if (c.source.startsWith('asset:')) {
      if (c.target.startsWith('scene:')) return c.targetHandle === 'layers';
      // Only sound and subtitles can go straight to the output, to run over the whole video.
      const kind = useEditor.getState().doc.assets[c.source.slice('asset:'.length)]?.type;
      return c.target === 'output' && c.targetHandle === 'tracks' && (kind === 'audio' || kind === 'captions');
    }
    if (c.source.startsWith('scene:')) {
      return (
        (c.target === 'output' && c.targetHandle === 'in') ||
        (c.target.startsWith('scene:') && c.targetHandle === 'prev')
      );
    }
    return false;
  }, []);

  const onConnect = useCallback((c: Connection) => {
    const source = c.source.slice(c.source.indexOf(':') + 1);
    const target = c.target === 'output' ? 'output' : c.target.slice(c.target.indexOf(':') + 1);
    if (c.source.startsWith('asset:')) {
      if (target === 'output') addTrack(source);
      else addLayer(target, source);
    } else if (!connectSequence(source, target)) {
      setHint(tr("这两个场景都还没接入输出。先把其中一个连到「输出」节点。"));
    }
  }, []);

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onConnect={onConnect}
      isValidConnection={isValidConnection}
      onNodeClick={(_, node) => {
        if (node.type === 'asset') select({ kind: 'asset', id: node.data.refId });
        else if (node.type === 'scene') select({ kind: 'scene', id: node.data.refId });
        else select({ kind: 'output' });
      }}
      onEdgeClick={(_, edge) => {
        const d = edge.data as EdgeData | undefined;
        if (d?.kind === 'layer') select({ kind: 'layer', sceneId: d.sceneId, layerId: d.layerId });
        else if (d?.kind === 'track') select({ kind: 'track', id: d.id });
        // The cut between two scenes is set on the scene it leads into.
        else if (d?.kind === 'sequence') select(d.into ? { kind: 'scene', id: d.into } : { kind: 'output' });
      }}
      onPaneClick={() => select(null)}
      onNodeDoubleClick={(_, node) => {
        if (node.type === 'scene') openScene(node.data.refId);
        if (node.type === 'asset' && useEditor.getState().doc.assets[node.data.refId]?.type === 'diagram') openDiagram(node.data.refId);
      }}
      onNodeDragStop={(_, __, dragged) => {
        setLayout(Object.fromEntries(dragged.map((n) => [n.id, n.position])));
      }}
      onDelete={({ nodes: gone, edges: cut }) => {
        const data = cut.map((e) => e.data as EdgeData | undefined);
        removeElements({
          assets: gone.filter((n) => n.type === 'asset').map((n) => n.data.refId),
          scenes: gone.filter((n) => n.type === 'scene').map((n) => n.data.refId),
          layers: data.flatMap((d) => (d?.kind === 'layer' ? [{ sceneId: d.sceneId, layerId: d.layerId }] : [])),
          unsequence: data.flatMap((d) => (d?.kind === 'sequence' ? [d.sceneId] : [])),
          tracks: data.flatMap((d) => (d?.kind === 'track' ? [d.id] : [])),
        });
      }}
      forceColorMode="dark"
      fitView
      fitViewOptions={{ padding: '6%', maxZoom: 1 }}
      minZoom={0.15}
      maxZoom={1.75}
      connectionRadius={28}
      zoomOnDoubleClick={false}
      deleteKeyCode={['Backspace', 'Delete']}
    >
      <Background variant={BackgroundVariant.Dots} gap={24} size={1.4} color="#2a2e38" />
      <Controls showInteractive={false} />
      <Toolbar />
      <Panel position="bottom-center" className="flow-legend">
        <span>
          <i className="legend-line legend-layer" /> {tr("素材 → 场景：成为图层")}
        </span>
        <span>
          <i className="legend-line legend-seq" /> {tr("场景 → 场景 → 输出：播放顺序")}
        </span>
        <span>
          <i className="legend-line legend-track" /> {tr("音频/字幕 → 输出：贯穿整片")}
        </span>
        <span>{tr("点场景之间的连线设置转场 · 双击场景进入画面编辑")}</span>
      </Panel>
      {hint && (
        <Panel position="top-center" className="flow-hint">
          {hint}
        </Panel>
      )}
    </ReactFlow>
  );
}

export function FlowCanvas() {
  return (
    <div className="flow">
      <ReactFlowProvider>
        <Canvas />
      </ReactFlowProvider>
    </div>
  );
}
