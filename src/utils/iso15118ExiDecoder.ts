/**
 * Lightweight, high-throughput ISO 15118-2 & DIN SPEC 70121 EXI + SDP + SLAC binary frame decoder
 * for EVSIS SECC raw hex logs (when `.v2g_parse(0)` is enabled).
 */

export interface DecodedExiFrame {
  protocol: 'ISO1' | 'DIN' | 'SDP' | 'APP' | 'SLAC';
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
  // Decoded ISO 15118-2 / DIN 70121 PhysicalValues & DC Telemetry
  soc?: number;
  evErrorCode?: number;
  evErrorName?: string;
  evseStatusCode?: string;
  evTargetVoltage?: number;
  evTargetCurrent?: number;
  evsePresentVoltage?: number;
  evsePresentCurrent?: number;
  evseNominalVoltage?: number;
  evseMaxVoltage?: number;
  evseMaxCurrent?: number;
  evseMaxPowerKw?: number;
  evMaxVoltage?: number;
  evMaxCurrent?: number;
  evMinCurrent?: number;
  eAmountKwh?: number;
  pMaxKw?: number;
  remainingTimeToFullSec?: number;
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

// DIN SPEC 70121:2014 EXI BodyElement substitution group order (OpenV2G dinEXIDatatypes)
const DIN_BODY_ELEMENTS = [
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
  'ContractAuthenticationReq',
  'ContractAuthenticationRes',
  'CurrentDemandReq',
  'CurrentDemandRes',
  'MeteringReceiptReq',
  'MeteringReceiptRes',
  'PaymentDetailsReq',
  'PaymentDetailsRes',
  'PowerDeliveryReq',
  'PowerDeliveryRes',
  'PreChargeReq',
  'PreChargeRes',
  'ServiceDetailReq',
  'ServiceDetailRes',
  'ServiceDiscoveryReq',
  'ServiceDiscoveryRes',
  'ServicePaymentSelectionReq',
  'ServicePaymentSelectionRes',
  'SessionSetupReq',
  'SessionSetupRes',
  'SessionStopReq',
  'SessionStopRes',
  'WeldingDetectionReq',
  'WeldingDetectionRes',
] as const;

const DIN_DC_EV_ERROR_CODES = [
  'NO_ERROR',
  'FAILED_RESSTemperatureInhibit',
  'FAILED_EVShiftPosition',
  'FAILED_ChargerConnectorLockFault',
  'FAILED_EVRESSMalfunction',
  'FAILED_ChargingCurrentdifferential',
  'FAILED_ChargingVoltageOutOfRange',
  'Reserved_A',
  'Reserved_B',
  'Reserved_C',
  'FAILED_ChargingSystemIncompatibility',
  'NoData',
] as const;

const DIN_DC_EVSE_STATUS_CODES = [
  'EVSE_NotReady',
  'EVSE_Ready',
  'EVSE_Shutdown',
  'EVSE_UtilityInterruptEvent',
  'EVSE_IsolationMonitoringActive',
  'EVSE_EmergencyShutdown',
  'EVSE_Malfunction',
  'Reserved_8',
  'Reserved_9',
  'Reserved_A',
  'Reserved_B',
  'Reserved_C',
] as const;

const DIN_UNIT_SYMBOLS = ['h', 'm', 's', 'A', 'Ah', 'V', 'VA', 'W', 'W_s', 'Wh'] as const;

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

interface DinPhysicalValue {
  mult: number;
  unit: string | null;
  raw: number;
  scaled: number;
}

/**
 * Reads an OpenV2G DIN SPEC 70121 PhysicalValueType from a non-strict EXI stream
 * (after SE(element) has been consumed).
 */
function readDinPhysicalValue(br: HexBitReader): DinPhysicalValue | null {
  if (br.remainingBits < 16) return null;
  if (br.readBits(1) !== 0) return null; // SE(Multiplier)
  if (br.readBits(1) !== 0) return null; // CH(Multiplier)
  const mult = br.readBits(3) - 3;
  if (br.readBits(1) !== 0) return null; // EE(Multiplier)

  const nextProd = br.readBits(2); // 0=SE(Unit), 1=SE(Value)
  let unit: string | null = null;
  if (nextProd === 0) {
    if (br.readBits(1) !== 0) return null; // CH(Unit)
    const uIdx = br.readBits(4);
    unit = DIN_UNIT_SYMBOLS[uIdx] ?? null;
    if (br.readBits(1) !== 0) return null; // EE(Unit)
    if (br.readBits(1) !== 0) return null; // SE(Value)
  } else if (nextProd !== 1) {
    return null;
  }

  if (br.readBits(1) !== 0) return null; // CH(Value)
  const raw = br.readSignedInt();
  if (br.readBits(1) !== 0) return null; // EE(Value)
  if (br.readBits(1) !== 0) return null; // EE(PhysicalValueType)
  return {
    mult,
    unit,
    raw,
    scaled: Number((raw * Math.pow(10, mult)).toFixed(3)),
  };
}

interface DinDcEvStatus {
  evReady: boolean;
  evErrorCode: number;
  evErrorName: string;
  soc: number;
}

function readDinDcEvStatus(br: HexBitReader): DinDcEvStatus | null {
  if (br.remainingBits < 22) return null;
  br.readBits(1); // SE(EVReady)
  br.readBits(1); // CH
  const evReady = br.readBits(1) === 1;
  br.readBits(1); // EE

  let next = br.readBits(2); // 0=EVCabinConditioning, 1=EVRESSConditioning, 2=EVErrorCode
  if (next === 0) {
    br.readBits(1); // CH
    br.readBits(1); // bool
    br.readBits(1); // EE
    next = br.readBits(2); // 0=EVRESSConditioning, 1=EVErrorCode
    if (next === 0) {
      br.readBits(1); // CH
      br.readBits(1); // bool
      br.readBits(1); // EE
      br.readBits(1); // SE(EVErrorCode)
    }
  } else if (next === 1) {
    br.readBits(1); // CH
    br.readBits(1); // bool
    br.readBits(1); // EE
    br.readBits(1); // SE(EVErrorCode)
  }

  br.readBits(1); // CH(EVErrorCode)
  const evErrorCode = br.readBits(4);
  br.readBits(1); // EE(EVErrorCode)

  br.readBits(1); // SE(EVRESSSOC)
  br.readBits(1); // CH(EVRESSSOC)
  const soc = br.readBits(7); // percentValueType (0..100) => 7-bit EXI unsigned integer
  br.readBits(1); // EE(EVRESSSOC)
  br.readBits(1); // EE(DC_EVStatus)

  return {
    evReady,
    evErrorCode,
    evErrorName: DIN_DC_EV_ERROR_CODES[evErrorCode] ?? `EV_ERR_${evErrorCode}`,
    soc: soc >= 0 && soc <= 100 ? soc : -1,
  };
}

interface DinDcEvseStatus {
  notifMaxDelay: number;
  evseNotification: 'None' | 'StopCharging' | 'ReNegotiation';
  isoStatus: number | null;
  statusCode: number;
  statusName: string;
}

function readDinDcEvseStatus(br: HexBitReader): DinDcEvseStatus | null {
  if (br.remainingBits < 22) return null;
  br.readBits(1); // SE(NotificationMaxDelay)
  br.readBits(1); // CH
  const notifMaxDelay = br.readUInt();
  br.readBits(1); // EE

  br.readBits(1); // SE(EVSENotification)
  br.readBits(1); // CH
  const notifIdx = br.readBits(2);
  const evseNotification =
    notifIdx === 1 ? 'StopCharging' : notifIdx === 2 ? 'ReNegotiation' : 'None';
  br.readBits(1); // EE

  const next = br.readBits(2); // 0=EVSEIsolationStatus, 1=EVSEStatusCode
  let isoStatus: number | null = null;
  if (next === 0) {
    br.readBits(1); // CH
    isoStatus = br.readBits(2);
    br.readBits(1); // EE
    br.readBits(1); // SE(EVSEStatusCode)
  }

  br.readBits(1); // CH(EVSEStatusCode)
  const statusCode = br.readBits(4);
  br.readBits(1); // EE(EVSEStatusCode)
  br.readBits(1); // EE(DC_EVSEStatus)

  return {
    notifMaxDelay,
    evseNotification,
    isoStatus,
    statusCode,
    statusName: DIN_DC_EVSE_STATUS_CODES[statusCode] ?? `EVSE_ST_${statusCode}`,
  };
}

/**
 * Scans DIN 70121 PhysicalValueType bit blocks inside complex messages such as
 * ChargeParameterDiscoveryReq/Res where nested optional parameters vary by OEM.
 */
function scanDinPhysicalValues(bits: string, allowedUnits: Set<string>): ScannedPV[] {
  const results: ScannedPV[] = [];
  for (let i = 2; i <= bits.length - 23; i++) {
    if (
      bits[i - 2] === '0' &&
      bits[i - 1] === '0' &&
      bits[i + 3] === '0' &&
      bits[i + 4] === '0' &&
      bits[i + 5] === '0' &&
      bits[i + 6] === '0' &&
      bits[i + 11] === '0' &&
      bits[i + 12] === '0' &&
      bits[i + 13] === '0'
    ) {
      const m = parseInt(bits.slice(i, i + 3), 2) - 3;
      const u = parseInt(bits.slice(i + 7, i + 11), 2);
      if (m < -3 || m > 3 || u < 0 || u >= DIN_UNIT_SYMBOLS.length) continue;
      const unit = DIN_UNIT_SYMBOLS[u];
      if (!allowedUnits.has(unit)) continue;

      const sign = bits[i + 14] === '1';
      let pos = i + 15;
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
      if (unit === 'V' && (scaled < 50 || scaled > 1200)) continue;
      if (unit === 'A' && (scaled < 1 || scaled > 1000)) continue;
      if (unit === 'W' && (scaled < 1000 || scaled > 1_000_000)) continue;
      results.push({ bitOffset: i, unit, mult: m, raw, scaled });
      i = pos - 1;
    }
  }
  return results;
}

function decodeDinExiHex(hex: string): DecodedExiFrame | null {
  if (hex.length < 22) return null;
  const br = new HexBitReader(hex);
  const exiHdr = br.readBits(8);
  if (exiHdr !== 0x80) return null;
  const docElem = br.readBits(6);
  if (docElem !== 38) return null; // V2G_Message in DIN 70121 DocContent
  br.readBits(4); // SE(Header), SE(SessionID), CH
  const sessLen = br.readUInt();
  if (sessLen > 16 || br.remainingBits < sessLen * 8 + 10) return null;
  const sessionId = br.readBytesHex(sessLen);
  br.readBits(4); // EE(Header) + SE(Body)
  const bodyChoice = br.readBits(6);
  const messageName = DIN_BODY_ELEMENTS[bodyChoice];
  if (!messageName) return null;

  const restBits = br.remainingBinary();
  const frame: DecodedExiFrame = {
    protocol: 'DIN',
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
    br.readBits(1); // EE(ResponseCode)
    if (br.remainingBits >= 10) {
      br.readBits(2); // SE(EVSEID) + CH
      const idLen = br.readUInt();
      if (idLen >= 1 && idLen <= 32) {
        frame.evseId = br.readBytesHex(idLen);
      }
    }
    frame.summary = `SessionSetupRes (${frame.responseCode}${frame.evseId ? `, EVSEID=${frame.evseId}` : ''})`;
    return frame;
  }

  if (
    messageName === 'ServiceDiscoveryRes' ||
    messageName === 'ServicePaymentSelectionRes' ||
    messageName === 'SessionStopRes'
  ) {
    br.readBits(2);
    frame.responseCode = RESP_CODES[br.readBits(5)] ?? 'OK';
    frame.summary = `${messageName} (${frame.responseCode})`;
    return frame;
  }

  if (messageName === 'ContractAuthenticationRes') {
    br.readBits(2);
    frame.responseCode = RESP_CODES[br.readBits(5)] ?? 'OK';
    br.readBits(3);
    frame.evseProcessing = br.readBits(1) === 1 ? 'Ongoing' : 'Finished';
    frame.summary = `ContractAuthenticationRes (${frame.responseCode}, ${frame.evseProcessing})`;
    return frame;
  }

  if (messageName === 'ChargeParameterDiscoveryReq') {
    const pvs = scanDinPhysicalValues(restBits, new Set(['V', 'A', 'W']));
    const vPv = pvs.find((p) => p.unit === 'V');
    const aPv = pvs.find((p) => p.unit === 'A');
    const wPv = pvs.find((p) => p.unit === 'W');
    if (vPv) frame.evMaxVoltage = vPv.scaled;
    if (aPv) frame.evMaxCurrent = aPv.scaled;
    if (wPv) frame.pMaxKw = Number((wPv.scaled / 1000).toFixed(1));
    const parts: string[] = [];
    if (frame.evMaxVoltage) parts.push(`EVMaxV=${frame.evMaxVoltage}V`);
    if (frame.evMaxCurrent) parts.push(`EVMaxI=${frame.evMaxCurrent}A`);
    if (frame.pMaxKw) parts.push(`EVMaxP=${frame.pMaxKw}kW`);
    frame.summary = `ChargeParameterDiscoveryReq (${parts.join(', ') || 'DIN DC'})`;
    return frame;
  }

  if (messageName === 'ChargeParameterDiscoveryRes') {
    br.readBits(2);
    frame.responseCode = RESP_CODES[br.readBits(5)] ?? 'OK';
    frame.evseProcessing = restBits[11] === '1' ? 'Ongoing' : 'Finished';
    const pvs = scanDinPhysicalValues(restBits, new Set(['V', 'A', 'W']));
    const vPvs = pvs.filter((p) => p.unit === 'V');
    const aPvs = pvs.filter((p) => p.unit === 'A');
    const wPv = pvs.find((p) => p.unit === 'W');
    if (vPvs.length > 0) frame.evseMaxVoltage = Math.max(...vPvs.map((p) => p.scaled));
    if (aPvs.length > 0) frame.evseMaxCurrent = Math.max(...aPvs.map((p) => p.scaled));
    if (wPv) frame.evseMaxPowerKw = Number((wPv.scaled / 1000).toFixed(1));
    const parts = [frame.responseCode, frame.evseProcessing];
    if (frame.evseMaxVoltage) parts.push(`MaxV=${frame.evseMaxVoltage}V`);
    if (frame.evseMaxCurrent) parts.push(`MaxI=${frame.evseMaxCurrent}A`);
    if (frame.evseMaxPowerKw) parts.push(`MaxP=${frame.evseMaxPowerKw}kW`);
    frame.summary = `ChargeParameterDiscoveryRes (${parts.join(', ')})`;
    return frame;
  }

  if (messageName === 'CableCheckReq') {
    br.readBits(1); // SE(DC_EVStatus)
    const st = readDinDcEvStatus(br);
    if (st) {
      if (st.soc >= 0) frame.soc = st.soc;
      frame.evErrorCode = st.evErrorCode;
      frame.evErrorName = st.evErrorName;
      frame.summary = `CableCheckReq (SOC=${st.soc}%, EVErr=${st.evErrorName})`;
    }
    return frame;
  }

  if (messageName === 'CableCheckRes') {
    br.readBits(2);
    frame.responseCode = RESP_CODES[br.readBits(5)] ?? 'OK';
    br.readBits(1); // EE(ResponseCode)
    br.readBits(1); // SE(DC_EVSEStatus)
    const st = readDinDcEvseStatus(br);
    if (st) {
      frame.evseStatusCode = st.statusName;
      frame.evseNotification = st.evseNotification;
    }
    if (br.remainingBits >= 3) {
      br.readBits(2); // SE(EVSEProcessing) + CH
      frame.evseProcessing = br.readBits(1) === 1 ? 'Ongoing' : 'Finished';
    }
    frame.summary = `CableCheckRes (${frame.responseCode}, ${frame.evseProcessing ?? 'Finished'}${
      frame.evseStatusCode ? `, ${frame.evseStatusCode}` : ''
    })`;
    return frame;
  }

  if (messageName === 'PreChargeReq') {
    br.readBits(1); // SE(DC_EVStatus)
    const st = readDinDcEvStatus(br);
    br.readBits(1); // SE(EVTargetVoltage)
    const tv = readDinPhysicalValue(br);
    br.readBits(1); // SE(EVTargetCurrent)
    const tc = readDinPhysicalValue(br);
    if (st) {
      if (st.soc >= 0) frame.soc = st.soc;
      frame.evErrorCode = st.evErrorCode;
      frame.evErrorName = st.evErrorName;
    }
    if (tv && tv.scaled >= 0 && tv.scaled <= 1200) frame.evTargetVoltage = tv.scaled;
    if (tc && tc.scaled >= 0 && tc.scaled <= 1000) frame.evTargetCurrent = tc.scaled;
    frame.summary = `PreChargeReq (TargetV=${frame.evTargetVoltage ?? '-'}V, TargetI=${
      frame.evTargetCurrent ?? '-'
    }A, SOC=${frame.soc ?? '-'}%)`;
    return frame;
  }

  if (messageName === 'PreChargeRes') {
    br.readBits(2);
    frame.responseCode = RESP_CODES[br.readBits(5)] ?? 'OK';
    br.readBits(1); // EE(ResponseCode)
    br.readBits(1); // SE(DC_EVSEStatus)
    const st = readDinDcEvseStatus(br);
    if (st) {
      frame.evseStatusCode = st.statusName;
      frame.evseNotification = st.evseNotification;
    }
    br.readBits(1); // SE(EVSEPresentVoltage)
    const pv = readDinPhysicalValue(br);
    if (pv && pv.scaled >= 0 && pv.scaled <= 1200) {
      frame.evsePresentVoltage = pv.scaled;
    }
    frame.summary = `PreChargeRes (${frame.responseCode}, PresentV=${frame.evsePresentVoltage ?? '-'}V)`;
    return frame;
  }

  if (messageName === 'PowerDeliveryReq') {
    br.readBits(2); // SE(ReadyToChargeState) + CH
    const ready = br.readBits(1) === 1;
    frame.chargeProgress = ready ? 'Start' : 'Stop';
    frame.summary = `PowerDeliveryReq (ReadyToCharge=${ready ? 'true (Start)' : 'false (Stop)'})`;
    return frame;
  }

  if (messageName === 'PowerDeliveryRes') {
    br.readBits(2);
    frame.responseCode = RESP_CODES[br.readBits(5)] ?? 'OK';
    br.readBits(1); // EE(ResponseCode)
    br.readBits(1); // SE(DC_EVSEStatus)
    const st = readDinDcEvseStatus(br);
    if (st) {
      frame.evseStatusCode = st.statusName;
      frame.evseNotification = st.evseNotification;
    }
    frame.summary = `PowerDeliveryRes (${frame.responseCode}${
      frame.evseStatusCode ? `, ${frame.evseStatusCode}` : ''
    })`;
    return frame;
  }

  if (messageName === 'CurrentDemandReq') {
    br.readBits(1); // SE(DC_EVStatus)
    const st = readDinDcEvStatus(br);
    if (st) {
      if (st.soc >= 0) frame.soc = st.soc;
      frame.evErrorCode = st.evErrorCode;
      frame.evErrorName = st.evErrorName;
    }
    br.readBits(1); // SE(EVTargetCurrent)
    const tc = readDinPhysicalValue(br);
    if (tc && tc.scaled >= 0 && tc.scaled <= 1000) {
      frame.evTargetCurrent = tc.scaled;
    }

    // Optional fields before ChargingComplete:
    // 0=EVMaximumVoltageLimit, 1=EVMaximumCurrentLimit, 2=EVMaximumPowerLimit, 3=BulkChargingComplete, 4=ChargingComplete
    let next = br.readBits(3);
    if (next === 0) {
      const mv = readDinPhysicalValue(br);
      if (mv && mv.scaled >= 0 && mv.scaled <= 1200) frame.evMaxVoltage = mv.scaled;
      next = br.readBits(3) + 1;
    }
    if (next === 1) {
      const mi = readDinPhysicalValue(br);
      if (mi && mi.scaled >= 0 && mi.scaled <= 1000) frame.evMaxCurrent = mi.scaled;
      next = br.readBits(2) + 2;
    }
    if (next === 2) {
      const mp = readDinPhysicalValue(br);
      if (mp && mp.scaled >= 0) frame.pMaxKw = Number((mp.scaled / 1000).toFixed(1));
      next = br.readBits(2) + 3;
    }
    if (next === 3) {
      br.readBits(1); // CH(BulkChargingComplete)
      br.readBits(1); // bool
      br.readBits(1); // EE
      br.readBits(1); // SE(ChargingComplete)
    }
    if (next <= 4) {
      br.readBits(1); // CH(ChargingComplete)
      br.readBits(1); // bool
      br.readBits(1); // EE
      // Optional RemainingTimeToFullSoC (0), RemainingTimeToBulkSoC (1), mandatory EVTargetVoltage (2)
      let n2 = br.readBits(2);
      if (n2 === 0) {
        const remFull = readDinPhysicalValue(br);
        if (remFull && remFull.scaled >= 0) frame.remainingTimeToFullSec = Math.round(remFull.scaled);
        n2 = br.readBits(2) + 1;
      }
      if (n2 === 1) {
        readDinPhysicalValue(br); // RemainingTimeToBulkSoC
        br.readBits(1); // SE(EVTargetVoltage)
      }
      if (n2 <= 2) {
        const tv = readDinPhysicalValue(br);
        if (tv && tv.scaled >= 0 && tv.scaled <= 1200) {
          frame.evTargetVoltage = tv.scaled;
        }
      }
    }

    const parts = [
      `TargetI=${frame.evTargetCurrent ?? '-'}A`,
      `TargetV=${frame.evTargetVoltage ?? '-'}V`,
      `SOC=${frame.soc ?? '-'}%`,
    ];
    if (frame.evErrorCode && frame.evErrorCode > 0) {
      parts.push(`EVErr=${frame.evErrorCode}(${frame.evErrorName})`);
    }
    frame.summary = `CurrentDemandReq (${parts.join(', ')})`;
    return frame;
  }

  if (messageName === 'CurrentDemandRes') {
    br.readBits(2);
    frame.responseCode = RESP_CODES[br.readBits(5)] ?? 'OK';
    br.readBits(1); // EE(ResponseCode)
    br.readBits(1); // SE(DC_EVSEStatus)
    const st = readDinDcEvseStatus(br);
    if (st) {
      frame.evseStatusCode = st.statusName;
      frame.evseNotification = st.evseNotification;
    }
    br.readBits(1); // SE(EVSEPresentVoltage)
    const pv = readDinPhysicalValue(br);
    if (pv && pv.scaled >= 0 && pv.scaled <= 1200) {
      frame.evsePresentVoltage = pv.scaled;
    }
    br.readBits(1); // SE(EVSEPresentCurrent)
    const pi = readDinPhysicalValue(br);
    if (pi && pi.scaled >= 0 && pi.scaled <= 1000) {
      frame.evsePresentCurrent = pi.scaled;
    }

    // 3 mandatory limit booleans
    if (br.remainingBits >= 12) {
      br.readBits(4); // EVSECurrentLimitAchieved
      br.readBits(4); // EVSEVoltageLimitAchieved
      br.readBits(4); // EVSEPowerLimitAchieved
      let opt = br.readBits(3); // 0=MaxV, 1=MaxI, 2=MaxP, 3=EE
      if (opt === 0) {
        const maxV = readDinPhysicalValue(br);
        if (maxV && maxV.scaled >= 0 && maxV.scaled <= 1200) frame.evseMaxVoltage = maxV.scaled;
        opt = br.readBits(2) + 1;
      }
      if (opt === 1) {
        const maxI = readDinPhysicalValue(br);
        if (maxI && maxI.scaled >= 0 && maxI.scaled <= 1000) frame.evseMaxCurrent = maxI.scaled;
        opt = br.readBits(2) + 2;
      }
      if (opt === 2) {
        const maxP = readDinPhysicalValue(br);
        if (maxP && maxP.scaled >= 0) frame.evseMaxPowerKw = Number((maxP.scaled / 1000).toFixed(1));
      }
    }

    frame.summary = `CurrentDemandRes (${frame.responseCode}, PresentV=${
      frame.evsePresentVoltage ?? '-'
    }V, PresentI=${frame.evsePresentCurrent ?? '-'}A)`;
    return frame;
  }

  if (messageName === 'WeldingDetectionReq') {
    br.readBits(1);
    const st = readDinDcEvStatus(br);
    if (st) {
      if (st.soc >= 0) frame.soc = st.soc;
      frame.evErrorCode = st.evErrorCode;
      frame.evErrorName = st.evErrorName;
    }
    frame.summary = `WeldingDetectionReq (SOC=${frame.soc ?? '-'}%)`;
    return frame;
  }

  if (messageName === 'WeldingDetectionRes') {
    br.readBits(2);
    frame.responseCode = RESP_CODES[br.readBits(5)] ?? 'OK';
    br.readBits(1);
    br.readBits(1);
    const st = readDinDcEvseStatus(br);
    if (st) frame.evseStatusCode = st.statusName;
    br.readBits(1);
    const pv = readDinPhysicalValue(br);
    if (pv && pv.scaled >= 0 && pv.scaled <= 1200) frame.evsePresentVoltage = pv.scaled;
    frame.summary = `WeldingDetectionRes (${frame.responseCode}, PresentV=${
      frame.evsePresentVoltage ?? '-'
    }V)`;
    return frame;
  }

  return frame;
}

/**
 * Decodes `[ISO1?<hex>]`, `[DIN?<hex>]`, `[SDP?<hex>]`, `[APP?<hex>]` frames embedded in EVSIS SECC log lines.
 */
export function decodeEvsisBinaryTag(
  protocol: 'ISO1' | 'DIN' | 'SDP' | 'APP',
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
    } else if (protocol === 'DIN') {
      decoded = decodeDinExiHex(hex);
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
