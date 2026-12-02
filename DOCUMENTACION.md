# Documentación técnica — Reservas UATRE v1.0.5

## 1. Stack y justificación

| Elección | Motivo |
|---|---|
| JavaScript (módulos ES) sin framework ni build | Cero dependencias, nada que compilar ni actualizar; se edita y publica directamente. React/Vite/TypeScript no aportan lo suficiente para 4 pantallas y agregarían cadena de build y paquetes. |
| JSDoc en lugar de TypeScript | Misma documentación de tipos sin compilación. |
| IndexedDB | Almacenamiento local estructurado, más capacidad que localStorage. |
| Service worker propio (~50 líneas) | Caché offline y actualizaciones controladas sin librerías. |
| `node:test` | Pruebas sin instalar nada (Node 18+). |

## 2. Arquitectura (módulos independientes)

```
texto ──► reconocimiento.js ──► datos de reserva ──► tarifas.js ──► cálculo
                                       │                  │
                                       └──► validacion.js ◄┘ ──► avisos (solo UI)
                                       └──► plantillas.js ──► mensaje WhatsApp
```
- Reconocimiento no conoce tarifas ni mensajes.
- Tarifas no conoce texto ni plantillas.
- Plantillas solo recibe variables ya calculadas; cambiar estilos nunca modifica datos.
- `motor.js` es la única fachada que los une. `src/core/` no usa DOM.

## 3. Modelo de datos

**Reserva (datos)**: `numero, numeroConfianza, estado (confirmada|pendiente|cancelada|null), establecimientoId, establecimientoConfianza (alta|media|manual), categoria (uatre|cgt|particular|cortesia|mixta|null), pasajeros[], grupos[] (adultos declarados por categoría), adultosDeclarados, menoresDeclarados, totalDeclarado, ingreso/egreso (AAAA-MM-DD), ingresoAnioInferido, egresoAnioInferido, horaIngreso, horaEgreso, alojamiento, habitacion, cantidadCabanas, cantidadHabitaciones, tarifaInformada {tipo, monto}, importeManual, importeConfirmado, mascotas, observaciones, noInterpretado[], avisos[]`.

**Pasajero**: `id, nombre, dni (solo dígitos), edad, fechaNac, categoria, titular, esMenor`.

**Registro guardado** (IndexedDB `reservas`): `id, datos, creada, modificada, tarifarioUsado (copia completa), calculo {estado, importe, diario, noches, detalle}, plantillaId, mensaje, mensajeEditado, incompleta`. No se guarda el texto original pegado (puede contener teléfonos u otros datos innecesarios).

**Configuración** (IndexedDB `kv/config`, con `esquema` para migraciones): establecimientos, tarifario `{id, vigenteDesde, hotel{}, cabana{}, bonificaciones{cat:[{edadMax,pct}]}}`, plantillas, plantillaPredeterminada, mensajes, apariencia.

## 4. Motor de reconocimiento

Por línea, en este orden (cada dato reconocido se enmascara para no reutilizarse): observaciones explícitas → teléfonos (se descartan) → establecimientos (alias, longest-match, contexto) → montos → fechas (rangos, numéricas, ISO, textuales; rol por palabra clave previa) → horas → N.º de reserva → cantidades → habitación/cabaña → DNI → edades → categorías/estado/tipo → nombres (texto sobrante, con partículas "de/del/la") → resto a "no interpretado".

Luego asocia por reserva: DNI y edades sueltos al último pasajero sin ese dato; categoría de línea sin persona = categoría de reserva; varias categorías = `mixta`.

Segmentación de varias reservas: un párrafo (separado por línea en blanco) o una línea con un N.º de reserva nuevo abre otra reserva si ya había uno; idem con un establecimiento fuerte. Si la división ocurre dentro de un mismo párrafo, se avisa para verificar la asignación de pasajeros (que puede moverse manualmente).

Niveles de confianza: alias débiles ("Cabañas", "MB"), "8 de Octubre"/"22 de Agosto" sin la palabra hotel/complejo, y números sueltos interpretados como N.º de reserva quedan como "posibles" con aviso.

## 5. Motor tarifario

- Hoteles: `diario = Σ tarifa individual`; tarifa individual = `base[categoría] × (100 − % bonificación por edad)`. `total = diario × noches`.
- Cabañas: `total = cabañas × tarifa[categoría] × noches`; sin descuentos por edad; valida capacidad.
- Cortesía: $0, "Cortesía — Sin cargo".
- Noches: diferencia de fechas de calendario en UTC (sin horas).
- Estados: `ok`, `cortesia`, `manual` (importe escrito por el usuario o "total $X" en el texto), `provisorio` (edad desconocida, categorías mixtas, cabañas no indicadas → requiere "Confirmar importe"), `incompleto` (faltan datos: no se muestra importe).
- El mensaje solo incluye importes con la opción activa y estado `ok`/`manual`.
- Cada reserva guarda copia de su tarifario: cambiar tarifas no recalcula reservas guardadas (botón opcional "Aplicar tarifario vigente").

## 6. Motor de plantillas

`{{variable}}` oculta toda la línea si la variable está vacía. `[[ ... ]]` es un segmento opcional (puede abarcar líneas). Las líneas cuyo único contenido eran segmentos vacíos se eliminan, al igual que separadores huérfanos, separadores iniciales/finales y líneas en blanco dobles. Variables disponibles: ver Plantillas → Editar → Variables.

## 7. Registro de decisiones técnicas

1. **Sin framework ni build** (ver §1).
2. **"Dictar" usa el dictado nativo del teclado** (enfoca el cuadro); no se usa la Web Speech API porque en Safari puede enviar audio a servidores y la especificación pide procesamiento local.
3. **Mayúsculas en nombres**: solo se ajustan si el nombre está todo en minúsculas o todo en mayúsculas ("JUAN PEREZ" → "Juan Perez"). No se agregan tildes ni se corrige ortografía.
4. **Año faltante**: se sugiere el año actual, o el siguiente si la fecha quedó más de 60 días atrás; siempre con aviso.
5. **Pasajeros sin edad en hoteles**: tarifa completa e importe provisorio hasta confirmar.
6. **Cabaña sin cantidad**: se asume 1, provisorio.
7. **"Afiliado" sin más datos** = UATRE (según tabla de equivalencias de la especificación).
8. **Monto sin aclaración** en el texto: se toma como tarifa diaria, con aviso.
9. **Estilos**: desde v1.0.5 quedan tres (Ejecutivo, Institucional UATRE, Boutique). Las plantillas originales se actualizan solas al cambiar `VERSION_PLANTILLAS`; las personalizadas no se tocan.
10. **Estilo Institucional UATRE**: marca "🌾 UATRE" una sola vez arriba (desde v1.0.8 no se repite junto al establecimiento), emoji solo junto al nombre del establecimiento, "🔖 Número de reserva", "🏡 Alojamiento" con ingreso/egreso.
11. **Duplicados**: mismo N.º + establecimiento, o mismo ingreso + algún DNI en común → aviso; nunca se sobrescribe.
12. **Reprocesar el mismo texto** reutiliza el mismo registro (no crea duplicados); "Nueva reserva" inicia uno nuevo.
13. **Teléfonos del pasajero** se detectan y descartan (no se guardan ni se usan).
14. **Content-Security-Policy** estricta: solo recursos propios, sin conexiones externas.

## 8. Pruebas

- `npm test`: 53 pruebas (reconocimiento, fechas, bisiestos, cambios de mes/año, DNI, múltiples pasajeros/reservas, mixtas, cortesías, matriz completa de bonificaciones UATRE/CGT/particular, cabañas, capacidad, tarifas históricas, plantillas con variables faltantes, mensajes incompletos, duplicados, búsqueda, exportación/restauración, migración de configuración).
- `tests/e2e_navegador.py`: 27 verificaciones en Chrome con emulación de iPhone 13 (pegar, procesar, copiar, estilos, edición, historial, persistencia tras recarga, importes, varias reservas, mover pasajeros, editor de plantillas, modo oscuro, copia de seguridad, service worker, **funcionamiento sin conexión**, eliminar y restaurar).

## 9. Limitaciones reales

- **No fue probada en un iPhone real** (el entorno de desarrollo no lo permite). Se probó en Chrome con emulación de iPhone 13. Safari/iOS puede diferir en: hoja de Compartir, permiso de "Pegar", descarga de archivos en modo instalado y selectores de fecha.
- El botón **Pegar** en iOS muestra la burbuja de confirmación del sistema; si se rechaza, hay que pegar manteniendo presionado el cuadro.
- **Almacenamiento**: iOS puede borrar datos de apps web en ciertas circunstancias (poco espacio, borrado de datos de Safari, eliminar el ícono). No hay cifrado ni bloqueo biométrico. Hacer copias periódicas.
- El reconocimiento es por reglas: textos muy ambiguos, nombres de una sola palabra sin contexto, números escritos en letras ("cuarenta y tres millones…") o formatos no previstos pueden quedar sin reconocer o mal asignados; siempre se pueden corregir a mano y quedan listados como "texto no interpretado".
- Los caracteres Unicode estilizados pueden verse mal en dispositivos antiguos y los lectores de pantalla los leen con dificultad (por eso solo se usan en encabezados y existe la opción convencional).
- La exportación CSV usa `;` como separador (Excel en español).

## 10. Propuestas de mejoras futuras (NO implementadas)

- Integración opcional con un modelo de IA para textos muy ambiguos.
- Cifrado local con contraseña de las copias de seguridad.
- Plantillas por establecimiento (plantilla predeterminada distinta para cabañas).
- Recordatorio automático para crear copia de seguridad.
- Importar reservas desde CSV.
- Reconocimiento de números dictados en palabras.
- Estadísticas simples de ocupación (fuera del alcance actual por decisión de la especificación).

## 11. Interfaz simplificada (v1.0.5)

Pantalla principal: entrada → mensaje (con línea de resumen y faltantes) → Copiar/Compartir. El formulario completo de datos, pasajeros e importe queda dentro de "Más datos y edición", cerrado por defecto.

## 12. Varias reservas en un mensaje (v1.0.6)

- "reservas 1960 y 1961" (o "1960, 1961", "1960/1961") en una línea: una sola reserva con varios números; encabezado en plural.
- Varias reservas en bloques separados: si comparten establecimiento, fechas, categoría y estado, la opción "Un solo mensaje con todas las reservas" (activada automáticamente) las une: pasajeros juntos, números juntos y datos comunes una sola vez. Si difieren, van una debajo de la otra en el mismo mensaje.

## 13. Estilos v1.1.0

Usan formatos nativos de WhatsApp: *negrita*, _cursiva_, > cita (bloque de fechas en Ejecutivo), - lista (pasajeros), `código` (número de reserva en Institucional). En versiones muy viejas de WhatsApp la cita, la lista y el código pueden verse con los símbolos sin formato.

## 14. Alojamiento (v1.1.6)

Los hoteles no informan tipo ni número de habitación en el mensaje. Solo el Complejo 22 de Agosto informa alojamiento, como "bungalow(s)" (cantidad y número opcional). El texto reconoce "bungalow/bungalows" igual que "cabaña/cabañas".

## 15. Orden de los mensajes (v1.1.8)

Los tres estilos siguen el mismo orden: 1) reserva y establecimiento; 2) titular con DNI, su condición (Afiliado UATRE, CGT, Particular o Cortesía) y acompañantes; 3) estadía (ingreso, egreso, noches, bungalow); 4) importe y observaciones; 5) dirección y teléfono. Si las categorías son mixtas, la condición va al lado de cada pasajero.

## 16. Estilos v1.2.0

Tres estilos definidos por Tomás: Estilo 1 · Rombos, Estilo 2 · Simple, Estilo 3 · Flechas. Orden: establecimiento en negrita Unicode, línea de reserva en versalitas con N°, dirección con guion corto, pasajeros "Nombre | DNI", estadía (fechas sin año, día de la semana, hora en formato "14 hs"), modalidad, contacto. Estilo 3 muestra ✓ solo si la reserva no está pendiente ni cancelada.
