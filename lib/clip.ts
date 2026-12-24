export const MAX_CLIP_BYTES = 4 * 1024 * 1024;

export interface ClipKind {
  mime: 'video/mp4' | 'video/webm';
  extension: 'mp4' | 'webm';
}

/** Reads the first bytes of a file, like detectImage. */
export function detectClip(bytes: Buffer): ClipKind | null {
  if (bytes.subarray(4, 8).toString('latin1') === 'ftyp') return { mime: 'video/mp4', extension: 'mp4' };
  if (bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return { mime: 'video/webm', extension: 'webm' };
  return null;
}
