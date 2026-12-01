export const WEBRTC_CONFIG = {
  // Bandwidth thresholds for adaptive engine (in kbps)
  LOW_BANDWIDTH_THRESHOLD_KBPS: 300,
  RECOVERY_THRESHOLD_KBPS: 450,
  CONSECUTIVE_SAMPLES_THRESHOLD: 3,

  // Snapshot capture frequency during low bandwidth
  SNAPSHOT_INTERVAL_MS: 6000,

  // Maximum buffer backpressure for RTCDataChannel (64 KB)
  MAX_DATA_CHANNEL_BUFFERED_AMOUNT: 65536,

  // Video capture constraints
  MEDIA_CONSTRAINTS: {
    video: {
      width: { ideal: 1280, max: 1920 },
      height: { ideal: 720, max: 1080 },
      frameRate: { ideal: 30, max: 30 },
    },
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  },

  // Fallback constraints if high resolution fails
  FALLBACK_CONSTRAINTS: {
    video: true,
    audio: true,
  },
};

export function getIceServers(): RTCIceServer[] {
  const iceServers: RTCIceServer[] = [];

  const envStun = process.env.NEXT_PUBLIC_STUN_SERVER;
  if (envStun) {
    iceServers.push({ urls: envStun });
  } else {
    // High-availability public Google STUN fallbacks
    iceServers.push(
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' }
    );
  }

  const envTurn = process.env.NEXT_PUBLIC_TURN_SERVER;
  const turnUsername = process.env.NEXT_PUBLIC_TURN_USERNAME;
  const turnCredential = process.env.NEXT_PUBLIC_TURN_CREDENTIAL;

  if (envTurn && turnUsername && turnCredential) {
    iceServers.push({
      urls: envTurn,
      username: turnUsername,
      credential: turnCredential,
    });
  }

  return iceServers;
}

export function getSignalingUrl(): string {
  if (process.env.NEXT_PUBLIC_SIGNALING_URL) {
    return process.env.NEXT_PUBLIC_SIGNALING_URL;
  }
  if (typeof window !== 'undefined') {
    // If the browser is running on localhost, default to port 3001
    const { hostname } = window.location;
    return `http://${hostname}:3001`;
  }
  return 'http://localhost:3001';
}
