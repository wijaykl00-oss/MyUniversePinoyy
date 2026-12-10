/**
 * Cross-platform photo download helper (Desktop, Android Chrome, iOS Safari).
 * Preserves original image quality without modifying or re-encoding the source photo.
 */

export interface DownloadPhotoOptions {
  src?: string;
  blob?: Blob;
  filename: string;
}

function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_');
}

export async function downloadPhotoAsset(options: DownloadPhotoOptions): Promise<{
  ok: boolean;
  fallbackOpened?: boolean;
  message?: string;
}> {
  const filename = sanitizeFilename(options.filename);

  try {
    let targetBlob = options.blob;
    if (!targetBlob && options.src) {
      const response = await fetch(options.src);
      if (!response.ok) throw new Error('Gagal mengambil file foto.');
      targetBlob = await response.blob();
    }

    if (!targetBlob) {
      throw new Error('Sumber foto tidak ditemukan.');
    }

    const isIOS =
      typeof navigator !== 'undefined' &&
      (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

    // On iOS Safari, Web Share API with files gives the cleanest native "Save Image" sheet
    if (isIOS && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        const file = new File([targetBlob], filename, { type: targetBlob.type || 'image/jpeg' });
        if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: filename });
          return { ok: true };
        }
      } catch (err) {
        // User canceled share sheet -> treat cleanly without error
        if (err instanceof DOMException && err.name === 'AbortError') {
          return { ok: true };
        }
      }
    }

    const objectUrl = URL.createObjectURL(targetBlob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);

    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 15000);
    return { ok: true };
  } catch {
    // Graceful fallback: open image in a new tab so user can long-press / save manually
    if (options.src) {
      window.open(options.src, '_blank', 'noopener,noreferrer');
      return {
        ok: true,
        fallbackOpened: true,
        message: 'Foto dibuka di tab baru. Tekan lama pada gambar untuk menyimpannya.',
      };
    }
    return { ok: false, message: 'Gagal mengunduh foto. Coba lagi ya.' };
  }
}
