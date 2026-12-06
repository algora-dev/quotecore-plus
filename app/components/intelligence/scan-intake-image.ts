/** Normalize a JPEG to PNG for the existing private PNG-only storage contract.
 * Original PNGs are retained byte for byte; a JPEG's normalized PNG is the calibrated source. */
export async function scanIntakeImage(file: File): Promise<File> {
  if (!file.size || file.size > 12 * 1024 * 1024) throw Error('Choose an image up to 12 MB');
  const sig = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => sig[i] === b))
    return file.type === 'image/png' ? file : new File([file], file.name, { type: 'image/png' });
  if (sig[0] !== 255 || sig[1] !== 216 || sig[2] !== 255)
    throw Error('Choose a PNG or JPEG drawing');
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width < 200 || bitmap.height < 200 || bitmap.width * bitmap.height > 16000000)
      throw Error('Image dimensions outside supported range');
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error('Image conversion unavailable');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(Error('Image conversion failed'))),
        'image/png',
      ),
    );
    if (blob.size > 12 * 1024 * 1024)
      throw Error('Normalized PNG exceeds 12 MB. Use a smaller source image.');
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + ' (normalized).png', {
      type: 'image/png',
    });
  } finally {
    bitmap.close();
  }
}
