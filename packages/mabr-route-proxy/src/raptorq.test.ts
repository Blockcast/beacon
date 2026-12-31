import test from 'node:test';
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
  blockCrc?: number;
}

const recoveredBytes = Uint8Array.of(1, 2, 3, 4);

function routeFixture() {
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
    route_pop_raptorq_has_block_crc: () => (current()?.blockCrc === undefined ? 0 : 1),
    route_pop_raptorq_block_crc: () => BigInt(current()?.blockCrc ?? 0),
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
    const position = (value[1] << 16) | (value[2] << 8) | value[3];
    // One parity symbol, at position K: a later repair position carries nothing it can use.
    if (position <= this.k) this.symbols.set(position, value.slice(4));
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
  for (const [mode, lose] of [['live', true], ['live', false], ['finite', true], ['finite', false]] as const) {
    test(`decodes ${name} as the sender encodes it (${mode} repair), ${lose ? 'one source symbol lost' : 'no loss'}`, async () => {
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
        // The parity is codeword symbol K. Finite and file-mode repair numbers it from the block's own count.
        packets.push(symbol(sbn, mode === 'finite' ? Math.ceil(block.length / T) : K, parity));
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

test('re-reads a short block once a repair ESI below MaxSbLen shows it is finite repair', async () => {
  const route = routeFixture();
  const gateway = gatewayFixture();
  const data = Uint8Array.from({ length: K * T + (K - 1) * T }, (_, index) => index % 251);
  const symbol = (sbn: number, esi: number, bytes: Uint8Array) => packet({
    sbn, esi, symbol: bytes, transferLength: data.length, symbolSize: T, maxSbLen: K, maxNumEs: K + 8,
  });
  const sources = (sbn: number) => {
    const block = data.subarray(sbn * K * T, (sbn + 1) * K * T);
    return Array.from({ length: block.length / T }, (_, esi) => symbol(sbn, esi, block.subarray(esi * T, (esi + 1) * T)));
  };
  const parity = new Uint8Array(T).fill(K);
  data.subarray(K * T).forEach((byte, i) => { parity[i % T] ^= byte; });
  route.setPackets([
    ...sources(1).filter((source) => source.esi !== 1),
    // Reordered: the second repair symbol (ESI K' + 1 = K) reads as live repair on its own.
    symbol(1, K, new Uint8Array(T).fill(0xee)),
    symbol(1, K - 1, parity),
    ...sources(0),
  ]);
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

// Like RaptorQ, a second parity symbol read at the wrong position rebuilds wrong bytes, and a
// repeated position is ignored.
class TwoParityDecoder extends ParityDecoder {
  static with_params(length: bigint, symbolSize: number): TwoParityDecoder {
    return new TwoParityDecoder(Math.ceil(Number(length) / symbolSize));
  }
  add_packet(value: Uint8Array): boolean {
    const position = (value[1] << 16) | (value[2] << 8) | value[3];
    if (position <= this.k + 1 && !this.symbols.has(position)) {
      this.symbols.set(position, value.slice(4).map((byte) => (position === this.k + 1 ? byte ^ 1 : byte)));
    }
    return this.is_complete();
  }
}

const shortBlock = Uint8Array.from({ length: (K - 2) * T + 3 }, (_, index) => index % 251);
const shortSources = () => Array.from({ length: K - 1 }, (_, esi) => packet({
  esi, symbol: shortBlock.subarray(esi * T, (esi + 1) * T), transferLength: shortBlock.length,
  symbolSize: T, maxSbLen: K, maxNumEs: K + 8,
}));
const shortRepair = (esi: number, parityIndex: number, blockCrc: number | undefined) => {
  const symbol = new Uint8Array(T).fill(K);
  shortBlock.forEach((byte, i) => { symbol[i % T] ^= byte; });
  if (parityIndex === 1) for (let i = 0; i < T; i++) symbol[i] ^= 1;
  return { ...shortSources()[0], esi, symbol, blockCrc };
};

async function recover(packets: SymbolPacket[]): Promise<Uint8Array[]> {
  const route = routeFixture();
  const gateway = gatewayFixture();
  route.setPackets(packets);
  const recovered: Uint8Array[] = [];
  const session = createRouteMabrSession({
    gateway: gateway.gateway,
    wasm: { exports: route.exports },
    group: '239.21.4.1',
    port: 5004,
    raptorq: { wasm: { RaptorQDecoder: TwoParityDecoder }, onRecovered: (object) => recovered.push(object.data) },
  });
  await session.start();
  gateway.deliver();
  await session.stop();
  return recovered;
}

const lossy = () => shortSources().filter(({ esi }) => esi !== 1);

test('rebuilds a finite short block exactly when all its repair below MaxSbLen is lost', async () => {
  // K' = K - 1, so finite repair symbol 1 goes out as ESI K = MaxSbLen and looks live.
  assert.deepEqual(await recover([...lossy(), shortRepair(K, 1, crc32(shortBlock))]), [shortBlock]);
});

test('delivers nothing when neither numbering matches the block CRC', async () => {
  assert.deepEqual(await recover([...lossy(), shortRepair(K, 0, 0x12345678)]), []);
});

test('still delivers from the source symbols after neither numbering matched', async () => {
  const [first, lost, ...rest] = shortSources();
  assert.deepEqual(await recover([first, ...rest, shortRepair(K, 0, 0x12345678), lost]), [shortBlock]);
});

test('drops a shifted repair ESI that would wrap onto a source symbol', async () => {
  const route = routeFixture();
  const gateway = gatewayFixture();
  const data = Uint8Array.from({ length: (K - 1) * T }, (_, index) => index % 251);
  const symbol = (esi: number, bytes: Uint8Array) => packet({
    esi, symbol: bytes, transferLength: data.length, symbolSize: T, maxSbLen: K, maxNumEs: 0,
  });
  const parity = new Uint8Array(T).fill(K);
  data.forEach((byte, i) => { parity[i % T] ^= byte; });
  route.setPackets([
    symbol(0xffffff, new Uint8Array(T).fill(0xee)),
    symbol(K - 1, parity),
    ...Array.from({ length: K - 2 }, (_, i) => symbol(i + 1, data.subarray((i + 1) * T, (i + 2) * T))),
  ]);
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
