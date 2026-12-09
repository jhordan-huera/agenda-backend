# Especificación: La analítica del super admin por mes, con gráficas

**Carpeta**: `specs/057-analitica-por-mes` (rama de trabajo: `dev`) · **Creada**: 2026-12-07

**Estado**: Publicada (2026-12-07, PR back #90 y front #75)

**Repos**:
- **agenda-backend:**
  - la foto de cada mes, en una tabla nueva (migración 062);
  - el cron que la prepara cada mañana;
  - los meses que ya pasaron, que el cron prepara solo;
  - los 12 meses de «Mes a mes» y la ruta;
  - las pruebas, esta spec y la constitución.
- **agenda-front:** el selector «Mes», la pestaña «Mes a mes», las gráficas de las pestañas y la gráfica de la hoja
  de cada negocio.
- **La beta:** no lleva la analítica (spec 016).

**Depende de**: la analítica del super admin (spec 016), publicada.

## Pedido

El dueño del producto, el 2026-12-07, sobre /admin → «Analítica»:

> está bien, se divide por 30 y 90 días, pero si yo quiero analizar cada mes, o sea noviembre, diciembre así,
> entonces implementemos eso y muéstrame en gráficas: líneas, barras, pastel, lo que sea, en todo eso

Se le propuso:
- un selector «Mes» al lado de «30 días» y «90 días»;
- una pestaña nueva, «Mes a mes», con los últimos 12 meses;
- gráficas en las pestañas que ya existen y en la hoja de cada negocio.

Respondió: «si apruebo, haz la spec».

**Cómo es hoy:**
- la analítica sólo mira los últimos 30 o 90 días contados desde hoy: no se puede ver noviembre entero ni comparar un
  mes con el anterior;
- casi todo son tablas y cifras. Las gráficas del super admin están en el Inicio: el mes en curso día a día, los
  emails y los negocios;
- las fotos de la analítica se borran a los 30 días: no queda nada de los meses pasados.

**Para qué sirve:**
- cerrar cada mes con sus cifras y compararlo con el anterior;
- ver de un vistazo si la plataforma crece mes a mes, y qué cambia: inasistencias, reservas online, ingresos;
- leer las cifras más rápido con gráficas.

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - Ver un mes y compararlo con el anterior (Prioridad: P1)

**Por qué esta prioridad:** es lo que pidió el dueño: analizar noviembre, diciembre.

**Prueba independiente:** con citas de prueba conocidas en octubre y noviembre, se elige «Noviembre 2026». Las cifras
de cada pestaña coinciden con las citas de noviembre, y la comparación es con octubre.

1. **Dado** /admin → «Analítica», **entonces** al lado de «30 días» y «90 días» hay un selector **«Mes»**. Lista los
   meses del más reciente al más viejo: «Diciembre 2026 · hasta hoy», «Noviembre 2026», «Octubre 2026»… hasta el
   primer mes con citas en la plataforma.
2. **Dado** que elige «Noviembre 2026», **entonces** «Comparar», «Por tipo» y «Uso y valor» muestran las cifras del 1
   al 30 de noviembre. El crecimiento y las comparaciones son frente a octubre completo. Arriba dice el periodo:
   «Noviembre 2026, frente a octubre».
3. **Dado** que elige el mes en curso, **entonces** las cifras van del día 1 hasta ayer, porque hoy no cuenta, como en
   30 y 90 días. Se comparan con los mismos días del mes anterior: «Del 1 al 6 de diciembre, frente al 1 al 6 de
   noviembre».
4. **Dado** un mes elegido, **entonces** el mes y la pestaña quedan en la dirección de la página. Al recargar, al
   abrir el enlace en otra pestaña o al volver atrás se ve lo mismo.
5. **Dado** que vuelve a «30 días» o «90 días», **entonces** todo funciona como hoy. Al entrar, se ve «30 días»,
   como hoy.
6. **Dado** un mes, **entonces** «Salud y ventas» avisa que la salud y las oportunidades de venta son de hoy y
   muestra las de los últimos 30 días. Esa pestaña mira cosas del momento: el último acceso del equipo, el tope del
   plan, las citas sin cerrar.
7. **Dado** un mes, **entonces** «Comparar» quita de la tabla y del resumen lo que sólo tiene sentido hoy: el último
   acceso, el uso del plan, las agendas, el equipo y la salud. Esas columnas siguen en 30 y 90 días.
8. **Dado** un mes, **entonces** las frases para ventas de «Uso y valor» hablan de ese mes. Por ejemplo: «Agenda360
   gestionó 1.240 citas en noviembre».
9. **Dado** el mes anterior, **entonces** sus cifras se actualizan cada mañana durante todo el mes siguiente, para
   sumar las citas que se cierran tarde (Atendida o No asistió). Después quedan fijas. Arriba dice cuándo se
   prepararon.

---

### Historia 2 - La pestaña «Mes a mes» (Prioridad: P1)

**Por qué esta prioridad:** son las gráficas que pidió el dueño, con lo que no se puede ver hoy: cómo va la
plataforma de un mes a otro.

**Prueba independiente:** con 12 meses de citas de prueba, la pestaña dibuja las gráficas. Las cifras de un mes en
«Mes a mes» son las mismas que se ven al elegir ese mes en las demás pestañas.

1. **Dado** la pestaña nueva **«Mes a mes»**, **entonces** muestra los últimos 12 meses de toda la plataforma,
   contando el mes en curso, en cuatro gráficas:
   - **citas por mes**, en barras partidas en reservas online y citas del panel;
   - **las tasas por mes**, en líneas: inasistencias, cancelaciones, confirmaciones del paciente y reservas online,
     en %;
   - **ingresos por mes**, en barras: los estimados y lo cobrado;
   - **negocios y pacientes por mes**, en barras: negocios con citas en el mes, negocios nuevos y pacientes nuevos.
2. **Dado** el mes en curso, **entonces** se ve distinto del resto (más claro) y dice «hasta hoy», para que nadie lo
   lea como una caída.
3. **Dado** que pasa el puntero, o el foco del teclado, por un mes, **entonces** se ven sus cifras exactas y el
   cambio frente al mes anterior.
4. **Dado** que toca un mes en cualquiera de las gráficas, **entonces** ese mes queda elegido en el selector «Mes» y
   marcado en las cuatro gráficas. Las demás pestañas pasan a mostrar ese mes.
5. **Dado** una plataforma con menos de 12 meses de citas, **entonces** las gráficas empiezan en el primer mes con
   citas. Un mes sin citas en medio sale en cero.
6. **Dado** cualquier periodo elegido, **entonces** «Mes a mes» siempre muestra los últimos 12 meses, con el mes
   elegido marcado si está entre ellos.

---

### Historia 3 - Gráficas en las pestañas de hoy (Prioridad: P2)

**Por qué esta prioridad:** hacen más rápida la lectura de lo que ya existe; las cifras ya se ven en las tablas.

**Prueba independiente:** con el negocio de prueba, cada gráfica muestra lo mismo que su tabla o sus cifras, en 30
días, en 90 días y en un mes.

Todas siguen el periodo elegido: 30 días, 90 días o un mes.

1. **Dado** «Comparar», **entonces** una gráfica de barras muestra los **10 negocios con más citas** del periodo, con
   el periodo anterior en gris al lado. Respeta los filtros de la tabla. Al tocar un negocio se abre su hoja, como
   desde la tabla.
2. **Dado** «Por tipo», **entonces**:
   - un pastel muestra el **reparto de las citas por tipo de negocio**;
   - una gráfica de barras muestra la **demanda por día de la semana** y otra **por hora**. Se puede ver la de
     todos los tipos o la de uno. Hoy sólo se ven los 3 días y las 3 horas con más citas de cada tipo; eso se queda.
3. **Dado** «Salud y ventas», **entonces** un pastel muestra cuántos negocios están **sanos, en riesgo y críticos**.
   Sigue a la pestaña: con un mes elegido, muestra los últimos 30 días.
4. **Dado** «Uso y valor», **entonces**:
   - una gráfica de barras muestra **cuántos negocios usan cada función**, en %, de la más usada a la menos;
   - un pastel muestra **cómo terminaron las citas**: atendidas, no asistió, canceladas y sin cerrar;
   - otro pastel muestra **las reservas online frente a las citas del panel**.
5. **Dado** la hoja que se abre al tocar un negocio en «Comparar», **entonces** una línea muestra **sus citas mes a
   mes** en los últimos 12 meses. El mes en curso va marcado «hasta hoy».

---

### Casos límite

- **El día 1 del mes:** todavía no hay ningún día terminado del mes nuevo. El mes en curso aparece en el selector
  desde el día 2. En «Mes a mes», ese día el mes nuevo sale vacío, marcado «hasta hoy».
- **El mes en curso el día 31 y un mes anterior de 30 días:** se compara con el mes anterior completo. Lo mismo con
  febrero.
- **Meses de distinto largo:** un mes de 31 días se compara con uno de 30 tal cual, como dos meses cerrados.
- **Un negocio creado dentro del mes elegido, o sin citas en el mes con que se compara:** su crecimiento dice
  «nuevo», no «+∞ %», con la misma regla de hoy en 30 y 90 días.
- **Pocos datos:** la regla de hoy vale igual por mes. Un negocio con menos de 10 citas en el mes lleva «pocos
  datos» y no cuenta para su tipo.
- **Un negocio suspendido:** como hoy, sólo salen los negocios activos. Uno suspendido sale de todos los meses,
  también de los pasados, y los totales se vuelven a sumar sin él.
- **Un negocio en otra zona horaria:** su mes va del día 1 al último en su propia hora, como hoy sus 30 días.
- **Cifras que se guardan poco tiempo:**
  - las lecturas de la campana se borran a los 30 días;
  - las cancelaciones con tiempo y la importación de pacientes salen de la actividad, que se borra a los 5 meses.

  En un mes donde alguna falte, «Uso y valor» lo avisa al lado de la cifra. Las citas, los ingresos, los
  recordatorios, las confirmaciones y los pacientes están completos en todos los meses.
- **Volver a preparar un mes no pierde lo que ya contó.** El mes anterior se prepara cada mañana durante todo el mes
  siguiente. Mientras tanto se van borrando las lecturas de la campana. Si una cifra así sale más baja que en la
  preparación anterior, se queda la de antes.
- **Un mes pasado que todavía no se preparó** (por ejemplo, antes de la primera pasada del cron después de publicar):
  no sale en el selector. En «Mes a mes» sale como «sin preparar», no como cero.
- **La foto del día todavía no está** (antes de las 06:00): se ve la última preparada, con su fecha, como hoy.
- **Ingresos en otra moneda:** los ingresos de la plataforma suman los negocios en dólares. Si alguno usa otra
  moneda, no se suma y se avisa cuántos quedan fuera.
- **Muchos tipos de negocio:** cada pastel muestra como mucho 5 partes y junta el resto en «Otros».
- **Un pastel sin datos** (ninguna cita en el periodo): en su lugar, «Sin citas en este periodo», sin un círculo
  vacío.
- **Celular a 390 px:** las gráficas caben sin desplazar la página de lado. Los nombres largos de negocios se cortan
  con «…» y se leen completos al tocarlos.
- **Menos movimiento:** las gráficas aparecen sin animarse.

## Requisitos *(obligatorio)*

### Elegir un mes

- **RF-001**: /admin → «Analítica» DEBE tener, al lado de «30 días» y «90 días», un selector «Mes». Lista los meses
  ya preparados, del más reciente al más viejo. Con el RF-011 son todos, desde el primero con citas en la
  plataforma hasta el mes en curso. El mes en curso aparece desde el día 2, con «hasta hoy».
- **RF-002**: Con un mes cerrado elegido, las cifras DEBEN ser las de ese mes, del día 1 al último, en la zona de
  cada negocio. Las comparaciones y el crecimiento DEBEN ser frente al mes anterior completo.
- **RF-003**: Con el mes en curso, las cifras DEBEN ir del día 1 hasta ayer. Se comparan con los mismos días del mes
  anterior, o con el mes anterior completo si es más corto.
- **RF-004**: Las cifras de un mes DEBEN contarse igual que hoy las de 30 y 90 días: las mismas definiciones, la
  regla de «pocos datos», los mismos tipos y sólo los negocios activos.
- **RF-005**: Con un mes elegido:
  - «Salud y ventas» DEBE avisar que es de hoy y mostrar la de los últimos 30 días;
  - «Comparar» DEBE quitar el último acceso, el uso del plan, las agendas, el equipo y la salud;
  - las frases de ventas DEBEN nombrar el mes.
- **RF-006**: El periodo elegido (30 días, 90 días o el mes) y la pestaña DEBEN quedar en la dirección de la página.
  Sin nada en la dirección, se ve «30 días».
- **RF-007**: Arriba DEBE decir el periodo y con qué se compara, y cuándo se prepararon las cifras.
- **RF-008**: En un mes donde falten cifras que se guardan poco tiempo (campana, cancelaciones con tiempo,
  importación de pacientes), «Uso y valor» DEBE avisarlo al lado de cada una.

### La foto de cada mes

- **RF-009**: Las cifras de cada mes DEBEN prepararse fuera de la página, como las de 30 y 90 días. Cada mañana,
  desde las 06:00 de Ecuador, se preparan el mes en curso y el anterior. La página sólo las lee. Al volver a
  preparar un mes, las cifras que salen de registros que se borran con el tiempo NO DEBEN bajar: si la nueva es más
  baja, se queda la anterior.
- **RF-010**: Las fotos de los meses NO DEBEN borrarse. Las de 30 y 90 días siguen borrándose a los 30 días, como
  hoy.
- **RF-011**: Los meses que pasaron antes de esta función DEBEN prepararse solos, desde el primer mes con citas: el
  cron prepara los que falten en su primera pasada de la mañana. Prepararlos otra vez no duplica nada. (Al hacer el
  plan, 2026-12-07: el cron corre en GitHub y desde este equipo la base de producción sólo se lee, así que un
  comando a mano no podría prepararlos; así tampoco queda un paso más al publicar.)
- **RF-012**: Un negocio suspendido después de preparar la foto de un mes DEBE quitarse al leerla, con los totales
  sumados sin él, como hoy en 30 y 90 días.

### La pestaña «Mes a mes»

- **RF-013**: DEBE haber una pestaña «Mes a mes» con los últimos 12 meses de la plataforma (o desde el primer mes con
  citas, si hay menos), contando el mes en curso. Tiene estas gráficas:
  - citas por mes, online y del panel;
  - inasistencias, cancelaciones, confirmaciones y reservas online, en %;
  - ingresos estimados y cobrados;
  - negocios con citas, negocios nuevos y pacientes nuevos.
- **RF-014**: Las tasas de la plataforma DEBEN contarse con todas las citas juntas del mes, con las mismas reglas
  que las tasas de cada negocio.
- **RF-015**: El mes en curso DEBE verse distinto y decir «hasta hoy». Un mes sin preparar dice «sin preparar».
- **RF-016**: Tocar un mes en una gráfica DEBE elegirlo en el selector y marcarlo en las cuatro gráficas.

### Las gráficas de las pestañas y de la hoja

- **RF-017**: «Comparar» DEBE tener las barras de los 10 negocios con más citas, frente al periodo anterior en gris.
  Respetan los filtros y abren la hoja del negocio.
- **RF-018**: «Por tipo» DEBE tener el pastel del reparto de las citas por tipo, y las barras de la demanda por día
  de la semana y por hora, de todos los tipos o de uno.
- **RF-019**: «Salud y ventas» DEBE tener el pastel de sanos, en riesgo y críticos.
- **RF-020**: «Uso y valor» DEBE tener:
  - las barras del % de negocios que usa cada función;
  - el pastel de cómo terminaron las citas;
  - el pastel de las reservas online frente al panel.
- **RF-021**: La hoja de cada negocio DEBE tener la línea de sus citas en los últimos 12 meses.

### Para todo

- **RF-022**: Las gráficas DEBEN usar los colores del panel y grises: una sola gama. Las únicas excepciones son los
  colores que ya significan algo: los de la salud (sano, en riesgo, crítico) y el gris del periodo anterior. Cada
  pastel tiene como mucho 5 partes más «Otros».
- **RF-023**: Cada gráfica DEBE tener su versión en texto o en tabla para lectores de pantalla, como las del Inicio.
  Sus cifras exactas se leen al pasar el puntero o el foco del teclado.
- **RF-024**: Todo DEBE verse bien en claro y en oscuro, con la letra Geist Mono, contraste AA, foco visible con el
  teclado y nada cortado. En el celular a 390 px, sin desplazar la página de lado.
- **RF-025**: Al cargar, o al cambiar de periodo o de pestaña, nada DEBE empujar lo de abajo. Las gráficas guardan
  su lugar mientras cargan. Con «menos movimiento», no se animan.
- **RF-026**: La analítica NO DEBE mostrar datos de pacientes, sólo cifras por negocio, por tipo y de la plataforma.
  Sólo la ve el super admin; los negocios no ven nada de esto.
- **RF-027**: La constitución DEBE recoger la analítica por mes y sus gráficas, en los dos repos.

### Entidades clave

- **Foto de un mes:**
  - el mes y cuándo se preparó;
  - las cifras de ese mes de cada negocio activo, de cada tipo y de la plataforma, como hoy las de 30 y 90 días;
  - con qué se comparó: el mes anterior completo, o sus mismos días si el mes está en curso.

  Hay una por mes y no se borra.
- **Los 12 meses:** por cada mes, los totales y las tasas de la plataforma y las citas de cada negocio. Salen de las
  fotos de los meses.

## Criterios de éxito *(obligatorio)*

- **CE-001**: Las pruebas del backend, con citas de prueba conocidas, comprueban que:
  - las cifras de un mes cerrado son las de ese mes;
  - el mes en curso se compara con los mismos días del mes anterior;
  - un negocio en otra zona horaria cuenta su mes en su hora;
  - un negocio suspendido no sale en ningún mes;
  - volver a preparar un mes no lo duplica.
- **CE-002**: Las cifras de un mes son las mismas en «Mes a mes» y en las demás pestañas con ese mes elegido.
- **CE-003**: Al cambiar de periodo o de mes en el computador, las cifras y las gráficas aparecen en menos de 2
  segundos. La página carga tan rápido como hoy.
- **CE-004**: Un recorrido con capturas en el computador (1440 px, claro) y en el celular (390 px, oscuro). Cubre:
  - 30 días;
  - un mes cerrado;
  - el mes en curso;
  - las cinco pestañas con sus gráficas;
  - tocar un mes en «Mes a mes»;
  - la hoja de un negocio;
  - recargar con un mes en la dirección.

  En ninguna captura hay nada que se salga o se corte, desplazamiento de lado ni errores en la consola.
- **CE-005**: Los saltos de pantalla, medidos en local al entrar y al cambiar de periodo y de pestaña, quedan en casi
  cero.
- **CE-006**: Las comprobaciones pasan sin errores. En el front: build, lint y todos los `check:*`, con
  `check:contrast` para los colores de las gráficas. En el backend: el typecheck y todas las suites. La migración
  062 se aplica en local sin errores.
- **CE-007**: El dueño del producto ve las capturas y aprueba antes de publicar.

## Supuestos

- **Los meses son meses del calendario.** Cada negocio cuenta el suyo en su propia zona horaria; la lista y los
  nombres de los meses van en la hora de Ecuador.
- **El mes en curso frente a los mismos días del anterior:** es como ya lo hace «Crecimiento del mes» en el Inicio
  (spec 006). Contra el mes anterior completo, el mes en curso siempre parecería ir cayendo.
- **«Hasta hoy» quiere decir hasta ayer:** como en 30 y 90 días, el día de hoy no cuenta porque la foto se prepara
  en la mañana.
- **Sólo los negocios activos, también en los meses pasados**, por la regla del dueño del 2026-11-10. Si se suspende
  un negocio, las cifras de los meses pasados bajan. Por eso «Mes a mes» cuenta los «negocios con citas en el mes» y
  no los negocios activos de cada mes, que no se pueden saber hacia atrás. El crecimiento de los negocios, con los
  suspendidos, ya está en el Inicio.
- **El mes anterior se actualiza durante todo el mes siguiente,** para que cuenten las citas que se cierran tarde.
  Las citas que se cierran después ya no cambian ese mes.
- **Lleva migración (062):** una tabla nueva para las fotos de los meses. Al publicar, primero va la migración, como
  paso aparte. Los meses pasados los prepara el cron solo, en su primera pasada después de las 06:00.
- **Los ingresos son los de hoy:** los estimados son las citas atendidas con precio, y lo cobrado, las citas pagadas.
  Se suman en dólares, la moneda con la que se crean los negocios. El panel no tiene dónde cambiarla.
- **«30 días» sigue siendo lo que se ve al entrar.**
- **Fuera de alcance:**
  - elegir fechas sueltas (de tal día a tal día), semanas o años;
  - descargar las cifras en Excel o PDF;
  - la analítica por mes para los negocios (ya reciben el informe mensual, spec 040);
  - cambiar las gráficas del Inicio o la tarjeta «Frente a su tipo» de la ficha del negocio, que siguen con 30
    días;
  - la beta.
