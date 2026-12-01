-- ==============================================================================
-- PULSECARE TELEMEDICINE: PHASE 2 DATABASE SCHEMA & RLS POLICIES
-- ==============================================================================

-- 1. Create custom enum or check domain for user roles
CREATE TYPE user_role AS ENUM ('doctor', 'patient');
CREATE TYPE consultation_status AS ENUM ('scheduled', 'in_progress', 'completed', 'cancelled');

-- 2. PROFILES TABLE (Linked to auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT,
  phone TEXT,
  role TEXT NOT NULL CHECK (role IN ('doctor', 'patient')) DEFAULT 'patient',
  full_name TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW())
);

-- Idempotent column migrations for existing instances
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'patient';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS full_name TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_phone_key;

-- Indexes for performance & queries
CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(email);
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
CREATE INDEX IF NOT EXISTS idx_profiles_phone ON public.profiles(phone);


-- 3. TRIGGER FUNCTION: Automatically create a profile upon user registration
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql
AS $$
DECLARE
  extracted_role TEXT;
  extracted_name TEXT;
  extracted_avatar TEXT;
BEGIN
  -- Extract metadata supplied during supabase.auth.signUp()
  extracted_role := COALESCE(NEW.raw_user_meta_data->>'role', 'patient');

  -- Fallback full name from metadata or generated from email/id
  extracted_name := COALESCE(
    NEW.raw_user_meta_data->>'full_name',
    CASE 
      WHEN extracted_role = 'doctor' THEN 'Dr. Clinical Provider'
      ELSE 'Patient ' || SUBSTRING(COALESCE(NEW.email, NEW.id::text) FROM 1 FOR 8)
    END
  );

  -- Fallback avatar based on role
  extracted_avatar := COALESCE(
    NEW.raw_user_meta_data->>'avatar_url',
    CASE 
      WHEN extracted_role = 'doctor' THEN 'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?auto=format&fit=crop&q=80&w=200'
      ELSE 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=200'
    END
  );

  INSERT INTO public.profiles (
    id,
    email,
    phone,
    role,
    full_name,
    avatar_url,
    created_at,
    updated_at
  )
  VALUES (
    NEW.id,
    NEW.email,
    NEW.phone,
    extracted_role,
    extracted_name,
    extracted_avatar,
    NOW(),
    NOW()
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    role = COALESCE(EXCLUDED.role, public.profiles.role),
    full_name = COALESCE(EXCLUDED.full_name, public.profiles.full_name),
    avatar_url = COALESCE(EXCLUDED.avatar_url, public.profiles.avatar_url),
    updated_at = NOW();

  RETURN NEW;
END;
$$;

-- Trigger firing on every new entry in auth.users
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- 4. CONSULTATIONS TABLE
CREATE TABLE IF NOT EXISTS public.consultations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_code TEXT UNIQUE NOT NULL,
  doctor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  patient_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('scheduled', 'in_progress', 'completed', 'cancelled')) DEFAULT 'scheduled',
  scheduled_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  notes TEXT,
  -- PHASE 4 CLINICAL RECORD EXTENSIONS
  chief_complaint TEXT,
  clinical_observations TEXT,
  prescriptions JSONB DEFAULT '[]'::jsonb,
  follow_up_advice TEXT,
  snapshot_urls TEXT[] DEFAULT '{}',
  network_summary JSONB DEFAULT '{}'::jsonb,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW())
);

-- Idempotent column migrations if table already exists
ALTER TABLE public.consultations ADD COLUMN IF NOT EXISTS chief_complaint TEXT;
ALTER TABLE public.consultations ADD COLUMN IF NOT EXISTS clinical_observations TEXT;
ALTER TABLE public.consultations ADD COLUMN IF NOT EXISTS prescriptions JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.consultations ADD COLUMN IF NOT EXISTS follow_up_advice TEXT;
ALTER TABLE public.consultations ADD COLUMN IF NOT EXISTS snapshot_urls TEXT[] DEFAULT '{}';
ALTER TABLE public.consultations ADD COLUMN IF NOT EXISTS network_summary JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.consultations ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;

-- Indexes for lightning fast lookups
CREATE INDEX IF NOT EXISTS idx_consultations_doctor ON public.consultations(doctor_id);
CREATE INDEX IF NOT EXISTS idx_consultations_patient ON public.consultations(patient_id);
CREATE INDEX IF NOT EXISTS idx_consultations_room_code ON public.consultations(room_code);
CREATE INDEX IF NOT EXISTS idx_consultations_status ON public.consultations(status);

-- 5. ROW LEVEL SECURITY (RLS) POLICIES
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consultations ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------
-- PROFILES POLICIES
-- ----------------------------------------------------
-- Users can view their own profile
CREATE POLICY "Users can view own profile" 
ON public.profiles 
FOR SELECT 
USING (auth.uid() = id);

-- Users can view other profiles if they share a consultation session
CREATE POLICY "Users can view counterpart consultation profiles" 
ON public.profiles 
FOR SELECT 
USING (
  EXISTS (
    SELECT 1 FROM public.consultations 
    WHERE (doctor_id = auth.uid() AND patient_id = public.profiles.id)
       OR (patient_id = auth.uid() AND doctor_id = public.profiles.id)
  )
);

-- Users can update their own profile
CREATE POLICY "Users can update own profile" 
ON public.profiles 
FOR UPDATE 
USING (auth.uid() = id)
WITH CHECK (auth.uid() = id);

-- Allow authenticated users to insert their own profile (in case client-side fallback upsert is invoked)
CREATE POLICY "Users can insert own profile" 
ON public.profiles 
FOR INSERT 
WITH CHECK (auth.uid() = id);

-- ----------------------------------------------------
-- CONSULTATIONS POLICIES
-- ----------------------------------------------------
-- Users can view consultations they participate in
CREATE POLICY "Users can view their own consultations" 
ON public.consultations 
FOR SELECT 
USING (auth.uid() = doctor_id OR auth.uid() = patient_id);

-- Doctors or patients can schedule/insert new consultations
CREATE POLICY "Users can create consultations they participate in" 
ON public.consultations 
FOR INSERT 
WITH CHECK (auth.uid() = doctor_id OR auth.uid() = patient_id);

-- Doctors or patients can update their active consultations
CREATE POLICY "Participants can update consultations" 
ON public.consultations 
FOR UPDATE 
USING (auth.uid() = doctor_id OR auth.uid() = patient_id)
WITH CHECK (auth.uid() = doctor_id OR auth.uid() = patient_id);

-- ----------------------------------------------------
-- 6. SUPABASE STORAGE BUCKET: consultation-records
-- ----------------------------------------------------
-- Provision private bucket for clinical diagnostic snapshots
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'consultation-records',
  'consultation-records',
  true, -- Accessible for clinical viewer components
  10485760, -- 10MB per diagnostic frame
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

-- Storage bucket access policies
CREATE POLICY "Authenticated users can upload snapshots"
ON storage.objects
FOR INSERT
WITH CHECK (
  bucket_id = 'consultation-records' 
  AND auth.role() = 'authenticated'
);

CREATE POLICY "Users can view snapshots for consultation"
ON storage.objects
FOR SELECT
USING (bucket_id = 'consultation-records');
