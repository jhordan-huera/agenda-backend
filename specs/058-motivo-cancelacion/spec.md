# Especificación: El motivo de la cancelación de una cita

**Carpeta**: `specs/058-motivo-cancelacion` (rama de trabajo: `dev`) · **Creada**: 2026-12-08

**Estado**: Publicada (2026-12-09, PR back #92 y front #77)

**Repos**:
- **agenda-backend:**
  - el motivo y la nota guardados en la cita (migración 063);
  - las cancelaciones del panel exigen el motivo; la del paciente lo acepta sin exigirlo;
  - la actividad y la descarga de datos con el motivo;
  - las pruebas, esta spec y la constitución.
- **agenda-front:**
  - el motivo al cancelar desde la ficha de la cita, al cancelar «ésta y las siguientes» y al corregir a «Cancelada»;
  - el motivo opcional del paciente en «Tu cita»;
  - el motivo en la ficha de la cita cancelada y en el historial del paciente.
- **La beta:** no lo lleva por ahora.

**Depende de**:
- la página «Tu cita» (spec 010);
- las citas que se repiten (spec 011);
- «Corregir estado» (spec 020).

Las tres están publicadas.

## Pedido

El dueño del producto preguntó, el 2026-12-08: «¿cuando se cancela una cita pide el motivo al profesional, por qué se
canceló?». Se le respondió que no, y se le recomendó:
- un motivo obligatorio para el equipo;
- interno, sin que lo vea el paciente;
- opcional para el paciente cuando cancela desde «Tu cita».

Respondió: «si, haz la spec con tus recomendaciones».

**Cómo es hoy:**
- al tocar «Cancelar cita», el panel sólo pregunta «¿Cancelar esta cita?» y avisa si se le escribirá al paciente.
  Lo mismo al cancelar «ésta y las siguientes» de una serie y cuando el paciente cancela desde «Tu cita»;
- sólo queda quién canceló y cuándo, en la actividad;
- en producción, del 6 de octubre al 7 de diciembre, las 7 cancelaciones las hizo el equipo y 6 fueron con menos de
  24 horas de aviso. No se sabe por qué.

**Para qué sirve:**
- saber por qué se cae cada cita: si avisó el paciente, si no pudo el profesional o si sólo se movió de fecha;
- ver el motivo en la ficha de la cita y en el historial del paciente, sin buscarlo en la actividad;
- más adelante, contar las cancelaciones por motivo en los reportes.

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - El equipo cancela con un motivo (Prioridad: P1)

**Por qué esta prioridad:** es lo que pidió el dueño. Casi todas las cancelaciones las hace el equipo.

**Prueba independiente:** se cancela una cita desde su ficha eligiendo «El profesional no puede atender» con una nota.
La ficha de la cita cancelada muestra el motivo, la nota, quién la canceló y cuándo, y la actividad lo registra.

1. **Dado** la ficha de una cita Pendiente o Confirmada, **cuando** toca «Cancelar cita», **entonces** el diálogo
   «¿Cancelar esta cita?» pide el **motivo**, con cuatro opciones:
   - «El paciente avisó que no puede»;
   - «El profesional no puede atender»;
   - «Se cambió a otra fecha»;
   - «Otro».

   Debajo hay una **nota opcional**, de hasta 300 caracteres.
2. **Dado** que no eligió ningún motivo, **entonces** «Cancelar cita» no cancela: el diálogo pide elegir uno, sin
   cerrarse ni perder lo escrito.
3. **Dado** «Otro» sin nota, **entonces** se cancela igual.
4. **Dado** que confirma, **entonces** la cita queda cancelada como hoy:
   - la hora queda libre;
   - el paciente recibe su email si está marcado «Avisar al paciente»;
   - le llega la copia al profesional;
   - se ofrece el WhatsApp.

   **Nada de eso lleva el motivo.**
5. **Dado** una cita cancelada, **entonces** su ficha muestra «Motivo: El profesional no puede atender», la nota si
   la hay, y «Cancelada por {miembro del equipo} el {día y hora}».
6. **Dado** el historial del paciente, **entonces** la cita cancelada lleva su motivo al lado de «Cancelada».
7. **Dado** la actividad, **entonces** la cancelación dice el motivo y que hubo una nota, sin su texto.

---

### Historia 2 - Las otras formas de cancelar del panel (Prioridad: P1)

**Por qué esta prioridad:** si una sola forma de cancelar no pide el motivo, el dato queda incompleto.

**Prueba independiente:** se cancela «ésta y las siguientes» de una serie de 8 citas desde la 5.ª, con «Se cambió a
otra fecha». Las 4 canceladas llevan ese motivo. Después se corrige a «Cancelada» una cita Atendida y queda con el
motivo elegido y el texto de la corrección como nota.

1. **Dado** «Cancelar ésta y las siguientes» de una serie, **entonces** el diálogo pide el mismo motivo y la misma
   nota opcional. Todas las citas que se cancelan quedan con ese motivo.
2. **Dado** «Corregir estado» de una cita Atendida (sólo el propietario, spec 020), **cuando** elige «Cancelada»,
   **entonces** también pide el motivo de la lista. El texto de la corrección, que ya es obligatorio (de 10 a 300
   caracteres), queda como la nota del motivo.
3. **Dado** una corrección a «No asistió» o «Confirmada», **entonces** no pide el motivo, como hoy.
4. **Dado** un panel abierto desde antes de publicar, **cuando** intenta cancelar sin motivo, **entonces** la
   cancelación no se hace y dice que se actualice la página para cancelar con el motivo. La cita no cambia.

---

### Historia 3 - El paciente dice por qué cancela (Prioridad: P2)

**Por qué esta prioridad:** hoy ningún paciente cancela desde «Tu cita». Sirve cuando empiecen a hacerlo, pero no
debe ponerles trabas.

**Prueba independiente:** desde «Tu cita», el paciente cancela una vez eligiendo «Prefiero otra fecha» y otra vez sin
elegir nada. Las dos se cancelan. En el panel, la primera muestra el motivo del paciente y la segunda no muestra
ninguno.

1. **Dado** «Cancelar mi cita» en «Tu cita», **entonces** el diálogo ofrece un motivo **opcional**:
   - «No puedo ir a esa hora»;
   - «Prefiero otra fecha»;
   - «Ya no la necesito»;
   - «Otro».

   También ofrece una nota opcional de hasta 300 caracteres, con el aviso «Lo verá el consultorio».
2. **Dado** que no elige ni escribe nada, **entonces** cancela igual que hoy.
3. **Dado** que eligió un motivo, **entonces** la ficha de la cita en el panel dice «Motivo del paciente: Prefiero
   otra fecha», la nota si la hay, y «Cancelada por el paciente desde su email el {día y hora}».
4. **Dado** la cancelación del paciente, **entonces** el aviso al celular del propietario, el email de cancelación,
   su copia al profesional y la actividad funcionan como hoy. El aviso al celular no lleva ni el motivo ni la nota.
   La actividad suma el motivo y, si la hay, que hubo una nota, sin su texto.

---

### Casos límite

- **Una cita con varias personas:** el motivo es de la cita. En «Tu cita» sólo cancela el paciente principal, como
  hoy.
- **Una nota sólo con espacios** cuenta como sin nota. Una nota de más de 300 caracteres no se acepta: se dice el
  límite antes de enviar.
- **Dos personas cancelan la misma cita a la vez:** la primera la cancela con su motivo. La segunda ve que ya está
  cancelada y no cambia el motivo.
- **La cita deja de estar cancelada** (desde la ficha pasa a Confirmada, Atendida o No asistió): el motivo y la nota
  se quitan de la cita, para que no se lean como de la cita nueva. El motivo queda en la actividad; el texto de la
  nota se pierde. Si se vuelve a cancelar, se pide un motivo nuevo.
- **Cancelar sin «Avisar al paciente»:** también pide el motivo.
- **Las citas canceladas antes de publicar** no tienen motivo. No muestran ningún motivo ni un «Sin motivo»; se ven
  como hoy.
- **Una cita de una agenda que el rol Profesional no ve:** el motivo se ve sólo donde ya se ve la cita, con el mismo
  alcance de hoy.
- **El super admin:** en su calendario de /admin no ve el motivo, porque sólo ve cifras (spec 035). En modo soporte
  lo ve como el propietario.
- **Un «Tu cita» abierto desde antes de publicar** (sin el motivo) sigue pudiendo cancelar, porque para el paciente
  el motivo es opcional.
- **El tablero y «Cerrar todas»** no cancelan citas hoy: el tablero no deja llevar una cita a «No asistió /
  Canceladas» y «Cerrar todas» sólo marca Atendidas. No cambian.

## Requisitos *(obligatorio)*

### El motivo en el panel

- **RF-001**: Cancelar una cita desde su ficha DEBE pedir uno de estos motivos: «El paciente avisó que no puede»,
  «El profesional no puede atender», «Se cambió a otra fecha» u «Otro». Sin motivo no se cancela. Al motivo se le
  puede sumar una nota opcional de hasta 300 caracteres.
- **RF-002**: Cancelar «ésta y las siguientes» de una serie DEBE pedir el mismo motivo y la misma nota opcional, y
  guardarlos en cada cita que se cancela.
- **RF-003**: «Corregir estado» a «Cancelada» DEBE pedir el motivo de la lista. El texto de la corrección se guarda
  como la nota. Las correcciones a otros estados no cambian.
- **RF-004**: La API DEBE rechazar las cancelaciones hechas desde el panel que no traigan un motivo de la lista, con
  un mensaje que pida actualizar la página. Vale para la ficha, la serie, la corrección y cualquier otro cambio de una
  cita del panel que la deje cancelada. La cita no cambia.
- **RF-005**: Quién puede cancelar no cambia: las mismas personas y la misma agenda que hoy.

### El motivo del paciente

- **RF-006**: «Cancelar mi cita» en «Tu cita» DEBE ofrecer un motivo opcional («No puedo ir a esa hora», «Prefiero
  otra fecha», «Ya no la necesito» u «Otro») y una nota opcional de hasta 300 caracteres, con el aviso «Lo verá el
  consultorio». Sin motivo se cancela igual que hoy.
- **RF-007**: Las reglas de quién puede cancelar desde «Tu cita» y hasta cuándo NO cambian.

### Dónde se ve y dónde no

- **RF-008**: La ficha de una cita cancelada DEBE mostrar:
  - el motivo (el del paciente, como «Motivo del paciente»);
  - la nota;
  - quién la canceló: el miembro del equipo, o «el paciente desde su email»;
  - el día y la hora.
- **RF-009**: El historial del paciente DEBE mostrar el motivo al lado de «Cancelada».
- **RF-010**: La actividad DEBE registrar el motivo en cada cancelación: ficha, serie, corrección y «Tu cita». De la
  nota sólo dice que la hubo, sin copiar el texto, como con las notas de la cita: la puede escribir el paciente y
  contar algo de su salud.
- **RF-011**: La descarga de datos del negocio DEBE llevar el motivo y la nota de cada cita cancelada.
- **RF-012**: El motivo y la nota son internos. NO DEBEN ir en:
  - los emails al paciente ni en sus copias al profesional;
  - el WhatsApp ya escrito;
  - las invitaciones de calendario;
  - los avisos al celular ni los de ntfy;
  - la analítica ni el calendario del super admin.
- **RF-013**: Si una cita deja de estar cancelada, su motivo y su nota DEBEN quitarse de la cita. La actividad
  conserva el motivo.
- **RF-014**: Las citas canceladas antes de publicar NO DEBEN mostrar motivo ni ningún texto en su lugar.

### Para todo

- **RF-015**: El diálogo DEBE verse bien en claro y en oscuro, en el celular y en el computador, con la letra Geist
  Mono, contraste AA y foco visible, y DEBE poder usarse sólo con el teclado. Las opciones del motivo se eligen con un
  toque, sin escribir.
- **RF-016**: Al elegir el motivo, el diálogo NO DEBE saltar ni empujar sus botones: la nota está a la vista desde el
  principio.
- **RF-017**: La constitución DEBE recoger la regla del motivo, en los dos repos.

### Entidades clave

- **Motivo de la cancelación de una cita**, mientras la cita está cancelada:
  - quién canceló: el equipo (con su nombre) o el paciente desde «Tu cita»;
  - el motivo: uno de la lista del equipo o uno de la del paciente. Con el paciente puede faltar;
  - la nota, opcional, de hasta 300 caracteres;
  - cuándo se canceló.

  Hay uno por cita. Se quita si la cita vuelve a estar agendada.

## Criterios de éxito *(obligatorio)*

- **CE-001**: Las pruebas del backend comprueban que:
  - las formas de cancelar del panel se rechazan sin motivo y funcionan con cada uno;
  - en una serie, todas las canceladas quedan con el motivo;
  - el paciente cancela con motivo y sin él;
  - el motivo se quita cuando la cita deja de estar cancelada y queda en la actividad;
  - el motivo no sale en los emails, las copias, los avisos ni las invitaciones;
  - la descarga de datos lo lleva;
  - el rol Profesional no ve el motivo de una cita que no ve.
- **CE-002**: Cancelar con motivo lleva, como mucho, un toque más que hoy: elegir el motivo.
- **CE-003**: Un recorrido con capturas en el computador (1440 px, claro) y en el celular (390 px, oscuro). Cubre:
  - cancelar con cada motivo;
  - intentar cancelar sin motivo;
  - «Otro» sin nota y una nota de 300 caracteres;
  - la serie y la corrección;
  - el paciente con motivo y sin motivo;
  - la ficha y el historial;
  - todo con el teclado.

  En ninguna captura hay nada que se salga o se corte, ni errores en la consola.
- **CE-004**: Las comprobaciones pasan sin errores:
  - en el front: build, lint y todos los `check:*`;
  - en el backend: el typecheck y todas las suites;
  - la migración 063 se aplica en local sin errores.
- **CE-005**: El dueño del producto ve las capturas y aprueba antes de publicar.

## Supuestos

- **El motivo es obligatorio para el equipo y opcional para el paciente**, como recomendó el análisis y aceptó el
  dueño. «Otro» sin nota vale, para no frenar al equipo.
- **Es interno.** Si el negocio quiere decirle algo al paciente, ya tiene el WhatsApp ya escrito que se ofrece al
  cancelar.
- **Las listas son fijas.** El negocio no puede crear sus propios motivos: así se pueden sumar en los reportes más
  adelante.
- **Lleva migración (063)** para guardar el motivo y la nota en la cita. Al publicar, primero va la migración, como
  paso aparte; después el backend y luego el front.
- **Las canceladas de antes se quedan sin motivo.** No se intenta adivinarlo.
- **Fuera de alcance:**
  - contar las cancelaciones por motivo en los reportes, en el informe mensual o en la analítica del super admin
    (para después);
  - que el negocio cree sus propios motivos;
  - pedir un motivo al marcar «No asistió»;
  - «Cambiar mi hora» en «Tu cita» (es otra propuesta);
  - la beta.
