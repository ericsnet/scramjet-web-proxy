# Torneo Pvp · Especificación completa

Documento de referencia del torneo PvP del Proxy Web.
Recoge todas las decisiones tomadas, incluidas las más pequeñas, para que la implementación no dependa de memoria o de conversaciones antiguas.

---

## Índice

1. [Resumen](#1-resumen)
2. [Decisiones cerradas](#2-decisiones-cerradas)
3. [Roles y permisos](#3-roles-y-permisos)
4. [Inscripción](#4-inscripción)
5. [Formato del torneo](#5-formato-del-torneo)
6. [Sorteo](#6-sorteo)
7. [Calendario y agenda](#7-calendario-y-agenda)
8. [Reglas de combate](#8-reglas-de-combate)
9. [Modificadores y hándicaps](#9-modificadores-y-hándicaps)
10. [Incidencias: entrada, desconexión, empate](#10-incidencias-entrada-desconexión-empate)
11. [Retransmisión y página en directo](#11-retransmisión-y-página-en-directo)
12. [VAR sin vídeo](#12-var-sin-vídeo)
13. [Anuncios y revelación](#13-anuncios-y-revelación)
14. [Campeón y premio](#14-campeón-y-premio)
15. [Minecraft: servidor y plugin](#15-minecraft-servidor-y-plugin)
16. [Datos y archivos](#16-datos-y-archivos)
17. [API y rutas](#17-api-y-rutas)
18. [Seguridad](#18-seguridad)
19. [Fallos y recuperación](#19-fallos-y-recuperación)
20. [Backups y retención](#20-backups-y-retención)
21. [Pruebas](#21-pruebas)
22. [Estado de implementación](#22-estado-de-implementación)
23. [Valores por defecto y detalles menores](#23-valores-por-defecto-y-detalles-menores)

---

## 1. Resumen

El **Torneo Pvp** es un concurso de Minecraft 1.8.8 dentro del Proxy Web.

- Todos los combates son **1 vs 1**.
- Hay fase de grupos y eliminatorias.
- Los jugadores se apuntan desde la web.
- El mundo solo lo ve el staff hasta que empieza el torneo.
- Al empezar, cualquier usuario puede entrar: los participantes juegan y el resto mira como espectador.
- La página del torneo muestra inscripciones, cuadro, horarios, agenda, directo y VAR.
- El staff gestiona el torneo desde `/concurso`.
- El VAR no usa vídeo: usa datos del servidor y un mapa táctico 2D reproducible.
- El campeón recibe una insignia y puede negociar un premio con el staff.

Nombre oficial: **Torneo Pvp**.

---

## 2. Decisiones cerradas

| Tema | Decisión |
|---|---|
| Nombre | `Torneo Pvp` |
| Formato | Grupos + eliminación directa |
| Combates | Siempre 1 vs 1 |
| Mejor de | 3 asaltos en grupos y eliminatorias |
| Clasificados | Los 2 primeros de cada grupo |
| Tercer puesto | No |
| Sorteo | Fijo al cerrar inscripciones |
| Altas tardías | No permitidas |
| Bajas | Solo hasta el sorteo |
| Máximo | 128 participantes técnicos |
| Más de 32 | Se amplían grupos y jornadas automáticamente |
| Asalto | 5 minutos |
| Entrada | 5 minutos desde la primera llamada |
| Recordatorio | 10 minutos antes + llamada |
| Aviso de día | Mínimo 3 días antes |
| Cambio de día | Hablando con el staff; el staff mueve y reajusta |
| Kit | 4 niveles: Base, Mejorado, Avanzado y Élite; armadura/espada fijas |
| Modificadores | Uno aleatorio nuevo al empezar cada asalto |
| Hándicap | Opcional, lo elige el staff antes del combate |
| Mods jugando | Sin comandos de staff durante su combate |
| Desconexión | Pausa; si no vuelve en 5 min, decide el staff |
| Si no entra nadie | Decide el staff |
| Agenda | Personal bloqueada + calendario compartido |
| Directo | Datos, mapa 2D y comentarios; sin vídeo |
| Cámara | Cámara 2D automática que sigue a los jugadores |
| TV | Eliminado; no hay modo TV |
| VAR | Sin vídeo, solo datos y mapa 2D |
| Solicita VAR | Staff |
| Decide VAR | Admin/creador; mods pueden ver y pedir |
| Pausa VAR | Sin límite, aviso a los 5 minutos |
| Comentarios | Staff y moderadores |
| Campeón | Insignia + ticket de premio negociable |

---

## 3. Roles y permisos

### Usuario normal

Puede:

- ver la página del torneo cuando ya es pública;
- apuntarse si las inscripciones están abiertas;
- darse de baja hasta el sorteo;
- ver el cuadro, los horarios y el directo;
- ver su agenda personal y el calendario compartido;
- entrar al servidor del torneo cuando está en directo, como espectador si no participa.

No puede:

- gestionar inscripciones;
- hacer el sorteo;
- cambiar horarios;
- entrar al VAR;
- escribir comentarios;
- tocar resultados.

### Moderador

Puede:

- todo lo del usuario normal;
- apuntarse y participar;
- entrar al mundo antes del torneo;
- ver el VAR y pedir una revisión;
- escribir comentarios en el directo.

No puede:

- abrir/cerrar inscripciones;
- hacer o rehacer el sorteo;
- iniciar/finalizar el torneo;
- decidir el VAR;
- cambiar resultados;
- gestionar el premio del campeón.

Si participa, **durante su combate pierde los comandos de staff**. Vuelve a tenerlos al terminar.

### Admin

Puede:

- todo lo del moderador, salvo participar;
- gestionar inscripciones;
- configurar formato, calendario, modificadores y arena;
- hacer y rehacer el sorteo;
- iniciar, pausar y finalizar;
- decidir el VAR;
- corregir resultados;
- gestionar el premio del campeón.

No puede apuntarse.

### Creador

Puede todo lo del admin, incluida la configuración global.

No puede apuntarse.

---

## 4. Inscripción

### Quién puede apuntarse

- `user`
- `designer`
- `pentester`
- `qa`
- `moderator`

No pueden apuntarse:

- `admin`
- `creator`

### Estado inicial

Las inscripciones empiezan **cerradas**.

El staff debe abrirlas manualmente.

### Límite

- Límite técnico: **128**.
- No hay límite visible para el usuario.
- Si se superan 32, el sistema avisa y amplía grupos/jornadas automáticamente.
- Si se llega a 128, se bloquean nuevas inscripciones.

### Datos guardados

Por participante:

- nombre de usuario;
- rol;
- fecha de inscripción.

No se guardan IPs ni datos extra.

### Bajas

- El jugador puede darse de baja solo hasta el sorteo.
- Después del sorteo, solo el staff puede quitarlo.
- Si se quita a alguien antes del sorteo, se vuelve a generar el cuadro.
- Si se quita después del sorteo, hay que rehacerlo.

### Altas tardías

No se permiten después del cierre.

Si alguien quiere entrar tarde:

- el staff puede reabrir inscripciones;
- se borra el cuadro y el horario;
- se vuelve a sortear con todos.

---

## 5. Formato del torneo

### Fase de grupos

- Todos los combates son 1 vs 1.
- No hay peleas simultáneas.
- Cada grupo juega una liguilla interna de duelos individuales.
- Número de grupos automático:
  - mínimo 2;
  - máximo 16;
  - calculado según inscritos.
- Reparto equilibrado.
- Pasan los **2 primeros** de cada grupo.
- Puntos:
  - victoria: 3;
  - derrota: 0.
- Desempate:
  1. puntos;
  2. enfrentamiento directo;
  3. diferencia de asaltos;
  4. sorteo público o decisión del staff.

### Eliminatorias

- Cuadro de eliminación directa.
- Tamaño: siguiente potencia de 2.
- Si faltan huecos, los mejores clasificados pasan directos.
- Se evitan cruces del mismo grupo en primera ronda cuando sea posible.
- Sin combate por el tercer puesto.
- La final decide el campeón.

### Mejor de 3

Cada combate es al mejor de 3 asaltos:

- gana quien consiga 2 asaltos;
- puede terminar 2–0 o 2–1;
- si hay empate en un asalto, el staff decide o se repite.

### Sorteo fijo

Se hace una vez al cerrar inscripciones.

Se puede rehacer antes de empezar, pero no después.

---

## 6. Sorteo

### Cuándo

Al cerrar inscripciones.

### Cómo

1. Se mezclan los participantes con aleatoriedad criptográfica.
2. Se calculan los grupos.
3. Se reparten de forma equilibrada.
4. Se genera la liguilla de cada grupo.
5. Se ordenan los clasificados como primeros y segundos.
6. Se monta el cuadro.
7. Se generan los combates.
8. Se asigna el calendario.
9. Se comprueba el aviso de 3 días.
10. Se guardan las entradas de agenda.

### Qué se guarda

- fecha del sorteo;
- orden sorteado;
- grupos;
- cuadro;
- combates;
- horarios.

### Rehacer sorteo

Solo antes de empezar.

Borra:

- cuadro;
- horarios;
- entradas de agenda de esa edición;
- resultados.

Vuelve a sortear con los participantes actuales.

---

## 7. Calendario y agenda

### Jornadas

Se pueden combinar:

- fechas concretas con hora de inicio y fin;
- patrones semanales con rango de fechas.

Ejemplo:

```text
Viernes 18 dic · 16:00–20:00
Sábado 19 dic · 10:00–14:00
Domingo 20 dic · 16:00–19:00
```

Patrón:

```text
Todos los viernes · 16:00–19:00 · del 18 dic al 30 dic
```

### Editor visual

Las jornadas no se escriben en un textarea. El staff usa filas con:

- fecha;
- hora de inicio;
- hora de fin;
- botón para quitar la jornada.

Puede añadir jornadas con un botón. Los patrones semanales usan casillas L, M, X, J, V, S, D y un rango de fechas. Las fechas canceladas también se añaden con un selector de fecha.

### Reglas

- Las fechas concretas mandan sobre los patrones.
- Se eliminan duplicados.
- Se pueden cancelar fechas concretas.
- Se pueden añadir jornadas extra.
- El sistema llena las jornadas por capacidad.
- Si una jornada se queda corta, los pendientes pasan a la siguiente.
- Si no hay jornadas suficientes, avisa al staff.

### Aviso de 3 días

- El calendario completo se publica al hacer el sorteo.
- El primer combate de cada participante debe estar a **3 días o más**.
- Si el staff intenta publicar antes, el sistema lo bloquea.
- Las fechas de eliminatorias también se publican en el cuadro desde el primer día.

### Cambios

El jugador no cambia su horario solo.

Debe hablar con el staff.

El staff puede:

- mover un combate;
- reajustar los siguientes;
- avisar a los dos jugadores;
- dejar registro del motivo.

Si el cambio es a menos de 3 días, el sistema avisa, pero el staff puede confirmarlo como excepción solicitada por el jugador.

### Agenda personal

Cada combate confirmado genera una entrada personal para cada jugador:

```text
Asunto: Torneo Pvp
Título: Grupo A · vs Mario
Fecha: 2026-12-18
Hora: 16:20
Notas: Mejor de 3 · 5 min por asalto
Enlace: /concurso?match=...
```

- La entrada está **bloqueada**.
- El jugador no puede editarla, borrarla ni marcarla como hecha.
- Lleva badge **Torneo Pvp**.
- Si el combate se mueve, la entrada se actualiza.
- Si el jugador queda eliminado, no se crean cruces futuros.

### Agenda compartida

Además, hay un calendario compartido **Torneo Pvp**:

- visible para todos los usuarios con sesión;
- muestra todos los combates;
- se actualiza al mover horarios;
- no es editable por los usuarios.

### Recordatorios

- 10 minutos antes del combate: aviso web y Minecraft.
- A la hora: llamada oficial.
- La llamada inicia los 5 minutos de entrada.

---

## 8. Reglas de combate

### Asalto

- Duración máxima: **5 minutos**.
- Si se agota, el staff decide:
  - repetir el asalto;
  - darlo por empate;
  - darlo a uno de los dos.
- El reloj se pausa si hay revisión VAR.

### Entrada

- La llamada avisa a los dos jugadores.
- Tienen **5 minutos** para entrar al servidor del torneo.
- “Entrar” significa conectarse al servidor del concurso, no solo al comunitario.
- Si entra uno y el otro no, gana automáticamente el que entró.
- Si no entra ninguno, decide el staff.
- Si entran los dos, empieza el asalto 1.

### Kit

- Hay **4 niveles de kit**: **Base**, **Mejorado**, **Avanzado** y **Élite**.
- Todos llevan exactamente la misma armadura y espada:
  - casco, pechera, pantalones y botas de hierro;
  - espada de hierro.
- Los extras mejoran en cada nivel:
  - **Base**: arco, 12 flechas y 6 filetes.
  - **Mejorado**: arco, 20 flechas, 8 filetes y 1 manzana dorada.
  - **Avanzado**: arco, 28 flechas, 10 filetes, 2 manzanas doradas y 2 zanahorias doradas.
  - **Élite**: arco, 36 flechas, 12 filetes, 3 manzanas doradas, 3 zanahorias doradas, 2 perlas de ender y 8 bolas de nieve.
- El staff elige el nivel de kit de cada jugador apuntado en **Participantes y kits**.
- La armadura y la espada no son editables; están fijadas para que ningún kit cambie la base.
- El kit se guarda en `concurso.json` dentro de cada participante.
- El plugin lo aplica al empezar cada asalto, antes de los modificadores.
- Los modificadores siguen actuando después: `no_armor`, `bow_only`, `wood_sword`, `random_kit`, etc. pueden cambiar el resultado.
- Los participantes antiguos se migran al kit **Base**.

### Solicitudes de kit

- Un jugador apuntado ve los cuatro niveles en `/concurso` y en el alias `/torneo`.
- Su tarjeta actual aparece marcada como **Tu kit**.
- Puede abrir una **solicitud de cambio** y elegir otro nivel.
- La solicitud crea un chat anónimo con el staff:
  - el jugador aparece como **Jugador**;
  - el staff aparece como **Staff**;
  - no se muestran nombres en la conversación ni en la lista del staff;
  - cada solicitud tiene un código anónimo para el staff.
- El staff puede responder, ofrecer otro kit, aprobar o rechazar.
- El jugador puede aceptar la oferta o retirar la solicitud.
- La aprobación no entrega el kit automáticamente: el staff pulsa **Entregar** cuando pueda, ahora o más tarde.
- Al entregar, el kit del participante cambia y la solicitud queda como **Entregada**.
- Solo hay una solicitud activa por jugador a la vez; al terminar puede abrir otra.
- Los mensajes se actualizan por polling; no hace falta recargar.

### Mods participantes

- Durante su combate no tienen comandos de staff.
- Al terminar, recuperan sus permisos.
- No pueden teletransportarse, cambiarse el modo ni darse objetos mientras juegan.

### Desconexión o reinicio

- Se pausa el combate.
- Se conserva el marcador.
- Si vuelve en 5 minutos, se reanuda.
- Si no vuelve, decide el staff.
- Si se reinicia el servidor, al volver se recupera el estado.

### Resultado

- Por defecto, el proxy marca el ganador de cada asalto cuando detecta que uno de los dos jugadores ha muerto y el otro sigue vivo.
- Hay una espera de 4 segundos para evitar falsos positivos.
- Si mueren los dos, no se marca nada: el staff decide.
- Si un jugador se desconecta, no se marca automáticamente: el staff decide.
- El staff puede desactivar los resultados automáticos y marcar cada asalto a mano.
- La página actualiza el marcador.
- Al llegar a 2 asaltos, el combate termina.
- El ganador avanza en el cuadro.
- Si el staff se equivoca, puede reabrir el último asalto.
- Al reabrir, se reinician los combates posteriores que dependían de ese resultado.

### Automatización para el staff

El proxy hace el trabajo repetitivo:

- cierra inscripciones y hace el sorteo a la hora programada;
- reparte grupos y genera el horario;
- llama a los dos jugadores;
- aplica la regla de 5 minutos y la incomparecencia;
- inicia los asaltos y espera el reinicio;
- marca el asalto cuando hay una muerte;
- avanza el cuadro;
- anuncia el inicio y el campeón;
- mantiene la agenda actualizada.

El staff solo interviene en:

- empates;
- desconexiones;
- dudas o correcciones;
- cambios de horario pedidos por un jugador;
- decisiones del VAR.

La pestaña **Administración** muestra una tarjeta de **siguiente paso** con la acción recomendada.

---

## 9. Modificadores y hándicaps

### Modificadores

- Un modificador **aleatorio nuevo al empezar cada asalto**.
- Se revela al empezar el asalto.
- Se aplica a los dos jugadores por igual.
- Se elige del catálogo que el staff haya activado.
- En todas las fases, pero el staff decide qué modificadores están activos.
- El staff puede desactivar los modificadores para un combate concreto.

### Catálogo por defecto

| ID | Nombre | Efecto |
|---|---|---|
| `speed1` | Velocidad I | Más velocidad para los dos |
| `speed2` | Velocidad II | Velocidad muy alta |
| `jump1` | Salto I | Más salto |
| `jump2` | Salto II | Salto muy alto |
| `blindness` | Ceguera | Vista limitada |
| `slowness` | Lentitud | Menos velocidad |
| `weakness` | Debilidad | Menos daño |
| `no_armor` | Sin armadura | Se retira la armadura |
| `bow_only` | Solo arco | Solo arco y flechas |
| `wood_sword` | Solo espada de madera | Arma cuerpo a cuerpo de madera |
| `double_health` | Doble vida | Doble de corazones |
| `half_health` | Media vida | Mitad de corazones |
| `no_heal` | Sin curación | No se cura durante el asalto |
| `random_kit` | Kit aleatorio | Kit aleatorio del catálogo |

### Hándicap

- Opcional.
- Lo elige el staff antes del combate.
- Se aplica a un solo jugador.
- Se suma al modificador igualitario.
- Ejemplos:
  - lentitud al favorito;
  - sin armadura a un jugador;
  - media vida a un jugador.
- Se muestra en la página y en el directo.

### Aplicación técnica

- El proxy elige el modificador y lo guarda en el combate/asaltos.
- El plugin lo lee y lo aplica al empezar el asalto.
- El plugin anuncia el modificador en el título/chat.
- El VAR registra el modificador activo.

---

## 10. Incidencias: entrada, desconexión, empate

### Nadie entra

- Si pasan los 5 minutos y no entra ninguno:
  - no hay ganador automático;
  - el combate queda en `needs-staff`;
  - el staff decide.

### Uno no entra

- Si uno está dentro y el otro no:
  - gana automáticamente el que está dentro;
  - motivo: incomparecencia;
  - se actualiza el cuadro.

### Desconexión

- Se pausa el combate.
- Se espera hasta 5 minutos.
- Si vuelve, se reanuda.
- Si no vuelve, el staff decide.

### Posible empate

Se marca posible empate si:

- mueren los dos en el mismo asalto;
- se agota el tiempo del asalto sin ganador;
- el tercer asalto termina en empate.

El staff decide:

- repetir el asalto;
- dar el asalto a uno;
- declarar empate.

### Casos desconocidos

- Caída del servidor.
- Latido viejo.
- Ambos desconectados.
- Datos insuficientes.

No se declara empate automáticamente. Se marca como **desconocido** y decide el staff.

---

## 11. Retransmisión y página en directo

### `/concurso/directo`

El directo se presenta como un monitor de retransmisión:

- barra superior **En directo**;
- reloj grande del asalto;
- marcador central;
- mapa 2D con etiqueta de arena;
- últimos movimientos del servidor;
- panel lateral con siguiente combate, resultados y comentarios.

Página pública con sesión:

- combate actual;
- asalto;
- marcador;
- reloj;
- salud de los dos jugadores;
- posiciones;
- mapa 2D;
- últimos eventos;
- cuadro;
- clasificaciones;
- próximos combates;
- comentarios del staff.

### Cámara 2D automática

No hay cámara de vídeo.

El plugin envía posiciones cada 0,5 segundos.

La web:

- calcula el rectángulo de los dos jugadores;
- añade margen;
- ajusta el zoom;
- centra en el punto medio;
- interpola posiciones;
- dibuja límites y obstáculos principales.

### Comentarios

- Solo staff y moderadores.
- Aparecen en el directo y en la página principal del torneo.
- Se guardan los últimos 200.

### Sin vídeo

- No hay OBS.
- No hay YouTube/Twitch.
- No hay grabaciones.
- No hay modo TV.

### Datos públicos

Se muestra todo:

- marcador;
- salud;
- posiciones;
- eventos.

No se muestran:

- IPs;
- sesiones;
- datos privados;
- herramientas de admin.

---

## 12. VAR sin vídeo

### Qué es

Un sistema de revisión con datos del servidor y mapa 2D reproducible.

### Quién entra

- Admin/creador: pueden decidir.
- Moderadores: pueden ver y pedir revisión.
- Usuarios: no.

### Qué evidence usa

- muertes;
- daño;
- salud;
- posiciones;
- distancia;
- golpes;
- proyectiles;
- pociones;
- desconexiones;
- tiempos;
- ping.

No puede ver:

- bugs visuales;
- lo que veía el cliente;
- lag del navegador;
- manipulación del canvas.

Si el servidor no lo registró, el VAR indica **sin evidencia**.

### Pausa

- El staff puede pausar el combate.
- El plugin congela a los dos jugadores.
- Se cancela el daño.
- Se pausa el reloj.
- Aviso a los 5 minutos, sin límite duro.

### Decisiones

- Confirmar resultado.
- Repetir asalto.
- Dar el asalto a uno.
- Descalificar.
- Reanudar.

Todo auditado.

### Mapa 2D del VAR

- Límites de la arena.
- Obstáculos principales.
- Dos jugadores.
- Salud.
- Eventos.
- Línea de tiempo.
- Reproducir, pausar, avanzar y retroceder.

### Retención

- 30 días.
- Después se borran posiciones, daños y eventos.

---

## 13. Anuncios y revelación

### Visibilidad programada

Los anuncios tienen:

- `visibleFrom`;
- `visibleUntil` opcional.

El staff los ve siempre en administración con estado:

- Programado.
- Activo.
- Oculto.
- Caducado.

Los usuarios normales no los reciben hasta la fecha.

### Revelación del torneo

Hasta la fecha:

- no aparece el enlace “Torneo Pvp” en el menú;
- no aparece la tarjeta en Inicio;
- no se puede abrir `/concurso` (salvo staff).

A partir de la fecha:

- aparece el anuncio;
- aparece el enlace;
- aparece la tarjeta;
- se puede abrir la página.

### Anuncio automático

El staff puede:

- crear el anuncio;
- editar el texto;
- fijar la fecha;
- cancelar la publicación.

El anuncio se muestra como modal y se comprueba cada 60 segundos.

### Anuncio en Minecraft

Opcional: al llegar la fecha, se puede enviar un mensaje al chat del servidor comunitario.

---

## 14. Campeón y premio

### Insignia

- Texto: `Campeón Torneo Pvp 2026`.
- Visible en perfil y chat.
- Permanente para esa edición.

### Ticket de premio

El campeón puede pedir algo al staff.

Flujo:

1. El campeón escribe su petición.
2. El staff estudia si es viable.
3. Si no lo es, propone otra cosa.
4. Se repite hasta llegar a un acuerdo.
5. Se marca como aceptado/entregado/rechazado.

Estados:

- abierto;
- en negociación;
- aceptado;
- entregado;
- rechazado.

Visible para:

- campeón;
- staff.

Historial de mensajes y decisión final.

---

## 15. Minecraft: servidor y plugin

### Servidor

- Tercera instancia Paper 1.8.8.
- Directorio: `/srv/eaglercraft-concurso`.
- Puerto: `25567`.
- Servicio: `eaglercraft-concurso.service`.
- Memoria: `-Xms256M -Xmx1G`.
- `view-distance=4`.
- `max-players=150`.
- `online-mode=false`.
- `allow-nether=false`.
- `pvp=true`.
- `spawn-protection=0`.
- `level-type=FLAT`.
- Mundo plano con plataforma de piedra de 25×25.
- Sin mobs, sin clima, siempre de día.
- Borde de mundo 400.
- Staff construye la arena.

### Plugins

- `EaglerXServer`.
- `ProxyRoles`.
- `ProxyConcurso`.

### Entrada

- El cliente añade “Torneo Pvp” a Multijugador solo si:
  - eres staff; o
  - el torneo está en directo.
- El gateway usa `/eagler-concurso/`.
- Conecta a `192.168.1.250:25567`.

### Cabeceras

El gateway envía:

```text
X-Proxy-User: <usuario>
X-Proxy-Role: <rol>
X-Proxy-Concurso: staff | staff-participant | participant | spectator
```

También elimina cualquier cabecera `X-Proxy-Concurso` que venga del cliente.

### Modos

| Tipo | Modo |
|---|---|
| `staff` | Creativo |
| `staff-participant` | Supervivencia |
| `participant` | Supervivencia |
| `spectator` | Espectador |

### Plugin `ProxyConcurso`

Escucha:

- `PlayerDeathEvent`;
- `PlayerRespawnEvent`;
- `PlayerJoinEvent`;
- `PlayerQuitEvent`;
- `EntityDamageEvent`;
- `BlockBreakEvent`;
- `BlockPlaceEvent`;
- `PlayerInteractEvent`;
- `EntityExplodeEvent`.

Hace:

- lee `concurso.json`;
- aplica modo;
- teletransporta a la arena;
- cura y da kit;
- protege la arena;
- congela en VAR;
- expulsa al finalizar;
- escribe `concurso-live/live.json`;
- escribe `concurso-var/<matchId>-<round>.json`;
- no escribe en `concurso.json`.

### Comandos

```text
/concurso setarena 1
/concurso setarena 2
/concurso setspawn
/concurso arena
/concurso mapscan
/concurso reload
/concurso status
```

### Protección de arena

Para participantes y `staff-participant`:

- no romper bloques;
- no colocar bloques;
- no cubos;
- no mecha;
- no TNT;
- no explosiones que dañen bloques.

El staff que no participa puede construir.

### Final

- Se expulsa a los no staff.
- El mundo vuelve a ser solo staff.
- El gateway bloquea nuevas entradas.
- El servidor desaparece de Multijugador al recargar.

---

## 16. Datos y archivos

### `concurso.json`

Ruta:

```text
/srv/webproxy-data/data/concurso.json
```

Contenido principal:

```json
{
  "version": 2,
  "editionId": "uuid",
  "name": "Torneo Pvp",
  "status": "setup|open|closed|live|finished",
  "publicFrom": "ISO",
  "announcementAt": "ISO",
  "scheduledStartAt": "ISO",
  "format": {},
  "schedule": {},
  "modifiers": {},
  "arena": {},
  "participants": [],
  "draw": {},
  "matches": [],
  "currentMatchId": "",
  "champion": "",
  "comments": [],
  "prize": {},
  "varReview": {}
}
```

### `concurso-live/live.json`

Escrito por el plugin cada segundo:

```json
{
  "bootId": "uuid",
  "seq": 184,
  "at": "ISO",
  "serverOnline": true,
  "matchId": "sf2",
  "round": 2,
  "roundStartedAt": "ISO",
  "players": {
    "bruno": {
      "online": true,
      "inTournament": true,
      "inArena": true,
      "alive": false,
      "health": 0,
      "lastDeathAt": "ISO"
    }
  },
  "events": []
}
```

### `concurso-var/<matchId>-<round>.json`

```json
{
  "matchId": "sf2",
  "round": 2,
  "startedAt": "ISO",
  "modifier": "speed1",
  "handicap": null,
  "samples": [
    {
      "t": 500,
      "a": { "x": 12.4, "y": 64, "z": -3.1, "hp": 14 },
      "b": { "x": 15.2, "y": 64, "z": 1.4, "hp": 8 }
    }
  ],
  "events": [
    {
      "t": 12340,
      "type": "hit",
      "player": "gabi",
      "target": "bruno",
      "damage": 6,
      "hpAfter": 8
    },
    {
      "t": 12410,
      "type": "death",
      "player": "bruno",
      "killer": "gabi"
    }
  ]
}
```

### Agenda

Entrada personal:

```json
{
  "scope": "personal",
  "sourceKey": "concurso:<editionId>:<matchId>:<username>",
  "createdBy": "<username>",
  "subject": "Torneo Pvp",
  "title": "Grupo A · vs Mario",
  "dueDate": "2026-12-18",
  "dueTime": "16:20",
  "link": "/concurso?match=...",
  "locked": true
}
```

Entrada compartida:

```json
{
  "scope": "concurso",
  "sourceKey": "concurso-shared:<editionId>:<matchId>",
  "subject": "Torneo Pvp",
  "title": "Grupo A · Ana vs Mario",
  "locked": true
}
```

### Anuncios

`announcements.json` añade:

```json
{
  "visibleFrom": "ISO",
  "visibleUntil": "ISO"
}
```

---

## 17. API y rutas

### Páginas

```text
GET /concurso
GET /concurso/directo
GET /concurso/var
```

### Consulta

```text
GET /api/concurso
GET /api/concurso/live
```

### Inscripción

```text
POST /api/concurso/join
POST /api/concurso/leave
```

### Gestión

Una sola ruta de acción para simplificar:

```text
POST /api/concurso/action
```

Acciones:

```text
open
close
redraw
start
finish
schedule-start
cancel-start
settings
announcement
arena
modifiers
handicap
call
round
reopen
forfeit
reschedule
reflow
comment
var-pause
var-resume
var-decision
prize-create
prize-message
prize-decide
```

Todas con:

- `requireAuth`;
- `sameOrigin`;
- permisos de admin/creador cuando corresponda;
- auditoría.

---

## 18. Seguridad

- El sorteo se hace en el servidor.
- El navegador no puede manipularlo.
- El reloj y las llamadas los controla el servidor.
- El gateway valida sesión y token.
- El gateway elimina cabeceras falsas.
- El plugin rechaza conexiones sin cabecera de proxy.
- El acceso directo por LAN no permite jugar.
- Las páginas de admin y VAR requieren rol.
- Los anuncios se filtran en el servidor, no solo con CSS.
- La agenda bloqueada no se puede editar por API.
- El secreto de RCON no se guarda en el repositorio.
- El archivo de RCON va en `/etc/webproxy/concurso.env`, modo 600.
- Las acciones de staff se auditan.
- Los comentarios se limitan a staff/mods.
- Los datos del VAR solo los ve el staff.
- No se guardan IPs en el torneo.

---

## 19. Fallos y recuperación

| Fallo | Comportamiento |
|---|---|
| Web caída | El temporizador se para; al volver, `tick()` recupera el estado |
| Plugin caído | No hay teletransporte ni modos; la web sigue |
| Plugin reiniciado | Lee el estado y se pone al día |
| RCON caído | Se registra; push, web y plugin siguen |
| NFS caído | El proxy no arranca sin datos compartidos |
| Sin jornadas | Avisa al staff; no se pierden combates |
| Jugador desconectado | Pausa; 5 min; decide el staff |
| Ambos desconectados | Desconocido; decide el staff |
| Latido viejo | La web muestra “sin datos del servidor” |
| Resultado erróneo | Se reabre el asalto y se reinician los cruces dependientes |
| Servidor reiniciado | Se conserva el marcador; se reanuda |

---

## 20. Backups y retención

Incluir en el backup:

- mundo `/srv/eaglercraft-concurso/server/worlds/world`;
- `concurso.json`;
- `announcements.json`;
- `agenda.json`;
- `concurso-var/` (opcional, 30 días);
- `concurso-live/` no hace falta.

Retención:

- VAR: 30 días.
- Comentarios: últimos 200.
- Datos del torneo: hasta la siguiente edición.
- Live: efímero.

---

## 21. Pruebas

### Prueba con 9 participantes

Participantes:

```text
Ana, Bruno, Carla, Diego, Elena, Fran, Gabi, Hugo, Irene
```

Sorteo simulado:

#### Grupo A

- Elena
- Diego
- Ana
- Irene
- Gabi

#### Grupo B

- Carla
- Fran
- Hugo
- Bruno

Combates:

- Grupo A: 10.
- Grupo B: 6.
- Semifinales: 2.
- Final: 1.
- Total: 19.

Calendario de prueba:

```text
Sorteo: sábado 12 dic 2026, 18:00
Jornada 1: viernes 18 dic, 16:00–19:00
Jornada 2: sábado 19 dic, 10:00–13:00
Jornada 3: domingo 20 dic, 16:00–17:30
```

#### Fase de grupos

| Día | Hora | Grupo | Ronda | Combate | Resultado |
|---|---|---|---|---|---|
| Vie 18 | 16:00 | A | 1 | Diego vs Gabi | 0–2 Gabi |
| Vie 18 | 16:22 | A | 1 | Ana vs Irene | 2–0 Ana |
| Vie 18 | 16:44 | B | 1 | Carla vs Bruno | 0–2 Bruno |
| Vie 18 | 17:06 | B | 1 | Fran vs Hugo | 2–1 Fran |
| Vie 18 | 17:28 | A | 2 | Elena vs Gabi | 2–0 Elena |
| Vie 18 | 17:50 | A | 2 | Diego vs Ana | 0–2 Ana |
| Vie 18 | 18:12 | B | 2 | Carla vs Hugo | 2–1 Carla |
| Vie 18 | 18:34 | B | 2 | Bruno vs Fran | 2–0 Bruno |
| Sáb 19 | 10:00 | A | 3 | Elena vs Irene | 2–0 Elena |
| Sáb 19 | 10:22 | A | 3 | Gabi vs Ana | 2–0 Gabi |
| Sáb 19 | 10:44 | B | 3 | Carla vs Fran | 2–0 Carla |
| Sáb 19 | 11:06 | B | 3 | Hugo vs Bruno | 0–2 Bruno |
| Sáb 19 | 11:28 | A | 4 | Elena vs Ana | 2–1 Elena |
| Sáb 19 | 11:50 | A | 4 | Irene vs Diego | 0–2 Diego |
| Sáb 19 | 12:12 | A | 5 | Elena vs Diego | 0–2 Diego |
| Sáb 19 | 12:34 | A | 5 | Irene vs Gabi | 0–2 Gabi |

#### Clasificación Grupo A

| Pos | Jugador | PJ | V | D | Asaltos | Dif | Pts |
|---|---|---|---|---|---|---|---|
| 1 | Elena | 4 | 3 | 1 | 6–3 | +3 | 9 |
| 2 | Gabi | 4 | 3 | 1 | 6–2 | +4 | 9 |
| 3 | Ana | 4 | 2 | 2 | 5–4 | +1 | 6 |
| 4 | Diego | 4 | 2 | 2 | 4–4 | 0 | 6 |
| 5 | Irene | 4 | 0 | 4 | 0–8 | −8 | 0 |

Elena primera por enfrentamiento directo.

#### Clasificación Grupo B

| Pos | Jugador | PJ | V | D | Asaltos | Dif | Pts |
|---|---|---|---|---|---|---|---|
| 1 | Bruno | 3 | 3 | 0 | 6–0 | +6 | 9 |
| 2 | Carla | 3 | 2 | 1 | 4–3 | +1 | 6 |
| 3 | Fran | 3 | 1 | 2 | 2–5 | −3 | 3 |
| 4 | Hugo | 3 | 0 | 3 | 2–6 | −4 | 0 |

#### Eliminatorias

| Día | Hora | Fase | Combate | Resultado |
|---|---|---|---|---|
| Dom 20 | 16:00 | Semifinal 1 | Elena vs Carla | 0–2 Carla |
| Dom 20 | 16:30 | Semifinal 2 | Bruno vs Gabi | Gabi gana por incomparecencia |
| Dom 20 | 17:10 | Final | Carla vs Gabi | 2–1 Carla |

Campeona: **Carla**.

#### Qué valida

- 9 participantes → 2 grupos de 5 y 4.
- 16 combates de grupos.
- 2 semifinales y 1 final.
- 19 combates.
- Todos 1 vs 1.
- Mejor de 3.
- Un combate a la vez.
- Horario en 3 jornadas.
- Aviso de 3 días.
- Agenda personal y compartida.
- Directo sin vídeo.
- VAR con datos.
- Victoria automática por incomparecencia.
- Cambio de día hablando con el staff.

### Otras pruebas

1. Anuncio programado: usuario normal no lo ve hasta la fecha.
2. Enlace y tarjeta ocultos hasta la fecha.
3. Apuntarse, no duplicarse y salir.
4. Admin/creador no pueden apuntarse.
5. Mod puede apuntarse; durante su combate no tiene comandos.
6. Cierre con menos de 4: bloqueado.
7. Cierre con calendario a menos de 3 días: bloqueado.
8. Sorteo con 9: 2 grupos, 19 combates.
9. Rehacer sorteo: sin duplicados en agenda.
10. Mover combate: agenda actualizada y avisos.
11. 5 minutos: uno entra y el otro no → gana el que entró.
12. Ninguno entra → staff decide.
13. Los dos entran → empieza el asalto 1.
14. Asalto de 5 minutos: si se agota, aviso y decide el staff.
15. VAR: pausa, mapa, decisión y reanudación.
16. VAR: sin vídeo, solo datos.
17. Comentarios: staff y mods.
18. Final: campeón, insignia y ticket de premio.
19. Reinicio de webproxy: estado conservado.
20. Reinicio del plugin: estado recuperado.

---

## 22. Estado de implementación

Estado actual del repositorio y del servidor:

- `concurso.js`: implementado.
  - estado del torneo;
  - inscripciones;
  - sorteo de grupos y cuadro;
  - calendario por jornadas;
  - combates;
  - asaltos;
  - modificadores;
  - tick;
  - agenda;
  - VAR básico;
  - premio.
- `agenda.js`: entradas de sistema bloqueadas y calendario compartido.
- `announcements.js`: visibilidad programada con `visibleFrom` y `visibleUntil`.
- `app.js`: rutas `/concurso`, `/api/concurso`, `/api/concurso/live`, inscripción, acciones de staff, temporizador y gateway `/eagler-concurso/`.
- `pages.js`: página `/concurso`, cuadro, grupos, horario personal, directo, VAR y panel de administración.
- `public/concurso.js` y `public/css/concurso.css`: actualización en vivo, mapa 2D, pestañas y ayudas del staff.
- `rcon.js`: avisos y títulos en el servidor comunitario.
- `eaglercraft-concurso-plugin/`: plugin `ProxyConcurso` compilado.
- Servidor `eaglercraft-concurso`:
  - Paper 1.8.8;
  - puerto 25567;
  - servicio systemd activo;
  - `ProxyRoles` con permisos de concurso;
  - plugin `ProxyConcurso` activo;
  - escritura de `concurso-live/live.json`.
- Firewall del NAS:
  - `25567/tcp` desde `192.168.1.13`;
  - `25575/tcp` desde `192.168.1.13`.
- Backup diario ampliado con el mundo y los datos del torneo.

Modo demo staff:

- La administración tiene la acción `Cargar demo staff` dentro de **Herramientas de prueba**, solo cuando el torneo está en `setup` y no hay participantes.
- La acción exige confirmación en la interfaz y el campo `confirm=demo` en el POST; un POST suelto se rechaza.
- La demo nunca arranca sola al iniciar el proxy ni al cargar una copia offline.
- Crea 9 participantes, cuadro, jornadas, un combate en directo, posiciones simuladas y comentarios.
- Usa `publicFrom` en 2099 para que solo la vea el staff.
- La acción `Salir de la demo` vuelve a `setup`.
- La demo no crea cuentas reales ni jugadores reales.
- La demo no escribe combates en `/agenda`; su calendario vive solo en `/concurso`.

Pruebas realizadas:

- Arranque del proxy sin errores.
- Sorteo con 9 participantes: 2 grupos, 16 combates de grupos y 3 de eliminatorias.
- Cálculo de calendario y aviso de 3 días.
- Flujo de llamada, entrada de los dos jugadores, asaltos y cierre de combate.
- Página `/concurso` renderizada para admin y para usuario normal.
- Inscripción real con una cuenta temporal.
- Acciones de configuración desde `/api/concurso/action`.
- Lectura del latido del plugin en `/api/concurso/live`.
- RCON real contra el servidor comunitario.

Pendiente de probar con un cliente real de Eaglercraft:

- entrada por `/eagler-concurso/`;
- teletransporte a la arena;
- aplicación visual de modificadores y kits;
- congelación del VAR;
- expulsión al finalizar;
- mapa 2D con posiciones reales.

Pendiente de ampliar:

- repetición histórica del VAR con línea de tiempo y muestras guardadas por asalto;
- escaneo automático de obstáculos de la arena (`mapscan`);
- prueba con 9 cuentas reales de punta a punta (el motor ya se probó con 9 participantes y una cuenta real de inscripción).

---

## 23. Valores por defecto y detalles menores

- Nombre: `Torneo Pvp`.
- Insignia: `Campeón Torneo Pvp 2026`.
- Asalto: 5 minutos.
- Entrada: 5 minutos.
- Recordatorio: 10 minutos antes.
- Mejor de: 3.
- Pausa entre asaltos: 60 segundos.
- Descanso entre combates: 2 minutos.
- Descanso antes de la final: 15 minutos.
- Zona horaria: `Europe/Madrid`.
- Retención VAR: 30 días.
- Comentarios: últimos 200.
- Mapa 2D: límites y obstáculos principales.
- Sin vídeo.
- Sin TV.
- Sin grabaciones.
- Sin altas después del cierre.
- Bajas solo hasta el sorteo.
- Máximo 128.
- Más de 32: ampliar grupos y jornadas.
- Mods: sin comandos durante su combate.
- VAR: mods ven y piden; admin/creador deciden.
- Comentarios: staff y mods.
- Agenda: personal bloqueada + compartida para todos.
- Página oculta hasta la fecha del anuncio.
- Anuncio automático editable.
- Premio: ticket con negociación.
