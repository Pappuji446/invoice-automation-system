import React, { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import axios from 'axios';

interface User {
  id: string;
  email: string;
  tenantId: string;
}

interface AuthContextType {
  user: User | null;
  accessToken: string | null;
  loading: boolean;
  serverUnreachable: boolean;
  login: (accessToken: string, user: User) => void;
  logout: () => Promise<void>;
  refresh: () => Promise<boolean>;
  retryConnection: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/**
 * Returns true if the error is a network-level failure (server unreachable,
 * timeout, DNS failure, CORS preflight blocked, etc.) rather than a
 * legitimate HTTP response like 401 Unauthorized.
 */
const isNetworkError = (err: unknown): boolean => {
  if (!axios.isAxiosError(err)) return false;
  // No response at all = server never replied
  if (!err.response) return true;
  // 502/503/504 from a proxy/gateway usually mean the origin is down
  const status = err.response.status;
  return status === 502 || status === 503 || status === 504;
};

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [serverUnreachable, setServerUnreachable] = useState(false);

  const login = (token: string, userData: User) => {
    setAccessToken(token);
    setUser(userData);
    setServerUnreachable(false);
  };

  const logout = async () => {
    try {
      const baseUrl = import.meta.env.VITE_API_URL || '';
      await axios.post(`${baseUrl}/api/auth/logout`, {}, { withCredentials: true });
    } finally {
      setAccessToken(null);
      setUser(null);
    }
  };

  const refresh = async (): Promise<boolean> => {
    try {
      const baseUrl = import.meta.env.VITE_API_URL || '';
      const response = await axios.post(`${baseUrl}/api/auth/refresh`, {}, { withCredentials: true });
      login(response.data.accessToken, response.data.user);
      return true;
    } catch (err) {
      if (isNetworkError(err)) {
        // Backend is sleeping or unreachable � do NOT clear the session.
        // The user may still have a valid refresh cookie; we just can't
        // reach the server right now.
        setServerUnreachable(true);
        return false;
      }
      // Genuine auth failure (401, 403, etc.) � clear session.
      setAccessToken(null);
      setUser(null);
      return false;
    }
  };

  const retryConnection = () => {
    setServerUnreachable(false);
    setLoading(true);
    const init = async () => {
      await refresh();
      setLoading(false);
    };
    init();
  };

  // Silent refresh on app load
  useEffect(() => {
    const init = async () => {
      await refresh();
      setLoading(false);
    };
    init();
  }, []);

  return (
    <AuthContext.Provider value={{ user, accessToken, loading, serverUnreachable, login, logout, refresh, retryConnection }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
