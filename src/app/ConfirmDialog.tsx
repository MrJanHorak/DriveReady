import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { heading } from "./design";

// In-app confirmation dialogs, in place of the browser's confirm() pop-up.
// Call confirmDialog() anywhere; <ConfirmHost /> (mounted once in App) shows it.
export type ConfirmOptions = { title: string; message?: ReactNode; confirmLabel: string; cancelLabel?: string; danger?: boolean };
type Request = ConfirmOptions & { resolve: (ok: boolean) => void };

let show: ((request: Request) => void) | null = null;

/** Resolves true if the person confirms, false if they cancel or close it. */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    if (show) show({ ...options, resolve });
    else resolve(false);
  });
}

export function ConfirmHost() {
  const [queue, setQueue] = useState<Request[]>([]);
  const current = queue[0];
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<Element | null>(null);
  useEffect(() => {
    show = (request) => setQueue((items) => [...items, request]);
    return () => { show = null; };
  }, []);
  useEffect(() => {
    if (!current) return;
    returnFocus.current = document.activeElement;
    // Destructive choices start on Cancel, so Enter never deletes by accident.
    (current.danger ? cancelRef : confirmRef).current?.focus();
  }, [current]);
  if (!current) return null;
  function finish(ok: boolean) {
    current!.resolve(ok);
    setQueue((items) => items.slice(1));
    const target = returnFocus.current;
    if (target instanceof HTMLElement) setTimeout(() => target.focus(), 0);
  }
  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Escape") { event.preventDefault(); finish(false); return; }
    if (event.key === "Tab") {
      // Keep focus inside the dialog: it has just the two buttons.
      event.preventDefault();
      (document.activeElement === cancelRef.current ? confirmRef : cancelRef).current?.focus();
    }
  }
  return createPortal(<div className="fixed inset-0 z-[3000] flex items-end justify-center p-4 sm:items-center" onKeyDown={onKeyDown}>
    <button type="button" tabIndex={-1} aria-label="Cancel" className="absolute inset-0 h-full w-full cursor-default bg-[#262A2E]/45" onClick={() => finish(false)} />
    <div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby={current.message ? "confirm-message" : undefined} className="relative w-full max-w-md rounded-2xl bg-card p-6 shadow-xl" style={{ fontFamily: "'Atkinson Hyperlegible', Verdana, sans-serif" }}>
      <h2 id="confirm-title" className="text-lg font-extrabold text-foreground" style={heading}>{current.title}</h2>
      {current.message && <p id="confirm-message" className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{current.message}</p>}
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button ref={cancelRef} type="button" className="min-h-[44px] rounded-lg border border-border bg-card px-4 text-sm font-bold text-foreground hover:bg-muted" onClick={() => finish(false)}>{current.cancelLabel ?? "Cancel"}</button>
        <button ref={confirmRef} type="button" className={`min-h-[44px] rounded-lg px-4 text-sm font-bold text-white ${current.danger ? "bg-[#B42318] hover:bg-[#912018]" : "bg-[#0B6E4F] hover:bg-[#08523B]"}`} onClick={() => finish(true)}>{current.confirmLabel}</button>
      </div>
    </div>
  </div>, document.body);
}
