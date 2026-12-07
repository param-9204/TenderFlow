// Editor-only type shim so VS Code's TypeScript understands Edge Function code without the Deno extension.
// Not imported by any function; the Deno runtime provides the real types.

declare namespace Deno {
  interface Env {
    get(key: string): string | undefined;
    set(key: string, value: string): void;
    toObject(): Record<string, string>;
  }
  const env: Env;
  function serve(handler: (request: Request) => Response | Promise<Response>): unknown;
}

// Map Deno `npm:` specifiers to the locally installed packages' types.
declare module 'npm:@supabase/supabase-js@2' {
  export * from '@supabase/supabase-js';
}
declare module 'npm:@aws-sdk/client-s3@3' {
  export * from '@aws-sdk/client-s3';
}
declare module 'npm:@aws-sdk/s3-request-presigner@3' {
  export * from '@aws-sdk/s3-request-presigner';
}
