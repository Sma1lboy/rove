import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';

function RoveBrandMark() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width="22"
      height="22"
      aria-hidden="true"
      className="shrink-0 rounded-[5px] ring-1 ring-inset ring-white/10"
    >
      <rect width="64" height="64" rx="14" fill="#191713" />
      <path
        d="M19 13 H12 V51 H19"
        stroke="#CC785C"
        strokeWidth="7"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M12 13 V51"
        stroke="#CC785C"
        strokeWidth="4"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <g transform="translate(19.811 45.000) scale(0.01745 -0.01745)">
        <path
          d="M111 0H419V521H689C690 521 691 521 692 521L956 0H1286L987 579C1154 656 1253 804 1253 1001C1253 1301 1043 1490 707 1490H111ZM419 768V1234H688C851 1234 952 1143 952 1001C952 859 851 768 689 768Z"
          fill="#EAE7DF"
        />
      </g>
      <path
        d="M45 13 H52 V51 H45"
        stroke="#CC785C"
        strokeWidth="7"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M52 13 V51"
        stroke="#CC785C"
        strokeWidth="4"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: (
        <span className="inline-flex items-center gap-2 font-mono font-semibold tracking-tight">
          <RoveBrandMark />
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
