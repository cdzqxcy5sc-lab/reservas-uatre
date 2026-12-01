// Fechas de calendario (sin zonas horarias): se trabaja con 'AAAA-MM-DD'.

export function esBisiesto(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function diasDelMes(y, m) {
  return [31, esBisiesto(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
}

export function fechaValida(y, m, d) {
  return Number.isInteger(y) && Number.isInteger(m) && Number.isInteger(d) && y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= diasDelMes(y, m);
}

export function aISO(y, m, d) {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function desdeISO(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  return fechaValida(y, m, d) ? { y, m, d } : null;
}

/** Número de día absoluto (UTC, sin horario) para restar fechas sin errores de zona horaria. */
export function numeroDia(iso) {
  const f = desdeISO(iso);
  if (!f) return null;
  return Math.round(Date.UTC(f.y, f.m - 1, f.d) / 86400000);
}

export function noches(ingreso, egreso) {
  const a = numeroDia(ingreso);
  const b = numeroDia(egreso);
  if (a == null || b == null) return null;
  return b - a;
}

export function compararISO(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function formatoDDMMAAAA(iso) {
  const f = desdeISO(iso);
  if (!f) return '';
  return `${String(f.d).padStart(2, '0')}/${String(f.m).padStart(2, '0')}/${f.y}`;
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

export function diaSemana(iso, corto = false) {
  const f = desdeISO(iso);
  if (!f) return '';
  const idx = new Date(Date.UTC(f.y, f.m - 1, f.d)).getUTCDay();
  return (corto ? DIAS_CORTOS : DIAS)[idx];
}

/**
 * Sugiere un año cuando falta: el año actual, o el siguiente si la fecha
 * quedó más de 60 días en el pasado. Siempre debe confirmarse.
 */
export function inferirAnio(d, m, hoy = new Date()) {
  const y = hoy.getFullYear();
  const hoyN = Math.round(Date.UTC(y, hoy.getMonth(), hoy.getDate()) / 86400000);
  const valida = fechaValida(y, m, d) ? y : y; // 29/2 en año no bisiesto se valida luego
  const n = Math.round(Date.UTC(valida, m - 1, d) / 86400000);
  return n < hoyN - 60 ? y + 1 : y;
}

export function hoyISO(hoy = new Date()) {
  return aISO(hoy.getFullYear(), hoy.getMonth() + 1, hoy.getDate());
}
