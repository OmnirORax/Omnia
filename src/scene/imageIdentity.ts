export const IMAGE_ID = /^sha256:[a-f0-9]{64}$/;
export async function imageIdentity(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return 'sha256:' + Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}
