import { createContext, useContext } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import type { Shop } from '../../types/database';

export interface AuthContextValue {
  session: Session | null;
  user: User | null;
  shop: Shop | null;
  loading: boolean;
  error: string | null;
  configured: boolean;
  refreshShop: () => Promise<void>;
  setShop: (shop: Shop | null) => void;
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
