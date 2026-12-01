import { NextResponse } from 'next/server';
import {
  listLocalSessions,
  getLocalSessionByRoomCode,
  createLocalSession,
} from '@/lib/localDb';
import type { UserRole } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const roomCode = searchParams.get('roomCode');
    if (roomCode) {
      const session = getLocalSessionByRoomCode(roomCode);
      return NextResponse.json({ session });
    }

    const userId = searchParams.get('userId');
    const roleParam = searchParams.get('role');
    const role = roleParam === 'doctor' || roleParam === 'patient' ? (roleParam as UserRole) : null;

    const sessions = listLocalSessions({ userId, role });
    return NextResponse.json({ sessions });
  } catch (err) {
    console.error('[API /sessions GET] Error:', err);
    return NextResponse.json({ error: 'Failed to fetch sessions.' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      room_code,
      title,
      chief_complaint,
      doctor_id,
      patient_id,
      created_by,
      scheduled_at,
      is_open,
    } = body || {};

    const result = createLocalSession({
      room_code,
      title,
      chief_complaint,
      doctor_id,
      patient_id,
      created_by,
      scheduled_at,
      is_open,
    });

    if (result.error || !result.session) {
      return NextResponse.json(
        { error: result.error || 'Failed to create session.' },
        { status: 400 }
      );
    }

    return NextResponse.json({ session: result.session }, { status: 201 });
  } catch (err) {
    console.error('[API /sessions POST] Error:', err);
    return NextResponse.json({ error: 'Invalid session payload.' }, { status: 400 });
  }
}
