import React from 'react';
import ReactDOM from 'react-dom/client';
import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router-dom';
import { Toaster, toast } from 'sonner';
import { AuthProvider } from '@/app/auth';
import { ConfirmProvider } from '@/components/ui/confirm';
import { router } from '@/app/router';
import { errorMessage, isPermissionError } from '@/lib/utils';
import './index.css';

const queryClient = new QueryClient({
  // One place that reports failed writes. Set `meta: { silent: true }` on a mutation that shows its own error.
  mutationCache: new MutationCache({
    onError: (error, _vars, _ctx, mutation) => {
      if (isPermissionError(error)) {
        void queryClient.invalidateQueries({ queryKey: ['me', 'profile'] });
      }
      if (mutation.meta?.silent) return;
      toast.error(errorMessage(error));
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      refetchOnWindowFocus: false,
      retry: (count, error) => !isPermissionError(error) && count < 2,
    },
  },
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ConfirmProvider>
          <RouterProvider router={router} />
          <Toaster richColors position="top-right" />
        </ConfirmProvider>
      </AuthProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);
