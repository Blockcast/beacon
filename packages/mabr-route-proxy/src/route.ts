import {
  MabrRouteProxy,
  rescope,
  type ByteSubscription,
  type RouteCacheEvent,
  type RouteCacheStats,
  type TransparentPolicy,
} from './proxy.ts';

export interface RouteWasmExports {
  memory: WebAssembly.Memory;
  route_get_buffer(): number | bigint;
  route_get_buffer_size(): number;
  route_process_ts?(length: number): void;
  route_process_udp?(dstIPLength: number, dstPort: number, payloadLength: number): void;
  route_process_udp_with_source?(dstIPLength: number, sourceIPLength: number, dstPort: number, payloadLength: number): void;
  route_get_completed_count(): number;
  route_pop_completed_tsi(): number | bigint;
  route_pop_completed_toi(): number | bigint;
  route_pop_completed_len(): number;
  route_pop_completed_data(): number | bigint;
  route_pop_completed_type?(): number | bigint;
  route_pop_completed_type_len?(): number;
  route_pop_completed_location?(): number | bigint;
  route_pop_completed_location_len?(): number;
  route_pop_completed_dstip?(): number | bigint;
  route_pop_completed_dstip_len?(): number;
  route_pop_completed_codepoint(): number;
  route_pop_completed_integrity?(): number;
  route_pop_completed_advance(): void;
  /** Current manifest assembled by the existing SLS/manifest parser. */
  route_get_mpd?(): number | bigint;
  route_get_mpd_len?(): number;
  route_get_mpd_location?(): number | bigint;
  route_get_mpd_location_len?(): number;
  route_get_sls_count?(): number | bigint;
  /** All DASH/HLS manifests signalled by the most recent SLS bundle. */
  route_sls_manifest_count?(): number;
  route_sls_manifest?(index: number): number | bigint;
  route_sls_manifest_len?(): number;
  route_sls_manifest_location?(index: number): number | bigint;
  route_sls_manifest_location_len?(): number;
  /** Parsed S-TSID sessions signaled by the service SLS. */
  route_stsid_session_count?(): number;
  route_stsid_session?(index: number): number | bigint;
  route_stsid_session_len?(): number;
  /** Optional RFC 6330 symbol queue exposed by newer route.wasm builds. */
  route_get_raptorq_count?(): number;
  route_pop_raptorq_tsi?(): number | bigint;
  route_pop_raptorq_toi?(): number | bigint;
  route_pop_raptorq_sbn?(): number;
  route_pop_raptorq_esi?(): number;
  route_pop_raptorq_symbol?(): number | bigint;
  route_pop_raptorq_symbol_len?(): number;
  route_pop_raptorq_transfer_len?(): number | bigint;
  route_pop_raptorq_symbol_size?(): number;
  route_pop_raptorq_max_sb_len?(): number;
  route_pop_raptorq_max_num_es?(): number;
  route_pop_raptorq_num_src_blks?(): number;
  route_pop_raptorq_num_sub_blks?(): number;
  route_pop_raptorq_sym_align_param?(): number;
  route_pop_raptorq_codepoint?(): number;
  route_pop_raptorq_has_block_crc?(): number;
  route_pop_raptorq_block_crc?(): number | bigint;
  route_pop_raptorq_dstip?(): number | bigint;
  route_pop_raptorq_dstip_len?(): number;
  route_pop_raptorq_srcip?(): number | bigint;
  route_pop_raptorq_srcip_len?(): number;
  route_pop_raptorq_type?(): number | bigint;
  route_pop_raptorq_type_len?(): number;
  route_pop_raptorq_location?(): number | bigint;
  route_pop_raptorq_location_len?(): number;
  route_pop_raptorq_advance?(): void;
}

export interface RouteWasmHandle {
  exports: RouteWasmExports;
}

export interface RouteObject {
  tsi: bigint;
  toi: bigint;
  codepoint: number;
  integrity: number;
  contentType: string;
  contentLocation: string;
  data: Uint8Array;
  dstIP?: string;
  sourceIP?: string;
  /** True when the object was reconstructed from RFC 6330 symbols. */
  fecRecovered?: boolean;
}

export interface RouteRaptorQDecoderHandle {
  add_packet(packet: Uint8Array): boolean;
  is_complete(): boolean;
  get_result(): Uint8Array;
  free(): void;
}

export interface RouteRaptorQDecoderFactory {
  new (oti: Uint8Array): RouteRaptorQDecoderHandle;
  with_params(
    transferLength: bigint,
    symbolSize: number,
    sourceBlocks: number,
    subBlocks: number,
    symbolAlignment: number,
  ): RouteRaptorQDecoderHandle;
}

export interface RouteRaptorQWasmModule {
  RaptorQDecoder: RouteRaptorQDecoderFactory;
}

export interface RouteRaptorQPacket {
  tsi: bigint;
  toi: bigint;
  sbn: number;
  esi: number;
  /** Exact ROUTE encoding-6 wire ID: [SBN:32][reserved:8][ESI:24]. */
  payloadId: Uint8Array;
  symbol: Uint8Array;
  transferLength: number;
  symbolSize: number;
  maxSbLen: number;
  maxNumEs: number;
  numSrcBlks: number;
  numSubBlks: number;
  symAlignParam: number;
  codepoint: number;
  dstIP: string;
  sourceIP: string;
  contentType: string;
  contentLocation: string;
  /** CRC-32 of the source block; null on a symbol without one, undefined if the parser exports none. */
  blockCrc?: number | null;
}

export interface RouteRaptorQOptions {
  /** Initialized wasm-bindgen module built from the matching fec-raptorq source. */
  wasm: RouteRaptorQWasmModule;
  maxObjects?: number;
  maxObjectBytes?: number;
  maxBlocksPerObject?: number;
  maxSymbolsPerObject?: number;
  onRecovered?: (object: RouteObject) => void;
}

export interface RouteEndpoint {
  group: string;
  port: number;
  source?: string;
  /** Optional HTTP manifest advertised by the selected SLT service. */
  manifestUrl?: string;
}

export interface RouteGateway {
  /** Structural subset of the page-facing window.multicast.subscribe surface. */
  subscribe(config: object): Promise<ByteSubscription & { unsubscribe(): Promise<void> | void }>;
}

/** How ROUTE bytes reach the page-facing multicast gateway. */
export type RouteIngress = 'native' | 'amt' | 'tuner';

export interface RouteMabrOptions {
  gateway: RouteGateway;
  wasm: RouteWasmHandle;
  /** Native DIMT, AMT relay, or the existing USB/OTA tuner source. */
  ingress?: RouteIngress;
  /** ATSC 3 ROUTE destination carried as multicast UDP bytes. */
  group?: string;
  port?: number;
  source?: string;
  /** Multiple ROUTE legs, one per mABR rendition. `group`/`port` remain the single-leg shorthand. */
  endpoints?: RouteEndpoint[];
  /** The one TO-selected service SLS leg. Media legs are learned from S-TSID. */
  slsEndpoint?: RouteEndpoint;
  /** Public DS origin or `/slt/<group>` URL used to discover the service SLS leg and its manifest. */
  sltUrl?: string;
  /** Optional LLS group id when `sltUrl` exposes more than one SLT. */
  sltGroup?: number;
  /** Optional numeric A/331 service id or global service id to select from SLT. */
  serviceId?: string | number;
  /** Subscribe to media legs announced by the service SLS/S-TSID. */
  discoverEndpoints?: boolean;
  /** Optional AMT relay hostname/IP. Omit for RFC 8777 DRIAD when `source` is signaled. */
  relay?: string;
  relayPort?: number;
  /** ATSC 1 is retained as an explicit unsupported mode; it needs a raw-TS host feed. */
  standard?: 'atsc1' | 'atsc3';
  /**
   * Base for ROUTE Content-Location URLs. Omit it and `scope` to let `start()`
   * derive both from the DS manifest: the DS origin root and the manifest's
   * directory.
   */
  baseUrl?: string;
  /** Cache scope: only URLs under this URL's directory are cached; never an origin root. Defaults to `baseUrl`. */
  scope?: string;
  maxEntries?: number;
  /** Called when a GET/HEAD is served by ROUTE or the HTTP fallback; no-store and reload requests bypass the cache unreported. */
  onCacheEvent?: (event: RouteCacheEvent) => void;
  onObject?: (object: RouteObject) => void;
  /** Optional browser-side RFC 6330 recovery for the parser's symbol queue. */
  raptorq?: RouteRaptorQOptions;
  /**
   * Harden the cache for transparent interception (see `installTransparentAdapter`).
   * Scope then comes only from explicit config or the HTTPS SLT
   * `PresentationManifest` (R1), nothing is cached before scope is set (R3),
   * and a missing `route_pop_completed_integrity` export counts as incomplete (R12).
   */
  transparent?: TransparentPolicy;
}

const decoder = new TextDecoder();
const MAX_RESULT_BUFFER_BYTES = 1 << 20;

function xmlAttribute(tag: string, name: string): string {
  const match = tag.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(["'])(.*?)\\1`, 'i'));
  return match?.[2] ?? '';
}

function xmlUnescape(value: string): string {
  return value.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

function normalizeRouteSource(value?: string): string | undefined {
  const source = value?.trim();
  if (!source || source === '0.0.0.0' || source === '::' || source === '0:0:0:0:0:0:0:0') return undefined;
  return source;
}

/**
 * Prefer a presentation playlist when SLS carries both an HLS master and its
 * media playlists. DASH MPDs and HLS multivariant playlists are presentation
 * manifests; an HLS playlist with only EXTINF entries is a rendition playlist.
 * Keep the original order for candidates with the same rank.
 */
function manifestRank(location: string, data?: Uint8Array): number {
  const pathname = location.split(/[?#]/, 1)[0]!.toLowerCase();
  if (pathname.endsWith('/manifest.mpd') || pathname === 'manifest.mpd') return 0;
  if (pathname.endsWith('.mpd')) return 1;
  if (!pathname.endsWith('.m3u8')) return Number.POSITIVE_INFINITY;
  // SLT only gives us the URL, so use conventional presentation names when
  // its body is not available. The SLS path below can classify HLS by its
  // playlist tags, which is more authoritative.
  if (!data) return /(?:^|[/_-])(?:manifest|master|index)(?:[-_.]|$)/i.test(pathname) ? 2 : 3;
  const body = decoder.decode(data);
  return /#ext-x-(?:stream-inf|iframe-stream-inf|media):/i.test(body) ? 2 : 3;
}

function serviceMatches(selector: string | number, numericId: string, globalId: string): boolean {
  const wanted = String(selector).trim();
  const normalizedWanted = wanted.toLowerCase().replace(/\.$/, '');
  const normalizedGlobal = globalId.trim().toLowerCase().replace(/\.$/, '');
  if (wanted === numericId || normalizedWanted === normalizedGlobal) return true;
  if (!wanted || !globalId) return false;
  // TO commonly supplies the DS XMLID while SLT carries the qualified
  // globalServiceID. Match only a complete DNS label; never use a substring.
  const host = normalizedGlobal.split('/')[0]!.split(':')[0]!;
  return host.split('.').some((label) => label === normalizedWanted);
}

function advertisedManifestUrl(body: string, authority: URL): string | undefined {
  const candidates: string[] = [];
  const pattern = /<((?:[A-Za-z_][\w.-]*:)?PresentationManifest)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1\s*>)/gi;
  for (const match of body.matchAll(pattern)) {
    const text = xmlUnescape(match[3] ?? '').trim();
    const attribute = xmlUnescape(xmlAttribute(match[2]!, 'url') || xmlAttribute(match[2]!, 'href')).trim();
    for (const value of [text, attribute]) {
      // The suffix is what sets the MIME type, in contentType() and in players.
      if (/\.(?:mpd|m3u8)(?:[?#].*)?$/i.test(value)) candidates.push(value);
    }
  }
  let selected: { url: string; rank: number } | undefined;
  for (const candidate of candidates) {
    try {
      const parsed = new URL(candidate, authority);
      // The Blockcast PresentationManifest (urn:blockcast:route:1) is the DS's
      // public media URL. Do not allow an untrusted SLS document to redirect
      // the page to another origin.
      if (parsed.origin !== authority.origin) continue;
      const rank = manifestRank(candidate);
      if (!selected || rank < selected.rank) selected = {url: parsed.href, rank};
    } catch {
      // An optional malformed service URL must not hide a valid SLS leg.
    }
  }
  return selected?.url;
}

function parseSltEndpoints(xml: string, serviceId?: string | number, authority?: URL): RouteEndpoint[] {
  const endpoints: RouteEndpoint[] = [];
  const servicePattern = /<((?:[A-Za-z_][\w.-]*:)?(?:Service|Server))\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi;
  let serviceMatch: RegExpExecArray | null;
  while ((serviceMatch = servicePattern.exec(xml))) {
    const serviceTag = serviceMatch[2]!;
    const body = serviceMatch[3]!;
    const numericId = xmlUnescape(xmlAttribute(serviceTag, 'serviceId'));
    const globalId = xmlUnescape(xmlAttribute(serviceTag, 'globalServiceID'));
    if (serviceId !== undefined && !serviceMatches(serviceId, numericId, globalId)) continue;
    const signal = [...body.matchAll(/<((?:[A-Za-z_][\w.-]*:)?BroadcastSvcSignaling)\b([^>]*?)(?:\/?>)/gi)]
      .find((match) => xmlAttribute(match[2]!, 'slsProtocol') === '1');
    if (!signal) continue;
    const group = xmlUnescape(xmlAttribute(signal[2]!, 'slsDestinationIpAddress')).trim();
    const source = normalizeRouteSource(xmlUnescape(xmlAttribute(signal[2]!, 'slsSourceIpAddress')));
    const port = Number(xmlAttribute(signal[2]!, 'slsDestinationUdpPort'));
    if (group && Number.isInteger(port) && port > 0 && port <= 65535) {
      const manifestUrl = authority ? advertisedManifestUrl(body, authority) : undefined;
      endpoints.push({ group, port, ...(source ? { source } : {}), ...(manifestUrl ? { manifestUrl } : {}) });
    }
  }
  return endpoints;
}

function sltGroups(index: string, sltDirectory: string): number[] {
  const directory = new URL(sltDirectory);
  const groups: number[] = [];
  const links = /<a\b[^>]*\bhref\s*=\s*(["'])(.*?)\1/gi;
  for (const match of index.matchAll(links)) {
    try {
      const link = new URL(xmlUnescape(match[2]!), directory);
      if (link.origin !== directory.origin) continue;
      const prefix = directory.pathname.endsWith('/') ? directory.pathname : `${directory.pathname}/`;
      const relative = link.pathname.slice(prefix.length).replace(/\/+$/, '');
      if (/^\d+$/.test(relative) && link.search === '' && link.hash === '') groups.push(Number(relative));
    } catch {
      // Ignore non-URL links in a directory listing.
    }
  }
  return [...new Set(groups)];
}

/**
 * Resolve the one service SLS bootstrap endpoint advertised by a public DS
 * SLT/LLS URL. The returned source is the authority for AMT DRIAD; rendition
 * groups are still learned later from the service S-TSID.
 */
export async function discoverSlsEndpoint(
  options: Pick<RouteMabrOptions, 'sltUrl' | 'sltGroup' | 'serviceId'> & { signal?: AbortSignal },
): Promise<RouteEndpoint> {
  const sltRaw = options.sltUrl?.trim();
  if (!sltRaw) throw new RangeError('sltUrl is required for HTTP LLS discovery');
  const base = new URL(sltRaw, globalThis.location?.href ?? 'http://localhost/');
  const basePath = base.pathname.replace(/\/+$/, '');
  const get = async (url: string): Promise<string> => {
    // The DS is public HTTP discovery, not a TO control-plane endpoint. Keep
    // browser credentials out of every LLS request even when the page has
    // cookies for another authority. no-store keeps discovery off the HTTP
    // cache and off an installed proxy, whose multicast-delivered objects
    // must not steer the next join.
    const response = await globalThis.fetch(url, {
      credentials: 'omit', mode: 'cors', cache: 'no-store', signal: options.signal,
    });
    if (!response.ok) throw new Error(`HTTP LLS fetch ${url} failed with ${response.status}`);
    return response.text();
  };
  if (/\/slt\/\d+$/i.test(basePath) || /\.xml$/i.test(basePath)) {
    const document = await get(base.href);
    const authority = new URL('/', base.origin);
    const hostEndpoints = options.serviceId === undefined
      ? parseSltEndpoints(document, base.hostname, authority)
      : [];
    const endpoints = hostEndpoints.length > 0
      ? hostEndpoints
      : parseSltEndpoints(document, options.serviceId, authority);
    if (endpoints.length !== 1) throw new Error(`HTTP LLS advertised ${endpoints.length} ROUTE SLS endpoints`);
    return endpoints[0]!;
  }
  const sltDirectory = basePath.endsWith('/slt')
    ? new URL(`${basePath}/`, base.origin).href
    : new URL('slt/', base).href;

  const index = await get(sltDirectory);
  const groups = options.sltGroup === undefined
    ? sltGroups(index, sltDirectory)
    : [options.sltGroup];
  const documents = groups.length > 0
    ? await Promise.all([...new Set(groups)].map((group) => get(new URL(String(group), sltDirectory).href)))
    : [index];
  // A DS host normally names exactly one service (for example,
  // cdn.nasa-iss-a.public-st.cdn.blockcast.net), while its SLT can list the
  // other services on the same relay. Prefer that exact host when the caller
  // does not provide a service selector; retain the single-service fallback
  // for generic DS hosts whose globalServiceID is not their hostname.
  const hostEndpoints = options.serviceId === undefined
    ? documents.flatMap((document) => parseSltEndpoints(document, base.hostname, new URL('/', base.origin)))
    : [];
  const endpoints = (hostEndpoints.length > 0 ? hostEndpoints : documents.flatMap((document) =>
    parseSltEndpoints(document, options.serviceId, new URL('/', base.origin))));
  const unique = [...new Map(endpoints.map((endpoint) => [
    `${endpoint.source ?? ''}\0${endpoint.group}\0${endpoint.port}\0${endpoint.manifestUrl ?? ''}`,
    endpoint,
  ])).values()];
  if (unique.length !== 1) {
    const selector = options.serviceId === undefined ? 'serviceId' : `serviceId ${String(options.serviceId)}`;
    throw new Error(`HTTP LLS advertised ${unique.length} ROUTE SLS endpoints for ${selector}; select exactly one`);
  }
  return unique[0]!;
}

function uint64(value: number | bigint): bigint {
  return typeof value === 'bigint' ? value : BigInt(value);
}

function numberValue(value: number | bigint): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0) throw new RangeError(`invalid route.wasm pointer ${String(value)}`);
  return number;
}

function readString(exports: RouteWasmExports, pointer?: number | bigint, length?: number): string {
  if (pointer === undefined || length === undefined || length <= 0) return '';
  const bytes = new Uint8Array(exports.memory.buffer, numberValue(pointer), length);
  return decoder.decode(bytes);
}

function copyBytes(exports: RouteWasmExports, pointer: number | bigint, length: number): Uint8Array {
  if (length <= 0) return new Uint8Array();
  const start = numberValue(pointer);
  if (length > exports.memory.buffer.byteLength - start) {
    throw new RangeError(`route.wasm object range ${start}+${length} exceeds memory`);
  }
  return new Uint8Array(exports.memory.buffer.slice(start, start + length));
}

function safeValue(value: number | bigint, name: string): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0) throw new RangeError(`invalid RaptorQ ${name}`);
  return number;
}

function positiveOption(value: number | undefined, name: string, fallback: number): number {
  const number = value ?? fallback;
  if (!Number.isSafeInteger(number) || number < 1) throw new RangeError(`${name} must be a positive safe integer`);
  return number;
}

function objectKey(packet: Pick<RouteRaptorQPacket, 'dstIP' | 'tsi' | 'toi'>): string {
  return `${packet.dstIP}\u0000${packet.tsi}\u0000${packet.toi}`;
}

interface RouteRaptorQGeometry {
  transferLength: number;
  symbolSize: number;
  maxSbLen: number;
  maxNumEs: number;
  numSrcBlks: number;
  numSubBlks: number;
  symAlignParam: number;
  blockLength: number;
  expectedBlocks: number;
}

interface RouteRaptorQReading {
  decoder: RouteRaptorQDecoderHandle;
  /** Added to a repair ESI to get its position in the codeword; Infinity leaves repair out. */
  repairShift: number;
}

interface RouteRaptorQBlock {
  byteLength: number;
  sourceSymbols: number;
  readings: RouteRaptorQReading[];
  data: Uint8Array | undefined;
  crc: number | undefined;
  /** Symbols of a short block, kept until it decodes or its other readings start from them. */
  received: Pick<RouteRaptorQPacket, 'esi' | 'symbol'>[] | undefined;
}

interface RouteRaptorQObject extends RouteRaptorQGeometry {
  key: string;
  tsi: bigint;
  toi: bigint;
  dstIP: string;
  sourceIP: string;
  codepoint: number;
  contentType: string;
  contentLocation: string;
  blocks: Map<number, RouteRaptorQBlock>;
  seen: Set<string>;
  lastSymbolAt: number;
}

const MAX_RFC6330_TRANSFER_LENGTH = 0xffffffffff;
const MAX_RFC6330_SBN = 0xffffffff;
const MAX_RFC6330_ESI = 0xffffff;
const DEFAULT_MAX_RAPTORQ_OBJECTS = 32;
const DEFAULT_MAX_RAPTORQ_OBJECT_BYTES = 64 * 1024 * 1024;
const DEFAULT_MAX_RAPTORQ_BLOCKS = 4096;
const DEFAULT_MAX_RAPTORQ_SYMBOLS = 262144;
// Longer than the gaps inside one object.
const MAX_RAPTORQ_SYMBOL_GAP_MS = 5000;
// Symbol sizes collected at once for one object; at the limit the newest of those with the fewest symbols goes.
const MAX_RAPTORQ_SIZES = 3;
// Each block decoder is fed up to this many padding symbols synchronously, so it is
// far below RFC 6330's 56403. A larger block is refused: clamping changes the codeword.
const MAX_RAPTORQ_BLOCK_SYMBOLS = 8192;

function raptorqGeometry(packet: RouteRaptorQPacket, options: {
  maxObjectBytes: number;
  maxBlocksPerObject: number;
  maxSymbolsPerObject: number;
}): RouteRaptorQGeometry {
  const transferLength = packet.transferLength;
  const symbolSize = packet.symbolSize;
  // RaptorQ FTI Z is mandatory for this queue. A zero value means malformed
  // parser metadata; silently changing it to one can decode a multi-block
  // object with the wrong source-block partition.
  const numSrcBlks = packet.numSrcBlks;
  const numSubBlks = packet.numSubBlks || 1;
  const symAlignParam = packet.symAlignParam || 8;
  const totalSourceSymbols = Math.ceil(transferLength / symbolSize);
  const maxSbLen = packet.maxSbLen;
  const maxNumEs = packet.maxNumEs;
  if (!Number.isSafeInteger(transferLength) || transferLength < 1 || transferLength > MAX_RFC6330_TRANSFER_LENGTH) {
    throw new RangeError('invalid RaptorQ transfer length');
  }
  if (!Number.isSafeInteger(symbolSize) || symbolSize < 1 || symbolSize > 0xffff) {
    throw new RangeError('invalid RaptorQ symbol size');
  }
  if (!Number.isSafeInteger(numSrcBlks) || numSrcBlks < 1 || numSrcBlks > 0xff || numSrcBlks > options.maxBlocksPerObject) {
    throw new RangeError('invalid RaptorQ source block count');
  }
  if (!Number.isSafeInteger(numSubBlks) || numSubBlks < 1 || numSubBlks > 0xffff) {
    throw new RangeError('invalid RaptorQ sub-block count');
  }
  if (!Number.isSafeInteger(symAlignParam) || symAlignParam < 1 || symAlignParam > 0xff || symbolSize % symAlignParam !== 0) {
    throw new RangeError('invalid RaptorQ symbol alignment');
  }
  if (!Number.isSafeInteger(maxSbLen) || maxSbLen < 1 || maxSbLen > MAX_RAPTORQ_BLOCK_SYMBOLS) {
    throw new RangeError('invalid RaptorQ source block length');
  }
  if (!Number.isSafeInteger(maxNumEs) || maxNumEs < 0 || maxNumEs > MAX_RFC6330_ESI + 1) {
    throw new RangeError('invalid RaptorQ encoding symbol count');
  }
  if (transferLength > options.maxObjectBytes) throw new RangeError('RaptorQ object exceeds byte limit');
  if (totalSourceSymbols < 1 || totalSourceSymbols > options.maxSymbolsPerObject) {
    throw new RangeError('RaptorQ object exceeds symbol limit');
  }
  const blockLength = maxSbLen * symbolSize;
  if (!Number.isSafeInteger(blockLength) || blockLength < 1 || blockLength > options.maxObjectBytes) {
    throw new RangeError('invalid RaptorQ source block byte length');
  }
  const expectedBlocks = Math.ceil(transferLength / blockLength);
  if (!Number.isSafeInteger(expectedBlocks) || expectedBlocks < 1 || expectedBlocks > options.maxBlocksPerObject) {
    throw new RangeError('RaptorQ object has too many source blocks');
  }
  if (numSrcBlks * maxSbLen > options.maxSymbolsPerObject) {
    throw new RangeError('RaptorQ source blocks exceed symbol limit');
  }
  return {
    transferLength,
    symbolSize,
    maxSbLen,
    maxNumEs,
    numSrcBlks,
    numSubBlks,
    symAlignParam,
    blockLength,
    expectedBlocks,
  };
}

function sameGeometry(left: RouteRaptorQGeometry, right: RouteRaptorQGeometry): boolean {
  return left.transferLength === right.transferLength &&
    left.symbolSize === right.symbolSize &&
    left.maxSbLen === right.maxSbLen &&
    left.maxNumEs === right.maxNumEs &&
    left.numSrcBlks === right.numSrcBlks &&
    left.numSubBlks === right.numSubBlks &&
    left.symAlignParam === right.symAlignParam &&
    left.blockLength === right.blockLength &&
    left.expectedBlocks === right.expectedBlocks;
}

/** What the decoders of one attempt can take: they are sized in whole blocks. */
function decoderBytes(geometry: RouteRaptorQGeometry): number {
  return geometry.blockLength * geometry.expectedBlocks;
}

/** The attempt with the fewest symbols, the newest of equals. */
function leastFilled(attempts: RouteRaptorQObject[]): RouteRaptorQObject {
  return attempts.reduce((least, attempt) => (attempt.seen.size <= least.seen.size ? attempt : least));
}

function blockByteLength(object: RouteRaptorQObject, sbn: number): number {
  return Math.min(object.blockLength, object.transferLength - sbn * object.blockLength);
}

function makeBlockDecoder(module: RouteRaptorQWasmModule, object: RouteRaptorQObject, sourceSymbols: number): RouteRaptorQDecoderHandle {
  // Each block is decoded as its own RFC 6330 object of MaxSbLen symbols, a short
  // final block zero-padded. Decode one SBN at a time and normalize its SBN to
  // zero below.
  const decoder = module.RaptorQDecoder.with_params(
    BigInt(object.blockLength),
    object.symbolSize,
    1,
    object.numSubBlks,
    object.symAlignParam,
  );
  // The padding is never sent, so the decoder starts with it.
  const zeros = new Uint8Array(object.symbolSize);
  try {
    for (let esi = sourceSymbols; esi < object.maxSbLen; esi++) {
      decoder.add_packet(makeEncodingPacket({ esi, symbol: zeros }));
    }
  } catch (error) {
    // Not in object.blocks yet, so reset() cannot free it.
    decoder.free();
    throw error;
  }
  return decoder;
}

const CRC32_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value;
});

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC32_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Feeds symbols to some readings of a block; returns its bytes from the first that decodes and fits the CRC. */
function feedBlock(
  block: RouteRaptorQBlock,
  readings: RouteRaptorQReading[],
  symbols: Pick<RouteRaptorQPacket, 'esi' | 'symbol'>[],
): Uint8Array | undefined {
  for (const reading of readings) {
    const { decoder, repairShift } = reading;
    for (const { esi, symbol } of symbols) {
      const position = esi < block.sourceSymbols ? esi : esi + repairShift;
      // The decoder's 24-bit ESI would wrap onto a source symbol.
      if (position > MAX_RFC6330_ESI) continue;
      if (!decoder.add_packet(makeEncodingPacket({ esi: position, symbol })) && !decoder.is_complete()) continue;
      const data = new Uint8Array(decoder.get_result()).subarray(0, block.byteLength).slice();
      // Source symbols alone cannot be read wrongly, so their block needs no CRC.
      if (block.crc === undefined || repairShift === Infinity || crc32(data) === block.crc) return data;
      block.readings = block.readings.filter((other) => other !== reading);
      decoder.free();
      break;
    }
  }
  return undefined;
}

function makeEncodingPacket(packet: Pick<RouteRaptorQPacket, 'esi' | 'symbol'>): Uint8Array {
  // fec-raptorq's decoder ABI uses a four-byte RFC 6330 ID. ROUTE's current
  // encoding-6 wire ID is eight bytes, so normalize the block number to zero
  // for this per-block decoder while preserving the full ID on the packet.
  const payloadId = Uint8Array.of(
    0,
    (packet.esi >>> 16) & 0xff,
    (packet.esi >>> 8) & 0xff,
    packet.esi & 0xff,
  );
  const encodingPacket = new Uint8Array(4 + packet.symbol.length);
  encodingPacket.set(payloadId, 0);
  encodingPacket.set(packet.symbol, 4);
  return encodingPacket;
}

function optionalNumber(
  exports: RouteWasmExports,
  getter: (() => number | bigint) | undefined,
  fallback: number,
  name: string,
): number {
  return getter ? safeValue(getter(), name) : fallback;
}

function readOptionalString(
  exports: RouteWasmExports,
  pointer: (() => number | bigint) | undefined,
  length: (() => number) | undefined,
): string {
  if (!pointer || !length) return '';
  return readString(exports, pointer(), length());
}

function popRaptorQ(exports: RouteWasmExports): RouteRaptorQPacket {
  const sbn = optionalNumber(exports, exports.route_pop_raptorq_sbn, 0, 'SBN');
  const esi = optionalNumber(exports, exports.route_pop_raptorq_esi, 0, 'ESI');
  const symbolLength = optionalNumber(exports, exports.route_pop_raptorq_symbol_len, 0, 'symbol length');
  const symbolPointer = optionalNumber(exports, exports.route_pop_raptorq_symbol, 0, 'symbol pointer');
  const symbol = symbolLength > 0 ? copyBytes(exports, symbolPointer, symbolLength) : new Uint8Array();
  const payloadId = new Uint8Array(8);
  if (sbn <= MAX_RFC6330_SBN && esi <= MAX_RFC6330_ESI) {
    const payloadView = new DataView(payloadId.buffer);
    payloadView.setUint32(0, sbn, false);
    payloadView.setUint32(4, esi, false);
  }
  return {
    tsi: uint64(exports.route_pop_raptorq_tsi?.() ?? 0),
    toi: uint64(exports.route_pop_raptorq_toi?.() ?? 0),
    sbn,
    esi,
    payloadId,
    symbol,
    transferLength: optionalNumber(exports, exports.route_pop_raptorq_transfer_len, 0, 'transfer length'),
    symbolSize: optionalNumber(exports, exports.route_pop_raptorq_symbol_size, symbolLength, 'symbol size'),
    maxSbLen: optionalNumber(exports, exports.route_pop_raptorq_max_sb_len, 0, 'source block length'),
    maxNumEs: optionalNumber(exports, exports.route_pop_raptorq_max_num_es, 0, 'encoding symbol count'),
    numSrcBlks: optionalNumber(exports, exports.route_pop_raptorq_num_src_blks, 0, 'source block count'),
    numSubBlks: optionalNumber(exports, exports.route_pop_raptorq_num_sub_blks, 1, 'sub-block count'),
    symAlignParam: optionalNumber(exports, exports.route_pop_raptorq_sym_align_param, 8, 'symbol alignment'),
    codepoint: optionalNumber(exports, exports.route_pop_raptorq_codepoint, 0, 'codepoint'),
    blockCrc: exports.route_pop_raptorq_has_block_crc && exports.route_pop_raptorq_block_crc
      ? exports.route_pop_raptorq_has_block_crc() === 1 ? Number(exports.route_pop_raptorq_block_crc()) >>> 0 : null
      : undefined,
    dstIP: readOptionalString(exports, exports.route_pop_raptorq_dstip, exports.route_pop_raptorq_dstip_len),
    sourceIP: readOptionalString(exports, exports.route_pop_raptorq_srcip, exports.route_pop_raptorq_srcip_len),
    contentType: readOptionalString(exports, exports.route_pop_raptorq_type, exports.route_pop_raptorq_type_len),
    contentLocation: readOptionalString(exports, exports.route_pop_raptorq_location, exports.route_pop_raptorq_location_len),
  };
}

function drainRaptorQ(exports: RouteWasmExports, collector: RouteRaptorQCollector | undefined): void {
  const count = exports.route_get_raptorq_count;
  const advance = exports.route_pop_raptorq_advance;
  if (!count || !advance) return;
  let remaining = safeValue(count(), 'queue count');
  while (remaining > 0) {
    try {
      if (collector) {
        const packet = popRaptorQ(exports);
        collector.ingest(packet);
      }
    } finally {
      advance();
      remaining--;
    }
  }
}

export class RouteRaptorQCollector {
  readonly #module: RouteRaptorQWasmModule;
  readonly #maxObjects: number;
  readonly #maxObjectBytes: number;
  readonly #maxBlocksPerObject: number;
  readonly #maxSymbolsPerObject: number;
  readonly #onRecovered: ((object: RouteObject) => void) | undefined;
  /** One entry per object, with one attempt per symbol size (or other geometry) seen for it. */
  readonly #objects = new Map<string, RouteRaptorQObject[]>();

  constructor(options: RouteRaptorQOptions) {
    this.#module = options.wasm;
    this.#maxObjects = positiveOption(options.maxObjects, 'raptorq.maxObjects', DEFAULT_MAX_RAPTORQ_OBJECTS);
    this.#maxObjectBytes = positiveOption(options.maxObjectBytes, 'raptorq.maxObjectBytes', DEFAULT_MAX_RAPTORQ_OBJECT_BYTES);
    this.#maxBlocksPerObject = positiveOption(options.maxBlocksPerObject, 'raptorq.maxBlocksPerObject', DEFAULT_MAX_RAPTORQ_BLOCKS);
    this.#maxSymbolsPerObject = positiveOption(options.maxSymbolsPerObject, 'raptorq.maxSymbolsPerObject', DEFAULT_MAX_RAPTORQ_SYMBOLS);
    this.#onRecovered = options.onRecovered;
  }

  ingest(packet: RouteRaptorQPacket): void {
    let object: RouteRaptorQObject | undefined;
    try {
      if (packet.symbol.length === 0 || !Number.isSafeInteger(packet.sbn) || packet.sbn < 0 || packet.sbn > MAX_RFC6330_SBN ||
          packet.esi < 0 || packet.esi > MAX_RFC6330_ESI) return;
      const key = objectKey(packet);
      const now = performance.now();
      // Senders reuse TOIs: symbols this old belong to an earlier object and would corrupt the new one.
      for (const old of this.#objects.get(key) ?? []) {
        if (now - old.lastSymbolAt > MAX_RAPTORQ_SYMBOL_GAP_MS) this.#drop(old);
      }
      const attempts = this.#objects.get(key) ?? [];
      // The object's last source symbol can arrive short; it is decoded zero-padded, unless
      // all symbols so far have that size, so that it looks like the real one.
      if (packet.symbol.length < packet.symbolSize && packet.symbolSize <= 0xffff && packet.esi < packet.maxSbLen &&
          packet.sbn * packet.maxSbLen + packet.esi === Math.ceil(packet.transferLength / packet.symbolSize) - 1 &&
          packet.symbol.length === packet.transferLength - (packet.sbn * packet.maxSbLen + packet.esi) * packet.symbolSize &&
          (attempts.length === 0 || attempts.some((attempt) => attempt.symbolSize !== packet.symbol.length))) {
        const symbol = new Uint8Array(packet.symbolSize);
        symbol.set(packet.symbol);
        packet = { ...packet, symbol };
      }
      const declaredSize = packet.symbolSize;
      // The symbol bytes are the authoritative wire size. Older route.wasm
      // objects can retain the source FDT's ESLen while exposing a repair
      // symbol with its RaptorQ FTI size.
      if (packet.symbolSize !== packet.symbol.length) {
        packet = { ...packet, symbolSize: packet.symbol.length };
      }
      const geometry = raptorqGeometry(packet, {
        maxObjectBytes: this.#maxObjectBytes,
        maxBlocksPerObject: this.#maxBlocksPerObject,
        maxSymbolsPerObject: this.#maxSymbolsPerObject,
      });
      if (packet.sbn >= geometry.expectedBlocks || (geometry.maxNumEs > 0 && packet.esi >= geometry.maxNumEs)) return;
      // One symbol of another size than declared does not tell whether it or the declared size is wrong.
      // So each size collects its own symbols, and the first to decode is delivered.
      object = attempts.find((attempt) => sameGeometry(attempt, geometry));
      const undeclared = geometry.symbolSize !== declaredSize;
      // The first size always counts. Another shorter one counts only until a symbol of the full size
      // shows that it was truncated, a longer one until two or more symbols of another size outnumber it.
      // shortcut: two bad symbols of one size can still win, until the parser reports a size that can be trusted.
      const outvoted = geometry.symbolSize < declaredSize ? 0 : Math.max(object?.seen.size ?? 0, 1);
      if (undeclared && object !== attempts[0] && attempts.some((attempt) => attempt.symbolSize >= declaredSize && attempt.seen.size > outvoted)) return;
      if (!object) {
        // Such a symbol would be the whole object by itself, and nothing checks its bytes.
        if (attempts.length > 0 && undeclared && geometry.symbolSize >= geometry.transferLength) return;
        // All attempts of one TOI share its limits, so that wrong sizes cannot take more memory.
        const victim = attempts.length >= MAX_RAPTORQ_SIZES ? leastFilled(attempts) : undefined;
        const held = attempts.reduce((sum, attempt) => (attempt === victim ? sum : sum + decoderBytes(attempt)), 0);
        if (held > 0 && held + decoderBytes(geometry) > this.#maxObjectBytes) return;
        if (victim) this.#drop(victim);
        while (!this.#objects.has(key) && this.#objects.size >= this.#maxObjects) this.evictOldest();
        object = {
          ...geometry,
          key,
          tsi: packet.tsi,
          toi: packet.toi,
          dstIP: packet.dstIP,
          sourceIP: packet.sourceIP,
          codepoint: packet.codepoint,
          contentType: packet.contentType,
          contentLocation: packet.contentLocation,
          blocks: new Map(),
          seen: new Set(),
          lastSymbolAt: now,
        };
        this.#objects.set(key, [...(this.#objects.get(key) ?? []), object]);
      }
      object.lastSymbolAt = now;
      if (!object.contentLocation && packet.contentLocation) object.contentLocation = packet.contentLocation;
      if (!object.contentType && packet.contentType) object.contentType = packet.contentType;
      if (!object.sourceIP && packet.sourceIP) object.sourceIP = packet.sourceIP;
      object.codepoint = packet.codepoint;
      const packetKey = `${packet.sbn}:${packet.esi}`;
      if (object.seen.has(packetKey)) return;
      const live = this.#objects.get(key)!;
      if (live.reduce((sum, attempt) => sum + attempt.seen.size, 0) >= this.#maxSymbolsPerObject) {
        const victim = leastFilled(live);
        this.#drop(victim);
        if (victim === object) return;
      }
      object.seen.add(packetKey);
      let block = object.blocks.get(packet.sbn);
      if (!block) {
        if (packet.sbn >= object.expectedBlocks || object.blocks.size >= this.#maxBlocksPerObject) return;
        const byteLength = blockByteLength(object, packet.sbn);
        const sourceSymbols = Math.ceil(byteLength / object.symbolSize);
        block = {
          byteLength,
          sourceSymbols,
          readings: [{ decoder: makeBlockDecoder(this.#module, object, sourceSymbols), repairShift: 0 }],
          data: undefined,
          crc: undefined,
          received: sourceSymbols < object.maxSbLen && packet.blockCrc !== undefined ? [] : undefined,
        };
        object.blocks.set(packet.sbn, block);
      }
      if (block.data) return;
      if (block.received) {
        block.received.push({ esi: packet.esi, symbol: packet.symbol.slice() });
        block.crc = packet.blockCrc ?? block.crc;
      }
      block.data = feedBlock(block, block.readings, [packet]);
      // Repair of a short block can be numbered from MaxSbLen, as read so far, or from the block's
      // own symbol count. Packets do not say which, so only a decode that fits the CRC proves the second.
      // shortcut: repair without a CRC is always read the first way, until every repair symbol carries one.
      if (!block.data && block.crc !== undefined && block.received && block.received.length >= block.sourceSymbols) {
        const { received } = block;
        block.received = undefined;
        for (const repairShift of [object.maxSbLen - block.sourceSymbols, Infinity]) {
          const reading = { decoder: makeBlockDecoder(this.#module, object, block.sourceSymbols), repairShift };
          block.readings.push(reading);
          block.data = feedBlock(block, [reading], received);
          if (block.data) break;
        }
      }
      if (block.data) {
        for (const { decoder } of block.readings) decoder.free();
        block.readings = [];
        block.received = undefined;
      }
      if (object.blocks.size < object.expectedBlocks) return;
      for (let sbn = 0; sbn < object.expectedBlocks; sbn++) {
        if (!object.blocks.get(sbn)?.data) return;
      }
      const data = new Uint8Array(object.transferLength);
      for (let sbn = 0; sbn < object.expectedBlocks; sbn++) {
        const blockData = object.blocks.get(sbn)!.data!;
        data.set(blockData.subarray(0, Math.min(blockData.length, data.length - sbn * object.blockLength)), sbn * object.blockLength);
      }
      this.#drop(object);
      // Another transfer length is another object on a reused TOI, so it stays.
      for (const attempt of attempts) {
        if (attempt.transferLength !== object.transferLength) continue;
        this.#drop(attempt);
        // Sometimes only a symbol of another size carried these.
        object.contentLocation ||= attempt.contentLocation;
        object.contentType ||= attempt.contentType;
        object.sourceIP ||= attempt.sourceIP;
      }
      if (!object.contentLocation) return;
      const recovered: RouteObject = {
        tsi: object.tsi,
        toi: object.toi,
        codepoint: object.codepoint,
        integrity: 100,
        contentType: object.contentType,
        contentLocation: object.contentLocation,
        dstIP: object.dstIP,
        sourceIP: object.sourceIP,
        fecRecovered: true,
        data,
      };
      this.#onRecovered?.(recovered);
    } catch {
      // A malformed FTI/symbol must not take down the multicast byte listener.
      if (object) this.#drop(object);
    }
  }

  reset(key: string): void {
    for (const attempt of this.#objects.get(key) ?? []) this.#drop(attempt);
  }

  /** Frees one attempt and leaves the other sizes; does nothing if it is already gone. */
  #drop(object: RouteRaptorQObject): void {
    const attempts = this.#objects.get(object.key);
    if (!attempts?.includes(object)) return;
    if (attempts.length > 1) this.#objects.set(object.key, attempts.filter((attempt) => attempt !== object));
    else this.#objects.delete(object.key);
    for (const block of object.blocks.values()) {
      for (const { decoder } of block.readings) {
        try { decoder.free(); } catch { /* a failed decoder is already unusable */ }
      }
    }
  }

  evictOldest(): void {
    const key = this.#objects.keys().next().value;
    if (key !== undefined) this.reset(key);
  }

  dispose(): void {
    for (const key of [...this.#objects.keys()]) this.reset(key);
  }
}

function drain(exports: RouteWasmExports, onObject: (object: RouteObject) => void, missingIntegrity = 100): void {
  for (let remaining = exports.route_get_completed_count(); remaining > 0; remaining--) {
    try {
      const length = exports.route_pop_completed_len();
      const object: RouteObject = {
        tsi: uint64(exports.route_pop_completed_tsi()),
        toi: uint64(exports.route_pop_completed_toi()),
        codepoint: exports.route_pop_completed_codepoint(),
        integrity: exports.route_pop_completed_integrity?.() ?? missingIntegrity,
        contentType: readString(
          exports,
          exports.route_pop_completed_type?.(),
          exports.route_pop_completed_type_len?.(),
        ),
        contentLocation: readString(
          exports,
          exports.route_pop_completed_location?.(),
          exports.route_pop_completed_location_len?.(),
        ),
        data: copyBytes(exports, exports.route_pop_completed_data(), length),
        dstIP: readString(
          exports,
          exports.route_pop_completed_dstip?.(),
          exports.route_pop_completed_dstip_len?.(),
        ),
      };
      onObject(object);
    } finally {
      exports.route_pop_completed_advance();
    }
  }
}

/**
 * Bridges a `window.multicast` bytes subscription and route.wasm
 * into the fetch proxy. route.wasm's FDT `contentLocation` is the URL key, so
 * Shaka can consume DASH/HLS manifests and CMAF objects with its normal requests.
 */
export class RouteMabrSession {
  readonly #options: RouteMabrOptions;
  readonly #proxy: MabrRouteProxy;
  #subscriptions: Array<ByteSubscription & { unsubscribe(): Promise<void> | void }> = [];
  #listeners: Array<{ subscription: ByteSubscription; listener: (event: CustomEvent<ArrayBuffer>) => void }> = [];
  #raptorq: RouteRaptorQCollector | undefined;
  #endpointKeys = new Set<string>();
  #discovering = Promise.resolve();
  #discoveryPending = false;
  #lastSlsCount: number | undefined;
  #sessionGeneration = 0;
  #active = false;
  #manifestUrl: string | undefined;
  readonly #manifestWaiters = new Set<{
    resolve: (url: string) => void;
    reject: (error: Error) => void;
    timer?: ReturnType<typeof setTimeout>;
  }>();
  readonly #discoveries = new Set<AbortController>();

  constructor(options: RouteMabrOptions) {
    this.#proxy = new MabrRouteProxy(options);
    this.#options = options;
    if (options.raptorq) {
      this.#raptorq = new RouteRaptorQCollector({
        ...options.raptorq,
        onRecovered: (object) => {
          this.#ingest(object);
          options.raptorq?.onRecovered?.(object);
        },
      });
    }
    const ingress = options.ingress ?? 'tuner';
    const endpoints = options.slsEndpoint ? [options.slsEndpoint] : options.endpoints ?? (options.group && options.port != null ?
      [{group: options.group, port: options.port, ...(options.source ? {source: options.source} : {})}] : []);
    if ((options.standard ?? 'atsc3') === 'atsc3' && endpoints.length === 0 && !options.sltUrl) {
      throw new RangeError('group and port (or endpoints or sltUrl) are required for ATSC 3');
    }
    if (endpoints.some((endpoint) => typeof endpoint.group !== 'string' || endpoint.group.trim() === '' ||
        !Number.isInteger(endpoint.port) || endpoint.port < 1 || endpoint.port > 65535)) {
      throw new RangeError('ROUTE endpoints require a group and valid port');
    }
    if (endpoints.some((endpoint) => endpoint.source !== undefined &&
        (typeof endpoint.source !== 'string' || endpoint.source.trim() === ''))) {
      throw new RangeError('ROUTE endpoint source must be a nonempty string');
    }
    const endpointKeys = new Set<string>();
    for (const endpoint of endpoints) {
      const key = `${normalizeRouteSource(endpoint.source) ?? ''}\u0000${endpoint.group.trim()}\u0000${endpoint.port}`;
      if (endpointKeys.has(key)) throw new RangeError('ROUTE endpoints must be unique');
      endpointKeys.add(key);
    }
    if ((options.standard ?? 'atsc3') === 'atsc1' && ingress !== 'tuner') {
      throw new RangeError('ATSC1 is only valid with tuner ingress');
    }
    if (ingress === 'amt' && ((!options.relay && options.relayPort !== undefined) ||
        (options.relayPort !== undefined &&
          (!Number.isInteger(options.relayPort) || options.relayPort < 1 || options.relayPort > 65535)) ||
        (!options.relay && !options.source && !options.sltUrl &&
          !endpoints.some((endpoint) => normalizeRouteSource(endpoint.source))))) {
      throw new RangeError('AMT ingress requires relay+relayPort, or an SSM source for RFC 8777 DRIAD');
    }
  }

  get size(): number { return this.#proxy.size; }
  get cacheStats(): RouteCacheStats { return this.#proxy.stats; }
  /** The URL to load: the advertised manifest path resolved against the effective `baseUrl`. Set by `start()`. */
  get manifestUrl(): string | undefined { return this.#manifestUrl; }
  /** Wait for an SLS-derived manifest when it is not advertised by the SLT. */
  waitForManifest(timeoutMs = 10_000): Promise<string> {
    if (this.#manifestUrl) return Promise.resolve(this.#manifestUrl);
    if (!Number.isFinite(timeoutMs) || timeoutMs < 0) throw new RangeError('manifest timeout must be finite and non-negative');
    return new Promise((resolve, reject) => {
      const waiter = { resolve, reject, timer: undefined as ReturnType<typeof setTimeout> | undefined };
      waiter.timer = setTimeout(() => {
        this.#manifestWaiters.delete(waiter);
        reject(new Error(`ROUTE manifest was not received within ${timeoutMs}ms`));
      }, timeoutMs);
      this.#manifestWaiters.add(waiter);
    });
  }
  installFetch(): () => void { return this.#proxy.installFetch(); }
  /** The cached Response for a request, or undefined when the caller must use the network. */
  resolve(input: RequestInfo | URL, init?: RequestInit): Promise<Response | undefined> { return this.#proxy.resolve(input, init); }
  /** Record a manifest the player loaded over unicast as trusted; see `MabrRouteProxy.trustManifest`. */
  trustManifest(url: string, body: ArrayBuffer | ArrayBufferView): boolean { return this.#proxy.trustManifest(url, body); }
  inScope(url: string): boolean { return this.#proxy.inScope(url); }
  async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> { return this.#proxy.fetch(input, init); }

  async start(): Promise<void> {
    if (this.#subscriptions.length) return;
    const standard = this.#options.standard ?? 'atsc3';
    if (standard === 'atsc1') {
      throw new Error('ATSC1 raw MPEG-TS requires a host-provided route_process_ts feed; window.multicast exposes UDP bytes only');
    }
    const ingress = this.#options.ingress ?? 'tuner';
    let endpoints = this.#options.slsEndpoint ? [this.#options.slsEndpoint] : this.#options.endpoints ?? (this.#options.group && this.#options.port != null ?
      [{group: this.#options.group, port: this.#options.port, ...(this.#options.source ? {source: this.#options.source} : {})}] : []);
    if (endpoints.length === 0 && this.#options.sltUrl) {
      const discovery = new AbortController();
      this.#discoveries.add(discovery);
      try {
        const { sltUrl, sltGroup, serviceId } = this.#options;
        endpoints = [await discoverSlsEndpoint({ sltUrl, sltGroup, serviceId, signal: discovery.signal })];
        // stop() can land after the response arrived but before this resumes.
        discovery.signal.throwIfAborted();
      } finally {
        this.#discoveries.delete(discovery);
      }
    }
    if (endpoints.length === 0) throw new RangeError('group and port (or endpoints or sltUrl) are required for ATSC 3');
    this.#scopeManifest(endpoints);
    if (ingress === 'amt' && !this.#options.relay &&
        !endpoints.some((endpoint) => normalizeRouteSource(endpoint.source))) {
      throw new RangeError('AMT DRIAD requires an SSM source in the discovered SLT or SLS endpoint');
    }
    const exports = this.#options.wasm.exports;
    const discoverEndpoints = this.#options.discoverEndpoints ?? Boolean(this.#options.slsEndpoint || this.#options.sltUrl);
    const slsGroup = (this.#options.slsEndpoint?.group ?? endpoints[0]!.group).trim();
    // Some senders omit sIpAddr on rendition RS entries even though the SLS
    // leg has an SSM source. AMT DRIAD is source-based, so carry that source
    // onto those rendition joins instead of falling back to ASM.
    const slsSource = normalizeRouteSource(this.#options.slsEndpoint?.source ?? endpoints[0]?.source);
    const generation = ++this.#sessionGeneration;
    this.#lastSlsCount = undefined;
    const subscribeEndpoint = async (endpoint: RouteEndpoint): Promise<void> => {
      if (!this.#active || generation !== this.#sessionGeneration) return;
      const group = endpoint.group.trim();
      const source = normalizeRouteSource(endpoint.source) ??
        (ingress === 'amt' && !this.#options.relay ? slsSource : undefined);
      if (ingress === 'amt' && !this.#options.relay && !source) {
        throw new RangeError('AMT DRIAD requires an SSM source for every endpoint');
      }
      const endpointKey = `${source ?? ''}\u0000${group}\u0000${endpoint.port}`;
      if (this.#endpointKeys.has(endpointKey)) return;
      this.#endpointKeys.add(endpointKey);
      const common = {
        group,
        port: endpoint.port,
        consume: 'bytes' as const,
        ...(source ? { source } : {}),
      };
      const config: object = ingress === 'native'
        ? { ...common, origin: 'ip-multicast' }
        : ingress === 'amt'
          ? this.#options.relay
            ? { ...common, origin: 'amt', relay: this.#options.relay,
              relayPort: this.#options.relayPort ?? 2268 }
            : { ...common, origin: 'amt', discovery: 'driad' }
          : { ...common, origin: 'tuner', standard: 'atsc3', protocol: 'route' };
      try {
        const subscription = await this.#options.gateway.subscribe(config);
        if (!this.#active || generation !== this.#sessionGeneration) {
          await subscription.unsubscribe();
          return;
        }
        const listener = (event: CustomEvent<ArrayBuffer>) => {
          const payload = new Uint8Array(event.detail);
          const pointer = exports.route_get_buffer();
          const size = exports.route_get_buffer_size();
          const inputPointer = numberValue(pointer);
          if (size <= 0) throw new RangeError('route.wasm input buffer is unavailable');
          if (!exports.route_process_udp) throw new Error('route.wasm has no UDP entrypoint');
          const groupBytes = new TextEncoder().encode(group);
          const sourceBytes = source && exports.route_process_udp_with_source
            ? new TextEncoder().encode(source) : new Uint8Array();
          if (groupBytes.length + sourceBytes.length + payload.length > size) throw new RangeError('route packet exceeds route.wasm input buffer');
          const input = new Uint8Array(exports.memory.buffer, inputPointer, size);
          input.set(groupBytes, 0); input.set(sourceBytes, groupBytes.length); input.set(payload, groupBytes.length + sourceBytes.length);
          if (sourceBytes.length && exports.route_process_udp_with_source) {
            exports.route_process_udp_with_source(groupBytes.length, sourceBytes.length, endpoint.port, payload.length);
          } else {
            exports.route_process_udp(groupBytes.length, endpoint.port, payload.length);
          }
          drainRaptorQ(exports, this.#raptorq);
          drain(exports, (object) => this.#ingest(object), this.#options.transparent ? 0 : 100);
          this.#ingestManifest(exports);
          if (discoverEndpoints && group === slsGroup) {
            this.#queueSlsDiscovery(slsGroup, generation, exports, subscribeEndpoint);
          }
        };
        subscription.addEventListener('bytes', listener);
        this.#subscriptions.push(subscription);
        this.#listeners.push({subscription, listener});
      } catch (error) {
        this.#endpointKeys.delete(endpointKey);
        throw error;
      }
    };
    try {
      this.#active = true;
      for (const endpoint of endpoints) {
        await subscribeEndpoint(endpoint);
      }
    } catch (error) {
      await this.stop();
      throw error;
    }
  }

  /**
   * The sender labels objects with DS-root paths, so with no explicit
   * `baseUrl` or `scope` the base is the DS origin root and the cache answers
   * only the manifest's directory. Explicit options are used as given.
   */
  #scopeManifest(endpoints: RouteEndpoint[]): void {
    this.#manifestUrl = undefined;
    const advertised = endpoints.find((endpoint) => endpoint.manifestUrl)?.manifestUrl;
    if (!advertised) return;
    this.#scopeManifestLocation(advertised, true);
  }

  #scopeManifestLocation(advertised: string, allowPageBase = false): boolean {
    const pageBase = globalThis.location?.href ?? 'http://localhost/';
    const explicitScope = this.#options.baseUrl !== undefined || this.#options.scope !== undefined;
    if (!explicitScope && !this.#options.sltUrl && !allowPageBase) return false;
    if (this.#options.baseUrl === undefined && this.#options.scope === undefined) {
      let authority = pageBase;
      // A manifest learned from the multicast SLS has a DS-root relative
      // Content-Location. When SLT did not carry PresentationManifest, use
      // the public DS authority supplied for HTTP discovery.
      if (this.#options.sltUrl) {
        try { authority = `${new URL(this.#options.sltUrl, pageBase).origin}/`; } catch { /* use page origin */ }
      }
      const manifest = new URL(advertised, authority);
      if (this.#options.sltUrl && manifest.origin !== new URL(authority).origin) {
        throw new RangeError(`ROUTE manifest ${manifest.href} is outside the DS origin`);
      }
      const root = new URL('/', manifest).href;
      const scope = new URL('.', manifest).href;
      if (scope === root) {
        throw new RangeError(
          `ROUTE manifest ${manifest.href} is at the DS origin root; pass baseUrl and scope explicitly`,
        );
      }
      this.#proxy[rescope](root, scope);
      this.#setManifestUrl(manifest.href);
      return true;
    }
    const baseUrl = this.#options.baseUrl ?? pageBase;
    const scope = new URL('.', new URL(this.#options.scope ?? baseUrl, baseUrl)).href;
    // Content-Location values emitted by the sender are DS-root relative.
    // Resolve against the origin root first, then map that pathname onto the
    // caller's explicit player base exactly once. Resolving directly against
    // `baseUrl` would turn `nasa/iss/a/manifest.mpd` and
    // `https://player/mabr/` into `/mabr/mabr/nasa/...` below.
    const manifest = new URL(advertised, new URL('/', baseUrl));
    const manifestUrl = new URL(manifest.pathname.slice(1) + manifest.search, baseUrl).href;
    if (!manifestUrl.startsWith(scope)) {
      throw new RangeError(`ROUTE manifest ${manifestUrl} is outside the cache scope ${scope}`);
    }
    this.#setManifestUrl(manifestUrl);
    return true;
  }

  #setManifestUrl(url: string): void {
    this.#manifestUrl = url;
    for (const waiter of this.#manifestWaiters) {
      if (waiter.timer) clearTimeout(waiter.timer);
      waiter.resolve(url);
    }
    this.#manifestWaiters.clear();
  }

  #rejectManifestWaiters(error: Error): void {
    for (const waiter of this.#manifestWaiters) {
      if (waiter.timer) clearTimeout(waiter.timer);
      waiter.reject(error);
    }
    this.#manifestWaiters.clear();
  }

  async stop(): Promise<void> {
    for (const discovery of this.#discoveries) discovery.abort();
    this.#active = false;
    this.#sessionGeneration++;
    this.#rejectManifestWaiters(new Error('ROUTE session stopped before a manifest was received'));
    this.#lastSlsCount = undefined;
    this.#discoveryPending = false;
    if (!this.#subscriptions.length) {
      this.#endpointKeys.clear();
      this.#raptorq?.dispose();
      return;
    }
    const listeners = this.#listeners.splice(0);
    const subscriptions = this.#subscriptions.splice(0);
    this.#endpointKeys.clear();
    for (const {subscription, listener} of listeners) subscription.removeEventListener?.('bytes', listener);
    this.#raptorq?.dispose();
    await Promise.all(subscriptions.map((subscription) => subscription.unsubscribe()));
  }

  #queueSlsDiscovery(slsGroup: string, generation: number, exports: RouteWasmExports,
    subscribeEndpoint: (endpoint: RouteEndpoint) => Promise<void>): void {
    if (this.#discoveryPending) return;
    let slsCount: number | undefined;
    if (exports.route_get_sls_count) {
      try {
        slsCount = safeValue(exports.route_get_sls_count(), 'SLS count');
      } catch {
        return;
      }
      if (this.#lastSlsCount === slsCount) return;
    }
    this.#discoveryPending = true;
    this.#discovering = this.#discovering.then(async () => {
      if (!this.#active || generation !== this.#sessionGeneration) return;
      const count = exports.route_stsid_session_count?.() ?? 0;
      const read = exports.route_stsid_session;
      const readLen = exports.route_stsid_session_len;
      if (!read || !readLen || !Number.isSafeInteger(count) || count < 1) return;
      let failed = false;
      for (let index = 0; index < count; index++) {
        const raw = read(index);
        const value = readString(exports, raw, readLen());
        const [, group, portText, source, advertisedSls] = value.split('|');
        if (!group || advertisedSls !== slsGroup) continue;
        const port = Number(portText);
        if (!Number.isInteger(port) || port < 1 || port > 65535) continue;
        const normalizedSource = normalizeRouteSource(source);
        try {
          await subscribeEndpoint({group, port, ...(normalizedSource ? {source: normalizedSource} : {})});
        } catch {
          // Keep discovering the other renditions and retry this version later.
          failed = true;
        }
      }
      if (!failed && slsCount !== undefined) this.#lastSlsCount = slsCount;
    }).catch(() => { /* malformed or withdrawn SLS must not stop the SLS leg */ }).finally(() => {
      if (generation === this.#sessionGeneration) this.#discoveryPending = false;
    });
  }

  #ingest(object: RouteObject): void {
    if (object.integrity >= 100 && object.contentLocation) {
      this.#proxy.put({ url: object.contentLocation, data: object.data, contentType: object.contentType || undefined });
    } else this.#proxy.noteDrop(object.integrity < 100 ? 'integrity' : 'no-location');
    this.#options.onObject?.(object);
  }

  #ingestManifest(exports: RouteWasmExports): void {
    // New route.wasm builds retain every valid DASH/HLS SLS part. This is
    // needed when a service bundle carries an origin MPD before the player
    // presentation MPD (and its HLS playlists).
    const count = exports.route_sls_manifest_count?.() ?? 0;
    if (exports.route_sls_manifest && exports.route_sls_manifest_len &&
        exports.route_sls_manifest_location && exports.route_sls_manifest_location_len &&
        Number.isSafeInteger(count) && count > 0) {
      const manifests: Array<{ location: string; data: Uint8Array; rank?: number }> = [];
      // R1: under a transparent adapter a multicast-carried manifest location
      // never sets or widens the scope; only config or the HTTPS SLT does.
      const deriveManifest = !this.#options.transparent && !this.#manifestUrl && (this.#options.sltUrl !== undefined ||
        this.#options.baseUrl !== undefined || this.#options.scope !== undefined);
      for (let index = 0; index < count; index++) {
        const bodyPointer = exports.route_sls_manifest(index);
        const bodyLength = exports.route_sls_manifest_len();
        if (!Number.isSafeInteger(bodyLength) || bodyLength <= 0 || bodyLength > MAX_RESULT_BUFFER_BYTES) continue;
        if (bodyPointer === undefined) continue;
        const data = copyBytes(exports, bodyPointer, bodyLength);
        const location = readString(
          exports,
          exports.route_sls_manifest_location(index),
          exports.route_sls_manifest_location_len(),
        );
        if (location) {
          const isManifest = /\.(?:mpd|m3u8)(?:[?#].*)?$/i.test(location);
          if (isManifest) manifests.push({
            location,
            data,
            ...(deriveManifest ? { rank: manifestRank(location, data) } : {}),
          });
          // Cache non-manifest objects immediately. Manifest objects are put
          // after the preferred candidate has established the cache scope.
          if (!isManifest) {
            this.#proxy.put({ url: location, data });
          }
        }
      }
      if (deriveManifest && manifests.length > 0) {
        manifests.sort((left, right) => left.rank! - right.rank!);
        for (const candidate of manifests) {
          try {
            this.#scopeManifestLocation(candidate.location);
            break;
          } catch {
            // A root-scoped or malformed candidate must not hide a usable
            // lower-ranked DASH/HLS presentation manifest.
          }
        }
      }
      for (const manifest of manifests) this.#proxy.put({ url: manifest.location, data: manifest.data });
      return;
    }
    if (!exports.route_get_mpd || !exports.route_get_mpd_len ||
        !exports.route_get_mpd_location || !exports.route_get_mpd_location_len) return;
    const location = readString(exports, exports.route_get_mpd_location(), exports.route_get_mpd_location_len());
    // route_get_mpd() copies into route.wasm's fixed 1 MiB result buffer while
    // route_get_mpd_len() reports the uncapped source length.
    const length = exports.route_get_mpd_len();
    if (!location || !Number.isSafeInteger(length) || length <= 0 || length > MAX_RESULT_BUFFER_BYTES) return;
    const data = copyBytes(exports, exports.route_get_mpd(), length);
    this.#proxy.put({ url: location, data });
  }
}

export function createRouteMabrSession(options: RouteMabrOptions): RouteMabrSession {
  return new RouteMabrSession(options);
}
