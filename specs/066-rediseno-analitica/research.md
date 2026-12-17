# Decisiones: Rediseño de la analítica del super admin

Salen de leer el código de hoy (`src/pages/admin/admin-analytics-page.tsx` y `src/features/admin/analytics/` en
agenda-front) y del lienzo que eligió el dueño. No quedan preguntas abiertas.

## 1. Qué gráficas siguen con la librería y cuáles pasan a barras simples

- **Decisión:** las series de tiempo y la demanda siguen con la librería de gráficas que ya está (recharts 3):
  «Citas por mes», «Ingresos por mes», las cuatro tasas y la demanda por día y por hora. Las barras sueltas pasan a
  barras simples de HTML: citas de cada negocio en «Comparar», «Citas por tipo», la salud por grupo, cómo terminaron
  las citas, quién las agendó y la adopción.
- **Por qué:** las series de tiempo necesitan la ayuda al pasar el puntero y tocar un mes (`PickLayer`, spec 057).
  Las barras sueltas llevan su cifra escrita al lado: con HTML se leen, se animan con CSS y no pesan.
- **Descartado:** todo con la librería (más peso y más trabajo para una barra con su número); todo en HTML (se pierde
  la ayuda y el toque de los meses, que ya funcionan).

## 2. Sin donas

- **Decisión:** las tres donas (tipos, salud, cómo terminaron y quién agendó) pasan a barras horizontales o a una barra
  partida con su leyenda y sus cifras. `donut-chart.tsx` se borra.
- **Por qué:** comparar largos es más fácil que comparar ángulos, y una barra partida ocupa una línea en lugar de un
  cuadrado de 180 px, que es lo que dejaba huecos.
- **Se mantiene** `pieSlices` (los 5 mayores y «Otros») para «Citas por tipo», con su comprobación en
  `check:analytics-months`.

## 3. Cómo se animan

- **Decisión:**
  - **Al abrir una pestaña:** su panel lleva `data-entering` durante 900 ms. Sólo mientras está, las barras simples
    crecen desde su base (`transform: scaleX/scaleY`, 600 ms, una detrás de otra cada 40 ms) y el panel entra con un
    fundido de 240 ms. Las gráficas de la librería encienden su animación sólo en ese momento
    (`isAnimationActive`), con 500 ms.
  - **La franja de cifras:** cuenta hasta su valor en 700 ms con `requestAnimationFrame`, desde 0 al cargar y desde el
    valor anterior al cambiar de periodo, con cifras de ancho fijo (`tabular-nums`) para que nada salte.
  - **Con «reducir movimiento»:** un bloque `@media (prefers-reduced-motion: reduce)` quita las animaciones de CSS, la
    librería las tiene apagadas y la franja muestra el valor al momento.
- **Por qué `data-entering`:** si la animación fuera de cada barra siempre, al quitar una búsqueda las filas que
  vuelven también crecerían (la spec dice que filtrar y ordenar no anima nada).
- **Descartado:** una librería de animación (dependencia nueva); animar al pasar el puntero por cada tarjeta (ruido,
  y la guía de diseño lo desaconseja).

## 4. La franja es de toda la plataforma

- **Decisión:** la franja suma los negocios activos de la foto, sin los filtros de «Comparar». La tabla de «Comparar»
  lleva una fila de totales de lo que se ve cuando hay filtros o búsqueda.
- **Por qué:** la franja está en las cinco pestañas y las otras cuatro no tienen esos filtros: si cambiara con ellos,
  en «Mes a mes» diría algo distinto sin que se vea por qué. Lo que hoy da el resumen filtrado lo da la fila de
  totales.
- **Reservas online** sale de `platform.rates.onlineRate`, `platform.online` y `platform.booked`, que la foto ya trae.

## 5. «Comparar»: una tabla con columnas fijas y la cifra elegida

- **Decisión:** columnas fijas: citas (con las dos barras), ingresos estimados, reservas online, inasistencias, sin
  cerrar y salud (ésta sólo en 30 y 90 días). Si «Ordenar por» elige otra cifra de `compare-metrics.tsx` (crecimiento,
  pacientes, último acceso, cobrado, ticket, uso del plan, agendas, equipo…), sale como columna con su barra junto al
  nombre. Cada título de columna es un botón que ordena; un segundo toque invierte (`aria-sort` en el título). La cifra
  sigue en `?cifra=`; el sentido no va en la dirección, como hoy.
- **Descartado:** una columna por cada cifra (más de 15 columnas: no cabe ni en un computador).

## 6. «Por tipo de negocio»: filas que se abren

- **Decisión:** una tabla con una fila por tipo y un botón para abrirla (`aria-expanded`). Abierta, muestra en una fila
  de detalle debajo: los valores típicos que hoy tiene la tarjeta (las cuatro tasas, ticket promedio y citas por
  agenda) o el motivo de «Pocos datos», sus tres días y tres horas de más demanda con sus citas, y sus negocios con
  citas, salud y enlace a su ficha.
- **Por qué:** con muchos tipos o muchos negocios por tipo, la fila no crece; con 5 tipos, la pestaña baja de unos
  2.025 px a menos de la mitad.

## 7. «Salud y ventas»

- **Decisión:**
  - «Cómo están los negocios» junta las tres cifras y la dona de hoy: barra partida por grupo con los colores de la
    salud, una línea por grupo y **lo que más les resta**: los motivos de salud de los negocios activos contados por
    texto, los 3 más repetidos con en cuántos negocios.
  - Sin negocios en riesgo, «Ninguno en riesgo» va dentro. Con alguno, «En riesgo» sale a lo ancho debajo, igual que
    hoy por dentro (`OwnerContact`, críticos primero).
  - «Listos para subir de plan» suma `OwnerContact` a cada negocio. La sugerencia de plan es la de hoy (`nextPlan`).
- **Por qué:** quita la media fila vacía, la tarjeta vacía y las cifras repetidas, y deja a cada negocio con su forma
  de contactarlo.

## 8. «Mes a mes» y «Uso y valor»

- **Decisión:** «Negocios y pacientes» pasa a la tabla «Mes por mes» (una fila por mes, tocar una fila elige el mes).
  Una tasa sin ningún valor en los 12 meses dice «Sin datos» con el motivo. «Para ventas» filtra las frases cuya
  cifra es 0. Las tablas de «Uso y valor» fijan la columna del negocio al desplazarse, como hoy `STICKY_HEAD`.
- **«Ver como tabla»:** se quita de la analítica. Cada barra simple lleva su cifra escrita; «Mes a mes» tiene su
  tabla; la demanda lleva la cifra sobre cada barra y su ayuda. Las demás gráficas del super admin (Inicio, emails,
  base de datos) lo siguen teniendo.

## 9. Explicaciones fuera de las tarjetas

- **Decisión:** cada tarjeta lleva título y una línea. Lo largo va en una ayuda (`Popover`, al tocar un ícono de
  información con su `aria-label`) o en una nota al pie de la tabla. La explicación de cuándo se preparan las cifras va
  en la ayuda del distintivo «Datos de hoy, 07:20».

## 10. Misma altura en cada fila

- **Decisión:** las filas de tarjetas son rejillas de una columna en el celular y de dos desde `xl`, con
  `items-stretch` y tarjetas `h-full`. Una tarjeta que queda sola ocupa las dos columnas. Las de anchos distintos
  (salud y ventas, adopción y citas del periodo) usan `xl:grid-cols-[2fr_3fr]` o `[3fr_2fr]`.

## 11. La enmienda de la constitución

- **Decisión:** constitución 1.60.0 en los dos repos. El punto de las gráficas del principio VII queda así para la
  analítica del super admin: pueden animarse al abrir una pestaña y la franja puede contar (menos de un segundo, nada
  al filtrar u ordenar, nada con «reducir movimiento»), y llevan «Ver como tabla» sólo si sus cifras no se ven de otra
  forma en la misma pestaña. Las demás gráficas siguen como hoy.
- **Por qué:** el dueño pidió animaciones donde convengan y eligió la propuesta sin «Ver como tabla».
