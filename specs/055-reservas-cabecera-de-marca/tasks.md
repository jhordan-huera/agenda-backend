# Tareas: Página de reservas «Cabecera de marca»

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)

Rutas: `front/` = agenda-front. El backend sólo lleva la spec y la constitución. La beta no cambia.

## Fase 1: La base

- [X] T001 front/src/features/booking/booking.css: las animaciones de RF-011 (`booking-rise`, `booking-step-in`, `booking-step-back`, `booking-pop`, `booking-print`, `booking-slot-in`, `booking-dock-up`, `booking-draw`), la máscara del talón `.booking-ticket` y un solo bloque `prefers-reduced-motion` que lo apaga todo; importada desde front/src/pages/booking-page.tsx
- [X] T002 front/src/features/booking/next-free-slot.ts: `findNextFreeSlot`, `describeNextFreeSlot` (hoy, mañana, los próximos 6 días y más adelante) e `isRedundantDescription`, sin React
- [X] T003 front/src/features/booking/use-booking-availability.ts: `slotCounts` (las horas libres de cada día que tiene alguna) con las mismas reglas que `availableDates`

## Fase 2: Historia 1, la cabecera y los pasos (P1)

- [X] T004 [P] [US1] front/src/features/booking/booking-header.tsx: la franja `bg-hero text-hero-foreground` con el logo en su placa, el nombre, el profesional (foto o iniciales; varias agendas con hasta 3 fotos o «N profesionales»), la descripción, la dirección y el teléfono como botones redondos y WhatsApp en botón claro
- [X] T005 [P] [US1] front/src/features/booking/booking-steps.tsx: los círculos con la línea que se llena, el actual con aro, el hecho con check y tocable, el que falta en blanco; 4 o 5 columnas; en el celular sólo el nombre del actual
- [X] T006 [US1] front/src/pages/booking-page.tsx: `main` montado sobre la franja y la pantalla de carga con la misma forma
- [X] T007 [US1] front/src/features/booking/booking-flow.tsx: la tarjeta del paso con sombra teñida y el paso que entra deslizándose según la dirección

## Fase 3: Historia 2, servicio y hora (P1)

- [X] T008 [US2] front/src/features/booking/booking-flow.tsx: la próxima hora libre por servicio y la del negocio con `effectiveProfile`, y el avance a los 400 ms al elegir el servicio (al instante con menos movimiento)
- [X] T009 [P] [US2] front/src/features/booking/service-step.tsx: la línea de la próxima hora o «Sin horas libres por ahora», sin la descripción repetida, el check y el resaltador en el elegido
- [X] T010 [P] [US2] front/src/features/booking/booking-calendar.tsx: el calendario del mes al lado de las horas con el estilo nuevo (días con horas en `--accent`, el elegido en `--primary`, hoy subrayado, flechas entre meses dentro de la anticipación); usado en booking-flow.tsx. Cambio del dueño del 2026-12-03: reemplaza a week-strip.tsx (los días de 7 en 7), que se borró
- [X] T011 [P] [US2] front/src/features/booking/time-slots.tsx: `key` por día y `--d` por hora para que aparezcan una tras otra
- [X] T012 [P] [US2] front/src/features/booking/professional-step.tsx: el elegido con el mismo check que los servicios

## Fase 4: Historia 3, el talón y la barra del celular (P2)

- [X] T013 [P] [US3] front/src/features/booking/booking-summary.tsx: el talón con muescas, los bloques «impresos» al cambiar, la hora en grande y, vacío, la próxima hora libre del negocio
- [X] T014 [P] [US3] front/src/features/booking/booking-dock.tsx: la barra fija debajo de `lg` en Servicio, Profesional y Fecha y hora, con lo elegido y «Elegir hora» o «Continuar»; booking-flow.tsx esconde el «Continuar» de la tarjeta en el celular y la página reserva su espacio

## Fase 5: Historia 4, la pantalla final y el mapa (P2)

- [X] T015 [P] [US4] front/src/features/booking/booking-success.tsx: el check que se dibuja, «¡Cita reservada correctamente!» y la cita en un talón, con todo lo de hoy
- [X] T016 [P] [US4] front/src/features/booking/business-location-card.tsx: un solo botón (sin el nuestro con el mapa de Google)

## Fase 6: Comprobación

- [X] T017 front/scripts/check-booking-page.ts y `npm run check:booking-page`: la próxima hora frente al paso «Fecha y hora» (anticipación, bloqueos, ocupadas y varias agendas), los textos y las descripciones repetidas
- [X] T018 Constitución 1.53.0 en los dos repos (.specify/memory/constitution.md)
- [X] T019 Front: build, lint, `check:contrast`, `check:waitlist`, `check:control-reminders` y `check:booking-page`; el peso de la ruta de reservas antes y después
- [X] T020 Recorrido en Chromium a 1440 px en claro y en WebKit a 390 px en oscuro (y 320 px), con `dev:local`: una agenda y varias, pareja, transferencia, «Reservar esta hora», «Reservar mi control», página no encontrada, teclado y menos movimiento; capturas para el dueño (revisadas y borradas: no se guardan en el repo)
- [X] T021 Saltos de pantalla medidos al abrir y al avanzar (build por HTTP/2 y `web-vitals`)

## Dependencias

- La fase 1 va primero: T002 y T003 los usan T008, T010 y T017; T001 lo usan todas las animaciones.
- T006 y T007 dependen de T004 y T005.
- T008 a T014 tocan booking-flow.tsx en orden; las marcadas [P] son archivos propios.
- La fase 6 va al final.

## Estrategia

Lo mínimo que ya se puede mostrar es la historia 1 (cabecera y círculos) con la historia 2. El talón, la barra del
celular y la pantalla final completan la página. Las capturas van al dueño antes del PR.
