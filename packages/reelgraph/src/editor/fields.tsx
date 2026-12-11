import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Origin } from './store';
import { tr } from './i18n';

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

const ORIGIN_LABEL: Record<Origin, string> = { code: tr("代码"), edited: tr("代码 · 已调整"), canvas: tr("画布新增") };
const ORIGIN_TITLE: Record<Origin, string> = {
  code: tr("来自 video.tsx，未被手动修改"),
  edited: tr("来自代码，部分字段已在画布上手动调整"),
  canvas: tr("在画布上手动添加，保存在 canvas.json"),
};

export function OriginBadge({ origin }: { origin: Origin }) {
  return (
    <span className={`badge badge-${origin}`} title={ORIGIN_TITLE[origin]}>
      {ORIGIN_LABEL[origin]}
    </span>
  );
}

/** A labelled inspector row. Shows a marker when the value differs from the code, with one-click revert. */
export function Row({
  label,
  overridden,
  onReset,
  children,
  wide,
}: {
  label: string;
  overridden?: boolean;
  onReset?: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={cx('row', wide && 'row-wide')}>
      <div className="row-label">
        <span>{label}</span>
        {overridden && (
          <button className="reset" title={tr("已手动调整。点击还原为代码中的值")} onClick={onReset}>
            ↺
          </button>
        )}
      </div>
      <div className="row-control">{children}</div>
    </div>
  );
}

export function NumberInput({
  value,
  onChange,
  step = 1,
  min,
  max,
  placeholder,
  suffix,
}: {
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  step?: number;
  min?: number;
  max?: number;
  placeholder?: string;
  suffix?: string;
}) {
  const format = (v: number | undefined) => (v === undefined ? '' : String(Math.round(v * 1000) / 1000));
  const [text, setText] = useState(format(value));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setText(format(value));
  }, [value]);

  return (
    <label className="num">
      <input
        type="number"
        value={text}
        step={step}
        min={min}
        max={max}
        placeholder={placeholder}
        onFocus={() => (focused.current = true)}
        onBlur={() => {
          focused.current = false;
          setText(format(value));
        }}
        onChange={(e) => {
          setText(e.target.value);
          if (e.target.value.trim() === '') return onChange(undefined);
          let n = Number(e.target.value);
          if (!Number.isFinite(n)) return;
          if (min !== undefined) n = Math.max(min, n);
          if (max !== undefined) n = Math.min(max, n);
          onChange(n);
        }}
      />
      {suffix && <span className="num-suffix">{suffix}</span>}
    </label>
  );
}

export function ColorInput({
  value,
  onChange,
  placeholder,
}: {
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  placeholder?: string;
}) {
  const hex = /^#[0-9a-f]{6}$/i.test(value ?? '') ? value! : '#000000';
  return (
    <div className="color">
      <input type="color" value={hex} onChange={(e) => onChange(e.target.value)} aria-label={tr("选择颜色")} />
      <input
        type="text"
        value={value ?? ''}
        placeholder={placeholder ?? tr("无")}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value.trim() || undefined)}
      />
    </div>
  );
}

export function Select<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map(([v, label]) => (
        <option key={v} value={v}>
          {label}
        </option>
      ))}
    </select>
  );
}

/** Free-form JSON for values with no dedicated control. Applies on blur, only when it parses. */
export function JsonInput({ value, onChange }: { value: unknown; onChange: (value: unknown) => void }) {
  const pretty = JSON.stringify(value, null, 2);
  const [text, setText] = useState(pretty);
  const [error, setError] = useState(false);
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) {
      setText(pretty);
      setError(false);
    }
  }, [pretty]);

  return (
    <textarea
      className={cx('json', error && 'has-error')}
      value={text}
      rows={Math.min(12, text.split('\n').length)}
      spellCheck={false}
      onFocus={() => (focused.current = true)}
      onChange={(e) => {
        setText(e.target.value);
        try {
          JSON.parse(e.target.value);
          setError(false);
        } catch {
          setError(true);
        }
      }}
      onBlur={() => {
        focused.current = false;
        try {
          onChange(JSON.parse(text));
        } catch {
          setText(pretty);
          setError(false);
        }
      }}
    />
  );
}

export function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="section">
      <header className="section-head">
        <h3>{title}</h3>
        {action}
      </header>
      {children}
    </section>
  );
}
