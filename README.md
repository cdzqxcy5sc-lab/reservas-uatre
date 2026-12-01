# Reservas UATRE — v1.1.8

PWA (aplicación web instalable) que convierte texto desordenado en mensajes de reserva listos para WhatsApp. Procesa y guarda todo en el dispositivo. Sin servidor, sin cuentas, sin APIs pagas, sin dependencias.

## Estructura

```
index.html               Entrada de la app
manifest.webmanifest     Manifiesto PWA
sw.js                    Service worker (caché offline + actualizaciones)
icons/                   Íconos (192, 512, maskable, apple-touch-icon)
src/app.js               Interfaz (4 secciones)
src/estilos.css          Estilos (claro/oscuro, áreas seguras)
src/almacenamiento.js    IndexedDB
src/core/                Núcleo sin DOM (testeable en Node)
  reconocimiento.js      Motor local de reconocimiento
  tarifas.js             Motor tarifario
  validacion.js          Avisos (solo en la app)
  plantillas.js          Motor de plantillas + 3 estilos
  unicode.js             Encabezados Unicode
  fechas.js              Fechas de calendario
  respaldo.js            Copias, CSV, duplicados, búsqueda
  config.js              Establecimientos, tarifario, migraciones
  categorias.js, texto.js, motor.js
tests/                   Pruebas automatizadas (Node) + prueba de navegador (Playwright)
tools/servidor.js        Servidor local para probar
DOCUMENTACION.md         Documentación técnica, decisiones, limitaciones, mejoras
```

## Probar en la computadora

Requiere Node.js 18 o superior.

```
node tools/servidor.js 8080
```
Abrir `http://localhost:8080`.

Pruebas:
```
npm test                                  # 61 pruebas de núcleo
node tools/servidor.js 8765 &             # y luego:
python3 tests/e2e_navegador.py            # 28 verificaciones de interfaz (requiere Playwright + Chrome)
```

## Publicar gratis con HTTPS (necesario para instalar en iPhone)

Opción recomendada: **GitHub Pages** (gratis).

1. Crear una cuenta en github.com.
2. Crear un repositorio nuevo (por ejemplo `reservas-uatre`). En plan gratuito, Pages requiere repositorio **público**: el código no contiene datos de pasajeros, así que no expone información personal. Nunca subas copias de seguridad ni CSV exportados.
3. Subir todo el contenido de esta carpeta (botón *Add file → Upload files*). La carpeta `tests/` y `tools/` pueden subirse u omitirse.
4. *Settings → Pages → Source: Deploy from a branch → main / (root) → Save*.
5. A los 1–2 minutos queda en `https://TU-USUARIO.github.io/reservas-uatre/`.

Limitaciones de GitHub Pages: repositorio público en plan gratis; la URL incluye tu usuario; GitHub puede tardar unos minutos en publicar cambios. Alternativas equivalentes: Cloudflare Pages o Netlify (arrastrar la carpeta).

## Instalar en el iPhone

1. Abrir la URL en **Safari** (no en Chrome ni dentro de WhatsApp).
2. Botón **Compartir** → **Agregar a pantalla de inicio** → **Agregar**.
3. Abrir desde el ícono "Reservas". Abrirla una vez con conexión: queda guardada para usarla sin conexión.

Importante: los datos de la app instalada están separados de los de Safari. Usá siempre el ícono.

## Actualizar

1. Reemplazar los archivos en el repositorio.
2. En `sw.js` cambiar `VERSION` (ej. `reservas-uatre-v1.1.8`) y en `src/app.js` `VERSION_APP`. Si agregás archivos nuevos, sumarlos a `RECURSOS` en `sw.js`.
3. Al abrir la app con conexión aparece "Hay una actualización disponible" → **Actualizar**. Las reservas y ajustes se conservan.

## Copias de seguridad

Ajustes → Datos y privacidad → **Crear copia de seguridad** (JSON con nombres y DNI). En iPhone se abre el menú Compartir: elegir **Guardar en Archivos** (iCloud Drive). Restaurar: **Restaurar copia** (permite combinar o reemplazar). Recomendado: una copia semanal.
