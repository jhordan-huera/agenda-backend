# Cómo comprobarlo: Rediseño de la analítica del super admin

Todo en local. Nunca contra Vercel, Lambda ni la base de producción: el `.env` del backend apunta a producción, así
que el backend se arranca con `env -i` y la base local.

## 1. Preparar

1. Base local de prueba encendida (PostgreSQL 16 en el puerto de pruebas) con la demo.
2. Las fotos de la analítica en la base local, sin cargar el `.env`:
   `env -i PATH="$PATH" HOME="$HOME" NODE_ENV=test DATABASE_URL=<base local> DATABASE_SSL=false FRONTEND_URL=<front local> node scripts/analytics-refresh.ts`
   Debe decir «✓ Analítica preparada: N negocios, 30 y 90 días, y M meses».
3. La API local con la misma base y el build del front servido en local con la API 600 ms más lenta.
4. Entrar como el super admin de la demo.

## 2. Comprobaciones del código (agenda-front)

- `npx tsc -p tsconfig.app.json --noEmit`, `npm run lint` y `npm run build`: sin errores.
- Los 21 `check:*`, incluido `check:analytics-view`: todos con ✓.

## 3. Recorrido (spec, historias 1 a 6)

| Qué | Cómo | Se espera |
|---|---|---|
| Franja | Abrir /admin/analytics y pasar por las 5 pestañas | Las 5 cifras arriba en todas; con un mes, sin «Salud» |
| Atajos de la franja | Tocar «Sin cerrar» y «Salud» | Pasa a «Comparar» ordenada por esa cifra |
| Comparar | Buscar, filtrar por plan, ordenar por «Ticket promedio», tocar un título | Totales al pie con filtros; columna nueva con barra; el orden se invierte; `?cifra=` cambia |
| Hoja del negocio | Tocar una fila y cerrar | Se abre la hoja; el foco vuelve a la fila |
| Mes a mes | Tocar un mes en una gráfica y en la tabla | Queda elegido y las demás pestañas lo siguen |
| Por tipo | Abrir una fila | Valores típicos o «Pocos datos», demanda y negocios con enlace |
| Salud y ventas | Con todos sanos y con un negocio en riesgo (dato de prueba) | «Ninguno en riesgo» dentro; o «En riesgo» a lo ancho con contacto |
| Uso y valor | Mirar «Para ventas» y las tablas | Sin frases en 0; tablas enteras o con desplazamiento dentro de su tarjeta |
| Movimiento | Recargar y cambiar de pestaña; repetir con «reducir movimiento» | Conteo y barras en menos de 1 s; con «reducir», nada se mueve |
| Celular y oscuro | 390 px en WebKit, modo oscuro | Nada se corta; tablas con la columna del negocio fija |

## 4. Medidas (criterios de éxito)

Con el script de recorrido del scratchpad, guardar por pestaña: el alto de la página, la diferencia de alto entre
tarjetas de una fila, si algo se sale, las cifras del DOM y las animaciones activas. Compararlas con las del build de
antes servido con la misma base (CE-001 a CE-009). Las capturas quedan en el scratchpad.
