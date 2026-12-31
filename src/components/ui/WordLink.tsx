import React from 'react';
import { wordPath } from '@/lib/site-url';

/**
 * A word that opens its card in place, as a real link to its page: search engines find words by these links, and a
 * reader can open one in a new tab. A plain click opens the card (onOpen, or a handler further up); a click that asks
 * for a new tab or window is left to the browser. Not draggable, so it never gets in the way of turning a page.
 */
export function WordLink({ headword, onOpen, ...rest }: { headword: string; onOpen?: () => void }
  & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href' | 'onClick'>) {
  return (
    <a
      href={wordPath(headword)}
      draggable={false}
      aria-haspopup="dialog"
      {...rest}
      onClick={(event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) { event.stopPropagation(); return; }
        event.preventDefault();
        onOpen?.();
      }}
    />
  );
}
