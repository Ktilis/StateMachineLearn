import type { CSSProperties } from 'react';

type IconName =
  | 'terminal'
  | 'arrow'
  | 'restart'
  | 'upload'
  | 'check'
  | 'alert'
  | 'pause'
  | 'play'
  | 'chevron'
  | 'file'
  | 'close';
const paths: Record<IconName, string> = {
  terminal: 'm5 6 6 6-6 6M13 18h6',
  arrow: 'M5 12h14m-5-5 5 5-5 5',
  restart: 'M3 10a9 9 0 1 1 2.6 8.4M3 4v6h6',
  upload: 'M12 16V3m-5 5 5-5 5 5M4 16v4h16v-4',
  check: 'm5 12 4 4L19 6',
  alert: 'M12 8v5m0 3h.01M10 3 1 19h22L14 3Z',
  pause: 'M8 5v14M16 5v14',
  play: 'm8 5 11 7-11 7Z',
  chevron: 'm9 5 7 7-7 7',
  file: 'M14 2H5v20h14V7Zm0 0v5h5M8 12h8M8 16h8',
  close: 'm6 6 12 12M6 18 18 6',
};
export function Icon({
  name,
  size = 18,
  className,
  style,
}: {
  name: IconName;
  size?: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      style={style}
    >
      <path d={paths[name]} />
    </svg>
  );
}
