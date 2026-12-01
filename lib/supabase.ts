import { createClient } from '@supabase/supabase-js';

export type UserRole = 'doctor' | 'patient';
export type ConsultationStatus = 'scheduled' | 'in_progress' | 'completed' | 'cancelled';

export interface Profile {
  id: string;
  email?: string | null;
  phone?: string | null;
  role: UserRole;
  full_name: string | null;
  avatar_url: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface PrescriptionItem {
  id: string;
  medication: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions?: string;
}

export interface NetworkCallSummary {
  durationSeconds: number;
  lowBandwidthSeconds: number;
  snapshotsCaptured: number;
  avgBitrateKbps: number;
  maxPacketLossPercent: number;
}

export interface Consultation {
  id: string;
  room_code: string;
  title?: string | null;
  doctor_id: string | null;
  patient_id: string | null;
  created_by?: string | null;
  is_open?: boolean;
  status: ConsultationStatus;
  scheduled_at: string;
  notes?: string | null;
  chief_complaint?: string | null;
  clinical_observations?: string | null;
  prescriptions?: PrescriptionItem[] | null;
  follow_up_advice?: string | null;
  snapshot_urls?: string[] | null;
  network_summary?: NetworkCallSummary | null;
  completed_at?: string | null;
  created_at?: string;
  updated_at?: string;
  doctor?: Profile | null;
  patient?: Profile | null;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value?: string | null): boolean {
  return Boolean(value && UUID_REGEX.test(value));
}

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          email: string | null;
          phone: string | null;
          role: UserRole;
          full_name: string | null;
          avatar_url: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email?: string | null;
          phone?: string | null;
          role?: UserRole;
          full_name?: string | null;
          avatar_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          email?: string | null;
          phone?: string | null;
          role?: UserRole;
          full_name?: string | null;
          avatar_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      consultations: {
        Row: {
          id: string;
          room_code: string;
          doctor_id: string | null;
          patient_id: string | null;
          status: ConsultationStatus;
          scheduled_at: string;
          notes: string | null;
          chief_complaint: string | null;
          clinical_observations: string | null;
          prescriptions: any;
          follow_up_advice: string | null;
          snapshot_urls: string[] | null;
          network_summary: any;
          completed_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          room_code: string;
          doctor_id?: string | null;
          patient_id?: string | null;
          status?: ConsultationStatus;
          scheduled_at?: string;
          notes?: string | null;
          chief_complaint?: string | null;
          clinical_observations?: string | null;
          prescriptions?: any;
          follow_up_advice?: string | null;
          snapshot_urls?: string[] | null;
          network_summary?: any;
          completed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          room_code?: string;
          doctor_id?: string | null;
          patient_id?: string | null;
          status?: ConsultationStatus;
          scheduled_at?: string;
          notes?: string | null;
          chief_complaint?: string | null;
          clinical_observations?: string | null;
          prescriptions?: any;
          follow_up_advice?: string | null;
          snapshot_urls?: string[] | null;
          network_summary?: any;
          completed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: {
      user_role: UserRole;
      consultation_status: ConsultationStatus;
    };
    CompositeTypes: Record<string, never>;
  };
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key';

export const isSupabaseConfigured = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL && 
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
  process.env.NEXT_PUBLIC_SUPABASE_URL !== 'https://placeholder.supabase.co'
);

if (!isSupabaseConfigured && typeof window !== 'undefined') {
  console.warn(
    '[PulseCare Supabase] Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY in environment variables. Falling back to local demonstration session mode.'
  );
}

export const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
