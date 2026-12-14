<div align="center">

# Bizzgrowth Ecommerce

**La capa de atención con IA para tiendas online que venden por WhatsApp e Instagram.**

Responde en segundos con el stock real de cada talla y color, cierra el pedido en el chat, confirma la contraentrega
antes del despacho y contesta «¿dónde está mi pedido?» con la guía. A tu equipo le llega solo lo que necesita una persona.

![Node 24](https://img.shields.io/badge/Node-24-339933?logo=node.js&logoColor=white)
![Angular 22](https://img.shields.io/badge/Angular-22-DD0031?logo=angular&logoColor=white)
![NestJS 10](https://img.shields.io/badge/NestJS-10-E0234E?logo=nestjs&logoColor=white)
![PostgreSQL 16](https://img.shields.io/badge/PostgreSQL-16%20%2B%20pgvector-4169E1?logo=postgresql&logoColor=white)
![Chatwoot](https://img.shields.io/badge/Chatwoot-bandeja-1F93FF)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
![Licencia MIT](https://img.shields.io/badge/licencia-MIT-green)

[Instalación rápida](#instalación-rápida) · [Despliegue](#despliegue-en-tu-servidor) · [Documentación](docs/README.md) · [Guion de presentación](docs/guion-demo.md)

</div>

---

## Qué es

Bizzgrowth Ecommerce se conecta a la tienda de un negocio (catálogo, stock, pedidos y envíos) y atiende a sus clientes
por chat, de día y de noche:

- un **agente de IA** que atiende por WhatsApp (texto, audios y fotos). Consulta el stock real por talla y color,
  orienta la talla con la guía de medidas de la marca, calcula el envío por ciudad, crea el pedido y lo deja confirmado;
- un **panel de la tienda** con pedidos y envíos, productos por talla y color con existencias por bodega, alertas de
  stock mínimo, clientes y campañas de recompra;
- una **bandeja de equipo en Chatwoot**, donde el equipo atiende lo que la IA le pasa: reclamos, cambios y devoluciones.

La IA no inventa: cada dato que da (precio, existencias, estado del pedido, guía) sale de una consulta al sistema, y lo
que escribe pasa por una API que valida cada operación.

## Qué dolores resuelve

| Dolor de la tienda | Cómo lo resuelve | Dónde se ve |
|---|---|---|
| Preguntas de preventa sin respuesta («¿tienen talla M?», «¿llega a mi ciudad?»), sobre todo de noche | La IA responde en segundos con el stock real de la variante, el precio vigente, la talla recomendada por estatura y el envío por ciudad | Chat de WhatsApp · Productos e inventario › Tallas y colores |
| Ventas que se enfrían entre el chat y la web | El pedido se cierra en la misma conversación: resumen con prenda, envío y total, confirmación y pedido creado, con el stock descontado al instante | Pedidos › Pedidos y Envíos |
| «¿Dónde está mi pedido?» | La IA consulta el pedido y responde con el estado, la transportadora y el número de guía | Chat · Pedidos › Envíos |
| Contraentregas rechazadas o con datos errados | La IA pide los datos completos y confirma con la clienta; el sistema no deja despachar una contraentrega sin confirmar | Pedidos › Envíos (Confirmar contraentrega · Registrar despacho) |
| Prendas agotadas sin aviso | Alerta al cruzar el stock mínimo, por talla y color | Productos e inventario › Estado (Bajo el mínimo) |
| Cambios, devoluciones y reclamos | La IA no los aprueba: pasa la conversación al equipo con el motivo | Chatwoot |
| Baja recompra | Campañas segmentadas con plantillas aprobadas por Meta y bajas respetadas | Recompra y novedades |

## Capturas

| Inicio | Pedidos |
|---|---|
| ![Inicio de la tienda](docs/capturas/inicio.png) | ![Pedidos y envíos](docs/capturas/pedidos.png) |
| **Productos e inventario** | **Inteligencia artificial** |
| ![Productos por talla y color](docs/capturas/inventario.png) | ![Asistente de IA](docs/capturas/ia.png) |
| **Entrada al panel** | |
| ![Inicio de sesión](docs/capturas/entrar.png) | |

<sub>Datos ficticios de la tienda «Nativa Moda» que carga `node scripts/datos-nativa.mjs`.</sub>

## Qué incluye

| | |
|---|---|
| **Agente de IA para la tienda** | Herramientas `consultar_stock`, `crear_pedido`, `estado_pedido` y `confirmar_contraentrega`; entiende texto, audios y fotos; pasa a una persona por reclamos, cambios y devoluciones o cuando la clienta lo pide. |
| **Variantes por talla y color** | Cada variante con su SKU, foto, existencias por bodega y stock mínimo; el pedido descuenta el stock al crearse. |
| **Pedidos y envíos** | Método de pago, estado del envío, transportadora y guía; regla que impide despachar una contraentrega sin confirmar. |
| **Panel de la tienda** | Perfil `tienda_ropa`: solo los módulos que usa una tienda (Inicio, Clientes, Pedidos, Recompra y novedades, Productos e inventario, Inteligencia artificial) y su propio vocabulario. |
| **IA configurable sin programar** | Tono, guía de tallas, envíos por ciudad, pagos, política de despacho y de cambios, área de pruebas e historial de versiones. |
| **IA con el proveedor que elijas** | DeepSeek por defecto, o Anthropic, OpenAI o Gemini a través de LiteLLM. |
| **WhatsApp, Instagram y Facebook** | WhatsApp por **código QR** (Evolution API incluido) o por la **API oficial de Meta**, más Instagram y Messenger, todo en la bandeja de Chatwoot. |
| **Cobros** | Contraentrega confirmada en el chat o enlace de pago con Mercado Pago. |
| **Seguridad** | Permisos por rol, verificación en dos pasos, auditoría y datos personales cifrados en la base. |

## Arquitectura

```mermaid
flowchart LR
  cliente["Clienta<br/>WhatsApp · Instagram · Messenger"] --> canal["Canal<br/>Evolution API (QR) · Meta Cloud API"]
  canal --> chatwoot["Chatwoot<br/>bandeja del equipo"]
  equipo["Equipo"] --> chatwoot
  equipo --> panel["Panel de la tienda<br/>Angular"]
  chatwoot -- "agent bot · webhooks" --> agente["Agente de IA<br/>NestJS"]
  agente --> llm["LiteLLM"] --> modelos["DeepSeek · Anthropic ·<br/>OpenAI · Gemini"]
  agente -- "API interna con token<br/>stock · pedidos · envíos" --> api["API<br/>NestJS + trabajos"]
  panel --> api
  api --> db[("PostgreSQL<br/>datos cifrados")]
  api --> redis[("Redis<br/>colas")]
```

La extensión de tienda vive en `backend/src/modulos/tienda` (variantes, pedidos por chat, envíos y contraentrega, con
la migración `backend/sql/002_tienda.sql`), en `agente-ia/src/cerebro/tienda.ts` (las herramientas de la IA) y en el
panel (Pedidos › Envíos y Productos e inventario › Tallas y colores).

**Stack:** Angular 22 + Angular Material · Node 24 + NestJS 10 + BullMQ · PostgreSQL 16 + pgvector · Redis 7.2 ·
LiteLLM · Chatwoot · Evolution API · Caddy · Docker Compose.

## Instalación rápida

Requisitos: Docker con Compose v2 y `openssl`.

```bash
git clone https://github.com/Bizzgrowth/bizzgrowth-ecommerce.git
cd bizzgrowth-ecommerce
./instalar.sh --completo           # panel + agente de IA + Chatwoot + Evolution (WhatsApp por QR)
node scripts/datos-nativa.mjs      # opcional: una tienda de ropa ficticia para recorrer el panel
```

Otras formas: `./instalar.sh` levanta solo el panel y la API, y `./instalar.sh --completo --simulador` agrega un
simulador de la API de Meta para probar WhatsApp sin enviar mensajes reales.

`instalar.sh` crea el `.env` con claves al azar, busca puertos libres, construye las imágenes, levanta todo y deja
Chatwoot conectado al panel y al agente. La primera vez tarda varios minutos. Se puede volver a correr sin perder nada.
Al terminar muestra todas las direcciones y dónde están las contraseñas.

| Servicio | Dirección por defecto |
|---|---|
| Panel | http://localhost:3000 |
| API (salud) | http://localhost:4000/api/salud |
| Chatwoot | http://localhost:3010 |
| Evolution API | http://localhost:8080 |
| Agente de IA | http://localhost:4100 |
| Simulador de Meta | http://localhost:4301 |

Todo se publica solo en `127.0.0.1`. Si un puerto estaba ocupado, el instalador usa el siguiente libre y lo anota en
`.env` (`PANEL_PUERTO`, `API_PUERTO`, `CHATWOOT_PUERTO`...).

**Usuarios iniciales.** El primer arranque crea el negocio con `owner@crm.local` (Dirección), `admin@crm.local`
(Administración), `asesora@crm.local` (Asesor) y `profesional@crm.local` (Bodega). Sus contraseñas están en `.env`
(`SEED_*_PASSWORD`); cámbialas al entrar.

> **Ojo:** la tienda ficticia trae teléfonos inventados. No conectes una línea real de WhatsApp sobre esa base:
> los avisos saldrían a esos números. Usa una base limpia.

Si Docker responde «all predefined address pools have been fully subnetted», usa una subred propia:
`./instalar.sh --completo --subred 10.77.0.0/24`. Más detalle en [docs/instalacion.md](docs/instalacion.md).

## Configurar DeepSeek

1. Crea una clave en [platform.deepseek.com](https://platform.deepseek.com) y escríbela en `.env`:
   `DEEPSEEK_API_KEY=<tu clave>` (el `.env` nunca se sube a git).
2. Deja encendido el agente con herramientas, que es el que consulta stock y crea pedidos:
   `AGENTE_CEREBRO=herramientas` y, si el modelo tarda, `LLM_PLAZO_MS=45000`.
3. Aplica los cambios: `docker compose --profile completo up -d --force-recreate llm agente`.

Sin clave, todo lo demás funciona y el agente no responde. Proveedores, costos y tope diario de tokens
(`LLM_TOKENS_DIA`) en [docs/inteligencia-artificial.md](docs/inteligencia-artificial.md).

## Despliegue en tu servidor

Necesitas un servidor Linux con Docker y Compose v2 (recomendado: 4 vCPU y 8 GB de RAM), un dominio apuntando a la
IP del servidor y los puertos 80 y 443 libres. La guía completa, con proxy HTTPS (Caddy), respaldos y actualización,
está en [docs/produccion.md](docs/produccion.md).

### Conectar WhatsApp

- **Por QR (Evolution API incluido):** crea la línea en Evolution, escanea el código desde WhatsApp ›
  Dispositivos vinculados y queda conectada a la bandeja de Chatwoot.
- **API oficial de Meta:** crea la app en Meta for Developers, registra el webhook y conecta la línea desde
  **Conexiones** en el panel.

Paso a paso en [docs/whatsapp.md](docs/whatsapp.md) y [docs/chatwoot.md](docs/chatwoot.md).

### Zona horaria y país

`ZONA_HORARIA` (por defecto `America/Bogota`) y `PAIS_FESTIVOS` (por defecto `CO`; `ninguno` los desactiva) se
definen en `.env`. Detalle de todas las variables en [docs/configuracion.md](docs/configuracion.md).

## Adáptalo a tu tienda

El catálogo, las tallas y colores, las bodegas, los envíos por ciudad, las promociones y el conocimiento de la IA se
cambian desde el panel o por la API (mira `scripts/datos-nativa.mjs` como guía para cargar tu catálogo). El perfil del
panel se elige en `frontend-crm/public/config.js` (`perfilPanel: 'tienda_ropa'`) y se define en
`frontend-crm/src/app/core/config/perfil-panel.ts`. Para cambiar el código, [docs/personalizar.md](docs/personalizar.md)
explica dónde vive cada cosa.

## Estructura del repositorio

```
backend/          API (NestJS), trabajos en segundo plano, esquema de la base (sql/) y el módulo tienda
frontend-crm/     Panel web (Angular) y pestañas que se cargan dentro de Chatwoot (public/chatwoot/)
agente-ia/        Agente de IA: turnos, herramientas de tienda, salvaguardas, voz, pruebas y evaluación
contratos/        Modelo de datos, permisos y validaciones compartidos por la API, el panel y el agente
meta-simulador/   Simulador de la API de WhatsApp de Meta, para probar sin enviar mensajes reales
ops/              Chatwoot, Evolution, LiteLLM, Postgres y configuración de producción
e2e/              Pruebas de punta a punta del panel
scripts/          Carga de la tienda ficticia y utilidades
datos-nativa/     Fotos de prendas y del equipo (Pexels, licencia libre) y utilidades de la tienda ficticia
docs/             Documentación (índice en docs/README.md) y guion de presentación
docker-compose.yml  Toda la pila, con perfiles crm, completo y simulador
instalar.sh       Instalador de un solo comando
```

## Pruebas

```bash
cd backend && npm test          # API (PostgreSQL en memoria con PGlite)
cd agente-ia && npm test        # agente de IA
cd frontend-crm && npm test     # panel (Chrome sin ventana)
```

Cómo correr un solo archivo y qué necesita cada suite: [docs/pruebas.md](docs/pruebas.md).

## Proyectos que usa por dentro

Bizzgrowth Ecommerce no reemplaza estos proyectos: los ejecuta con su imagen oficial, sin modificarla. Cada uno tiene
su propia licencia, distinta de la MIT de este repositorio. Las versiones fijadas y las licencias verificadas están en
[AVISOS-DE-TERCEROS.md](AVISOS-DE-TERCEROS.md).

| Proyecto | Para qué se usa | Licencia |
|---|---|---|
| [Chatwoot](https://github.com/chatwoot/chatwoot) | Bandeja de conversaciones del equipo | MIT (edición comunitaria) |
| [Evolution API](https://github.com/EvolutionAPI/evolution-api) | WhatsApp por QR | Apache-2.0 con condiciones adicionales |
| [LiteLLM](https://github.com/BerriAI/litellm) | Pasarela hacia los modelos de IA | MIT |
| [PostgreSQL](https://www.postgresql.org) y [pgvector](https://github.com/pgvector/pgvector) | Bases de datos | PostgreSQL License |
| [Redis](https://github.com/redis/redis) 7.2 | Colas y caché | BSD de 3 cláusulas |
| [Caddy](https://github.com/caddyserver/caddy) | Proxy con HTTPS (solo producción) | Apache-2.0 |

## Basado en Bizzgrowth CRM

Este repositorio parte de [Bizzgrowth CRM](https://github.com/Bizzgrowth/bizzgrowth-crm), el CRM de código abierto con
agente de IA, y le agrega la extensión de tienda (variantes, pedidos por chat, envíos y contraentrega), las
herramientas de la IA para vender y el panel adaptado a una tienda online.

## Contribuir

Lee [CONTRIBUTING.md](CONTRIBUTING.md) (convenciones y cómo proponer cambios). Para reportar una vulnerabilidad,
usa los avisos de seguridad privados de GitHub: [SECURITY.md](SECURITY.md).

## Licencia

MIT, por Bizzgrowth. Ver [LICENSE](LICENSE) y [AVISOS-DE-TERCEROS.md](AVISOS-DE-TERCEROS.md).
