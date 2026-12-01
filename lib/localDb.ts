import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { UserRole, ConsultationStatus, PrescriptionItem, NetworkCallSummary } from './supabase';

export interface LocalUserRecord {
  id: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  full_name: string;
  phone: string;
  avatar_url: string;
  isDemo?: boolean;
  created_at: string;
  updated_at: string;
}

export interface SafeLocalProfile {
  id: string;
  email: string;
  phone: string;
  role: UserRole;
  full_name: string;
  avatar_url: string;
  isDemo?: boolean;
  created_at: string;
  updated_at: string;
}

export interface LocalConsultationRecord {
  id: string;
  room_code: string;
  title: string;
  doctor_id: string | null;
  patient_id: string | null;
  created_by: string | null;
  is_open: boolean;
  status: ConsultationStatus;
  scheduled_at: string;
  notes?: string | null;
  chief_complaint?: string | null;
  clinical_observations?: string | null;
  prescriptions?: PrescriptionItem[];
  follow_up_advice?: string | null;
  snapshot_urls?: string[];
  network_summary?: NetworkCallSummary | null;
  completed_at?: string | null;
  created_at: string;
  updated_at: string;
  doctor?: SafeLocalProfile | null;
  patient?: SafeLocalProfile | null;
}

interface LocalDatabaseSchema {
  users: LocalUserRecord[];
  consultations: LocalConsultationRecord[];
}

const DB_DIR = path.join(process.cwd(), 'data');
const DB_PATH = path.join(DB_DIR, 'pulsecare-local.json');

const DOCTOR_AVATAR =
  'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?auto=format&fit=crop&q=80&w=200';
const PATIENT_AVATAR =
  'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=200';

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function toSafeProfile(user: LocalUserRecord): SafeLocalProfile {
  return {
    id: user.id,
    email: user.email,
    phone: user.phone,
    role: user.role,
    full_name: user.full_name,
    avatar_url: user.avatar_url,
    isDemo: user.isDemo,
    created_at: user.created_at,
    updated_at: user.updated_at,
  };
}

function createInitialDb(): LocalDatabaseSchema {
  const now = new Date().toISOString();
  const inTwoHours = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();

  return {
    users: [
      {
        id: 'demo-doctor-001',
        email: 'dr.jenkins@pulsecare.med',
        passwordHash: hashPassword('demo123'),
        role: 'doctor',
        full_name: 'Dr. Sarah Jenkins',
        phone: '+91 98450 11223',
        avatar_url: DOCTOR_AVATAR,
        isDemo: true,
        created_at: now,
        updated_at: now,
      },
      {
        id: 'demo-patient-001',
        email: 'arun.sharma@pulsecare.med',
        passwordHash: hashPassword('demo123'),
        role: 'patient',
        full_name: 'Arun Sharma',
        phone: '+91 99120 44556',
        avatar_url: PATIENT_AVATAR,
        isDemo: true,
        created_at: now,
        updated_at: now,
      },
    ],
    consultations: [
      {
        id: 'consult-seed-101',
        room_code: 'session-rural-101',
        title: 'Primary Symptoms Review & Real-time Vital Check',
        doctor_id: 'demo-doctor-001',
        patient_id: 'demo-patient-001',
        created_by: 'demo-doctor-001',
        is_open: true,
        status: 'scheduled',
        scheduled_at: now,
        chief_complaint: 'Intermittent fever and mild fatigue for 2 days',
        clinical_observations: '',
        prescriptions: [],
        follow_up_advice: '',
        snapshot_urls: [],
        created_at: now,
        updated_at: now,
      },
      {
        id: 'consult-seed-102',
        room_code: 'session-rural-102',
        title: 'Follow-up Medical Snapshot & Prescription Consultation',
        doctor_id: 'demo-doctor-001',
        patient_id: null,
        created_by: 'demo-doctor-001',
        is_open: true,
        status: 'scheduled',
        scheduled_at: inTwoHours,
        chief_complaint: 'Follow-up wound & vitals inspection',
        clinical_observations: '',
        prescriptions: [],
        follow_up_advice: '',
        snapshot_urls: [],
        created_at: now,
        updated_at: now,
      },
    ],
  };
}

function readDb(): LocalDatabaseSchema {
  if (!fs.existsSync(DB_DIR)) {
    fs.mkdirSync(DB_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_PATH)) {
    const initial = createInitialDb();
    fs.writeFileSync(DB_PATH, JSON.stringify(initial, null, 2), 'utf-8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as LocalDatabaseSchema;
    if (!Array.isArray(parsed.users) || !Array.isArray(parsed.consultations)) {
      throw new Error('Invalid DB structure');
    }
    return parsed;
  } catch {
    const initial = createInitialDb();
    fs.writeFileSync(DB_PATH, JSON.stringify(initial, null, 2), 'utf-8');
    return initial;
  }
}

function writeDb(db: LocalDatabaseSchema): void {
  if (!fs.existsSync(DB_DIR)) {
    fs.mkdirSync(DB_DIR, { recursive: true });
  }
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf-8');
}

function enrichConsultation(
  c: LocalConsultationRecord,
  users: LocalUserRecord[]
): LocalConsultationRecord {
  const doctor = c.doctor_id ? users.find((u) => u.id === c.doctor_id) : undefined;
  const patient = c.patient_id ? users.find((u) => u.id === c.patient_id) : undefined;
  return {
    ...c,
    doctor: doctor ? toSafeProfile(doctor) : null,
    patient: patient ? toSafeProfile(patient) : null,
  };
}

export function createLocalUser(params: {
  email: string;
  password: string;
  full_name: string;
  role: UserRole;
  phone?: string;
}): { user?: SafeLocalProfile; error?: string } {
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanName = params.full_name.trim();
  const role: UserRole = params.role === 'doctor' ? 'doctor' : 'patient';

  if (!cleanName) return { error: 'Full name is required.' };
  if (!cleanEmail || !cleanEmail.includes('@')) return { error: 'Valid email address is required.' };
  if (!params.password || params.password.length < 6) {
    return { error: 'Password must be at least 6 characters.' };
  }

  const db = readDb();
  if (db.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
    return { error: 'An account with this email already exists. Please sign in instead.' };
  }

  const now = new Date().toISOString();
  const newUser: LocalUserRecord = {
    id: crypto.randomUUID(),
    email: cleanEmail,
    passwordHash: hashPassword(params.password),
    role,
    full_name: cleanName,
    phone: params.phone?.trim() || '',
    avatar_url: role === 'doctor' ? DOCTOR_AVATAR : PATIENT_AVATAR,
    isDemo: false,
    created_at: now,
    updated_at: now,
  };

  db.users.push(newUser);
  writeDb(db);
  return { user: toSafeProfile(newUser) };
}

export function authenticateLocalUser(
  email: string,
  password: string
): { user?: SafeLocalProfile; error?: string } {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password) {
    return { error: 'Email and password are required.' };
  }

  const db = readDb();
  const found = db.users.find((u) => u.email.toLowerCase() === cleanEmail);
  if (!found) {
    return { error: 'No account found with that email. Create an account or use Demo login.' };
  }

  if (!verifyPassword(password, found.passwordHash)) {
    return { error: 'Incorrect password. Please check your credentials and try again.' };
  }

  return { user: toSafeProfile(found) };
}

export function getDemoLocalUser(role: UserRole): SafeLocalProfile {
  const db = readDb();
  const targetId = role === 'doctor' ? 'demo-doctor-001' : 'demo-patient-001';
  let user = db.users.find((u) => u.id === targetId);
  if (!user) {
    const initial = createInitialDb();
    user = initial.users.find((u) => u.id === targetId)!;
    db.users.push(user);
    writeDb(db);
  }
  return toSafeProfile(user);
}

export function listLocalUsers(role?: UserRole): SafeLocalProfile[] {
  const db = readDb();
  const filtered = role ? db.users.filter((u) => u.role === role) : db.users;
  return filtered.map(toSafeProfile);
}

export function listLocalSessions(params?: {
  userId?: string | null;
  role?: UserRole | null;
}): LocalConsultationRecord[] {
  const db = readDb();
  const userId = params?.userId;

  const matching = userId
    ? db.consultations.filter(
        (c) =>
          c.doctor_id === userId ||
          c.patient_id === userId ||
          c.created_by === userId ||
          c.is_open
      )
    : db.consultations;

  return matching
    .map((c) => enrichConsultation(c, db.users))
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

export function getLocalSessionByRoomCode(roomCode: string): LocalConsultationRecord | null {
  const cleanRoom = roomCode.trim();
  const db = readDb();
  const found = db.consultations.find((c) => c.room_code === cleanRoom);
  return found ? enrichConsultation(found, db.users) : null;
}

export function sanitizeRoomCode(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned || `pulse-${Math.floor(1000 + Math.random() * 9000)}`;
}

export function createLocalSession(params: {
  room_code?: string;
  title?: string;
  chief_complaint?: string;
  doctor_id?: string | null;
  patient_id?: string | null;
  created_by?: string | null;
  scheduled_at?: string;
  is_open?: boolean;
}): { session?: LocalConsultationRecord; error?: string } {
  const db = readDb();
  const roomCode = params.room_code
    ? sanitizeRoomCode(params.room_code)
    : `pulse-${Math.floor(1000 + Math.random() * 9000)}`;

  if (db.consultations.some((c) => c.room_code === roomCode)) {
    return { error: `Room code "${roomCode}" already exists. Choose a different room code.` };
  }

  const now = new Date().toISOString();
  const isOpen = params.is_open ?? (!params.doctor_id || !params.patient_id);

  const created: LocalConsultationRecord = {
    id: crypto.randomUUID(),
    room_code: roomCode,
    title: params.title?.trim() || 'Telemedicine Consultation',
    doctor_id: params.doctor_id || null,
    patient_id: params.patient_id || null,
    created_by: params.created_by || null,
    is_open: isOpen,
    status: 'scheduled',
    scheduled_at: params.scheduled_at || now,
    chief_complaint: params.chief_complaint?.trim() || '',
    clinical_observations: '',
    prescriptions: [],
    follow_up_advice: '',
    snapshot_urls: [],
    created_at: now,
    updated_at: now,
  };

  db.consultations.unshift(created);
  writeDb(db);
  return { session: enrichConsultation(created, db.users) };
}

export function updateLocalSession(
  roomCode: string,
  updates: Partial<LocalConsultationRecord>
): LocalConsultationRecord {
  const cleanRoom = roomCode.trim();
  const db = readDb();
  const idx = db.consultations.findIndex((c) => c.room_code === cleanRoom);
  const now = new Date().toISOString();

  if (idx === -1) {
    const created: LocalConsultationRecord = {
      id: crypto.randomUUID(),
      room_code: cleanRoom,
      title: updates.title || 'Ad-hoc Telemedicine Consultation',
      doctor_id: updates.doctor_id ?? null,
      patient_id: updates.patient_id ?? null,
      created_by: updates.created_by ?? null,
      is_open: updates.is_open ?? true,
      status: updates.status || 'in_progress',
      scheduled_at: updates.scheduled_at || now,
      chief_complaint: updates.chief_complaint ?? '',
      clinical_observations: updates.clinical_observations ?? '',
      prescriptions: updates.prescriptions ?? [],
      follow_up_advice: updates.follow_up_advice ?? '',
      snapshot_urls: updates.snapshot_urls ?? [],
      network_summary: updates.network_summary ?? null,
      completed_at: updates.completed_at ?? null,
      created_at: now,
      updated_at: now,
    };
    db.consultations.unshift(created);
    writeDb(db);
    return enrichConsultation(created, db.users);
  }

  const existing = db.consultations[idx];
  const updated: LocalConsultationRecord = {
    ...existing,
    ...updates,
    doctor_id: updates.doctor_id !== undefined ? updates.doctor_id || existing.doctor_id : existing.doctor_id,
    patient_id: updates.patient_id !== undefined ? updates.patient_id || existing.patient_id : existing.patient_id,
    room_code: existing.room_code,
    id: existing.id,
    updated_at: now,
  };

  db.consultations[idx] = updated;
  writeDb(db);
  return enrichConsultation(updated, db.users);
}

export function deleteLocalSession(roomCode: string): boolean {
  const cleanRoom = roomCode.trim();
  const db = readDb();
  const before = db.consultations.length;
  db.consultations = db.consultations.filter((c) => c.room_code !== cleanRoom);
  if (db.consultations.length !== before) {
    writeDb(db);
    return true;
  }
  return false;
}
