import { describe, expect, it } from 'vitest';
import { parsePmtilesHeader } from '../src/map/regionPackManager';

function makeHeader(): Uint8Array {
  const bytes = new Uint8Array(127);
  bytes.set(new TextEncoder().encode('PMTiles'), 0);
  bytes[7] = 3;
  bytes[99] = 1; // MVT
  bytes[100] = 8;
  bytes[101] = 14;
  const view = new DataView(bytes.buffer);
  view.setInt32(102, 1_061_000_000, true);
  view.setInt32(106, 107_000_000, true);
  view.setInt32(110, 1_069_000_000, true);
  view.setInt32(114, 112_000_000, true);
  return bytes;
}

describe('PMTiles v3 header validation', () => {
  it('reads tile type, zoom and authoritative extent from the binary header', () => {
    expect(parsePmtilesHeader(makeHeader())).toEqual({
      tileType: 1,
      minZoom: 8,
      maxZoom: 14,
      bbox: [106.1, 10.7, 106.9, 11.2]
    });
  });

  it('rejects invalid or unsupported tile types', () => {
    const bytes = makeHeader();
    bytes[99] = 0;
    expect(() => parsePmtilesHeader(bytes)).toThrow(/tile type/i);
  });

  it('rejects malformed geographic bounds', () => {
    const bytes = makeHeader();
    new DataView(bytes.buffer).setInt32(110, 1_050_000_000, true);
    expect(() => parsePmtilesHeader(bytes)).toThrow(/phạm vi địa lý/i);
  });
});
