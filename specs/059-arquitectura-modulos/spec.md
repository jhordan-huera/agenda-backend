# Especificación: La arquitectura por módulos

**Carpeta**: `specs/059-arquitectura-modulos` (rama de trabajo: `dev`) · **Creada**: 2026-12-09

**Estado**: Fase 1 publicada (2026-12-09, PR back #92); fases 2 y 3 sin empezar

**Repos**:
- **agenda-backend:**
  - una base común y un módulo por área del negocio, cada uno con su puerta pública;
  - los dos archivos más grandes repartidos en sus módulos;
  - la comprobación de los límites entre módulos, el mapa de módulos, esta spec y la constitución.
- **agenda-front:**
  - una puerta pública en cada módulo (`features`);
  - los tipos y las llamadas a la API repartidos por módulo;
  - la misma comprobación de límites y su mapa.
- **La beta:** no lo lleva.

**Depende de**: las pruebas en cada PR (spec 045), que son la red de seguridad de este cambio. Está publicada.

## Pedido

El dueño del producto pidió, el 2026-12-09: «quiero tener la arquitectura en nuestro proyecto separado los módulos
para cuando se toque algo no se caiga lo demás. Quiero que esté construido como un proyecto profesional, con código
limpio, comentarios y esas cosas».

Se le propuso:
- separar por módulos, con una regla que impida que un módulo use lo interno de otro;
- hacerlo por fases, sin cambiar nada de lo que hace la app;
- empezar por el backend.

Respondió: «has el pedido que te hago».

**Cómo es hoy:**
- **Backend:**
  - 69 servicios sueltos en una sola carpeta, que se usan entre sí sin reglas;
  - un archivo de 1.521 líneas mezcla pacientes, servicios, citas, horarios y bloqueos;
  - todas las rutas del negocio están en un archivo de 651 líneas;
  - hay 8 archivos de lógica de más de 800 líneas.
- **Front:**
  - ya está separado en 31 módulos (`features`), pero sin puerta pública: cualquiera usa cualquier archivo de otro;
  - todos los tipos viven en un archivo de 2.826 líneas y todas las llamadas a la API en dos archivos (809 y 474
    líneas).
- **Lo que ya está bien:**
  - el código está escrito y comentado en español;
  - en cada PR corren 83 suites de pruebas del backend y 17 comprobaciones del front.

**Para qué sirve:**
- saber qué se toca y qué no al cambiar un área: cada área está en su carpeta, con lo que ofrece a las demás a la
  vista;
- que GitHub avise antes de fusionar si un cambio se mete en las tripas de otro módulo;
- archivos más cortos y fáciles de leer, con un mapa para encontrar dónde está cada cosa.

**Lo que no hace:** separar en módulos no impide por sí solo que algo se rompa. Lo que lo evita son las pruebas, que
ya corren en cada PR, y la regla de límites que agrega esta spec.

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - Cada área en su módulo, en el backend (Prioridad: P1)

**Por qué esta prioridad:** es lo que pidió el dueño, y el backend es donde hoy está todo mezclado.

**Prueba independiente:** se busca dónde se cancela una cita. Está en el módulo de citas, cuyo comentario dice qué
hace y de qué depende. Los demás módulos sólo usan lo que el de citas ofrece en su puerta pública.

**Escenarios de aceptación:**

1. **Dado** el backend reorganizado, **cuando** se mira su carpeta de código, **entonces** hay una base común y un
   módulo por área del negocio, cada uno con su puerta pública y su comentario de cabecera.
2. **Dado** el archivo que hoy mezcla pacientes, servicios, citas, horarios y bloqueos, **cuando** termina la fase 1,
   **entonces** cada parte está en su módulo y ningún archivo de lógica pasa de 800 líneas en esas áreas.
3. **Dado** el archivo con todas las rutas del negocio, **cuando** termina la fase 1, **entonces** las rutas de cada
   área están en su módulo y la lista de rutas de la API es idéntica a la de antes.

---

### Historia 2 - GitHub avisa si se rompe un límite (Prioridad: P1)

**Por qué esta prioridad:** sin esta regla, los módulos se vuelven a mezclar con el tiempo.

**Prueba independiente:** en un cambio de prueba, el módulo de pagos usa un archivo interno del de citas. La
comprobación de límites lo señala con el archivo y la línea, y GitHub marca el PR en rojo.

**Escenarios de aceptación:**

1. **Dado** un módulo que usa lo interno de otro, **cuando** corre la comprobación, **entonces** la lista dice qué
   archivo, qué línea y cuál es el uso correcto (la puerta pública).
2. **Dado** un ciclo entre dos módulos (A usa B y B usa A), **cuando** corre la comprobación, **entonces** lo
   señala, salvo que esté justificado en el mapa.
3. **Dado** que una fase todavía no terminó, **cuando** corre la comprobación, **entonces** sólo informa y no frena
   el PR.
4. **Dado** que terminó la reorganización de un repo, **cuando** un PR rompe un límite, **entonces** la comprobación
   falla y `main` no lo acepta.

---

### Historia 3 - Nadie nota nada (Prioridad: P1)

**Por qué esta prioridad:** la app está en producción. Una reorganización que cambia algo para el equipo o para los
pacientes es un error.

**Prueba independiente:** antes y después de cada fase, en local, se hace el mismo recorrido: iniciar sesión, crear
y cancelar una cita, reservar online, abrir «Tu cita» y el panel del super admin. Todo se ve y funciona igual.

**Escenarios de aceptación:**

1. **Dado** cualquier fase terminada, **cuando** corren las 83 suites, las 17 comprobaciones, el typecheck, el build y
   el lint, **entonces** pasan todas, sin cambiar lo que comprueban.
2. **Dado** cualquier fase terminada, **cuando** se compara la lista de rutas de la API (método y camino) con la de
   antes, **entonces** es idéntica.
3. **Dado** cualquier fase publicada, **cuando** se usa la app, **entonces** las pantallas, los textos, los emails,
   los avisos y el cron siguen igual, y no hubo migración.

---

### Historia 4 - Código que se entiende (Prioridad: P2)

**Por qué esta prioridad:** es lo que hace «profesional» al proyecto para quien lo mantenga, pero no cambia nada
para quien usa la app.

**Prueba independiente:** alguien que no conoce el proyecto busca en el mapa de módulos dónde se calculan los
recordatorios y dónde se manda el email de una cita, y llega a cada archivo sin buscar en todo el código.

**Escenarios de aceptación:**

1. **Dado** el mapa de módulos de un repo, **cuando** se busca un área del negocio, **entonces** dice su módulo, qué
   ofrece y de qué depende.
2. **Dado** el comentario de cabecera de un módulo, **cuando** se lee, **entonces** dice qué hace, qué ofrece y de
   qué módulos depende, en español.
3. **Dado** un comentario que explica una decisión (por qué se hace algo, qué spec lo pidió), **cuando** se mueve su
   código, **entonces** se mueve con él.

---

### Historia 5 - El front, con la misma regla (Prioridad: P2)

**Por qué esta prioridad:** el front ya está separado en módulos. Le faltan la puerta pública, los tipos y la API
por módulo, y la regla.

**Prueba independiente:** se busca el tipo de una cita y la llamada que la cancela. Están en el módulo de citas, y
los demás módulos los usan por su puerta pública.

**Escenarios de aceptación:**

1. **Dado** el front reorganizado, **cuando** se busca una llamada a la API, **entonces** está en el módulo de su
   área; **cuando** se busca un tipo, está en el archivo de su área, y no en uno único.
2. **Dado** el código compartido con el backend (tipos, validaciones, constantes, plantillas de email), **cuando** se
   copia con la herramienta de siempre, **entonces** el backend recibe lo mismo que hoy y sigue teniendo una sola
   fuente.
3. **Dado** que terminó la fase del front, **cuando** un PR usa lo interno de otro módulo, **entonces** la
   comprobación falla.

---

### Casos límite

- **Un módulo necesita algo interno de otro:** se agrega a la puerta pública del otro, con su comentario, o se pasa
  a la base común si lo usan varios.
- **Dos módulos se necesitan entre sí** (por ejemplo, las citas mandan avisos y los avisos leen citas): se rompe el
  ciclo pasando lo común a la base o con una función que recibe lo que necesita. Si no se puede sin cambiar lo que
  hace la app, queda justificado en el mapa.
- **El código compartido con el front** no es de ningún módulo del backend: todos lo pueden usar, como hoy.
- **Las pruebas** pueden usar lo interno de su propio módulo. La comprobación de límites no las cuenta.
- **Las tareas programadas (cron) y los scripts** usan los módulos por su puerta pública, como cualquier otro.
- **Un arreglo urgente o un PR de Dependabot en medio de una fase:** se fusiona en dev y la fase sigue encima. No se
  mezclan funciones nuevas con la reorganización en el mismo commit.
- **Los avisos de errores a Sentry:** la ruta de la petición no cambia, porque las rutas de la API no cambian. Sí
  cambian los nombres de los archivos en las pilas de errores, y es aceptable.
- **Los puntos de entrada que usan Vercel y Lambda:** no cambian de lugar o, si cambian, se comprueba que las dos
  compilan en local.

## Requisitos *(obligatorio)*

### La estructura

- **RF-001**: El backend DEBE organizarse en una base común (lo que usan todos: base de datos, peticiones, sesión,
  errores, auditoría y contexto) y un módulo por área del negocio. Cada archivo de código de la app es de un solo
  módulo o de la base común.
- **RF-002**: Cada módulo DEBE tener una puerta pública: lo único que los demás pueden usar. Lo demás es interno.
- **RF-003**: Los módulos DEBEN usarse entre sí sólo por su puerta pública. La base común NO DEBE depender de ningún
  módulo.
- **RF-004**: Las rutas de la API de cada área DEBEN vivir en su módulo. El archivo único de las rutas del negocio se
  reparte.
- **RF-005**: El archivo que hoy mezcla pacientes, servicios, citas, horarios y bloqueos DEBE repartirse en sus
  módulos.
- **RF-006**: Cada módulo del front DEBE tener su puerta pública, y las llamadas a la API de cada área DEBEN vivir en
  su módulo. Los tipos DEBEN repartirse por área, sin un archivo único; los que se comparten con el backend siguen en
  el código compartido (una sola fuente), repartidos igual.
- **RF-007**: Ningún archivo de lógica de la app DEBE pasar de 800 líneas. Las excepciones son datos (la demo),
  plantillas de email y listas de textos, y van nombradas en el mapa.

### Los límites

- **RF-008**: Una comprobación automática, en los dos repos, DEBE listar:
  - cada uso de lo interno de otro módulo, con el archivo, la línea y el uso correcto;
  - cada dependencia de la base común hacia un módulo;
  - cada ciclo entre módulos que no esté justificado en el mapa.
- **RF-009**: La comprobación DEBE correr en GitHub en cada PR y en cada subida a dev, junto a las pruebas.
  Mientras se reorganiza un repo, sólo informa. Al terminar ese repo, falla si encuentra algo, y `main` no acepta un
  PR que no la pase.
- **RF-010**: La comprobación NO DEBE contar las pruebas que usan lo interno de su propio módulo.

### Sin cambios para nadie

- **RF-011**: NO DEBE cambiar nada de lo que hace la app: las rutas de la API, las respuestas, los mensajes, la base
  de datos (sin migración), las pantallas, los textos, los emails, los avisos ni el cron.
- **RF-012**: Las pruebas de hoy DEBEN pasar sin cambiar lo que comprueban. Sólo puede cambiar de dónde importan el
  código.
- **RF-013**: La lista de rutas de la API (método y camino) DEBE ser idéntica antes y después de cada fase, comprobada
  de forma automática.
- **RF-014**: Lo que se publica DEBE seguir funcionando: la API en Lambda y en Vercel (el respaldo), el front en
  Vercel, el cron de GitHub y los scripts (`dev:local`, las migraciones, la copia y `analytics:refresh`).
- **RF-015**: El código compartido DEBE seguir teniendo una sola fuente, el front, y copiarse al backend con la
  herramienta de siempre, también con los tipos repartidos por módulo.

### Código limpio y comentarios

- **RF-016**: Cada módulo DEBE empezar con un comentario en español: qué hace, qué ofrece y de qué módulos depende.
- **RF-017**: Cada repo DEBE tener un mapa de módulos: qué módulo se encarga de cada área, qué ofrece, de qué depende
  y las excepciones al tamaño o a los ciclos.
- **RF-018**: Los comentarios que hoy explican por qué (decisiones, specs) DEBEN conservarse al mover su código. NO
  DEBEN agregarse comentarios que repitan lo que dice el código.
- **RF-019**: La constitución DEBE recoger la regla de los módulos, en los dos repos.

### Por fases

- **RF-020**: El trabajo DEBE ir por fases. Cada una se puede publicar sola, con todo en verde:
  1. **Backend, parte 1:** la base común, la comprobación (sólo informa), el mapa y las áreas de pacientes, servicios,
     citas, horarios y bloqueos.
  2. **Backend, parte 2:** el resto de las áreas y los archivos de más de 800 líneas; la comprobación pasa a ser
     obligatoria en el backend.
  3. **Front:** las puertas públicas y los tipos y las llamadas a la API por módulo; la comprobación pasa a ser
     obligatoria en el front.
- **RF-021**: Una fase NO DEBE mezclar funciones nuevas con la reorganización en el mismo commit.

### Entidades clave

- **Módulo:** un área del negocio (por ejemplo, citas, pacientes, reserva online, avisos, fidelización, historia
  clínica, facturación, analítica, super admin) con su código, sus rutas, su puerta pública y su comentario de
  cabecera.
- **Base común:** lo que usan todos los módulos y no es de ninguno: la base de datos, las peticiones, la sesión, los
  errores, la auditoría y el contexto.
- **Puerta pública:** lo que un módulo ofrece a los demás. Lo demás es interno.
- **Mapa de módulos:** el documento de cada repo que dice qué módulo hace qué, de qué depende y las excepciones.
- **Comprobación de límites:** lo que revisa en cada PR que se respeten las puertas públicas, que la base no dependa
  de los módulos y que no haya ciclos sin justificar.

## Criterios de éxito *(obligatorio)*

- **CE-001**: Al terminar, en los dos repos, la comprobación encuentra 0 usos de lo interno de otro módulo, 0
  dependencias de la base hacia un módulo y 0 ciclos sin justificar.
- **CE-002**: En cada fase pasan el 100 % de las pruebas (83 suites del backend y 17 comprobaciones del front, o las
  que haya), el typecheck, el build y el lint, sin cambiar lo que comprueban.
- **CE-003**: La lista de rutas de la API tiene 0 diferencias con la de antes, en cada fase.
- **CE-004**: Al terminar, 0 archivos de lógica de más de 800 líneas, fuera de las excepciones del mapa. Hoy son 8 en
  el backend y 2 en el front (los tipos y las llamadas a la API).
- **CE-005**: La app no se vuelve más lenta:
  - la API arranca en local en el mismo tiempo, con un margen del 10 %;
  - el front compilado no crece más de un 1 %.
- **CE-006**: Un recorrido en local antes y después de cada fase da lo mismo: iniciar sesión, crear y cancelar una
  cita, reservar online, abrir «Tu cita» y el panel del super admin, en Chromium a 1440 px y en WebKit a 390 px, sin
  errores en la consola.
- **CE-007**: En el mapa, 10 áreas elegidas al azar llevan cada una a su módulo y a sus archivos.
- **CE-008**: El dueño del producto aprueba cada fase antes de publicarla.

## Supuestos

- **No hay cambios para nadie y no hay migración.** Si al reorganizar aparece un error de la app, se arregla aparte,
  con su propio commit, y no se mezcla con el movimiento de código.
- **Sin dependencias nuevas.** La comprobación de límites es un script propio, como las demás comprobaciones del
  proyecto. Si hiciera falta una dependencia, el plan lo justifica.
- **Los nombres de carpetas y archivos siguen en inglés**, como hoy en el código. Los comentarios, el mapa y los
  mensajes de la comprobación van en español.
- **Las páginas del front** (`pages`) quedan como la entrada de cada ruta y usan los módulos por su puerta pública.
- **La spec 058 se publica antes de la fase 1 o con ella**, porque a `main` sólo entra `dev`. Su migración 063 va
  primero, como siempre.
- **Mientras dura una fase no se empiezan funciones nuevas**, para que la reorganización no choque con ellas. Cada
  fase debe ser corta (días, no semanas).
- **Fuera de alcance:**
  - cambiar de librerías (Express, React, TanStack Query) o la forma de la base de datos;
  - separar el backend en varios servicios o paquetes;
  - pruebas nuevas de cada módulo, más allá de la comprobación de límites y de la lista de rutas;
  - cambiar lo que hace la app o arreglar errores que aparezcan (van aparte);
  - la beta.
