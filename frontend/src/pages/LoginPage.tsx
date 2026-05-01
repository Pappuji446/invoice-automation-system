import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { authApi } from '../api';
import { Loader2, Mail, Lock, ShieldCheck } from 'lucide-react';
import { motion } from 'framer-motion';

export const LoginPage = () => {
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
    <div className="min-h-screen flex items-center justify-center bg-bg p-6 transition-colors duration-200">
      <motion.div 
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-[400px] bg-surface border border-border p-8 rounded-xl shadow-2xl"
      >
        <div className="flex flex-col items-center text-center mb-8">
          <div className="bg-bg p-3 rounded-full border border-border mb-4">
            <ShieldCheck size={32} className="text-textPrimary" />
          </div>
          <h1 className="text-xl font-black text-textPrimary uppercase tracking-tight">
            {isLogin ? 'Sign In' : 'Create Account'}
          </h1>
          <p className="text-xs text-textSecondary mt-1 font-medium italic">
            {isLogin ? 'Access your firm’s automation portal' : 'Start your multi-tenant workspace'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-[10px] font-bold text-textSecondary uppercase flex items-center gap-2">
              <Mail size={12} /> Email Address
            </label>
            <input 
              type="email" 
              value={email} 
              onChange={e => setEmail(e.target.value)} 
              placeholder="name@company.com"
              className="w-full bg-bg/50 border border-border rounded px-3 py-3 text-sm text-textPrimary focus:outline-none focus:ring-1 focus:ring-textPrimary/20 transition-all font-medium"
              required 
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-bold text-textSecondary uppercase flex items-center gap-2">
              <Lock size={12} /> Password
            </label>
            <input 
              type="password" 
              value={password} 
              onChange={e => setPassword(e.target.value)} 
              placeholder="••••••••"
              minLength={8}
              className="w-full bg-bg/50 border border-border rounded px-3 py-3 text-sm text-textPrimary focus:outline-none focus:ring-1 focus:ring-textPrimary/20 transition-all font-medium"
              required 
            />
          </div>

          {error && (
            <div className="bg-red/10 border border-red/20 text-red px-3 py-2 rounded text-xs font-bold text-center">
              {error}
            </div>
          )}

          <button 
            type="submit" 
            disabled={busy} 
            className="w-full bg-textPrimary text-surface py-3 rounded-lg font-black uppercase tracking-widest text-xs hover:opacity-90 transition-opacity flex justify-center items-center h-[46px]"
          >
            {busy ? <Loader2 className="animate-spin" size={18} /> : (isLogin ? 'Enter Workspace' : 'Initialize Account')}
          </button>
        </form>

        <div className="mt-8 pt-6 border-t border-border flex justify-center">
          <button 
            onClick={() => setIsLogin(!isLogin)} 
            className="text-[11px] font-bold text-textSecondary hover:text-textPrimary transition-colors"
          >
            {isLogin ? "Missing an account? Request Access" : "Have existing credentials? Sign In"}
          </button>
        </div>
      </motion.div>
    </div>
  );
};
