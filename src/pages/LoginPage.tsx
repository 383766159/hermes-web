import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, KeyRound, Lock, Server, User } from 'lucide-react';
import { loginWithPassword, loginWithToken } from '@/lib/api';
import { useAuthStore } from '@/stores/authStore';
import { Button } from '@/components/ui/Button';
import { HermesLogo } from '@/components/ui/HermesLogo';
import { ErrorBanner } from '@/components/ui/EmptyState';

export function LoginPage() {
  const defaultBaseUrl = useAuthStore((s) => s.defaultBaseUrl);
  const setConnection = useAuthStore((s) => s.setConnection);

  const [mode, setMode] = useState<'password' | 'token'>('password');
  const [baseUrl, setBaseUrl] = useState(defaultBaseUrl);
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!baseUrl.trim()) {
      setError('请填写网关地址');
      return;
    }
    setLoading(true);
    try {
      const res =
        mode === 'password'
          ? await loginWithPassword(baseUrl, username.trim(), password)
          : await loginWithToken(baseUrl, token);
      if (!res.ok) setError(res.error);
      else setConnection(res.connection);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen w-screen items-center justify-center bg-[var(--bg-sidebar)] p-6">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-[390px] rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] p-7 shadow-[var(--shadow-float)]"
      >
        <div className="mb-6 flex items-center gap-3.5">
          <HermesLogo size={42} className="shadow-sm rounded-[11px]" />
          <div>
            <div className="font-serif-brand text-2xl font-bold leading-none tracking-tight text-[var(--text-primary)]">
              Hermes
            </div>
            <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
              连接自托管 Hermes 网关，开始对话与管理
            </p>
          </div>
        </div>

        {/* Mode switch */}
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--bg-surface-2)] p-1 mb-5">
          {(['password', 'token'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                setError(null);
              }}
              className={`relative rounded-lg py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                mode === m ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
              }`}
            >
              {mode === m && (
                <motion.span
                  layoutId="login-tab-bg"
                  transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  className="absolute inset-0 rounded-lg bg-[var(--bg-surface)] shadow-xs"
                />
              )}
              <span className="relative z-10">{m === 'password' ? '账号密码' : '会话令牌'}</span>
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">服务器地址</label>
            <div className="relative">
              <Server className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://your-hermes-gateway.example.com"
                className="w-full h-9 pl-9 pr-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-sm font-mono-code text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-strong)]"
              />
            </div>
          </div>

          {mode === 'password' ? (
            <>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">用户名</label>
                <div className="relative">
                  <User className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    autoComplete="username"
                    placeholder="admin"
                    className="w-full h-9 pl-9 pr-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-strong)]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">密码</label>
                <div className="relative">
                  <Lock className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    placeholder="输入密码"
                    className="w-full h-9 pl-9 pr-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-strong)]"
                  />
                </div>
              </div>
            </>
          ) : (
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Session Token</label>
              <div className="relative">
                <KeyRound className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="粘贴 X-Hermes-Session-Token"
                  className="w-full h-9 pl-9 pr-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-subtle)] text-sm font-mono-code text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-strong)]"
                />
              </div>
            </div>
          )}

          {error && <ErrorBanner message={error} />}

          <Button
            type="submit"
            variant="primary"
            size="lg"
            loading={loading}
            disabled={!baseUrl.trim() || (mode === 'password' ? !username.trim() || !password : !token.trim())}
            className="w-full mt-1"
          >
            <span>连接服务器</span>
            <ArrowRight className="w-4 h-4" />
          </Button>
        </form>
      </motion.div>
    </div>
  );
}
