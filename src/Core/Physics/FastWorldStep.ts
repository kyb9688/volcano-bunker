import type RAPIER from '@dimforge/rapier3d-compat';

/**
 * Rapier 0.21의 `world.step()`은 물리 계산 뒤 매번 `mapNewSoftBodies()`로 JS 쪽 콜라이더 표를 전부 훑는다
 * (콜라이더마다 JS↔WASM을 오가는 콜백·`contains` 호출). 외부 지형은 용암 돌마다 콜라이더가 있어 수천 개라,
 * 이 정리만으로 한 스텝에 수 ms가 든다.
 *
 * 콜라이더·강체를 `world.createCollider`/`removeCollider`/`removeRigidBody`로 만들고 지우면 그 자리에서 표가 갱신되므로
 * 매 스텝 훑을 필요가 없다. 물리 파이프라인만 직접 돌리고, 혹시 모를 누락에 대비해 가끔(기본 2초마다) 한 번만 정리한다.
 */
export class FastWorldStep {
  private readonly world: RAPIER.World;
  private readonly syncEverySteps: number;
  private sinceSync = 0;

  constructor(world: RAPIER.World, syncEverySteps = 120) {
    this.world = world;
    this.syncEverySteps = syncEverySteps;
  }

  step(): void {
    const w = this.world;
    w.physicsPipeline.step(
      w.gravity,
      w.integrationParameters,
      w.islands,
      w.broadPhase,
      w.narrowPhase,
      w.bodies,
      w.colliders,
      w.softBodies,
      w.impulseJoints,
      w.multibodyJoints,
      w.ccdSolver,
    );
    if (++this.sinceSync >= this.syncEverySteps) {
      this.sinceSync = 0;
      w.mapNewSoftBodies();
    }
  }
}
