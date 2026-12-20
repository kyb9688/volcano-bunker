/** 벙커 2차 가공 재화. */
export const ProcessedCurrencyType = {
  RebuildAlloy: 'RebuildAlloy',
  ThermalCell: 'ThermalCell',
  CoolantCartridge: 'CoolantCartridge',
} as const;

export type ProcessedCurrencyType = (typeof ProcessedCurrencyType)[keyof typeof ProcessedCurrencyType];

export const ALL_PROCESSED_CURRENCIES: readonly ProcessedCurrencyType[] = Object.freeze(
  Object.values(ProcessedCurrencyType),
);
