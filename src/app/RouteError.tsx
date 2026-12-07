import { Link, isRouteErrorResponse, useRouteError } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/utils';

/** Shown instead of the router's default error page when a route crashes or fails to load. */
export function RouteError() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : errorMessage(error);
  if (import.meta.env.DEV) console.error(error);

  return (
    <div role="alert" className="flex min-h-[50vh] flex-col items-center justify-center gap-3 p-8 text-center">
      <AlertTriangle className="h-8 w-8 text-danger-ink" />
      <h1 className="text-lg font-semibold">This page could not be shown</h1>
      <p className="max-w-md text-sm text-muted">{message}</p>
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => window.location.reload()}>Try again</Button>
        <Button asChild><Link to="/">Go to dashboard</Link></Button>
      </div>
    </div>
  );
}
