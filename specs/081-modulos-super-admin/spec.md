# Especificación: los módulos del super admin, con sus gráficas

**Carpeta**: `specs/081-modulos-super-admin` (rama de trabajo: `dev`) · **Creada**: 2026-12-29

**Estado**: Aprobada por el dueño del producto (2026-12-29); parte 1, publicada (PR back #132, front #129); parte 2, publicada (PR back #133, front #130); parte 3,
publicada (PR back #134, front #131)

**Repos**:
- **agenda-front:** las pantallas de `/admin`.
- **agenda-backend:** las cifras que faltan. Sólo la parte 2 lleva migración, la 076.
- **La beta:** no lo lleva.

**Depende de**: el Resumen (spec 080), Cobros (068 y 069), la analítica (016, 057 y 066) y Prospectos (075 a 079).

## Pedido

El dueño, el 2026-12-29: «dame nuevas vistas mejoradas, más profesionales, presentables y adecuadas, con gráficas, de todos los módulos que
maneja el super admin». Vio las 12 propuestas y las aprobó. Se hacen en tres partes, y él decide cuándo se publica cada una:

1. **Negocios, Cobros, Prospectos y Analítica.**
2. Calendario, Planes, Usuarios y Categorías.
3. Actividad, WhatsApp, Configuración y Base de datos.

## Escenarios de la parte 1 *(obligatorio)*

### Historia 1 - Negocios (Prioridad: P1)

1. **Entonces** ve cuántos están activos, lo que suman las mensualidades, los que están cerca de su límite y los que no se usan.
2. **Cuando** toca «Cerca del límite» o «Sin uso», **entonces** la lista muestra sólo ésos.
3. **Entonces** ve las altas de seis meses y los negocios por tipo.
4. **Entonces** la lista dice de cada uno sus citas de 30 días, el uso de su plan, su mensualidad y su último uso.

### Historia 2 - Cobros (Prioridad: P1)

1. **Entonces** la tarjeta grande muestra lo cobrado en el mes elegido y en los cinco anteriores.
2. **Entonces** ve cómo se reparte el dinero del mes: cobrado, por revisar, atrasado y por pagar. Sin nada pendiente, «Todo al día».
3. **Entonces** sabe cuántos pagan a tiempo y cuánto espera de los próximos cobros.
4. **Entonces** revisa, confirma y anula como hasta ahora.

### Historia 3 - Prospectos (Prioridad: P1)

1. **Entonces** la lista de hoy es lo primero, con su avance.
2. **Entonces** ve cuántos hay en cada estado, los negocios a los que escribió cada semana y cuántos respondieron, y dónde responden más.
3. **Entonces** elige en «Configurar» qué estados cuentan como respuesta.

### Historia 4 - Analítica (Prioridad: P1)

1. **Entonces** ve las citas, las reservas online, las inasistencias y los negocios sanos, con su cambio.
2. **Entonces** la tarjeta grande muestra las citas o los ingresos día a día, frente al periodo anterior.
3. **Entonces** ve cómo terminaron las citas, y «Sin cerrar» lo lleva a «Comparar».
4. **Entonces** las cinco pestañas siguen igual.

## Escenarios de la parte 2 *(obligatorio)*

- **Calendario:** las citas del mes o de la semana frente al periodo anterior, el promedio, el día más lleno y hoy; el mes con su intensidad,
  la tarjeta grande con los negocios de un día y las citas por día de la semana. Un día abre su panel, como antes.
- **Planes:** cada plan con su precio, sus negocios, lo que deja al mes y lo que incluye; el ingreso por plan y los precios, que se cambian con
  «Editar». Las solicitudes sin responder, arriba.
- **Usuarios:** las cuentas, las que entraron en la semana, las que no tienen negocio (filtra la lista), cuántas entran cada día y por rol. La
  lista dice cuándo entró cada una y se exporta.
- **Categorías:** los negocios y las citas de 30 días por tipo, cuántas se usan, las que llevan historia clínica y la lista.

## Escenarios de la parte 3 *(obligatorio)*

- **Actividad:** las acciones, los emails y los intentos fallidos de hoy, y los últimos 14 días. Las tarjetas abren su pestaña. Los filtros van
  en una línea y la lista es una línea de tiempo, con un ícono según lo que pasó.
- **WhatsApp:** los mensajes enviados y no enviados en el mes, cuántos profesionales respondieron y lo de hoy frente al tope. El chat, igual.
- **Configuración:** siete partes, cada una con su dirección, y arriba el «Estado de la plataforma», que lleva a donde se arregla lo que falta.
  Cambiar de parte no pierde lo que se estaba escribiendo.
- **Base de datos:** cuánto ocupa y cómo creció, cuándo se llenaría, qué hacer, qué ocupa más y qué se borra solo. Lo técnico, en un desplegable.
- **Filtros de todas las listas:** en una línea, con selectores, y los nombres de los negocios enteros (pedido del dueño, 2026-12-29).

### Casos límite

- **La API anterior** (en la ventana de publicación): lo que no trae no se muestra; el resto funciona.
- **Una foto de la analítica sin los días:** la tarjeta grande dice que salen con la próxima.
- **Negocios en varias monedas:** los ingresos no se suman, como hasta ahora.
- **Pocos mensajes:** una especialidad entra en «Dónde responden más» desde 5 negocios escritos.
- **Sin cobros, sin altas o sin mensajes:** cada gráfica dice qué falta.

## Requisitos *(obligatorio)*

- **RF-001:** las mensualidades suman lo que paga cada negocio activo hoy (su precio especial o el de su plan), como su próximo cobro.
- **RF-002:** «Cobrado» va por el día en que se confirmó. El mes en curso se compara con los mismos días del anterior; uno pasado, con el mes entero.
- **RF-003:** «Pagan a tiempo»: de los cobros que vencieron en esos seis meses, los que no llegaron a estar atrasados.
- **RF-004:** las citas de cada día suman lo mismo que las cifras de la foto, también al quitar un negocio suspendido.
- **RF-005:** los meses ya preparados reciben sus días sin cambiar ninguna otra cifra.
- **RF-006:** ningún nombre de estado de los prospectos está escrito en el código. Nada de los prospectos se guarda en la base.
- **RF-007:** los colores salen de la paleta del panel; ámbar, rojo y verde, sólo donde significan algo y siempre con su texto.
- **RF-008:** en el celular todo va en tarjetas y nada se sale, de 280 a 2560 px. Se mide también a 1222 × 865.
- **RF-009:** sin datos de pacientes.
- **RF-010:** de quién entra cada día sólo se guarda la cantidad, sin el super admin y en la hora de Ecuador, 400 días. Con menos de 3 días
  contados, la gráfica lo dice.
- **RF-011:** el ingreso por plan suma las mensualidades de los negocios activos (RF-001).
- **RF-012:** las cifras de Actividad y de WhatsApp son sólo cantidades por día, en la hora de Ecuador: sin nombres, teléfonos ni textos.
- **RF-013:** el estado dice si falta la clave del aviso de prospectos, nunca la clave. Lo que no se pudo leer no sale.

## Criterios de éxito *(obligatorio)*

- **CE-001:** a 1222 × 865, la primera pantalla de cada módulo muestra sus cifras y una gráfica entera.
- **CE-002:** nada de lo que se podía hacer en los módulos se pierde.
