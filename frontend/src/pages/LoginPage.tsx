import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { authApi } from '../api';
import { Loader2, Mail, Lock } from 'lucide-react';
import { useTheme } from '../hooks/useTheme';

export const LoginPage = () => {
  const { isDark } = useTheme();
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  
  const { login } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);

    try {
      if (isLogin) {
        const res = await authApi.login({ email, password });
        login(res.data.accessToken, res.data.user);
      } else {
        const res = await authApi.register({ email, password });
        login(res.data.accessToken, res.data.user);
      }
      navigate('/');
    } catch (err: any) {
      setError(err.response?.data?.error || 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-bg p-6">
      <div className="w-full max-w-[420px] infra-card p-10 bg-surface shadow-2xl">
        <div className="flex flex-col items-center text-center mb-10">
          <div className="mb-6">
             <img src={isDark ? "/valeron_logo_dark.png" : "/valeron_logo_light.png"} className="h-8" alt="Valeron Logo" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-black text-text-primary uppercase tracking-tight">
              {isLogin ? 'Infrastructure Terminal' : 'Initialize Registry'}
            </h1>
            <p className="text-[10px] text-text-muted uppercase tracking-[0.2em] font-bold">
              Secure Audit & Automation Registry
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-2">
            <label className="text-[9px] font-black text-text-muted uppercase tracking-widest flex items-center gap-2">
              <Mail size={12} /> Access Identifier
            </label>
            <input 
              type="email" 
              value={email} 
              onChange={e => setEmail(e.target.value)} 
              placeholder="operator@valeron.io"
              className="w-full bg-bg border border-border rounded px-4 py-3 text-sm text-text-primary focus:outline-none focus:border-text-primary transition-all font-bold"
              required 
            />
          </div>

          <div className="space-y-2">
            <label className="text-[9px] font-black text-text-muted uppercase tracking-widest flex items-center gap-2">
              <Lock size={12} /> Security Key
            </label>
            <input 
              type="password" 
              value={password} 
              onChange={e => setPassword(e.target.value)} 
              placeholder="••••••••••••"
              minLength={8}
              className="w-full bg-bg border border-border rounded px-4 py-3 text-sm text-text-primary focus:outline-none focus:border-text-primary transition-all font-bold"
              required 
            />
          </div>

          {error && (
            <div className="status-badge status-error w-full text-center py-2 text-[10px] font-bold">
              {error}
            </div>
          )}

          <button 
            type="submit" 
            disabled={busy} 
            className="infra-btn-primary w-full h-12 uppercase tracking-[0.2em] text-[10px] font-black flex justify-center items-center shadow-lg active:scale-95 transition-transform"
          >
            {busy ? <Loader2 className="animate-spin" size={18} /> : (isLogin ? 'Establish Connection' : 'Deploy Instance')}
          </button>
        </form>

        <div className="mt-10 pt-6 border-t border-border flex justify-center">
          <button 
            onClick={() => setIsLogin(!isLogin)} 
            className="text-[10px] font-black text-text-muted hover:text-text-primary uppercase tracking-widest transition-colors"
          >
            {isLogin ? "Request Access Protocol" : "Back to Security Gateway"}
          </button>
        </div>
        
        <div className="mt-8 text-center">
           <span className="text-[8px] font-bold text-text-muted uppercase tracking-tighter opacity-50">
             Trusted Infrastructure for Global Enterprise Audit
           </span>
        </div>
      </div>
    </div>
  );
};
