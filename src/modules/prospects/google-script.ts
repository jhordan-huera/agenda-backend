/**
 * El código que el dueño pega en su hoja de Google (Extensiones → Apps Script), con la clave de la conexión (spec 076).
 * Publicado como aplicación web, lee y cambia la hoja cuando se lo pide el backend. Cada especialidad es una pestaña con las
 * mismas columnas; se buscan por su título y los negocios por su nombre, así que se puede ordenar, mover filas y columnas, y
 * agregar otras. Las pruebas lo ejecutan con una hoja falsa (tests/prospects-sheet.test.ts).
 *
 * `VERSION` cambia si cambia lo que el backend le pide. Con el 1 todo sigue funcionando menos la acción `estados` (spec 078): la
 * página ofrece pegar el nuevo.
 */
export const SCRIPT_VERSION = 2;
export const OLDEST_SCRIPT_VERSION = 1;

const SCRIPT = String.raw`/**
 * Agenda360 · Prospectos. Este código conecta tu hoja con el panel.
 * No lo cambies ni lo compartas: tiene la clave de tu conexión.
 */
const CLAVE = '__CLAVE__';
const VERSION = __VERSION__;
const HISTORIAL = 'Historial';
const COLUMNAS = { name: 'Negocio', zone: 'Zona', phone: 'Celular', website: 'Página', status: 'Estado', nextStep: 'Próximo paso', nextDate: 'Fecha del próximo paso', notes: 'Notas' };
const DEL_HISTORIAL = { date: 'Fecha', name: 'Negocio', what: 'Qué pasó', detail: 'Detalle' };
const ANCHOS = { name: 230, zone: 260, phone: 110, website: 260, status: 120, nextStep: 200, nextDate: 130, notes: 330, date: 100, what: 120, detail: 560 };

/** Lo que pide el panel. Sin la clave no responde nada de la hoja. Los estados y sus colores los manda el panel. */
function doPost(e) {
  let pedido;
  try {
    pedido = JSON.parse(e.postData.contents);
  } catch (error) {
    return responder({ ok: false, error: 'pedido' });
  }
  if (!pedido || pedido.clave !== CLAVE) return responder({ ok: false, error: 'clave' });
  const candado = LockService.getScriptLock();
  if (!candado.tryLock(15000)) return responder({ ok: false, error: 'ocupada' });
  try {
    const libro = SpreadsheetApp.getActiveSpreadsheet();
    if (pedido.accion === 'cambiar') cambiar(libro, pedido.cambios, pedido.estados);
    else if (pedido.accion === 'estados') pestanas(libro).forEach(function (una) { ponerEstados(una, pedido.estados); });
    else if (pedido.accion !== 'leer') return responder({ ok: false, error: 'pedido' });
    SpreadsheetApp.flush();
    return responder(Object.assign({ ok: true, version: VERSION }, leer(libro)));
  } catch (error) {
    if (error && error.para) return responder({ ok: false, error: error.para, detalle: error.message });
    console.error(error);
    return responder({ ok: false, error: 'falla' });
  } finally {
    candado.releaseLock();
  }
}

function doGet() {
  return ContentService.createTextOutput('Agenda360: el código está publicado. Copia esta dirección y pégala en el panel.');
}

/** Un estado cambiado a mano en la hoja queda en el historial. */
function onEdit(e) {
  const celda = e.range;
  const hoja = celda.getSheet();
  if (celda.getNumRows() > 1 || celda.getNumColumns() > 1 || celda.getRow() === 1 || hoja.getName() === HISTORIAL) return;
  const donde = columnas(hoja, COLUMNAS);
  if (!donde.name || donde.status !== celda.getColumn()) return;
  const antes = e.oldValue || 'sin estado';
  const ahora = e.value || 'sin estado';
  const negocio = texto(hoja.getRange(celda.getRow(), donde.name).getValue());
  if (!negocio || antes === ahora) return;
  anotar(SpreadsheetApp.getActiveSpreadsheet(), [{ date: null, name: negocio, what: 'Nota', detail: 'Estado: ' + antes + ' → ' + ahora + ' (en la hoja)' }]);
}

function responder(datos) {
  return ContentService.createTextOutput(JSON.stringify(datos)).setMimeType(ContentService.MimeType.JSON);
}

function falla(para, mensaje) {
  const error = new Error(mensaje);
  error.para = para;
  return error;
}

/** Sin tildes, mayúsculas ni espacios de más: para comparar títulos y nombres. */
function igual(valor) {
  return texto(valor).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ');
}

function texto(valor) {
  if (valor === null || valor === undefined) return '';
  if (valor instanceof Date) return Utilities.formatDate(valor, SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(), 'dd/MM/yyyy');
  // El apóstrofo con el que se guardó un texto que empieza con «=».
  return String(valor).trim().replace(/^'(?==)/, '');
}

/** En qué columna está cada título (desde 1), o undefined si falta. */
function columnas(hoja, titulos) {
  const ancho = hoja.getLastColumn();
  const primera = ancho ? hoja.getRange(1, 1, 1, ancho).getValues()[0].map(igual) : [];
  const donde = {};
  Object.keys(titulos).forEach(function (campo) {
    const lugar = primera.indexOf(igual(titulos[campo]));
    if (lugar >= 0) donde[campo] = lugar + 1;
  });
  return donde;
}

/** Las pestañas de especialidades: las que tienen negocio, celular y estado. Las demás son del dueño y no se tocan. */
function pestanas(libro) {
  return libro
    .getSheets()
    .filter(function (hoja) { return hoja.getName() !== HISTORIAL; })
    .map(function (hoja) { return { hoja: hoja, donde: columnas(hoja, COLUMNAS) }; })
    .filter(function (una) { return una.donde.name && una.donde.phone && una.donde.status; })
    .map(function (una) { return completa(una, COLUMNAS); });
}

function completa(una, titulos) {
  const faltan = Object.keys(titulos).filter(function (campo) { return !una.donde[campo]; });
  if (faltan.length) {
    throw falla('columnas', 'En la pestaña «' + una.hoja.getName() + '» falta la columna ' + faltan.map(function (campo) { return '«' + titulos[campo] + '»'; }).join(', ') + '.');
  }
  return una;
}

/** Las filas con algo escrito, con su número y los textos de cada campo. */
function filas(una) {
  const ultima = una.hoja.getLastRow();
  if (ultima < 2) return [];
  return una.hoja
    .getRange(2, 1, ultima - 1, una.hoja.getLastColumn())
    .getValues()
    .map(function (celdas, indice) {
      const fila = { numero: indice + 2, valores: {} };
      Object.keys(una.donde).forEach(function (campo) { fila.valores[campo] = texto(celdas[una.donde[campo] - 1]); });
      return fila;
    })
    .filter(function (fila) { return Object.keys(fila.valores).some(function (campo) { return fila.valores[campo]; }); });
}

function historial(libro) {
  const hoja = libro.getSheetByName(HISTORIAL);
  return hoja ? completa({ hoja: hoja, donde: columnas(hoja, DEL_HISTORIAL) }, DEL_HISTORIAL) : null;
}

function leer(libro) {
  const anotado = historial(libro);
  return {
    url: libro.getUrl(),
    tabs: pestanas(libro).map(function (una) {
      return { type: una.hoja.getName(), prospects: filas(una).map(function (fila) { return fila.valores; }) };
    }),
    history: anotado ? filas(anotado).map(function (fila) { return fila.valores; }) : [],
  };
}

/** Un texto que empieza con «=» se guarda como texto, no como fórmula. */
function seguro(valor) {
  return /^=/.test(valor) ? "'" + valor : valor;
}

function celda(campo, valor) {
  if (campo !== 'nextDate' && campo !== 'date') return seguro(String(valor === null || valor === undefined ? '' : valor));
  if (!valor) return '';
  return Utilities.parseDate(valor, SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
}

/** Escribe filas nuevas debajo de la última, cada campo en su columna. */
function agregarFilas(una, valores) {
  if (!valores.length) return;
  const desde = una.hoja.getLastRow() + 1;
  Object.keys(una.donde).forEach(function (campo) {
    una.hoja.getRange(desde, una.donde[campo], valores.length, 1).setValues(valores.map(function (fila) { return [celda(campo, fila[campo])]; }));
  });
}

function anotar(libro, lineas) {
  if (!lineas.length) return;
  let anotado = historial(libro);
  if (!anotado) anotado = nueva(libro, HISTORIAL, DEL_HISTORIAL);
  const hoy = Utilities.formatDate(new Date(), libro.getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  agregarFilas(anotado, lineas.map(function (linea) { return { date: linea.date || hoy, name: linea.name, what: linea.what, detail: linea.detail }; }));
}

/** Todo o nada: primero se busca cada negocio y sólo después se escribe. */
function cambiar(libro, cambios, estados) {
  const todas = pestanas(libro);
  const lugar = {};
  const nombres = {};
  todas.forEach(function (una) {
    filas(una).forEach(function (fila) {
      const nombre = igual(fila.valores.name);
      if (!nombre) return;
      lugar[igual(una.hoja.getName()) + '|' + nombre] = { una: una, numero: fila.numero };
      if (!nombres[nombre]) nombres[nombre] = { una: una, numero: fila.numero };
    });
  });
  const escribir = [];
  const nuevos = {};
  const lineas = [];
  cambios.forEach(function (cambio) {
    if (cambio.op === 'log') lineas.push(cambio);
    else if (cambio.op === 'set') {
      const hallado = lugar[igual(cambio.type) + '|' + igual(cambio.name)] || nombres[igual(cambio.name)];
      if (!hallado) throw falla('negocio', '«' + cambio.name + '» ya no está en la hoja.');
      escribir.push({ hallado: hallado, valores: cambio.values });
    } else if (cambio.op === 'add') {
      const nombre = igual(cambio.values.name);
      if (nombres[nombre]) return;
      nombres[nombre] = true;
      (nuevos[cambio.type] = nuevos[cambio.type] || []).push(cambio.values);
    }
  });
  escribir.forEach(function (uno) {
    Object.keys(uno.valores).forEach(function (campo) {
      uno.hallado.una.hoja.getRange(uno.hallado.numero, uno.hallado.una.donde[campo]).setValue(celda(campo, uno.valores[campo]));
    });
  });
  Object.keys(nuevos).forEach(function (tipo) {
    const una = todas.filter(function (otra) { return igual(otra.hoja.getName()) === igual(tipo); })[0] || nueva(libro, tipo, COLUMNAS);
    if (todas.indexOf(una) < 0) ponerEstados(una, estados);
    agregarFilas(una, nuevos[tipo]);
  });
  anotar(libro, lineas);
  quitarVacia(libro);
}

/** La lista de estados de una pestaña y sus colores. Las otras reglas de colores que tenga no se tocan. */
function ponerEstados(una, estados) {
  const alto = una.hoja.getMaxRows() - 1;
  if (!Array.isArray(estados) || !estados.length || alto < 1) return;
  const lugar = una.donde.status;
  const columna = una.hoja.getRange(2, lugar, alto, 1);
  const nombres = estados.map(function (estado) { return estado[0]; });
  columna.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(nombres, true).setAllowInvalid(true).build());
  const otras = una.hoja.getConditionalFormatRules().filter(function (regla) {
    return regla.getRanges().some(function (rango) { return rango.getColumn() !== lugar || rango.getNumColumns() !== 1; });
  });
  una.hoja.setConditionalFormatRules(otras.concat(estados.filter(function (estado) { return estado[1]; }).map(function (estado) {
    return SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(estado[0]).setBackground(estado[1]).setRanges([columna]).build();
  })));
}

/** Una pestaña con sus títulos y formatos. */
function nueva(libro, nombre, titulos) {
  const campos = Object.keys(titulos);
  const hoja = libro.insertSheet(nombre, nombre === HISTORIAL ? libro.getSheets().length : pestanas(libro).length);
  const alto = hoja.getMaxRows() - 1;
  hoja.getRange(1, 1, 1, campos.length).setValues([campos.map(function (campo) { return titulos[campo]; })])
    .setFontWeight('bold').setFontColor('#ffffff').setBackground('#1f3a8a');
  hoja.setFrozenRows(1);
  campos.forEach(function (campo, indice) {
    const columna = hoja.getRange(2, indice + 1, alto, 1);
    columna.setVerticalAlignment('top').setWrap(campo !== 'website');
    columna.setNumberFormat(campo === 'nextDate' || campo === 'date' ? 'dd/mm/yyyy' : '@');
    hoja.setColumnWidth(indice + 1, ANCHOS[campo]);
  });
  return { hoja: hoja, donde: columnas(hoja, titulos) };
}

/** La «Hoja 1» vacía con la que nace el libro, cuando ya hay otras. */
function quitarVacia(libro) {
  const hojas = libro.getSheets();
  if (hojas.length > 1 && hojas[0].getLastRow() === 0 && hojas[0].getLastColumn() === 0) libro.deleteSheet(hojas[0]);
  else hojas.slice(1).forEach(function (hoja) {
    if (/^(hoja|sheet) ?1$/i.test(hoja.getName()) && hoja.getLastRow() === 0) libro.deleteSheet(hoja);
  });
}
`;

/** El código con la clave de esta conexión, para pegar en la hoja. */
export const googleScript = (key: string): string => SCRIPT.replace("__CLAVE__", key).replace("__VERSION__", String(SCRIPT_VERSION));
