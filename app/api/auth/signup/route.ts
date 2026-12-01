import { NextResponse } from 'next/server';
import { createLocalUser } from '@/lib/localDb';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { email, password, full_name, role, phone } = body || {};

    const result = createLocalUser({
      email: String(email || ''),
      password: String(password || ''),
      full_name: String(full_name || ''),
      role: role === 'doctor' ? 'doctor' : 'patient',
      phone: phone ? String(phone) : '',
    });

    if (result.error || !result.user) {
      return NextResponse.json(
        { error: result.error || 'Failed to register user.' },
        { status: 400 }
      );
    }

    return NextResponse.json({ user: result.user }, { status: 201 });
  } catch (err) {
    console.error('[API /auth/signup] Error:', err);
    return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
  }
}
