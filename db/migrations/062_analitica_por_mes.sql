-- La analítica del super admin por mes (spec 057, pedido del dueño el 2026-12-07): la «foto» de cada mes del
-- calendario, con las mismas cifras que las de 30 y 90 días (analytics_snapshots), contadas del día 1 al último en
-- la zona de cada negocio y frente al mes anterior (el mes en curso, frente a sus mismos días).
--
-- La prepara el cron de GitHub cada mañana, después de las 06:00 de Ecuador: el mes en curso (desde el día 2) y el
-- anterior, para que cuenten las citas que se cierran tarde, y los meses que falten desde el primero con citas. Al
-- volver a preparar un mes no bajan las cifras que salen de registros que se borran con el tiempo (la campana, la
-- importación y las cancelaciones con tiempo): se quedan las de antes.
--
-- Una fila por mes, que nunca se borra. Sólo cifras por negocio y por tipo, como analytics_snapshots: nunca datos
-- de pacientes.
create table analytics_month_snapshots (
  -- El día 1 del mes (en la hora de Ecuador).
  month       date primary key check (month = date_trunc('month', month)::date),
  computed_at timestamptz not null default now(),
  -- AnalyticsSnapshot con `month` (src/shared/types/index.ts).
  data        jsonb not null
);

-- Como el resto de tablas: sin acceso desde la API pública de Supabase (sólo la API de Agenda360).
alter table analytics_month_snapshots enable row level security;
