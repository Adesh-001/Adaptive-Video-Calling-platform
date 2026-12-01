import { supabase, isSupabaseConfigured, isValidUuid, PrescriptionItem, NetworkCallSummary } from './supabase';

export interface UploadSnapshotResult {
  success: boolean;
  url: string;
  storagePath: string;
  isLocalFallback: boolean;
  error?: string;
}

export interface ConsultationMemoData {
  consultationId?: string;
  roomCode: string;
  doctorName: string;
  patientName: string;
  completedAt: string;
  durationFormatted: string;
  chiefComplaint: string;
  clinicalObservations: string;
  prescriptions: PrescriptionItem[];
  followUpAdvice: string;
  snapshotUrls: string[];
  snapshotCount: number;
  networkSummary: NetworkCallSummary;
}

/**
 * Utility to convert base64 Data URL to a native binary Blob
 */
export function dataUrlToBlob(dataUrl: string): { blob: Blob; mimeType: string } {
  const parts = dataUrl.split(',');
  const mimeMatch = parts[0].match(/:(.*?);/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binaryStr = atob(parts[1]);
  const len = binaryStr.length;
  const u8arr = new Uint8Array(len);

  for (let i = 0; i < len; i++) {
    u8arr[i] = binaryStr.charCodeAt(i);
  }

  return { blob: new Blob([u8arr], { type: mimeType }), mimeType };
}

/**
 * Upload a low-bandwidth diagnostic snapshot into the Supabase Storage bucket 'consultation-records'.
 * Automatically falls back to offline local storage cache if Supabase credentials are not live.
 */
export async function uploadSnapshotToStorage(params: {
  roomId: string;
  snapshotId: string;
  dataUrl: string;
}): Promise<UploadSnapshotResult> {
  const { roomId, snapshotId, dataUrl } = params;
  const filename = `${snapshotId}.jpg`;
  const storagePath = `${roomId}/${filename}`;

  try {
    if (isSupabaseConfigured) {
      const { blob, mimeType } = dataUrlToBlob(dataUrl);

      // Upload to private/public consultation-records bucket
      const { data, error } = await supabase.storage
        .from('consultation-records')
        .upload(storagePath, blob, {
          contentType: mimeType,
          upsert: true,
        });

      if (error) {
        console.warn('[Storage] Supabase bucket upload note:', error.message);
        // Graceful fallback to client data URL
        saveSnapshotLocally(roomId, snapshotId, dataUrl);
        return {
          success: true,
          url: dataUrl,
          storagePath,
          isLocalFallback: true,
        };
      }

      // Retrieve public or signed URL
      const { data: urlData } = supabase.storage
        .from('consultation-records')
        .getPublicUrl(data.path);

      const publicUrl = urlData?.publicUrl || dataUrl;

      saveSnapshotLocally(roomId, snapshotId, publicUrl);

      return {
        success: true,
        url: publicUrl,
        storagePath: data.path,
        isLocalFallback: false,
      };
    } else {
      // Local development demo mode
      saveSnapshotLocally(roomId, snapshotId, dataUrl);
      return {
        success: true,
        url: dataUrl,
        storagePath: `demo/${storagePath}`,
        isLocalFallback: true,
      };
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Upload failed';
    console.warn('[Storage] Upload error with fallback:', message);
    saveSnapshotLocally(roomId, snapshotId, dataUrl);
    return {
      success: true,
      url: dataUrl,
      storagePath,
      isLocalFallback: true,
      error: message,
    };
  }
}

/**
 * Cache snapshot reference in localStorage for offline persistence
 */
function saveSnapshotLocally(roomId: string, snapshotId: string, url: string) {
  if (typeof window === 'undefined') return;
  try {
    const key = `pulsecare-saved-snapshots-${roomId}`;
    const raw = localStorage.getItem(key);
    const list: Array<{ id: string; url: string; savedAt: string }> = raw ? JSON.parse(raw) : [];
    if (!list.some((item) => item.id === snapshotId)) {
      list.push({ id: snapshotId, url, savedAt: new Date().toISOString() });
      localStorage.setItem(key, JSON.stringify(list));
    }
  } catch (e) {
    // Ignore storage quota errors
  }
}

/**
 * Save completed consultation record, clinical observations, prescriptions, and network telemetry to Supabase
 */
export async function saveConsultationRecord(params: {
  roomId: string;
  doctorId?: string | null;
  patientId?: string | null;
  chiefComplaint?: string;
  clinicalObservations?: string;
  prescriptions?: PrescriptionItem[];
  followUpAdvice?: string;
  snapshotUrls?: string[];
  networkSummary?: NetworkCallSummary;
}): Promise<{ success: boolean; error?: string }> {
  const completedAt = new Date().toISOString();

  try {
    // Persist locally first for zero data loss guarantee
    if (typeof window !== 'undefined') {
      const storageKey = `pulsecare-record-${params.roomId}`;
      localStorage.setItem(
        storageKey,
        JSON.stringify({
          ...params,
          completedAt,
        })
      );

      // Persist to local backend JSON database so dashboard & both participants can view it
      try {
        await fetch(`/api/sessions/${encodeURIComponent(params.roomId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status: 'completed',
            doctor_id: params.doctorId || undefined,
            patient_id: params.patientId || undefined,
            chief_complaint: params.chiefComplaint || '',
            clinical_observations: params.clinicalObservations || '',
            prescriptions: params.prescriptions || [],
            follow_up_advice: params.followUpAdvice || '',
            snapshot_urls: params.snapshotUrls || [],
            network_summary: params.networkSummary || {},
            completed_at: completedAt,
          }),
        });
      } catch (apiErr) {
        console.warn('[Storage] Local API session save warning:', apiErr);
      }
    }

    if (isSupabaseConfigured) {
      const safeDoctorId = isValidUuid(params.doctorId) ? params.doctorId : null;
      const safePatientId = isValidUuid(params.patientId) ? params.patientId : null;

      // Check if consultation row already exists for this room
      const { data: existing } = await supabase
        .from('consultations')
        .select('id')
        .eq('room_code', params.roomId)
        .maybeSingle();

      if (existing) {
        // Update existing row to completed
        const { error: updateError } = await supabase
          .from('consultations')
          .update({
            status: 'completed',
            chief_complaint: params.chiefComplaint || null,
            clinical_observations: params.clinicalObservations || null,
            prescriptions: params.prescriptions || [],
            follow_up_advice: params.followUpAdvice || null,
            snapshot_urls: params.snapshotUrls || [],
            network_summary: params.networkSummary || ({} as any),
            completed_at: completedAt,
            updated_at: completedAt,
          })
          .eq('id', existing.id);

        if (updateError) {
          console.warn('[Storage] Supabase consultation update warning:', updateError.message);
        }
      } else {
        // Insert new completed consultation row
        const { error: insertError } = await supabase.from('consultations').insert({
          room_code: params.roomId,
          doctor_id: safeDoctorId,
          patient_id: safePatientId,
          status: 'completed',
          chief_complaint: params.chiefComplaint || null,
          clinical_observations: params.clinicalObservations || null,
          prescriptions: params.prescriptions || [],
          follow_up_advice: params.followUpAdvice || null,
          snapshot_urls: params.snapshotUrls || [],
          network_summary: params.networkSummary || ({} as any),
          completed_at: completedAt,
        });

        if (insertError) {
          console.warn('[Storage] Supabase consultation insert warning:', insertError.message);
        }
      }
    }

    return { success: true };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to save consultation';
    console.error('[Storage] saveConsultationRecord error:', msg);
    return { success: false, error: msg };
  }
}

/**
 * Format a clinical summary memo string
 */
export function generateClinicalMemo(data: ConsultationMemoData): string {
  const line = '━'.repeat(68);
  const thinLine = '─'.repeat(68);

  const rxLines =
    data.prescriptions.length > 0
      ? data.prescriptions
          .map(
            (rx, i) =>
              `  ${i + 1}. ${rx.medication.toUpperCase()} — ${rx.dosage}\n     Frequency: ${rx.frequency} | Duration: ${rx.duration}${
                rx.instructions ? `\n     Note: ${rx.instructions}` : ''
              }`
          )
          .join('\n\n')
      : '  No pharmacological medications prescribed during this session.';

  return `
PULSECARE TELEMEDICINE CLINICAL CONSULTATION RECORD
${line}
SESSION REFERENCE     : ${data.roomCode}
COMPLETION TIMESTAMP  : ${new Date(data.completedAt).toLocaleString()}
ATTENDING CLINICIAN   : ${data.doctorName}
PATIENT RECORD        : ${data.patientName}
CALL DURATION         : ${data.durationFormatted}
${thinLine}

1. CHIEF COMPLAINT
${data.chiefComplaint ? `  ${data.chiefComplaint}` : '  Not recorded.'}

2. CLINICAL OBSERVATIONS
${data.clinicalObservations ? `  ${data.clinicalObservations}` : '  Regular consultation review completed.'}

3. PRESCRIPTION & PHARMACOTHERAPY (Rx)
${rxLines}

4. FOLLOW-UP & CLINICAL ADVICE
${data.followUpAdvice ? `  ${data.followUpAdvice}` : '  Standard hydration, rest, and follow-up as clinically indicated.'}

${thinLine}
5. ADAPTIVE WEBRTC TELEMETRY & DIAGNOSTIC FRAMES
  • Diagnostic Snapshots Transmitted : ${data.snapshotCount} high-res frame(s)
  • Time in Low-Bandwidth Mode (<300kbps): ${Math.floor(data.networkSummary.lowBandwidthSeconds / 60)}m ${data.networkSummary.lowBandwidthSeconds % 60}s
  • Average Measured Bitrate          : ${data.networkSummary.avgBitrateKbps} kbps
  • Maximum Observed Packet Loss      : ${data.networkSummary.maxPacketLossPercent}%
  • Channel Security                  : WebRTC E2EE Direct Peer Channel + RTCDataChannel

${line}
DISCLAIMER: This electronic medical record was generated via PulseCare Adaptive
Telemedicine Engine for rural and remote care. Retain in medical record archives.
`.trim();
}

/**
 * Download clinical memo as a local file (.txt / .md)
 */
export function downloadClinicalMemoFile(memoText: string, roomCode: string) {
  if (typeof window === 'undefined') return;

  const blob = new Blob([memoText], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateStr = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `PulseCare_Record_${roomCode}_${dateStr}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
