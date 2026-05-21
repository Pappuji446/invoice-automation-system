import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Loader2, WifiOff, RefreshCw } from 'lucide-react';

export const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { accessToken, loading, serverUnreachable, retryConnection } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-bg gap-4">
        <Loader2 className="animate-spin text-text-secondary" size={36} />
        <p className="text-xs text-text-muted uppercase tracking-widest font-semibold">Checking session...</p>
      </div>
    );
  }

  if (serverUnreachable) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-bg px-4">
        <div className="w-full max-w-md rounded-xl border border-border bg-surface p-8 text-center shadow-2xl">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-yellow/10 text-yellow mb-6">
            <WifiOff size={28} />
          </div>

          <h1 className="text-xl font-semibold text-text-primary tracking-tight mb-2">
            Server is Waking Up
          </h1>

          <p className="text-sm text-text-secondary mb-2 leading-relaxed">
            The backend server on Render's free tier goes to sleep after 15 minutes of inactivity.
            It typically takes <strong>30�60 seconds</strong> to wake up.
          </p>

          <p className="text-xs text-text-muted mb-6">
            Your session is preserved. Click retry once you've waited a moment.
          </p>

          <button
            onClick={retryConnection}
            className="infra-btn-primary flex items-center justify-center gap-2 w-full py-3 text-xs font-bold uppercase tracking-wider cursor-pointer"
          >
            <RefreshCw size={14} />
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (!accessToken) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
};
