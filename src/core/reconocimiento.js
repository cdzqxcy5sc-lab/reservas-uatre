// Motor local de reconocimiento de reservas.
// Híbrido: expresiones regulares + diccionarios + reglas de contexto + niveles de confianza.
// No usa servicios externos. No inventa datos: lo que no reconoce queda en "noInterpretado".
import { normLen, norm, aNumero, enmascarar, capitalizarNombre, uid } from './texto.js';
import { fechaValida, aISO, inferirAnio, compararISO } from './fechas.js';

// ---------- Diccionarios ----------
export const MESES = {
  enero: 1, ene: 1, febrero: 2, feb: 2, marzo: 3, abril: 4, abr: 4, mayo: 5, junio: 6, jun: 6,
  julio: 7, jul: 7, agosto: 8, ago: 8, septiembre: 9, setiembre: 9, sept: 9, sep: 9, set: 9,
  octubre: 10, oct: 10, noviembre: 11, nov: 11, diciembre: 12, dic: 12,
};
const MESES_RX = Object.keys(MESES).sort((a, b) => b.length - a.length).join('|');
const NUMS_RX = '\\d{1,2}|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez';

const RX_ING = /\b(entrada|ingreso|ingresa|ingresan|ingresar|llegada|llega|llegan|entra|entran|check\s*-?\s*in|checkin|arribo|desde)\b/g;
const RX_EGR = /\b(salida|egreso|egresa|egresan|sale|salen|partida|se\s+van?|check\s*-?\s*out|checkout|hasta|retiro)\b/g;
const RX_NAC = /\b(nacimiento|nac\.?|f\.?\s*nac|nacid[oa]|naci[oó]?)\b/g;

const CAT_RX = [
  ['cortesia', /\b(cortesia|sin\s+cargo|s\/c|gratuit[oa])\b/],
  ['cgt', /\bcgt\b/],
  ['particular', /\b(particular(es)?|partic\.?)\b/],
  ['uatre', /\b(uatre|afiliad[oa]s?)\b/],
];

const STOP = new Set(('dni d.n.i documento doc entra entran entrada ingreso ingresa ingresan ingresar llega llegan llegada ' +
  'sale salen salida egreso egresa egresan partida check checkin checkout in out arribo retiro hotel complejo camping cabana cabanas bungalow bungalows ' +
  'del al desde hasta el la los las de y e con para por x adulto adultos mayor mayores menor menores nino ninos nina ninas ' +
  'chico chicos chica chicas bebe bebes hijo hijos hija hijas ano anos anios meses mes noche noches reserva reservas res nr nro numero ' +
  'n hab habs habitacion habitaciones edad tel telefono cel celular whatsapp wsp wpp cortesia sin cargo uatre cgt particular particulares ' +
  'partic afiliado afiliada afiliados afiliadas total tarifa persona personas pasajero pasajeros pax huesped huespedes matrimonial ' +
  'doble triple cuadruple individual single pendiente confirmada confirmado confirmar cancelada cancelado anulada anulado baja titular ' +
  'mascota mascotas perro perra gato gata fecha nacimiento nac nacido nacida hs horas hora dias dia pesos ars se va van a estadia obs ' +
  'observaciones modalidad categoria un una uno dos tres cuatro cinco seis siete ocho nueve diez acompanante acompanantes esposa esposo ' +
  'marido mujer senor senora sr sra familia grupo tambien mas u s/c gratuito gratuita cada c/u p/p p/n diario diaria importe precio ' +
  'monto valor contacto movil desde hasta lunes martes miercoles jueves viernes sabado domingo hoy manana ' +
  'numeros nombre nombres apellido apellidos datos documentos dnis ocupantes integrantes fechas lista listado detalle detalles ' +
  'titulares pasajera pasajeras acompanantes info informacion consulta solicitud alojamiento alojamientos unidad unidades tipo').split(/\s+/));
const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'da', 'di', 'van', 'von']);
const RX_MENOR = /\b(menor(es)?|nin[oa]s?|bebes?|hij[oa]s?|chic[oa]s?|nene|nena)\b/;

// ---------- Utilidades internas ----------
function escaparRx(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function aliasRegex(alias) {
  const a = norm(alias).replace(/\s+/g, ' ');
  const variantes = new Set([a, a.replace(/ de /g, ' ')]);
  const pats = [...variantes].map((v) => escaparRx(v).replace(/ /g, '\\s+(?:de\\s+)?'));
  return new RegExp(`(?<![\\p{L}\\d])(?:${pats.join('|')})(?![\\p{L}\\d])`, 'gu');
}

function ultimoRol(texto) {
  // Devuelve el rol de la última palabra clave encontrada en el texto previo a una fecha.
  let mejor = { pos: -1, rol: null };
  for (const [rx, rol] of [[RX_ING, 'ingreso'], [RX_EGR, 'egreso'], [RX_NAC, 'nacimiento']]) {
    rx.lastIndex = 0;
    let m;
    while ((m = rx.exec(texto))) if (m.index > mejor.pos) mejor = { pos: m.index, rol };
  }
  return mejor.rol;
}

function anio(y) {
  if (y == null || y === '') return null;
  const n = parseInt(y, 10);
  if (String(y).length === 2) return 2000 + n;
  return n;
}

function contarDigitos(s) {
  return (s.match(/\d/g) || []).length;
}

// ---------- Índice de establecimientos ----------
export function indiceEstablecimientos(establecimientos) {
  const items = [];
  for (const e of establecimientos) {
    const lista = new Set([e.nombre, ...(e.alias || [])].filter(Boolean));
    for (const al of lista) {
      const n = norm(al);
      if (!n) continue;
      const debil = ['cabanas', 'cabana', 'bungalows', 'bungalow', 'mb'].includes(n);
      const tipoFecha = /^\d{1,2} (de )?[a-z]+$/.test(n) && Object.keys(MESES).includes(n.split(' ').pop());
      items.push({ id: e.id, alias: al, rx: aliasRegex(al), largo: n.length, debil, tipoFecha });
    }
  }
  items.sort((a, b) => b.largo - a.largo);
  return items;
}

function buscarEstablecimientos(w, o, indice) {
  const hallados = [];
  let ww = w;
  for (const it of indice) {
    it.rx.lastIndex = 0;
    let m;
    while ((m = it.rx.exec(ww))) {
      const ini = m.index;
      const fin = ini + m[0].length;
      const antes = ww.slice(0, ini);
      const despues = ww.slice(fin);
      let confianza = it.debil ? 'media' : 'alta';
      if (it.tipoFecha) {
        // "22 de agosto" / "8 de octubre": puede ser fecha.
        if (/(entrada|ingreso|llegada|llega|entra|salida|egreso|sale|del|al|el|desde|hasta|\d)\s*$/.test(antes) || /^\s*(de\s+|del\s+)?\d{2,4}\b/.test(despues) || /^\s*(al|a)\s+\d/.test(despues)) continue;
        if (!/(hotel|complejo|camping)\s*$/.test(antes)) confianza = 'media';
      }
      if (/^(cabanas?|bungalows?)$/.test(norm(m[0])) && /(\d|un|una|uno|dos|tres|cuatro|cinco)\s*$/.test(antes)) continue;
      if (norm(m[0]) === 'mb' && o.slice(ini, fin) !== 'MB') continue;
      hallados.push({ id: it.id, ini, fin, texto: o.slice(ini, fin), confianza });
      ww = enmascarar(ww, ini, fin);
    }
  }
  return { hallados, w: ww };
}

export function lineaTieneNumeroReserva(linea) {
  const w = normLen(linea);
  return RX_RES().test(w);
}

function RX_RES() {
  return /(?:\breservas?\b|\bres\b\.?|\bnr\b|\bnro\b\.?|\bnumero\b|\bn\.?\s?[°º]\.?|#)\s*(?:de\s+reserva\s*)?(?:n\.?\s?[°º]\.?|nro\.?|numero|#|:|-)?\s*(\d{1,6}(?![\d.])(?:\s*(?:,|\/|·|&|\+|\by\b|\be\b)\s*#?\s*\d{2,6}(?![\d.])(?!\s*(?:adult|mayor|menor|nin|chic|beb|hij|pasaj|person|pax|huesp|caban|hab|noche|ano|anio|dia|mes|hs|h\b)))*)/g;
}

// ---------- Análisis de una línea ----------
function analizarLinea(o, indice) {
  let w = normLen(o);
  const out = {
    original: o, establecimientos: [], fechas: [], montos: [], horas: [], numeros: [], dnis: [], edades: [],
    edadMeses: false, conteos: [], categorias: [], estado: null, alojamiento: null, habitacion: null,
    titular: false, menor: false, mascota: false, observacion: null, nombres: [], sueltos: [], telefonoDescartado: false,
  };

  // Observaciones explícitas
  const mo = w.match(/^\s*(obs(?:ervacion(?:es)?)?|nota|notas|aclaracion(?:es)?|importante)\s*[:.\-]\s*/);
  if (mo) {
    out.observacion = o.slice(mo[0].length).trim();
    return out;
  }

  // 1) Teléfonos: se descartan (nunca reemplazan el teléfono del establecimiento)
  const rxTel = [
    /\b(?:tel(?:efono)?|cel(?:ular)?|whats?app|wsp|wpp|movil|contacto)\b\.?\s*:?\s*\+?[\d(][\d\s\-().]{5,}\d/g,
    /\+\s?\d[\d\s\-()]{8,}\d/g,
    /\(?\b0\d{2,4}\)?[\s-]?(?:15[\s-]?)?\d{3,4}[\s-]?\d{3,4}\b/g,
    /\b\d{3,4}[\s-]\d{6,7}\b/g,
    /\b\d{10,13}\b/g,
  ];
  rxTel.forEach((rx, i) => {
    w = w.replace(rx, (m) => {
      if (i >= 2 && contarDigitos(m) < 10) return m;
      out.telefonoDescartado = true;
      return ' '.repeat(m.length);
    });
  });

  // 2) Establecimientos
  const est = buscarEstablecimientos(w, o, indice);
  out.establecimientos = est.hallados;
  w = est.w;

  // 3) Montos
  const rxMonto = /\$\s*(\d{1,3}(?:[.\s]\d{3})+|\d+)(?:,\d{1,2})?|\b(\d{1,3}(?:\.\d{3})+|\d{4,})\s*(?:pesos|ars)\b/g;
  w = w.replace(rxMonto, (m, a, b, idx) => {
    const monto = parseInt(String(a ?? b).replace(/\D/g, ''), 10);
    const ctx = w.slice(Math.max(0, idx - 25), idx + m.length + 25);
    let tipo = 'sin_tipo';
    if (/total/.test(ctx)) tipo = 'total';
    else if (/(por|x)\s*(persona|pax|pasajero)|c\/u|p\/p|cada\s+uno/.test(ctx)) tipo = 'persona';
    else if (/noche|diari|por\s*dia|x\s*dia|p\/n|tarifa/.test(ctx)) tipo = 'diaria';
    out.montos.push({ monto, tipo });
    return ' '.repeat(m.length);
  });

  // 4) Fechas
  const fechas = [];
  const agregar = (ini, fin, d, m, y, rol) => {
    fechas.push({ ini, fin, d, m, y: anio(y), rol });
    w = enmascarar(w, ini, fin);
  };
  const rxRangoTxt = new RegExp(`\\b(?:del?\\s+)?(\\d{1,2})\\s*(?:al|a|-|y|hasta(?:\\s+el)?)\\s*(?:el\\s+)?(\\d{1,2})\\s+(?:de\\s+)?(${MESES_RX})\\b(?:\\s*(?:de|del)?\\s*(\\d{4}|\\d{2}(?![\\d/])))?`, 'g');
  for (const m of [...w.matchAll(rxRangoTxt)]) {
    const mes = MESES[m[3]];
    agregar(m.index, m.index + m[0].length, +m[1], mes, m[4], 'ingreso');
    fechas[fechas.length - 1].rangoFin = { d: +m[2], m: mes, y: anio(m[4]) };
  }
  const rxRangoNum = /(?<![\d/.\-])\b(?:del?\s+)?(\d{1,2})\s*(?:al|a|-)\s*(\d{1,2})[/.\-](\d{1,2})(?:[/.\-](\d{4}|\d{2}))?(?![\d/])/g;
  for (const m of [...w.matchAll(rxRangoNum)]) {
    const mes = +m[3];
    if (mes < 1 || mes > 12) continue;
    agregar(m.index, m.index + m[0].length, +m[1], mes, m[4], 'ingreso');
    fechas[fechas.length - 1].rangoFin = { d: +m[2], m: mes, y: anio(m[4]) };
  }
  for (const m of [...w.matchAll(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g)]) {
    agregar(m.index, m.index + m[0].length, +m[3], +m[2], m[1], null);
  }
  for (const m of [...w.matchAll(/(?<![\d./-])(\d{1,2})[/.\-](\d{1,2})(?:[/.\-](\d{4}|\d{2}))?(?![\d]|[/.\-]\d)/g)]) {
    const d = +m[1];
    const mes = +m[2];
    if (d < 1 || d > 31 || mes < 1 || mes > 12) continue;
    agregar(m.index, m.index + m[0].length, d, mes, m[3], null);
  }
  const rxTxt = new RegExp(`\\b(\\d{1,2})\\s+(?:de\\s+)?(${MESES_RX})\\b(?:\\s*(?:de|del)?\\s*(\\d{4}))?`, 'g');
  for (const m of [...w.matchAll(rxTxt)]) {
    agregar(m.index, m.index + m[0].length, +m[1], MESES[m[2]], m[3], null);
  }
  fechas.sort((a, b) => a.ini - b.ini);
  let desde = 0;
  for (const f of fechas) {
    if (!f.rol) f.rol = ultimoRol(normLen(o).slice(desde, f.ini));
    desde = f.fin;
  }
  out.fechas = fechas;

  // 5) Horas
  w = w.replace(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(?:hs|h|horas|hrs)\b\.?|\b(\d{1,2}):(\d{2})\b/g, (m, h1, m1, h2, m2, idx) => {
    const h = +(h1 ?? h2);
    const mi = +(m1 ?? m2 ?? 0);
    if (h > 23 || mi > 59) return m;
    out.horas.push({ hora: `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`, rol: ultimoRol(normLen(o).slice(0, idx)) });
    return ' '.repeat(m.length);
  });

  // 6) Número de reserva
  w = w.replace(RX_RES(), (m, lista) => {
    out.numeros.push(...lista.split(/[^\d]+/).filter(Boolean));
    return ' '.repeat(m.length);
  });

  // 6b) Rótulos con cantidad: "Pasajeras: 2", "Adultos: 3", "Noches: 4"
  w = w.replace(/\b(pasajer[oa]s?|personas?|huespedes|pax|adultos?|menores|ninos?|cabanas?|habitaciones|noches?)\s*[:=]\s*(\d{1,2})\b/g, (m, tipo, n) => {
    const cant = +n;
    if (/^noche/.test(tipo)) out.nochesDeclaradas = cant;
    else if (/^adult/.test(tipo)) out.conteos.push({ tipo: 'adultos', cant });
    else if (/^(menor|nin)/.test(tipo)) out.conteos.push({ tipo: 'menores', cant });
    else if (/^caban/.test(tipo)) out.conteos.push({ tipo: 'cabanas', cant });
    else if (/^habit/.test(tipo)) out.conteos.push({ tipo: 'habitaciones', cant });
    else out.conteos.push({ tipo: 'total', cant });
    return ' '.repeat(m.length);
  });
  // "4 noches": se toma como dato a verificar contra las fechas
  w = w.replace(/\b(\d{1,2})\s+noches?\b/g, (m, n) => {
    out.nochesDeclaradas = +n;
    return ' '.repeat(m.length);
  });
  // Direcciones y localidad (la del establecimiento sale de su ficha): se ignoran sin aviso
  w = w.replace(/\b(calle|av(?:enida)?\.?|avda\.?|ruta|km|parque)\s+[\p{L}\d ]{0,30}?\d+[a-z]?(?:\s*(?:n\.?\s?[°º]?|nro\.?|numero|#|y|e)\s*\d+)?/gu, (m) => ' '.repeat(m.length));
  w = w.replace(/\b(necochea|quequen|buenos aires|bs\.?\s?as\.?|argentina)\b/g, (m) => ' '.repeat(m.length));

  // 7) Conteos (antes que DNI y edades)
  const rxCont = new RegExp(`\\b(${NUMS_RX})\\s+(adultos?|mayores|menor(?:es)?|ninos?|ninas?|chic[oa]s?|bebes?|hij[oa]s?|pasajeros?|personas?|pax|huespedes|cabanas?|bungalows?|habitacion(?:es)?|habs?)\\b\\.?`, 'g');
  w = w.replace(rxCont, (m, n, tipo) => {
    const cant = aNumero(n);
    let t = 'total';
    if (/^(adulto|mayores)/.test(tipo)) t = 'adultos';
    else if (/^(menor|nin|chic|bebe|hij)/.test(tipo)) t = 'menores';
    else if (/^(caban|bungal)/.test(tipo)) t = 'cabanas';
    else if (/^hab/.test(tipo)) t = 'habitaciones';
    out.conteos.push({ tipo: t, cant });
    return ' '.repeat(m.length);
  });

  // Unidad en singular ("bungalow", "cabaña") sin cantidad = 1 unidad
  if (/\b(bungalow|cabana)\b(?!s)/.test(normLen(o)) && !out.conteos.some((c) => c.tipo === 'cabanas')) out.unidadSingular = true;

  // 8) Habitación / cabaña N.º
  w = w.replace(/\b(?:hab(?:itacion)?|habit|depto|dpto)\b\.?\s*(?:n\.?\s?[°º]\.?|nro\.?|#|:)?\s*(\d{1,4}[a-z]?)\b/g, (m, n) => {
    out.habitacion = n.toUpperCase();
    return ' '.repeat(m.length);
  });
  w = w.replace(/\b(?:cabanas?|bungalows?)\b\s*(?:n\.?\s?[°º]\.?|nro\.?|#|numero)\s*(\d{1,3})\b/g, (m, n) => {
    out.habitacion = n;
    return ' '.repeat(m.length);
  });

  // 9) DNI
  w = w.replace(/\b(?:d\.?\s?n\.?\s?i\.?|documento|doc\.?)\s*[:#nº°.\-]*\s*(\d[\d.\s]{4,12}\d)/g, (m, d) => {
    out.dnis.push(d.replace(/\D/g, ''));
    return ' '.repeat(m.length);
  });
  w = w.replace(/(?<![\d.])(\d{1,2}[.\s]\d{3}[.\s]\d{3}|\d{7,8})(?![\d.])/g, (m, d) => {
    out.dnis.push(d.replace(/\D/g, ''));
    return ' '.repeat(m.length);
  });

  // 10) Edades
  w = w.replace(/\b(\d{1,2}(?:\s*(?:,|y|e)\s*\d{1,2})*)\s*(?:anos?|anios?|a\.)(?![\p{L}])/gu, (m, lista) => {
    out.edades.push(...lista.split(/\s*(?:,|y|e)\s*/).map((x) => parseInt(x, 10)));
    return ' '.repeat(m.length);
  });
  w = w.replace(/\b(\d{1,2})\s*mes(?:es)?\b/g, (m) => {
    out.edades.push(0);
    out.edadMeses = true;
    return ' '.repeat(m.length);
  });
  w = w.replace(/\bedad\b\s*:?\s*(\d{1,3})\b/g, (m, n) => {
    out.edades.push(+n);
    return ' '.repeat(m.length);
  });

  // 11) Categorías, estado, alojamiento, marcas
  for (const [id, rx] of CAT_RX) {
    if (rx.test(w)) {
      if (id === 'uatre' && /\bcgt\b/.test(w) && !/\buatre\b/.test(w)) continue;
      out.categorias.push(id);
    }
  }
  if (/\b(cancelad[oa]|anulad[oa]|dada\s+de\s+baja)\b/.test(w)) out.estado = 'cancelada';
  else if (/\b(pendiente|a\s+confirmar|sin\s+confirmar|por\s+confirmar)\b/.test(w)) out.estado = 'pendiente';
  else if (/\bconfirmad[oa]\b/.test(w)) out.estado = 'confirmada';
  const ma = w.match(/\b(matrimonial|doble|triple|cuadruple|individual|single)\b/);
  if (ma) out.alojamiento = { matrimonial: 'Matrimonial', doble: 'Doble', triple: 'Triple', cuadruple: 'Cuádruple', individual: 'Individual', single: 'Individual' }[ma[1]];
  out.titular = /\btitular\b/.test(w);
  out.menor = RX_MENOR.test(w);
  out.mascota = /\b(mascotas?|perr[oa]s?|gat[oa]s?)\b/.test(w);

  // 12) Nombres y restos
  extraerNombres(o, w, out);
  return out;
}

function extraerNombres(o, w, out) {
  // Reconstruye el texto original dejando solo lo no enmascarado.
  let resto = '';
  for (let i = 0; i < o.length; i++) resto += w[i] === ' ' && o[i] !== ' ' ? '|' : o[i];
  const toks = [...resto.matchAll(/[\p{L}][\p{L}'’.\-]*|\d+|\S/gu)].map((m) => m[0]);
  const corridas = [];
  let cur = [];
  const cerrar = () => {
    while (cur.length && PARTICULAS.has(norm(cur[cur.length - 1]))) cur.pop();
    while (cur.length && PARTICULAS.has(norm(cur[0]))) cur.shift();
    if (cur.length) corridas.push(cur);
    cur = [];
  };
  for (const t of toks) {
    const n = norm(t).replace(/[.]+$/, '');
    const esLetra = /^\p{L}/u.test(t);
    if (esLetra && PARTICULAS.has(n) && cur.length) {
      cur.push(t);
      continue;
    }
    if (esLetra && !STOP.has(n) && (n.length >= 2 || /^\p{L}\.$/u.test(t))) {
      cur.push(t.replace(/[.,]+$/, (x) => (/^\p{L}\.$/u.test(t) ? x : '')));
      continue;
    }
    cerrar();
    if (/^\d+$/.test(t)) out.sueltos.push(t);
    else if (esLetra && !STOP.has(n) && n.length >= 1) out.sueltos.push(t);
  }
  cerrar();
  // Una sola palabra seguida de ':' es un rótulo ("Pasajeros:", "Datos:"), no un nombre
  if (corridas.length === 1 && corridas[0].length === 1 && /^\s*[\p{L}]+\s*:\s*$/u.test(o)) {
    out.sueltos.push(corridas[0][0]);
    return;
  }
  const tieneContexto = out.dnis.length || out.edades.length || out.titular || out.menor;
  const soloUnaCorrida = corridas.length === 1 && !out.sueltos.length;
  for (const c of corridas) {
    const txt = c.join(' ');
    if (c.length >= 2 || tieneContexto || (soloUnaCorrida && /^\p{Lu}/u.test(c[0]) && !out.fechas.length && !out.conteos.length && !out.categorias.length)) {
      out.nombres.push(capitalizarNombre(txt));
    } else {
      out.sueltos.push(txt);
    }
  }
}

// ---------- Segmentación en reservas ----------
function segmentar(lineas, indice) {
  const parrafos = [];
  let p = [];
  for (const l of lineas) {
    if (!l.trim()) {
      if (p.length) parrafos.push(p);
      p = [];
    } else p.push(l);
  }
  if (p.length) parrafos.push(p);

  const tieneEstFuerte = (l) => buscarEstablecimientos(normLen(l), l, indice).hallados.some((h) => h.confianza === 'alta');
  const segs = [];
  let cur = null;
  const nuevo = (interno = false) => {
    cur = { lineas: [], res: false, est: false, divisionInterna: interno };
    segs.push(cur);
  };
  for (const par of parrafos) {
    const pRes = par.some(lineaTieneNumeroReserva);
    const pEst = par.some(tieneEstFuerte);
    if (!cur || (pRes && cur.res) || (pEst && cur.est)) nuevo();
    for (const l of par) {
      const lRes = lineaTieneNumeroReserva(l);
      if (lRes && cur.res) {
        cur.divisionInterna = true;
        nuevo(true);
      }
      cur.lineas.push(l);
      cur.res ||= lRes;
      cur.est ||= tieneEstFuerte(l);
    }
  }
  return segs;
}

// ---------- Reserva vacía ----------
export function reservaVacia() {
  return {
    numero: null, numeroConfianza: null, estado: null,
    establecimientoId: null, establecimientoConfianza: null,
    categoria: null, categoriasDetectadas: [],
    pasajeros: [], grupos: [],
    adultosDeclarados: null, menoresDeclarados: null, totalDeclarado: null,
    ingreso: null, egreso: null, ingresoAnioInferido: false, egresoAnioInferido: false,
    horaIngreso: null, horaEgreso: null,
    alojamiento: null, habitacion: null, cantidadCabanas: null, cantidadHabitaciones: null,
    tarifaInformada: null, importeManual: null,
    mascotas: false, observaciones: '', noInterpretado: [], avisos: [],
  };
}

export function pasajeroVacio(datos = {}) {
  return { id: uid(), nombre: null, dni: null, edad: null, fechaNac: null, categoria: null, titular: false, esMenor: null, ...datos };
}

// ---------- Interpretación de un segmento ----------
function interpretarSegmento(lineas, indice, hoy) {
  const r = reservaVacia();
  const av = (nivel, campo, msg) => r.avisos.push({ nivel, campo, msg });
  const fechasSueltas = [];
  const catsReserva = new Set();
  let ultimo = null;
  const ests = [];

  for (const o of lineas) {
    const L = analizarLinea(o, indice);
    if (L.observacion != null) {
      r.observaciones = [r.observaciones, L.observacion].filter(Boolean).join(' · ');
      continue;
    }
    ests.push(...L.establecimientos);
    if (L.telefonoDescartado) av('info', 'telefono', 'Se detectó un teléfono personal: no se usa en el mensaje ni se guarda.');

    if (L.numeros.length) {
      // Varios números en una misma línea = una estadía con varias reservas ("reservas 1960 y 1961")
      const lista = [...new Set(L.numeros)].join(' / ');
      if (r.numero && r.numero !== lista) av('contradiccion', 'numero', `Hay más de un número de reserva (${r.numero} y ${lista}).`);
      else { r.numero = lista; r.numeroConfianza = 'alta'; }
    }
    if (L.nochesDeclaradas) r.nochesDeclaradas = L.nochesDeclaradas;
    if (L.unidadSingular) r._unidadSingular = true;
    if (L.estado) r.estado = L.estado;
    if (L.alojamiento) r.alojamiento = L.alojamiento;
    if (L.habitacion) r.habitacion = L.habitacion;
    if (L.mascota) r.mascotas = true;
    for (const m of L.montos) {
      if (m.tipo === 'total') r.importeManual = m.monto;
      else r.tarifaInformada = { tipo: m.tipo === 'sin_tipo' ? 'diaria' : m.tipo, monto: m.monto };
      if (m.tipo === 'sin_tipo') av('ambiguo', 'importe', `Monto $${m.monto.toLocaleString('es-AR')} sin aclaración: se tomó como tarifa diaria. Verificalo.`);
    }

    // Fechas y horas
    for (const f of L.fechas) {
      if (f.rol === 'nacimiento') {
        const iso = f.y && fechaValida(f.y, f.m, f.d) ? aISO(f.y, f.m, f.d) : null;
        if (iso) L._nac = iso;
        else av('ambiguo', 'fechaNac', 'Fecha de nacimiento incompleta o inválida: no se usó.');
        continue;
      }
      fechasSueltas.push(f);
    }
    for (const h of L.horas) {
      if (h.rol === 'egreso') r.horaEgreso = h.hora;
      else if (h.rol === 'ingreso') r.horaIngreso = h.hora;
      else r.noInterpretado.push(h.hora + ' hs');
    }

    // Conteos
    for (const c of L.conteos) {
      if (c.tipo === 'adultos') {
        r.adultosDeclarados = (r.adultosDeclarados || 0) + c.cant;
        r.grupos.push({ cant: c.cant, categoria: L.categorias.length === 1 ? L.categorias[0] : null });
      } else if (c.tipo === 'menores') {
        r.menoresDeclarados = (r.menoresDeclarados || 0) + c.cant;
        if (!L.nombres.length) {
          for (let i = 0; i < c.cant; i++) {
            const edad = L.edades[i] ?? null;
            r.pasajeros.push(pasajeroVacio({ edad, esMenor: true, categoria: L.categorias.length === 1 ? L.categorias[0] : null }));
          }
          L._edadesUsadas = true;
        }
      } else if (c.tipo === 'total') r.totalDeclarado = (r.totalDeclarado || 0) + c.cant;
      else if (c.tipo === 'cabanas') r.cantidadCabanas = c.cant;
      else if (c.tipo === 'habitaciones') r.cantidadHabitaciones = c.cant;
    }

    // Personas
    const catLinea = L.categorias.length === 1 ? L.categorias[0] : null;
    if (L.nombres.length) {
      L.nombres.forEach((nombre, i) => {
        const p = pasajeroVacio({
          nombre,
          dni: L.dnis[i] ?? null,
          edad: L.edades[i] ?? null,
          categoria: catLinea,
          titular: L.titular && i === 0,
          esMenor: L.menor ? true : null,
          fechaNac: i === 0 ? L._nac ?? null : null,
        });
        r.pasajeros.push(p);
        ultimo = p;
      });
      if (L.dnis.length > L.nombres.length) av('ambiguo', 'dni', `Línea con más documentos que nombres: "${o.trim()}".`);
      if (L.categorias.length > 1) av('ambiguo', 'categoria', `Línea con varias categorías: "${o.trim()}".`);
    } else {
      if (L.menor && !L.conteos.some((c) => c.tipo === 'menores')) {
        const edades = L.edades.length ? L.edades : [null];
        for (const edad of edades) r.pasajeros.push((ultimo = pasajeroVacio({ edad, esMenor: true, categoria: catLinea })));
        L._edadesUsadas = true;
      }
      for (const d of L.dnis) {
        const p = [...r.pasajeros].reverse().find((x) => !x.dni && x.nombre) || (ultimo && !ultimo.dni ? ultimo : null);
        if (p) p.dni = d;
        else r.pasajeros.push((ultimo = pasajeroVacio({ dni: d })));
      }
      if (!L._edadesUsadas) {
        for (const e of L.edades) {
          const p = ultimo && ultimo.edad == null ? ultimo : null;
          if (p) p.edad = e;
          else r.pasajeros.push((ultimo = pasajeroVacio({ edad: e, esMenor: e < 18 ? true : null })));
        }
      }
      if (L._nac && ultimo && !ultimo.fechaNac) ultimo.fechaNac = L._nac;
      const hayPersonaEnLinea = L.conteos.length || L.menor || L.dnis.length || L.edades.length;
      if (!hayPersonaEnLinea || L.conteos.some((c) => c.tipo === 'total' || c.tipo === 'cabanas')) L.categorias.forEach((c) => catsReserva.add(c));
      else if (L.conteos.some((c) => c.tipo === 'adultos')) L.categorias.forEach((c) => catsReserva.add(c));
      else if (catLinea && ultimo) ultimo.categoria = catLinea;
    }

    // Número suelto en una línea propia: posible número de reserva
    if (L.sueltos.length === 1 && /^\d{1,6}$/.test(L.sueltos[0]) && !L.nombres.length && !L.fechas.length && !L.conteos.length && !L.establecimientos.length && !r.numero) {
      r.numero = L.sueltos[0];
      r.numeroConfianza = 'media';
      av('ambiguo', 'numero', `"${L.sueltos[0]}" se interpretó como número de reserva. Verificalo.`);
    } else {
      r.noInterpretado.push(...L.sueltos);
    }
  }

  if (!r.cantidadCabanas && r._unidadSingular) r.cantidadCabanas = 1;
  delete r._unidadSingular;

  // Establecimiento
  const distintos = [...new Set(ests.map((e) => e.id))];
  if (distintos.length) {
    const fuerte = ests.find((e) => e.confianza === 'alta') || ests[0];
    r.establecimientoId = fuerte.id;
    r.establecimientoConfianza = fuerte.confianza;
    if (distintos.length > 1) av('contradiccion', 'establecimiento', 'Se mencionan establecimientos distintos. Elegí el correcto.');
    else if (fuerte.confianza !== 'alta') av('ambiguo', 'establecimiento', `"${fuerte.texto}" es una coincidencia posible. Confirmá el establecimiento.`);
  }

  // Fechas de estadía
  let ing = null;
  let egr = null;
  const extras = [];
  for (const f of fechasSueltas) {
    if (f.rangoFin) {
      if (ing || egr) extras.push(f);
      ing = { d: f.d, m: f.m, y: f.y ?? f.rangoFin.y };
      egr = { ...f.rangoFin, y: f.rangoFin.y ?? f.y };
      if (f.rangoFin.y && f.rangoFin.m < f.m && !f.y) ing.y = f.rangoFin.y - 1;
      continue;
    }
    const v = { d: f.d, m: f.m, y: f.y };
    if (f.rol === 'egreso') { if (egr) extras.push(f); else egr = v; }
    else if (f.rol === 'ingreso') { if (ing) extras.push(f); else ing = v; }
    else if (!ing) ing = v;
    else if (!egr) egr = v;
    else extras.push(f);
  }
  if (extras.length) av('contradiccion', 'fechas', 'Hay más fechas de las esperadas. Revisá ingreso y egreso.');
  // Años faltantes
  if (ing && !ing.y && egr?.y) { ing.y = egr.y; if (ing.m > egr.m || (ing.m === egr.m && ing.d > egr.d)) ing.y -= 1; r.ingresoAnioInferido = true; }
  if (ing && !ing.y) { ing.y = inferirAnio(ing.d, ing.m, hoy); r.ingresoAnioInferido = true; }
  if (egr && !egr.y && ing) { egr.y = ing.y; if (egr.m < ing.m || (egr.m === ing.m && egr.d < ing.d)) egr.y += 1; r.egresoAnioInferido = true; }
  if (egr && !egr.y) { egr.y = inferirAnio(egr.d, egr.m, hoy); r.egresoAnioInferido = true; }
  if (ing) {
    if (fechaValida(ing.y, ing.m, ing.d)) r.ingreso = aISO(ing.y, ing.m, ing.d);
    else av('contradiccion', 'ingreso', `La fecha de ingreso ${ing.d}/${ing.m}/${ing.y} no existe.`);
  }
  if (egr) {
    if (fechaValida(egr.y, egr.m, egr.d)) r.egreso = aISO(egr.y, egr.m, egr.d);
    else av('contradiccion', 'egreso', `La fecha de egreso ${egr.d}/${egr.m}/${egr.y} no existe.`);
  }
  if (r.ingresoAnioInferido && r.ingreso) av('ambiguo', 'ingreso', 'El año de ingreso no estaba indicado: se sugirió uno. Confirmalo.');
  if (r.egresoAnioInferido && r.egreso && !r.ingresoAnioInferido) av('info', 'egreso', 'El año de egreso se dedujo a partir del ingreso.');
  else if (r.egresoAnioInferido && r.egreso) av('ambiguo', 'egreso', 'El año de egreso no estaba indicado: se sugirió uno. Confirmalo.');

  if (r.nochesDeclaradas && r.ingreso && r.egreso) {
    const n = Math.round((Date.UTC(...r.egreso.split('-').map((x, i) => (i === 1 ? x - 1 : +x))) - Date.UTC(...r.ingreso.split('-').map((x, i) => (i === 1 ? x - 1 : +x)))) / 86400000);
    if (n !== r.nochesDeclaradas) av('contradiccion', 'egreso', `El texto dice ${r.nochesDeclaradas} noches pero las fechas dan ${n}.`);
  }
  // Categoría de la reserva
  const todas = new Set([...catsReserva, ...r.grupos.map((g) => g.categoria).filter(Boolean), ...r.pasajeros.map((p) => p.categoria).filter(Boolean)]);
  r.categoriasDetectadas = [...todas];
  if (todas.size === 1) r.categoria = [...todas][0];
  else if (todas.size > 1) {
    r.categoria = 'mixta';
    av('ambiguo', 'categoria', 'Categorías mixtas: asigná la categoría de cada pasajero y confirmá el importe.');
  }
  if (catsReserva.size === 1) {
    const c = [...catsReserva][0];
    r.pasajeros.forEach((p) => { if (!p.categoria) p.categoria = c; });
    r.grupos.forEach((g) => { if (!g.categoria) g.categoria = c; });
  }

  // Titular
  if (!r.pasajeros.some((p) => p.titular)) {
    const t = r.pasajeros.find((p) => p.nombre);
    if (t) t.titular = true;
  }
  // Edad desde fecha de nacimiento
  for (const p of r.pasajeros) {
    if (p.edad == null && p.fechaNac && r.ingreso) p.edad = edadEn(p.fechaNac, r.ingreso);
    if (p.edad != null && p.esMenor == null) p.esMenor = p.edad < 18;
  }
  r.noInterpretado = r.noInterpretado.filter((x) => x && x.trim());
  if (r.noInterpretado.length) av('info', 'texto', `Texto no interpretado: ${r.noInterpretado.join(', ')}`);
  return r;
}

export function edadEn(fechaNac, fechaRef) {
  const [y1, m1, d1] = fechaNac.split('-').map(Number);
  const [y2, m2, d2] = fechaRef.split('-').map(Number);
  let e = y2 - y1;
  if (m2 < m1 || (m2 === m1 && d2 < d1)) e -= 1;
  return e;
}

/**
 * Interpreta texto libre. Devuelve una o más reservas.
 * @param {string} texto
 * @param {{establecimientos: any[]}} cfg
 * @param {{hoy?: Date, establecimientoForzado?: string|null}} [opc]
 */
export function interpretar(texto, cfg, opc = {}) {
  const hoy = opc.hoy || new Date();
  const indice = indiceEstablecimientos(cfg.establecimientos);
  const lineas = String(texto || '').replace(/\r/g, '').split('\n');
  const segs = segmentar(lineas, indice).filter((s) => s.lineas.some((l) => l.trim()));
  const reservas = segs.map((s) => {
    const r = interpretarSegmento(s.lineas, indice, hoy);
    if (s.divisionInterna && segs.length > 1) r.avisos.push({ nivel: 'ambiguo', campo: 'pasajeros', msg: 'Varias reservas en un mismo bloque: verificá a qué reserva corresponde cada pasajero.' });
    return r;
  });
  if (!reservas.length) reservas.push(reservaVacia());
  // Establecimiento común
  const conEst = [...new Set(reservas.map((r) => r.establecimientoId).filter(Boolean))];
  if (reservas.length > 1 && conEst.length === 1) {
    for (const r of reservas) if (!r.establecimientoId) {
      r.establecimientoId = conEst[0];
      r.establecimientoConfianza = 'media';
      r.avisos.push({ nivel: 'ambiguo', campo: 'establecimiento', msg: 'Establecimiento tomado de otra reserva del mismo texto. Confirmalo.' });
    }
  }
  if (opc.establecimientoForzado) {
    for (const r of reservas) {
      if (r.establecimientoId && r.establecimientoId !== opc.establecimientoForzado) r.avisos.push({ nivel: 'contradiccion', campo: 'establecimiento', msg: 'El texto menciona otro establecimiento distinto del seleccionado manualmente.' });
      r.establecimientoId = opc.establecimientoForzado;
      r.establecimientoConfianza = 'manual';
    }
  }
  return { reservas };
}

export { compararISO };
