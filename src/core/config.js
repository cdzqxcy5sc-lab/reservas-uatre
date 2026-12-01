// Configuración predeterminada y migraciones de esquema.
import { clonar } from './texto.js';
import { PLANTILLAS_BASE, VERSION_PLANTILLAS } from './plantillas.js';

export const ESQUEMA_CONFIG = 1;

export { CATEGORIAS, etiquetaCategoria } from './categorias.js';

export const ESTABLECIMIENTOS_BASE = [
  {
    id: 'hotel8',
    nombre: 'Hotel 8 de Octubre',
    alias: ['Hotel 8', '8 de Octubre', 'Hotel Ocho', 'Ocho de Octubre', 'Hotel 8 Octubre', 'Hotel 8 de Octubre'],
    direccion: 'Calle 83 N.º 601',
    referencia: 'Av. 10 y calle 83',
    localidad: 'Necochea',
    provincia: 'Buenos Aires',
    telefono: '(02262) 491924',
    ingresoDesde: '14:00',
    ingresoHasta: '',
    egreso: '10:00',
    tipoTarifa: 'hotel',
    unidades: null,
    capacidadUnidad: null,
    admiteMascotas: null,
    condiciones: '',
    ubicacion: '',
    emoji: '🏨',
  },
  {
    id: 'medano',
    nombre: 'Hotel Médano Blanco',
    alias: ['Médano', 'Medano', 'Médano Blanco', 'Hotel Médano', 'MB', 'Hotel Médano Blanco'],
    direccion: 'Av. 10 y calle 85',
    referencia: '',
    localidad: 'Necochea',
    provincia: 'Buenos Aires',
    telefono: '(02262) 423394',
    ingresoDesde: '14:00',
    ingresoHasta: '',
    egreso: '10:00',
    tipoTarifa: 'hotel',
    unidades: null,
    capacidadUnidad: null,
    admiteMascotas: null,
    condiciones: '',
    ubicacion: '',
    emoji: '🏨',
  },
  {
    id: 'complejo22',
    nombre: 'Complejo Turístico Recreativo 22 de Agosto',
    alias: ['Camping', 'Camping 22', 'Complejo 22', '22 de Agosto', 'Cabañas', 'Bungalows', 'Bungalow', 'Complejo 22 de Agosto'],
    direccion: 'Parque Miguel Lillo, km 5',
    referencia: '',
    localidad: 'Necochea',
    provincia: 'Buenos Aires',
    telefono: '(02262) 491924',
    ingresoDesde: '14:00',
    ingresoHasta: '19:00',
    egreso: '10:00',
    tipoTarifa: 'cabana',
    unidades: 30,
    capacidadUnidad: 5,
    admiteMascotas: false,
    condiciones: 'No admite mascotas.',
    ubicacion: '',
    emoji: '🏕',
  },
];

export function establecimientoVacio() {
  return {
    id: '', nombre: '', alias: [], direccion: '', referencia: '', localidad: '', provincia: '',
    telefono: '', ingresoDesde: '', ingresoHasta: '', egreso: '', tipoTarifa: 'hotel',
    unidades: null, capacidadUnidad: null, admiteMascotas: null, condiciones: '', ubicacion: '', emoji: '🏨',
  };
}

export const TARIFARIO_BASE = {
  id: 'tarifario-inicial',
  vigenteDesde: '2026-12-01',
  moneda: 'ARS',
  hotel: { uatre: 9000, cgt: 45000, particular: 50000, cortesia: 0 },
  cabana: { uatre: 45000, cgt: 100000, particular: 150000, cortesia: 0 },
  // Bonificaciones por edad (solo hoteles). Se aplica la primera regla cuya edadMax >= edad.
  bonificaciones: {
    uatre: [{ edadMax: 4, pct: 100 }, { edadMax: 5, pct: 50 }],
    cgt: [{ edadMax: 2, pct: 100 }, { edadMax: 5, pct: 50 }],
    particular: [{ edadMax: 2, pct: 100 }, { edadMax: 5, pct: 50 }],
    cortesia: [{ edadMax: 200, pct: 100 }],
  },
};

export const MENSAJES_BASE = {
  formatoHora: 'hhmm_hs', // 'hhmm_hs' 14:00 hs | 'hh_hs' 14 hs | 'hhmm' 14:00
  diaSemana: 'no', // 'no' | 'corto' | 'largo'
  mostrarDni: true,
  mostrarImportes: false,
  mostrarTelefono: true,
  mostrarAlojamiento: true,
  quitarEmojis: false,
};

export function configBase() {
  return {
    esquema: ESQUEMA_CONFIG,
    establecimientos: clonar(ESTABLECIMIENTOS_BASE),
    tarifario: clonar(TARIFARIO_BASE),
    plantillas: clonar(PLANTILLAS_BASE),
    plantillaPredeterminada: PLANTILLAS_BASE[0].id,
    versionPlantillas: VERSION_PLANTILLAS,
    mensajes: clonar(MENSAJES_BASE),
    apariencia: { tema: 'auto', tamano: 100 },
  };
}

/** Completa una configuración guardada con valores nuevos sin pisar lo editado por el usuario. */
export function migrarConfig(cfg) {
  const base = configBase();
  if (!cfg || typeof cfg !== 'object') return base;
  const out = { ...base, ...cfg };
  out.mensajes = { ...base.mensajes, ...(cfg.mensajes || {}) };
  out.apariencia = { ...base.apariencia, ...(cfg.apariencia || {}) };
  out.tarifario = { ...base.tarifario, ...(cfg.tarifario || {}) };
  out.tarifario.hotel = { ...base.tarifario.hotel, ...(cfg.tarifario?.hotel || {}) };
  out.tarifario.cabana = { ...base.tarifario.cabana, ...(cfg.tarifario?.cabana || {}) };
  out.tarifario.bonificaciones = { ...base.tarifario.bonificaciones, ...(cfg.tarifario?.bonificaciones || {}) };
  if (!Array.isArray(out.establecimientos) || !out.establecimientos.length) out.establecimientos = base.establecimientos;
  out.establecimientos = out.establecimientos.map((e) => ({ ...establecimientoVacio(), ...e }));
  // v1.1.6: el 22 de Agosto también se reconoce por "bungalow(s)"
  const c22 = out.establecimientos.find((e) => e.id === 'complejo22');
  if (c22) for (const a of ['Bungalows', 'Bungalow']) if (!(c22.alias || []).includes(a)) c22.alias = [...(c22.alias || []), a];
  if (!Array.isArray(out.plantillas) || !out.plantillas.length) out.plantillas = base.plantillas;
  // Actualiza las plantillas originales cuando cambia su versión (las personalizadas no se tocan)
  if ((cfg.versionPlantillas || 1) < VERSION_PLANTILLAS) {
    out.plantillas = out.plantillas
      .filter((p) => !p.base || PLANTILLAS_BASE.some((b) => b.id === p.id))
      .map((p) => (p.base ? clonar(PLANTILLAS_BASE.find((b) => b.id === p.id)) : p));
    out.versionPlantillas = VERSION_PLANTILLAS;
  }
  // Agrega plantillas base nuevas que no existan
  for (const p of base.plantillas) if (!out.plantillas.some((x) => x.id === p.id)) out.plantillas.push(p);
  if (!out.plantillas.some((p) => p.id === out.plantillaPredeterminada)) out.plantillaPredeterminada = out.plantillas[0].id;
  out.esquema = ESQUEMA_CONFIG;
  return out;
}
