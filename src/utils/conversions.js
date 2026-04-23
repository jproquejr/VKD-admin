export const getAvailableUnits = (baseUnit, customConversions = []) => {
  let standard = [baseUnit];
  if (baseUnit === 'kg') standard = ['kg', 'g'];
  if (baseUnit === 'liters') standard = ['liters', 'ml'];
  
  const custom = customConversions
    .filter(c => standard.includes(c.baseUnit))
    .map(c => c.name);
    
  return [...standard, ...custom];
};

export const getDefaultRecipeUnit = (baseUnit) => {
  if (baseUnit === 'kg') return 'g';
  if (baseUnit === 'liters') return 'ml';
  return baseUnit;
};

export const convertToBase = (amount, fromUnit, targetBaseUnit, customConversions = []) => {
  if (!amount) return 0;
  let num = parseFloat(amount);
  if (fromUnit === targetBaseUnit) return num;

  const customConv = customConversions.find(c => c.name === fromUnit);
  let workingUnit = fromUnit;
  if (customConv) {
     num = num * customConv.factor;
     workingUnit = customConv.baseUnit;
  }

  if (workingUnit === targetBaseUnit) return num;

  const DEFAULT_CONVERSIONS = {
    'kg': { 'kg': 1, 'g': 0.001 },
    'g': { 'g': 1, 'kg': 1000 },
    'liters': { 'liters': 1, 'ml': 0.001 },
    'ml': { 'ml': 1, 'liters': 1000 }
  };

  if (DEFAULT_CONVERSIONS[targetBaseUnit] && DEFAULT_CONVERSIONS[targetBaseUnit][workingUnit]) {
    return num * DEFAULT_CONVERSIONS[targetBaseUnit][workingUnit];
  }
  
  if (DEFAULT_CONVERSIONS[workingUnit] && DEFAULT_CONVERSIONS[workingUnit][targetBaseUnit]) {
     return num / DEFAULT_CONVERSIONS[workingUnit][targetBaseUnit];
  }

  return num;
};