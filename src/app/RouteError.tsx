import * as React from 'react';
import { isRouteErrorResponse, useRouteError } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/utils';

const RELOAD_KEY = 'tf:chunk-reload-at';

/**
 * A lazy route chunk failed to load: the dev server restarted / re-optimised deps,
 * or a new deploy replaced the old hashed files. A full reload fetches fresh URLs.
 */
function isChunkLoadError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk .* failed/i.test(msg);
}

/** Shown instead of the router's default error page when a route crashes or fails to load. */
export function RouteError() {
  const error = useRouteError();
  const chunkError = isChunkLoadError(error);
  const message = isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : errorMessage(error);
  if (import.meta.env.DEV) console.error(error);

  // Auto-recover once from a stale chunk; the timestamp guard prevents a reload loop.
  React.useEffect(() => {
    if (!chunkError) return;
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
    if (Date.now() - last > 10_000) {
      sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
      window.location.reload();
    }
  }, [chunkError]);

  return (
    <div role="alert" className="flex min-h-[50vh] flex-col items-center justify-center gap-3 p-8 text-center">
      <AlertTriangle className="h-8 w-8 text-danger-ink" />
      <h1 className="text-lg font-semibold">This page could not be shown</h1>
      <p className="max-w-md text-sm text-muted">
        {chunkError ? 'The app was updated. Reload to get the latest version.' : message}
      </p>
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => window.location.reload()}>Try again</Button>
        {/* Full page load, not client navigation: a stale module graph would fail again. */}
        <Button asChild><a href="/">Go to dashboard</a></Button>
      </div>
    </div>
  );
}
