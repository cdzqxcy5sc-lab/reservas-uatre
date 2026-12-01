// Fachada: une reconocimiento, cálculo, validación y mensajes sin mezclar responsabilidades.
import { interpretar } from './reconocimiento.js';
import { calcular, personasDeReserva } from './tarifas.js';
import { clonar } from './texto.js';
import { validar, esIncompleta } from './validacion.js';
import { construirVariables, generarMensaje } from './plantillas.js';

export function establecimientoDe(datos, cfg) {
  return cfg.establecimientos.find((e) => e.id === datos.establecimientoId) || null;
}

export function evaluar(datos, cfg, tarifario = cfg.tarifario, hoy = new Date()) {
  const est = establecimientoDe(datos, cfg);
  const calc = calcular(datos, est, tarifario);
  const avisos = validar(datos, est, calc, hoy);
  return { est, calc, avisos, incompleta: esIncompleta(avisos) };
}

export function mensaje(datos, cfg, plantilla, opcMensaje = cfg.mensajes, tarifario = cfg.tarifario) {
  const est = establecimientoDe(datos, cfg);
  const calc = calcular(datos, est, tarifario);
  const vars = construirVariables(datos, est, calc, plantilla, opcMensaje);
  return generarMensaje(plantilla, vars, opcMensaje);
}

export function procesarTexto(texto, cfg, opc = {}) {
  return interpretar(texto, cfg, opc).reservas;
}

/**
 * Une varias reservas de la misma estadía (mismo establecimiento, fechas, categoría y estado)
 * en una sola, para generar UN mensaje con varios números. Si no coinciden, devuelve null.
 */
export function fusionarReservas(lista) {
  if (!lista.length) return null;
  const clave = (d) => [d.establecimientoId, d.ingreso, d.egreso, d.categoria, d.estado].join('|');
  if (!lista.every((d) => clave(d) === clave(lista[0]))) return null;
  const f = clonar(lista[0]);
  const suma = (k) => (lista.every((d) => d[k] == null) ? null : lista.reduce((a, d) => a + (d[k] || 0), 0));
  const sumaTodas = (k) => (lista.every((d) => d[k] != null) ? lista.reduce((a, d) => a + d[k], 0) : null);
  f.numero = [...new Set(lista.flatMap((d) => String(d.numero || '').split(/\s*\/\s*/)).filter(Boolean))].join(' / ') || null;
  f.pasajeros = lista.flatMap((d, i) => clonar(d.pasajeros).map((p) => ({ ...p, titular: i === 0 ? p.titular : false })));
  f.grupos = lista.flatMap((d) => clonar(d.grupos || []));
  f.adultosDeclarados = suma('adultosDeclarados');
  f.menoresDeclarados = suma('menoresDeclarados');
  f.totalDeclarado = lista.some((d) => d.totalDeclarado) ? lista.reduce((a, d) => a + personasDeReserva(d).total, 0) : null;
  f.cantidadCabanas = sumaTodas('cantidadCabanas');
  f.cantidadHabitaciones = lista.length > 1 && !lista.some((d) => d.cantidadHabitaciones) ? null : suma('cantidadHabitaciones');
  f.habitacion = [...new Set(lista.map((d) => d.habitacion).filter(Boolean))].join(', ') || null;
  f.alojamiento = lista.every((d) => d.alojamiento === lista[0].alojamiento) ? lista[0].alojamiento : null;
  f.observaciones = [...new Set(lista.map((d) => d.observaciones).filter(Boolean))].join(' · ');
  f.importeManual = sumaTodas('importeManual');
  f.importeConfirmado = lista.every((d) => d.importeConfirmado != null) ? sumaTodas('importeConfirmado') : null;
  f.tarifaInformada = null;
  f.avisos = [];
  return f;
}

/** Un solo mensaje para varias reservas: unificado si comparten estadía; si no, uno debajo del otro. */
export function mensajeAgrupado(lista, cfg, plantilla, opcMensaje = cfg.mensajes) {
  const f = fusionarReservas(lista.map((x) => x.datos));
  if (f) return { texto: mensaje(f, cfg, plantilla, opcMensaje, lista[0].tarifario || cfg.tarifario), unificado: true };
  return { texto: lista.map((x) => mensaje(x.datos, cfg, plantilla, opcMensaje, x.tarifario || cfg.tarifario)).join('\n\n— — — — — — — —\n\n'), unificado: false };
}
