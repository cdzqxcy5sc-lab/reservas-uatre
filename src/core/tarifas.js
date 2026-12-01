// Motor tarifario. Independiente del reconocimiento y de los mensajes.
import { noches as calcNoches } from './fechas.js';
import { etiquetaCategoria } from './categorias.js';
import { formatearMoneda } from './texto.js';

export function porcentajeBonificacion(tarifario, categoria, edad) {
  if (categoria === 'cortesia') return 100;
  if (edad == null) return 0;
  const reglas = [...(tarifario.bonificaciones?.[categoria] || [])].sort((a, b) => a.edadMax - b.edadMax);
  const r = reglas.find((x) => edad <= x.edadMax);
  return r ? r.pct : 0;
}

export function tarifaIndividualHotel(tarifario, categoria, edad) {
  const base = tarifario.hotel?.[categoria];
  if (base == null) return null;
  const pct = porcentajeBonificacion(tarifario, categoria, edad);
  return Math.round((base * (100 - pct)) / 100);
}

/** Construye la lista de personas a considerar a partir de pasajeros con nombre, menores y cantidades declaradas. */
export function personasDeReserva(r) {
  const personas = r.pasajeros.map((p) => ({
    nombre: p.nombre, edad: p.edad, categoria: p.categoria,
    adulto: p.edad != null ? p.edad >= 18 : p.esMenor === true ? false : null,
    anonimo: !p.nombre,
  }));
  // Completar adultos declarados ("2 adultos UATRE")
  const huecos = [];
  for (const g of r.grupos || []) for (let i = 0; i < g.cant; i++) huecos.push(g.categoria);
  for (const p of personas) {
    if (!huecos.length) break;
    if (p.adulto === false) continue;
    const cat = huecos.shift();
    p.adulto = true;
    if (!p.categoria) p.categoria = cat;
  }
  for (const cat of huecos) personas.push({ nombre: null, edad: null, categoria: cat, adulto: true, anonimo: true });
  // Completar total declarado ("4 pasajeros")
  if (r.totalDeclarado && r.totalDeclarado > personas.length) {
    const faltan = r.totalDeclarado - personas.length;
    for (let i = 0; i < faltan; i++) personas.push({ nombre: null, edad: null, categoria: null, adulto: null, anonimo: true });
  }
  const adultos = personas.filter((p) => p.adulto === true).length;
  const menores = personas.filter((p) => p.adulto === false).length;
  return { personas, total: personas.length, adultos, menores, edadesDesconocidas: personas.filter((p) => p.adulto == null).length };
}

/**
 * Calcula el importe de una reserva.
 * estado: 'ok' | 'provisorio' | 'incompleto' | 'cortesia' | 'manual'
 */
export function calcular(r, est, tarifario) {
  const res = {
    tipo: est?.tipoTarifa || null, estado: 'incompleto', importe: null, diario: null,
    noches: calcNoches(r.ingreso, r.egreso), detalle: [], faltantes: [], avisos: [],
    personas: 0, adultos: 0, menores: 0, tarifarioId: tarifario?.id ?? null,
  };
  if (res.noches != null && res.noches <= 0) res.noches = null;
  const pers = personasDeReserva(r);
  res.personas = pers.total;
  res.adultos = pers.adultos;
  res.menores = pers.menores;

  if (r.categoria === 'cortesia' && !r.importeManual) {
    res.estado = 'cortesia';
    res.importe = 0;
    res.diario = 0;
    return res;
  }
  if (r.importeManual != null && r.importeManual !== '') {
    res.estado = 'manual';
    res.importe = Number(r.importeManual);
    if (res.noches) res.diario = Math.round(res.importe / res.noches);
    res.detalle.push({ texto: 'Importe ingresado manualmente', monto: res.importe });
    return res;
  }
  if (!est) res.faltantes.push('establecimiento');
  if (res.noches == null) res.faltantes.push('fechas de ingreso y egreso');

  let provisorio = false;
  let diario = null;

  if (r.tarifaInformada?.monto) {
    const t = r.tarifaInformada;
    if (t.tipo === 'persona') {
      if (!pers.total) res.faltantes.push('cantidad de pasajeros');
      else diario = t.monto * pers.total;
      res.detalle.push({ texto: `Tarifa informada ${formatearMoneda(t.monto)} × ${pers.total || '?'} pasajeros`, monto: diario });
    } else {
      diario = t.monto;
      res.detalle.push({ texto: `Tarifa diaria informada ${formatearMoneda(t.monto)}`, monto: diario });
    }
    res.avisos.push('Se usó una tarifa indicada en el texto, no la del tarifario.');
  } else if (est?.tipoTarifa === 'cabana') {
    const cat = r.categoria;
    if (!cat) res.faltantes.push('categoría');
    else if (cat === 'mixta') res.faltantes.push('categoría única (los bungalows se cobran por unidad)');
    let cab = r.cantidadCabanas;
    if (!cab) {
      cab = 1;
      provisorio = true;
      res.avisos.push('Cantidad de bungalows no indicada: se consideró 1.');
    }
    const tarifa = cat && cat !== 'mixta' ? tarifario.cabana?.[cat] : null;
    if (cat && cat !== 'mixta' && tarifa == null) res.faltantes.push(`tarifa de bungalow para ${etiquetaCategoria(cat)}`);
    if (tarifa != null) {
      diario = cab * tarifa;
      res.detalle.push({ texto: `${cab} bungalow${cab > 1 ? 's' : ''} × ${formatearMoneda(tarifa)} (${etiquetaCategoria(cat)})`, monto: diario });
    }
    const cap = est.capacidadUnidad;
    if (cap && pers.total > cab * cap) res.avisos.push(`Capacidad superada: ${pers.total} personas para ${cab} bungalow${cab > 1 ? 's' : ''} (máx. ${cap} por bungalow).`);
  } else if (est) {
    if (!pers.total) res.faltantes.push('pasajeros');
    const grupos = new Map();
    let ok = pers.total > 0;
    for (const p of pers.personas) {
      const cat = p.categoria || (r.categoria && r.categoria !== 'mixta' ? r.categoria : null);
      if (!cat) {
        ok = false;
        continue;
      }
      let edad = p.edad;
      if (edad == null && p.adulto !== true) provisorio = true;
      if (edad == null) edad = 99;
      const unit = tarifaIndividualHotel(tarifario, cat, edad);
      if (unit == null) {
        ok = false;
        continue;
      }
      const pct = porcentajeBonificacion(tarifario, cat, edad);
      const etiqueta = p.edad != null && p.edad < 18 ? `menor de ${p.edad} año${p.edad === 1 ? '' : 's'}` : p.edad == null && p.adulto !== true ? 'edad no informada' : 'adulto';
      const clave = `${cat}|${etiqueta}|${unit}`;
      const g = grupos.get(clave) || { cat, etiqueta, unit, pct, cant: 0 };
      g.cant++;
      grupos.set(clave, g);
    }
    if (!ok && pers.total) res.faltantes.push('categoría de uno o más pasajeros');
    if (ok) {
      diario = 0;
      for (const g of grupos.values()) {
        diario += g.unit * g.cant;
        res.detalle.push({ texto: `${g.cant} × ${etiquetaCategoria(g.cat)} ${g.etiqueta}${g.pct ? ` (bonif. ${g.pct}%)` : ''} ${formatearMoneda(g.unit)}`, monto: g.unit * g.cant });
      }
    }
    if (provisorio) res.avisos.push('Hay pasajeros sin edad informada: se aplicó tarifa completa. Confirmá el importe.');
    if (r.categoria === 'mixta') {
      provisorio = true;
      res.avisos.push('Categorías mixtas: revisá la categoría de cada pasajero y confirmá el importe.');
    }
  }

  res.diario = diario;
  if (diario != null && res.noches != null && !res.faltantes.length) {
    res.importe = diario * res.noches;
    res.estado = provisorio && r.importeConfirmado !== res.importe ? 'provisorio' : 'ok';
  } else {
    res.estado = 'incompleto';
  }
  return res;
}
