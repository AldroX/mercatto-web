import Decimal from 'decimal.js';
import { d } from './money';

export type UnitCode = 'unit' | 'g' | 'kg' | 'lb' | 'ml' | 'l';

export type UnitFamily = 'count' | 'mass' | 'volume';

export interface UnitDefinition {
  code: UnitCode;
  label: string;
  shortLabel: string;
  family: UnitFamily;
  baseUnit: UnitCode;
  /** Factor to convert 1 of this unit into the family's minimum base unit */
  toBaseFactor: string;
}

export const UNIT_DEFINITIONS: Record<UnitCode, UnitDefinition> = {
  unit: {
    code: 'unit',
    label: 'Unidad',
    shortLabel: 'u',
    family: 'count',
    baseUnit: 'unit',
    toBaseFactor: '1',
  },
  g: {
    code: 'g',
    label: 'Gramo',
    shortLabel: 'g',
    family: 'mass',
    baseUnit: 'g',
    toBaseFactor: '1',
  },
  kg: {
    code: 'kg',
    label: 'Kilogramo',
    shortLabel: 'kg',
    family: 'mass',
    baseUnit: 'g',
    toBaseFactor: '1000',
  },
  lb: {
    code: 'lb',
    label: 'Libra',
    shortLabel: 'lb',
    family: 'mass',
    baseUnit: 'g',
    toBaseFactor: '453.59237',
  },
  ml: {
    code: 'ml',
    label: 'Mililitro',
    shortLabel: 'ml',
    family: 'volume',
    baseUnit: 'ml',
    toBaseFactor: '1',
  },
  l: {
    code: 'l',
    label: 'Litro',
    shortLabel: 'L',
    family: 'volume',
    baseUnit: 'ml',
    toBaseFactor: '1000',
  },
};

export const ALL_UNITS: readonly UnitDefinition[] = Object.values(UNIT_DEFINITIONS);

export function areUnitsCompatible(from: UnitCode, to: UnitCode): boolean {
  return UNIT_DEFINITIONS[from].family === UNIT_DEFINITIONS[to].family;
}

export function getCompatibleUnits(unit: UnitCode): UnitDefinition[] {
  const family = UNIT_DEFINITIONS[unit].family;
  return ALL_UNITS.filter((u) => u.family === family);
}

export function getBaseUnit(unit: UnitCode): UnitCode {
  return UNIT_DEFINITIONS[unit].baseUnit;
}

/**
 * Converts a quantity from `fromUnit` to `toUnit`.
 * Throws if units belong to incompatible measurement families.
 */
export function convertQuantity(
  quantity: Decimal.Value,
  fromUnit: UnitCode,
  toUnit: UnitCode
): Decimal {
  const qty = d(quantity);
  if (fromUnit === toUnit) return qty;

  const fromDef = UNIT_DEFINITIONS[fromUnit];
  const toDef = UNIT_DEFINITIONS[toUnit];

  if (fromDef.family !== toDef.family) {
    throw new Error(
      `Unidades incompatibles: no se puede convertir de ${fromDef.label} (${fromUnit}) a ${toDef.label} (${toUnit}).`
    );
  }

  const inBase = qty.times(new Decimal(fromDef.toBaseFactor));
  return inBase.div(new Decimal(toDef.toBaseFactor));
}

export function toMinimumBaseUnits(quantity: Decimal.Value, unit: UnitCode): {
  quantity: Decimal;
  baseUnit: UnitCode;
} {
  const def = UNIT_DEFINITIONS[unit];
  return {
    quantity: d(quantity).times(new Decimal(def.toBaseFactor)),
    baseUnit: def.baseUnit,
  };
}
