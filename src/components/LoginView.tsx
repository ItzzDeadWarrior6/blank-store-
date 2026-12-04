import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck, UserCheck } from 'lucide-react';
import { apiRequest } from '../api';
import type { AdminSession, CustomerSession } from '../types';

interface LoginViewProps {
  initialTab?: 'customer' | 'admin';
  onCustomerLogin: (session: CustomerSession) => void;
  onAdminLogin: (session: AdminSession) => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  initialTab = 'customer',
  onCustomerLogin,
  onAdminLogin,
}) => {
  const [tab, setTab] = useState<'customer' | 'admin'>(initialTab);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [envManaged, setEnvManaged] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setTab(initialTab);
    setError('');
  }, [initialTab]);

  useEffect(() => {
    apiRequest<{ needsSetup: boolean; envManaged: boolean }>('/api/auth/admin/bootstrap-status')
      .then((res) => {
        setNeedsAdminSetup(res.needsSetup);
        setEnvManaged(res.envManaged);
      })
      .catch(() => {});
  }, []);

  const handleCustomerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{
        token: string;
        user: { id: number; username: string; discordUserId: string | null };
      }>('/api/auth/login', {
        method: 'POST',
        body: { username, password },
      });
      onCustomerLogin({
        role: 'customer',
        id: res.user.id,
        username: res.user.username,
        discordUserId: res.user.discordUserId,
        token: res.token,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (needsAdminSetup) {
        if (password !== confirmPassword) {
          throw new Error('Passwords do not match.');
        }
        const res = await apiRequest<{
          token: string;
          admin: {
            id: number;
            username: string;
            isSuperAdmin: boolean;
            permissions: AdminSession['permissions'];
          };
        }>('/api/auth/admin/bootstrap', {
          method: 'POST',
          body: { username, password },
        });
        setNeedsAdminSetup(false);
        onAdminLogin({
          role: 'admin',
          ...res.admin,
          token: res.token,
        });
      } else {
        const res = await apiRequest<{
          token: string;
          admin: {
            id: number;
            username: string;
            isSuperAdmin: boolean;
            permissions: AdminSession['permissions'];
          };
        }>('/api/auth/admin/login', {
          method: 'POST',
          body: { username, password },
        });
        onAdminLogin({
          role: 'admin',
          ...res.admin,
          token: res.token,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-6 py-14">
      <div className="grid gap-10 lg:grid-cols-12 items-start">
        {/* Left Context Column */}
        <div className="lg:col-span-5 space-y-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-amber-400">
              Discord Members Only
            </p>
            <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-[#FAFAFA] [text-wrap:balance]">
              Member Sign In
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-zinc-400">
              Accounts are created inside our Discord server first—no open web signups.
            </p>
          </div>

          <div className="space-y-4 border-t border-white/[0.09] pt-6 text-sm text-zinc-300">
            <div>
              <p className="font-semibold text-[#FAFAFA]">1. Verify on Discord</p>
              <p className="mt-1 text-zinc-400">
                Open the <span className="font-mono-tabular text-zinc-200">#verify</span> channel in our server to unlock channels and set your password.
              </p>
            </div>
            <div>
              <p className="font-semibold text-[#FAFAFA]">2. Sign in with your Discord username</p>
              <p className="mt-1 text-zinc-400">
                Your login name matches your exact Discord username.
              </p>
            </div>
            <div>
              <p className="font-semibold text-[#FAFAFA]">3. Orders, crypto checkout &amp; invoices</p>
              <p className="mt-1 text-zinc-400">
                Select LTC, BTC, ETH, or SOL at checkout and download PNG receipts anytime.
              </p>
            </div>
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="lg:col-span-7 rounded-md border border-white/[0.09] bg-[#111114] p-8">
          <div className="flex items-center gap-1 rounded border border-white/[0.09] bg-[#09090B] p-1">
            <button
              type="button"
              onClick={() => {
                setTab('customer');
                setError('');
              }}
              className={`flex-1 rounded-sm px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                tab === 'customer'
                  ? 'bg-[#1F1F24] text-[#FAFAFA]'
                  : 'text-zinc-400 hover:text-[#FAFAFA]'
              }`}
            >
              Customer Login
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('admin');
                setError('');
              }}
              className={`flex-1 rounded-sm px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                tab === 'admin'
                  ? 'bg-[#1F1F24] text-[#FAFAFA]'
                  : 'text-zinc-400 hover:text-[#FAFAFA]'
              }`}
            >
              Staff Login
            </button>
          </div>

          {error && (
            <div className="mt-5 rounded border border-red-500/35 bg-red-500/10 px-4 py-3 text-xs font-medium text-red-300">
              {error}
            </div>
          )}

          {tab === 'customer' ? (
            <form onSubmit={handleCustomerSubmit} className="mt-6 space-y-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#FAFAFA]">
                <UserCheck className="h-4 w-4 text-amber-400" />
                <span>Sign in with Discord username</span>
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-300">
                  Discord Username
                </label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Your Discord username"
                  className="mt-1.5 w-full rounded border border-white/15 bg-[#09090B] px-3.5 py-2.5 text-sm text-[#FAFAFA] placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-300">
                  Password
                </label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password set in #verify"
                  className="mt-1.5 w-full rounded border border-white/15 bg-[#09090B] px-3.5 py-2.5 text-sm text-[#FAFAFA] placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full rounded bg-[#FAFAFA] px-4 py-2.5 text-sm font-bold text-[#09090B] hover:bg-zinc-200 disabled:opacity-50 transition-colors cursor-pointer"
              >
                {loading ? 'Signing in...' : 'Sign In'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleAdminSubmit} className="mt-6 space-y-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#FAFAFA]">
                {needsAdminSetup ? (
                  <ShieldCheck className="h-4 w-4 text-amber-400" />
                ) : (
                  <Lock className="h-4 w-4 text-amber-400" />
                )}
                <span>
                  {needsAdminSetup ? 'Create Main Admin Account' : 'Staff & Admin Login'}
                </span>
              </div>

              {needsAdminSetup && (
                <p className="text-xs leading-relaxed text-zinc-400">
                  Set your Main Admin username and password below. This setup runs once and locks afterward.
                </p>
              )}
              {envManaged && (
                <p className="text-xs leading-relaxed text-zinc-400">
                  Main Admin login is managed via environment settings. Sub-admins can sign in below.
                </p>
              )}

              <div>
                <label className="block text-xs font-semibold text-zinc-300">
                  Username
                </label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={needsAdminSetup ? 'Choose admin username' : 'Admin username'}
                  className="mt-1.5 w-full rounded border border-white/15 bg-[#09090B] px-3.5 py-2.5 text-sm text-[#FAFAFA] placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-300">
                  {needsAdminSetup ? 'Password (min 8 characters)' : 'Password'}
                </label>
                <input
                  type="password"
                  required
                  minLength={needsAdminSetup ? 8 : 1}
                  autoComplete={needsAdminSetup ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="mt-1.5 w-full rounded border border-white/15 bg-[#09090B] px-3.5 py-2.5 text-sm text-[#FAFAFA] placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
                />
              </div>
              {needsAdminSetup && (
                <div>
                  <label className="block text-xs font-semibold text-zinc-300">
                    Confirm Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="mt-1.5 w-full rounded border border-white/15 bg-[#09090B] px-3.5 py-2.5 text-sm text-[#FAFAFA] placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
                  />
                </div>
              )}
              <button
                type="submit"
                disabled={loading}
                className="w-full rounded bg-[#FAFAFA] px-4 py-2.5 text-sm font-bold text-[#09090B] hover:bg-zinc-200 disabled:opacity-50 transition-colors cursor-pointer"
              >
                {loading
                  ? 'Signing in...'
                  : needsAdminSetup
                    ? 'Create Admin Account'
                    : 'Sign In'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
