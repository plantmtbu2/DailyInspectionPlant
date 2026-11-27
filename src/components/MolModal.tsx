import React, { useState, useEffect, useRef } from 'react';
import { MOLPartItem, MOLRecord, CodeUnit } from '../types';
import { CodeUnitSelector } from './CodeUnitSelector';
import { PhotoUploader } from './PhotoUploader';
import { PhotoPreviewModal } from './PhotoPreviewModal';
import { WhatsAppGroupShareModal } from './WhatsAppGroupShareModal';
import { formatMolWhatsApp, getMolPhotos, shareToWhatsApp } from '../utils/whatsappFormatter';
import { formatDateForInput } from '../utils/dateUtils';
import { getVaultPhotos, readVaultPhotosAsync } from '../services/photoStorageService';
import {
  X,
  ClipboardList,
  Save,
  MessageSquare,
  Package,
  CheckCircle,
  Plus,
  Trash2,
  Users,
  Printer,
  UserPlus,
  Wrench,
  Camera,
} from 'lucide-react';

interface MolModalProps {
  isOpen: boolean;
  onClose: () => void;
  units: CodeUnit[];
  onSave: (item: MOLRecord) => Promise<void>;
  initialCn?: string;
  itemToEdit?: MOLRecord | null;
  onPrintPreview?: (item: MOLRecord) => void;
}

const createEmptyPart = (indexSeed = 1): MOLPartItem => ({
  id: `mol-part-${Date.now()}-${indexSeed}-${Math.floor(Math.random() * 1000)}`,
  partName: '',
  partNumber: '',
  jumlah: 1,
});

export const MolModal: React.FC<MolModalProps> = ({
  isOpen,
  onClose,
  units,
  onSave,
  initialCn = '',
  itemToEdit = null,
  onPrintPreview,
}) => {
  const [cn, setCn] = useState(initialCn);
  const [hm, setHm] = useState<string>('');
  const [date, setDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [notifMo, setNotifMo] = useState('');
  const [moDescription, setMoDescription] = useState('');
  const [originators, setOriginators] = useState<string[]>(['']);
  const [mechanics, setMechanics] = useState<string[]>(['']);
  const [parts, setParts] = useState<MOLPartItem[]>([createEmptyPart(1)]);
  const [photoUrls, setPhotoUrls] = useState<string[]>([]);
  const [photoUrl, setPhotoUrl] = useState<string | undefined>(itemToEdit?.photoUrl);
  const [previewPhoto, setPreviewPhoto] = useState<{
    urls: string[];
    index: number;
    title: string;
    subtitle?: string;
  } | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [savedItem, setSavedItem] = useState<MOLRecord | null>(null);
  const [waToast, setWaToast] = useState<string | null>(null);
  const [groupShareData, setGroupShareData] = useState<{
    title: string;
    message: string;
    photoUrls: string[];
  } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const initializedSessionKeyRef = useRef<string | null>(null);
  const hasUserEditedPhotosRef = useRef<boolean>(false);

  useEffect(() => {
    setFormError(null);
    setWaToast(null);
    if (!isOpen) {
      initializedSessionKeyRef.current = null;
      setSavedItem(null);
      return;
    }

    const sessionKey = itemToEdit ? `EDIT:${itemToEdit.id}` : `NEW:${initialCn || ''}`;
    if (initializedSessionKeyRef.current === sessionKey) {
      return;
    }
    initializedSessionKeyRef.current = sessionKey;
    hasUserEditedPhotosRef.current = false;

    if (itemToEdit) {
      setCn(itemToEdit.cn || '');
      setHm(itemToEdit.hm ? String(itemToEdit.hm) : '');
      setDate(formatDateForInput(itemToEdit.date) || new Date().toISOString().slice(0, 10));
      setNotifMo(itemToEdit.notifMo || '');
      setMoDescription(itemToEdit.moDescription || '');
      setOriginators(
        itemToEdit.originators && itemToEdit.originators.length > 0
          ? [...itemToEdit.originators]
          : ['']
      );
      setMechanics(
        itemToEdit.mechanics && itemToEdit.mechanics.length > 0
          ? [...itemToEdit.mechanics]
          : ['']
      );
      setParts(
        itemToEdit.parts && itemToEdit.parts.length > 0
          ? itemToEdit.parts.map((p, idx) => ({
              id: p.id || `mol-part-${idx}-${Date.now()}`,
              partName: p.partName || '',
              partNumber: p.partNumber || '',
              jumlah: p.jumlah !== undefined && p.jumlah !== '' ? p.jumlah : 1,
            }))
          : [createEmptyPart(1)]
      );

      const directPhotos = (
        itemToEdit.photoUrls && itemToEdit.photoUrls.length > 0
          ? itemToEdit.photoUrls
          : itemToEdit.photoUrl
          ? [itemToEdit.photoUrl]
          : []
      ).filter(Boolean);
      const vaultPhotos = getVaultPhotos('MOL', itemToEdit.id) || [];
      const existingPhotos = directPhotos.length > 0 ? [...directPhotos] : [...vaultPhotos];
      setPhotoUrls(existingPhotos);
      setPhotoUrl(existingPhotos[0] || undefined);

      if (existingPhotos.length === 0) {
        const targetId = itemToEdit.id;
        void readVaultPhotosAsync('MOL', targetId).then(dbPhotos => {
          if (
            dbPhotos &&
            dbPhotos.length > 0 &&
            !hasUserEditedPhotosRef.current &&
            initializedSessionKeyRef.current === `EDIT:${targetId}`
          ) {
            setPhotoUrls([...dbPhotos]);
            setPhotoUrl(dbPhotos[0]);
          }
        });
      }

      setSavedItem(null);
    } else {
      const matchedUnit = initialCn
        ? units.find(u => u.codeUnit.trim().toUpperCase() === initialCn.trim().toUpperCase())
        : undefined;
      setCn(initialCn || '');
      setHm(matchedUnit?.currentHm ? String(matchedUnit.currentHm) : '');
      setDate(new Date().toISOString().slice(0, 10));
      setNotifMo('');
      setMoDescription('');
      setOriginators(['']);
      setMechanics(['']);
      setParts([createEmptyPart(1)]);
      setPhotoUrls([]);
      setPhotoUrl(undefined);
      setSavedItem(null);
    }
  }, [itemToEdit, initialCn, isOpen, units]);

  if (!isOpen) return null;

  // Multi-Originator Handlers
  const handleAddOriginator = () => {
    setOriginators(prev => [...prev, '']);
  };
  const handleUpdateOriginator = (idx: number, val: string) => {
    setOriginators(prev => prev.map((item, i) => (i === idx ? val : item)));
  };
  const handleRemoveOriginator = (idx: number) => {
    if (originators.length <= 1) {
      setOriginators(['']);
      return;
    }
    setOriginators(prev => prev.filter((_, i) => i !== idx));
  };

  // Multi-Mechanic Handlers
  const handleAddMechanic = () => {
    setMechanics(prev => [...prev, '']);
  };
  const handleUpdateMechanic = (idx: number, val: string) => {
    setMechanics(prev => prev.map((item, i) => (i === idx ? val : item)));
  };
  const handleRemoveMechanic = (idx: number) => {
    if (mechanics.length <= 1) {
      setMechanics(['']);
      return;
    }
    setMechanics(prev => prev.filter((_, i) => i !== idx));
  };

  // Multi-Part Handlers (Part Name, Part Number, Jumlah aligned)
  const handleAddPart = () => {
    setParts(prev => [...prev, createEmptyPart(prev.length + 1)]);
  };
  const handleUpdatePart = (id: string, field: keyof MOLPartItem, val: string | number) => {
    setParts(prev => prev.map(p => (p.id === id ? { ...p, [field]: val } : p)));
  };
  const handleRemovePart = (id: string) => {
    if (parts.length <= 1) {
      setParts([createEmptyPart(1)]);
      return;
    }
    setParts(prev => prev.filter(p => p.id !== id));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCn = cn.trim().toUpperCase();
    if (!cleanCn) {
      setFormError('Pilih atau masukkan CN (Code Unit) terlebih dahulu.');
      return;
    }
    if (!notifMo.trim()) {
      setFormError('Mohon isi nomor NOTIF / MO.');
      return;
    }
    if (!moDescription.trim()) {
      setFormError('Mohon isi MO DESCRIPTION.');
      return;
    }

    const cleanOriginators = originators.map(s => s.trim()).filter(Boolean);
    if (cleanOriginators.length === 0) {
      setFormError('Mohon isi minimal 1 nama ORIGINATOR.');
      return;
    }

    const cleanMechanics = mechanics.map(s => s.trim()).filter(Boolean);
    if (cleanMechanics.length === 0) {
      setFormError('Mohon isi minimal 1 nama MECHANIC.');
      return;
    }

    const cleanParts: MOLPartItem[] = parts
      .filter(p => p.partName.trim() || p.partNumber.trim())
      .map((p, idx) => ({
        id: p.id || `mol-part-${idx + 1}`,
        partName: p.partName.trim().toUpperCase() || '-',
        partNumber: p.partNumber.trim().toUpperCase() || '-',
        jumlah: Number(p.jumlah) > 0 ? Number(p.jumlah) : String(p.jumlah).trim() || 1,
      }));

    if (cleanParts.length === 0) {
      setFormError('Mohon isi minimal 1 baris Part Name / Part Number & Jumlah.');
      return;
    }

    setFormError(null);

    try {
      setIsSubmitting(true);
      const generatedId = itemToEdit
        ? itemToEdit.id
        : `MOL-${cleanCn}-${Date.now().toString().slice(-4)}`;

      const finalPhotos = photoUrls.filter(Boolean);
      const record: MOLRecord = {
        id: generatedId,
        cn: cleanCn,
        hm: Number(hm) || 0,
        date: date || new Date().toISOString().slice(0, 10),
        notifMo: notifMo.trim().toUpperCase(),
        moDescription: moDescription.trim(),
        originators: cleanOriginators,
        mechanics: cleanMechanics,
        parts: cleanParts,
        photoUrl: finalPhotos.length > 0 ? finalPhotos[0] : undefined,
        photoUrls: finalPhotos,
        syncedToSheets: true,
        createdAt: itemToEdit ? itemToEdit.createdAt : new Date().toISOString(),
      };

      await onSave(record);
      setSavedItem(record);
    } catch (err: any) {
      setFormError(err?.message || 'Gagal menyimpan data MOL');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReset = () => {
    setSavedItem(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-sm animate-fade-in">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-2xl overflow-hidden shadow-2xl flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-900/60 shrink-0">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 bg-amber-500/10 text-amber-400 rounded-lg border border-amber-500/20">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white uppercase">
                {itemToEdit ? 'Edit Mechanic Order List (MOL)' : 'Input Mechanic Order List (MOL)'}
              </h2>
              <p className="text-xs text-slate-400">
                {itemToEdit
                  ? `Mengubah MOL ${itemToEdit.id} (${itemToEdit.cn})`
                  : 'Pengajuan order part mekanik & sinkronisasi otomatis sheet MOL'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1 text-xs">
          {savedItem ? (
            <div className="p-4 sm:p-5 text-center space-y-4">
              <div className="w-14 h-14 bg-emerald-500/20 text-emerald-400 rounded-full flex items-center justify-center mx-auto border border-emerald-500/30">
                <CheckCircle className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">
                  {itemToEdit ? 'Data MOL Berhasil Diperbarui!' : 'Data MOL Berhasil Disimpan!'}
                </h3>
                <p className="text-xs text-slate-300 mt-1">
                  CN: <strong className="text-amber-400 font-mono">{savedItem.cn}</strong> | NOTIF/MO:{' '}
                  <strong className="font-mono text-white">{savedItem.notifMo}</strong>
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Tersimpan di perangkat &amp; otomatis disinkronkan ke Google Sheet tab MOL.
                </p>
              </div>

              {/* Exact Output Format Preview */}
              <div className="text-left bg-slate-950 border border-slate-800 rounded-xl p-3.5 font-mono text-[11px] text-slate-200 whitespace-pre-wrap max-h-56 overflow-y-auto">
                {formatMolWhatsApp(savedItem)}
              </div>

              {/* Saved Photo Preview Strip */}
              {getMolPhotos(savedItem).length > 0 && (
                <div className="text-left bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2">
                  <div className="flex items-center space-x-1.5 text-[11px] font-semibold text-amber-400">
                    <Camera className="w-3.5 h-3.5" />
                    <span>Foto / Gambar Terlampir ({getMolPhotos(savedItem).length} Foto)</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {getMolPhotos(savedItem).map((pUrl, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() =>
                          setPreviewPhoto({
                            urls: getMolPhotos(savedItem),
                            index: idx,
                            title: `Foto MOL ${savedItem.cn}`,
                            subtitle: `NOTIF/MO: ${savedItem.notifMo}`,
                          })
                        }
                        className="w-16 h-16 rounded-lg overflow-hidden border border-slate-700 hover:border-amber-400 transition"
                      >
                        <img src={pUrl} alt={`Foto MOL ${idx + 1}`} className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {waToast && (
                <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] font-semibold">
                  {waToast}
                </div>
              )}

              {/* Action Buttons */}
              <div className="pt-2 grid grid-cols-1 sm:grid-cols-3 gap-2.5 max-w-lg mx-auto">
                <button
                  type="button"
                  onClick={() =>
                    shareToWhatsApp(formatMolWhatsApp(savedItem), {
                      photoUrls: getMolPhotos(savedItem),
                      title: `MOL ${savedItem.cn} - ${savedItem.notifMo}`,
                      onToast: msg => setWaToast(msg),
                    })
                  }
                  className="w-full py-2.5 px-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold flex items-center justify-center space-x-2 shadow-lg shadow-emerald-600/20 active:scale-95 transition"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>
                    {getMolPhotos(savedItem).length > 0
                      ? `Share WA (+${getMolPhotos(savedItem).length} Foto)`
                      : 'Share WA'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setGroupShareData({
                      title: `MOL ${savedItem.cn} - ${savedItem.notifMo}`,
                      message: formatMolWhatsApp(savedItem),
                      photoUrls: getMolPhotos(savedItem),
                    })
                  }
                  className="w-full py-2.5 px-3 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold flex items-center justify-center space-x-2 shadow-lg shadow-teal-600/20 active:scale-95 transition"
                >
                  <Users className="w-4 h-4" />
                  <span>Group WA</span>
                </button>

                {onPrintPreview && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = savedItem;
                      handleReset();
                      onPrintPreview(target);
                    }}
                    className="w-full py-2.5 px-3 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-bold flex items-center justify-center space-x-2 shadow-lg shadow-amber-500/20 active:scale-95 transition"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Cetak PDF</span>
                  </button>
                )}
              </div>

              <div className="pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={handleReset}
                  className="px-6 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-medium"
                >
                  Tutup
                </button>
              </div>
            </div>
          ) : (
            <form id="mol-form" onSubmit={handleSubmit} className="space-y-4">
              {formError && (
                <div className="p-3 bg-rose-500/15 border border-rose-500/30 rounded-xl text-rose-300 text-xs font-semibold">
                  {formError}
                </div>
              )}

              {/* 1. CN (Code Unit) */}
              <CodeUnitSelector
                units={units}
                selectedCodeUnit={cn}
                label="1. CN (CODE UNIT) *"
                onChange={u => {
                  const nextCn = u ? u.codeUnit : '';
                  setCn(nextCn);
                  if (u && u.currentHm > 0 && (!itemToEdit || !hm || hm === '0')) {
                    setHm(String(u.currentHm));
                  }
                }}
              />

              {/* 2. HM, 3. DATE, 4. NOTIF/MO */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">2. HM (Hour Meter) *</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={hm}
                    onChange={e => setHm(e.target.value)}
                    placeholder="Contoh: 14520"
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono focus:border-amber-400 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1">3. DATE *</label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={e => setDate(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono focus:border-amber-400 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1">4. NOTIF / MO *</label>
                  <input
                    type="text"
                    required
                    value={notifMo}
                    onChange={e => setNotifMo(e.target.value)}
                    placeholder="Contoh: 11892045"
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono uppercase focus:border-amber-400 outline-none"
                  />
                </div>
              </div>

              {/* 5. MO DESCRIPTION */}
              <div>
                <label className="block text-slate-300 font-semibold mb-1">5. MO DESCRIPTION *</label>
                <textarea
                  required
                  rows={2}
                  value={moDescription}
                  onChange={e => setMoDescription(e.target.value)}
                  placeholder="Contoh: REPLACE HOSE HYDRAULIC STEERING LEAKING"
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl p-3 text-white focus:border-amber-400 outline-none resize-none"
                />
              </div>

              {/* 6. ORIGINATOR (Multi-Person) & 7. MECHANIC (Multi-Person) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* 6. ORIGINATOR */}
                <div className="bg-slate-850/70 border border-slate-750 rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-1.5">
                      <UserPlus className="w-4 h-4 text-sky-400" />
                      <span className="text-xs font-bold text-white uppercase">
                        6. ORIGINATOR ({originators.length})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleAddOriginator}
                      className="py-1 px-2 bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/30 rounded-lg text-[10px] font-bold flex items-center space-x-1 transition"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Tambah</span>
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {originators.map((name, idx) => (
                      <div key={`orig-${idx}`} className="flex items-center space-x-1.5">
                        <span className="w-5 h-6 rounded bg-slate-800 text-sky-400 font-mono text-[10px] font-bold flex items-center justify-center shrink-0">
                          {idx + 1}.
                        </span>
                        <input
                          type="text"
                          value={name}
                          onChange={e => handleUpdateOriginator(idx, e.target.value)}
                          placeholder={`Nama Originator ${idx + 1}`}
                          className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:border-sky-400 outline-none"
                        />
                        {originators.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveOriginator(idx)}
                            className="p-1 text-slate-400 hover:text-rose-400 rounded-lg hover:bg-rose-500/10 transition"
                            title="Hapus originator"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* 7. MECHANIC */}
                <div className="bg-slate-850/70 border border-slate-750 rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-1.5">
                      <Wrench className="w-4 h-4 text-emerald-400" />
                      <span className="text-xs font-bold text-white uppercase">
                        7. MECHANIC ({mechanics.length})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleAddMechanic}
                      className="py-1 px-2 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 rounded-lg text-[10px] font-bold flex items-center space-x-1 transition"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Tambah</span>
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {mechanics.map((name, idx) => (
                      <div key={`mech-${idx}`} className="flex items-center space-x-1.5">
                        <span className="w-5 h-6 rounded bg-slate-800 text-emerald-400 font-mono text-[10px] font-bold flex items-center justify-center shrink-0">
                          {idx + 1}.
                        </span>
                        <input
                          type="text"
                          value={name}
                          onChange={e => handleUpdateMechanic(idx, e.target.value)}
                          placeholder={`Nama Mekanik ${idx + 1}`}
                          className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:border-emerald-400 outline-none"
                        />
                        {mechanics.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveMechanic(idx)}
                            className="p-1 text-slate-400 hover:text-rose-400 rounded-lg hover:bg-rose-500/10 transition"
                            title="Hapus mekanik"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* 8. PART NAME, 9. PART NUMBER, 10. JUMLAH (Aligned Multi-Row Part List) */}
              <div className="bg-slate-850/70 border border-slate-750 rounded-xl p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center space-x-2">
                    <div className="p-1.5 bg-amber-500/10 text-amber-400 rounded-lg">
                      <Package className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="text-xs font-bold text-white block">
                        8-10. PART LIST: PART NAME, PART NUMBER &amp; JUMLAH ({parts.length} Item)
                      </span>
                      <span className="text-[10px] text-slate-400">
                        Bisa menambah lebih dari 1 part — jumlah otomatis sejajar dengan masing-masing Part Name &amp; Part Number
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleAddPart}
                    className="py-1.5 px-2.5 bg-amber-500 hover:bg-amber-400 active:scale-95 text-slate-950 font-bold rounded-lg text-[11px] flex items-center space-x-1 transition shadow-sm shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ Tambah Part</span>
                  </button>
                </div>

                {/* Desktop Column Headers */}
                <div className="hidden sm:grid sm:grid-cols-[28px_1.5fr_1.2fr_90px_32px] gap-2 px-2 text-[10px] font-mono uppercase text-slate-400 font-bold">
                  <span>No</span>
                  <span>8. Part Name</span>
                  <span>9. Part Number</span>
                  <span>10. Jumlah</span>
                  <span />
                </div>

                <div className="space-y-2">
                  {parts.map((p, index) => (
                    <div
                      key={p.id}
                      className="bg-slate-900/90 border border-slate-800 rounded-xl p-2.5 grid grid-cols-1 sm:grid-cols-[28px_1.5fr_1.2fr_90px_32px] gap-2 items-center"
                    >
                      <div className="w-6 h-6 rounded-full bg-slate-800 text-amber-400 text-[10px] font-bold flex items-center justify-center shrink-0">
                        {index + 1}
                      </div>

                      {/* 8. Part Name */}
                      <div>
                        <label className="block text-slate-400 text-[9px] uppercase font-semibold mb-0.5 sm:hidden">
                          8. Part Name
                        </label>
                        <input
                          type="text"
                          value={p.partName}
                          onChange={e => handleUpdatePart(p.id, 'partName', e.target.value)}
                          placeholder="Nama Part (cth: HOSE ASSY)"
                          className="w-full bg-slate-850 border border-slate-750 rounded-lg px-2.5 py-1.5 text-xs text-white uppercase focus:border-amber-400 outline-none placeholder:text-slate-500"
                        />
                      </div>

                      {/* 9. Part Number */}
                      <div>
                        <label className="block text-slate-400 text-[9px] uppercase font-semibold mb-0.5 sm:hidden">
                          9. Part Number
                        </label>
                        <input
                          type="text"
                          value={p.partNumber}
                          onChange={e => handleUpdatePart(p.id, 'partNumber', e.target.value)}
                          placeholder="Part No (cth: 123-4567)"
                          className="w-full bg-slate-850 border border-slate-750 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono uppercase focus:border-amber-400 outline-none placeholder:text-slate-500"
                        />
                      </div>

                      {/* 10. Jumlah */}
                      <div>
                        <label className="block text-slate-400 text-[9px] uppercase font-semibold mb-0.5 sm:hidden">
                          10. Jumlah
                        </label>
                        <input
                          type="number"
                          min="1"
                          value={p.jumlah}
                          onChange={e => handleUpdatePart(p.id, 'jumlah', e.target.value)}
                          placeholder="Qty"
                          className="w-full bg-slate-850 border border-slate-750 rounded-lg px-2 py-1.5 text-xs text-white font-mono text-center focus:border-amber-400 outline-none"
                        />
                      </div>

                      {/* Delete Part Row */}
                      <div className="flex justify-end">
                        {parts.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemovePart(p.id)}
                            title="Hapus baris part ini"
                            className="p-1.5 text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between pt-1 border-t border-slate-800 text-[10px] text-slate-400">
                  <span>
                    Total Item Part:{' '}
                    <strong className="text-white">
                      {parts.filter(p => p.partName.trim() || p.partNumber.trim()).length} baris
                    </strong>
                  </span>
                  <span>
                    Total Jumlah:{' '}
                    <strong className="text-amber-400 font-mono">
                      {parts.reduce((sum, p) => sum + (Number(p.jumlah) || 0), 0)} Qty
                    </strong>
                  </span>
                </div>
              </div>

              {/* Foto / Gambar MOL (Dikirim bersamaan saat Share WA & Print PDF) */}
              <PhotoUploader
                photoUrl={photoUrl}
                photoUrls={photoUrls}
                onChangePhotos={next => {
                  hasUserEditedPhotosRef.current = true;
                  setPhotoUrls(next);
                }}
                onChange={nextSingle => {
                  hasUserEditedPhotosRef.current = true;
                  setPhotoUrl(nextSingle);
                }}
                label="Foto / Gambar MOL (Dikirim bersamaan saat Share WA & Print PDF)"
                description="Unggah foto part, kerusakan, atau catatan lapangan dari kamera / galeri (bisa lebih dari 1 foto)"
                onPreviewFullscreen={(url, idx, all) =>
                  setPreviewPhoto({
                    urls: all || [url],
                    index: idx || 0,
                    title: `Foto MOL: ${cn || 'Unit'}`,
                    subtitle: notifMo ? `NOTIF/MO: ${notifMo}` : 'Mechanic Order List',
                  })
                }
              />
            </form>
          )}
        </div>

        {/* Footer */}
        {!savedItem && (
          <div className="px-5 py-3.5 border-t border-slate-800 bg-slate-900/80 flex items-center justify-between shrink-0">
            <button
              type="button"
              onClick={handleReset}
              className="px-3 py-2 text-xs text-slate-400 hover:text-white"
            >
              Batal
            </button>
            <button
              type="submit"
              form="mol-form"
              disabled={isSubmitting}
              className="py-2.5 px-5 bg-amber-500 hover:bg-amber-400 active:scale-95 text-slate-950 font-bold rounded-xl text-xs flex items-center space-x-2 transition shadow-lg shadow-amber-500/20 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>
                {isSubmitting
                  ? 'Menyimpan...'
                  : itemToEdit
                  ? 'Simpan Perubahan & Sync Sheet MOL'
                  : 'Simpan MOL & Sync Sheet MOL'}
              </span>
            </button>
          </div>
        )}
      </div>

      {previewPhoto && (
        <PhotoPreviewModal
          isOpen={true}
          onClose={() => setPreviewPhoto(null)}
          photoUrls={previewPhoto.urls}
          initialIndex={previewPhoto.index}
          title={previewPhoto.title}
          subtitle={previewPhoto.subtitle}
        />
      )}

      <WhatsAppGroupShareModal
        isOpen={!!groupShareData}
        onClose={() => setGroupShareData(null)}
        title={groupShareData?.title || ''}
        messageText={groupShareData?.message || ''}
        photoUrls={groupShareData?.photoUrls || []}
      />
    </div>
  );
};
