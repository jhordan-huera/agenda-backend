-- Sólo plantillas de seguimiento. Se conservan los estados, su orden y los mensajes de presentación.
update prospects_options as p
set options = jsonb_set(p.options, '{statuses}', (
  select jsonb_agg(
    case when s ? 'followUpMessages' then s else s || jsonb_build_object('followUpMessages',
      case
        when (s->>'closed')::boolean or s->>'name' = p.options->>'initialStatus' then '[]'::jsonb
        when s->>'name' = 'No respondió' then jsonb_build_array(
          'Hola, {nombre}. Quería cerrar el tema de Agenda360. Si más adelante le interesa recibir reservas en línea, puede escribirme por aquí. ¡Que tenga un buen día!'
        )
        when s->>'name' = 'Respondió' then jsonb_build_array(
          'Hola, {nombre}. Gracias por responder. ¿Qué le gustaría saber sobre Agenda360?'
        )
        when s->>'name' = 'Interesado' then jsonb_build_array(
          'Hola, {nombre}. ¿Le gustaría ver cómo quedaría su agenda en Agenda360? Puedo mostrarle cómo se reserva una cita desde el celular. ¿Qué horario le conviene?',
          'Hola, {nombre}. ¿Le envío por aquí un ejemplo de una página de reservas de Agenda360 para que la revise cuando tenga tiempo?'
        )
        when s->>'name' = p.options #>> '{wrote,status}' then jsonb_build_array(
          'Hola, {nombre}. Quería retomar mi mensaje sobre Agenda360. ¿Le gustaría ver un ejemplo de cómo reservar una cita desde el celular?',
          'Hola, {nombre}. ¿Cómo confirma las citas actualmente? Si le sirve, puedo mostrarle cómo funcionan los recordatorios de Agenda360.',
          'Hola, {nombre}. ¿Le interesa que le envíe más información sobre Agenda360 o prefiere que lo dejemos por ahora?'
        )
        else '[]'::jsonb
      end
    ) end order by pos
  )
  from jsonb_array_elements(p.options->'statuses') with ordinality as states(s, pos)
)), updated_at = now();
