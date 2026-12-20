/**
 * 기체 단계. 숫자 값은 명세 고정값이며 저장 데이터·이벤트에 그대로 쓰인다.
 * (tsconfig의 erasableSyntaxOnly 때문에 TS enum 대신 const 객체 + 유니온 타입을 쓴다.)
 */
export const RigStage = {
  HumanBunker: 0,
  Stage1_Drone: 1,
  Stage2_Exosuit: 2,
  Stage3_Titan: 3,
} as const;

export type RigStage = (typeof RigStage)[keyof typeof RigStage];

export const ALL_RIG_STAGES: readonly RigStage[] = Object.freeze(Object.values(RigStage));

export function rigStageName(stage: RigStage): string {
  const entry = Object.entries(RigStage).find(([, value]) => value === stage);
  return entry ? entry[0] : `Unknown(${stage})`;
}
