# Especificación: Rediseño de la analítica del super admin («Tablero compacto»)

**Carpeta**: `specs/066-rediseno-analitica` (rama de trabajo: `dev`) · **Creada**: 2026-12-17

**Estado**: Publicada (2026-12-17, PR front #95 y back #100)

**Repos**:
- **agenda-front:** la página /admin/analytics y sus cinco pestañas.
- **agenda-backend:** sólo esta spec y la enmienda de la constitución (las gráficas de la analítica pueden moverse
  y dejan de llevar «Ver como tabla» cuando ya muestran sus cifras). Sin cambios en la API ni migración.
- **La beta:** no lleva la analítica (spec 016).

**Depende de**: la analítica del super admin (spec 016) y la analítica por mes (spec 057), publicadas. Usa los mismos
datos: la foto que el cron prepara cada mañana.

## Pedido

El dueño del producto, el 2026-12-17, sobre /admin → «Analítica»:

> dame rediseñando la pantalla de analitica de super admin hay muchos espacios en blanco has que tenga un buen diseño
> de ui/ux para que se vea profesionalmante si hay animaciones y crees que es conveniente ponerlas ponlas

Se le mostraron dos propuestas en un lienzo (https://claude.ai/artifact/Txi1khV7Cs17SBDWPGRgpq): la A, «Tablero
compacto», y la B, «Informe por secciones». Eligió la A: «usa el tablero compacto, haz la spec y el plan».

**Cómo es hoy** (capturas a 1440 px con los datos de prueba):
- en una misma fila hay tarjetas de distinta altura y bajo la más corta queda un hueco: «Mes a mes», «Salud y
  ventas» y «Uso y valor»;
- en «Salud y ventas», «Cómo están los negocios» ocupa media fila y la otra mitad queda vacía; «En riesgo» es una
  tarjeta casi vacía cuando todos están sanos, y las tres cifras de arriba repiten lo que dice la dona;
- «Por tipo de negocio» pone una tarjeta casi igual por cada tipo, con el mismo aviso de «Pocos datos» repetido:
  unos 2.000 px de alto con 5 tipos;
- en «Comparar», la gráfica «Los 10 con más citas» repite lo que dice la lista de debajo;
- en «Uso y valor», las tablas se cortan por el borde: la columna de inasistencias no se ve sin desplazarse;
- cada tarjeta lleva un texto largo debajo del título, y cada gráfica su «Ver como tabla»;
- las cifras clave (citas, ingresos, salud) sólo se ven en «Comparar».

**Para qué sirve:**
- que la página se vea como un sistema de gestión profesional, sin huecos ni piezas repetidas;
- leer el estado de la plataforma de un vistazo, en cualquier pestaña;
- encontrar más rápido a quién llamar y a quién ofrecerle un plan mejor.

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - El estado de la plataforma de un vistazo (Prioridad: P1)

**Por qué esta prioridad:** es la primera impresión de la página y lo que más se mira: si la plataforma crece, cuánto
factura y si hay algo que atender.

**Prueba independiente:** con los datos de prueba, en cada una de las 5 pestañas se ven arriba las mismas cifras
clave, que coinciden con las de la foto del periodo elegido.

1. **Dado** /admin → «Analítica», **entonces** el encabezado ocupa una sola franja: a la izquierda el título, el
   periodo («17 nov – 16 dic, frente a los 30 días anteriores») y un distintivo «Datos de hoy, 07:20»; a la derecha
   los botones «30 días» y «90 días» y el selector del mes. La explicación de cómo se preparan las cifras sale al
   tocar el distintivo, no ocupa una línea fija.
2. **Dado** cualquier pestaña, **entonces** debajo del encabezado hay una **franja de cifras clave** en una sola
   tarjeta dividida en celdas:
   - **Citas**, con su cambio frente al periodo anterior y cuántas fueron antes;
   - **Ingresos estimados**, con lo cobrado;
   - **Reservas online**, en %, con cuántas de cuántas citas;
   - **Sin cerrar**, con en cuántos negocios;
   - **Salud**, con cuántos sanos de cuántos y cuántos en riesgo o críticos.
3. **Dado** que toca «Sin cerrar» o «Salud» en la franja, **entonces** pasa a «Comparar» con la tabla ordenada por
   esa cifra, como hoy hacen esas tarjetas.
4. **Dado** un mes elegido, **entonces** la franja muestra las cifras de ese mes y no muestra «Salud», que es de hoy
   (spec 057). Las demás celdas se reparten el ancho.
5. **Dado** negocios con distintas monedas, **entonces** «Ingresos estimados» dice «Varias monedas» y cuáles, sin
   sumarlas, como hoy.
6. **Dado** el celular (390 px), **entonces** la franja pasa a dos columnas y nada se corta.

---

### Historia 2 - Comparar los negocios en una sola tabla (Prioridad: P1)

**Por qué esta prioridad:** «Comparar» es la pestaña que abre por defecto y hoy repite la misma información en una
gráfica y en una lista.

**Prueba independiente:** con los datos de prueba, la tabla muestra los 5 negocios activos con las mismas cifras que
hoy dan la gráfica, la lista y la hoja de cada negocio.

1. **Dado** «Comparar», **entonces** hay una barra de herramientas en una fila: buscar por nombre, el tipo de negocio,
   el plan (Todos, Free, Pro, Business, cada uno con cuántos quedan), **«Ordenar por»** (antes «Comparar por», con las
   mismas cifras que hoy) y «Exportar CSV».
2. **Dado** la tabla, **entonces** cada negocio es una fila con: el puesto; el nombre, su tipo y su plan; **las citas**
   con una barra del periodo y otra fina del periodo anterior, la cifra y el cambio; los ingresos estimados; las
   reservas online; las inasistencias; las citas sin cerrar; y la salud con sus puntos. Ya no hay gráfica de «Los 10
   con más citas» encima.
3. **Dado** que ordena por una cifra que no es una de esas columnas (por ejemplo «Ticket promedio» o «Último acceso»),
   **entonces** esa cifra aparece como columna, con su barra, al lado del nombre, y la tabla queda ordenada por ella.
4. **Dado** que toca el título de una columna, **entonces** la tabla se ordena por esa cifra y «Ordenar por» lo
   refleja. Un segundo toque invierte el orden («Mayor primero» o «Menor primero»).
5. **Dado** filtros o una búsqueda, **entonces** la tabla termina en una fila de totales de los negocios que se ven
   («Total de 3 negocios»). La franja de arriba sigue siendo de toda la plataforma.
6. **Dado** que toca un negocio, **entonces** se abre su hoja de detalle, como hoy.
7. **Dado** un negocio con menos de 10 citas, **entonces** lleva «Pocos datos» junto al nombre, y una sola nota al pie
   de la tabla explica qué significa.
8. **Dado** un mes elegido, **entonces** salen de la tabla las cifras que sólo tienen sentido hoy (último acceso, uso
   del plan, agendas, equipo y salud), como hoy.
9. **Dado** la cifra elegida, **entonces** sigue en la dirección (`?cifra=`) como hoy, para compartirla.
10. **Dado** el celular, **entonces** la tabla se desplaza de lado dentro de su tarjeta con el nombre del negocio
    fijo a la izquierda.

---

### Historia 3 - Salud y ventas sin huecos y con a quién llamar (Prioridad: P2)

**Por qué esta prioridad:** es la pestaña para actuar: a quién llamar porque puede irse y a quién ofrecerle un plan
mejor.

**Prueba independiente:** con un negocio de prueba en riesgo y otro listo para subir de plan, la pestaña muestra los
dos con sus motivos y los botones de contacto de su propietario.

1. **Dado** «Salud y ventas», **entonces** una tarjeta **«Cómo están los negocios»** junta lo que hoy son tres
   cifras y una dona: cuántos sanos de cuántos, una barra partida por grupo (sanos, en riesgo, críticos) y una línea
   por grupo con sus puntos (70 a 100, 40 a 69, menos de 40) y cuántos hay.
2. **Dado** la misma tarjeta, **entonces** al pie dice **lo que más les resta**: los motivos de salud más repetidos y
   en cuántos negocios (por ejemplo, «Nadie del equipo entra hace más de 90 días: 2 negocios»).
3. **Dado** que todos están sanos, **entonces** «Ninguno en riesgo» va dentro de esa tarjeta, en una línea. No hay una
   tarjeta «En riesgo» vacía.
4. **Dado** negocios en riesgo o críticos, **entonces** sale una tarjeta **«En riesgo»** a lo ancho, los críticos
   primero, cada uno con sus puntos, sus motivos y el contacto del propietario (llamar, WhatsApp y email), como hoy.
5. **Dado** la pestaña, **entonces** debajo de «Cómo están los negocios», que va como una franja a lo ancho, sigue
   **«Listos para subir de plan»** en dos columnas: cada negocio con su plan, su tipo, sus motivos, la sugerencia
   («Ofrecerle Business», «Ofrecerle Pro», «Ofrecerle más agendas»), sus citas y su crecimiento, y los mismos botones
   de contacto del propietario. *(Cambio al implementar, 2026-12-17: lado a lado, la lista era mucho más alta que la
   salud y dejaba un hueco dentro de su tarjeta.)*
6. **Dado** un mes elegido, **entonces** la pestaña avisa que la salud y las ventas son de hoy y muestra las de los
   últimos 30 días, como hoy.

---

### Historia 4 - Cada tipo de negocio en una tabla (Prioridad: P2)

**Por qué esta prioridad:** es la pestaña con más espacio perdido: 5 tarjetas casi iguales.

**Prueba independiente:** con los datos de prueba, la pestaña mide la mitad de alto o menos que hoy y muestra las
mismas cifras de cada tipo.

1. **Dado** «Por tipo de negocio», **entonces** arriba, en una fila y con la misma altura: **«Citas por tipo»**, en
   barras de mayor a menor con la cifra y el % de cada tipo (en lugar de la dona), y **«Demanda»**, con las citas por
   día de la semana y por hora de inicio lado a lado y el selector del tipo, como hoy.
2. **Dado** la tabla **«Cada tipo de negocio»**, **entonces** cada tipo es una fila con: sus citas; sus negocios
   activos y cuántos tienen 10 citas o más; el valor típico (la mediana de reservas online, inasistencias y
   cancelaciones) o «Pocos datos»; los dos días y las dos horas de más demanda.
3. **Dado** que abre una fila, **entonces** se ven todos sus valores típicos (también confirmadas, ticket promedio y
   citas por agenda), sus días y horas de más demanda con sus citas, y sus negocios con sus citas y su salud, cada uno
   con enlace a su ficha, como hoy.
4. **Dado** tipos con pocos datos, **entonces** la explicación («hacen falta 3 negocios con 10 citas o más») sale una
   sola vez, sobre la tabla, y no en cada tipo.

---

### Historia 5 - «Mes a mes» y «Uso y valor» ordenados (Prioridad: P3)

**Por qué esta prioridad:** ya funcionan; el cambio es de orden y de espacio.

**Prueba independiente:** con los datos de prueba, cada cifra que hoy muestran las dos pestañas sigue visible, sin
huecos bajo las tarjetas y sin tablas cortadas.

1. **Dado** «Mes a mes», **entonces** «Citas por mes» (online y del panel) e «Ingresos por mes» (estimados y
   cobrados) van lado a lado con la misma altura; debajo, **las tasas** en una fila de cuatro (reservas online,
   inasistencias, cancelaciones y confirmadas por el paciente); y al final la tabla **«Mes por mes»**, una fila por mes
   con citas, online, del panel, ingresos estimados, cobrado, negocios con citas, negocios nuevos y pacientes nuevos.
   La tabla reemplaza la gráfica de «Negocios y pacientes».
2. **Dado** una tasa sin datos (por ejemplo, confirmadas cuando nadie usa los recordatorios), **entonces** su lugar
   dice «Sin datos» con el motivo, en vez de unos ejes vacíos.
3. **Dado** que toca un mes en una gráfica o en la tabla, **entonces** queda elegido para las demás pestañas, como
   hoy. El mes en curso sigue marcado como «hasta hoy» y el elegido se ve resaltado.
4. **Dado** «Uso y valor», **entonces** arriba van **«Adopción de cada función»** en dos columnas y, al lado con la
   misma altura, **«Las citas del periodo»** con dos barras partidas: cómo terminaron (atendidas, no asistió,
   canceladas, sin cerrar) y quién las agendó (la página de reservas o el negocio), con cifras y %. Ya no hay donas.
5. **Dado** «Para ventas», **entonces** las frases van en dos columnas, cada una con «Copiar», y no salen las que dan
   0 (por ejemplo, «Agenda360 envió 0 recordatorios»). Si todas dan 0, dice que todavía no hay cifras para ventas en
   el periodo.
6. **Dado** las tablas «Funciones de cada negocio» y «Valor del periodo», **entonces** se ven enteras a 1440 px; si
   no caben, se desplazan de lado dentro de su tarjeta con el nombre del negocio fijo. Nada se corta por el borde.

---

### Historia 6 - Movimiento que ayuda a leer (Prioridad: P3)

**Por qué esta prioridad:** el dueño pidió animaciones donde convenga; son un acabado, no cambian las cifras.

**Prueba independiente:** con el sistema en «reducir movimiento», nada se mueve; sin él, cada animación dura menos de
un segundo y la página sigue respondiendo mientras ocurre.

1. **Dado** que abre la página, **entonces** las cifras de la franja cuentan hasta su valor en menos de un segundo.
2. **Dado** que cambia el periodo, **entonces** las cifras de la franja cuentan desde el valor anterior hasta el nuevo
   cuando llega la foto; mientras tanto se queda la anterior (spec 057).
3. **Dado** que abre una pestaña, **entonces** su contenido entra con un fundido corto y las barras de sus gráficas
   crecen desde su base, una detrás de otra, en menos de un segundo en total.
4. **Dado** que filtra, busca u ordena la tabla, **entonces** nada se anima: las filas cambian al momento.
5. **Dado** «reducir movimiento» en el aparato, **entonces** no hay ninguna animación: todo aparece en su sitio.

---

### Casos límite

- **Sin foto todavía** (antes de las 06:00 del primer día): se ve el aviso de hoy («Las cifras se preparan cada
  mañana»), sin franja ni pestañas.
- **Falla la carga:** el aviso de error con «Reintentar», como hoy. Si falla sólo la lista de meses, no hay selector
  de mes ni «Mes a mes», y lo demás sigue (spec 057).
- **Un `?mes=` que no está preparado:** se ven los 30 días y la dirección lo corrige, como hoy.
- **Ningún negocio activo:** cada pestaña dice «Aún no hay negocios activos» en una línea, sin tarjetas vacías.
- **Muchos negocios** (50 o más): la tabla de «Comparar» los muestra todos, con los títulos de las columnas visibles
  al bajar.
- **Un tipo con muchos negocios:** la fila del tipo no crece; sus negocios se ven al abrirla.
- **12 meses en «Mes a mes»:** las barras se angostan para caber; ninguna etiqueta se pisa a 390 px.
- **Búsqueda sin resultados:** la tabla dice que ningún negocio coincide, con un botón para quitar los filtros.
- **Colores propios del panel del super admin:** todas las piezas toman su color y sus tonos; el contraste sigue en
  AA, en claro y en oscuro.
- **Modo oscuro:** las mismas piezas con los tonos oscuros del tema.

## Requisitos *(obligatorio)*

### El encabezado y la franja

- **RF-001**: El encabezado DEBE ocupar una franja: título, periodo y distintivo «Datos de hoy, HH:MM» a la izquierda;
  «30 días», «90 días» y el mes a la derecha. La explicación de cuándo se preparan las cifras DEBE estar al tocar el
  distintivo.
- **RF-002**: La franja de cifras clave DEBE verse en las 5 pestañas, con citas (y su cambio), ingresos estimados (y
  cobrado), reservas online, sin cerrar y salud, de toda la plataforma en el periodo elegido.
- **RF-003**: «Sin cerrar» y «Salud» DEBEN llevar a «Comparar» con la tabla ordenada por esa cifra.
- **RF-004**: Con un mes elegido, la franja NO DEBE mostrar «Salud».
- **RF-005**: La pestaña y el periodo DEBEN seguir en la dirección (`?pestana=`, `?dias=`, `?mes=`), y la cifra de
  «Comparar» en `?cifra=`.

### Comparar

- **RF-006**: «Comparar» DEBE mostrar una sola tabla de negocios activos con puesto, nombre, tipo, plan, citas (barra
  del periodo y del anterior, cifra y cambio), ingresos estimados, reservas online, inasistencias, sin cerrar y salud.
  La gráfica «Los 10 con más citas» DEBE desaparecer.
- **RF-007**: «Ordenar por» DEBE ofrecer las mismas cifras que hoy «Comparar por»; si la elegida no es una columna fija,
  DEBE aparecer como columna con su barra.
- **RF-008**: El título de cada columna DEBE ordenar la tabla por esa cifra y un segundo toque invertir el orden.
- **RF-009**: Con filtros o búsqueda, la tabla DEBE terminar con una fila de totales de lo que se ve.
- **RF-010**: Buscar, filtrar por tipo y plan, exportar CSV (con todas las cifras) y abrir la hoja de un negocio DEBEN
  funcionar como hoy.

### Salud y ventas

- **RF-011**: «Cómo están los negocios» DEBE juntar cuántos sanos de cuántos, la barra por grupo, una línea por grupo con
  sus puntos y cuántos, y lo que más les resta.
- **RF-012**: Sin negocios en riesgo, «Ninguno en riesgo» DEBE ir dentro de esa tarjeta; con negocios en riesgo DEBE
  salir la tarjeta «En riesgo» a lo ancho, críticos primero, con motivos y contacto del propietario.
- **RF-013**: «Cómo están los negocios» DEBE ir como una franja a lo ancho y «Listos para subir de plan» debajo, en dos
  columnas, sin huecos dentro de las tarjetas; cada negocio DEBE llevar su sugerencia de plan y el contacto de su
  propietario.

### Por tipo de negocio

- **RF-014**: «Citas por tipo» DEBE mostrarse en barras horizontales de mayor a menor, con cifra y %.
- **RF-015**: «Citas por tipo» y «Demanda» DEBEN ir en una fila con la misma altura.
- **RF-016**: Los tipos DEBEN ir en una tabla, una fila por tipo, que se abre para ver todos sus valores típicos, su
  demanda y sus negocios; el aviso de «Pocos datos» DEBE salir una sola vez.

### Mes a mes y Uso y valor

- **RF-017**: «Mes a mes» DEBE mostrar citas e ingresos lado a lado, las 4 tasas en una fila y la tabla «Mes por mes»
  en lugar de la gráfica de negocios y pacientes; elegir un mes desde una gráfica o desde la tabla DEBE funcionar como
  hoy.
- **RF-018**: Una tasa sin datos DEBE decir «Sin datos» y por qué.
- **RF-019**: «Uso y valor» DEBE mostrar la adopción en dos columnas junto a «Las citas del periodo» (dos barras
  partidas, sin donas), con la misma altura.
- **RF-020**: «Para ventas» NO DEBE mostrar frases que dan 0.
- **RF-021**: Ninguna tabla DEBE cortarse por el borde: o cabe, o se desplaza de lado dentro de su tarjeta con el
  nombre fijo.

### Para todo

- **RF-022**: Las tarjetas de una misma fila DEBEN tener la misma altura; si una tarjeta queda sola, DEBE ocupar la
  fila entera.
- **RF-023**: Cada tarjeta DEBE llevar un título y, como mucho, una línea de explicación; lo demás va en una ayuda o en
  una nota al pie.
- **RF-024**: Las gráficas DEBEN mostrar sus cifras a la vista (o al pasar el puntero o el foco, cuando son muchas),
  tener su frase para los lectores de pantalla y, donde una tabla en la misma pestaña ya trae las cifras, no llevar
  «Ver como tabla».
- **RF-025**: Las animaciones DEBEN ser las de la historia 6, durar menos de un segundo, no repetirse al filtrar u
  ordenar, y no existir con «reducir movimiento».
- **RF-026**: Los colores DEBEN salir del tema (el color del panel, sus tonos y grises); el verde, el ámbar y el rojo
  sólo para la salud. DEBE verse bien en claro, en oscuro y con los colores propios de cada super admin.
- **RF-027**: La letra DEBE seguir siendo Geist Mono y los íconos los de la app.
- **RF-028**: Las cifras DEBEN ser las mismas que hoy para la misma foto: no cambia ningún cálculo.
- **RF-029**: La página NO DEBE mostrar datos de pacientes; sólo cifras por negocio y el contacto de cada
  propietario, como hoy.

### Entidades clave

No hay datos nuevos. La página lee lo mismo que hoy:
- **La foto de un periodo** (30 días, 90 días o un mes): las cifras de la plataforma, de cada negocio y de cada tipo.
- **La serie de meses**: los últimos 12 meses de la plataforma, para «Mes a mes».

## Criterios de éxito *(obligatorio)*

- **CE-001**: A 1440 px, ninguna tarjeta deja bajo ella un hueco de más de 24 px frente a la de al lado, en ninguna
  de las 5 pestañas.
- **CE-002**: Con los mismos datos de prueba, «Por tipo de negocio» mide como mucho la mitad de alto que hoy (hoy
  unos 2.025 px a 1440 px).
- **CE-003**: A 1440 px y a 390 px, ninguna tabla, gráfica o texto se corta por el borde de la pantalla.
- **CE-004**: A 1440 × 900, en cualquier pestaña, las cinco cifras clave se ven sin bajar.
- **CE-005**: Cada cifra que hoy se ve en las 5 pestañas sigue visible en algún lugar de la misma pestaña (o al
  abrir una fila): ninguna se pierde.
- **CE-006**: Para la misma foto, cada cifra coincide con la de hoy.
- **CE-007**: Con «reducir movimiento», ninguna animación; sin él, ninguna dura más de 1 segundo.
- **CE-008**: El contraste de los textos y de las barras cumple AA en claro y en oscuro, también con otros colores de
  panel.
- **CE-009**: La página no se vuelve más lenta: el tiempo hasta ver las cifras es igual al de hoy o menor, y no se
  agrega ninguna dependencia.

## Supuestos

- **Sólo el front.** Los datos ya existen en la foto; no cambia la API, ni el cron, ni la base.
- **La hoja del negocio no cambia.** La hoja que se abre al tocar un negocio y la ficha del negocio siguen como hoy.
- **La franja es de toda la plataforma.** Los filtros de «Comparar» sólo cambian la tabla y su fila de totales; así
  la franja dice lo mismo en todas las pestañas.
- **«Ordenar por» reemplaza a «Comparar por»** con las mismas cifras; el nombre cambia porque la tabla ya muestra
  varias cifras a la vez.
- **Los botones de contacto en «Listos para subir de plan»** son los mismos que hoy tiene «En riesgo» (llamar,
  WhatsApp y email al propietario). No envían nada solos.
- **La enmienda de la constitución.** El principio VII dice hoy que las gráficas van «sin animación» y con «Ver como
  tabla». El dueño pidió animaciones donde convengan y eligió la propuesta sin «Ver como tabla», así que el plan
  enmienda ese punto para la analítica: animaciones cortas que se apagan con «reducir movimiento», y «Ver como tabla»
  sólo donde las cifras no se ven de otra forma.
- **Sin dependencias nuevas.** Se usan las piezas de la app y la librería de gráficas que ya está.
