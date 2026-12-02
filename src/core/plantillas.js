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
  rombo: '───────── ◇ ─────────',
  puntos: '· · · · · · · · · ·',
  ninguno: '',
};

export const VARIABLES = {
  Reserva: ['linea_reserva', 'marca_confirmada', 'reserva', 'titulo_reserva', 'estado_reserva', 'frase_estado', 'observaciones', 'encabezado'],
  Establecimiento: ['establecimiento_titulo', 'direccion_corta', 'establecimiento', 'emoji_establecimiento', 'direccion_establecimiento', 'referencia', 'localidad', 'provincia', 'telefono_establecimiento', 'ubicacion_maps', 'condiciones'],
  Pasajeros: ['pasajeros_barra', 'titular', 'titular_linea', 'nombre', 'apellido', 'dni', 'pasajeros', 'pasajeros_lista', 'pasajeros_linea', 'acompanantes', 'acompanantes_lista', 'acompanantes_bloque', 'resumen_pasajeros', 'cantidad_pasajeros', 'cantidad_adultos', 'cantidad_menores'],
  Estadía: ['ingreso_corto', 'egreso_corto', 'hora_ingreso_corta', 'hora_egreso_corta', 'ingreso', 'egreso', 'dia_ingreso', 'dia_egreso', 'hora_ingreso', 'hora_egreso', 'noches', 'alojamiento', 'detalle_alojamiento', 'habitacion', 'cantidad_cabanas'],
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

function lineaPasajero(p, mostrarDni, mixta = false) {
  let s = p.nombre;
  if (p.edad != null && p.edad < 18) s += p.edad === 0 ? ' (menos de 1 año)' : ` (${p.edad} año${p.edad === 1 ? '' : 's'})`;
  if (mostrarDni && p.dni) s += `, DNI ${formatearDni(p.dni)}`;
  if (mixta && p.categoria) s += ` (${etiquetaCategoria(p.categoria)})`;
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
  const nums = String(r.numero || '').split(/\s*[\/,·]\s*|\s+y\s+/).map((x) => x.replace(/^#/, '').trim()).filter(Boolean);
  v.reserva = nums.join(' · ');
  v.titulo_reserva = nums.length > 1 ? 'Números de reserva' : 'Número de reserva';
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
  v.titular_linea = titular ? lineaPasajero(titular, o.mostrarDni, r.categoria === 'mixta') : '';
  v.pasajeros = ordenados.map((p) => lineaPasajero(p, o.mostrarDni, r.categoria === 'mixta')).join('\n');
  v.pasajeros_linea = listaY(ordenados.map((p) => p.nombre));
  v.acompanantes = ordenados.slice(1).map((p) => lineaPasajero(p, o.mostrarDni, r.categoria === 'mixta')).join('\n');
  v.pasajeros_lista = ordenados.map((p) => '- ' + lineaPasajero(p, o.mostrarDni, r.categoria === 'mixta')).join('\n');
  const acomp = ordenados.slice(1).map((p) => lineaPasajero(p, o.mostrarDni, r.categoria === 'mixta'));
  v.acompanantes_bloque = acomp.length === 1 ? `Acompañante: ${acomp[0]}` : acomp.length ? `Acompañantes:\n${acomp.join('\n')}` : '';
  v.acompanantes_lista = ordenados.slice(1).map((p) => '- ' + lineaPasajero(p, o.mostrarDni, r.categoria === 'mixta')).join('\n');
  const total = pers.total;
  if (total > pasNombre.length || (pers.menores > 0 && total > 1)) {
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
  // El alojamiento solo se informa en establecimientos por unidad (bungalows del 22 de Agosto).
  const porUnidad = est?.tipoTarifa === 'cabana';
  const nU = r.cantidadCabanas;
  v.cantidad_cabanas = o.mostrarAlojamiento && porUnidad && nU ? `${nU} bungalow${nU > 1 ? 's' : ''}` : '';
  v.alojamiento = o.mostrarAlojamiento && porUnidad ? v.cantidad_cabanas || 'Bungalow' : '';
  v.habitacion = o.mostrarAlojamiento && porUnidad ? r.habitacion || '' : '';
  v.detalle_alojamiento = [v.alojamiento, v.habitacion && `N.º ${v.habitacion}`].filter(Boolean).join(' · ');
  v.categoria = r.categoria && r.categoria !== 'mixta' ? etiquetaCategoria(r.categoria) : '';
  // Variables de los estilos v1.2 (nombre destacado, versalitas, fechas cortas)
  v.establecimiento_titulo = est?.nombre ? estilizar(est.nombre.toUpperCase(), 'negrita-sans') : '';
  const estadoTxt = r.estado === 'pendiente' ? ' pendiente' : r.estado === 'cancelada' ? ' cancelada' : '';
  const plural = nums.length > 1;
  const listaNums = nums.length > 1 ? nums.slice(0, -1).join(', ') + ' y ' + nums[nums.length - 1] : nums[0] || '';
  v.linea_reserva = estilizar(`reserva${plural ? 's' : ''}${estadoTxt}${plural && estadoTxt ? 's' : ''}`, 'versalitas') + (listaNums ? ` N° ${listaNums}` : '');
  v.marca_confirmada = r.estado === 'pendiente' || r.estado === 'cancelada' ? '' : '✓';
  const fechaCorta = (iso) => { const f = formatoDDMMAAAA(iso); return f ? `${diaSemana(iso)} ${f.slice(0, 5)}` : ''; };
  v.ingreso_corto = fechaCorta(r.ingreso);
  v.egreso_corto = fechaCorta(r.egreso);
  v.hora_ingreso_corta = r.ingreso ? (r.horaIngreso ? rangoHora(r.horaIngreso, null, 'hh_hs') : rangoHora(est?.ingresoDesde, est?.ingresoHasta, 'hh_hs')) : '';
  v.hora_egreso_corta = r.egreso ? rangoHora(r.horaEgreso || est?.egreso, null, 'hh_hs') : '';
  v.direccion_corta = [est?.direccion, est?.localidad].filter(Boolean).join(' - ').replace(/N\.\s?º/g, 'N°');
  v.pasajeros_barra = ordenados.map((p) => {
    let x = p.nombre;
    if (p.edad != null && p.edad < 18) x += p.edad === 0 ? ' (menos de 1 año)' : ` (${p.edad} año${p.edad === 1 ? '' : 's'})`;
    if (o.mostrarDni && p.dni) x += ` | DNI ${formatearDni(p.dni)}`;
    if (r.categoria === 'mixta' && p.categoria) x += ` | ${etiquetaCategoria(p.categoria)}`;
    return x;
  }).join('\n');
  v.modalidad = r.categoria === 'cortesia' ? 'Cortesía, sin cargo' : v.categoria;
  const importeOk = calc && (calc.estado === 'ok' || calc.estado === 'manual');
  v.tarifa_diaria = o.mostrarImportes && importeOk && calc.diario != null && calc.estado !== 'manual' ? formatearMoneda(calc.diario) : '';
  v.importe_total = o.mostrarImportes && importeOk && calc.importe != null ? formatearMoneda(calc.importe) : '';
  v.bonificacion = o.mostrarImportes && importeOk ? calc.detalle.filter((d) => /bonif/.test(d.texto)).map((d) => d.texto).join('\n') : '';
  // Formato
  const pl = plantilla || {};
  v.separador = SEPARADORES[pl.separador ?? 'fino'] ?? '';
  const enc = pl.encabezado || { texto: 'RESERVA', estilo: 'normal' };
  let encTxt = enc.texto || 'RESERVA';
  if (nums.length > 1) encTxt = encTxt.replace(/reserva$/i, (x) => x + (x === x.toUpperCase() ? 'S' : 's')).replace(/^su\b/i, (x) => (x === 'SU' ? 'SUS' : x + 's'));
  const mayus = encTxt === encTxt.toUpperCase();
  const fmtEst = (x) => (mayus ? x.toUpperCase() : x.toLowerCase());
  if (enc.mostrarEstado !== false && r.estado && r.estado !== 'confirmada') encTxt += ' ' + fmtEst(ESTADOS[r.estado]);
  else if (enc.mostrarEstado !== false && r.estado === 'confirmada' && !/CONFIRMAD/i.test(encTxt)) encTxt += ' ' + fmtEst('Confirmada');
  if (enc.mostrarEstado !== false && nums.length > 1) encTxt = encTxt.replace(/ (confirmada|pendiente|cancelada)$/i, (m) => m + (mayus ? 'S' : 's'));
  if (enc.mostrarNumero !== false && nums.length) encTxt += ' ' + nums.map((n) => `#${n}`).join(' · ');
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

const RX_SEP = /^[\s─━═·•\-–—_~=*◇◆]{3,}$/;

/** Renderiza un texto con la sintaxis de plantillas. */
export function renderTexto(txt, v) {
  // 1) segmentos opcionales: vacío -> \u0000, con dato -> \u0001 + contenido
  const t = String(txt).replace(/\[\[([\s\S]*?)\]\]/g, (m, inner) => (varsEn(inner).some((n) => vacia(v, n)) ? '\u0000' : '\u0001' + inner));
  // 2) líneas con variables vacías o con todos sus segmentos opcionales vacíos
  const lineas = [];
  for (const l of t.split('\n')) {
    const vs = varsEn(l);
    if (vs.some((n) => vacia(v, n))) continue;
    if (l.includes('\u0000') && !l.includes('\u0001')) {
      // Todos los segmentos vacíos: se quita si lo que queda es solo un rótulo ("Alojamiento:") o no tiene texto
      const literal = sustituir(l.replace(/\u0000/g, ''), v).trim();
      if (!/[\p{L}\p{N}]/u.test(literal) || /:\s*[*_~]*\s*$/.test(literal)) continue;
    }
    let s = sustituir(l.replace(/[\u0000\u0001]/g, ''), v);
    if (l.trim()) {
      s = s.replace(/^\s*[·—–|,]\s+/, '').replace(/([:(])\s*[·—–|]\s+/g, '$1 ').replace(/\s+[·—–|]\s*$/, '');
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
  // sin líneas en blanco pegadas a un separador
  const comp = [];
  for (let i = 0; i < out.length; i++) {
    const l = out[i];
    if (!l.trim() && (RX_SEP.test((out[i + 1] || '').trim()) || RX_SEP.test((comp[comp.length - 1] || '').trim()))) continue;
    comp.push(l);
  }
  out.length = 0;
  out.push(...comp);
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
    if (r) {
      if (b.espacioAntes && partes.length) partes.push('');
      partes.push(r);
    }
  }
  return limpiar(partes.join(sepBloques));
}

// ---------- Plantillas predeterminadas ----------
const b = (id, nombre, texto) => ({ id, nombre, texto, visible: true });

// Subir este número cuando cambian las plantillas originales: se actualizan solas al abrir la app.
export const VERSION_PLANTILLAS = 14;

// Tres estilos definidos por el usuario (v1.2). Todos con el mismo orden:
// establecimiento · reserva · dirección · pasajeros · estadía · contacto.
const ESTADIA = (p) => [
  `${p}𝗜𝗻𝗴𝗿𝗲𝘀𝗼: {{ingreso_corto}}[[ · {{hora_ingreso_corta}}]]`,
  `${p}𝗘𝗴𝗿𝗲𝘀𝗼: {{egreso_corto}}[[ · {{hora_egreso_corta}}]]`,
  `[[${p}𝗘𝘀𝘁𝗮𝗱í𝗮: {{noches}}]]`,
  `[[${p}𝗔𝗹𝗼𝗷𝗮𝗺𝗶𝗲𝗻𝘁𝗼: {{detalle_alojamiento}}]]`,
  `[[${p}𝗠𝗼𝗱𝗮𝗹𝗶𝗱𝗮𝗱: {{categoria}}]]`,
  `[[${p}𝗜𝗺𝗽𝗼𝗿𝘁𝗲: {{importe_total}}]]`,
  `[[${p}𝗢𝗯𝘀.: {{observaciones}}]]`,
].join('\n');

const CABECERA = (marca) => `{{establecimiento_titulo}}\n${marca}{{linea_reserva}}\n{{direccion_corta}}\n{{separador}}`;

export const PLANTILLAS_BASE = [
  {
    id: 'p01-rombos', nombre: 'Estilo 1 · Rombos', base: true,
    descripcion: 'Separadores con rombo y viñetas ▪.',
    encabezado: { texto: 'RESERVA', estilo: 'normal', mostrarNumero: true, mostrarEstado: true },
    separador: 'rombo', espaciado: 'compacto', saludo: '', despedida: '',
    bloques: [
      b('enc', 'Establecimiento y reserva', CABECERA('')),
      b('pas', 'Pasajeros', '{{pasajeros_barra}}'),
      b('fec', 'Estadía', ESTADIA('▪ ') + '\n{{separador}}'),
      b('con', 'Contacto', '[[☎ Contacto: {{telefono_establecimiento}}]]'),
    ],
  },
  {
    id: 'p02-simple', nombre: 'Estilo 2 · Simple', base: true,
    descripcion: 'Limpio, sin viñetas ni emojis.',
    encabezado: { texto: 'RESERVA', estilo: 'normal', mostrarNumero: true, mostrarEstado: true },
    separador: 'fino', espaciado: 'compacto', saludo: '', despedida: '',
    bloques: [
      b('enc', 'Establecimiento y reserva', CABECERA('')),
      b('pas', 'Pasajeros', '{{pasajeros_barra}}'),
      { ...b('fec', 'Estadía', ESTADIA('') + '\n{{separador}}'), espacioAntes: true },
      b('con', 'Contacto', '[[Contacto: {{telefono_establecimiento}}]]'),
    ],
  },
  {
    id: 'p03-flechas', nombre: 'Estilo 3 · Flechas', base: true,
    descripcion: 'Marca ✓ de reserva y flechas ↳.',
    encabezado: { texto: 'RESERVA', estilo: 'normal', mostrarNumero: true, mostrarEstado: true },
    separador: 'fino', espaciado: 'compacto', saludo: '', despedida: '',
    bloques: [
      b('enc', 'Establecimiento y reserva', CABECERA('[[{{marca_confirmada}} ]]')),
      b('pas', 'Pasajeros', '{{pasajeros_barra}}'),
      b('fec', 'Estadía', ESTADIA('↳ ') + '\n{{separador}}'),
      b('con', 'Contacto', '[[☎ {{telefono_establecimiento}}]]'),
    ],
  },
];
