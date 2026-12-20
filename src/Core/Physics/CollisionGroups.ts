/**
 * Rapier 충돌 그룹 (InteractionGroups = 상위 16비트 소속 | 하위 16비트 상대 필터).
 * 두 콜라이더는 (A.소속 & B.필터) && (B.소속 & A.필터)일 때만 부딪힌다.
 * Step 3: 파쇄 파편이 드론 캡슐 앞길을 막지 않도록 파편과 드론은 서로 필터에서 뺀다.
 */
export const CollisionLayer = {
  World: 1 << 0,
  Drone: 1 << 1,
  BreakableNode: 1 << 2,
  Shard: 1 << 3,
  /** Step 4: 귀환 해치 같은 센서(통과형 트리거). 드론하고만 교차를 감지한다. */
  Trigger: 1 << 4,
  /** Step 5: 벙커 인간 캡슐 (1.8m). */
  Human: 1 << 5,
  /** Step 5: 회수함 바구니·석화 파츠 같은 운반 물체 (동적 강체). */
  CarryProp: 1 << 6,
  /** Step 5: 시선 상호작용 대상 표시 비트 (콘솔·레버·운반 물체·받침대). 충돌이 아니라 질의용이다. */
  Interactable: 1 << 7,
  /** Step 7: 파츠 복원대에서 떨어져 나간 화산 껍질 청크 (작업대 트레이 위로 튀어 구르는 동적 강체). */
  CrustChunk: 1 << 8,
} as const;

export type CollisionLayer = (typeof CollisionLayer)[keyof typeof CollisionLayer];

export function interactionGroups(membership: number, filter: number): number {
  return ((membership & 0xffff) << 16) | (filter & 0xffff);
}

export function groupsMembership(groups: number): number {
  return (groups >>> 16) & 0xffff;
}

export function groupsFilter(groups: number): number {
  return groups & 0xffff;
}

/** 두 그룹이 서로 부딪히는지 (Rapier 규칙과 같은 판정). */
export function groupsInteract(a: number, b: number): boolean {
  return (groupsMembership(a) & groupsFilter(b)) !== 0 && (groupsMembership(b) & groupsFilter(a)) !== 0;
}

const L = CollisionLayer;

/** 지면·벙커·단차 등 정적 지형. */
export const GROUPS_WORLD = interactionGroups(L.World, L.Drone | L.BreakableNode | L.Shard | L.Human | L.CarryProp | L.CrustChunk);
/** 드론 캡슐: 지형·파괴 노드와만 부딪힌다 (파편 통과). */
export const GROUPS_DRONE = interactionGroups(L.Drone, L.World | L.BreakableNode | L.Trigger);
/** 센서 트리거 (귀환 해치): 드론과만 교차. 지면·조준 질의(QUERY_*)에는 잡히지 않는다. */
export const GROUPS_TRIGGER = interactionGroups(L.Trigger, L.Drone);
/** 파괴 노드 (용암 기포·잔해). */
export const GROUPS_BREAKABLE_NODE = interactionGroups(L.BreakableNode, L.World | L.Drone | L.Shard);
/** 파쇄 파편: 지형·노드·다른 파편과만 부딪힌다. */
export const GROUPS_SHARD = interactionGroups(L.Shard, L.World | L.BreakableNode | L.Shard);
/** Step 5: 벙커 인간 캡슐 — 구조물과 운반 물체에 막힌다 (드론·센서와는 무관). */
export const GROUPS_HUMAN = interactionGroups(L.Human, L.World | L.CarryProp);
/** Step 5: 상호작용 가능한 고정 설비 (콘솔·레버·복원대): 벽처럼 막고 시선 질의에도 잡힌다. */
export const GROUPS_INTERACTABLE_FIXTURE = interactionGroups(L.World | L.Interactable, L.Drone | L.BreakableNode | L.Shard | L.Human | L.CarryProp | L.CrustChunk);
/**
 * Step 7: 시선 질의에만 잡히는 표시용 상호작용 영역 (도크 홀로그램 슬롯). 아무것과도 부딪히지 않는다:
 * 소속은 Interactable뿐이라 인간·운반 물체·껍질 청크 필터에 없고, 필터의 Human 비트는 질의(소속 0xffff) 통과용이다.
 */
export const GROUPS_SIGHT_ONLY = interactionGroups(L.Interactable, L.Human);
/** Step 7: 박리된 화산 껍질 청크 — 작업대(구조물·설비)와 다른 청크하고만 부딪힌다 (사람 길을 막지 않는다). */
export const GROUPS_CRUST_CHUNK = interactionGroups(L.CrustChunk, L.World | L.CrustChunk);
/** Step 5: 운반 물체 (동적 강체): 구조물·다른 운반 물체·인간과 부딪히고 시선 질의에 잡힌다. */
export const GROUPS_CARRY_PROP = interactionGroups(L.CarryProp | L.Interactable, L.World | L.CarryProp | L.Human);
/** Step 5: 인간 시선 질의 — 벽에 가린 대상은 못 잡도록 구조물과 상호작용 대상을 함께 맞힌다. */
export const QUERY_HUMAN_SIGHT = interactionGroups(0xffff, L.World | L.Interactable | L.CarryProp);
/** Step 5: 운반 물체 내려놓기 바닥 탐색 (구조물 + 다른 운반 물체 위). */
export const QUERY_DROP_SURFACE = interactionGroups(0xffff, L.World | L.CarryProp);
/** 질의용: 지형만 / 노드만 / 지형+노드. */
export const QUERY_WORLD_ONLY = interactionGroups(0xffff, L.World);
export const QUERY_NODES_ONLY = interactionGroups(0xffff, L.BreakableNode);
export const QUERY_WORLD_AND_NODES = interactionGroups(0xffff, L.World | L.BreakableNode);
