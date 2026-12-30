import { useEffect, useId, useRef, type ReactNode } from "react";

interface Props {
  className: string;
  title: string;
  /** Escape was pressed. */
  onCancel: () => void;
  children: ReactNode;
}

/** A modal dialog, open for as long as it is rendered. */
export function Dialog({ className, title, onCancel, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className={className}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
    >
      <h2 id={titleId}>{title}</h2>
      {children}
    </dialog>
  );
}
