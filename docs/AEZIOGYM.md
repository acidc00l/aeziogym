# AezioGym: qué se ofrece y qué no

AezioGym está basada en openGym 1.4.5 (AGPL-3.0). Es una app solo web/PWA. Estas funciones de
openGym están apagadas, y se apagan dos veces: en el servidor (variables del servicio api de
docker-compose.yml) y en la web (interfaz). Nada se borra del código.

| Función | Servidor | Interfaz |
|---|---|---|
| Coach de IA | `COACH_DISABLED=1` | módulo `coach` no disponible (`lib/build-caps.js`) |
| Comunidad | `LIBRARY=off`, `SHARING=off` | módulo `community` no disponible |
| Webhooks, Strava | `INTEGRATIONS=` (vacío) | módulo `integrations` y sus tarjetas no disponibles |
| Tokens de API, MCP, calendario | `API_TOKENS=off`; el perfil `mcp` de compose no se activa | módulo `integrations` no disponible |
| OIDC | `OIDC_ISSUER=` (vacío) | sin botón de inicio de sesión |
| Relojes | n/a | módulo `watch` no disponible |
| Apple Health / Health Connect | n/a | módulo `health` no disponible |
| Importar de Hevy, copia WebDAV, enlace openNutrition | n/a | filas y tarjetas ocultas |
| Mapas de gimnasios (Photon, Nominatim, teselas OSM) | n/a | sin búsqueda ni mapa |
| Comprobar actualizaciones | n/a | consulta `acidc00l/aeziogym`; sin releases no muestra nada |

Entrenadores y gimnasios (`TRAINERS`) no se ha tocado: sigue apagado como viene.

## Recuperar la oferta completa de openGym

Compilar la web con `VITE_OPENGYM_FULL=1` y quitar las variables de arriba del entorno del api.

## Medios de ejercicios y clips WebP

Los medios de Gym visual no están en el repositorio (`catalogue/media/*` se ignora salvo
`NOTICE.md`) ni en la imagen web, que ya no copia `catalogue/media`. Se montan desde fuera:

- Carpeta con `still/` y `clip/` (o la estructura que use el catálogo) en `MEDIA_DIR`
  (por defecto `./media`), montada como `/usr/share/nginx/html/exercise-media:ro`
  (ver `docker-compose.aezio.yml`). nginx ya sirve esa ruta con caché y cabeceras propias.
- Los clips son WebP animado de 360 px: se compila con `VITE_CLIP_EXT=webp`
  (`ARG VITE_CLIP_EXT` en `web/Dockerfile`; vacío = `.mp4`, como upstream).
  `lib/exercises.js` cambia la extensión de los clips y las fotos fijas ya son `.webp`.
- El service worker (`frontend/public/sw.js`) guarda para uso sin conexión todo lo que cuelga de
  `/exercise-media/`, sea cual sea la extensión, así que los `.webp` ya quedan cubiertos.

## Ejercicios visibles y nombres de Aezio

- Solo se ofrecen los ejercicios que Aezio publica en `https://aezio.website/api/app/exercises`
  (`{"ids":[...]}`): biblioteca, buscador, selectores y sugerencias (`allExercises`). El historial, los
  entrenos y los planes guardados siguen mostrando cualquier ejercicio por su id, y los propios del
  usuario se ven siempre. Sin lista (null, error, sin red) se usa la última guardada
  (`localStorage aezio_visible_ex`) y, si no hay ninguna, el catálogo entero. Con `VITE_OPENGYM_FULL=1`
  no se filtra. `VITE_VISIBLE_URL` cambia el origen de la lista en la compilación.
- Nombres en castellano de Aezio: `frontend/src/aezio/names-es.json` (id → nombre), generado con
  `node scripts/aezio/build-names-es.mjs /ruta/al/exercises-data.js` (el de AezioGym 1.2.4). Mandan sobre
  los del catálogo en el idioma es; el resto de ejercicios conserva el nombre de la 1.4.5. En es no se
  muestran las descripciones en inglés de esos ejercicios.

## Contrato Aezio ↔ AezioGym

La web de Aezio (`core/Services/OpenGymService.php`, `PlanAppController.php`, `WorkoutConfirm.php`)
habla con la app. Este contrato es el de AezioGym 1.2.4 y no se cambia: la web no se toca para el
cambio de versión.

### Llamadas de la web a la app (internas, firmadas)

- **Dirección**: `http://opengym-web/api/internal/<acción>` por la red interna de docker (nombre del
  contenedor web, puerto 80), no por la URL pública. Pasa por el nginx de `web`, que reenvía `/api/` a la app.
- **Método y cuerpo**: `POST`, `Content-Type: application/json`, sin cabeceras de firma. Todo va en el cuerpo:
  `{"id": "<id del perfil>", "ts": "<milisegundos Unix, como texto>", "sig": "<hex>", ...extra}`.
- **Firma**: `sig = HMAC-SHA256(clave, "<acción>:<id>:<ts>")` en hexadecimal minúscula. No firma el cuerpo
  extra: lo que protege es la acción, el perfil y el momento.
- **Ventana**: la app rechaza si `|ahora − ts| > 60 s` (los relojes de la web y de la app deben coincidir).
- **Clave**: el archivo `data/secret` de la app (la misma con la que ella firma las sesiones). La web lo
  lee de la carpeta de datos compartida (`/home/r0ot/docker/opengym/data/`, permisos 640 `root:www-data`).
  Si no lo puede leer, la web no firma y avisa por Telegram.
- **Éxito**: HTTP 200. Cualquier otro código (o sin respuesta) cuenta como fallo: la web lo registra, avisa
  como mucho una vez por hora y reintenta a diario los borrados.
- **Rechazo**: firma mala, fuera de ventana o `id` vacío → `403 {"error":"forbidden"}`.

| Acción | Cuerpo extra | Respuestas |
|---|---|---|
| `delete-profile` | — | 200 `{ok:true,result:"deleted"}` o `"missing"`; 403 `forbidden` (firma); 403 `admin profiles cannot be deleted here` (perfil admin) |
| `restore-profile` | `user`, `creds[]`, `subs[]`, `state` (lo que devolvió `profileBackup`) | 200 `{ok:true}`; 400 `bad profile` (`user.id` ≠ `id`); 409 `already exists`; 403 `forbidden` |
| `coach-pending` | `item`: `{kind:"plan",plan_id,bundle}` · `{kind:"patch",plan_id,coach,changes[]}` · `{kind:"confirm",coach,decisions[{id,ok}]}` · `{kind:"measure",entries[]}` (ver abajo) | 200 `{ok:true,pending:n}`; 404 `no such profile`; 400 `bad item`; 403 `forbidden` |
| `workout-media` | `hash` (sha256 hex de 64). Cabecera opcional `Range: bytes=a-b` | 200 o 206 con el archivo (Content-Type guardado, `Accept-Ranges`, `Content-Range`, cabecera `X-Media-At` con la fecha `at` del medio en ms); 404 si ese hash no está en un `workouts[].media[]` ni en el `media` de una serie (`workouts[].entries[].sets[].media`, vídeo de forma), ni es su póster; 400 `bad hash`; 416 rango imposible; 403 `forbidden` |
| `workout-media-list` | — | 200 `{ok:true,items:[{workoutId,d,hash,kind,mime,size,dur,at,poster,source,exId?,expiresAt}],usedBytes,quotaBytes,retentionDays}`; 404 `no such profile`; 403 `forbidden` |

Tipo de rutina por día (fase238, AezioGym 1.4.5-aezio.6): cada rutina de un `bundle` puede llevar `type` (solo si el día no es
Normal): `{"mode":"circuit","rounds":3,"gap":15}`, `{"mode":"amrap","cap":600}`, `{"mode":"emom","every":60,"count":10}`,
`{"mode":"intervals","work":20,"rest":10,"rounds":8}` o `{"mode":"runwalk","level":1}`. La app (`applyCoachPlan`) mete todos los
ejercicios de la rutina en un grupo (`sg-aezio`) con `sgCircuit` y las series que pide el reloj, con las mismas funciones que la
pantalla de la rutina (`setCircuitAndSets`, `cleanCircuit`); los valores fuera de rango se recortan a los límites de la app y un
modo desconocido se ignora entero (la rutina se aplica como normal). Con `type` manda el entrenador, aunque el cliente tuviera
superseries propias en esa rutina; sin `type`, los grupos del cliente no se tocan, salvo los que creó un `type` anterior
(`src.coachType`), que se quitan. Un `runwalk` reenviado con el mismo nivel conserva el avance del cliente. El ajuste de pautas
(`patch`) no lleva tipo. La app :150 ignora `type`.

Opciones del ejercicio (fase239, AezioGym 1.4.5-aezio.7): cada ejercicio de un `bundle` y cada cambio de un `patch` pueden llevar `restSec`
(5-600 s), `tempo` («E-P-C-P», cada fase 0-9 o X), `intensifier` (`dropset` {count, pct}, `restpause` {restSec} o `cluster` {restSec}; los
demás valores, como `totalReps` y `size`, los pone la app por defecto), `warmup` (`{"mode":"none"}`, `{"mode":"auto"}` o
`{"mode":"own","rows":[{"pct":5-95,"reps":1-30}]}`, hasta 5 filas) y `note` (hasta 280 caracteres). Son del entrenador: se aplican con el valor
recibido y, si un reenvío ya no los trae, se quitan; lo demás del cliente se conserva. Un valor inválido se ignora. El calentamiento
recibido sustituye al contador antiguo `warmupSets`, y un `restSec` recibido quita el «sin temporizador» del cliente. Tempo e
intensificador solo en series con repeticiones; en cardio solo `restSec` y `note`. En rutinas con `coach_weight`, la pirámide sin peso por
serie usa el peso del plan y las bandas no suben solas. La app :151 ignora todo esto.

Más opciones del ejercicio (fase252, AezioGym 1.4.5-aezio.8): cada ejercicio de un `bundle` y cada cambio de un `patch` pueden llevar además
`lastToFailure` (`true`; no en cardio), `backoff` (`true`; solo series con repeticiones, sin pirámide, y se ignora si el intensificador
del entrenador es `restpause`), `inc` (número en kg, mayor que 0 y hasta 50: el paso del back-off; solo series con repeticiones; la app
lo pasa a lb como el peso del plan, `convertStep`, y con `coach_weight` no mueve el peso, solo marca la bajada del back-off) y `subs` (de 0 a 5
ids del catálogo, únicos y sin el propio ejercicio; lo inválido se descarta sin romper el plan). `subCfg`: desde la fase605 también lo manda el entrenador (tabla de abajo).
Propiedad de las claves: la app guarda en cada rutina `src.coachKeys` = `{idEjercicio: [claves que mandó el entrenador]}`; en un reenvío
o un `patch` solo se quita una clave si estaba ahí y ya no llega, y lo que el cliente puso por su cuenta (sus sustitutos, su «último al
fallo»…) se conserva. Las claves del entrenador mandan sobre el valor del cliente al llegar. Una rutina aplicada antes de la :153 (sin
`coachKeys`) quita al primer reenvío las claves de la fase239 que no lleguen, como hasta ahora, y no toca las cuatro nuevas. En un
`patch`, las opciones que no llegan se quitan como en la fase239, pero solo las que el entrenador había mandado para ese ejercicio.
La app :152 ignora las cuatro claves nuevas; no cambia la API (no valida los ejercicios de `plan` ni de `patch`).

`measure` (revisión de la Bitácora, un solo elemento para todo el historial): `{"kind":"measure","entries":[{"d":"AAAA-MM-DD", ...}]}`
con 1 a 400 entradas. Claves permitidas de cada entrada (cualquier otra, o un valor fuera de rango, es 400 `bad item`
para todo el elemento): `weight` (kg, 1–400), `neck`, `shoulders`, `chest`, `waist` (cintura; `abdomen` se sigue aceptando), `abdomen`, `hips`,
`upperArmLeft`, `upperArmRight`, `forearmLeft`, `forearmRight`, `wristLeft`, `wristRight`, `thighLeft`, `thighRight`,
`calfLeft`, `calfRight`, `ankleLeft`, `ankleRight` (cm, 1–300; las claves nuevas y `waist` desde la :152), `bodyFat` (%, 0–100) y `custom`: `{"aezio-muscle-kg":1–400,
"aezio-water-pct":0–100,"aezio-visceral":0–60,"aezio-fat-kg":1–400}`. La app (`applyCoachMeasure`) escribe el peso
del día en `S.bodyweight` (en kg o lb según el perfil; la lectura de Aezio sustituye a las que hubiera ese día) y las
medidas en `S.measurements` de esa fecha (en cm; las claves de Aezio ganan, el resto del día se conserva, nota
«Revisión Aezio» si no había). Crea si faltan las medidas personalizadas `aezio-muscle-kg` «Masa muscular» (kg),
`aezio-water-pct` «Agua» (%), `aezio-visceral` «Grasa visceral» (sin unidad) y `aezio-fat-kg` «Masa grasa» (kg), y
enciende en la libreta las medidas opcionales que lleguen (abdomen, % graso). Aplicarlo dos veces deja el mismo estado.
Un plan nuevo no descarta los `measure` en espera.

`workout-media`: se pide por `POST` (cuerpo JSON como las demás, el `hash` dentro) y la firma es `workout-media:<id>:<ts>`;
la de la lista, `workout-media-list:<id>:<ts>`. Solo se sirven archivos de los entrenos del perfil (`workouts[].media`, los
vídeos de forma por serie y los pósters de ambos), no los de ejercicios propios, sonidos ni avatar. El filtrado por
consentimiento (`at` ≥ fecha de aceptación) lo hace la web con `X-Media-At` / `at`.

Cada item de `workout-media-list` lleva `source`: `"workout"` (foto o vídeo del entreno) o `"set"` (vídeo de forma de una serie);
en `set` también `exId`, el id del ejercicio de esa entrada (puede ser `null`). `expiresAt` es `at` + la retención, en ms, o `null`
si la retención es 0 o el medio no tiene `at`. La respuesta trae `retentionDays` (el valor de `MEDIA_RETENTION_DAYS`).

### Caducidad de fotos y vídeos (`MEDIA_RETENTION_DAYS`)

- `MEDIA_RETENTION_DAYS`: días que vive un medio de entreno, contados desde su `at`. **15 por defecto; 0 la desactiva.** Un valor
  vacío o inválido vale 15.
- En la pasada horaria de la API (la misma del `sweep`, y a los 5 minutos de arrancar), para cada perfil se quitan las referencias
  con `at` más antiguo que la retención de `workouts[].media[]` y de `workouts[].entries[].sets[].media`. Se escribe por el camino
  sellado de los cambios de entrenador (`writeStateAs`): el móvil lo recibe en la siguiente sincronización y el borrado gana, aunque
  el cliente no abra la app. Sin nada caducado no se escribe (no se toca `_rev`).
- No caducan las fotos de progreso por día (`dayPhotos`), los medios de ejercicios (propios o integrados), el avatar ni los sonidos.
- El entreno tocado recuerda los hashes caducados de su lista en `mediaGone` (hasta 100): la fusión del cliente
  (`mergeWorkoutMedia`) no deja que un dispositivo con estado antiguo los resucite al sincronizar ni vuelva a subir el archivo.
  **Hace falta la versión de la app con ese cambio**; una app anterior puede traer de vuelta una foto caducada si edita ese mismo
  entreno sin haber sincronizado (con el archivo ya borrado se muestra como «no está en este dispositivo»). Los vídeos por serie viajan dentro de `entries`, que gana por sello: solo volverían si un dispositivo desfasado editara las series de ese entreno después de la caducidad.
- Los archivos quedan sin referencia y los borra el `sweep` pasada `MEDIA_GC_GRACE_DAYS` (14 por defecto; en Aezio se pone 1 por
  compose, sin cambiar el valor de la imagen). Mientras tanto la ficha sigue sirviéndolos si algo aún los lista.
- Variable solo para pruebas: `MEDIA_SWEEP_FIRST_MS` (ms hasta la primera pasada, 300000 por defecto).

`coach-pending`: un plan nuevo descarta los planes y ajustes anteriores en espera pero **no** las
confirmaciones (`confirm`); la cola guarda como máximo 20 elementos.

### Archivos de la carpeta de datos que la web lee directamente

La web lee estos archivos sin pasar por la app, así que su nombre y formato también son contrato:

- la clave de firma, `db.json` (`users`, `creds`, `subs` con `userId`) y `state-<id>.json` (el estado del
  cliente: `workouts`, `pendingWorkouts`, `exWeights`…).
- `pending-<id>.json`: lista de `{...item, key, at}` en espera para ese perfil.
- Por eso AezioGym arranca con `SHARED_DATA=1` (`docker-compose.yml`): no cierra a 0600 la clave ni
  `db.json` (la 1.4.5 lo hace al arrancar y dejaría a la web sin poder leerlos) y escribe `db.json` con 0644.
  El permiso de la clave (640 `root:www-data`) lo pone el propietario en el anfitrión y la app no lo toca.

### Llamadas de la app a Aezio

- `GET https://aezio.website/api/app-routines?token=<token>` (sin cookies): «Añadir a mi app». La web
  abre la app en `https://gym.aezio.website/#/import/<token>`; el token vale una vez (410 si caducó).
- `GET https://aezio.website/api/app/exercises` → `{"ids":[...]}`, los ejercicios visibles.

### Llamadas de la app a su propio servidor (sesión del cliente)

- `GET /api/coach-pending` → `{items:[...]}`; `POST /api/coach-pending/ack` con `{keys:[...]}` → `{ok,pending}`.
- El borrado de cuenta del cliente usa `POST /api/account/delete` de la 1.4.5 (pide escribir el nombre y
  una prueba de propiedad). `POST /api/me/delete` de la 1.2.4 no se porta: la web no la usa.

### Qué hace la app con lo que llega de Aezio

- **Cola del entrenador** (`store/useStore.js`, `pullCoachPending`): al abrir y con cada comprobación de
  sincronización (cada 30 s con la app abierta) lee `GET /api/coach-pending`, lo aplica como un cambio
  normal (`lib/coach-import.js`; las rutinas `aezio-<plan>-<día>` sincronizan entre dispositivos como
  cualquier otra, con `src` para saber de qué plan vienen), lo sube al servidor y solo entonces hace
  `POST /api/coach-pending/ack`. Si no pudo subirlo, no hay ack y se reintenta sin volver a aplicar el
  plan sobre lo que el cliente haya editado (`gym_coach_applied`).
- **«Añadir a mi app»** (`views/CoachImport.jsx`, ruta `/#/import/:token`): vista previa y confirmación.
- **Entreno anotado después** (la función «Registrar este entreno» de la 1.4.5): con rutinas de Aezio
  no cuenta hasta que el entrenador lo confirma; espera en `pendingWorkouts` (que la web lee) y la
  decisión llega por la cola (`kind: confirm`).
- **Entreno sin terminar**: lo cubre la función propia de la 1.4.5 («entrenos olvidados»: pregunta, lo
  termina solo y se puede reabrir 24 h). No se porta `checkUnfinishedWorkout` de la 1.2.4.
- **Notificaciones push**: `syncPushSubscription` de la 1.4.5 hace lo que hacía `refreshPush`.

### Opciones de un ejercicio que manda el entrenador (fase605, `lib/coach-import.js`)

Llegan en cada ejercicio del plan (`bundle`) y del ajuste suelto (`patch`). Lo que no vale para ese ejercicio se descarta
sin romper el plan, y lo que el cliente puso por su cuenta en una clave que el entrenador no manda se conserva.

| Clave | Valor | Dónde vale |
|---|---|---|
| `warmupRestSec`, `sideRestSec`, `nextRestSec` | 5-600 s | calentamientos; entre lados (solo con `side`); antes del siguiente (también en cardio) |
| `speed`, `incline`, `level` | km/h, %, 1-30 | cardio; inclinación y nivel, según la máquina |
| `pyramid`, `pyramidWeight`, `pyramidRest` | hasta 10 series; repeticiones o `max`, kg, s | repeticiones; sin técnica, back-off ni «última al fallo». No progresa sola |
| `mode: 'distance'` + `m` | 1-10000 m | no progresa sola |
| `intensifier.on: 'last'` | | drop set solo en la última serie |
| `ss: true` | | superserie con el siguiente; solo en el plan entero y en días sin tipo de sesión (grupos `sg-aezio-ss-N`) |
| `subCfg` | `{id: {sets, reps…, weight}}` | pauta propia de los sustitutos de `subs`; cada uno hereda `restSec` y `note` del ejercicio principal (fase623). `src.coachKeys` apunta cuáles mandó el entrenador (`subCfg:ID`) y los demás son del cliente (fase624) |
| `baseKg` | 0-300 kg | barra o máquina vacía → `S.barWeights`; nunca pisa lo que puso el cliente (`routine.src.coachBars` recuerda lo enviado) |
| `dbLoad` | `each`, `total` | mancuernas y kettlebells |
| `band` | `b-yellow`, `b-red`, `b-green`, `b-blue`, `b-black` | ejercicios con banda; si falta en `S.bands`, se añade |
| `autoHold` | booleano | isométricos: la cuenta atrás empieza sola |
| `prog` | además, `undulating`, `density`, `time` | por ejercicio. La ondulante solo calcula el peso si el plan no trae ninguno |

Figura del cliente (fase636): el plan puede traer `figure` (`male` o `female`, del sexo de su bitácora). La app pone con ella el diagrama
corporal (`S.body`) y los dibujos de ejercicios la siguen. Solo si el cliente no la ha cambiado a mano; `S.coachFigure` recuerda la última
que puso el entrenador. La API no cambia.

Rotación (fase653): un `schedule` de rotación nuevo empieza detrás de la última sesión del bucle que el cliente entrenó, con los
descansos que tocan entre medias, y mañana si hoy ya ha entrenado (`startCoachRotation`, `lib/rotation.js`). Al reordenar el bucle se
sigue a la sesión que tocaba, no a su número, y los descansos del principio cuentan como días. Con un bucle propio en marcha, los días
fijos que nombran una rutina suya no añaden nada (`loopIds`, copiado en `api/queue.js`). «Descanso activo» (rutina `aezio-<plan>-99`)
cuenta como sesión: hasta que se registra, el bucle no avanza; el descanso total (`rest`) pasa solo.

El peso que manda el entrenador, y el que anota el cliente, es siempre el **total, con la barra incluida**: `baseKg` solo cambia
el reparto de discos y los calentamientos. Barra por defecto (`lib/bar.js`): 20 kg, y 10 kg en curl, predicador y press francés.

Ejercicio propio de Aezio: **90001** «Press francés con dragon flag» (`catalogue/exercises/90001.json`; medios `clip/90001.webp` y
`still/90001.webp`). Los ID desde 90001 quedan para ejercicios de Aezio.
**90002** «Crunch para oblicuos con elevación de piernas sentado en máquina» (fase661): variante del 0600 con el asiento girado; oblicuos, sin recto
abdominal. Sus medios `clip/90002.webp` y `still/90002.webp` son copia de los del 0600. Se pauta por lado, en superserie detrás del 0600.

Nombres (fase681, AezioGym 1.4.5-aezio.22): `names-es.json` lleva los 7 ejercicios dados de alta en Aezio en diciembre (2165, 4347, 1547, 6234, 4058, 4982 y 9320) y el 2368 pasa a «Sentadilla dividida (split)». Al dar de alta o renombrar un ejercicio en Aezio, añadir aquí su nombre: `/contempt/exercises` avisa si falta.

Fase687 (1.4.5-aezio.23): nombre en castellano de los 10 ejercicios del pack de 12 de Gym visual (3650, 4844, 0564, 5166, 3442, 0463, 1161, 7746, 1600 y 3551).

Fase720 (1.4.5-aezio.24): `sw.js` pide las imágenes que no tiene saltándose la caché HTTP del navegador. Cloudflare pone `max-age` de 186 días también a los 404, y un ejercicio abierto antes de tener su archivo se quedaba sin imagen en ese dispositivo.

Primer entreno (fase672, AezioGym 1.4.5-aezio.21): la rutina (Plan → rutina) y la ficha de cada ejercicio llevan «Empezar este entreno», que empieza ESA rutina con `startOrPreview` o vuelve al entreno en marcha. En el primer entreno de un perfil, bajo la primera serie sin hacer, un aviso explica cómo se marca (`lib/tick-hint.js`); se va al marcar la primera serie, con el círculo o eligiendo el RIR, o al cerrarlo (`S.hints.tickSets`). El aviso de deslizar espera al segundo entreno. Al confirmar «Añadir a mi app» se abre Inicio si el plan trae horario; sin él, Plan. Todo solo con `aezioBuild()`.

### Seguridad del acceso interno

La web llama por el nombre de contenedor `opengym-web`, así que `/api/internal/` solo se ofrece cuando
la petición llega con `Host: opengym-web` (variable `INTERNAL_HOST` del servicio web); por la URL pública
(otro `Host`) devuelve 404. La firma sigue siendo lo que protege la ruta.

## Producción

```
docker compose -f docker-compose.yml -f docker-compose.aezio.yml up -d --build
```

Imágenes locales, web solo en `127.0.0.1:${WEB_PORT:-8080}`, red externa `red_proxy_npm`, sin servicio
que descargue medios. Los secretos y `ORIGIN`/`RP_ID` van en el archivo de entorno del api, que no se
versiona.

Seguridad de las notificaciones push (fase260, AezioGym 1.4.5-aezio.9): arreglado el SSRF a ciegas de la auditoría del 27/11. La API comprobaba el
endpoint de la suscripción con `new URL` y web-push conectaba según `url.parse`, que no coinciden con hosts como `https://10.0.0.5;.evil.example/x`.
Ahora decide un solo parser (WHATWG) y web-push recibe su `href` canónico; el host solo admite letras, dígitos, guiones y puntos, el puerto debe ser el
443, solo https y sin credenciales, no se siguen redirecciones, un literal IP privado o raro (decimal, octal, hex, IPv4 mapeada) se rechaza, y al dar de
alta se resuelve el nombre y se rechaza si apunta a una red interna; al enviar se vuelve a juzgar y el `lookup` del agente comprueba la misma dirección a
la que conecta el socket (sin segunda resolución, así que no hay ventana de DNS rebinding). `PUSH_ALLOWED_HOSTS` (opcional, sin definir por defecto)
limita los nombres a los servicios push esperados. Cambia la API (imagen :153); la app no cambia.

Un solo aviso de fin de descanso (fase262, AezioGym 1.4.5-aezio.10): en la web llegaban siempre dos al acabar el descanso, el push del servidor
(`api/server.js`, `scheduleRestTimer`, con el ejercicio y la serie siguiente) y la notificación local de la página (`maybeRestNotification` en
`frontend/src/store/useUI.js`, que solo decía que se acabó el descanso y que además cancelaba el push cuando el push ya había salido). Ahora el
push es el aviso cuando está reservado y la página está oculta (la página ni lo cancela ni publica el suyo); la página solo publica el suyo si no hay
push reservado (la reserva falló o es un invitado), con el mismo texto (título corto «Se acabó el descanso» y la serie siguiente de cuerpo); con la
página visible no hay notificación y se cancela el push. La app manda ahora también el título (clave nueva `Rest’s over`, en los 25 idiomas) para que
el push no caiga al inglés en los idiomas que la API no trae. En la API, un descanso se envía a una sola fila por dispositivo: se ignoran las filas
sin id si hay filas con el id del dispositivo, y entre varias con el mismo id solo suena la más reciente. «from opengym» lo pone el sistema con el
nombre que la web tenía al instalarla en la pantalla de inicio (el manifest ya dice AezioGym desde la marca): hay que borrar el icono y volver a
añadirlo. Cambian la web (:154) y la API (:154).

El ajuste de pauta del entrenador pasa el peso a libras (fase282, AezioGym 1.4.5-aezio.11): el peso de un ajuste (`applyCoachPatch` en
`frontend/src/lib/coach-import.js`) llega en kg igual que en un plan, pero se guardaba tal cual, así que a un perfil en lb 60 kg se le guardaban como
60 lb (el paso del back-off sí se convertía). Ahora se pasa con `convertWeight` de `units.js` (la que usa `parsePlan` para un plan completo, lb a 0,5),
solo si es un número mayor que 0, así que un ajuste y un plan con el mismo peso dan el mismo número; se guarda en la unidad del perfil aunque el
ejercicio tenga unidad propia (#657), como hace el plan. Las demás rutas del entrenador (planes enteros, confirmación de entrenos, medidas) ya
convertían o no llevan pesos de pauta. Cambia solo la web (:155); la API sigue en :154.

La cookie antigua `gymsid` ya no vale para sesiones nuevas (fase284, AezioGym 1.4.5-aezio.12): la API la aceptaba además de `__Host-gymsid` para no cerrar la
sesión a quien entró con la 1.2.4, pero un subdominio hermano de aezio.website con XSS podía fijar `gymsid=<sesión del atacante>; Domain=aezio.website` y un
cliente sin `__Host-gymsid` quedaba dentro de la cuenta del atacante. Ahora `cookieToken` (`api/server.js`) solo da por buena la antigua si la sesión se emitió
antes de 2026-11-27T00:00:00Z (`LEGACY_COOKIE_CUTOFF`; la emisión se deduce de `exp - SESSION_DAYS`, porque la cookie no guarda otra fecha y la 1.4.5 nunca renueva
una cookie: escribe `__Host-gymsid` y caduca la antigua). Una antigua con sesión posterior se ignora como si no estuviera (un Bearer, si lo hay, sigue valiendo);
la cookie nueva, el Bearer y el caso de dos valores distintos (nada) no cambian, y con origen http (`gymsid` es la cookie normal) no se aplica el corte. Desde
2027-02-24 no queda ninguna sesión válida anterior al corte y la excepción se puede retirar. Si se cambia SESSION_DAYS a la baja, una sesión antigua podría
parecer posterior y pedir entrar de nuevo. Prueba: `api/test/session-cookie-legacy.test.js`. Cambia solo la API (:156); la web se queda en :155. No migra datos ni cierra sesiones.

Pruebas del frontend al día (fase298): solo cambian ficheros de prueba, sin cambio de versión ni de código servido; las pruebas se alinean con la marca AezioGym, el check-in apagado por defecto, la ausencia del flujo de CI de iOS y la huella de pt-BR; queda una prueba en rojo (csp.test.js) por un hash de CSP desfasado en web/Dockerfile, pendiente de decisión.

El CSP de la web vuelve a dejar pasar el script de arranque (fase299, AezioGym 1.4.5-aezio.13): `ENV CONTENT_SECURITY_POLICY` de `web/Dockerfile` llevaba el hash del script inline de
`frontend/index.html` de openGym (`G6hveK3W…`), pero ese script cambió con los errores de arranque bilingües (dcbbfcae5, 26/11), así que en las imágenes web compiladas desde entonces el navegador lo bloqueaba: el idioma y la
dirección del primer pintado y el aviso «AezioGym no ha podido arrancar» con su botón de recargar no funcionaban (la app sí, porque vuelve a poner el idioma al cargar). Hash nuevo
`sha256-PVMcpFz/M9ys8InQJzWRUOPzRUct8MpiZAY2A4DoSJI=`. Para que no vuelva a pasar, la etapa de compilación de la imagen web corre `src/lib/csp.test.js` y la imagen no se construye si
el hash no coincide (probado con un hash falso). Si se cambia el script inline de index.html, recalcular el hash en web/Dockerfile. Cambia solo la web (:157, mismos archivos de la app que la :155);
la API sigue en :156.

PUT /api/data ya no puede bloquear la API (fase300, API :158). Quien no manda `stamped: true` hacía que `stampPut` buscase, para cada pareja de listas de ejercicios con ids repetidos, la tirada común más larga (hasta 40000 celdas por pareja y sin tope total): 1300 rutinas de 200 ejercicios (2,3 MB) paraban el hilo único 9,3 s en la Raspberry. Ahora `keepUnknown` reparte un presupuesto de 1.000.000 celdas entre todas las parejas de un envío (unos 0,35 s en la Raspberry, y caben 400 rutinas de 50 ejercicios con ids repetidos); agotado, una pareja se trata como una de más de 40000, sin adivinar. El presupuesto va por parámetro, sin estado entre peticiones, y una rutina normal se empareja igual que antes (prueba contra una copia del código anterior). Además, PUT /api/data admite 30 por minuto y perfil (`data.put` en budgets.js): el 31.º recibe 429 con Retry-After y el cliente deja la copia pendiente (`markOwed`) y la reenvía en su siguiente comprobación, sin perder nada. No cambia ningún texto de la interfaz ni el formato de los datos. Cambia solo la API (:158); la web sigue en :157. Pruebas: api/test/put-data-limits.test.js.

PUT /api/data, segunda parte (fase300b, misma API :158 aún sin aplicar). El límite de 30 por minuto no basta: un `deleted` o `edited` de 110.000 claves (4,8 MB) cuesta unos 2,5 s por PUT, así que 30 PUT son 75 s de bloqueo por minuto con una sola cuenta. Ahora cada perfil tiene además un presupuesto de TIEMPO de proceso (`createTimeBudget` en budgets.js, `putTime` en server.js): 5000 ms por ventana fija de 60 s (~8 % del hilo único). Cada PUT se cobra después, con el tiempo real (performance.now) desde que llega el cuerpo entero hasta que sale la respuesta (parse, stampPut, stringify y escritura; la espera de una subida lenta no cuenta), así que la petición en curso nunca se corta; con el presupuesto gastado, el siguiente PUT da 429 con code rate-limited y Retry-After hasta que la ventana se libere. Un perfil grande legítimo (1 MB) cuesta ~0,1 s y uno de 4,7 MB (casi el máximo de 5 MB) ~0,3 s, es decir 15 guardados de 5 MB por minuto antes de rozarlo. Sin estado en disco; no cambia el formato de los datos ni ningún texto. Pruebas en api/test/put-data-limits.test.js.

Pruebas de GitHub al día (fase312, sin cambio de versión): `frontend/src/lib/exercises.js` importaba `react` (el gancho `useVisibleVersion`, desde la fase del 26/11) y esa librería la cargan también la API y el MCP en node puro, sin dependencias del frontend; en GitHub fallaban por eso 2 pruebas de la API (payload-parity, nudge-copy), las del MCP, `check:node-loadable` y la imagen mcp (salía con `Cannot find package 'react'`). El gancho está ahora en `frontend/src/lib/visible-version.js` (lo importan `sheets.jsx`, `Library.jsx` y `MuscleExplorer.jsx`) y `exercises.js` exporta `getVisibleVersion`; comportamiento igual. Reproducido en local con node:26 y copias limpias como en CI: frontend 914 archivos / 10305 pruebas, API 1121/1121, MCP 153/153, catálogo, rutinas y las imágenes api (default, coach y publicada), web y mcp arrancan. Cambia la web (misma versión, aún sin aplicar).
Dependabot (fase314, 05/12/2026): decidido por Marc, las librerías npm (frontend, api, mcp) solo reciben actualizaciones de seguridad (open-pull-requests-limit: 0); imágenes Docker y actions de GitHub siguen con propuestas mensuales.
Pruebas de GitHub sin las imágenes de Gym visual (fase315, 05/12/2026): el repositorio público solo lleva catalogue/media/NOTICE.md, así que el trabajo changes detecta si están las imágenes (salida media) y, si no, se saltan la web de rutinas y la app de Android enteras y, en el catálogo, solo la comprobación de huellas de las imágenes. Con las imágenes presentes todo corre como en openGym.
