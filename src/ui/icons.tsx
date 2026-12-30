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

export const MenuIcon = () => (
  <Icon>
    <path d="M2 4h12M2 8h12M2 12h12" />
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

/** GitHub's own mark, so filled rather than drawn in lines. */
export const GitHubIcon = () => (
  <svg className="icon-svg" viewBox="0 0 16 16" width="15" height="15" fill="currentColor" aria-hidden="true">
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
  </svg>
);
