// Line icons that only the board uses, drawn the same way as the rest
// (components/icons.tsx): one weight, a 20-unit grid, the current text colour.

import type { ReactNode } from "react";

interface IconProps {
  size?: number;
}

function Icon({ size = 20, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  );
}

/** The story: a closed book. */
export const IconStory = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 3.5h9.5a1 1 0 0 1 1 1v12H6a1.5 1.5 0 0 1 0-3h9.5" />
    <path d="M4.5 15V5a1.5 1.5 0 0 1 1.5-1.5" />
  </Icon>
);

/** A brief: lines of writing. */
export const IconBrief = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 5.5h12M4 10h12M4 14.5h7" />
  </Icon>
);

/** A panel: one frame with a balloon's tail. */
export const IconPanel = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3.5" y="4" width="13" height="12" rx="1.5" />
    <path d="M7 8.5h6M7 11.5h3" />
  </Icon>
);

/** A drawn sheet: a page with a picture on it. */
export const IconSheet = (p: IconProps) => (
  <Icon {...p}>
    <rect x="4.5" y="2.5" width="11" height="15" rx="1.5" />
    <path d="m4.5 13.5 3.2-3.2 2.6 2.6 1.7-1.7 3.5 3.5" />
    <circle cx="11.8" cy="6.8" r="1.1" />
  </Icon>
);

export const IconMinus = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 10h10" />
  </Icon>
);

/** Fit: the four corners of the screen. */
export const IconFit = (p: IconProps) => (
  <Icon {...p}>
    <path d="M7.5 3.5h-4v4M12.5 3.5h4v4M7.5 16.5h-4v-4M12.5 16.5h4v-4" />
    <rect x="7.5" y="7.5" width="5" height="5" rx="0.8" />
  </Icon>
);

/** Tidy: cards put back in rows. */
export const IconTidy = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3" y="3.5" width="5.5" height="5" rx="1" />
    <rect x="11.5" y="3.5" width="5.5" height="5" rx="1" />
    <rect x="3" y="11.5" width="5.5" height="5" rx="1" />
    <rect x="11.5" y="11.5" width="5.5" height="5" rx="1" />
  </Icon>
);

/** The overview map: a small frame inside a big one. */
export const IconMap = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3" y="4" width="14" height="12" rx="1.5" />
    <rect x="9.5" y="9.5" width="5" height="4" rx="0.6" />
  </Icon>
);

/** Open somewhere else: an arrow leaving a box. */
export const IconOpen = (p: IconProps) => (
  <Icon {...p}>
    <path d="M11 4h5v5M16 4l-7 7" />
    <path d="M14 11.5V15a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h3.5" />
  </Icon>
);
