// Envía la notificación de un cultivo positivo a los destinatarios elegidos.
// Correo vía Gmail SMTP (puerto 465). Secretos: GMAIL_USER, GMAIL_APP_PASSWORD, (opcional) REMITENTE.
import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

type Registro = Record<string, string | null>;
type Dest = { id: number; saludo: string; nombre: string; correo: string };

const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");
const saludo = (d: Dest) => `${(d.saludo || "Estimado(a)").trim()}${d.nombre ? " " + d.nombre.trim() : ""}:`;

function filas(r: Registro): [string, string][] {
  const f: [string, string][] = [
    ["Cultivo", r.cultivo ?? ""], ["Nombre", r.nombre ?? ""], ["Expediente", r.expediente ?? ""],
    ["Fecha y hora frasco positivo", r.fecha_hora_positivo ?? ""],
  ];
  if (r.tipo_muestra) f.push(["Tipo de muestra", r.tipo_muestra]);
  if (r.servicio || r.cama) f.push(["Servicio / Cama", [r.servicio, r.cama].filter(Boolean).join(" / Cama ")]);
  f.push(["Aislamiento", r.aislamiento || "En proceso"]);
  return f;
}

function html(r: Registro, d: Dest, remitente: string) {
  const td = "padding:14px 18px;border:1px solid #dcdcdc;font-size:16px;";
  const rows = filas(r).map(([k, v]) =>
    `<tr><td style="${td}background:#f4f4f4;font-weight:bold;width:34%;color:#222;">${esc(k)}</td>` +
    `<td style="${td}${k === "Aislamiento" ? "color:#c0201f;font-weight:bold;" : "color:#222;"}">${esc(v || "—")}</td></tr>`
  ).join("");
  return `<div style="font-family:Helvetica,Arial,sans-serif;color:#222;max-width:680px;">` +
    `<p style="font-size:16px;margin:0 0 14px;">${esc(saludo(d))}</p>` +
    `<p style="font-size:16px;margin:0 0 18px;">Se ha registrado el envío del siguiente cultivo:</p>` +
    `<table cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:100%;">${rows}</table>` +
    `<p style="font-size:13px;color:#777;margin:22px 0 0;">Notificación automática · ${esc(remitente)}</p></div>`;
}

const texto = (r: Registro, d: Dest, remitente: string) =>
  `${saludo(d)}\n\nSe ha registrado el envío del siguiente cultivo:\n\n` +
  filas(r).map(([k, v]) => `${k}: ${v || "—"}`).join("\n") + `\n\n— ${remitente}`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "Método no permitido" }, 405);

  const auth = req.headers.get("Authorization") ?? "";
  const url = Deno.env.get("SUPABASE_URL")!;
  const apikey = req.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY") || "";
  const usuario = createClient(url, apikey, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });

  const { data: permitido } = await usuario.rpc("micro_autorizado");
  if (!permitido) return json({ ok: false, error: "Tu cuenta no está autorizada para Microbiología." }, 403);
  const { data: yo } = await usuario.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
  const quien = yo?.user?.email ?? "";

  const gUser = Deno.env.get("GMAIL_USER"), gPass = Deno.env.get("GMAIL_APP_PASSWORD");
  if (!gUser || !gPass) return json({ ok: false, error: "Falta configurar el correo de envío (GMAIL_USER / GMAIL_APP_PASSWORD) en Supabase." }, 500);
  const remitente = Deno.env.get("REMITENTE") || "Microbiología UCIN";

  let body: { id?: string; destinatarios?: number[] };
  try { body = await req.json(); } catch { return json({ ok: false, error: "Solicitud inválida" }, 400); }
  if (!body.id || !Array.isArray(body.destinatarios) || !body.destinatarios.length)
    return json({ ok: false, error: "Selecciona un registro y al menos un destinatario" }, 400);

  const { data: r, error: e1 } = await usuario.from("micro_registros").select("*").eq("id", body.id).single();
  if (e1 || !r) return json({ ok: false, error: "No se encontró el registro" }, 404);
  const { data: dests, error: e2 } = await usuario.from("micro_destinatarios").select("id,saludo,nombre,correo").in("id", body.destinatarios);
  if (e2 || !dests?.length) return json({ ok: false, error: "No se encontraron los destinatarios" }, 400);

  const smtp = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: gUser, pass: gPass } });
  const asunto = `Cultivo positivo: ${r.cultivo || "CULTIVO"} — ${r.nombre}${r.aislamiento ? " — " + String(r.aislamiento).replace(/\s+/g, " ") : ""}`;
  const enviados: string[] = [], errores: string[] = [], log = [];

  for (const d of dests as Dest[]) {
    let resultado = "Enviado";
    try {
      await smtp.sendMail({ from: `"${remitente}" <${gUser}>`, to: d.correo, subject: asunto, html: html(r, d, remitente), text: texto(r, d, remitente) });
      enviados.push(d.correo);
    } catch (err) {
      resultado = "Error: " + (err instanceof Error ? err.message : String(err));
      errores.push(`${d.correo}: ${resultado}`);
    }
    log.push({ registro_id: r.id, nombre_paciente: r.nombre, destinatario: `${d.saludo} ${d.nombre}`.trim(), correo: d.correo, resultado, enviado_por: quien });
  }
  await usuario.from("micro_bitacora").insert(log);

  let registro = r;
  if (enviados.length) {
    const { data } = await usuario.from("micro_registros")
      .update({ estado: "Enviado", enviado_el: new Date().toISOString(), enviado_a: enviados.join(", ") })
      .eq("id", r.id).select().single();
    if (data) registro = data;
  }
  return json({ ok: errores.length === 0, enviados, errores, registro });
});
