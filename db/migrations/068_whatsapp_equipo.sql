-- Avisos por WhatsApp a los profesionales (spec 071, pedido del dueño el 2026-12-22): desde un chip aparte de
-- Agenda360, vinculado como dispositivo (sin Meta y sin servidor encendido). Sólo agrega: ningún negocio queda
-- habilitado y nada sale hasta que el super admin vincula el chip y habilita un negocio.

-- El chip de Agenda360: una sola fila. La sesión va cifrada (WHATSAPP_SESSION_KEY, sólo en el cron); el código de
-- vinculación sólo existe unos minutos. El cerrojo (lease_until) evita que dos pasadas usen la sesión a la vez.
create table whatsapp_device (
  id integer primary key default 1 check (id = 1),
  status text not null default 'unlinked'
    check (status in ('unlinked','link_requested','pairing','linked','unlink_requested','logged_out')),
  phone text not null default '',                   -- el número del chip, sólo dígitos
  session text,                                     -- cifrada ("v1."…); null sin vincular
  pairing_code text,                                -- mientras se vincula (unos 3 minutos)
  pairing_expires_at timestamptz,
  requested_by uuid references users(id) on delete set null,
  requested_at timestamptz,
  linked_at timestamptz,
  last_pass_at timestamptz,                         -- la última vez que el cron se conectó
  last_error text,                                  -- sin datos: «codigo_vencido», «sesion_cerrada»…
  lease_until timestamptz,
  updated_at timestamptz not null default now()
);
insert into whatsapp_device (id) values (1);
alter table whatsapp_device enable row level security;

-- El interruptor del super admin por negocio.
alter table businesses add column whatsapp_team boolean not null default false;

-- Los números que respondieron BAJA: no reciben nada hasta que respondan ALTA.
create table whatsapp_team_opt_outs (
  phone text primary key,                           -- sólo dígitos
  created_at timestamptz not null default now()
);
alter table whatsapp_team_opt_outs enable row level security;

-- Cada WhatsApp al equipo: en cola, enviado o que no salió y por qué. Sin el texto (se arma al enviar, con la cita como
-- está en ese momento) ni nombres de pacientes. Las respuestas (BAJA, ALTA y la automática) llevan su número. Los de
-- más de 30 días los borra el cron.
create table whatsapp_team_messages (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references businesses(id) on delete cascade,
  professional_id uuid references professionals(id) on delete cascade,
  appointment_id uuid references appointments(id) on delete cascade,
  kind text not null check (kind in ('notice','agenda','reminder','reply')),
  notice text,                                      -- el tipo de aviso (los de Telegram) o de respuesta
  data jsonb not null default '{}',
  phone text,                                       -- sólo en las respuestas; los demás van al número de la agenda
  dedupe_key text unique,
  status text not null default 'pending' check (status in ('pending','sent','failed','skipped')),
  reason text,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index whatsapp_team_messages_pending_idx on whatsapp_team_messages (created_at) where status = 'pending';
create index whatsapp_team_messages_appointment_idx on whatsapp_team_messages (appointment_id) where appointment_id is not null;
create index whatsapp_team_messages_sent_idx on whatsapp_team_messages (sent_at) where status = 'sent';
alter table whatsapp_team_messages enable row level security;
