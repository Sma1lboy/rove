'use client';

import { type MouseEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface DocFigureProps {
  src: string;
  alt?: string;
  title?: string;
  caption?: ReactNode;
  width?: number | string;
  height?: number | string;
}

const KNOWN_WORDS: Record<string, string> = {
  acp: 'ACP',
  android: 'Android',
  api: 'API',
  ci: 'CI',
  cli: 'CLI',
  docker: 'Docker',
  e2b: 'E2B',
  git: 'Git',
  hmr: 'HMR',
  ios: 'iOS',
  ipc: 'IPC',
  kanban: 'Kanban',
  lark: 'Lark',
  layerfs: 'LayerFS',
  macos: 'macOS',
  mcp: 'MCP',
  nat: 'NAT',
  pr: 'PR',
  rove: 'Rove',
  ssh: 'SSH',
  tui: 'TUI',
  ui: 'UI',
  wechat: 'WeChat',
  weixin: 'WeChat',
  windows: 'Windows',
};

function isSvgSource(src: string): boolean {
  const clean = src.split(/[?#]/, 1)[0] ?? '';
  return /\.svg$/i.test(clean) || src.startsWith('data:image/svg+xml');
}

function formatFigureLabel(src: string, title?: string, alt?: string): string {
  const cleanTitle = title?.trim();
  if (cleanTitle && cleanTitle.length <= 64) return cleanTitle;

  const pathOnly = src.split(/[?#]/, 1)[0] ?? '';
  const fileName = pathOnly.split('/').pop() ?? '';
  const withoutExt = fileName.replace(/\.[a-z0-9]+$/i, '');
  const stem = withoutExt.replace(/\.[a-z0-9_-]{6,}$/i, '');

  if (stem && !/^[0-9a-f]{16,}$/i.test(stem)) {
    const words = stem.split(/[-_\s]+/).filter(Boolean);
    if (words.length > 0) {
      return words
        .map((word, index) => {
          const lower = word.toLowerCase();
          if (KNOWN_WORDS[lower]) return KNOWN_WORDS[lower];
          if (index === 0) return lower.charAt(0).toUpperCase() + lower.slice(1);
          return lower;
        })
        .join(' ');
    }
  }

  const cleanAlt = alt?.trim();
  if (cleanAlt) {
    if (cleanAlt.length <= 48) return cleanAlt;
    const clipped = cleanAlt.slice(0, 48).replace(/\s+\S*$/, '');
    return `${clipped || cleanAlt.slice(0, 48)}…`;
  }

  return 'Figure';
}

export function DocFigure({ src, alt = '', title, caption, width, height }: DocFigureProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const svg = isSvgSource(src);
  const label = formatFigureLabel(src, title, alt);
  const captionContent = caption ?? (alt.trim() || null);

  const close = useCallback(() => {
    setOpen(false);
    requestAnimationFrame(() => {
      triggerRef.current?.focus();
    });
  }, []);

  useEffect(() => {
    if (!open) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      } else if (event.key === 'Tab') {
        event.preventDefault();
        closeRef.current?.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, close]);

  const handleBackdropClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) close();
  };

  return (
    <>
      <figure className="rove-figure not-prose">
        <div className="rove-figure-bar">
          <span className="rove-figure-title">
            <span className="rove-figure-dot" aria-hidden="true" />
            <span>{label}</span>
          </span>
          <span className="rove-figure-hint" aria-hidden="true">
            Click to zoom
          </span>
        </div>

        <button
          ref={triggerRef}
          type="button"
          className={svg ? 'rove-figure-stage is-svg' : 'rove-figure-stage'}
          aria-label={`Zoom figure: ${label}`}
          onClick={() => setOpen(true)}
        >
          <img src={src} alt={alt} width={width} height={height} loading="lazy" decoding="async" />
        </button>

        {captionContent ? <figcaption className="rove-figure-caption">{captionContent}</figcaption> : null}
      </figure>

      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={dialogRef}
              tabIndex={-1}
              className="rove-lightbox"
              role="dialog"
              aria-modal="true"
              aria-label={label}
              onClick={handleBackdropClick}
              onKeyDown={(event) => {
                if (event.key === 'Escape') close();
              }}
            >
              <div className="rove-lightbox-panel">
                <div className="rove-lightbox-bar">
                  <span className="rove-figure-title">
                    <span className="rove-figure-dot" aria-hidden="true" />
                    <span>{label}</span>
                  </span>
                  <button ref={closeRef} type="button" className="rove-lightbox-close" onClick={close}>
                    Esc · Close
                  </button>
                </div>

                <div className={svg ? 'rove-lightbox-media is-svg' : 'rove-lightbox-media'}>
                  <img src={src} alt={alt} decoding="async" />
                </div>

                {captionContent ? <div className="rove-lightbox-caption">{captionContent}</div> : null}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
