/** Odmiana rzeczownika przy liczebniku: odmien(5, 'punkt', 'punkty', 'punktów'). */
export function odmien(count, one, few, many) {
  const value = Math.abs(count);
  if (value === 1) return one;
  const tens = value % 100;
  const units = value % 10;
  return units >= 2 && units <= 4 && !(tens >= 12 && tens <= 14) ? few : many;
}

export function liczba(count, one, few, many) {
  return `${count} ${odmien(count, one, few, many)}`;
}

export const punkty = count => liczba(count, 'punkt', 'punkty', 'punktów');
export const litery = count => liczba(count, 'litera', 'litery', 'liter');
