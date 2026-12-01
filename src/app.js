// Interfaz de Reservas UATRE. Vanilla JS, sin dependencias.
import { configBase, migrarConfig, CATEGORIAS, etiquetaCategoria, establecimientoVacio, ESTABLECIMIENTOS_BASE } from './core/config.js';
import { procesarTexto, evaluar, mensaje as generarMsj, establecimientoDe, mensajeAgrupado, fusionarReservas } from './core/motor.js';
import { pasajeroVacio } from './core/reconocimiento.js';
import { PLANTILLAS_BASE, VARIABLES, construirVariables, generarMensaje } from './core/plantillas.js';
import { calcular } from './core/tarifas.js';
import { ESTILOS_ENCABEZADO } from './core/unicode.js';
import { formatoDDMMAAAA } from './core/fechas.js';
import { formatearMoneda, formatearDni, uid, clonar } from './core/texto.js';
import { crearRespaldo, leerRespaldo, combinarReservas, posiblesDuplicados, exportarCSV, filtrarHistorial } from './core/respaldo.js';
import * as db from './almacenamiento.js';

export const VERSION_APP = '1.1.4';

// ---------- Estado ----------
const S = {
  cfg: null,
  regs: [],
  tab: 'nueva',
  sesion: nuevaSesion(),
  opc: null,
  filtros: { texto: '', establecimiento: '', categoria: '', desde: '', hasta: '' },
  actualizacion: null,
  persistente: null,
};

function nuevaSesion() {
  return { texto: '', items: [], sel: 0, agrupado: false, estForzado: '', agrupadoManual: null };
}

// ---------- Utilidades DOM ----------
const $ = (s, r = document) => r.querySelector(s);
const PROPS = new Set(['value', 'checked', 'disabled', 'selected', 'hidden', 'readOnly', 'min', 'max', 'step', 'rows', 'type']);
function h(tag, props, ...hijos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (PROPS.has(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of hijos.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}
const opcion = (value, texto, sel) => h('option', { value, selected: value === sel }, texto);

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('visible'), 2200);
}

// Diálogos propios (los nativos confirm/alert no funcionan en todos los contextos)
function dialogo(msg, botones) {
  return new Promise((resolve) => {
    const previo = document.activeElement;
    const fondo = h('div', { class: 'hoja-fondo centrado', role: 'alertdialog', 'aria-modal': 'true' });
    const cerrar = (v) => { fondo.remove(); previo?.focus?.(); resolve(v); };
    const bs = botones.map((b) => h('button', { class: b.clase || '', onclick: () => cerrar(b.v) }, b.t));
    fondo.append(h('div', { class: 'dialogo' }, h('p', {}, msg), h('div', { class: 'fila', style: 'justify-content:flex-end;margin-top:16px' }, bs)));
    fondo.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrar(botones[0].v); });
    document.body.append(fondo);
    bs[bs.length - 1].focus();
  });
}
const confirmar = (msg) => dialogo(msg, [{ t: 'Cancelar', v: false }, { t: 'Aceptar', v: true, clase: 'primario' }]);
const avisar = (msg) => dialogo(msg, [{ t: 'Entendido', v: true, clase: 'primario' }]);

function debounce(fn, ms) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

const ahora = () => new Date().toISOString();
const plantillaPorId = (id) => S.cfg.plantillas.find((p) => p.id === id) || S.cfg.plantillas.find((p) => p.id === S.cfg.plantillaPredeterminada) || S.cfg.plantillas[0];
const estPorId = (id) => S.cfg.establecimientos.find((e) => e.id === id) || null;

// ---------- Portapapeles y compartir ----------
async function copiar(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    toast('Mensaje copiado');
    return true;
  } catch {
    const ta = h('textarea', { value: texto, readOnly: true, style: 'position:fixed;top:-1000px;opacity:0' });
    document.body.append(ta);
    ta.select();
    ta.setSelectionRange(0, texto.length);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    toast(ok ? 'Mensaje copiado' : 'No se pudo copiar: seleccioná el texto y copialo manualmente');
    return ok;
  }
}

async function compartir(texto) {
  if (navigator.share) {
    try {
      await navigator.share({ text: texto });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  const ok = await copiar(texto);
  if (ok) toast('Compartir no disponible: el mensaje se copió para pegarlo en WhatsApp');
}

async function descargar(nombre, contenido, tipo) {
  // Dentro de Claude (página publicada) se usa la capacidad de descargas del entorno.
  if (typeof globalThis.claude?.use === 'function') {
    const dl = await globalThis.claude.use('downloads').catch(() => null);
    if (dl) {
      try {
        await dl.save({ filename: nombre, data: contenido });
        toast('Archivo guardado');
      } catch (e) {
        if (e?.code !== 'declined') await avisar('No se pudo guardar el archivo en esta vista. Abrí la app en Safari o en la computadora para exportar.');
      }
      return;
    }
  }
  const blob = new Blob([contenido], { type: tipo });
  const tactil = matchMedia('(pointer: coarse)').matches;
  if (tactil && typeof File !== 'undefined') {
    const file = new File([blob], nombre, { type: tipo });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: nombre });
        return;
      } catch (e) {
        if (e.name === 'AbortError') return;
      }
    }
  }
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: nombre });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// ---------- Configuración ----------
async function guardarConfig() {
  await db.guardarKV('config', S.cfg);
}

function aplicarApariencia() {
  const root = document.documentElement;
  root.dataset.tema = S.cfg.apariencia.tema;
  root.classList.toggle('oscuro-sistema', matchMedia('(prefers-color-scheme: dark)').matches);
  root.style.setProperty('--escala', String((S.cfg.apariencia.tamano || 100) / 100));
}

// ---------- Registros ----------
function generado(item) {
  return generarMsj(item.datos, S.cfg, plantillaPorId(item.plantillaId), S.opc, item.tarifario);
}
function textoItem(item) {
  return item.mensajeManual ?? generado(item);
}

function evaluarItem(item) {
  const ev = evaluar(item.datos, S.cfg, item.tarifario);
  const dup = posiblesDuplicados({ id: item.id, datos: item.datos }, S.regs);
  for (const d of dup) {
    ev.avisos.unshift({ nivel: 'ambiguo', campo: 'numero', msg: `Posible duplicado de una reserva guardada${d.datos.numero ? ` (#${d.datos.numero})` : ''} del ${new Date(d.creada).toLocaleDateString('es-AR')}. Se guarda por separado.` });
  }
  item.ev = ev;
  return ev;
}

async function guardarItem(item) {
  const ev = item.ev || evaluarItem(item);
  const existente = S.regs.find((r) => r.id === item.id);
  const reg = {
    id: item.id,
    datos: clonar(item.datos),
    creada: item.creada,
    modificada: ahora(),
    tarifarioUsado: item.tarifario,
    calculo: { estado: ev.calc.estado, importe: ev.calc.importe, diario: ev.calc.diario, noches: ev.calc.noches, detalle: ev.calc.detalle },
    plantillaId: item.plantillaId,
    mensaje: textoItem(item),
    mensajeEditado: item.mensajeManual != null,
    incompleta: ev.incompleta,
  };
  await db.guardarReserva(reg);
  if (existente) Object.assign(existente, reg);
  else S.regs.push(reg);
}
const guardarDiferido = debounce((item) => guardarItem(item).catch((e) => toast('Error al guardar: ' + e.message)), 500);

// ---------- Navegación ----------
function irA(tab) {
  S.tab = tab;
  document.querySelectorAll('#tabs .tab').forEach((b) => b.classList.toggle('activo', b.dataset.tab === tab));
  render();
  window.scrollTo(0, 0);
}

function render() {
  const app = $('#app');
  app.replaceChildren();
  if (S.actualizacion) {
    app.append(h('div', { class: 'banner' }, 'Hay una actualización disponible.', h('button', { class: 'chico', onclick: aplicarActualizacion }, 'Actualizar')));
  }
  if (db.enMemoria()) app.append(h('div', { class: 'nota' }, 'Atención: el almacenamiento local no está disponible en este navegador (¿modo privado?). Los datos se perderán al cerrar.'));
  ({ nueva: vistaNueva, historial: vistaHistorial, plantillas: vistaPlantillas, ajustes: vistaAjustes })[S.tab](app);
}

// =====================================================================
// NUEVA RESERVA
// =====================================================================
function vistaNueva(app) {
  const ses = S.sesion;
  const selEst = h('select', { id: 'estForzado', 'aria-label': 'Establecimiento', onchange: (e) => {
    ses.estForzado = e.target.value;
    const it = ses.items[ses.sel];
    if (it && e.target.value) {
      it.datos.establecimientoId = e.target.value;
      it.datos.establecimientoConfianza = 'manual';
      cambio(it, true);
    }
  } },
  opcion('', 'Detectar automáticamente', ses.estForzado),
  S.cfg.establecimientos.map((e) => opcion(e.id, e.nombre, ses.estForzado)));

  const ta = h('textarea', {
    id: 'entrada', placeholder: 'Pegá, escribí o dictá los datos en cualquier orden.\nEj.: hotel 8 · 1960 · Ana Ejemplo 30123456 · entra 4/12/26 sale 8/12/26 · cortesía',
    value: ses.texto, autocapitalize: 'sentences', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Datos de la reserva',
    oninput: (e) => { ses.texto = e.target.value; },
  });

  app.append(
    h('div', { class: 'cabecera banda' },
      h('div', { class: 'marca' }, h('img', { src: 'icons/logo-uatre.png', alt: 'UATRE', class: 'logo', width: '48', height: '48' }),
        h('div', {}, h('h1', {}, 'Reservas UATRE'), h('div', { class: 'sub', id: 'estDetectado' }, 'Nueva reserva'))),
      h('div', { class: 'acciones' }, h('button', { class: 'icono', 'aria-label': 'Ajustes', onclick: () => irA('ajustes') }, '⚙︎'))),
    h('section', { class: 'tarjeta' },
      h('label', { class: 'campo' }, 'Establecimiento', selEst),
      h('div', { style: 'height:10px' }),
      ta,
      h('div', { class: 'botonera' },
        h('button', { onclick: pegar }, 'Pegar'),
        h('button', { onclick: dictar }, 'Dictar'),
        h('button', { onclick: limpiar }, 'Limpiar'),
        h('button', { class: 'primario', id: 'procesar', onclick: procesar }, 'Procesar'))),
    h('div', { id: 'resultado' }),
  );
  if (ses.items.length) renderResultado();
}

async function pegar() {
  const ta = $('#entrada');
  try {
    const t = await navigator.clipboard.readText();
    if (!t) return toast('El portapapeles está vacío');
    ta.value = ta.value ? ta.value.replace(/\s*$/, '\n') + t : t;
    S.sesion.texto = ta.value;
    toast('Texto pegado');
  } catch {
    ta.focus();
    toast('Mantené presionado el cuadro y elegí "Pegar"');
  }
}

function dictar() {
  // Se usa el dictado nativo del teclado de iPhone: no se envía audio desde la app.
  const ta = $('#entrada');
  ta.focus();
  toast('Tocá el micrófono del teclado para dictar');
}

function limpiar() {
  S.sesion.texto = '';
  $('#entrada').value = '';
  $('#entrada').focus();
}

async function procesar() {
  const ses = S.sesion;
  const texto = ses.texto;
  if (!texto.trim()) {
    toast('Pegá o escribí algún dato');
    return;
  }
  const nuevas = procesarTexto(texto, S.cfg, { establecimientoForzado: ses.estForzado || null });
  const viejos = ses.items;
  const items = nuevas.map((datos, i) => {
    const v = viejos[i];
    const reusar = v && (!v.datos.numero || !datos.numero || v.datos.numero === datos.numero);
    return {
      id: reusar ? v.id : uid(),
      creada: reusar ? v.creada : ahora(),
      tarifario: reusar ? v.tarifario : clonar(S.cfg.tarifario),
      plantillaId: v?.plantillaId || S.cfg.plantillaPredeterminada,
      datos,
      mensajeManual: null,
    };
  });
  for (const v of viejos) {
    if (!items.some((x) => x.id === v.id)) {
      await db.borrarReserva(v.id);
      S.regs = S.regs.filter((r) => r.id !== v.id);
    }
  }
  ses.items = items;
  ses.sel = 0;
  ses.agrupadoManual = null;
  ses.agrupado = items.length > 1 && !!fusionarReservas(items.map((x) => x.datos));
  for (const it of items) {
    evaluarItem(it);
    await guardarItem(it);
  }
  renderResultado();
  $('#entrada').blur();
  $('#resultado').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function nuevaReserva() {
  S.sesion = nuevaSesion();
  render();
  $('#entrada')?.focus();
}

function itemActual() {
  return S.sesion.items[S.sesion.sel];
}

let avisoManual = 0;
function cambio(item, rerenderDatos = false) {
  evaluarItem(item);
  if ((item.mensajeManual != null || S.sesion.agrupadoManual != null) && Date.now() - avisoManual > 8000) {
    avisoManual = Date.now();
    toast('El mensaje fue editado a mano: tocá "Descartar edición manual" para ver los cambios');
  }
  if (rerenderDatos) renderResultado();
  else actualizarDerivados();
  guardarDiferido(item);
}

function renderResultado() {
  const cont = $('#resultado');
  if (!cont) return;
  const ses = S.sesion;
  const item = itemActual();
  cont.replaceChildren();
  if (!item) return;
  if (!item.ev) evaluarItem(item);
  if (ses.items.length > 1) {
    cont.append(h('section', { class: 'tarjeta' },
      h('h2', {}, `${ses.items.length} reservas detectadas`),
      h('div', { class: 'chips', role: 'tablist' }, ses.items.map((it, i) => h('button', {
        class: 'chip' + (i === ses.sel ? ' activo' : ''), role: 'tab', 'aria-selected': String(i === ses.sel),
        onclick: () => { ses.sel = i; renderResultado(); },
      }, it.datos.numero ? `#${it.datos.numero}` : `Reserva ${i + 1}`, it.ev?.incompleta ? ' ·' : ''))),
      h('label', { class: 'check', style: 'margin-top:10px' }, h('input', { type: 'checkbox', checked: ses.agrupado, onchange: (e) => { ses.agrupado = e.target.checked; ses.agrupadoManual = null; for (const it of ses.items) it.plantillaId = itemActual().plantillaId; actualizarDerivados(); } }), 'Un solo mensaje con todas las reservas')));
  }
  cont.append(
    tarjetaPrevia(item),
    h('ul', { class: 'avisos', id: 'avisos' }),
    h('details', { class: 'tarjeta mas', id: 'mas', open: !!ses.masAbierto, ontoggle: (e) => { ses.masAbierto = e.currentTarget.open; } },
      h('summary', {}, 'Más datos y edición'),
      tarjetaDatos(item),
      h('section', { id: 'resumen' })));
  actualizarDerivados();
}

// ---- Datos reconocidos (editables) ----
function campo(etiqueta, nombre, control, clase = '') {
  return h('label', { class: 'campo ' + clase, 'data-campo': nombre }, etiqueta, control);
}

function tarjetaDatos(item) {
  const d = item.datos;
  const est = estPorId(d.establecimientoId);
  const set = (k, conv = (x) => x) => (e) => {
    const v = e.target.value;
    d[k] = v === '' ? null : conv(v);
    cambio(item);
  };
  const num = (x) => (x === '' ? null : Math.max(0, parseInt(x, 10) || 0));
  const esCab = est?.tipoTarifa === 'cabana';

  const grid = h('div', { class: 'grilla g3' },
    campo('N.º de reserva', 'numero', h('input', { value: d.numero ?? '', inputmode: 'numeric', autocomplete: 'off', oninput: set('numero', (x) => x.trim()) })),
    campo('Estado', 'estado', h('select', { onchange: set('estado') }, opcion('', '—', d.estado ?? ''), opcion('confirmada', 'Confirmada', d.estado), opcion('pendiente', 'Pendiente', d.estado), opcion('cancelada', 'Cancelada', d.estado))),
    campo('Establecimiento', 'establecimiento', h('select', { onchange: (e) => { d.establecimientoId = e.target.value || null; d.establecimientoConfianza = 'manual'; cambio(item, true); } },
      opcion('', 'Sin identificar', d.establecimientoId ?? ''), S.cfg.establecimientos.map((e) => opcion(e.id, e.nombre, d.establecimientoId))), 'ancho'),
    campo('Ingreso', 'ingreso', h('input', { type: 'date', value: d.ingreso ?? '', onchange: (e) => { d.ingreso = e.target.value || null; d.ingresoAnioInferido = false; d.avisos = d.avisos.filter((a) => a.campo !== 'ingreso'); cambio(item); } })),
    campo('Egreso', 'egreso', h('input', { type: 'date', value: d.egreso ?? '', onchange: (e) => { d.egreso = e.target.value || null; d.egresoAnioInferido = false; d.avisos = d.avisos.filter((a) => a.campo !== 'egreso' && a.campo !== 'fechas'); cambio(item); } })),
    campo('Categoría', 'categoria', h('select', { onchange: (e) => { d.categoria = e.target.value || null; d.avisos = d.avisos.filter((a) => a.campo !== 'categoria'); cambio(item, true); } },
      opcion('', 'Sin categoría', d.categoria ?? ''), CATEGORIAS.map((c) => opcion(c.id, c.etiqueta, d.categoria)), opcion('mixta', 'Mixta (por pasajero)', d.categoria))),
    campo('Hora ingreso', 'horaIngreso', h('input', { type: 'time', value: d.horaIngreso ?? '', placeholder: est?.ingresoDesde || '', onchange: set('horaIngreso') })),
    campo('Hora egreso', 'horaEgreso', h('input', { type: 'time', value: d.horaEgreso ?? '', placeholder: est?.egreso || '', onchange: set('horaEgreso') })),
    esCab
      ? campo('Cabañas', 'cabanas', h('input', { type: 'number', min: 1, inputmode: 'numeric', value: d.cantidadCabanas ?? '', oninput: set('cantidadCabanas', num) }))
      : campo('Habitación', 'habitacion', h('input', { value: d.habitacion ?? '', oninput: set('habitacion') })),
    campo('Tipo de alojamiento', 'alojamiento', h('select', { onchange: set('alojamiento') }, opcion('', '—', d.alojamiento ?? ''), ['Individual', 'Matrimonial', 'Doble', 'Triple', 'Cuádruple'].map((t) => opcion(t, t, d.alojamiento)))),
    campo('Adultos declarados', 'adultos', h('input', { type: 'number', min: 0, inputmode: 'numeric', value: d.adultosDeclarados ?? '', oninput: (e) => {
      const n = num(e.target.value);
      d.adultosDeclarados = n;
      d.grupos = n ? [{ cant: n, categoria: d.grupos?.[0]?.categoria || (d.categoria !== 'mixta' ? d.categoria : null) }] : [];
      cambio(item);
    } })),
    campo('Total de pasajeros', 'total', h('input', { type: 'number', min: 0, inputmode: 'numeric', value: d.totalDeclarado ?? '', oninput: set('totalDeclarado', num) })),
    campo('Observaciones', 'observaciones', h('input', { value: d.observaciones ?? '', oninput: (e) => { d.observaciones = e.target.value; cambio(item); } }), 'ancho'),
  );

  return h('section', { id: 'datos', style: 'margin-top:12px' },
    grid,
    h('h3', {}, 'Pasajeros'),
    h('div', { id: 'pasajeros' }, listaPasajeros(item)));
}

function listaPasajeros(item) {
  const d = item.datos;
  const ses = S.sesion;
  const frag = [];
  d.pasajeros.forEach((p, idx) => {
    const re = () => { $('#pasajeros').replaceChildren(...listaPasajeros(item)); cambio(item); };
    frag.push(h('div', { class: 'pasajero' },
      h('div', { class: 'grilla' },
        campo('Nombre y apellido', 'nombre', h('input', { value: p.nombre ?? '', autocapitalize: 'words', autocomplete: 'off', oninput: (e) => { p.nombre = e.target.value.trim() || null; cambio(item); } })),
        campo('DNI', 'dni', h('input', { value: p.dni ? formatearDni(p.dni) : '', inputmode: 'numeric', autocomplete: 'off', onchange: (e) => { p.dni = e.target.value.replace(/\D/g, '') || null; e.target.value = p.dni ? formatearDni(p.dni) : ''; cambio(item); } }))),
      h('div', { class: 'grilla g4', style: 'margin-top:8px' },
        campo('Edad', 'edad', h('input', { type: 'number', min: 0, max: 110, inputmode: 'numeric', value: p.edad ?? '', oninput: (e) => { p.edad = e.target.value === '' ? null : parseInt(e.target.value, 10); p.esMenor = p.edad == null ? p.esMenor : p.edad < 18; cambio(item); } })),
        campo('Categoría', 'pcat', h('select', { onchange: (e) => { p.categoria = e.target.value || null; recalcularCategoria(d); cambio(item, true); } },
          opcion('', 'Igual a la reserva', p.categoria ?? ''), CATEGORIAS.map((c) => opcion(c.id, c.etiqueta, p.categoria)))),
        campo('Menor', 'menor', h('select', { onchange: (e) => { p.esMenor = e.target.value === '' ? null : e.target.value === 'si'; cambio(item); } },
          opcion('', '—', p.esMenor == null ? '' : 'x'), opcion('si', 'Sí', p.esMenor === true ? 'si' : ''), opcion('no', 'No', p.esMenor === false ? 'no' : '')))),
      h('div', { class: 'pie' },
        h('label', { class: 'check' }, h('input', { type: 'radio', name: 'titular-' + item.id, checked: p.titular, onchange: () => { d.pasajeros.forEach((x) => (x.titular = x === p)); cambio(item); } }), 'Titular'),
        h('div', { class: 'fila' },
          ses.items.length > 1 ? h('select', { class: 'chico', style: 'width:auto;padding:6px 26px 6px 10px', 'aria-label': 'Mover a otra reserva', onchange: (e) => {
            const destino = ses.items[parseInt(e.target.value, 10)];
            if (!destino) return;
            d.pasajeros.splice(idx, 1);
            p.titular = false;
            destino.datos.pasajeros.push(p);
            if (!destino.datos.pasajeros.some((x) => x.titular)) p.titular = true;
            if (!d.pasajeros.some((x) => x.titular) && d.pasajeros[0]) d.pasajeros[0].titular = true;
            d.avisos = d.avisos.filter((a) => a.campo !== 'pasajeros');
            evaluarItem(destino);
            guardarDiferido(destino);
            toast('Pasajero movido');
            re();
          } }, opcion('', 'Mover a…', ''), ses.items.map((it, i) => (it === item ? null : opcion(String(i), it.datos.numero ? `#${it.datos.numero}` : `Reserva ${i + 1}`, ''))))
            : null,
          h('button', { class: 'chico peligro', onclick: () => { d.pasajeros.splice(idx, 1); if (p.titular && d.pasajeros[0]) d.pasajeros[0].titular = true; re(); } }, 'Quitar')))));
  });
  frag.push(h('button', { class: 'chico', onclick: () => {
    d.pasajeros.push(pasajeroVacio({ titular: !d.pasajeros.some((x) => x.titular) }));
    $('#pasajeros').replaceChildren(...listaPasajeros(item));
    cambio(item);
    const ins = $('#pasajeros').querySelectorAll('.pasajero input');
    ins[ins.length - 4]?.focus();
  } }, '+ Agregar pasajero'));
  return frag;
}

function recalcularCategoria(d) {
  const cats = new Set(d.pasajeros.map((p) => p.categoria).filter(Boolean));
  if (cats.size > 1) d.categoria = 'mixta';
  else if (cats.size === 1 && (!d.categoria || d.categoria === 'mixta')) d.categoria = [...cats][0];
}

// ---- Resumen e importe ----
const ESTADO_IMPORTE = {
  ok: ['ok', 'Calculado'], manual: ['ok', 'Manual'], cortesia: ['ok', 'Cortesía'],
  provisorio: ['ambiguo', 'Provisorio — confirmá'], incompleto: ['faltante', 'No calculado'],
};

function renderResumen(item) {
  const cont = $('#resumen');
  if (!cont) return;
  const d = item.datos;
  const { est, calc } = item.ev;
  const pas = d.pasajeros.filter((p) => p.nombre);
  const fechas = [d.ingreso && formatoDDMMAAAA(d.ingreso), d.egreso && formatoDDMMAAAA(d.egreso)].filter(Boolean).join(' → ');
  const filas = [
    ['Establecimiento', est?.nombre],
    ['Pasajeros', [pas.map((p) => p.nombre).join(', '), calc.personas > pas.length || calc.personas > 1 ? `(${calc.personas} en total${calc.menores ? `, ${calc.menores} menor${calc.menores > 1 ? 'es' : ''}` : ''})` : ''].filter(Boolean).join(' ')],
    ['Fechas', fechas],
    ['Noches', calc.noches],
    ['Categoría', etiquetaCategoria(d.categoria)],
  ].filter(([, v]) => v !== '' && v != null);
  const [cls, txt] = ESTADO_IMPORTE[calc.estado] || ['faltante', calc.estado];
  const desact = item.tarifario?.id !== S.cfg.tarifario.id;
  cont.replaceChildren(...[
    h('h2', {}, 'Resumen'),
    h('dl', { class: 'resumen' }, filas.map(([k, v]) => [h('dt', {}, k), h('dd', {}, String(v))])),
    h('hr'),
    h('div', { class: 'fila' },
      h('div', { class: 'crece' },
        h('div', { class: 'sub' }, 'Importe total'),
        h('div', { class: 'importe' }, calc.importe != null ? (calc.estado === 'cortesia' ? 'Sin cargo' : formatearMoneda(calc.importe)) : '—')),
      h('span', { class: 'etiqueta ' + cls }, txt)),
    calc.detalle.length ? h('ul', { class: 'detalle' }, calc.detalle.map((x) => h('li', {}, x.texto)), calc.noches && calc.diario != null && calc.estado !== 'manual' ? h('li', {}, `${formatearMoneda(calc.diario)} por noche × ${calc.noches} noches`) : null) : null,
    calc.faltantes.length ? h('p', { class: 'sub' }, 'Falta: ' + calc.faltantes.join(', ') + '.') : null,
    h('div', { class: 'fila', style: 'margin-top:10px' },
      h('label', { class: 'campo crece' }, 'Importe manual (opcional)', h('input', { type: 'number', min: 0, inputmode: 'numeric', placeholder: 'Ej.: 120000', value: d.importeManual ?? '', onchange: (e) => { d.importeManual = e.target.value === '' ? null : Math.max(0, Number(e.target.value)); cambio(item); } })),
      calc.estado === 'provisorio' ? h('button', { class: 'primario', style: 'align-self:flex-end', onclick: () => { d.importeConfirmado = calc.importe; cambio(item); toast('Importe confirmado'); } }, 'Confirmar importe') : null),
    desact ? h('div', { class: 'nota' }, 'Esta reserva usa el tarifario con el que fue creada. ', h('button', { class: 'chico texto', onclick: () => { item.tarifario = clonar(S.cfg.tarifario); cambio(item); } }, 'Aplicar tarifario vigente')) : null,
  ].filter(Boolean));
}

// ---- Vista previa ----
function tarjetaPrevia(item) {
  const ta = h('textarea', { class: 'mensaje', id: 'mensaje', 'aria-label': 'Mensaje para WhatsApp', spellcheck: 'false', oninput: (e) => {
    if (S.sesion.agrupado && S.sesion.items.length > 1) S.sesion.agrupadoManual = e.target.value;
    else item.mensajeManual = e.target.value;
    $('#restaurar').hidden = false;
    guardarDiferido(item);
  } });
  const toggle = (k, etiqueta) => h('button', { class: 'chip' + (S.opc[k] ? ' activo' : ''), 'aria-pressed': String(!!S.opc[k]), onclick: (e) => {
    S.opc[k] = !S.opc[k];
    e.currentTarget.classList.toggle('activo', S.opc[k]);
    e.currentTarget.setAttribute('aria-pressed', String(S.opc[k]));
    item.mensajeManual = null;
    S.sesion.agrupadoManual = null;
    actualizarDerivados();
    guardarDiferido(item);
  } }, etiqueta);
  return h('section', { class: 'tarjeta', id: 'previa' },
    h('div', { class: 'fila' }, h('h2', { class: 'crece', style: 'margin:0' }, 'Mensaje'), h('span', { id: 'estadoDatos' })),
    h('p', { class: 'sub', id: 'faltantes', style: 'margin:2px 0 0' }),
    h('p', { class: 'sub', id: 'lineaResumen', style: 'margin:4px 0 10px' }),
    h('div', { class: 'chips', id: 'estilos' }, S.cfg.plantillas.map((p) => h('button', {
      class: 'chip' + (p.id === item.plantillaId ? ' activo' : ''), 'data-id': p.id,
      onclick: () => {
        item.plantillaId = p.id;
        item.mensajeManual = null;
        S.sesion.agrupadoManual = null;
        document.querySelectorAll('#estilos .chip').forEach((c) => c.classList.toggle('activo', c.dataset.id === p.id));
        actualizarDerivados();
        guardarDiferido(item);
      },
    }, p.nombre.replace(/^Estilo\s+/, '').replace(' — ', ' ')))),
    h('div', { class: 'chips', style: 'margin:8px 0 10px' }, toggle('mostrarImportes', 'Importes'), toggle('mostrarDni', 'DNI')),
    ta,
    h('div', { class: 'fila', style: 'justify-content:flex-end' }, h('button', { class: 'chico texto', id: 'restaurar', hidden: item.mensajeManual == null, onclick: () => {
      item.mensajeManual = null;
      S.sesion.agrupadoManual = null;
      actualizarDerivados();
      guardarDiferido(item);
    } }, 'Descartar edición manual')),
    h('div', { class: 'botonera b3' },
      h('button', { class: 'primario', onclick: () => copiar($('#mensaje').value) }, 'Copiar'),
      h('button', { onclick: () => compartir($('#mensaje').value) }, 'Compartir'),
      h('button', { onclick: nuevaReserva }, 'Nueva reserva')));
}

function actualizarDerivados() {
  const item = itemActual();
  if (!item) return;
  if (!item.ev) evaluarItem(item);
  const { avisos, est, calc } = item.ev;
  // avisos
  const ul = $('#avisos');
  if (ul) {
    const visibles = avisos.filter((a) => (a.nivel !== 'info' && a.nivel !== 'faltante') || a.campo === 'texto');
    ul.replaceChildren(...visibles.map((a) => (a.campo === 'texto' && item.datos.noInterpretado?.length
      ? h('li', { class: 'ambiguo', style: 'flex-wrap:wrap' },
        h('span', { class: 'crece' }, `No entendí: "${item.datos.noInterpretado.join(', ')}"`),
        h('button', { class: 'chico', onclick: () => {
          const d = item.datos;
          d.observaciones = [d.observaciones, d.noInterpretado.join(', ')].filter(Boolean).join(' · ');
          d.noInterpretado = [];
          d.avisos = d.avisos.filter((x) => x.campo !== 'texto');
          renderResultado();
          guardarDiferido(item);
          toast('Agregado al mensaje como observación');
        } }, 'Agregar al mensaje'))
      : h('li', { class: a.nivel }, a.msg))));
  }
  const lr = $('#lineaResumen');
  if (lr) {
    const d = item.datos;
    const pas = d.pasajeros.filter((p) => p.nombre).length;
    const tot = Math.max(calc.personas, pas);
    const imp = calc.estado === 'cortesia' ? 'Sin cargo' : calc.importe != null ? formatearMoneda(calc.importe) + (calc.estado === 'provisorio' ? ' (provisorio)' : '') : null;
    lr.textContent = [est?.nombre || 'Sin establecimiento', [d.ingreso && formatoDDMMAAAA(d.ingreso).slice(0, 5), d.egreso && formatoDDMMAAAA(d.egreso).slice(0, 5)].filter(Boolean).join(' → '), calc.noches ? `${calc.noches} noche${calc.noches > 1 ? 's' : ''}` : null, tot ? `${tot} pasajero${tot > 1 ? 's' : ''}` : null, imp].filter(Boolean).join(' · ');
  }
  // marcas en campos
  const marca = new Map();
  for (const a of avisos) if (!marca.has(a.campo) && a.nivel !== 'info') marca.set(a.campo, a.nivel);
  document.querySelectorAll('#datos > .grilla > [data-campo]').forEach((el) => {
    el.classList.remove('contradiccion', 'ambiguo', 'faltante');
    const m = marca.get(el.dataset.campo);
    if (m) el.classList.add(m);
  });
  const ed = $('#estadoDatos');
  if (ed) {
    const n = avisos.filter((a) => a.nivel === 'contradiccion').length;
    const f = avisos.filter((a) => a.nivel === 'faltante').length;
    ed.replaceChildren(n ? h('span', { class: 'etiqueta contradiccion' }, `${n} a revisar`) : f ? h('span', { class: 'etiqueta faltante' }, f > 1 ? `Faltan ${f} datos` : 'Falta 1 dato') : h('span', { class: 'etiqueta ok' }, 'Completa'));
    const fl = $('#faltantes');
    if (fl) fl.textContent = f ? 'Falta: ' + avisos.filter((a) => a.nivel === 'faltante').map((a) => a.msg.replace(/^Sin /, '').replace(/\.$/, '').toLowerCase()).join(', ') + '. Podés completarlo abajo o enviarlo así.' : '';
  }
  const det = $('#estDetectado');
  if (det) det.textContent = est ? `${est.nombre}${item.datos.establecimientoConfianza === 'media' ? ' (posible)' : item.datos.establecimientoConfianza === 'manual' ? ' (manual)' : ' (reconocido)'}` : 'Establecimiento sin identificar';
  renderResumen(item);
  // mensaje
  const ta = $('#mensaje');
  if (ta) {
    const ses = S.sesion;
    let txt;
    if (ses.agrupado && ses.items.length > 1) {
      const g = mensajeAgrupado(ses.items, S.cfg, plantillaPorId(item.plantillaId), S.opc);
      txt = ses.agrupadoManual ?? g.texto;
      const lr2 = $('#lineaResumen');
      if (lr2) lr2.textContent = g.unificado ? `Un solo mensaje con ${ses.items.length} reservas (misma estadía).` : 'Las reservas tienen establecimiento, fechas o categoría distintos: van una debajo de la otra en el mismo mensaje.';
    }
    else txt = textoItem(item);
    if (document.activeElement !== ta) ta.value = txt;
    const rest = $('#restaurar');
    if (rest) rest.hidden = ses.agrupado && ses.items.length > 1 ? ses.agrupadoManual == null : item.mensajeManual == null;
  }
  void calc;
}

// =====================================================================
// HISTORIAL
// =====================================================================
function vistaHistorial(app) {
  const f = S.filtros;
  const lista = h('ul', { class: 'lista', id: 'listaHist' });
  const refrescar = () => {
    const regs = filtrarHistorial(S.regs, f);
    lista.replaceChildren(...(regs.length ? regs.map(itemHistorial) : [h('li', { class: 'vacio' }, S.regs.length ? 'Sin resultados para la búsqueda.' : 'Todavía no hay reservas guardadas.')]));
    $('#contHist').textContent = `${regs.length} de ${S.regs.length}`;
  };
  const bind = (k) => (e) => { f[k] = e.target.value; refrescar(); };
  app.append(
    h('div', { class: 'cabecera' }, h('div', {}, h('h1', {}, 'Historial'), h('div', { class: 'sub', id: 'contHist' })),
      h('div', { class: 'acciones' }, h('button', { class: 'chico', onclick: exportarCsv }, 'Exportar CSV'))),
    h('section', { class: 'tarjeta' },
      h('input', { type: 'search', placeholder: 'Buscar por nombre, DNI o N.º de reserva', value: f.texto, oninput: bind('texto'), 'aria-label': 'Buscar' }),
      h('div', { class: 'grilla', style: 'margin-top:10px' },
        h('select', { onchange: bind('establecimiento'), 'aria-label': 'Establecimiento' }, opcion('', 'Todos los establecimientos', f.establecimiento), S.cfg.establecimientos.map((e) => opcion(e.id, e.nombre, f.establecimiento))),
        h('select', { onchange: bind('categoria'), 'aria-label': 'Categoría' }, opcion('', 'Todas las categorías', f.categoria), CATEGORIAS.map((c) => opcion(c.id, c.etiqueta, f.categoria)), opcion('mixta', 'Mixta', f.categoria)),
        campo('Ingreso desde', 'desde', h('input', { type: 'date', value: f.desde, onchange: bind('desde') })),
        campo('Ingreso hasta', 'hasta', h('input', { type: 'date', value: f.hasta, onchange: bind('hasta') })))),
    h('section', { class: 'tarjeta plana' }, lista),
  );
  refrescar();
}

function itemHistorial(r) {
  const d = r.datos;
  const est = estPorId(d.establecimientoId);
  const tit = d.pasajeros.find((p) => p.titular) || d.pasajeros.find((p) => p.nombre);
  const dup = posiblesDuplicados(r, S.regs).length;
  return h('li', {},
    h('div', { class: 'fila' },
      h('div', { class: 'titulo crece' }, [d.numero ? `#${d.numero}` : 'Sin número', est?.nombre || 'Sin establecimiento'].join(' · ')),
      d.estado ? h('span', { class: 'etiqueta ' + (d.estado === 'cancelada' ? 'contradiccion' : d.estado === 'pendiente' ? 'ambiguo' : 'ok') }, d.estado) : null,
      r.incompleta ? h('span', { class: 'etiqueta faltante' }, 'incompleta') : null,
      dup ? h('span', { class: 'etiqueta ambiguo' }, 'posible duplicado') : null),
    h('div', { class: 'sub' }, [tit?.nombre, tit?.dni ? 'DNI ' + formatearDni(tit.dni) : null, [formatoDDMMAAAA(d.ingreso), formatoDDMMAAAA(d.egreso)].filter(Boolean).join(' → '), etiquetaCategoria(d.categoria), r.calculo?.importe != null && r.calculo.estado !== 'cortesia' ? formatearMoneda(r.calculo.importe) + (r.calculo.estado === 'provisorio' ? ' (provisorio)' : '') : null].filter(Boolean).join(' · ')),
    h('div', { class: 'acciones' },
      h('button', { class: 'chico', onclick: () => abrirRegistro(r) }, 'Abrir'),
      h('button', { class: 'chico', onclick: () => copiar(r.mensaje || '') }, 'Copiar'),
      h('button', { class: 'chico', onclick: () => compartir(r.mensaje || '') }, 'Compartir'),
      h('button', { class: 'chico', onclick: () => duplicarRegistro(r) }, 'Duplicar'),
      h('button', { class: 'chico peligro', onclick: () => eliminarRegistro(r) }, 'Eliminar')));
}

function abrirRegistro(r) {
  S.sesion = nuevaSesion();
  S.sesion.items = [{ id: r.id, creada: r.creada, tarifario: r.tarifarioUsado || clonar(S.cfg.tarifario), plantillaId: r.plantillaId || S.cfg.plantillaPredeterminada, datos: clonar(r.datos), mensajeManual: r.mensajeEditado ? r.mensaje : null }];
  irA('nueva');
}

async function duplicarRegistro(r) {
  const nuevo = { ...clonar(r), id: uid(), creada: ahora(), modificada: ahora() };
  await db.guardarReserva(nuevo);
  S.regs.push(nuevo);
  toast('Reserva duplicada');
  render();
}

async function eliminarRegistro(r) {
  if (!await confirmar(`¿Eliminar la reserva ${r.datos.numero ? '#' + r.datos.numero : 'seleccionada'}? No se puede deshacer.`)) return;
  await db.borrarReserva(r.id);
  S.regs = S.regs.filter((x) => x.id !== r.id);
  S.sesion.items = S.sesion.items.filter((x) => x.id !== r.id);
  if (S.sesion.sel >= S.sesion.items.length) S.sesion.sel = 0;
  toast('Reserva eliminada');
  render();
}

async function exportarCsv() {
  if (!S.regs.length) return toast('No hay reservas para exportar');
  if (!await confirmar('El archivo contiene nombres y DNI. ¿Exportar?')) return;
  await descargar(`reservas-uatre-${new Date().toISOString().slice(0, 10)}.csv`, exportarCSV(filtrarHistorial(S.regs, {}), S.cfg), 'text/csv');
}

// =====================================================================
// PLANTILLAS
// =====================================================================
function datosEjemplo() {
  const it = itemActual();
  if (it) return { datos: it.datos, tarifario: it.tarifario };
  const datos = procesarTexto('hotel 8 de octubre\nreserva 1234\nNombre Ficticio 12345678\nentrada 4/12/2026 salida 8/12/2026\ncortesia', S.cfg)[0];
  return { datos, tarifario: S.cfg.tarifario };
}

function vistaPlantillas(app) {
  app.append(
    h('div', { class: 'cabecera' }, h('div', {}, h('h1', {}, 'Plantillas'), h('div', { class: 'sub' }, 'Estilos de mensaje para WhatsApp')),
      h('div', { class: 'acciones' }, h('button', { class: 'chico', onclick: restaurarOriginales }, 'Restaurar originales'))),
    h('section', { class: 'tarjeta plana' }, h('ul', { class: 'lista' }, S.cfg.plantillas.map((p, i) => h('li', {},
      h('div', { class: 'fila' },
        h('label', { class: 'check crece' }, h('input', { type: 'radio', name: 'pred', checked: p.id === S.cfg.plantillaPredeterminada, onchange: async () => { S.cfg.plantillaPredeterminada = p.id; await guardarConfig(); toast('Plantilla predeterminada actualizada'); } }), h('span', { class: 'titulo' }, p.nombre)),
        p.base ? h('span', { class: 'etiqueta' }, 'original') : h('span', { class: 'etiqueta info' }, 'personalizada')),
      p.descripcion ? h('div', { class: 'sub' }, p.descripcion) : null,
      h('div', { class: 'acciones' },
        h('button', { class: 'chico', onclick: () => editorPlantilla(p) }, 'Editar'),
        h('button', { class: 'chico', onclick: () => duplicarPlantilla(p) }, 'Duplicar'),
        h('button', { class: 'chico', disabled: i === 0, onclick: () => moverPlantilla(i, -1) }, '↑'),
        h('button', { class: 'chico', disabled: i === S.cfg.plantillas.length - 1, onclick: () => moverPlantilla(i, 1) }, '↓'),
        !p.base ? h('button', { class: 'chico peligro', onclick: () => eliminarPlantilla(p) }, 'Eliminar') : null))))),
    h('button', { class: 'primario', style: 'width:100%', onclick: () => {
      const base = clonar(PLANTILLAS_BASE[3]);
      duplicarPlantilla({ ...base, nombre: 'Nueva plantilla', descripcion: '' });
    } }, '+ Crear plantilla'),
    h('p', { class: 'nota' }, 'Los estilos Unicode (𝗻𝗲𝗴𝗿𝗶𝘁𝗮, 𝑐𝑢𝑟𝑠𝑖𝑣𝑎, ᴠᴇʀꜱᴀʟɪᴛᴀꜱ) se aplican solo a encabezados. Algunos lectores de pantalla y dispositivos antiguos pueden mostrarlos mal. Nombres, DNI, fechas e importes siempre van en caracteres convencionales.'),
  );
}

async function moverPlantilla(i, d) {
  const arr = S.cfg.plantillas;
  [arr[i], arr[i + d]] = [arr[i + d], arr[i]];
  await guardarConfig();
  render();
}

async function duplicarPlantilla(p) {
  const n = clonar(p);
  n.id = 'p-' + uid().slice(0, 8);
  n.base = false;
  n.nombre = p.nombre.startsWith('Nueva') ? p.nombre : `${p.nombre} (copia)`;
  S.cfg.plantillas.push(n);
  await guardarConfig();
  render();
  editorPlantilla(n);
}

async function eliminarPlantilla(p) {
  if (!await confirmar(`¿Eliminar la plantilla "${p.nombre}"?`)) return;
  S.cfg.plantillas = S.cfg.plantillas.filter((x) => x.id !== p.id);
  if (S.cfg.plantillaPredeterminada === p.id) S.cfg.plantillaPredeterminada = S.cfg.plantillas[0].id;
  for (const it of S.sesion.items) if (it.plantillaId === p.id) it.plantillaId = S.cfg.plantillaPredeterminada;
  await guardarConfig();
  render();
}

async function restaurarOriginales() {
  if (!await confirmar('¿Restaurar las plantillas originales? Tus plantillas personalizadas se conservan.')) return;
  const custom = S.cfg.plantillas.filter((p) => !p.base);
  S.cfg.plantillas = [...clonar(PLANTILLAS_BASE), ...custom];
  await guardarConfig();
  toast('Plantillas originales restauradas');
  render();
}

function hoja(titulo, contenido, alGuardar, textoGuardar = 'Guardar') {
  const fondo = h('div', { class: 'hoja-fondo', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo });
  const cerrar = () => { fondo.remove(); document.body.style.overflow = ''; };
  fondo.addEventListener('click', (e) => { if (e.target === fondo) cerrar(); });
  fondo.append(h('div', { class: 'hoja' },
    h('div', { class: 'barra' }, h('button', { class: 'texto', onclick: cerrar }, 'Cancelar'), h('strong', {}, titulo), alGuardar ? h('button', { class: 'primario chico', onclick: async () => { if ((await alGuardar()) !== false) cerrar(); } }, textoGuardar) : h('span', { style: 'width:70px' })),
    contenido));
  document.body.append(fondo);
  document.body.style.overflow = 'hidden';
  return cerrar;
}

function editorPlantilla(original) {
  const p = clonar(original);
  let ultimoTA = null;
  const previa = h('div', { class: 'previa', 'aria-live': 'polite' });
  const ej = datosEjemplo();
  const actualizar = () => {
    const est = establecimientoDe(ej.datos, S.cfg);
    const calc = calcular(ej.datos, est, ej.tarifario);
    previa.textContent = generarMensaje(p, construirVariables(ej.datos, est, calc, p, S.opc), S.opc) || '(mensaje vacío)';
  };
  const bloques = h('div');
  const renderBloques = () => {
    bloques.replaceChildren(...p.bloques.map((b, i) => h('div', { class: 'bloque' + (b.visible === false ? ' oculto' : '') },
      h('div', { class: 'fila' },
        h('input', { value: b.nombre, class: 'crece', style: 'flex:1;font-weight:600', 'aria-label': 'Nombre del bloque', oninput: (e) => { b.nombre = e.target.value; } }),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: b.visible !== false, onchange: (e) => { b.visible = e.target.checked; renderBloques(); actualizar(); } }), 'Visible'),
        h('button', { class: 'chico', disabled: i === 0, 'aria-label': 'Subir', onclick: () => { [p.bloques[i - 1], p.bloques[i]] = [p.bloques[i], p.bloques[i - 1]]; renderBloques(); actualizar(); } }, '↑'),
        h('button', { class: 'chico', disabled: i === p.bloques.length - 1, 'aria-label': 'Bajar', onclick: () => { [p.bloques[i + 1], p.bloques[i]] = [p.bloques[i], p.bloques[i + 1]]; renderBloques(); actualizar(); } }, '↓'),
        h('button', { class: 'chico peligro', 'aria-label': 'Eliminar bloque', onclick: () => { p.bloques.splice(i, 1); renderBloques(); actualizar(); } }, '×')),
      h('textarea', { value: b.texto, rows: Math.max(2, b.texto.split('\n').length), spellcheck: 'false', style: 'margin-top:8px', onfocus: (e) => { ultimoTA = { el: e.target, b }; }, oninput: (e) => { b.texto = e.target.value; actualizar(); } }))));
  };
  renderBloques();
  const insertar = (v) => {
    if (!ultimoTA) return toast('Tocá primero el texto de un bloque');
    const { el, b } = ultimoTA;
    const ini = el.selectionStart ?? el.value.length;
    const fin = el.selectionEnd ?? ini;
    el.value = el.value.slice(0, ini) + `{{${v}}}` + el.value.slice(fin);
    b.texto = el.value;
    el.focus();
    el.selectionStart = el.selectionEnd = ini + v.length + 4;
    actualizar();
  };
  const enc = p.encabezado || (p.encabezado = { texto: 'RESERVA', estilo: 'normal', mostrarNumero: true, mostrarEstado: true });
  const contenido = h('div', {},
    h('section', { class: 'tarjeta' },
      h('div', { class: 'grilla' },
        campo('Nombre', 'n', h('input', { value: p.nombre, oninput: (e) => { p.nombre = e.target.value; } }), 'ancho'),
        campo('Texto del encabezado', 'et', h('input', { value: enc.texto, oninput: (e) => { enc.texto = e.target.value; actualizar(); } })),
        campo('Estilo del encabezado', 'ee', h('select', { onchange: (e) => { enc.estilo = e.target.value; actualizar(); } }, ESTILOS_ENCABEZADO.map((s) => opcion(s.id, `${s.nombre} — ${s.ejemplo}`, enc.estilo)))),
        campo('Separadores', 'sep', h('select', { onchange: (e) => { p.separador = e.target.value; actualizar(); } }, [['fino', 'Fino ────'], ['grueso', 'Grueso ━━━━'], ['doble', 'Doble ════'], ['puntos', 'Puntos · · ·'], ['ninguno', 'Sin separadores']].map(([v, t]) => opcion(v, t, p.separador)))),
        campo('Espaciado', 'esp', h('select', { onchange: (e) => { p.espaciado = e.target.value; actualizar(); } }, opcion('normal', 'Normal (línea en blanco entre bloques)', p.espaciado), opcion('compacto', 'Compacto', p.espaciado))),
        campo('Saludo ({{saludo}})', 'sal', h('input', { value: p.saludo || '', placeholder: '¡Hola[[ {{nombre}}]]!', oninput: (e) => { p.saludo = e.target.value; actualizar(); } }), 'ancho'),
        campo('Despedida ({{despedida}})', 'des', h('input', { value: p.despedida || '', oninput: (e) => { p.despedida = e.target.value; actualizar(); } }), 'ancho')),
      h('div', { class: 'fila', style: 'margin-top:10px' },
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: enc.mostrarNumero !== false, onchange: (e) => { enc.mostrarNumero = e.target.checked; actualizar(); } }), 'N.º en el encabezado'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: enc.mostrarEstado !== false, onchange: (e) => { enc.mostrarEstado = e.target.checked; actualizar(); } }), 'Estado en el encabezado'))),
    h('section', { class: 'tarjeta' }, h('h2', {}, 'Vista previa en tiempo real'), previa,
      h('p', { class: 'sub' }, itemActual() ? 'Con la reserva abierta en "Nueva".' : 'Con datos ficticios de ejemplo.')),
    h('section', { class: 'tarjeta' }, h('h2', {}, 'Bloques'), bloques,
      h('button', { class: 'chico', onclick: () => { p.bloques.push({ id: 'b' + uid().slice(0, 6), nombre: 'Nuevo bloque', texto: '', visible: true }); renderBloques(); } }, '+ Agregar bloque'),
      h('p', { class: 'nota' }, 'Sintaxis: {{variable}} inserta un dato; si falta, se oculta toda la línea. [[ texto {{variable}} ]] es un segmento opcional que solo aparece si tiene datos. *negrita*, _cursiva_, ~tachado~ y ```monoespaciado``` son formatos nativos de WhatsApp.')),
    h('section', { class: 'tarjeta' }, h('h2', {}, 'Variables'), h('p', { class: 'sub' }, 'Tocá un bloque y luego una variable para insertarla.'),
      Object.entries(VARIABLES).map(([grupo, vars]) => [h('h3', {}, grupo), h('div', { class: 'variables' }, vars.map((v) => h('button', { onclick: () => insertar(v) }, `{{${v}}}`)))])));
  actualizar();
  hoja(p.base ? 'Editar plantilla original' : 'Editar plantilla', contenido, async () => {
    const i = S.cfg.plantillas.findIndex((x) => x.id === p.id);
    if (i >= 0) S.cfg.plantillas[i] = p;
    await guardarConfig();
    for (const it of S.sesion.items) if (it.plantillaId === p.id) it.mensajeManual = null;
    toast('Plantilla guardada');
    render();
  });
}

// =====================================================================
// AJUSTES
// =====================================================================
function vistaAjustes(app) {
  const c = S.cfg;
  const m = c.mensajes;
  const guardarMensajes = async () => { await guardarConfig(); S.opc = { ...c.mensajes }; };
  const chk = (k, t) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!m[k], onchange: async (e) => { m[k] = e.target.checked; await guardarMensajes(); } }), t);

  app.append(h('div', { class: 'cabecera' }, h('div', {}, h('h1', {}, 'Ajustes'), h('div', { class: 'sub' }, `Versión ${VERSION_APP}`))));

  // Establecimientos
  app.append(h('section', { class: 'tarjeta plana' },
    h('div', { style: 'padding:var(--esp) var(--esp) 0' }, h('h2', {}, 'Establecimientos')),
    h('ul', { class: 'lista' }, c.establecimientos.map((e) => h('li', {},
      h('div', { class: 'fila' }, h('div', { class: 'crece' }, h('div', { class: 'titulo' }, e.nombre), h('div', { class: 'sub' }, [e.direccion, e.telefono, e.tipoTarifa === 'cabana' ? 'Tarifa por cabaña' : 'Tarifa por persona'].filter(Boolean).join(' · '))),
        h('button', { class: 'chico', onclick: () => editorEstablecimiento(e) }, 'Editar'))))),
    h('div', { style: 'padding:0 var(--esp) var(--esp)' }, h('button', { class: 'chico', onclick: () => editorEstablecimiento(null) }, '+ Agregar establecimiento'))));

  // Tarifario
  const t = clonar(c.tarifario);
  const celda = (grupo, cat) => h('input', { type: 'number', min: 0, inputmode: 'numeric', value: t[grupo][cat], 'aria-label': `${grupo} ${cat}`, oninput: (e) => { t[grupo][cat] = Math.max(0, Number(e.target.value) || 0); } });
  const reglas = (cat) => h('div', { class: 'fila' }, (t.bonificaciones[cat] || []).map((r, i) => h('span', { class: 'fila', style: 'gap:4px' },
    'hasta', h('input', { type: 'number', min: 0, style: 'width:62px', value: r.edadMax, 'aria-label': 'Edad máxima', oninput: (e) => { t.bonificaciones[cat][i].edadMax = Number(e.target.value); } }), 'años:',
    h('input', { type: 'number', min: 0, max: 100, style: 'width:66px', value: r.pct, 'aria-label': 'Porcentaje', oninput: (e) => { t.bonificaciones[cat][i].pct = Math.min(100, Math.max(0, Number(e.target.value))); } }), '%')));
  app.append(h('section', { class: 'tarjeta' },
    h('h2', {}, 'Tarifario (ARS)'),
    h('p', { class: 'sub' }, `Vigente desde ${formatoDDMMAAAA(c.tarifario.vigenteDesde)}. Las reservas guardadas conservan su importe original.`),
    h('table', { class: 'tarifas' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Categoría'), h('th', {}, 'Hotel (persona/noche)'), h('th', {}, 'Cabaña (unidad/noche)'))),
      h('tbody', {}, CATEGORIAS.map((cat) => h('tr', {}, h('td', {}, cat.etiqueta), h('td', {}, celda('hotel', cat.id)), h('td', {}, celda('cabana', cat.id)))))),
    h('h3', {}, 'Bonificaciones por edad (hoteles)'),
    ['uatre', 'cgt', 'particular'].map((cat) => h('div', { style: 'margin-bottom:8px' }, h('div', { class: 'sub' }, etiquetaCategoria(cat)), reglas(cat))),
    h('p', { class: 'nota' }, 'Se aplica la primera regla cuya edad máxima alcance la edad del pasajero. Cortesía: 100% siempre. Cabañas: sin descuentos por edad.'),
    h('button', { class: 'primario', style: 'margin-top:10px', onclick: async () => {
      t.id = 'tarifario-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      t.vigenteDesde = new Date().toISOString().slice(0, 10);
      c.tarifario = t;
      await guardarConfig();
      toast('Tarifario guardado. Se aplica a reservas nuevas.');
      render();
    } }, 'Guardar tarifario')));

  // Mensajes
  app.append(h('section', { class: 'tarjeta' },
    h('h2', {}, 'Mensajes'),
    h('div', { class: 'grilla' },
      campo('Plantilla predeterminada', 'pp', h('select', { onchange: async (e) => { c.plantillaPredeterminada = e.target.value; await guardarConfig(); } }, c.plantillas.map((p) => opcion(p.id, p.nombre, c.plantillaPredeterminada))), 'ancho'),
      campo('Formato de horario', 'fh', h('select', { onchange: async (e) => { m.formatoHora = e.target.value; await guardarMensajes(); } }, opcion('hhmm_hs', '14:00 hs', m.formatoHora), opcion('hh_hs', '14 hs', m.formatoHora), opcion('hhmm', '14:00', m.formatoHora))),
      campo('Día de la semana', 'ds', h('select', { onchange: async (e) => { m.diaSemana = e.target.value; await guardarMensajes(); } }, opcion('no', 'No mostrar', m.diaSemana), opcion('corto', 'jue 04/12/2026', m.diaSemana), opcion('largo', 'jueves 04/12/2026', m.diaSemana)))),
    h('p', { class: 'sub', style: 'margin-top:10px' }, 'Formato de fecha: DD/MM/AAAA.'),
    h('div', { class: 'fila' }, chk('mostrarDni', 'Mostrar DNI'), chk('mostrarImportes', 'Mostrar importes'), chk('mostrarTelefono', 'Mostrar teléfono'), chk('mostrarAlojamiento', 'Mostrar alojamiento'), chk('quitarEmojis', 'Quitar emojis')),
    h('p', { class: 'nota' }, 'Saludos, despedidas, separadores y tipografía de encabezados se configuran en cada plantilla.')));

  // Apariencia
  const ap = c.apariencia;
  app.append(h('section', { class: 'tarjeta' },
    h('h2', {}, 'Apariencia'),
    h('div', { class: 'chips' }, [['auto', 'Automático'], ['claro', 'Claro'], ['oscuro', 'Oscuro']].map(([v, tx]) => h('button', { class: 'chip' + (ap.tema === v ? ' activo' : ''), onclick: async () => { ap.tema = v; aplicarApariencia(); await guardarConfig(); render(); } }, tx))),
    h('label', { class: 'campo', style: 'margin-top:12px' }, `Tamaño de texto: ${ap.tamano}%`, h('input', { type: 'range', min: 85, max: 130, step: 5, value: ap.tamano, onchange: async (e) => { ap.tamano = Number(e.target.value); aplicarApariencia(); await guardarConfig(); render(); } }))));

  // Datos y privacidad
  const info = h('p', { class: 'sub' }, 'Consultando almacenamiento…');
  db.estadoAlmacenamiento().then((e) => {
    const mb = (x) => (x / 1048576).toFixed(1) + ' MB';
    info.textContent = `${S.regs.length} reservas guardadas. ${e.usado != null ? 'Uso: ' + mb(e.usado) + '. ' : ''}Almacenamiento persistente: ${e.persistente == null ? 'no informado por el navegador' : e.persistente ? 'concedido' : 'no concedido'}.`;
  });
  const archivo = h('input', { type: 'file', accept: '.json,application/json', class: 'oculto-visual', onchange: (e) => restaurarRespaldo(e.target.files[0], archivo.dataset.modo) });
  app.append(h('section', { class: 'tarjeta' },
    h('h2', {}, 'Datos y privacidad'),
    info,
    h('p', { class: 'nota' }, 'Todo se procesa y guarda solo en este dispositivo. No se envían datos a ningún servidor. El almacenamiento del navegador NO reemplaza una copia de seguridad: iOS puede borrar datos de sitios web en algunas circunstancias (poco espacio, borrar historial de Safari, desinstalar el ícono). Exportá copias periódicas y guardalas en Archivos/iCloud.'),
    h('div', { class: 'grilla', style: 'margin-top:10px' },
      h('button', { class: 'primario', onclick: exportarRespaldo }, 'Crear copia de seguridad'),
      h('button', { onclick: () => { archivo.dataset.modo = 'combinar'; archivo.value = ''; archivo.click(); } }, 'Restaurar copia'),
      h('button', { onclick: exportarCsv }, 'Exportar reservas (CSV)'),
      h('button', { onclick: async () => descargar('reservas-uatre-configuracion.json', JSON.stringify({ app: 'reservas-uatre', esquema: 1, creado: ahora(), config: S.cfg, reservas: [] }, null, 2), 'application/json') }, 'Exportar configuración'),
      h('button', { class: 'peligro', onclick: eliminarHistorial }, 'Eliminar historial'),
      h('button', { class: 'peligro', onclick: restablecerApp }, 'Restablecer aplicación')),
    archivo));

  app.append(h('section', { class: 'tarjeta' },
    h('h2', {}, 'Acerca de'),
    h('p', { class: 'sub' }, 'Reservas UATRE agiliza la comunicación de reservas. No gestiona pagos, señas, disponibilidad ni facturación. Los beneficios por discapacidad y gestiones con FUNDATRE se administran en otro sistema.')));
}

function editorEstablecimiento(orig) {
  const e = orig ? clonar(orig) : { ...establecimientoVacio(), id: 'est-' + uid().slice(0, 8) };
  const txt = (k, et, extra = {}) => campo(et, k, h('input', { value: e[k] ?? '', oninput: (ev) => { e[k] = ev.target.value; }, ...extra }));
  const contenido = h('section', { class: 'tarjeta' },
    h('div', { class: 'grilla' },
      campo('Nombre', 'nombre', h('input', { value: e.nombre, oninput: (ev) => { e.nombre = ev.target.value; } }), 'ancho'),
      campo('Alias (separados por coma)', 'alias', h('input', { value: (e.alias || []).join(', '), oninput: (ev) => { e.alias = ev.target.value.split(',').map((x) => x.trim()).filter(Boolean); } }), 'ancho'),
      txt('direccion', 'Dirección'), txt('referencia', 'Referencia'),
      txt('localidad', 'Localidad'), txt('provincia', 'Provincia'),
      txt('telefono', 'Teléfono', { inputmode: 'tel' }), txt('emoji', 'Ícono en mensajes'),
      campo('Ingreso desde', 'ingresoDesde', h('input', { type: 'time', value: e.ingresoDesde || '', onchange: (ev) => { e.ingresoDesde = ev.target.value; } })),
      campo('Ingreso hasta (opcional)', 'ingresoHasta', h('input', { type: 'time', value: e.ingresoHasta || '', onchange: (ev) => { e.ingresoHasta = ev.target.value; } })),
      campo('Egreso', 'egreso', h('input', { type: 'time', value: e.egreso || '', onchange: (ev) => { e.egreso = ev.target.value; } })),
      campo('Cálculo tarifario', 'tipoTarifa', h('select', { onchange: (ev) => { e.tipoTarifa = ev.target.value; } }, opcion('hotel', 'Por persona y por noche', e.tipoTarifa), opcion('cabana', 'Por unidad (cabaña) y por noche', e.tipoTarifa))),
      campo('Cantidad de unidades', 'unidades', h('input', { type: 'number', min: 0, value: e.unidades ?? '', oninput: (ev) => { e.unidades = ev.target.value ? Number(ev.target.value) : null; } })),
      campo('Capacidad por unidad', 'capacidadUnidad', h('input', { type: 'number', min: 0, value: e.capacidadUnidad ?? '', oninput: (ev) => { e.capacidadUnidad = ev.target.value ? Number(ev.target.value) : null; } })),
      campo('Mascotas', 'admiteMascotas', h('select', { onchange: (ev) => { e.admiteMascotas = ev.target.value === '' ? null : ev.target.value === 'si'; } }, opcion('', 'No especificado', e.admiteMascotas == null ? '' : 'x'), opcion('si', 'Admite', e.admiteMascotas === true ? 'si' : ''), opcion('no', 'No admite', e.admiteMascotas === false ? 'no' : ''))),
      campo('Condiciones particulares', 'condiciones', h('input', { value: e.condiciones || '', oninput: (ev) => { e.condiciones = ev.target.value; } }), 'ancho'),
      campo('Ubicación (enlace de mapas)', 'ubicacion', h('input', { value: e.ubicacion || '', inputmode: 'url', oninput: (ev) => { e.ubicacion = ev.target.value; } }), 'ancho')),
    orig ? h('div', { class: 'fila', style: 'margin-top:14px' },
      ESTABLECIMIENTOS_BASE.some((b) => b.id === e.id) ? h('button', { class: 'chico', onclick: async () => {
        if (!await confirmar('¿Restaurar los datos originales de este establecimiento?')) return;
        const i = S.cfg.establecimientos.findIndex((x) => x.id === e.id);
        S.cfg.establecimientos[i] = clonar(ESTABLECIMIENTOS_BASE.find((b) => b.id === e.id));
        await guardarConfig();
        document.querySelector('.hoja-fondo')?.remove();
        document.body.style.overflow = '';
        render();
      } }, 'Restaurar datos originales') : null,
      h('button', { class: 'chico peligro', onclick: async () => {
        if (!await confirmar(`¿Eliminar ${e.nombre}? Las reservas guardadas no se borran.`)) return;
        S.cfg.establecimientos = S.cfg.establecimientos.filter((x) => x.id !== e.id);
        await guardarConfig();
        document.querySelector('.hoja-fondo')?.remove();
        document.body.style.overflow = '';
        render();
      } }, 'Eliminar establecimiento')) : null);
  hoja(orig ? 'Editar establecimiento' : 'Nuevo establecimiento', contenido, async () => {
    if (!e.nombre.trim()) { toast('Indicá un nombre'); return false; }
    const i = S.cfg.establecimientos.findIndex((x) => x.id === e.id);
    if (i >= 0) S.cfg.establecimientos[i] = e;
    else S.cfg.establecimientos.push(e);
    await guardarConfig();
    for (const it of S.sesion.items) it.ev = null;
    toast('Establecimiento guardado');
    render();
  });
}

async function exportarRespaldo() {
  if (!await confirmar('La copia contiene nombres y DNI. Guardala en un lugar seguro. ¿Continuar?')) return;
  const json = JSON.stringify(crearRespaldo(S.cfg, S.regs), null, 1);
  await descargar(`reservas-uatre-copia-${new Date().toISOString().slice(0, 10)}.json`, json, 'application/json');
  await db.guardarKV('ultimoRespaldo', ahora());
}

async function restaurarRespaldo(file) {
  if (!file) return;
  try {
    const r = leerRespaldo(await file.text());
    const modo = await dialogo(`La copia tiene ${r.reservas.length} reservas.\n\nCombinar: suma las reservas de la copia a las actuales.\nReemplazar: borra el historial actual y deja solo el de la copia.`, [
      { t: 'Cancelar', v: null }, { t: 'Combinar', v: 'combinar', clase: 'primario' }, { t: 'Reemplazar todo', v: 'reemplazar', clase: 'peligro' }]);
    if (!modo) return;
    S.regs = combinarReservas(S.regs, r.reservas, modo);
    await db.reemplazarReservas(S.regs);
    if (r.config && await confirmar('¿Restaurar también la configuración (establecimientos, tarifario, plantillas)?')) {
      S.cfg = r.config;
      await guardarConfig();
      S.opc = { ...S.cfg.mensajes };
      aplicarApariencia();
    }
    toast('Copia restaurada');
    render();
  } catch (e) {
    await avisar('No se pudo restaurar: ' + e.message);
  }
}

async function eliminarHistorial() {
  if (!await confirmar('¿Eliminar TODAS las reservas guardadas? Esta acción no se puede deshacer. Te recomendamos crear una copia antes.')) return;
  await db.reemplazarReservas([]);
  S.regs = [];
  S.sesion = nuevaSesion();
  toast('Historial eliminado');
  render();
}

async function restablecerApp() {
  if (!await confirmar('¿Restablecer la aplicación? Se borran reservas, plantillas personalizadas y ajustes. No se puede deshacer.')) return;
  await db.borrarTodo();
  S.cfg = configBase();
  await guardarConfig();
  S.regs = [];
  S.sesion = nuevaSesion();
  S.opc = { ...S.cfg.mensajes };
  aplicarApariencia();
  toast('Aplicación restablecida');
  irA('nueva');
}

// =====================================================================
// PWA: service worker y actualizaciones
// =====================================================================
let registroSW = null;
async function registrarSW() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  try {
    registroSW = await navigator.serviceWorker.register('sw.js');
    const avisar = (w) => { S.actualizacion = w; if (S.tab !== 'nueva' || !S.sesion.items.length) render(); else render(); };
    if (registroSW.waiting && navigator.serviceWorker.controller) avisar(registroSW.waiting);
    registroSW.addEventListener('updatefound', () => {
      const w = registroSW.installing;
      w?.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) avisar(w);
      });
    });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') registroSW.update().catch(() => {}); });
  } catch (e) {
    console.warn('Service worker no registrado:', e.message);
  }
}

let recargando = false;
function aplicarActualizacion() {
  const w = S.actualizacion;
  if (!w) return;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (recargando) return;
    recargando = true;
    location.reload();
  });
  w.postMessage({ tipo: 'SKIP_WAITING' });
}

// =====================================================================
// Inicio
// =====================================================================
async function iniciar() {
  S.cfg = migrarConfig(await db.leerKV('config'));
  await guardarConfig();
  S.opc = { ...S.cfg.mensajes };
  S.regs = await db.listarReservas();
  aplicarApariencia();
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', aplicarApariencia);
  document.querySelectorAll('#tabs .tab').forEach((b) => b.addEventListener('click', () => irA(b.dataset.tab)));
  // Teclado móvil: ocultar la barra inferior mientras se escribe
  if (matchMedia('(pointer: coarse)').matches) {
    document.addEventListener('focusin', (e) => { if (e.target.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, select')) document.body.classList.add('teclado'); });
    document.addEventListener('focusout', () => setTimeout(() => { if (!document.activeElement?.matches?.('input, textarea, select')) document.body.classList.remove('teclado'); }, 50));
  }
  irA('nueva');
  S.persistente = await db.solicitarPersistencia();
  registrarSW();
}

iniciar().catch((e) => {
  console.error(e);
  $('#app').textContent = 'Error al iniciar: ' + e.message;
});
