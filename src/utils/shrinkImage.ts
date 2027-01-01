const MAX_SIDE = 1920;

/**
 * Zmniejsza zdjęcie przed wysłaniem. Ponowny zapis usuwa też metadane,
 * w tym lokalizację GPS. GIF zostaje bez zmian, bo straciłby animację,
 * a format nieobsługiwany przez przeglądarkę (np. HEIC) wysyłamy w oryginale.
 */
export async function shrinkImage(file: File): Promise<File> {
  if (file.type === 'image/gif') return file;
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) return file;
    // JPEG nie ma przezroczystości, bez tła byłaby czarna.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve =>
      canvas.toBlob(resolve, 'image/jpeg', 0.85)
    );
    if (!blob) return file;
    // Małej grafiki nie warto zamieniać na większy plik.
    if (file.type !== 'image/jpeg' && scale === 1 && blob.size >= file.size)
      return file;
    return new File([blob], file.name.replace(/\.[^.]*$/, '') + '.jpg', {
      type: 'image/jpeg',
    });
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}
