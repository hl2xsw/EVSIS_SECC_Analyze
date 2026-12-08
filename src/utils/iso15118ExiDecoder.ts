/**
 * Lightweight, high-throughput ISO 15118-2 EXI + SDP + SLAC binary frame decoder
 * for EVSIS SECC v0.0.12 raw hex logs (when `.v2g_parse(0)` is enabled).
 */

export interface DecodedExiFrame {
  protocol: 'ISO1' | 'SDP' | 'APP' | 'SLAC';
  messageName: string;
  direction?: 'RX' | 'TX';
  sessionId?: string;
  evccId?: string;
  evseId?: string;
  responseCode?: string;
  evseProcessing?: 'Finished' | 'Ongoing';
  chargeProgress?: 'Start' | 'Stop' | 'Renegotiate';
  chargingSession?: 'Terminate' | 'Pause';
  evseNotification?: 'None' | 'StopCharging' | 'ReNegotiation';
  rcd?: boolean;
  // Decoded ISO 15118-2 PhysicalValues
  evseNominalVoltage?: number;
  evseMaxCurrent?: number;
  evMaxVoltage?: number;
  evMaxCurrent?: number;
  evMinCurrent?: number;
  eAmountKwh?: number;
  pMaxKw?: number;
  // VAS Service details
  vasServiceId?: number;
  vasServiceName?: string;
  vasProtocol?: string;
  vasIp?: string;
  vasPort?: number;
  vasIntervalSec?: number;
  // SDP details
  sdpSecurity?: 'TLS' | 'NO_TLS';
  sdpTransport?: 'TCP' | 'UDP';
  sdpSeccIp?: string;
  sdpSeccPort?: number;
  // Human-readable decoded summary
  summary: string;
}

const BODY_ELEMENTS = [
  'AuthorizationReq',
  'AuthorizationRes',
  'BodyElement',
  'CableCheckReq',
  'CableCheckRes',
  'CertificateInstallationReq',
  'CertificateInstallationRes',
  'CertificateUpdateReq',
  'CertificateUpdateRes',
  'ChargeParameterDiscoveryReq',
  'ChargeParameterDiscoveryRes',
  'ChargingStatusReq',
  'ChargingStatusRes',
  'CurrentDemandReq',
  'CurrentDemandRes',
  'MeteringReceiptReq',
  'MeteringReceiptRes',
  'PaymentDetailsReq',
  'PaymentDetailsRes',
  'PaymentServiceSelectionReq',
  'PaymentServiceSelectionRes',
  'PowerDeliveryReq',
  'PowerDeliveryRes',
  'PreChargeReq',
  'PreChargeRes',
  'ServiceDetailReq',
  'ServiceDetailRes',
  'ServiceDiscoveryReq',
  'ServiceDiscoveryRes',
  'SessionSetupReq',
  'SessionSetupRes',
  'SessionStopReq',
  'SessionStopRes',
  'WeldingDetectionReq',
  'WeldingDetectionRes',
] as const;

const RESP_CODES = [
  'OK',
  'OK_NewSessionEstablished',
  'OK_OldSessionJoined',
  'OK_CertificateExpiresSoon',
  'FAILED',
  'FAILED_SequenceError',
  'FAILED_ServiceIDInvalid',
  'FAILED_UnknownSession',
  'FAILED_ServiceSelectionInvalid',
  'FAILED_PaymentSelectionInvalid',
  'FAILED_CertificateExpired',
  'FAILED_SignatureError',
  'FAILED_NoCertificateAvailable',
  'FAILED_CertChainError',
  'FAILED_ChallengeInvalid',
  'FAILED_ContractCanceled',
  'FAILED_WrongChargeParameter',
  'FAILED_PowerDeliveryNotApplied',
  'FAILED_TariffSelectionInvalid',
  'FAILED_ChargingProfileInvalid',
  'FAILED_MeteringSignatureNotValid',
  'FAILED_NoChargeServiceSelected',
  'FAILED_WrongEnergyTransferMode',
  'FAILED_ContactorError',
  'FAILED_CertificateNotAllowedAtThisLocation',
  'FAILED_CertificateRevoked',
] as const;

const UNIT_SYMBOLS = ['h', 'm', 's', 'A', 'V', 'W', 'Wh'] as const;

class HexBitReader {
  private bytes: Uint8Array;
  public bitPos = 0;

  constructor(hex: string) {
    const clean = hex.length % 2 === 0 ? hex : `${hex}0`;
    const len = clean.length >> 1;
    this.bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      this.bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
    }
  }

  get totalBits(): number {
    return this.bytes.length * 8;
  }

  get remainingBits(): number {
    return Math.max(0, this.totalBits - this.bitPos);
  }

  readBits(n: number): number {
    let val = 0;
    for (let i = 0; i < n; i++) {
      const byteIdx = this.bitPos >> 3;
      const bitIdx = 7 - (this.bitPos & 7);
      const bit = byteIdx < this.bytes.length ? (this.bytes[byteIdx] >> bitIdx) & 1 : 0;
      val = (val << 1) | bit;
      this.bitPos++;
    }
    return val;
  }

  readUInt(): number {
    let val = 0;
    let shift = 0;
    let guard = 0;
    while (this.remainingBits >= 8 && guard < 6) {
      const b = this.readBits(8);
      val += (b & 0x7f) * Math.pow(2, shift);
      if ((b & 0x80) === 0) break;
      shift += 7;
      guard++;
    }
    return val;
  }

  readSignedInt(): number {
    if (this.remainingBits < 9) return 0;
    const sign = this.readBits(1);
    const mag = this.readUInt();
    return sign ? -(mag + 1) : mag;
  }

  readBytesHex(len: number): string {
    let out = '';
    for (let i = 0; i < len && this.remainingBits >= 8; i++) {
      out += this.readBits(8).toString(16).padStart(2, '0').toUpperCase();
    }
    return out;
  }

  readString(): string | null {
    const len = this.readUInt();
    if (len < 2 || len > 128) return null;
    const count = len - 2;
    let s = '';
    for (let i = 0; i < count && this.remainingBits >= 8; i++) {
      const code = this.readUInt();
      if (code >= 32 && code <= 126) {
        s += String.fromCharCode(code);
      }
    }
    return s;
  }

  remainingBinary(): string {
    const saved = this.bitPos;
    let s = '';
    while (this.bitPos < this.totalBits) {
      s += this.readBits(1) ? '1' : '0';
    }
    this.bitPos = saved;
    return s;
  }
}

interface ScannedPV {
  bitOffset: number;
  unit: string;
  mult: number;
  raw: number;
  scaled: number;
}

/**
 * Scans OpenV2G ISO 15118-2 PhysicalValueType bit blocks inside a body bitstring.
 * Verified pattern: 000 + mult(3b, offset -3) + 00 + unit(4b, 0..6) + 000 + sign(1b) + LEB128(value)
 */
function scanPhysicalValues(bits: string, allowedUnits: Set<string>): ScannedPV[] {
  const results: ScannedPV[] = [];
  for (let i = 0; i <= bits.length - 24; i++) {
    if (
      bits[i] === '0' &&
      bits[i + 1] === '0' &&
      bits[i + 2] === '0' &&
      bits[i + 6] === '0' &&
      bits[i + 7] === '0' &&
      bits[i + 12] === '0' &&
      bits[i + 13] === '0' &&
      bits[i + 14] === '0'
    ) {
      const m = parseInt(bits.slice(i + 3, i + 6), 2) - 3;
      const u = parseInt(bits.slice(i + 8, i + 12), 2);
      if (m < -3 || m > 3 || u < 0 || u >= UNIT_SYMBOLS.length) continue;
      const unit = UNIT_SYMBOLS[u];
      if (!allowedUnits.has(unit)) continue;

      const sign = bits[i + 15] === '1';
      let pos = i + 16;
      let val = 0;
      let shift = 0;
      let valid = false;
      while (pos + 8 <= bits.length) {
        const b = parseInt(bits.slice(pos, pos + 8), 2);
        pos += 8;
        val += (b & 0x7f) * Math.pow(2, shift);
        if ((b & 0x80) === 0) {
          valid = true;
          break;
        }
        shift += 7;
        if (shift > 14) break;
      }
      if (!valid) continue;
      const raw = sign ? -(val + 1) : val;
      if (raw < 0) continue;
      const scaled = Number((raw * Math.pow(10, m)).toFixed(3));
      // Sanity filter by unit
      if (unit === 'V' && (scaled < 50 || scaled > 1000)) continue;
      if (unit === 'A' && (scaled < 1 || scaled > 500)) continue;
      if (unit === 'W' && (scaled < 100 || scaled > 350000)) continue;
      if (unit === 'Wh' && (scaled < 100 || scaled > 200000)) continue;
      results.push({ bitOffset: i, unit, mult: m, raw, scaled });
      i = pos - 1;
    }
  }
  return results;
}

/**
 * Extracts readable ASCII tokens across all 8 bit-shifts (for EXI bit-packed strings
 * like EVSEID, VAS ServiceName, TCP Socket IPv6, Protocol, Port, Interval).
 */
function extractShiftedAscii(hex: string): string[] {
  const clean = hex.length % 2 === 0 ? hex : `${hex}0`;
  const len = clean.length >> 1;
  const buf = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    buf[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  const tokens: string[] = [];
  for (let shift = 0; shift < 8; shift++) {
    let s = '';
    for (let i = 0; i < buf.length - 1; i++) {
      const b = ((buf[i] << shift) | (buf[i + 1] >> (8 - shift))) & 0xff;
      s += b >= 32 && b <= 126 ? String.fromCharCode(b) : '\0';
    }
    for (const part of s.split('\0')) {
      if (part.length >= 4) tokens.push(part);
    }
  }
  return tokens;
}

function decodeSignedAfterPattern(bits: string, asciiNeedle: string, bitSkip = 4): number | null {
  let pat = '';
  for (let i = 0; i < asciiNeedle.length; i++) {
    pat += asciiNeedle.charCodeAt(i).toString(2).padStart(8, '0');
  }
  const idx = bits.indexOf(pat);
  if (idx === -1) return null;
  const start = idx + pat.length + bitSkip;
  if (start + 9 > bits.length) return null;
  const sign = bits[start] === '1';
  let pos = start + 1;
  let val = 0;
  let shift = 0;
  while (pos + 8 <= bits.length) {
    const b = parseInt(bits.slice(pos, pos + 8), 2);
    pos += 8;
    val += (b & 0x7f) * Math.pow(2, shift);
    if ((b & 0x80) === 0) {
      return sign ? -(val + 1) : val;
    }
    shift += 7;
    if (shift > 21) return null;
  }
  return null;
}

// Memoization cache: real EVSIS logs repeat identical ChargingStatusReq/Res >100,000 times.
const EXI_DECODE_CACHE = new Map<string, DecodedExiFrame | null>();
const MAX_CACHE_ENTRIES = 4096;

export function clearExiDecoderCache(): void {
  EXI_DECODE_CACHE.clear();
}

function decodeSdpHex(hex: string): DecodedExiFrame | null {
  if (hex.length < 20) return null;
  const payloadType = parseInt(hex.slice(4, 8), 16);
  if (payloadType === 0x9000) {
    const secByte = parseInt(hex.slice(16, 18), 16);
    const transByte = parseInt(hex.slice(18, 20), 16);
    const sdpSecurity = secByte === 0x00 ? 'TLS' : 'NO_TLS';
    const sdpTransport = transByte === 0x00 ? 'TCP' : 'UDP';
    return {
      protocol: 'SDP',
      messageName: 'SDPReq',
      sdpSecurity,
      sdpTransport,
      summary: `SDPReq (${sdpSecurity}, ${sdpTransport})`,
    };
  }
  if (payloadType === 0x9001 && hex.length >= 56) {
    const ipParts: string[] = [];
    for (let i = 16; i < 48; i += 4) {
      ipParts.push(hex.slice(i, i + 4).toLowerCase());
    }
    const sdpSeccIp = ipParts.join(':');
    const sdpSeccPort = parseInt(hex.slice(48, 52), 16);
    const secByte = parseInt(hex.slice(52, 54), 16);
    const transByte = parseInt(hex.slice(54, 56), 16);
    const sdpSecurity = secByte === 0x00 ? 'TLS' : 'NO_TLS';
    const sdpTransport = transByte === 0x00 ? 'TCP' : 'UDP';
    return {
      protocol: 'SDP',
      messageName: 'SDPRes',
      sdpSeccIp,
      sdpSeccPort,
      sdpSecurity,
      sdpTransport,
      summary: `SDPRes (${sdpSeccIp}:${sdpSeccPort}, ${sdpSecurity}/${sdpTransport})`,
    };
  }
  return null;
}

function decodeAppProtocolHex(hex: string, direction?: 'RX' | 'TX'): DecodedExiFrame {
  if (direction === 'TX' || hex.length <= 12) {
    const br = new HexBitReader(hex);
    br.readBits(8); // 0x80
    // supportedAppProtocolRes: ResponseCode 2 bits (0=OK_SuccessfulNegotiation, 1=OK_MinorDeviation, 2=Failed_NoNegotiation)
    const rcCode = br.remainingBits >= 6 ? br.readBits(4) : 0;
    const responseCode =
      rcCode === 2 ? 'FAILED_NoNegotiation' : 'OK_SuccessfulNegotiation';
    return {
      protocol: 'APP',
      messageName: 'supportedAppProtocolRes',
      responseCode,
      summary: `supportedAppProtocolRes (${responseCode})`,
    };
  }
  const ascii = extractShiftedAscii(hex).join(' ');
  const protocols: string[] = [];
  if (/din:70121/i.test(ascii)) protocols.push('DIN 70121');
  if (/iso:15118:2:2013/i.test(ascii)) protocols.push('ISO 15118-2');
  if (/iso:15118:20/i.test(ascii)) protocols.push('ISO 15118-20');
  return {
    protocol: 'APP',
    messageName: 'supportedAppProtocolReq',
    summary: `supportedAppProtocolReq (${protocols.join(', ') || 'V2G AppProtocol'})`,
  };
}

function decodeIso1ExiHex(hex: string): DecodedExiFrame | null {
  if (hex.length < 22) return null;
  const br = new HexBitReader(hex);
  const exiHdr = br.readBits(8);
  if (exiHdr !== 0x80) return null;
  const docElem = br.readBits(6);
  if (docElem !== 38) return null; // V2G_Message in ISO 15118-2 DocContent
  br.readBits(4); // SE(Header), SE(SessionID), CH
  const sessLen = br.readUInt();
  if (sessLen > 16 || br.remainingBits < sessLen * 8 + 10) return null;
  const sessionId = br.readBytesHex(sessLen);
  br.readBits(4); // EE(Header) + SE(Body)
  const bodyChoice = br.readBits(6);
  const messageName = BODY_ELEMENTS[bodyChoice];
  if (!messageName) return null;

  const restBits = br.remainingBinary();
  const frame: DecodedExiFrame = {
    protocol: 'ISO1',
    messageName,
    sessionId,
    summary: messageName,
  };

  if (messageName === 'SessionSetupReq') {
    br.readBits(2);
    const evccLen = br.readUInt();
    if (evccLen >= 1 && evccLen <= 8) {
      frame.evccId = br.readBytesHex(evccLen);
      frame.summary = `SessionSetupReq (EVCCID=${frame.evccId})`;
    }
    return frame;
  }

  if (messageName === 'SessionSetupRes') {
    br.readBits(2);
    frame.responseCode = RESP_CODES[br.readBits(5)] ?? 'OK';
    // EVSEID string follows 3-bit padding (bit offset 10 from body start)
    const strReader = new HexBitReader(hex);
    strReader.bitPos = br.bitPos + 3;
    const evseId = strReader.readString();
    if (evseId && /^[A-Za-z0-9*_-]{4,37}$/.test(evseId)) {
      frame.evseId = evseId;
    }
    frame.summary = `SessionSetupRes (${frame.responseCode}${frame.evseId ? `, EVSEID=${frame.evseId}` : ''})`;
    return frame;
  }

  if (messageName === 'ServiceDiscoveryRes') {
    br.readBits(2);
    frame.responseCode = RESP_CODES[br.readBits(5)] ?? 'OK';
    const tokens = extractShiftedAscii(hex);
    const vasTok = tokens.find((t) => /battery|vas/i.test(t));
    if (vasTok) {
      frame.vasServiceName = vasTok.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '').trim();
    }
    frame.summary = `ServiceDiscoveryRes (${frame.responseCode}${frame.vasServiceName ? `, VAS="${frame.vasServiceName}"` : ''})`;
    return frame;
  }

  if (messageName === 'ServiceDetailReq') {
    br.readBits(2);
    const svcId = br.readUInt();
    if (svcId > 0 && svcId <= 65535) {
      frame.vasServiceId = svcId;
    }
    frame.summary = `ServiceDetailReq (ServiceID=${frame.vasServiceId ?? '?'})`;
    return frame;
  }

  if (messageName === 'ServiceDetailRes') {
    br.readBits(2);
    frame.responseCode = RESP_CODES[br.readBits(5)] ?? 'OK';
    const tokens = extractShiftedAscii(hex);
    const protoTok = tokens.find((t) => /TCP Socket|UDP|TLS/i.test(t));
    const ipTok = tokens.find((t) => /[0-9a-f]{4}:[0-9a-f]{4}:[0-9a-f]{4}:/i.test(t));
    if (protoTok) {
      const m = protoTok.match(/(TCP Socket|UDP Socket|TLS)/i);
      if (m) frame.vasProtocol = m[1];
    }
    if (ipTok) {
      const m = ipTok.match(/([0-9a-f]{4}(?::[0-9a-f]{4}){7})/i);
      if (m) frame.vasIp = m[1];
    }
    const port = decodeSignedAfterPattern(restBits, 'Port', 4);
    if (port !== null && port > 0 && port <= 65535) frame.vasPort = port;
    const interval = decodeSignedAfterPattern(restBits, 'Interval', 4);
    if (interval !== null && interval > 0 && interval <= 3600) frame.vasIntervalSec = interval;
    frame.summary = `ServiceDetailRes (${frame.responseCode}${frame.vasProtocol ? `, ${frame.vasProtocol}` : ''}${frame.vasPort ? `:${frame.vasPort}` : ''}${frame.vasIntervalSec ? `, ${frame.vasIntervalSec}s` : ''})`;
    return frame;
  }

  if (messageName === 'PaymentServiceSelectionRes' || messageName === 'SessionStopRes') {
    br.readBits(2);
    frame.responseCode = RESP_CODES[br.readBits(5)] ?? 'OK';
    frame.summary = `${messageName} (${frame.responseCode})`;
    return frame;
  }

  if (messageName === 'AuthorizationRes') {
    br.readBits(2);
    frame.responseCode = RESP_CODES[br.readBits(5)] ?? 'OK';
    br.readBits(3);
    frame.evseProcessing = br.readBits(1) === 1 ? 'Ongoing' : 'Finished';
    frame.summary = `AuthorizationRes (${frame.responseCode}, ${frame.evseProcessing})`;
    return frame;
  }

  if (messageName === 'ChargeParameterDiscoveryReq') {
    const pvs = scanPhysicalValues(restBits, new Set(['V', 'A', 'Wh']));
    const vPv = pvs.find((p) => p.unit === 'V');
    const aPvs = pvs.filter((p) => p.unit === 'A');
    const whPv = pvs.find((p) => p.unit === 'Wh');
    if (vPv) frame.evMaxVoltage = vPv.scaled;
    if (aPvs.length >= 1) frame.evMaxCurrent = aPvs[0].scaled;
    if (aPvs.length >= 2) frame.evMinCurrent = aPvs[1].scaled;
    if (whPv) frame.eAmountKwh = Number((whPv.scaled / 1000).toFixed(2));
    const parts: string[] = [];
    if (frame.evMaxVoltage) parts.push(`EVMaxV=${frame.evMaxVoltage}V`);
    if (frame.evMaxCurrent) parts.push(`EVMaxI=${frame.evMaxCurrent}A`);
    if (frame.evMinCurrent) parts.push(`EVMinI=${frame.evMinCurrent}A`);
    if (frame.eAmountKwh) parts.push(`EAmount=${frame.eAmountKwh}kWh`);
    frame.summary = `ChargeParameterDiscoveryReq (${parts.join(', ') || 'AC'})`;
    return frame;
  }

  if (messageName === 'ChargeParameterDiscoveryRes') {
    br.readBits(2);
    frame.responseCode = RESP_CODES[br.readBits(5)] ?? 'OK';
    // Bit 11 from body start is EVSEProcessing (1=Ongoing, 0=Finished)
    frame.evseProcessing = restBits[11] === '1' ? 'Ongoing' : 'Finished';
    const pvs = scanPhysicalValues(restBits, new Set(['V', 'A', 'W']));
    const vPv = pvs.find((p) => p.unit === 'V');
    const aPv = pvs.find((p) => p.unit === 'A');
    const wPv = pvs.find((p) => p.unit === 'W');
    if (vPv) frame.evseNominalVoltage = vPv.scaled;
    if (aPv) frame.evseMaxCurrent = aPv.scaled;
    if (wPv) frame.pMaxKw = Number((wPv.scaled / 1000).toFixed(2));
    const parts = [frame.responseCode, frame.evseProcessing];
    if (frame.evseNominalVoltage) parts.push(`NomV=${frame.evseNominalVoltage}V`);
    if (frame.evseMaxCurrent) parts.push(`MaxI=${frame.evseMaxCurrent}A`);
    if (frame.pMaxKw) parts.push(`PMax=${frame.pMaxKw}kW`);
    frame.summary = `ChargeParameterDiscoveryRes (${parts.join(', ')})`;
    return frame;
  }

  if (messageName === 'PowerDeliveryReq') {
    br.readBits(2);
    const cp = br.readBits(2);
    frame.chargeProgress = cp === 0 ? 'Start' : cp === 1 ? 'Stop' : 'Renegotiate';
    frame.summary = `PowerDeliveryReq (ChargeProgress=${frame.chargeProgress})`;
    return frame;
  }

  if (messageName === 'PowerDeliveryRes') {
    br.readBits(2);
    frame.responseCode = RESP_CODES[br.readBits(5)] ?? 'OK';
    frame.summary = `PowerDeliveryRes (${frame.responseCode})`;
    return frame;
  }

  if (messageName === 'ChargingStatusRes') {
    br.readBits(2);
    frame.responseCode = RESP_CODES[br.readBits(5)] ?? 'OK';
    const strReader = new HexBitReader(hex);
    strReader.bitPos = br.bitPos + 3;
    const evseId = strReader.readString();
    if (evseId && /^[A-Za-z0-9*_-]{4,37}$/.test(evseId)) {
      frame.evseId = evseId;
    }
    const pvs = scanPhysicalValues(restBits, new Set(['A', 'V', 'W']));
    const aPv = pvs.find((p) => p.unit === 'A');
    if (aPv) frame.evseMaxCurrent = aPv.scaled;
    frame.summary = `ChargingStatusRes (${frame.responseCode}${frame.evseMaxCurrent ? `, EVSEMaxI=${frame.evseMaxCurrent}A` : ''})`;
    return frame;
  }

  if (messageName === 'SessionStopReq') {
    br.readBits(2);
    frame.chargingSession = br.readBits(1) === 0 ? 'Terminate' : 'Pause';
    frame.summary = `SessionStopReq (${frame.chargingSession})`;
    return frame;
  }

  return frame;
}

/**
 * Decodes `[ISO1?<hex>]`, `[SDP?<hex>]`, `[APP?<hex>]` frames embedded in EVSIS SECC log lines.
 */
export function decodeEvsisBinaryTag(
  protocol: 'ISO1' | 'SDP' | 'APP',
  hex: string,
  direction?: 'RX' | 'TX',
): DecodedExiFrame | null {
  const cacheKey = `${protocol}:${direction ?? ''}:${hex}`;
  const cached = EXI_DECODE_CACHE.get(cacheKey);
  if (cached !== undefined) return cached;

  let decoded: DecodedExiFrame | null = null;
  try {
    if (protocol === 'ISO1') {
      decoded = decodeIso1ExiHex(hex);
    } else if (protocol === 'SDP') {
      decoded = decodeSdpHex(hex);
    } else if (protocol === 'APP') {
      decoded = decodeAppProtocolHex(hex, direction);
    }
  } catch {
    decoded = null;
  }

  if (EXI_DECODE_CACHE.size >= MAX_CACHE_ENTRIES) {
    EXI_DECODE_CACHE.clear();
  }
  EXI_DECODE_CACHE.set(cacheKey, decoded);
  return decoded;
}
