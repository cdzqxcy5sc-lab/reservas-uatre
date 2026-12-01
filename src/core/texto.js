// Utilidades de texto. Sin dependencias.

/** Quita acentos y pasa a minúsculas conservando la longitud (necesario para enmascarar por posición). */
export function normLen(s) {
  let out = '';
  for (const c of String(s ?? '')) {
    let b = c.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    if (b.length !== c.length) b = c.length === 1 ? c.toLowerCase().slice(0, 1) || c : c;
    if (b.length !== c.length) b = c;
    out += b;
  }
  return out;
}

/** Normalización libre (puede cambiar longitud). */
export function norm(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

export const NUM_PALABRAS = {
  un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7,
  ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12,
};

export function aNumero(tok) {
  if (tok == null) return null;
  const t = norm(tok);
  if (/^\d+$/.test(t)) return parseInt(t, 10);
  return NUM_PALABRAS[t] ?? null;
}

export function miles(n) {
  return String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatearDni(d) {
  const s = String(d ?? '').replace(/\D/g, '');
  if (!s) return '';
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatearMoneda(n) {
  if (n == null || Number.isNaN(n)) return '';
  return (n < 0 ? '-$' : '$') + miles(n);
}

const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e', 'da', 'di', 'van', 'von']);

/**
 * Solo ajusta mayúsculas cuando el nombre viene TODO en minúsculas o TODO en mayúsculas.
 * No cambia letras, no corrige ortografía.
 */
export function capitalizarNombre(s) {
  const t = String(s ?? '').trim().replace(/\s+/g, ' ');
  if (!t) return t;
  if (t !== t.toLowerCase() && t !== t.toUpperCase()) return t;
  return t
    .toLowerCase()
    .split(' ')
    .map((w, i) => (i > 0 && PARTICULAS.has(w) ? w : w.replace(/(^|['-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase())))
    .join(' ');
}

export function enmascarar(str, ini, fin) {
  return str.slice(0, ini) + ' '.repeat(fin - ini) + str.slice(fin);
}

export function uid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

export function clonar(o) {
  return o == null ? o : JSON.parse(JSON.stringify(o));
}
