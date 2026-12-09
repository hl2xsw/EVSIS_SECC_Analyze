import React, { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Brush,
} from 'recharts';
import { Pin, PinOff } from 'lucide-react';
import { FileSummaryReport, TelemetryPoint } from '../types/secc';

type MetricTab = 'current' | 'voltage' | 'soc' | 'power' | 'temp' | 'cp' | 'latency';

interface DetailedMetricInspectorProps {
  file: FileSummaryReport;
}

const TAB_CONFIG: Array<{ id: MetricTab; label: string; subtitle: string }> = [
  {
    id: 'current',
    label: '전류 (Current)',
    subtitle: 'TargetCurrent / PresentCurrent 추종 편차 및 변동률 상세 검사',
  },
  {
    id: 'voltage',
    label: '전압 (Voltage)',
    subtitle: '실측 전압 파형 및 정격(220V) / 목표 전압 대비 변동률 검사',
  },
  {
    id: 'soc',
    label: 'SOC',
    subtitle: 'VAS BatteryData 차량 SOC 상승 곡선 및 SOH·셀 전압 상태',
  },
  {
    id: 'power',
    label: '전력 (Power)',
    subtitle: '실측 충전 전력(kW) 및 누적 공급 전력량(kWh) 추이',
  },
  {
    id: 'temp',
    label: '배터리 온도 (Temp)',
    subtitle: '충전 구간 배터리 온도 상승(ΔT) 및 열 임계 여유 분석',
  },
  {
    id: 'cp',
    label: 'CP 파일럿 (CP)',
    subtitle: 'IEC 61851-1 Control Pilot 전압(12V/9V/6V) 및 PWM Duty 파형',
  },
  {
    id: 'latency',
    label: 'V2G 지연 (Latency)',
    subtitle: 'ISO 15118-2/21 SECC 메시지 응답 시간(Req → Res) 및 2,000ms 성능 기준 검증',
  },
];

function computeDomain(
  values: Array<number | null>,
  fallback: [number, number],
  minSpan = 5,
): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v !== null && Number.isFinite(v)) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return fallback;
  const span = Math.max(minSpan, max - min);
  const pad = span * 0.12;
  return [Number((min - pad).toFixed(1)), Number((max + pad).toFixed(1))];
}

function formatSigned(val: number, unit: string, digits = 1): string {
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(digits)} ${unit}`;
}

export const DetailedMetricInspector: React.FC<DetailedMetricInspectorProps> = ({ file }) => {
  const series = file.chartSeries;
  const [activeTab, setActiveTab] = useState<MetricTab>('current');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);

  const tabAvailability = useMemo(
    () => ({
      current: series.some((p) => p.current !== null || p.targetCurrent !== null),
      voltage: series.some((p) => p.voltage !== null),
      soc: series.some((p) => p.soc !== null),
      power: series.some((p) => p.powerKw !== null),
      temp: series.some((p) => p.batteryTemp !== null),
      cp: series.some((p) => p.cpVoltage !== null || p.pwmDuty !== null),
      latency: series.some((p) => p.v2gLatencyMs !== null),
      measuredCurrent: series.some((p) => p.current !== null),
    }),
    [series],
  );

  const isDcCurrentDemand = useMemo(
    () => file.v2gStagesReached.includes('CurrentDemand') || (file.voltageAvg !== null && file.voltageAvg > 275),
    [file.v2gStagesReached, file.voltageAvg],
  );

  // Reset cursor and auto-pick the richest available tab when switching files
  useEffect(() => {
    setHoveredIdx(null);
    setPinnedIdx(null);
    if (tabAvailability.measuredCurrent) {
      setActiveTab('current');
    } else if (!tabAvailability.measuredCurrent && tabAvailability.latency) {
      setActiveTab('latency');
    } else if (!tabAvailability.measuredCurrent && tabAvailability.cp) {
      setActiveTab('cp');
    } else if (!tabAvailability[activeTab]) {
      const order: MetricTab[] = ['current', 'voltage', 'latency', 'cp', 'soc', 'power', 'temp'];
      const firstAvail = order.find((t) => tabAvailability[t]);
      if (firstAvail) setActiveTab(firstAvail);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.fileId]);

  const hasTargetCurrent = useMemo(
    () => series.some((p) => p.targetCurrent !== null),
    [series],
  );
  const hasTargetVoltage = useMemo(
    () => series.some((p) => p.targetVoltage !== null),
    [series],
  );

  const defaultPointIdx = useMemo(() => {
    if (series.length === 0) return 0;
    if (activeTab === 'latency') {
      let peakIdx = 0;
      let peakVal = -1;
      for (const p of series) {
        if (p.v2gLatencyMs !== null && p.v2gLatencyMs > peakVal) {
          peakVal = p.v2gLatencyMs;
          peakIdx = p.pointIdx;
        }
      }
      if (peakVal >= 0) return peakIdx;
    }
    const chargingPoints = series.filter((p) => p.isCharging);
    if (chargingPoints.length > 0) {
      return chargingPoints[Math.floor(chargingPoints.length / 2)].pointIdx;
    }
    return Math.floor(series.length / 2);
  }, [series, activeTab]);

  const activePointIdx = pinnedIdx ?? hoveredIdx ?? defaultPointIdx;
  const activePoint: TelemetryPoint | null = series[activePointIdx] ?? series[0] ?? null;

  const stats = useMemo(() => {
    const firstSoc = series.find((p) => p.soc !== null)?.soc ?? null;
    const firstTemp = series.find((p) => p.batteryTemp !== null)?.batteryTemp ?? null;
    const maxPower = series.reduce(
      (acc, p) => (p.powerKw !== null && p.powerKw > acc ? p.powerKw : acc),
      0,
    );

    const currVals = series.map((p) => p.current);
    const targetCurrVals = series.map((p) => p.targetCurrent);
    const voltVals = series.map((p) => p.voltage);
    const targetVoltVals = series.map((p) => p.targetVoltage);
    const tempVals = series.map((p) => p.batteryTemp);
    const pwrVals = series.map((p) => p.powerKw);
    const latVals = series.map((p) => p.v2gLatencyMs);

    const currDomain = computeDomain([...currVals, ...targetCurrVals], [0, 40], 8);
    const voltDomain = computeDomain([...voltVals, ...targetVoltVals], [190, 250], 15);
    const isSinglePhaseAc =
      file.voltageAvg !== null && file.voltageAvg >= 150 && file.voltageAvg <= 265;
    const finalVoltDomain: [number, number] = isSinglePhaseAc
      ? [Math.min(192, voltDomain[0]), Math.max(248, voltDomain[1])]
      : voltDomain;
    const tempDomain = computeDomain(tempVals, [0, 55], 12);
    const pwrDomain = computeDomain(pwrVals, [0, 9], 2);
    const rawLatDomain = computeDomain(latVals, [0, 2200], 200);
    const latDomain: [number, number] = [0, Math.max(2200, Math.ceil(rawLatDomain[1]))];

    return {
      firstSoc,
      firstTemp,
      maxPower,
      isSinglePhaseAc,
      currDomain: [Math.max(-10, Math.min(0, currDomain[0])), Math.max(5, currDomain[1])] as [
        number,
        number,
      ],
      voltDomain: finalVoltDomain,
      tempDomain: [Math.min(0, tempDomain[0]), Math.max(50, tempDomain[1])] as [number, number],
      pwrDomain: [0, Math.max(2, pwrDomain[1])] as [number, number],
      latDomain,
    };
  }, [series, file.voltageAvg]);

  const formatXTick = (val: string | number) => {
    const pt = series[Number(val)];
    return pt ? pt.fullTimeStr.slice(11, 23) : '';
  };

  const handleChartMouseMove = (state: { activeTooltipIndex?: number | string | null }) => {
    if (pinnedIdx !== null) return;
    const idx = Number(state?.activeTooltipIndex);
    if (Number.isFinite(idx) && idx >= 0 && idx < series.length) {
      setHoveredIdx(idx);
    }
  };

  const handleChartClick = (state: { activeTooltipIndex?: number | string | null }) => {
    const idx = Number(state?.activeTooltipIndex);
    if (Number.isFinite(idx) && idx >= 0 && idx < series.length) {
      setPinnedIdx((prev) => (prev === idx ? null : idx));
    }
  };

  const tabMeta = TAB_CONFIG.find((t) => t.id === activeTab)!;
  const showDots = series.length <= 24;

  const readoutBlocks = useMemo(() => {
    if (!activePoint) return [];

    if (activeTab === 'current') {
      const target = activePoint.targetCurrent ?? file.currentAvg;
      const present = activePoint.current;
      const diff = target !== null && present !== null ? present - target : null;
      const pct =
        target !== null && present !== null && Math.abs(target) > 0.01
          ? (diff! / target) * 100
          : null;

      return [
        {
          label: hasTargetCurrent
            ? isDcCurrentDemand
              ? 'TargetCurrent (EV 요청)'
              : 'TargetCurrent (EVSE 제한)'
            : '세션 평균 전류 (기준)',
          value: target !== null ? `${target.toFixed(1)} A` : '-',
          valueClass: 'text-rose-700',
        },
        {
          label: 'PresentCurrent (실측)',
          value: present !== null ? `${present.toFixed(1)} A` : '미기록 (EXI)',
          valueClass: present !== null ? 'text-sky-800' : 'text-slate-400 text-lg',
        },
        {
          label: '전류 편차 (실측 - 기준)',
          value: diff !== null ? formatSigned(diff, 'A', 1) : '-',
          valueClass:
            diff !== null && Math.abs(diff) >= 3 ? 'text-rose-700' : 'text-slate-900',
        },
        {
          label: hasTargetCurrent ? '요청전류 대비 편차율' : '평균 대비 편차율',
          value: pct !== null ? formatSigned(pct, '%', 2) : '-',
          valueClass:
            pct !== null && Math.abs(pct) >= 5 ? 'text-amber-700' : 'text-slate-900',
        },
      ];
    }

    if (activeTab === 'voltage') {
      const refVolt =
        activePoint.targetVoltage ?? (stats.isSinglePhaseAc ? 220.0 : file.voltageAvg);
      const present = activePoint.voltage;
      const diff = refVolt !== null && present !== null ? present - refVolt : null;
      const pct =
        refVolt !== null && present !== null && refVolt > 0 ? (diff! / refVolt) * 100 : null;

      return [
        {
          label: hasTargetVoltage
            ? isDcCurrentDemand
              ? 'TargetVoltage (EV 목표)'
              : 'TargetVoltage (EV 최대)'
            : stats.isSinglePhaseAc
              ? 'AC 정격 기준 전압'
              : '세션 평균 전압',
          value: refVolt !== null ? `${refVolt.toFixed(1)} V` : '-',
          valueClass: 'text-rose-700',
        },
        {
          label: 'PresentVoltage (실측/공칭)',
          value: present !== null ? `${present.toFixed(1)} V` : '-',
          valueClass: 'text-sky-800',
        },
        {
          label: '전압 편차',
          value: diff !== null ? formatSigned(diff, 'V', 1) : '-',
          valueClass:
            diff !== null && Math.abs(diff) > 22 ? 'text-rose-700' : 'text-slate-900',
        },
        {
          label: '기준 대비 변동률',
          value: pct !== null ? formatSigned(pct, '%', 2) : '-',
          valueClass:
            pct !== null && Math.abs(pct) > 10 ? 'text-rose-700' : 'text-slate-900',
        },
      ];
    }

    if (activeTab === 'soc') {
      const soc = activePoint.soc;
      const delta = soc !== null && stats.firstSoc !== null ? soc - stats.firstSoc : null;
      const cellDiffMv =
        activePoint.cellMaxV !== null && activePoint.cellMinV !== null
          ? Math.round((activePoint.cellMaxV - activePoint.cellMinV) * 1000)
          : null;

      return [
        {
          label: '현재 차량 SOC',
          value: soc !== null ? `${soc.toFixed(1)} %` : '-',
          valueClass: 'text-sky-800',
        },
        {
          label: '시작 대비 SOC 상승',
          value: delta !== null ? formatSigned(delta, '%', 1) : '-',
          valueClass: 'text-emerald-700',
        },
        {
          label: '배터리 SOH',
          value: activePoint.soh !== null ? `${activePoint.soh.toFixed(1)} %` : '-',
          valueClass: 'text-slate-900',
        },
        {
          label: cellDiffMv !== null ? '셀 전압 편차 (Max-Min)' : '누적 공급 전력량',
          value:
            cellDiffMv !== null
              ? `${cellDiffMv} mV`
              : activePoint.energyKwh !== null
                ? `${activePoint.energyKwh.toFixed(2)} kWh`
                : '-',
          valueClass:
            cellDiffMv !== null && cellDiffMv >= 150 ? 'text-amber-700' : 'text-slate-900',
        },
      ];
    }

    if (activeTab === 'power') {
      const pwr = activePoint.powerKw;
      const ratio = pwr !== null && stats.maxPower > 0 ? (pwr / stats.maxPower) * 100 : null;
      return [
        {
          label: '실측 충전 전력',
          value: pwr !== null ? `${pwr.toFixed(2)} kW` : '-',
          valueClass: 'text-amber-700',
        },
        {
          label: '누적 공급 전력량',
          value: activePoint.energyKwh !== null ? `${activePoint.energyKwh.toFixed(3)} kWh` : '-',
          valueClass: 'text-sky-800',
        },
        {
          label: '최대 전력 대비 출력비',
          value: ratio !== null ? `${ratio.toFixed(1)} %` : '-',
          valueClass: 'text-slate-900',
        },
        {
          label: 'CP / V2G 단계',
          value: `${activePoint.cpState ?? '-'} · ${activePoint.v2gState ?? '-'}`,
          valueClass: 'text-slate-800 text-base',
        },
      ];
    }

    if (activeTab === 'cp') {
      return [
        {
          label: 'CP 파일럿 전압 (Filtered)',
          value: activePoint.cpVoltage !== null ? `${activePoint.cpVoltage.toFixed(1)} V` : '-',
          valueClass: 'text-cyan-800',
        },
        {
          label: 'IEC 61851-1 CP 상태',
          value: activePoint.cpState ? `State ${activePoint.cpState}` : '-',
          valueClass:
            activePoint.cpState === 'E' || activePoint.cpState === 'F'
              ? 'text-rose-700'
              : activePoint.cpState === 'C'
                ? 'text-emerald-700'
                : 'text-slate-900',
        },
        {
          label: 'CP PWM Duty Cycle',
          value: activePoint.pwmDuty !== null ? `${activePoint.pwmDuty.toFixed(1)} %` : '-',
          valueClass: 'text-indigo-700',
        },
        {
          label: 'EVSE 가용 전류 (Target)',
          value:
            activePoint.targetCurrent !== null ? `${activePoint.targetCurrent.toFixed(1)} A` : '-',
          valueClass: 'text-slate-900',
        },
      ];
    }

    if (activeTab === 'latency') {
      const lat = activePoint.v2gLatencyMs;
      const marginMs = lat !== null ? 2000 - lat : null;
      const verdict =
        lat === null
          ? '-'
          : lat > 2000
            ? '✖ 표준 초과 (>2s)'
            : lat >= 500
              ? '▲ 지연 급증'
              : lat > 50
                ? '▲ 경미 지연'
                : '✔ 정상 응답';
      return [
        {
          label: '현재 V2G 응답지연 (Req→Res)',
          value: lat !== null ? `${lat.toLocaleString()} ms` : '-',
          valueClass:
            lat !== null && lat > 2000
              ? 'text-rose-700'
              : lat !== null && lat >= 500
                ? 'text-amber-700'
                : 'text-sky-800',
        },
        {
          label: 'ISO 성능 한계(2,000ms) 여유',
          value: marginMs !== null ? `${marginMs.toLocaleString()} ms` : '-',
          valueClass: marginMs !== null && marginMs < 0 ? 'text-rose-700' : 'text-slate-900',
        },
        {
          label: 'V2G 메시지 단계',
          value: activePoint.v2gState ?? '-',
          valueClass: 'text-slate-800 text-lg',
        },
        {
          label: '응답 성능 판정',
          value: verdict,
          valueClass:
            lat !== null && lat > 2000
              ? 'text-rose-700 text-lg'
              : lat !== null && lat > 50
                ? 'text-amber-700 text-lg'
                : 'text-emerald-700 text-lg',
        },
      ];
    }

    // temp tab
    const temp = activePoint.batteryTemp;
    const tempDelta = temp !== null && stats.firstTemp !== null ? temp - stats.firstTemp : null;
    const marginToWarn = temp !== null ? 45 - temp : null;
    const thermalStatus =
      temp === null
        ? '-'
        : temp >= 50
          ? '✖ 고온 경고'
          : temp >= 45
            ? '▲ 온도 주의'
            : '● 정상 범위';

    return [
      {
        label: '현재 배터리 온도',
        value: temp !== null ? `${temp.toFixed(1)} °C` : '-',
        valueClass:
          temp !== null && temp >= 50
            ? 'text-rose-700'
            : temp !== null && temp >= 45
              ? 'text-amber-700'
              : 'text-sky-800',
      },
      {
        label: '초기 대비 온도 변화 (ΔT)',
        value: tempDelta !== null ? formatSigned(tempDelta, '°C', 1) : '-',
        valueClass: 'text-slate-900',
      },
      {
        label: '주의 기준(45°C) 여유',
        value: marginToWarn !== null ? `${marginToWarn.toFixed(1)} °C` : '-',
        valueClass: marginToWarn !== null && marginToWarn <= 0 ? 'text-rose-700' : 'text-slate-900',
      },
      {
        label: '열 상태 판정',
        value: thermalStatus,
        valueClass:
          temp !== null && temp >= 50
            ? 'text-rose-700 text-lg'
            : temp !== null && temp >= 45
              ? 'text-amber-700 text-lg'
              : 'text-emerald-700 text-lg',
      },
    ];
  }, [activePoint, activeTab, file, hasTargetCurrent, hasTargetVoltage, stats]);

  if (series.length < 2) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      {/* Top Tab Strip */}
      <div className="px-6 pt-5 pb-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            항목별 정밀 파형 분석 — {tabMeta.label}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">{tabMeta.subtitle}</p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
          {TAB_CONFIG.map((tab) => {
            const isActive = activeTab === tab.id;
            const hasData = tabAvailability[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : hasData
                      ? 'text-slate-700 hover:text-slate-900 hover:bg-white/70'
                      : 'text-slate-400 hover:text-slate-600'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Split: Left Precision Waveform Chart + Right Live Cursor Readout Card */}
      <div className="p-6 grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        <div className="xl:col-span-9 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-xs font-mono text-slate-500">
            <div className="flex items-center gap-4">
              {activeTab === 'current' && (
                <>
                  {hasTargetCurrent && (
                    <span className="inline-flex items-center gap-1.5 text-slate-700">
                      <span className="inline-block w-3 h-0.5 bg-rose-700" />
                      TargetCurrent [A]
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5 text-slate-700">
                    <span className="inline-block w-3 h-0.5 bg-sky-700" />
                    PresentCurrent [A]
                  </span>
                </>
              )}
              {activeTab === 'voltage' && (
                <>
                  {hasTargetVoltage && (
                    <span className="inline-flex items-center gap-1.5 text-slate-700">
                      <span className="inline-block w-3 h-0.5 bg-rose-700" />
                      TargetVoltage [V]
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5 text-slate-700">
                    <span className="inline-block w-3 h-0.5 bg-sky-700" />
                    PresentVoltage [V]
                  </span>
                </>
              )}
              {activeTab === 'soc' && (
                <>
                  <span className="inline-flex items-center gap-1.5 text-slate-700">
                    <span className="inline-block w-3 h-0.5 bg-sky-600" />
                    SOC [%]
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-slate-700">
                    <span className="inline-block w-3 h-0.5 bg-emerald-600" />
                    SOH [%]
                  </span>
                </>
              )}
              {activeTab === 'power' && (
                <>
                  <span className="inline-flex items-center gap-1.5 text-slate-700">
                    <span className="inline-block w-3 h-0.5 bg-amber-600" />
                    Power [kW]
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-slate-700">
                    <span className="inline-block w-3 h-0.5 bg-teal-700" />
                    Energy [kWh]
                  </span>
                </>
              )}
              {activeTab === 'temp' && (
                <span className="inline-flex items-center gap-1.5 text-slate-700">
                  <span className="inline-block w-3 h-0.5 bg-rose-600" />
                  Battery Temp [°C]
                </span>
              )}
              {activeTab === 'cp' && (
                <>
                  <span className="inline-flex items-center gap-1.5 text-slate-700">
                    <span className="inline-block w-3 h-0.5 bg-cyan-600" />
                    CP Pilot Voltage [V]
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-slate-700">
                    <span className="inline-block w-3 h-0.5 bg-indigo-600" />
                    PWM Duty [%]
                  </span>
                </>
              )}
              {activeTab === 'latency' && (
                <span className="inline-flex items-center gap-1.5 text-slate-700">
                  <span className="inline-block w-3 h-0.5 bg-rose-600" />
                  V2G SECC Response Latency [ms]
                </span>
              )}
            </div>
            <span>그래프 위 마우스 이동으로 수치 추적 · 클릭 시 시점 커서 고정</span>
          </div>

          <div className="w-full flex-1 border border-slate-200 rounded-md p-2 bg-white">
            <ResponsiveContainer width="100%" height={360} minWidth={0}>
              <ComposedChart
                key={`detail-${file.fileId}-${activeTab}`}
                data={series}
                margin={{ top: 14, right: 20, left: 4, bottom: 8 }}
                onMouseMove={handleChartMouseMove}
                onClick={handleChartClick}
              >
                <CartesianGrid stroke="#CBD5E1" strokeDasharray="2 2" />
                <XAxis
                  dataKey="pointIdx"
                  tickFormatter={formatXTick}
                  tick={{ fontSize: 10.5, fill: '#475569', fontFamily: 'JetBrains Mono' }}
                  minTickGap={48}
                />

                {activeTab === 'current' && (
                  <>
                    <YAxis
                      domain={stats.currDomain}
                      tick={{ fontSize: 11, fill: '#334155', fontFamily: 'JetBrains Mono' }}
                      label={{
                        value: 'Current [A]',
                        angle: -90,
                        position: 'insideLeft',
                        style: { fontSize: 11, fill: '#64748B' },
                      }}
                    />
                    <Tooltip
                      labelFormatter={(v) => series[Number(v)]?.fullTimeStr ?? ''}
                      contentStyle={{
                        fontSize: '12px',
                        fontFamily: 'JetBrains Mono, Noto Sans KR',
                        borderColor: '#CBD5E1',
                        borderRadius: '6px',
                      }}
                    />
                    {hasTargetCurrent && (
                      <Line
                        type="stepAfter"
                        dataKey="targetCurrent"
                        name="TargetCurrent [A]"
                        stroke="#B91C1C"
                        strokeWidth={2}
                        dot={showDots ? { r: 2.5 } : false}
                        connectNulls
                        isAnimationActive={false}
                      />
                    )}
                    <Line
                      type="monotone"
                      dataKey="current"
                      name="PresentCurrent [A]"
                      stroke="#0369A1"
                      strokeWidth={2}
                      dot={showDots ? { r: 2.5 } : false}
                      connectNulls
                      isAnimationActive={false}
                    />
                  </>
                )}

                {activeTab === 'voltage' && (
                  <>
                    <YAxis
                      domain={stats.voltDomain}
                      tick={{ fontSize: 11, fill: '#334155', fontFamily: 'JetBrains Mono' }}
                      label={{
                        value: 'Voltage [V]',
                        angle: -90,
                        position: 'insideLeft',
                        style: { fontSize: 11, fill: '#64748B' },
                      }}
                    />
                    <Tooltip
                      labelFormatter={(v) => series[Number(v)]?.fullTimeStr ?? ''}
                      contentStyle={{
                        fontSize: '12px',
                        fontFamily: 'JetBrains Mono, Noto Sans KR',
                        borderColor: '#CBD5E1',
                        borderRadius: '6px',
                      }}
                    />
                    {stats.isSinglePhaseAc && (
                      <>
                        <ReferenceLine
                          y={242}
                          stroke="#DC2626"
                          strokeDasharray="4 4"
                          label={{ value: 'OVP 242V', position: 'insideTopRight', fontSize: 10, fill: '#DC2626' }}
                        />
                        <ReferenceLine
                          y={220}
                          stroke="#94A3B8"
                          strokeDasharray="3 3"
                          label={{ value: '정격 220V', position: 'insideRight', fontSize: 10, fill: '#64748B' }}
                        />
                        <ReferenceLine
                          y={198}
                          stroke="#D97706"
                          strokeDasharray="4 4"
                          label={{ value: 'UVP 198V', position: 'insideBottomRight', fontSize: 10, fill: '#D97706' }}
                        />
                      </>
                    )}
                    {hasTargetVoltage && (
                      <Line
                        type="stepAfter"
                        dataKey="targetVoltage"
                        name="TargetVoltage [V]"
                        stroke="#B91C1C"
                        strokeWidth={2}
                        dot={showDots ? { r: 2.5 } : false}
                        connectNulls
                        isAnimationActive={false}
                      />
                    )}
                    <Line
                      type="monotone"
                      dataKey="voltage"
                      name="PresentVoltage [V]"
                      stroke="#0369A1"
                      strokeWidth={2}
                      dot={showDots ? { r: 2.5 } : false}
                      connectNulls
                      isAnimationActive={false}
                    />
                  </>
                )}

                {activeTab === 'soc' && (
                  <>
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fontSize: 11, fill: '#334155', fontFamily: 'JetBrains Mono' }}
                      label={{
                        value: 'SOC / SOH [%]',
                        angle: -90,
                        position: 'insideLeft',
                        style: { fontSize: 11, fill: '#64748B' },
                      }}
                    />
                    <Tooltip
                      labelFormatter={(v) => series[Number(v)]?.fullTimeStr ?? ''}
                      contentStyle={{
                        fontSize: '12px',
                        fontFamily: 'JetBrains Mono, Noto Sans KR',
                        borderColor: '#CBD5E1',
                        borderRadius: '6px',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="soc"
                      name="SOC [%]"
                      stroke="#0284C7"
                      fill="#0284C7"
                      fillOpacity={0.12}
                      strokeWidth={2.4}
                      dot={showDots ? { r: 3 } : false}
                      connectNulls
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="soh"
                      name="SOH [%]"
                      stroke="#059669"
                      strokeWidth={1.6}
                      strokeDasharray="4 4"
                      dot={false}
                      connectNulls
                      isAnimationActive={false}
                    />
                  </>
                )}

                {activeTab === 'power' && (
                  <>
                    <YAxis
                      yAxisId="pwr"
                      domain={stats.pwrDomain}
                      tick={{ fontSize: 11, fill: '#B45309', fontFamily: 'JetBrains Mono' }}
                      label={{
                        value: 'Power [kW]',
                        angle: -90,
                        position: 'insideLeft',
                        style: { fontSize: 11, fill: '#B45309' },
                      }}
                    />
                    <YAxis
                      yAxisId="kwh"
                      orientation="right"
                      domain={['auto', 'auto']}
                      tick={{ fontSize: 11, fill: '#0F766E', fontFamily: 'JetBrains Mono' }}
                      label={{
                        value: 'Energy [kWh]',
                        angle: 90,
                        position: 'insideRight',
                        style: { fontSize: 11, fill: '#0F766E' },
                      }}
                    />
                    <Tooltip
                      labelFormatter={(v) => series[Number(v)]?.fullTimeStr ?? ''}
                      contentStyle={{
                        fontSize: '12px',
                        fontFamily: 'JetBrains Mono, Noto Sans KR',
                        borderColor: '#CBD5E1',
                        borderRadius: '6px',
                      }}
                    />
                    <Area
                      yAxisId="pwr"
                      type="monotone"
                      dataKey="powerKw"
                      name="Power [kW]"
                      stroke="#D97706"
                      fill="#D97706"
                      fillOpacity={0.12}
                      strokeWidth={2.2}
                      dot={showDots ? { r: 2.5 } : false}
                      connectNulls
                      isAnimationActive={false}
                    />
                    <Line
                      yAxisId="kwh"
                      type="monotone"
                      dataKey="energyKwh"
                      name="Energy [kWh]"
                      stroke="#0F766E"
                      strokeWidth={2}
                      dot={false}
                      connectNulls
                      isAnimationActive={false}
                    />
                  </>
                )}

                {activeTab === 'temp' && (
                  <>
                    <YAxis
                      domain={stats.tempDomain}
                      tick={{ fontSize: 11, fill: '#BE123C', fontFamily: 'JetBrains Mono' }}
                      label={{
                        value: 'Temp [°C]',
                        angle: -90,
                        position: 'insideLeft',
                        style: { fontSize: 11, fill: '#BE123C' },
                      }}
                    />
                    <Tooltip
                      labelFormatter={(v) => series[Number(v)]?.fullTimeStr ?? ''}
                      contentStyle={{
                        fontSize: '12px',
                        fontFamily: 'JetBrains Mono, Noto Sans KR',
                        borderColor: '#CBD5E1',
                        borderRadius: '6px',
                      }}
                    />
                    <ReferenceLine
                      y={50}
                      stroke="#DC2626"
                      strokeDasharray="4 4"
                      label={{ value: '고온 경고 50°C', position: 'insideTopRight', fontSize: 10, fill: '#DC2626' }}
                    />
                    <ReferenceLine
                      y={45}
                      stroke="#D97706"
                      strokeDasharray="4 4"
                      label={{ value: '온도 주의 45°C', position: 'insideTopRight', fontSize: 10, fill: '#D97706' }}
                    />
                    <Area
                      type="monotone"
                      dataKey="batteryTemp"
                      name="Battery Temp [°C]"
                      stroke="#BE123C"
                      fill="#BE123C"
                      fillOpacity={0.1}
                      strokeWidth={2.2}
                      dot={showDots ? { r: 2.5 } : false}
                      connectNulls
                      isAnimationActive={false}
                    />
                  </>
                )}

                {activeTab === 'cp' && (
                  <>
                    <YAxis
                      yAxisId="cpv"
                      domain={[0, 14]}
                      ticks={[0, 3, 6, 9, 12]}
                      tick={{ fontSize: 11, fill: '#0E7490', fontFamily: 'JetBrains Mono' }}
                      label={{
                        value: 'CP Pilot [V]',
                        angle: -90,
                        position: 'insideLeft',
                        style: { fontSize: 11, fill: '#0E7490' },
                      }}
                    />
                    <YAxis
                      yAxisId="pwm"
                      orientation="right"
                      domain={[0, 105]}
                      tick={{ fontSize: 11, fill: '#4F46E5', fontFamily: 'JetBrains Mono' }}
                      label={{
                        value: 'PWM Duty [%]',
                        angle: 90,
                        position: 'insideRight',
                        style: { fontSize: 11, fill: '#4F46E5' },
                      }}
                    />
                    <Tooltip
                      labelFormatter={(v) => series[Number(v)]?.fullTimeStr ?? ''}
                      contentStyle={{
                        fontSize: '12px',
                        fontFamily: 'JetBrains Mono, Noto Sans KR',
                        borderColor: '#CBD5E1',
                        borderRadius: '6px',
                      }}
                    />
                    <ReferenceLine
                      yAxisId="cpv"
                      y={12}
                      stroke="#94A3B8"
                      strokeDasharray="3 3"
                      label={{ value: 'State A (12V)', position: 'insideTopRight', fontSize: 10, fill: '#64748B' }}
                    />
                    <ReferenceLine
                      yAxisId="cpv"
                      y={9}
                      stroke="#0284C7"
                      strokeDasharray="3 3"
                      label={{ value: 'State B (9V)', position: 'insideTopRight', fontSize: 10, fill: '#0284C7' }}
                    />
                    <ReferenceLine
                      yAxisId="cpv"
                      y={6}
                      stroke="#059669"
                      strokeDasharray="3 3"
                      label={{ value: 'State C (6V)', position: 'insideTopRight', fontSize: 10, fill: '#059669' }}
                    />
                    <Area
                      yAxisId="cpv"
                      type="stepAfter"
                      dataKey="cpVoltage"
                      name="CP Pilot [V]"
                      stroke="#0891B2"
                      fill="#0891B2"
                      fillOpacity={0.1}
                      strokeWidth={2.2}
                      dot={showDots ? { r: 2.5 } : false}
                      connectNulls
                      isAnimationActive={false}
                    />
                    <Line
                      yAxisId="pwm"
                      type="stepAfter"
                      dataKey="pwmDuty"
                      name="PWM Duty [%]"
                      stroke="#4F46E5"
                      strokeWidth={1.8}
                      strokeDasharray="4 3"
                      dot={false}
                      connectNulls
                      isAnimationActive={false}
                    />
                  </>
                )}

                {activeTab === 'latency' && (
                  <>
                    <YAxis
                      domain={stats.latDomain}
                      tick={{ fontSize: 11, fill: '#BE123C', fontFamily: 'JetBrains Mono' }}
                      label={{
                        value: 'Latency [ms]',
                        angle: -90,
                        position: 'insideLeft',
                        style: { fontSize: 11, fill: '#BE123C' },
                      }}
                    />
                    <Tooltip
                      labelFormatter={(v) => series[Number(v)]?.fullTimeStr ?? ''}
                      contentStyle={{
                        fontSize: '12px',
                        fontFamily: 'JetBrains Mono, Noto Sans KR',
                        borderColor: '#CBD5E1',
                        borderRadius: '6px',
                      }}
                    />
                    <ReferenceLine
                      y={2000}
                      stroke="#DC2626"
                      strokeDasharray="4 4"
                      label={{
                        value: 'ISO 15118-2/21 성능한계 2,000 ms',
                        position: 'insideTopRight',
                        fontSize: 10,
                        fill: '#DC2626',
                      }}
                    />
                    <ReferenceLine
                      y={500}
                      stroke="#D97706"
                      strokeDasharray="3 3"
                      label={{
                        value: '지연 주의 500 ms',
                        position: 'insideTopRight',
                        fontSize: 10,
                        fill: '#D97706',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="v2gLatencyMs"
                      name="V2G Latency [ms]"
                      stroke="#DC2626"
                      fill="#DC2626"
                      fillOpacity={0.09}
                      strokeWidth={2}
                      dot={false}
                      connectNulls
                      isAnimationActive={false}
                    />
                  </>
                )}

                {/* Vertical Cursor Line */}
                {activePoint && (
                  <ReferenceLine
                    x={activePoint.pointIdx}
                    yAxisId={activeTab === 'power' ? 'pwr' : activeTab === 'cp' ? 'cpv' : undefined}
                    stroke={pinnedIdx !== null ? '#C026D3' : '#94A3B8'}
                    strokeWidth={pinnedIdx !== null ? 1.8 : 1.2}
                    strokeDasharray={pinnedIdx !== null ? undefined : '3 3'}
                  />
                )}

                {series.length > 4 && (
                  <Brush
                    dataKey="timeLabel"
                    height={22}
                    stroke="#94A3B8"
                    fill="#F8FAFC"
                    travellerWidth={8}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Right: Precision Live Cursor Telemetry Readout Card */}
        <div className="xl:col-span-3 bg-slate-50 border border-slate-200 rounded-md p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-200">
              <div className="font-mono font-bold text-base tabular-nums text-sky-900">
                {activePoint ? activePoint.fullTimeStr.slice(11, 23) : '-'}
              </div>
              <button
                type="button"
                onClick={() => setPinnedIdx((prev) => (prev !== null ? null : activePointIdx))}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  pinnedIdx !== null
                    ? 'bg-fuchsia-50 text-fuchsia-800 border-fuchsia-300'
                    : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                }`}
                title="현재 시점 커서 고정 / 해제"
              >
                {pinnedIdx !== null ? (
                  <>
                    <PinOff className="w-3 h-3" /> 고정 해제
                  </>
                ) : (
                  <>
                    <Pin className="w-3 h-3" /> 시점 고정
                  </>
                )}
              </button>
            </div>

            <div className="divide-y divide-slate-200">
              {readoutBlocks.map((block, idx) => (
                <div key={idx} className={idx === 0 ? 'pb-3.5' : 'py-3.5'}>
                  <div className="text-xs text-slate-500 mb-1">{block.label}</div>
                  <div
                    className={`font-mono font-bold tabular-nums text-2xl leading-tight ${block.valueClass}`}
                  >
                    {block.value}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Session Summary Footer */}
          <div className="mt-4 pt-3 border-t border-slate-200 text-[11px] font-mono tabular-nums text-slate-500 space-y-1">
            {activeTab === 'current' && (
              <div>
                최소 {file.currentMin ?? '-'}A · 평균 {file.currentAvg ?? '-'}A · 최대{' '}
                {file.currentMax ?? '-'}A
              </div>
            )}
            {activeTab === 'voltage' && (
              <div>
                최소 {file.voltageMin ?? '-'}V · 평균 {file.voltageAvg ?? '-'}V · 최대{' '}
                {file.voltageMax ?? '-'}V
              </div>
            )}
            {activeTab === 'soc' && (
              <div>
                구간 {file.socStart ?? '-'}% → {file.socEnd ?? '-'}% (
                {isDcCurrentDemand ? 'DIN 70121 EVRESSSOC' : `VAS ${file.vasPacketCount}건`})
              </div>
            )}
            {activeTab === 'power' && (
              <div>
                평균 {file.powerAvgKw ?? '-'}kW · 최대 {file.powerPeakKw ?? '-'}kW
              </div>
            )}
            {activeTab === 'temp' && (
              <div>
                최저 {file.battTempMin ?? '-'}°C · 최고 {file.battTempMax ?? '-'}°C
              </div>
            )}
            {activeTab === 'cp' && (
              <div>천이: {file.cpTransitions.slice(0, 6).join(', ') || '-'}</div>
            )}
            {activeTab === 'latency' && (
              <div>
                최대 {file.v2gMaxLatencyMs?.toLocaleString() ?? '-'}ms · 평균{' '}
                {file.v2gAvgLatencyMs ?? '-'}ms · &gt;2s {file.v2gPerfViolationCount ?? 0}건
              </div>
            )}
            <div>{activePoint ? activePoint.fullTimeStr.slice(0, 10) : ''}</div>
          </div>
        </div>
      </div>
    </div>
  );
};
