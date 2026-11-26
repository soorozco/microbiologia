/**
 * Microbiología UCIN — Servicio de datos y notificaciones
 * Se pega en la hoja de Google (Extensiones > Apps Script) y se implementa como "Aplicación web".
 *
 * IMPORTANTE: cambia CLAVE por una contraseña propia antes de implementar.
 * Esta clave se escribe una sola vez en la página web (pestaña Ajustes).
 */
const CLAVE = 'CAMBIA-ESTA-CLAVE';
const REMITENTE = 'Microbiología UCIN';

const HOJA_REG = 'Registros';
const HOJA_DEST = 'Destinatarios';
const HOJA_BIT = 'Bitacora';

const COLS_REG = ['id', 'fecha', 'cultivo', 'numero', 'nombre', 'expediente', 'servicio', 'cama', 'frascos',
  'fecha_hora_positivo', 'tipo_muestra', 'aislamiento', 'estado', 'enviado_el', 'enviado_a', 'capturado_el'];
const COLS_DEST = ['saludo', 'nombre', 'correo', 'activo'];
const COLS_BIT = ['fecha', 'registro_id', 'nombre_paciente', 'destinatario', 'correo', 'resultado'];

/* ---------- entrada HTTP ---------- */

function doGet() {
  return json_({ ok: true, servicio: 'microbiologia', mensaje: 'Servicio activo' });
}

function doPost(e) {
  let req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'Solicitud inválida' });
  }
  if (String(req.clave || '') !== clave_()) return json_({ ok: false, error: 'Clave incorrecta' });

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    switch (req.accion) {
      case 'ping': return json_({ ok: true });
      case 'listar': return json_({ ok: true, registros: leer_(HOJA_REG, COLS_REG), destinatarios: leer_(HOJA_DEST, COLS_DEST) });
      case 'guardarRegistro': return json_({ ok: true, registro: guardarRegistro_(req.registro) });
      case 'eliminarRegistro': eliminarRegistro_(req.id); return json_({ ok: true });
      case 'guardarDestinatarios': guardarDestinatarios_(req.destinatarios || []); return json_({ ok: true });
      case 'notificar': return json_(notificar_(req.id, req.destinatarios || []));
      default: return json_({ ok: false, error: 'Acción desconocida' });
    }
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

/* ---------- datos ---------- */

function clave_() {
  return PropertiesService.getScriptProperties().getProperty('CLAVE') || CLAVE;
}

function hoja_(nombre, cols) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(nombre);
  if (!sh) {
    sh = ss.insertSheet(nombre);
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function texto_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  if (v === null || v === undefined) return '';
  return String(v);
}

function leer_(nombre, cols) {
  const sh = hoja_(nombre, cols);
  const n = sh.getLastRow();
  if (n < 2) return [];
  const hdr = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  const vals = sh.getRange(2, 1, n - 1, hdr.length).getValues();
  return vals
    .filter(r => r.some(c => c !== '' && c !== null))
    .map(r => {
      const o = {};
      cols.forEach(c => {
        const i = hdr.indexOf(c);
        o[c] = i >= 0 ? texto_(r[i]) : '';
      });
      if ('activo' in o) o.activo = o.activo === '' ? true : /^(true|verdadero|1|si|sí)$/i.test(o.activo);
      return o;
    });
}

function filaDe_(sh, id) {
  const n = sh.getLastRow();
  if (n < 2) return -1;
  const ids = sh.getRange(2, 1, n - 1, 1).getValues().map(r => String(r[0]));
  const i = ids.indexOf(String(id));
  return i < 0 ? -1 : i + 2;
}

function guardarRegistro_(r) {
  if (!r) throw new Error('Registro vacío');
  const sh = hoja_(HOJA_REG, COLS_REG);
  if (!r.id) r.id = 'R-' + Utilities.formatDate(new Date(), 'GMT', 'yyMMddHHmmss') + '-' + Math.floor(Math.random() * 1000);
  if (!r.estado) r.estado = 'Pendiente';
  if (!r.capturado_el) r.capturado_el = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
  const fila = COLS_REG.map(c => r[c] === undefined || r[c] === null ? '' : String(r[c]));
  let row = filaDe_(sh, r.id);
  if (row < 0) row = sh.getLastRow() + 1;
  const rg = sh.getRange(row, 1, 1, COLS_REG.length);
  rg.setNumberFormat('@');
  rg.setValues([fila]);
  return r;
}

function eliminarRegistro_(id) {
  const sh = hoja_(HOJA_REG, COLS_REG);
  const row = filaDe_(sh, id);
  if (row > 0) sh.deleteRow(row);
}

function guardarDestinatarios_(lista) {
  const sh = hoja_(HOJA_DEST, COLS_DEST);
  const n = sh.getLastRow();
  if (n > 1) sh.getRange(2, 1, n - 1, Math.max(sh.getLastColumn(), COLS_DEST.length)).clearContent();
  const filas = lista
    .filter(d => d && d.correo)
    .map(d => [d.saludo || '', d.nombre || '', String(d.correo).trim(), d.activo === false ? 'false' : 'true']);
  if (filas.length) {
    const rg = sh.getRange(2, 1, filas.length, COLS_DEST.length);
    rg.setNumberFormat('@');
    rg.setValues(filas);
  }
}

/* ---------- correo ---------- */

function notificar_(id, destinatarios) {
  const registros = leer_(HOJA_REG, COLS_REG);
  const r = registros.find(x => x.id === String(id));
  if (!r) throw new Error('No se encontró el registro');
  if (!destinatarios.length) throw new Error('Selecciona al menos un destinatario');

  const bit = hoja_(HOJA_BIT, COLS_BIT);
  const ahora = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
  const asunto = 'Cultivo positivo: ' + (r.cultivo || 'CULTIVO') + ' — ' + r.nombre +
    (r.aislamiento ? ' — ' + r.aislamiento.replace(/\s+/g, ' ') : '');
  const enviados = [], errores = [];

  destinatarios.forEach(d => {
    try {
      MailApp.sendEmail({
        to: d.correo,
        subject: asunto,
        htmlBody: correoHtml_(r, d),
        body: correoTexto_(r, d),
        name: REMITENTE
      });
      enviados.push(d.correo);
      bit.appendRow([ahora, r.id, r.nombre, ((d.saludo || '') + ' ' + (d.nombre || '')).trim(), d.correo, 'Enviado']);
    } catch (err) {
      errores.push(d.correo + ': ' + err.message);
      bit.appendRow([ahora, r.id, r.nombre, ((d.saludo || '') + ' ' + (d.nombre || '')).trim(), d.correo, 'Error: ' + err.message]);
    }
  });

  if (enviados.length) {
    r.estado = 'Enviado';
    r.enviado_el = ahora;
    r.enviado_a = enviados.join(', ');
    guardarRegistro_(r);
  }
  return { ok: errores.length === 0, enviados: enviados, errores: errores, registro: r, restantes: MailApp.getRemainingDailyQuota() };
}

function esc_(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
}

function saludo_(d) {
  const s = (d.saludo || 'Estimado(a)').trim();
  const n = (d.nombre || '').trim();
  return (s + (n ? ' ' + n : '')) + ':';
}

function filas_(r) {
  const f = [['Cultivo', r.cultivo], ['Nombre', r.nombre], ['Expediente', r.expediente],
    ['Fecha y hora frasco positivo', r.fecha_hora_positivo]];
  if (r.tipo_muestra) f.push(['Tipo de muestra', r.tipo_muestra]);
  if (r.servicio || r.cama) f.push(['Servicio / Cama', [r.servicio, r.cama].filter(Boolean).join(' / Cama ')]);
  f.push(['Aislamiento', r.aislamiento || 'En proceso']);
  return f;
}

function correoHtml_(r, d) {
  const td = 'padding:14px 18px;border:1px solid #dcdcdc;font-size:16px;';
  const filas = filas_(r).map(([k, v]) => {
    const rojo = k === 'Aislamiento';
    return '<tr><td style="' + td + 'background:#f4f4f4;font-weight:bold;width:34%;color:#222;">' + esc_(k) + '</td>' +
      '<td style="' + td + (rojo ? 'color:#c0201f;font-weight:bold;' : 'color:#222;') + '">' + esc_(v || '—') + '</td></tr>';
  }).join('');
  return '<div style="font-family:Helvetica,Arial,sans-serif;color:#222;max-width:680px;">' +
    '<p style="font-size:16px;margin:0 0 14px;">' + esc_(saludo_(d)) + '</p>' +
    '<p style="font-size:16px;margin:0 0 18px;">Se ha registrado el envío del siguiente cultivo:</p>' +
    '<table cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:100%;">' + filas + '</table>' +
    '<p style="font-size:13px;color:#777;margin:22px 0 0;">Notificación automática · ' + esc_(REMITENTE) + '</p></div>';
}

function correoTexto_(r, d) {
  return saludo_(d) + '\n\nSe ha registrado el envío del siguiente cultivo:\n\n' +
    filas_(r).map(([k, v]) => k + ': ' + (v || '—')).join('\n') + '\n\n— ' + REMITENTE;
}

/* ---------- utilidades ---------- */

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** Ejecuta esta función una vez desde el editor para autorizar el envío de correos y crear las pestañas. */
function autorizar() {
  hoja_(HOJA_REG, COLS_REG);
  hoja_(HOJA_DEST, COLS_DEST);
  hoja_(HOJA_BIT, COLS_BIT);
  Logger.log('Correos disponibles hoy: ' + MailApp.getRemainingDailyQuota());
}
