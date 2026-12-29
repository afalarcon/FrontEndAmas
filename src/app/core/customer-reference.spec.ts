import { prepareReference } from './customer-reference';

describe('Customer reference', () => {
  it('rejects oversized, renamed and unsupported files before decoding', async () => {
    const decode = spyOn(window, 'createImageBitmap');
    for (const file of [
      new File([new Uint8Array(5242881)], 'large.jpg', { type: 'image/jpeg' }),
      new File([new Uint8Array(64)], 'fake.png', { type: 'image/png' }),
      new File([new Uint8Array(64)], 'test.svg', { type: 'image/png' }),
    ]) await expectAsync(prepareReference(file)).toBeRejected();
    expect(decode).not.toHaveBeenCalled();
  });

  it('normalizes a genuine image', async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve));
    const result = await prepareReference(new File([blob!], 'test.PNG', { type: 'image/png' }));
    const bitmap = await createImageBitmap(result);
    expect(bitmap.width).toBe(600);
    bitmap.close();
  });
});
