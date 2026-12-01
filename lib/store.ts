import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { User, Session } from '@supabase/supabase-js';
import type { ConnectionStatus, AdaptiveTier, ChatMessage } from '@/types/webrtc';
import type { PrescriptionItem } from '@/lib/supabase';
import type { ConsultationMemoData } from '@/lib/storage';

export type UserRole = 'doctor' | 'patient';

export interface UserProfile {
  id: string;
  email?: string;
  phone?: string;
  name: string;
  role: UserRole;
  avatarUrl?: string;
}

export interface SnapshotFrame {
  id: string;
  dataUrl: string;
  timestamp: string;
  sizeKb: number;
  savedUrl?: string;
}

export interface NetworkStats {
  bitrateKbps: number;
  packetLossPercent: number;
  rttMs: number;
  fps: number;
}

interface AuthSlice {
  user: User | null;
  session: Session | null;
  profile: UserProfile | null;
  currentUser: UserProfile | null;
  isLoadingAuth: boolean;
  setAuth: (session: Session | null, user: User | null, profile?: UserProfile | null) => void;
  setProfile: (profile: UserProfile | null) => void;
  setCurrentUser: (user: UserProfile | null) => void;
  setIsLoadingAuth: (loading: boolean) => void;
  signOut: () => void;
}

interface RoomSlice {
  roomId: string | null;
  isInCall: boolean;
  isAudioMuted: boolean;
  isVideoMuted: boolean;
  peerRole: UserRole | null;
  peerInfo: { name: string; role: UserRole } | null;
  connectionStatus: ConnectionStatus;
  adaptiveTier: AdaptiveTier;
  isLowBandwidthMode: boolean;
  networkStats: NetworkStats;
  snapshots: SnapshotFrame[];
  activeSnapshotOverlay: string | null;
  previewSnapshot: SnapshotFrame | null;

  // Real-time Chat
  chatMessages: ChatMessage[];
  unreadChatCount: number;

  // Phase 4: In-Call Clinical Notes & Prescription Drawer
  chiefComplaint: string;
  clinicalObservations: string;
  prescriptions: PrescriptionItem[];
  followUpAdvice: string;
  savedSnapshotUrls: Record<string, string>; // snapshotId -> permanent url
  uploadingSnapshotIds: Record<string, boolean>;

  // Phase 4: Telemetry Metrics & Call Lifecycle
  callStartTime: number | null;
  lowBandwidthSeconds: number;
  showPostConsultationSummary: boolean;
  completedSummary: ConsultationMemoData | null;

  // Action methods
  setRoomId: (id: string | null) => void;
  setInCall: (inCall: boolean) => void;
  setConnectionStatus: (status: ConnectionStatus) => void;
  setAdaptiveTier: (tier: AdaptiveTier) => void;
  setPeerInfo: (info: { name: string; role: UserRole } | null) => void;
  setIsAudioMuted: (muted: boolean) => void;
  setIsVideoMuted: (muted: boolean) => void;
  toggleAudio: () => void;
  toggleVideo: () => void;
  setNetworkStats: (stats: Partial<NetworkStats>) => void;
  setLowBandwidthMode: (active: boolean) => void;
  addSnapshot: (snapshot: SnapshotFrame) => void;
  setActiveSnapshotOverlay: (dataUrl: string | null) => void;
  setPreviewSnapshot: (snapshot: SnapshotFrame | null) => void;

  // Real-time Chat Actions
  addChatMessage: (msg: ChatMessage) => void;
  setUnreadChatCount: (count: number) => void;
  clearChatMessages: () => void;

  // Clinical records actions
  setChiefComplaint: (complaint: string) => void;
  setClinicalObservations: (observations: string) => void;
  setPrescriptions: (items: PrescriptionItem[]) => void;
  addPrescriptionItem: (item: PrescriptionItem) => void;
  removePrescriptionItem: (id: string) => void;
  setFollowUpAdvice: (advice: string) => void;
  markSnapshotSaved: (snapshotId: string, url: string) => void;
  setSnapshotUploading: (snapshotId: string, isUploading: boolean) => void;

  // Lifecycle summary actions
  setCallStartTime: (timestamp: number | null) => void;
  incrementLowBandwidthSeconds: (delta?: number) => void;
  setShowPostConsultationSummary: (show: boolean) => void;
  setCompletedSummary: (summary: ConsultationMemoData | null) => void;
  resetClinicalData: () => void;
  resetRoomState: () => void;
}

export type AppState = AuthSlice & RoomSlice;

const initialNetworkStats: NetworkStats = {
  bitrateKbps: 0,
  packetLossPercent: 0,
  rttMs: 0,
  fps: 0,
};

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      // ----------------------------------------------------
      // Auth Slice State
      // ----------------------------------------------------
      user: null,
      session: null,
      profile: null,
      currentUser: null,
      isLoadingAuth: true,

      setAuth: (session, user, profile = null) =>
        set({
          session,
          user,
          profile,
          currentUser: profile,
          isLoadingAuth: false,
        }),

      setProfile: (profile) =>
        set({
          profile,
          currentUser: profile,
        }),

      setCurrentUser: (user) =>
        set({
          currentUser: user,
          profile: user,
        }),

      setIsLoadingAuth: (isLoadingAuth) => set({ isLoadingAuth }),

      signOut: () =>
        set({
          user: null,
          session: null,
          profile: null,
          currentUser: null,
          isLoadingAuth: false,
        }),

      // ----------------------------------------------------
      // Room & WebRTC State
      // ----------------------------------------------------
      roomId: null,
      isInCall: false,
      isAudioMuted: false,
      isVideoMuted: false,
      peerRole: null,
      peerInfo: null,
      connectionStatus: 'idle',
      adaptiveTier: 'HD_VIDEO',
      isLowBandwidthMode: false,
      networkStats: initialNetworkStats,
      snapshots: [],
      activeSnapshotOverlay: null,
      previewSnapshot: null,
      chatMessages: [
        {
          id: 'system-init',
          sender: 'System',
          text: 'Consultation room initialized. WebRTC peer channels & live chat active.',
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ],
      unreadChatCount: 0,

      // Phase 4: Clinical Notes & Prescription Drawer
      chiefComplaint: '',
      clinicalObservations: '',
      prescriptions: [
        {
          id: 'rx-default-1',
          medication: 'Amoxicillin',
          dosage: '500 mg',
          frequency: 'Three times daily',
          duration: '5 days',
          instructions: 'Take with food and full glass of water',
        },
        {
          id: 'rx-default-2',
          medication: 'Paracetamol',
          dosage: '650 mg',
          frequency: 'As needed (max 3/day)',
          duration: '3 days',
          instructions: 'For fever or mild pain relief',
        },
      ],
      followUpAdvice: 'Follow up in rural health clinic if symptoms do not improve within 48 hours. Maintain adequate hydration.',
      savedSnapshotUrls: {},
      uploadingSnapshotIds: {},

      // Phase 4: Lifecycle & Telemetry
      callStartTime: null,
      lowBandwidthSeconds: 0,
      showPostConsultationSummary: false,
      completedSummary: null,

      setRoomId: (id) => set({ roomId: id }),
      setInCall: (inCall) => set({ isInCall: inCall }),
      setConnectionStatus: (connectionStatus) => set({ connectionStatus }),
      setAdaptiveTier: (adaptiveTier) => set({ adaptiveTier }),
      setPeerInfo: (peerInfo) => set({ peerInfo, peerRole: peerInfo?.role || null }),

      setIsAudioMuted: (isAudioMuted) => set({ isAudioMuted }),
      setIsVideoMuted: (isVideoMuted) => set({ isVideoMuted }),
      toggleAudio: () => set((state) => ({ isAudioMuted: !state.isAudioMuted })),
      toggleVideo: () => set((state) => ({ isVideoMuted: !state.isVideoMuted })),

      setNetworkStats: (newStats) =>
        set((state) => ({
          networkStats: { ...state.networkStats, ...newStats },
        })),

      setLowBandwidthMode: (active) =>
        set({
          isLowBandwidthMode: active,
          adaptiveTier: active ? 'LOW_BANDWIDTH' : 'HD_VIDEO',
        }),

      addSnapshot: (snapshot) =>
        set((state) => {
          const existingIndex = state.snapshots.findIndex((s) => s.id === snapshot.id);
          let newSnapshots = state.snapshots;
          if (existingIndex >= 0) {
            newSnapshots = [
              snapshot,
              ...state.snapshots.filter((s) => s.id !== snapshot.id),
            ];
          } else {
            newSnapshots = [snapshot, ...state.snapshots.slice(0, 19)];
          }
          return {
            snapshots: newSnapshots,
            activeSnapshotOverlay: snapshot.dataUrl,
          };
        }),

      setActiveSnapshotOverlay: (dataUrl) => set({ activeSnapshotOverlay: dataUrl }),
      setPreviewSnapshot: (previewSnapshot) => set({ previewSnapshot }),

      addChatMessage: (msg) =>
        set((state) => {
          if (state.chatMessages.some((m) => m.id === msg.id)) {
            return state;
          }
          return {
            chatMessages: [...state.chatMessages, msg],
            unreadChatCount: msg.isSelf ? state.unreadChatCount : state.unreadChatCount + 1,
          };
        }),

      setUnreadChatCount: (unreadChatCount) => set({ unreadChatCount }),
      clearChatMessages: () => set({ chatMessages: [], unreadChatCount: 0 }),

      // Phase 4 Clinical Record Setters
      setChiefComplaint: (chiefComplaint) => set({ chiefComplaint }),
      setClinicalObservations: (clinicalObservations) => set({ clinicalObservations }),
      setPrescriptions: (prescriptions) => set({ prescriptions }),

      addPrescriptionItem: (item) =>
        set((state) => ({
          prescriptions: [...state.prescriptions, item],
        })),

      removePrescriptionItem: (id) =>
        set((state) => ({
          prescriptions: state.prescriptions.filter((p) => p.id !== id),
        })),

      setFollowUpAdvice: (followUpAdvice) => set({ followUpAdvice }),

      markSnapshotSaved: (snapshotId, url) =>
        set((state) => ({
          savedSnapshotUrls: { ...state.savedSnapshotUrls, [snapshotId]: url },
          snapshots: state.snapshots.map((s) =>
            s.id === snapshotId ? { ...s, savedUrl: url } : s
          ),
        })),

      setSnapshotUploading: (snapshotId, isUploading) =>
        set((state) => ({
          uploadingSnapshotIds: { ...state.uploadingSnapshotIds, [snapshotId]: isUploading },
        })),

      // Phase 4 Lifecycle Setters
      setCallStartTime: (callStartTime) => set({ callStartTime }),
      incrementLowBandwidthSeconds: (delta = 1) =>
        set((state) => ({
          lowBandwidthSeconds: state.lowBandwidthSeconds + delta,
        })),

      setShowPostConsultationSummary: (showPostConsultationSummary) =>
        set({ showPostConsultationSummary }),

      setCompletedSummary: (completedSummary) => set({ completedSummary }),

      resetClinicalData: () =>
        set({
          chiefComplaint: '',
          clinicalObservations: '',
          prescriptions: [],
          followUpAdvice: '',
          snapshots: [],
          savedSnapshotUrls: {},
          uploadingSnapshotIds: {},
          chatMessages: [
            {
              id: 'system-init',
              sender: 'System',
              text: 'Consultation room initialized. WebRTC peer channels & live chat active.',
              time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            },
          ],
          unreadChatCount: 0,
          showPostConsultationSummary: false,
          completedSummary: null,
        }),

      resetRoomState: () =>
        set({
          isInCall: false,
          isAudioMuted: false,
          isVideoMuted: false,
          peerRole: null,
          peerInfo: null,
          connectionStatus: 'idle',
          adaptiveTier: 'HD_VIDEO',
          isLowBandwidthMode: false,
          networkStats: initialNetworkStats,
          activeSnapshotOverlay: null,
          previewSnapshot: null,
          callStartTime: null,
          lowBandwidthSeconds: 0,
        }),
    }),
    {
      name: 'pulsecare-auth-storage',
      // Use sessionStorage so each browser tab keeps an independent user session on localhost
      storage: createJSONStorage(() => sessionStorage),
      partialize: (state) => ({
        user: state.user,
        session: state.session,
        profile: state.profile,
        currentUser: state.currentUser,
      }),
    }
  )
);

export function getStoredAuthState(): {
  currentUser: UserProfile | null;
  session: Session | null;
  user: User | null;
} {
  if (typeof window === 'undefined') {
    return { currentUser: null, session: null, user: null };
  }
  try {
    const raw = sessionStorage.getItem('pulsecare-auth-storage');
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        currentUser: parsed?.state?.currentUser || null,
        session: parsed?.state?.session || null,
        user: parsed?.state?.user || null,
      };
    }
  } catch {
    // Ignore parse errors
  }
  return { currentUser: null, session: null, user: null };
}
