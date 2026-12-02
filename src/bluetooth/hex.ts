export function dataViewToHex(view: DataView): string {
  const parts: string[] = [];
  for (let i = 0; i < view.byteLength; i++) {
    parts.push(view.getUint8(i).toString(16).padStart(2, "0").toUpperCase());
  }
  return parts.join(" ");
}

export function bytesToDecimal(bytes: Uint8Array): number[] {
  return Array.from(bytes);
}

/** Parses "01 02 0A FF" (also "0x" prefixes, commas, or no separators). Throws on invalid input. */
export function hexToBytes(input: string): Uint8Array {
  const cleaned = input
    .replace(/0x/gi, "")
    .replace(/[\s,:-]+/g, "");
  if (cleaned.length === 0) {
    throw new Error("Hex payload is empty.");
  }
  if (!/^[0-9a-fA-F]+$/.test(cleaned)) {
    throw new Error("Hex payload contains non-hex characters.");
  }
  if (cleaned.length % 2 !== 0) {
    throw new Error("Hex payload has an odd number of digits.");
  }
  const bytes = new Uint8Array(cleaned.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export function isValidHex(input: string): boolean {
  try {
    hexToBytes(input);
    return true;
  } catch {
    return false;
  }
}
