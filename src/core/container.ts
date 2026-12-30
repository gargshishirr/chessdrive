import type { DecodedGames } from './codec.ts';

export interface Content {
  kind: 'text' | 'file';
  /** File name and media type. Both are empty for text. */
  name: string;
  type: string;
  bytes: Uint8Array<ArrayBuffer>;
}

/** An error whose message is written for the person using the app. */
export class Problem extends Error {}

const FOREIGN = 'These games have no stored data in them. Choose a chess file that was made with Encode.';
const MISSING = 'Some games are missing, so the data is incomplete. Use the whole chess file.';
const CHANGED = 'The games have been changed, so the original data can’t be rebuilt.';

/**
 * Data is cut into chunks and each chunk starts a new game. That lets every
 * CPU core work on its own chunk.
 */
export const CHUNK = 1 << 16;
/** Room for the last game of a chunk to run past its end. */
const SPILL = 1 << 14;
const SAMPLE = 1 << 15;

/**
 * The first three bytes say what is inside. As moves, they are a real opening:
 * all start 1. e4 e5 2. Nf3 Nc6, then the third move tells the kinds apart.
 */
const SIGNATURE_BYTES = 3;
const SIGNATURES = [
  { kind: 'text', packed: false, bits: 0b1001_1000_11110_10010_11000_0 }, // 3. Bb5, Ruy Lopez
  { kind: 'file', packed: false, bits: 0b1001_1000_11110_10010_10111_0 }, // 3. Bc4, Italian Game
  { kind: 'text', packed: true, bits: 0b1001_1000_11110_10010_01100_0 }, // 3. d4, Scotch Game
  { kind: 'file', packed: true, bits: 0b1001_1000_11110_10010_10010_0 }, // 3. Nc3, Three Knights
] as const;

/** Content laid out as a header followed by its data, ready to be turned into games. */
export class Payload {
  readonly length: number;
  readonly chunks: number;
  private readonly header: Uint8Array;
  private readonly data: Uint8Array;

  constructor(header: Uint8Array, data: Uint8Array) {
    this.header = header;
    this.data = data;
    this.length = header.length + data.length;
    this.chunks = Math.ceil(this.length / CHUNK);
  }

  chunk(index: number): Uint8Array<ArrayBuffer> {
    const start = index * CHUNK;
    const bytes = new Uint8Array(Math.min(CHUNK, this.length - start));
    const fromHeader = this.header.subarray(start, start + CHUNK);
    const dataStart = start + fromHeader.length - this.header.length;
    bytes.set(fromHeader);
    bytes.set(this.data.subarray(dataStart, dataStart + bytes.length - fromHeader.length), fromHeader.length);
    scramble(bytes, index);
    if (index === 0) bytes.set(this.header.subarray(0, SIGNATURE_BYTES));
    return bytes;
  }
}

export async function pack(content: Content): Promise<Payload> {
  const { kind, bytes } = content;
  const smaller = await compress(bytes);
  const packed = smaller !== null;
  const data = smaller ?? bytes;

  const { bits } = SIGNATURES.find((s) => s.kind === kind && s.packed === packed)!;
  const header = [bits >> 16, (bits >> 8) & 255, bits & 255];
  pushNumber(header, data.length);
  if (packed) pushNumber(header, bytes.length);
  if (kind === 'file') {
    for (const label of [content.name, content.type]) {
      const encoded = new TextEncoder().encode(label);
      pushNumber(header, encoded.length);
      header.push(...encoded);
    }
  }
  const sum = checksum(bytes);
  header.push(sum & 255, (sum >> 8) & 255, (sum >> 16) & 255, sum >>> 24);
  return new Payload(Uint8Array.from(header), data);
}

/** Puts content back together from decoded games, which must arrive in order. */
export class Unpacker {
  private readonly limit: number;
  private readonly chunk = new Uint8Array(CHUNK + SPILL);
  private bits = 0;
  private index = 0;
  private header: Header | null = null;
  private data = new Uint8Array(0);
  private filled = 0;

  /** `limit` is the size of the chess file: what it stores can never be bigger. */
  constructor(limit: number) {
    this.limit = limit;
  }

  add({ bits, lengths }: Pick<DecodedGames, 'bits' | 'lengths'>): void {
    let at = 0;
    for (const length of lengths) {
      if (this.header && this.filled === this.data.length) return;
      this.append(bits, at, length);
      at += (length + 7) >> 3;
      if (this.index === 0 && this.bits >= SIGNATURE_BYTES * 8) this.signature();
      if (this.bits >= this.wanted() * 8) this.closeChunk();
    }
  }

  async finish(): Promise<Content> {
    if (this.bits > 0) this.closeChunk();
    if (!this.header) throw new Problem(FOREIGN);
    const { kind, name, type, size, packed, sum } = this.header;
    if (this.filled < this.data.length) throw new Problem(MISSING);
    const bytes = packed ? await decompress(this.data, size) : this.data;
    if (checksum(bytes) !== sum) throw new Problem(CHANGED);
    return { kind, name, type, bytes };
  }

  private wanted(): number {
    return this.header ? Math.min(CHUNK, this.data.length - this.filled) : CHUNK;
  }

  private append(source: Uint8Array, start: number, length: number): void {
    const { chunk } = this;
    const shift = this.bits & 7;
    let at = this.bits >> 3;
    for (let i = 0; i < (length + 7) >> 3; i++) {
      const byte = source[start + i];
      chunk[at++] |= byte >> shift;
      chunk[at] |= byte << (8 - shift);
    }
    this.bits += length;
  }

  private signature(): (typeof SIGNATURES)[number] {
    const [a, b, c] = this.chunk;
    const found = SIGNATURES.find((s) => s.bits === ((a << 16) | (b << 8) | c));
    if (!found) throw new Problem(FOREIGN);
    return found;
  }

  private closeChunk(): void {
    let bytes = this.chunk.subarray(0, Math.min(this.wanted(), this.bits >> 3));
    if (this.index === 0) {
      const { kind, packed } = this.signature();
      scramble(bytes, 0);
      this.header = readHeader(bytes, kind, packed);
      const { stored, length } = this.header;
      if (stored > this.limit) throw new Problem(MISSING);
      this.data = new Uint8Array(stored);
      bytes = bytes.subarray(length, length + stored);
    } else {
      scramble(bytes, this.index);
    }
    this.data.set(bytes, this.filled);
    this.filled += bytes.length;
    this.chunk.fill(0);
    this.bits = 0;
    this.index++;
  }
}

interface Header {
  kind: Content['kind'];
  packed: boolean;
  name: string;
  type: string;
  /** Size of the data as stored, and of the original. */
  stored: number;
  size: number;
  sum: number;
  /** Size of the header itself. */
  length: number;
}

function readHeader(bytes: Uint8Array, kind: Content['kind'], packed: boolean): Header {
  let at = SIGNATURE_BYTES;
  const byte = () => {
    if (at >= bytes.length) throw new Problem(MISSING);
    return bytes[at++];
  };
  const number = () => {
    let value = 0;
    for (let scale = 1; ; scale *= 128) {
      const next = byte();
      value += (next & 127) * scale;
      if (next < 128) return value;
      if (scale > 2 ** 40) throw new Problem(CHANGED);
    }
  };
  const label = () => {
    const length = number();
    if (at + length > bytes.length) throw new Problem(MISSING);
    at += length;
    return new TextDecoder().decode(bytes.slice(at - length, at));
  };

  const stored = number();
  const size = packed ? number() : stored;
  const name = kind === 'file' ? label() : '';
  const type = kind === 'file' ? label() : '';
  const sum = (byte() | (byte() << 8) | (byte() << 16) | (byte() << 24)) >>> 0;
  return { kind, packed, name, type, stored, size, sum, length: at };
}

/** Numbers take 7 bits per byte; the top bit means more bytes follow. */
function pushNumber(out: number[], value: number): void {
  for (; value >= 128; value = Math.floor(value / 128)) out.push((value % 128) | 128);
  out.push(value);
}

/**
 * Mixes bytes with a fixed noise pattern; doing it twice undoes it. Repetitive
 * data would otherwise shuffle the same piece back and forth. This is not
 * encryption: anyone can undo it.
 */
function scramble(bytes: Uint8Array, chunk: number): void {
  let noise = Math.imul(chunk + 1, 0x9e3779b1);
  for (let i = 0; i < bytes.length; i++) {
    if ((i & 3) === 0) {
      noise ^= noise << 13;
      noise ^= noise >>> 17;
      noise ^= noise << 5;
    }
    bytes[i] ^= noise >>> ((i & 3) * 8);
  }
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let bit = 0; bit < 8; bit++) i = i & 1 ? (i >>> 1) ^ 0xedb88320 : i >>> 1;
  return i;
});

/** CRC-32, to prove that decoded data matches the original. */
export function checksum(bytes: Uint8Array): number {
  let crc = -1;
  for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 255];
  return ~crc >>> 0;
}

/** Returns a smaller version, or null when it is not worth it, as with most photos and videos. */
async function compress(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array | null> {
  if (bytes.length > SAMPLE * 4) {
    const middle = bytes.length >> 1;
    const sample = new Uint8Array(SAMPLE * 3);
    sample.set(bytes.subarray(0, SAMPLE));
    sample.set(bytes.subarray(middle, middle + SAMPLE), SAMPLE);
    sample.set(bytes.subarray(-SAMPLE), SAMPLE * 2);
    if ((await deflate(sample)).length > sample.length * 0.9) return null;
  }
  const smaller = await deflate(bytes);
  return smaller.length + 4 < bytes.length ? smaller : null;
}

async function deflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** `size` comes from the file, so never let the data grow beyond it. */
async function decompress(bytes: Uint8Array<ArrayBuffer>, size: number): Promise<Uint8Array<ArrayBuffer>> {
  // Deflate can shrink data by at most about 1032 times.
  if (size > bytes.length * 1032 + 1024) throw new Problem(CHANGED);
  const out = new Uint8Array(size);
  let filled = 0;
  try {
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      out.set(next.value, filled);
      filled += next.value.length;
    }
  } catch {
    throw new Problem(CHANGED);
  }
  return out;
}
