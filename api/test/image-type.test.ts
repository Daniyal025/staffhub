import { detectImageType } from '../src/lib/image-type';
import { jpegBuffer, pngBuffer, webpBuffer } from './helpers/files';

describe('detectImageType', () => {
  it('recognises png, jpeg and webp by their bytes', () => {
    expect(detectImageType(pngBuffer)).toBe('png');
    expect(detectImageType(jpegBuffer)).toBe('jpeg');
    expect(detectImageType(webpBuffer)).toBe('webp');
  });

  it('rejects other content, near misses and short buffers', () => {
    const wave = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE')]);
    expect(detectImageType(Buffer.from('MZ\x90\x00 not an image'))).toBeNull();
    expect(detectImageType(Buffer.from('GIF89a......'))).toBeNull();
    expect(detectImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(detectImageType(pngBuffer.subarray(0, 7))).toBeNull();
    expect(detectImageType(Buffer.from([0xff, 0xd8]))).toBeNull();
    expect(detectImageType(wave)).toBeNull();
    expect(detectImageType(Buffer.from('RIFF'))).toBeNull();
    expect(detectImageType(Buffer.alloc(0))).toBeNull();
  });
});
