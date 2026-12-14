import icon from '@/app/icon.svg';
import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: (
        <span className="inline-flex items-center gap-2 font-mono font-semibold tracking-tight">
          <img src={icon.src} alt="" width={22} height={22} className="size-[22px] shrink-0 rounded-[5px] ring-1 ring-white/10" />
          <span>
            Rove
            <span aria-hidden className="rove-cursor" />
          </span>
        </span>
      ),
    },
    githubUrl: 'https://github.com/Sma1lboy/rove',
  };
}
