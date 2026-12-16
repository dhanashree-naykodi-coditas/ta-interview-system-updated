import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface ModalProps {
  readonly title: string;
  readonly children: ReactNode;
  /** Escape calls this. Leave it out for a dialog that must be answered. */
  readonly onEscape?: () => void;
  /** The control that gets focus first; the first focusable control if not given. */
  readonly initialFocus?: RefObject<HTMLElement | null>;
  /** The same, as a CSS selector, for a control that belongs to a child component. */
  readonly initialFocusSelector?: string;
}

/**
 * A modal dialog (docs/ui-design.md section 9): focus moves in, stays in while it is open, and goes
 * back to where it was when the dialog closes. Escape closes it only if the caller allows that.
 */
export function Modal({
  title,
  children,
  onEscape,
  initialFocus,
  initialFocusSelector,
}: ModalProps) {
  const titleId = useId();
  const dialog = useRef<HTMLDivElement>(null);

  // Read during the first render, before anything inside the dialog can take focus.
  const opener = useRef<HTMLElement | null | undefined>(undefined);
  if (opener.current === undefined) opener.current = document.activeElement as HTMLElement | null;

  useEffect(() => {
    const before = opener.current;
    const node = dialog.current;
    // Development runs this effect twice, and the first cleanup hands focus back to the opener, so
    // the control to focus is always chosen explicitly rather than trusting an autofocus field.
    const first =
      initialFocus?.current ??
      (initialFocusSelector ? node?.querySelector<HTMLElement>(initialFocusSelector) : null) ??
      node?.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus();

    // Whatever takes focus out of the dialog is sent back in.
    const keepFocusInside = (event: FocusEvent) => {
      const node = dialog.current;
      if (node && event.target instanceof Node && !node.contains(event.target)) {
        node.querySelector<HTMLElement>(FOCUSABLE)?.focus();
      }
    };
    document.addEventListener('focusin', keepFocusInside);
    return () => {
      document.removeEventListener('focusin', keepFocusInside);
      if (before && document.contains(before)) before.focus();
    };
  }, [initialFocus, initialFocusSelector]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape' && onEscape) {
      event.stopPropagation();
      onEscape();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = [...(dialog.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="modal-backdrop">
      <div
        ref={dialog}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={onKeyDown}
      >
        <h2 id={titleId}>{title}</h2>
        {children}
      </div>
    </div>
  );
}
