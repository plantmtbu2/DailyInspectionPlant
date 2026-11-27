import React, { useRef, useState } from 'react';
import {
  BAPRecord,
  DailyCheckRigid,
  DailyCheckArtic,
  BacklogItem,
  AddActivityItem,
  MOLRecord,
} from '../types';
import {
  X,
  Printer,
  FileText,
  Download,
  MessageSquare,
  Loader2,
  CheckCircle2,
  Share2,
  Copy,
  Check,
  UserCheck,
  Users,
} from 'lucide-react';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas-pro';
import {
  constructWhatsAppDeepLink,
  formatGroupLeaderReportWhatsApp,
  getUnitBacklogAndActivityPhotos,
  getMolPhotos,
} from '../utils/whatsappFormatter';
import { dataUrlToFile, downloadDataUrl } from '../utils/imageUtils';
import { getStoredSheetsConfig } from '../services/googleSheetsService';
import { getBacklogs, getActivities } from '../services/storageService';
import { WhatsAppGroupShareModal } from './WhatsAppGroupShareModal';
import { useSettings } from '../context/SettingsContext';

type PrintableData =
  | { type: 'BAP'; data: BAPRecord }
  | { type: 'DAILY_RIGID'; data: DailyCheckRigid }
  | { type: 'DAILY_ARTIC'; data: DailyCheckArtic }
  | { type: 'BACKLOG'; data: BacklogItem }
  | { type: 'ACTIVITY'; data: AddActivityItem }
  | { type: 'MOL'; data: MOLRecord };

interface PrintReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  report: PrintableData | null;
  allBacklogs?: BacklogItem[];
  allActivities?: AddActivityItem[];
}

export const PrintReportModal: React.FC<PrintReportModalProps> = ({
  isOpen,
  onClose,
  report,
  allBacklogs,
  allActivities,
}) => {
  const { settings } = useSettings();
  const showCompanyBrand = settings.general.showCompanyLogoAndName !== false;
  const companyDisplayName = settings.general.companyName || 'PT.PAMAPERSADA NUSANTARA';
  const printCanvasRef = useRef<HTMLDivElement>(null);
  const [isGeneratingPDF, setIsGeneratingPDF] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [isGroupShareOpen, setIsGroupShareOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // GroupLeader & WhatsApp Deep Link state
  const GroupLeader_PHONE_KEY = 'plant2_GroupLeader_phone';
  const GroupLeader_NAME_KEY = 'plant2_GroupLeader_name';

  const defaultGroupLeader = (() => {
    if (!report) return 'GroupLeader';
    if ('divalidasiOleh' in report.data && report.data.divalidasiOleh) return report.data.divalidasiOleh;
    return 'GroupLeader';
  })();

  const [GroupLeaderPhone, setGroupLeaderPhone] = useState<string>(() => {
    try {
      return localStorage.getItem(GroupLeader_PHONE_KEY) || '';
    } catch {
      return '';
    }
  });

  const [GroupLeaderName, setGroupLeaderName] = useState<string>(() => {
    try {
      return localStorage.getItem(GroupLeader_NAME_KEY) || defaultGroupLeader;
    } catch {
      return defaultGroupLeader;
    }
  });

  const [showGroupLeaderPanel, setShowGroupLeaderPanel] = useState(false);
  const [isCopiedLink, setIsCopiedLink] = useState(false);

  if (!isOpen || !report) return null;

  const getReportCodeUnit = () => (report.type === 'MOL' ? report.data.cn : report.data.codeUnit) || 'UNIT';

  const sourceBacklogs = allBacklogs ?? getBacklogs();
  const sourceActivities = allActivities ?? getActivities();
  const targetUnitUpper = ((report.type === 'MOL' ? report.data.cn : report.data.codeUnit) || '').trim().toUpperCase();
  const unitBacklogs = targetUnitUpper
    ? sourceBacklogs.filter(b => b.codeUnit && b.codeUnit.trim().toUpperCase() === targetUnitUpper)
    : [];
  const unitActivities = targetUnitUpper
    ? sourceActivities.filter(a => a.codeUnit && a.codeUnit.trim().toUpperCase() === targetUnitUpper)
    : [];

  type LinkedPhotoEntry = {
    url: string;
    source: 'BACKLOG' | 'ADD ACTIVITY';
    status: string;
    description: string;
  };

  const linkedPhotoEntries: LinkedPhotoEntry[] = (() => {
    const entries: LinkedPhotoEntry[] = [];
    const seen = new Set<string>();
    const pushPhoto = (
      url: string | undefined,
      source: 'BACKLOG' | 'ADD ACTIVITY',
      status: string,
      description: string
    ) => {
      const clean = (url || '').trim();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        entries.push({ url: clean, source, status, description });
      }
    };

    unitBacklogs.forEach(b => {
      const imgs = b.photoUrls && b.photoUrls.length > 0 ? b.photoUrls : b.photoUrl ? [b.photoUrl] : [];
      imgs.forEach(u => pushPhoto(u, 'BACKLOG', b.status, b.deskripsiBacklog));
    });

    unitActivities.forEach(a => {
      const imgs = a.photoUrls && a.photoUrls.length > 0 ? a.photoUrls : a.photoUrl ? [a.photoUrl] : [];
      imgs.forEach(u => pushPhoto(u, 'ADD ACTIVITY', a.status, a.deskripsiAktivitas));
    });

    return entries;
  })();

  const getReportPhotoUrls = (): string[] => {
    if (report.type === 'MOL') {
      return getMolPhotos(report.data);
    }
    if (report.type === 'DAILY_RIGID' || report.type === 'DAILY_ARTIC') {
      return getUnitBacklogAndActivityPhotos(report.data.codeUnit, unitBacklogs, unitActivities);
    }
    const ownPhotos =
      report.data.photoUrls && report.data.photoUrls.length > 0
        ? report.data.photoUrls
        : report.data.photoUrl
        ? [report.data.photoUrl]
        : [];
    if (report.type === 'BAP') {
      const extra = getUnitBacklogAndActivityPhotos(report.data.codeUnit, unitBacklogs, unitActivities);
      return Array.from(new Set([...ownPhotos, ...extra]));
    }
    return ownPhotos;
  };

  const getReportDate = () => {
    if ('date' in report.data) return report.data.date;
    if ('tanggal' in report.data) return report.data.tanggal;
    if ('tanggalTemuan' in report.data) return report.data.tanggalTemuan;
    return new Date().toISOString().slice(0, 10);
  };

  // Helper untuk generate objek PDF dari elemen cetak secara aman & reliable
  const createPDFInstance = async () => {
    if (!printCanvasRef.current) return null;
    const element = printCanvasRef.current;

    // Pastikan semua gambar selesai dimuat sebelum di-render ke kanvas PDF
    const imgs = Array.from(element.querySelectorAll('img'));
    await Promise.all(
      imgs.map(
        img =>
          new Promise<void>(resolve => {
            if (img.complete) return resolve();
            const timer = setTimeout(() => resolve(), 4000);
            img.onload = () => {
              clearTimeout(timer);
              resolve();
            };
            img.onerror = () => {
              clearTimeout(timer);
              resolve();
            };
          })
      )
    );

    let canvas: HTMLCanvasElement;
    try {
      canvas = await html2canvas(element, {
        scale: 2,
        useCORS: true,
        allowTaint: false,
        logging: false,
        backgroundColor: '#ffffff',
        imageTimeout: 10000,
        scrollX: 0,
        scrollY: 0,
      });
    } catch (err) {
      console.warn('html2canvas standard capture failed, retrying clean text render without external images:', err);
      canvas = await html2canvas(element, {
        scale: 2,
        useCORS: false,
        allowTaint: false,
        logging: false,
        backgroundColor: '#ffffff',
        ignoreElements: node => node.tagName === 'IMG',
        scrollX: 0,
        scrollY: 0,
      });
    }

    let imgData: string;
    try {
      imgData = canvas.toDataURL('image/jpeg', 0.95);
    } catch {
      // If tainted canvas happened despite precautions, generate clean version without images
      const cleanCanvas = await html2canvas(element, {
        scale: 2,
        useCORS: false,
        allowTaint: false,
        logging: false,
        backgroundColor: '#ffffff',
        ignoreElements: node => node.tagName === 'IMG',
      });
      imgData = cleanCanvas.toDataURL('image/jpeg', 0.95);
    }

    const pdf = new jsPDF('p', 'mm', 'a4');
    const imgWidth = 210;
    const pageHeight = 297;
    const imgHeight = (canvas.height * imgWidth) / canvas.width;
    let heightLeft = imgHeight;
    let position = 0;

    pdf.addImage(imgData, 'JPEG', 0, position, imgWidth, imgHeight);
    heightLeft -= pageHeight;

    while (heightLeft > 0) {
      position = heightLeft - imgHeight;
      pdf.addPage();
      pdf.addImage(imgData, 'JPEG', 0, position, imgWidth, imgHeight);
      heightLeft -= pageHeight;
    }

    const fileName = `LAPORAN_${report.type}_${getReportCodeUnit()}_${getReportDate()}.pdf`;
    return { pdf, fileName };
  };

  // Handler 1: Simpan PDF ke Perangkat
  const handleDownloadPDF = async () => {
    try {
      setIsGeneratingPDF(true);
      const result = await createPDFInstance();
      if (result) {
        // Multi-method download trigger for maximum browser compatibility
        try {
          const blob = result.pdf.output('blob');
          const blobUrl = URL.createObjectURL(blob);
          const downloadAnchor = document.createElement('a');
          downloadAnchor.href = blobUrl;
          downloadAnchor.download = result.fileName;
          document.body.appendChild(downloadAnchor);
          downloadAnchor.click();
          document.body.removeChild(downloadAnchor);
          setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
        } catch {
          result.pdf.save(result.fileName);
        }
        setToastMessage(`Dokumen ${result.fileName} berhasil disimpan!`);
        setTimeout(() => setToastMessage(null), 4000);
      }
    } catch (err: any) {
      console.error('Download PDF error:', err);
      // Fallback ke native print dialog
      window.print();
    } finally {
      setIsGeneratingPDF(false);
    }
  };

  const handleUpdateGroupLeaderPhone = (val: string) => {
    setGroupLeaderPhone(val);
    try {
      localStorage.setItem(GroupLeader_PHONE_KEY, val);
    } catch {}
  };

  const handleUpdateGroupLeaderName = (val: string) => {
    setGroupLeaderName(val);
    try {
      localStorage.setItem(GroupLeader_NAME_KEY, val);
    } catch {}
  };

  const getWhatsAppMessage = (forGroup = false) => {
    const sheetsConfig = getStoredSheetsConfig();
    const sheetUrl = sheetsConfig?.spreadsheetUrl;
    return formatGroupLeaderReportWhatsApp(
      report.type,
      report.data,
      forGroup ? '' : (GroupLeaderName || ''),
      sheetUrl,
      unitBacklogs,
      unitActivities
    );
  };

  const getWhatsAppDeepLink = (targetPhone?: string) => {
    const text = getWhatsAppMessage();
    const phone = targetPhone !== undefined ? targetPhone :GroupLeaderPhone;
    return constructWhatsAppDeepLink(text, phone);
  };

  const handleCopyWhatsAppLink = async () => {
    try {
      const link = getWhatsAppDeepLink();
      await navigator.clipboard.writeText(link);
      setIsCopiedLink(true);
      setToastMessage('Link WhatsApp berhasil disalin!');
      setTimeout(() => {
        setIsCopiedLink(false);
        setToastMessage(null);
      }, 3500);
    } catch {
      setToastMessage('Gagal menyalin tautan.');
      setTimeout(() => setToastMessage(null), 3000);
    }
  };

  // Handler 2: Simpan PDF & Share via WhatsApp Deep Link
  const handleShareWhatsApp = async (targetPhone?: string) => {
    try {
      setIsSharing(true);
      const phoneToSend = targetPhone !== undefined ? targetPhone : GroupLeaderPhone;
      const waText = getWhatsAppMessage();
      const deepLink = constructWhatsAppDeepLink(waText, phoneToSend);

      const result = await createPDFInstance();
      const molPhotos = report.type === 'MOL' ? getMolPhotos(report.data) : [];

      // Jika Web Share API dengan File PDF (dan foto MOL bila ada) didukung (Android Chrome, iOS Safari)
      if (result && typeof navigator !== 'undefined' && navigator.share) {
        try {
          const blob = result.pdf.output('blob');
          const pdfFile = new File([blob], result.fileName, { type: 'application/pdf' });
          const photoFiles = molPhotos
            .filter(u => u.startsWith('data:image'))
            .map((u, idx) => dataUrlToFile(u, `foto_mol_${idx + 1}.jpg`));

          const combinedFiles = photoFiles.length > 0 ? [...photoFiles, pdfFile] : [pdfFile];
          const filesToShare =
            navigator.canShare && navigator.canShare({ files: combinedFiles })
              ? combinedFiles
              : navigator.canShare && navigator.canShare({ files: [pdfFile] })
              ? [pdfFile]
              : null;

          if (filesToShare) {
            await navigator.share({
              title: `Laporan ${report.type} - ${getReportCodeUnit()}`,
              text: waText,
              files: filesToShare,
            });
            setToastMessage(
              photoFiles.length > 0 && filesToShare.length > 1
                ? 'Menu WhatsApp dibuka dengan PDF & foto MOL terlampir!'
                : 'Menu WhatsApp dibuka dengan file PDF terlampir!'
            );
            setTimeout(() => setToastMessage(null), 4000);
            return;
          }
        } catch (shareErr) {
          console.warn('Native share error or dismissed:', shareErr);
        }
      }

      // Universal Fallback: Download file PDF (serta foto MOL bila ada) ke perangkat dan buka WhatsApp Deep Link
      if (result) {
        try {
          const blob = result.pdf.output('blob');
          const blobUrl = URL.createObjectURL(blob);
          const downloadAnchor = document.createElement('a');
          downloadAnchor.href = blobUrl;
          downloadAnchor.download = result.fileName;
          document.body.appendChild(downloadAnchor);
          downloadAnchor.click();
          document.body.removeChild(downloadAnchor);
          setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
        } catch {
          result.pdf.save(result.fileName);
        }
      }

      if (molPhotos.length > 0) {
        molPhotos.forEach((photo, idx) => {
          downloadDataUrl(photo, `foto_mol_${idx + 1}.jpg`);
        });
      }

      // Buka deep link WhatsApp API
      const link = document.createElement('a');
      link.href = deepLink;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      setToastMessage(
        molPhotos.length > 0
          ? 'PDF & foto MOL tersimpan, WhatsApp dibuka!'
          : 'PDF tersimpan & WhatsApp API dibuka dengan laporan GroupLeader!'
      );
      setTimeout(() => setToastMessage(null), 4500);
    } catch (err: any) {
      console.error('Share WhatsApp error:', err);
      setToastMessage('Gagal membuka WhatsApp.');
      setTimeout(() => setToastMessage(null), 3000);
    } finally {
      setIsSharing(false);
    }
  };

  // Handler 3: Cetak Fisik via Browser
  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/80 backdrop-blur-sm animate-fade-in overflow-y-auto">
      {/* Toast Feedback */}
      {toastMessage && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-60 bg-emerald-600 text-white font-semibold text-xs px-4 py-2.5 rounded-xl shadow-2xl flex items-center space-x-2 border border-emerald-400/30 animate-bounce">
          <CheckCircle2 className="w-4 h-4 text-emerald-200" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Container */}
      <div className="bg-[#18181b] border border-[rgba(242,239,235,0.15)] rounded w-full max-w-4xl overflow-hidden shadow-2xl my-auto text-[#f2efeb] flex flex-col max-h-[95vh]">
        {/* Modal Toolbar (Hidden on print) */}
        <div className="no-print px-4 sm:px-5 py-3 border-b border-[rgba(242,239,235,0.1)] bg-[#18181b] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center space-x-2.5">
            <FileText className="w-5 h-5 text-[#facc15]" />
            <div>
              <h3 className="font-syne font-extrabold text-sm uppercase text-[#f2efeb]">Preview Dokumen Laporan</h3>
              <p className="text-[10px] font-mono text-[rgba(242,239,235,0.5)] hidden sm:block">
                {showCompanyBrand
                  ? `${companyDisplayName} - ${settings.general.siteName || 'PLANT 2 MTBU'}`
                  : settings.general.siteName || 'PLANT 2 MTBU'}
              </p>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2">
            {/* Tombol Simpan PDF */}
            <button
              onClick={handleDownloadPDF}
              disabled={isGeneratingPDF || isSharing}
              className="py-1.5 px-3 bg-[#facc15] hover:bg-[#fde047] active:scale-95 text-[#111113] rounded text-xs font-mono font-black uppercase tracking-wider flex items-center space-x-1.5 shadow-md shadow-[#facc15]/20 transition disabled:opacity-50"
              title="Download dan simpan file PDF ke penyimpanan perangkat"
            >
              {isGeneratingPDF ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Membuat PDF...</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>Simpan PDF</span>
                </>
              )}
            </button>

            {/* Tombol Utama: Share via WhatsApp */}
            <button
              onClick={() => handleShareWhatsApp()}
              disabled={isGeneratingPDF || isSharing}
              className="py-1.5 px-3 bg-[#4ade80] hover:bg-[#22c55e] active:scale-95 text-[#111113] rounded text-xs font-mono font-black uppercase tracking-wider flex items-center space-x-1.5 shadow-md shadow-[#4ade80]/20 transition disabled:opacity-50"
              title="Kirim laporan dan PDF ke WhatsApp Pengawas"
            >
              {isSharing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Membuka WA...</span>
                </>
              ) : (
                <>
                  <MessageSquare className="w-4 h-4" />
                  <span>Share WA</span>
                </>
              )}
            </button>

            {/* Tombol Share Langsung ke Group WhatsApp */}
            <button
              onClick={() => setIsGroupShareOpen(true)}
              disabled={isGeneratingPDF || isSharing}
              className="py-1.5 px-3 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white rounded text-xs font-mono font-black uppercase tracking-wider flex items-center space-x-1.5 shadow-md shadow-emerald-600/20 transition disabled:opacity-50"
              title="Share langsung ke Group WhatsApp (PDF atau Teks + Foto)"
            >
              <Users className="w-4 h-4" />
              <span>Group WA</span>
            </button>

            {/* Tombol Pengawas / GroupLeader Setting Panel */}
            <button
              onClick={() => setShowGroupLeaderPanel(!showGroupLeaderPanel)}
              className={`p-2 sm:py-1.5 sm:px-2.5 rounded text-xs font-mono font-bold uppercase flex items-center space-x-1.5 border transition ${
                showGroupLeaderPanel
                  ? 'bg-[rgba(250,204,21,0.15)] text-[#facc15] border-[#facc15]'
                  : 'bg-[#111113] hover:bg-[rgba(242,239,235,0.06)] text-[rgba(242,239,235,0.7)] border-[rgba(242,239,235,0.15)]'
              }`}
              title="Atur Nama & No. WA GroupLeader / Pengawas tujuan"
            >
              <UserCheck className="w-3.5 h-3.5 text-[#4ade80]" />
              <span className="hidden sm:inline">
                {GroupLeaderPhone ? `WA: ${GroupLeaderPhone}` : 'Pilih Pengawas'}
              </span>
            </button>

            {/* Tombol Cetak Fisik */}
            <button
              onClick={handlePrint}
              className="p-2 sm:py-1.5 sm:px-3 bg-[#111113] hover:bg-[rgba(242,239,235,0.06)] text-[#f2efeb] rounded text-xs font-mono font-bold uppercase flex items-center space-x-1.5 border border-[rgba(242,239,235,0.15)] transition"
              title="Cetak langsung menggunakan printer fisik"
            >
              <Printer className="w-4 h-4 text-[#facc15]" />
              <span className="hidden sm:inline">Print</span>
            </button>

            {/* Tombol Tutup */}
            <button
              onClick={onClose}
              className="w-8 h-8 rounded flex items-center justify-center text-[rgba(242,239,235,0.6)] hover:text-[#f2efeb] hover:bg-[rgba(242,239,235,0.1)] transition"
              title="Tutup preview"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* GroupLeader & WhatsApp Deep Link Bar */}
        {showGroupLeaderPanel && (
          <div className="no-print px-4 sm:px-5 py-3 bg-slate-850/90 border-b border-slate-800 animate-fadeIn text-xs space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center space-x-2 text-slate-200 font-semibold">
                <UserCheck className="w-4 h-4 text-emerald-400" />
                <span>Pengiriman Laporan ke GroupLeader via WhatsApp API</span>
              </div>
              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={handleCopyWhatsAppLink}
                  className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 flex items-center space-x-1 text-[11px] transition"
                  title="Salin deep link WhatsApp ke clipboard"
                >
                  {isCopiedLink ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span className="text-emerald-400 font-bold">Tersalin!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3 text-slate-400" />
                      <span>Salin Deep Link</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Nama Group Leader / Pengawas:
                </label>
                <input
                  type="text"
                  value={GroupLeaderName}
                  onChange={e => handleUpdateGroupLeaderName(e.target.value)}
                  placeholder="Contoh: Bpk. Group Leader"
                  className="w-full bg-slate-900 border border-slate-700 text-white px-3 py-1.5 rounded-xl text-xs focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  No. WhatsApp Group Leader / Pengawas (Opsional):
                </label>
                <div className="flex gap-2">
                  <input
                    type="tel"
                    value={GroupLeaderPhone}
                    onChange={e => handleUpdateGroupLeaderPhone(e.target.value)}
                    placeholder="Contoh: 08123456789 atau 62812..."
                    className="flex-1 bg-slate-900 border border-slate-700 text-white px-3 py-1.5 rounded-xl text-xs focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    onClick={() => handleShareWhatsApp(GroupLeaderPhone)}
                    disabled={isGeneratingPDF || isSharing}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold flex items-center space-x-1 shadow transition disabled:opacity-50 whitespace-nowrap"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Kirim</span>
                  </button>
                </div>
              </div>
            </div>

            <p className="text-[11px] text-slate-400">
              💡 Tombol <strong className="text-emerald-400">Share via WhatsApp</strong> akan menyusun tautan mendalam (WhatsApp Deep Link) resmi berisikan ringkasan laporan & mengunduh PDF untuk dikirim langsung ke pengawas/GroupLeader.
            </p>
          </div>
        )}

        {/* Printable Paper Canvas (White Background for clean PDF printing) */}
        <div className="p-3 sm:p-6 overflow-y-auto flex-1 bg-slate-850">
          <div
            ref={printCanvasRef}
            className="print-container bg-white text-slate-900 rounded-xl p-5 sm:p-8 shadow-xl max-w-3xl mx-auto border border-slate-200"
          >
            {/* Document Header */}
            <div className="border-b-2 border-slate-900 pb-4 mb-4 flex items-start justify-between">
              <div>
                {showCompanyBrand && (
                  <div className="flex items-center space-x-2 text-slate-900">
                    <div className="flex items-center space-x-2.5">
                      <img
                        src="/assets/aistudio/PAMA_SMALL_4167d1d0.png"
                        alt="Logo PT Pamapersada Nusantara"
                        className="h-11 w-auto object-contain"
                      />
                      <h1 className="text-base font-black tracking-tight uppercase">
                        {companyDisplayName}
                      </h1>
                    </div>
                  </div>
                )}
                <p className={`text-[11px] text-slate-600 font-semibold tracking-wide ${showCompanyBrand ? 'mt-0.5' : ''}`}>
                  PLANT MTBU 2
                </p>
                <p className="text-[10px] text-slate-500">
                  {settings.reporting.pdfReportSubtitle || 'Mining Operations & Fleet Maintenance Support System'}
                </p>
              </div>

              <div className="text-right text-[10px] text-slate-600 font-mono">
                <span className="font-bold block text-slate-900 text-xs">
                  {report.type === 'BAP'
                    ? showCompanyBrand
                      ? 'FORM-BAP-PAMA-01'
                      : 'FORM-BAP-01'
                    : report.type === 'DAILY_RIGID'
                    ? report.data.qaType === 'DAILY_INSPECTION'
                      ? 'FORM-DAILY-RIGID-00'
                      : report.data.qaType === 'QA7_FINAL'
                      ? 'FORM-QA7-RIGID-02'
                      : 'FORM-QA1-RIGID-01'
                    : report.type === 'DAILY_ARTIC'
                    ? report.data.qaType === 'DAILY_INSPECTION'
                      ? 'FORM-DAILY-ARTIC-00'
                      : report.data.qaType === 'QA7_FINAL'
                      ? 'FORM-QA7-ARTIC-04'
                      : 'FORM-QA1-ARTIC-03'
                    : report.type === 'MOL'
                    ? showCompanyBrand
                      ? 'FORM-MOL-PAMA-06'
                      : 'FORM-MOL-06'
                    : showCompanyBrand
                    ? 'FORM-LOG-PAMA-05'
                    : 'FORM-LOG-05'}
                </span>
                <span>Revisi: 02 | Tanggal Cetak: {new Date().toLocaleDateString('id-ID')}</span>
              </div>
            </div>

            {/* Title Banner */}
            <div className="bg-slate-100 border border-slate-300 rounded p-2 text-center mb-5">
              <h2 className="text-sm sm:text-base font-black uppercase tracking-wider text-slate-900">
                {report.type === 'BAP' && 'BERITA ACARA PEMERIKSAAN KERUSAKAN (BAP)'}
                {report.type === 'DAILY_RIGID' &&
                  (report.data.qaType === 'DAILY_INSPECTION'
                    ? 'DAILY INSPECTION RIGID DUMP TRUCK (19 ITEM)'
                    : report.data.qaType === 'QA7_FINAL'
                    ? '2. QA 7 FINAL INSPECTION RIGID DUMP TRUCK'
                    : '1. QA 1 PRE INSPECTION RIGID DUMP TRUCK')}
                {report.type === 'DAILY_ARTIC' &&
                  (report.data.qaType === 'DAILY_INSPECTION'
                    ? 'DAILY INSPECTION ARTICULATED DUMP TRUCK (36 ITEM)'
                    : report.data.qaType === 'QA7_FINAL'
                    ? '4. QA 7 FINAL INSPECTION ARTICULATED / GRADER'
                    : '3. QA 1 PRE INSPECTION ARTICULATED / GRADER')}
                {report.type === 'BACKLOG' && 'FORMULIR RESERVASI BACKLOG SPAREPART'}
                {report.type === 'ACTIVITY' && 'CATATAN AKTIVITAS HARIAN MEKANIK'}
                {report.type === 'MOL' && 'MECHANIC ORDER LIST'}
              </h2>
            </div>

            {/* BAP Content */}
            {report.type === 'BAP' && (
              <div className="space-y-4 text-xs">
                {/* Meta table */}
                <table className="w-full border-collapse border border-slate-300">
                  <tbody>
                    <tr>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50 w-1/4">No. BAP</td>
                      <td className="border border-slate-300 p-2 font-mono font-bold text-amber-700">{report.data.id}</td>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50 w-1/4">No. MO</td>
                      <td className="border border-slate-300 p-2 font-mono">{report.data.mo}</td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">Code Unit</td>
                      <td className="border border-slate-300 p-2 font-bold font-mono">{report.data.codeUnit}</td>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">Current HM</td>
                      <td className="border border-slate-300 p-2 font-mono">{report.data.hm.toLocaleString()} Jam</td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">Tanggal & Jam</td>
                      <td className="border border-slate-300 p-2">{report.data.tanggal} {report.data.jam}</td>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">Lokasi Pekerjaan</td>
                      <td className="border border-slate-300 p-2">{report.data.lokasiPekerjaan}</td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">Estimasi Pekerjaan</td>
                      <td className="border border-slate-300 p-2 font-semibold text-rose-700">{report.data.estimasiPekerjaan}</td>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">Status Unit</td>
                      <td className="border border-slate-300 p-2 font-bold">{report.data.status}</td>
                    </tr>
                  </tbody>
                </table>

                {/* Kerusakan Description */}
                <div className="border border-slate-300 rounded p-3 bg-slate-50">
                  <span className="font-bold block text-slate-800 mb-1 uppercase text-[11px]">
                    Deskripsi Kerusakan & Gejala Kegagalan Komponen:
                  </span>
                  <p className="whitespace-pre-line text-slate-900 leading-relaxed">
                    {report.data.kerusakan}
                  </p>
                </div>

                {report.data.catatanTambahan && (
                  <div className="border border-slate-300 rounded p-3">
                    <span className="font-bold block text-slate-800 mb-1 uppercase text-[11px]">
                      Catatan Tambahan & Kebutuhan Khusus:
                    </span>
                    <p className="text-slate-700">{report.data.catatanTambahan}</p>
                  </div>
                )}

                {(() => {
                  const photos = report.data.photoUrls && report.data.photoUrls.length > 0
                    ? report.data.photoUrls
                    : (report.data.photoUrl ? [report.data.photoUrl] : []);
                  if (photos.length === 0) return null;

                  return (
                    <div className="border border-slate-300 rounded p-3 bg-slate-50">
                      <span className="font-bold block text-slate-800 mb-1.5 uppercase text-[11px]">
                        Lampiran Dokumentasi Foto Kerusakan / Temuan ({photos.length} Foto):
                      </span>
                      <div className={`grid gap-2.5 ${photos.length === 1 ? 'grid-cols-1 place-items-center' : photos.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                        {photos.map((p, idx) => (
                          <div key={idx} className="flex flex-col items-center">
                            <img
                              src={p}
                              alt={`Foto Kerusakan ${idx + 1}`}
                              crossOrigin={p.startsWith('data:') ? undefined : 'anonymous'}
                              className="max-h-52 max-w-full rounded border border-slate-300 object-contain shadow-sm"
                            />
                            {photos.length > 1 && (
                              <span className="text-[10px] text-slate-600 mt-1 font-semibold font-mono">Foto #{idx + 1}</span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {linkedPhotoEntries.length > 0 && (
                  <div className="border border-slate-300 rounded p-3 bg-slate-50">
                    <span className="font-bold block text-slate-800 mb-2 uppercase text-[11px]">
                      Lampiran Foto Backlog &amp; Add Activity Terkait ({linkedPhotoEntries.length} Foto):
                    </span>
                    <div className={`grid gap-3 ${linkedPhotoEntries.length === 1 ? 'grid-cols-1 place-items-center' : linkedPhotoEntries.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                      {linkedPhotoEntries.map((entry, idx) => (
                        <div key={idx} className="flex flex-col items-center border border-slate-200 bg-white rounded p-2">
                          <img
                            src={entry.url}
                            alt={`Foto ${entry.source} ${idx + 1}`}
                            crossOrigin={entry.url.startsWith('data:') ? undefined : 'anonymous'}
                            className="max-h-44 max-w-full rounded border border-slate-200 object-contain"
                          />
                          <div className="mt-1.5 text-center w-full">
                            <span className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${entry.source === 'BACKLOG' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                              {entry.source} • {entry.status}
                            </span>
                            <p className="text-[10px] text-slate-700 mt-0.5 line-clamp-2">{entry.description}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Daily Rigid Content */}
            {report.type === 'DAILY_RIGID' && (
              <div className="space-y-4 text-xs">
                {/* Meta */}
                <table className="w-full border-collapse border border-slate-300">
                  <tbody>
                    <tr>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50 w-1/4">Code Unit</td>
                      <td className="border border-slate-300 p-2 font-bold font-mono">{report.data.codeUnit}</td>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50 w-1/4">EGI</td>
                      <td className="border border-slate-300 p-2">{report.data.egi}</td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">Tanggal</td>
                      <td className="border border-slate-300 p-2">{report.data.tanggal}</td>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">Status Unit</td>
                      <td className="border border-slate-300 p-2 font-bold">{report.data.status}</td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">Jam Kerja</td>
                      <td className="border border-slate-300 p-2">
                        {report.data.startTime} - {report.data.finishTime} ({report.data.totalJam})
                      </td>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">HM Unit</td>
                      <td className="border border-slate-300 p-2 font-mono">{report.data.hmUnit.toLocaleString()} Jam</td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">PIC Mekanik</td>
                      <td className="border border-slate-300 p-2">{report.data.picMekanik}</td>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">Divalidasi Oleh</td>
                      <td className="border border-slate-300 p-2 font-semibold">{report.data.divalidasiOleh}</td>
                    </tr>
                  </tbody>
                </table>

                {/* 19 Checklist Items Table */}
                <h3 className="font-bold text-slate-800 uppercase text-[11px] pt-1">
                  Hasil Pemeriksaan 19 Parameter Rigid:
                </h3>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                  {report.data.items.map(it => (
                    <div
                      key={it.id}
                      className="flex items-center justify-between border-b border-slate-200 py-1 text-[11px]"
                    >
                      <span className="truncate pr-2">{it.name}</span>
                      <div className="flex items-center space-x-1 shrink-0">
                        {it.value && (
                          <span className="font-mono font-bold text-slate-700 bg-slate-100 px-1 rounded text-[10px]">
                            {it.value}
                          </span>
                        )}
                        <span
                          className={`font-bold px-1.5 py-0.2 rounded text-[10px] ${
                            it.status === 'OK'
                              ? 'bg-emerald-100 text-emerald-800'
                              : it.status === 'DEFECT'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {it.status}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Ringkasan Backlog & Add Activity Terkait */}
                {(unitBacklogs.length > 0 || unitActivities.length > 0) && (
                  <div className="border border-slate-300 rounded p-3 bg-slate-50 space-y-2">
                    <span className="font-bold text-slate-800 uppercase text-[11px] block">
                      Backlog &amp; Add Activity Terkait Unit {report.data.codeUnit}:
                    </span>
                    {unitBacklogs.length > 0 && (
                      <div className="space-y-1">
                        <span className="text-[10px] font-bold text-amber-800 uppercase block">
                          Backlog ({unitBacklogs.length}):
                        </span>
                        {unitBacklogs.map((b, bIdx) => (
                          <div key={b.id || bIdx} className="text-[11px] text-slate-800 flex items-start space-x-1.5">
                            <span>{String(b.status || '').toUpperCase() === 'CLOSED' ? '✅' : '🅾️'}</span>
                            <span>
                              <strong className="font-mono">[{b.status}]</strong> {b.deskripsiBacklog}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    {unitActivities.length > 0 && (
                      <div className="space-y-1 pt-1 border-t border-slate-200">
                        <span className="text-[10px] font-bold text-emerald-800 uppercase block">
                          Add Activities ({unitActivities.length}):
                        </span>
                        {unitActivities.map((a, aIdx) => (
                          <div key={a.id || aIdx} className="text-[11px] text-slate-800 flex items-start space-x-1.5">
                            <span>{String(a.status || '').toUpperCase() === 'CLOSED' ? '✅' : '🅾️'}</span>
                            <span>
                              <strong className="font-mono">[{a.status}]</strong> {a.deskripsiAktivitas}
                              {a.action ? ` — Action: ${a.action}` : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Lampiran Foto Backlog & Add Activity */}
                {linkedPhotoEntries.length > 0 && (
                  <div className="border border-slate-300 rounded p-3 bg-slate-50">
                    <span className="font-bold block text-slate-800 mb-2 uppercase text-[11px]">
                      Lampiran Dokumentasi Foto Backlog &amp; Add Activity ({linkedPhotoEntries.length} Foto):
                    </span>
                    <div className={`grid gap-3 ${linkedPhotoEntries.length === 1 ? 'grid-cols-1 place-items-center' : linkedPhotoEntries.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                      {linkedPhotoEntries.map((entry, idx) => (
                        <div key={idx} className="flex flex-col items-center border border-slate-200 bg-white rounded p-2">
                          <img
                            src={entry.url}
                            alt={`Foto ${entry.source} ${idx + 1}`}
                            crossOrigin={entry.url.startsWith('data:') ? undefined : 'anonymous'}
                            className="max-h-44 max-w-full rounded border border-slate-200 object-contain"
                          />
                          <div className="mt-1.5 text-center w-full">
                            <span className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${entry.source === 'BACKLOG' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                              {entry.source} • {entry.status}
                            </span>
                            <p className="text-[10px] text-slate-700 mt-0.5 line-clamp-2">{entry.description}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Daily Artic Content */}
            {report.type === 'DAILY_ARTIC' && (
              <div className="space-y-4 text-xs">
                {/* Meta */}
                <table className="w-full border-collapse border border-slate-300">
                  <tbody>
                    <tr>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50 w-1/4">Code Unit</td>
                      <td className="border border-slate-300 p-2 font-bold font-mono">{report.data.codeUnit}</td>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50 w-1/4">EGI</td>
                      <td className="border border-slate-300 p-2">{report.data.egi}</td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">Tanggal</td>
                      <td className="border border-slate-300 p-2">{report.data.tanggal}</td>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">Status Unit</td>
                      <td className="border border-slate-300 p-2 font-bold">{report.data.status}</td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">Jam Kerja</td>
                      <td className="border border-slate-300 p-2">
                        {report.data.startTime} - {report.data.finishTime} ({report.data.totalJam})
                      </td>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">HM Unit</td>
                      <td className="border border-slate-300 p-2 font-mono">{report.data.hmUnit.toLocaleString()} Jam</td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">PIC Mekanik</td>
                      <td className="border border-slate-300 p-2">{report.data.picMekanik}</td>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">Divalidasi Oleh</td>
                      <td className="border border-slate-300 p-2 font-semibold">{report.data.divalidasiOleh}</td>
                    </tr>
                  </tbody>
                </table>

                {/* 36 Checklist Items Table */}
                <h3 className="font-bold text-slate-800 uppercase text-[11px] pt-1">
                  Hasil Pemeriksaan 36 Parameter Artic / Grader:
                </h3>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                  {report.data.items.map(it => (
                    <div
                      key={it.id}
                      className="flex items-center justify-between border-b border-slate-200 py-0.5 text-[10px]"
                    >
                      <span className="truncate pr-2">{it.name}</span>
                      <span
                        className={`font-bold px-1.5 py-0.2 rounded text-[9px] ${
                          it.status === 'OK'
                            ? 'bg-emerald-100 text-emerald-800'
                            : it.status === 'DEFECT'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {it.status}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Ringkasan Backlog & Add Activity Terkait */}
                {(unitBacklogs.length > 0 || unitActivities.length > 0) && (
                  <div className="border border-slate-300 rounded p-3 bg-slate-50 space-y-2">
                    <span className="font-bold text-slate-800 uppercase text-[11px] block">
                      Backlog &amp; Add Activity Terkait Unit {report.data.codeUnit}:
                    </span>
                    {unitBacklogs.length > 0 && (
                      <div className="space-y-1">
                        <span className="text-[10px] font-bold text-amber-800 uppercase block">
                          Backlog ({unitBacklogs.length}):
                        </span>
                        {unitBacklogs.map((b, bIdx) => (
                          <div key={b.id || bIdx} className="text-[11px] text-slate-800 flex items-start space-x-1.5">
                            <span>{String(b.status || '').toUpperCase() === 'CLOSED' ? '✅' : '🅾️'}</span>
                            <span>
                              <strong className="font-mono">[{b.status}]</strong> {b.deskripsiBacklog}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    {unitActivities.length > 0 && (
                      <div className="space-y-1 pt-1 border-t border-slate-200">
                        <span className="text-[10px] font-bold text-emerald-800 uppercase block">
                          Add Activities ({unitActivities.length}):
                        </span>
                        {unitActivities.map((a, aIdx) => (
                          <div key={a.id || aIdx} className="text-[11px] text-slate-800 flex items-start space-x-1.5">
                            <span>{String(a.status || '').toUpperCase() === 'CLOSED' ? '✅' : '🅾️'}</span>
                            <span>
                              <strong className="font-mono">[{a.status}]</strong> {a.deskripsiAktivitas}
                              {a.action ? ` — Action: ${a.action}` : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Lampiran Foto Backlog & Add Activity */}
                {linkedPhotoEntries.length > 0 && (
                  <div className="border border-slate-300 rounded p-3 bg-slate-50">
                    <span className="font-bold block text-slate-800 mb-2 uppercase text-[11px]">
                      Lampiran Dokumentasi Foto Backlog &amp; Add Activity ({linkedPhotoEntries.length} Foto):
                    </span>
                    <div className={`grid gap-3 ${linkedPhotoEntries.length === 1 ? 'grid-cols-1 place-items-center' : linkedPhotoEntries.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                      {linkedPhotoEntries.map((entry, idx) => (
                        <div key={idx} className="flex flex-col items-center border border-slate-200 bg-white rounded p-2">
                          <img
                            src={entry.url}
                            alt={`Foto ${entry.source} ${idx + 1}`}
                            crossOrigin={entry.url.startsWith('data:') ? undefined : 'anonymous'}
                            className="max-h-44 max-w-full rounded border border-slate-200 object-contain"
                          />
                          <div className="mt-1.5 text-center w-full">
                            <span className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${entry.source === 'BACKLOG' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                              {entry.source} • {entry.status}
                            </span>
                            <p className="text-[10px] text-slate-700 mt-0.5 line-clamp-2">{entry.description}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Backlog Content */}
            {report.type === 'BACKLOG' && (
              <div className="space-y-4 text-xs">
                <table className="w-full border-collapse border border-slate-300">
                  <tbody>
                    <tr>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50 w-1/4">ID Backlog</td>
                      <td className="border border-slate-300 p-2 font-mono font-bold text-amber-700">{report.data.id}</td>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50 w-1/4">No. MO Backlog</td>
                      <td className="border border-slate-300 p-2 font-mono">{report.data.moBacklog}</td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">Code Unit</td>
                      <td className="border border-slate-300 p-2 font-bold font-mono">{report.data.codeUnit}</td>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">No. Reservasi</td>
                      <td className="border border-slate-300 p-2 font-mono">{report.data.nomorReservasi}</td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">Status</td>
                      <td className="border border-slate-300 p-2 font-bold">{report.data.status}</td>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">Sumber Temuan</td>
                      <td className="border border-slate-300 p-2">{report.data.sumberTemuan}</td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">Tanggal Temuan</td>
                      <td className="border border-slate-300 p-2">{report.data.tanggalTemuan}</td>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">PIC Pelapor</td>
                      <td className="border border-slate-300 p-2 font-semibold">{report.data.pic}</td>
                    </tr>
                  </tbody>
                </table>

                {/* Tabel Resmi Kebutuhan Sparepart */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-800 uppercase text-[11px]">
                      Daftar Kebutuhan Sparepart ({report.data.parts?.length || 1} Jenis Item):
                    </span>
                    <span className="text-[11px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 font-mono">
                      Total: {report.data.qty} Pcs
                    </span>
                  </div>

                  <table className="w-full border-collapse border border-slate-300 text-[11px]">
                    <thead>
                      <tr className="bg-slate-100 text-slate-800 font-bold">
                        <th className="border border-slate-300 p-2 text-center w-10">No</th>
                        <th className="border border-slate-300 p-2 text-left w-36">Part Number</th>
                        <th className="border border-slate-300 p-2 text-left">Deskripsi Komponen / Sparepart</th>
                        <th className="border border-slate-300 p-2 text-center w-20">Qty</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.data.parts && report.data.parts.length > 0 ? (
                        report.data.parts.map((p, idx) => (
                          <tr key={p.id || idx} className={idx % 2 === 1 ? 'bg-slate-50' : ''}>
                            <td className="border border-slate-300 p-1.5 text-center font-bold text-slate-600">{idx + 1}</td>
                            <td className="border border-slate-300 p-1.5 font-mono font-bold text-slate-900">{p.partNumber || '-'}</td>
                            <td className="border border-slate-300 p-1.5 text-slate-800">{p.deskripsiPart || '-'}</td>
                            <td className="border border-slate-300 p-1.5 text-center font-mono font-bold text-amber-700">{p.qty} Pcs</td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td className="border border-slate-300 p-1.5 text-center font-bold text-slate-600">1</td>
                          <td className="border border-slate-300 p-1.5 font-mono font-bold text-slate-900">{report.data.partNumber || '-'}</td>
                          <td className="border border-slate-300 p-1.5 text-slate-800">{report.data.deskripsiPart || '-'}</td>
                          <td className="border border-slate-300 p-1.5 text-center font-mono font-bold text-amber-700">{report.data.qty} Pcs</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="border border-slate-300 rounded p-3 bg-slate-50">
                  <span className="font-bold text-slate-800 block text-[11px] uppercase mb-1">
                    Deskripsi Masalah / Backlog:
                  </span>
                  <p className="text-slate-800 leading-relaxed">{report.data.deskripsiBacklog}</p>
                </div>

                {(() => {
                  const photos = report.data.photoUrls && report.data.photoUrls.length > 0
                    ? report.data.photoUrls
                    : (report.data.photoUrl ? [report.data.photoUrl] : []);
                  if (photos.length === 0) return null;

                  return (
                    <div className="border border-slate-300 rounded p-3 bg-slate-50 mt-2">
                      <span className="font-bold text-slate-800 block text-[11px] uppercase mb-1.5">
                        Lampiran Dokumentasi Foto Sparepart / Backlog ({photos.length} Foto):
                      </span>
                      <div className={`grid gap-2.5 ${photos.length === 1 ? 'grid-cols-1 place-items-center' : photos.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                        {photos.map((p, idx) => (
                          <div key={idx} className="flex flex-col items-center">
                            <img
                              src={p}
                              alt={`Foto Backlog ${idx + 1}`}
                              crossOrigin={p.startsWith('data:') ? undefined : 'anonymous'}
                              className="max-h-52 max-w-full rounded border border-slate-300 object-contain shadow-sm"
                            />
                            {photos.length > 1 && (
                              <span className="text-[10px] text-slate-600 mt-1 font-semibold font-mono">Foto #{idx + 1}</span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Activity Content */}
            {report.type === 'ACTIVITY' && (
              <div className="space-y-4 text-xs">
                <table className="w-full border-collapse border border-slate-300">
                  <tbody>
                    <tr>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50 w-1/4">ID Aktivitas</td>
                      <td className="border border-slate-300 p-2 font-mono font-bold">{report.data.id}</td>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50 w-1/4">Code Unit</td>
                      <td className="border border-slate-300 p-2 font-bold font-mono">{report.data.codeUnit}</td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">Tanggal</td>
                      <td className="border border-slate-300 p-2">{report.data.tanggalTemuan}</td>
                      <td className="border border-slate-300 p-2 font-bold bg-slate-50">Status</td>
                      <td className="border border-slate-300 p-2 font-bold">{report.data.status}</td>
                    </tr>
                  </tbody>
                </table>

                <div className="border border-slate-300 rounded p-3 bg-slate-50">
                  <span className="font-bold text-slate-800 block text-[11px] uppercase mb-1">
                    Deskripsi Aktivitas:
                  </span>
                  <p className="text-slate-800">{report.data.deskripsiAktivitas}</p>
                </div>

                <div className="border border-slate-300 rounded p-3">
                  <span className="font-bold text-slate-800 block text-[11px] uppercase mb-1">
                    Tindakan Perbaikan (Action):
                  </span>
                  <p className="text-slate-800">{report.data.action}</p>
                </div>

                {(() => {
                  const photos = report.data.photoUrls && report.data.photoUrls.length > 0
                    ? report.data.photoUrls
                    : (report.data.photoUrl ? [report.data.photoUrl] : []);
                  if (photos.length === 0) return null;

                  return (
                    <div className="border border-slate-300 rounded p-3 bg-slate-50 mt-2">
                      <span className="font-bold text-slate-800 block text-[11px] uppercase mb-1.5">
                        Lampiran Dokumentasi Foto Pengerjaan / Tindakan ({photos.length} Foto):
                      </span>
                      <div className={`grid gap-2.5 ${photos.length === 1 ? 'grid-cols-1 place-items-center' : photos.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                        {photos.map((p, idx) => (
                          <div key={idx} className="flex flex-col items-center">
                            <img
                              src={p}
                              alt={`Foto Aktivitas ${idx + 1}`}
                              crossOrigin={p.startsWith('data:') ? undefined : 'anonymous'}
                              className="max-h-52 max-w-full rounded border border-slate-300 object-contain shadow-sm"
                            />
                            {photos.length > 1 && (
                              <span className="text-[10px] text-slate-600 mt-1 font-semibold font-mono">Foto #{idx + 1}</span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}

            {/* MOL Content (Exact MECHANIC ORDER LIST layout) */}
            {report.type === 'MOL' && (
              <div className="space-y-4 text-xs font-mono text-slate-900">
                <div className="border border-slate-300 rounded p-3.5 bg-slate-50 space-y-1.5">
                  <div className="font-black text-sm tracking-wide text-slate-900 border-b border-slate-300 pb-1.5 mb-2">
                    MECHANIC ORDER LIST
                  </div>
                  <table className="w-full text-xs border-collapse">
                    <tbody>
                      <tr>
                        <td className="py-0.5 w-28 font-bold text-slate-700">CN</td>
                        <td className="py-0.5 w-4 font-bold">:</td>
                        <td className="py-0.5 font-black text-slate-900">{report.data.cn || '-'}</td>
                      </tr>
                      <tr>
                        <td className="py-0.5 font-bold text-slate-700">HM</td>
                        <td className="py-0.5 font-bold">:</td>
                        <td className="py-0.5 font-semibold text-slate-900">
                          {report.data.hm ? report.data.hm.toLocaleString() : '-'}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-0.5 font-bold text-slate-700">DATE</td>
                        <td className="py-0.5 font-bold">:</td>
                        <td className="py-0.5 text-slate-900">{report.data.date || '-'}</td>
                      </tr>
                      <tr>
                        <td className="py-0.5 font-bold text-slate-700">NOTIF/MO</td>
                        <td className="py-0.5 font-bold">:</td>
                        <td className="py-0.5 font-bold text-amber-800">{report.data.notifMo || '-'}</td>
                      </tr>
                      <tr>
                        <td className="py-0.5 font-bold text-slate-700 align-top">MO DESC</td>
                        <td className="py-0.5 font-bold align-top">:</td>
                        <td className="py-0.5 text-slate-900 whitespace-pre-line">{report.data.moDescription || '-'}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* ORIGINATOR & MECHANIC */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="border border-slate-300 rounded p-3 bg-white">
                    <div className="font-bold text-slate-900 uppercase border-b border-slate-200 pb-1 mb-2">
                      ORIGINATOR
                    </div>
                    <div className="space-y-1">
                      {(report.data.originators && report.data.originators.length > 0
                        ? report.data.originators
                        : ['-']
                      ).map((orig, idx) => (
                        <div key={idx} className="text-slate-800">
                          {idx + 1}. {orig}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="border border-slate-300 rounded p-3 bg-white">
                    <div className="font-bold text-slate-900 uppercase border-b border-slate-200 pb-1 mb-2">
                      MECHANIC
                    </div>
                    <div className="space-y-1">
                      {(report.data.mechanics && report.data.mechanics.length > 0
                        ? report.data.mechanics
                        : ['-']
                      ).map((mech, idx) => (
                        <div key={idx} className="text-slate-800">
                          {idx + 1}. {mech}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* PART LIST */}
                <div className="space-y-1.5">
                  <div className="font-bold text-slate-900 uppercase">PART LIST</div>
                  <table className="w-full border-collapse border border-slate-300 text-[11px]">
                    <thead>
                      <tr className="bg-slate-100 text-slate-800 font-bold">
                        <th className="border border-slate-300 p-2 text-center w-10">No</th>
                        <th className="border border-slate-300 p-2 text-left">Part Name</th>
                        <th className="border border-slate-300 p-2 text-left w-44">Part Number</th>
                        <th className="border border-slate-300 p-2 text-center w-24">Jumlah</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(report.data.parts && report.data.parts.length > 0
                        ? report.data.parts
                        : [{ id: '1', partName: '-', partNumber: '-', jumlah: '-' }]
                      ).map((p, idx) => (
                        <tr key={p.id || idx} className={idx % 2 === 1 ? 'bg-slate-50' : ''}>
                          <td className="border border-slate-300 p-1.5 text-center font-bold text-slate-700">
                            {idx + 1}.
                          </td>
                          <td className="border border-slate-300 p-1.5 font-semibold text-slate-900">
                            {p.partName || '-'}
                          </td>
                          <td className="border border-slate-300 p-1.5 font-bold text-slate-800">
                            {p.partNumber || '-'}
                          </td>
                          <td className="border border-slate-300 p-1.5 text-center font-bold text-amber-800">
                            {p.jumlah}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* LAMPIRAN FOTO / GAMBAR MOL */}
                {(() => {
                  const photos = getMolPhotos(report.data);
                  if (photos.length === 0) return null;

                  return (
                    <div className="border border-slate-300 rounded p-3 bg-slate-50">
                      <span className="font-bold block text-slate-800 mb-2 uppercase text-[11px]">
                        Lampiran Foto / Gambar MOL ({photos.length} Foto):
                      </span>
                      <div
                        className={`grid gap-2.5 ${
                          photos.length === 1
                            ? 'grid-cols-1 place-items-center'
                            : photos.length === 2
                            ? 'grid-cols-2'
                            : 'grid-cols-3'
                        }`}
                      >
                        {photos.map((p, idx) => (
                          <div key={idx} className="flex flex-col items-center">
                            <img
                              src={p}
                              alt={`Foto MOL ${idx + 1}`}
                              crossOrigin={p.startsWith('data:') ? undefined : 'anonymous'}
                              className="max-h-52 max-w-full rounded border border-slate-300 object-contain shadow-sm"
                            />
                            {photos.length > 1 && (
                              <span className="text-[10px] text-slate-600 mt-1 font-semibold font-mono">
                                Foto #{idx + 1}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {/* TERIMA KASIH */}
                <div className="border border-slate-300 rounded p-3 bg-slate-50">
                  <div className="font-bold text-slate-900">TERIMA KASIH</div>
                </div>
              </div>
            )}

            {/* Official Signatures Block (Omitted for MOL which uses TERIMA KASIH footer) */}
            {report.type !== 'MOL' && (
              <div className="mt-8 pt-4 border-t-2 border-slate-300 grid grid-cols-3 gap-4 text-center text-xs">
                <div>
                  <p className="text-[10px] text-slate-500 uppercase font-semibold">Dibuat Oleh:</p>
                  <div className="h-16 flex items-end justify-center">
                    <span className="font-bold underline text-slate-900">
                      {'picMekanik' in report.data
                        ? report.data.picMekanik
                        : 'pic' in report.data
                        ? report.data.pic
                        : 'Mekanik Plant'}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-500">Mekanik</p>
                </div>

                <div>
                  <p className="text-[10px] text-slate-500 uppercase font-semibold">Diperiksa / Divalidasi:</p>
                  <div className="h-16 flex items-end justify-center">
                    <span className="font-bold underline text-slate-900">
                      {'divalidasiOleh' in report.data ? report.data.divalidasiOleh : 'Group Leader'}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-500">Group Leader</p>
                </div>

                <div>
                  <p className="text-[10px] text-slate-500 uppercase font-semibold">Diketahui Oleh:</p>
                  <div className="h-16 flex items-end justify-center">
                    <span className="font-bold underline text-slate-900">David/Erik/Daniel/Rismanto/Anggun</span>
                  </div>
                  <p className="text-[10px] text-slate-500">LCE</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <WhatsAppGroupShareModal
        isOpen={isGroupShareOpen}
        onClose={() => setIsGroupShareOpen(false)}
        title={`Laporan ${report.type} - ${getReportCodeUnit()}`}
        messageText={getWhatsAppMessage(true)}
        photoUrls={getReportPhotoUrls()}
        onGeneratePdf={async () => {
          const res = await createPDFInstance();
          if (!res) return null;
          return {
            blob: res.pdf.output('blob'),
            fileName: res.fileName,
          };
        }}
      />
    </div>
  );
};
