import type { ReactNode } from 'react';

export type IconName =
  | 'activity'
  | 'alert'
  | 'arrow-down'
  | 'arrow-left'
  | 'arrow-up'
  | 'baby'
  | 'bag'
  | 'basket'
  | 'bolt'
  | 'bell'
  | 'book'
  | 'briefcase'
  | 'car'
  | 'calendar'
  | 'cards'
  | 'chart'
  | 'check'
  | 'chevron-down'
  | 'chevron-left'
  | 'chevron-right'
  | 'close'
  | 'coffee'
  | 'coins'
  | 'credit-card'
  | 'dots'
  | 'download'
  | 'dumbbell'
  | 'edit'
  | 'eye'
  | 'file'
  | 'fuel'
  | 'gamepad'
  | 'gift'
  | 'graduation'
  | 'grid'
  | 'heart'
  | 'help'
  | 'hide'
  | 'history'
  | 'home'
  | 'landmark'
  | 'logout'
  | 'menu'
  | 'moon'
  | 'more'
  | 'music'
  | 'paperclip'
  | 'paw'
  | 'phone'
  | 'piggy'
  | 'pill'
  | 'plane'
  | 'plus'
  | 'receipt'
  | 'repeat'
  | 'restore'
  | 'search'
  | 'shield'
  | 'shirt'
  | 'settings'
  | 'sliders'
  | 'sun'
  | 'sparkle'
  | 'tag'
  | 'trash'
  | 'tv'
  | 'upload'
  | 'user'
  | 'utensils'
  | 'wallet'
  | 'wifi'
  | 'wrench';

const icons: Record<IconName, ReactNode> = {
  activity: <path d="M3 12h4l3-8 4 16 3-8h4" />,
  alert: (
    <>
      <path d="M12 9v4m0 4h.01" />
      <path d="M10.3 3.8 2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.8a2 2 0 0 0-3.4 0Z" />
    </>
  ),
  'arrow-down': <path d="M12 5v14m-7-5 7 7 7-7" />,
  'arrow-left': <path d="M19 12H5m6-7-7 7 7 7" />,
  'arrow-up': <path d="M12 19V5m-7 5 7-7 7 7" />,
  bag: <path d="M5 8h14l1 13H4L5 8Zm4 0a3 3 0 0 1 6 0" />,
  basket: <path d="m4 10 2 10h12l2-10H4Zm4 0 4-7 4 7m-4 3v4m-4-4 .5 4m7.5-4-.5 4" />,
  bolt: <path d="m13 2-3 9h7L9 22l2-9H5l8-11Z" />,
  bell: (
    <>
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
      <path d="M10 21h4" />
    </>
  ),
  briefcase: <path d="M3 8h18v12H3zM8 8V5h8v3M3 12h18m-11 0v2h4v-2" />,
  car: <path d="m5 11 2-5h10l2 5m-15 0h16l1 7h-3v-2H6v2H3l1-7Zm2 0h10" />,
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M16 3v4M8 3v4M3 10h18" />
    </>
  ),
  cards: (
    <>
      <rect x="3" y="5" width="18" height="15" rx="2" />
      <path d="M3 10h18M7 15h3" />
    </>
  ),
  chart: <path d="M4 19V5m0 14h17M8 15l4-4 3 2 5-6" />,
  check: <path d="m5 12 4 4L19 6" />,
  'chevron-down': <path d="m6 9 6 6 6-6" />,
  'chevron-left': <path d="m15 18-6-6 6-6" />,
  'chevron-right': <path d="m9 18 6-6-6-6" />,
  close: <path d="M18 6 6 18M6 6l12 12" />,
  coffee: (
    <path d="M5 8h12v7a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V8Zm12 2h2a2 2 0 0 1 0 4h-2M8 4v2m4-2v2m4-2v2" />
  ),
  'credit-card': (
    <>
      <rect x="2.5" y="4.5" width="19" height="15" rx="2" />
      <path d="M2.5 9.5h19M6.5 15h4" />
    </>
  ),
  dots: (
    <>
      <circle cx="5" cy="12" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="19" cy="12" r="1" />
    </>
  ),
  download: <path d="M12 3v12m-5-5 5 5 5-5M4 19h16" />,
  edit: (
    <>
      <path d="M12 20h9" />
      <path d="m16.5 3.5 4 4L7 21H3v-4L16.5 3.5Z" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s3.8-7 10-7 10 7 10 7-3.8 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  file: (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6M8 13h8M8 17h5" />
    </>
  ),
  grid: (
    <>
      <rect x="3" y="3" width="8" height="8" rx="2" />
      <rect x="13" y="3" width="8" height="5" rx="2" />
      <rect x="13" y="10" width="8" height="11" rx="2" />
      <rect x="3" y="13" width="8" height="8" rx="2" />
    </>
  ),
  heart: (
    <path d="M20.8 8.8c0 5.2-8.8 11-8.8 11s-8.8-5.8-8.8-11a4.6 4.6 0 0 1 8.8-1.7 4.6 4.6 0 0 1 8.8 1.7Z" />
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.6 9a2.5 2.5 0 1 1 4.3 1.7c-1.1 1.1-1.9 1.4-1.9 3.3M12 17h.01" />
    </>
  ),
  home: <path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1V10Z" />,
  hide: (
    <>
      <path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8" />
      <path d="M9.9 5.2A10.8 10.8 0 0 1 12 5c5.5 0 9 7 9 7a16 16 0 0 1-3.1 3.7M6.2 6.2C4.1 7.6 3 10 3 12s3.5 7 9 7c.9 0 1.8-.1 2.5-.4" />
    </>
  ),
  history: (
    <>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5M12 7v5l3 2" />
    </>
  ),
  logout: (
    <>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="m16 17 5-5-5-5M21 12H9" />
    </>
  ),
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  moon: <path d="M20.5 15.5A8.5 8.5 0 0 1 8.5 3.5 8.5 8.5 0 1 0 20.5 15.5Z" />,
  more: (
    <>
      <circle cx="12" cy="5" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="12" cy="19" r="1" />
    </>
  ),
  paperclip: (
    <path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" />
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  receipt: (
    <>
      <path d="M5 3h14v18l-3-2-4 2-4-2-3 2z" />
      <path d="M9 8h6M9 12h6M9 16h3" />
    </>
  ),
  repeat: <path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3" />,
  restore: (
    <>
      <path d="M3 7v6h6" />
      <path d="M21 17a9 9 0 0 0-15-6.7L3 13" />
    </>
  ),
  search: (
    <>
      <circle cx="10.8" cy="10.8" r="6.8" />
      <path d="m16 16 4.5 4.5" />
    </>
  ),
  shield: <path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Zm-3-11 2 2 4-4" />,
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.6a8 8 0 0 1-1.8 1l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.8-1l-1.7.6-1.4-2.4 1.4-1.1a7 7 0 0 1 0-2l-1.4-1.1 1.4-2.4 1.7.6a8 8 0 0 1 1.8-1l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.8 1l1.7-.6 1.4 2.4-1.4 1.1a7 7 0 0 1 0 2Z" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 6h16M4 12h16M4 18h16" />
      <circle cx="9" cy="6" r="2" fill="currentColor" stroke="none" />
      <circle cx="15" cy="12" r="2" fill="currentColor" stroke="none" />
      <circle cx="10" cy="18" r="2" fill="currentColor" stroke="none" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </>
  ),
  sparkle: (
    <>
      <path d="m12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z" />
      <path d="m19 16 .9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16Z" />
    </>
  ),
  trash: (
    <>
      <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M10 11v6M14 11v6" />
    </>
  ),
  upload: <path d="M12 15V3m-5 5 5-5 5 5M4 19h16" />,
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20a8 8 0 0 1 16 0" />
    </>
  ),
  wallet: (
    <>
      <path d="M4 6.5h15a2 2 0 0 1 2 2V19H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h13" />
      <path d="M21 11h-5a2 2 0 0 0 0 4h5M16 13h.01" />
    </>
  ),
  baby: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M9 12h.01M15 12h.01M9.5 15.5a3.5 3.5 0 0 0 5 0M12 4a2.5 2.5 0 0 1 2 3.5" />
    </>
  ),
  book: (
    <>
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v18H6.5A2.5 2.5 0 0 1 4 18.5v-13Z" />
      <path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20" />
    </>
  ),
  coins: (
    <>
      <circle cx="8.5" cy="8.5" r="5" />
      <path d="M18.1 10.4a5 5 0 1 1-7.7 7.7" />
      <path d="M8.5 6.5v4M14 14h2" />
    </>
  ),
  dumbbell: (
    <>
      <path d="M6.5 6.5 17.5 17.5M21 21l-1-1M3 3l1 1M18 22l4-4M2 6l4-4M3 10l7-7M14 21l7-7" />
    </>
  ),
  fuel: (
    <>
      <path d="M4 20V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v15M3 20h13M7 7h5v4H7z" />
      <path d="M15 11h2a2 2 0 0 1 2 2v3a2 2 0 0 0 2 2v-7l-2.5-2.5" />
    </>
  ),
  gamepad: (
    <>
      <rect x="2.5" y="6.5" width="19" height="11" rx="4" />
      <path d="M7.5 10v4M5.5 12h4M15.5 11h.01M17.5 13h.01" />
    </>
  ),
  gift: (
    <>
      <rect x="3" y="8" width="18" height="4" rx="1" />
      <path d="M12 8v13M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
      <path d="M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5" />
    </>
  ),
  graduation: (
    <>
      <path d="m2 10 10-5 10 5-10 5-10-5Z" />
      <path d="M6 12v5c0 1.7 2.7 3 6 3s6-1.3 6-3v-5M22 10v6" />
    </>
  ),
  landmark: (
    <>
      <path d="M3 21h18M4 18h16M6 18v-7M10 18v-7M14 18v-7M18 18v-7M3 11l9-7 9 7H3Z" />
    </>
  ),
  music: (
    <>
      <path d="M9 18V6l11-2v12" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="17.5" cy="16" r="2.5" />
    </>
  ),
  paw: (
    <>
      <circle cx="7.5" cy="8.5" r="1.5" />
      <circle cx="12" cy="6.5" r="1.5" />
      <circle cx="16.5" cy="8.5" r="1.5" />
      <path d="M7 15.5c0-2.2 2.2-4 5-4s5 1.8 5 4a3 3 0 0 1-3 3h-4a3 3 0 0 1-3-3Z" />
    </>
  ),
  phone: (
    <>
      <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
      <path d="M11 18h2" />
    </>
  ),
  piggy: (
    <>
      <path d="M19 11a7 7 0 0 0-13.5-2.5L3 9v3l2 1a7 7 0 0 0 2.5 4.2V20h3v-1.5h4V20h3v-2.5A7 7 0 0 0 19 11Z" />
      <path d="M19 11h2M12 7h2" />
    </>
  ),
  pill: (
    <>
      <path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z" />
      <path d="m8.5 8.5 7 7" />
    </>
  ),
  plane: (
    <>
      <path d="M17.8 19.2 16 11l3.5-3.5a1.5 1.5 0 0 0-2.1-2.1L13.9 8.9 5.7 7.1 4 8.8l6.3 3.4-2.8 2.8-2.6-.5-1.4 1.4 3.6 1.4 1.4 3.6 1.4-1.4-.5-2.6 2.8-2.8 3.4 6.3 1.7-1.7Z" />
    </>
  ),
  shirt: (
    <>
      <path d="M20.4 6 16 3.5a4 4 0 0 1-8 0L3.6 6 2 10.5l3.5 1.5V20a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-8l3.5-1.5L20.4 6Z" />
    </>
  ),
  tag: (
    <>
      <path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z" />
      <circle cx="7.5" cy="7.5" r="1" />
    </>
  ),
  tv: (
    <>
      <rect x="2.5" y="6.5" width="19" height="13" rx="2" />
      <path d="m17 2.5-5 4-5-4" />
    </>
  ),
  utensils: (
    <>
      <path d="M4 3v7a3 3 0 0 0 6 0V3M7 3v18M15 3v18M15 3c2.5 0 4 2.2 4 5s-1.5 5-4 5" />
    </>
  ),
  wifi: (
    <>
      <path d="M5 12.6a10 10 0 0 1 14 0M8.5 16.1a5 5 0 0 1 7 0M2 9a15 15 0 0 1 20 0M12 20h.01" />
    </>
  ),
  wrench: (
    <>
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-8 8l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 8-8l-3.8 3.8Z" />
    </>
  ),
};

export function DashboardIcon({
  name,
  size = 18,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {icons[name]}
    </svg>
  );
}
