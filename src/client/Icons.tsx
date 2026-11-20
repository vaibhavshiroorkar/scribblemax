// Small line icons for the drawing tools. 24-unit grid, drawn with
// currentColor so they follow the button's text color in both themes.
import type { ComponentChildren } from "preact";

function Icon({ children }: { children: ComponentChildren }) {
  return (
    <svg
      class="icon"
      viewBox="0 0 24 24"
      width="22"
      height="22"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export const BrushIcon = () => (
  <Icon>
    <path d="M14 4l6 6-9 9H5v-6z" />
    <path d="M12 6l6 6" />
  </Icon>
);

export const EraserIcon = () => (
  <Icon>
    <path d="M8 20h12" />
    <path d="M4.5 15.5l9-9a2 2 0 0 1 3 0l3 3a2 2 0 0 1 0 3L13 19H8l-3.5-3.5z" />
    <path d="M9 11l5 5" />
  </Icon>
);

/** A tipped paint bucket with a handle, and a drop falling from it. */
export const FillIcon = () => (
  <Icon>
    <g transform="rotate(-28 11 13)">
      <path d="M5 9.5h12l-1.4 9.2a2 2 0 0 1-2 1.8H8.4a2 2 0 0 1-2-1.8z" />
      <path d="M7.5 9.5c0-4.2 7-4.2 7 0" />
    </g>
    <path
      d="M19.5 14.5c1.2 1.6 2 2.8 2 3.8a2 2 0 0 1-4 0c0-1 .8-2.2 2-3.8z"
      fill="currentColor"
      stroke="none"
    />
  </Icon>
);

export const UndoIcon = () => (
  <Icon>
    <path d="M9 14L4 9l5-5" />
    <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
  </Icon>
);

export const ClearIcon = () => (
  <Icon>
    <path d="M4 7h16" />
    <path d="M10 11v6M14 11v6" />
    <path d="M6 7l1 13h10l1-13" />
    <path d="M9 7V4h6v3" />
  </Icon>
);

export const HeadsetIcon = () => (
  <Icon>
    <path d="M4 15v-3a8 8 0 0 1 16 0v3" />
    <rect x="3" y="14" width="4" height="6" rx="1.5" />
    <rect x="17" y="14" width="4" height="6" rx="1.5" />
  </Icon>
);

export const MicIcon = () => (
  <Icon>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0" />
    <path d="M12 18v3" />
  </Icon>
);

export const MicOffIcon = () => (
  <Icon>
    <path d="M15 10V6a3 3 0 0 0-5.7-1.3" />
    <path d="M9 9v2a3 3 0 0 0 4.6 2.5" />
    <path d="M5 11a7 7 0 0 0 11.4 5.4M19 11a7 7 0 0 1-.6 2.8" />
    <path d="M12 18v3" />
    <path d="M3 3l18 18" />
  </Icon>
);

/** Leave voice: a phone handset tipped down. */
export const LeaveVoiceIcon = () => (
  <Icon>
    <path d="M3.5 14.5c4.7-4.2 12.3-4.2 17 0l-2 2.5-3.5-1.4v-2.3a9 9 0 0 0-6 0v2.3L5.5 17z" />
  </Icon>
);
