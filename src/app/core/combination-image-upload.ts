/** Shared normalization: publish small individual images, rather than original camera files. */
export async function prepareCombinationImage(file: File): Promise<File> {
  if (
    !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
    file.size > 10 * 1024 * 1024
  ) {
    throw new Error('Elige una imagen PNG, JPEG o WEBP de hasta 10 MB.');
  }
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 32_000_000)
      throw new Error('La imagen es demasiado grande. Usa una versión de menor resolución.');
    const factor = Math.min(1, 600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * factor));
    canvas.height = Math.max(1, Math.round(bitmap.height * factor));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No fue posible preparar esta imagen en tu navegador.');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', 0.84),
    );
    if (!blob || blob.size > 2 * 1024 * 1024)
      throw new Error('No pudimos reducir la imagen a 2 MB. Usa otra de menor tamaño.');
    return new File([blob], `individual.${blob.type === 'image/webp' ? 'webp' : 'png'}`, {
      type: blob.type,
    });
  } finally {
    bitmap.close();
  }
}
