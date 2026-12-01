import { io, Socket } from 'socket.io-client';
import { getSignalingUrl } from './webrtcConfig';

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) {
    const url = getSignalingUrl();
    console.log(`[Socket] Initializing signaling socket to ${url}`);
    socket = io(url, {
      autoConnect: false,
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 20000,
      transports: ['websocket', 'polling'],
    });

    socket.on('connect', () => {
      console.log(`[Socket] Connected to signaling server with ID: ${socket?.id}`);
    });

    socket.on('connect_error', (err) => {
      console.warn(`[Socket] Connection error to signaling server:`, err.message);
    });

    socket.on('disconnect', (reason) => {
      console.log(`[Socket] Disconnected from signaling server (${reason})`);
    });
  }

  return socket;
}

export function connectSocket(): Socket {
  const s = getSocket();
  if (!s.connected) {
    s.connect();
  }
  return s;
}

export function disconnectSocket(): void {
  if (socket) {
    if (socket.connected) {
      socket.disconnect();
    }
    socket = null;
  }
}
