// Motor de plantillas dinámicas. Independiente del reconocimiento y del cálculo.
//
// Sintaxis:
//   {{variable}}        Inserta un dato. Si la línea contiene una variable vacía, la línea entera se oculta.
//   [[ ... ]]           Segmento opcional (puede abarcar varias líneas): se muestra solo si TODAS sus variables tienen dato.
//   {{separador}}       Línea separadora según el estilo de la plantilla (se eliminan separadores sobrantes).
import { estilizar } from './unicode.js';
import { formatoDDMMAAAA, diaSemana } from './fechas.js';
import { formatearDni, formatearMoneda } from './texto.js';
import { etiquetaCategoria } from './categorias.js';
import { personasDeReserva } from './tarifas.js';

export const SEPARADORES = {
  fino: '────────────────',
  grueso: '━━━━━━━━━━━━━━━━',
  doble: '════════════════',
  puntos: '· · · · · · · · · ·',
  ninguno: '',
};

export const VARIABLES = {
  Reserva: ['reserva', 'estado_reserva', 'frase_estado', 'observaciones', 'encabezado'],
  Establecimiento: ['establecimiento', 'emoji_establecimiento', 'direccion_establecimiento', 'referencia', 'localidad', 'provincia', 'telefono_establecimiento', 'ubicacion_maps', 'condiciones'],
  Pasajeros: ['titular', 'nombre', 'apellido', 'dni', 'pasajeros', 'pasajeros_linea', 'acompanantes', 'resumen_pasajeros', 'cantidad_pasajeros', 'cantidad_adultos', 'cantidad_menores'],
  Estadía: ['ingreso', 'egreso', 'dia_ingreso', 'dia_egreso', 'hora_ingreso', 'hora_egreso', 'noches', 'alojamiento', 'habitacion', 'cantidad_cabanas'],
  Tarifas: ['categoria', 'modalidad', 'tarifa_diaria', 'importe_total', 'bonificacion'],
  Formato: ['separador', 'saludo', 'despedida'],
};

const RX_EMOJI = /(?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:️|‍(?:\p{Extended_Pictographic})️?)*/gu;

export function quitarEmojis(s) {
  return String(s).replace(RX_EMOJI, '').replace(/[ \t]{2,}/g, ' ').replace(/^[ \t]+/gm, '');
}

export function formatearHora(h, formato) {
  if (!h) return '';
  const [hh, mm] = h.split(':');
  const H = String(parseInt(hh, 10));
  if (formato === 'hh_hs') return mm === '00' ? `${H}` : `${H}:${mm}`;
  return `${hh.padStart(2, '0')}:${mm}`;
}

function rangoHora(desde, hasta, formato) {
  if (!desde) return '';
  const suf = formato === 'hhmm' ? '' : ' hs';
  if (hasta) return `${formatearHora(desde, formato)} a ${formatearHora(hasta, formato)}${suf}`;
  return `${formatearHora(desde, formato)}${suf}`;
}

function fechaConDia(iso, modo) {
  const f = formatoDDMMAAAA(iso);
  if (!f) return '';
  if (modo === 'corto') return `${diaSemana(iso, true)} ${f}`;
  if (modo === 'largo') return `${diaSemana(iso)} ${f}`;
  return f;
}

function listaY(arr) {
  if (arr.length <= 1) return arr.join('');
  return arr.slice(0, -1).join(', ') + ' y ' + arr[arr.length - 1];
}

function lineaPasajero(p, mostrarDni) {
  let s = p.nombre;
  if (p.edad != null && p.edad < 18) s += p.edad === 0 ? ' (menos de 1 año)' : ` (${p.edad} año${p.edad === 1 ? '' : 's'})`;
  if (mostrarDni && p.dni) s += ` — DNI ${formatearDni(p.dni)}`;
  return s;
}

const ESTADOS = { confirmada: 'Confirmada', pendiente: 'Pendiente', cancelada: 'Cancelada' };

/** Construye todas las variables a partir de los datos. Las vacías quedan como ''. */
export function construirVariables(r, est, calc, plantilla, opc = {}) {
  const o = { formatoHora: 'hhmm_hs', diaSemana: 'no', mostrarDni: true, mostrarImportes: false, mostrarTelefono: true, mostrarAlojamiento: true, ...opc };
  const pasNombre = r.pasajeros.filter((p) => p.nombre);
  const titular = pasNombre.find((p) => p.titular) || pasNombre[0] || null;
  const ordenados = titular ? [titular, ...pasNombre.filter((p) => p !== titular)] : pasNombre;
  const pers = personasDeReserva(r);
  const v = {};
  v.reserva = r.numero || '';
  v.estado_reserva = ESTADOS[r.estado] || '';
  v.frase_estado = r.estado === 'pendiente' ? 'Tu reserva se encuentra pendiente de confirmación' : r.estado === 'cancelada' ? 'Te informamos que tu reserva fue cancelada' : 'Te confirmamos tu reserva';
  v.observaciones = r.observaciones || '';
  v.establecimiento = est?.nombre || '';
  v.emoji_establecimiento = o.quitarEmojis ? '' : est?.emoji || '';
  v.direccion_establecimiento = est?.direccion || '';
  v.referencia = est?.referencia || '';
  v.localidad = est?.localidad || '';
  v.provincia = est?.provincia || '';
  v.telefono_establecimiento = o.mostrarTelefono ? est?.telefono || '' : '';
  v.ubicacion_maps = est?.ubicacion || '';
  v.condiciones = est?.condiciones || '';
  v.titular = titular?.nombre || '';
  const partes = (titular?.nombre || '').split(' ');
  v.nombre = partes[0] || '';
  v.apellido = partes.slice(1).join(' ');
  v.dni = o.mostrarDni && titular?.dni ? formatearDni(titular.dni) : '';
  v.pasajeros = ordenados.map((p) => lineaPasajero(p, o.mostrarDni)).join('\n');
  v.pasajeros_linea = listaY(ordenados.map((p) => p.nombre));
  v.acompanantes = ordenados.slice(1).map((p) => lineaPasajero(p, o.mostrarDni)).join('\n');
  const total = pers.total;
  if (total > 1 || total > pasNombre.length) {
    const det = [];
    if (pers.adultos) det.push(`${pers.adultos} adulto${pers.adultos > 1 ? 's' : ''}`);
    if (pers.menores) det.push(`${pers.menores} menor${pers.menores > 1 ? 'es' : ''}`);
    const completo = pers.adultos + pers.menores === total;
    v.resumen_pasajeros = `${total} pasajero${total > 1 ? 's' : ''}${completo && det.length > 1 ? ` (${det.join(', ')})` : ''}`;
  } else v.resumen_pasajeros = '';
  v.cantidad_pasajeros = total ? String(total) : '';
  v.cantidad_adultos = pers.adultos ? String(pers.adultos) : '';
  v.cantidad_menores = pers.menores ? String(pers.menores) : '';
  v.ingreso = fechaConDia(r.ingreso, o.diaSemana);
  v.egreso = fechaConDia(r.egreso, o.diaSemana);
  v.dia_ingreso = r.ingreso ? diaSemana(r.ingreso) : '';
  v.dia_egreso = r.egreso ? diaSemana(r.egreso) : '';
  v.hora_ingreso = r.ingreso ? (r.horaIngreso ? rangoHora(r.horaIngreso, null, o.formatoHora) : rangoHora(est?.ingresoDesde, est?.ingresoHasta, o.formatoHora)) : '';
  v.hora_egreso = r.egreso ? rangoHora(r.horaEgreso || est?.egreso, null, o.formatoHora) : '';
  v.noches = calc?.noches ? `${calc.noches} noche${calc.noches > 1 ? 's' : ''}` : '';
  let aloj = '';
  if (o.mostrarAlojamiento) {
    if (est?.tipoTarifa === 'cabana') aloj = r.alojamiento ? `Cabaña ${r.alojamiento.toLowerCase()}` : '';
    else if (r.alojamiento) aloj = `Habitación ${r.alojamiento.toLowerCase()}`;
    if (r.cantidadHabitaciones && est?.tipoTarifa !== 'cabana') aloj = `${r.cantidadHabitaciones} habitaci${r.cantidadHabitaciones > 1 ? 'ones' : 'ón'}${r.alojamiento ? ' ' + r.alojamiento.toLowerCase() + (r.cantidadHabitaciones > 1 ? 's' : '') : ''}`;
  }
  v.alojamiento = aloj;
  v.habitacion = o.mostrarAlojamiento ? r.habitacion || '' : '';
  v.cantidad_cabanas = o.mostrarAlojamiento && est?.tipoTarifa === 'cabana' && r.cantidadCabanas ? `${r.cantidadCabanas} cabaña${r.cantidadCabanas > 1 ? 's' : ''}` : '';
  v.categoria = r.categoria && r.categoria !== 'mixta' ? etiquetaCategoria(r.categoria) : '';
  v.modalidad = r.categoria === 'cortesia' ? 'Cortesía — Sin cargo' : v.categoria;
  const importeOk = calc && (calc.estado === 'ok' || calc.estado === 'manual');
  v.tarifa_diaria = o.mostrarImportes && importeOk && calc.diario != null && calc.estado !== 'manual' ? formatearMoneda(calc.diario) : '';
  v.importe_total = o.mostrarImportes && importeOk && calc.importe != null ? formatearMoneda(calc.importe) : '';
  v.bonificacion = o.mostrarImportes && importeOk ? calc.detalle.filter((d) => /bonif/.test(d.texto)).map((d) => d.texto).join('\n') : '';
  // Formato
  const pl = plantilla || {};
  v.separador = SEPARADORES[pl.separador ?? 'fino'] ?? '';
  const enc = pl.encabezado || { texto: 'RESERVA', estilo: 'normal' };
  let encTxt = enc.texto || 'RESERVA';
  if (enc.mostrarEstado !== false && r.estado && r.estado !== 'confirmada') encTxt += ' ' + ESTADOS[r.estado].toUpperCase();
  else if (enc.mostrarEstado !== false && r.estado === 'confirmada' && !/CONFIRMAD/i.test(encTxt)) encTxt += ' CONFIRMADA';
  if (enc.mostrarNumero !== false && r.numero) encTxt += ` #${r.numero}`;
  v.encabezado = estilizar(encTxt, enc.estilo);
  v.saludo = pl.saludo ? renderTexto(pl.saludo, v) : '';
  v.despedida = pl.despedida ? renderTexto(pl.despedida, v) : '';
  return v;
}

function vacia(v, nombre) {
  const x = v[nombre];
  return x == null || String(x).trim() === '';
}

function sustituir(txt, v) {
  return txt.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (m, n) => (v[n] ?? ''));
}

function varsEn(txt) {
  return [...txt.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g)].map((m) => m[1]);
}

const RX_SEP = /^[\s─━═·•\-–—_~=*]{3,}$/;

/** Renderiza un texto con la sintaxis de plantillas. */
export function renderTexto(txt, v) {
  // 1) segmentos opcionales: vacío -> \u0000, con dato -> \u0001 + contenido
  const t = String(txt).replace(/\[\[([\s\S]*?)\]\]/g, (m, inner) => (varsEn(inner).some((n) => vacia(v, n)) ? '\u0000' : '\u0001' + inner));
  // 2) líneas con variables vacías o con todos sus segmentos opcionales vacíos
  const lineas = [];
  for (const l of t.split('\n')) {
    const vs = varsEn(l);
    if (vs.some((n) => vacia(v, n))) continue;
    if (l.includes('\u0000') && !l.includes('\u0001')) continue;
    let s = sustituir(l.replace(/[\u0000\u0001]/g, ''), v);
    if (l.trim()) {
      s = s.replace(/^\s*[·—–|]\s+/, '').replace(/([:(])\s*[·—–|]\s+/g, '$1 ').replace(/\s+[·—–|]\s*$/, '');
      if (!/[\p{L}\p{N}]/u.test(s) && !RX_SEP.test(s.trim())) continue;
    }
    lineas.push(s);
  }
  return lineas.join('\n');
}

function limpiar(texto) {
  const ls = texto.split('\n').map((l) => l.replace(/[ \t]+$/g, ''));
  // quitar separadores al inicio, al final o consecutivos
  const out = [];
  for (const l of ls) {
    if (RX_SEP.test(l.trim())) {
      const prev = [...out].reverse().find((x) => x.trim());
      if (!prev || RX_SEP.test(prev.trim())) continue;
    }
    out.push(l);
  }
  while (out.length && (!out[out.length - 1].trim() || RX_SEP.test(out[out.length - 1].trim()))) out.pop();
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Genera el mensaje final. */
export function generarMensaje(plantilla, vars, opc = {}) {
  const sepBloques = plantilla.espaciado === 'compacto' ? '\n' : '\n\n';
  const partes = [];
  for (const b of plantilla.bloques || []) {
    if (b.visible === false) continue;
    let txt = b.texto;
    if (opc.quitarEmojis) txt = quitarEmojis(txt);
    const r = renderTexto(txt, vars).trim();
    if (r) partes.push(r);
  }
  return limpiar(partes.join(sepBloques));
}

// ---------- Plantillas predeterminadas ----------
const b = (id, nombre, texto) => ({ id, nombre, texto, visible: true });

// Subir este número cuando cambian las plantillas originales: se actualizan solas al abrir la app.
export const VERSION_PLANTILLAS = 2;

export const PLANTILLAS_BASE = [
  {
    id: 'p01-ejecutivo', nombre: 'Estilo 01 — Ejecutivo compacto', base: true,
    descripcion: 'Encabezado destacado, información directa y pocos espacios.',
    encabezado: { texto: 'RESERVA', estilo: 'negrita-sans', mostrarNumero: true, mostrarEstado: true },
    separador: 'fino', espaciado: 'normal', saludo: '', despedida: '',
    bloques: [
      b('enc', 'Encabezado', '{{encabezado}}'),
      b('est', 'Establecimiento', '{{establecimiento}}\n{{direccion_establecimiento}}[[ — {{localidad}}]]'),
      b('pas', 'Pasajeros', '{{pasajeros}}\n[[{{resumen_pasajeros}}]]'),
      b('fec', 'Estadía', 'Ingreso: {{ingreso}}[[ — {{hora_ingreso}}]]\nEgreso: {{egreso}}[[ — {{hora_egreso}}]]\n[[Estadía: {{noches}}]][[ · {{modalidad}}]]\nAlojamiento: [[{{alojamiento}}]][[ · Hab. {{habitacion}}]][[ · {{cantidad_cabanas}}]]'),
      b('imp', 'Importe', '[[Importe total: {{importe_total}}]]'),
      b('obs', 'Observaciones', '[[Obs.: {{observaciones}}]]'),
      b('con', 'Contacto', 'Contacto: {{telefono_establecimiento}}'),
    ],
  },
  {
    id: 'p02-institucional', nombre: 'Estilo 02 — Institucional premium', base: true,
    descripcion: 'Marca UATRE, separadores y bloques ordenados. Sobrio.',
    encabezado: { texto: 'RESERVA', estilo: 'negrita-serif', mostrarNumero: false, mostrarEstado: true },
    separador: 'fino', espaciado: 'normal', saludo: '', despedida: '',
    bloques: [
      b('enc', 'Encabezado', '🌾 *UATRE*\n{{encabezado}}\n{{separador}}'),
      b('est', 'Establecimiento', '[[{{emoji_establecimiento}} ]]*{{establecimiento}}* - 🌾 UATRE\n{{direccion_establecimiento}}[[ — {{localidad}}]]\n[[Tel.: {{telefono_establecimiento}}]]\n{{separador}}'),
      b('res', 'Reserva y titular', '[[🔖 Número de reserva: {{reserva}}]]\n[[Titular: {{titular}}]][[ — DNI {{dni}}]]\n[[Acompañantes:\n{{acompanantes}}]]\n[[Pasajeros: {{resumen_pasajeros}}]]\n[[Condición: {{modalidad}}]]\n[[Estado: {{estado_reserva}}]]\n{{separador}}'),
      b('alo', 'Alojamiento y fechas', '🏡 Alojamiento[[: {{alojamiento}}]][[ · Hab. {{habitacion}}]][[ · {{cantidad_cabanas}}]]\nIngreso (check-in): {{ingreso}}[[ — {{hora_ingreso}}]]\nEgreso (check-out): {{egreso}}[[ — {{hora_egreso}}]]\n[[Estadía: {{noches}}]]'),
      b('imp', 'Importe', '{{separador}}\n[[Tarifa diaria: {{tarifa_diaria}}]]\n[[*Importe total: {{importe_total}}*]]'),
      b('obs', 'Observaciones', '{{separador}}\n[[Observaciones: {{observaciones}}]]'),
    ],
  },
  {
    id: 'p03-boutique', nombre: 'Estilo 03 — Hotel boutique', base: true,
    descripcion: 'Encabezado serif, cursivas y fechas destacadas.',
    encabezado: { texto: 'Reserva', estilo: 'negrita-cursiva', mostrarNumero: true, mostrarEstado: true },
    separador: 'puntos', espaciado: 'normal', saludo: '', despedida: '_Será un placer recibirle._',
    bloques: [
      b('enc', 'Encabezado', '{{encabezado}}\n_{{establecimiento}}_\n[[_{{direccion_establecimiento}}, {{localidad}}_]]'),
      b('sep1', 'Separador', '{{separador}}'),
      b('pas', 'Huéspedes', '[[*Huésped*\n{{pasajeros}}]]\n[[_{{resumen_pasajeros}}_]]'),
      b('fec', 'Fechas', '*Llegada* · {{ingreso}}[[ · _{{hora_ingreso}}_]]\n*Partida* · {{egreso}}[[ · _{{hora_egreso}}_]]\n[[_{{noches}}_]][[ · _{{modalidad}}_]]\n[[_{{alojamiento}}_]][[ · _Hab. {{habitacion}}_]]'),
      b('imp', 'Importe', '[[_Importe total:_ {{importe_total}}]]'),
      b('obs', 'Observaciones', '[[_{{observaciones}}_]]'),
      b('sep2', 'Separador', '{{separador}}'),
      b('con', 'Contacto', '[[_Consultas: {{telefono_establecimiento}}_]]\n{{despedida}}'),
    ],
  },
  {
    id: 'p04-minimalista', nombre: 'Estilo 04 — Minimalista', base: true,
    descripcion: 'Texto convencional, sin emojis ni separadores.',
    encabezado: { texto: 'Reserva', estilo: 'normal', mostrarNumero: true, mostrarEstado: true },
    separador: 'ninguno', espaciado: 'compacto', saludo: '', despedida: '',
    bloques: [
      b('enc', 'Encabezado', '{{encabezado}}'),
      b('est', 'Establecimiento', '{{establecimiento}}'),
      b('pas', 'Pasajeros', '{{pasajeros}}'),
      b('fec', 'Estadía', 'Ingreso: {{ingreso}}[[ {{hora_ingreso}}]]\nEgreso: {{egreso}}[[ {{hora_egreso}}]]\n[[{{noches}}]][[ · {{modalidad}}]]'),
      b('imp', 'Importe', '[[Total: {{importe_total}}]]'),
      b('con', 'Contacto', '[[Tel.: {{telefono_establecimiento}}]]'),
    ],
  },
  {
    id: 'p05-visual', nombre: 'Estilo 05 — WhatsApp visual', base: true,
    descripcion: 'Íconos por bloque y lectura rápida.',
    encabezado: { texto: 'RESERVA', estilo: 'negrita-wa', mostrarNumero: true, mostrarEstado: true },
    separador: 'ninguno', espaciado: 'normal', saludo: '', despedida: '',
    bloques: [
      b('enc', 'Encabezado', '✅ {{encabezado}}'),
      b('est', 'Establecimiento', '🏨 *{{establecimiento}}*\n📍 {{direccion_establecimiento}}[[ — {{localidad}}]]'),
      b('pas', 'Pasajeros', '[[👤 *Pasajeros*\n{{pasajeros}}]]\n[[👥 {{resumen_pasajeros}}]]'),
      b('fec', 'Estadía', '📅 Ingreso: {{ingreso}}[[ — {{hora_ingreso}}]]\n📅 Egreso: {{egreso}}[[ — {{hora_egreso}}]]\n[[🌙 {{noches}}]]\n[[🏷️ {{modalidad}}]]\n🛏️ [[{{alojamiento}}]][[ · Hab. {{habitacion}}]][[ · {{cantidad_cabanas}}]]'),
      b('imp', 'Importe', '[[💲 Total: *{{importe_total}}*]]'),
      b('obs', 'Observaciones', '[[📝 {{observaciones}}]]'),
      b('con', 'Contacto', '[[📞 {{telefono_establecimiento}}]]'),
    ],
  },
  {
    id: 'p06-atencion', nombre: 'Estilo 06 — Atención al pasajero', base: true,
    descripcion: 'Saludo personalizado, lenguaje cordial y despedida.',
    encabezado: { texto: 'RESERVA', estilo: 'negrita-wa', mostrarNumero: true, mostrarEstado: true },
    separador: 'ninguno', espaciado: 'normal', saludo: '¡Hola[[ {{titular}}]]! ¿Cómo estás?', despedida: '¡Te esperamos! 😊',
    bloques: [
      b('sal', 'Saludo', '{{saludo}}'),
      b('con', 'Confirmación', '{{frase_estado}}[[ en *{{establecimiento}}*]].\n[[Número de reserva: *{{reserva}}*]]'),
      b('det', 'Detalle', '• Ingreso: {{ingreso}}[[ — horario de ingreso: {{hora_ingreso}}]]\n• Egreso: {{egreso}}[[ — hasta las {{hora_egreso}}]]\n• [[Estadía: {{noches}}]]\n• [[Pasajeros: {{pasajeros_linea}}]]\n• [[Modalidad: {{modalidad}}]]\n• [[Importe total: {{importe_total}}]]'),
      b('dir', 'Dirección', '[[📍 {{direccion_establecimiento}}, {{localidad}}]]\n[[{{condiciones}}]]'),
      b('tel', 'Contacto', '[[Ante cualquier consulta podés comunicarte al {{telefono_establecimiento}}.]]'),
      b('des', 'Despedida', '{{despedida}}'),
    ],
  },
];
