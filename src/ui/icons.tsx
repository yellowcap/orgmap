// Line icons for the top bar and tabs, drawn in the current text colour.

import type { ReactNode } from "react";

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg className="icon-svg" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
      {children}
    </svg>
  );
}

export const UndoIcon = () => (
  <Icon>
    <path d="M5.5 2.5 2.5 5.5l3 3M2.5 5.5H9a4 4 0 0 1 0 8H5" />
  </Icon>
);

export const RedoIcon = () => (
  <Icon>
    <path d="m10.5 2.5 3 3-3 3M13.5 5.5H7a4 4 0 0 0 0 8h4" />
  </Icon>
);

export const SearchIcon = () => (
  <Icon>
    <circle cx="7" cy="7" r="4.5" />
    <path d="m10.3 10.3 3.7 3.7" />
  </Icon>
);

export const HistoryIcon = () => (
  <Icon>
    <path d="M2.5 2.5V6H6M2.8 6A5.5 5.5 0 1 1 2.5 8.7M8 5v3.3l2.3 1.4" />
  </Icon>
);

export const SaveIcon = () => (
  <Icon>
    <path d="M2.5 2.5h9l2 2v9h-11zM5 2.5v4h5.5v-4M4.5 13.5v-4.5h7v4.5" />
  </Icon>
);

export const RefreshIcon = () => (
  <Icon>
    <path d="M13.5 2.5V6H10M13.2 6A5.5 5.5 0 1 0 13.5 8.7" />
  </Icon>
);

export const ShareIcon = () => (
  <Icon>
    <circle cx="4" cy="8" r="2" />
    <circle cx="12" cy="3.5" r="2" />
    <circle cx="12" cy="12.5" r="2" />
    <path d="m5.8 7 4.4-2.5M5.8 9l4.4 2.5" />
  </Icon>
);
