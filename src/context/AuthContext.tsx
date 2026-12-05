import React, { createContext, useCallback, useContext, useState } from 'react';
import type { IssuerPublic, Restaurant, UserPublic, UserRole } from '../../shared/types';
import { apiFetch, setAuthToken } from '../lib/api';

interface AuthContextValue {
  user: UserPublic | null;
  issuer: IssuerPublic | null;
  restaurant: Restaurant | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<UserPublic>;
  demoLogin: (email: string) => Promise<UserPublic>;
  register: (payload: {
    email: string;
    password: string;
    fullName: string;
    role: UserRole;
    organisationName?: string;
    city?: string;
    state?: string;
    authorityType?: string;
  }) => Promise<{ pendingApproval: boolean; message?: string; user: UserPublic }>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserPublic | null>(null);
  const [issuer, setIssuer] = useState<IssuerPublic | null>(null);
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [loading, setLoading] = useState(false);

  const refreshProfile = useCallback(async () => {
    try {
      const data = await apiFetch<{
        user: UserPublic;
        issuer: IssuerPublic | null;
        restaurant: Restaurant | null;
      }>('/api/auth/me');
      setUser(data.user);
      setIssuer(data.issuer);
      setRestaurant(data.restaurant);
    } catch {
      setAuthToken(null);
      setUser(null);
      setIssuer(null);
      setRestaurant(null);
    }
  }, []);

  const login = useCallback(
    async (email: string, password: string): Promise<UserPublic> => {
      setLoading(true);
      try {
        const res = await apiFetch<{ token: string; user: UserPublic }>('/api/auth/login', {
          method: 'POST',
          body: { email, password },
        });
        setAuthToken(res.token);
        setUser(res.user);
        await refreshProfile();
        return res.user;
      } finally {
        setLoading(false);
      }
    },
    [refreshProfile]
  );

  const demoLogin = useCallback(
    async (email: string): Promise<UserPublic> => {
      setLoading(true);
      try {
        const res = await apiFetch<{ token: string; user: UserPublic }>('/api/auth/login', {
          method: 'POST',
          body: { email, demoQuickLogin: true },
        });
        setAuthToken(res.token);
        setUser(res.user);
        await refreshProfile();
        return res.user;
      } finally {
        setLoading(false);
      }
    },
    [refreshProfile]
  );

  const register = useCallback(
    async (payload: {
      email: string;
      password: string;
      fullName: string;
      role: UserRole;
      organisationName?: string;
      city?: string;
      state?: string;
      authorityType?: string;
    }) => {
      setLoading(true);
      try {
        const res = await apiFetch<{
          pendingApproval: boolean;
          message?: string;
          token?: string;
          user: UserPublic;
        }>('/api/auth/register', {
          method: 'POST',
          body: payload,
        });
        if (!res.pendingApproval && res.token) {
          setAuthToken(res.token);
          setUser(res.user);
          await refreshProfile();
        }
        return {
          pendingApproval: res.pendingApproval,
          message: res.message,
          user: res.user,
        };
      } finally {
        setLoading(false);
      }
    },
    [refreshProfile]
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore if session already expired
    }
    setAuthToken(null);
    setUser(null);
    setIssuer(null);
    setRestaurant(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        issuer,
        restaurant,
        loading,
        login,
        demoLogin,
        register,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export function getDefaultRouteForRole(role: UserRole): string {
  switch (role) {
    case 'ADMIN':
      return '/admin';
    case 'ISSUER':
    case 'INSPECTOR':
      return '/issuer';
    case 'RESTAURANT':
      return '/restaurant';
    case 'SUPPLIER':
      return '/supply-chain/batches';
    case 'CONSUMER':
    default:
      return '/verify';
  }
}
