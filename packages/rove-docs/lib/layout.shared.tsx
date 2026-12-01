import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: (
        <span className="font-mono font-semibold tracking-tight">
          Rove
          <span aria-hidden className="rove-cursor" />
        </span>
      ),
    },
    githubUrl: 'https://github.com/Sma1lboy/rove',
  };
}
