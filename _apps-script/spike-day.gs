/**
 * STRAVEN — Apps Script del sitio
 * ------------------------------------------------------------
 * Acción disponible:  spikeday_registro
 *   Registra a una persona para el SPIKE DAY 12·12 (tienda física),
 *   genera su código único (STR-1212-XXXX) y lo guarda en la hoja.
 *
 * Para agregar otra acción en el futuro, suma un `case` en doPost().
 *
 * Publicación: ver los pasos en el mensaje de entrega / LEEME.
 */

var CONFIG = {
  // Déjalo vacío: si el script no está ligado a una hoja, crea la suya sola.
  // Si quieres usar una hoja que ya existe, pega aquí su ID
  // (la parte larga de la URL entre /d/ y /edit).
  SPREADSHEET_ID: '',

  HOJA_SPIKEDAY: 'SpikeDay 12-12',
  ZONA_HORARIA: 'America/Mexico_City',
  PREFIJO: 'STR-1212-',
  // Sin O/0 ni I/1/L para que nadie confunda caracteres al leer el cupón.
  ALFABETO: 'ABCDEFGHJKMNPQRSTUVWXYZ23456789',
  LARGO_CODIGO: 4,
  ENCABEZADOS: ['Folio/Código', 'Fecha y hora', 'Nombre', 'Teléfono']
};

/* ============================ ENTRADAS WEB ============================ */

function doPost(e) {
  try {
    var contenido = (e && e.postData && e.postData.contents) || '{}';
    var body = JSON.parse(contenido);

    switch (body.action) {
      case 'spikeday_registro':
        return json_(registrarSpikeDay_(body));
      default:
        return json_({ ok: false, error: 'Acción no válida.' });
    }
  } catch (err) {
    console.error('doPost: ' + err);
    return json_({ ok: false, error: 'No pudimos procesar tu registro. Intenta de nuevo.' });
  }
}

// Solo para comprobar en el navegador que el despliegue está vivo.
function doGet() {
  return json_({ ok: true, servicio: 'STRAVEN Spike Day 12·12' });
}

/* ============================ REGISTRO ============================ */

function registrarSpikeDay_(body) {
  // Campo trampa para bots: las personas nunca lo llenan.
  if (body.website) {
    return { ok: false, error: 'No pudimos procesar tu registro.' };
  }

  var nombre = limpiarNombre_(body.nombre);
  var telefono = limpiarTelefono_(body.telefono);

  var errNombre = validarNombre_(nombre);
  if (errNombre) return { ok: false, field: 'nombre', error: errNombre };

  if (telefono.length !== 10) {
    return { ok: false, field: 'telefono', error: 'Tu celular debe tener 10 dígitos.' };
  }

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
  } catch (err) {
    return { ok: false, error: 'Estamos recibiendo muchos registros. Intenta de nuevo en unos segundos.' };
  }

  try {
    var hoja = obtenerHoja_();
    var filas = hoja.getLastRow() > 1
      ? hoja.getRange(2, 1, hoja.getLastRow() - 1, 4).getValues()
      : [];

    // Un solo cupón por celular: si ya existe, se devuelve el mismo.
    var codigos = {};
    for (var i = 0; i < filas.length; i++) {
      var codigoFila = String(filas[i][0]);
      codigos[codigoFila] = true;
      var telFila = String(filas[i][3]).replace(/\D/g, '').slice(-10);
      if (telFila === telefono) {
        return {
          ok: true,
          repetido: true,
          codigo: codigoFila,
          nombre: quitarProteccion_(filas[i][2]),
          fecha: String(filas[i][1])
        };
      }
    }

    var codigo = generarCodigoUnico_(codigos);
    if (!codigo) {
      return { ok: false, error: 'No pudimos generar tu cupón. Intenta de nuevo.' };
    }

    var fecha = Utilities.formatDate(new Date(), CONFIG.ZONA_HORARIA, 'yyyy-MM-dd HH:mm:ss');
    hoja.appendRow([protegerCelda_(codigo), protegerCelda_(fecha), protegerCelda_(nombre), protegerCelda_(telefono)]);
    SpreadsheetApp.flush();

    return { ok: true, repetido: false, codigo: codigo, nombre: nombre, fecha: fecha };
  } catch (err) {
    console.error('registrarSpikeDay_: ' + err);
    return { ok: false, error: 'No pudimos guardar tu registro. Intenta de nuevo.' };
  } finally {
    lock.releaseLock();
  }
}

/* ============================ VALIDACIÓN ============================ */

function limpiarNombre_(valor) {
  var s = String(valor == null ? '' : valor).replace(/\s+/g, ' ').trim();
  return s.slice(0, 80);
}

function validarNombre_(nombre) {
  if (!nombre) return 'Escribe tu nombre completo.';
  var palabras = nombre.split(' ');
  if (palabras.length < 2) return 'Escribe tu nombre y apellido.';
  if (!/^[\p{L}\p{M}][\p{L}\p{M}'’.\- ]*$/u.test(nombre)) return 'Usa solo letras en tu nombre.';
  if (nombre.replace(/[^\p{L}]/gu, '').length < 4) return 'Escribe tu nombre completo.';
  return '';
}

// Si un texto empieza con = + - @ (o tab/retorno), se antepone ' para que Sheets no lo ejecute como fórmula.
function protegerCelda_(valor) {
  var t = String(valor == null ? '' : valor);
  return /^[=+\-@\t\r]/.test(t) ? "'" + t : t;
}

function quitarProteccion_(valor) {
  return String(valor).replace(/^'(?=[=+\-@\t\r])/, '');
}

function limpiarTelefono_(valor) {
  var d = String(valor == null ? '' : valor).replace(/\D/g, '');
  // +52, 044, 045, etc.: nos quedamos con los últimos 10 dígitos.
  if (d.length > 10) d = d.slice(-10);
  return d;
}

/* ============================ CÓDIGO ÚNICO ============================ */

function generarCodigoUnico_(existentes) {
  for (var intento = 0; intento < 200; intento++) {
    var codigo = CONFIG.PREFIJO + sufijoAleatorio_();
    if (!existentes[codigo]) return codigo;
  }
  return '';
}

function sufijoAleatorio_() {
  // Bytes aleatorios a partir de un UUID + hora + Math.random (difícil de predecir).
  var semilla = Utilities.getUuid() + '|' + Date.now() + '|' + Math.random();
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, semilla);
  var out = '';
  for (var i = 0; i < CONFIG.LARGO_CODIGO; i++) {
    out += CONFIG.ALFABETO.charAt((bytes[i] & 255) % CONFIG.ALFABETO.length);
  }
  return out;
}

/* ============================ HOJA ============================ */

function obtenerLibro_() {
  if (CONFIG.SPREADSHEET_ID) return SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  var activo = SpreadsheetApp.getActiveSpreadsheet();   // si el script está ligado a una hoja
  if (activo) return activo;
  // Script independiente: crea (una sola vez) su propia hoja de Google y recuerda su ID.
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SPREADSHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  var nuevo = SpreadsheetApp.create('STRAVEN Spike Day 12·12 (registros)');
  props.setProperty('SPREADSHEET_ID', nuevo.getId());
  return nuevo;
}

function obtenerHoja_() {
  var libro = obtenerLibro_();
  var hoja = libro.getSheetByName(CONFIG.HOJA_SPIKEDAY);
  if (!hoja) {
    hoja = libro.insertSheet(CONFIG.HOJA_SPIKEDAY);
    hoja.getRange(1, 1, 1, CONFIG.ENCABEZADOS.length)
      .setValues([CONFIG.ENCABEZADOS])
      .setFontWeight('bold');
    hoja.setFrozenRows(1);
    // Todo como texto: conserva ceros iniciales y evita conversiones de fecha.
    hoja.getRange(1, 1, hoja.getMaxRows(), CONFIG.ENCABEZADOS.length).setNumberFormat('@');
    hoja.setColumnWidths(1, 1, 140);
    hoja.setColumnWidths(2, 1, 160);
    hoja.setColumnWidths(3, 1, 260);
    hoja.setColumnWidths(4, 1, 130);
  }
  return hoja;
}

/* ============================ UTILIDADES ============================ */

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Ejecútala UNA VEZ desde el editor (botón ▶) para:
 *  - crear la hoja "SpikeDay 12-12" con sus encabezados, y
 *  - aceptar los permisos que pide Google.
 */
function configurarHoja() {
  var hoja = obtenerHoja_();
  Logger.log('Hoja lista: ' + hoja.getName());
  Logger.log('Abrir hoja: ' + hoja.getParent().getUrl());
}

/** Prueba rápida desde el editor. Borra la fila de prueba después. */
function probarRegistro() {
  var r = registrarSpikeDay_({ nombre: 'Prueba Straven', telefono: '5500000000' });
  Logger.log(JSON.stringify(r));
}
