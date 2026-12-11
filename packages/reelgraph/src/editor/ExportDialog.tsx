import { useEffect, useState } from 'react';
import { tr } from './i18n';

interface Job {
  state: 'idle' | 'running' | 'done' | 'error';
  frame: number;
  total: number;
  error: string;
  warnings?: string[];
}

/** Starts an MP4 export on the dev server and follows its progress. */
export function ExportDialog({ onClose }: { onClose: () => void }) {
  const [job, setJob] = useState<Job | null>(null);
  const [failed, setFailed] = useState('');

  useEffect(() => {
    if (!__HAS_API__) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async (method: 'POST' | 'GET') => {
      try {
        const next: Job = await fetch('/api/render', { method }).then((r) => r.json());
        if (stop) return;
        setJob(next);
        if (next.state === 'running') timer = setTimeout(() => poll('GET'), 400);
      } catch {
        if (!stop) setFailed(tr("连接不到本地开发服务。请确认 npm run dev 仍在运行。"));
      }
    };
    poll('POST');
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, []);

  const percent = job && job.total ? Math.round((job.frame / job.total) * 100) : 0;

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label={tr("导出 MP4")}>
        <h2>{tr("导出 MP4")}</h2>
        {!__HAS_API__ ? (
          <>
            <p>{tr("这是在线演示，没有连接本地渲染。把仓库克隆到本地后，可以在编辑器里一键导出，或在终端运行：")}</p>
            <pre>npm run render</pre>
            <p className="note">{tr("导出用无头 Chrome 逐帧截图，再用 FFmpeg 合成画面并混入所有声音，画面与预览逐帧一致。")}</p>
          </>
        ) : failed ? (
          <p className="error">{failed}</p>
        ) : job?.state === 'error' ? (
          <p className="error">{tr("导出失败：")}{job.error}</p>
        ) : job?.state === 'done' ? (
          <>
            <p>
              {tr("已导出到")} <code>out/video.mp4</code>{tr("。")}
            </p>
            {(job.warnings ?? []).map((w) => (
              <p key={w} className="error">
                {tr("注意：")}{w}
              </p>
            ))}
            <a className="btn btn-accent" href="/api/render/file" download="video.mp4">
              {tr("下载 video.mp4")}
            </a>
          </>
        ) : (
          <>
            <p>
              {tr("正在逐帧渲染…")} {job?.total ? tr("{0} / {1} 帧", job.frame, job.total) : tr("启动浏览器")}
            </p>
            <div className="progress">
              <div style={{ width: `${percent}%` }} />
            </div>
          </>
        )}
        <div className="modal-foot">
          <button className="btn" onClick={onClose}>
            {tr("关闭")}
          </button>
        </div>
      </div>
    </div>
  );
}
