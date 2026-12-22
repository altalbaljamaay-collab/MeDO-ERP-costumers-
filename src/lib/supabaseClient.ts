import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

const clientCache = new Map<string, SupabaseClient>();

export function isSupabaseConfigured(): boolean {
  return Boolean(
    SUPABASE_URL &&
      SUPABASE_ANON_KEY &&
      SUPABASE_URL.startsWith('http') &&
      SUPABASE_ANON_KEY.length > 20,
  );
}

/**
 * Creates a tenant-scoped Supabase client enforcing the `x-tenant-slug`
 * header on every PostgREST and RPC request for PostgreSQL RLS isolation.
 * Explicitly sets `detectSessionInUrl: false` to stay safe inside PWAs / iframes.
 */
export function createTenantSupabaseClient(tenantSlug: string): SupabaseClient | null {
  if (!isSupabaseConfigured() || !SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return null;
  }

  const normalizedSlug = tenantSlug.trim().toLowerCase();
  if (!normalizedSlug) {
    throw new Error('tenant_slug is required to initialize tenant Supabase client');
  }

  const existing = clientCache.get(normalizedSlug);
  if (existing) return existing;

  const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      detectSessionInUrl: false,
      persistSession: true,
      autoRefreshToken: true,
    },
    global: {
      headers: {
        'x-tenant-slug': normalizedSlug,
      },
    },
  });

  clientCache.set(normalizedSlug, client);
  return client;
}

export function getSupabaseRpcUrl(): string | null {
  if (!isSupabaseConfigured() || !SUPABASE_URL) return null;
  return `${SUPABASE_URL.replace(/\/+$/, '')}/rest/v1/rpc/post_ar_recovery_settlement`;
}
