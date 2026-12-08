import { formatTimestamp } from './seccParser';

function makeFile(content: string, name: string, relativePath: string): { file: File; relativePath: string } {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const file = new File([blob], name, { type: 'text/plain', lastModified: Date.now() });
  return { file, relativePath };
}

/**
 * Generates an authentic EVSIS SECC v0.0.12 (AC 완속 ISO 15118-2 + VAS BatteryData)
 * field folder containing both .log and .error files for instant testing and benchmarking.
 */
export function generateSampleSeccFolder(): {
  folderName: string;
  items: Array<{ file: File; relativePath: string }>;
} {
  const folderName = 'EVSIS_SECC_v0.0.12_FieldData_20250318';

  // ---------------------------------------------------------------------------
  // 1) Normal full AC 7kW charging session with continuous VAS BatteryData (.log)
  // ---------------------------------------------------------------------------
  const lines1: string[] = [];
  let t1 = new Date(2025, 2, 18, 9, 12, 0, 120).getTime();
  const push1 = (dtMs: number, level: string, mod: string, msg: string) => {
    t1 += dtMs;
    lines1.push(`${formatTimestamp(t1)} [${level}] [${mod}] ${msg}`);
  };

  push1(0, 'INFO', 'SECC', 'EVSIS SECC v0.0.12 daemon started (AC Slow ISO 15118-2 + VAS BatteryData)');
  push1(1200, 'INFO', 'CP', 'CP_STATE=A pwm_duty=100% standby ready');
  push1(15000, 'INFO', 'CP', 'Vehicle plugged in: CP_STATE=B pwm_duty=5% (HLC mode enabled)');
  push1(2400, 'INFO', 'SLAC', 'CM_SLAC_PARM.REQ received, starting HPGP attenuation characterization');
  push1(3100, 'INFO', 'SLAC', 'SLAC matching complete EVCCID=00:1A:2B:3C:4D:5E atten=14.2dB');
  push1(1200, 'INFO', 'SDP', 'SDP Server handshake OK, V2G TCP/TLS port=15118');
  push1(1800, 'INFO', 'TLS', 'TLS 1.2 session established (ECDHE-ECDSA-AES128-CBC-SHA256)');
  push1(900, 'INFO', 'V2G', 'supportedAppProtocolRes ResponseCode=OK_SuccessfulNegotiation');
  push1(850, 'INFO', 'V2G', 'SessionSetupRes ResponseCode=OK_NewSessionEstablished EVCCID=00:1A:2B:3C:4D:5E');
  push1(920, 'INFO', 'V2G', 'ServiceDiscoveryRes ResponseCode=OK ServiceID=5 (VAS BatteryData enabled)');
  push1(1100, 'INFO', 'V2G', 'PaymentServiceSelectionRes ResponseCode=OK Selected=ExternalIdentificationMeans');
  push1(2200, 'INFO', 'V2G', 'AuthorizationRes ResponseCode=OK EVSEProcessing=Finished');
  push1(1400, 'INFO', 'V2G', 'ChargeParameterDiscoveryRes ResponseCode=OK AC_EVSEMaxCurrent=32.0A');
  push1(1100, 'INFO', 'CP', 'CP_STATE=C contactor closed, PWM=5%');
  push1(800, 'INFO', 'V2G', 'PowerDeliveryRes ResponseCode=OK ChargeProgress=Start');

  let soc1 = 28.0;
  let kwh1 = 0.0;
  let temp1 = 24.2;
  // ~135 minutes of 7kW AC charging sampled every 60s
  for (let min = 0; min <= 135; min++) {
    const isTaper = soc1 >= 78;
    const voltage = 221.4 + Math.sin(min * 0.17) * 1.8 + ((min % 5) - 2) * 0.25;
    const current = isTaper
      ? Math.max(8.5, 31.4 - (soc1 - 78) * 3.8)
      : min < 2
        ? 16.0 + min * 7.5
        : 31.3 + Math.cos(min * 0.11) * 0.4;
    const targetCurrent = isTaper
      ? Math.max(8.5, 31.4 - (soc1 - 78) * 3.8)
      : min < 2
        ? 16.0 + min * 7.5
        : 32.0;
    const powerKw = (voltage * current) / 1000;
    kwh1 += powerKw / 60;
    soc1 = Math.min(82.4, soc1 + (powerKw / 77.4) * (100 / 60) * 0.94);
    temp1 = Math.min(31.8, temp1 + (isTaper ? -0.02 : 0.055));
    const cellMax = 3.62 + (soc1 / 100) * 0.49;
    const cellMin = cellMax - 0.014;

    push1(
      59500,
      'INFO',
      'V2G',
      `ChargingStatusRes ResponseCode=OK CP_STATE=C voltage=${voltage.toFixed(1)}V TargetCurrent=${targetCurrent.toFixed(1)}A current=${current.toFixed(1)}A power=${powerKw.toFixed(2)}kW energy=${kwh1.toFixed(3)}kWh`,
    );
    push1(
      500,
      'INFO',
      'VAS',
      `DynamicBatteryData rx: soc=${soc1.toFixed(1)}% soh=97.8% batt_temp=${temp1.toFixed(1)}C cell_v_max=${cellMax.toFixed(3)} cell_v_min=${cellMin.toFixed(3)}`,
    );
  }

  push1(4000, 'INFO', 'V2G', 'PowerDeliveryRes ResponseCode=OK ChargeProgress=Stop');
  push1(1200, 'INFO', 'CP', 'CP_STATE=B contactor open current=0.0A voltage=221.8V');
  push1(900, 'INFO', 'V2G', 'SessionStopRes ResponseCode=OK ChargingSession=Terminate');
  push1(6500, 'INFO', 'CP', 'CP_STATE=A vehicle disconnected');

  // ---------------------------------------------------------------------------
  // 2) VAS BatteryData packet gap + thermal derating warning (.log)
  // ---------------------------------------------------------------------------
  const lines2: string[] = [];
  let t2 = new Date(2025, 2, 18, 13, 45, 10, 40).getTime();
  const push2 = (dtMs: number, level: string, mod: string, msg: string) => {
    t2 += dtMs;
    lines2.push(`${formatTimestamp(t2)} [${level}] [${mod}] ${msg}`);
  };

  push2(0, 'INFO', 'SECC', 'EVSIS SECC v0.0.12 session init (AC Slow ISO 15118-2 + VAS)');
  push2(3000, 'INFO', 'CP', 'CP_STATE=B pwm_duty=5% EVCCID=AA:BB:CC:11:22:33');
  push2(4200, 'INFO', 'SLAC', 'SLAC matched successfully atten=21.8dB');
  push2(1900, 'INFO', 'TLS', 'TLS handshake complete');
  push2(1100, 'INFO', 'V2G', 'SessionSetupRes ResponseCode=OK_NewSessionEstablished');
  push2(900, 'INFO', 'V2G', 'ServiceDiscoveryRes ResponseCode=OK ServiceID=5 VAS_BatteryData');
  push2(1800, 'INFO', 'V2G', 'AuthorizationRes ResponseCode=OK');
  push2(1100, 'INFO', 'V2G', 'ChargeParameterDiscoveryRes ResponseCode=OK');
  push2(900, 'INFO', 'CP', 'CP_STATE=C relay engaged');
  push2(700, 'INFO', 'V2G', 'PowerDeliveryRes ResponseCode=OK ChargeProgress=Start');

  let soc2 = 34.0;
  let kwh2 = 0.0;
  let temp2 = 36.5;

  for (let min = 0; min <= 92; min++) {
    // Mid-session thermal derating between min 44 and 65 + under-voltage dip around min 22
    const isDerating = min >= 44 && min <= 65;
    const isUnderVolt = min >= 22 && min <= 25;
    const isVasGap = min >= 30 && min <= 34; // 5-minute VAS packet dropout

    const voltage = isUnderVolt
      ? 194.6 + (min - 22) * 0.7
      : 218.2 + Math.sin(min * 0.2) * 2.1;
    const current = isDerating ? 14.8 + Math.sin(min * 0.3) * 0.4 : 31.2 + Math.cos(min * 0.14) * 0.3;
    const powerKw = (voltage * current) / 1000;
    kwh2 += powerKw / 60;
    soc2 = Math.min(72.5, soc2 + (powerKw / 72.6) * (100 / 60) * 0.93);
    temp2 = isDerating
      ? Math.max(41.2, temp2 - 0.25)
      : min < 44
        ? Math.min(47.2, temp2 + 0.24)
        : Math.min(43.0, temp2 + 0.06);

    if (min === 44) {
      push2(
        1000,
        'WARN',
        'SECC',
        'Thermal protection active: reducing AC_EVSEMaxCurrent from 32.0A to 15.0A',
      );
    }

    const targetCurr2 = isDerating ? 15.0 : 32.0;
    push2(
      59200,
      'INFO',
      'V2G',
      `ChargingStatusRes ResponseCode=OK CP_STATE=C voltage=${voltage.toFixed(1)}V TargetCurrent=${targetCurr2.toFixed(1)}A current=${current.toFixed(1)}A power=${powerKw.toFixed(2)}kW energy=${kwh2.toFixed(3)}kWh`,
    );

    if (isVasGap) {
      if (min === 31) {
        push2(800, 'WARN', 'VAS', 'VAS BatteryData response timeout (VAS_TIMEOUT), retrying next cycle');
      }
    } else {
      const cellMax = 3.71 + (soc2 / 100) * 0.42;
      const cellMin = cellMax - (min >= 40 && min <= 46 ? 0.168 : 0.022);
      push2(
        800,
        'INFO',
        'VAS',
        `DynamicBatteryData rx: soc=${soc2.toFixed(1)}% soh=94.2% batt_temp=${temp2.toFixed(1)}C cell_v_max=${cellMax.toFixed(3)} cell_v_min=${cellMin.toFixed(3)}`,
      );
    }
  }

  push2(3000, 'INFO', 'V2G', 'PowerDeliveryRes ResponseCode=OK ChargeProgress=Stop');
  push2(1100, 'INFO', 'CP', 'CP_STATE=B current=0.0A voltage=219.4V');
  push2(1000, 'INFO', 'V2G', 'SessionStopRes ResponseCode=OK');
  push2(4500, 'INFO', 'CP', 'CP_STATE=A disconnected');

  // ---------------------------------------------------------------------------
  // 3) *.error file parsed identically to .log — OVP + V2G sequence error + CP F fault
  // ---------------------------------------------------------------------------
  const lines3: string[] = [];
  let t3 = new Date(2025, 2, 18, 17, 20, 44, 200).getTime();
  const push3 = (dtMs: number, level: string, mod: string, msg: string) => {
    t3 += dtMs;
    lines3.push(`${formatTimestamp(t3)} [${level}] [${mod}] ${msg}`);
  };

  push3(0, 'INFO', 'SECC', 'EVSIS SECC v0.0.12 fault capture stream (.error)');
  push3(1500, 'INFO', 'CP', 'CP_STATE=B pwm_duty=5% EVCCID=78:9A:BC:DE:F0:12');
  push3(5100, 'ERROR', 'SLAC', 'CM_ATTEN_CHAR timeout (SLAC_TIMEOUT), retrying SLAC matching #1');
  push3(3400, 'INFO', 'SLAC', 'SLAC retry succeeded atten=28.4dB');
  push3(1700, 'INFO', 'TLS', 'TLS 1.2 session established');
  push3(950, 'INFO', 'V2G', 'SessionSetupRes ResponseCode=OK_NewSessionEstablished');
  push3(880, 'INFO', 'V2G', 'ServiceDiscoveryRes ResponseCode=OK ServiceID=5 VAS_BatteryData');
  push3(1600, 'INFO', 'V2G', 'AuthorizationRes ResponseCode=OK');
  push3(1000, 'INFO', 'V2G', 'ChargeParameterDiscoveryRes ResponseCode=OK');
  push3(800, 'INFO', 'CP', 'CP_STATE=C relay closed');
  push3(600, 'INFO', 'V2G', 'PowerDeliveryRes ResponseCode=OK ChargeProgress=Start');

  let soc3 = 19.5;
  let kwh3 = 0.0;
  let temp3 = 28.0;

  for (let min = 0; min <= 36; min++) {
    const isOvp = min >= 26 && min <= 31;
    const voltage = isOvp ? 245.4 + (min - 26) * 0.65 : 224.0 + Math.sin(min * 0.25) * 2.4;
    const current = min < 35 ? 30.8 + Math.cos(min * 0.2) * 0.5 : 0.0;
    const powerKw = (voltage * current) / 1000;
    kwh3 += powerKw / 60;
    soc3 = Math.min(36.0, soc3 + (powerKw / 64.0) * (100 / 60) * 0.93);
    temp3 += 0.14;

    if (min === 27) {
      push3(400, 'ERROR', 'METER', `AC line over-voltage alarm err_code=OVP voltage=${voltage.toFixed(1)}V`);
    }
    if (min === 33) {
      push3(
        500,
        'ERROR',
        'V2G',
        'ChargingStatusRes ResponseCode=FAILED_SequenceError V2G_SECC_Sequence_Timeout detected',
      );
    }

    push3(
      58800,
      min >= 33 ? 'ERROR' : 'INFO',
      'V2G',
      `ChargingStatusRes ResponseCode=${min === 33 ? 'FAILED_SequenceError' : 'OK'} CP_STATE=C voltage=${voltage.toFixed(1)}V current=${current.toFixed(1)}A power=${powerKw.toFixed(2)}kW energy=${kwh3.toFixed(3)}kWh`,
    );
    push3(
      700,
      'INFO',
      'VAS',
      `DynamicBatteryData rx: soc=${soc3.toFixed(1)}% soh=96.1% batt_temp=${temp3.toFixed(1)}C`,
    );
  }

  push3(1200, 'FATAL', 'RCMU', 'RCMU_TRIP residual DC leakage > 6mA detected! Opening contactor immediately err_code=RCMU_TRIP');
  push3(250, 'ERROR', 'CP', 'CP_STATE=F emergency shutdown triggered voltage=226.1V current=0.0A');
  push3(1800, 'ERROR', 'SECC', 'Session aborted unexpectedly due to hardware fault (err_code=EMERGENCY_STOP)');

  // ---------------------------------------------------------------------------
  // 4) TLS retry + Abrupt disconnect before SessionStop (.log)
  // ---------------------------------------------------------------------------
  const lines4: string[] = [];
  let t4 = new Date(2025, 2, 18, 20, 15, 0, 500).getTime();
  const push4 = (dtMs: number, level: string, mod: string, msg: string) => {
    t4 += dtMs;
    lines4.push(`${formatTimestamp(t4)} [${level}] [${mod}] ${msg}`);
  };

  push4(0, 'INFO', 'SECC', 'EVSIS SECC v0.0.12 ready (AC Slow ISO 15118-2 + VAS BatteryData)');
  push4(2000, 'INFO', 'CP', 'CP_STATE=B pwm_duty=5% EVCCID=55:44:33:22:11:00');
  push4(3500, 'INFO', 'SLAC', 'SLAC match OK atten=16.5dB');
  push4(2100, 'ERROR', 'TLS', 'TLS handshake failed err_code=TLS_HANDSHAKE_FAIL (client cert verify retry)');
  push4(3200, 'INFO', 'TLS', 'TLS handshake retry succeeded');
  push4(900, 'INFO', 'V2G', 'SessionSetupRes ResponseCode=OK_NewSessionEstablished');
  push4(850, 'INFO', 'V2G', 'ServiceDiscoveryRes ResponseCode=OK ServiceID=5 VAS_BatteryData');
  push4(1400, 'INFO', 'V2G', 'AuthorizationRes ResponseCode=OK');
  push4(1000, 'INFO', 'V2G', 'ChargeParameterDiscoveryRes ResponseCode=OK');
  push4(800, 'INFO', 'CP', 'CP_STATE=C relay closed');
  push4(700, 'INFO', 'V2G', 'PowerDeliveryRes ResponseCode=OK ChargeProgress=Start');

  let soc4 = 42.0;
  let kwh4 = 0.0;
  let temp4 = 22.4;

  for (let min = 0; min <= 54; min++) {
    const voltage = 220.6 + Math.cos(min * 0.18) * 1.4;
    const current = 31.6 + Math.sin(min * 0.15) * 0.3;
    const powerKw = (voltage * current) / 1000;
    kwh4 += powerKw / 60;
    soc4 = Math.min(64.5, soc4 + (powerKw / 64.8) * (100 / 60) * 0.94);
    temp4 += 0.09;

    push4(
      59400,
      'INFO',
      'V2G',
      `ChargingStatusRes ResponseCode=OK CP_STATE=C voltage=${voltage.toFixed(1)}V current=${current.toFixed(1)}A power=${powerKw.toFixed(2)}kW energy=${kwh4.toFixed(3)}kWh`,
    );
    push4(
      600,
      'INFO',
      'VAS',
      `DynamicBatteryData rx: soc=${soc4.toFixed(1)}% soh=98.5% batt_temp=${temp4.toFixed(1)}C`,
    );
  }

  // Abrupt unplug from C directly to A
  push4(1500, 'WARN', 'CP', 'CP_STATE=A unexpected unplug detected while charging! current=0.0A voltage=220.9V');
  push4(800, 'WARN', 'V2G', 'TCP socket closed by peer before SessionStop');

  return {
    folderName,
    items: [
      makeFile(lines1.join('\n'), 'SECC_AC01_20250318_091200.log', `${folderName}/SECC_AC01_20250318_091200.log`),
      makeFile(lines2.join('\n'), 'SECC_AC02_20250318_134510.log', `${folderName}/SECC_AC02_20250318_134510.log`),
      makeFile(lines3.join('\n'), 'SECC_AC03_20250318_172044.error', `${folderName}/SECC_AC03_20250318_172044.error`),
      makeFile(lines4.join('\n'), 'SECC_AC04_20250318_201500.log', `${folderName}/SECC_AC04_20250318_201500.log`),
    ],
  };
}
