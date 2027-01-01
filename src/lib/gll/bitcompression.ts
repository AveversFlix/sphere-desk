// AFMG / EASE BitCompression, ported from the public gll-tools description.
// Groups of 8 samples, 4-bit depth header, sign-extended, then integrated deltas.

const byteBitMasks = [1, 2, 4, 8, 16, 32, 64, 128];

const signExtendMasks = [
  0, -32768, -16384, -8192, -4096, -2048, -1024, -512, -256, -128, -64, -32, -16,
  -8, -4, -2, -1,
];

export function readBitsFromBytes(data: Uint8Array, bitPos: number, nBits: number): number {
  let result = 0;
  for (let i = 0; i < nBits; i++) {
    const byteOffset = (bitPos + i) >> 3;
    const bitOffset = (bitPos + i) & 7;
    if (byteOffset < data.length && (data[byteOffset] & byteBitMasks[bitOffset]) !== 0) {
      result |= 1 << i;
    }
  }
  return result;
}

export function signExtend(value: number, bitDepth: number): number {
  if (bitDepth >= 16) return value << 16 >> 16;
  const signBit = 1 << (bitDepth - 1);
  if ((value & signBit) !== 0) return (value | signExtendMasks[16 - bitDepth]) << 16 >> 16;
  return value & ~signExtendMasks[16 - bitDepth];
}

function integrate(data: Int16Array): Int16Array {
  const result = new Int16Array(data.length);
  if (data.length === 0) return result;
  result[0] = data[0];
  for (let i = 1; i < data.length; i++) {
    let sum = data[i] + result[i - 1];
    if (sum > 32767) sum -= 65536;
    else if (sum < -32768) sum += 65536;
    result[i] = sum;
  }
  return result;
}

export function decompressBitArray(
  compressed: Uint8Array,
  nDataSamples: number,
  differentiated: boolean,
  fixedStepSize = 8,
): Int16Array {
  const data = new Int16Array(nDataSamples);
  let bitPos = 0;
  for (let i = 0; i < nDataSamples; i += fixedStepSize) {
    const groupSize = Math.min(fixedStepSize, nDataSamples - i);
    const header = readBitsFromBytes(compressed, bitPos, 4);
    bitPos += 4;
    const bitDepth = header + 1;
    for (let j = 0; j < groupSize; j++) {
      const raw = readBitsFromBytes(compressed, bitPos, bitDepth);
      bitPos += bitDepth;
      data[i + j] = signExtend(raw, bitDepth);
    }
  }
  return differentiated ? integrate(data) : data;
}
