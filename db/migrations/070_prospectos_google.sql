-- La conexión con la hoja de Google de los prospectos (spec 076): una fila, con la clave y el enlace cifrados. Los contactos,
-- los estados y el historial están en la hoja, nunca aquí.
create table prospects_sheet (
  id           boolean primary key default true check (id),
  pending_key  text,          -- la clave del último código entregado, hasta que se conecta
  key          text,          -- la clave y el enlace en uso; los dos, o ninguno
  url          text,
  connected_at timestamptz,
  updated_at   timestamptz not null default now(),
  check ((key is null) = (url is null))
);
alter table prospects_sheet enable row level security;
