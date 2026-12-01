import { test } from 'node:test';
import assert from 'node:assert/strict';
import { configBase } from '../src/core/config.js';
import { calcular, tarifaIndividualHotel } from '../src/core/tarifas.js';
import { reservaVacia, pasajeroVacio } from '../src/core/reconocimiento.js';
import { clonar } from '../src/core/texto.js';

const cfg = configBase();
const T = cfg.tarifario;
const hotel = cfg.establecimientos.find((e) => e.id === 'hotel8');
const cab = cfg.establecimientos.find((e) => e.id === 'complejo22');

function res(datos) {
  return { ...reservaVacia(), ingreso: '2027-01-10', egreso: '2027-01-15', ...datos };
}

test('Matriz de bonificaciones por edad (hoteles)', () => {
  const casos = [
    // [categoria, edad, esperado]
    ['uatre', 0, 0], ['uatre', 2, 0], ['uatre', 3, 0], ['uatre', 4, 0], ['uatre', 5, 4500], ['uatre', 6, 9000], ['uatre', 40, 9000],
    ['cgt', 2, 0], ['cgt', 3, 22500], ['cgt', 5, 22500], ['cgt', 6, 45000],
    ['particular', 2, 0], ['particular', 3, 25000], ['particular', 5, 25000], ['particular', 6, 50000],
    ['cortesia', 30, 0], ['cortesia', 3, 0],
  ];
  for (const [c, e, esp] of casos) assert.equal(tarifaIndividualHotel(T, c, e), esp, `${c} ${e} años`);
});

test('Ejemplo C — reserva tarifada', () => {
  const r = res({ categoria: 'uatre', grupos: [{ cant: 2, categoria: 'uatre' }], adultosDeclarados: 2, pasajeros: [pasajeroVacio({ edad: 5, esMenor: true, categoria: 'uatre' })] });
  const c = calcular(r, hotel, T);
  assert.equal(c.noches, 5);
  assert.equal(c.diario, 22500);
  assert.equal(c.importe, 112500);
  assert.equal(c.estado, 'ok');
});

test('Ejemplo D — cabaña: los pasajeros no multiplican', () => {
  const r = res({ categoria: 'uatre', totalDeclarado: 4, cantidadCabanas: 1, ingreso: '2027-01-10', egreso: '2027-01-17' });
  const c = calcular(r, cab, T);
  assert.equal(c.noches, 7);
  assert.equal(c.diario, 45000);
  assert.equal(c.importe, 315000);
  assert.equal(c.estado, 'ok');
});

test('Cabañas: tarifas por categoría y sin descuento por edad', () => {
  for (const [cat, t] of [['uatre', 45000], ['cgt', 100000], ['particular', 150000]]) {
    const r = res({ categoria: cat, cantidadCabanas: 2, pasajeros: [pasajeroVacio({ nombre: 'Ana', edad: 3, categoria: cat })] });
    assert.equal(calcular(r, cab, T).importe, 2 * t * 5);
  }
});

test('Capacidad superior a cinco pasajeros por cabaña', () => {
  const r = res({ categoria: 'uatre', totalDeclarado: 6, cantidadCabanas: 1 });
  const c = calcular(r, cab, T);
  assert.ok(c.avisos.some((a) => /Capacidad superada/.test(a)));
  assert.equal(c.importe, 225000); // se calcula igual, con advertencia
});

test('Cortesía = $0', () => {
  const r = res({ categoria: 'cortesia', pasajeros: [pasajeroVacio({ nombre: 'Ana' })] });
  const c = calcular(r, hotel, T);
  assert.equal(c.estado, 'cortesia');
  assert.equal(c.importe, 0);
});

test('Sin categoría no se aplica ninguna automáticamente', () => {
  const r = res({ pasajeros: [pasajeroVacio({ nombre: 'Ana', edad: 30 })] });
  const c = calcular(r, hotel, T);
  assert.equal(c.estado, 'incompleto');
  assert.equal(c.importe, null);
});

test('Edad no informada → importe provisorio (no definitivo)', () => {
  const r = res({ categoria: 'particular', pasajeros: [pasajeroVacio({ nombre: 'Ana', categoria: 'particular' })] });
  const c = calcular(r, hotel, T);
  assert.equal(c.estado, 'provisorio');
  assert.equal(c.importe, 250000);
  // confirmado por el usuario
  assert.equal(calcular({ ...r, importeConfirmado: 250000 }, hotel, T).estado, 'ok');
});

test('Categorías mixtas → provisorio hasta confirmar', () => {
  const r = res({ categoria: 'mixta', pasajeros: [pasajeroVacio({ nombre: 'A', edad: 30, categoria: 'uatre' }), pasajeroVacio({ nombre: 'B', edad: 30, categoria: 'cgt' })] });
  const c = calcular(r, hotel, T);
  assert.equal(c.diario, 54000);
  assert.equal(c.estado, 'provisorio');
});

test('Menores CGT y particulares 2, 3 y 5 años', () => {
  for (const [cat, esperado] of [['cgt', 0 + 22500 + 22500], ['particular', 0 + 25000 + 25000]]) {
    const r = res({ categoria: cat, ingreso: '2027-01-10', egreso: '2027-01-11', pasajeros: [2, 3, 5].map((e) => pasajeroVacio({ edad: e, esMenor: true, categoria: cat })) });
    assert.equal(calcular(r, hotel, T).importe, esperado);
  }
});

test('Actualización de tarifas y conservación de tarifas históricas', () => {
  const r = res({ categoria: 'uatre', grupos: [{ cant: 1, categoria: 'uatre' }] });
  const historico = clonar(T);
  const antes = calcular(r, hotel, historico).importe;
  const nuevo = clonar(T);
  nuevo.hotel.uatre = 12000;
  nuevo.id = 'tarifario-2';
  assert.equal(calcular(r, hotel, nuevo).importe, 60000);
  assert.equal(calcular(r, hotel, historico).importe, antes); // la reserva guardada usa su tarifario
  assert.equal(antes, 45000);
});

test('Bonificaciones configurables por porcentaje', () => {
  const t = clonar(T);
  t.bonificaciones.uatre = [{ edadMax: 4, pct: 100 }, { edadMax: 7, pct: 30 }];
  assert.equal(tarifaIndividualHotel(t, 'uatre', 6), 6300);
});

test('Cabaña sin cantidad indicada → se asume 1 y queda provisorio', () => {
  const r = res({ categoria: 'uatre', totalDeclarado: 3 });
  const c = calcular(r, cab, T);
  assert.equal(c.estado, 'provisorio');
  assert.equal(c.importe, 225000);
});
