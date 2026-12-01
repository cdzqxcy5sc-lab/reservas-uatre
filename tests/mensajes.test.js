import { test } from 'node:test';
import assert from 'node:assert/strict';
import { configBase, migrarConfig } from '../src/core/config.js';
import { interpretar } from '../src/core/reconocimiento.js';
import { mensaje, evaluar, mensajeAgrupado, fusionarReservas } from '../src/core/motor.js';
import { renderTexto, generarMensaje } from '../src/core/plantillas.js';
import { estilizar } from '../src/core/unicode.js';
import { crearRespaldo, leerRespaldo, combinarReservas, posiblesDuplicados, exportarCSV, filtrarHistorial } from '../src/core/respaldo.js';

const cfg = configBase();
const hoy = new Date(2026, 11, 1);
const uno = (t) => interpretar(t, cfg, { hoy }).reservas[0];
const A = 'hotel 8 octubre\n1960\nAna Ejemplo\n30123456\nentra 4/12/26\nsale 8/12/26\ncortesia';

test('Ejemplo A — Ejecutivo produce el mensaje esperado', () => {
  const m = mensaje(uno(A), cfg, cfg.plantillas[0]);
  assert.equal(m, [
    '𝗥𝗘𝗦𝗘𝗥𝗩𝗔 #𝟭𝟵𝟲𝟬', '*Hotel 8 de Octubre*, Necochea', '',
    'Titular: Ana Ejemplo, DNI 30.123.456', 'Condición: Cortesía, sin cargo', '',
    'Ingreso: 04/12/2026, 14:00 hs', 'Egreso: 08/12/2026, 10:00 hs', 'Estadía: 4 noches', '', 'Calle 83 N.º 601 · (02262) 491924',
  ].join('\n'));
});

test('Mixta: la condición va junto a cada pasajero', () => {
  const r = uno('Hotel 8\nJuan Pérez uatre\nAna Gómez cgt\nentra 5/1/27 sale 7/1/27');
  const m = mensaje(r, cfg, cfg.plantillas[1]);
  assert.ok(m.includes('Titular: Juan Pérez (Afiliado UATRE)'), m);
  assert.ok(m.includes('Acompañante: Ana Gómez (Afiliado CGT)'), m);
});

test('Las tres plantillas generan mensajes sin variables crudas ni avisos', () => {
  assert.equal(cfg.plantillas.length, 3);
  for (const p of cfg.plantillas) {
    for (const t of [A, 'Juan Pérez', '', 'camping reserva 2050 4 pasajeros uatre 1 cabaña 10 al 17 de enero 2027']) {
      const m = mensaje(uno(t), cfg, p, { ...cfg.mensajes, mostrarImportes: true });
      assert.ok(!/\{\{|\}\}|\[\[|\]\]|[\u0000\u0001]/.test(m), `${p.id}: ${m}`);
      assert.ok(!/no disponible|pendiente de dato|undefined|null|NaN/i.test(m), `${p.id}: ${m}`);
      assert.ok(!/^\s*$\n^\s*$/m.test(m), `${p.id}: líneas vacías dobles`);
    }
  }
});

test('Mensaje incompleto: solo con un nombre', () => {
  const m = mensaje(uno('Juan Pérez'), cfg, cfg.plantillas[0]);
  assert.equal(m, '𝗥𝗘𝗦𝗘𝗥𝗩𝗔\n\nTitular: Juan Pérez');
});

test('Plantilla con variables faltantes oculta líneas, etiquetas y separadores', () => {
  const v = { a: 'X', b: '', separador: '────' };
  const pl = { bloques: [{ texto: '{{separador}}\nA: {{a}}\nB: {{b}}\n[[Seg {{b}}]]\n{{separador}}', visible: true }, { texto: '{{separador}}\n[[{{b}}]]', visible: true }] };
  assert.equal(generarMensaje(pl, v), 'A: X');
  assert.equal(renderTexto('Hola[[ {{a}}]][[ y {{b}}]]!', v), 'Hola X!');
});

test('Importes solo con la opción activa y nunca si son provisorios', () => {
  const C = 'Hotel 8\nreserva 2025\n2 adultos UATRE\nun niño 5 años\nentrada 10/01/2027\nsalida 15/01/2027';
  assert.ok(!mensaje(uno(C), cfg, cfg.plantillas[0]).includes('112.500'));
  assert.ok(mensaje(uno(C), cfg, cfg.plantillas[0], { ...cfg.mensajes, mostrarImportes: true }).includes('$112.500'));
  const prov = uno('Hotel 8 particular Ana Paz entra 5/1/27 sale 7/1/27');
  assert.equal(evaluar(prov, cfg, cfg.tarifario, hoy).calc.estado, 'provisorio');
  assert.ok(!/\$/.test(mensaje(prov, cfg, cfg.plantillas[0], { ...cfg.mensajes, mostrarImportes: true })));
});

test('Ocultar DNI y teléfono', () => {
  const m = mensaje(uno(A), cfg, cfg.plantillas[0], { ...cfg.mensajes, mostrarDni: false, mostrarTelefono: false });
  assert.ok(!m.includes('30.123.456'));
  assert.ok(!m.includes('491924'));
});

test('Estado pendiente no se presenta como confirmado', () => {
  const r = uno('Hotel 8 reserva 9 pendiente Ana Paz');
  for (const p of cfg.plantillas) {
    const m = mensaje(r, cfg, p);
    assert.ok(!/confirmamos|CONFIRMADA/i.test(m), p.id);
  }
});

test('Advertencias nunca aparecen en el mensaje', () => {
  const r = uno('Hotel 8\nAna Paz\ningreso 10/01/2027\negreso 05/01/2027');
  const m = mensaje(r, cfg, cfg.plantillas[1]);
  assert.ok(!/anterior|verific|aviso|falta/i.test(m));
});

test('Saltos de línea y Unicode se conservan', () => {
  const m = mensaje(uno(A), cfg, cfg.plantillas[1]);
  assert.ok(m.includes('🌾'));
  assert.ok(m.includes('\n'));
  assert.equal(estilizar('RESERVA 12', 'negrita-sans'), '𝗥𝗘𝗦𝗘𝗥𝗩𝗔 𝟭𝟮');
  assert.equal(estilizar('RESERVA', 'versalitas'), 'ʀᴇꜱᴇʀᴠᴀ');
});

test('Quitar emojis', () => {
  const m = mensaje(uno(A), cfg, cfg.plantillas[1], { ...cfg.mensajes, quitarEmojis: true });
  assert.ok(!/\p{Extended_Pictographic}/u.test(m), m);
});

test('Exportación y restauración de datos', () => {
  const reg = { id: 'a1', datos: uno(A), creada: '2026-12-01T10:00:00Z', modificada: '2026-12-01T10:00:00Z', calculo: { importe: 0, estado: 'cortesia', noches: 4 } };
  const json = JSON.stringify(crearRespaldo(cfg, [reg]));
  const leido = leerRespaldo(json);
  assert.equal(leido.reservas.length, 1);
  assert.equal(leido.reservas[0].datos.pasajeros[0].dni, '30123456');
  assert.equal(leido.config.establecimientos.length, 3);
  assert.throws(() => leerRespaldo('{"app":"otra"}'), /no es una copia/);
  assert.throws(() => leerRespaldo('no json'), /JSON/);
  const csv = exportarCSV([reg], cfg);
  assert.match(csv, /Ana Ejemplo/);
  assert.match(csv, /30\.123\.456/);
  const comb = combinarReservas([{ ...reg, modificada: '2026-12-02' }], [{ ...reg, id: 'b2' }]);
  assert.equal(comb.length, 2);
});

test('Duplicados: mismo número y establecimiento se detectan, no se sobrescriben', () => {
  const a = { id: 'a', datos: uno(A) };
  const b = { id: 'b', datos: uno(A) };
  const c = { id: 'c', datos: uno('Hotel 8 reserva 777 Luis Díaz') };
  assert.deepEqual(posiblesDuplicados(a, [a, b, c]).map((x) => x.id), ['b']);
});

test('Historial: búsqueda por nombre, DNI y número; filtros', () => {
  const regs = [
    { id: 'a', datos: uno(A), modificada: '2' },
    { id: 'b', datos: uno('medano reserva 50 Luis Díaz 30111222 cgt entra 3/3/27'), modificada: '1' },
  ];
  assert.deepEqual(filtrarHistorial(regs, { texto: 'ejemplo' }).map((r) => r.id), ['a']);
  assert.deepEqual(filtrarHistorial(regs, { texto: '30.111.222' }).map((r) => r.id), ['b']);
  assert.deepEqual(filtrarHistorial(regs, { texto: '1960' }).map((r) => r.id), ['a']);
  assert.deepEqual(filtrarHistorial(regs, { establecimiento: 'medano' }).map((r) => r.id), ['b']);
  assert.deepEqual(filtrarHistorial(regs, { categoria: 'cortesia' }).map((r) => r.id), ['a']);
  assert.deepEqual(filtrarHistorial(regs, { desde: '2027-01-01' }).map((r) => r.id), ['b']);
});

test('Migración de configuración conserva cambios del usuario', () => {
  const vieja = { establecimientos: [{ id: 'x', nombre: 'Nuevo' }], tarifario: { hotel: { uatre: 1 } } };
  const m = migrarConfig(vieja);
  assert.equal(m.establecimientos[0].nombre, 'Nuevo');
  assert.equal(m.establecimientos[0].telefono, '');
  assert.equal(m.tarifario.hotel.uatre, 1);
  assert.equal(m.tarifario.hotel.cgt, 45000);
  assert.equal(m.plantillas.length, 3);
});

test('Migración: quedan las 3 originales actualizadas; las personalizadas se conservan', () => {
  const vieja = configBase();
  vieja.versionPlantillas = 2;
  vieja.plantillas[0].despedida = 'viejo';
  vieja.plantillas.push({ ...vieja.plantillas[0], id: 'p06-atencion', base: true, nombre: 'Atención' });
  vieja.plantillas.push({ ...vieja.plantillas[0], id: 'p-mia', base: false, nombre: 'Mía', despedida: 'mío' });
  vieja.plantillaPredeterminada = 'p06-atencion';
  const m = migrarConfig(vieja);
  assert.deepEqual(m.plantillas.map((p) => p.id), ['p01-ejecutivo', 'p02-institucional', 'p03-boutique', 'p-mia']);
  assert.equal(m.plantillas[0].despedida, '');
  assert.equal(m.plantillaPredeterminada, 'p01-ejecutivo');
});

test('Varios números de reserva en una línea → un mensaje con todos', () => {
  const r = uno('Hotel 8\nreservas 1960 y 1961\nAna Paz\nLuis Díaz\nentra 4/12/26 sale 8/12/26\ncortesia');
  assert.equal(r.numero, '1960 / 1961');
  const m = mensaje(r, cfg, cfg.plantillas[0]);
  assert.ok(m.includes('𝗥𝗘𝗦𝗘𝗥𝗩𝗔𝗦 #𝟭𝟵𝟲𝟬 · #𝟭𝟵𝟲𝟭'), m);
  assert.ok(mensaje(r, cfg, cfg.plantillas[2]).includes('𝑹𝒆𝒔𝒆𝒓𝒗𝒂𝒔 #𝟏𝟗𝟔𝟎 · #𝟏𝟗𝟔𝟏'));
  assert.ok(mensaje(r, cfg, cfg.plantillas[1]).includes('🔖 Números de reserva: *1960 · 1961*'));
  assert.equal(uno('reserva 2025, 2 adultos uatre').numero, '2025');
  assert.equal(uno('nr 10/11/12').numero !== undefined, true);
});

test('Reservas separadas de la misma estadía se unen en un solo mensaje', () => {
  const rs = interpretar('Hotel 8\nreserva 100\nAna Paz\nentra 5/1/27 sale 8/1/27 uatre\n\nreserva 101\nLuis Díaz\nentra 5/1/27 sale 8/1/27 uatre', cfg, { hoy }).reservas;
  assert.equal(rs.length, 2);
  const f = fusionarReservas(rs);
  assert.equal(f.numero, '100 / 101');
  assert.deepEqual(f.pasajeros.map((p) => [p.nombre, p.titular]), [['Ana Paz', true], ['Luis Díaz', false]]);
  const g = mensajeAgrupado(rs.map((datos) => ({ datos })), cfg, cfg.plantillas[0]);
  assert.ok(g.unificado);
  assert.equal((g.texto.match(/Hotel 8 de Octubre/g) || []).length, 1);
  assert.ok(g.texto.includes('Ana Paz') && g.texto.includes('Luis Díaz'));
  // distinta estadía → uno debajo del otro
  rs[1].egreso = '2027-01-09';
  assert.equal(mensajeAgrupado(rs.map((datos) => ({ datos })), cfg, cfg.plantillas[0]).unificado, false);
});

test('Alojamiento solo para bungalows del 22 de Agosto', () => {
  const h = uno('hotel 8\nreserva 5\nAna Paz\nhab 12 matrimonial\nentra 4/12/26 sale 8/12/26 cortesia');
  for (const p of cfg.plantillas) assert.ok(!/Alojamiento|matrimonial|Hab\. 12/i.test(mensaje(h, cfg, p)), p.id);
  const c = uno('bungalows\nreserva 9\nAna Paz\n2 bungalows uatre\nentra 4/1/27 sale 6/1/27');
  assert.equal(c.establecimientoId, 'complejo22');
  assert.equal(c.cantidadCabanas, 2);
  assert.ok(mensaje(c, cfg, cfg.plantillas[1]).includes('🏡 Alojamiento: 2 bungalows'));
  assert.equal(evaluar(c, cfg, cfg.tarifario, hoy).calc.importe, 2 * 45000 * 2);
});
