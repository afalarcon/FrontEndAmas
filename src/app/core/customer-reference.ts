import { prepareCombinationImage } from './combination-image-upload';

// Reject oversized dimensions before allocating a decoded bitmap.
function pixels(data: DataView, png: boolean): number {
  if (png) {
    if (data.getUint32(0) !== 0x89504e47 || data.getUint32(4) !== 0x0d0a1a0a ||
        data.getUint32(12) !== 0x49484452) return 0;
    return data.getUint32(16) * data.getUint32(20);
  }
  if (data.getUint16(0) !== 0xffd8) return 0;
  let offset = 2;
  while (offset + 9 <= data.byteLength && data.getUint8(offset) === 0xff) {
    const marker = data.getUint8(offset + 1);
    const length = data.getUint16(offset + 2);
    if (length < 2 || marker === 0xda || marker === 0xd9) break;
    if ([0xc0, 0xc1, 0xc2].includes(marker))
      return data.getUint16(offset + 5) * data.getUint16(offset + 7);
    offset += 2 + length;
  }
  return 0;
}

export async function prepareReference(file: File): Promise<File> {
  const png = file.type === 'image/png' && /\.png$/i.test(file.name);
  const jpeg = file.type === 'image/jpeg' && /\.jpe?g$/i.test(file.name);
  if ((!png && !jpeg) || file.size < 24 || file.size > 5 * 1024 * 1024)
    throw new Error('Selecciona un archivo JPG, JPEG o PNG de hasta 5 MB.');
  const area = pixels(new DataView(await file.arrayBuffer()), png);
  if (!area || area > 16_000_000)
    throw new Error('Revisa el formato de la imagen y usa una resolución de hasta 16 megapíxeles.');
  return prepareCombinationImage(file).catch(() => {
    throw new Error('No pudimos procesar esta imagen. Prueba con otra.');
  });
}
