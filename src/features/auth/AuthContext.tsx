import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { getSupabaseClient, isSupabaseConfigured } from '../../lib/supabase';
import type { Shop } from '../../types/database';
import { fetchOwnerShop, signOutUser } from './authService';
import { AuthContext, type AuthContextValue } from './useAuth';

export function AuthProvider({ children }: { children: ReactNode }) {
  const configured = isSupabaseConfigured();
  const [session, setSession] = useState<Session | null>(null);
  const [shop, setShop] = useState<Shop | null>(null);
  const [loading, setLoading] = useState<boolean>(configured);
  const [error, setError] = useState<string | null>(null);

  const loadShopForUser = useCallback(async (userId: string) => {
    try {
      setError(null);
      const ownerShop = await fetchOwnerShop(userId);
      setShop(ownerShop);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'दुकान लोड नहीं हो सकी (Failed to load shop)';
      setError(msg);
      setShop(null);
    }
  }, []);

  useEffect(() => {
    if (!configured) {
      setLoading(false);
      return;
    }

    let active = true;
    const supabase = getSupabaseClient();

    const initAuth = async () => {
      try {
        const { data, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (!active) return;

        setSession(data.session);
        if (data.session?.user) {
          await loadShopForUser(data.session.user.id);
        } else {
          setShop(null);
        }
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Auth initialization failed');
      } finally {
        if (active) setLoading(false);
      }
    };

    void initAuth();

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      if (nextSession?.user) {
        void loadShopForUser(nextSession.user.id);
      } else {
        setShop(null);
      }
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [configured, loadShopForUser]);

  const refreshShop = useCallback(async () => {
    if (!session?.user) return;
    await loadShopForUser(session.user.id);
  }, [loadShopForUser, session]);

  const handleSignOut = useCallback(async () => {
    setError(null);
    await signOutUser();
    setSession(null);
    setShop(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      shop,
      loading,
      error,
      configured,
      refreshShop,
      setShop,
      signOut: handleSignOut,
    }),
    [configured, error, handleSignOut, loading, refreshShop, session, shop],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
