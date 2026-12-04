# Tablero del turno

Aplicación web (HTML/CSS/JS sin build) para gestionar metas, checklists de apertura/cierre y firmas de cada turno de un restaurante. Los datos se guardan en **Supabase (PostgreSQL)**.

## Modelo de datos
`locales` 1─N `encargados`, `plantilla_metas`, `areas`, `turnos`;
`areas` 1─N `plantilla_tareas`;
`turnos` 1─N `turno_metas`, `turno_checklists` (apertura/cierre, con firma) 1─N `turno_tareas`.
Las plantillas se copian a cada turno nuevo con la función `crear_turno()`. Un trigger impide firmar con tareas críticas pendientes.
Vista `v_resumen_turno` para el historial.

## Despliegue
Sitio estático en Render (`render.yaml`). La URL y la clave anon de Supabase están en `config.js`.

## Seguridad
La app no tiene inicio de sesión: las políticas RLS permiten acceso con la clave pública. Para uso real, añade Supabase Auth y restringe las políticas.
