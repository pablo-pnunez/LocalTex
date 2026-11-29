/** btoa/atob operan sobre "strings binarios" (un char = un byte); estos helpers
 * hacen la conversión correcta desde/hacia Uint8Array, necesaria para las
 * posiciones relativas de Yjs (binarias) que se guardan como texto en la API. */
export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
