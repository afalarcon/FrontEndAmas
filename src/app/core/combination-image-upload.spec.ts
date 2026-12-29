import { prepareCombinationImage } from './combination-image-upload';

describe('Individual image preparation', () => {
  it('reduces a large source while preserving transparency and leaving the original file unchanged', async () => {
    const source = document.createElement('canvas');
    source.width = 1800;
    source.height = 1200;
    const context = source.getContext('2d')!;
    context.fillStyle = 'red';
    context.fillRect(300, 300, 600, 600);
    const original = await new Promise<Blob | null>((resolve) =>
      source.toBlob(resolve, 'image/png'),
    );
    const file = new File([original!], 'original.png', { type: 'image/png' });
    const before = await file.arrayBuffer();
    const prepared = await prepareCombinationImage(file);
    const bitmap = await createImageBitmap(prepared);
    expect(bitmap.width).toBe(600);
    expect(bitmap.height).toBe(400);
    expect(prepared.size).toBeLessThan(2 * 1024 * 1024);
    const output = document.createElement('canvas');
    output.width = 600;
    output.height = 400;
    const ctx = output.getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    expect(ctx.getImageData(0, 0, 1, 1).data[3]).toBe(0);
    bitmap.close();
    expect(await file.arrayBuffer()).toEqual(before);
  });
  it('rejects SVG content before trying to process it', async () => {
    await expectAsync(
      prepareCombinationImage(new File(['<svg/>'], 'image.svg', { type: 'image/svg+xml' })),
    ).toBeRejectedWithError(/PNG, JPEG o WEBP/);
  });
});
