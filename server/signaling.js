/**
 * PulseCare Telemedicine — WebRTC Socket.IO Signaling Server
 * Coordinates peer connection establishment, SDP offer/answer exchange,
 * and ICE candidates between 2 participants per clinical consultation room.
 * Media (Audio/Video/DataChannel) flows direct peer-to-peer.
 *
 * Identity-Aware Socket Management:
 * - Tracks participants by unique userId to allow seamless page refreshes
 * - Automatically supersedes and cleans up stale sockets on reconnection
 * - Enforces 2-participant limit strictly for DISTINCT user IDs
 */

const http = require('http');
const { Server } = require('socket.io');

const PORT = process.env.PORT || process.env.SIGNALING_PORT || 3001;

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', service: 'pulsecare-signaling', timestamp: Date.now() }));
    return;
  }
  if (req.url === '/stats') {
    const stats = [];
    for (const [roomId, participants] of rooms.entries()) {
      stats.push({
        roomId,
        distinctUsersCount: participants.size,
        participants: Array.from(participants.values()).map((p) => ({
          userId: p.userId,
          socketId: p.socketId,
          role: p.role,
          userName: p.userName,
          joinedAt: p.joinedAt,
        })),
      });
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ activeRooms: rooms.size, rooms: stats }));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('PulseCare Signaling Server Active');
});

const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
  pingTimeout: 30000,
  pingInterval: 10000,
});

// Room state storage: roomId -> Map<userId, { userId, socketId, role, userName, joinedAt }>
const rooms = new Map();
// Socket to rooms mapping: socketId -> Set<roomId>
const socketRooms = new Map();
// Socket to userId mapping: socketId -> userId
const socketUserMap = new Map();

io.on('connection', (socket) => {
  console.log(`[Signaling] Socket connected: ${socket.id}`);
  socketRooms.set(socket.id, new Set());

  // Join consultation room with identity-aware socket replacement
  socket.on('join-room', (payload) => {
    try {
      const { roomId, userId, role = 'patient', userName = 'Participant' } = payload || {};

      if (!roomId) {
        socket.emit('error', { message: 'roomId is required' });
        return;
      }

      if (!userId) {
        console.warn(`[Signaling] Rejecting socket ${socket.id}: userId is required`);
        socket.emit('error', { message: 'userId is required to join consultation room' });
        return;
      }

      const cleanUserId = String(userId).trim();
      if (!cleanUserId) {
        socket.emit('error', { message: 'userId cannot be empty' });
        return;
      }

      let roomParticipants = rooms.get(roomId);
      if (!roomParticipants) {
        roomParticipants = new Map();
        rooms.set(roomId, roomParticipants);
      }

      // Check if this user is already in the room (e.g. page refresh, network reconnect)
      const existingParticipant = roomParticipants.get(cleanUserId);

      if (existingParticipant) {
        const oldSocketId = existingParticipant.socketId;
        if (oldSocketId && oldSocketId !== socket.id) {
          console.log(
            `[Signaling] User "${cleanUserId}" reconnecting to room "${roomId}". Replacing stale socket ${oldSocketId} with new socket ${socket.id}.`
          );

          // Retrieve stale socket if still open
          const oldSocket = io.sockets.sockets.get(oldSocketId);
          if (oldSocket) {
            oldSocket.leave(roomId);
            socketRooms.get(oldSocketId)?.delete(roomId);
            oldSocket.emit('superseded', {
              message: 'Consultation session replaced by a new connection (page refresh or new tab).',
              roomId,
            });
            oldSocket.disconnect(true);
          } else {
            socketRooms.get(oldSocketId)?.delete(roomId);
          }
        }
      } else {
        // Enforce strict 2-participant limit ONLY for distinct user IDs
        if (roomParticipants.size >= 2) {
          console.warn(
            `[Signaling] Room ${roomId} has reached max capacity of 2 distinct participants. Rejecting user ${cleanUserId} (socket ${socket.id})`
          );
          socket.emit('room-full', {
            error: 'ROOM_FULL',
            message: 'The consultation room has reached its maximum capacity of 2 participants.',
            roomId,
          });
          return;
        }
      }

      // Collect existing distinct peers in the room before storing/updating this user
      const existingPeers = [];
      for (const [pUserId, peerData] of roomParticipants.entries()) {
        if (pUserId !== cleanUserId) {
          existingPeers.push(peerData);
        }
      }

      // Store/replace participant in room state
      const participant = {
        userId: cleanUserId,
        socketId: socket.id,
        role,
        userName,
        joinedAt: Date.now(),
      };
      roomParticipants.set(cleanUserId, participant);
      socketRooms.get(socket.id)?.add(roomId);
      socketUserMap.set(socket.id, cleanUserId);

      socket.join(roomId);

      console.log(
        `[Signaling] ${userName} (${role}, user: ${cleanUserId}, socket: ${socket.id}) joined room: ${roomId}. Total distinct users: ${roomParticipants.size}`
      );

      // If a peer is already waiting, the joining user initiates the WebRTC offer
      const isInitiator = existingPeers.length > 0;
      socket.emit('room-joined', {
        roomId,
        socketId: socket.id,
        isInitiator,
        peers: existingPeers,
      });

      // Notify existing peer(s) that a participant has entered/reconnected
      socket.to(roomId).emit('peer-joined', {
        peer: participant,
      });
    } catch (err) {
      console.error('[Signaling] Error in join-room handler:', err);
    }
  });

  // Relay SDP Offer
  socket.on('offer', (data) => {
    try {
      const { target, sdp } = data || {};
      if (!target || !sdp) return;
      console.log(`[Signaling] Relaying offer from ${socket.id} -> ${target}`);
      io.to(target).emit('offer', {
        sender: socket.id,
        sdp,
      });
    } catch (err) {
      console.error('[Signaling] Error in offer handler:', err);
    }
  });

  // Relay SDP Answer
  socket.on('answer', (data) => {
    try {
      const { target, sdp } = data || {};
      if (!target || !sdp) return;
      console.log(`[Signaling] Relaying answer from ${socket.id} -> ${target}`);
      io.to(target).emit('answer', {
        sender: socket.id,
        sdp,
      });
    } catch (err) {
      console.error('[Signaling] Error in answer handler:', err);
    }
  });

  // Relay ICE Candidate
  socket.on('ice-candidate', (data) => {
    try {
      const { target, candidate } = data || {};
      if (!target || !candidate) return;
      io.to(target).emit('ice-candidate', {
        sender: socket.id,
        candidate,
      });
    } catch (err) {
      console.error('[Signaling] Error in ice-candidate handler:', err);
    }
  });

  // Relay Chat Message
  socket.on('chat-message', (data) => {
    try {
      const { roomId, message } = data || {};
      if (!roomId || !message) return;
      console.log(`[Signaling] Relaying chat message from ${socket.id} in room ${roomId}`);
      socket.to(roomId).emit('chat-message', message);
    } catch (err) {
      console.error('[Signaling] Error in chat-message handler:', err);
    }
  });

  // Relay Live Clinical Notes & Prescription Sync (Supports both 'relay-notes' and 'clinical-notes-sync')
  const handleClinicalNotesRelay = (data) => {
    try {
      const { roomId, notes } = data || {};
      if (!roomId || !notes) return;
      console.log(`[Signaling] Relaying clinical notes from ${socket.id} in room ${roomId}`);
      socket.to(roomId).emit('notes-updated', notes);
      socket.to(roomId).emit('clinical-notes-sync', notes);
    } catch (err) {
      console.error('[Signaling] Error in clinical notes relay handler:', err);
    }
  };

  socket.on('relay-notes', handleClinicalNotesRelay);
  socket.on('clinical-notes-sync', handleClinicalNotesRelay);

  // Relay Consultation Session Ended (Ends call concurrently on both sides)
  socket.on('end-consultation', (data) => {
    try {
      const { roomId, summary } = data || {};
      if (!roomId) return;
      console.log(`[Signaling] Consultation session ended by ${socket.id} in room ${roomId}`);
      socket.to(roomId).emit('consultation-ended', {
        endedBy: socket.id,
        summary,
      });
      handleLeaveRoom(socket, roomId, true);
    } catch (err) {
      console.error('[Signaling] Error in end-consultation handler:', err);
    }
  });

  // Explicit leave room
  socket.on('leave-room', ({ roomId }) => {
    handleLeaveRoom(socket, roomId);
  });

  // Disconnect
  socket.on('disconnect', (reason) => {
    console.log(`[Signaling] Socket disconnected: ${socket.id} (${reason})`);
    const userRooms = socketRooms.get(socket.id);
    if (userRooms) {
      for (const roomId of Array.from(userRooms)) {
        handleLeaveRoom(socket, roomId);
      }
    }
    socketRooms.delete(socket.id);
    socketUserMap.delete(socket.id);
  });
});

function handleLeaveRoom(socket, roomId, silent = false) {
  if (!roomId) return;
  const roomParticipants = rooms.get(roomId);
  if (roomParticipants) {
    // Check if this socket is the current active socket for any participant in this room
    let activeUserId = null;

    for (const [userId, participant] of roomParticipants.entries()) {
      if (participant.socketId === socket.id) {
        activeUserId = userId;
        break;
      }
    }

    if (activeUserId) {
      roomParticipants.delete(activeUserId);
      console.log(
        `[Signaling] User ${activeUserId} (socket ${socket.id}) left room ${roomId}. Remaining distinct users: ${roomParticipants.size}`
      );

      // Notify other peers in this room unless this departure already emitted consultation-ended
      if (!silent) {
        socket.to(roomId).emit('peer-left', {
          peerId: socket.id,
          userId: activeUserId,
        });
      }

      if (roomParticipants.size === 0) {
        rooms.delete(roomId);
        console.log(`[Signaling] Room ${roomId} is now empty and cleaned up.`);
      }
    } else {
      console.log(
        `[Signaling] Socket ${socket.id} left room ${roomId}, but active socket was already updated (replaced by newer connection). Ignoring stale departure.`
      );
    }
  }

  socket.leave(roomId);
  socketRooms.get(socket.id)?.delete(roomId);
  socketUserMap.delete(socket.id);
}

server.listen(PORT, () => {
  console.log(`=======================================================`);
  console.log(`PulseCare WebRTC Signaling Server listening on port ${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/health`);
  console.log(`Live stats:   http://localhost:${PORT}/stats`);
  console.log(`=======================================================`);
});
