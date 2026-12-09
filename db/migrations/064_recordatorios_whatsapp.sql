-- Recordatorios de cita por WhatsApp (spec 060, pedido del dueño el 2026-12-09): además del email, un WhatsApp
-- desde el número aparte de Agenda360 (Evolution API en un servidor gratis de Oracle), sólo a los pacientes que lo
-- aceptaron y sólo en los negocios que habilitó el super admin. El email no cambia.
--
-- Nadie queda con el consentimiento: todo empieza apagado y no se escribe a los pacientes de hoy.

-- El interruptor del super admin, por negocio. Apagado de fábrica.
alter table businesses add column whatsapp_reminders boolean not null default false;

-- El consentimiento, por ficha (cada negocio tiene la suya). Al marcar o desmarcar se guarda cuándo, cómo y quién;
-- la actividad del negocio guarda cada cambio.
alter table clients
  add column whatsapp_reminders boolean not null default false,
  add column whatsapp_reminders_at timestamptz,
  -- 'booking' (la casilla de la reserva online), 'team' (el panel) o 'reply' (respondió «BAJA» al número).
  add column whatsapp_reminders_source text check (whatsapp_reminders_source in ('booking', 'team', 'reply')),
  -- Quién lo cambió desde el panel; vacío en la reserva y en la baja.
  add column whatsapp_reminders_by uuid references users(id) on delete set null;

-- La cifra de pacientes que aceptaron (ajustes de avisos del propietario).
create index clients_whatsapp_reminders_idx on clients (business_id) where whatsapp_reminders;

-- Cada WhatsApp: los recordatorios (en cola, enviados o que no salieron y por qué), las confirmaciones de la baja
-- y las respuestas automáticas. Sin el texto: se arma al enviar. Los de más de 180 días los borra el cron.
create table whatsapp_messages (
  id             uuid primary key default gen_random_uuid(),
  -- Vacíos en una respuesta a un número que no es de ningún paciente.
  business_id    uuid references businesses(id) on delete cascade,
  appointment_id uuid references appointments(id) on delete cascade,
  client_id      uuid references clients(id) on delete cascade,
  kind           text not null check (kind in ('reminder', 'opt_out', 'auto_reply')),
  -- Sólo los dígitos del número internacional (593…).
  phone          text not null check (phone ~ '^[0-9]{8,15}$'),
  -- Uno por cita, versión y teléfono (<clave del recordatorio>:wa:<teléfono>); uno por mensaje recibido
  -- (opt_out:<id>); uno por teléfono y día (auto_reply:<teléfono>:<fecha>).
  dedupe_key     text not null unique,
  status         text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'skipped')),
  -- Por qué no salió: el número no tiene WhatsApp, la cita ya empezó, ya no está activa o cambió de fecha u hora
  -- (sale el de la nueva), el paciente se dio de baja, o el negocio dejó de estar habilitado o apagó los recordatorios.
  reason         text check (reason in ('no_whatsapp', 'expired', 'cancelled', 'rescheduled', 'consent_removed', 'disabled')),
  attempts       integer not null default 0 check (attempts >= 0),
  created_at     timestamptz not null default now(),
  sent_at        timestamptz
);
create index whatsapp_messages_business_idx on whatsapp_messages (business_id, created_at desc);
create index whatsapp_messages_phone_idx on whatsapp_messages (phone, created_at desc);
create index whatsapp_messages_pending_idx on whatsapp_messages (created_at) where status = 'pending';
alter table whatsapp_messages enable row level security;

-- El número de Agenda360, uno para toda la plataforma: su estado (lo guarda el cron en cada pasada), el número
-- conectado y el día en que ya se avisó por ntfy que se llegó al tope diario.
alter table platform_settings
  add column whatsapp_state text not null default 'unconfigured'
    check (whatsapp_state in ('unconfigured', 'connected', 'disconnected')),
  add column whatsapp_number text not null default '',
  add column whatsapp_checked_at timestamptz,
  add column whatsapp_limit_alerted_on date;
