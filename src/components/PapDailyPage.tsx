import {
  Calendar,
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  Home,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { downloadPhotoAsset } from '../utils/download';
import {
  formatIndonesianDate,
  formatIndonesianTime,
  getLocalDateKey,
  PapRecord,
  papRepo,
} from '../utils/storage';

interface PapDailyPageProps {
  onBackHome: () => void;
}

interface PapWithUrls extends PapRecord {
  thumbUrl: string;
  fullUrl: string;
}

const MONTH_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];
const DAY_HEADERS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

/** Lightweight CSS 3D Camera illustration for empty state */
function Camera3DIllustration() {
  return (
    <div className="floating-3d relative mx-auto w-32 h-24 perspective-3d select-none" aria-hidden="true">
      {/* Camera Body */}
      <div
        className="relative w-full h-full rounded-2xl flex items-center justify-center"
        style={{
          background: 'linear-gradient(145deg, #3c2a70 0%, #1c133b 100%)',
          border: '1.5px solid rgba(226, 206, 255, 0.35)',
          boxShadow:
            '0 14px 28px rgba(4, 2, 16, 0.7), 0 6px 0 #130b29, 0 0 28px rgba(176, 128, 255, 0.25)',
          transform: 'rotateX(10deg) rotateY(-12deg)',
        }}
      >
        {/* Top viewfinder bump */}
        <div
          className="absolute -top-3 left-5 w-11 h-3.5 rounded-t-lg"
          style={{
            background: 'linear-gradient(145deg, #4b3588, #281b52)',
            border: '1px solid rgba(226, 206, 255, 0.3)',
            borderBottom: 'none',
          }}
        />
        {/* Rose shutter button */}
        <div
          className="absolute -top-2.5 right-4 w-5 h-2.5 rounded-t-md"
          style={{ background: 'linear-gradient(180deg, #f095cf, #c25ca6)' }}
        />
        {/* Flash LED */}
        <div
          className="absolute top-3 right-3.5 w-2.5 h-2.5 rounded-full"
          style={{ background: '#ffe8f8', boxShadow: '0 0 10px #f0a4db' }}
        />
        {/* 3D Lens */}
        <div
          className="w-12 h-12 rounded-full flex items-center justify-center"
          style={{
            background: 'radial-gradient(circle at 35% 35%, #6950b5 0%, #1d123d 65%, #0c071c 100%)',
            border: '2.5px solid rgba(232, 214, 255, 0.48)',
            boxShadow: '0 4px 12px rgba(0,0,0,0.6), inset 0 2px 6px rgba(255,255,255,0.2)',
          }}
        >
          <div
            className="w-5 h-5 rounded-full"
            style={{
              background: 'radial-gradient(circle at 30% 30%, #f5d8ff 0%, #7d56e0 55%, #160c30 100%)',
            }}
          />
        </div>
      </div>
    </div>
  );
}

export function PapDailyPage({ onBackHome }: PapDailyPageProps) {
  const todayKey = useMemo(() => getLocalDateKey(), []);
  const [paps, setPaps] = useState<PapWithUrls[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Upload composer state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [saving, setSaving] = useState(false);

  // Calendar & filter state
  const now = useMemo(() => new Date(), []);
  const [calYear, setCalYear] = useState(now.getFullYear());
  const [calMonth, setCalMonth] = useState(now.getMonth());
  const [selectedDate, setSelectedDate] = useState<string | null>(todayKey);
  const [showCalendar, setShowCalendar] = useState(false);

  // Fullscreen 3D preview modal & delete confirm
  const [activePap, setActivePap] = useState<PapWithUrls | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const urlsRef = useRef<string[]>([]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  const loadPaps = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const records = await papRepo.listAll();
      // Revoke previous object URLs cleanly to prevent memory leaks
      urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      urlsRef.current = [];

      const mapped: PapWithUrls[] = records.map((r) => {
        const fullUrl = URL.createObjectURL(r.blob);
        const thumbUrl = r.thumbBlob ? URL.createObjectURL(r.thumbBlob) : fullUrl;
        urlsRef.current.push(fullUrl);
        if (thumbUrl !== fullUrl) urlsRef.current.push(thumbUrl);
        return { ...r, fullUrl, thumbUrl };
      });
      setPaps(mapped);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat PAP dari penyimpanan lokal.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPaps();
    return () => {
      urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      urlsRef.current = [];
    };
  }, [loadPaps]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Pilih file gambar/foto ya sayang.');
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPendingFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    e.target.value = '';
  };

  const handleCancelUpload = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPendingFile(null);
    setPreviewUrl(null);
    setCaption('');
  };

  const handleSavePap = async () => {
    if (!pendingFile || saving) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await papRepo.save(pendingFile, caption);
      handleCancelUpload();
      setSelectedDate(todayKey);
      await loadPaps();
      showToast('PAP tersimpan manis di album hari ini ✨');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan PAP.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePap = async (id: string) => {
    try {
      await papRepo.remove(id);
      if (activePap?.id === id) setActivePap(null);
      setConfirmDeleteId(null);
      await loadPaps();
      showToast('PAP berhasil dihapus.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus PAP.');
    }
  };

  const handleDownloadPap = async (pap: PapWithUrls) => {
    const ext = pap.mimeType.includes('png') ? 'png' : pap.mimeType.includes('webp') ? 'webp' : 'jpg';
    const res = await downloadPhotoAsset({
      blob: pap.blob,
      src: pap.fullUrl,
      filename: `PAP_${pap.dateKey}.${ext}`,
    });
    if (res.message) showToast(res.message);
    else if (res.ok) showToast(`Mengunduh PAP_${pap.dateKey}.${ext}`);
  };

  const datesWithPaps = useMemo(() => {
    const set = new Set<string>();
    paps.forEach((p) => set.add(p.dateKey));
    return set;
  }, [paps]);

  const todayPaps = useMemo(() => paps.filter((p) => p.dateKey === todayKey), [paps, todayKey]);

  const visiblePaps = useMemo(() => {
    if (!selectedDate) return paps;
    return paps.filter((p) => p.dateKey === selectedDate);
  }, [paps, selectedDate]);

  // Calendar grid generation
  const calendarDays = useMemo(() => {
    const firstDay = new Date(calYear, calMonth, 1).getDay();
    const totalDays = new Date(calYear, calMonth + 1, 0).getDate();
    const cells: Array<{ day: number; dateKey: string } | null> = [];
    for (let i = 0; i < firstDay; i++) cells.push(null);
    for (let d = 1; d <= totalDays; d++) {
      const key = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ day: d, dateKey: key });
    }
    return cells;
  }, [calYear, calMonth]);

  const changeMonth = (delta: number) => {
    let m = calMonth + delta;
    let y = calYear;
    if (m < 0) {
      m = 11;
      y -= 1;
    } else if (m > 11) {
      m = 0;
      y += 1;
    }
    setCalMonth(m);
    setCalYear(y);
  };

  return (
    <div className="scene-3d-shell page-enter-3d fixed inset-0 z-30 overflow-y-auto overflow-x-hidden pb-28 sm:pb-14">
      <div className="max-w-4xl mx-auto px-4 pt-5 sm:pt-20">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 mb-5">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.18em] text-[#c8b2ff]/80 mb-1">
              <Sparkles className="w-3.5 h-3.5 text-[#e698cf]" />
              <span>Private 3D Polaroid</span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#fff7ff] tracking-wide">
              PAP Hari Ini
            </h1>
          </div>

          <button
            type="button"
            onClick={onBackHome}
            className="btn-3d inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium text-[#efe8ff] cursor-pointer"
            style={{
              background: 'linear-gradient(145deg, rgba(48, 34, 96, 0.9), rgba(26, 18, 58, 0.95))',
              border: '1px solid rgba(206, 184, 255, 0.28)',
            }}
          >
            <Home className="w-3.5 h-3.5" />
            <span>Home</span>
          </button>
        </div>

        {/* Hidden Gallery File Input */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
        />

        {/* Action Strip: 3D Upload Button + Calendar Filter Toggle */}
        <div className="flex flex-wrap items-center gap-2.5 mb-6">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="btn-3d btn-3d-rose inline-flex items-center gap-2 px-5 py-3 rounded-2xl text-sm font-semibold text-white cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>Kirim PAP Sekarang</span>
          </button>

          <button
            type="button"
            onClick={() => setShowCalendar((s) => !s)}
            className="btn-3d inline-flex items-center gap-2 px-4 py-3 rounded-2xl text-sm font-medium text-[#e9dfff] cursor-pointer"
            style={{
              background: 'linear-gradient(145deg, rgba(42, 30, 86, 0.92), rgba(22, 16, 52, 0.96))',
              border: '1px solid rgba(206, 184, 255, 0.28)',
            }}
          >
            <Calendar className="w-4 h-4 text-[#d6b8ff]" />
            <span>{showCalendar ? 'Tutup Kalender' : 'Kalender PAP'}</span>
          </button>

          <button
            type="button"
            onClick={() => setSelectedDate(selectedDate ? null : todayKey)}
            className="px-3.5 py-2.5 rounded-xl text-xs font-medium text-[#d8ccff] hover:text-white transition-colors cursor-pointer"
            style={{
              background: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid rgba(206, 184, 255, 0.18)',
            }}
          >
            {selectedDate ? 'Lihat Semua Tanggal' : 'Filter Hari Ini'}
          </button>
        </div>

        {/* Error / Toast Banners */}
        {errorMsg && (
          <div className="mb-4 px-4 py-3 rounded-xl text-xs text-[#ffd0dc] bg-[#4a162b]/70 border border-[#ff6b98]/40">
            {errorMsg}
          </div>
        )}
        {toastMsg && (
          <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full text-xs font-medium text-white bg-[#2c1d5c]/95 border border-[#d6b8ff]/40 shadow-xl">
            {toastMsg}
          </div>
        )}

        {/* 3D Polaroid Upload Preview Composer */}
        {pendingFile && previewUrl && (
          <div className="glass-3d rounded-3xl p-4 sm:p-6 mb-7 perspective-3d">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-[#f3eaff] flex items-center gap-2">
                <Camera className="w-4 h-4 text-[#e698cf]" />
                Preview PAP sebelum disimpan
              </h2>
              <button
                type="button"
                onClick={handleCancelUpload}
                className="p-1.5 rounded-full text-[#cfc2f5] hover:text-white cursor-pointer"
                aria-label="Batal upload"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-5 items-center sm:items-start">
              <div className="polaroid-3d w-56 shrink-0" style={{ transform: 'rotate(-1.5deg)' }}>
                <div className="w-full aspect-[4/5] rounded-lg overflow-hidden bg-[#120c24]">
                  <img
                    src={previewUrl}
                    alt="Preview PAP"
                    className="w-full h-full object-cover"
                  />
                </div>
                <p className="mt-2.5 text-center font-display italic text-sm text-[#352452] line-clamp-2">
                  {caption.trim() || 'Momen kecil hari ini ✨'}
                </p>
              </div>

              <div className="flex-1 w-full space-y-3">
                <label className="block text-xs text-[#cbbcff]">Caption manis (opsional)</label>
                <textarea
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  rows={3}
                  maxLength={240}
                  placeholder="Tulis cerita singkat di balik foto ini..."
                  className="w-full rounded-2xl px-3.5 py-2.5 text-sm text-white placeholder-[#9f91cc]/60 bg-[#0d0921]/90 border border-[#cbbcff]/25 focus:outline-none focus:border-[#e698cf]/70 resize-none"
                />
                <p className="text-[11px] text-[#b4a6e0]/75">
                  Tersimpan otomatis dengan tanggal {formatIndonesianDate(todayKey)} (penyimpanan lokal perangkat ini).
                </p>
                <div className="flex items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSavePap}
                    className="btn-3d btn-3d-rose px-5 py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer disabled:opacity-60"
                  >
                    {saving ? 'Menyimpan...' : 'Simpan PAP'}
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelUpload}
                    className="px-4 py-2.5 rounded-xl text-xs text-[#cfc2f5] hover:text-white cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Interactive 3D Calendar Card */}
        {showCalendar && (
          <div className="glass-3d rounded-3xl p-4 sm:p-5 mb-7">
            <div className="flex items-center justify-between mb-3">
              <button
                type="button"
                onClick={() => changeMonth(-1)}
                className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-[#e6dcff] cursor-pointer"
                aria-label="Bulan sebelumnya"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-sm font-semibold text-[#f8f2ff]">
                {MONTH_NAMES[calMonth]} {calYear}
              </span>
              <button
                type="button"
                onClick={() => changeMonth(1)}
                className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-[#e6dcff] cursor-pointer"
                aria-label="Bulan berikutnya"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-[#afa1db] mb-1.5">
              {DAY_HEADERS.map((d) => (
                <div key={d} className="py-1">
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {calendarDays.map((cell, idx) => {
                if (!cell) return <div key={`empty_${idx}`} />;
                const hasPap = datesWithPaps.has(cell.dateKey);
                const isSelected = selectedDate === cell.dateKey;
                const isToday = cell.dateKey === todayKey;
                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    onClick={() => setSelectedDate(cell.dateKey)}
                    className={`relative h-10 rounded-xl text-xs font-medium flex flex-col items-center justify-center transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-[#8d5cf6] text-white shadow-lg'
                        : isToday
                          ? 'bg-white/12 text-[#fff0fa] border border-[#e698cf]/50'
                          : 'bg-white/[0.03] text-[#d6cbff] hover:bg-white/10'
                    }`}
                  >
                    <span>{cell.day}</span>
                    {hasPap && (
                      <span
                        className="w-1.5 h-1.5 rounded-full mt-0.5"
                        style={{
                          background: isSelected ? '#fff' : '#f295d6',
                          boxShadow: '0 0 8px #f295d6',
                        }}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Active Date Label */}
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-medium text-[#d8ccff]">
            {selectedDate
              ? selectedDate === todayKey
                ? `Hari Ini · ${formatIndonesianDate(todayKey)}`
                : formatIndonesianDate(selectedDate)
              : `Semua PAP (${paps.length} foto)`}
          </h2>
          {selectedDate === todayKey && todayPaps.length > 0 && (
            <span className="text-[11px] px-2.5 py-1 rounded-full bg-[#8d5cf6]/25 text-[#e6d8ff] border border-[#b99aff]/30">
              {todayPaps.length} foto hari ini
            </span>
          )}
        </div>

        {/* Empty State or 3D Polaroid Grid */}
        {loading ? (
          <div className="glass-3d rounded-3xl p-10 text-center text-sm text-[#c7baf0]">
            Memuat koleksi PAP...
          </div>
        ) : visiblePaps.length === 0 ? (
          <div className="glass-3d rounded-3xl p-8 sm:p-12 text-center space-y-5">
            <Camera3DIllustration />
            <p className="font-display italic text-xl sm:text-2xl text-[#fdf4ff] max-w-md mx-auto">
              {selectedDate === todayKey || !selectedDate
                ? 'Belum ada PAP hari ini. Aku tunggu foto kecil darimu.'
                : 'Belum ada PAP di tanggal ini.'}
            </p>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn-3d btn-3d-rose inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl text-sm font-semibold text-white cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              <span>Unggah Foto Pertama</span>
            </button>
          </div>
        ) : (
          <div className="perspective-3d grid grid-cols-2 sm:grid-cols-3 gap-4 sm:gap-6">
            {visiblePaps.map((pap, idx) => (
              <div
                key={pap.id}
                onClick={() => setActivePap(pap)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') setActivePap(pap);
                }}
                className="polaroid-3d cursor-pointer text-left"
                style={{
                  transform: `rotate(${idx % 2 === 0 ? '-1.2deg' : '1.2deg'})`,
                }}
              >
                <div className="w-full aspect-[4/5] rounded-lg overflow-hidden bg-[#140d28]">
                  <img
                    src={pap.thumbUrl}
                    alt={pap.caption || `PAP ${pap.dateKey}`}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="mt-2.5 px-0.5">
                  <p className="font-display italic text-[14px] leading-snug text-[#271940] line-clamp-2 min-h-[2.4em]">
                    {pap.caption || 'Momen kecil kita ✨'}
                  </p>
                  <div className="mt-1.5 flex items-center justify-between text-[10px] font-mono-code text-[#6a5590]">
                    <span>{pap.dateKey}</span>
                    <span>{formatIndonesianTime(pap.createdAt)}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        <p className="mt-8 text-center text-[11px] text-[#a79ad4]/65">
          Foto PAP disimpan secara lokal di browser & perangkat ini (IndexedDB).
        </p>
      </div>

      {/* Fullscreen 3D Polaroid Modal */}
      {activePap && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#03020c]/88"
          onClick={() => setActivePap(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="glass-3d page-enter-3d relative w-full max-w-lg rounded-3xl p-4 sm:p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setActivePap(null)}
              aria-label="Tutup preview"
              className="absolute top-3.5 right-3.5 z-10 w-9 h-9 rounded-full flex items-center justify-center bg-[#120d2a]/90 border border-white/20 text-[#eae2ff] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="w-full max-h-[60dvh] rounded-2xl overflow-hidden bg-[#0a0718] flex items-center justify-center">
              <img
                src={activePap.fullUrl}
                alt={activePap.caption || 'PAP'}
                className="max-h-[60dvh] w-auto h-auto object-contain"
              />
            </div>

            <div className="mt-4 space-y-1">
              <p className="font-display italic text-xl text-[#fff5ff]">
                {activePap.caption || 'Momen kecil kita ✨'}
              </p>
              <p className="text-xs font-mono-code text-[#b9ace4]/80">
                {formatIndonesianDate(activePap.dateKey)} · {formatIndonesianTime(activePap.createdAt)}
              </p>
            </div>

            <div className="mt-5 flex items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => handleDownloadPap(activePap)}
                className="btn-3d btn-3d-rose flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Download Foto</span>
              </button>

              <button
                type="button"
                onClick={() => setConfirmDeleteId(activePap.id)}
                className="btn-3d inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-medium text-[#ffc4d6] cursor-pointer"
                style={{
                  background: 'linear-gradient(145deg, rgba(110, 26, 56, 0.9), rgba(68, 16, 36, 0.95))',
                  border: '1px solid rgba(255, 130, 170, 0.35)',
                }}
              >
                <Trash2 className="w-4 h-4" />
                <span>Hapus</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDeleteId && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/75"
          onClick={() => setConfirmDeleteId(null)}
        >
          <div
            className="glass-3d rounded-3xl p-5 max-w-sm w-full text-center space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-white">Hapus PAP ini?</h3>
            <p className="text-xs text-[#cfc2f5]/85">
              Foto PAP yang dihapus tidak bisa dikembalikan dari penyimpanan lokal.
            </p>
            <div className="flex items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="px-4 py-2 rounded-xl text-xs text-[#dfd5ff] bg-white/10 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => handleDeletePap(confirmDeleteId)}
                className="btn-3d px-4 py-2 rounded-xl text-xs font-semibold text-white bg-[#c9386b] cursor-pointer"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
