import { NextResponse } from 'next/server';
import { listLocalUsers } from '@/lib/localDb';
import type { UserRole } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const roleParam = searchParams.get('role');
    const role: UserRole | undefined =
      roleParam === 'doctor' || roleParam === 'patient' ? roleParam : undefined;
    const users = listLocalUsers(role);
    return NextResponse.json({ users });
  } catch (err) {
    console.error('[API /auth/users] Error:', err);
    return NextResponse.json({ error: 'Failed to list users.' }, { status: 500 });
  }
}
