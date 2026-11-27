import React, { useState } from 'react';
import { MOLRecord, CodeUnit } from '../types';
import {
  ClipboardList,
  Plus,
  Search,
  MessageSquare,
  Printer,
  Package,
  Calendar,
  Edit3,
  Trash2,
  Eye,
  Users,
  Gauge,
  UserCheck,
  Wrench,
  X,
  Camera,
} from 'lucide-react';
import { WhatsAppGroupShareModal } from '../components/WhatsAppGroupShareModal';
import { PhotoPreviewModal } from '../components/PhotoPreviewModal';
import { formatMolWhatsApp, getMolPhotos, shareToWhatsApp } from '../utils/whatsappFormatter';
import { formatDateForInput } from '../utils/dateUtils';

interface MolViewProps {
  molList: MOLRecord[];
  units?: CodeUnit[];
  onOpenCreate: () => void;
  onEditItem: (item: MOLRecord) => void;
  onDeleteItem: (item: MOLRecord) => void;
  onPrintPreview: (item: MOLRecord) => void;
  onViewItem?: (item: MOLRecord) => void;
}

export const MolView: React.FC<MolViewProps> = ({
  molList,
  onOpenCreate,
  onEditItem,
  onDeleteItem,
  onPrintPreview,
  onViewItem,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterUnit, setFilterUnit] = useState<string>('ALL');
  const [filterDate, setFilterDate] = useState<string>('');
  const [groupShareData, setGroupShareData] = useState<{
    title: string;
    message: string;
    photoUrls: string[];
  } | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<{
    urls: string[];
    index: number;
    title: string;
  } | null>(null);

  const availableUnits = Array.from(new Set(molList.map(m => m.cn).filter(Boolean)));

  const filtered = molList.filter(item => {
    const q = searchTerm.trim().toLowerCase();
    const matchesSearch =
      !q ||
      item.cn.toLowerCase().includes(q) ||
      item.notifMo.toLowerCase().includes(q) ||
      item.moDescription.toLowerCase().includes(q) ||
      item.originators.some(o => o.toLowerCase().includes(q)) ||
      item.mechanics.some(m => m.toLowerCase().includes(q)) ||
      item.parts.some(
        p => p.partName.toLowerCase().includes(q) || p.partNumber.toLowerCase().includes(q)
      );

    const matchesUnit = filterUnit === 'ALL' || item.cn === filterUnit;
    const itemIsoDate = formatDateForInput(item.date);
    const matchesDate = !filterDate || itemIsoDate === filterDate || item.date === filterDate;
    return matchesSearch && matchesUnit && matchesDate;
  });

  return (
    <div className="space-y-4 pb-20">
      {/* Industrial Toolbar */}
      <div className="bg-[#18181b] p-4 rounded border border-[rgba(242,239,235,0.1)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <span className="font-mono text-[10px] text-[rgba(242,239,235,0.5)] uppercase tracking-wider">
            Category:
          </span>
          <span className="font-syne font-extrabold text-base sm:text-lg text-[#f2efeb] tracking-tight ml-2 uppercase">
            MOL — MECHANIC ORDER LIST
          </span>
          <p className="text-xs text-[rgba(242,239,235,0.5)] font-mono mt-0.5">
            Daftar pengajuan part mekanik (CN, HM, Notif/MO, Originator, Mechanic &amp; Part List) terintegrasi Google Sheet
          </p>
        </div>

        <button
          onClick={onOpenCreate}
          className="bg-[#facc15] hover:bg-[#fde047] text-[#111113] border-none px-4 py-2.5 rounded font-mono font-black text-xs uppercase tracking-wider flex items-center justify-center space-x-2 transition active:scale-95 shadow-md shadow-[#facc15]/20 shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>+ Tambah MOL</span>
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="space-y-2.5">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[rgba(242,239,235,0.4)] absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="FILTER MOL: CN, Notif/MO, MO Description, Originator, Mechanic, Part Name/Number..."
              className="w-full bg-[#18181b] border border-[rgba(242,239,235,0.15)] hover:border-[rgba(242,239,235,0.25)] rounded pl-9 pr-3 py-2 text-xs font-mono text-[#f2efeb] placeholder-[rgba(242,239,235,0.4)] focus:border-[#facc15] outline-none transition"
            />
          </div>

          <div className="flex items-center space-x-1.5 shrink-0">
            <div className="relative flex items-center">
              <Calendar className="w-3.5 h-3.5 text-[rgba(242,239,235,0.45)] absolute left-2.5 pointer-events-none" />
              <input
                type="date"
                value={filterDate}
                onChange={e => setFilterDate(e.target.value)}
                className="bg-[#18181b] border border-[rgba(242,239,235,0.15)] rounded pl-8 pr-2.5 py-2 text-xs font-mono text-[#f2efeb] focus:border-[#facc15] outline-none"
                title="Filter berdasarkan tanggal MOL"
              />
            </div>
            {filterDate && (
              <button
                type="button"
                onClick={() => setFilterDate('')}
                className="p-2 rounded bg-[#18181b] border border-[rgba(242,239,235,0.15)] text-[rgba(242,239,235,0.6)] hover:text-[#f2efeb]"
                title="Reset filter tanggal"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Filter per CN Unit */}
        {availableUnits.length > 0 && (
          <div className="flex items-center space-x-1.5 overflow-x-auto pb-1 text-xs">
            <span className="text-[11px] text-[rgba(242,239,235,0.5)] font-mono uppercase shrink-0">CN:</span>
            <button
              onClick={() => setFilterUnit('ALL')}
              className={`px-2.5 py-1 rounded text-[11px] font-mono font-bold whitespace-nowrap transition border ${
                filterUnit === 'ALL'
                  ? 'bg-[rgba(250,204,21,0.1)] text-[#facc15] border-[#facc15]'
                  : 'bg-[#18181b] text-[rgba(242,239,235,0.6)] border-[rgba(242,239,235,0.1)] hover:border-[rgba(242,239,235,0.25)]'
              }`}
            >
              Semua ({molList.length})
            </button>
            {availableUnits.map(u => {
              const uCount = molList.filter(m => m.cn === u).length;
              return (
                <button
                  key={`mol-unit-${u}`}
                  onClick={() => setFilterUnit(u)}
                  className={`px-2.5 py-1 rounded text-[11px] font-mono font-bold whitespace-nowrap transition border ${
                    filterUnit === u
                      ? 'bg-[rgba(250,204,21,0.1)] text-[#facc15] border-[#facc15]'
                      : 'bg-[#18181b] text-[rgba(242,239,235,0.6)] border-[rgba(242,239,235,0.1)] hover:border-[rgba(242,239,235,0.25)]'
                  }`}
                >
                  {u} ({uCount})
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* MOL Cards List */}
      <div className="space-y-3.5">
        {filtered.map((item, index) => {
          const totalQty = item.parts.reduce((sum, p) => sum + (Number(p.jumlah) || 0), 0);
          const photos = getMolPhotos(item);
          return (
            <div
              key={`${item.id}-${index}`}
              className="bg-[#18181b] border border-[rgba(242,239,235,0.1)] hover:border-[rgba(242,239,235,0.25)] rounded p-4 sm:p-5 space-y-3.5 transition shadow-sm"
            >
              {/* Top Row */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-syne font-extrabold text-2xl tracking-tight text-[#f2efeb]">
                      {item.cn}
                    </h2>
                    <span className="font-mono text-xs text-[#facc15] bg-[#facc15]/10 px-2 py-0.5 rounded border border-[#facc15]/30 font-bold">
                      NOTIF/MO: {item.notifMo || '-'}
                    </span>
                    <span className="font-mono text-xs text-sky-400 bg-sky-500/10 px-2 py-0.5 rounded border border-sky-500/30 flex items-center space-x-1">
                      <Gauge className="w-3 h-3" />
                      <span>HM: {item.hm ? item.hm.toLocaleString() : '-'}</span>
                    </span>
                  </div>
                  <div className="flex items-center space-x-3 text-xs text-[rgba(242,239,235,0.5)] mt-1 font-mono">
                    <span className="flex items-center space-x-1">
                      <Calendar className="w-3.5 h-3.5 text-[rgba(242,239,235,0.4)]" />
                      <span>DATE: {item.date}</span>
                    </span>
                    <span>•</span>
                    <span>ID: {item.id}</span>
                  </div>
                </div>

                {/* Actions: View, WA, Group WA, Print, Edit, Delete */}
                <div className="flex items-center space-x-1.5 shrink-0">
                  {onViewItem && (
                    <button
                      onClick={() => onViewItem(item)}
                      title="Lihat Detail MOL"
                      className="w-8 h-8 rounded flex items-center justify-center bg-[rgba(242,239,235,0.06)] hover:bg-sky-500/20 border border-[rgba(242,239,235,0.1)] hover:border-sky-500/40 text-sky-400 transition"
                    >
                      <Eye className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    onClick={() =>
                      shareToWhatsApp(formatMolWhatsApp(item), {
                        photoUrls: photos,
                        title: `MOL ${item.cn} - ${item.notifMo}`,
                      })
                    }
                    title="Share ke WhatsApp (Format MECHANIC ORDER LIST + Foto)"
                    className="w-8 h-8 rounded flex items-center justify-center bg-[rgba(242,239,235,0.06)] hover:bg-emerald-500/20 border border-[rgba(242,239,235,0.1)] hover:border-emerald-500/40 text-emerald-400 transition"
                  >
                    <MessageSquare className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() =>
                      setGroupShareData({
                        title: `MOL ${item.cn} - ${item.notifMo}`,
                        message: formatMolWhatsApp(item),
                        photoUrls: photos,
                      })
                    }
                    title="Share Langsung ke Group WhatsApp"
                    className="w-8 h-8 rounded flex items-center justify-center bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/35 text-emerald-300 transition"
                  >
                    <Users className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => onPrintPreview(item)}
                    title="Cetak PDF / Print MECHANIC ORDER LIST"
                    className="w-8 h-8 rounded flex items-center justify-center bg-[rgba(242,239,235,0.06)] hover:bg-[#facc15]/20 border border-[rgba(242,239,235,0.1)] hover:border-[#facc15]/40 text-[#facc15] transition"
                  >
                    <Printer className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => onEditItem(item)}
                    title="Edit data MOL ini"
                    className="w-8 h-8 rounded flex items-center justify-center bg-[rgba(242,239,235,0.06)] hover:bg-amber-500/20 border border-[rgba(242,239,235,0.1)] hover:border-amber-500/40 text-amber-300 transition"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => onDeleteItem(item)}
                    title="Hapus data MOL ini"
                    className="w-8 h-8 rounded flex items-center justify-center bg-[rgba(242,239,235,0.06)] hover:bg-rose-500/20 border border-[rgba(242,239,235,0.1)] hover:border-rose-500/40 text-rose-400 transition"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* MO Description */}
              <div className="bg-[#111113] rounded p-3 border border-[rgba(242,239,235,0.1)] text-xs text-[#f2efeb]">
                <span className="font-mono text-[10px] text-[#facc15] font-bold block uppercase tracking-wider mb-1">
                  MO DESCRIPTION:
                </span>
                <p className="leading-relaxed whitespace-pre-line">{item.moDescription}</p>
              </div>

              {/* Originator & Mechanic Grids */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="bg-[#111113] rounded p-3 border border-[rgba(242,239,235,0.1)] space-y-1.5">
                  <div className="flex items-center space-x-1.5 text-sky-400 font-mono font-bold text-[11px] uppercase">
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>ORIGINATOR ({item.originators.length})</span>
                  </div>
                  <div className="space-y-1 font-mono text-xs text-[#f2efeb]">
                    {item.originators.map((orig, oIdx) => (
                      <div key={oIdx} className="flex items-center space-x-2">
                        <span className="text-[rgba(242,239,235,0.5)] w-5 shrink-0">{oIdx + 1}.</span>
                        <span className="font-semibold">{orig}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-[#111113] rounded p-3 border border-[rgba(242,239,235,0.1)] space-y-1.5">
                  <div className="flex items-center space-x-1.5 text-emerald-400 font-mono font-bold text-[11px] uppercase">
                    <Wrench className="w-3.5 h-3.5" />
                    <span>MECHANIC ({item.mechanics.length})</span>
                  </div>
                  <div className="space-y-1 font-mono text-xs text-[#f2efeb]">
                    {item.mechanics.map((mech, mIdx) => (
                      <div key={mIdx} className="flex items-center space-x-2">
                        <span className="text-[rgba(242,239,235,0.5)] w-5 shrink-0">{mIdx + 1}.</span>
                        <span className="font-semibold">{mech}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Part List (Aligned Part Name, Part Number, Jumlah) */}
              <div className="bg-[#111113] border border-[rgba(242,239,235,0.1)] rounded p-3 text-xs space-y-2">
                <div className="flex items-center justify-between border-b border-[rgba(242,239,235,0.1)] pb-1.5">
                  <div className="flex items-center space-x-1.5 text-[#facc15] font-mono font-bold text-[11px] uppercase tracking-wider">
                    <Package className="w-3.5 h-3.5" />
                    <span>PART LIST ({item.parts.length} Item)</span>
                  </div>
                  <span className="text-[10px] bg-[rgba(250,204,21,0.1)] text-[#facc15] font-mono font-bold px-2 py-0.5 rounded border border-[#facc15]/30">
                    Total Jumlah: {totalQty}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs border-collapse">
                    <thead>
                      <tr className="text-[10px] text-[rgba(242,239,235,0.5)] uppercase border-b border-[rgba(242,239,235,0.1)]">
                        <th className="py-1.5 pr-2 w-8">No</th>
                        <th className="py-1.5 pr-3">Part Name</th>
                        <th className="py-1.5 pr-3">Part Number</th>
                        <th className="py-1.5 text-right w-20">Jumlah</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[rgba(242,239,235,0.06)]">
                      {item.parts.map((p, pIdx) => (
                        <tr key={`${item.id}-part-${p.id || pIdx}`}>
                          <td className="py-1.5 pr-2 text-[#facc15] font-bold">{pIdx + 1}.</td>
                          <td className="py-1.5 pr-3 text-[#f2efeb] font-semibold">{p.partName || '-'}</td>
                          <td className="py-1.5 pr-3 text-[rgba(242,239,235,0.75)]">{p.partNumber || '-'}</td>
                          <td className="py-1.5 text-right font-bold text-[#facc15]">{p.jumlah}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Foto / Gambar MOL */}
              {photos.length > 0 && (
                <div className="bg-[#111113] border border-[rgba(242,239,235,0.1)] rounded p-3 space-y-2">
                  <div className="flex items-center space-x-1.5 text-[#facc15] font-mono font-bold text-[11px] uppercase tracking-wider">
                    <Camera className="w-3.5 h-3.5" />
                    <span>FOTO / GAMBAR MOL ({photos.length} Foto)</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {photos.map((pUrl, pIdx) => (
                      <button
                        key={pIdx}
                        type="button"
                        onClick={() =>
                          setPreviewPhoto({
                            urls: photos,
                            index: pIdx,
                            title: `Foto MOL ${item.cn} (${item.notifMo})`,
                          })
                        }
                        className="relative group w-20 h-20 rounded overflow-hidden border border-[rgba(242,239,235,0.15)] hover:border-[#facc15] transition"
                      >
                        <img
                          src={pUrl}
                          alt={`Foto MOL ${pIdx + 1}`}
                          className="w-full h-full object-cover group-hover:scale-105 transition duration-200"
                        />
                        <span className="absolute bottom-0 right-0 bg-black/80 text-[#facc15] text-[9px] font-mono font-bold px-1 py-0.5 rounded-tl">
                          #{pIdx + 1}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Footer Photo Count & Terima Kasih */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[rgba(242,239,235,0.1)] text-[11px] font-mono">
                <span className="text-[rgba(242,239,235,0.6)] flex items-center space-x-1.5">
                  <Camera className="w-3.5 h-3.5 text-[#facc15]" />
                  <span>{photos.length > 0 ? `${photos.length} Foto Siap Dikirim ke WA & PDF` : 'Tanpa Lampiran Foto'}</span>
                </span>
                <span className="text-[rgba(242,239,235,0.7)] font-bold uppercase">TERIMA KASIH</span>
              </div>
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="text-center py-12 bg-[#18181b] rounded border border-[rgba(242,239,235,0.1)]">
            <ClipboardList className="w-10 h-10 text-[rgba(242,239,235,0.3)] mx-auto mb-2" />
            <p className="text-sm font-syne font-bold text-[#f2efeb]">Belum ada data MOL</p>
            <p className="text-xs font-mono text-[rgba(242,239,235,0.5)] mt-0.5">
              Klik &quot;+ Tambah MOL&quot; untuk membuat Mechanic Order List dan sinkron otomatis ke Google Sheet MOL.
            </p>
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
