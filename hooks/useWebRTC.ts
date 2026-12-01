'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useAppStore, getStoredAuthState } from '@/lib/store';
import { getSocket, connectSocket } from '@/lib/socket';
import {
  WEBRTC_CONFIG,
  getIceServers,
} from '@/lib/webrtcConfig';
import type {
  ClinicalSnapshotMessage,
  SignalingRoomJoinedPayload,
  SignalingPeerJoinedPayload,
  SignalingOfferPayload,
  SignalingAnswerPayload,
  SignalingIceCandidatePayload,
  SignalingPeerLeftPayload,
  ConnectionStatus,
  AdaptiveTier,
  ChatMessage,
} from '@/types/webrtc';

interface UseWebRTCProps {
  roomId: string;
  localVideoRef: React.RefObject<HTMLVideoElement>;
  remoteVideoRef: React.RefObject<HTMLVideoElement>;
}

export function useWebRTC({
  roomId,
  localVideoRef,
  remoteVideoRef,
}: UseWebRTCProps) {
  const {
    currentUser,
    isAudioMuted,
    isVideoMuted,
    toggleAudio: storeToggleAudio,
    toggleVideo: storeToggleVideo,
    setIsAudioMuted,
    setIsVideoMuted,
    isLowBandwidthMode,
    adaptiveTier,
    connectionStatus,
    networkStats,
    setConnectionStatus,
    setAdaptiveTier,
    setPeerInfo,
    setNetworkStats,
    setLowBandwidthMode,
    addSnapshot,
    resetRoomState,
    setChiefComplaint,
    setClinicalObservations,
    setPrescriptions,
    setFollowUpAdvice,
    setShowPostConsultationSummary,
    setCompletedSummary,
    callStartTime,
    setCallStartTime,
    incrementLowBandwidthSeconds,
    addChatMessage,
  } = useAppStore();

  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [signalingError, setSignalingError] = useState<string | null>(null);
  const [isSimulatingLowBandwidth, setIsSimulatingLowBandwidth] = useState(false);

  // Live state refs to avoid stale closures inside interval/socket callbacks
  const isSimulatingLowBandwidthRef = useRef(false);
  const isLowBandwidthModeRef = useRef(isLowBandwidthMode);
  const isVideoMutedRef = useRef(isVideoMuted);
  const handleRemoteConsultationEndedRef = useRef<(summaryData?: any) => void>(() => {});

  useEffect(() => {
    isLowBandwidthModeRef.current = isLowBandwidthMode;
  }, [isLowBandwidthMode]);

  useEffect(() => {
    isVideoMutedRef.current = isVideoMuted;
  }, [isVideoMuted]);

  // Core WebRTC and Media References
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peerVideoTrackRef = useRef<MediaStreamTrack | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const dataChannelRef = useRef<RTCDataChannel | null>(null);
  const activePeerIdRef = useRef<string | null>(null);
  const pendingIceCandidatesRef = useRef<RTCIceCandidateInit[]>([]);

  // Telemetry Calculation References
  const statsIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const snapshotIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const lastBytesReceivedRef = useRef<number>(0);
  const lastBytesSentRef = useRef<number>(0);
  const lastStatsTimestampRef = useRef<number>(0);
  const lastPacketsLostRef = useRef<number>(0);
  const lastPacketsReceivedRef = useRef<number>(0);
  const lastReceivedNotesTimestamp = useRef<number>(0);

  // Adaptive Hysteresis Sample Counters
  const lowBandwidthSampleCountRef = useRef<number>(0);
  const recoverySampleCountRef = useRef<number>(0);

  // Capture local frame as high-res snapshot and transmit over RTCDataChannel
  const captureAndSendSnapshot = useCallback(() => {
    const localVideo = localVideoRef.current;
    const dc = dataChannelRef.current;

    // DataChannel backpressure check: avoid flooding buffer
    if (dc && dc.readyState === 'open') {
      if (dc.bufferedAmount > WEBRTC_CONFIG.MAX_DATA_CHANNEL_BUFFERED_AMOUNT) {
        console.warn(
          `[WebRTC DataChannel] Buffer backpressure (${dc.bufferedAmount} bytes). Skipping frame capture.`
        );
        return;
      }
    }

    try {
      const canvas = document.createElement('canvas');
      const width = localVideo?.videoWidth && localVideo.videoWidth > 0 ? localVideo.videoWidth : 1280;
      const height = localVideo?.videoHeight && localVideo.videoHeight > 0 ? localVideo.videoHeight : 720;
      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (localVideo && localVideo.videoWidth > 0 && !isVideoMuted) {
        ctx.drawImage(localVideo, 0, 0, width, height);
      } else {
        // Fallback canvas if local camera is off
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = '#38bdf8';
        ctx.font = 'bold 36px sans-serif';
        ctx.fillText('PULSECARE CLINICAL FRAME', width / 2 - 250, height / 2 - 20);
        ctx.font = '22px sans-serif';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(
          `Diagnostic capture for ${currentUser?.name || 'Participant'} (${currentUser?.role || 'patient'})`,
          width / 2 - 260,
          height / 2 + 30
        );
      }

      // Add clinical diagnostic watermark
      ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
      ctx.fillRect(20, height - 60, 480, 40);
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 14px monospace';
      const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      ctx.fillText(`PULSECARE LOW-BW FRAME SYNC | ${timeStr} | ${currentUser?.role?.toUpperCase() || 'USER'}`, 35, height - 35);

      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      const approximateSizeKb = Math.round((dataUrl.length * 0.75) / 102.4) / 10;

      const snapshotMessage: ClinicalSnapshotMessage = {
        type: 'clinical-snapshot',
        id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: timeStr,
        mimeType: 'image/jpeg',
        width,
        height,
        sizeKb: approximateSizeKb,
        dataUrl,
      };

      // Add to local state feed
      addSnapshot({
        id: snapshotMessage.id,
        dataUrl: snapshotMessage.dataUrl,
        timestamp: snapshotMessage.timestamp,
        sizeKb: snapshotMessage.sizeKb,
      });

      // Transmit through peer DataChannel
      if (dc && dc.readyState === 'open') {
        dc.send(JSON.stringify(snapshotMessage));
        console.log(`[WebRTC] Dispatched high-res snapshot (${approximateSizeKb} KB) over RTCDataChannel`);
      }
    } catch (err) {
      console.error('[WebRTC] Snapshot capture error:', err);
    }
  }, [localVideoRef, isVideoMuted, currentUser, addSnapshot]);

  // Apply incoming clinical notes with timestamp validation to prevent race conditions
  const applyIncomingNotes = useCallback(
    (incomingData: any, source: string) => {
      if (!incomingData) return;
      const notes = incomingData.notes || incomingData;
      const incomingTimestamp = typeof notes.timestamp === 'number' ? notes.timestamp : 0;

      // 5 & 6. Parse timestamp: if older than or equal to last received update, safely ignore
      if (incomingTimestamp > 0 && incomingTimestamp <= lastReceivedNotesTimestamp.current) {
        console.warn(
          `[Clinical Sync] Stale packet ignored from ${source}. Incoming ts: ${incomingTimestamp} <= Latest ts: ${lastReceivedNotesTimestamp.current}`
        );
        return;
      }

      // If newer (or unversioned initial packet), update the timestamp ref
      if (incomingTimestamp > 0) {
        lastReceivedNotesTimestamp.current = incomingTimestamp;
      }

      console.log(
        `[Clinical Sync] Applied newer clinical notes from ${source} (ts: ${incomingTimestamp || 'initial'})`
      );

      if (typeof notes.chiefComplaint === 'string') setChiefComplaint(notes.chiefComplaint);
      if (typeof notes.clinicalObservations === 'string') setClinicalObservations(notes.clinicalObservations);
      if (Array.isArray(notes.prescriptions)) setPrescriptions(notes.prescriptions);
      if (typeof notes.followUpAdvice === 'string') setFollowUpAdvice(notes.followUpAdvice);
    },
    [setChiefComplaint, setClinicalObservations, setPrescriptions, setFollowUpAdvice]
  );

  // Set up RTCDataChannel message & event handlers
  const setupDataChannel = useCallback(
    (dc: RTCDataChannel) => {
      dataChannelRef.current = dc;

      dc.onopen = () => {
        console.log('[WebRTC] RTCDataChannel (clinical-snapshots) is OPEN');
        // Initial sync of full clinical notes bundle over DataChannel with timestamp
        const state = useAppStore.getState();
        if (state.currentUser?.role === 'doctor' || state.chiefComplaint || state.prescriptions.length > 0) {
          try {
            const timestamp = Date.now();
            dc.send(
              JSON.stringify({
                type: 'clinical-notes-sync',
                chiefComplaint: state.chiefComplaint,
                clinicalObservations: state.clinicalObservations,
                prescriptions: state.prescriptions,
                followUpAdvice: state.followUpAdvice,
                timestamp,
              })
            );
            console.log(`[WebRTC] Dispatched initial clinical notes bundle over DataChannel (ts: ${timestamp})`);
          } catch (e) {
            console.warn('[WebRTC] Error dispatching initial clinical bundle:', e);
          }
        }
      };

      dc.onclose = () => {
        console.log('[WebRTC] RTCDataChannel (clinical-snapshots) CLOSED');
      };

      dc.onerror = (error) => {
        console.warn('[WebRTC] RTCDataChannel error:', error);
      };

      dc.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (payload && payload.type === 'clinical-snapshot') {
            console.log(`[WebRTC] Received remote snapshot frame: ${payload.id} (${payload.sizeKb} KB)`);
            addSnapshot({
              id: payload.id,
              dataUrl: payload.dataUrl,
              timestamp: payload.timestamp,
              sizeKb: payload.sizeKb,
            });
          } else if (payload && (payload.type === 'clinical-notes-sync' || payload.type === 'notes-updated')) {
            console.log('[WebRTC] Received live clinical notes sync over DataChannel:', payload);
            applyIncomingNotes(payload, 'RTCDataChannel');
          } else if (payload && payload.type === 'chat-message' && payload.message) {
            console.log('[WebRTC] Received live chat message over RTCDataChannel:', payload.message);
            addChatMessage({
              ...payload.message,
              isSelf: false,
            });
          } else if (payload && payload.type === 'consultation-ended') {
            console.log('[WebRTC] Received consultation-ended via RTCDataChannel');
            handleRemoteConsultationEndedRef.current(payload.summary);
          }
        } catch (err) {
          console.error('[WebRTC] Failed to parse DataChannel message:', err);
        }
      };
    },
    [addSnapshot, applyIncomingNotes, addChatMessage]
  );

  // Manage Periodic Snapshot Loop
  const startSnapshotLoop = useCallback(() => {
    if (snapshotIntervalRef.current) return;
    console.log('[Adaptive Engine] Starting periodic snapshot loop (every 6 seconds)');
    // Initial immediate snapshot capture
    captureAndSendSnapshot();
    snapshotIntervalRef.current = setInterval(() => {
      captureAndSendSnapshot();
    }, WEBRTC_CONFIG.SNAPSHOT_INTERVAL_MS);
  }, [captureAndSendSnapshot]);

  const stopSnapshotLoop = useCallback(() => {
    if (snapshotIntervalRef.current) {
      console.log('[Adaptive Engine] Stopping periodic snapshot loop');
      clearInterval(snapshotIntervalRef.current);
      snapshotIntervalRef.current = null;
    }
  }, []);

  // Adaptive Bandwidth State Machine Logic
  const processAdaptiveBandwidth = useCallback(
    (measuredBitrateKbps: number) => {
      // If user activated manual simulation, don't let real telemetry overwrite it
      if (isSimulatingLowBandwidthRef.current) return;

      const isCurrentlyLow = isLowBandwidthModeRef.current;

      if (measuredBitrateKbps > 0 && measuredBitrateKbps < WEBRTC_CONFIG.LOW_BANDWIDTH_THRESHOLD_KBPS) {
        lowBandwidthSampleCountRef.current += 1;
        recoverySampleCountRef.current = 0;

        if (
          lowBandwidthSampleCountRef.current >= WEBRTC_CONFIG.CONSECUTIVE_SAMPLES_THRESHOLD &&
          !isCurrentlyLow
        ) {
          console.warn(
            `[Adaptive Engine] Bandwidth dropped below 300 kbps for ${lowBandwidthSampleCountRef.current} consecutive samples. Engaging LOW BANDWIDTH MODE.`
          );
          isLowBandwidthModeRef.current = true;
          setLowBandwidthMode(true);
          setAdaptiveTier('LOW_BANDWIDTH');

          // Suspend WebRTC continuous video streaming to conserve bandwidth
          // Camera remains active locally so high-res snapshots can still capture real frames!
          if (peerVideoTrackRef.current) {
            peerVideoTrackRef.current.enabled = false;
          }
          startSnapshotLoop();
        }
      } else if (measuredBitrateKbps >= WEBRTC_CONFIG.RECOVERY_THRESHOLD_KBPS) {
        recoverySampleCountRef.current += 1;
        lowBandwidthSampleCountRef.current = 0;

        if (
          recoverySampleCountRef.current >= WEBRTC_CONFIG.CONSECUTIVE_SAMPLES_THRESHOLD &&
          isCurrentlyLow
        ) {
          console.log(
            `[Adaptive Engine] Bandwidth recovered above 450 kbps for ${recoverySampleCountRef.current} consecutive samples. Restoring HD VIDEO.`
          );
          setAdaptiveTier('RECOVERING');

          // Small delay for clean recovery transition
          setTimeout(() => {
            if (isSimulatingLowBandwidthRef.current) return;
            isLowBandwidthModeRef.current = false;
            setLowBandwidthMode(false);
            setAdaptiveTier('HD_VIDEO');

            // Restore WebRTC video streaming if user hasn't explicitly muted camera
            if (peerVideoTrackRef.current && !isVideoMutedRef.current) {
              peerVideoTrackRef.current.enabled = true;
            }
            stopSnapshotLoop();
          }, 800);
        }
      } else {
        // In intermediate hysteresis range: reset sample spikes
        lowBandwidthSampleCountRef.current = 0;
        recoverySampleCountRef.current = 0;
      }
    },
    [setLowBandwidthMode, setAdaptiveTier, startSnapshotLoop, stopSnapshotLoop]
  );

  // WebRTC Stats Collector (Runs once per second)
  const collectWebRTCStats = useCallback(async () => {
    const pc = pcRef.current;
    if (!pc || pc.connectionState !== 'connected') return;

    try {
      const stats = await pc.getStats();
      const now = Date.now();
      const timeDeltaSec = lastStatsTimestampRef.current > 0 ? (now - lastStatsTimestampRef.current) / 1000 : 1;

      let currentBytesReceived = 0;
      let currentBytesSent = 0;
      let packetsLost = 0;
      let packetsReceived = 0;
      let rttMs = 0;
      let fps = 0;

      stats.forEach((report) => {
        if (report.type === 'inbound-rtp') {
          if (typeof report.bytesReceived === 'number') {
            currentBytesReceived += report.bytesReceived;
          }
          if (typeof report.packetsLost === 'number') {
            packetsLost += report.packetsLost;
          }
          if (typeof report.packetsReceived === 'number') {
            packetsReceived += report.packetsReceived;
          }
          if (report.kind === 'video' && typeof report.framesPerSecond === 'number') {
            fps = Math.round(report.framesPerSecond);
          }
        } else if (report.type === 'outbound-rtp') {
          if (typeof report.bytesSent === 'number') {
            currentBytesSent += report.bytesSent;
          }
        } else if (report.type === 'candidate-pair' && report.state === 'succeeded') {
          if (typeof report.currentRoundTripTime === 'number') {
            rttMs = Math.round(report.currentRoundTripTime * 1000);
          }
        }
      });

      // Calculate Bitrate (kbps) = (deltaBytes * 8) / (deltaTimeSec * 1000)
      let calculatedBitrateKbps = 0;
      if (lastStatsTimestampRef.current > 0 && timeDeltaSec > 0) {
        const deltaBytes = Math.max(0, currentBytesReceived - lastBytesReceivedRef.current);
        calculatedBitrateKbps = Math.round((deltaBytes * 8) / (timeDeltaSec * 1000));
      }

      // Calculate Packet Loss (%)
      let packetLossPercent = 0;
      const deltaLost = Math.max(0, packetsLost - lastPacketsLostRef.current);
      const deltaRecv = Math.max(0, packetsReceived - lastPacketsReceivedRef.current);
      const totalDelta = deltaLost + deltaRecv;
      if (totalDelta > 0) {
        packetLossPercent = Math.min(100, Math.round((deltaLost / totalDelta) * 1000) / 10);
      }

      lastBytesReceivedRef.current = currentBytesReceived;
      lastBytesSentRef.current = currentBytesSent;
      lastPacketsLostRef.current = packetsLost;
      lastPacketsReceivedRef.current = packetsReceived;
      lastStatsTimestampRef.current = now;

      // Update Telemetry in Zustand (read live refs so interval never uses stale state)
      const simulating = isSimulatingLowBandwidthRef.current;
      const lowBw = isLowBandwidthModeRef.current;

      if (lowBw || simulating) {
        incrementLowBandwidthSeconds(1);
      }

      if (!simulating) {
        setNetworkStats({
          bitrateKbps: calculatedBitrateKbps,
          packetLossPercent,
          rttMs,
          fps,
        });

        // Run adaptive bandwidth evaluation
        processAdaptiveBandwidth(calculatedBitrateKbps);
      }
    } catch (err) {
      console.warn('[WebRTC Stats] Error polling getStats:', err);
    }
  }, [incrementLowBandwidthSeconds, setNetworkStats, processAdaptiveBandwidth]);

  // Start Stats Poller
  const startStatsMonitoring = useCallback(() => {
    if (statsIntervalRef.current) return;
    statsIntervalRef.current = setInterval(() => {
      collectWebRTCStats();
    }, 1000);
  }, [collectWebRTCStats]);

  const stopStatsMonitoring = useCallback(() => {
    if (statsIntervalRef.current) {
      clearInterval(statsIntervalRef.current);
      statsIntervalRef.current = null;
    }
  }, []);

  // Initialize Local Media (Camera + Microphone) with graceful audio-only / receive-only fallback
  const initLocalMedia = useCallback(async () => {
    setPermissionError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setPermissionError(
        'Camera/microphone API is unavailable in this browser context. Joined in receive-only mode.'
      );
      return null;
    }

    try {
      console.log('[Media] Requesting user media permissions...');
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia(WEBRTC_CONFIG.MEDIA_CONSTRAINTS);
      } catch (constraintErr) {
        console.warn('[Media] High resolution constraints failed, attempting standard video+audio...', constraintErr);
        try {
          stream = await navigator.mediaDevices.getUserMedia(WEBRTC_CONFIG.FALLBACK_CONSTRAINTS);
        } catch (fallbackErr) {
          console.warn('[Media] Video+audio failed (camera may be busy in another tab). Attempting audio-only...', fallbackErr);
          stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: true });
          setPermissionError(
            'Camera is unavailable or already in use by another tab. Joined with microphone audio only.'
          );
        }
      }

      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }

      const storeState = useAppStore.getState();
      stream.getAudioTracks().forEach((track) => {
        track.enabled = !storeState.isAudioMuted;
      });
      stream.getVideoTracks().forEach((track) => {
        track.enabled = !storeState.isVideoMuted;
      });

      console.log('[Media] Local media stream initialized successfully.');
      return stream;
    } catch (err: unknown) {
      const errName = (err as Error)?.name || '';
      console.warn('[Media] Proceeding in receive-only mode (no local media):', err);

      let msg =
        'Camera and microphone unavailable — joined in receive-only mode (chat, snapshots, and clinical notes remain active).';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        msg =
          'Camera/Microphone permission denied — joined in receive-only mode. Allow device access in browser settings to send video/audio.';
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        msg =
          'Camera/Microphone is busy in another tab or app — joined in receive-only mode.';
      }

      setPermissionError(msg);
      return null;
    }
  }, [localVideoRef]);

  // Initialize WebRTC Peer Connection
  const createPeerConnection = useCallback(() => {
    console.log('[WebRTC] Creating RTCPeerConnection with STUN/TURN configuration...');
    const pc = new RTCPeerConnection({
      iceServers: getIceServers(),
    });

    pcRef.current = pc;
    const storeState = useAppStore.getState();

    // Attach local tracks (clone video track for WebRTC so camera stays alive for snapshots during low bandwidth)
    const audioTracks = localStreamRef.current?.getAudioTracks() || [];
    const videoTracks = localStreamRef.current?.getVideoTracks() || [];

    if (audioTracks.length > 0) {
      audioTracks.forEach((track) => {
        pc.addTrack(track, localStreamRef.current!);
      });
    } else {
      pc.addTransceiver('audio', { direction: 'recvonly' });
    }

    if (videoTracks.length > 0) {
      videoTracks.forEach((track) => {
        const peerTrack = track.clone();
        peerTrack.enabled = !storeState.isVideoMuted && !isLowBandwidthModeRef.current && !isSimulatingLowBandwidthRef.current;
        peerVideoTrackRef.current = peerTrack;
        pc.addTrack(peerTrack, localStreamRef.current!);
      });
    } else {
      pc.addTransceiver('video', { direction: 'recvonly' });
    }

    // Remote stream receiver
    pc.ontrack = (event) => {
      console.log(`[WebRTC] Received remote track: kind=${event.track.kind}, id=${event.track.id}`);
      let remoteStream = remoteStreamRef.current;
      if (!remoteStream) {
        remoteStream = new MediaStream();
        remoteStreamRef.current = remoteStream;
      }
      remoteStream.addTrack(event.track);

      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStream;
      }
    };

    // ICE Candidate Exchange
    pc.onicecandidate = (event) => {
      if (event.candidate && activePeerIdRef.current) {
        const socket = getSocket();
        socket.emit('ice-candidate', {
          target: activePeerIdRef.current,
          candidate: event.candidate.toJSON(),
        });
      }
    };

    // Connection State Handling
    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      console.log(`[WebRTC] PeerConnection State changed to: ${state}`);
      if (state === 'connected') {
        setConnectionStatus('connected');
        startStatsMonitoring();
        if (!useAppStore.getState().callStartTime) {
          setCallStartTime(Date.now());
        }
      } else if (state === 'disconnected') {
        setConnectionStatus('reconnecting');
      } else if (state === 'failed') {
        setConnectionStatus('failed');
        stopStatsMonitoring();
      } else if (state === 'closed') {
        setConnectionStatus('disconnected');
        stopStatsMonitoring();
      }
    };

    pc.oniceconnectionstatechange = () => {
      console.log(`[WebRTC] ICE Connection State: ${pc.iceConnectionState}`);
    };

    // Incoming DataChannel listener (for non-initiator)
    pc.ondatachannel = (event) => {
      console.log(`[WebRTC] Incoming RTCDataChannel: ${event.channel.label}`);
      if (event.channel.label === 'clinical-snapshots') {
        setupDataChannel(event.channel);
      }
    };

    return pc;
  }, [remoteVideoRef, setConnectionStatus, setCallStartTime, setupDataChannel, startStatsMonitoring, stopStatsMonitoring]);

  // Clean Disconnect / Teardown
  const cleanupCall = useCallback((emitLeave = true) => {
    console.log('[WebRTC] Cleaning up active consultation call...');
    stopStatsMonitoring();
    stopSnapshotLoop();

    // Stop local media tracks
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        track.stop();
      });
      localStreamRef.current = null;
    }

    // Stop peer video track
    if (peerVideoTrackRef.current) {
      peerVideoTrackRef.current.stop();
      peerVideoTrackRef.current = null;
    }

    remoteStreamRef.current = null;

    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }

    // Close DataChannel
    if (dataChannelRef.current) {
      dataChannelRef.current.close();
      dataChannelRef.current = null;
    }

    // Close PeerConnection
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }

    if (emitLeave) {
      const socket = getSocket();
      if (socket && socket.connected) {
        socket.emit('leave-room', { roomId });
      }
    }

    activePeerIdRef.current = null;
    pendingIceCandidatesRef.current = [];
    lastReceivedNotesTimestamp.current = 0;
    isSimulatingLowBandwidthRef.current = false;
    isLowBandwidthModeRef.current = false;
    resetRoomState();
  }, [roomId, localVideoRef, remoteVideoRef, stopStatsMonitoring, stopSnapshotLoop, resetRoomState]);

  // Handle consultation ended by counterpart (Ends call concurrently on this side)
  const handleRemoteConsultationEnded = useCallback((summaryData?: any) => {
    console.log('[WebRTC] Consultation ended by counterpart. Concluding session locally...');
    const snapshotState = useAppStore.getState();
    const isDoc = snapshotState.currentUser?.role === 'doctor';
    const remoteName =
      snapshotState.peerInfo?.name || (isDoc ? 'Patient User' : 'Dr. Clinical Provider');

    const resolvedSummary = summaryData || {
      roomCode: roomId,
      doctorName: isDoc ? (snapshotState.currentUser?.name || 'Dr. Clinical Provider') : remoteName,
      patientName: isDoc ? remoteName : (snapshotState.currentUser?.name || 'Patient User'),
      completedAt: new Date().toISOString(),
      durationFormatted: 'Concluded',
      chiefComplaint: snapshotState.chiefComplaint,
      clinicalObservations: snapshotState.clinicalObservations,
      prescriptions: snapshotState.prescriptions,
      followUpAdvice: snapshotState.followUpAdvice,
      snapshotUrls: Object.values(snapshotState.savedSnapshotUrls),
      snapshotCount: snapshotState.snapshots.length,
      networkSummary: {
        durationSeconds: 60,
        lowBandwidthSeconds: snapshotState.lowBandwidthSeconds,
        snapshotsCaptured: snapshotState.snapshots.length,
        avgBitrateKbps: snapshotState.networkStats.bitrateKbps || 450,
        maxPacketLossPercent: snapshotState.networkStats.packetLossPercent || 0,
      },
    };

    cleanupCall(false);
    setCompletedSummary(resolvedSummary);
    setShowPostConsultationSummary(true);
  }, [roomId, cleanupCall, setCompletedSummary, setShowPostConsultationSummary]);

  useEffect(() => {
    handleRemoteConsultationEndedRef.current = handleRemoteConsultationEnded;
  }, [handleRemoteConsultationEnded]);

  // End consultation explicitly and broadcast termination to counterpart
  const notifyEndConsultation = useCallback((summary: any) => {
    console.log('[WebRTC] Ending consultation and broadcasting to counterpart...');
    // 1. Dispatch over WebRTC DataChannel
    const dc = dataChannelRef.current;
    if (dc && dc.readyState === 'open') {
      try {
        dc.send(
          JSON.stringify({
            type: 'consultation-ended',
            summary,
          })
        );
        console.log('[WebRTC] Dispatched consultation-ended over DataChannel');
      } catch (err) {
        console.warn('[WebRTC] Error sending consultation-ended via DataChannel:', err);
      }
    }

    // 2. Broadcast via Socket.IO signaling relay
    const socket = getSocket();
    if (socket && socket.connected) {
      socket.emit('end-consultation', {
        roomId,
        summary,
      });
      console.log('[Signaling] Emitted end-consultation to signaling room');
    }

    // 3. Teardown local media tracks
    cleanupCall(false);
  }, [roomId, cleanupCall]);

  // Sync Clinical Notes using Primary (DataChannel) / Fallback (Socket.IO) Architecture with Timestamp Validation
  const syncClinicalNotes = useCallback(
    (notes: {
      chiefComplaint?: string;
      clinicalObservations?: string;
      prescriptions?: any;
      followUpAdvice?: string;
      timestamp?: number;
    }) => {
      // 3. Attach timestamp (using Date.now()) to outgoing notes payload
      const timestamp = notes.timestamp || Date.now();
      const payload = {
        ...notes,
        timestamp,
      };

      const dc = dataChannelRef.current;

      // 1. If DataChannel is open, send notes EXCLUSIVELY over DataChannel
      if (dc && dc.readyState === 'open') {
        try {
          dc.send(
            JSON.stringify({
              type: 'clinical-notes-sync',
              ...payload,
            })
          );
          console.log(`[WebRTC] Dispatched clinical notes EXCLUSIVELY over DataChannel (ts: ${timestamp})`);
        } catch (err) {
          console.warn('[WebRTC] syncClinicalNotes DataChannel send error, falling back to socket:', err);
          // 2. Fallback to socket if DataChannel write throws
          const socket = getSocket();
          if (socket && socket.connected) {
            socket.emit('relay-notes', {
              roomId,
              notes: payload,
            });
            console.log(`[Signaling] Fallback emitted relay-notes after DataChannel error (ts: ${timestamp})`);
          }
        }
      } else {
        // 2. ONLY fallback to emitting socket.emit('relay-notes') if DataChannel is closed, connecting, or null
        const socket = getSocket();
        if (socket && socket.connected) {
          socket.emit('relay-notes', {
            roomId,
            notes: payload,
          });
          console.log(
            `[Signaling] DataChannel not open (${dc?.readyState || 'null'}); fell back to socket.emit('relay-notes') (ts: ${timestamp})`
          );
        }
      }
    },
    [roomId]
  );

  // Main Consultation Lifecycle Effect
  useEffect(() => {
    let isCancelled = false;

    const startConsultation = async () => {
      setConnectionStatus('connecting');
      setSignalingError(null);

      // 1. Get user media (gracefully continues in receive-only mode if camera/mic unavailable)
      const stream = await initLocalMedia();
      if (isCancelled) {
        if (stream) {
          stream.getTracks().forEach((t) => t.stop());
        }
        return;
      }

      // 2. Initialize RTCPeerConnection
      createPeerConnection();

      // 3. Connect to Socket.IO signaling server
      const socket = connectSocket();

      socket.on('connect', () => {
        setSignalingError(null);
      });

      socket.on('connect_error', (err) => {
        console.warn('[Signaling] Server unreachable:', err.message);
        setSignalingError(
          'Cannot connect to WebRTC signaling server on port 3001. Ensure you run "npm run dev" (both Next.js and signaling server).'
        );
      });

      // Signaling Event Handlers
      socket.on('room-full', (data: { message: string }) => {
        console.warn('[Signaling] Room full:', data.message);
        setConnectionStatus('room-full');
      });

      socket.on('room-joined', async (data: SignalingRoomJoinedPayload) => {
        console.log(`[Signaling] Room joined: ${data.roomId}. Peers count: ${data.peers.length}`);
        setSignalingError(null);

        if (data.peers.length === 0) {
          setConnectionStatus('waiting-peer');
        } else {
          // A peer is already waiting: this joining client initiates the WebRTC offer
          const activePc = pcRef.current;
          if (!activePc) return;

          const remotePeer = data.peers[0];
          activePeerIdRef.current = remotePeer.socketId;
          setPeerInfo({ name: remotePeer.userName, role: remotePeer.role });

          console.log(`[WebRTC] Initiating offer to existing peer: ${remotePeer.socketId}`);

          // Create Dedicated Clinical Snapshots DataChannel
          const dc = activePc.createDataChannel('clinical-snapshots', { ordered: true });
          setupDataChannel(dc);

          // Create & send Offer
          try {
            const offer = await activePc.createOffer();
            await activePc.setLocalDescription(offer);
            socket.emit('offer', {
              target: remotePeer.socketId,
              sdp: offer,
            });
          } catch (offerErr) {
            console.error('[WebRTC] Error creating offer:', offerErr);
          }
        }
      });

      socket.on('peer-joined', (data: SignalingPeerJoinedPayload) => {
        console.log(`[Signaling] Peer joined room: ${data.peer.userName} (${data.peer.socketId})`);

        // If peer refreshed or rejoined while we had an older PeerConnection, recreate cleanly
        if (pcRef.current && (pcRef.current.remoteDescription || pcRef.current.connectionState !== 'new')) {
          console.log('[WebRTC] Resetting PeerConnection for arriving/reconnecting peer...');
          if (dataChannelRef.current) {
            dataChannelRef.current.close();
            dataChannelRef.current = null;
          }
          pcRef.current.close();
          remoteStreamRef.current = null;
          if (remoteVideoRef.current) {
            remoteVideoRef.current.srcObject = null;
          }
          pendingIceCandidatesRef.current = [];
          createPeerConnection();
        }

        activePeerIdRef.current = data.peer.socketId;
        setPeerInfo({ name: data.peer.userName, role: data.peer.role });
        setConnectionStatus('connecting');

        // Immediately sync current clinical notes bundle to the arriving peer
        const state = useAppStore.getState();
        if (state.currentUser?.role === 'doctor' || state.chiefComplaint || state.prescriptions.length > 0) {
          syncClinicalNotes({
            chiefComplaint: state.chiefComplaint,
            clinicalObservations: state.clinicalObservations,
            prescriptions: state.prescriptions,
            followUpAdvice: state.followUpAdvice,
          });
          console.log('[Signaling] Dispatched existing clinical notes bundle to arriving peer');
        }
      });

      // Live Clinical Notes Relay Listeners (with timestamp validation)
      socket.on('notes-updated', (notes: any) => {
        console.log('[Signaling] Received live notes-updated via socket relay:', notes);
        applyIncomingNotes(notes, 'Socket.IO (notes-updated)');
      });

      socket.on('clinical-notes-sync', (notes: any) => {
        console.log('[Signaling] Received live clinical-notes-sync via socket relay:', notes);
        applyIncomingNotes(notes, 'Socket.IO (clinical-notes-sync)');
      });

      // Live Consultation Concluded Listener (Ends call concurrently on both sides)
      socket.on('consultation-ended', (data: { endedBy?: string; summary?: any }) => {
        console.log('[Signaling] Received consultation-ended from counterpart via socket:', data);
        handleRemoteConsultationEndedRef.current(data?.summary);
      });

      socket.on('offer', async (data: { sender: string; sdp: RTCSessionDescriptionInit }) => {
        console.log(`[WebRTC] Received SDP Offer from: ${data.sender}`);
        const activePc = pcRef.current;
        if (!activePc) return;
        activePeerIdRef.current = data.sender;

        try {
          await activePc.setRemoteDescription(new RTCSessionDescription(data.sdp));

          // Apply any pending ICE candidates received before remote description
          while (pendingIceCandidatesRef.current.length > 0) {
            const candidate = pendingIceCandidatesRef.current.shift();
            if (candidate) {
              await activePc.addIceCandidate(new RTCIceCandidate(candidate));
            }
          }

          const answer = await activePc.createAnswer();
          await activePc.setLocalDescription(answer);

          socket.emit('answer', {
            target: data.sender,
            sdp: answer,
          });
        } catch (err) {
          console.error('[WebRTC] Error handling offer:', err);
        }
      });

      socket.on('answer', async (data: { sender: string; sdp: RTCSessionDescriptionInit }) => {
        console.log(`[WebRTC] Received SDP Answer from: ${data.sender}`);
        const activePc = pcRef.current;
        if (!activePc) return;

        try {
          await activePc.setRemoteDescription(new RTCSessionDescription(data.sdp));

          // Apply pending candidates
          while (pendingIceCandidatesRef.current.length > 0) {
            const candidate = pendingIceCandidatesRef.current.shift();
            if (candidate) {
              await activePc.addIceCandidate(new RTCIceCandidate(candidate));
            }
          }
        } catch (err) {
          console.error('[WebRTC] Error handling answer:', err);
        }
      });

      socket.on('ice-candidate', async (data: { sender: string; candidate: RTCIceCandidateInit }) => {
        const activePc = pcRef.current;
        if (!activePc) return;

        try {
          if (activePc.remoteDescription && activePc.remoteDescription.type) {
            await activePc.addIceCandidate(new RTCIceCandidate(data.candidate));
          } else {
            pendingIceCandidatesRef.current.push(data.candidate);
          }
        } catch (err) {
          console.error('[WebRTC] Error adding ICE candidate:', err);
        }
      });

      socket.on('peer-left', (data: SignalingPeerLeftPayload) => {
        console.log(`[Signaling] Peer ${data.peerId} left the consultation.`);
        activePeerIdRef.current = null;
        setPeerInfo(null);
        setConnectionStatus('waiting-peer');
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = null;
        }
        remoteStreamRef.current = null;
        stopSnapshotLoop();
      });

      // Live Chat Relay Listener
      socket.on('chat-message', (message: ChatMessage) => {
        console.log('[Signaling] Received live chat message over Socket.IO relay:', message);
        addChatMessage({
          ...message,
          isSelf: false,
        });
      });

      // Listen for session replacement
      socket.on('superseded', (data: { message?: string }) => {
        console.warn('[Signaling] Consultation session superseded by a new connection:', data?.message);
      });

      // Obtain stable authenticated or persisted userId from per-tab store / sessionStorage
      const storeUser = useAppStore.getState().currentUser;
      const storedAuth = getStoredAuthState();
      const activeUser = storeUser || storedAuth.currentUser;

      const effectiveUserId =
        activeUser?.id ||
        storedAuth.user?.id ||
        `anon-${Math.random().toString(36).slice(2, 9)}`;

      // Join the consultation signaling room with distinct userId
      socket.emit('join-room', {
        roomId,
        userId: effectiveUserId,
        role: activeUser?.role || 'patient',
        userName:
          activeUser?.name ||
          (activeUser?.role === 'doctor' ? 'Dr. Clinical Provider' : 'Patient User'),
      });
    };

    startConsultation();

    return () => {
      isCancelled = true;
      const socket = getSocket();
      socket.off('connect');
      socket.off('connect_error');
      socket.off('room-full');
      socket.off('superseded');
      socket.off('room-joined');
      socket.off('peer-joined');
      socket.off('offer');
      socket.off('answer');
      socket.off('ice-candidate');
      socket.off('peer-left');
      socket.off('chat-message');
      socket.off('notes-updated');
      socket.off('clinical-notes-sync');
      socket.off('consultation-ended');
      cleanupCall(true);
    };
  }, [roomId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Microphone Track Toggle
  const toggleAudio = useCallback(() => {
    const currentlyMuted = useAppStore.getState().isAudioMuted;
    const willBeEnabled = currentlyMuted;
    storeToggleAudio();
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = willBeEnabled;
      });
      console.log(`[Media] Microphone toggled. Enabled: ${willBeEnabled}`);
    }
  }, [storeToggleAudio]);

  // Camera Track Toggle
  const toggleVideo = useCallback(() => {
    const currentlyMuted = useAppStore.getState().isVideoMuted;
    const willBeEnabled = currentlyMuted;
    isVideoMutedRef.current = !willBeEnabled;
    storeToggleVideo();
    if (localStreamRef.current) {
      localStreamRef.current.getVideoTracks().forEach((track) => {
        track.enabled = willBeEnabled;
      });
    }
    if (peerVideoTrackRef.current) {
      peerVideoTrackRef.current.enabled =
        willBeEnabled && !isLowBandwidthModeRef.current && !isSimulatingLowBandwidthRef.current;
    }
    console.log(`[Media] Camera toggled. Enabled: ${willBeEnabled}`);
  }, [storeToggleVideo]);

  // Toggle Low-Bandwidth Simulation (<300 kbps) for Testing / Demonstrations
  const toggleLowBandwidthSimulation = useCallback(() => {
    if (!isSimulatingLowBandwidthRef.current) {
      console.log('[Adaptive Engine] Simulation activated: forcing LOW BANDWIDTH mode (< 300 kbps)');
      isSimulatingLowBandwidthRef.current = true;
      isLowBandwidthModeRef.current = true;
      setIsSimulatingLowBandwidth(true);
      setLowBandwidthMode(true);
      setAdaptiveTier('LOW_BANDWIDTH');

      setNetworkStats({
        bitrateKbps: 180,
        packetLossPercent: 4.8,
        fps: 0,
      });

      // Suspend WebRTC continuous video streaming to conserve bandwidth
      // The camera hardware remains active so diagnostic snapshots capture real frames!
      if (peerVideoTrackRef.current) {
        peerVideoTrackRef.current.enabled = false;
      }

      startSnapshotLoop();
    } else {
      console.log('[Adaptive Engine] Simulation deactivated: restoring REAL telemetry');
      isSimulatingLowBandwidthRef.current = false;
      isLowBandwidthModeRef.current = false;
      setIsSimulatingLowBandwidth(false);
      setLowBandwidthMode(false);
      setAdaptiveTier('HD_VIDEO');

      setNetworkStats({
        bitrateKbps: 840,
        packetLossPercent: 0.1,
        fps: 30,
      });

      // Restore WebRTC video streaming if user hasn't explicitly muted camera
      if (peerVideoTrackRef.current && !isVideoMutedRef.current) {
        peerVideoTrackRef.current.enabled = true;
      }

      stopSnapshotLoop();
    }
  }, [
    setLowBandwidthMode,
    setAdaptiveTier,
    setNetworkStats,
    startSnapshotLoop,
    stopSnapshotLoop,
  ]);



  // Real-time Chat over WebRTC DataChannel + Socket.IO Relay
  const sendChatMessage = useCallback(
    (message: ChatMessage) => {
      // 1. Direct WebRTC RTCDataChannel transmission (P2P zero latency)
      const dc = dataChannelRef.current;
      if (dc && dc.readyState === 'open') {
        try {
          dc.send(
            JSON.stringify({
              type: 'chat-message',
              message,
            })
          );
          console.log('[WebRTC] Dispatched chat message over RTCDataChannel');
        } catch (err) {
          console.warn('[WebRTC] RTCDataChannel chat send error:', err);
        }
      }

      // 2. Also emit over Socket.IO signaling relay for instant guaranteed fallback
      const socket = getSocket();
      if (socket && socket.connected) {
        socket.emit('chat-message', {
          roomId,
          message,
        });
        console.log('[Signaling] Emitted chat message to signaling room');
      }
    },
    [roomId]
  );

  return {
    permissionError,
    signalingError,
    isSimulatingLowBandwidth,
    toggleAudio,
    toggleVideo,
    toggleLowBandwidthSimulation,
    captureAndSendSnapshot,
    syncClinicalNotes,
    sendChatMessage,
    notifyEndConsultation,
    endCall: cleanupCall,
    connectionStatus,
    adaptiveTier,
    isLowBandwidthMode,
    networkStats,
  };
}
