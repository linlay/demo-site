import { useCallback, useEffect, useState } from 'react';

export interface BrowserPath {
  readonly href: string;
  readonly pathname: string;
  readonly search: string;
  navigate(path: string): void;
}

function readLocation() {
  const { href, pathname, search } = window.location;
  return { href, pathname, search };
}

export function useBrowserPath(): BrowserPath {
  const [location, setLocation] = useState(readLocation);

  useEffect(() => {
    const syncPath = () => setLocation(readLocation());
    window.addEventListener('popstate', syncPath);
    window.addEventListener('hashchange', syncPath);
    return () => {
      window.removeEventListener('popstate', syncPath);
      window.removeEventListener('hashchange', syncPath);
    };
  }, []);

  const navigate = useCallback((path: string) => {
    const url = new URL(path, window.location.href);
    url.searchParams.delete('actor');
    const target = url.pathname + url.search + url.hash;
    if (window.location.pathname + window.location.search + window.location.hash === target) return;
    window.history.pushState(null, '', target);
    setLocation(readLocation());
  }, []);

  return { ...location, navigate };
}
