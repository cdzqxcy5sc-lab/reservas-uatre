// Fachada: une reconocimiento, cálculo, validación y mensajes sin mezclar responsabilidades.
import { interpretar } from './reconocimiento.js';
import { calcular } from './tarifas.js';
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

export function mensajeAgrupado(lista, cfg, plantilla, opcMensaje = cfg.mensajes) {
  return lista.map((x) => mensaje(x.datos, cfg, plantilla, opcMensaje, x.tarifario || cfg.tarifario)).join('\n\n' + '— — — — — — — —' + '\n\n');
}
