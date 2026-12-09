import {
  AnomalyCategory,
  AnomalySeverity,
  FileKind,
  FileSummaryReport,
  HealthStatus,
  IsoConformanceCheck,
  LogLevel,
  SeccAnomaly,
  SeccLogRow,
  TelemetryPoint,
} from '../types/secc';
import { decodeEvsisBinaryTag } from './iso15118ExiDecoder';

// Accepted log and error extensions (Requirement 9: *.error files parsed identically to *.log)
const IGNORED_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'svg',
  'ico',
  'pdf',
  'xlsx',
  'xls',
  'zip',
  'tar',
  'gz',
  '7z',
  'rar',
  'mp4',
  'bin',
  'exe',
  'dll',
  'so',
  'pcap',
  'pcapng',
  'ds_store',
]);

export function classifyFileKind(fileName: string): FileKind | null {
  const lower = fileName.toLowerCase();
  if (lower.startsWith('.') || lower === 'thumbs.db') return null;

  if (
    lower.endsWith('.error') ||
    lower.endsWith('.err') ||
    /\.error\.\d+$/.test(lower) ||
    /\.err\.\d+$/.test(lower) ||
    lower.includes('_error.') ||
    lower.includes('.error_')
  ) {
    return 'error';
  }

  if (
    lower.endsWith('.log') ||
    /\.log\.\d+$/.test(lower) ||
    lower.endsWith('.txt') ||
    lower.endsWith('.out') ||
    lower.endsWith('.csv')
  ) {
    return 'log';
  }

  const ext = lower.includes('.') ? lower.split('.').pop() ?? '' : '';
  if (ext && IGNORED_EXTENSIONS.has(ext)) {
    return null;
  }

  // Fallback: allow extensionless log files or unrecognized text log files
  if (!ext || lower.includes('secc') || lower.includes('evsis') || lower.includes('v2g') || lower.includes('vas')) {
    return 'other';
  }

  return null;
}

export function formatTimestamp(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

export function formatTimeShort(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0초';
  const totalSec = Math.round(seconds);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}시간 ${String(m).padStart(2, '0')}분 ${String(s).padStart(2, '0')}초`;
  if (m > 0) return `${m}분 ${String(s).padStart(2, '0')}초`;
  return `${s}초`;
}

// Pre-compiled regexes for high-throughput line parsing
const RE_ISO_TS =
  /(\d{4})[-/.](\d{2})[-/.](\d{2})[T\s_](\d{2}):(\d{2}):(\d{2})(?:[.,](\d{1,6}))?/;
const RE_COMPACT_TS = /\b(\d{4})(\d{2})(\d{2})[\s_-](\d{2})(\d{2})(\d{2})(?:[.,](\d{1,3}))?\b/;
const RE_SHORT_TS = /(\d{2})[-/](\d{2})\s+(\d{2}):(\d{2}):(\d{2})(?:[.,](\d{1,3}))?/;
const RE_SYSLOG_TS =
  /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2})\s+(\d{2}):(\d{2}):(\d{2})(?:[.,](\d{1,3}))?\b/i;
const RE_TIME_ONLY = /(?:\[|\s|^)(\d{2}):(\d{2}):(\d{2})(?:[.,](\d{1,3}))?(?:\]|\s|$)/;

const MONTH_MAP: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

// EVSIS SECC native binary EXI / SDP / AppProtocol frames when .v2g_parse(0)
const RE_EVSIS_BIN_TAG = /\[(RX|TX)\]\s*:\s*\[(ISO1|DIN|SDP|APP)\?([0-9A-Fa-f]+)\]/;

// EVSIS SECC native CP / PWM / Available AC Current syntax
const RE_EVSIS_CP_TRANS = /CpState\s+'([A-F])'\(\d+\)\s*->\s*'([A-F])'\(\d+\)/i;
const RE_EVSIS_CP_CUR = /CpState\('([A-F])',\s*\d+\)(?:,\s*x10\((\d+)\))?/i;
const RE_EVSIS_CP_VOLT = /(?:filteredCpVolt_x10|instCpVolt_x10)\s*(?:=|\()\s*(\d+)/i;
const RE_EVSIS_PWM_TRANS = /seccCpDutyType\(x10\)\s*=\s*\d+\s*->\s*(\d+)/i;
const RE_EVSIS_PWM_CUR = /duty_x10\((\d+)\)|setSecc_CpPwmDuty\((\d+)\)/i;
const RE_EVSIS_AVAIL_CURR = /availableAcCurr_x10\s*=\s*(\d+)/i;
const RE_EVSIS_SLAC_EV_MAC = /EV\s+MAC\s*:\s*([0-9A-Fa-f:]{17})/i;

const RE_LEVEL = /\b(FATAL|CRITICAL|CRIT|ERROR|ERRO|ERR|WARNING|WARN|INFO|DEBUG|TRACE)\b/i;
const RE_BRACKET_MODULE = /\[([A-Za-z0-9_/-]{2,20})\]/g;
const RE_KNOWN_MODULE =
  /\b(SECC|V2G|DIN|SLAC|SDP|TLS|VAS|EVCC|METER|OCPP|PLC|PWM|HAL|RCMU|RELAY|BATT|BATTERY|CP_CTRL|CP|BMS)\b/i;

const RE_FW_VERSION =
  /(?:EVSIS[_\s]?SECC\]?|SECC\]?|FW|ver(?:sion)?)\s*[:=]?\s*(v?\d+\.\d+\.\d+(?:[-_.\w]*)?)/i;

const RE_CP_STATE =
  /(?:cp[_\s-]?state|cp\s*status|pilot[_\s-]?state|state)\s*[:=->\s]+\s*([A-F])\b|\bCP[:\s_-]([A-F])\b|\bState\s+([A-F])\b/i;

const RE_V2G_STAGE =
  /\b(supportedAppProtocol|SessionSetup|ServiceDiscovery|ServiceDetail|ServicePaymentSelection|PaymentServiceSelection|PaymentDetails|ContractAuthentication|Authorization|ChargeParameterDiscovery|PowerDelivery|ChargingStatus|MeteringReceipt|SessionStop|CableCheck|PreCharge|CurrentDemand|WeldingDetection)(?:Req|Res)?\b/i;

const RE_RESP_CODE =
  /(?:ResponseCode|resp_code|rc)\s*[:=]\s*([A-Za-z0-9_]+)|\b(OK_NewSessionEstablished|OK_OldSessionJoined|FAILED_[A-Za-z0-9_]+|FAILED)\b/;

const RE_EVCC_ID = /(?:EVCCID|evcc_id|evccId|MAC)\s*[:=]\s*([0-9A-Fa-f:-]{12,20})/;
const RE_ERROR_CODE =
  /(?:err(?:or)?[_\s-]?code|fault[_\s-]?code|alarm[_\s-]?code)\s*[:=]\s*([A-Za-z0-9_-]+)|\b(ERR_[A-Z0-9_]+|E[0-9]{3,4}|SLAC_TIMEOUT|SDP_FAIL|TLS_HANDSHAKE_FAIL|V2G_TIMEOUT|VAS_TIMEOUT|OVP|UVP|OCP|RCMU_TRIP|GROUND_FAULT|EMERGENCY_STOP|CAN_ID_SECC_EMERGENCY_NOTIF|_FAULT_[A-Za-z0-9_]+)\b/;

// Expanded numeric telemetry patterns covering EVSIS SECC v0.0.12, ISO 15118-2 XML/EXI, VAS BatteryData, bracket units, and Korean labels
const RE_SOC =
  /(?:"?(?:ev_?soc|evresssoc|evress_?soc|display_?soc|real_?soc|bms_?soc|bat(?:t(?:ery)?)?_?soc|state_?of_?charge|soc|충전율)"?(?:\s*[\[(][^\]\)]*[\])])?\s*(?:[:=]|>|\s)\s*)(-?\d{1,3}(?:\.\d+)?)\s*%?/i;
const RE_SOC_PARENS = /\b(?:EVRESSSOC|SOC)\s*[\[(]\s*(\d{1,3}(?:\.\d+)?)\s*%?\s*[\])]/i;

const RE_SOH =
  /(?:"?(?:bat(?:t(?:ery)?)?_?soh|bms_?soh|state_?of_?health|soh)"?(?:\s*[\[(][^\]\)]*[\])])?\s*(?:[:=]|>)\s*)(\d{1,3}(?:\.\d+)?)\s*%?/i;

// Note: explicitly exclude filteredCpVolt_x10 / instCpVolt_x10 from AC/DC line voltage regex
const RE_VOLTAGE =
  /(?:^|[\s,;{("'])(?:ac_?volt(?:age)?|evse_?(?:present_?)?volt(?:age)?|present_?volt(?:age)?|line_?volt(?:age)?|meter_?volt(?:age)?|rms_?volt(?:age)?|pack_?volt(?:age)?|bat(?:t(?:ery)?)?_?volt(?:age)?|dc_?volt(?:age)?|v_?rms|v_?l1|u_?l1|u1|l1_?v|v_?pack|v_?batt|volt(?:age)?|전압)"?(?:\s*[\[(][^\]\)]*[\])])?\s*(?:[:=]|>)\s*(\d{1,5}(?:\.\d+)?)\s*(?:mV|V)?/i;
const RE_TARGET_VOLTAGE =
  /(?:"?(?:ev_?target_?volt(?:age)?|target_?volt(?:age)?|req(?:uest)?_?volt(?:age)?|set_?volt(?:age)?|evse_?max_?volt(?:age)?|목표전압|요청전압)"?(?:\s*[\[(][^\]\)]*[\])])?\s*(?:[:=]|>)\s*)(\d{1,5}(?:\.\d+)?)\s*(?:mV|V)?/i;
const RE_VOLTAGE_SHORT = /\bV\s*[:=]\s*(\d{2,4}(?:\.\d+)?)\s*(?:mV|V)?\b/;
const RE_VOLTAGE_UNIT = /\b(\d{2,3}(?:\.\d{1,2})?)\s*V(?:rms|ac|dc)?\b/;

// Note: explicitly exclude availableAcCurr_x10 (handled separately as targetCurrent)
const RE_CURRENT =
  /(?:^|[\s,;{("'])(?:ac_?curr(?:ent)?|evse_?(?:present_?)?curr(?:ent)?|present_?curr(?:ent)?|charging_?curr(?:ent)?|chg_?curr(?:ent)?|line_?curr(?:ent)?|meter_?curr(?:ent)?|rms_?curr(?:ent)?|pack_?curr(?:ent)?|bat(?:t(?:ery)?)?_?curr(?:ent)?|dc_?curr(?:ent)?|i_?rms|i_?l1|i1|l1_?i|i_?pack|i_?batt|curr(?:ent)?|전류)"?(?:\s*[\[(][^\]\)]*[\])])?\s*(?:[:=]|>)\s*(-?\d{1,4}(?:\.\d+)?)\s*(?:mA|A)?/i;
const RE_TARGET_CURRENT =
  /(?:"?(?:ev_?target_?curr(?:ent)?|target_?curr(?:ent)?|req(?:uest)?_?curr(?:ent)?|set_?curr(?:ent)?|ac_?evse_?max_?curr(?:ent)?|evse_?max_?curr(?:ent)?|max_?curr(?:ent)?|limit_?curr(?:ent)?|요청전류|목표전류|제한전류)"?(?:\s*[\[(][^\]\)]*[\])])?\s*(?:[:=]|>)\s*)(-?\d{1,4}(?:\.\d+)?)\s*(?:mA|A)?/i;
const RE_CURRENT_SHORT = /\bI\s*[:=]\s*(-?\d{1,3}(?:\.\d+)?)\s*(?:mA|A)?\b/;
const RE_CURRENT_UNIT = /\b(\d{1,3}(?:\.\d{1,2})?)\s*A(?:rms|ac|dc)?\b/;

const RE_POWER =
  /(?:"?(?:active_?power|charging_?power|chg_?power|evse_?power|power_?kw|power_?w|p_?kw|power|watt|전력)"?(?:\s*[\[(][^\]\)]*[\])])?\s*(?:[:=]|>)\s*)(\d{1,6}(?:\.\d+)?)\s*(kW|W)?/i;
const RE_POWER_UNIT = /\b(\d{1,2}(?:\.\d{1,3})?)\s*kW\b/i;

const RE_ENERGY =
  /(?:"?(?:meter_?kwh|meter_?wh|delivered_?energy|energy_?kwh|energy_?wh|total_?energy|acc_?energy|meter_?reading|energy|kwh|wh|전력량|충전량)"?(?:\s*[\[(][^\]\)]*[\])])?\s*(?:[:=]|>)\s*)(\d{1,8}(?:\.\d+)?)\s*(kWh|Wh)?/i;
const RE_ENERGY_UNIT = /\b(\d{1,5}(?:\.\d{1,3})?)\s*kWh\b/i;

const RE_BATT_TEMP =
  /(?:"?(?:bat(?:t(?:ery)?)?_?temp(?:_?(?:max|min|avg))?|cell_?temp(?:_?(?:max|min))?|mod(?:ule)?_?temp|pack_?temp|bms_?temp|max_?(?:cell_?)?temp|min_?(?:cell_?)?temp|temp_?(?:max|min)|temperature|temp|온도)"?(?:\s*[\[(][^\]\)]*[\])])?\s*(?:[:=]|>)\s*)(-?\d{1,3}(?:\.\d+)?)\s*(?:°?C)?/i;

const RE_CELL_MAX_V =
  /(?:"?(?:cell_?(?:v_?max|max_?v|volt(?:age)?_?max)|max_?cell_?v(?:olt(?:age)?)?)"?(?:\s*[\[(][^\]\)]*[\])])?\s*(?:[:=]|>)\s*)(\d(?:\.\d{1,4})?)/i;
const RE_CELL_MIN_V =
  /(?:"?(?:cell_?(?:v_?min|min_?v|volt(?:age)?_?min)|min_?cell_?v(?:olt(?:age)?)?)"?(?:\s*[\[(][^\]\)]*[\])])?\s*(?:[:=]|>)\s*)(\d(?:\.\d{1,4})?)/i;

const RE_PWM =
  /(?:"?(?:pwm(?:_?duty)?|duty(?:_?cycle)?)"?(?:\s*[\[(][^\]\)]*[\])])?\s*[:=]\s*)(\d{1,3}(?:\.\d+)?)\s*%?/i;
const RE_VAS_HINT =
  /\b(BatteryData|DynamicBatteryData|StaticBatteryData|EVRESSSOC|ServiceID\s*[:=]\s*(?:5|61000)|BMS)\b/i;

const RE_PHYS_VAL = /Value\s*[:=]\s*(-?\d+(?:\.\d+)?)[,\s]+Multiplier\s*[:=]\s*(-?\d+)/i;

function normalizeV2gStageName(messageName: string): string {
  if (messageName === 'SDPReq' || messageName === 'SDPRes') return 'SDP';
  return messageName.replace(/(?:Req|Res)$/, '');
}

function normalizeLevel(raw: string | undefined, fileKind: FileKind, line: string): LogLevel {
  if (raw) {
    const up = raw.toUpperCase();
    if (up === 'FATAL' || up === 'CRIT' || up === 'CRITICAL') return 'FATAL';
    if (up === 'ERR' || up === 'ERRO' || up === 'ERROR') return 'ERROR';
    if (up === 'WARN' || up === 'WARNING') return 'WARN';
    if (up === 'DEBUG' || up === 'TRACE') return 'DEBUG';
    if (up === 'INFO') return 'INFO';
  }
  if (fileKind === 'error') {
    if (/\b(FATAL|CRITICAL|PANIC|SEGFAULT|EMERGENCY)\b/i.test(line)) return 'FATAL';
    if (/\b(WARN|RETRY|DEGRADED)\b/i.test(line)) return 'WARN';
    if (/\b(FAIL|FAILED|ERR|ERROR|ERRO|TIMEOUT|FAULT|DROP|ABORT|EXCEPTION)\b/i.test(line)) {
      return 'ERROR';
    }
    return 'INFO';
  }
  if (/\b(FAILED|ERROR|EXCEPTION|FAULT|TIMEOUT|ABORT)\b/i.test(line)) return 'ERROR';
  return 'INFO';
}

function extractTimestamp(
  line: string,
  fallbackDateMs: number,
  lastTimestampMs: number,
): { tsMs: number; matched: boolean } {
  const iso = RE_ISO_TS.exec(line);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]) - 1;
    const day = Number(iso[3]);
    const hour = Number(iso[4]);
    const min = Number(iso[5]);
    const sec = Number(iso[6]);
    const msStr = iso[7] ? iso[7].slice(0, 3).padEnd(3, '0') : '0';
    const ts = new Date(year, month, day, hour, min, sec, Number(msStr)).getTime();
    if (Number.isFinite(ts)) return { tsMs: ts, matched: true };
  }

  const compact = RE_COMPACT_TS.exec(line);
  if (compact) {
    const year = Number(compact[1]);
    if (year >= 2018 && year <= 2035) {
      const month = Number(compact[2]) - 1;
      const day = Number(compact[3]);
      const hour = Number(compact[4]);
      const min = Number(compact[5]);
      const sec = Number(compact[6]);
      const msStr = compact[7] ? compact[7].slice(0, 3).padEnd(3, '0') : '0';
      const ts = new Date(year, month, day, hour, min, sec, Number(msStr)).getTime();
      if (Number.isFinite(ts)) return { tsMs: ts, matched: true };
    }
  }

  const shortM = RE_SHORT_TS.exec(line);
  if (shortM) {
    const baseYear = new Date(fallbackDateMs).getFullYear();
    const month = Number(shortM[1]) - 1;
    const day = Number(shortM[2]);
    const hour = Number(shortM[3]);
    const min = Number(shortM[4]);
    const sec = Number(shortM[5]);
    const msStr = shortM[6] ? shortM[6].slice(0, 3).padEnd(3, '0') : '0';
    const ts = new Date(baseYear, month, day, hour, min, sec, Number(msStr)).getTime();
    if (Number.isFinite(ts)) return { tsMs: ts, matched: true };
  }

  const syslog = RE_SYSLOG_TS.exec(line);
  if (syslog) {
    const baseYear = new Date(fallbackDateMs).getFullYear();
    const month = MONTH_MAP[syslog[1].toLowerCase()] ?? 0;
    const day = Number(syslog[2]);
    const hour = Number(syslog[3]);
    const min = Number(syslog[4]);
    const sec = Number(syslog[5]);
    const msStr = syslog[6] ? syslog[6].slice(0, 3).padEnd(3, '0') : '0';
    const ts = new Date(baseYear, month, day, hour, min, sec, Number(msStr)).getTime();
    if (Number.isFinite(ts)) return { tsMs: ts, matched: true };
  }

  // Search time-only within the prefix (first 48 chars) to avoid matching MAC addresses
  const head = line.slice(0, 48);
  const timeOnly = RE_TIME_ONLY.exec(head);
  if (timeOnly) {
    const hour = Number(timeOnly[1]);
    const min = Number(timeOnly[2]);
    const sec = Number(timeOnly[3]);
    if (hour <= 23 && min <= 59 && sec <= 59) {
      const d = new Date(lastTimestampMs || fallbackDateMs);
      const msStr = timeOnly[4] ? timeOnly[4].slice(0, 3).padEnd(3, '0') : '0';
      d.setHours(hour, min, sec, Number(msStr));
      return { tsMs: d.getTime(), matched: true };
    }
  }

  return { tsMs: lastTimestampMs > 0 ? lastTimestampMs : fallbackDateMs, matched: false };
}

function extractModule(line: string, fileKind: FileKind): string {
  RE_BRACKET_MODULE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = RE_BRACKET_MODULE.exec(line)) !== null) {
    const token = match[1];
    if (
      !/^\d+$/.test(token) &&
      !/^(INFO|WARN|WARNING|ERROR|ERRO|ERR|DEBUG|TRACE|FATAL|CRIT|RX|TX)$/i.test(token)
    ) {
      if (/^VasBattery/i.test(token)) return 'VAS';
      return token.toUpperCase();
    }
  }
  const known = RE_KNOWN_MODULE.exec(line);
  if (known) return known[1].toUpperCase();
  return fileKind === 'error' ? 'SECC_ERR' : 'SECC';
}

export function parseSeccLine(
  line: string,
  lineNumber: number,
  rowId: number,
  fileId: string,
  fileName: string,
  fileKind: FileKind,
  fallbackDateMs: number,
  lastTimestampMs: number,
): { row: SeccLogRow; detectedFirmware: string | null } | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  const { tsMs } = extractTimestamp(trimmed, fallbackDateMs, lastTimestampMs);

  // Ultra-fast path for EVSIS SECC raw EXI / SDP / AppProtocol hex frames (when .v2g_parse(0))
  // Handles 220,000+ [V2G] [RX|TX] : [ISO1?...] / [DIN?...] lines in milliseconds via memoized EXI decoder
  if (trimmed.includes('?') && trimmed.includes('[')) {
    const binMatch = RE_EVSIS_BIN_TAG.exec(trimmed);
    if (binMatch) {
      const direction = binMatch[1] as 'RX' | 'TX';
      const proto = binMatch[2] as 'ISO1' | 'DIN' | 'SDP' | 'APP';
      const hex = binMatch[3];
      const decoded = decodeEvsisBinaryTag(proto, hex, direction);
      if (decoded) {
        const stage = normalizeV2gStageName(decoded.messageName);
        const respCode = decoded.responseCode ?? null;
        const hasEvFault = decoded.evErrorCode !== undefined && decoded.evErrorCode > 0;
        const level: LogLevel =
          (respCode && /^FAILED/i.test(respCode)) || hasEvFault
            ? 'ERROR'
            : fileKind === 'error'
              ? 'WARN'
              : 'INFO';
        const isVasFrame =
          decoded.vasServiceId !== undefined ||
          decoded.vasServiceName !== undefined ||
          decoded.vasProtocol !== undefined;

        const metaParts: string[] = [decoded.summary];
        if (decoded.sessionId && decoded.messageName === 'SessionSetupRes') {
          metaParts.push(`SessionID=${decoded.sessionId}`);
        }
        if (decoded.vasIp) metaParts.push(`IP=${decoded.vasIp}`);

        const decodedVoltage =
          decoded.evsePresentVoltage ?? decoded.evseNominalVoltage ?? null;
        const decodedTargetVoltage =
          decoded.evTargetVoltage ?? (proto === 'ISO1' ? decoded.evMaxVoltage : undefined) ?? null;
        const decodedCurrent = decoded.evsePresentCurrent ?? null;
        const decodedTargetCurrent =
          decoded.evTargetCurrent ?? (proto === 'ISO1' ? decoded.evseMaxCurrent : undefined) ?? null;
        const decodedPowerKw =
          decoded.evsePresentVoltage !== undefined && decoded.evsePresentCurrent !== undefined
            ? Number(((decoded.evsePresentVoltage * Math.max(0, decoded.evsePresentCurrent)) / 1000).toFixed(3))
            : null;
        const decodedErrorCode = hasEvFault
          ? `EV_ERR_${decoded.evErrorCode}_${decoded.evErrorName ?? 'FAULT'}`
          : respCode && /^FAILED/i.test(respCode)
            ? respCode
            : null;

        const row: SeccLogRow = {
          id: rowId,
          fileId,
          fileName,
          fileKind,
          lineNumber,
          timestampMs: tsMs,
          timestampStr: formatTimestamp(tsMs),
          level,
          module: proto === 'SDP' ? 'SDP' : proto === 'DIN' ? 'DIN_V2G' : 'V2G',
          cpState: null,
          cpVoltage: null,
          v2gState: stage,
          v2gDirection: direction,
          v2gLatencyMs: null,
          responseCode: respCode,
          soc: decoded.soc ?? null,
          soh: null,
          voltage: decodedVoltage,
          targetVoltage: decodedTargetVoltage,
          current: decodedCurrent,
          targetCurrent: decodedTargetCurrent,
          powerKw: decodedPowerKw,
          energyKwh: null,
          batteryTemp: null,
          cellMaxV: null,
          cellMinV: null,
          pwmDuty: null,
          evccId: decoded.evccId ?? null,
          vasActive: isVasFrame,
          errorCode: decodedErrorCode,
          message: `[EXI ${direction}] ${proto === 'DIN' ? '[DIN] ' : ''}${metaParts.join(' · ')}`,
        };
        return { row, detectedFirmware: null };
      }
    }
  }

  const levelMatch = RE_LEVEL.exec(trimmed);
  const level = normalizeLevel(levelMatch?.[1], fileKind, trimmed);
  const moduleName = extractModule(trimmed, fileKind);

  const fwMatch = RE_FW_VERSION.exec(trimmed);
  const detectedFirmware = fwMatch ? fwMatch[1] : null;

  // EVSIS native CP state & CP voltage (x10) extraction first
  let cpState: string | null = null;
  let cpVoltage: number | null = null;

  const evsisCpTrans = RE_EVSIS_CP_TRANS.exec(trimmed);
  if (evsisCpTrans) {
    cpState = evsisCpTrans[2].toUpperCase();
  } else {
    const evsisCpCur = RE_EVSIS_CP_CUR.exec(trimmed);
    if (evsisCpCur) {
      cpState = evsisCpCur[1].toUpperCase();
      if (evsisCpCur[2]) {
        const v = Number(evsisCpCur[2]) / 10;
        if (v >= 0 && v <= 15) cpVoltage = Number(v.toFixed(1));
      }
    } else {
      const cpMatch = RE_CP_STATE.exec(trimmed);
      if (cpMatch) {
        cpState = (cpMatch[1] || cpMatch[2] || cpMatch[3] || '').toUpperCase();
      }
    }
  }

  const evsisCpVolt = RE_EVSIS_CP_VOLT.exec(trimmed);
  if (evsisCpVolt) {
    const v = Number(evsisCpVolt[1]) / 10;
    if (v >= 0 && v <= 15) cpVoltage = Number(v.toFixed(1));
  }

  const v2gMatch = RE_V2G_STAGE.exec(trimmed);
  const v2gState = v2gMatch ? v2gMatch[1] : null;

  const respMatch = RE_RESP_CODE.exec(trimmed);
  const responseCode = respMatch ? respMatch[1] || respMatch[2] : null;

  const slacMacMatch = RE_EVSIS_SLAC_EV_MAC.exec(trimmed);
  const evccMatch = RE_EVCC_ID.exec(trimmed);
  const evccId = slacMacMatch
    ? slacMacMatch[1].replace(/:/g, '').toUpperCase()
    : evccMatch
      ? evccMatch[1].toUpperCase()
      : null;

  const errMatch = RE_ERROR_CODE.exec(trimmed);
  const errorCode = errMatch ? errMatch[1] || errMatch[2] : null;

  // Telemetry extraction (supports key=val, JSON, XML tags, bracketed units, ISO 15118 PhysicalValue)
  const socMatch = RE_SOC.exec(trimmed) || RE_SOC_PARENS.exec(trimmed);
  let soc = socMatch ? Number(socMatch[1]) : null;
  if (soc !== null && (soc < 0 || soc > 100)) soc = null;

  const sohMatch = RE_SOH.exec(trimmed);
  let soh = sohMatch ? Number(sohMatch[1]) : null;
  if (soh !== null && (soh < 0 || soh > 100)) soh = null;

  let voltage: number | null = null;
  if (!evsisCpVolt) {
    const voltMatch = RE_VOLTAGE.exec(trimmed) || RE_VOLTAGE_SHORT.exec(trimmed);
    if (voltMatch) {
      let v = Number(voltMatch[1]);
      if (/mV/i.test(voltMatch[0]) && v > 1000) v = v / 1000;
      if (v >= 0 && v <= 1200) voltage = Number(v.toFixed(2));
    } else if (/Volt/i.test(trimmed) && RE_PHYS_VAL.test(trimmed)) {
      const pv = RE_PHYS_VAL.exec(trimmed);
      if (pv) {
        const scaled = Number(pv[1]) * Math.pow(10, Number(pv[2]));
        if (scaled >= 0 && scaled <= 1200) voltage = Number(scaled.toFixed(2));
      }
    } else {
      const vu = RE_VOLTAGE_UNIT.exec(trimmed);
      if (vu) {
        const v = Number(vu[1]);
        if (v >= 50 && v <= 1000) voltage = Number(v.toFixed(2));
      }
    }
  }

  let targetCurrent: number | null = null;
  const evsisAvailCurr = RE_EVSIS_AVAIL_CURR.exec(trimmed);
  if (evsisAvailCurr) {
    const tc = Number(evsisAvailCurr[1]) / 10;
    if (tc >= 0 && tc <= 200) targetCurrent = Number(tc.toFixed(1));
  } else {
    const tcMatch = RE_TARGET_CURRENT.exec(trimmed);
    if (tcMatch) {
      let tc = Number(tcMatch[1]);
      if (/mA/i.test(tcMatch[0]) && Math.abs(tc) > 200) tc = tc / 1000;
      if (tc >= -500 && tc <= 500) targetCurrent = Number(tc.toFixed(2));
    }
  }

  let current: number | null = null;
  if (!evsisAvailCurr) {
    const currMatch = RE_CURRENT.exec(trimmed) || RE_CURRENT_SHORT.exec(trimmed);
    if (currMatch) {
      let c = Number(currMatch[1]);
      if (/mA/i.test(currMatch[0]) && Math.abs(c) > 200) c = c / 1000;
      if (c >= -500 && c <= 500) current = Number(c.toFixed(2));
    } else if (/Curr/i.test(trimmed) && RE_PHYS_VAL.test(trimmed)) {
      const pv = RE_PHYS_VAL.exec(trimmed);
      if (pv) {
        const scaled = Number(pv[1]) * Math.pow(10, Number(pv[2]));
        if (scaled >= -500 && scaled <= 500) current = Number(scaled.toFixed(2));
      }
    } else {
      const cu = RE_CURRENT_UNIT.exec(trimmed);
      if (cu) {
        const c = Number(cu[1]);
        if (c >= 0 && c <= 200) current = Number(c.toFixed(2));
      }
    }
  }

  let powerKw: number | null = null;
  const pwrMatch = RE_POWER.exec(trimmed) || RE_POWER_UNIT.exec(trimmed);
  if (pwrMatch) {
    let p = Number(pwrMatch[1]);
    const unit = (pwrMatch[2] || '').toLowerCase();
    if (unit === 'w' || (!unit && !/kw/i.test(pwrMatch[0]) && p > 50)) {
      p = p / 1000;
    }
    if (p >= 0 && p <= 350) powerKw = Number(p.toFixed(3));
  } else if (voltage !== null && current !== null) {
    powerKw = Number(((voltage * Math.max(0, current)) / 1000).toFixed(3));
  }

  let energyKwh: number | null = null;
  const enMatch = RE_ENERGY.exec(trimmed) || RE_ENERGY_UNIT.exec(trimmed);
  if (enMatch) {
    let e = Number(enMatch[1]);
    const unit = (enMatch[2] || '').toLowerCase();
    if (unit === 'wh' || (/\bwh\b/i.test(enMatch[0]) && !/kwh/i.test(enMatch[0]))) {
      e = e / 1000;
    }
    if (e >= 0 && e <= 100000) energyKwh = Number(e.toFixed(3));
  }

  const tempMatch = RE_BATT_TEMP.exec(trimmed);
  let batteryTemp = tempMatch ? Number(tempMatch[1]) : null;
  if (batteryTemp !== null && (batteryTemp < -40 || batteryTemp > 120)) batteryTemp = null;

  const cellMaxMatch = RE_CELL_MAX_V.exec(trimmed);
  const cellMaxV = cellMaxMatch ? Number(cellMaxMatch[1]) : null;

  const cellMinMatch = RE_CELL_MIN_V.exec(trimmed);
  const cellMinV = cellMinMatch ? Number(cellMinMatch[1]) : null;

  let pwmDuty: number | null = null;
  const evsisPwmTrans = RE_EVSIS_PWM_TRANS.exec(trimmed);
  if (evsisPwmTrans) {
    const raw = Number(evsisPwmTrans[1]);
    pwmDuty = raw === 2000 ? 100 : raw <= 1000 ? Number((raw / 10).toFixed(1)) : null;
  } else {
    const evsisPwmCur = RE_EVSIS_PWM_CUR.exec(trimmed);
    if (evsisPwmCur) {
      const raw = Number(evsisPwmCur[1] || evsisPwmCur[2]);
      pwmDuty = raw === 2000 ? 100 : raw <= 1000 ? Number((raw / 10).toFixed(1)) : null;
    } else {
      const pwmMatch = RE_PWM.exec(trimmed);
      if (pwmMatch) {
        const d = Number(pwmMatch[1]);
        if (d >= 0 && d <= 100) pwmDuty = d;
      }
    }
  }

  const vasActive =
    (RE_VAS_HINT.test(trimmed) && !/\[VasBatteryData(?:Tx|Rx)\]\s+stop/i.test(trimmed)) ||
    soc !== null ||
    soh !== null ||
    batteryTemp !== null ||
    cellMaxV !== null;

  let targetVoltage: number | null = null;
  const tvMatch = RE_TARGET_VOLTAGE.exec(trimmed);
  if (tvMatch) {
    let tv = Number(tvMatch[1]);
    if (/mV/i.test(tvMatch[0]) && tv > 1000) tv = tv / 1000;
    if (tv >= 0 && tv <= 1200) targetVoltage = Number(tv.toFixed(2));
  }

  const row: SeccLogRow = {
    id: rowId,
    fileId,
    fileName,
    fileKind,
    lineNumber,
    timestampMs: tsMs,
    timestampStr: formatTimestamp(tsMs),
    level,
    module: moduleName,
    cpState,
    cpVoltage,
    v2gState,
    v2gDirection: null,
    v2gLatencyMs: null,
    responseCode,
    soc,
    soh,
    voltage,
    targetVoltage,
    current,
    targetCurrent,
    powerKw,
    energyKwh,
    batteryTemp,
    cellMaxV,
    cellMinV,
    pwmDuty,
    evccId,
    vasActive,
    errorCode,
    message: trimmed,
  };

  return { row, detectedFirmware };
}

// LTTB (Largest-Triangle-Three-Buckets) Downsampling preserving anomalies and V2G latency spikes
export function downsampleTelemetry(
  points: TelemetryPoint[],
  targetThreshold: number,
): TelemetryPoint[] {
  const len = points.length;
  if (len <= targetThreshold || targetThreshold < 3) {
    return points;
  }

  const sampled: TelemetryPoint[] = [];
  const every = (len - 2) / (targetThreshold - 2);
  let a = 0;

  sampled.push(points[a]);

  const yValue = (p: TelemetryPoint) =>
    p.powerKw ??
    (p.current !== null
      ? p.current * 0.22
      : p.soc ?? (p.v2gLatencyMs !== null ? p.v2gLatencyMs / 100 : p.cpVoltage ?? p.voltage ?? 0));

  for (let i = 0; i < targetThreshold - 2; i++) {
    const avgRangeStart = Math.floor((i + 1) * every) + 1;
    const avgRangeEnd = Math.min(Math.floor((i + 2) * every) + 1, len);
    const avgRangeLength = Math.max(1, avgRangeEnd - avgRangeStart);

    let avgX = 0;
    let avgY = 0;
    for (let j = avgRangeStart; j < avgRangeEnd; j++) {
      avgX += points[j].timestampMs;
      avgY += yValue(points[j]);
    }
    avgX /= avgRangeLength;
    avgY /= avgRangeLength;

    const rangeOffs = Math.floor(i * every) + 1;
    const rangeTo = Math.min(Math.floor((i + 1) * every) + 1, len - 1);

    const pointAX = points[a].timestampMs;
    const pointAY = yValue(points[a]);

    let maxArea = -1;
    let nextA = rangeOffs;
    let priorityIdx = -1;
    let highestSpikeMs = 0;

    for (let j = rangeOffs; j < rangeTo; j++) {
      const pt = points[j];
      if (pt.hasAnomaly) {
        priorityIdx = j;
        break;
      }
      if (pt.v2gLatencyMs !== null && pt.v2gLatencyMs >= 150 && pt.v2gLatencyMs > highestSpikeMs) {
        highestSpikeMs = pt.v2gLatencyMs;
        priorityIdx = j;
      }
      const area = Math.abs(
        (pointAX - avgX) * (yValue(pt) - pointAY) -
          (pointAX - pt.timestampMs) * (avgY - pointAY),
      );
      if (area > maxArea) {
        maxArea = area;
        nextA = j;
      }
    }

    const chosen = priorityIdx !== -1 ? priorityIdx : nextA;
    sampled.push(points[chosen]);
    a = chosen;
  }

  sampled.push(points[len - 1]);
  return sampled;
}

// Per-file deep EVSIS SECC ISO 15118-2 / 15118-21:2025 + VAS BatteryData Summary & Anomaly Engine
export function summarizeAndDiagnoseFile(
  fileMeta: {
    fileId: string;
    fileName: string;
    relativePath: string;
    fileKind: FileKind;
    fileSizeBytes: number;
    firmwareVersion: string;
    totalLines: number;
  },
  rows: SeccLogRow[],
): { summary: FileSummaryReport; anomalies: SeccAnomaly[] } {
  const anomalies: SeccAnomaly[] = [];
  const anomalyTimestamps = new Map<number, string>();
  let anomalySeq = 0;

  const pushAnomaly = (
    severity: AnomalySeverity,
    category: AnomalyCategory,
    code: string,
    title: string,
    row: SeccLogRow,
    metricEvidence: string,
    rootCause: string,
    recommendation: string,
  ) => {
    anomalySeq += 1;
    anomalies.push({
      id: `${fileMeta.fileId}-ANM-${anomalySeq}`,
      fileId: fileMeta.fileId,
      fileName: fileMeta.fileName,
      fileKind: fileMeta.fileKind,
      severity,
      category,
      code,
      title,
      timestampMs: row.timestampMs,
      timestampStr: row.timestampStr,
      lineNumber: row.lineNumber,
      metricEvidence,
      rawSnippet: row.message.slice(0, 260),
      rootCause,
      recommendation,
    });
    if (!anomalyTimestamps.has(row.timestampMs)) {
      anomalyTimestamps.set(row.timestampMs, title);
    }
  };

  let errorLineCount = 0;
  let warnLineCount = 0;
  let evccId: string | null = null;
  let evseId: string | null = null;
  let sessionId: string | null = null;

  let logStartMs: number | null = null;
  let logEndMs: number | null = null;
  let chargeStartMs: number | null = null;
  let chargeEndMs: number | null = null;

  let socStart: number | null = null;
  let socEnd: number | null = null;
  let sohSum = 0;
  let sohCount = 0;
  let battTempMin: number | null = null;
  let battTempMax: number | null = null;

  let voltageMin: number | null = null;
  let voltageMax: number | null = null;
  let voltageSum = 0;
  let voltageCount = 0;

  let currentMin: number | null = null;
  let currentMax: number | null = null;
  let currentSum = 0;
  let currentCount = 0;

  let powerSum = 0;
  let powerCount = 0;
  let powerPeakKw: number | null = null;

  let meterEnergyFirst: number | null = null;
  let meterEnergyLast: number | null = null;
  let integratedEnergyKwh = 0;

  let vasPacketCount = 0;
  let chargingStatusRowCount = 0;

  // ISO 15118-2 / 15118-3 / 15118-21:2025 Protocol & Timing Telemetry
  let exiDecodedCount = 0;
  let v2gParseDisabled = false;
  let slacAvgAttenDb: number | null = null;
  let slacLinkTimeMs: number | null = null;
  let slacLinkReadyTs: number | null = null;
  let sdpReqTs: number | null = null;
  let sdpLatencyMs: number | null = null;
  let sdpSequenceMs: number | null = null;
  let sdpSecurity: 'TLS' | 'NO_TLS' | null = null;
  let sdpEndpoint: string | null = null;
  let appProtoNegotiated = false;
  let appProtoDinRejected = false;
  let isDcSession = false;
  let dinProtocolNegotiated = false;

  // Steady-state DC current tracking deviation tracker
  let prevTargetCurrentForStability: number | null = null;
  let steadyTargetCycles = 0;
  let maxCurrDevAbs = 0;
  let maxCurrDevSigned = 0;
  let maxCurrDevPct = 0;
  let maxCurrDevTarget = 0;
  let maxCurrDevPresent = 0;
  let maxCurrDevRow: SeccLogRow | null = null;
  let currDevOver4Count = 0;

  let lastV2gRxTs: number | null = null;
  let lastV2gRxStage: string | null = null;
  let prevV2gRxTs: number | null = null;
  let v2gMaxRxGapMs = 0;
  let v2gMaxLatencyMs: number | null = null;
  let v2gLatencySum = 0;
  let v2gLatencyCount = 0;
  let v2gSlowRespCount = 0;
  let v2gPerfViolationCount = 0;

  let bcFallbackCount = 0;
  let contactorEmergencyCount = 0;
  let linkDownExpiredMs: number | null = null;
  let vasSocketStopTimeoutMs: number | null = null;

  let vasSvcId: string | null = null;
  let vasSvcName: string | null = null;
  let vasSvcEndpoint: string | null = null;
  let evParamsSummary: string | null = null;

  const v2gStageSet = new Set<string>();
  const cpTransitions: string[] = [];

  // Stateful tracking for sequence / anomaly detection
  let lastCpState: string | null = null;
  let lastCpVoltage: number | null = null;
  let lastPwmDuty: number | null = null;
  let lastV2gState: string | null = null;
  let lastSoc: number | null = null;
  let lastSocTs = 0;
  let lastSocChangeTs = 0;
  let lastVasTs = 0;
  let lastVoltage: number | null = null;
  let lastTargetVoltage: number | null = null;
  let lastCurrent: number | null = null;
  let lastTargetCurrent: number | null = null;
  let lastPowerKw: number | null = null;
  let lastEnergyKwh: number | null = null;
  let lastSoh: number | null = null;
  let lastTemp: number | null = null;
  let lastCellMaxV: number | null = null;
  let lastCellMinV: number | null = null;
  let lastChargingPowerTs = 0;
  let isCurrentlyCharging = false;

  // Smart sampling threshold for massive 220k-line EXI logs
  const isMassiveLog = rows.length > 5_000;
  let lastEmittedPointTs = -1;

  // Cooldown map to prevent spamming hundreds of duplicate alerts
  const lastAlertByKey = new Map<string, number>();
  const canAlert = (key: string, tsMs: number, cooldownMs = 60_000) => {
    const prev = lastAlertByKey.get(key);
    if (prev !== undefined && tsMs - prev < cooldownMs) return false;
    lastAlertByKey.set(key, tsMs);
    return true;
  };

  const rawPoints: TelemetryPoint[] = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const msg = r.message;

    if (
      !isDcSession &&
      (r.module === 'DIN_V2G' ||
        msg.includes('[DIN]') ||
        r.v2gState === 'CableCheck' ||
        r.v2gState === 'PreCharge' ||
        r.v2gState === 'CurrentDemand' ||
        r.v2gState === 'WeldingDetection' ||
        (r.voltage !== null && r.voltage > 280))
    ) {
      isDcSession = true;
    }
    if (r.module === 'DIN_V2G' || msg.includes('[DIN]')) {
      dinProtocolNegotiated = true;
    }

    if (r.level === 'ERROR' || r.level === 'FATAL') errorLineCount++;
    if (r.level === 'WARN') warnLineCount++;
    if (!evccId && r.evccId) evccId = r.evccId;

    if (logStartMs === null || r.timestampMs < logStartMs) logStartMs = r.timestampMs;
    if (logEndMs === null || r.timestampMs > logEndMs) logEndMs = r.timestampMs;

    let rowLatencyMs: number | null = null;
    let isImportantProtocolEvent = false;

    // Track EXI decoded frames, Req→Res latency, and ISO 15118-21 timers
    if (r.v2gDirection) {
      exiDecodedCount++;

      if (r.v2gState === 'SDP') {
        isImportantProtocolEvent = true;
        if (r.v2gDirection === 'RX') {
          sdpReqTs = r.timestampMs;
          if (slacLinkReadyTs !== null && sdpSequenceMs === null) {
            sdpSequenceMs = Math.max(0, r.timestampMs - slacLinkReadyTs);
          }
          if (msg.includes('NO_TLS')) sdpSecurity = 'NO_TLS';
          else if (msg.includes('TLS')) sdpSecurity = 'TLS';
        } else if (r.v2gDirection === 'TX') {
          if (sdpReqTs !== null && sdpLatencyMs === null) {
            sdpLatencyMs = Math.max(0, r.timestampMs - sdpReqTs);
            rowLatencyMs = sdpLatencyMs;
            r.v2gLatencyMs = rowLatencyMs;
          }
          const epM = /SDPRes\s*\(([^)]+)\)/.exec(msg);
          if (epM) sdpEndpoint = epM[1];
        }
      } else if (r.v2gState) {
        if (r.v2gDirection === 'RX') {
          if (prevV2gRxTs !== null && isCurrentlyCharging) {
            const gap = r.timestampMs - prevV2gRxTs;
            if (gap > v2gMaxRxGapMs && gap < 3_600_000) {
              v2gMaxRxGapMs = gap;
            }
          }
          prevV2gRxTs = r.timestampMs;
          lastV2gRxTs = r.timestampMs;
          lastV2gRxStage = r.v2gState;
        } else if (r.v2gDirection === 'TX') {
          if (lastV2gRxTs !== null && lastV2gRxStage === r.v2gState) {
            const lat = r.timestampMs - lastV2gRxTs;
            if (lat >= 0 && lat < 60_000) {
              rowLatencyMs = lat;
              r.v2gLatencyMs = lat;
              v2gLatencySum += lat;
              v2gLatencyCount++;
              if (v2gMaxLatencyMs === null || lat > v2gMaxLatencyMs) {
                v2gMaxLatencyMs = lat;
              }
              if (lat > 50) v2gSlowRespCount++;
              if (lat > 2000) {
                v2gPerfViolationCount++;
                if (canAlert('V2G_PERF_VIOLATION', r.timestampMs, 30_000)) {
                  pushAnomaly(
                    'critical',
                    'protocol',
                    'V2G_PERF_TIMEOUT_EXCEEDED',
                    `ISO 15118-2/21 SECC 응답 성능 시간 초과 (${lat.toLocaleString()} ms)`,
                    r,
                    `${r.v2gState}Req → Res 지연: ${lat.toLocaleString()} ms (표준 상한: 2,000 ms)`,
                    'SECC가 V2G 요청 수신 후 ISO 15118-2 / ISO 15118-21 V2G_SECC_Msg_Performance_Time(2,000 ms) 이내에 응답하지 못했습니다. PLC 버퍼 정체, CPU 스레드 블로킹 또는 CAN/VAS 소켓 대기 지연이 원인입니다.',
                    '해당 시각 전후의 SECC 시스템 부하, CAN 통신 지연 및 PLC 모뎀(QCA7000) 드라이버 인터럽트 로그를 점검하십시오.',
                  );
                }
              } else if (lat >= 500 && canAlert('V2G_RESP_JITTER', r.timestampMs, 3_600_000)) {
                pushAnomaly(
                  'warning',
                  'protocol',
                  'V2G_RESPONSE_JITTER',
                  `V2G SECC 응답 지연 급증 (${lat.toLocaleString()} ms)`,
                  r,
                  `${r.v2gState}Req → Res 지연: ${lat.toLocaleString()} ms (권장 < 50 ms, 상한 2,000 ms)`,
                  '정상적인 0~10ms 응답 주기 대비 SECC 처리 지연이 500ms 이상 일시 급증했습니다. 반복 발생 시 차량 EVCC 타임아웃으로 이어질 수 있습니다.',
                  '충전 중 백그라운드 태스크(로그 플러시, VAS TCP 송신, OCPP 폴링)와 V2G 메인 루프 간 락 경합 여부를 확인하십시오.',
                );
              }
            }
            lastV2gRxTs = null;
          }
        }

        // Extract decoded session / negotiation metadata from non-ChargingStatus/CurrentDemand EXI messages
        if (r.v2gState !== 'ChargingStatus' && r.v2gState !== 'CurrentDemand') {
          isImportantProtocolEvent = true;
          if (r.v2gState === 'supportedAppProtocol' && r.v2gDirection === 'TX' && r.responseCode?.startsWith('OK')) {
            appProtoNegotiated = true;
          }
          if (r.v2gState === 'SessionSetup' && r.v2gDirection === 'TX') {
            const evseM = /EVSEID=([A-Za-z0-9*_-]+)/.exec(msg);
            if (evseM) evseId = evseM[1];
            const sessM = /SessionID=([0-9A-F]+)/.exec(msg);
            if (sessM) sessionId = sessM[1];
          }
          if (r.v2gState === 'ServiceDiscovery' && r.v2gDirection === 'TX') {
            const nameM = /VAS="([^"]+)"/.exec(msg);
            if (nameM) vasSvcName = nameM[1];
          }
          if (r.v2gState === 'ServiceDetail') {
            const idM = /ServiceID=(\d+)/.exec(msg);
            if (idM) vasSvcId = idM[1];
            if (r.v2gDirection === 'TX') {
              const epM = /ServiceDetailRes\s*\((?:OK,\s*)?([^)]+)\)/.exec(msg);
              if (epM) vasSvcEndpoint = epM[1];
            }
          }
          if (r.v2gState === 'ChargeParameterDiscovery' && r.v2gDirection === 'RX') {
            const evM = /ChargeParameterDiscoveryReq\s*\(([^)]+)\)/.exec(msg);
            if (evM) evParamsSummary = evM[1];
          }
          if (r.v2gState === 'ChargeParameterDiscovery' && r.v2gDirection === 'TX' && isDcSession) {
            const evseM = /ChargeParameterDiscoveryRes\s*\(([^)]+)\)/.exec(msg);
            if (evseM) {
              evParamsSummary = evParamsSummary
                ? `DIN DC · ${evParamsSummary} / EVSE(${evseM[1]})`
                : `DIN DC · EVSE(${evseM[1]})`;
            }
          }
          if (r.v2gState === 'PowerDelivery' && r.v2gDirection === 'RX') {
            if (msg.includes('ChargeProgress=Start') || msg.includes('ReadyToCharge=true')) {
              isCurrentlyCharging = true;
              if (chargeStartMs === null) chargeStartMs = r.timestampMs;
              chargeEndMs = r.timestampMs;
            } else if (msg.includes('ChargeProgress=Stop') || msg.includes('ReadyToCharge=false')) {
              if (chargeStartMs !== null) chargeEndMs = r.timestampMs;
              isCurrentlyCharging = false;
            }
          }
        }
        // Detect EV error code reported inside DIN CurrentDemandReq/PreChargeReq EXI frame
        if (r.errorCode && r.errorCode.startsWith('EV_ERR_') && canAlert(`EXI_${r.errorCode}`, r.timestampMs, 30_000)) {
          isImportantProtocolEvent = true;
          pushAnomaly(
            'critical',
            'protocol',
            r.errorCode,
            `차량 DC EV 오류 코드 수신 (${r.errorCode.replace(/^EV_ERR_\d+_/, '')})`,
            r,
            `${r.v2gState}Req · ${r.errorCode} · TargetI=${r.targetCurrent ?? '-'}A, TargetV=${r.targetVoltage ?? '-'}V`,
            '차량 EVCC가 DIN 70121 DC_EVStatus.EVErrorCode에 고장 코드를 설정하고 요청 전류/전압을 0으로 차단했습니다. 차량 배터리(RESS) 보호 동작, 전류 추종 편차 과다 또는 내부 인터록 오류가 원인입니다.',
            '고장 발생 직전 1~5초 구간의 TargetCurrent vs PresentCurrent 편차, 출력 전압 급변 및 차량 BMS 고장 코드(DTC)를 교차 점검하십시오.',
          );
        }
      }
    } else {
      // Non-EXI native EVSIS SECC firmware log inspection
      if (msg.includes('.v2g_parse(0)')) {
        v2gParseDisabled = true;
      }
      if (/SeccStatus\.evErrorCode\(\d+\)\s*->\s*([1-9]\d*)/.test(msg)) {
        const m = /SeccStatus\.evErrorCode\(\d+\)\s*->\s*(\d+)/.exec(msg);
        const codeNum = m ? m[1] : '?';
        isImportantProtocolEvent = true;
        if (canAlert(`SECC_EV_ERR_${codeNum}`, r.timestampMs, 30_000)) {
          pushAnomaly(
            'critical',
            'protocol',
            `EV_ERROR_CODE_${codeNum}`,
            `SECC 감지: 차량 EVErrorCode=${codeNum} 고장 전환`,
            r,
            `SeccStatus.evErrorCode: 0 → ${codeNum} (4 = FAILED_EVRESSMalfunction)`,
            '충전 중 차량 EVCC가 DC_EVStatus.EVErrorCode를 0(정상)에서 오류 상태로 변경하여 SECC가 즉시 충전 중단 시퀀스에 진입했습니다.',
            '해당 시점의 CurrentDemandReq/Res 전류·전압 편차 및 차량측 고전압 배터리/BMS 이상 이력을 점검하십시오.',
          );
        }
      }
      if (/SeccErrorCode\(0\)\s*->\s*(\d+)\(([^)]+)\)/.test(msg)) {
        const m = /SeccErrorCode\(0\)\s*->\s*(\d+)\(([^)]+)\)/.exec(msg);
        if (m && canAlert(`SECC_ERR_${m[1]}`, r.timestampMs, 30_000)) {
          isImportantProtocolEvent = true;
          pushAnomaly(
            'critical',
            'hardware',
            `SECC_ERR_${m[1]}_${m[2]}`,
            `SECC 충전 중 오류 발생: ${m[2]} (코드 ${m[1]})`,
            r,
            `SeccErrorCode: 0 → ${m[1]} (${m[2]})`,
            m[2].includes('WrongCPLevel')
              ? 'DC 충전 진행 중(SECC_LegacyS_Charging) 정상 종료(PowerDelivery Stop) 이전에 차량이 S2 스위치를 개방하여 CP 상태가 C(6V)에서 B(9V)로 급전환되었습니다.'
              : `SECC 내부 상태 머신이 충전 중 치명적 오류(${m[2]})를 감지하여 SECC_LegacyS_Error 상태로 천이했습니다.`,
            '선행 발생한 차량 EVErrorCode, 파워모듈 전류 오버슈트 및 CP 파일럿 전압 파형을 함께 분석하십시오.',
          );
        }
      }
      if (msg.includes('CM_ATTEN_CHAR_IND_AVG_AAG=')) {
        const m = /CM_ATTEN_CHAR_IND_AVG_AAG=\(?(\d+)\)?/.exec(msg);
        if (m) slacAvgAttenDb = Number(m[1]);
        isImportantProtocolEvent = true;
      }
      if (msg.includes('D_LINK_READY')) {
        const m = /Link Established Time\((\d+)\)/.exec(msg);
        if (m) slacLinkTimeMs = Number(m[1]);
        slacLinkReadyTs = r.timestampMs;
        isImportantProtocolEvent = true;
      }
      if (/not support\(0\),\s*DIN/i.test(msg)) {
        appProtoDinRejected = true;
      }
      if (msg.includes('[BC_FALLBACK]') && /triggerStateE\([^)]*->\s*1\)/.test(msg)) {
        bcFallbackCount++;
        isImportantProtocolEvent = true;
        if (canAlert('BC_FALLBACK', r.timestampMs, 120_000)) {
          pushAnomaly(
            'warning',
            'hardware',
            'BC_FALLBACK_STATE_E',
            '대기 구간 BC Fallback State E 강제 트리거 감지',
            r,
            `[BC_FALLBACK] triggerStateE (발생 누적 ${bcFallbackCount}회)`,
            'IDLE_WAIT 상태에서 충전 제어 명령(chargingControl=4) 또는 통신 재시도 조건에 의해 SECC가 CP State E(0V) 리셋 시퀀스를 반복 실행했습니다.',
            '상위 충전기 제어기(UI/Main Board)와 SECC 간 CAN chargingControl 명령 주기 및 대기 중 BC Fallback 정책을 확인하십시오.',
          );
        }
      }
      if (msg.includes('CAN_ID_SECC_EMERGENCY_NOTIF')) {
        contactorEmergencyCount++;
        isImportantProtocolEvent = true;
        if (canAlert('CONTACTOR_EMERG', r.timestampMs, 30_000)) {
          pushAnomaly(
            'warning',
            'hardware',
            'CP_CONTACTOR_EMERGENCY_NOTIF',
            '종료 구간 CP C→B 전환 시 릴레이(Contactor) 미개방 비상 통지',
            r,
            `CP C→B 전환 시 evseContactor=1 유지 (CAN_ID_SECC_EMERGENCY_NOTIF 발생)`,
            '충전 종료 시 차량이 S2 스위치를 개방(CP C→B)한 시점에 EVSE 출력 릴레이(Contactor)가 아직 개방되지 않아 SECC가 비상 개방 통지를 송신했습니다(IEC 61851-1 §6.3.2 릴레이 시퀀스 지연).',
            'PowerDelivery(Stop) 수신 직후 릴레이 개방 지연시간(약 20~150ms)을 점검하고, 충전기 제어보드의 AC 마그네틱 컨택터 차단 응답속도를 확인하십시오.',
          );
        }
      }
      if (msg.includes("wait 'link down' expired")) {
        const m = /expired\((\d+)\s*ms\)/.exec(msg);
        linkDownExpiredMs = m ? Number(m[1]) : 2000;
        isImportantProtocolEvent = true;
        if (canAlert('HPGP_LINK_DOWN_EXP', r.timestampMs, 60_000)) {
          pushAnomaly(
            'warning',
            'protocol',
            'HPGP_LINK_DOWN_TIMEOUT',
            `HPGP 데이터 링크 종료 대기 조기 만료 (${linkDownExpiredMs.toLocaleString()} ms 워크어라운드)`,
            r,
            `실측 대기: ${linkDownExpiredMs.toLocaleString()} ms → 강제 Down (ISO 15118-21 Table 2 기준: 25,000 ms)`,
            'SessionStop 이후 PLC 데이터 링크 종료 대기 타이머가 2초 만에 만료되어 SECC가 강제로 hpgpLinkStatus=false 워크어라운드를 수행했습니다. ISO 15118-21:2025 Table 2의 T_match_leave_Termination_Timeout(25s) 대비 과도하게 짧은 설정입니다.',
            '연속 충전 세션 재연결 시 잔존 SLAC 세션 충돌을 방지하기 위해 SECC 펌웨어의 link-down 대기 타임아웃을 ISO 15118-21 규격과 정합성 있게 검토하십시오.',
          );
        }
      }
      if (/\[VasBatteryDataTx\]\s+stop\s+Tx.*\((\d+)\s*ms\s+passed\)/i.test(msg)) {
        const m = /\((\d+)\s*ms\s+passed\)/i.exec(msg);
        vasSocketStopTimeoutMs = m ? Number(m[1]) : 3000;
        isImportantProtocolEvent = true;
        if (canAlert('VAS_TX_STOP_TIMEOUT', r.timestampMs, 60_000)) {
          pushAnomaly(
            'info',
            'vas',
            'VAS_SOCKET_CLOSE_TIMEOUT',
            `VAS BatteryData TCP 소켓 종료 대기 타임아웃 (${vasSocketStopTimeoutMs.toLocaleString()} ms)`,
            r,
            `[VasBatteryDataTx] stop Tx (${vasSocketStopTimeoutMs.toLocaleString()} ms 경과)`,
            '충전 종료 후 차량 EVCC의 VAS 전용 TCP 소켓(Port 55118) 정상 Close 대기 시간이 초과되어 SECC가 UI Agent 송신을 강제 종료했습니다.',
            'VAS BatteryData 데이터는 별도 TCP 소켓으로 UI Agent에 전달되므로, SOC/셀온도 상세 분석이 필요한 경우 UI Agent 측 VAS 수신 로그를 함께 수집하십시오.',
          );
        }
      }
      if (msg.includes('SECC_LegacyS_Charging')) {
        isImportantProtocolEvent = true;
        if (msg.includes('-> SECC_LegacyS_Charging')) {
          isCurrentlyCharging = true;
          if (chargeStartMs === null) chargeStartMs = r.timestampMs;
          chargeEndMs = r.timestampMs;
        } else if (msg.includes('SECC_LegacyS_Charging ->')) {
          if (chargeStartMs !== null) chargeEndMs = r.timestampMs;
          isCurrentlyCharging = false;
        }
      }
    }

    if (r.cpVoltage !== null) {
      lastCpVoltage = r.cpVoltage;
      isImportantProtocolEvent = true;
    }
    if (r.pwmDuty !== null) {
      lastPwmDuty = r.pwmDuty;
      isImportantProtocolEvent = true;
    }

    if (r.cpState) {
      if (r.cpState !== lastCpState) {
        cpTransitions.push(`${lastCpState ? `${lastCpState}→` : ''}${r.cpState}`);
        isImportantProtocolEvent = true;
        if (
          lastCpState === 'C' &&
          (r.cpState === 'E' || r.cpState === 'F') &&
          canAlert('CP_FAULT', r.timestampMs, 30_000)
        ) {
          pushAnomaly(
            'critical',
            'hardware',
            `CP_STATE_${r.cpState}`,
            `충전 중 CP 제어 파일럿 이상 (${lastCpState} → ${r.cpState})`,
            r,
            `CP State: ${lastCpState} → ${r.cpState}${r.pwmDuty !== null ? `, PWM: ${r.pwmDuty}%` : ''}`,
            '충전 중 Control Pilot 신호선이 단선/단락되었거나 EVSE 내부 안전 차단(RCMU, 비상정지, 릴레이 이상)이 동작했습니다.',
            'CP 파일럿 회로 전압(-12V/+12V/+6V) 및 커넥터 체결 상태, EVSE 안전 인터록 로그를 점검하십시오.',
          );
        } else if (
          isCurrentlyCharging &&
          lastCpState === 'C' &&
          r.cpState === 'A' &&
          canAlert('CP_UNPLUG', r.timestampMs, 30_000)
        ) {
          pushAnomaly(
            'warning',
            'hardware',
            'CP_ABRUPT_DISCONNECT',
            'SessionStop 이전 급작스러운 커넥터 분리 (CP C → A)',
            r,
            `CP State: C → A (전류: ${lastCurrent ?? 0}A)`,
            '정상적인 ISO 15118-2 SessionStop 시퀀스 완료 전에 커넥터가 분리되거나 차량측 S2 스위치가 강제 개방되었습니다.',
            '커넥터 락킹 핀 마모 여부 및 차량측 충전 중단 사유(사용자 강제 종료 vs 커넥터 접촉 불량)를 확인하십시오.',
          );
        }
      }
      lastCpState = r.cpState;
    }

    if (r.v2gState) {
      v2gStageSet.add(r.v2gState);
      lastV2gState = r.v2gState;
      if (r.v2gState === 'ChargingStatus' || r.v2gState === 'MeteringReceipt') {
        chargingStatusRowCount++;
      }
      if (r.v2gState === 'SessionStop') {
        isCurrentlyCharging = false;
      }
    }

    // Track active charging state
    const rowIndicatesCharging =
      (r.current !== null && r.current >= 0.5) ||
      (r.powerKw !== null && r.powerKw >= 0.15) ||
      (r.v2gState === 'CurrentDemand' && r.targetCurrent !== null && r.targetCurrent >= 0.5) ||
      (r.v2gState === 'ChargingStatus' && (lastCurrent === null || lastCurrent >= 0.5)) ||
      (r.cpState === 'C' &&
        (lastV2gState === 'PowerDelivery' ||
          lastV2gState === 'ChargingStatus' ||
          lastV2gState === 'CurrentDemand'));

    if (rowIndicatesCharging) {
      isCurrentlyCharging = true;
      if (chargeStartMs === null) chargeStartMs = r.timestampMs;
      chargeEndMs = r.timestampMs;
    } else if (r.current !== null && r.current < 0.2 && r.cpState !== 'C' && r.v2gState !== 'CurrentDemand') {
      isCurrentlyCharging = false;
    }

    // Update electrical telemetry & integrate energy
    if (r.voltage !== null) {
      lastVoltage = r.voltage;
      const includeInVoltStats =
        r.voltage >= 10 && (!isDcSession || r.v2gState !== 'PreCharge');
      if (includeInVoltStats) {
        voltageSum += r.voltage;
        voltageCount++;
        if (voltageMin === null || r.voltage < voltageMin) voltageMin = r.voltage;
        if (voltageMax === null || r.voltage > voltageMax) voltageMax = r.voltage;
      }

      // Apply AC 220V ±10% OVP/UVP check ONLY on AC sessions (skip DIN/ISO DC fast charging > 275V)
      if (!isDcSession) {
        if (r.voltage > 242 && canAlert('OVP', r.timestampMs, 90_000)) {
          pushAnomaly(
            'critical',
            'electrical',
            'AC_OVER_VOLTAGE',
            `AC 입력 과전압 감지 (${r.voltage.toFixed(1)} V)`,
            r,
            `측정 전압: ${r.voltage.toFixed(1)} V (정상 기준: 220V ±10%, 상한 242V)`,
            '계통 수전 전압 상승 또는 중성선(N상) 접촉 불량으로 인해 완속 충전기 입력 전압이 정격 허용 범위를 초과했습니다.',
            '분전반 계통 전압 및 중성선 단자 체결 토크를 점검하고, SECC 과전압 보호 임계값 동작 이력을 확인하십시오.',
          );
        } else if (r.voltage > 10 && r.voltage < 198 && canAlert('UVP', r.timestampMs, 90_000)) {
          pushAnomaly(
            'warning',
            'electrical',
            'AC_UNDER_VOLTAGE',
            `AC 입력 저전압 강하 감지 (${r.voltage.toFixed(1)} V)`,
            r,
            `측정 전압: ${r.voltage.toFixed(1)} V (정상 기준: 220V ±10%, 하한 198V)`,
            '동시 부하 증가로 인한 선로 전압 강하 또는 입력 케이블 규격 미달/접속부 발열 저항 증가가 원인일 수 있습니다.',
            '피크 부하 시간대 계통 전압 강하율 및 충전기 입력 단자대 발열 상태를 측정하십시오.',
          );
        }
      }
    }

    if (r.targetVoltage !== null) {
      lastTargetVoltage = r.targetVoltage;
    }
    if (r.targetCurrent !== null) {
      if (
        prevTargetCurrentForStability !== null &&
        Math.abs(r.targetCurrent - prevTargetCurrentForStability) <= 0.3
      ) {
        steadyTargetCycles++;
      } else {
        steadyTargetCycles = 0;
      }
      prevTargetCurrentForStability = r.targetCurrent;
      if (lastTargetCurrent !== r.targetCurrent && !isDcSession) isImportantProtocolEvent = true;
      lastTargetCurrent = r.targetCurrent;
    }

    if (r.current !== null) {
      // DC Steady-state TargetCurrent vs PresentCurrent tracking deviation check (>=5 flat cycles)
      if (
        isDcSession &&
        r.v2gState === 'CurrentDemand' &&
        steadyTargetCycles >= 5 &&
        lastTargetCurrent !== null &&
        lastTargetCurrent >= 20 &&
        r.current >= 5
      ) {
        const signedDev = r.current - lastTargetCurrent;
        const absDev = Math.abs(signedDev);
        const pctDev = (signedDev / lastTargetCurrent) * 100;
        if (absDev >= 4.0) currDevOver4Count++;
        if (absDev > maxCurrDevAbs) {
          maxCurrDevAbs = absDev;
          maxCurrDevSigned = signedDev;
          maxCurrDevPct = pctDev;
          maxCurrDevTarget = lastTargetCurrent;
          maxCurrDevPresent = r.current;
          maxCurrDevRow = r;
        }
      }

      if (
        !isDcSession &&
        isCurrentlyCharging &&
        lastCurrent !== null &&
        lastCurrent >= 12 &&
        r.current >= 0.5 &&
        r.current < lastCurrent * 0.55 &&
        lastCpState === 'C' &&
        (lastSoc === null || lastSoc < 85) &&
        canAlert('CURR_DERATE', r.timestampMs, 120_000)
      ) {
        pushAnomaly(
          'warning',
          'electrical',
          'CURRENT_DERATING_DROP',
          `충전 중 급격한 전류 저감 (${lastCurrent.toFixed(1)}A → ${r.current.toFixed(1)}A)`,
          r,
          `전류 변화: ${lastCurrent.toFixed(1)}A → ${r.current.toFixed(1)}A (SOC: ${lastSoc ?? '-'}%)`,
          'SOC 85% 미만 구간에서 전류가 45% 이상 급감했습니다. 충전기 내부 온도 상승에 따른 Derating, 스마트 부하제어(OCPP ChargingProfile) 또는 차량 OBC 온도 보호가 의심됩니다.',
          '충전기 내부/커넥터 온도 센서 값과 OCPP SetChargingProfile 수신 이력 및 PWM Duty 변경 로그를 교차 검증하십시오.',
        );
      }

      lastCurrent = r.current;
      if (r.current >= 0.2) {
        currentSum += r.current;
        currentCount++;
        if (currentMin === null || r.current < currentMin) currentMin = r.current;
      }
      if (currentMax === null || r.current > currentMax) currentMax = r.current;
    }

    const effectivePowerKw =
      r.powerKw !== null
        ? r.powerKw
        : lastVoltage !== null && r.current !== null
          ? Number(((lastVoltage * Math.max(0, r.current)) / 1000).toFixed(3))
          : null;

    if (effectivePowerKw !== null) {
      if (lastChargingPowerTs > 0 && lastPowerKw !== null && lastPowerKw > 0.1) {
        const dtHours = (r.timestampMs - lastChargingPowerTs) / 3_600_000;
        if (dtHours > 0 && dtHours < 0.25) {
          integratedEnergyKwh += ((lastPowerKw + effectivePowerKw) / 2) * dtHours;
        }
      }
      lastPowerKw = effectivePowerKw;
      lastChargingPowerTs = r.timestampMs;

      if (effectivePowerKw >= 0.1) {
        powerSum += effectivePowerKw;
        powerCount++;
      }
      if (powerPeakKw === null || effectivePowerKw > powerPeakKw) {
        powerPeakKw = effectivePowerKw;
      }
    }

    if (r.energyKwh !== null) {
      lastEnergyKwh = r.energyKwh;
      if (meterEnergyFirst === null) meterEnergyFirst = r.energyKwh;
      meterEnergyLast = r.energyKwh;
    }

    // VAS BatteryData telemetry & anomaly checks
    if (r.vasActive) {
      vasPacketCount++;
      if (
        isCurrentlyCharging &&
        lastVasTs > 0 &&
        r.timestampMs - lastVasTs > 180_000 &&
        canAlert('VAS_GAP', r.timestampMs, 180_000)
      ) {
        const gapSec = Math.round((r.timestampMs - lastVasTs) / 1000);
        pushAnomaly(
          'warning',
          'vas',
          'VAS_PACKET_GAP',
          `VAS BatteryData 수신 지연/단절 (${gapSec}초 공백)`,
          r,
          `수신 공백: ${gapSec}초 (정상 주기: 1~30초)`,
          '충전 중 차량 EVCC와 SECC 간 ISO 15118-2 VAS(BatteryData) 페이로드 교환이 일시 중단되거나 PLC 링크 품질이 저하되었습니다.',
          'PLC 모뎀 신호 감쇠(Attenuation) 및 SECC v0.0.12 VAS 핸들러 타임아웃/재전송 설정을 점검하십시오.',
        );
      }
      lastVasTs = r.timestampMs;
    }

    if (r.soc !== null) {
      if (socStart === null) socStart = r.soc;
      socEnd = r.soc;

      if (lastSoc !== null && lastSocTs > 0) {
        const dtSec = (r.timestampMs - lastSocTs) / 1000;
        const diff = Math.abs(r.soc - lastSoc);
        if (dtSec > 0 && dtSec <= 60 && diff >= 6 && canAlert('SOC_JUMP', r.timestampMs, 120_000)) {
          pushAnomaly(
            'warning',
            'vas',
            'SOC_ABRUPT_JUMP',
            `차량 SOC 비정상 급변 (${lastSoc.toFixed(1)}% → ${r.soc.toFixed(1)}%)`,
            r,
            `ΔSOC: ${(r.soc - lastSoc).toFixed(1)}% / ${Math.round(dtSec)}초`,
            '완속(AC 7kW급) 충전 중 짧은 시간에 SOC가 6% 이상 급변했습니다. VAS 패킷 파싱 오프셋 오류 또는 차량 BMS SOC 재보정 이벤트일 가능성이 높습니다.',
            'VAS BatteryData 원본 Hex/JSON 페이로드의 스케일링(Factor/Offset) 규격과 차량 BMS 상태를 확인하십시오.',
          );
        }
        if (r.soc !== lastSoc) {
          lastSocChangeTs = r.timestampMs;
        } else if (
          isCurrentlyCharging &&
          lastCurrent !== null &&
          lastCurrent >= 10 &&
          r.soc < 98 &&
          lastSocChangeTs > 0 &&
          r.timestampMs - lastSocChangeTs > 1_200_000 &&
          canAlert('SOC_STALL', r.timestampMs, 900_000)
        ) {
          const stallMin = Math.round((r.timestampMs - lastSocChangeTs) / 60_000);
          pushAnomaly(
            'info',
            'vas',
            'SOC_STALL',
            `충전 중 SOC 값 정체 (${stallMin}분간 ${r.soc.toFixed(1)}% 고정)`,
            r,
            `전류: ${lastCurrent.toFixed(1)}A 유지 중 ${stallMin}분간 SOC 변화 없음`,
            '차량 배터리 히팅/공조 부하 소비 또는 EVCC VAS DynamicBatteryData 갱신 지연으로 SOC가 고정 보고되고 있습니다.',
            '차량측 계기판 SOC와 전력량계 누적 kWh 증가량을 비교하여 VAS 데이터 갱신 여부를 확인하십시오.',
          );
        }
      } else {
        lastSocChangeTs = r.timestampMs;
      }

      lastSoc = r.soc;
      lastSocTs = r.timestampMs;
    }

    if (r.soh !== null) {
      lastSoh = r.soh;
      sohSum += r.soh;
      sohCount++;
    }

    if (r.batteryTemp !== null) {
      lastTemp = r.batteryTemp;
      if (battTempMin === null || r.batteryTemp < battTempMin) battTempMin = r.batteryTemp;
      if (battTempMax === null || r.batteryTemp > battTempMax) battTempMax = r.batteryTemp;

      if (r.batteryTemp >= 50 && canAlert('BATT_TEMP_CRIT', r.timestampMs, 180_000)) {
        pushAnomaly(
          'critical',
          'vas',
          'BATTERY_OVERTEMP',
          `배터리 고온 경고 (${r.batteryTemp.toFixed(1)} °C)`,
          r,
          `VAS 배터리 온도: ${r.batteryTemp.toFixed(1)} °C (임계 기준: 50°C)`,
          'VAS BatteryData에서 보고된 차량 배터리 팩 온도가 안전 경계치(50°C)에 도달했습니다.',
          '즉시 충전 전류 제한 또는 충전 중단 여부를 확인하고 차량 열관리(냉각) 계통 점검을 권고하십시오.',
        );
      } else if (r.batteryTemp >= 45 && canAlert('BATT_TEMP_WARN', r.timestampMs, 300_000)) {
        pushAnomaly(
          'warning',
          'vas',
          'BATTERY_TEMP_HIGH',
          `배터리 온도 상승 주의 (${r.batteryTemp.toFixed(1)} °C)`,
          r,
          `VAS 배터리 온도: ${r.batteryTemp.toFixed(1)} °C (주의 기준: 45°C)`,
          '충전 중 배터리 온도가 45°C 이상으로 상승하여 전류 저감(Thermal Derating) 가능성이 있습니다.',
          '온도 추이 그래프에서 지속 상승 여부를 모니터링하십시오.',
        );
      }
    }

    if (r.cellMaxV !== null) lastCellMaxV = r.cellMaxV;
    if (r.cellMinV !== null) lastCellMinV = r.cellMinV;
    if (
      r.cellMaxV !== null &&
      r.cellMinV !== null &&
      r.cellMaxV - r.cellMinV >= 0.15 &&
      canAlert('CELL_IMBALANCE', r.timestampMs, 300_000)
    ) {
      const diffMv = Math.round((r.cellMaxV - r.cellMinV) * 1000);
      pushAnomaly(
        'warning',
        'vas',
        'CELL_VOLTAGE_IMBALANCE',
        `배터리 셀 전압 편차 과다 (${diffMv} mV)`,
        r,
        `Max: ${r.cellMaxV.toFixed(3)}V / Min: ${r.cellMinV.toFixed(3)}V (Δ${diffMv}mV)`,
        'VAS 셀 전압 데이터에서 최대/최소 셀 간 전압 편차가 150mV 이상 벌어졌습니다.',
        '차량 BMS 셀 밸런싱 필요 여부 및 장기 열화 셀 존재 여부를 진단하십시오.',
      );
    }

    // Protocol & Error-keyword Diagnostics (skip on already-decoded EXI frames unless FAILED)
    if (!r.v2gDirection || (r.responseCode && /^FAILED/i.test(r.responseCode))) {
      if (
        (/\bSLAC\b.*(?:FAIL|ERROR|ABORT)|\bSLAC_TIMEOUT\b|\bSLAC\s+TIMEOUT\b|CM_ATTEN_CHAR.*FAIL|PLC.*LINK.*DOWN/i.test(
          msg,
        ) &&
          !msg.includes('timeOutSlac(')) &&
        canAlert('SLAC_FAIL', r.timestampMs, 30_000)
      ) {
        pushAnomaly(
          'critical',
          'protocol',
          'SLAC_MATCHING_FAIL',
          'ISO 15118-2 SLAC / PLC 매칭 실패',
          r,
          `모듈: ${r.module}${r.errorCode ? ` · 코드: ${r.errorCode}` : ''}`,
          'EVCC와 SECC 간 HomePlug GreenPHY(HPGP) PLC 물리 계층 SLAC 매칭 타임아웃 또는 신호 감쇠 불량이 발생했습니다.',
          'CP 신호선 노이즈, PLC 커플러(QCA7000/7005) 펌웨어 및 케이블 차폐 접지 상태를 점검하십시오.',
        );
      } else if (
        /(?:TLS|SSL|CERT|HANDSHAKE).*(?:FAIL|ERROR|EXPIRED|TIMEOUT|REJECT)/i.test(msg) &&
        canAlert('TLS_FAIL', r.timestampMs, 30_000)
      ) {
        pushAnomaly(
          'critical',
          'protocol',
          'TLS_HANDSHAKE_ERROR',
          'V2G TLS 핸드셰이크 / 인증서 검증 실패',
          r,
          `모듈: ${r.module}${r.errorCode ? ` · 코드: ${r.errorCode}` : ''}`,
          'ISO 15118-2 TLS 세션 수립 중 인증서 만료, 시스템 시간(NTP) 불일치 또는 암호화 스위트 협상 실패가 발생했습니다.',
          'SECC 시스템 RTC/NTP 시각 동기화 상태 및 V2G Root/SECC Leaf 인증서 유효기간을 확인하십시오.',
        );
      } else if (
        (r.responseCode && /^FAILED/i.test(r.responseCode)) ||
        (/V2G.*(?:TIMEOUT|SEQUENCE|ABORT|ERROR)/i.test(msg) && canAlert('V2G_ERR', r.timestampMs, 30_000))
      ) {
        if (canAlert(`V2G_${r.responseCode || 'ERR'}`, r.timestampMs, 30_000)) {
          pushAnomaly(
            'critical',
            'protocol',
            r.responseCode || 'V2G_SEQUENCE_ERROR',
            `ISO 15118-2 V2G 프로토콜 오류 (${r.v2gState || 'Session'} · ${r.responseCode || 'TIMEOUT'})`,
            r,
            `단계: ${r.v2gState ?? 'N/A'} · 응답코드: ${r.responseCode ?? r.errorCode ?? 'ERROR'}`,
            'V2G 메시지 교환 중 시퀀스 불일치, 응답 타임아웃(V2G_SECC_Sequence_Timeout 60s), 또는 잘못된 세션 ID가 감지되었습니다.',
            '직전 V2G Req/Res EXI 디코딩 로그와 차량 EVCC 호환성(ServiceID/PaymentOption) 설정을 확인하십시오.',
          );
        }
      } else if (
        /VAS.*(?:TIMEOUT|FAIL|ERROR|NOT_SUPPORTED|PARSE_ERR|CRC)/i.test(msg) &&
        canAlert('VAS_ERR', r.timestampMs, 45_000)
      ) {
        pushAnomaly(
          'warning',
          'vas',
          r.errorCode || 'VAS_COMM_ERROR',
          'VAS BatteryData 서비스 협상 또는 파싱 오류',
          r,
          `모듈: ${r.module}${r.errorCode ? ` · 코드: ${r.errorCode}` : ''}`,
          'EVSIS SECC v0.0.12 VAS 확장 서비스(BatteryData) 요청에 대해 차량이 미지원 응답을 반환했거나 페이로드 파싱에 실패했습니다.',
          'ServiceDiscovery/ServiceDetail 단계의 VAS ServiceID 매핑과 SECC v0.0.12 VAS 스키마 버전을 점검하십시오.',
        );
      } else if (
        /(?:RCMU|LEAKAGE|GROUND_FAULT|RELAY_WELD|EMERGENCY_STOP|OVER_TEMP_EVSE|METER_COMM_FAIL)/i.test(
          msg,
        ) &&
        canAlert('HW_FAULT', r.timestampMs, 30_000)
      ) {
        pushAnomaly(
          'critical',
          'hardware',
          r.errorCode || 'EVSE_HARDWARE_FAULT',
          'EVSE 하드웨어 안전 보호 / 계량기 이상',
          r,
          `모듈: ${r.module}${r.errorCode ? ` · 코드: ${r.errorCode}` : ''}`,
          '누설전류 차단(RCMU), 접지 불량, 릴레이 융착, 비상정지 또는 내부 계량기(RS-485/Modbus) 통신 단절이 발생했습니다.',
          '현장 충전기 하드웨어 보호회로 및 계량기 통신 배선 상태를 즉시 점검하십시오.',
        );
      } else if (
        (r.level === 'FATAL' || (fileMeta.fileKind === 'error' && r.level === 'ERROR')) &&
        canAlert(`ERR_FILE_${r.module}_${r.errorCode || 'GEN'}`, r.timestampMs, 60_000)
      ) {
        pushAnomaly(
          r.level === 'FATAL' ? 'critical' : 'warning',
          'error_file',
          r.errorCode || 'SECC_ERROR_ENTRY',
          `${fileMeta.fileKind === 'error' ? '.error 파일' : 'SECC 데몬'} 오류 이벤트 (${r.module})`,
          r,
          `레벨: ${r.level} · 라인 #${r.lineNumber}`,
          'SECC 프로세스 또는 하위 데몬에서 예외/에러 로그가 기록되었습니다. 프로세스 재시작, IPC 소켓 단절 또는 리소스 초과 여부를 확인해야 합니다.',
          '해당 타임스탬프 전후의 .log 및 .error 통합 타임라인을 대조하여 선행 원인을 추적하십시오.',
        );
      }
    }

    // Build chart point (smart decimation for massive 220k-line ChargingStatus loops while preserving all spikes/events)
    const hasMeasuredTelemetry =
      r.soc !== null ||
      r.current !== null ||
      r.targetCurrent !== null ||
      effectivePowerKw !== null ||
      r.batteryTemp !== null ||
      (r.voltage !== null &&
        (!r.v2gDirection || r.v2gState === 'CurrentDemand' || r.v2gState === 'PreCharge'));
    const isAnomalyRow = anomalyTimestamps.has(r.timestampMs);
    const isLatencySpike = rowLatencyMs !== null && rowLatencyMs >= 50;

    let shouldEmitPoint =
      hasMeasuredTelemetry ||
      isAnomalyRow ||
      isImportantProtocolEvent ||
      isLatencySpike ||
      r.cpState !== null ||
      r.cpVoltage !== null;

    if (!shouldEmitPoint && (r.v2gState !== null || rowLatencyMs !== null)) {
      if (!isMassiveLog) {
        shouldEmitPoint = true;
      } else if (lastEmittedPointTs < 0 || r.timestampMs - lastEmittedPointTs >= 15_000) {
        shouldEmitPoint = true;
      }
    }

    if (shouldEmitPoint) {
      const cpCode = r.cpState ?? lastCpState;
      const cpLevelMap: Record<string, number> = { F: -1, E: 0, A: 1, B: 2, C: 3, D: 4 };
      const cpStateLevel = cpCode && cpCode in cpLevelMap ? cpLevelMap[cpCode] : null;
      const finalPower = effectivePowerKw ?? lastPowerKw;
      const finalEnergy =
        r.energyKwh ??
        lastEnergyKwh ??
        (integratedEnergyKwh > 0 ? Number(integratedEnergyKwh.toFixed(3)) : null);

      // Pair DIN CurrentDemandReq (RX) + CurrentDemandRes (TX) within the same 25ms cycle into one unified point
      const prevPt = rawPoints.length > 0 ? rawPoints[rawPoints.length - 1] : null;
      const canMergeCurrentDemandCycle =
        prevPt !== null &&
        r.v2gState === 'CurrentDemand' &&
        r.v2gDirection === 'TX' &&
        prevPt.v2gState === 'CurrentDemand' &&
        Math.abs(r.timestampMs - prevPt.timestampMs) <= 25;

      if (canMergeCurrentDemandCycle && prevPt) {
        if (r.voltage !== null) prevPt.voltage = r.voltage;
        if (r.current !== null) prevPt.current = r.current;
        if (finalPower !== null) {
          prevPt.powerKw = finalPower;
          prevPt.powerScaled = Number((finalPower * 10).toFixed(2));
        }
        if (finalEnergy !== null) prevPt.energyKwh = finalEnergy;
        if (rowLatencyMs !== null) prevPt.v2gLatencyMs = rowLatencyMs;
        if (isAnomalyRow) {
          prevPt.hasAnomaly = true;
          prevPt.anomalyLabel = anomalyTimestamps.get(r.timestampMs);
        }
      } else {
        rawPoints.push({
          pointIdx: rawPoints.length,
          timestampMs: r.timestampMs,
          timeLabel: formatTimeShort(r.timestampMs),
          fullTimeStr: r.timestampStr,
          soc: r.soc ?? lastSoc,
          soh: r.soh ?? lastSoh,
          voltage: r.voltage ?? lastVoltage,
          targetVoltage: r.targetVoltage ?? lastTargetVoltage,
          current: r.current ?? lastCurrent,
          targetCurrent: r.targetCurrent ?? lastTargetCurrent,
          powerKw: finalPower,
          powerScaled: finalPower !== null ? Number((finalPower * 10).toFixed(2)) : null,
          energyKwh: finalEnergy,
          batteryTemp: r.batteryTemp ?? lastTemp,
          cellMaxV: r.cellMaxV ?? lastCellMaxV,
          cellMinV: r.cellMinV ?? lastCellMinV,
          cpState: cpCode,
          cpStateLevel,
          cpVoltage: r.cpVoltage ?? lastCpVoltage,
          pwmDuty: r.pwmDuty ?? lastPwmDuty,
          v2gLatencyMs: rowLatencyMs,
          v2gState: r.v2gState ?? lastV2gState,
          isCharging: isCurrentlyCharging,
          hasAnomaly: isAnomalyRow,
          anomalyLabel: anomalyTimestamps.get(r.timestampMs),
        });
      }
      lastEmittedPointTs = r.timestampMs;
    }
  }

  // Fallback: if a log had zero matched points, still emit sampled timeline points
  if (rawPoints.length === 0 && rows.length > 0) {
    const step = Math.max(1, Math.floor(rows.length / 200));
    for (let i = 0; i < rows.length; i += step) {
      const r = rows[i];
      rawPoints.push({
        pointIdx: rawPoints.length,
        timestampMs: r.timestampMs,
        timeLabel: formatTimeShort(r.timestampMs),
        fullTimeStr: r.timestampStr,
        soc: null,
        soh: null,
        voltage: null,
        targetVoltage: null,
        current: null,
        targetCurrent: null,
        powerKw: null,
        powerScaled: null,
        energyKwh: null,
        batteryTemp: null,
        cellMaxV: null,
        cellMinV: null,
        cpState: null,
        cpStateLevel: null,
        cpVoltage: null,
        pwmDuty: null,
        v2gLatencyMs: null,
        v2gState: null,
        isCharging: false,
        hasAnomaly: anomalyTimestamps.has(r.timestampMs),
        anomalyLabel: anomalyTimestamps.get(r.timestampMs),
      });
    }
  }

  // Compose VAS Service Info summary if negotiated via EXI ServiceDiscovery/ServiceDetail
  const vasServiceInfo =
    vasSvcName || vasSvcId || vasSvcEndpoint
      ? [
          vasSvcId ? `ServiceID ${vasSvcId}` : null,
          vasSvcName ? `"${vasSvcName}"` : null,
          vasSvcEndpoint ? vasSvcEndpoint : null,
        ]
          .filter(Boolean)
          .join(' · ')
      : null;

  // Post-loop DC current tracking deviation diagnostic (TargetCurrent vs PresentCurrent)
  if (isDcSession && maxCurrDevRow && maxCurrDevAbs >= 4.0) {
    const signStr = maxCurrDevSigned > 0 ? '+' : '';
    pushAnomaly(
      maxCurrDevAbs >= 8.0 ? 'critical' : 'warning',
      'electrical',
      'DC_CURRENT_TRACKING_DEVIATION',
      `DC 충전 전류 추종 편차 과다 (${signStr}${maxCurrDevSigned.toFixed(1)} A / ${signStr}${maxCurrDevPct.toFixed(2)}%)`,
      maxCurrDevRow,
      `TargetCurrent ${maxCurrDevTarget.toFixed(1)} A vs PresentCurrent ${maxCurrDevPresent.toFixed(1)} A (≥4A 이탈 ${currDevOver4Count}회)`,
      '차량 요청 전류(TargetCurrent)가 일정한 정전류 구간에서도 충전기 출력 실측 전류(PresentCurrent)의 리플/오버슈트 편차가 4A 이상 반복 발생했습니다. 파워모듈 전류 제어 루프 응답 지연, 전류 센서 보정 오차 또는 CAN 지령 갱신 지연이 원인입니다.',
      '충전기 DC 파워모듈 출력 전류 피드백 캘리브레이션 및 제어보드-파워모듈 간 CAN 전류 지령 주기를 점검하십시오.',
    );
  }

  // Post-loop check: Distinguish "VAS negotiated on separate TCP socket" vs "No VAS at all" (AC ISO 15118-2 only)
  if (!isDcSession && chargeStartMs !== null && chargeEndMs !== null && socStart === null && rows.length > 0) {
    const refRow =
      rows.find((r) => r.v2gState === 'ServiceDetail' || r.v2gState === 'PowerDelivery') || rows[0];
    if (vasServiceInfo) {
      pushAnomaly(
        'info',
        'vas',
        'VAS_SEPARATE_SOCKET_CHANNEL',
        'VAS BatteryData 별도 TCP 소켓 채널 전송 (SECC V2G 로그 내 페이로드 미포함)',
        refRow,
        `${vasServiceInfo} · .v2g_parse(${v2gParseDisabled ? '0' : '1'})`,
        'ISO 15118-2 ServiceDetail 단계에서 VAS BatteryData 전용 TCP 소켓 채널이 정상 협상되었습니다. 해당 배터리 데이터(SOC/셀전압/온도)는 UI Agent용 별도 소켓으로 전송되므로 SECC V2G 로그(.log)에는 MeterInfo 및 SOC 수치가 기록되지 않습니다.',
        '차량 SOC·셀 온도 상세 분석 시 UI Agent 측 VAS 수신 로그와 교차 분석하거나 SECC 계량기(MeterInfo) 출력 설정을 활성화하십시오.',
      );
    } else if (vasPacketCount === 0) {
      pushAnomaly(
        'warning',
        'vas',
        'VAS_NO_DATA',
        '충전 세션 내 VAS BatteryData 미수신',
        refRow,
        'VAS 수신 패킷: 0건 (실제 충전 진행됨)',
        '충전은 정상 진행되었으나 ISO 15118-2 VAS BatteryData 패킷이 전혀 수신되지 않았습니다. 차량 미지원(일반 PWM/비VAS 차량) 또는 SECC VAS 서비스 비활성화 상태입니다.',
        'SECC 설정의 VAS ServiceList 활성화 여부 및 해당 차량의 VAS 지원 사양을 확인하십시오.',
      );
    }
  }

  // Build ISO 15118-21:2025 / DIN 70121 Conformance Verification Matrix
  const conformanceChecks: IsoConformanceCheck[] = [];
  const hasIsoProtocolActivity =
    exiDecodedCount > 0 || v2gStageSet.size > 0 || slacAvgAttenDb !== null || sdpLatencyMs !== null;

  if (hasIsoProtocolActivity) {
    if (slacAvgAttenDb !== null || slacLinkTimeMs !== null) {
      const attenWarn = slacAvgAttenDb !== null && slacAvgAttenDb >= 45;
      conformanceChecks.push({
        id: 'slac',
        clause: 'ISO 15118-3 SLAC',
        standardRef: 'ISO 15118-21:2025 §6.3.4',
        name: 'HPGP PLC 매칭 및 신호 감쇠 (AVG_AAG)',
        verdict: attenWarn ? 'WARN' : 'PASS',
        measured: `${slacAvgAttenDb !== null ? `${slacAvgAttenDb} dB` : '-'}${
          slacLinkTimeMs !== null ? ` · 링크 ${slacLinkTimeMs} ms` : ''
        }`,
        threshold: '감쇠 < 45 dB · D_LINK_READY 수립',
        detail: attenWarn
          ? '평균 감쇠치가 높아 PLC 링크 마진이 부족합니다.'
          : '10-Sound SLAC 매칭 및 HPGP D_LINK_READY 정상 수립.',
      });
    }

    if (sdpSequenceMs !== null) {
      const ok = sdpSequenceMs <= 20_000;
      conformanceChecks.push({
        id: 'sdp_seq',
        clause: 'TC21_SECC_SDP',
        standardRef: 'ISO 15118-21:2025 §6.5.1 Table 2',
        name: 'SDP 시퀀스 개시 시간 (SDP_Sequence_Timeout)',
        verdict: ok ? 'PASS' : 'FAIL',
        measured: `${(sdpSequenceMs / 1000).toFixed(2)} s (${sdpSequenceMs.toLocaleString()} ms)`,
        threshold: '≤ 20.00 s (20,000 ms)',
        detail: ok
          ? 'D_LINK_READY 이후 20초 이내 SDPReq 수신 확인.'
          : 'SDP_Sequence_Timeout(20s) 초과로 세션 수립 지연.',
      });
    }

    if (sdpLatencyMs !== null) {
      const ok = sdpLatencyMs <= 250;
      conformanceChecks.push({
        id: 'sdp_msg',
        clause: 'TC21_SECC_V2GTPSDP',
        standardRef: 'ISO 15118-21:2025 §6.5.1 Table 2',
        name: 'SDP 응답 지연 (SDP_Msg_Timeout)',
        verdict: ok ? 'PASS' : 'FAIL',
        measured: `${sdpLatencyMs} ms${sdpEndpoint ? ` (${sdpEndpoint})` : ''}`,
        threshold: '≤ 250 ms',
        detail: ok
          ? 'SECC가 SDPReq 수신 후 250ms 이내 정상 응답.'
          : 'SDP_Msg_Timeout(250ms) 초과.',
      });
    }

    if (sdpSecurity !== null) {
      conformanceChecks.push({
        id: 'sdp_tls',
        clause: 'TC21_SECC_SDP_Security',
        standardRef: 'ISO 15118-21:2025 §8.2.2',
        name: 'SDP 전송 계층 보안 (TLS 1.2/1.3 적용 여부)',
        verdict: sdpSecurity === 'TLS' ? 'PASS' : dinProtocolNegotiated ? 'INFO' : 'WARN',
        measured: sdpSecurity === 'TLS' ? 'TLS (0x00) / TCP' : 'NO_TLS (0x10) / TCP',
        threshold: dinProtocolNegotiated
          ? 'DIN 70121: NO_TLS 표준 허용'
          : 'ISO 15118-20/21: TLS 필수 (15118-2 EIM 허용)',
        detail:
          sdpSecurity === 'TLS'
            ? 'TLS 암호화 전송 계층으로 V2G 세션 수립.'
            : dinProtocolNegotiated
              ? 'DIN SPEC 70121 DC 급속 세션은 NO_TLS(TCP)가 표준 구성입니다.'
              : 'ISO 15118-2 EIM 모드에서는 허용되나, ISO 15118-20/21 적합성 기준(TLS 1.3 필수)에는 미달.',
      });
    }

    if (appProtoNegotiated || v2gStageSet.has('supportedAppProtocol') || dinProtocolNegotiated) {
      conformanceChecks.push({
        id: 'app_proto',
        clause: 'TC21_SECC_SupportedAppProtocol',
        standardRef: dinProtocolNegotiated ? 'DIN SPEC 70121:2014' : 'ISO 15118-21:2025 §8.2.3',
        name: 'V2G 응용 프로토콜 협상',
        verdict: 'PASS',
        measured: dinProtocolNegotiated
          ? 'DIN SPEC 70121:2014 DC 급속 협상 완료'
          : appProtoDinRejected
            ? 'ISO 15118-2:2013 협상 완료 (DIN 70121 정상 거절)'
            : 'ISO 15118-2:2013 협상 완료',
        threshold: 'OK_SuccessfulNegotiation',
        detail: '지원 프로토콜 우선순위 협상 및 SchemaID 확정 완료.',
      });
    }

    if (isDcSession && maxCurrDevRow) {
      const signStr = maxCurrDevSigned > 0 ? '+' : '';
      conformanceChecks.push({
        id: 'dc_curr_track',
        clause: 'DIN 70121 CurrentDemand',
        standardRef: 'DIN SPEC 70121 §8.4.3 / IEC 61851-23',
        name: 'DC 출력 전류 추종 정밀도 (Target vs Present)',
        verdict: maxCurrDevAbs >= 8.0 ? 'FAIL' : maxCurrDevAbs >= 4.0 ? 'WARN' : 'PASS',
        measured: `최대 편차 ${signStr}${maxCurrDevSigned.toFixed(1)} A (${signStr}${maxCurrDevPct.toFixed(2)}%, ≥4A ${currDevOver4Count}회)`,
        threshold: '정전류 구간 |Present - Target| < 4.0 A (±3%)',
        detail:
          maxCurrDevAbs >= 4.0
            ? `TargetCurrent ${maxCurrDevTarget.toFixed(1)}A 요청 시 PresentCurrent ${maxCurrDevPresent.toFixed(1)}A로 편차 발생.`
            : '정전류 구간에서 출력 전류가 요청 전류를 안정적으로 추종함.',
      });
    }

    if (v2gLatencyCount > 0 && v2gMaxLatencyMs !== null) {
      const avgMs = v2gLatencySum / v2gLatencyCount;
      const verdict = v2gPerfViolationCount > 0 ? 'FAIL' : v2gMaxLatencyMs >= 500 ? 'WARN' : 'PASS';
      conformanceChecks.push({
        id: 'v2g_perf',
        clause: 'V2G_SECC_Msg_Performance_Time',
        standardRef: 'ISO 15118-2 / 15118-21 §6.5.2',
        name: 'SECC V2G 메시지 응답 성능 (Req → Res)',
        verdict,
        measured: `최대 ${v2gMaxLatencyMs.toLocaleString()} ms · 평균 ${avgMs.toFixed(1)} ms (${v2gPerfViolationCount}건 >2s, ${v2gSlowRespCount}건 >50ms)`,
        threshold: '≤ 2,000 ms (권장 < 50 ms)',
        detail:
          v2gPerfViolationCount > 0
            ? `총 ${v2gLatencyCount.toLocaleString()}회 교환 중 ${v2gPerfViolationCount}회 2,000 ms 성능 한계 초과 발생.`
            : `총 ${v2gLatencyCount.toLocaleString()}회 교환 모두 2,000 ms 이내 응답.`,
      });
    }

    if (v2gMaxRxGapMs > 0) {
      const ok = v2gMaxRxGapMs <= 60_000;
      conformanceChecks.push({
        id: 'v2g_seq',
        clause: 'TC21_SECC_V2GTPCommonMessages',
        standardRef: 'ISO 15118-2 / 15118-21 §6.5.2',
        name: 'V2G 시퀀스 타임아웃 (V2G_SECC_Sequence_Timeout)',
        verdict: ok ? 'PASS' : 'FAIL',
        measured: `최대 요청 간격 ${(v2gMaxRxGapMs / 1000).toFixed(2)} s (${v2gMaxRxGapMs.toLocaleString()} ms)`,
        threshold: '≤ 60.00 s (60,000 ms)',
        detail: ok
          ? '충전 세션 전체 구간에서 60초 시퀀스 타임아웃 미발생.'
          : 'V2G 메시지 수신 간격이 60초를 초과했습니다.',
      });
    }

    if (cpTransitions.length > 0 || contactorEmergencyCount > 0 || bcFallbackCount > 0) {
      const hasIssue = contactorEmergencyCount > 0 || bcFallbackCount > 0;
      conformanceChecks.push({
        id: 'iec_cp',
        clause: 'IEC 61851-1 CP & Contactor',
        standardRef: 'ISO 15118-21:2025 §6.3.2',
        name: 'Control Pilot 상태 천이 및 릴레이 인터록',
        verdict: hasIssue ? 'WARN' : 'PASS',
        measured: `${cpTransitions.slice(0, 6).join(', ')}${
          contactorEmergencyCount > 0 ? ` · 비상통지 ${contactorEmergencyCount}회` : ''
        }${bcFallbackCount > 0 ? ` · BC Fallback ${bcFallbackCount}회` : ''}`,
        threshold: 'CP A→B→C→B→A 정상 천이 및 선행 릴레이 개방',
        detail: hasIssue
          ? '대기 중 BC Fallback State E 또는 종료 시 CP C→B 전이 시점 릴레이 개방 지연이 감지되었습니다.'
          : 'IEC 61851-1 Control Pilot 상태 천이 정상.',
      });
    }

    if (linkDownExpiredMs !== null) {
      conformanceChecks.push({
        id: 'link_term',
        clause: 'T_match_leave_Termination_Timeout',
        standardRef: 'ISO 15118-21:2025 §6.5.1 Table 2',
        name: '세션 종료 후 HPGP 데이터 링크 해제 대기',
        verdict: 'WARN',
        measured: `${linkDownExpiredMs.toLocaleString()} ms 조기 만료 (강제 Down 워크어라운드)`,
        threshold: '표준 25,000 ms (25 s)',
        detail:
          'SessionStop 이후 SECC가 2초 대기 후 강제 링크 다운을 수행함. 표준 Table 2의 25초 종료 윈도우 대비 짧습니다.',
      });
    }

    if (vasServiceInfo) {
      conformanceChecks.push({
        id: 'vas_channel',
        clause: 'VAS BatteryData Service',
        standardRef: 'EVSIS SECC v0.0.12 / ISO 15118-2',
        name: 'VAS 배터리 데이터 서비스 협상',
        verdict: socStart !== null ? 'PASS' : 'INFO',
        measured: `${vasServiceInfo}${vasSocketStopTimeoutMs ? ` · 종료대기 ${vasSocketStopTimeoutMs}ms` : ''}`,
        threshold: 'ServiceDiscovery / ServiceDetail 협상',
        detail:
          socStart !== null
            ? 'VAS 서비스 협상 및 배터리 데이터 정상 수신.'
            : 'VAS 전용 TCP 소켓 협상 완료 (데이터 페이로드는 UI Agent 채널로 분리 전송).',
      });
    }
  }

  const logDurationSec =
    logStartMs !== null && logEndMs !== null ? Math.max(0, (logEndMs - logStartMs) / 1000) : 0;
  const chargeDurationSec =
    chargeStartMs !== null && chargeEndMs !== null
      ? Math.max(0, (chargeEndMs - chargeStartMs) / 1000)
      : 0;

  const socDelta =
    socStart !== null && socEnd !== null ? Number((socEnd - socStart).toFixed(1)) : null;

  const meterDelta =
    meterEnergyFirst !== null && meterEnergyLast !== null && meterEnergyLast >= meterEnergyFirst
      ? Number((meterEnergyLast - meterEnergyFirst).toFixed(3))
      : null;

  const finalEnergyKwh =
    meterDelta !== null && meterDelta > 0
      ? meterDelta
      : integratedEnergyKwh > 0
        ? Number(integratedEnergyKwh.toFixed(3))
        : null;

  const expectedVasDenominator = Math.max(chargingStatusRowCount, vasPacketCount);
  const vasReceptionRatePct =
    expectedVasDenominator > 0 && socStart !== null
      ? Number(Math.min(100, (vasPacketCount / expectedVasDenominator) * 100).toFixed(1))
      : null;

  const criticalCount = anomalies.filter((a) => a.severity === 'critical').length;
  const warningCount = anomalies.filter((a) => a.severity === 'warning').length;
  const healthStatus: HealthStatus =
    criticalCount > 0 ? 'critical' : warningCount > 0 ? 'warning' : 'normal';

  // Downsample chart series via LTTB (higher fidelity 1,200 pts for DC CurrentDemand waveform inspection)
  const chartSeries = downsampleTelemetry(rawPoints, isDcSession ? 1200 : 750).map((pt, idx) => ({
    ...pt,
    pointIdx: idx,
  }));

  const sampleLines = rows.slice(0, 5).map((r) => r.message.slice(0, 220));

  const summary: FileSummaryReport = {
    fileId: fileMeta.fileId,
    fileName: fileMeta.fileName,
    relativePath: fileMeta.relativePath,
    fileKind: fileMeta.fileKind,
    fileSizeBytes: fileMeta.fileSizeBytes,
    firmwareVersion: fileMeta.firmwareVersion,
    evccId,
    evseId,
    sessionId,
    totalLines: fileMeta.totalLines,
    parsedRows: rows.length,
    errorLineCount,
    warnLineCount,
    logStartMs,
    logEndMs,
    logStartStr: logStartMs !== null ? formatTimestamp(logStartMs) : '-',
    logEndStr: logEndMs !== null ? formatTimestamp(logEndMs) : '-',
    logDurationSec,
    chargeStartMs,
    chargeEndMs,
    chargeStartStr: chargeStartMs !== null ? formatTimestamp(chargeStartMs) : '-',
    chargeEndStr: chargeEndMs !== null ? formatTimestamp(chargeEndMs) : '-',
    chargeDurationSec,
    socStart,
    socEnd,
    socDelta,
    sohAvg: sohCount > 0 ? Number((sohSum / sohCount).toFixed(1)) : null,
    battTempMin: battTempMin !== null ? Number(battTempMin.toFixed(1)) : null,
    battTempMax: battTempMax !== null ? Number(battTempMax.toFixed(1)) : null,
    voltageMin: voltageMin !== null ? Number(voltageMin.toFixed(1)) : null,
    voltageAvg: voltageCount > 0 ? Number((voltageSum / voltageCount).toFixed(1)) : null,
    voltageMax: voltageMax !== null ? Number(voltageMax.toFixed(1)) : null,
    currentMin: currentMin !== null ? Number(currentMin.toFixed(1)) : null,
    currentAvg: currentCount > 0 ? Number((currentSum / currentCount).toFixed(1)) : null,
    currentMax: currentMax !== null ? Number(currentMax.toFixed(1)) : null,
    powerAvgKw: powerCount > 0 ? Number((powerSum / powerCount).toFixed(2)) : null,
    powerPeakKw: powerPeakKw !== null ? Number(powerPeakKw.toFixed(2)) : null,
    energyKwh: finalEnergyKwh,
    vasPacketCount,
    vasReceptionRatePct,
    v2gStagesReached: Array.from(v2gStageSet),
    cpTransitions,
    exiDecodedCount,
    v2gParseDisabled,
    slacAvgAttenDb,
    slacLinkTimeMs,
    sdpLatencyMs,
    sdpSequenceMs,
    v2gMaxLatencyMs,
    v2gAvgLatencyMs:
      v2gLatencyCount > 0 ? Number((v2gLatencySum / v2gLatencyCount).toFixed(1)) : null,
    v2gSlowRespCount,
    v2gPerfViolationCount,
    vasServiceInfo,
    evParamsSummary,
    conformanceChecks,
    anomalyCount: anomalies.length,
    criticalCount,
    warningCount,
    healthStatus,
    chartSeries,
    sampleLines,
  };

  return { summary, anomalies };
}
