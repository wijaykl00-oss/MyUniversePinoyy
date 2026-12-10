import {
  ChevronLeft,
  ChevronRight,
  Download,
  Home,
  Images,
  Lock,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { COUPLE_PHOTOS } from '../data/assets';
import { downloadPhotoAsset } from '../utils/download';
import {
  formatIndonesianDate,
  formatIndonesianTime,
  PapRecord,
  papRepo,
} from '../utils/storage';

interface AlbumKenanganPageProps {
  onBackHome: () => void;
}

interface AlbumPhotoItem {
  id: string;
  source: 'main' | 'pap';
  title: string;
  caption: string;
  dateGroup: string;
  subLabel: string;
  thumbSrc: string;
  fullSrc: string;
  blob?: Blob;
  downloadName: string;
}

export function AlbumKenanganPage({ onBackHome }: AlbumKenanganPageProps) {
  const [filter, setFilter] = useState<'all' | 'main' | 'pap'>('all');
  const [papItems, setPapItems] = useState<AlbumPhotoItem[]>([]);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const urlsRef = useRef<string[]>([]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((cur) => (cur === msg ? null : cur)), 3000);
  }, []);

  const loadPaps = useCallback(async () => {
    try {
      const records: PapRecord[] = await papRepo.listAll();
      urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      urlsRef.current = [];

      const mapped: AlbumPhotoItem[] = records.map((r) => {
        const fullSrc = URL.createObjectURL(r.blob);
        const thumbSrc = r.thumbBlob ? URL.createObjectURL(r.thumbBlob) : fullSrc;
        urlsRef.current.push(fullSrc);
        if (thumbSrc !== fullSrc) urlsRef.current.push(thumbSrc);
        const ext = r.mimeType.includes('png') ? 'png' : r.mimeType.includes('webp') ? 'webp' : 'jpg';
        return {
          id: r.id,
          source: 'pap',
          title: `PAP ${r.dateKey}`,
          caption: r.caption || 'Momen kecil hari ini ✨',
          dateGroup: r.dateKey,
          subLabel: `${formatIndonesianDate(r.dateKey)} · ${formatIndonesianTime(r.createdAt)}`,
          thumbSrc,
          fullSrc,
          blob: r.blob,
          downloadName: `PAP_${r.dateKey}.${ext}`,
        };
      });
      setPapItems(mapped);
    } catch {
      setPapItems([]);
    }
  }, []);

  useEffect(() => {
    void loadPaps();
    return () => {
      urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      urlsRef.current = [];
    };
  }, [loadPaps]);

  const mainPhotoItems: AlbumPhotoItem[] = useMemo(
    () =>
      COUPLE_PHOTOS.map((p, idx) => ({
        id: `main_${p.id}`,
        source: 'main' as const,
        title: p.label,
        caption: p.caption,
        dateGroup: 'Galaksi Kenangan Kita',
        subLabel: p.orbitSector,
        thumbSrc: p.src,
        fullSrc: p.src,
        downloadName: `MyUniverse_Memory_${String(idx + 1).padStart(2, '0')}.jpg`,
      })),
    [],
  );

  const filteredItems = useMemo(() => {
    if (filter === 'main') return mainPhotoItems;
    if (filter === 'pap') return papItems;
    return [...papItems, ...mainPhotoItems];
  }, [filter, mainPhotoItems, papItems]);

  // Group by date / collection
  const groupedSections = useMemo(() => {
    const map = new Map<string, AlbumPhotoItem[]>();
    filteredItems.forEach((item) => {
      const list = map.get(item.dateGroup) || [];
      list.push(item);
      map.set(item.dateGroup, list);
    });
    return Array.from(map.entries());
  }, [filteredItems]);

  const activeItem = activeIndex !== null ? filteredItems[activeIndex] || null : null;

  const handleDownload = async (item: AlbumPhotoItem) => {
    const res = await downloadPhotoAsset({
      blob: item.blob,
      src: item.fullSrc,
      filename: item.downloadName,
    });
    if (res.message) showToast(res.message);
    else if (res.ok) showToast(`Mengunduh ${item.downloadName}`);
  };

  const handleDeletePap = async (id: string) => {
    try {
      await papRepo.remove(id);
      setConfirmDeleteId(null);
      setActiveIndex(null);
      await loadPaps();
      showToast('Foto PAP dihapus dari album.');
    } catch {
      showToast('Gagal menghapus foto PAP.');
    }
  };

  return (
    <div className="scene-3d-shell page-enter-3d fixed inset-0 z-30 overflow-y-auto overflow-x-hidden pb-28 sm:pb-14">
      <div className="max-w-5xl mx-auto px-4 pt-5 sm:pt-20">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 mb-5">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.18em] text-[#c8b2ff]/80 mb-1">
              <Images className="w-3.5 h-3.5 text-[#e698cf]" />
              <span>Floating 3D Gallery</span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#fff7ff] tracking-wide">
              Album Kenangan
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

        {/* Filter Tabs */}
        <div className="flex items-center gap-2 mb-6 overflow-x-auto pb-1">
          {[
            { id: 'all' as const, label: `Semua (${papItems.length + mainPhotoItems.length})` },
            { id: 'main' as const, label: `Foto Utama (${mainPhotoItems.length})` },
            { id: 'pap' as const, label: `PAP Harian (${papItems.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-4 py-2 rounded-2xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                filter === tab.id
                  ? 'btn-3d btn-3d-rose text-white'
                  : 'bg-white/[0.06] text-[#d6caff] border border-white/15 hover:bg-white/10'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {toastMsg && (
          <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full text-xs font-medium text-white bg-[#2c1d5c]/95 border border-[#d6b8ff]/40 shadow-xl">
            {toastMsg}
          </div>
        )}

        {/* Grouped 3D Floating Photo Sections */}
        {groupedSections.length === 0 ? (
          <div className="glass-3d rounded-3xl p-10 text-center space-y-2">
            <Sparkles className="w-7 h-7 mx-auto text-[#e698cf]" />
            <p className="font-display italic text-xl text-[#fdf4ff]">
              Belum ada foto PAP di kategori ini.
            </p>
          </div>
        ) : (
          <div className="space-y-8">
            {groupedSections.map(([groupKey, items]) => {
              const isDateKey = /^\d{4}-\d{2}-\d{2}$/.test(groupKey);
              return (
                <section key={groupKey}>
                  <div className="flex items-center justify-between mb-3.5">
                    <h2 className="text-sm font-semibold text-[#e8dfff] flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-[#e698cf]" />
                      <span>{isDateKey ? formatIndonesianDate(groupKey) : groupKey}</span>
                    </h2>
                    <span className="text-[11px] font-mono-code text-[#b2a4de]/75">
                      {items.length} foto
                    </span>
                  </div>

                  <div className="perspective-3d grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5 sm:gap-5">
                    {items.map((item) => {
                      const flatIdx = filteredItems.findIndex((f) => f.id === item.id);
                      return (
                        <div
                          key={item.id}
                          onClick={() => setActiveIndex(flatIdx)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') setActiveIndex(flatIdx);
                          }}
                          className="card-3d glass-3d rounded-2xl overflow-hidden cursor-pointer group"
                        >
                          <div className="relative w-full aspect-[4/5] bg-[#0d091f] overflow-hidden">
                            <img
                              src={item.thumbSrc}
                              alt={item.title}
                              loading="lazy"
                              decoding="async"
                              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                            />
                            <span
                              className={`absolute top-2 left-2 px-2 py-0.5 rounded-full text-[9.5px] font-medium backdrop-blur-xs ${
                                item.source === 'main'
                                  ? 'bg-[#191138]/80 text-[#d8c6ff] border border-[#b99aff]/35'
                                  : 'bg-[#5c2052]/85 text-[#ffd6f2] border border-[#f295d6]/40'
                              }`}
                            >
                              {item.source === 'main' ? 'Utama' : 'PAP'}
                            </span>
                          </div>
                          <div className="p-2.5">
                            <p className="text-xs font-medium text-[#f5efff] truncate">{item.title}</p>
                            <p className="text-[10.5px] text-[#b4a6e0]/75 line-clamp-1 mt-0.5">
                              {item.caption}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>

      {/* Fullscreen 3D Album Photo Modal */}
      {activeItem && activeIndex !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3.5 sm:p-6 bg-[#03020c]/90"
          onClick={() => setActiveIndex(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="glass-3d page-enter-3d relative w-full max-w-2xl rounded-3xl p-4 sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setActiveIndex(null)}
              aria-label="Tutup foto"
              className="absolute top-3.5 right-3.5 z-10 w-9 h-9 rounded-full flex items-center justify-center bg-[#120d2a]/90 border border-white/20 text-[#eae2ff] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="relative w-full max-h-[58dvh] rounded-2xl overflow-hidden bg-[#0a0718] flex items-center justify-center">
              <img
                src={activeItem.fullSrc}
                alt={activeItem.title}
                className="max-h-[58dvh] w-auto h-auto object-contain"
              />
            </div>

            <div className="mt-4 space-y-1">
              <div className="flex items-center gap-2 text-[11px] font-mono-code text-[#c9b4ff]">
                <span>{activeItem.title}</span>
                <span>·</span>
                <span>
                  {activeIndex + 1} / {filteredItems.length}
                </span>
              </div>
              <p className="font-display italic text-xl text-[#fff6ff]">“{activeItem.caption}”</p>
              <p className="text-[11px] text-[#b4a6e0]/75">{activeItem.subLabel}</p>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setActiveIndex((activeIndex - 1 + filteredItems.length) % filteredItems.length)
                  }
                  className="btn-3d px-3 py-2 rounded-xl text-xs text-[#ebe3ff] bg-[#24194d] border border-white/15 cursor-pointer"
                  aria-label="Foto sebelumnya"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveIndex((activeIndex + 1) % filteredItems.length)}
                  className="btn-3d px-3 py-2 rounded-xl text-xs text-[#ebe3ff] bg-[#24194d] border border-white/15 cursor-pointer"
                  aria-label="Foto berikutnya"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownload(activeItem)}
                  className="btn-3d btn-3d-rose inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Download</span>
                </button>

                {activeItem.source === 'pap' ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(activeItem.id)}
                    className="btn-3d inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-medium text-[#ffc4d6] bg-[#5c1836] border border-[#ff7ea8]/35 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Hapus</span>
                  </button>
                ) : (
                  <span
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-[11px] text-[#bdb0e6]/75 bg-white/[0.04] border border-white/10"
                    title="Foto utama website dilindungi"
                  >
                    <Lock className="w-3 h-3" />
                    <span>Aset Utama</span>
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete PAP Confirmation */}
      {confirmDeleteId && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/75"
          onClick={() => setConfirmDeleteId(null)}
        >
          <div
            className="glass-3d rounded-3xl p-5 max-w-sm w-full text-center space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-white">Hapus foto PAP ini?</h3>
            <p className="text-xs text-[#cfc2f5]/85">
              Hanya foto PAP milikmu yang dihapus. Foto utama galaksi tetap aman.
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
