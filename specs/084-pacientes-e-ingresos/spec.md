# Especificación: pacientes e ingresos en la analítica

**Carpeta**: `specs/084-pacientes-e-ingresos` (rama de trabajo: `dev`) · **Creada**: 2027-01-01

**Estado**: Aprobada por el dueño del producto (2027-01-01: «sí, hazlo así por favor»); publicada (2027-01-01, PR back #138, front #139)

**Repos**: agenda-backend (las cifras y la ruta) y agenda-front (la pestaña).

## Pedido

«Quiero ver más, pero detallado: cuántos pacientes tenemos, cuántos han vuelto, cuántas reservas… cuánto se haya ganado por cita en cada
negocio». Sobre la maqueta pidió que tenga todo tipo de gráficas y animaciones, y cuántos pacientes están registrados.

## Escenarios *(obligatorio)*

1. **Cuando** el super admin abre Analítica, **entonces** ve primero «Pacientes e ingresos»: los registrados, los atendidos, los que han vuelto,
   los que tienen próxima cita, lo ganado, lo ganado por cita, las reservas online y las inasistencias.
2. **Cuando** elige un negocio, en el selector o en la tabla, **entonces** todo muestra sólo lo suyo.
3. **Cuando** cambia de «Desde el inicio» al periodo de la página, **entonces** las cifras son de ese periodo. Las gráficas por mes muestran
   siempre el último año.
4. **Cuando** toca «Descargar Excel», **entonces** baja lo que está viendo: negocios, meses y servicios.

## Requisitos

- **RF-001**: sólo cuentas por negocio; nunca un nombre, un contacto ni una nota de un paciente.
- **RF-002**: sólo el super admin; sólo negocios activos, y uno suspendido sale al momento.
- **RF-003**: se prepara una vez al día con el cron. La página no calcula.
- **RF-004**: «Ganado» es el precio de las citas atendidas del negocio, no lo que paga a Agenda360. Las monedas distintas no se suman.
- **RF-005**: «Han vuelto» son los pacientes con una cita atendida, dentro del periodo, que no era la primera en ese negocio.
- **RF-006**: las gráficas se mueven al abrir la pestaña, nunca al filtrar, y no con «reducir movimiento».
- **RF-007**: cabe de 280 a 2560 px, en claro y en oscuro.

## Reglas

- Los registrados cuentan hasta hoy, también los importados. Las citas, hasta ayer, como el resto de la analítica.
- Los pacientes que van juntos a una cita cuentan todos. Una persona con ficha en dos negocios cuenta en cada uno.
