import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';

interface ActionOptions<TVars, TData> {
  /** Toast shown after success. */
  success?: string | ((data: TData, vars: TVars) => string);
  /** Runs after success and is awaited, so `isPending` stays true while queries refresh. */
  onSuccess?: (data: TData, vars: TVars) => unknown;
}

/**
 * Runs a write with a busy state. Errors are toasted once by the QueryClient's MutationCache
 * (see main.tsx), so callers need no try/catch. Use `mutate` from event handlers and
 * `mutateAsync` only where the caller must wait (it rethrows).
 */
export function useAction<TVars = void, TData = unknown>(fn: (vars: TVars) => Promise<TData>, opts: ActionOptions<TVars, TData> = {}) {
  return useMutation<TData, unknown, TVars>({
    mutationFn: fn,
    onSuccess: async (data, vars) => {
      await opts.onSuccess?.(data, vars);
      const msg = typeof opts.success === 'function' ? opts.success(data, vars) : opts.success;
      if (msg) toast.success(msg);
    },
  });
}
