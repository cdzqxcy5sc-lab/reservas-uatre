// Validación: combina avisos del reconocimiento, del cálculo y reglas de negocio.
// Los avisos se muestran SOLO en la app; nunca en el mensaje.
import { noches, numeroDia, hoyISO } from './fechas.js';

export function validar(r, est, calc, hoy = new Date()) {
  const avisos = [...(r.avisos || [])];
  const add = (nivel, campo, msg) => {
    if (!avisos.some((a) => a.msg === msg)) avisos.push({ nivel, campo, msg });
  };
  if (!r.establecimientoId) add('faltante', 'establecimiento', 'Establecimiento no identificado.');
  if (!r.pasajeros.some((p) => p.nombre)) add('faltante', 'pasajeros', 'Sin nombre de pasajero.');
  if (!r.ingreso) add('faltante', 'ingreso', 'Sin fecha de ingreso.');
  if (!r.egreso) add('faltante', 'egreso', 'Sin fecha de egreso.');
  if (!r.categoria) add('faltante', 'categoria', 'Sin categoría tarifaria.');
  if (!r.numero) add('faltante', 'numero', 'Sin número de reserva.');
  const n = noches(r.ingreso, r.egreso);
  if (n != null && n <= 0) add('contradiccion', 'egreso', 'El egreso es anterior o igual al ingreso.');
  if (n != null && n > 60) add('ambiguo', 'egreso', `Estadía de ${n} noches: verificá las fechas.`);
  if (r.ingreso && numeroDia(r.ingreso) < numeroDia(hoyISO(hoy))) add('info', 'ingreso', 'La fecha de ingreso ya pasó.');
  for (const p of r.pasajeros) {
    if (p.dni && !/^\d{7,8}$/.test(p.dni)) add('ambiguo', 'dni', `DNI ${p.dni} con cantidad de dígitos inusual. No se modificó.`);
    if (p.esMenor && p.edad == null && est?.tipoTarifa === 'hotel') add('ambiguo', 'pasajeros', 'Hay un menor sin edad: indicála para aplicar la bonificación.');
    if (p.edad != null && (p.edad < 0 || p.edad > 110)) add('contradiccion', 'pasajeros', `Edad ${p.edad} fuera de rango.`);
  }
  const conNombre = r.pasajeros.filter((p) => p.nombre).length;
  if (r.totalDeclarado && conNombre > r.totalDeclarado) add('contradiccion', 'pasajeros', `Se indicaron ${r.totalDeclarado} pasajeros pero hay ${conNombre} nombres.`);
  const dnis = r.pasajeros.map((p) => p.dni).filter(Boolean);
  if (new Set(dnis).size !== dnis.length) add('contradiccion', 'dni', 'Hay un DNI repetido entre pasajeros.');
  if (r.mascotas && est?.admiteMascotas === false) add('contradiccion', 'mascotas', `${est.nombre} no admite mascotas.`);
  if (r.estado === 'cancelada') add('info', 'estado', 'La reserva está marcada como cancelada.');
  if (r.estado === 'pendiente') add('info', 'estado', 'La reserva está marcada como pendiente.');
  if (est?.tipoTarifa === 'cabana' && est.unidades && r.cantidadCabanas > est.unidades) add('contradiccion', 'cabanas', `El complejo tiene ${est.unidades} bungalows.`);
  if (calc) {
    for (const a of calc.avisos) add(a.startsWith('Capacidad superada') ? 'contradiccion' : 'ambiguo', 'importe', a);
    if (calc.estado === 'incompleto' && calc.faltantes.length) add('info', 'importe', `Importe no calculado: falta ${calc.faltantes.join(', ')}.`);
  }
  const orden = { contradiccion: 0, faltante: 1, ambiguo: 2, info: 3 };
  avisos.sort((a, b) => orden[a.nivel] - orden[b.nivel]);
  return avisos;
}

export function esIncompleta(avisos) {
  return avisos.some((a) => a.nivel === 'faltante' || a.nivel === 'contradiccion');
}
