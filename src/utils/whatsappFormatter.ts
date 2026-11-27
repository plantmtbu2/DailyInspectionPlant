import {
  BAPRecord,
  DailyCheckRigid,
  DailyCheckArtic,
  BacklogItem,
  AddActivityItem,
  ChecklistItemStatus,
  MOLRecord,
} from '../types';
import { RIGID_CHECKLIST_ITEMS, ARTIC_CHECKLIST_ITEMS } from '../constants/checklists';
import { dataUrlToFile, downloadDataUrl } from './imageUtils';
import { getBacklogs, getActivities } from '../services/storageService';
import { getAppSettings } from '../services/settingsService';

const applyWhatsAppSignature = (rawText: string): string => {
  const { whatsappHeaderNote, whatsappFooterSignature } = getAppSettings().reporting;
  const parts: string[] = [];
  if (whatsappHeaderNote && whatsappHeaderNote.trim()) {
    parts.push(whatsappHeaderNote.trim());
  }
  parts.push(rawText);
  if (whatsappFooterSignature && whatsappFooterSignature.trim()) {
    parts.push(whatsappFooterSignature.trim());
  }
  return parts.join('\n\n');
};

const getClosedStatusEmoji = (status?: string): string =>
  String(status || '').trim().toUpperCase() === 'CLOSED' ? '✅' : '🅾️';

const isCompanyBrandVisible = (): boolean =>
  getAppSettings().general.showCompanyLogoAndName !== false;

const getWaBrandFooter = (withMtbu = true): string => {
  const general = getAppSettings().general;
  if (general.showCompanyLogoAndName !== false) {
    const company = general.companyName || 'PT. Pamapersada Nusantara';
    return withMtbu
      ? `_Aplikasi Plant 2 MTBU - ${company}_`
      : `_Aplikasi Plant 2 - ${company}_`;
  }
  return withMtbu ? '_Aplikasi Plant 2 MTBU_' : '_Aplikasi Plant 2_';
};

export const getUnitBacklogAndActivityPhotos = (
  codeUnit: string,
  backlogsList?: BacklogItem[],
  activitiesList?: AddActivityItem[]
): string[] => {
  const targetUnit = (codeUnit || '').trim().toUpperCase();
  const sourceBacklogs = backlogsList ?? getBacklogs();
  const sourceActivities = activitiesList ?? getActivities();

  const unitBacklogs = targetUnit
    ? sourceBacklogs.filter(b => b.codeUnit && b.codeUnit.trim().toUpperCase() === targetUnit)
    : sourceBacklogs;
  const unitActivities = targetUnit
    ? sourceActivities.filter(a => a.codeUnit && a.codeUnit.trim().toUpperCase() === targetUnit)
    : sourceActivities;

  const collected: string[] = [];
  const seen = new Set<string>();

  const addUrl = (url?: string) => {
    const clean = (url || '').trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      collected.push(clean);
    }
  };

  unitBacklogs.forEach(b => {
    if (b.photoUrls && b.photoUrls.length > 0) {
      b.photoUrls.forEach(addUrl);
    } else if (b.photoUrl) {
      addUrl(b.photoUrl);
    }
  });

  unitActivities.forEach(a => {
    if (a.photoUrls && a.photoUrls.length > 0) {
      a.photoUrls.forEach(addUrl);
    } else if (a.photoUrl) {
      addUrl(a.photoUrl);
    }
  });

  return collected;
};

/**
 * Normalizes phone numbers to international WhatsApp format (e.g., 0812... -> 62812...)
 */
export const normalizeWhatsAppPhone = (phone: string): string => {
  let clean = phone.replace(/[^0-9]/g, '');
  if (clean.startsWith('0')) {
    clean = '62' + clean.slice(1);
  }
  return clean;
};

/**
 * Constructs a deep link using the official WhatsApp API
 */
export const constructWhatsAppDeepLink = (text: string, phone = ''): string => {
  const cleanPhone = normalizeWhatsAppPhone(phone);
  const encodedText = encodeURIComponent(text);
  return cleanPhone
    ? `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodedText}`
    : `https://api.whatsapp.com/send?text=${encodedText}`;
};

export interface WhatsAppShareOptions {
  phone?: string;
  photoUrls?: string[];
  title?: string;
  onToast?: (message: string, type: 'info' | 'success' | 'error') => void;
}

/**
 * Enhanced WhatsApp share function:
 * 1. Checks if photos exist.
 * 2. On Mobile & supporting browsers, uses Web Share API (navigator.share with File objects)
 *    so WhatsApp opens with the actual image(s) attached and formatted text as the caption!
 * 3. On desktop or browsers where Web Share with files is unavailable:
 *    - Copies report text to clipboard.
 *    - Downloads the photo(s) automatically with user notification.
 *    - Opens WhatsApp directly so user can simply attach the downloaded photo(s).
 */
export const shareToWhatsApp = async (
  text: string,
  phoneOrOptions: string | WhatsAppShareOptions = '',
  maybePhotoUrls?: string[],
  title = 'Laporan Inspeksi Plant MTBU'
): Promise<{ success: boolean; method: string }> => {
  let phone = '';
  let photoUrls: string[] = [];
  let onToast: ((message: string, type: 'info' | 'success' | 'error') => void) | undefined;

  if (typeof phoneOrOptions === 'object' && phoneOrOptions !== null) {
    phone = phoneOrOptions.phone || '';
    photoUrls = phoneOrOptions.photoUrls || [];
    title = phoneOrOptions.title || title;
    onToast = phoneOrOptions.onToast;
  } else {
    phone = phoneOrOptions || '';
    photoUrls = maybePhotoUrls || [];
  }

  const finalText = applyWhatsAppSignature(text);

  // Filter valid image URLs
  const validPhotos = photoUrls.filter(u => Boolean(u && typeof u === 'string'));

  // If photos exist, try Web Share API with files first (Standard Android & iOS behavior)
  if (validPhotos.length > 0) {
    try {
      const files: File[] = [];
      for (let i = 0; i < validPhotos.length; i++) {
        const url = validPhotos[i];
        if (url.startsWith('data:image')) {
          const file = dataUrlToFile(url, `foto_laporan_${i + 1}.jpg`);
          files.push(file);
        }
      }

      if (files.length > 0 && typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files })) {
        await navigator.share({
          title,
          text: finalText,
          files,
        });
        if (onToast) onToast('Laporan & foto berhasil dibagikan ke WhatsApp!', 'success');
        return { success: true, method: 'web-share-files' };
      }
    } catch (err: any) {
      if (err.name === 'AbortError') {
        return { success: false, method: 'cancelled' };
      }
      console.warn('Web Share API with files error, falling back:', err);
    }

    // Fallback: If Web Share not supported or failed on desktop:
    // Auto download photos so user can easily attach to WhatsApp chat
    validPhotos.forEach((photo, idx) => {
      downloadDataUrl(photo, `foto_laporan_${idx + 1}.jpg`);
    });
    if (onToast) {
      onToast('Teks laporan disalin & foto diunduh! Silakan lampirkan di WhatsApp...', 'info');
    }
  }

  // Copy text to clipboard reliably as handy fallback (handles long 36-item Artic reports)
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(finalText);
    } else if (typeof document !== 'undefined') {
      const textarea = document.createElement('textarea');
      textarea.value = finalText;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
  } catch {
    // ignore
  }

  // Open WhatsApp URL
  const url = constructWhatsAppDeepLink(finalText, phone);
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  return { success: true, method: 'whatsapp-link' };
};

export interface SavedWhatsAppGroup {
  id: string;
  name: string;
  inviteLink: string;
}

const WA_GROUPS_STORAGE_KEY = 'plant2_wa_groups';
const WA_SELECTED_GROUP_KEY = 'plant2_selected_wa_group_id';

export const normalizeWhatsAppGroupLink = (input: string): string => {
  const trimmed = (input || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('chat.whatsapp.com/')) return `https://${trimmed}`;
  if (/^[A-Za-z0-9]{15,}$/.test(trimmed)) return `https://chat.whatsapp.com/${trimmed}`;
  return trimmed;
};

export const getStoredWhatsAppGroups = (): SavedWhatsAppGroup[] => {
  try {
    const raw = localStorage.getItem(WA_GROUPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const saveWhatsAppGroups = (groups: SavedWhatsAppGroup[]): void => {
  try {
    localStorage.setItem(WA_GROUPS_STORAGE_KEY, JSON.stringify(groups));
  } catch {}
};

export const getSelectedWhatsAppGroupId = (): string => {
  try {
    return localStorage.getItem(WA_SELECTED_GROUP_KEY) || '';
  } catch {
    return '';
  }
};

export const setSelectedWhatsAppGroupId = (id: string): void => {
  try {
    localStorage.setItem(WA_SELECTED_GROUP_KEY, id);
  } catch {}
};

export const copyTextToClipboard = async (text: string): Promise<boolean> => {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    } else if (typeof document !== 'undefined') {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    }
  } catch {
    // ignore
  }
  return false;
};

export interface WhatsAppGroupShareOptions {
  groupInviteLink?: string;
  groupName?: string;
  photoUrls?: string[];
  pdfBlob?: Blob;
  pdfFileName?: string;
  title?: string;
  onToast?: (message: string, type: 'info' | 'success' | 'error') => void;
}

export const shareToWhatsAppGroup = async (
  text: string,
  options: WhatsAppGroupShareOptions = {}
): Promise<{ success: boolean; method: string }> => {
  const {
    groupInviteLink = '',
    groupName = '',
    photoUrls = [],
    pdfBlob,
    pdfFileName = 'Laporan_Plant2_MTBU.pdf',
    title = 'Laporan Plant 2 MTBU',
    onToast,
  } = options;

  const finalText = applyWhatsAppSignature(text);
  await copyTextToClipboard(finalText);

  const cleanInviteLink = normalizeWhatsAppGroupLink(groupInviteLink);
  const validPhotos = (photoUrls || []).filter(u => Boolean(u && typeof u === 'string'));

  // Build native File attachments when available
  const shareFiles: File[] = [];
  if (pdfBlob) {
    shareFiles.push(new File([pdfBlob], pdfFileName, { type: 'application/pdf' }));
  } else {
    for (let i = 0; i < validPhotos.length; i++) {
      const url = validPhotos[i];
      if (url.startsWith('data:image')) {
        shareFiles.push(dataUrlToFile(url, `foto_laporan_${i + 1}.jpg`));
      }
    }
  }

  // If no direct chat.whatsapp.com invite link is targeted and Web Share API with files is supported (Android/iOS),
  // open the OS Share Sheet directly so the user picks the target WhatsApp Group with attachments + caption!
  if (
    !cleanInviteLink &&
    shareFiles.length > 0 &&
    typeof navigator !== 'undefined' &&
    navigator.share &&
    navigator.canShare &&
    navigator.canShare({ files: shareFiles })
  ) {
    try {
      await navigator.share({
        title,
        text: finalText,
        files: shareFiles,
      });
      if (onToast) onToast('Pilih Group WhatsApp tujuan untuk mengirim laporan & lampiran!', 'success');
      return { success: true, method: 'web-share-group-files' };
    } catch (err: any) {
      if (err.name === 'AbortError') {
        return { success: false, method: 'cancelled' };
      }
    }
  }

  // Download attachments automatically so user can drop them into the Group chat
  if (pdfBlob) {
    try {
      const blobUrl = URL.createObjectURL(pdfBlob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = pdfFileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
    } catch {}
  } else if (validPhotos.length > 0) {
    validPhotos.forEach((photo, idx) => {
      downloadDataUrl(photo, `foto_laporan_${idx + 1}.jpg`);
    });
  }

  const targetUrl = cleanInviteLink || constructWhatsAppDeepLink(finalText, '');
  const link = document.createElement('a');
  link.href = targetUrl;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  if (onToast) {
    if (cleanInviteLink) {
      onToast(
        `Teks laporan disalin${pdfBlob ? ' & PDF diunduh' : validPhotos.length > 0 ? ' & foto diunduh' : ''}! Membuka Group "${groupName || 'WhatsApp'}", silakan tempel (Paste) lalu kirim.`,
        'success'
      );
    } else {
      onToast(
        `Membuka WhatsApp untuk memilih Group tujuan${pdfBlob ? ' (PDF ikut diunduh)' : validPhotos.length > 0 ? ' (foto ikut diunduh)' : ''}.`,
        'info'
      );
    }
  }

  return { success: true, method: cleanInviteLink ? 'whatsapp-group-link' : 'whatsapp-group-picker' };
};

/**
 * Formats a pre-filled summary message addressed directly to a Group Leader / Pengawas or Group WhatsApp
 */
export const formatGroupLeaderReportWhatsApp = (
  type: 'BAP' | 'DAILY_RIGID' | 'DAILY_ARTIC' | 'BACKLOG' | 'ACTIVITY' | 'MOL',
  data: any,
  GroupLeaderName = 'Bapak/Ibu GroupLeader',
  sheetUrl?: string,
  linkedBacklogs?: BacklogItem[],
  linkedActivities?: AddActivityItem[]
): string => {
  let body = '';
  if (type === 'BAP') body = formatBAPWhatsApp(data);
  else if (type === 'DAILY_RIGID') body = formatDailyRigidWhatsApp(data, linkedBacklogs, linkedActivities);
  else if (type === 'DAILY_ARTIC') body = formatDailyArticWhatsApp(data, linkedBacklogs, linkedActivities);
  else if (type === 'BACKLOG') body = formatBacklogWhatsApp(data);
  else if (type === 'ACTIVITY') body = formatActivityWhatsApp(data);
  else if (type === 'MOL') body = formatMolWhatsApp(data);

  const header = GroupLeaderName && GroupLeaderName.trim()
    ? `*Yth. ${GroupLeaderName.trim()}*\nMohon izin mengirimkan laporan inspeksi & perawatan unit alat berat:\n\n`
    : '';
  const sheetFooter = sheetUrl ? `\n\n📊 *Live Google Sheets:* ${sheetUrl}` : '';

  return `${header}${body}${sheetFooter}`;
};

export const formatBAPWhatsApp = (bap: BAPRecord): string => {
  const photoCount = bap.photoUrls && bap.photoUrls.length > 0
    ? bap.photoUrls.length
    : (bap.photoUrl ? 1 : 0);

  return `🚨 *BERITA ACARA PEMERIKSAAN (BAP)* 🚨
*FLEET MAINTENANCE LOG*
---------------------------------------
📋 *No. BAP:* ${bap.id}
🚛 *Code Unit:* ${bap.codeUnit}
⏱️ *Hour Meter (HM):* ${bap.hm.toLocaleString()} Jam
🛠️ *No. MO:* ${bap.mo}
📍 *Lokasi:* ${bap.lokasiPekerjaan}
📅 *Waktu:* ${bap.tanggal} ${bap.jam}
👷 *PIC Mekanik:* ${bap.picMekanik}
📌 *Status:* ${bap.status}

⚠️ *DESKRIPSI KERUSAKAN:*
${bap.kerusakan}

⏳ *ESTIMASI PEKERJAAN:*
${bap.estimasiPekerjaan}
${bap.catatanTambahan ? `\n📝 *Catatan Tambahan:*\n${bap.catatanTambahan}` : ''}
${photoCount > 0 ? `\n📷 *DOKUMENTASI FOTO:* Terlampir ${photoCount} Foto Dokumentasi` : ''}
---------------------------------------
${getWaBrandFooter(false)}`;
};

const normalizeRigidChecklistItems = (items: ChecklistItemStatus[] = []): ChecklistItemStatus[] => {
  const mapped: ChecklistItemStatus[] = RIGID_CHECKLIST_ITEMS.map(def => {
    const found = items.find(i => i.id === def.id || i.name === def.name);
    if (found) {
      return {
        ...found,
        id: def.id,
        name: def.name,
        unit: found.unit || def.unit,
      };
    }
    return {
      id: def.id,
      name: def.name,
      status: 'OK',
      value: def.defaultVal || '',
      unit: def.unit,
      remark: '',
    };
  });

  // Preserve any extra custom items not in standard 19 definitions
  const extras = items.filter(
    i => !RIGID_CHECKLIST_ITEMS.some(def => def.id === i.id || def.name === i.name)
  );
  return [...mapped, ...extras];
};

const normalizeArticChecklistItems = (items: ChecklistItemStatus[] = []): ChecklistItemStatus[] => {
  const mapped: ChecklistItemStatus[] = ARTIC_CHECKLIST_ITEMS.map(def => {
    const found = items.find(i => i.id === def.id || i.name === def.name);
    if (found) {
      return {
        ...found,
        id: def.id,
        name: def.name,
        unit: found.unit || def.unit,
      };
    }
    return {
      id: def.id,
      name: def.name,
      status: 'OK',
      value: def.defaultVal || '',
      unit: def.unit,
      remark: '',
    };
  });

  const extras = items.filter(
    i => !ARTIC_CHECKLIST_ITEMS.some(def => def.id === i.id || def.name === i.name)
  );
  return [...mapped, ...extras];
};

const formatChecklistLines = (items: ChecklistItemStatus[]): string => {
  if (!items || items.length === 0) return 'Tidak ada data item checklist';
  return items
    .map(it => {
      const icon =
        it.status === 'DEFECT'
          ? '❌'
          : it.status === 'MONITOR'
          ? '⚠️'
          : it.status === 'NA'
          ? '⚪'
          : '✅';
      const valClean = it.value ? it.value.trim() : '';
      const unitClean = it.unit ? it.unit.trim() : '';
      const valText = valClean ? ` [${valClean}${unitClean ? ` ${unitClean}` : ''}]` : '';
      const remarkClean = it.remark ? it.remark.trim() : '';
      const remarkText = remarkClean ? ` (Ket: ${remarkClean})` : '';
      return `${icon} ${it.name}: *${it.status}*${valText}${remarkText}`;
    })
    .join('\n');
};

export const formatDailyRigidWhatsApp = (
  item: DailyCheckRigid,
  linkedBacklogs?: BacklogItem[],
  linkedActivities?: AddActivityItem[]
): string => {
  const isDaily = item.qaType === 'DAILY_INSPECTION';
  const isFinal = item.qaType === 'QA7_FINAL';
  const qaTitle = isDaily
    ? 'DAILY INSPECTION RIGID'
    : isFinal
    ? '2. QA 7 FINAL INSPECTION RIGID'
    : '1. QA 1 PRE INSPECTION RIGID';
  const allItems = normalizeRigidChecklistItems(item.items);
  const defects = allItems.filter(i => i.status === 'DEFECT');
  const monitors = allItems.filter(i => i.status === 'MONITOR');
  const okCount = allItems.filter(i => i.status === 'OK').length;
  const naCount = allItems.filter(i => i.status === 'NA').length;

  let deviationText = '';
  if (defects.length > 0) {
    deviationText = `\n❌ *TEMUAN DEFECT/RUSAK (${defects.length}):*
${defects.map(d => `• ${d.name}${d.remark ? ` (${d.remark})` : ''}`).join('\n')}`;
  }

  if (monitors.length > 0) {
    deviationText += `\n⚠️ *MONITOR/PERHATIAN (${monitors.length}):*
${monitors.map(m => `• ${m.name}${m.remark ? ` (${m.remark})` : ''}`).join('\n')}`;
  }

  // Format all checklist parameter results (all 19 items)
  const allParametersText = formatChecklistLines(allItems);

  const targetUnit = (item.codeUnit || '').trim().toUpperCase();
  const unitBacklogs = (linkedBacklogs ?? getBacklogs()).filter(
    b => b.codeUnit && b.codeUnit.trim().toUpperCase() === targetUnit
  );
  const unitActivities = (linkedActivities ?? getActivities()).filter(
    a => a.codeUnit && a.codeUnit.trim().toUpperCase() === targetUnit
  );

  const backlogSectionText =
    unitBacklogs.length > 0
      ? unitBacklogs
          .map(
            b =>
              `${getClosedStatusEmoji(b.status)} [${b.status}] ${b.deskripsiBacklog}`
          )
          .join('\n')
      : '• Tidak ada backlog untuk unit ini';

  const activitySectionText =
    unitActivities.length > 0
      ? unitActivities
          .map(
            a =>
              `${getClosedStatusEmoji(a.status)} [${a.status}] ${a.deskripsiAktivitas}${a.action ? ` (Action: ${a.action})` : ''}`
          )
          .join('\n')
      : '• Tidak ada add activity untuk unit ini';

  const linkedPhotos = getUnitBacklogAndActivityPhotos(item.codeUnit, unitBacklogs, unitActivities);

  return `📋 *LAPORAN ${qaTitle}* 🚛
---------------------------------------
🚛 *Code Unit:* ${item.codeUnit}
🔖 *EGI:* ${item.egi}
📅 *Tanggal:* ${item.tanggal}
⚡ *Status Unit:* ${item.status}
⏱️ *HM Unit:* ${item.hmUnit.toLocaleString()} Jam
⏰ *Waktu Inspeksi:* ${item.startTime} - ${item.finishTime} (${item.totalJam})
👷 *PIC Mekanik:* ${item.picMekanik}
✅ *Divalidasi Oleh:* ${item.divalidasiOleh || '-'}

📊 *RINGKASAN STATUS ITEM:*
• Kondisi OK: *${okCount} Item*
• Defect/Rusak: *${defects.length} Item*
• Perlu Monitoring: *${monitors.length} Item*
• N/A: *${naCount} Item*
${deviationText}

📝 *HASIL SEMUA PARAMETER CHECKLIST (${allItems.length} ITEM):*
${allParametersText}

📋 *BACKLOG TERKAIT (${unitBacklogs.length}):*
${backlogSectionText}

🔧 *ADD ACTIVITIES (${unitActivities.length}):*
${activitySectionText}
${linkedPhotos.length > 0 ? `\n📷 *DOKUMENTASI FOTO (BACKLOG & ADD ACTIVITY):* Terlampir ${linkedPhotos.length} Foto` : ''}
---------------------------------------
${getWaBrandFooter(true)}`;
};

export const formatDailyArticWhatsApp = (
  item: DailyCheckArtic,
  linkedBacklogs?: BacklogItem[],
  linkedActivities?: AddActivityItem[]
): string => {
  const isDaily = item.qaType === 'DAILY_INSPECTION';
  const isFinal = item.qaType === 'QA7_FINAL';
  const qaTitle = isDaily
    ? 'DAILY INSPECTION ARTIC'
    : isFinal
    ? '4. QA 7 FINAL INSPECTION ARTIC'
    : '3. QA 1 PRE INSPECTION ARTIC';
  const allItems = normalizeArticChecklistItems(item.items);
  const defects = allItems.filter(i => i.status === 'DEFECT');
  const monitors = allItems.filter(i => i.status === 'MONITOR');
  const okCount = allItems.filter(i => i.status === 'OK').length;
  const naCount = allItems.filter(i => i.status === 'NA').length;

  let deviationText = '';
  if (defects.length > 0) {
    deviationText = `\n❌ *TEMUAN DEFECT (${defects.length}):*
${defects.map(d => `• ${d.name}${d.remark ? ` (${d.remark})` : ''}`).join('\n')}`;
  }
  if (monitors.length > 0) {
    deviationText += `\n⚠️ *MONITOR/PERHATIAN (${monitors.length}):*
${monitors.map(m => `• ${m.name}${m.remark ? ` (${m.remark})` : ''}`).join('\n')}`;
  }

  // Format all checklist parameter results (all 36 items)
  const allParametersText = formatChecklistLines(allItems);

  const targetUnit = (item.codeUnit || '').trim().toUpperCase();
  const unitBacklogs = (linkedBacklogs ?? getBacklogs()).filter(
    b => b.codeUnit && b.codeUnit.trim().toUpperCase() === targetUnit
  );
  const unitActivities = (linkedActivities ?? getActivities()).filter(
    a => a.codeUnit && a.codeUnit.trim().toUpperCase() === targetUnit
  );

  const backlogSectionText =
    unitBacklogs.length > 0
      ? unitBacklogs
          .map(
            b =>
              `${getClosedStatusEmoji(b.status)} [${b.status}] ${b.deskripsiBacklog}`
          )
          .join('\n')
      : '• Tidak ada backlog untuk unit ini';

  const activitySectionText =
    unitActivities.length > 0
      ? unitActivities
          .map(
            a =>
              `${getClosedStatusEmoji(a.status)} [${a.status}] ${a.deskripsiAktivitas}${a.action ? ` (Action: ${a.action})` : ''}`
          )
          .join('\n')
      : '• Tidak ada add activity untuk unit ini';

  const linkedPhotos = getUnitBacklogAndActivityPhotos(item.codeUnit, unitBacklogs, unitActivities);

  return `🚜 *LAPORAN ${qaTitle}* 🚜
---------------------------------------
🚜 *Code Unit:* ${item.codeUnit}
🔖 *EGI:* ${item.egi}
📅 *Tanggal:* ${item.tanggal}
⚡ *Status Unit:* ${item.status}
⏱️ *HM Unit:* ${item.hmUnit.toLocaleString()} Jam
⏰ *Waktu Inspeksi:* ${item.startTime} - ${item.finishTime} (${item.totalJam})
👷 *PIC Mekanik:* ${item.picMekanik}
✅ *Divalidasi Oleh:* ${item.divalidasiOleh || '-'}

📊 *RINGKASAN STATUS ITEM:*
• Kondisi OK: *${okCount} Item*
• Defect/Rusak: *${defects.length} Item*
• Perlu Monitoring: *${monitors.length} Item*
• N/A: *${naCount} Item*
${deviationText}

📝 *HASIL SEMUA PARAMETER CHECKLIST (${allItems.length} ITEM):*
${allParametersText}

📋 *BACKLOG TERKAIT (${unitBacklogs.length}):*
${backlogSectionText}

🔧 *ADD ACTIVITIES (${unitActivities.length}):*
${activitySectionText}
${linkedPhotos.length > 0 ? `\n📷 *DOKUMENTASI FOTO (BACKLOG & ADD ACTIVITY):* Terlampir ${linkedPhotos.length} Foto` : ''}
---------------------------------------
${getWaBrandFooter(true)}`;
};

export const formatBacklogWhatsApp = (bl: BacklogItem): string => {
  let partsText = '';
  if (bl.parts && bl.parts.length > 0) {
    const totalQty = bl.parts.reduce((sum, p) => sum + (Number(p.qty) || 0), 0);
    partsText = `📦 *DAFTAR KEBUTUHAN SPAREPART (${bl.parts.length} Item, Total ${totalQty} Pcs):*\n` +
      bl.parts
        .map(
          (p, i) =>
            `${i + 1}. *[${p.partNumber || '-'}]* ${p.deskripsiPart || '-'} (Qty: *${p.qty} Pcs*)`
        )
        .join('\n');
  } else {
    partsText = `📦 *Kebutuhan Sparepart:*
• Part No: *${bl.partNumber}*
• Part Name: *${bl.deskripsiPart}*
• Qty: *${bl.qty} Pcs*`;
  }

  const photoCount = bl.photoUrls && bl.photoUrls.length > 0
    ? bl.photoUrls.length
    : (bl.photoUrl ? 1 : 0);

  return `⚠️ *LAPORAN BACKLOG ALAT BERAT* ⚠️
---------------------------------------
🚛 *Code Unit:* ${bl.codeUnit}
📝 *ID Backlog:* ${bl.id}
🛠️ *MO Backlog:* ${bl.moBacklog}
🎫 *No. Reservasi:* ${bl.nomorReservasi || '-'}
📅 *Tanggal Temuan:* ${bl.tanggalTemuan}
👷 *PIC Pelapor:* ${bl.pic}
🔍 *Sumber Temuan:* ${bl.sumberTemuan}
📌 *Status:* ${getClosedStatusEmoji(bl.status)} ${bl.status}

📋 *Deskripsi Temuan / Kerusakan:*
${bl.deskripsiBacklog}

${partsText}
${photoCount > 0 ? `\n📷 *DOKUMENTASI FOTO:* Terlampir ${photoCount} Foto Part / Kerusakan` : ''}
---------------------------------------
${getWaBrandFooter(true)}`;
};

export const formatActivityWhatsApp = (act: AddActivityItem): string => {
  const photoCount = act.photoUrls && act.photoUrls.length > 0
    ? act.photoUrls.length
    : (act.photoUrl ? 1 : 0);

  return `🔧 *LAPORAN AKTIVITAS MEKANIK* 🔧
---------------------------------------
🚛 *Code Unit:* ${act.codeUnit}
🆔 *ID Aktivitas:* ${act.id}
📅 *Tanggal:* ${act.tanggalTemuan}
👷 *PIC Mekanik:* ${act.pic}
📌 *Status:* ${getClosedStatusEmoji(act.status)} ${act.status}

📝 *Deskripsi Aktivitas:*
${act.deskripsiAktivitas}

⚡ *Action (Tindakan):*
${act.action}
${photoCount > 0 ? `\n📷 *DOKUMENTASI FOTO:* Terlampir ${photoCount} Foto Progres Pekerjaan` : ''}
---------------------------------------
${getWaBrandFooter(true)}`;
};

export const getMolPhotos = (mol?: Partial<MOLRecord> | null): string[] => {
  if (!mol) return [];
  const raw =
    mol.photoUrls && mol.photoUrls.length > 0
      ? mol.photoUrls
      : mol.photoUrl
      ? [mol.photoUrl]
      : [];
  const seen = new Set<string>();
  const valid: string[] = [];
  for (const u of raw) {
    const clean = typeof u === 'string' ? u.trim() : '';
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      valid.push(clean);
    }
  }
  return valid;
};

export const formatMolWhatsApp = (mol: MOLRecord): string => {
  const originatorsList = (mol.originators || [])
    .map(s => s.trim())
    .filter(Boolean);
  const mechanicsList = (mol.mechanics || [])
    .map(s => s.trim())
    .filter(Boolean);
  const partsList = (mol.parts || []).filter(
    p => (p.partName && p.partName.trim()) || (p.partNumber && p.partNumber.trim())
  );

  const originatorLines =
    originatorsList.length > 0
      ? originatorsList.map((name, idx) => `${idx + 1}. ${name}`).join('\n')
      : '1. -';

  const mechanicLines =
    mechanicsList.length > 0
      ? mechanicsList.map((name, idx) => `${idx + 1}. ${name}`).join('\n')
      : '1. -';

  const partLines =
    partsList.length > 0
      ? partsList
          .map((p, idx) => {
            const pName = (p.partName || '-').trim();
            const pNum = (p.partNumber || '-').trim();
            const qty = p.jumlah !== undefined && p.jumlah !== '' ? p.jumlah : 1;
            return `${idx + 1}. ${pName} | PN: ${pNum} | Qty: ${qty}`;
          })
          .join('\n')
      : '1. -';

  const photos = getMolPhotos(mol);
  const photoSection =
    photos.length > 0 ? `\n\n📷 *FOTO / GAMBAR MOL:* Terlampir ${photos.length} Foto` : '';

  return `MECHANIC ORDER LIST
CN      : ${mol.cn || '-'}
HM     : ${mol.hm ? mol.hm.toLocaleString() : '-'}
DATE  : ${mol.date || '-'}
NOTIF/MO : ${mol.notifMo || '-'}
MO DESC   : ${mol.moDescription || '-'}

ORIGINATOR
${originatorLines}

MECHANIC
${mechanicLines}

PART LIST
${partLines}${photoSection}

TERIMA KASIH`;
};

export interface ModuleAchievementWhatsAppStat {
  planned: number;
  plannedRealized: number;
  unplanned: number;
  totalRealized: number;
  pct: number;
}

export interface DashboardAchievementSummary {
  periodType: 'HARIAN' | 'BULANAN' | 'TAHUNAN';
  periodLabel: string;
  totalUnits: number;
  inspectedUnitsCount: number;
  uninspectedUnitsCount: number;
  totalInspections: number;
  achievementRate: number;
  dailyPlanned?: number;
  dailyPlannedRealized?: number;
  dailyUnplanned?: number;
  dailyTotalRealized?: number;
  dailyRigidStats?: ModuleAchievementWhatsAppStat;
  dailyArticStats?: ModuleAchievementWhatsAppStat;
  qa1RigidStats?: ModuleAchievementWhatsAppStat;
  qa1ArticStats?: ModuleAchievementWhatsAppStat;
  qa7RigidStats?: ModuleAchievementWhatsAppStat;
  qa7ArticStats?: ModuleAchievementWhatsAppStat;
  rigidCount: number;
  articCount: number;
  dailyRigidCount?: number;
  dailyArticCount?: number;
  qa1RigidCount?: number;
  qa1ArticCount?: number;
  qa7RigidCount?: number;
  qa7ArticCount?: number;
  bapTotal?: number;
  bapOpen?: number;
  bapInProgress?: number;
  bapCompleted?: number;
  backlogTotal?: number;
  backlogWaiting?: number;
  backlogReady?: number;
  backlogScheduled?: number;
  backlogClosed?: number;
  activityTotal?: number;
  activityDone?: number;
  activityClosed?: number;
  activityMonitoring?: number;
  activityPending?: number;
  runningCount: number;
  breakdownCount: number;
  standbyCount: number;
  defectItemsCount: number;
  backlogCount: number;
  activityCount: number;
  uninspectedUnitCodes: string[];
}

const fmtStat = (st?: ModuleAchievementWhatsAppStat, fallbackCount = 0) => {
  if (!st) return `*${fallbackCount} Form*`;
  return `*${st.pct.toFixed(1)}%* (Total: ${st.totalRealized}/${st.planned} | Plan: ${st.plannedRealized}, Tambahan: ${st.unplanned})`;
};

export const formatDashboardAchievementWhatsApp = (s: DashboardAchievementSummary): string => {
  const statusEmoji = s.achievementRate >= 85 ? '🟢' : s.achievementRate >= 60 ? '🟡' : '🔴';

  const uninspectedText = s.uninspectedUnitCodes.length > 0
    ? `⚠️ *Unit Planned Belum Terpenuhi / Tanpa HM (${s.uninspectedUnitCodes.length}):*\n${s.uninspectedUnitCodes.join(', ')}`
    : `✅ *Semua Unit Rencana Telah Terealisasi (HM Terisi)!*`;

  const dailyRatioText =
    s.dailyPlanned !== undefined
      ? `*${s.achievementRate.toFixed(1)}%* (${s.dailyTotalRealized ?? s.inspectedUnitsCount}/${s.dailyPlanned} Unit | Plan: ${s.dailyPlannedRealized ?? 0}, Tambahan: ${s.dailyUnplanned ?? 0})`
      : `*${s.achievementRate.toFixed(1)}%* (${s.inspectedUnitsCount}/${s.totalUnits} Unit)`;

  const showCompanyBrand = isCompanyBrandVisible();
  const companyBanner = showCompanyBrand
    ? `\n*${getAppSettings().general.companyName || 'PT. PAMAPERSADA NUSANTARA'} - MTBU*`
    : '';

  return `📊 *DASHBOARD PENCAPAIAN & MONITORING PLANT 2* 📊${companyBanner}
---------------------------------------
📅 *Periode:* ${s.periodType} (${s.periodLabel})
_(Syarat: HM Unit Terisi > 0 | Plan + Tambahan)_
${statusEmoji} *Pencapaian Daily Check:* ${dailyRatioText}

1️⃣ *DAILY CHECK (RIGID DT & ARTIC GR/CP/WL):*
• Daily Rigid (DT): ${fmtStat(s.dailyRigidStats, s.dailyRigidCount ?? s.rigidCount)}
• Daily Artic (GR/CP/WL): ${fmtStat(s.dailyArticStats, s.dailyArticCount ?? s.articCount)}
• Total Inspeksi Valid HM: *${s.totalInspections} Form*

2️⃣ *QA 1 PRE & QA 7 FINAL INSPECTION:*
• QA 1 Pre Rigid (DT): ${fmtStat(s.qa1RigidStats, s.qa1RigidCount ?? 0)}
• QA 1 Pre Artic (GR/CP/WL): ${fmtStat(s.qa1ArticStats, s.qa1ArticCount ?? 0)}
• QA 7 Final Rigid (DT): ${fmtStat(s.qa7RigidStats, s.qa7RigidCount ?? 0)}
• QA 7 Final Artic (GR/CP/WL): ${fmtStat(s.qa7ArticStats, s.qa7ArticCount ?? 0)}

3️⃣ *MONITORING BAP (${s.periodType}):*
• Total BAP: *${s.bapTotal ?? 0}* (Open: ${s.bapOpen ?? 0} | In Progress: ${s.bapInProgress ?? 0} | Completed: ${s.bapCompleted ?? 0})

4️⃣ *MONITORING BACKLOG (${s.periodType}):*
• Total Backlog: *${s.backlogTotal ?? s.backlogCount}* (Waiting: ${s.backlogWaiting ?? 0} | Ready: ${s.backlogReady ?? 0} | Scheduled: ${s.backlogScheduled ?? 0} | Closed: ${s.backlogClosed ?? 0})

5️⃣ *MONITORING ADD ACTIVITY (${s.periodType}):*
• Total Activity: *${s.activityTotal ?? s.activityCount}* (Done/Closed: ${(s.activityDone ?? 0) + (s.activityClosed ?? 0)} | Monitoring: ${s.activityMonitoring ?? 0} | Pending: ${s.activityPending ?? 0})

6️⃣ *RANGKUMAN STATUS UNIT:*
• Ready / Running: *${s.runningCount} Unit*
• Breakdown: *${s.breakdownCount} Unit*
• Standby / Service: *${s.standbyCount} Unit*
• Temuan Defect Checklist: *${s.defectItemsCount} Item*

---------------------------------------
${uninspectedText}
---------------------------------------
${showCompanyBrand ? '_Dilaporkan via Sistem Aplikasi Plant 2 MTBU - PAMA_' : '_Dilaporkan via Sistem Aplikasi Plant 2 MTBU_'}`;
};
