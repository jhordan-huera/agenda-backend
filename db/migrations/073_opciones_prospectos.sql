-- Lo que el dueño configura de /admin → Prospectos (spec 078): los estados, lo que se anota, las prioridades y los mensajes. Una
-- fila, con los valores de siempre y el estado nuevo «No respondió»; desde aquí se cambian en el panel. Los contactos siguen en su
-- Excel o en la hoja de Google, nunca aquí.
create table prospects_options (
  id         boolean primary key default true check (id),
  options    jsonb not null,
  updated_at timestamptz not null default now()
);
alter table prospects_options enable row level security;

insert into prospects_options (options) values ($json$
{
  "statuses": [
    { "name": "Por contactar", "color": null, "highlighted": false, "closed": false, "followUp": null },
    { "name": "Contactado", "color": "#dbeafe", "highlighted": false, "closed": false, "followUp": { "step": "Volver a escribirle", "days": 3 } },
    { "name": "No respondió", "color": "#ffedd5", "highlighted": false, "closed": false, "followUp": { "step": "Escribirle por última vez", "days": 7 } },
    { "name": "Respondió", "color": "#fef3c7", "highlighted": false, "closed": false, "followUp": { "step": "Contestarle", "days": 0 } },
    { "name": "Interesado", "color": "#fde68a", "highlighted": true, "closed": false, "followUp": { "step": "Mostrarle la agenda", "days": 1 } },
    { "name": "Cliente", "color": "#d1fae5", "highlighted": true, "closed": true, "followUp": null },
    { "name": "No le interesa", "color": "#e5e7eb", "highlighted": false, "closed": true, "followUp": null }
  ],
  "initialStatus": "Por contactar",
  "wrote": { "name": "Le escribí", "status": "Contactado" },
  "noteKinds": [
    { "name": "Respondió", "status": "Respondió" },
    { "name": "No respondió", "status": "No respondió" },
    { "name": "Llamada", "status": "Contactado" },
    { "name": "Demostración", "status": "Contactado" },
    { "name": "Nota", "status": null }
  ],
  "priorities": ["Alta", "Media", "Baja"],
  "messages": [
    { "name": "Odontología", "words": ["odonto", "dent"], "text": "Hola, {nombre}. Soy {remitente}, de Agenda360, una agenda en línea para consultorios dentales.\n\nAsí le ayuda:\n• Sus pacientes reservan solos desde un enlace, a cualquier hora, y sólo ven sus horas libres.\n• Antes de la cita les llega un correo para confirmar si van. Si no pueden, cancelan a tiempo y la hora queda libre.\n• Usted tiene su agenda y la historia clínica de cada paciente, con odontograma, en un solo lugar.\n\nUsted deja de contestar mensaje por mensaje para dar una cita.\n\nPuede empezar gratis, sin tarjeta. ¿Le muestro cómo quedaría en su consultorio? Son 10 minutos." },
    { "name": "Psicología", "words": ["psico"], "text": "Hola, {nombre}. Soy {remitente}, de Agenda360, una agenda en línea para psicólogos.\n\nAsí le ayuda:\n• Sus pacientes reservan solos desde un enlace, a cualquier hora, y sólo ven sus horas libres.\n• Antes de la cita les llega un correo para confirmar si van. Si no pueden, cancelan a tiempo y la hora queda libre.\n• Las sesiones de cada semana quedan agendadas de una sola vez, y sus notas de sesión son privadas.\n\nUsted deja de contestar mensaje por mensaje para dar una cita.\n\nPuede empezar gratis, sin tarjeta. ¿Le muestro cómo quedaría en su consulta? Son 10 minutos." },
    { "name": "Fisioterapia", "words": ["fisio"], "text": "Hola, {nombre}. Soy {remitente}, de Agenda360, una agenda en línea para fisioterapeutas.\n\nAsí le ayuda:\n• Sus pacientes reservan solos desde un enlace, a cualquier hora, y sólo ven sus horas libres.\n• Antes de la cita les llega un correo para confirmar si van. Si no pueden, cancelan a tiempo y la hora queda libre.\n• El plan de sesiones queda agendado de una sola vez, y la evolución de cada paciente, en un solo lugar.\n\nUsted deja de contestar mensaje por mensaje para dar una cita.\n\nPuede empezar gratis, sin tarjeta. ¿Le muestro cómo quedaría en su consulta? Son 10 minutos." },
    { "name": "Spa y estética", "words": ["spa", "estetic", "bellez", "unas", "peluquer", "barber"], "text": "Hola, {nombre}. Soy {remitente}, de Agenda360, una agenda en línea para spas y centros de estética.\n\nAsí le ayuda:\n• Sus clientes reservan solos desde un enlace, a cualquier hora, y sólo ven sus horas libres.\n• Antes de la cita les llega un correo para confirmar si van. Si no pueden, cancelan a tiempo y la hora queda libre.\n• Usted ve sus citas del día y el historial de cada cliente, desde el celular o el computador.\n\nUsted deja de contestar mensaje por mensaje para dar una cita.\n\nPuede empezar gratis, sin tarjeta. ¿Le muestro cómo quedaría en su negocio? Son 10 minutos." },
    { "name": "Medicina y nutrición", "words": ["nutri", "medic", "salud", "clinic"], "text": "Hola, {nombre}. Soy {remitente}, de Agenda360, una agenda en línea para consultorios.\n\nAsí le ayuda:\n• Sus pacientes reservan solos desde un enlace, a cualquier hora, y sólo ven sus horas libres.\n• Antes de la cita les llega un correo para confirmar si van. Si no pueden, cancelan a tiempo y la hora queda libre.\n• Usted tiene su agenda y la historia clínica de cada paciente en un solo lugar.\n\nUsted deja de contestar mensaje por mensaje para dar una cita.\n\nPuede empezar gratis, sin tarjeta. ¿Le muestro cómo quedaría en su consulta? Son 10 minutos." },
    { "name": "Las demás", "words": [], "text": "Hola, {nombre}. Soy {remitente}, de Agenda360, una agenda en línea para negocios que atienden con cita.\n\nAsí le ayuda:\n• Sus clientes reservan solos desde un enlace, a cualquier hora, y sólo ven sus horas libres.\n• Antes de la cita les llega un correo para confirmar si van. Si no pueden, cancelan a tiempo y la hora queda libre.\n• Usted ve sus citas del día y el historial de cada cliente, desde el celular o el computador.\n\nUsted deja de contestar mensaje por mensaje para dar una cita.\n\nPuede empezar gratis, sin tarjeta. ¿Le muestro cómo quedaría en su negocio? Son 10 minutos." }
  ]
}
$json$);
