import CryptoJS from 'crypto-js';

import { requireSecret } from './secret';

export function encrypt(text: string): string {
  return CryptoJS.AES.encrypt(text, requireSecret()).toString();
}

export function decrypt(ciphertext: string): string {
  const bytes = CryptoJS.AES.decrypt(ciphertext, requireSecret());
  return bytes.toString(CryptoJS.enc.Utf8);
}
