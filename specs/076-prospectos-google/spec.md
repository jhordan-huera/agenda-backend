# Especificación: los prospectos en una hoja de Google, por especialidad

**Carpeta**: `specs/076-prospectos-google` (rama de trabajo: `dev`) · **Creada**: 2026-12-23

**Estado**: Aprobada por el dueño del producto (2026-12-23); publicada (2026-12-23, PR backend #114 y front #109)

**Repos**: agenda-backend (la conexión con la hoja y el código que va en ella; migración 070) y agenda-front (conectar, y la
misma página «Prospectos» sobre la hoja). La beta no lo lleva.

**Depende de**: los prospectos en un Excel (spec 075), publicada. El Excel sigue siendo el modo de quien no conecta una hoja.

## Pedido

El dueño del producto, el 2026-12-23, después de subir su Excel:

> que tal si mejor le hacemos que se conecte con un google sket o excel de google y ahi poder tener mas persona ir cambiando
> el estado

Se le explicó cómo sería y qué tendría que hacer él. Respondió:

> sí, conecta Google Sheets, prepara la spec y prográmalo igual ahi en el excel quiero la parte por especialistas se puede ?

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - Varias personas cambian el estado en la misma lista (Prioridad: P1)

1. **Dada** la hoja conectada, **cuando** alguien cambia un estado en Google Sheets, **entonces** el panel lo muestra al
   volver a la página o en un minuto, y queda en el Historial.
2. **Cuando** el dueño escribe, anota o edita desde el panel, **entonces** se guarda en la hoja.
3. **Dado** que alguien ordenó, movió o insertó filas, **entonces** el cambio del panel cae en el negocio correcto: se busca
   por su nombre, no por su fila.
4. Quien trabaja en la hoja no necesita una cuenta en Agenda360: se comparte desde Google.

### Historia 2 - Por especialidad (Prioridad: P1)

1. **Entonces** cada especialidad es una pestaña de la hoja (Odontología, Psicología, Fisioterapia…) con las mismas columnas.
2. **Cuando** se agrega un negocio de una especialidad nueva, **entonces** se crea su pestaña.
3. **Entonces** el panel filtra por especialidad, también con el Excel.

### Historia 3 - Conectarla (Prioridad: P1)

1. **Entonces** el panel guía los pasos: crear la hoja, pegar el código, publicarlo y pegar el enlace.
2. **Cuando** se conecta, **entonces** pasa todo lo que había: negocios, estados e historial. Si la hoja ya tenía negocios,
   sólo suma los que faltan.
3. **Dado** un enlace o un permiso mal puesto, **entonces** dice qué paso revisar.
4. **Cuando** se desconecta, **entonces** lo de la hoja queda guardado como el Excel del sistema, y la hoja no se toca.

### Historia 4 - Sumar contactos de un Excel (Prioridad: P2)

1. **Cuando** sube un Excel, **entonces** puede agregar sólo los que no están (por nombre o por celular), sin tocar lo demás.
   Con el Excel del sistema también puede reemplazarlo todo, como antes.

### Casos límite

- Una pestaña que no tiene las columnas (notas, cuentas del dueño): se ignora.
- Alguien borró una columna o cambió su título: la página dice cuál y en qué pestaña.
- El mismo negocio en dos pestañas: se ve en las dos y la página lo avisa.
- Un texto que empieza con «=»: es texto, no una fórmula.
- Google no responde: lo dice, y no se pierde lo escrito en la ficha.

## Requisitos *(obligatorio)*

- **RF-001**: Sólo el super admin conecta, ve y cambia los prospectos desde el panel.
- **RF-002**: En la base sólo va la conexión (el enlace y su clave), cifrada. Ningún contacto.
- **RF-003**: La hoja sólo responde a quien tiene la clave, que se genera para cada conexión.
- **RF-004**: El sistema sólo llama a direcciones de Google Apps Script.
- **RF-005**: Los cambios van de uno en uno (con el candado de Google) y se buscan por nombre.
- **RF-006** (cambiado el 2026-12-23): Nada de los prospectos va a la actividad: ni conectar, ni desconectar, ni los cambios.
  El dueño: «no registremos las auditorias de prospectos no me gusta eso asi que no quiero que se guarde nada». Lo que se
  había anotado se borra (migración 072).
- **RF-007** (retirado el 2026-12-23): la pestaña «Prospectos» de /admin → Actividad se quita, porque ya no se anota nada.
- **RF-008** (ampliación del 2026-12-23): El próximo paso y su fecha («Cuándo») salen solos y se pueden cambiar: al escribirle,
  llamarle o hacerle una demostración, «Volver a escribirle» en 3 días; si respondió, «Contestarle» hoy; interesado,
  «Mostrarle la agenda» mañana; cliente o no le interesa, nada. Si cae domingo, el lunes. No pisa lo que escribió alguien. A
  los ya contactados sin fecha les sale desde su última anotación. El dueño: «quiero que me salga automáticamente».
- **RF-009** (ampliación del 2026-12-23): La lista muestra el celular, que se copia al tocarlo como sale en WhatsApp, y el
  buscador lo encuentra escrito de cualquier forma, entero o una parte. El dueño: en WhatsApp salen con otro nombre.
- **RF-010** (ampliación del 2026-12-23): Cada negocio puede tener prioridad (alta, media o baja): quién es más probable que
  compre. Se guarda al inicio de «Notas» («Prioridad alta: motivo.»), sin columna nueva, para no volver a pegar el código de la
  hoja. Se ve, se filtra y se cambia desde el panel. Al subir un Excel, a los que ya están sin prioridad se les pone la suya y
  se conserva su nota.
- **RF-011** (ampliación del 2026-12-23): La lista va por partes: para hoy, más adelante, sin próximo paso (la prioridad alta
  primero) y cerrados. Una fecha sin próximo paso que no pasa de la última anotación es el día en que se le escribió: se sugiere
  lo que sigue.
- **RF-012** (ampliación del 2026-12-23): El primer mensaje explica qué es Agenda360, tres formas en que ayuda según la
  especialidad y propone mostrarlo en 10 minutos. Sólo dice lo que el sistema hace. Saluda por el nombre, sin la especialidad.
- **RF-013** (ampliación del 2026-12-23): Con la hoja de Google, lo que se guarda se ve al momento y se escribe detrás; un aviso dice
  si sigue guardando, si ya está o si falló, con «Reintentar». Si falla, la lista vuelve a lo último que confirmó la hoja. El
  dueño: «por qué se demora tanto en guardar». Google tarda unos segundos en contestar.

## Criterios de éxito *(obligatorio)*

- **CE-001**: Un estado cambiado en la hoja se ve en el panel en menos de un minuto con la página abierta.
- **CE-002**: Al conectar no se pierde ningún negocio, estado ni anotación.
- **CE-003**: Ordenar la hoja no hace que un cambio caiga en otro negocio.

## Fuera de alcance

- Saber en el panel qué persona cambió algo: lo guarda Google (Archivo → Historial de versiones).
- Crear la hoja sola, sin los pasos del dueño: necesita la conexión directa con Google, que está parada.
