import {
  Edit3,
  Heart,
  Home,
  Lock,
  Mail,
  MailOpen,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  formatIndonesianDate,
  formatIndonesianTime,
  getLocalDateKey,
  LetterRecord,
  letterRepo,
} from '../utils/storage';

interface KotakSuratPageProps {
  onBackHome: () => void;
}

const MAILBOX_PASSCODE = '050804';

/** Lightweight CSS 3D Mailbox Icon/Illustration */
function Mailbox3DIllustration({ unlocked }: { unlocked: boolean }) {
  return (
    <div className="floating-3d relative mx-auto w-28 h-24 select-none" aria-hidden="true">
      <div
        className="w-full h-20 rounded-t-full rounded-b-xl flex flex-col items-center justify-center relative"
        style={{
          background: 'linear-gradient(155deg, #4b318a 0%, #201447 100%)',
          border: '1.5px solid rgba(226, 206, 255, 0.38)',
          boxShadow:
            '0 14px 28px rgba(4, 2, 16, 0.7), 0 5px 0 #140b2d, 0 0 26px rgba(186, 134, 255, 0.25)',
        }}
      >
        {/* Mail slot */}
        <div className="w-12 h-2 rounded-full bg-[#0d0820] border border-white/15 mb-2" />
        {unlocked ? (
          <MailOpen className="w-6 h-6 text-[#f5b4e2]" />
        ) : (
          <Lock className="w-5 h-5 text-[#d8c4ff]" />
        )}
        {/* Cute rose side flag */}
        <div
          className="absolute -right-2.5 top-5 w-2.5 h-8 rounded-full"
          style={{
            background: 'linear-gradient(180deg, #f295d6, #a855f7)',
            transform: unlocked ? 'rotate(18deg)' : 'rotate(-10deg)',
            transition: 'transform 0.4s ease',
          }}
        />
      </div>
      {/* Mailbox post */}
      <div className="mx-auto w-3.5 h-5 bg-[#2a1c54] rounded-b-md" />
    </div>
  );
}

export function KotakSuratPage({ onBackHome }: KotakSuratPageProps) {
  const [unlocked, setUnlocked] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [wrongMsg, setWrongMsg] = useState<string | null>(null);

  const [letters, setLetters] = useState<LetterRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Editor state
  const [showEditor, setShowEditor] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [saving, setSaving] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);

  // 3D Envelope reading modal
  const [readingLetter, setReadingLetter] = useState<LetterRecord | null>(null);
  const [envelopeOpen, setEnvelopeOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const todayKey = useMemo(() => getLocalDateKey(), []);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((cur) => (cur === msg ? null : cur)), 3000);
  }, []);

  const loadLetters = useCallback(async () => {
    setLoading(true);
    try {
      const list = await letterRepo.listAll();
      setLetters(list);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!unlocked) return;
    void loadLetters();
    const draft = letterRepo.loadDraft();
    if (draft && (draft.title.trim() || draft.content.trim())) {
      setTitle(draft.title);
      setContent(draft.content);
      setEditingId(draft.editingId);
      setDraftSavedAt(draft.savedAt);
    }
  }, [unlocked, loadLetters]);

  // Auto-save draft whenever typing in editor
  useEffect(() => {
    if (!unlocked || !showEditor) return;
    const timer = window.setTimeout(() => {
      if (title.trim() || content.trim()) {
        const now = Date.now();
        letterRepo.saveDraft({ title, content, editingId, savedAt: now });
        setDraftSavedAt(now);
      }
    }, 450);
    return () => window.clearTimeout(timer);
  }, [unlocked, showEditor, title, content, editingId]);

  const handleUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (passwordInput.trim() === MAILBOX_PASSCODE) {
      setUnlocked(true);
      setWrongMsg(null);
      setPasswordInput('');
    } else {
      setWrongMsg(
        'Hmm, kodenya belum pas nih sayang… coba ingat lagi kode kecil spesial kita berdua ya 💫',
      );
    }
  };

  const handleOpenNewEditor = () => {
    setEditingId(null);
    setShowEditor(true);
  };

  const handleEditLetter = (letter: LetterRecord) => {
    setReadingLetter(null);
    setEnvelopeOpen(false);
    setEditingId(letter.id);
    setTitle(letter.title);
    setContent(letter.content);
    setShowEditor(true);
  };

  const handleSaveLetter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim() || saving) return;
    setSaving(true);
    try {
      await letterRepo.save({ id: editingId, title, content });
      letterRepo.clearDraft();
      setTitle('');
      setContent('');
      setEditingId(null);
      setDraftSavedAt(null);
      setShowEditor(false);
      await loadLetters();
      showToast(editingId ? 'Surat diperbarui dengan manis ✨' : 'Surat tersimpan di Kotak Surat Kita 💌');
    } catch {
      showToast('Gagal menyimpan surat. Coba lagi ya.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteLetter = async (id: string) => {
    try {
      await letterRepo.remove(id);
      if (readingLetter?.id === id) {
        setReadingLetter(null);
        setEnvelopeOpen(false);
      }
      setConfirmDeleteId(null);
      await loadLetters();
      showToast('Surat dihapus.');
    } catch {
      showToast('Gagal menghapus surat.');
    }
  };

  const handleOpenEnvelope = (letter: LetterRecord) => {
    setReadingLetter(letter);
    setEnvelopeOpen(false);
    window.setTimeout(() => setEnvelopeOpen(true), 120);
  };

  const todayLettersCount = useMemo(
    () => letters.filter((l) => l.dateKey === todayKey).length,
    [letters, todayKey],
  );

  return (
    <div className="scene-3d-shell page-enter-3d fixed inset-0 z-30 overflow-y-auto overflow-x-hidden pb-28 sm:pb-14">
      <div className="max-w-4xl mx-auto px-4 pt-5 sm:pt-20">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 mb-6">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.18em] text-[#c8b2ff]/80 mb-1">
              <Mail className="w-3.5 h-3.5 text-[#e698cf]" />
              <span>Private 3D Mailbox</span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#fff7ff]">
              Kotak Surat Kita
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

        {toastMsg && (
          <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full text-xs font-medium text-white bg-[#2c1d5c]/95 border border-[#d6b8ff]/40 shadow-xl">
            {toastMsg}
          </div>
        )}

        {/* PASSWORD GATE (Only gates Kotak Surat; password never shown in UI) */}
        {!unlocked ? (
          <div className="glass-3d rounded-3xl p-6 sm:p-10 max-w-md mx-auto text-center space-y-5 mt-4">
            <Mailbox3DIllustration unlocked={false} />
            <div className="space-y-1.5">
              <h2 className="font-display text-2xl text-white">Ruang Surat Pribadi</h2>
              <p className="text-xs text-[#cfc2f5]/85 leading-relaxed">
                Masukkan kode rahasia kecil kita untuk membuka kotak surat harian.
              </p>
            </div>

            <form onSubmit={handleUnlock} className="space-y-3.5">
              <input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                value={passwordInput}
                onChange={(e) => {
                  setPasswordInput(e.target.value);
                  if (wrongMsg) setWrongMsg(null);
                }}
                placeholder="Masukkan kata sandi..."
                aria-label="Password Kotak Surat"
                className="w-full text-center tracking-[0.3em] rounded-2xl px-4 py-3 text-base text-white placeholder-[#9f91cc]/60 bg-[#0d0921]/95 border border-[#cbbcff]/30 focus:outline-none focus:border-[#f295d6]/75"
              />

              {wrongMsg && (
                <p className="text-xs text-[#ffc0da] leading-relaxed px-2">{wrongMsg}</p>
              )}

              <button
                type="submit"
                className="btn-3d btn-3d-rose w-full py-3 rounded-2xl text-sm font-semibold text-white cursor-pointer"
              >
                Masuk ke Kotak Surat
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Top Mailbox Bar */}
            <div className="glass-3d rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="scale-75 -my-4 -mx-2">
                  <Mailbox3DIllustration unlocked={true} />
                </div>
                <div>
                  <p className="text-sm font-semibold text-white">
                    {letters.length} surat tersimpan · {todayLettersCount} hari ini
                  </p>
                  <p className="text-xs text-[#c4b6ed]/80">
                    Tulis surat cinta, curhatan, atau pesan kecil kapan pun kamu mau.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleOpenNewEditor}
                className="btn-3d btn-3d-rose inline-flex items-center gap-2 px-5 py-3 rounded-2xl text-xs sm:text-sm font-semibold text-white shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Tulis Surat Baru</span>
              </button>
            </div>

            {/* Letter Editor */}
            {showEditor && (
              <form onSubmit={handleSaveLetter} className="glass-3d rounded-3xl p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#f5efff] flex items-center gap-2">
                    <Edit3 className="w-4 h-4 text-[#e698cf]" />
                    {editingId ? 'Edit Surat' : 'Tulis Surat Baru'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setShowEditor(false)}
                    className="p-1.5 rounded-full text-[#cfc2f5] hover:text-white cursor-pointer"
                    aria-label="Tutup editor"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={120}
                  placeholder="Judul surat (misal: Untuk kamu hari ini...)"
                  className="w-full rounded-2xl px-4 py-3 text-sm text-white placeholder-[#9f91cc]/60 bg-[#0d0921]/90 border border-[#cbbcff]/25 focus:outline-none focus:border-[#e698cf]/70"
                />

                <textarea
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  rows={6}
                  required
                  placeholder="Ceritakan apa pun yang sedang kamu rasakan hari ini..."
                  className="w-full rounded-2xl px-4 py-3 text-sm text-white placeholder-[#9f91cc]/60 bg-[#0d0921]/90 border border-[#cbbcff]/25 focus:outline-none focus:border-[#e698cf]/70 leading-relaxed resize-y"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[#b4a6e0]/75">
                    {draftSavedAt
                      ? `Draft otomatis tersimpan pukul ${formatIndonesianTime(draftSavedAt)}`
                      : 'Draft otomatis tersimpan saat kamu mengetik'}
                  </span>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setShowEditor(false)}
                      className="px-4 py-2 rounded-xl text-xs text-[#cfc2f5] hover:text-white cursor-pointer"
                    >
                      Tutup
                    </button>
                    <button
                      type="submit"
                      disabled={saving || !content.trim()}
                      className="btn-3d btn-3d-rose inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer disabled:opacity-55"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{saving ? 'Menyimpan...' : 'Simpan Surat'}</span>
                    </button>
                  </div>
                </div>
              </form>
            )}

            {/* 3D Envelope Collection or Empty State */}
            {loading ? (
              <div className="glass-3d rounded-3xl p-10 text-center text-sm text-[#c7baf0]">
                Membuka kotak surat...
              </div>
            ) : letters.length === 0 ? (
              <div className="glass-3d rounded-3xl p-8 sm:p-12 text-center space-y-4">
                <Mail className="w-10 h-10 mx-auto text-[#e698cf]/80" />
                <p className="font-display italic text-xl sm:text-2xl text-[#fff5ff] max-w-md mx-auto">
                  Belum ada surat hari ini. Mungkin ada sesuatu yang ingin kamu ceritakan?
                </p>
                <button
                  type="button"
                  onClick={handleOpenNewEditor}
                  className="btn-3d btn-3d-rose inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl text-xs font-semibold text-white cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Mulai Menulis Surat</span>
                </button>
              </div>
            ) : (
              <div className="envelope-stage-3d grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
                {letters.map((letter) => (
                  <div
                    key={letter.id}
                    onClick={() => handleOpenEnvelope(letter)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') handleOpenEnvelope(letter);
                    }}
                    className="envelope-3d card-3d p-5 cursor-pointer overflow-hidden"
                  >
                    {/* Subtle triangular envelope flap accent */}
                    <div
                      className="pointer-events-none absolute top-0 left-0 right-0 h-12 opacity-40"
                      style={{
                        background:
                          'linear-gradient(180deg, rgba(206, 178, 255, 0.28) 0%, transparent 100%)',
                        clipPath: 'polygon(0 0, 100% 0, 50% 100%)',
                      }}
                    />

                    <div className="relative z-10 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <span className="inline-block text-[10px] font-mono-code text-[#d8c6ff]/80 mb-1">
                          {formatIndonesianDate(letter.dateKey)} · {formatIndonesianTime(letter.createdAt)}
                        </span>
                        <h3 className="font-display text-xl text-[#fff6ff] truncate">
                          {letter.title}
                        </h3>
                        <p className="mt-1.5 text-xs text-[#cfc2f5]/80 line-clamp-2 leading-relaxed">
                          {letter.content}
                        </p>
                      </div>
                      <span
                        className="w-8 h-8 rounded-full shrink-0 flex items-center justify-center"
                        style={{
                          background: 'linear-gradient(145deg, #e07ab8, #8e54e9)',
                          boxShadow: '0 4px 12px rgba(224, 122, 184, 0.35)',
                        }}
                      >
                        <Heart className="w-3.5 h-3.5 text-white fill-white" />
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <p className="text-center text-[11px] text-[#a79ad4]/65">
              Surat disimpan secara lokal di browser & perangkat ini.
            </p>
          </div>
        )}
      </div>

      {/* 3D Opening Envelope Reader Modal */}
      {readingLetter && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#03020c]/88 overflow-y-auto"
          onClick={() => {
            setReadingLetter(null);
            setEnvelopeOpen(false);
          }}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="envelope-stage-3d w-full max-w-lg my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className={`envelope-3d p-4 sm:p-6 ${envelopeOpen ? 'is-open' : ''}`}>
              {/* 3D Animated Top Envelope Flap */}
              <div
                className="envelope-flap-3d pointer-events-none absolute top-0 left-0 right-0 h-20 rounded-t-2xl"
                style={{
                  background: 'linear-gradient(180deg, #3c2875 0%, #24174e 100%)',
                  clipPath: 'polygon(0 0, 100% 0, 50% 100%)',
                  borderTop: '1px solid rgba(226, 206, 255, 0.4)',
                }}
              />

              {/* Close button */}
              <button
                type="button"
                onClick={() => {
                  setReadingLetter(null);
                  setEnvelopeOpen(false);
                }}
                aria-label="Tutup surat"
                className="absolute top-3.5 right-3.5 z-20 w-8 h-8 rounded-full flex items-center justify-center bg-[#120d2a]/90 border border-white/20 text-[#eae2ff] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

              {/* Rising Letter Paper */}
              <div
                className="envelope-paper-3d relative z-10 mt-6 rounded-2xl p-5 sm:p-6 text-[#25183d]"
                style={{
                  background: 'linear-gradient(165deg, #fffbfe 0%, #f3ebff 100%)',
                  boxShadow: '0 14px 32px rgba(4, 2, 18, 0.55)',
                }}
              >
                <p className="text-[11px] font-mono-code text-[#755da3]">
                  {formatIndonesianDate(readingLetter.dateKey)} · {formatIndonesianTime(readingLetter.createdAt)}
                </p>
                <h2 className="mt-1 font-display text-2xl sm:text-3xl font-semibold text-[#23143d]">
                  {readingLetter.title}
                </h2>
                <div className="my-3 h-[1px] bg-gradient-to-r from-[#d86cb0]/50 via-[#9b5de5]/35 to-transparent" />
                <div className="max-h-[45dvh] overflow-y-auto text-sm leading-relaxed whitespace-pre-wrap text-[#332252]">
                  {readingLetter.content}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="relative z-10 mt-4 flex items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() => handleEditLetter(readingLetter)}
                  className="btn-3d flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold text-white bg-[#4b318c] border border-[#cbb8ff]/30 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Edit Surat</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(readingLetter.id)}
                  className="btn-3d inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-medium text-[#ffc4d6] bg-[#5c1836] border border-[#ff7ea8]/35 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Letter Confirmation */}
      {confirmDeleteId && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/75"
          onClick={() => setConfirmDeleteId(null)}
        >
          <div
            className="glass-3d rounded-3xl p-5 max-w-sm w-full text-center space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-white">Hapus surat ini?</h3>
            <p className="text-xs text-[#cfc2f5]/85">
              Surat yang sudah dihapus tidak bisa dikembalikan.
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
                onClick={() => handleDeleteLetter(confirmDeleteId)}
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
