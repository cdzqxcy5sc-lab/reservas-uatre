// Copias de seguridad, exportación y detección de duplicados (funciones puras, testeables).
import { migrarConfig } from './config.js';
import { formatoDDMMAAAA } from './fechas.js';
import { formatearDni } from './texto.js';
import { etiquetaCategoria } from './categorias.js';

export const APP_ID = 'reservas-uatre';
export const ESQUEMA_RESPALDO = 1;

export function crearRespaldo(config, reservas, ahora = new Date()) {
  return {
    app: APP_ID,
    esquema: ESQUEMA_RESPALDO,
    creado: ahora.toISOString(),
    aviso: 'Contiene datos personales (nombres y DNI). Guardalo en un lugar seguro.',
    config,
    reservas,
  };
}

/** Valida y normaliza un respaldo. Lanza Error con mensaje claro si no es válido. */
export function leerRespaldo(json) {
  let data = json;
  if (typeof json === 'string') {
    try {
      data = JSON.parse(json);
    } catch {
      throw new Error('El archivo no es un JSON válido.');
    }
  }
  if (!data || data.app !== APP_ID) throw new Error('El archivo no es una copia de seguridad de Reservas UATRE.');
  if (typeof data.esquema !== 'number' || data.esquema > ESQUEMA_RESPALDO) throw new Error('La copia fue creada con una versión más nueva de la aplicación.');
  const reservas = Array.isArray(data.reservas) ? data.reservas.filter((r) => r && typeof r.id === 'string' && r.datos) : [];
  return { config: data.config ? migrarConfig(data.config) : null, reservas, creado: data.creado || null };
}

/** Combina reservas: las del respaldo reemplazan a las locales con el mismo id interno. */
export function combinarReservas(locales, importadas, modo = 'combinar') {
  if (modo === 'reemplazar') return [...importadas];
  const mapa = new Map(locales.map((r) => [r.id, r]));
  for (const r of importadas) {
    const loc = mapa.get(r.id);
    if (!loc || (r.modificada || '') >= (loc.modificada || '')) mapa.set(r.id, r);
  }
  return [...mapa.values()];
}

/** Reservas guardadas con el mismo número y establecimiento, distintas a la actual. Nunca se sobrescriben. */
export function posiblesDuplicados(registro, todas) {
  const d = registro.datos;
  if (!d) return [];
  return todas.filter((x) => {
    if (x.id === registro.id || !x.datos) return false;
    if (d.numero && x.datos.numero === d.numero && (x.datos.establecimientoId || null) === (d.establecimientoId || null)) return true;
    const dnisA = d.pasajeros.map((p) => p.dni).filter(Boolean);
    const dnisB = new Set(x.datos.pasajeros.map((p) => p.dni).filter(Boolean));
    return d.ingreso && x.datos.ingreso === d.ingreso && dnisA.some((n) => dnisB.has(n));
  });
}

function csvCelda(v) {
  const s = String(v ?? '');
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function exportarCSV(registros, config) {
  const est = new Map(config.establecimientos.map((e) => [e.id, e.nombre]));
  const cab = ['Reserva', 'Estado', 'Establecimiento', 'Titular', 'DNI titular', 'Pasajeros', 'Ingreso', 'Egreso', 'Noches', 'Categoría', 'Importe', 'Estado importe', 'Tarifario', 'Creada', 'Modificada', 'Incompleta'];
  const filas = registros.map((r) => {
    const d = r.datos;
    const tit = d.pasajeros.find((p) => p.titular) || d.pasajeros.find((p) => p.nombre) || {};
    return [
      d.numero, d.estado, est.get(d.establecimientoId) || '', tit.nombre || '', tit.dni ? formatearDni(tit.dni) : '',
      d.pasajeros.filter((p) => p.nombre).map((p) => p.nombre).join(' / '),
      formatoDDMMAAAA(d.ingreso), formatoDDMMAAAA(d.egreso), r.calculo?.noches ?? '', etiquetaCategoria(d.categoria),
      r.calculo?.importe ?? '', r.calculo?.estado ?? '', r.tarifarioUsado?.id ?? '', r.creada, r.modificada, r.incompleta ? 'sí' : 'no',
    ].map(csvCelda).join(';');
  });
  return '﻿' + [cab.join(';'), ...filas].join('\n');
}

/** Búsqueda y filtros del historial. */
export function filtrarHistorial(registros, f = {}) {
  const q = (f.texto || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const qDig = q.replace(/\D/g, '');
  return registros
    .filter((r) => {
      const d = r.datos;
      if (f.establecimiento && d.establecimientoId !== f.establecimiento) return false;
      if (f.categoria && d.categoria !== f.categoria) return false;
      if (f.desde && (!d.ingreso || d.ingreso < f.desde)) return false;
      if (f.hasta && (!d.ingreso || d.ingreso > f.hasta)) return false;
      if (!q) return true;
      const nombres = d.pasajeros.map((p) => (p.nombre || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')).join(' ');
      if (nombres.includes(q)) return true;
      if (qDig && d.pasajeros.some((p) => (p.dni || '').includes(qDig))) return true;
      if (qDig && String(d.numero || '') === qDig) return true;
      if (qDig && String(d.numero || '').includes(qDig)) return true;
      return false;
    })
    .sort((a, b) => (b.modificada || '').localeCompare(a.modificada || ''));
}
