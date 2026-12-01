"""Prueba de interfaz en navegador real (Chrome con emulación de iPhone) usando Playwright.
Uso: python3 tests/e2e_navegador.py [url] [ruta_chrome]
Requiere el servidor local: node tools/servidor.js 8765
"""
import sys, json, os
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/'
CHROME = sys.argv[2] if len(sys.argv) > 2 else '/usr/bin/google-chrome'
CAPT = os.environ.get('CAPTURAS', '/tmp/capturas')
os.makedirs(CAPT, exist_ok=True)
fallos = []
def blur():
    pg.evaluate('document.activeElement && document.activeElement.blur()'); pg.wait_for_timeout(120)
def ok(cond, msg):
    print(('OK   ' if cond else 'FALLA ') + msg)
    if not cond: fallos.append(msg)

A = 'hotel 8 octubre\n1960\nAna Ejemplo\n30123456\nentra 4/12/26\nsale 8/12/26\ncortesia'
C = 'Hotel 8\nreserva 2025\n2 adultos UATRE\nun niño 5 años\nentrada 10/01/2027\nsalida 15/01/2027'
MULTI = 'Hotel 8\nreserva 100\nAna Paz 30111222\nentra 5/1/27 sale 8/1/27\nuatre\n\nreserva 101 medano\nLuis Díaz\nentra 6/1/27 sale 9/1/27\ncgt'

with sync_playwright() as p:
    nav = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    disp = p.devices['iPhone 13']
    ctx = nav.new_context(**disp, locale='es-AR', timezone_id='America/Argentina/Buenos_Aires', permissions=['clipboard-read', 'clipboard-write'])
    pg = ctx.new_page()
    errores = []
    pg.on('pageerror', lambda e: errores.append(str(e)))
    pg.on('console', lambda m: errores.append(m.text) if m.type == 'error' else None)
    pg.goto(URL)
    pg.wait_for_selector('#entrada')
    pg.screenshot(path=f'{CAPT}/01-inicio.png', full_page=True)

    # Flujo principal: pegar (portapapeles) -> procesar -> mensaje
    pg.evaluate('t => navigator.clipboard.writeText(t)', A)
    pg.click('text=Pegar')
    for _ in range(30):
        if pg.input_value('#entrada'): break
        pg.wait_for_timeout(100)
    ok(pg.input_value('#entrada') == A, 'Botón Pegar inserta el portapapeles')
    pg.click('#procesar')
    pg.wait_for_selector('#mensaje')
    msj = pg.input_value('#mensaje')
    ok('𝗥𝗘𝗦𝗘𝗥𝗩𝗔 #𝟭𝟵𝟲𝟬' in msj and 'Ana Ejemplo, DNI 30.123.456' in msj and '4 noches · Cortesía' in msj, 'Mensaje del ejemplo A generado')
    ok('Hotel 8 de Octubre (reconocido)' in pg.inner_text('#estDetectado'), 'Establecimiento reconocido en el encabezado')
    pg.screenshot(path=f'{CAPT}/02-ejemplo-a.png', full_page=True)

    # Copiar
    pg.click('#previa >> text=Copiar')
    copiado = pg.evaluate('navigator.clipboard.readText()')
    ok(copiado == msj, 'Copiar pone el mensaje exacto (con Unicode y saltos de línea) en el portapapeles')

    # Cambiar estilo
    pg.click('#estilos >> text=Institucional UATRE')
    m2 = pg.input_value('#mensaje')
    ok('🌾 *UATRE · RESERVA*' in m2 and '🔖 Número de reserva: *1960*' in m2, 'Cambio a estilo 02 institucional')
    # Ocultar DNI
    pg.click('#previa .chip:has-text("DNI")')
    ok('30.123.456' not in pg.input_value('#mensaje'), 'Ocultar DNI en el mensaje')
    pg.click('#previa .chip:has-text("DNI")')

    # Edición de un campo -> mensaje se actualiza
    pg.click('#mas > summary')
    pg.fill('[data-campo=numero] input', '1961')
    pg.wait_for_timeout(100)
    ok('1961' in pg.input_value('#mensaje'), 'Editar N.º de reserva actualiza el mensaje sin reprocesar')
    # Edición manual del mensaje
    pg.fill('#mensaje', 'Texto editado a mano')
    ok(pg.is_visible('#restaurar'), 'Edición manual del mensaje habilitada')
    pg.wait_for_timeout(800)

    # Historial: 1 registro (no duplicado por re-generar)
    blur(); pg.click('#tabs >> text=Historial')
    pg.wait_for_selector('#listaHist')
    ok(pg.locator('#listaHist > li').count() == 1, 'Historial con un solo registro tras ediciones')
    ok('#1961' in pg.inner_text('#listaHist'), 'Historial refleja la edición')
    pg.fill('input[type=search]', '30123456')
    ok(pg.locator('#listaHist > li').count() == 1, 'Búsqueda por DNI')
    pg.screenshot(path=f'{CAPT}/03-historial.png', full_page=True)

    # Persistencia tras recargar
    pg.reload()
    pg.wait_for_selector('#entrada')
    blur(); pg.click('#tabs >> text=Historial')
    ok(pg.locator('#listaHist > li').count() == 1, 'Reserva persiste tras recargar (IndexedDB)')
    pg.click('#listaHist >> text=Abrir')
    pg.wait_for_selector('#mensaje')
    ok(pg.input_value('#mensaje') == 'Texto editado a mano', 'Recuperar mensaje editado desde historial')

    # Ejemplo C con importes
    pg.click('#previa >> text=Nueva reserva')
    pg.fill('#entrada', C)
    pg.click('#procesar')
    pg.wait_for_selector('#lineaResumen')
    ok('$112.500' in pg.inner_text('#lineaResumen'), 'Importe del ejemplo C visible en la línea de resumen')
    ok(not pg.is_visible('#datos'), 'Formulario de edición oculto dentro de "Más datos"')
    ok('112.500' not in pg.input_value('#mensaje'), 'Importe oculto en mensaje por defecto')
    pg.click('#previa .chip:has-text("Importes")')
    ok('$112.500' in pg.input_value('#mensaje'), 'Importe visible al activar la opción')
    pg.screenshot(path=f'{CAPT}/04-ejemplo-c.png', full_page=True)

    # Múltiples reservas
    pg.click('#previa >> text=Nueva reserva')
    pg.fill('#entrada', MULTI)
    pg.click('#procesar')
    pg.wait_for_selector('text=2 reservas detectadas')
    ok(pg.locator('#resultado .chip:has-text("#101")').count() == 1, 'Dos reservas detectadas')
    pg.click('text=Un solo mensaje con todas las reservas')
    mm = pg.input_value('#mensaje')
    ok('Ana Paz' in mm and 'Luis Díaz' in mm, 'Mensaje agrupado')
    # Mover pasajero a la otra reserva
    pg.click('#mas > summary')
    pg.select_option('select[aria-label="Mover a otra reserva"]', index=1)
    pg.click('#resultado .chip:has-text("#101")')
    ok(pg.locator('#pasajeros .pasajero').count() == 2, 'Asignación manual de pasajero entre reservas')
    pg.wait_for_timeout(700)

    # Plantillas: editor y vista previa en vivo
    blur(); pg.click('#tabs >> text=Plantillas')
    pg.click('text=Editar >> nth=0')
    pg.wait_for_selector('.hoja .previa')
    antes = pg.inner_text('.hoja .previa')
    pg.fill('.hoja [data-campo=et] input', 'CONFIRMACIÓN')
    ok(pg.inner_text('.hoja .previa') != antes, 'Vista previa de plantilla en tiempo real')
    pg.screenshot(path=f'{CAPT}/05-editor-plantilla.png', full_page=False)
    pg.click('.hoja >> text=Cancelar')

    # Ajustes y tema oscuro
    blur(); pg.click('#tabs >> text=Ajustes')
    pg.click('text=Oscuro')
    ok(pg.evaluate("document.documentElement.dataset.tema") == 'oscuro', 'Modo oscuro')
    pg.screenshot(path=f'{CAPT}/06-ajustes-oscuro.png', full_page=True)
    pg.click('text=Claro')

    # Exportar copia de seguridad (escritorio: descarga)
    pg.evaluate("matchMedia = (q) => ({ matches: false, addEventListener(){} })")
    pg.click('text=Crear copia de seguridad')
    with pg.expect_download() as dl:
        pg.click('.dialogo button:has-text("Aceptar")')
    ruta = dl.value.path()
    datos = json.load(open(ruta, encoding='utf-8'))
    ok(datos['app'] == 'reservas-uatre' and len(datos['reservas']) >= 3, f"Copia de seguridad exportada ({len(datos['reservas'])} reservas)")

    # Service worker y funcionamiento sin conexión
    pg.reload()
    pg.wait_for_function('navigator.serviceWorker && navigator.serviceWorker.controller !== null', timeout=10000)
    ok(True, 'Service worker activo')
    ctx.set_offline(True)
    pg.reload()
    pg.wait_for_selector('#entrada', timeout=8000)
    pg.fill('#entrada', A)
    pg.click('#procesar')
    pg.wait_for_selector('#mensaje')
    ok('Ana Ejemplo' in pg.input_value('#mensaje'), 'Funciona sin conexión (recarga + procesamiento offline)')
    ctx.set_offline(False)

    # Restablecer y restaurar copia
    blur(); pg.click('#tabs >> text=Ajustes')
    pg.click('text=Eliminar historial')
    pg.click('.dialogo button:has-text("Aceptar")')
    blur(); pg.click('#tabs >> text=Historial')
    ok(pg.locator('#listaHist > li.vacio').count() == 1, 'Eliminar historial')
    blur(); pg.click('#tabs >> text=Ajustes')
    pg.set_input_files('input[type=file]', ruta)
    pg.click('.dialogo button:has-text("Combinar")')
    pg.click('.dialogo button:has-text("Cancelar")')
    pg.wait_for_timeout(300)
    blur(); pg.click('#tabs >> text=Historial')
    ok(pg.locator('#listaHist > li').count() >= 3, 'Restaurar copia de seguridad')

    ok(not errores, 'Sin errores de JavaScript en consola' + ('' if not errores else ': ' + ' | '.join(errores[:5])))
    nav.close()

print('\nRESULTADO:', 'TODO OK' if not fallos else f'{len(fallos)} fallas')
sys.exit(1 if fallos else 0)
