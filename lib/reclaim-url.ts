/** True only for https links to Reclaim itself, so /verify cannot send people elsewhere. */
export function isReclaimUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'share.reclaimprotocol.org' && !url.username;
  } catch {
    return false;
  }
}
