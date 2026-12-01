'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { supabase, isSupabaseConfigured, isValidUuid, Profile, Consultation } from '@/lib/supabase';
import { useAppStore, UserRole, getStoredAuthState } from '@/lib/store';
import { generateClinicalMemo, downloadClinicalMemoFile } from '@/lib/storage';
import {
  Activity,
  Video,
  Wifi,
  Calendar,
  Clock,
  User,
  Shield,
  FileText,
  SignalHigh,
  LogOut,
  Stethoscope,
  ChevronRight,
  ArrowUpRight,
  Plus,
  Copy,
  Check,
  Trash2,
  RefreshCw,
  X,
  Link2,
  Download,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';

function generateRoomCode(): string {
  return `pulse-${Math.floor(1000 + Math.random() * 9000)}`;
}

function sanitizeRoomInput(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned || generateRoomCode();
}

export default function DashboardPage() {
  const router = useRouter();
  const { currentUser, setAuth, signOut, networkStats } = useAppStore();

  const [isLoading, setIsLoading] = useState(true);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [consultations, setConsultations] = useState<Consultation[]>([]);
  const [counterparts, setCounterparts] = useState<Profile[]>([]);
  const [customRoomId, setCustomRoomId] = useState('session-rural-101');
  const [sessionFilter, setSessionFilter] = useState<'active' | 'completed' | 'all'>('active');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Create Session Modal State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newChiefComplaint, setNewChiefComplaint] = useState('');
  const [newRoomCode, setNewRoomCode] = useState(generateRoomCode());
  const [selectedCounterpartId, setSelectedCounterpartId] = useState<string>('');
  const [scheduleMode, setScheduleMode] = useState<'now' | 'later'>('now');
  const [scheduledDateTime, setScheduledDateTime] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  // Completed Record Viewer Modal
  const [selectedRecord, setSelectedRecord] = useState<Consultation | null>(null);

  const loadSessionsAndUsers = useCallback(async (userId: string, role: UserRole) => {
    setIsRefreshing(true);
    try {
      // 1. Load sessions from local backend API
      const res = await fetch(
        `/api/sessions?userId=${encodeURIComponent(userId)}&role=${encodeURIComponent(role)}`,
        { cache: 'no-store' }
      );
      let localList: Consultation[] = [];
      if (res.ok) {
        const data = await res.json();
        localList = data.sessions || [];
      }

      // 2. If Supabase is configured with a real UUID user, also fetch Supabase consultations
      if (isSupabaseConfigured && isValidUuid(userId)) {
        const { data: consultsData } = await supabase
          .from('consultations')
          .select('*')
          .or(`doctor_id.eq.${userId},patient_id.eq.${userId}`)
          .order('scheduled_at', { ascending: false });

        if (consultsData && consultsData.length > 0) {
          const seenRooms = new Set(consultsData.map((c) => c.room_code));
          const merged = [
            ...consultsData,
            ...localList.filter((c) => !seenRooms.has(c.room_code)),
          ];
          setConsultations(merged);
        } else {
          setConsultations(localList);
        }
      } else {
        setConsultations(localList);
      }

      // 3. Load available counterpart users for Create Session dropdown
      const targetRole: UserRole = role === 'doctor' ? 'patient' : 'doctor';
      const usersRes = await fetch(`/api/auth/users?role=${targetRole}`, { cache: 'no-store' });
      if (usersRes.ok) {
        const usersData = await usersRes.json();
        setCounterparts(usersData.users || []);
      }
    } catch (err) {
      console.warn('[Dashboard] Error loading sessions:', err);
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  // Verify auth session ONCE on mount (no dependency on currentUser/session to prevent render loops)
  const initProtectedSession = useCallback(async () => {
    setIsLoading(true);
    try {
      let activeSession = null;
      if (isSupabaseConfigured) {
        try {
          const { data } = await supabase.auth.getSession();
          activeSession = data.session;
        } catch (err) {
          console.warn('[Dashboard] Supabase getSession error:', err);
        }
      }

      if (activeSession) {
        const { data: profileData, error: profileError } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', activeSession.user.id)
          .single();

        if (profileError && profileError.code !== 'PGRST116') {
          console.warn('Profile fetch note:', profileError.message);
        }

        const role = ((profileData?.role as UserRole) ||
          activeSession.user.user_metadata?.role ||
          'doctor') as UserRole;
        const fullName =
          profileData?.full_name ||
          activeSession.user.user_metadata?.full_name ||
          (role === 'doctor' ? 'Dr. Sarah Jenkins' : 'Arun Sharma');
        const email = profileData?.email || activeSession.user.email || '';
        const phone = profileData?.phone || activeSession.user.phone || '';

        const activeProfile: Profile = {
          id: activeSession.user.id,
          email,
          phone,
          role,
          full_name: fullName,
          avatar_url:
            profileData?.avatar_url ||
            (role === 'doctor'
              ? 'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?auto=format&fit=crop&q=80&w=200'
              : 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=200'),
          created_at: profileData?.created_at || new Date().toISOString(),
          updated_at: profileData?.updated_at || new Date().toISOString(),
        };

        setProfile(activeProfile);
        setAuth(activeSession, activeSession.user, {
          id: activeProfile.id,
          email: activeProfile.email || activeSession.user.email || '',
          phone: activeProfile.phone || '',
          name: activeProfile.full_name || '',
          role: activeProfile.role,
          avatarUrl: activeProfile.avatar_url || undefined,
        });

        await loadSessionsAndUsers(activeProfile.id, activeProfile.role);
      } else {
        const state = useAppStore.getState();
        const stored = getStoredAuthState();
        const activeUser = state.currentUser || stored.currentUser;
        const activeSess = state.session || stored.session;

        if (!activeUser) {
          router.replace('/login');
          return;
        }

        if (!state.currentUser) {
          setAuth(activeSess, stored.user || null, activeUser);
        }

        setProfile({
          id: activeUser.id,
          email: activeUser.email || '',
          phone: activeUser.phone || '',
          role: activeUser.role,
          full_name: activeUser.name,
          avatar_url: activeUser.avatarUrl || null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });

        await loadSessionsAndUsers(activeUser.id, activeUser.role);
      }
    } catch (err) {
      console.error('Auth verification error:', err);
      router.replace('/login');
    } finally {
      setIsLoading(false);
    }
  }, [router, setAuth, loadSessionsAndUsers]);

  useEffect(() => {
    initProtectedSession();

    if (isSupabaseConfigured) {
      const { data: authListener } = supabase.auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_OUT') {
          signOut();
          router.replace('/login');
        }
      });

      return () => {
        authListener?.subscription?.unsubscribe();
      };
    }
  }, [initProtectedSession, router, signOut]);

  // Auto-refresh sessions when switching back to this tab
  useEffect(() => {
    const onFocus = () => {
      if (profile?.id && profile?.role) {
        loadSessionsAndUsers(profile.id, profile.role);
      }
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [profile, loadSessionsAndUsers]);

  const handleStartCall = async (roomIdToJoin: string) => {
    const cleanRoom = sanitizeRoomInput(roomIdToJoin || 'session-rural-101');
    const activeRole = profile?.role || currentUser?.role || 'doctor';
    const activeId = profile?.id || currentUser?.id || null;

    // Ensure ad-hoc room exists in local session DB so counterpart sees it too
    try {
      const existing = consultations.find((c) => c.room_code === cleanRoom);
      if (!existing && activeId) {
        await fetch('/api/sessions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            room_code: cleanRoom,
            title: 'Direct Clinical Consultation',
            doctor_id: activeRole === 'doctor' ? activeId : null,
            patient_id: activeRole === 'patient' ? activeId : null,
            created_by: activeId,
            is_open: true,
          }),
        });
      }
    } catch {
      // Non-blocking
    }

    router.push(`/room/${cleanRoom}`);
  };

  const openCreateSessionModal = () => {
    setCreateError(null);
    setNewTitle('');
    setNewChiefComplaint('');
    setNewRoomCode(generateRoomCode());
    setSelectedCounterpartId('');
    setScheduleMode('now');
    setScheduledDateTime('');
    setShowCreateModal(true);
  };

  const handleCreateSession = async (joinImmediately: boolean) => {
    setCreateError(null);
    const activeRole = profile?.role || currentUser?.role || 'doctor';
    const activeId = profile?.id || currentUser?.id;
    if (!activeId) {
      setCreateError('Session expired. Please sign in again.');
      return;
    }

    const cleanRoom = sanitizeRoomInput(newRoomCode);
    const scheduledIso =
      scheduleMode === 'later' && scheduledDateTime
        ? new Date(scheduledDateTime).toISOString()
        : new Date().toISOString();

    const doctorId =
      activeRole === 'doctor' ? activeId : selectedCounterpartId || null;
    const patientId =
      activeRole === 'patient' ? activeId : selectedCounterpartId || null;

    setIsCreating(true);
    try {
      const res = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          room_code: cleanRoom,
          title: newTitle.trim() || 'Telemedicine Consultation',
          chief_complaint: newChiefComplaint.trim(),
          doctor_id: doctorId,
          patient_id: patientId,
          created_by: activeId,
          scheduled_at: scheduledIso,
          is_open: !selectedCounterpartId,
        }),
      });

      const payload = await res.json();
      if (!res.ok || !payload.session) {
        throw new Error(payload.error || 'Failed to create consultation session.');
      }

      if (isSupabaseConfigured && isValidUuid(activeId)) {
        await supabase.from('consultations').insert({
          room_code: cleanRoom,
          doctor_id: isValidUuid(doctorId) ? doctorId : null,
          patient_id: isValidUuid(patientId) ? patientId : null,
          status: 'scheduled',
          scheduled_at: scheduledIso,
          chief_complaint: newChiefComplaint.trim() || null,
        });
      }

      await loadSessionsAndUsers(activeId, activeRole);
      setShowCreateModal(false);

      if (joinImmediately) {
        router.push(`/room/${cleanRoom}`);
      }
    } catch (err: unknown) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create session.');
    } finally {
      setIsCreating(false);
    }
  };

  const handleDeleteSession = async (roomCode: string) => {
    try {
      await fetch(`/api/sessions/${encodeURIComponent(roomCode)}`, {
        method: 'DELETE',
      });
      setConsultations((prev) => prev.filter((c) => c.room_code !== roomCode));
    } catch (err) {
      console.warn('Failed to delete session:', err);
    }
  };

  const handleCopyText = (key: string, text: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    }
  };

  const handleDownloadSavedMemo = (c: Consultation) => {
    const netSummary = c.network_summary || {
      durationSeconds: 0,
      lowBandwidthSeconds: 0,
      snapshotsCaptured: c.snapshot_urls?.length || 0,
      avgBitrateKbps: 450,
      maxPacketLossPercent: 0,
    };
    const mins = Math.floor((netSummary.durationSeconds || 0) / 60);
    const secs = (netSummary.durationSeconds || 0) % 60;

    const memo = generateClinicalMemo({
      consultationId: c.id,
      roomCode: c.room_code,
      doctorName: c.doctor?.full_name || 'Attending Doctor',
      patientName: c.patient?.full_name || 'Patient',
      completedAt: c.completed_at || c.updated_at || new Date().toISOString(),
      durationFormatted: netSummary.durationSeconds > 0 ? `${mins}m ${secs}s` : 'Completed',
      chiefComplaint: c.chief_complaint || '',
      clinicalObservations: c.clinical_observations || '',
      prescriptions: Array.isArray(c.prescriptions) ? c.prescriptions : [],
      followUpAdvice: c.follow_up_advice || '',
      snapshotUrls: c.snapshot_urls || [],
      snapshotCount: c.snapshot_urls?.length || netSummary.snapshotsCaptured || 0,
      networkSummary: netSummary,
    });
    downloadClinicalMemoFile(memo, c.room_code);
  };

  const handleLogout = async () => {
    try {
      if (isSupabaseConfigured) {
        await supabase.auth.signOut();
      }
    } finally {
      signOut();
      router.replace('/login');
    }
  };

  const userRole = profile?.role || currentUser?.role || 'doctor';
  const isDoctor = userRole === 'doctor';
  const displayName =
    profile?.full_name || currentUser?.name || (isDoctor ? 'Dr. Provider' : 'Patient');

  const filteredConsultations = consultations.filter((c) => {
    if (sessionFilter === 'active') {
      return c.status === 'scheduled' || c.status === 'in_progress';
    }
    if (sessionFilter === 'completed') {
      return c.status === 'completed';
    }
    return true;
  });

  if (isLoading) {
    return (
      <div className="min-h-screen w-full flex flex-col items-center justify-center bg-slate-950 text-slate-100">
        <div className="flex flex-col items-center gap-4 animate-in fade-in duration-300">
          <div className="relative">
            <div className="w-12 h-12 rounded-2xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center">
              <Activity className="w-6 h-6 text-sky-400 animate-pulse" />
            </div>
            <div className="absolute -inset-1 rounded-2xl bg-sky-500/20 blur-md pointer-events-none" />
          </div>
          <div className="space-y-1 text-center">
            <p className="text-xs font-semibold text-slate-200 tracking-wide uppercase">
              Verifying Medical Session
            </p>
            <p className="text-[11px] text-slate-500">Retrieving protected profile data...</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col selection:bg-sky-500 selection:text-white">
      {/* Navigation Bar */}
      <header className="sticky top-0 z-40 bg-slate-950/70 border-b border-white/5 backdrop-blur-2xl px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-sky-500/10 border border-sky-500/20 shadow-[0_0_15px_rgba(56,189,248,0.25)]">
            <Activity className="h-5 w-5 text-sky-400" />
          </div>
          <div>
            <h1 className="text-sm font-semibold tracking-tight text-white flex items-center gap-2">
              PulseCare
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white/5 text-slate-400 border border-white/10 font-normal">
                {isSupabaseConfigured ? 'Supabase Cloud' : 'Localhost Mode'}
              </span>
            </h1>
            <p className="text-[11px] text-slate-400">Adaptive Bandwidth Clinical Portal</p>
          </div>
        </div>

        {/* Telemetry & User Profile */}
        <div className="flex items-center gap-4">
          <div className="hidden sm:flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-slate-900/80 border border-white/10 text-xs text-slate-300">
            <div className="w-2 h-2 rounded-full bg-emerald-400 animate-status-pulse" />
            <span className="text-[11px]">
              Bandwidth: <strong className="font-mono text-white">{networkStats.bitrateKbps} kbps</strong>
            </span>
          </div>

          <div className="flex items-center gap-3 pl-3 border-l border-white/10">
            <div className="flex items-center gap-2.5">
              {profile?.avatar_url || currentUser?.avatarUrl ? (
                <img
                  src={profile?.avatar_url || currentUser?.avatarUrl}
                  alt={displayName}
                  className="w-8 h-8 rounded-full object-cover border border-white/15"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-sky-600/30 border border-sky-500/40 flex items-center justify-center text-sky-300 font-bold text-xs">
                  {displayName.charAt(0)}
                </div>
              )}
              <div className="hidden md:block text-left">
                <div className="text-xs font-semibold text-slate-200 leading-tight">
                  {displayName}
                </div>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span
                    className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider ${
                      isDoctor
                        ? 'bg-sky-500/15 text-sky-300 border border-sky-500/20'
                        : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/20'
                    }`}
                  >
                    {userRole}
                  </span>
                  {(profile?.email || currentUser?.email) && (
                    <span className="text-[10px] text-slate-400 font-mono truncate max-w-[150px]">
                      {profile?.email || currentUser?.email}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <button
              onClick={handleLogout}
              className="p-2 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-xl transition-all"
              title="Sign Out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Dashboard */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-6 md:p-8 space-y-8">
        {/* Hero Card */}
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-b from-slate-900/90 to-slate-950 border border-white/10 p-7 md:p-9 shadow-2xl backdrop-blur-xl">
          <div className="absolute top-0 right-0 -translate-y-16 translate-x-16 w-80 h-80 bg-sky-500/10 rounded-full blur-3xl pointer-events-none" />
          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/5 border border-white/10 text-slate-300 text-xs font-medium">
                <Shield className="w-3.5 h-3.5 text-sky-400" />
                <span>
                  {isSupabaseConfigured
                    ? 'Supabase Protected Session Authenticated'
                    : 'Local Clinical Session Active (Multi-Tab Ready)'}
                </span>
              </div>

              <h2 className="text-3xl md:text-4xl font-semibold tracking-tight text-white font-sans">
                {isDoctor ? `Welcome back, ${displayName}` : `Welcome, ${displayName}`}
              </h2>

              <p className="text-xs md:text-sm text-slate-400 max-w-2xl leading-relaxed">
                {isDoctor
                  ? 'Create a consultation session or join a room code directly. When patient bandwidth drops below 300kbps, lossless canvas snapshot transmission activates automatically while audio stays clear.'
                  : 'Create or join a consultation session with your doctor over direct peer channels. Automatic low-bandwidth frame fallback ensures clear diagnosis even in remote network zones.'}
              </p>

              <div className="pt-1 flex flex-wrap items-center gap-3">
                <button
                  onClick={openCreateSessionModal}
                  className="px-5 py-3 bg-sky-500 hover:bg-sky-400 text-white text-xs font-semibold rounded-xl flex items-center gap-2 transition-all shadow-[0_4px_20px_rgba(56,189,248,0.3)] active:scale-[0.98]"
                >
                  <Plus className="w-4 h-4" />
                  <span>Create New Session</span>
                </button>
              </div>
            </div>

            {/* Quick Join Room Box */}
            <div className="flex flex-col gap-2">
              <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                Quick Join by Room Code
              </span>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 bg-slate-950/80 p-2 rounded-2xl border border-white/10 shadow-lg">
                <div className="flex items-center px-3 py-2 bg-slate-900 rounded-xl border border-white/5">
                  <span className="text-[11px] text-slate-500 mr-2 font-mono">ROOM:</span>
                  <input
                    type="text"
                    value={customRoomId}
                    onChange={(e) => setCustomRoomId(e.target.value)}
                    placeholder="session-rural-101"
                    className="bg-transparent text-xs font-mono text-white placeholder-slate-600 focus:outline-none w-36"
                  />
                </div>

                <button
                  onClick={() => handleStartCall(customRoomId)}
                  className="px-5 py-3 bg-white hover:bg-slate-100 text-slate-950 text-xs font-semibold rounded-xl flex items-center justify-center gap-2 transition-all shadow-[0_4px_20px_rgba(255,255,255,0.2)] active:scale-[0.98] whitespace-nowrap"
                >
                  <Video className="w-4 h-4 text-sky-600" />
                  <span>Join Room</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-600" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Dashboard Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Scheduled & Completed Consultations Column */}
          <div className="lg:col-span-2 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-2">
                <Calendar className="w-4 h-4 text-sky-400" />
                Clinical Consultation Sessions
              </h3>

              <div className="flex items-center gap-2">
                <div className="flex items-center p-1 rounded-xl bg-slate-900 border border-white/10 text-[11px]">
                  {(['active', 'completed', 'all'] as const).map((tab) => (
                    <button
                      key={tab}
                      onClick={() => setSessionFilter(tab)}
                      className={`px-2.5 py-1 rounded-lg font-medium capitalize transition-all ${
                        sessionFilter === tab
                          ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>

                <button
                  onClick={() =>
                    profile?.id && loadSessionsAndUsers(profile.id, userRole)
                  }
                  className="p-2 rounded-xl bg-slate-900 border border-white/10 text-slate-400 hover:text-white transition-all"
                  title="Refresh Sessions"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {filteredConsultations.length === 0 ? (
              <div className="rounded-2xl bg-slate-900/50 border border-white/10 p-10 text-center space-y-3">
                <Calendar className="w-8 h-8 mx-auto text-slate-600" />
                <p className="text-sm font-medium text-slate-300">
                  No {sessionFilter === 'all' ? '' : sessionFilter} consultation sessions found.
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Click &quot;Create New Session&quot; to schedule or start a new consultation room and share its code with your counterpart.
                </p>
                <button
                  onClick={openCreateSessionModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-white text-xs font-semibold transition-all"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create New Session</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredConsultations.map((c) => {
                  const counterpartName = isDoctor
                    ? c.patient?.full_name || 'Open Room (Any Patient)'
                    : c.doctor?.full_name || 'Open Room (Any Doctor)';
                  const isCompleted = c.status === 'completed';
                  const isInProgress = c.status === 'in_progress';
                  const inviteUrl =
                    typeof window !== 'undefined'
                      ? `${window.location.origin}/room/${c.room_code}`
                      : `/room/${c.room_code}`;

                  return (
                    <div
                      key={c.id || c.room_code}
                      className="rounded-2xl bg-slate-900/70 border border-white/10 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all hover:border-sky-500/30 hover:bg-slate-900/90 shadow-lg"
                    >
                      <div className="flex items-start gap-4 min-w-0">
                        <div
                          className={`w-12 h-12 rounded-2xl border flex items-center justify-center flex-shrink-0 ${
                            isCompleted
                              ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400'
                              : 'bg-sky-500/10 border-sky-500/20 text-sky-400'
                          }`}
                        >
                          {isCompleted ? (
                            <CheckCircle2 className="w-6 h-6" />
                          ) : isDoctor ? (
                            <Stethoscope className="w-6 h-6" />
                          ) : (
                            <User className="w-6 h-6" />
                          )}
                        </div>

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-sm font-semibold text-white truncate">
                              {c.title || 'Telemedicine Consultation'}
                            </h4>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border ${
                                isCompleted
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                  : isInProgress
                                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                  : 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                              }`}
                            >
                              {c.status.replace('_', ' ')}
                            </span>
                          </div>

                          <p className="text-xs text-slate-300 mt-1">
                            {isDoctor ? 'Patient: ' : 'Doctor: '}
                            <span className="text-slate-200 font-medium">{counterpartName}</span>
                          </p>

                          {c.chief_complaint && (
                            <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-1">
                              Note: {c.chief_complaint}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center gap-3 mt-3 text-xs text-slate-400">
                            <span className="flex items-center gap-1 font-mono text-[11px]">
                              <Clock className="w-3.5 h-3.5 text-slate-500" />
                              {new Date(c.scheduled_at).toLocaleString([], {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>

                            <button
                              type="button"
                              onClick={() => handleCopyText(`code-${c.room_code}`, c.room_code)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-950 border border-white/10 text-sky-400 hover:border-sky-500/40 font-mono text-[11px] transition-all"
                              title="Copy Room Code"
                            >
                              {copiedKey === `code-${c.room_code}` ? (
                                <Check className="w-3 h-3 text-emerald-400" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>{c.room_code}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleCopyText(`link-${c.room_code}`, inviteUrl)}
                              className="inline-flex items-center gap-1 text-slate-400 hover:text-sky-300 text-[11px] transition-colors"
                              title="Copy Direct Room Link"
                            >
                              {copiedKey === `link-${c.room_code}` ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-400" />
                                  <span className="text-emerald-400">Copied link</span>
                                </>
                              ) : (
                                <>
                                  <Link2 className="w-3 h-3" />
                                  <span>Copy Invite</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-center flex-shrink-0">
                        {isCompleted ? (
                          <button
                            onClick={() => setSelectedRecord(c)}
                            className="px-3.5 py-2 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-semibold rounded-xl flex items-center gap-1.5 transition-all"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>View Record</span>
                          </button>
                        ) : (
                          <button
                            onClick={() => handleStartCall(c.room_code)}
                            className="px-4 py-2.5 bg-sky-500 hover:bg-sky-400 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 transition-all shadow-[0_4px_15px_rgba(56,189,248,0.25)]"
                          >
                            <span>Enter Room</span>
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        )}

                        <button
                          onClick={() => handleDeleteSession(c.room_code)}
                          className="p-2 rounded-xl bg-white/5 hover:bg-rose-500/15 text-slate-400 hover:text-rose-400 border border-white/5 transition-all"
                          title="Delete Session"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Column: Telemetry & Profile Details */}
          <div className="space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-2">
              <Wifi className="w-4 h-4 text-sky-400" />
              Network Telemetry Diagnostic
            </h3>

            <div className="rounded-2xl bg-slate-900/70 border border-white/10 p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <span className="text-xs text-slate-400">Adaptive Engine</span>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  <SignalHigh className="w-3.5 h-3.5" /> Ready
                </span>
              </div>

              <div className="space-y-3 text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">Last Measured Bitrate:</span>
                  <span className="font-mono text-white font-semibold">{networkStats.bitrateKbps} kbps</span>
                </div>
                <div className="w-full bg-slate-950 rounded-full h-1.5 overflow-hidden">
                  <div className="bg-sky-500 h-full rounded-full w-4/5" />
                </div>

                <div className="flex justify-between items-center pt-2">
                  <span className="text-slate-400">Low-Bandwidth Threshold:</span>
                  <span className="font-mono text-amber-400 font-semibold">&lt; 300 kbps</span>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-950/70 border border-white/5 text-[11px] text-slate-400 leading-relaxed mt-2">
                  <span className="text-sky-400 font-semibold">Adaptive Engine Rule:</span> In low connectivity, live video pauses automatically while high-resolution canvas snapshot frames transmit over WebRTC RTCDataChannel every 6 seconds.
                </div>
              </div>
            </div>

            {/* Profile Information Box */}
            <div className="rounded-2xl bg-slate-900/70 border border-white/10 p-5 space-y-3">
              <h4 className="text-xs font-semibold text-slate-300 flex items-center justify-between">
                <span>Authenticated Profile Data</span>
                <Shield className="w-3.5 h-3.5 text-slate-500" />
              </h4>

              <div className="space-y-2 text-xs">
                <div className="flex justify-between py-1 border-b border-white/5">
                  <span className="text-slate-500">Full Name</span>
                  <span className="text-slate-200 font-medium">{displayName}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-white/5">
                  <span className="text-slate-500">Email</span>
                  <span className="text-slate-200 font-mono text-[11px] truncate max-w-[170px]">
                    {profile?.email || currentUser?.email || 'Not set'}
                  </span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-500">Role</span>
                  <span className="text-sky-400 font-medium uppercase text-[10px] tracking-wider">
                    {userRole}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* CREATE SESSION MODAL */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xl flex items-center justify-center p-4 animate-in fade-in duration-200"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCreateModal(false);
          }}
        >
          <div className="w-full max-w-lg rounded-3xl bg-slate-900 border border-white/15 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between bg-slate-950/60">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-sky-500/15 border border-sky-500/25 text-sky-400">
                  <Video className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-white">Create Consultation Session</h3>
                  <p className="text-[11px] text-slate-400">
                    Schedule a room or launch a live 1-to-1 consultation immediately.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              {createError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
                  <span>{createError}</span>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1.5">
                  Session Title
                </label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Cardiology Follow-up & Vitals Check"
                  className="w-full px-3.5 py-2.5 bg-slate-950/70 border border-white/10 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-300 mb-1.5">
                    Room Code
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={newRoomCode}
                      onChange={(e) => setNewRoomCode(e.target.value)}
                      className="flex-1 px-3 py-2.5 bg-slate-950/70 border border-white/10 rounded-xl font-mono text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                    <button
                      type="button"
                      onClick={() => setNewRoomCode(generateRoomCode())}
                      className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300"
                      title="Generate new room code"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-300 mb-1.5">
                    {isDoctor ? 'Assign Patient' : 'Assign Doctor'}
                  </label>
                  <select
                    value={selectedCounterpartId}
                    onChange={(e) => setSelectedCounterpartId(e.target.value)}
                    className="w-full px-3 py-2.5 bg-slate-950/70 border border-white/10 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  >
                    <option value="">Open Room (Anyone with code)</option>
                    {counterparts.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.full_name} ({u.email})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1.5">
                  Chief Complaint / Pre-call Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  value={newChiefComplaint}
                  onChange={(e) => setNewChiefComplaint(e.target.value)}
                  placeholder="Initial symptoms or consultation notes..."
                  className="w-full px-3.5 py-2.5 bg-slate-950/70 border border-white/10 rounded-xl text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500 resize-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1.5">
                  Session Timing
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setScheduleMode('now')}
                    className={`py-2 px-3 rounded-xl border text-xs font-medium transition-all ${
                      scheduleMode === 'now'
                        ? 'bg-sky-500/20 border-sky-500/40 text-sky-300'
                        : 'bg-slate-950/50 border-white/10 text-slate-400'
                    }`}
                  >
                    Start Now (Immediate)
                  </button>
                  <button
                    type="button"
                    onClick={() => setScheduleMode('later')}
                    className={`py-2 px-3 rounded-xl border text-xs font-medium transition-all ${
                      scheduleMode === 'later'
                        ? 'bg-sky-500/20 border-sky-500/40 text-sky-300'
                        : 'bg-slate-950/50 border-white/10 text-slate-400'
                    }`}
                  >
                    Schedule Later
                  </button>
                </div>

                {scheduleMode === 'later' && (
                  <input
                    type="datetime-local"
                    value={scheduledDateTime}
                    onChange={(e) => setScheduledDateTime(e.target.value)}
                    className="mt-2.5 w-full px-3.5 py-2.5 bg-slate-950/70 border border-white/10 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                )}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-white/10 bg-slate-950/60 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => handleCreateSession(false)}
                disabled={isCreating}
                className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-white text-xs font-semibold transition-all disabled:opacity-50"
              >
                Save to Queue
              </button>
              <button
                type="button"
                onClick={() => handleCreateSession(true)}
                disabled={isCreating}
                className="px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-white text-xs font-semibold flex items-center gap-1.5 transition-all shadow-[0_4px_15px_rgba(56,189,248,0.3)] disabled:opacity-50"
              >
                <Video className="w-3.5 h-3.5" />
                <span>Create &amp; Enter Room</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* COMPLETED RECORD VIEWER MODAL */}
      {selectedRecord && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xl flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedRecord(null);
          }}
        >
          <div className="w-full max-w-2xl rounded-3xl bg-slate-900 border border-white/15 shadow-2xl overflow-hidden max-h-[88vh] flex flex-col">
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between bg-slate-950/60">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  {selectedRecord.title || 'Completed Clinical Record'}
                </h3>
                <p className="text-[11px] text-slate-400 font-mono">
                  Room: {selectedRecord.room_code} •{' '}
                  {selectedRecord.completed_at
                    ? new Date(selectedRecord.completed_at).toLocaleString()
                    : 'Completed'}
                </p>
              </div>
              <button
                onClick={() => setSelectedRecord(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto text-xs">
              <div className="p-3.5 rounded-xl bg-slate-950/70 border border-white/10">
                <span className="text-[10px] uppercase tracking-wider text-slate-400 block mb-1">
                  Chief Complaint
                </span>
                <p className="text-slate-200">
                  {selectedRecord.chief_complaint || 'Not recorded.'}
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-950/70 border border-white/10">
                <span className="text-[10px] uppercase tracking-wider text-slate-400 block mb-1">
                  Clinical Observations
                </span>
                <p className="text-slate-200">
                  {selectedRecord.clinical_observations || 'General review completed.'}
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-950/70 border border-white/10 space-y-2">
                <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                  Prescriptions ({Array.isArray(selectedRecord.prescriptions) ? selectedRecord.prescriptions.length : 0})
                </span>
                {Array.isArray(selectedRecord.prescriptions) && selectedRecord.prescriptions.length > 0 ? (
                  selectedRecord.prescriptions.map((rx, idx) => (
                    <div key={rx.id || idx} className="p-2.5 rounded-lg bg-slate-900 border border-white/5">
                      <div className="font-semibold text-white">
                        {rx.medication} — <span className="text-sky-300 font-mono">{rx.dosage}</span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {rx.frequency} • {rx.duration}
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-slate-500 italic">No prescriptions recorded.</p>
                )}
              </div>

              <div className="p-3.5 rounded-xl bg-slate-950/70 border border-white/10">
                <span className="text-[10px] uppercase tracking-wider text-slate-400 block mb-1">
                  Follow-up Advice
                </span>
                <p className="text-slate-200">
                  {selectedRecord.follow_up_advice || 'Standard rest and hydration.'}
                </p>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-white/10 bg-slate-950/60 flex items-center justify-end gap-3">
              <button
                onClick={() => handleDownloadSavedMemo(selectedRecord)}
                className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Summary Memo</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
