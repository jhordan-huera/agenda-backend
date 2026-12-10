-- Avisos al profesional por Telegram y su agenda en el calendario del celular (spec 062, pedido del dueño el
-- 2026-12-09). Sólo agrega: nadie queda conectado, cada profesional lo activa desde el panel con un código.

-- El chat de Telegram de cada ficha. Una ficha tiene un solo chat (volver a vincular reemplaza al anterior); un chat
-- puede estar en varias fichas, una por negocio.
create table telegram_links (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  professional_id uuid not null unique references professionals(id) on delete cascade,
  chat_id bigint not null,
  telegram_name text not null default '',          -- el nombre que muestra Telegram, para «Conectado como …»
  linked_by uuid references users(id) on delete set null,
  linked_at timestamptz not null default now()
);
create index telegram_links_chat_idx on telegram_links (chat_id);
alter table telegram_links enable row level security;

-- El código del QR: de un solo uso y por 15 minutos. Sólo su huella: la base nunca guarda algo que sirva para unirse.
create table telegram_link_codes (
  code_hash text primary key,                      -- sha256 del código; el código no se guarda
  business_id uuid not null references businesses(id) on delete cascade,
  professional_id uuid not null references professionals(id) on delete cascade,
  created_by uuid references users(id) on delete set null,
  expires_at timestamptz not null,                 -- 15 minutos
  created_at timestamptz not null default now()
);
alter table telegram_link_codes enable row level security;

-- Cada aviso por Telegram: en cola, enviado o que no salió y por qué. Sin el texto, que se arma al enviar con la cita
-- como está en ese momento, y sin nombres de pacientes. Los de más de 30 días los borra el cron.
create table telegram_messages (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  professional_id uuid not null references professionals(id) on delete cascade,
  appointment_id uuid references appointments(id) on delete cascade,
  kind text not null check (kind in ('new_booking','new_appointment','new_series','rescheduled','moved_away',
    'cancelled','series_cancelled','patient_confirmed','receipt','daily_agenda')),
  data jsonb not null default '{}',                -- sin nombres de pacientes
  dedupe_key text unique,
  status text not null default 'pending' check (status in ('pending','sent','failed','skipped')),
  reason text,
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  telegram_chat_id bigint,
  telegram_message_id bigint,                      -- para quitar «Confirmar» después
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index telegram_messages_pending_idx on telegram_messages (next_attempt_at) where status = 'pending';
-- Los avisos de una cita (quitar «Confirmar» al llegar el comprobante) y el borrado en cascada con la cita.
create index telegram_messages_appointment_idx on telegram_messages (appointment_id) where appointment_id is not null;
alter table telegram_messages enable row level security;

-- La suscripción al calendario de cada ficha: el enlace secreto (se cambia desde el panel) y la última vez que un
-- calendario la leyó (se anota como mucho una vez por hora).
alter table professionals
  add column calendar_feed_token text unique,
  add column calendar_feed_read_at timestamptz;

-- El soporte de Agenda360 por Telegram (spec 063, en esta misma migración: se publica con la 062). Sólo qué mensaje del
-- grupo de soporte es de qué chat de profesional, para poder responderle; nunca el texto ni los archivos (los copia
-- Telegram). Dos filas por mensaje: la línea con el nombre y la copia. Las de más de 30 días las borra el cron.
create table telegram_support_messages (
  support_message_id bigint not null,              -- el mensaje en el grupo de soporte (la línea y la copia)
  support_chat_id bigint not null,
  chat_id bigint not null,                         -- el chat del profesional
  professional_id uuid references professionals(id) on delete set null,
  business_id uuid references businesses(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (support_chat_id, support_message_id)
);
create index telegram_support_messages_chat_idx on telegram_support_messages (chat_id, created_at);
alter table telegram_support_messages enable row level security;
