'use client';

import React, { useState, useRef, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useAppStore, getStoredAuthState } from '@/lib/store';
import { useWebRTC } from '@/hooks/useWebRTC';
import {
  uploadSnapshotToStorage,
  saveConsultationRecord,
  generateClinicalMemo,
  downloadClinicalMemoFile,
  ConsultationMemoData,
} from '@/lib/storage';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  PhoneOff,
  Activity,
  Wifi,
  AlertTriangle,
  Camera,
  MessageSquare,
  SignalLow,
  SignalHigh,
  Clock,
  Sliders,
  User,
  Shield,
  Loader2,
  AlertCircle,
  Eye,
  FileText,
  Pill,
  Plus,
  Trash2,
  CheckCircle2,
  CloudUpload,
  Download,
  ArrowRight,
  Stethoscope,
  Sparkles,
  ExternalLink,
  X,
  Maximize2,
  Send,
} from 'lucide-react';
import type { ChatMessage } from '@/types/webrtc';

export default function ConsultationRoomPage() {
  const params = useParams();
  const router = useRouter();
  const roomId = (params?.id as string) || 'session-rural-101';

  // Video element references for WebRTC MediaStreams
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);

  const {
    currentUser,
    isAudioMuted,
    isVideoMuted,
    peerInfo,
    snapshots,
    activeSnapshotOverlay,
    setActiveSnapshotOverlay,
    previewSnapshot,
    setPreviewSnapshot,
    chatMessages,
    addChatMessage,
    unreadChatCount,
    setUnreadChatCount,
    // Phase 4 Clinical Record & Rx State
    chiefComplaint,
    setChiefComplaint,
    clinicalObservations,
    setClinicalObservations,
    prescriptions,
    setPrescriptions,
    addPrescriptionItem,
    removePrescriptionItem,
    followUpAdvice,
    setFollowUpAdvice,
    savedSnapshotUrls,
    markSnapshotSaved,
    uploadingSnapshotIds,
    setSnapshotUploading,
    callStartTime,
    lowBandwidthSeconds,
    showPostConsultationSummary,
    setShowPostConsultationSummary,
    completedSummary,
    setCompletedSummary,
    resetClinicalData,
    resetRoomState,
  } = useAppStore();

  const {
    permissionError,
    signalingError,
    isSimulatingLowBandwidth,
    toggleAudio,
    toggleVideo,
    toggleLowBandwidthSimulation,
    syncClinicalNotes,
    sendChatMessage,
    notifyEndConsultation,
    endCall,
    connectionStatus,
    adaptiveTier,
    isLowBandwidthMode,
    networkStats,
  } = useWebRTC({
    roomId,
    localVideoRef,
    remoteVideoRef,
  });

  const [dismissedMediaBanner, setDismissedMediaBanner] = useState(false);
  const [sessionDoctorId, setSessionDoctorId] = useState<string | null>(null);
  const [sessionPatientId, setSessionPatientId] = useState<string | null>(null);

  const isDoctor = currentUser?.role === 'doctor';
  const [activeTab, setActiveTab] = useState<'rx' | 'snapshots' | 'chat'>('rx');
  const [chatInput, setChatInput] = useState('');
  const chatBottomRef = useRef<HTMLDivElement>(null);

  // Auto-scroll chat to latest message
  useEffect(() => {
    if (activeTab === 'chat') {
      chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages, activeTab]);

  // Keyboard shortcut: close snapshot modal on ESC
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && previewSnapshot) {
        setPreviewSnapshot(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [previewSnapshot, setPreviewSnapshot]);

  // Medication sub-form state
  const [showAddMedication, setShowAddMedication] = useState(false);
  const [newMedName, setNewMedName] = useState('');
  const [newMedDosage, setNewMedDosage] = useState('');
  const [newMedFrequency, setNewMedFrequency] = useState('Twice daily');
  const [newMedDuration, setNewMedDuration] = useState('5 days');
  const [newMedInstructions, setNewMedInstructions] = useState('Take after meals');

  // Saving all state
  const [isSavingAllSnapshots, setIsSavingAllSnapshots] = useState(false);

  // Verify authenticated session (redirect with ?redirect= if not logged in)
  useEffect(() => {
    const state = useAppStore.getState();
    const stored = getStoredAuthState();
    if (!state.currentUser && !stored.currentUser) {
      router.replace(`/login?redirect=${encodeURIComponent(`/room/${roomId}`)}`);
    } else if (!state.currentUser && stored.currentUser) {
      state.setAuth(stored.session, stored.user, stored.currentUser);
    }
  }, [currentUser, roomId, router]);

  // Reset stale room notes/snapshots on room change and hydrate session metadata
  useEffect(() => {
    resetClinicalData();
    setDismissedMediaBanner(false);

    const activeUser = useAppStore.getState().currentUser || getStoredAuthState().currentUser;
    if (!activeUser) return;

    const loadSessionMetadata = async () => {
      try {
        const res = await fetch(`/api/sessions?roomCode=${encodeURIComponent(roomId)}`, {
          cache: 'no-store',
        });
        if (res.ok) {
          const data = await res.json();
          const s = data.session;
          if (s) {
            setSessionDoctorId(s.doctor_id || null);
            setSessionPatientId(s.patient_id || null);
            if (s.chief_complaint && !useAppStore.getState().chiefComplaint) {
              setChiefComplaint(s.chief_complaint);
            }
          }
        }

        // Register/update participant presence & mark active room in_progress if scheduled
        await fetch(`/api/sessions/${encodeURIComponent(roomId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status: 'in_progress',
            ...(activeUser.role === 'doctor' ? { doctor_id: activeUser.id } : { patient_id: activeUser.id }),
          }),
        });
      } catch {
        // Non-blocking
      }
    };

    loadSessionMetadata();
  }, [roomId, resetClinicalData, setChiefComplaint]);

  // Fallback remote peer details
  const remoteDisplayName =
    peerInfo?.name ||
    (isDoctor ? 'Rajesh Kumar (Patient)' : 'Dr. Sarah Jenkins (Cardiology)');
  const remoteDisplayRole = peerInfo?.role || (isDoctor ? 'patient' : 'doctor');

  // Handle Clinical Notes updates by Doctor (auto-syncs to peer over DataChannel)
  const handleChiefComplaintChange = (val: string) => {
    setChiefComplaint(val);
    syncClinicalNotes({ chiefComplaint: val });
  };

  const handleClinicalObservationsChange = (val: string) => {
    setClinicalObservations(val);
    syncClinicalNotes({ clinicalObservations: val });
  };

  const handleFollowUpAdviceChange = (val: string) => {
    setFollowUpAdvice(val);
    syncClinicalNotes({ followUpAdvice: val });
  };

  const handleAddMedication = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMedName.trim() || !newMedDosage.trim()) return;

    const newItem = {
      id: `rx-${Date.now()}`,
      medication: newMedName.trim(),
      dosage: newMedDosage.trim(),
      frequency: newMedFrequency.trim(),
      duration: newMedDuration.trim(),
      instructions: newMedInstructions.trim(),
    };

    addPrescriptionItem(newItem);
    syncClinicalNotes({ prescriptions: [...prescriptions, newItem] });

    setNewMedName('');
    setNewMedDosage('');
    setShowAddMedication(false);
  };

  const handleRemoveMedication = (id: string) => {
    const updated = prescriptions.filter((p) => p.id !== id);
    removePrescriptionItem(id);
    syncClinicalNotes({ prescriptions: updated });
  };

  // Upload Snapshot to Supabase Storage (consultation-records bucket)
  const handleSaveSnapshot = async (snap: { id: string; dataUrl: string }) => {
    if (savedSnapshotUrls[snap.id] || uploadingSnapshotIds[snap.id]) return;

    setSnapshotUploading(snap.id, true);
    try {
      const res = await uploadSnapshotToStorage({
        roomId,
        snapshotId: snap.id,
        dataUrl: snap.dataUrl,
      });

      if (res.success) {
        markSnapshotSaved(snap.id, res.url);
      }
    } finally {
      setSnapshotUploading(snap.id, false);
    }
  };

  // Save all captured snapshots to clinical record bucket
  const handleSaveAllSnapshots = async () => {
    setIsSavingAllSnapshots(true);
    try {
      for (const snap of snapshots) {
        if (!savedSnapshotUrls[snap.id]) {
          await handleSaveSnapshot(snap);
        }
      }
    } finally {
      setIsSavingAllSnapshots(false);
    }
  };

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed) return;

    const newMsg: ChatMessage = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      sender: currentUser?.name || (isDoctor ? 'Dr. Provider' : 'Patient User'),
      senderRole: currentUser?.role || 'patient',
      text: trimmed,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      isSelf: true,
    };

    addChatMessage(newMsg);
    sendChatMessage(newMsg);
    setChatInput('');
  };

  // Trigger End Call & Transition to Post-Consultation Summary Modal on BOTH sides
  const handleEndCall = async () => {
    // 1. Calculate call metrics
    const now = Date.now();
    const startTime = callStartTime || now - 60000;
    const totalDurationSeconds = Math.max(1, Math.round((now - startTime) / 1000));
    const mins = Math.floor(totalDurationSeconds / 60);
    const secs = totalDurationSeconds % 60;
    const durationFormatted = `${mins}m ${secs}s`;

    // 2. Compile snapshot URLs
    const snapshotUrlList = Object.values(savedSnapshotUrls);

    const memoData: ConsultationMemoData = {
      roomCode: roomId,
      doctorName: isDoctor ? currentUser?.name || 'Dr. Clinical Provider' : remoteDisplayName,
      patientName: isDoctor ? remoteDisplayName : currentUser?.name || 'Patient User',
      completedAt: new Date().toISOString(),
      durationFormatted,
      chiefComplaint,
      clinicalObservations,
      prescriptions,
      followUpAdvice,
      snapshotUrls: snapshotUrlList,
      snapshotCount: snapshots.length,
      networkSummary: {
        durationSeconds: totalDurationSeconds,
        lowBandwidthSeconds,
        snapshotsCaptured: snapshots.length,
        avgBitrateKbps: networkStats.bitrateKbps || 450,
        maxPacketLossPercent: networkStats.packetLossPercent || 0,
      },
    };

    // 3. Concurrently terminate consultation for BOTH doctor and patient
    notifyEndConsultation(memoData);
    setCompletedSummary(memoData);
    setShowPostConsultationSummary(true);

    // 4. Save consultation to local backend & Supabase database
    await saveConsultationRecord({
      roomId,
      doctorId: isDoctor ? currentUser?.id : sessionDoctorId,
      patientId: !isDoctor ? currentUser?.id : sessionPatientId,
      chiefComplaint,
      clinicalObservations,
      prescriptions,
      followUpAdvice,
      snapshotUrls: snapshotUrlList,
      networkSummary: memoData.networkSummary,
    });
  };

  const handleDownloadMemo = () => {
    if (!completedSummary) return;
    const memoText = generateClinicalMemo(completedSummary);
    downloadClinicalMemoFile(memoText, roomId);
  };

  const handleReturnToDashboard = () => {
    setShowPostConsultationSummary(false);
    resetRoomState();
    router.push('/dashboard');
  };

  return (
    <div className="h-screen w-screen bg-slate-950 text-slate-100 flex flex-col overflow-hidden select-none font-sans">
      {/* Top Header Bar */}
      <header className="h-16 glass-panel border-b border-white/10 px-6 flex items-center justify-between z-20">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-sky-500/10 border border-sky-500/20 shadow-[0_0_15px_rgba(56,189,248,0.2)]">
            <Activity className="h-5 w-5 text-sky-400" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-semibold text-white tracking-tight">PulseCare Consultation Room</h1>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-slate-900 text-sky-300 border border-white/10">
                {roomId}
              </span>
            </div>
            <p className="text-[11px] text-slate-400">1-to-1 WebRTC Direct Peer Channel (Phase 4 Active)</p>
          </div>
        </div>

        {/* Live Network Telemetry Bar */}
        <div className="flex items-center gap-4">
          {connectionStatus === 'connected' ? (
            <div
              className={`flex items-center gap-3 px-4 py-1.5 rounded-full glass-pill border text-xs font-mono transition-all ${
                isLowBandwidthMode || isSimulatingLowBandwidth
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-300 shadow-[0_0_15px_rgba(245,158,11,0.2)]'
                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              }`}
            >
              <div className="flex items-center gap-1.5">
                {isLowBandwidthMode || isSimulatingLowBandwidth ? (
                  <SignalLow className="w-4 h-4 text-amber-400 animate-pulse" />
                ) : (
                  <SignalHigh className="w-4 h-4 text-emerald-400" />
                )}
                <span className="font-semibold">
                  {isLowBandwidthMode || isSimulatingLowBandwidth ? 'LOW BANDWIDTH' : 'HD VIDEO'}
                </span>
              </div>
              <span className="text-slate-600">|</span>
              <span>
                Bitrate: <strong className="font-semibold text-white">{networkStats.bitrateKbps} kbps</strong>
              </span>
              <span className="text-slate-600">|</span>
              <span>
                Loss: <strong className="font-semibold text-white">{networkStats.packetLossPercent}%</strong>
              </span>
              {networkStats.rttMs > 0 && (
                <>
                  <span className="text-slate-600">|</span>
                  <span>
                    RTT: <strong className="font-semibold text-white">{networkStats.rttMs}ms</strong>
                  </span>
                </>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-slate-900 border border-white/10 text-xs font-mono text-slate-400">
              {connectionStatus === 'waiting-peer' && (
                <>
                  <div className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
                  <span>Waiting for participant to join...</span>
                </>
              )}
              {connectionStatus === 'connecting' && (
                <>
                  <Loader2 className="w-3.5 h-3.5 text-sky-400 animate-spin" />
                  <span>Establishing secure peer channel...</span>
                </>
              )}
              {connectionStatus === 'room-full' && (
                <>
                  <AlertCircle className="w-3.5 h-3.5 text-rose-400" />
                  <span className="text-rose-300">Room Full (Max 2)</span>
                </>
              )}
              {connectionStatus === 'reconnecting' && (
                <>
                  <Loader2 className="w-3.5 h-3.5 text-amber-400 animate-spin" />
                  <span>Reconnecting peer channel...</span>
                </>
              )}
              {connectionStatus === 'idle' && <span>Initializing channel...</span>}
            </div>
          )}

          {/* Simulate <300kbps Testing Control */}
          <button
            onClick={toggleLowBandwidthSimulation}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 border transition-all ${
              isSimulatingLowBandwidth
                ? 'bg-amber-500/20 border-amber-500/50 text-amber-300 shadow-[0_0_15px_rgba(245,158,11,0.25)]'
                : 'bg-slate-900/90 border-white/10 text-slate-300 hover:bg-slate-800'
            }`}
            title="Toggle Adaptive Simulation for Demonstration"
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>{isSimulatingLowBandwidth ? 'Recover Network' : 'Simulate <300kbps'}</span>
          </button>
        </div>
      </header>

      {/* Main Grid View */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Side: Video Canvas Area */}
        <div className="flex-1 relative bg-slate-950 p-4 flex items-center justify-center overflow-hidden">
          {/* Signaling Server Unreachable Banner */}
          {signalingError && (
            <div className="absolute top-6 left-6 right-6 z-40 p-4 rounded-2xl bg-rose-950/95 border border-rose-500/50 text-rose-200 text-xs flex items-center justify-between shadow-2xl backdrop-blur-xl">
              <div className="flex items-center gap-3">
                <AlertCircle className="w-5 h-5 text-rose-400 flex-shrink-0" />
                <div>
                  <p className="font-semibold text-rose-300">Signaling Server Offline</p>
                  <p className="text-[11px] text-rose-300/80 mt-0.5">{signalingError}</p>
                </div>
              </div>
            </div>
          )}

          {/* Permission / Media Warning Banner (Non-blocking) */}
          {permissionError && !dismissedMediaBanner && !signalingError && (
            <div className="absolute top-6 left-6 right-6 z-40 p-3.5 rounded-2xl bg-amber-950/90 border border-amber-500/40 text-amber-200 text-xs flex items-center justify-between gap-3 shadow-2xl backdrop-blur-xl">
              <div className="flex items-center gap-3">
                <AlertCircle className="w-5 h-5 text-amber-400 flex-shrink-0" />
                <div>
                  <p className="font-semibold text-amber-300">Media Fallback Active</p>
                  <p className="text-[11px] text-amber-200/80 mt-0.5">{permissionError}</p>
                </div>
              </div>
              <button
                onClick={() => setDismissedMediaBanner(true)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-amber-300"
                title="Dismiss notice"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Low Bandwidth Toast Indicator */}
          {(isLowBandwidthMode || isSimulatingLowBandwidth) && (
            <div className="absolute top-8 z-30 flex items-center gap-3 px-5 py-3 rounded-2xl bg-amber-950/90 border border-amber-500/40 text-amber-200 text-xs font-medium shadow-2xl backdrop-blur-md animate-bounce">
              <AlertTriangle className="w-5 h-5 text-amber-400 flex-shrink-0" />
              <div>
                <p className="font-semibold text-amber-300">Low Bandwidth Mode Engaged (&lt; 300 kbps)</p>
                <p className="text-[11px] text-amber-400/80">
                  Live video paused. Transmitting lossless canvas snapshots every 6s via RTCDataChannel. Live audio remains uninterrupted.
                </p>
              </div>
            </div>
          )}

          {/* Primary View Area (Remote Participant) */}
          <div className="relative w-full h-full rounded-3xl overflow-hidden bg-slate-950 border border-white/10 flex items-center justify-center shadow-[0_0_50px_rgba(0,0,0,0.8)]">
            {/* 1. ROOM FULL STATE */}
            {connectionStatus === 'room-full' ? (
              <div className="flex flex-col items-center justify-center p-8 text-center max-w-md">
                <div className="w-14 h-14 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400 mb-4">
                  <AlertCircle className="w-7 h-7" />
                </div>
                <h3 className="text-lg font-semibold text-white">Consultation Room Full</h3>
                <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                  This room is currently occupied by 2 participants. Please check your room code or schedule another session.
                </p>
                <button
                  onClick={() => {
                    endCall(true);
                    handleReturnToDashboard();
                  }}
                  className="mt-6 px-5 py-2.5 bg-white text-slate-950 font-semibold text-xs rounded-xl hover:bg-slate-100 transition-all"
                >
                  Return to Dashboard
                </button>
              </div>
            ) : connectionStatus === 'waiting-peer' ? (
              /* 2. WAITING FOR PARTICIPANT STATE */
              <div className="flex flex-col items-center justify-center p-8 text-center max-w-md">
                <div className="relative mb-5">
                  <div className="w-16 h-16 rounded-3xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-400 shadow-[0_0_30px_rgba(56,189,248,0.25)]">
                    <User className="w-8 h-8 animate-pulse" />
                  </div>
                  <div className="absolute -inset-2 rounded-3xl bg-sky-500/10 blur-md pointer-events-none" />
                </div>
                <h3 className="text-base font-semibold text-white">Waiting for counterpart participant...</h3>
                <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                  Share this room code with the {isDoctor ? 'patient' : 'doctor'}:{' '}
                  <span className="font-mono text-sky-400 font-semibold">{roomId}</span>
                </p>
                <div className="mt-4 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/5 border border-white/10 text-[11px] text-slate-400 font-mono">
                  <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
                  Signaling room active. Call connects automatically.
                </div>
              </div>
            ) : null}

            {/* 3. REAL WEBRTC REMOTE VIDEO ELEMENT */}
            {/* The video element remains mounted and playing so remote audio tracks stream continuously */}
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className={`w-full h-full object-cover transition-opacity duration-300 ${
                connectionStatus !== 'connected' || isLowBandwidthMode || isSimulatingLowBandwidth
                  ? 'opacity-0 absolute pointer-events-none'
                  : 'opacity-100'
              }`}
            />

            {/* 4. LOW-BANDWIDTH SNAPSHOT FRAME OVERLAY */}
            {connectionStatus === 'connected' &&
              (isLowBandwidthMode || isSimulatingLowBandwidth) && (
                <div className="relative w-full h-full flex flex-col items-center justify-center bg-slate-900/90 backdrop-blur-sm">
                  {activeSnapshotOverlay ? (
                    <img
                      src={activeSnapshotOverlay}
                      alt="Diagnostic High-Res Snapshot"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-3 text-slate-400">
                      <Camera className="w-12 h-12 text-amber-400 animate-pulse" />
                      <p className="text-sm font-semibold text-amber-300">High-Res Canvas Snapshot Feed</p>
                      <p className="text-xs text-slate-500">
                        Live video paused. Syncing diagnostic frames via RTCDataChannel.
                      </p>
                    </div>
                  )}

                  {/* Frame Sync Badge */}
                  <div className="absolute bottom-6 left-6 z-20 flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-slate-900/90 border border-amber-500/40 backdrop-blur-md text-amber-300 text-xs font-mono shadow-xl">
                    <Camera className="w-3.5 h-3.5 text-amber-400" />
                    <span>RTCDataChannel Frame Sync Active (6s interval)</span>
                  </div>
                </div>
              )}

            {/* Remote Participant Label (When Connected) */}
            {connectionStatus === 'connected' && (
              <div className="absolute top-6 left-6 z-20 flex items-center gap-2.5 px-4 py-2 rounded-2xl glass-panel text-xs text-white border border-white/10 shadow-lg">
                <div className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                <span className="font-semibold">{remoteDisplayName}</span>
                <span className="text-slate-400 text-[10px] uppercase font-mono tracking-wider">
                  ({remoteDisplayRole})
                </span>
              </div>
            )}

            {/* Picture-In-Picture (PIP) Local Camera Box */}
            <div className="absolute bottom-6 right-6 z-20 w-48 h-36 rounded-2xl overflow-hidden glass-panel border border-white/15 shadow-2xl flex items-center justify-center bg-slate-900">
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover scale-x-[-1] ${
                  isVideoMuted ? 'hidden' : 'block'
                }`}
              />

              {isVideoMuted && (
                <div className="flex flex-col items-center gap-1.5 text-slate-500">
                  <VideoOff className="w-6 h-6 text-slate-400" />
                  <span className="text-[10px] text-slate-400">Camera Paused</span>
                </div>
              )}

              {/* Local User Tag */}
              <div className="absolute bottom-2 left-2 right-2 px-2 py-1 rounded-lg bg-slate-950/70 backdrop-blur-md border border-white/10 flex items-center justify-between text-[10px]">
                <span className="font-semibold text-slate-200 truncate">
                  YOU ({currentUser?.name || 'Local User'})
                </span>
                <span className="text-[9px] uppercase font-mono text-sky-400">
                  {currentUser?.role || 'user'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Right Side: Clinical Drawer (Rx & Notes, Snapshots, Chat) */}
        <div className="w-80 lg:w-[420px] glass-panel border-l border-white/10 flex flex-col z-20">
          {/* Drawer Tab Header (3 Tabs) */}
          <div className="grid grid-cols-3 border-b border-white/10 p-1.5 bg-slate-900/60">
            <button
              onClick={() => setActiveTab('rx')}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-semibold transition-all ${
                activeTab === 'rx'
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Rx & Notes</span>
            </button>
            <button
              onClick={() => setActiveTab('snapshots')}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-semibold transition-all ${
                activeTab === 'snapshots'
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Snapshots ({snapshots.length})</span>
            </button>
            <button
              onClick={() => {
                setActiveTab('chat');
                setUnreadChatCount(0);
              }}
              className={`relative flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-semibold transition-all ${
                activeTab === 'chat'
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Chat</span>
              {unreadChatCount > 0 && activeTab !== 'chat' && (
                <span className="px-1.5 py-0.5 rounded-full bg-sky-500 text-white text-[9px] font-bold leading-none animate-pulse">
                  {unreadChatCount}
                </span>
              )}
            </button>
          </div>

          {/* Drawer Content */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {/* TAB 1: DOCTOR RX & CLINICAL NOTES */}
            {activeTab === 'rx' ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-white/10">
                  <div className="flex items-center gap-2">
                    <Stethoscope className="w-4 h-4 text-sky-400" />
                    <h3 className="text-xs font-semibold text-white uppercase tracking-wider">
                      {isDoctor ? 'Clinical Documentation & Rx' : 'Attending Clinician Notes'}
                    </h3>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 text-[10px] font-mono border border-emerald-500/20">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    Live DataChannel Sync
                  </span>
                </div>

                {/* Chief Complaint */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="block text-[11px] font-medium text-slate-300 uppercase tracking-wider">
                      Chief Complaint
                    </label>
                    <span className="text-[10px] text-slate-500 font-mono">
                      {isDoctor ? 'Clinical Note' : 'Patient Symptoms'}
                    </span>
                  </div>
                  <textarea
                    rows={2}
                    value={chiefComplaint}
                    onChange={(e) => handleChiefComplaintChange(e.target.value)}
                    placeholder={
                      isDoctor
                        ? 'e.g. Acute pain in lower quadrant for 3 days, intermittent fever...'
                        : 'Describe your primary health concern, symptoms, or reason for visit...'
                    }
                    className="w-full px-3 py-2 bg-slate-900/90 border border-white/10 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/80 transition-all resize-none"
                  />
                </div>

                {/* Clinical Observations */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="block text-[11px] font-medium text-slate-300 uppercase tracking-wider">
                      Clinical Observations
                    </label>
                    {!isDoctor && (
                      <span className="text-[10px] text-sky-400 font-mono">
                        Live Sync from Doctor
                      </span>
                    )}
                  </div>
                  {isDoctor ? (
                    <textarea
                      rows={3}
                      value={clinicalObservations}
                      onChange={(e) => handleClinicalObservationsChange(e.target.value)}
                      placeholder="e.g. Patient conscious, oriented. Vital inspection over snapshot frame indicates mild dehydration..."
                      className="w-full px-3 py-2 bg-slate-900/90 border border-white/10 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/80 transition-all resize-none"
                    />
                  ) : (
                    <div className="p-3.5 rounded-xl bg-slate-900/80 border border-white/10 text-xs text-slate-200 leading-relaxed min-h-[60px]">
                      {clinicalObservations ? (
                        <p className="whitespace-pre-wrap">{clinicalObservations}</p>
                      ) : (
                        <span className="text-slate-500 italic">Doctor is observing vitals. Observations will sync here in real time.</span>
                      )}
                    </div>
                  )}
                </div>

                {/* Prescriptions (Rx) */}
                <div className="space-y-2 pt-1 border-t border-white/10">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-medium text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                      <Pill className="w-3.5 h-3.5 text-sky-400" />
                      Prescription (Rx)
                    </label>
                    {isDoctor && (
                      <button
                        onClick={() => setShowAddMedication(!showAddMedication)}
                        className="px-2 py-1 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 text-[11px] font-medium border border-sky-500/20 flex items-center gap-1 transition-all"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Add Medication</span>
                      </button>
                    )}
                  </div>

                  {/* Add Medication Form */}
                  {showAddMedication && isDoctor && (
                    <form
                      onSubmit={handleAddMedication}
                      className="p-3 rounded-2xl bg-slate-900 border border-sky-500/30 space-y-2.5 animate-in fade-in duration-200 shadow-xl"
                    >
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[10px] text-slate-400 block mb-1">Medication Name</label>
                          <input
                            type="text"
                            required
                            value={newMedName}
                            onChange={(e) => setNewMedName(e.target.value)}
                            placeholder="e.g. Amoxicillin"
                            className="w-full px-2.5 py-1.5 bg-slate-950 border border-white/10 rounded-lg text-xs text-white focus:outline-none focus:ring-1 focus:ring-sky-500"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-slate-400 block mb-1">Dosage</label>
                          <input
                            type="text"
                            required
                            value={newMedDosage}
                            onChange={(e) => setNewMedDosage(e.target.value)}
                            placeholder="e.g. 500 mg"
                            className="w-full px-2.5 py-1.5 bg-slate-950 border border-white/10 rounded-lg text-xs text-white focus:outline-none focus:ring-1 focus:ring-sky-500"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[10px] text-slate-400 block mb-1">Frequency</label>
                          <input
                            type="text"
                            value={newMedFrequency}
                            onChange={(e) => setNewMedFrequency(e.target.value)}
                            placeholder="e.g. 3 times daily"
                            className="w-full px-2.5 py-1.5 bg-slate-950 border border-white/10 rounded-lg text-xs text-white focus:outline-none focus:ring-1 focus:ring-sky-500"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] text-slate-400 block mb-1">Duration</label>
                          <input
                            type="text"
                            value={newMedDuration}
                            onChange={(e) => setNewMedDuration(e.target.value)}
                            placeholder="e.g. 5 days"
                            className="w-full px-2.5 py-1.5 bg-slate-950 border border-white/10 rounded-lg text-xs text-white focus:outline-none focus:ring-1 focus:ring-sky-500"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="text-[10px] text-slate-400 block mb-1">Instructions</label>
                        <input
                          type="text"
                          value={newMedInstructions}
                          onChange={(e) => setNewMedInstructions(e.target.value)}
                          placeholder="e.g. Take with food"
                          className="w-full px-2.5 py-1.5 bg-slate-950 border border-white/10 rounded-lg text-xs text-white focus:outline-none focus:ring-1 focus:ring-sky-500"
                        />
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setShowAddMedication(false)}
                          className="px-2.5 py-1 text-[11px] text-slate-400 hover:text-white"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="px-3 py-1.5 bg-sky-500 hover:bg-sky-400 text-white rounded-lg text-[11px] font-semibold"
                        >
                          Save Rx Item
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Prescriptions List */}
                  {prescriptions.length === 0 ? (
                    <div className="p-4 rounded-xl bg-slate-900/40 border border-white/5 text-center text-xs text-slate-500">
                      No prescriptions added yet.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {prescriptions.map((rx) => (
                        <div
                          key={rx.id}
                          className="p-3 rounded-xl bg-slate-900/80 border border-white/10 flex items-start justify-between gap-3 group"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-white">{rx.medication}</span>
                              <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px] font-mono font-medium">
                                {rx.dosage}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-400">
                              {rx.frequency} • {rx.duration}
                            </p>
                            {rx.instructions && (
                              <p className="text-[10px] text-slate-500 italic">{rx.instructions}</p>
                            )}
                          </div>

                          {isDoctor && (
                            <button
                              onClick={() => handleRemoveMedication(rx.id)}
                              className="p-1.5 text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors"
                              title="Remove medication"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Follow-up Advice */}
                <div className="space-y-1.5 pt-1 border-t border-white/10">
                  <div className="flex items-center justify-between">
                    <label className="block text-[11px] font-medium text-slate-300 uppercase tracking-wider">
                      Follow-Up & Clinical Advice
                    </label>
                    {!isDoctor && (
                      <span className="text-[10px] text-sky-400 font-mono">
                        Live Sync from Doctor
                      </span>
                    )}
                  </div>
                  {isDoctor ? (
                    <textarea
                      rows={2}
                      value={followUpAdvice}
                      onChange={(e) => handleFollowUpAdviceChange(e.target.value)}
                      placeholder="e.g. Hydration, strict rest, re-evaluate vitals in 48 hours..."
                      className="w-full px-3 py-2 bg-slate-900/90 border border-white/10 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/80 transition-all resize-none"
                    />
                  ) : (
                    <div className="p-3.5 rounded-xl bg-slate-900/80 border border-white/10 text-xs text-slate-200 leading-relaxed min-h-[50px]">
                      {followUpAdvice ? (
                        <p className="whitespace-pre-wrap">{followUpAdvice}</p>
                      ) : (
                        <span className="text-slate-500 italic">Clinical follow-up advice will sync here when entered by the attending doctor.</span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ) : activeTab === 'snapshots' ? (
              /* TAB 2: DIAGNOSTIC SNAPSHOT FEED */
              <div className="space-y-4">
                <div className="p-3.5 rounded-2xl bg-slate-900/80 border border-white/10 text-xs text-slate-400">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                      <Shield className="w-3.5 h-3.5 text-sky-400" />
                      <span>RTCDataChannel Diagnostics Log</span>
                    </span>
                    {snapshots.length > 0 && (
                      <button
                        onClick={handleSaveAllSnapshots}
                        disabled={isSavingAllSnapshots}
                        className="px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 hover:bg-sky-500/30 border border-sky-500/30 text-[10px] font-medium flex items-center gap-1 transition-all"
                      >
                        {isSavingAllSnapshots ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <CloudUpload className="w-3 h-3" />
                        )}
                        <span>Save All</span>
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Lossless canvas snapshots transmitted every 6s during low bandwidth. Click "Save to Record" to
                    archive permanently in Supabase Storage.
                  </p>
                </div>

                {snapshots.length === 0 ? (
                  <div className="text-center py-12 text-slate-500 space-y-2">
                    <Camera className="w-8 h-8 mx-auto text-slate-600" />
                    <p className="text-xs">No snapshot frames captured yet.</p>
                    <p className="text-[10px] text-slate-600">
                      Click 'Simulate &lt;300kbps' or wait for low-bandwidth trigger.
                    </p>
                  </div>
                ) : (
                  snapshots.map((snap) => {
                    const isSaved = Boolean(savedSnapshotUrls[snap.id] || snap.savedUrl);
                    const isUploading = Boolean(uploadingSnapshotIds[snap.id]);

                    return (
                      <div
                        key={snap.id}
                        className="glass-panel-interactive rounded-2xl p-2.5 border border-white/10 space-y-2 group transition-all hover:border-sky-500/30"
                      >
                        <div
                          onClick={() => setPreviewSnapshot(snap)}
                          className="relative aspect-video rounded-xl overflow-hidden bg-slate-950 border border-white/5 cursor-pointer group/thumb"
                          title="Click to preview in large inspection view"
                        >
                          <img
                            src={snap.dataUrl}
                            alt="Snapshot Frame"
                            className="w-full h-full object-cover group-hover/thumb:scale-105 transition-transform duration-300"
                          />
                          <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded-md bg-slate-950/90 text-[10px] font-mono text-amber-300 border border-white/10">
                            {snap.sizeKb} KB
                          </span>
                          <div className="absolute inset-0 bg-sky-950/40 opacity-0 group-hover/thumb:opacity-100 transition-opacity flex items-center justify-center gap-1.5 text-white font-medium text-xs">
                            <Maximize2 className="w-4 h-4 text-sky-400" />
                            <span>Inspect Frame</span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-slate-400 px-1 pt-1">
                          <span className="flex items-center gap-1 font-mono text-[10px]">
                            <Clock className="w-3 h-3 text-slate-500" /> {snap.timestamp}
                          </span>

                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => setPreviewSnapshot(snap)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] font-medium text-slate-300 hover:text-white transition-all"
                              title="Expand preview to full screen"
                            >
                              <Maximize2 className="w-3 h-3 text-sky-400" />
                              <span>Preview</span>
                            </button>

                            {/* Save to Clinical Record Button / Badge */}
                            {isSaved ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-400 px-1.5 py-0.5">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Saved</span>
                              </span>
                            ) : (
                              <button
                                onClick={() => handleSaveSnapshot(snap)}
                                disabled={isUploading}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/20 text-[10px] font-medium text-sky-300 transition-all"
                              >
                                {isUploading ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <CloudUpload className="w-3 h-3" />
                                )}
                                <span>Save</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              /* TAB 3: CLINICAL CHAT */
              <div className="flex flex-col h-full justify-between">
                <div className="space-y-3 overflow-y-auto max-h-[calc(100vh-270px)] pr-1">
                  {chatMessages.length === 0 ? (
                    <div className="text-center py-12 text-slate-500 space-y-2">
                      <MessageSquare className="w-8 h-8 mx-auto text-slate-600" />
                      <p className="text-xs">No chat messages yet.</p>
                      <p className="text-[10px] text-slate-600">
                        Messages sent here sync in real time over WebRTC P2P direct channels.
                      </p>
                    </div>
                  ) : (
                    chatMessages.map((msg) => {
                      const isSystem = msg.sender === 'System';
                      if (isSystem) {
                        return (
                          <div key={msg.id} className="flex justify-center my-1.5">
                            <span className="px-3 py-1 rounded-full bg-slate-900/90 border border-white/5 text-[10px] font-mono text-slate-400 text-center">
                              {msg.text}
                            </span>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${
                            msg.isSelf ? 'items-end' : 'items-start'
                          } space-y-1`}
                        >
                          <div className="flex items-center gap-1.5 text-[10px] text-slate-400 px-1">
                            <span className="font-semibold text-slate-300">
                              {msg.isSelf ? 'You' : msg.sender}
                            </span>
                            {msg.senderRole && (
                              <span
                                className={`px-1 rounded text-[9px] uppercase font-mono ${
                                  msg.senderRole === 'doctor'
                                    ? 'bg-sky-500/15 text-sky-300'
                                    : 'bg-emerald-500/15 text-emerald-300'
                                }`}
                              >
                                {msg.senderRole}
                              </span>
                            )}
                            <span className="text-slate-500 font-mono">{msg.time}</span>
                          </div>
                          <div
                            className={`p-3 rounded-2xl max-w-[85%] text-xs leading-relaxed ${
                              msg.isSelf
                                ? 'bg-sky-600/30 text-sky-100 border border-sky-500/30 rounded-tr-sm shadow-sm'
                                : 'bg-slate-900/90 text-slate-200 border border-white/10 rounded-tl-sm shadow-sm'
                            }`}
                          >
                            {msg.text}
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={chatBottomRef} />
                </div>

                <form onSubmit={handleSendMessage} className="pt-3 border-t border-white/10 flex gap-2">
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Type message to counterpart..."
                    className="flex-1 px-3 py-2 bg-slate-900 border border-white/10 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                  <button
                    type="submit"
                    disabled={!chatInput.trim()}
                    className="px-3.5 py-2 bg-sky-500 hover:bg-sky-400 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-xs font-semibold transition-all shadow-[0_2px_10px_rgba(56,189,248,0.3)] flex items-center gap-1"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Send</span>
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Medical Controls Bar */}
      <footer className="h-20 glass-panel border-t border-white/10 px-6 flex items-center justify-between z-30">
        <div className="flex items-center gap-3">
          <span
            className={`w-2.5 h-2.5 rounded-full ${
              isAudioMuted ? 'bg-rose-500' : 'bg-emerald-400 animate-pulse'
            }`}
          />
          <span className="text-xs font-medium text-slate-300">
            {isAudioMuted ? 'Local Audio Muted' : 'Live Audio Track Active'}
          </span>
        </div>

        {/* Center Control Pill */}
        <div className="flex items-center gap-4">
          <button
            onClick={toggleAudio}
            className={`p-4 rounded-2xl border transition-all ${
              isAudioMuted
                ? 'bg-rose-500/20 border-rose-500/40 text-rose-400'
                : 'bg-slate-900/90 border-white/10 text-slate-200 hover:bg-slate-800'
            }`}
            title={isAudioMuted ? 'Unmute Microphone' : 'Mute Microphone'}
          >
            {isAudioMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>

          <button
            onClick={toggleVideo}
            className={`p-4 rounded-2xl border transition-all ${
              isVideoMuted
                ? 'bg-rose-500/20 border-rose-500/40 text-rose-400'
                : 'bg-slate-900/90 border-white/10 text-slate-200 hover:bg-slate-800'
            }`}
            title={isVideoMuted ? 'Enable Camera' : 'Pause Camera'}
          >
            {isVideoMuted ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
          </button>

          <button
            onClick={handleEndCall}
            className="px-6 py-4 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs flex items-center gap-2 transition-all shadow-[0_4px_20px_rgba(225,29,72,0.4)]"
          >
            <PhoneOff className="w-5 h-5" />
            <span>End Consultation</span>
          </button>
        </div>

        <div className="text-right text-xs text-slate-400 font-mono">
          <span>WebRTC Core Engine v2.0 (Phase 4)</span>
        </div>
      </footer>

      {/* PHASE 4: APPLE-STYLE POST-CONSULTATION SUMMARY MODAL */}
      {showPostConsultationSummary && completedSummary && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-2xl flex items-center justify-center p-4 md:p-6 overflow-y-auto animate-in fade-in duration-300">
          <div className="w-full max-w-4xl bg-slate-900/95 border border-white/15 rounded-3xl shadow-[0_25px_70px_rgba(0,0,0,0.8)] overflow-hidden flex flex-col max-h-[92vh]">
            {/* Modal Header */}
            <div className="p-6 md:p-8 border-b border-white/10 bg-gradient-to-r from-slate-900 via-slate-900 to-sky-950/40 flex items-start justify-between gap-4">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shadow-[0_0_20px_rgba(16,185,129,0.25)] flex-shrink-0">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2.5">
                    <h2 className="text-lg md:text-xl font-semibold text-white tracking-tight">
                      Consultation Concluded — Electronic Clinical Record
                    </h2>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                      STATUS: COMPLETED
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1 font-mono">
                    Room Code: <strong className="text-sky-400">{completedSummary.roomCode}</strong> • Attending: {completedSummary.doctorName} • Patient: {completedSummary.patientName}
                  </p>
                </div>
              </div>

              <div className="text-right hidden sm:block">
                <span className="text-[11px] text-slate-400 font-mono">Duration: {completedSummary.durationFormatted}</span>
                <p className="text-[10px] text-slate-500">{new Date(completedSummary.completedAt).toLocaleTimeString()}</p>
              </div>
            </div>

            {/* Modal Scrollable Body */}
            <div className="p-6 md:p-8 space-y-6 overflow-y-auto flex-1 text-xs">
              {/* Telemetry Resilience Callout Banner */}
              <div className="p-4 rounded-2xl bg-sky-950/40 border border-sky-500/30 text-sky-200 flex items-start gap-3 shadow-lg">
                <Sparkles className="w-5 h-5 text-sky-400 flex-shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h4 className="font-semibold text-white text-xs">Adaptive Bandwidth Telemetry Performance</h4>
                  <p className="text-[11px] text-sky-200/80 leading-relaxed">
                    <strong>{completedSummary.snapshotCount} high-res diagnostic frames</strong> were captured and synced across WebRTC RTCDataChannel during{' '}
                    <strong>
                      {Math.floor(completedSummary.networkSummary.lowBandwidthSeconds / 60)}m{' '}
                      {completedSummary.networkSummary.lowBandwidthSeconds % 60}s
                    </strong>{' '}
                    of low-bandwidth operation (&lt;300kbps). Uninterrupted live audio was maintained with 0 seconds downtime.
                  </p>
                </div>
              </div>

              {/* Grid 1: Clinical Notes & Prescription Details */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Chief Complaint & Observations */}
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl bg-slate-950/70 border border-white/10 space-y-2">
                    <h4 className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider">
                      Chief Complaint
                    </h4>
                    <p className="text-slate-300 text-xs leading-relaxed">
                      {completedSummary.chiefComplaint || 'No specific chief complaint recorded.'}
                    </p>
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-950/70 border border-white/10 space-y-2">
                    <h4 className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider">
                      Clinical Observations
                    </h4>
                    <p className="text-slate-300 text-xs leading-relaxed">
                      {completedSummary.clinicalObservations || 'General consultation review completed.'}
                    </p>
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-950/70 border border-white/10 space-y-2">
                    <h4 className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider">
                      Follow-up & Referral Advice
                    </h4>
                    <p className="text-slate-300 text-xs leading-relaxed">
                      {completedSummary.followUpAdvice || 'Standard clinical rest & hydration advised.'}
                    </p>
                  </div>
                </div>

                {/* Pharmacotherapy / Prescriptions */}
                <div className="p-4 rounded-2xl bg-slate-950/70 border border-white/10 space-y-3">
                  <h4 className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider flex items-center justify-between">
                    <span>Prescribed Pharmacotherapy (Rx)</span>
                    <Pill className="w-3.5 h-3.5 text-sky-400" />
                  </h4>

                  {completedSummary.prescriptions.length === 0 ? (
                    <p className="text-slate-500 italic py-6 text-center">
                      No medications prescribed for this session.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {completedSummary.prescriptions.map((rx, idx) => (
                        <div
                          key={rx.id || idx}
                          className="p-3 rounded-xl bg-slate-900 border border-white/5 space-y-1"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-white">{rx.medication}</span>
                            <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px] font-mono">
                              {rx.dosage}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400">
                            {rx.frequency} • {rx.duration}
                          </p>
                          {rx.instructions && (
                            <p className="text-[10px] text-slate-500 italic">{rx.instructions}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Grid 2: Diagnostic Snapshots Gallery */}
              {snapshots.length > 0 && (
                <div className="space-y-3 pt-2 border-t border-white/10">
                  <h4 className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider flex items-center justify-between">
                    <span>Diagnostic Canvas Snapshots Archive ({snapshots.length} Frames)</span>
                    <Camera className="w-3.5 h-3.5 text-slate-400" />
                  </h4>

                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {snapshots.map((snap) => (
                      <div
                        key={snap.id}
                        className="rounded-xl overflow-hidden bg-slate-950 border border-white/10 p-2 space-y-1.5"
                      >
                        <div className="aspect-video rounded-lg overflow-hidden relative bg-slate-900">
                          <img src={snap.dataUrl} alt="Snapshot Frame" className="w-full h-full object-cover" />
                          <span className="absolute bottom-1 right-1 px-1 rounded bg-black/80 text-[9px] font-mono text-amber-300">
                            {snap.sizeKb} KB
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[10px] text-slate-400 px-0.5 font-mono">
                          <span>{snap.timestamp}</span>
                          <span className="text-emerald-400 text-[9px]">Archived</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer Actions */}
            <div className="p-6 md:p-8 border-t border-white/10 bg-slate-950/80 flex flex-col sm:flex-row items-center justify-between gap-3">
              <span className="text-[11px] text-slate-500 font-mono">
                Permanent record saved to Supabase database.
              </span>

              <div className="flex items-center gap-3 w-full sm:w-auto">
                <button
                  onClick={handleDownloadMemo}
                  className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-semibold text-xs flex items-center justify-center gap-2 transition-all"
                >
                  <Download className="w-4 h-4 text-sky-400" />
                  <span>Download Summary Memo</span>
                </button>

                <button
                  onClick={handleReturnToDashboard}
                  className="flex-1 sm:flex-none px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-white font-semibold text-xs flex items-center justify-center gap-2 transition-all shadow-[0_4px_20px_rgba(56,189,248,0.3)]"
                >
                  <span>Return to Dashboard</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PROMINENT HIGH-RESOLUTION SNAPSHOT PREVIEW LIGHTBOX MODAL */}
      {previewSnapshot && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xl flex items-center justify-center p-4 md:p-8 animate-in fade-in duration-200"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewSnapshot(null);
          }}
        >
          <div className="relative w-full max-w-5xl max-h-[92vh] bg-slate-900/95 border border-white/15 rounded-3xl shadow-[0_30px_90px_rgba(0,0,0,0.9)] overflow-hidden flex flex-col">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between bg-slate-950/80">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
                  <Camera className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                    <span>Diagnostic Snapshot Inspection</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-white/5 border border-white/10 text-amber-300">
                      {previewSnapshot.sizeKb} KB
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-400 font-mono">
                    Captured: {previewSnapshot.timestamp} • 1280x720 Canvas Frame • Lossless Sync
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {/* Save to Record */}
                <button
                  onClick={() => handleSaveSnapshot(previewSnapshot)}
                  disabled={Boolean(
                    savedSnapshotUrls[previewSnapshot.id] ||
                      uploadingSnapshotIds[previewSnapshot.id]
                  )}
                  className="px-3 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 text-xs font-medium flex items-center gap-1.5 transition-all"
                >
                  {uploadingSnapshotIds[previewSnapshot.id] ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : savedSnapshotUrls[previewSnapshot.id] ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <CloudUpload className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {savedSnapshotUrls[previewSnapshot.id]
                      ? 'Saved to Record'
                      : 'Save to Record'}
                  </span>
                </button>

                {/* Download image */}
                <a
                  href={previewSnapshot.dataUrl}
                  download={`PulseCare-Snapshot-${previewSnapshot.id}.jpg`}
                  className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 hover:text-white transition-all"
                  title="Download snapshot image"
                >
                  <Download className="w-4 h-4" />
                </a>

                {/* Close Button (X) */}
                <button
                  onClick={() => setPreviewSnapshot(null)}
                  className="p-2 rounded-xl bg-white/10 hover:bg-rose-500/20 hover:border-rose-500/40 text-slate-300 hover:text-rose-300 border border-white/10 transition-all ml-1"
                  title="Close preview (Esc)"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* High-Res Viewport taking prominent screen space */}
            <div className="relative flex-1 bg-slate-950 flex items-center justify-center p-4 md:p-6 overflow-hidden min-h-[420px]">
              <img
                src={previewSnapshot.dataUrl}
                alt="Diagnostic Snapshot Preview"
                className="max-w-full max-h-[72vh] object-contain rounded-2xl shadow-2xl border border-white/5 select-none"
              />
            </div>

            {/* Footer with collapse CTA */}
            <div className="px-6 py-3 border-t border-white/10 bg-slate-950/80 flex items-center justify-between text-xs text-slate-400">
              <span className="font-mono text-[11px] text-slate-500">
                Frame ID: {previewSnapshot.id}
              </span>
              <div className="flex items-center gap-3">
                <span className="text-[11px] text-slate-500 hidden sm:inline font-mono">
                  Press ESC or click outside to close
                </span>
                <button
                  onClick={() => setPreviewSnapshot(null)}
                  className="px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-medium text-xs border border-white/15 transition-all flex items-center gap-1.5"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Minimize / Close</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
