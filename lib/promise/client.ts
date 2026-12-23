import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import type { Hex } from 'viem';
import { loadOwnerToken } from '@/lib/owner-storage';
import type { PromiseView } from './types';

/** Calls our API. Throws an Error whose message can be shown to the user. */
export async function api<T = object>(path: string, options: RequestInit & { ownerOf?: string } = {}): Promise<T> {
  const { ownerOf, ...init } = options;
  const headers = new Headers(init.headers);
  const token = ownerOf ? loadOwnerToken(ownerOf) : null;
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string') headers.set('Content-Type', 'application/json');

  const response = await fetch(path, { ...init, headers, cache: 'no-store' }).catch(() => {
    throw new Error('Could not reach the server. Check your connection.');
  });
  const body = await response.json().catch(() => null);
  if (!body?.success) throw new Error(body?.error ?? 'Something went wrong. Please try again.');
  return body as T;
}

export async function fetchPromise(id: string): Promise<PromiseView> {
  return (await api<{ promise: PromiseView }>(`/api/promises/${id}`, { ownerOf: id })).promise;
}

// A judge's voting key is made in the browser and never sent to the server.

const judgeKey = (id: string): string => `stakeit:judge:${id}`;

export function loadJudgeKey(id: string): Hex | null {
  try {
    const value = window.localStorage.getItem(judgeKey(id));
    return value && /^0x[0-9a-f]{64}$/i.test(value) ? (value as Hex) : null;
  } catch {
    return null;
  }
}

/** Returns false if the browser refuses to keep it, for example in some private windows. */
export function saveJudgeKey(id: string, key: Hex): boolean {
  try {
    window.localStorage.setItem(judgeKey(id), key);
    return true;
  } catch {
    return false;
  }
}

export const newJudgeKey = generatePrivateKey;
export const judgeAccount = privateKeyToAccount;

/** The part after # stays in the browser: it is not sent to the server. */
export function privateVotingLink(id: string, key: Hex): string {
  return `${window.location.origin}/p/${id}#judge=${key}`;
}

/**
 * Opening a private voting link moves the key into this browser and out of the
 * address bar. If the browser keeps no data, the key works until the page is closed.
 */
export function importJudgeKeyFromLink(id: string): Hex | null {
  const match = window.location.hash.match(/^#judge=(0x[0-9a-f]{64})$/i);
  if (!match) return null;
  if (saveJudgeKey(id, match[1] as Hex)) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  return match[1] as Hex;
}

/** Shrinks a photo and drops its hidden data, such as where it was taken. */
export async function cleanPhoto(file: File): Promise<Blob> {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error('This photo cannot be read. Try a JPEG or PNG.');
  });
  const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  if (!blob) throw new Error('This photo cannot be read. Try a JPEG or PNG.');
  return blob;
}
