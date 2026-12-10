/**
 * Local Storage & IndexedDB Repository Layer
 *
 * Architected with async repository interfaces so an online backend
 * (e.g., Supabase / Firebase / Vercel Blob) can be plugged in later
 * without changing any UI component.
 *
 * NOTE: Currently data is stored locally in the user's browser/device
 * (IndexedDB for photos & letters, localStorage for drafts & game scores).
 */

export interface PapRecord {
  id: string;
  dateKey: string; // YYYY-MM-DD (local time)
  createdAt: number;
  caption: string;
  mimeType: string;
  blob: Blob;
  thumbBlob?: Blob;
}

export interface LetterRecord {
  id: string;
  dateKey: string; // YYYY-MM-DD (local time)
  title: string;
  content: string;
  createdAt: number;
  updatedAt: number;
}

export type GameId = 'kenal' | 'tebak' | 'pilihan';

export interface GameScoreRecord {
  id: string;
  gameId: GameId;
  score: number;
  maxScore: number;
  label: string;
  playedAt: number;
}

export interface LetterDraft {
  title: string;
  content: string;
  editingId: string | null;
  savedAt: number;
}

const DB_NAME = 'MyUniversePinoyyDB';
const DB_VERSION = 1;
const STORE_PAPS = 'paps';
const STORE_LETTERS = 'letters';
const LS_SCORES_KEY = 'myuniverse_game_scores_v1';
const LS_DRAFT_KEY = 'myuniverse_letter_draft_v1';
const LS_LETTERS_FALLBACK_KEY = 'myuniverse_letters_fallback_v1';

let dbPromise: Promise<IDBDatabase> | null = null;

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatIndonesianDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function formatIndonesianTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB tidak tersedia di browser ini.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PAPS)) {
        const papStore = db.createObjectStore(STORE_PAPS, { keyPath: 'id' });
        papStore.createIndex('dateKey', 'dateKey', { unique: false });
        papStore.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_LETTERS)) {
        const letterStore = db.createObjectStore(STORE_LETTERS, { keyPath: 'id' });
        letterStore.createIndex('dateKey', 'dateKey', { unique: false });
        letterStore.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('Gagal membuka penyimpanan lokal.'));
    };
  });
  return dbPromise;
}

/**
 * Generates an optimized lightweight thumbnail Blob for smooth mobile 3D card rendering,
 * while keeping the original uploaded photo Blob intact for fullscreen view & download.
 */
export async function createThumbnailBlob(file: Blob, maxDim = 540): Promise<Blob | undefined> {
  try {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Gagal membaca gambar'));
        el.src = url;
      });
      const natW = img.naturalWidth || img.width;
      const natH = img.naturalHeight || img.height;
      if (!natW || !natH) return undefined;

      const scale = Math.min(1, maxDim / Math.max(natW, natH));
      const w = Math.max(2, Math.round(natW * scale));
      const h = Math.max(2, Math.round(natH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return undefined;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, h);

      // Prefer WebP when supported for 3x smaller memory footprint on mobile; fallback to JPEG
      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((b) => {
          if (b && b.size > 0) resolve(b);
          else canvas.toBlob((jb) => resolve(jb), 'image/jpeg', 0.84);
        }, 'image/webp', 0.82);
      });
      return blob || undefined;
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return undefined;
  }
}

export const papRepo = {
  async listAll(): Promise<PapRecord[]> {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PAPS, 'readonly');
      const store = tx.objectStore(STORE_PAPS);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as PapRecord[]) || [];
        items.sort((a, b) => b.createdAt - a.createdAt);
        resolve(items);
      };
      req.onerror = () => reject(req.error || new Error('Gagal memuat PAP.'));
    });
  },

  async save(file: File, caption: string): Promise<PapRecord> {
    const db = await openDatabase();
    const now = Date.now();
    const thumbBlob = await createThumbnailBlob(file, 540);
    const record: PapRecord = {
      id: generateId('pap'),
      dateKey: getLocalDateKey(new Date(now)),
      createdAt: now,
      caption: caption.trim(),
      mimeType: file.type || 'image/jpeg',
      blob: file,
      thumbBlob,
    };

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PAPS, 'readwrite');
      const store = tx.objectStore(STORE_PAPS);
      const req = store.put(record);
      req.onsuccess = () => resolve(record);
      req.onerror = () => reject(req.error || new Error('Gagal menyimpan PAP (ruang penyimpanan penuh?).'));
    });
  },

  async remove(id: string): Promise<void> {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PAPS, 'readwrite');
      const store = tx.objectStore(STORE_PAPS);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error || new Error('Gagal menghapus PAP.'));
    });
  },
};

export const letterRepo = {
  async listAll(): Promise<LetterRecord[]> {
    try {
      const db = await openDatabase();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_LETTERS, 'readonly');
        const store = tx.objectStore(STORE_LETTERS);
        const req = store.getAll();
        req.onsuccess = () => {
          const items = (req.result as LetterRecord[]) || [];
          items.sort((a, b) => b.createdAt - a.createdAt);
          resolve(items);
        };
        req.onerror = () => reject(req.error);
      });
    } catch {
      try {
        const raw = localStorage.getItem(LS_LETTERS_FALLBACK_KEY);
        const parsed = raw ? (JSON.parse(raw) as LetterRecord[]) : [];
        return parsed.sort((a, b) => b.createdAt - a.createdAt);
      } catch {
        return [];
      }
    }
  },

  async save(input: { id?: string | null; title: string; content: string }): Promise<LetterRecord> {
    const now = Date.now();
    const existingList = await this.listAll();
    const existing = input.id ? existingList.find((l) => l.id === input.id) : undefined;

    const record: LetterRecord = existing
      ? {
          ...existing,
          title: input.title.trim() || 'Surat Tanpa Judul',
          content: input.content.trim(),
          updatedAt: now,
        }
      : {
          id: generateId('letter'),
          dateKey: getLocalDateKey(new Date(now)),
          title: input.title.trim() || 'Surat Untukmu',
          content: input.content.trim(),
          createdAt: now,
          updatedAt: now,
        };

    try {
      const db = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_LETTERS, 'readwrite');
        const store = tx.objectStore(STORE_LETTERS);
        const req = store.put(record);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch {
      const next = [record, ...existingList.filter((l) => l.id !== record.id)];
      localStorage.setItem(LS_LETTERS_FALLBACK_KEY, JSON.stringify(next));
    }

    return record;
  },

  async remove(id: string): Promise<void> {
    try {
      const db = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_LETTERS, 'readwrite');
        const store = tx.objectStore(STORE_LETTERS);
        const req = store.delete(id);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch {
      const existingList = await this.listAll();
      const next = existingList.filter((l) => l.id !== id);
      localStorage.setItem(LS_LETTERS_FALLBACK_KEY, JSON.stringify(next));
    }
  },

  loadDraft(): LetterDraft | null {
    try {
      const raw = localStorage.getItem(LS_DRAFT_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as LetterDraft;
    } catch {
      return null;
    }
  },

  saveDraft(draft: LetterDraft): void {
    try {
      localStorage.setItem(LS_DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // ignore storage quota errors on draft
    }
  },

  clearDraft(): void {
    try {
      localStorage.removeItem(LS_DRAFT_KEY);
    } catch {
      // ignore
    }
  },
};

export const gameScoreRepo = {
  listAll(): GameScoreRecord[] {
    try {
      const raw = localStorage.getItem(LS_SCORES_KEY);
      const parsed = raw ? (JSON.parse(raw) as GameScoreRecord[]) : [];
      return parsed.sort((a, b) => b.playedAt - a.playedAt);
    } catch {
      return [];
    }
  },

  save(input: { gameId: GameId; score: number; maxScore: number; label: string }): GameScoreRecord {
    const record: GameScoreRecord = {
      id: generateId('score'),
      ...input,
      playedAt: Date.now(),
    };
    try {
      const current = this.listAll();
      const next = [record, ...current].slice(0, 40);
      localStorage.setItem(LS_SCORES_KEY, JSON.stringify(next));
    } catch {
      // ignore quota error
    }
    return record;
  },

  getBestScore(gameId: GameId): GameScoreRecord | null {
    const scores = this.listAll().filter((s) => s.gameId === gameId);
    if (scores.length === 0) return null;
    return scores.reduce((best, cur) => (cur.score > best.score ? cur : best), scores[0]);
  },
};
