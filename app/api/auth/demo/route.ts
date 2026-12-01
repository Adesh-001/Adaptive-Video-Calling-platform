import { NextResponse } from 'next/server';
import { getDemoLocalUser } from '@/lib/localDb';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const role = body?.role === 'doctor' ? 'doctor' : 'patient';
    const user = getDemoLocalUser(role);
    return NextResponse.json({ user });
  } catch (err) {
    console.error('[API /auth/demo] Error:', err);
    return NextResponse.json({ error: 'Failed to initialize demo user.' }, { status: 500 });
  }
}
