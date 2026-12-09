import { useEffect, useRef, type RefObject } from 'react';
import { useLocation } from 'react-router';

const SUFFIX = 'DropVault';

/**
 * After a route change, moves focus to the page's `<h1>` (screen readers announce it) and sets the document
 * title from it. Pages render their heading after data loads, so it waits for the first `<h1>` to appear.
 */
export function useRouteAnnouncement(main: RefObject<HTMLElement | null>): void {
  const { pathname } = useLocation();
  const first = useRef(true);
  useEffect(() => {
    const root = main.current;
    if (root === null) return;
    const moveFocus = !first.current;
    first.current = false;
    const announce = (): boolean => {
      const heading = root.querySelector('h1');
      if (heading === null) return false;
      document.title = `${heading.textContent ?? ''} · ${SUFFIX}`;
      if (moveFocus) {
        heading.tabIndex = -1;
        heading.focus();
      }
      return true;
    };
    if (announce()) return;
    document.title = SUFFIX;
    const observer = new MutationObserver(() => {
      if (announce()) observer.disconnect();
    });
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [pathname, main]);
}
