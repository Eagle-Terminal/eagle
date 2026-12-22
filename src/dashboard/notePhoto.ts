export const MAX_IMAGE_URL_LENGTH = 120_000;
export const imageSource = /^data:image\/(?:jpeg|png|webp);base64,[\da-z+/]+={0,2}$/i;
export async function preparePhoto(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas unavailable');
    let scale = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height));
    for (let attempt = 0; attempt < 4; attempt++) {
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const source = canvas.toDataURL('image/webp', .75);
      if (source.length <= MAX_IMAGE_URL_LENGTH && imageSource.test(source)) return source;
      scale *= .7;
    }
    throw new Error('Foto excede o limite');
  } finally {
    bitmap.close();
  }
}
