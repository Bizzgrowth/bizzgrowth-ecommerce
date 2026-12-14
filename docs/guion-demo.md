# Guion de presentación: una venta completa por WhatsApp en 3 minutos

Recorrido para mostrar Bizzgrowth Ecommerce con la tienda de ropa ficticia «Nativa Moda» (todos los datos son
inventados). Muestra los dolores que resuelve: stock y talla al instante, pedido cerrado en el chat con el stock
descontado, «¿dónde está mi pedido?», contraentrega confirmada antes del despacho, alerta de stock mínimo y recompra.

## Antes de empezar

```bash
./instalar.sh --completo --simulador   # panel, agente de IA, Chatwoot y simulador de WhatsApp de Meta
node scripts/datos-nativa.mjs          # catálogo con tallas y colores, bodegas, clientes, pedidos y la IA «Sofi»
```

- En `.env`: `DEEPSEEK_API_KEY` con tu clave, `AGENTE_CEREBRO=herramientas` y `NEGOCIO_NOMBRE=Nativa Moda`; luego
  `docker compose --profile completo up -d --force-recreate llm agente`.
- En `frontend-crm/public/config.js`, `perfilPanel: 'tienda_ropa'` (ya viene así).
- Las direcciones de cada servicio y dónde están las contraseñas las muestra `instalar.sh` al terminar. Las
  contraseñas viven solo en `.env`.

Prepara tres ventanas: el simulador de WhatsApp a la izquierda; el panel en **Productos e inventario › Tallas y
colores**, filtrado por `VLI-NEG`, a la derecha; y Chatwoot en otra pestaña.

## Secuencia

1. **Stock y talla al instante.** En el simulador, abre el chat de una clienta y escribe:
   «hola, el vestido de lino negro ¿lo tienen en M? mido 1,70». La IA responde cuántas quedan en M, el precio y
   orienta la talla por estatura. En el panel se ve `VLI-NEG-M` con esas mismas existencias.
2. **Cerrar en el chat.** Escribe: «Sí, lo quiero. Me llamo Laura Gómez, envío a Medellín, Calle 10 # 43-25 apto 301,
   barrio El Poblado. Pago contraentrega». La IA resume prenda, envío y total y pide confirmar. Si falta el barrio,
   lo pide antes de seguir.
3. Escribe «Sí, confirmo». La IA crea el pedido con la contraentrega confirmada por la clienta en el chat y da el
   número y el total. No promete un día exacto de despacho: sale en el siguiente despacho hábil y la transportadora
   avisa con la guía.
4. **Stock descontado y pedido en el panel.** Recarga Tallas y colores: `VLI-NEG-M` baja una unidad. Abre
   **Pedidos › Envíos**: el pedido nuevo aparece «Confirmado», listo para despachar; registra la transportadora y la
   guía.
5. **Confirmación antes del despacho.** En un pedido contraentrega «Por confirmar», pulsa «Registrar despacho»: el
   sistema no deja despachar una contraentrega sin confirmar. Pulsa «Confirmar contraentrega» y ahí sí se despacha.
6. **¿Dónde está mi pedido?** En el simulador: «¿dónde está mi pedido #1023?». La IA responde con el estado, la
   transportadora y el número de guía.
7. **Reclamo o devolución pasa a una persona.** «Me llegó la blusa con una mancha, quiero devolverla». La IA pasa la
   conversación al equipo; en Chatwoot se ve asignada a Atención con el motivo.
8. **Alerta de stock mínimo.** **Productos e inventario › Estado**, «Bajo el mínimo»: las tallas agotadas o con una
   sola unidad.
9. **Recompra.** **Recompra y novedades**: la campaña «Recompra» en borrador, lista para enviar con una plantilla
   aprobada por Meta.

Para repetir desde cero en la misma base: anula el pedido en Pedidos (o repón la unidad con una entrada en Productos
e inventario) y usa otro contacto del simulador.

## Qué falta para una tienda real

- Conectar la línea de WhatsApp (QR con Evolution o API oficial de Meta) y los datos reales de la tienda.
- Credenciales de Mercado Pago para enviar enlaces de pago; sin ellas, la IA dice que el equipo envía el enlace.
- Tracking directo con la API de la transportadora (hoy la guía y el estado los registra el equipo en Envíos).
