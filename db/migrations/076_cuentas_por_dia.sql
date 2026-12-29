-- «Quiénes entran cada día» en /admin → Usuarios (spec 081, parte 2). El cron de GitHub anota, en cada pasada, cuántas cuentas de los
-- negocios han usado el panel ese día. Hasta ahora sólo quedaba el último uso de cada sesión, así que no hay nada anterior que rellenar.
--
-- Sólo la cantidad: nunca qué cuentas fueron. El cron borra los días de hace más de 400.
create table daily_active_accounts (
  -- El día, en la hora de Ecuador.
  day      date primary key,
  accounts integer not null check (accounts >= 0)
);

-- Como el resto de tablas: sin acceso desde la API pública de Supabase (sólo la API de Agenda360).
alter table daily_active_accounts enable row level security;
