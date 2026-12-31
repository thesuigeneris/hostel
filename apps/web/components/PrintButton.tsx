'use client';

import { buttonClass } from './ui';

/** Opens the browser's print dialog, which can also save the page as a PDF. Hidden on the printout itself. */
export function PrintButton({ label = 'Print or save as PDF' }: { label?: string }) {
  return (
    <button type="button" className={buttonClass('secondary', 'sm', 'print:hidden')} onClick={() => window.print()}>
      {label}
    </button>
  );
}
