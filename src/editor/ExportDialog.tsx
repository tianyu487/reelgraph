import { useEffect, useState } from 'react';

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
        if (!stop) setFailed('连接不到本地开发服务。请确认 npm run dev 仍在运行。');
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
      <div className="modal" role="dialog" aria-label="导出 MP4">
        <h2>导出 MP4</h2>
        {!__HAS_API__ ? (
          <>
            <p>这是在线演示，没有连接本地渲染。把仓库克隆到本地后，可以在编辑器里一键导出，或在终端运行：</p>
            <pre>npm run render</pre>
            <p className="note">导出用无头 Chrome 逐帧截图，再用 FFmpeg 合成画面并混入所有声音，画面与预览逐帧一致。</p>
          </>
        ) : failed ? (
          <p className="error">{failed}</p>
        ) : job?.state === 'error' ? (
          <p className="error">导出失败：{job.error}</p>
        ) : job?.state === 'done' ? (
          <>
            <p>
              已导出到 <code>out/video.mp4</code>。
            </p>
            {(job.warnings ?? []).map((w) => (
              <p key={w} className="error">
                注意：{w}
              </p>
            ))}
            <a className="btn btn-accent" href="/api/render/file" download="video.mp4">
              下载 video.mp4
            </a>
          </>
        ) : (
          <>
            <p>
              正在逐帧渲染… {job?.total ? `${job.frame} / ${job.total} 帧` : '启动浏览器'}
            </p>
            <div className="progress">
              <div style={{ width: `${percent}%` }} />
            </div>
          </>
        )}
        <div className="modal-foot">
          <button className="btn" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
