import type { UserRole } from '@/lib/store';

export type ConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'waiting-peer'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'
  | 'failed'
  | 'room-full';

export type AdaptiveTier = 'HD_VIDEO' | 'LOW_BANDWIDTH' | 'RECOVERING';

export interface ParticipantInfo {
  socketId: string;
  userId?: string;
  role: UserRole;
  userName: string;
}

export interface ClinicalSnapshotMessage {
  type: 'clinical-snapshot';
  id: string;
  timestamp: string;
  mimeType: string;
  width: number;
  height: number;
  sizeKb: number;
  dataUrl: string;
}

export interface SignalingJoinPayload {
  roomId: string;
  userId: string;
  role: UserRole;
  userName: string;
}

export interface SignalingRoomJoinedPayload {
  roomId: string;
  socketId: string;
  isInitiator: boolean;
  peers: ParticipantInfo[];
}

export interface SignalingPeerJoinedPayload {
  peer: ParticipantInfo;
}

export interface SignalingOfferPayload {
  target: string;
  sdp: RTCSessionDescriptionInit;
}

export interface SignalingAnswerPayload {
  target: string;
  sdp: RTCSessionDescriptionInit;
}

export interface SignalingIceCandidatePayload {
  target: string;
  candidate: RTCIceCandidateInit;
}

export interface SignalingPeerLeftPayload {
  peerId: string;
  userId?: string;
}

export interface WebRTCTelemetryData {
  bitrateKbps: number;
  packetLossPercent: number;
  rttMs: number;
  fps: number;
  connectionState: RTCPeerConnectionState | 'idle';
  iceConnectionState: RTCIceConnectionState | 'idle';
}

export interface ChatMessage {
  id: string;
  sender: string;
  senderRole?: UserRole;
  text: string;
  time: string;
  isSelf?: boolean;
}

export interface ClinicalChatMessage {
  type: 'chat-message';
  message: ChatMessage;
}

export interface ClinicalNotesPayload {
  chiefComplaint?: string;
  clinicalObservations?: string;
  prescriptions?: any[];
  followUpAdvice?: string;
  timestamp?: number;
}

export interface ConsultationEndedPayload {
  endedBy?: string;
  summary?: any;
}
