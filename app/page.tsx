'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { useAppStore, getStoredAuthState } from '@/lib/store';

export default function Home() {
  const router = useRouter();

  useEffect(() => {
    const checkInitialSession = async () => {
      if (isSupabaseConfigured) {
        try {
          const {
            data: { session: activeSession },
          } = await supabase.auth.getSession();
          if (activeSession) {
            router.replace('/dashboard');
            return;
          }
        } catch {
          // Fall back to local tab session
        }
      }

      const state = useAppStore.getState();
      const stored = getStoredAuthState();

      if (state.session || state.currentUser || stored.session || stored.currentUser) {
        router.replace('/dashboard');
      } else {
        router.replace('/login');
      }
    };

    checkInitialSession();
  }, [router]);

  return (
    <div className="flex h-screen w-full items-center justify-center bg-slate-950 text-slate-100">
      <div className="flex flex-col items-center gap-4 animate-in fade-in duration-300">
        <div className="h-10 w-10 rounded-full border-2 border-sky-500 border-t-transparent animate-spin" />
        <p className="text-xs font-medium text-slate-400 tracking-wide">
          Initializing PulseCare Clinical Engine...
        </p>
      </div>
    </div>
  );
}
