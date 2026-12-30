// On phones, the part of the top bar that opens below a hamburger button.
// On larger screens the wrappers have no box, and the items sit in the bar.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { t } from "../i18n";
import { MenuIcon } from "./icons";

interface Props {
  /** While live: whether others are here, shown as a dot on the button. */
  live: "waiting" | "ok" | null;
  children: (close: () => void) => ReactNode;
}

export function TopbarMenu({ live, children }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const close = () => {
    const root = rootRef.current;
    // Hiding a field does not reliably blur it, and it commits on blur.
    const active = document.activeElement;
    if (active instanceof HTMLElement && root?.contains(active)) active.blur();
    root?.querySelectorAll(".menu[open]").forEach((menu) => menu.removeAttribute("open"));
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close();
    };
    // Capturing, since the plan handles pointer events itself.
    window.addEventListener("pointerdown", onPointer, true);
    return () => window.removeEventListener("pointerdown", onPointer, true);
  }, [open]);

  return (
    <div
      className="topbar-menu"
      ref={rootRef}
      onBlur={(e) => {
        if (open && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close();
      }}
      onKeyDown={(e) => {
        // In a field, Escape reverts what was typed.
        if (e.key !== "Escape" || !open || (e.target as HTMLElement).closest("input")) return;
        close();
        buttonRef.current?.focus();
      }}
    >
      <button
        ref={buttonRef}
        className="icon-button hamburger"
        aria-label={t("editor.menu")}
        aria-expanded={open}
        title={t("editor.menu")}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <MenuIcon />
        {live && <span className={`pulse ${live}`} aria-hidden="true" />}
      </button>
      <div className={`topbar-items ${open ? "open" : ""}`}>{children(close)}</div>
    </div>
  );
}
