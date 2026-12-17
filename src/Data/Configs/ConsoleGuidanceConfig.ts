import raw from './console_guidance.config.json' with { type: 'json' };
import { ConfigValidationError, ConfigValidator } from './ConfigValidator.ts';

/** 대규모 개편 1: 벙커 콘솔 유도 (바닥 흐름 띠 + 전용 스포트라이트 + 3D 표지). */
export interface ConsoleGuidanceConfig {
  readonly strip: {
    readonly color: string;
    readonly widthMeters: number;
    readonly floorOffsetMeters: number;
    readonly flowSpeedMetersPerSec: number;
    readonly chevronSpacingMeters: number;
    readonly intensity: number;
    readonly dimAfterSortie: number;
    readonly waypoints: readonly (readonly [number, number])[];
  };
  readonly spotlight: {
    readonly color: string;
    readonly heightAboveDeskMeters: number;
    readonly intensity: number;
    readonly angleDeg: number;
    readonly penumbra: number;
    readonly distanceMeters: number;
  };
  readonly marker: {
    readonly text: string;
    readonly color: string;
    readonly heightAboveConsoleMeters: number;
    readonly baseWidthMeters: number;
    readonly minScreenScaleDistanceMeters: number;
    readonly pulseHz: number;
    readonly pulseScale: number;
    readonly bobAmplitudeMeters: number;
  };
}

const HEX = /^#[0-9A-Fa-f]{6}$/;

export function parseConsoleGuidanceConfig(input: unknown): ConsoleGuidanceConfig {
  const v = new ConfigValidator();
  const r = v.section(input, '');
  const s = v.section(r.strip, 'strip');
  const sp = v.section(r.spotlight, 'spotlight');
  const mk = v.section(r.marker, 'marker');
  const hex = (value: unknown, path: string): string => {
    const text = v.string(value, path);
    if (!HEX.test(text)) v.issues.push(`${path}: #RRGGBB 형식이어야 합니다 (현재 ${text})`);
    return text;
  };
  const rawPoints = Array.isArray(s.waypoints) ? (s.waypoints as unknown[]) : [];
  if (rawPoints.length < 2) v.issues.push('strip.waypoints: 유도 띠 경유점은 2개 이상이어야 합니다');
  const waypoints = rawPoints.map((p, i) => {
    const pair = Array.isArray(p) ? p : [];
    return [v.number(pair[0], `strip.waypoints[${i}][0]`, -100, 100), v.number(pair[1], `strip.waypoints[${i}][1]`, -100, 100)] as const;
  });
  const config: ConsoleGuidanceConfig = {
    strip: {
      color: hex(s.color, 'strip.color'),
      widthMeters: v.number(s.widthMeters, 'strip.widthMeters', 0.05, 2),
      floorOffsetMeters: v.number(s.floorOffsetMeters, 'strip.floorOffsetMeters', 0.001, 0.1),
      flowSpeedMetersPerSec: v.number(s.flowSpeedMetersPerSec, 'strip.flowSpeedMetersPerSec', 0.1, 20),
      chevronSpacingMeters: v.number(s.chevronSpacingMeters, 'strip.chevronSpacingMeters', 0.1, 10),
      intensity: v.number(s.intensity, 'strip.intensity', 0, 20),
      dimAfterSortie: v.number(s.dimAfterSortie, 'strip.dimAfterSortie', 0, 1),
      waypoints,
    },
    spotlight: {
      color: hex(sp.color, 'spotlight.color'),
      heightAboveDeskMeters: v.number(sp.heightAboveDeskMeters, 'spotlight.heightAboveDeskMeters', 0.5, 20),
      intensity: v.number(sp.intensity, 'spotlight.intensity', 0, 5000),
      angleDeg: v.number(sp.angleDeg, 'spotlight.angleDeg', 5, 80),
      penumbra: v.number(sp.penumbra, 'spotlight.penumbra', 0, 1),
      distanceMeters: v.number(sp.distanceMeters, 'spotlight.distanceMeters', 1, 100),
    },
    marker: {
      text: v.string(mk.text, 'marker.text'),
      color: hex(mk.color, 'marker.color'),
      heightAboveConsoleMeters: v.number(mk.heightAboveConsoleMeters, 'marker.heightAboveConsoleMeters', 0, 5),
      baseWidthMeters: v.number(mk.baseWidthMeters, 'marker.baseWidthMeters', 0.2, 10),
      minScreenScaleDistanceMeters: v.number(mk.minScreenScaleDistanceMeters, 'marker.minScreenScaleDistanceMeters', 0.5, 100),
      pulseHz: v.number(mk.pulseHz, 'marker.pulseHz', 0, 10),
      pulseScale: v.number(mk.pulseScale, 'marker.pulseScale', 0, 1),
      bobAmplitudeMeters: v.number(mk.bobAmplitudeMeters, 'marker.bobAmplitudeMeters', 0, 1),
    },
  };
  if (v.issues.length > 0) throw new ConfigValidationError('console_guidance.config.json', v.issues);
  return config;
}

let cached: ConsoleGuidanceConfig | null = null;
export function loadConsoleGuidanceConfig(): ConsoleGuidanceConfig {
  cached ??= parseConsoleGuidanceConfig(raw);
  return cached;
}
