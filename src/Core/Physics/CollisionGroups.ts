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
export const GROUPS_WORLD = interactionGroups(L.World, L.Drone | L.BreakableNode | L.Shard);
/** 드론 캡슐: 지형·파괴 노드와만 부딪힌다 (파편 통과). */
export const GROUPS_DRONE = interactionGroups(L.Drone, L.World | L.BreakableNode | L.Trigger);
/** 센서 트리거 (귀환 해치): 드론과만 교차. 지면·조준 질의(QUERY_*)에는 잡히지 않는다. */
export const GROUPS_TRIGGER = interactionGroups(L.Trigger, L.Drone);
/** 파괴 노드 (용암 기포·잔해). */
export const GROUPS_BREAKABLE_NODE = interactionGroups(L.BreakableNode, L.World | L.Drone | L.Shard);
/** 파쇄 파편: 지형·노드·다른 파편과만 부딪힌다. */
export const GROUPS_SHARD = interactionGroups(L.Shard, L.World | L.BreakableNode | L.Shard);
/** 질의용: 지형만 / 노드만 / 지형+노드. */
export const QUERY_WORLD_ONLY = interactionGroups(0xffff, L.World);
export const QUERY_NODES_ONLY = interactionGroups(0xffff, L.BreakableNode);
export const QUERY_WORLD_AND_NODES = interactionGroups(0xffff, L.World | L.BreakableNode);
