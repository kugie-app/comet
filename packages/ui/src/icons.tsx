import type * as React from "react";

// Comet's 14px stroke icons, copied from the Paper System page. Stroke 1.4, round caps.
// Colour follows currentColor so a parent's text-* class tints them.
const paths = {
  mail: "M2 4.5h10v6.5H2zM2 4.5l5 3.5 5-3.5",
  star: "M7 1.8l1.6 3.3 3.6.5-2.6 2.5.6 3.6L7 10l-3.2 1.7.6-3.6-2.6-2.5 3.6-.5z",
  trash: "M2.5 4h9M5.5 4V2.5h3V4M3.5 4l.6 7.5h5.8L10.5 4",
  newsletters: "M2 3.5h10M2 7h10M2 10.5h6",
  notifications: "M7 2a3.5 3.5 0 0 1 3.5 3.5V9l1 1.5h-9L3.5 9V5.5A3.5 3.5 0 0 1 7 2zM5.8 12.2h2.4",
  receipts: "M3 1.5h8v11l-2-1.2-2 1.2-2-1.2-2 1.2zM5 5h4M5 8h4",
  social: "M5 6.2a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM1.8 12c.3-2 1.6-3.3 3.2-3.3S7.9 10 8.2 12M9.5 6.5a1.7 1.7 0 1 0 0-3.4M10.2 8.8c1.2.3 1.9 1.4 2.1 3.2",
  updates: "M1.8 7.3V2.3a.5.5 0 0 1 .5-.5h5l5 5-5.5 5.5zM4.6 3.7a.9.9 0 1 0 0 1.8.9.9 0 0 0 0-1.8z",
  archive: "M2 3h10v2H2zM3 5v6h8V5M5.5 7.5h3",
  sparkle: "M7 1.5v3M7 9.5v3M1.5 7h3M9.5 7h3M3.2 3.2l1.6 1.6M9.2 9.2l1.6 1.6M10.8 3.2L9.2 4.8M4.8 9.2l-1.6 1.6",
  search: "M6 2a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM9 9l3 3",
  chevronDown: "M4.5 5.5L7 8l2.5-2.5",
  check: "M3 7.3l2.6 2.6L11 4.5",
  imageBlocked: "M2.8 2.5h8.4a1.3 1.3 0 0 1 1.3 1.3v6.4a1.3 1.3 0 0 1-1.3 1.3H2.8a1.3 1.3 0 0 1-1.3-1.3V3.8a1.3 1.3 0 0 1 1.3-1.3zM1.5 9.5l3-3 3 3 2-2 3 3M2 12L12 2",
  reply: "M5.5 3.5L2 7l3.5 3.5M2.3 7h6.2a3.5 3.5 0 0 1 3.5 3.5V11",
  forward: "M8.5 3.5L12 7l-3.5 3.5M11.7 7H5.5A3.5 3.5 0 0 0 2 10.5V11",
  clock: "M7 1.8a5.2 5.2 0 1 0 0 10.4A5.2 5.2 0 0 0 7 1.8zM7 4.3V7l1.8 1.2",
  compose: "M9.5 2.5l2 2L5 11H3V9zM8 4l2 2",
  plus: "M7 2.5v9M2.5 7h9",
  settings: "M7 4.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4zM7 1.5v1.4M7 11.1v1.4M1.5 7h1.4M11.1 7h1.4M3.1 3.1l1 1M9.9 9.9l1 1M10.9 3.1l-1 1M4.1 9.9l-1 1",
  unlink: "M5.8 8.2L4.3 9.7a1.8 1.8 0 0 1-2.5-2.5l1.5-1.5M8.2 5.8l1.5-1.5a1.8 1.8 0 0 0-2.5-2.5L5.7 3.3M2 2l10 10",
  paperclip: "M11.5 6.5l-4.6 4.6a2.6 2.6 0 0 1-3.7-3.7L7.9 2.7a1.7 1.7 0 0 1 2.4 2.4L5.7 9.7a.9.9 0 0 1-1.2-1.2L8.6 4.4",
  close: "M3.5 3.5l7 7M10.5 3.5l-7 7",
  undo: "M4.5 3L2 5.5 4.5 8M2.3 5.5H9a3 3 0 0 1 0 6H6",
  chart: "M2 12h10M3.5 12V8M6.5 12V4.5M9.5 12V6.5",
  inbox: "M2 8.5l1.5-5.5h7L12 8.5v3H2zM2 8.5h3l.7 1.5h2.6L9 8.5h3",
  chevronLeft: "M8.5 3L4.5 7l4 4",
  user: "M7 2.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8zM2.5 12c.6-2.2 2.4-3.4 4.5-3.4s3.9 1.2 4.5 3.4",
  more: "M3 7h.01M7 7h.01M11 7h.01",
  keyboard:
    "M3.3 3.5h7.4a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5H3.3A1.5 1.5 0 0 1 1.8 9V5a1.5 1.5 0 0 1 1.5-1.5zM4 6h.01M6 6h.01M8 6h.01M10 6h.01M4.5 8.3h5",
  info: "M7 1.8a5.2 5.2 0 1 0 0 10.4A5.2 5.2 0 0 0 7 1.8zM7 6.3v3.4M7 4.4h.01",
  warning: "M7 2.2l5.2 9.3H1.8zM7 6v2.4M7 10h.01",
  bars: "M2.5 11.5V8M5.5 11.5V5M8.5 11.5V7M11.5 11.5V2.5",
  ai: "M7 1.8l1.3 3.4 3.4 1.3-3.4 1.3L7 11.2 5.7 7.8 2.3 6.5l3.4-1.3z",
  external: "M5.5 3.5h5v5M10.5 3.5l-7 7",
  sync: "M11.6 5.6A4.8 4.8 0 0 0 2.9 4.4M2.4 8.4a4.8 4.8 0 0 0 8.7 1.2M11.8 2.4v3.3H8.5M2.2 11.6V8.3h3.3",
  refresh: "M11.5 7a4.5 4.5 0 1 1-1.3-3.2M11.5 2.5v2.8H8.7",
  pencil: "M9.5 2.5l2 2L5 11H3V9zM8 4l2 2",
} as const;

export type IconName = keyof typeof paths;

export function Icon({
  name,
  size = 14,
  strokeWidth = 1.4,
  className,
  ...props
}: { name: IconName; size?: number; strokeWidth?: number } & React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
      className={className}
      style={{ flexShrink: 0 }}
      {...props}
    >
      <path
        d={paths[name]}
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
