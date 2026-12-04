# Base multi-cliente del orgánico (agencia) · 04-12-2026

Proyecto destino: **mcnmchsylkchtkdzuluo** ("waysuccess-managers", plan gratis). No se tocó nada de producción (iqiyhl): solo lecturas (definiciones con `pg_get_functiondef`, `information_schema`, `pg_policies`, `cron.job` y el código desplegado con `get_edge_function`).
Código: `C:/Users/G15/waysuccess-dashboard/multicliente/` (commit local `ca173c8`, sin push).

## 1. Qué quedó

**Esquema** (`multicliente/sql/01_esquema.sql`):
- `org_clientes` (id, slug, nombre, ig_user_id, ig_username, activo, destino_default, link_base, zona, creado_at) y `org_miembros` (user_id → auth.users, cliente_id, rol `admin_agencia` | `cliente`; el admin de agencia va con cliente_id vacío y ve todo).
- Las 18 tablas `org_*` de origen con `cliente_id NOT NULL` (FK a org_clientes, borrado en cascada) y claves por cliente donde hacía falta (`org_piezas` PK = cliente_id+id; `org_leads` único cliente_id+ig_user_id; `org_toques` único cliente_id+ig_event_id; `org_ig_freno`, `org_ig_cursor`, `org_ig_seguidores` por cliente).
- Nueva `org_registros`: los leads que llegan por lead-webhook (webinar, formularios) con nombre, email, teléfono, utm_*, slug, pieza atribuida y cuerpo crudo.
- Excepción a propósito: `org_nombres_pila` sin cliente_id (diccionario compartido, 483 nombres copiados de origen).
- No se portaron (dependen de GHL/quiz de WaySuccess): `org_atribucion_recuperada`, `org_v_contactos`, el "recupero" de ig-respuestas, el "reenvío" de ig-webhook e ig-dm-palabras.
- Privado (schema `private`, sin acceso para anon/authenticated): `ig_cuentas` (token por cliente), `cliente_secretos` (secreto de lead-webhook y de Whop por cliente), `oauth_tokens`, `log_sistema` (eventos sin cliente), `borrados`, `config`.

**Seguridad:** RLS en las 21 tablas; política de lectura `is_miembro(cliente_id)`; anon sin acceso; authenticated sin insert/update/delete (las escrituras pasan por edge functions con service_role o por RPCs).

**RPCs** (`multicliente/sql/02_funciones.sql`). Todas reciben `p_cliente` y validan acceso:
- Para el dashboard: `org_mis_clientes`, `org_reporte(p_cliente, desde, hasta, modelo)`, `org_base`, `org_links_estado`, `org_conexiones`, `org_ig_leads`, `org_ig_recorrido`, `org_ig_seguidores_resumen`, `org_automatizaciones_lista`, `org_link_historia`, `org_crear_link`, `org_unir_leads`, `org_cruzar_pagos`, `org_ig_conectar_link`.
- Solo admin de agencia: `org_cliente_crear`, `org_lead_secret`, `org_automatizacion_guardar`, porque prender una automatización manda DMs.
- Solo service_role: tokens (`org_ig_token_get/set`, `org_ig_cliente_por_ig`, `org_ig_clientes_activos`), freno, OAuth, borrado, `org_log_sistema`, `check_sync_key`.
- La sync key se generó dentro de la bóveda (vault); no está en ningún archivo.

**Datos:**
- Cliente `mundo-amazon` ("Mundo Amazon", ig_username `javigarcia.ceo`; ig_user_id vacío, lo completa el OAuth; sin destino_default).
- Ninguna automatización y ningún usuario creado.
- Sin datos de WaySuccess.

**Edge functions** (todas con verify_jwt: false). Base: `https://mcnmchsylkchtkdzuluo.supabase.co/functions/v1/`

| Función | URL | Qué hace |
|---|---|---|
| ig-webhook | …/ig-webhook | Busca el cliente por `entry.id` y usa su token. Corre solo las automatizaciones activas del cliente. Acepta el reenvío de producción. |
| ig-respuestas | …/ig-respuestas | Cron cada minuto. Manda el paso 2 (link escrito en el texto) recorriendo los clientes activos. |
| ig-sync | …/ig-sync | Cron a los :17. Trae piezas y métricas, renueva el token largo de Instagram Login (IGAA, si vence en menos de 20 días) y cruza registros↔leads↔pagos. |
| ig-comentarios | …/ig-comentarios | Cron a los :41. Lee comentarios por cliente. |
| ig-seguidores | …/ig-seguidores | Cron 13:30 UTC. Seguidores por día por cliente. |
| go | …/go/<slug> | 302 con UTM y registro del clic con cliente_id. Si el slug no existe, 404 (o FALLBACK_URL). |
| lead-webhook | …/lead-webhook?c=<slug>&k=<secreto> | Registros de cualquier plataforma. Acepta JSON (objeto o lista), form-urlencoded y multipart; el secreto también puede ir en el header `X-Lead-Secret`. |
| whop-webhook | …/whop-webhook?c=<slug> | Opcional. Firma con el `whop_secret` del cliente. |
| ig-oauth | …/ig-oauth/start · …/ig-oauth/callback | "Conectar Instagram" tipo ManyChat (detalle abajo). |
| ig-borrado | …/ig-borrado · …/ig-borrado/deauth | Borrado de datos y desautorización (formato signed_request de Meta). |

**Crons (pg_cron + pg_net):**
- `org-ig-respuestas` (cada minuto), `org-ig-sync` (:17), `org-ig-comentarios` (:41), `org-ig-seguidores` (13:30 UTC).
- `org-ping-diario` (12:00 UTC): escribe en la base y llama a una edge function para que el proyecto gratis no se pause.
- `org-limpieza` (domingo): borra logs de más de 60 días y tokens OAuth vencidos.

**Conectar Instagram (Business Login for Instagram, app JessiK Ai):**
1. Un miembro logueado del cliente llama `org_ig_conectar_link(<cliente>)` y recibe `…/ig-oauth/start?c=<slug>&t=<token de un solo uso, vence en 15 min>`.
2. `start` redirige a `instagram.com/oauth/authorize` con los 4 scopes pedidos y un state firmado con HMAC.
3. `callback`:
   - canjea el code por un token corto y luego por uno largo (`ig_exchange_token`);
   - lee `/me` (user_id, username);
   - guarda el token en `private.ig_cuentas` y la cuenta en `org_clientes`;
   - rechaza la conexión si esa cuenta ya está conectada a otro cliente;
   - suscribe la cuenta a los webhooks con `POST /me/subscribed_apps` (comments, messages, messaging_postbacks);
   - redirige a `OAUTH_EXITO_URL` o, si no está configurada, muestra un texto de éxito.

**Redirect URI exacta que hay que registrar en la app (Instagram → Business login settings → OAuth redirect URIs):**
`https://mcnmchsylkchtkdzuluo.supabase.co/functions/v1/ig-oauth/callback`

**Para App Review (en la misma pantalla de Business login settings):**
- Deauthorize callback URL: `https://mcnmchsylkchtkdzuluo.supabase.co/functions/v1/ig-borrado/deauth`
- Data deletion request URL: `https://mcnmchsylkchtkdzuluo.supabase.co/functions/v1/ig-borrado`. Responde `{url, confirmation_code}`; la URL de estado es `…/ig-borrado?codigo=<código>`.
- Política de privacidad: hay que publicar una página en un dominio propio. Las edge functions de Supabase sirven el HTML como texto plano, así que no sirven para esto. Propuesta: `https://www.waysuccess.io/privacidad`, con este contenido mínimo:
  - qué datos se guardan: usuario e id de IG, comentarios y mensajes que disparan una automatización, clics en links, nombre/email/teléfono de formularios;
  - para qué: atribución y respuestas automáticas pedidas por la persona;
  - que no se venden;
  - cuánto tiempo se guardan;
  - cómo pedir el borrado: el callback de Meta o un email de contacto.
- Antes de pedir la revisión, revisar si la app JessiK Ai ya tiene una URL de privacidad cargada.

## 2. Qué verifiqué (con evidencia)

- **Tablas:** las 21 `org_*` con RLS y 1 política cada una. `cliente_id` admite vacío solo en `org_miembros` (admin de agencia). Schema private con 6 tablas. 39 funciones públicas `org_*`/acceso. Las 10 edge functions están ACTIVE (versión 1; ig-oauth versión 2).
- **go** (con un cliente de prueba `prueba-claude`, destino example.com/webinar):
  - el link `faETgX` devolvió `302 https://example.com/webinar?utm_source=instagram&utm_medium=organico&utm_campaign=organico&utm_content=reel-prueba&utm_term=faETgX` y quedó 1 clic en `org_clics`;
  - un slug inexistente devolvió 404.
- **lead-webhook:**
  - JSON con first/last name, phone y `page_url` con UTM: `{"ok":true,"registros":1}`. Quedó "Ana Prueba", con slug faETgX y pieza reel-prueba sacados de la URL.
  - Form-urlencoded con el header `X-Lead-Secret`: registrado con pieza `hist-001-prueba-2026-12-04`.
  - Secreto incorrecto: 401.
  - `org_reporte` devolvió 2 piezas, cada una con 1 registro (el reel además con 1 clic). `org_base` devolvió 2 personas con primera/última pieza.
- **Aislamiento.** Usuario 'cliente' simulado (fila en auth.users + `org_miembros` de prueba-claude + JWT authenticated), en una transacción revertida, con un segundo cliente `prueba-claude-2` que tenía un registro propio:
  - Lo que ve: `org_clientes` = solo prueba-claude (ni mundo-amazon ni prueba-claude-2); `org_registros` = solo sus 2 emails; `org_mis_clientes` = `prueba-claude:cliente`; `org_base` de otro cliente = 0 filas.
  - Lo rechazado: insert directo ("permission denied for table org_registros"), `org_ig_token_get` ("permission denied for function"), `org_lead_secret` ("solo admin de agencia"), lectura de `private.*` ("permission denied for schema private").
- **Otros endpoints:**
  - ig-webhook sin firma: 401.
  - Endpoints con x-sync-key, sin la clave: 401/403.
  - Las 4 funciones de cron llamadas con `private.call_fn`: todas HTTP 200 (`net._http_response`). ig-sync respondió "sin Instagram conectado: solo cruces".
  - ig-oauth/start con un token emitido por la RPC: 302 a instagram.com/oauth/authorize con client_id 1476263257378352, la redirect URI de arriba y los 4 scopes. Con un token falso: 400.
  - ig-borrado: GET con un código inexistente responde "Código no encontrado"; un POST con signed_request inválido, 400.
- **Limpieza:**
  - Borrados: el cliente prueba-claude (en cascada: piezas, links, clic, registros) y las entradas de prueba de `private.log_sistema`.
  - Lo de la transacción de aislamiento no se guardó (rollback): el usuario simulado y prueba-claude-2.
  - Estado final: 1 cliente (mundo-amazon), 0 links, 0 registros, 0 clics, 1 usuario en auth (el que ya existía).
  - Queda 1 token OAuth sin usar de la prueba de start; vence solo a los 15 min y lo limpia org-limpieza.
- **No verificado** (falta el secreto): un evento real firmado en ig-webhook, el callback de OAuth y la firma del borrado de datos.

## 3. Pendiente / necesita OK

1. **Secretos en mcnmchsylkchtkdzuluo** (los carga el dueño con `npx supabase secrets set NOMBRE=… --remote=mcnmchsylkchtkdzuluo`):
   - `IG_APP_SECRET`: la clave secreta de la app de Instagram de JessiK Ai, la misma que tiene iqiyhl. Sin ella no funcionan ig-webhook, el callback de ig-oauth ni ig-borrado.
   - `META_APP_SECRET`: si producción también la usa para validar firmas.
   - Opcionales: `OAUTH_EXITO_URL` (página del panel a la que vuelve el cliente), `FALLBACK_URL` (go con un slug inexistente) e `IG_VERIFY_TOKEN` (solo si algún día Meta apunta directo a este proyecto; por defecto jessik-organico-2026).
   - `IG_APP_ID` = 1476263257378352 ya está cargado (es público).
2. **En la app de Meta** (lo hace el dueño; Chrome → director):
   - agregar la redirect URI;
   - cargar las URLs de deauthorize y de borrado;
   - publicar la política de privacidad.
   - Para clientes que no tienen rol en la app hace falta acceso avanzado (App Review) de instagram_business_manage_messages/comments/insights. Mientras tanto, Javi tiene que tener rol de tester en la app.
3. **Reenvío desde producción:** listo en `multicliente/reenvio-produccion/ig-webhook-reenvio.diff`, NO desplegado. Se despliega cuando Javi esté conectado y con OK del dueño. Resumen del cambio:
   - si `entry.id` ≠ 17841440091537738, reenvía el body crudo + `X-Hub-Signature-256` al ig-webhook del destino (en segundo plano, con log `instagram-reenvio`);
   - producción procesa solo sus propias entradas;
   - se apaga con el secreto `MULTICLIENTE_WEBHOOK_URL=off`.
4. **Destino del webinar de Javi** (URL de registro): falta para `destino_default`. Sin ese dato, `org_crear_link` pide p_destino.
5. **Panel (dashboard multi-cliente):** no existe todavía. Las RPCs ya están listas para una pestaña con selector de cliente y el botón "Conectar Instagram" (`org_ig_conectar_link`).
6. **Trigger viejo** `al_crear_usuario` (función `nuevo_perfil`) en auth.users: lo dejé ACTIVO porque no impide crear usuarios. Su efecto es que cada usuario nuevo crea una fila en la tabla vieja `perfiles` con rol 'am'. Si se quiere evitar, se apaga (reversible) con `alter table auth.users disable trigger al_crear_usuario;` y se vuelve a prender con `enable`.
7. Plan gratis: Supabase pausa por inactividad. El ping diario más el cron de cada minuto deberían evitarlo; revisar a los 7 días.

## 4. Cómo dar de alta un cliente nuevo (3 pasos)

1. **Crear el cliente** (SQL como admin):
   ```sql
   select org_cliente_crear('<slug>', '<Nombre>', '<usuario_ig>', '<url del webinar/landing>');
   ```
   Si el cliente va a tener usuario propio, se crea el usuario en Auth (lo hace el dueño) y se agrega:
   ```sql
   insert into org_miembros (user_id, cliente_id, rol) values ('<uuid>', <id>, 'cliente');
   ```
2. **Conectar Instagram:** el cliente (o un admin) abre la URL que devuelve `select org_ig_conectar_link(<id>);` (vence en 15 min) y autoriza. Queda el token y la cuenta suscrita a los webhooks.
3. **Conectar los leads:** en la plataforma del webinar (o en Zapier/Make) se configura un POST a `https://mcnmchsylkchtkdzuluo.supabase.co/functions/v1/lead-webhook?c=<slug>&k=<secreto>`. El secreto sale de `select org_lead_secret(<id>);` y se pasa al cliente por un canal privado. Hay que mandar nombre, email, teléfono y los utm_* (o la URL de la página). Los links de cada pieza o historia se crean con `org_link_historia` / `org_crear_link`.

## 5. Para memoria

- 04-12: base multi-cliente del orgánico en Supabase **mcnmchsylkchtkdzuluo**:
  - código en `waysuccess-dashboard/multicliente/` (sql 01–04, functions, diff de reenvío);
  - cliente 1 = mundo-amazon (@javigarcia.ceo);
  - RLS por `is_miembro(cliente_id)`; tokens en `private.ig_cuentas`; leads de webinar en `org_registros` vía lead-webhook con secreto por cliente.
- La CLI pide `--yes` en modo agente para escribir en remoto y `--read-only` para leer. Deploy: `npx supabase functions deploy <fn> --remote=mcnmchsylkchtkdzuluo --no-verify-jwt --use-api --yes` desde `multicliente/`.
- La redirect URI del OAuth de IG es `…/functions/v1/ig-oauth/callback`. El reenvío de producción está preparado y NO desplegado.

## 6. Pedidos a otros agentes

- **waysuccess-funnel:** publicar la página de política de privacidad (ej. `www.waysuccess.io/privacidad`) con el contenido de §1 y pasar la URL. Necesita OK del dueño porque toca el sitio.
- **Director (Chrome):** en developers.facebook.com, app JessiK Ai → Instagram → Business login settings, cargar la redirect URI, la deauthorize URL y la data deletion URL de §1. Después agregar a @javigarcia.ceo como tester de Instagram, o pedir el acceso avanzado.
