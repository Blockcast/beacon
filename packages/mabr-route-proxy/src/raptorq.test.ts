import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';
import { createRouteMabrSession, type RouteGateway } from './route.ts';

interface SymbolPacket {
  tsi: bigint;
  toi: bigint;
  sbn: number;
  esi: number;
  symbol: Uint8Array;
  transferLength: number;
  symbolSize: number;
  maxSbLen: number;
  maxNumEs: number;
  numSrcBlks: number;
  numSubBlks: number;
  symAlignParam: number;
  contentType: string;
  contentLocation: string;
  blockCrc?: number | null;
}

const recoveredBytes = Uint8Array.of(1, 2, 3, 4);

function routeFixture(exportsBlockCrc = false) {
  const memory = new WebAssembly.Memory({ initial: 1 });
  const queue: SymbolPacket[] = [];
  let index = 0;
  const encoder = new TextEncoder();
  const put = (offset: number, value: string | Uint8Array): number => {
    const bytes = typeof value === 'string' ? encoder.encode(value) : value;
    new Uint8Array(memory.buffer, offset, bytes.length).set(bytes);
    return offset;
  };
  const current = () => queue[index];
  const exports = {
    memory,
    route_get_buffer: () => 1024,
    route_get_buffer_size: () => 512,
    route_process_udp: () => {},
    route_get_completed_count: () => 0,
    route_pop_completed_advance: () => {},
    route_pop_raptorq_count: () => queue.length - index,
    route_get_raptorq_count: () => queue.length - index,
    route_pop_raptorq_tsi: () => current()?.tsi ?? 0n,
    route_pop_raptorq_toi: () => current()?.toi ?? 0n,
    route_pop_raptorq_sbn: () => current()?.sbn ?? 0,
    route_pop_raptorq_esi: () => current()?.esi ?? 0,
    route_pop_raptorq_symbol: () => put(2048, current()?.symbol ?? new Uint8Array()),
    route_pop_raptorq_symbol_len: () => current()?.symbol.length ?? 0,
    route_pop_raptorq_transfer_len: () => current()?.transferLength ?? 0,
    route_pop_raptorq_symbol_size: () => current()?.symbolSize ?? 0,
    route_pop_raptorq_max_sb_len: () => current()?.maxSbLen ?? 0,
    route_pop_raptorq_max_num_es: () => current()?.maxNumEs ?? 0,
    route_pop_raptorq_num_src_blks: () => current()?.numSrcBlks ?? 0,
    route_pop_raptorq_num_sub_blks: () => current()?.numSubBlks ?? 0,
    route_pop_raptorq_sym_align_param: () => current()?.symAlignParam ?? 0,
    route_pop_raptorq_codepoint: () => 8,
    ...(exportsBlockCrc && {
      route_pop_raptorq_has_block_crc: () => (current()?.blockCrc == null ? 0 : 1),
      // WebAssembly returns an i32, so a CRC can read as negative.
      route_pop_raptorq_block_crc: () => (current()?.blockCrc ?? 0) | 0,
    }),
    route_pop_raptorq_type: () => put(3072, current()?.contentType ?? ''),
    route_pop_raptorq_type_len: () => encoder.encode(current()?.contentType ?? '').length,
    route_pop_raptorq_location: () => put(3200, current()?.contentLocation ?? ''),
    route_pop_raptorq_location_len: () => encoder.encode(current()?.contentLocation ?? '').length,
    route_pop_raptorq_advance: () => { index += 1; },
  };
  return {
    exports,
    setPackets(packets: SymbolPacket[]) {
      queue.splice(0, queue.length, ...packets);
      index = 0;
    },
  };
}

function packet(overrides: Partial<SymbolPacket> = {}): SymbolPacket {
  return {
    tsi: 7n,
    toi: 42n,
    sbn: 0,
    esi: 0,
    symbol: Uint8Array.of(9, 9, 9, 9),
    transferLength: recoveredBytes.length,
    symbolSize: recoveredBytes.length,
    maxSbLen: 1,
    maxNumEs: 2,
    numSrcBlks: 1,
    numSubBlks: 1,
    symAlignParam: 1,
    contentType: 'video/mp4',
    contentLocation: 'live/recovered.m4s',
    ...overrides,
  };
}

function gatewayFixture() {
  let listener: ((event: CustomEvent<ArrayBuffer>) => void) | undefined;
  const gateway: RouteGateway = {
    async subscribe() {
      return {
        addEventListener(_type: 'bytes', callback: (event: CustomEvent<ArrayBuffer>) => void) { listener = callback; },
        removeEventListener() { listener = undefined; },
        async unsubscribe() {},
      };
    },
  };
  return {
    gateway,
    deliver() { listener?.({ detail: new Uint8Array([1]).buffer } as CustomEvent<ArrayBuffer>); },
  };
}

function fakeRaptorQModule() {
  let freeCount = 0;
  const decoders: Array<{ oti: Uint8Array; packets: Uint8Array[]; freed: boolean }> = [];
  const otiFor = (transferLength: bigint, symbolSize: number, sourceBlocks: number, subBlocks: number, alignment: number): Uint8Array => {
    const oti = new Uint8Array(12);
    let length = Number(transferLength);
    for (let index = 4; index >= 0; index--) {
      oti[index] = length & 0xff;
      length = Math.floor(length / 256);
    }
    oti[6] = symbolSize >>> 8;
    oti[7] = symbolSize & 0xff;
    oti[8] = sourceBlocks;
    oti[9] = subBlocks >>> 8;
    oti[10] = subBlocks & 0xff;
    oti[11] = alignment;
    return oti;
  };
  class Decoder {
    readonly oti: Uint8Array;
    readonly packets: Uint8Array[] = [];
    readonly ordinal: number;
    complete = false;
    freed = false;

    constructor(oti: Uint8Array) {
      this.oti = new Uint8Array(oti);
      this.ordinal = decoders.length;
      decoders.push(this);
    }

    static with_params(transferLength: bigint, symbolSize: number, sourceBlocks: number, subBlocks: number, alignment: number): Decoder {
      return new Decoder(otiFor(transferLength, symbolSize, sourceBlocks, subBlocks, alignment));
    }

    add_packet(value: Uint8Array): boolean {
      this.packets.push(new Uint8Array(value));
      // ESI 1 stands in for a repair symbol that recovers the lost source.
      this.complete ||= value[3] === 1;
      return this.complete;
    }

    is_complete(): boolean { return this.complete; }
    get_result(): Uint8Array {
      const transferLength = (this.oti[0] * 0x100000000 + this.oti[1] * 0x1000000 + this.oti[2] * 0x10000 + this.oti[3] * 0x100 + this.oti[4]);
      return Uint8Array.from({ length: transferLength }, (_, index) => this.ordinal * 4 + index + 1);
    }
    free(): void { if (!this.freed) { this.freed = true; freeCount += 1; } }
  }
  return {
    module: { RaptorQDecoder: Decoder },
    decoders,
    get freeCount() { return freeCount; },
  };
}

test('recovers a lost ROUTE object from a repair symbol and serves it by Content-Location', async () => {
  const route = routeFixture();
  const gateway = gatewayFixture();
  const fec = fakeRaptorQModule();
  route.setPackets([
    packet({ esi: 0 }),
    packet({ esi: 0 }), // duplicate source packet is ignored
    packet({ esi: 1 }), // repair symbol recovers the missing source
  ]);
  const recovered: Uint8Array[] = [];
  const session = createRouteMabrSession({
    gateway: gateway.gateway,
    wasm: { exports: route.exports },
    group: '239.21.4.1',
    port: 5004,
    baseUrl: 'https://player.test/',
    raptorq: {
      wasm: fec.module,
      onRecovered: (object) => recovered.push(object.data),
    },
  });
  await session.start();
  gateway.deliver();
  const response = await session.fetch('https://player.test/live/recovered.m4s');
  assert.equal(response.status, 200);
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [...recoveredBytes]);
  assert.deepEqual(recovered, [recoveredBytes]);
  assert.deepEqual([...fec.decoders[0].oti], [0, 0, 0, 0, 4, 0, 0, 4, 1, 0, 1, 1]);
  assert.equal(fec.decoders[0].packets.length, 2);
  assert.equal(fec.freeCount, 1);
  await session.stop();
});

test('uses wire symbol bytes over a stale FDT symbol size', async () => {
  const route = routeFixture();
  const gateway = gatewayFixture();
  const fec = fakeRaptorQModule();
  route.setPackets([
    packet({ esi: 0, symbolSize: 1 }),
    packet({ esi: 1, symbolSize: 1 }),
  ]);
  const session = createRouteMabrSession({
    gateway: gateway.gateway,
    wasm: { exports: route.exports },
    group: '239.21.4.1',
    port: 5004,
    baseUrl: 'https://player.test/',
    raptorq: { wasm: fec.module },
  });
  await session.start();
  gateway.deliver();
  assert.deepEqual([...new Uint8Array(await (await session.fetch('https://player.test/live/recovered.m4s')).arrayBuffer())], [...recoveredBytes]);
  assert.deepEqual([...fec.decoders[0].oti], [0, 0, 0, 0, 4, 0, 0, 4, 1, 0, 1, 1]);
  await session.stop();
});

test('rejects malformed symbols and frees bounded objects on eviction and stop', async () => {
  const route = routeFixture();
  const gateway = gatewayFixture();
  const fec = fakeRaptorQModule();
  route.setPackets([packet({ symbol: new Uint8Array() })]);
  const session = createRouteMabrSession({
    gateway: gateway.gateway,
    wasm: { exports: route.exports },
    group: '239.21.4.1',
    port: 5004,
    raptorq: { wasm: fec.module, maxObjects: 1 },
  });
  await session.start();
  gateway.deliver();
  assert.equal(fec.decoders.length, 0);

  route.setPackets([packet({ toi: 1n }), packet({ toi: 2n })]);
  gateway.deliver();
  assert.equal(fec.decoders.length, 2);
  assert.equal(fec.freeCount, 1);
  await session.stop();
  assert.equal(fec.freeCount, 2);
});

test('rejects a zero RaptorQ source-block count instead of coercing it to one', async () => {
  const route = routeFixture();
  const gateway = gatewayFixture();
  const fec = fakeRaptorQModule();
  route.setPackets([packet({ numSrcBlks: 0 })]);
  const session = createRouteMabrSession({
    gateway: gateway.gateway,
    wasm: { exports: route.exports },
    group: '239.21.4.1',
    port: 5004,
    raptorq: { wasm: fec.module },
  });
  await session.start();
  gateway.deliver();
  assert.equal(fec.decoders.length, 0);
  assert.equal(session.size, 0);
  await session.stop();
});

test('rejects an out-of-range RaptorQ source block number', async () => {
  const route = routeFixture();
  const gateway = gatewayFixture();
  const fec = fakeRaptorQModule();
  route.setPackets([packet({ sbn: 0x1_0000_0000 })]);
  const session = createRouteMabrSession({
    gateway: gateway.gateway,
    wasm: { exports: route.exports },
    group: '239.21.4.1',
    port: 5004,
    raptorq: { wasm: fec.module },
  });
  await session.start();
  gateway.deliver();
  assert.equal(fec.decoders.length, 0);
  await session.stop();
});

const T = 8;
const K = 32;

// XOR parity standing in for RaptorQ: like it, the repair symbol rebuilds a lost source
// symbol only if the decoder has the encoder's K and the sender's zero padding.
class ParityDecoder {
  readonly k: number;
  readonly symbols = new Map<number, Uint8Array>();
  constructor(k: number) { this.k = k; }
  static with_params(length: bigint, symbolSize: number): ParityDecoder {
    return new ParityDecoder(Math.ceil(Number(length) / symbolSize));
  }
  add_packet(value: Uint8Array): boolean {
    this.symbols.set((value[1] << 16) | (value[2] << 8) | value[3], value.slice(4));
    return this.is_complete();
  }
  is_complete(): boolean { return this.symbols.size >= this.k; }
  get_result(): Uint8Array {
    const lost = new Uint8Array(T).fill(this.k);
    for (const symbol of this.symbols.values()) symbol.forEach((byte, i) => { lost[i] ^= byte; });
    const result = new Uint8Array(this.k * T);
    for (let esi = 0; esi < this.k; esi++) result.set(this.symbols.get(esi) ?? lost, esi * T);
    return result;
  }
  free(): void {}
}

for (const [name, length] of [['a one-block object', 2 * T + 3], ['a short last block', K * T + 2 * T + 3]] as const) {
  for (const lose of [true, false]) {
    test(`decodes ${name} as the sender encodes it, ${lose ? 'one source symbol lost' : 'no loss'}`, async () => {
      const route = routeFixture();
      const gateway = gatewayFixture();
      const data = Uint8Array.from({ length }, (_, index) => index % 251);
      const symbol = (sbn: number, esi: number, bytes: Uint8Array) => packet({
        sbn, esi, symbol: bytes, transferLength: length, symbolSize: T, maxSbLen: K, maxNumEs: K + 8,
      });
      const packets: SymbolPacket[] = [];
      for (let sbn = 0; sbn * K * T < length; sbn++) {
        const block = data.subarray(sbn * K * T, (sbn + 1) * K * T);
        // Last symbol first: it is short, and must not set the object's symbol size.
        for (let esi = Math.ceil(block.length / T) - 1; esi >= 0; esi--) {
          if (lose && block.length < K * T && esi === 1) continue;
          packets.push(symbol(sbn, esi, block.subarray(esi * T, (esi + 1) * T)));
        }
        const parity = new Uint8Array(T).fill(K);
        block.forEach((byte, i) => { parity[i % T] ^= byte; });
        packets.push(symbol(sbn, K, parity));
      }
      route.setPackets(packets);
      const recovered: Uint8Array[] = [];
      const session = createRouteMabrSession({
        gateway: gateway.gateway,
        wasm: { exports: route.exports },
        group: '239.21.4.1',
        port: 5004,
        raptorq: { wasm: { RaptorQDecoder: ParityDecoder }, onRecovered: (object) => recovered.push(object.data) },
      });
      await session.start();
      gateway.deliver();
      assert.deepEqual(recovered, [data]);
      await session.stop();
    });
  }
}

// Like RaptorQ: any repair symbol rebuilds a lost source symbol, a repeated position is ignored,
// and a repair symbol read at the wrong position rebuilds wrong bytes.
class PositionParityDecoder extends ParityDecoder {
  static built = 0;
  static open = 0;
  static with_params(length: bigint, symbolSize: number): PositionParityDecoder {
    PositionParityDecoder.built += 1;
    PositionParityDecoder.open += 1;
    return new PositionParityDecoder(Math.ceil(Number(length) / symbolSize));
  }
  add_packet(value: Uint8Array): boolean {
    const position = (value[1] << 16) | (value[2] << 8) | value[3];
    const index = Math.max(position - this.k, 0);
    const slot = position - index;
    if (!this.symbols.has(slot)) this.symbols.set(slot, value.slice(4).map((byte) => byte ^ index));
    return this.is_complete();
  }
  free(): void { PositionParityDecoder.open -= 1; }
}

function shortBlock(sourceSymbols: number) {
  const data = Uint8Array.from({ length: (sourceSymbols - 1) * T + 3 }, (_, index) => index % 251);
  const symbol = (esi: number, bytes: Uint8Array, blockCrc: number | null = null) => packet({
    esi, symbol: bytes, blockCrc, transferLength: data.length, symbolSize: T, maxSbLen: K, maxNumEs: 0,
  });
  const parity = new Uint8Array(T).fill(K);
  data.forEach((byte, i) => { parity[i % T] ^= byte; });
  return {
    data,
    symbol,
    sources: Array.from({ length: sourceSymbols }, (_, esi) => symbol(esi, data.subarray(esi * T, (esi + 1) * T))),
    repair: (first: number, index: number, blockCrc: number | null = crc32(data)) =>
      symbol(first + index, parity.map((byte) => byte ^ index), blockCrc),
  };
}

async function recover(packets: SymbolPacket[], exportsBlockCrc = true): Promise<Uint8Array[]> {
  const route = routeFixture(exportsBlockCrc);
  const gateway = gatewayFixture();
  route.setPackets(packets);
  const recovered: Uint8Array[] = [];
  const session = createRouteMabrSession({
    gateway: gateway.gateway,
    wasm: { exports: route.exports },
    group: '239.21.4.1',
    port: 5004,
    raptorq: { wasm: { RaptorQDecoder: PositionParityDecoder }, onRecovered: (object) => recovered.push(object.data) },
  });
  await session.start();
  gateway.deliver();
  await session.stop();
  assert.equal(PositionParityDecoder.open, 0, 'every decoder is freed');
  return recovered;
}

for (const count of [20, K - 1]) {
  const { data, sources, repair } = shortBlock(count);
  for (const [numbering, first] of [['MaxSbLen', K], ['its symbol count', count]] as const) {
    for (const lose of [true, false]) {
      for (const reversed of [true, false]) {
        test(`the block CRC settles repair of a ${count}-symbol block numbered from ${numbering}, ` +
            `${lose ? 'one source symbol lost' : 'no loss'}, ${reversed ? 'reversed' : 'in order'}`, async () => {
          const packets = [...sources.filter(({ esi }) => !lose || esi !== 1), repair(first, 0), repair(first, 1)];
          assert.deepEqual(await recover(reversed ? packets.reverse() : packets), [data]);
        });
      }
    }
  }
}

const short = shortBlock(20);
const [firstSource, lostSource, ...otherSources] = short.sources;
const lossy = [firstSource, ...otherSources];

test('repair numbered from MaxSbLen needs no second decoder', async () => {
  const built = PositionParityDecoder.built;
  assert.deepEqual(await recover([short.repair(K, 0), ...lossy]), [short.data]);
  assert.equal(PositionParityDecoder.built - built, 1);
});

for (const [name, exportsBlockCrc, blockCrc] of [
  ['without the CRC exports', false, null],
  ['without a CRC on the symbols', true, null],
  ['with a CRC', true, crc32(short.data)],
] as const) {
  test(`a stray repair ESI below MaxSbLen does not shift later repair, ${name}`, async () => {
    const stray = short.symbol(20, new Uint8Array(T).fill(0xee), blockCrc);
    assert.deepEqual(await recover([...lossy, stray, short.repair(K, 0, blockCrc)], exportsBlockCrc), [short.data]);
    assert.deepEqual(await recover([stray, ...lossy, short.repair(K, 0, blockCrc)], exportsBlockCrc), [short.data]);
  });
}

test('repair numbered below MaxSbLen is not used until a symbol carries the block CRC', async () => {
  const withoutCrc = [...lossy, short.repair(20, 0, null), short.repair(20, 1, null)];
  assert.deepEqual(await recover(withoutCrc), []);
  assert.deepEqual(await recover([...withoutCrc, short.repair(20, 2)]), [short.data]);
});

test('delivers nothing when neither numbering fits the block CRC, until the source symbols complete it', async () => {
  const mismatched = [...lossy, short.repair(K, 0, 0x12345678), short.repair(K, 1, 0x12345678)];
  assert.deepEqual(await recover(mismatched), []);
  assert.deepEqual(await recover([...mismatched, lostSource]), [short.data]);
});

test('builds the other decoders once, not for every later symbol', async () => {
  const built = PositionParityDecoder.built;
  await recover([...lossy, ...[0, 1, 2, 3, 4].map((i) => short.repair(K, i, 0x12345678))]);
  assert.equal(PositionParityDecoder.built - built, 3);
});

test('drops a shifted repair ESI that would wrap onto a source symbol', async () => {
  // Shifted by K - 20, this ESI is source symbol 11 modulo 2^24.
  const wrapping = short.symbol(0xffffff, new Uint8Array(T).fill(0xee), crc32(short.data));
  const packets = [wrapping, ...short.sources.filter(({ esi }) => esi !== 11), short.repair(20, 0)];
  assert.deepEqual(await recover(packets), [short.data]);
});

for (const [name, maxSbLen, symbols] of [
  ['refuses a source block too large to pad', 8193, [new Uint8Array(T)]],
  ['does not pad a truncated last symbol', 2, [new Uint8Array(T), new Uint8Array(3)]],
] as const) {
  test(name, async () => {
    const route = routeFixture();
    const gateway = gatewayFixture();
    const transferLength = symbols.length === 1 ? T : T + 6;
    route.setPackets(symbols.map((symbol, esi) => packet({ esi, symbol, transferLength, symbolSize: T, maxSbLen })));
    const recovered: Uint8Array[] = [];
    const session = createRouteMabrSession({
      gateway: gateway.gateway,
      wasm: { exports: route.exports },
      group: '239.21.4.1',
      port: 5004,
      raptorq: { wasm: { RaptorQDecoder: ParityDecoder }, onRecovered: (object) => recovered.push(object.data) },
    });
    await session.start();
    gateway.deliver();
    assert.deepEqual(recovered, []);
    await session.stop();
  });
}

test('frees the decoder when feeding the padding throws', async () => {
  let freed = 0;
  class ThrowingDecoder {
    static with_params(): ThrowingDecoder { return new ThrowingDecoder(); }
    add_packet(): boolean { throw new Error('boom'); }
    is_complete(): boolean { return false; }
    get_result(): Uint8Array { return new Uint8Array(); }
    free(): void { freed += 1; }
  }
  const route = routeFixture();
  const gateway = gatewayFixture();
  route.setPackets([packet({ symbol: new Uint8Array(T), transferLength: T, symbolSize: T, maxSbLen: 2 })]);
  const session = createRouteMabrSession({
    gateway: gateway.gateway,
    wasm: { exports: route.exports },
    group: '239.21.4.1',
    port: 5004,
    raptorq: { wasm: { RaptorQDecoder: ThrowingDecoder } },
  });
  await session.start();
  gateway.deliver();
  assert.equal(freed, 1);
  await session.stop();
});

test('accepts the widened ROUTE source block number', async () => {
  const route = routeFixture();
  const gateway = gatewayFixture();
  const fec = fakeRaptorQModule();
  route.setPackets([packet({
    sbn: 256,
    transferLength: 1028,
    symbolSize: 4,
    maxSbLen: 1,
    maxNumEs: 2,
    contentLocation: 'live/wide.m4s',
  })]);
  const session = createRouteMabrSession({
    gateway: gateway.gateway,
    wasm: { exports: route.exports },
    group: '239.21.4.1',
    port: 5004,
    raptorq: { wasm: fec.module },
  });
  await session.start();
  gateway.deliver();
  assert.equal(fec.decoders.length, 1);
  assert.deepEqual([...fec.decoders[0].packets[0]], [0, 0, 0, 0, 9, 9, 9, 9]);
  await session.stop();
});

test('supports multi-block geometry and a partial final object', async () => {
  const route = routeFixture();
  const gateway = gatewayFixture();
  const fec = fakeRaptorQModule();
  const data = Uint8Array.of(5, 6, 7, 8, 9, 10);
  route.setPackets([
    packet({ toi: 9n, sbn: 0, esi: 0, transferLength: data.length, symbolSize: 4, maxSbLen: 1, numSrcBlks: 2, symAlignParam: 1, contentLocation: 'live/partial.m4s' }),
    packet({ toi: 9n, sbn: 0, esi: 1, transferLength: data.length, symbolSize: 4, maxSbLen: 1, numSrcBlks: 2, symAlignParam: 1, contentLocation: 'live/partial.m4s' }),
    packet({ toi: 9n, sbn: 1, esi: 1, transferLength: data.length, symbolSize: 4, maxSbLen: 1, numSrcBlks: 2, symAlignParam: 1, contentLocation: 'live/partial.m4s' }),
  ]);
  const session = createRouteMabrSession({
    gateway: gateway.gateway,
    wasm: { exports: route.exports },
    group: '239.21.4.1',
    port: 5004,
    baseUrl: 'https://player.test/',
    raptorq: { wasm: fec.module },
  });
  await session.start();
  gateway.deliver();
  assert.deepEqual([...new Uint8Array(await (await session.fetch('https://player.test/live/partial.m4s')).arrayBuffer())], [1, 2, 3, 4, 5, 6]);
  assert.deepEqual([...fec.decoders[0].oti], [0, 0, 0, 0, 4, 0, 0, 4, 1, 0, 1, 1]);
  // The short final block is still MaxSbLen symbols long to the decoder.
  assert.deepEqual([...fec.decoders[1].oti], [0, 0, 0, 0, 4, 0, 0, 4, 1, 0, 1, 1]);
  await session.stop();
});

// Needs two different symbols and returns their bytes, so mixed objects show up in the result.
class TwoSymbolDecoder {
  readonly symbols: number[][] = [];
  static with_params(): TwoSymbolDecoder { return new TwoSymbolDecoder(); }
  add_packet(value: Uint8Array): boolean { this.symbols.push([...value.subarray(4)]); return this.is_complete(); }
  is_complete(): boolean { return this.symbols.length >= 2; }
  get_result(): Uint8Array { return Uint8Array.from(this.symbols.flat()); }
  free(): void {}
}

function collectorFixture(t: TestContext) {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const route = routeFixture();
  const gateway = gatewayFixture();
  const recovered: number[][] = [];
  const session = createRouteMabrSession({
    gateway: gateway.gateway,
    wasm: { exports: route.exports },
    group: '239.21.4.1',
    port: 5004,
    raptorq: { wasm: { RaptorQDecoder: TwoSymbolDecoder as never }, onRecovered: (object) => recovered.push([...object.data]) },
  });
  const symbol = (at: number, esi: number, fill: number, transferLength = 8) => {
    now = at;
    route.setPackets([packet({ esi, symbol: new Uint8Array(4).fill(fill), transferLength, maxSbLen: 2, maxNumEs: 4 })]);
    gateway.deliver();
  };
  return { route, session, recovered, symbol };
}

for (const completedByRouteWasm of [true, false]) {
  const old = completedByRouteWasm ? 'completed by route.wasm' : 'never completed';
  test(`a reused TOI starts a new object (old one ${old})`, async (t) => {
    const { route, session, recovered, symbol } = collectorFixture(t);
    await session.start();
    symbol(0, 0, 1);
    if (completedByRouteWasm) {
      // route.wasm finishes the old object from source packets; the collector is not told.
      let pending = 1;
      Object.assign(route.exports, {
        route_get_completed_count: () => pending,
        route_pop_completed_advance: () => { pending = 0; },
        route_pop_completed_len: () => 0,
        route_pop_completed_data: () => 0,
        route_pop_completed_tsi: () => 7n,
        route_pop_completed_toi: () => 42n,
        route_pop_completed_codepoint: () => 8,
      });
    }
    // The new object loses source symbol 0: source symbol 1 and one repair symbol arrive.
    symbol(60_000, 1, 2);
    symbol(60_000, 2, 3);
    assert.deepEqual(recovered, [[2, 2, 2, 2, 3, 3, 3, 3]]);
    await session.stop();
  });
}

test('a stale object with other geometry does not block the new one', async (t) => {
  const { session, recovered, symbol } = collectorFixture(t);
  await session.start();
  symbol(0, 0, 1, 7);
  symbol(60_000, 1, 2);
  symbol(60_000, 2, 3);
  assert.deepEqual(recovered, [[2, 2, 2, 2, 3, 3, 3, 3]]);
  await session.stop();
});

test('keeps an object while its symbols keep arriving', async (t) => {
  const { session, recovered, symbol } = collectorFixture(t);
  await session.start();
  symbol(0, 0, 1);
  symbol(4_000, 0, 1); // a duplicate still shows the object is current
  symbol(8_000, 1, 2);
  assert.deepEqual(recovered, [[1, 1, 1, 1, 2, 2, 2, 2]]);
  await session.stop();
});
