import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { useSession } from './session';
import { productName } from '@/lib/product';

function pageHeading(): HTMLElement | null {
  const heading = document.querySelector<HTMLElement>('main h1') ?? document.querySelector('h1');
  return heading?.textContent.trim() ? heading : null;
}

/**
 * Tells everyone a page changed: the tab title names the page and workspace, and after a
 * client-side navigation focus moves to the page's heading, so screen readers read it. The first
 * page load leaves focus where the browser put it.
 */
export function RouteAnnouncer() {
  const { pathname } = useLocation();
  const session = useSession();
  const workspace = session.status === 'signedIn' ? session.organization?.name : undefined;
  const firstLoad = useRef(true);

  useEffect(() => {
    const moveFocus = !firstLoad.current;
    firstLoad.current = false;
    const announce = (): boolean => {
      const heading = pageHeading();
      if (!heading) return false;
      const title = heading.textContent.trim();
      document.title = workspace
        ? `${title} – ${workspace} – ${productName}`
        : `${title} – ${productName}`;
      if (moveFocus) {
        if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
        heading.focus();
      }
      return true;
    };
    if (announce()) return;
    // The page may still be loading (a lazy route, a skeleton): wait for its heading.
    const observer = new MutationObserver(() => {
      if (announce()) observer.disconnect();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const stop = setTimeout(() => {
      observer.disconnect();
    }, 10_000);
    return () => {
      observer.disconnect();
      clearTimeout(stop);
    };
  }, [pathname, workspace]);

  return null;
}
