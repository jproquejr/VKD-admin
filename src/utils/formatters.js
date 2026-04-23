export const formatPHP = (value) => {
  return new Intl.NumberFormat('en-PH', { 
    style: 'currency', 
    currency: 'PHP', 
    minimumFractionDigits: 2, 
    maximumFractionDigits: 2 
  }).format(value || 0);
};

export const roundTo2 = (num) => {
  if (typeof num !== 'number' || isNaN(num)) return num;
  return Math.round((num + Number.EPSILON) * 100) / 100;
};

export const cleanPayload = (obj) => {
  if (obj === null || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(cleanPayload);
  
  const newObj = { ...obj };
  for (const key in newObj) {
    if (typeof newObj[key] === 'number') {
      if (key === 'createdAt') continue;
      newObj[key] = roundTo2(newObj[key]);
    } else if (typeof newObj[key] === 'object') {
      newObj[key] = cleanPayload(newObj[key]);
    }
  }
  return newObj;
};