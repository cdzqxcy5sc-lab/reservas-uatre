import { test } from 'node:test';
import assert from 'node:assert/strict';
import { configBase } from '../src/core/config.js';
import { interpretar } from '../src/core/reconocimiento.js';
import { evaluar } from '../src/core/motor.js';

const cfg = configBase();
const hoy = new Date(2026, 11, 1); // 01/12/2026
const uno = (t, opc = {}) => interpretar(t, cfg, { hoy, ...opc }).reservas[0];
const avisos = (r) => evaluar(r, cfg, cfg.tarifario, hoy).avisos.map((a) => a.msg).join(' | ');

test('Ejemplo A — reserva completa', () => {
  const r = uno('hotel 8 octubre\n1960\nAna Ejemplo\n30123456\nentra 4/12/26\nsale 8/12/26\ncortesia');
  assert.equal(r.establecimientoId, 'hotel8');
  assert.equal(r.numero, '1960');
  assert.equal(r.pasajeros.length, 1);
  assert.equal(r.pasajeros[0].nombre, 'Ana Ejemplo');
  assert.equal(r.pasajeros[0].dni, '30123456');
  assert.equal(r.ingreso, '2026-12-04');
  assert.equal(r.egreso, '2026-12-08');
  assert.equal(r.categoria, 'cortesia');
});

test('Texto completamente desordenado en una sola línea', () => {
  const r = uno('cortesia sale 8/12/26 Ana Ejemplo dni 30.123.456 reserva 1960 entra 4/12/26 hotel 8 de octubre');
  assert.equal(r.numero, '1960');
  assert.equal(r.establecimientoId, 'hotel8');
  assert.equal(r.pasajeros[0].nombre, 'Ana Ejemplo');
  assert.equal(r.pasajeros[0].dni, '30123456');
  assert.equal(r.ingreso, '2026-12-04');
  assert.equal(r.egreso, '2026-12-08');
  assert.equal(r.categoria, 'cortesia');
});

test('Errores ortográficos, mayúsculas y acentos', () => {
  const r = uno('MEDANO\nJUAN PEREZ\nINGRESO 15/12/2026\nCORTESIA');
  assert.equal(r.establecimientoId, 'medano');
  assert.equal(r.pasajeros[0].nombre, 'Juan Perez'); // solo ajuste de mayúsculas, sin agregar tildes
  assert.equal(r.categoria, 'cortesia');
  const r2 = uno('Hotel Médano\nentrada 3/1/2027 salida 5/1/2027\nAna Gomez particulares');
  assert.equal(r2.establecimientoId, 'medano');
  assert.equal(r2.categoria, 'particular');
});

test('Abreviaturas: NR, #, partic., check-in/out', () => {
  const r = uno('NR 345 MB\nPedro Ruiz partic.\ncheck-in 2/2/27 check-out 4/2/27');
  assert.equal(r.numero, '345');
  assert.equal(r.establecimientoId, 'medano');
  assert.equal(r.categoria, 'particular');
  assert.equal(r.ingreso, '2027-02-02');
  assert.equal(r.egreso, '2027-02-04');
  assert.equal(uno('#88 camping').numero, '88');
});

test('DNI con y sin puntos o espacios; no se completan dígitos', () => {
  assert.equal(uno('Ana Paz 30.123.456').pasajeros[0].dni, '30123456');
  assert.equal(uno('Ana Paz 30 123 456').pasajeros[0].dni, '30123456');
  assert.equal(uno('Ana Paz DNI 7.123.456').pasajeros[0].dni, '7123456');
  const r = uno('Ana Paz DNI 123456');
  assert.equal(r.pasajeros[0].dni, '123456');
  assert.match(avisos(r), /dígitos inusual/);
});

test('Datos incompletos: solo un nombre', () => {
  const r = uno('Juan Pérez');
  assert.equal(r.pasajeros[0].nombre, 'Juan Pérez');
  assert.equal(r.establecimientoId, null);
  assert.match(avisos(r), /Establecimiento no identificado/);
});

test('Ejemplo B — reserva incompleta', () => {
  const r = uno('medano blanco\nJuan Pérez\ningreso 15/12/2026\ncortesia');
  assert.equal(r.establecimientoId, 'medano');
  assert.equal(r.ingreso, '2026-12-15');
  assert.equal(r.egreso, null);
  assert.equal(r.numero, null);
});

test('Fechas incompletas: falta el año → sugerencia con aviso', () => {
  const r = uno('hotel 8\nentrada 4/12 salida 8/12\nAna Paz');
  assert.equal(r.ingreso, '2026-12-04');
  assert.equal(r.egreso, '2026-12-08');
  assert.ok(r.ingresoAnioInferido);
  assert.match(avisos(r), /año de ingreso no estaba indicado/);
  // Fecha que ya pasó hace más de 60 días → año siguiente
  const r2 = uno('entrada 10/02 salida 12/02');
  assert.equal(r2.ingreso, '2027-02-10');
});

test('Formatos de fecha', () => {
  assert.equal(uno('entra 04/12/2026').ingreso, '2026-12-04');
  assert.equal(uno('entra 4-12-2026').ingreso, '2026-12-04');
  assert.equal(uno('llega 4 de diciembre de 2026').ingreso, '2026-12-04');
  const r = uno('del 4 al 8 de diciembre');
  assert.equal(r.ingreso, '2026-12-04');
  assert.equal(r.egreso, '2026-12-08');
  const r2 = uno('Entrada 4/12, salida 8/12');
  assert.equal(r2.ingreso, '2026-12-04');
  assert.equal(r2.egreso, '2026-12-08');
});

test('Fechas contradictorias: egreso anterior al ingreso', () => {
  const r = uno('hotel 8\nAna Paz\ningreso 10/01/2027\negreso 05/01/2027');
  assert.match(avisos(r), /egreso es anterior/);
  assert.equal(evaluar(r, cfg, cfg.tarifario, hoy).calc.noches, null);
});

test('Fecha inexistente no se inventa', () => {
  const r = uno('ingreso 31/02/2027');
  assert.equal(r.ingreso, null);
  assert.match(avisos(r), /no existe/);
});

test('Cambio de mes y de año', () => {
  const r = uno('del 30 de noviembre al 2 de diciembre de 2027');
  assert.equal(r.ingreso, '2027-11-30');
  assert.equal(r.egreso, '2027-12-02');
  assert.equal(evaluar(r, cfg, cfg.tarifario, hoy).calc.noches, 2);
  const r2 = uno('entrada 30/12/2026 salida 3/1');
  assert.equal(r2.egreso, '2027-01-03');
  assert.equal(evaluar(r2, cfg, cfg.tarifario, hoy).calc.noches, 4);
});

test('Año bisiesto', () => {
  const r = uno('entrada 28/02/2028 salida 01/03/2028');
  assert.equal(evaluar(r, cfg, cfg.tarifario, hoy).calc.noches, 2);
  assert.equal(uno('entrada 29/02/2028').ingreso, '2028-02-29');
  assert.equal(uno('entrada 29/02/2027').ingreso, null);
});

test('Reservas sin número, sin establecimiento, sin categoría', () => {
  const r = uno('Ana Paz\nentra 5/1/27 sale 7/1/27');
  assert.equal(r.numero, null);
  assert.equal(r.establecimientoId, null);
  assert.equal(r.categoria, null);
  assert.equal(evaluar(r, cfg, cfg.tarifario, hoy).calc.estado, 'incompleto');
});

test('Múltiples pasajeros con DNI y edades', () => {
  const r = uno('Hotel 8\nJuan Pérez 30111222\nMaría Gómez 31222333\nTomás Pérez 8 años\nuatre');
  assert.equal(r.pasajeros.length, 3);
  assert.deepEqual(r.pasajeros.map((p) => p.dni), ['30111222', '31222333', null]);
  assert.equal(r.pasajeros[2].edad, 8);
  assert.ok(r.pasajeros[0].titular);
  assert.ok(r.pasajeros.every((p) => p.categoria === 'uatre'));
});

test('Nombre y DNI en líneas separadas se asocian', () => {
  const r = uno('Ana Ejemplo\n30123456\nLuis Díaz\n30111222');
  assert.equal(r.pasajeros[0].dni, '30123456');
  assert.equal(r.pasajeros[1].dni, '30111222');
});

test('Múltiples reservas en un mismo texto', () => {
  const t = 'Hotel 8\nreserva 100\nAna Paz 30111222\nentra 5/1/27 sale 8/1/27\nuatre\n\nreserva 101 medano\nLuis Díaz\nentra 6/1/27 sale 9/1/27\ncgt';
  const rs = interpretar(t, cfg, { hoy }).reservas;
  assert.equal(rs.length, 2);
  assert.equal(rs[0].numero, '100');
  assert.equal(rs[0].establecimientoId, 'hotel8');
  assert.equal(rs[0].pasajeros[0].nombre, 'Ana Paz');
  assert.equal(rs[1].numero, '101');
  assert.equal(rs[1].establecimientoId, 'medano');
  assert.equal(rs[1].pasajeros[0].nombre, 'Luis Díaz');
  assert.equal(rs[1].categoria, 'cgt');
});

test('Varias reservas sin separación: se avisa para verificar asignación', () => {
  const rs = interpretar('reserva 1 Ana Paz\nreserva 2 Luis Díaz', cfg, { hoy }).reservas;
  assert.equal(rs.length, 2);
  assert.ok(rs[1].avisos.some((a) => /verificá a qué reserva/.test(a.msg)));
});

test('Categorías mixtas se detectan', () => {
  const r = uno('Hotel 8\nJuan Pérez uatre\nAna Gómez cgt\nentra 5/1/27 sale 7/1/27');
  assert.equal(r.categoria, 'mixta');
  assert.equal(r.pasajeros[0].categoria, 'uatre');
  assert.equal(r.pasajeros[1].categoria, 'cgt');
});

test('Ejemplo C y D reconocidos', () => {
  const c = uno('Hotel 8\nreserva 2025\n2 adultos UATRE\nun niño 5 años\nentrada 10/01/2027\nsalida 15/01/2027');
  assert.equal(c.adultosDeclarados, 2);
  assert.equal(c.pasajeros[0].edad, 5);
  const d = uno('camping\nreserva 2050\n4 pasajeros uatre\n1 cabaña\n10 al 17 de enero 2027');
  assert.equal(d.establecimientoId, 'complejo22');
  assert.equal(d.totalDeclarado, 4);
  assert.equal(d.cantidadCabanas, 1);
  assert.equal(d.ingreso, '2027-01-10');
  assert.equal(d.egreso, '2027-01-17');
});

test('Teléfono del pasajero se descarta y no reemplaza al del establecimiento', () => {
  const r = uno('Hotel 8\nAna Paz cel 2262 512345\nentra 5/1/27');
  assert.equal(r.pasajeros[0].nombre, 'Ana Paz');
  assert.equal(r.pasajeros[0].dni, null);
  assert.ok(r.avisos.some((a) => /teléfono personal/.test(a.msg)));
});

test('"22 de agosto" como fecha o como complejo según contexto', () => {
  assert.equal(uno('22 de agosto\nAna Paz').establecimientoId, 'complejo22');
  const r = uno('Hotel 8\nentrada 22 de agosto de 2027');
  assert.equal(r.establecimientoId, 'hotel8');
  assert.equal(r.ingreso, '2027-08-22');
});

test('Estado pendiente / cancelado, habitación, tipo, observaciones', () => {
  const r = uno('Hotel 8 reserva 5 pendiente\nAna Paz\nhab 12 matrimonial\nobs: llega tarde');
  assert.equal(r.estado, 'pendiente');
  assert.equal(r.habitacion, '12');
  assert.equal(r.alojamiento, 'Matrimonial');
  assert.equal(r.observaciones, 'llega tarde');
  assert.equal(uno('reserva 7 cancelada').estado, 'cancelada');
});

test('Bebé en meses = 0 años', () => {
  const r = uno('Hotel 8 uatre\nAna Paz\nbebé 8 meses');
  const bebe = r.pasajeros.find((p) => p.esMenor);
  assert.equal(bebe.edad, 0);
});

test('Fecha de nacimiento calcula la edad al ingreso', () => {
  const r = uno('Hotel 8 uatre\nentrada 10/01/2027\nTomás Paz nacimiento 15/01/2022');
  assert.equal(r.pasajeros[0].fechaNac, '2022-01-15');
  assert.equal(r.pasajeros[0].edad, 4);
});

test('Monto total expreso se respeta', () => {
  const r = uno('Hotel 8 Ana Paz particular entra 5/1/27 sale 7/1/27 total $120.000');
  assert.equal(r.importeManual, 120000);
  const ev = evaluar(r, cfg, cfg.tarifario, hoy);
  assert.equal(ev.calc.estado, 'manual');
  assert.equal(ev.calc.importe, 120000);
});

test('Rótulos como "Números" o "Pasajeros:" no se toman como nombres', () => {
  const r = uno('hotel 8\nNúmeros\nÁvila Karina Haydee\nPérez Ana\nTitulares:\nentra 4/12/26 sale 8/12/26');
  assert.deepEqual(r.pasajeros.map((p) => p.nombre), ['Ávila Karina Haydee', 'Pérez Ana']);
});

test('Dirección, localidad y rótulos con cantidad no quedan como texto no interpretado', () => {
  const r = uno('hotel 8 de octubre\n-Calle 83 n 601- Necochea\nreservas 1960 y 1961\nKarina Haydee Ávila 30621691\nPasajeras: 2\n4 noches\nentra 4/12/26 sale 8/12/26\ncortesia');
  assert.deepEqual(r.noInterpretado, []);
  assert.equal(r.totalDeclarado, 2);
  assert.ok(!r.avisos.some((a) => /noches/.test(a.msg)));
  const r2 = uno('hotel 8\n3 noches\nentra 4/12/26 sale 8/12/26');
  assert.ok(r2.avisos.some((a) => /3 noches pero las fechas dan 4/.test(a.msg)));
});

test('"Alojamiento: Bungalow" no es un pasajero y cuenta 1 bungalow; rango 23/01 al 30/01', () => {
  const r = uno('22 de agosto\nReserva 1470\nDario Petrochi\nAlojamiento: Bungalow\nuatre\n23/01 al 30/01');
  assert.deepEqual(r.pasajeros.map((p) => p.nombre), ['Dario Petrochi']);
  assert.equal(r.cantidadCabanas, 1);
  assert.equal(r.ingreso, '2027-01-23');
  assert.equal(r.egreso, '2027-01-30');
  assert.deepEqual(r.noInterpretado, []);
});
