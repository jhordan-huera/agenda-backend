# Guía de comprobación: Completada es pagada

## Antes

- **Backend:**
  - `npm run typecheck`;
  - `npm test` (todas las suites; la nueva es `completion-payment`);
  - `npm run check:modules`.
- **Front:** `npm run build`, `npm run lint` y los `check`.
- **El recorrido** se hace en local, con la API y el front de prueba en puertos propios. Los puertos 4000, 5173 y
  3000 son del dueño. La base es la local, nunca la de producción.
- **Datos:** pacientes inventados (`…@agenda360.invalid`, cédula `PRUEBA…`). Las capturas, en el scratchpad.

## Recorrido

1. **La migración en la base local:**
   - antes de aplicarla, crear dos citas Completadas sin pagar y una Completada pagada a mano;
   - después, las dos primeras están pagadas con `paid_origin = 'backfill'` y la tercera no cambió;
   - la actividad tiene «Marcó como pagadas 2 citas completadas de antes…».
2. **Ficha:**
   - completar una cita Confirmada con precio da el aviso «Cita completada y pagada»;
   - la ficha muestra «Pagada · Al completarla»;
   - la actividad tiene las dos entradas.
3. **Tablero:**
   - arrastrar una de «Confirmadas» a «Atendidas»: la confirmación dice que pasa a «Pagadas», y queda ahí;
   - arrastrarla de «Pagadas» a «Atendidas» quita el pago.
4. **«Cerrar todas»:** con dos citas por cerrar, el diálogo y el aviso dicen «completadas y pagadas».
5. **Formulario:** crear una cita de ayer como Completada; la nota del formulario lo avisa, y la cita queda pagada.
6. **«Corregir estado»:**
   - corregir a «No asistió» una cita pagada al completarla quita el pago;
   - con otra cita pagada a mano antes de completarla, la corrección conserva el pago.
7. **El paciente:**
   - en la página de pago de una cita pagada al completarla siguen las cuentas y el botón para subir el comprobante;
   - subirlo funciona y la cita sigue pagada;
   - en una cita pagada a mano, «Pago confirmado».
8. **«Por cobrar»:**
   - vacío en la ficha del paciente después de completar;
   - con «Quitar el pago», la cita aparece.
9. **Fidelización:** canjear un premio de descuento sobre una cita pagada al completarla baja su precio.

## Lo que no debe cambiar

- El correo «Gracias por tu visita» sale igual.
- Los recordatorios del comprobante (spec 039) sólo van a citas futuras.
- «Reportes»: «Ingresos de citas atendidas» igual; «Por cobrar» baja a lo que se quitó a mano.
