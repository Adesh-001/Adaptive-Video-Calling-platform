'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { useAppStore, UserRole, UserProfile, getStoredAuthState } from '@/lib/store';
import {
  Activity,
  Mail,
  Lock,
  User,
  Stethoscope,
  ArrowRight,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  ShieldCheck,
} from 'lucide-react';

export default function LoginPage() {
  const router = useRouter();
  const { session, currentUser, setAuth, setIsLoadingAuth } = useAppStore();

  // Tab State: 'signin' | 'signup'
  const [activeTab, setActiveTab] = useState<'signin' | 'signup'>('signin');

  // Shared / Sign In Fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Sign Up Fields
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<UserRole>('doctor');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // UI Feedback & Loading
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Helper to get safe post-login redirect path
  const getPostLoginPath = () => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const redir = params.get('redirect');
      if (redir && redir.startsWith('/')) {
        return redir;
      }
    }
    return '/dashboard';
  };

  // If already logged in in this tab, route directly to dashboard/redirect
  useEffect(() => {
    const stored = getStoredAuthState();
    if (session || currentUser || stored.currentUser) {
      router.replace(getPostLoginPath());
    }
  }, [session, currentUser, router]);

  // Helper to build local session object for Zustand store
  const buildLocalSessionPayload = (userProfile: UserProfile, tokenPrefix: string) => ({
    access_token: `${tokenPrefix}-${userProfile.id}`,
    token_type: 'bearer',
    expires_in: 86400,
    refresh_token: `${tokenPrefix}-refresh-${userProfile.id}`,
    user: {
      id: userProfile.id,
      email: userProfile.email || '',
      app_metadata: {},
      user_metadata: {
        role: userProfile.role,
        full_name: userProfile.name,
        avatar_url: userProfile.avatarUrl,
      },
      aud: 'authenticated',
      created_at: new Date().toISOString(),
    },
  });

  // Tab switch handler
  const handleTabSwitch = (tab: 'signin' | 'signup') => {
    setActiveTab(tab);
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  // ---------------------------------------------------------------------------
  // 1. SIGN IN WITH EMAIL + PASSWORD
  // ---------------------------------------------------------------------------
  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setErrorMsg('Please enter both your email address and password.');
      return;
    }

    setLoading(true);

    try {
      if (isSupabaseConfigured) {
        // Authenticate with live Supabase instance
        const { data, error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });

        if (error) {
          throw error;
        }

        if (data.session && data.user) {
          // Fetch associated profile from public.profiles table
          const { data: profileData } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', data.user.id)
            .single();

          const userRole = (profileData?.role ||
            data.user.user_metadata?.role ||
            'doctor') as UserRole;

          const resolvedName =
            profileData?.full_name ||
            data.user.user_metadata?.full_name ||
            (userRole === 'doctor' ? 'Dr. Provider' : 'Patient');

          const userProfile: UserProfile = {
            id: data.user.id,
            email: data.user.email || cleanEmail,
            phone: profileData?.phone || data.user.phone || '',
            name: resolvedName,
            role: userRole,
            avatarUrl:
              profileData?.avatar_url ||
              data.user.user_metadata?.avatar_url ||
              (userRole === 'doctor'
                ? 'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?auto=format&fit=crop&q=80&w=200'
                : 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=200'),
          };

          setAuth(data.session, data.user, userProfile);
        }
      } else {
        // Real local authentication against persisted local DB (/api/auth/signin)
        const res = await fetch('/api/auth/signin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: cleanEmail, password }),
        });
        const payload = await res.json();
        if (!res.ok || !payload.user) {
          throw new Error(payload.error || 'Invalid email or password.');
        }

        const u = payload.user;
        const userProfile: UserProfile = {
          id: u.id,
          email: u.email,
          phone: u.phone || '',
          name: u.full_name,
          role: u.role as UserRole,
          avatarUrl: u.avatar_url,
        };

        const localSess = buildLocalSessionPayload(userProfile, 'local-session');
        setAuth(localSess as any, localSess.user as any, userProfile);
      }

      setIsLoadingAuth(false);
      router.push(getPostLoginPath());
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'Failed to sign in. Please check your email and password credentials.';
      setErrorMsg(message);
    } finally {
      setLoading(false);
    }
  };

  // ---------------------------------------------------------------------------
  // 2. SIGN UP (CREATE NEW ACCOUNT)
  // ---------------------------------------------------------------------------
  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const cleanEmail = email.trim().toLowerCase();
    const cleanName = fullName.trim();

    if (!cleanName) {
      setErrorMsg('Please enter your full legal or medical name.');
      return;
    }

    if (!cleanEmail) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }

    if (password.length < 6) {
      setErrorMsg('Password must be at least 6 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match. Please re-type your confirmation password.');
      return;
    }

    setLoading(true);

    try {
      const defaultAvatar =
        role === 'doctor'
          ? 'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?auto=format&fit=crop&q=80&w=200'
          : 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=200';

      if (isSupabaseConfigured) {
        // Sign up in Supabase with raw_user_meta_data for trigger insertion
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: {
              role,
              full_name: cleanName,
              avatar_url: defaultAvatar,
            },
          },
        });

        if (error) {
          throw error;
        }

        if (data.session && data.user) {
          // If Supabase project has 'Confirm email' disabled, session is returned immediately
          const userProfile: UserProfile = {
            id: data.user.id,
            email: cleanEmail,
            phone: '',
            name: cleanName,
            role,
            avatarUrl: defaultAvatar,
          };

          setAuth(data.session, data.user, userProfile);
          setIsLoadingAuth(false);
          router.push(getPostLoginPath());
          return;
        } else if (data.user) {
          // Email confirmation is required by Supabase project settings
          setSuccessMsg(
            `Account registered for ${cleanEmail}! Please check your email inbox to verify your account, then sign in.`
          );
          setActiveTab('signin');
          setPassword('');
          setConfirmPassword('');
        }
      } else {
        // Real local account registration persisted to local DB (/api/auth/signup)
        const res = await fetch('/api/auth/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: cleanEmail,
            password,
            full_name: cleanName,
            role,
          }),
        });
        const payload = await res.json();
        if (!res.ok || !payload.user) {
          throw new Error(payload.error || 'Failed to create account.');
        }

        const u = payload.user;
        const userProfile: UserProfile = {
          id: u.id,
          email: u.email,
          phone: u.phone || '',
          name: u.full_name,
          role: u.role as UserRole,
          avatarUrl: u.avatar_url,
        };

        const localSess = buildLocalSessionPayload(userProfile, 'local-session');
        setAuth(localSess as any, localSess.user as any, userProfile);
        setIsLoadingAuth(false);
        router.push(getPostLoginPath());
        return;
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'Failed to create account. Please verify input data.';
      setErrorMsg(message);
    } finally {
      setLoading(false);
    }
  };

  // ---------------------------------------------------------------------------
  // 3. ONE-CLICK DEMO BYPASS (Doctor / Patient)
  // ---------------------------------------------------------------------------
  const handleQuickDemoLogin = async (selectedRole: UserRole) => {
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: selectedRole }),
      });

      let demoProfile: UserProfile;
      if (res.ok) {
        const data = await res.json();
        const u = data.user;
        demoProfile = {
          id: u.id,
          email: u.email,
          phone: u.phone || '',
          name: u.full_name,
          role: u.role as UserRole,
          avatarUrl: u.avatar_url,
        };
      } else {
        const mockId = `demo-${selectedRole}-001`;
        const name = selectedRole === 'doctor' ? 'Dr. Sarah Jenkins' : 'Arun Sharma';
        const demoEmail =
          selectedRole === 'doctor' ? 'dr.jenkins@pulsecare.med' : 'arun.sharma@pulsecare.med';
        const avatar =
          selectedRole === 'doctor'
            ? 'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?auto=format&fit=crop&q=80&w=200'
            : 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=200';
        demoProfile = {
          id: mockId,
          email: demoEmail,
          phone: selectedRole === 'doctor' ? '+91 98450 11223' : '+91 99120 44556',
          name,
          role: selectedRole,
          avatarUrl: avatar,
        };
      }

      const localSess = buildLocalSessionPayload(demoProfile, 'demo-session');
      setAuth(localSess as any, localSess.user as any, demoProfile);
      setIsLoadingAuth(false);
      router.push(getPostLoginPath());
    } catch {
      setErrorMsg('Failed to initialize demo login.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen flex flex-col justify-center items-center px-4 py-12 overflow-hidden bg-slate-950 text-slate-100 selection:bg-sky-500 selection:text-white">
      {/* Background radial glow atmosphere */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[34rem] h-[34rem] bg-sky-600/10 rounded-full blur-[140px] pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/4 w-[28rem] h-[28rem] bg-emerald-500/10 rounded-full blur-[130px] pointer-events-none" />

      {/* Brand & Mission Header */}
      <div className="z-10 mb-8 text-center flex flex-col items-center max-w-md">
        <div className="inline-flex items-center justify-center p-3.5 rounded-2xl bg-sky-500/10 border border-sky-500/20 mb-4 shadow-[0_0_30px_-5px_rgba(56,189,248,0.3)]">
          <Activity className="h-7 w-7 text-sky-400" />
        </div>
        <h1 className="text-3xl font-semibold tracking-tight text-white font-sans">
          PulseCare Telemedicine
        </h1>
        <p className="text-xs text-slate-400 mt-2 font-normal leading-relaxed">
          {isSupabaseConfigured
            ? 'Low-bandwidth adaptive clinical engine. Supabase authentication active.'
            : 'Low-bandwidth adaptive clinical engine. Localhost session & account auth active (per-tab isolated).'}
        </p>
      </div>

      {/* Main Glassmorphic Auth Card */}
      <div className="z-10 w-full max-w-md rounded-3xl bg-slate-900/80 border border-white/10 backdrop-blur-2xl p-7 md:p-8 shadow-[0_20px_50px_rgba(0,0,0,0.6)]">
        
        {/* Navigation Tabs (Sign In vs Create Account) */}
        <div className="grid grid-cols-2 gap-1.5 p-1.5 bg-slate-950/70 rounded-2xl border border-white/5 mb-6">
          <button
            type="button"
            onClick={() => handleTabSwitch('signin')}
            className={`py-2.5 px-3 rounded-xl text-xs font-semibold transition-all duration-200 text-center ${
              activeTab === 'signin'
                ? 'bg-sky-500 text-white shadow-lg shadow-sky-500/25'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => handleTabSwitch('signup')}
            className={`py-2.5 px-3 rounded-xl text-xs font-semibold transition-all duration-200 text-center ${
              activeTab === 'signup'
                ? 'bg-sky-500 text-white shadow-lg shadow-sky-500/25'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
            }`}
          >
            Create Account
          </button>
        </div>

        {/* Error Feedback Banner */}
        {errorMsg && (
          <div className="mb-5 p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-start gap-2.5 animate-in fade-in duration-200">
            <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
            <span className="leading-snug">{errorMsg}</span>
          </div>
        )}

        {/* Success / Info Feedback Banner */}
        {successMsg && (
          <div className="mb-5 p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-xs flex items-start gap-2.5 animate-in fade-in duration-200">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0 mt-0.5" />
            <span className="leading-snug">{successMsg}</span>
          </div>
        )}

        {/* =================================================================== */}
        {/* TAB 1: SIGN IN FORM */}
        {/* =================================================================== */}
        {activeTab === 'signin' ? (
          <form onSubmit={handleSignIn} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Mail className="w-4 h-4" />
                </div>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="doctor@pulsecare.med"
                  required
                  autoComplete="email"
                  className="w-full pl-10 pr-4 py-3 bg-slate-950/60 border border-white/10 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/80 focus:border-transparent transition-all font-sans"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-medium text-slate-300">
                  Password
                </label>
              </div>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  required
                  autoComplete="current-password"
                  className="w-full pl-10 pr-11 py-3 bg-slate-950/60 border border-white/10 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/80 focus:border-transparent transition-all font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-200 transition-colors"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-3 py-3.5 px-4 bg-white hover:bg-slate-100 text-slate-950 font-semibold text-xs rounded-xl flex items-center justify-center gap-2 transition-all shadow-[0_4px_20px_rgba(255,255,255,0.15)] active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? (
                <div className="h-4 w-4 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
              ) : (
                <>
                  <span>Sign In to Portal</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        ) : (
          /* =================================================================== */
          /* TAB 2: CREATE ACCOUNT (SIGN UP) */
          /* =================================================================== */
          <form onSubmit={handleSignUp} className="space-y-4">
            {/* Full Name */}
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Full Name
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <User className="w-4 h-4" />
                </div>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={role === 'doctor' ? 'Dr. Sarah Jenkins' : 'Arun Sharma'}
                  required
                  className="w-full pl-10 pr-4 py-3 bg-slate-950/60 border border-white/10 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/80 focus:border-transparent transition-all font-sans"
                />
              </div>
            </div>

            {/* Role Selector Pill */}
            <div>
              <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-2">
                Clinical Role
              </label>
              <div className="grid grid-cols-2 gap-2 p-1.5 bg-slate-950/70 rounded-2xl border border-white/5">
                <button
                  type="button"
                  onClick={() => setRole('doctor')}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-semibold transition-all duration-200 ${
                    role === 'doctor'
                      ? 'bg-sky-500 text-white shadow-lg shadow-sky-500/25'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
                  }`}
                >
                  <Stethoscope className="w-3.5 h-3.5" />
                  <span>Doctor</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRole('patient')}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-semibold transition-all duration-200 ${
                    role === 'patient'
                      ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/25'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
                  }`}
                >
                  <User className="w-3.5 h-3.5" />
                  <span>Patient</span>
                </button>
              </div>
            </div>

            {/* Email Address */}
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Mail className="w-4 h-4" />
                </div>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@organization.med"
                  required
                  autoComplete="email"
                  className="w-full pl-10 pr-4 py-3 bg-slate-950/60 border border-white/10 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/80 focus:border-transparent transition-all font-sans"
                />
              </div>
            </div>

            {/* Password */}
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Password
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  required
                  autoComplete="new-password"
                  className="w-full pl-10 pr-11 py-3 bg-slate-950/60 border border-white/10 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/80 focus:border-transparent transition-all font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-200 transition-colors"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Confirm Password */}
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Confirm Password
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-type your password"
                  required
                  autoComplete="new-password"
                  className="w-full pl-10 pr-11 py-3 bg-slate-950/60 border border-white/10 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/80 focus:border-transparent transition-all font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-200 transition-colors"
                >
                  {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-3 py-3.5 px-4 bg-sky-500 hover:bg-sky-400 text-white font-semibold text-xs rounded-xl flex items-center justify-center gap-2 transition-all shadow-[0_4px_25px_rgba(56,189,248,0.3)] active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? (
                <div className="h-4 w-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>Create Clinical Account</span>
                </>
              )}
            </button>
          </form>
        )}

        {/* Demo Fast Fill Section (Preserved for Instant Development & Testing) */}
        <div className="mt-6 pt-5 border-t border-white/5 flex flex-col sm:flex-row items-center justify-between gap-2.5 text-[11px] text-slate-400">
          <span className="flex items-center gap-1.5 text-slate-400">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            Quick Bypass:
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleQuickDemoLogin('doctor')}
              className="px-2.5 py-1.5 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 border border-sky-500/20 transition-all font-medium flex items-center gap-1"
            >
              <Stethoscope className="w-3 h-3" />
              <span>Demo Doctor</span>
            </button>
            <button
              type="button"
              onClick={() => handleQuickDemoLogin('patient')}
              className="px-2.5 py-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/20 transition-all font-medium flex items-center gap-1"
            >
              <User className="w-3 h-3" />
              <span>Demo Patient</span>
            </button>
          </div>
        </div>
      </div>

      {/* Regulatory & Security Compliance Footer */}
      <div className="z-10 mt-8 text-center text-xs text-slate-500 flex items-center gap-2">
        <ShieldCheck className="w-4 h-4 text-emerald-400" />
        <span>End-to-End Encrypted Supabase Auth & WebRTC Signaling</span>
      </div>
    </div>
  );
}
