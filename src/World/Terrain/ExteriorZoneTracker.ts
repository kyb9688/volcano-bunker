import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { exteriorZoneAtDistance } from '../../Data/Configs/ExteriorZonesConfig.ts';
import type { ExteriorZoneConfig, ExteriorZonesConfig } from '../../Data/Configs/ExteriorZonesConfig.ts';

/**
 * 드론 z → 활성 서브존. 구역이 바뀌는 순간에만 ZoneHeatChanged를 발행한다
 * (열기 배율·고유 열기 연출 강도·이름). 게이지 소모는 current.zoneHeatMultiplier를 쓴다.
 */
export class ExteriorZoneTracker {
  private readonly bus: GameEventBus;
  private readonly config: ExteriorZonesConfig;
  private zone: ExteriorZoneConfig | null = null;

  constructor(bus: GameEventBus, config: ExteriorZonesConfig) {
    this.bus = bus;
    this.config = config;
  }

  get current(): ExteriorZoneConfig {
    return this.zone ?? this.config.zones[0];
  }

  /** 해치에서 −Z로 잰 거리(m) = −z. */
  update(droneZ: number): ExteriorZoneConfig {
    const next = exteriorZoneAtDistance(this.config, -droneZ);
    if (next !== this.zone) {
      this.zone = next;
      this.announce();
    }
    return next;
  }

  /** 현재 구역을 다시 발행 (출격 시작·구독자 초기화). */
  announce(): void {
    const z = this.current;
    this.bus.publish('ZoneHeatChanged', {
      zoneId: z.zoneId,
      heatMultiplier: z.zoneHeatMultiplier,
      ambientHeatVfxIntensity: z.ambientHeatVfxIntensity,
      displayName: z.displayName,
    });
  }
}
