import { NextResponse } from 'next/server';
import {
  getLocalSessionByRoomCode,
  updateLocalSession,
  deleteLocalSession,
} from '@/lib/localDb';

export async function GET(
  _req: Request,
  context: { params: { roomId: string } }
) {
  try {
    const session = getLocalSessionByRoomCode(context.params.roomId);
    if (!session) {
      return NextResponse.json({ error: 'Session not found.' }, { status: 404 });
    }
    return NextResponse.json({ session });
  } catch (err) {
    console.error('[API /sessions/[roomId] GET] Error:', err);
    return NextResponse.json({ error: 'Failed to load session.' }, { status: 500 });
  }
}

export async function PATCH(
  req: Request,
  context: { params: { roomId: string } }
) {
  try {
    const body = await req.json();
    const updated = updateLocalSession(context.params.roomId, body || {});
    return NextResponse.json({ session: updated });
  } catch (err) {
    console.error('[API /sessions/[roomId] PATCH] Error:', err);
    return NextResponse.json({ error: 'Failed to update session.' }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  context: { params: { roomId: string } }
) {
  try {
    const deleted = deleteLocalSession(context.params.roomId);
    if (!deleted) {
      return NextResponse.json({ error: 'Session not found.' }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[API /sessions/[roomId] DELETE] Error:', err);
    return NextResponse.json({ error: 'Failed to delete session.' }, { status: 500 });
  }
}
