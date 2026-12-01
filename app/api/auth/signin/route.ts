import { NextResponse } from 'next/server';
import { authenticateLocalUser } from '@/lib/localDb';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { email, password } = body || {};

    const result = authenticateLocalUser(String(email || ''), String(password || ''));
    if (result.error || !result.user) {
      return NextResponse.json(
        { error: result.error || 'Invalid credentials.' },
        { status: 401 }
      );
    }

    return NextResponse.json({ user: result.user });
  } catch (err) {
    console.error('[API /auth/signin] Error:', err);
    return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
  }
}
